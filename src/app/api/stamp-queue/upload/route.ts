import { NextRequest, NextResponse } from 'next/server'
import {
  createAdminSupabaseClient,
  resolveGeminiConfig,
  fetchServerStampDictionary,
  recognizeStampWithGemini,
  buildDecodedStampPayload,
} from '@/lib/geminiStampOcr'
import {
  uploadStampImageToGoogleDrive,
  getCompanyStampDriveWebhook,
} from '@/lib/stampDriveUpload'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const {
      action,
      webhookUrl: inputWebhookUrl,
      imageBase64,
      croppedBase64,
      extraImages,
      palletStt,
      palletTag,
      palletNotes,
      boxCount = 30,
      boxWeight = 20,
      systemCode = 'KHO_DONG_LANH',
      createdBy,
      createdByName,
      companyId,
    } = body

    // 1. Kiểm tra kết nối (Ping Google Apps Script)
    if (action === 'ping') {
      const targetUrl = (inputWebhookUrl || '').trim() || (await getCompanyStampDriveWebhook(companyId))
      if (!targetUrl) {
        return NextResponse.json(
          { success: false, error: 'Chưa có Webhook URL để kiểm tra' },
          { status: 400 }
        )
      }

      try {
        const pingRes = await fetch(targetUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'ping' }),
        })
        const pingData: any = await pingRes.json()
        if (pingData.success) {
          return NextResponse.json({
            success: true,
            message: pingData.message || 'Kết nối Google Drive thành công!',
            rootUrl: pingData.rootUrl,
          })
        }
        return NextResponse.json(
          { success: false, error: pingData.error || 'Google Apps Script trả về lỗi' },
          { status: 400 }
        )
      } catch (err: any) {
        return NextResponse.json(
          { success: false, error: `Lỗi kết nối: ${err.message}` },
          { status: 500 }
        )
      }
    }

    // 2. Tải ảnh lên và lưu vào Hàng đợi (Upload & Queue) hoặc Chỉ tải ảnh (Upload Only)
    if (!imageBase64) {
      return NextResponse.json(
        { success: false, error: 'Thiếu dữ liệu ảnh (imageBase64)' },
        { status: 400 }
      )
    }

    const cleanStt = (palletStt || '').trim().toUpperCase()
    if (!cleanStt) {
      return NextResponse.json(
        { success: false, error: 'Thiếu Số thứ tự (STT) Pallet' },
        { status: 400 }
      )
    }

    const admin = createAdminSupabaseClient()
    const webhookUrl = (inputWebhookUrl || '').trim() || (await getCompanyStampDriveWebhook(companyId))

    let finalImageUrl = ''
    let driveFileId: string | null = null
    let driveViewUrl: string | null = null

    // ƯU TIÊN 1: Đẩy thẳng lên Google Drive (Apps Script riêng của con dấu)
    if (webhookUrl) {
      const driveRes = await uploadStampImageToGoogleDrive({
        webhookUrl,
        base64Data: imageBase64,
        palletStt: cleanStt,
      })

      if (driveRes.success && driveRes.fileId) {
        driveFileId = driveRes.fileId
        driveViewUrl = driveRes.viewUrl || null
        finalImageUrl = driveRes.thumbnailUrl || driveRes.viewUrl || `https://drive.google.com/thumbnail?id=${driveRes.fileId}&sz=w1000`
      } else {
        console.warn('[StampQueue] Upload Google Drive thất bại, fallback sang Supabase:', driveRes.error)
      }
    }

    // FALLBACK 2: Lưu vào Supabase Storage nếu chưa có Google Drive webhook hoặc Drive lỗi
    if (!finalImageUrl) {
      const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '')
      const buffer = Buffer.from(cleanBase64, 'base64')
      const filePath = `stamp-queue/${cleanStt}_${Date.now()}.jpg`

      const { error: uploadErr } = await admin.storage
        .from('operation-images')
        .upload(filePath, buffer, { contentType: 'image/jpeg', upsert: true })

      if (uploadErr) {
        throw new Error(`Lỗi tải ảnh lên Storage: ${uploadErr.message}`)
      }

      const { data: pubData } = admin.storage
        .from('operation-images')
        .getPublicUrl(filePath)

      finalImageUrl = pubData?.publicUrl || ''
    }

    if (!finalImageUrl) {
      throw new Error('Không tạo được đường dẫn ảnh con dấu')
    }

    // Nếu chỉ tải ảnh để gán vào thùng quét thường (không cần đưa vào hàng đợi duyệt AI)
    if (action === 'upload_only') {
      return NextResponse.json({
        success: true,
        fileId: driveFileId,
        viewUrl: driveViewUrl || finalImageUrl,
        imageUrl: finalImageUrl,
        isGoogleDrive: !!driveFileId,
      })
    }

    // Lưu ảnh crop vùng con dấu (nếu client có gửi) để AI đọc nhanh gấp 3 lần và không tạp âm
    let finalCropUrl: string | null = null
    if (croppedBase64 && typeof croppedBase64 === 'string') {
      try {
        const cleanCrop = croppedBase64.replace(/^data:image\/\w+;base64,/, '')
        const cropBuffer = Buffer.from(cleanCrop, 'base64')
        const cropFilePath = `stamp-queue/crops/${cleanStt}_${Date.now()}.jpg`
        const { error: cropErr } = await admin.storage
          .from('operation-images')
          .upload(cropFilePath, cropBuffer, { contentType: 'image/jpeg', upsert: true })
        if (!cropErr) {
          const { data: cropPub } = admin.storage.from('operation-images').getPublicUrl(cropFilePath)
          finalCropUrl = cropPub?.publicUrl || null
        }
      } catch (cropSaveErr) {
        console.warn('[StampQueue] Lỗi lưu ảnh crop:', cropSaveErr)
      }
    }

    // Lưu các ảnh phụ (chế độ Quét Nhanh Đa Ảnh 2-3 tấm) để AI tổng hợp và Web duyệt đối chiếu
    const multiImageUrls: string[] = [finalImageUrl]
    const multiCroppedUrls: string[] = [finalCropUrl || finalImageUrl]
    const ocrImagesPayload: Array<{ base64: string; mimeType: string }> = [
      {
        base64: (croppedBase64 || imageBase64).replace(/^data:image\/\w+;base64,/, ''),
        mimeType: 'image/jpeg',
      },
    ]

    if (Array.isArray(extraImages) && extraImages.length > 0) {
      const safeExtras = extraImages.slice(0, 4)
      for (let idx = 0; idx < safeExtras.length; idx++) {
        const ex = safeExtras[idx]
        const exFull = typeof ex?.imageBase64 === 'string' ? ex.imageBase64 : ''
        const exCrop = typeof ex?.croppedBase64 === 'string' ? ex.croppedBase64 : ''
        if (!exFull && !exCrop) continue

        let exUrl = ''
        try {
          const cleanEx = (exFull || exCrop).replace(/^data:image\/\w+;base64,/, '')
          const exBuf = Buffer.from(cleanEx, 'base64')
          const exPath = `stamp-queue/${cleanStt}_${Date.now()}_p${idx + 2}.jpg`
          const { error: exErr } = await admin.storage
            .from('operation-images')
            .upload(exPath, exBuf, { contentType: 'image/jpeg', upsert: true })
          if (!exErr) {
            const { data: exPub } = admin.storage.from('operation-images').getPublicUrl(exPath)
            exUrl = exPub?.publicUrl || ''
          }
        } catch (exSaveErr) {
          console.warn('[StampQueue] Lỗi lưu ảnh phụ:', exSaveErr)
        }

        let exCropUrl = ''
        if (exCrop) {
          try {
            const cleanExCrop = exCrop.replace(/^data:image\/\w+;base64,/, '')
            const exCropBuf = Buffer.from(cleanExCrop, 'base64')
            const exCropPath = `stamp-queue/crops/${cleanStt}_${Date.now()}_p${idx + 2}.jpg`
            const { error: exCropErr } = await admin.storage
              .from('operation-images')
              .upload(exCropPath, exCropBuf, { contentType: 'image/jpeg', upsert: true })
            if (!exCropErr) {
              const { data: exCropPub } = admin.storage.from('operation-images').getPublicUrl(exCropPath)
              exCropUrl = exCropPub?.publicUrl || ''
            }
          } catch {}
        }

        if (exUrl) multiImageUrls.push(exUrl)
        if (exCropUrl || exUrl) multiCroppedUrls.push(exCropUrl || exUrl)

        ocrImagesPayload.push({
          base64: (exCrop || exFull).replace(/^data:image\/\w+;base64,/, ''),
          mimeType: 'image/jpeg',
        })
      }
    }

    const initialMultiImagesMeta =
      multiImageUrls.length > 1 || multiCroppedUrls.length > 1
        ? {
            multi_images: {
              image_urls: multiImageUrls,
              cropped_urls: multiCroppedUrls,
            },
            ai_image_count: ocrImagesPayload.length,
          }
        : null

    // 3. Thêm bản ghi vào bảng stamp_scan_queue (Dành cho chế độ AI Web Mẹ duyệt)
    const insertPayload: any = {
      system_code: systemCode,
      pallet_stt: cleanStt,
      pallet_tag: palletTag || null,
      pallet_notes: palletNotes || null,
      box_count: Math.max(1, parseInt(String(boxCount), 10) || 30),
      box_weight: parseFloat(String(boxWeight)) || 20,
      image_url: finalImageUrl,
      cropped_image_url: finalCropUrl,
      drive_file_id: driveFileId,
      drive_view_url: driveViewUrl,
      status: 'pending',
      created_by: createdBy || null,
      created_by_name: createdByName || 'Kho',
      ...(initialMultiImagesMeta ? { decoded_json: initialMultiImagesMeta } : {}),
    }

    let resolvedCompanyId = companyId || null
    if (!resolvedCompanyId && createdBy) {
      const { data: prof } = await admin
        .from('user_profiles')
        .select('company_id')
        .eq('id', createdBy)
        .maybeSingle()
      if (prof?.company_id) {
        resolvedCompanyId = prof.company_id
      }
    }
    if (!resolvedCompanyId) {
      const { data: aiCfg } = await admin
        .from('company_ai_settings')
        .select('company_id')
        .limit(1)
        .maybeSingle()
      if (aiCfg?.company_id) {
        resolvedCompanyId = aiCfg.company_id
      }
    }

    if (resolvedCompanyId) {
      insertPayload.company_id = resolvedCompanyId
    }

    const { data: inserted, error: insertErr } = await admin
      .from('stamp_scan_queue')
      .insert(insertPayload)
      .select()
      .single()

    if (insertErr) {
      throw new Error(`Lỗi lưu hàng đợi CSDL: ${insertErr.message}`)
    }

    // 4. Tự động kích hoạt Gemini AI giải mã ngay lập tức trong nền
    if (inserted?.id) {
      void (async () => {
        try {
          const geminiCfg = await resolveGeminiConfig(resolvedCompanyId)
          if (!geminiCfg) return
          const dict = await fetchServerStampDictionary(resolvedCompanyId)
          const gemRes = await recognizeStampWithGemini({
            images: ocrImagesPayload,
            apiKey: geminiCfg.apiKey,
            apiKeys: geminiCfg.apiKeys,
            model: geminiCfg.model,
          })
          const decoded = buildDecodedStampPayload(gemRes.line1, gemRes.line2, dict)
          const multiLine2List =
            gemRes.allLine2 && gemRes.allLine2.length > 1
              ? gemRes.allLine2.map(l2 => {
                  const d2 = buildDecodedStampPayload(gemRes.line1, l2, dict)
                  return {
                    line2: l2,
                    packagingDateStr: d2.packagingDateStr || '',
                    rawMaterialDateStr: d2.rawMaterialDateStr || '',
                    supplierName: d2.supplierName || '',
                    provinceName: d2.provinceName || '',
                  }
                })
              : undefined
          await admin
            .from('stamp_scan_queue')
            .update({
              stamp_line1: gemRes.line1,
              stamp_line2: gemRes.line2,
              decoded_json: {
                ...(decoded as any),
                ...(initialMultiImagesMeta || {}),
                ...(multiLine2List ? { multi_line2_list: multiLine2List } : {}),
                ai_confidence: gemRes.confidence ?? null,
                ai_uncertain_notes: gemRes.uncertainNotes || null,
                ai_image_count: gemRes.imageCount,
              },
              status: 'decoded',
              error_message: null,
            })
            .eq('id', inserted.id)
        } catch (autoErr: any) {
          await admin
            .from('stamp_scan_queue')
            .update({
              status: 'error',
              error_message: autoErr?.message || 'Lỗi đọc ảnh con dấu',
            })
            .eq('id', inserted.id)
        }
      })()
    }

    return NextResponse.json({
      success: true,
      message: driveFileId
        ? `Đã lưu ảnh lên Google Drive (CON_DAU) và thêm vào Hàng Đợi!`
        : `Đã lưu ảnh và thêm vào Hàng Đợi!`,
      isGoogleDrive: !!driveFileId,
      item: inserted,
    })
  } catch (err: any) {
    console.error('[StampQueueUpload] Lỗi:', err)
    return NextResponse.json(
      { success: false, error: err?.message || 'Lỗi xử lý tải ảnh con dấu' },
      { status: 500 }
    )
  }
}
