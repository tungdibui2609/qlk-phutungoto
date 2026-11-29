import { createClient } from '@supabase/supabase-js'
import { getServerSupabaseUrl } from '@/lib/supabaseUrl'
import { DEFAULT_STAMP_DICT, decodeStampBox, parseGeminiApiKeys } from '@/lib/stampDecoder'
import { cleanStampNumericString } from '@/lib/ocrParser'

export function createAdminSupabaseClient() {
  const url = getServerSupabaseUrl()
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export { parseGeminiApiKeys }

export interface GeminiConfig {
  apiKey: string
  apiKeys: string[]
  model: string
}

export async function resolveGeminiConfig(companyId?: string | null): Promise<GeminiConfig | null> {
  // 1. Ưu tiên đọc từ bảng company_ai_settings (do Admin cấu hình trên Web mẹ)
  try {
    const admin = createAdminSupabaseClient()
    let query = admin
      .from('company_ai_settings')
      .select('gemini_api_key, gemini_model, is_enabled')
      .eq('is_enabled', true)

    if (companyId) {
      query = query.eq('company_id', companyId)
    }

    const { data } = await query.limit(1).maybeSingle()
    if (data && data.gemini_api_key && String(data.gemini_api_key).trim()) {
      const keys = parseGeminiApiKeys(String(data.gemini_api_key))
      if (keys.length > 0) {
        return {
          apiKey: keys[0],
          apiKeys: keys,
          model: String(data.gemini_model || 'gemini-2.0-flash').trim(),
        }
      }
    }
  } catch (err) {
    console.warn('[GeminiConfig] Không đọc được company_ai_settings:', err)
  }

  // 2. Fallback sang biến môi trường server (.env.local)
  const envKey = (process.env.GEMINI_API_KEY || '').trim()
  if (envKey) {
    const keys = parseGeminiApiKeys(envKey)
    if (keys.length > 0) {
      return {
        apiKey: keys[0],
        apiKeys: keys,
        model: (process.env.GEMINI_MODEL || 'gemini-2.0-flash').trim(),
      }
    }
  }

  return null
}

export async function fetchServerStampDictionary(
  companyId?: string | null
): Promise<Record<string, Record<string, string>>> {
  const merged: Record<string, Record<string, string>> = {}
  Object.keys(DEFAULT_STAMP_DICT).forEach(cat => {
    merged[cat] = { ...DEFAULT_STAMP_DICT[cat] }
  })

  try {
    const admin = createAdminSupabaseClient()
    let query = admin
      .from('stamp_dictionaries')
      .select('category, code, name')
      .eq('is_active', true)

    if (companyId) {
      query = query.eq('company_id', companyId)
    }

    const { data } = await query
    if (Array.isArray(data)) {
      data.forEach((item: any) => {
        const cat = String(item.category || '').trim()
        const rawCode = String(item.code || '').trim()
        const name = String(item.name || '').trim()
        if (!cat || !rawCode) return
        if (!merged[cat]) merged[cat] = {}
        merged[cat][rawCode] = name
        if (cat === 'special_12') {
          const clean12 = rawCode.replace(/[^0-9]/g, '').slice(0, 12)
          if (clean12.length === 12) merged[cat][clean12] = name
        }
      })
    }
  } catch (err) {
    console.warn('[GeminiStamp] Lỗi tải stamp_dictionaries:', err)
  }

  return merged
}

export async function recognizeStampWithGemini(params: {
  imageBase64?: string
  mimeType?: string
  images?: Array<{ base64: string; mimeType?: string }>
  apiKey?: string
  apiKeys?: string[]
  model?: string
}): Promise<{
  line1: string
  line2: string
  allLine2?: string[]
  rawText: string
  usedKeyIndex: number
  usedModel: string
  confidence?: number
  uncertainNotes?: string
  imageCount: number
}> {
  const { imageBase64, mimeType = 'image/jpeg', images, apiKey, apiKeys, model = 'gemini-3.5-flash' } = params

  const imageList: Array<{ base64: string; mimeType: string }> =
    images && images.length > 0
      ? images
          .filter(img => !!img?.base64)
          .slice(0, 5)
          .map(img => ({
            base64: img.base64.replace(/^data:image\/\w+;base64,/, ''),
            mimeType: img.mimeType || 'image/jpeg',
          }))
      : imageBase64
        ? [
            {
              base64: imageBase64.replace(/^data:image\/\w+;base64,/, ''),
              mimeType,
            },
          ]
        : []

  if (imageList.length === 0) {
    throw new Error('Thiếu dữ liệu ảnh để gửi Gemini AI.')
  }

  const candidateKeys: string[] = (apiKeys && apiKeys.length > 0)
    ? apiKeys
    : (apiKey ? [apiKey] : [])

  if (candidateKeys.length === 0) {
    throw new Error('Chưa cấu hình Gemini API Key hợp lệ.')
  }

  // Danh sách model ưu tiên (nếu model chỉ định bị 404 hoặc 503, tự động chuyển sang model kế tiếp)
  const candidateModels = Array.from(new Set([
    model,
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-flash-latest',
    'gemini-3.5-flash',
    'gemini-3.8-flash',
    'gemini-2.5-flash-lite',
    'gemini-pro-latest',
  ])).filter(Boolean)

  const isMultiShot = imageList.length > 1
  const prompt = isMultiShot
    ? [
        `Bạn là hệ thống OCR công nghiệp chuyên đọc dấu mực đóng trên thùng carton trong kho đông lạnh.`,
        `Bạn được cung cấp ${imageList.length} ảnh chụp từ các thùng trên CÙNG MỘT PALLET (ảnh có thể bị bọc màng co, hơi lóa, nghiêng hoặc nhòe ở một vài đoạn khác nhau).`,
        'Quy tắc cực kỳ quan trọng:',
        '1) DÒNG 1 (mã sản phẩm, 12 chữ số + "-" + 1 chữ số cuối, vd: 102020301001-0): Đa số các thùng trên cùng pallet là CÙNG 1 SẢN PHẨM → hãy đối chiếu chéo từng chữ số giữa tất cả các ảnh để ghép ra 1 mã Dòng 1 chính xác nhất.',
        '2) DÒNG 2 (dãy 16 chữ số truy xuất nguồn gốc chứa ngày đóng gói & ngày nhập NL, vd: 2031103112600066): CÁC THÙNG KHÁC NHAU CÓ THỂ CÓ NGÀY THÁNG KHÁC NHAU! TUYỆT ĐỐI KHÔNG trộn chữ số ngày tháng giữa 2 ảnh có ngày khác nhau. Hãy đọc Dòng 2 của từng ảnh:',
        '   - Đưa Dòng 2 rõ nhất / xuất hiện nhiều nhất vào trường "line2".',
        '   - Liệt kê TẤT CẢ các Dòng 2 hợp lệ (đã loại trùng) đọc được từ các ảnh vào mảng "allLine2".',
        'Hãy bỏ qua hoàn toàn watermark thời gian camera (Timemark, ngày giờ chữ Việt) hoặc ký tự không thuộc dấu mực.',
        'Trả về JSON thuần theo đúng schema: {"line1": "...", "line2": "...", "allLine2": ["...", "..."], "confidence": 95, "uncertainNotes": ""}.',
        'Trong đó: confidence là số nguyên 0-100; uncertainNotes nêu ngắn gọn nếu phát hiện nhiều ngày khác nhau hoặc chữ số còn mờ (để "" nếu rõ 100% và cùng 1 ngày).',
      ].join('\n')
    : [
        'Bạn là hệ thống OCR công nghiệp chuyên đọc dấu mực đóng trên thùng carton.',
        'Trong ảnh có 2 dòng chữ số đóng dấu mực gần nhau:',
        '- Dòng 1 (mã sản phẩm): thường gồm 12 chữ số, dấu gạch ngang "-", và 1 chữ số cuối (ví dụ: 102020301001-0 hoặc 102010402001-0).',
        '- Dòng 2 (dãy số truy xuất nguồn gốc): gồm 16 chữ số liền nhau (ví dụ: 2031103112600066 hoặc 2281021102600066).',
        'Hãy bỏ qua hoàn toàn các chữ/số watermark thời gian camera (như Timemark 09:46, ngày tháng năm chữ Việt) hoặc ký tự không thuộc dấu mực.',
        'Trả về JSON thuần theo đúng schema: {"line1": "...", "line2": "...", "confidence": 95, "uncertainNotes": ""} (chỉ chứa chữ số 0-9 và dấu "-" ở line1, không giải thích thêm). Nếu không thấy dòng nào thì để chuỗi rỗng "".',
      ].join('\n')

  const imageParts = imageList.map(img => ({
    inlineData: {
      mimeType: img.mimeType,
      data: img.base64,
    },
  }))

  let lastError: any = null

  for (let keyIdx = 0; keyIdx < candidateKeys.length; keyIdx++) {
    const activeKey = candidateKeys[keyIdx]

    for (let modIdx = 0; modIdx < candidateModels.length; modIdx++) {
      const activeModel = candidateModels[modIdx]
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(activeModel)}:generateContent?key=${encodeURIComponent(activeKey)}`

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [{ text: prompt }, ...imageParts],
              },
            ],
            generationConfig: {
              temperature: 0,
              responseMimeType: 'application/json',
            },
          }),
        })

        if (!res.ok) {
          const errText = await res.text().catch(() => '')
          const is404 = res.status === 404
          const is503 = res.status === 503
          const isQuota =
            res.status === 429 ||
            res.status === 403 ||
            /RESOURCE_EXHAUSTED|quota|rate\s*limit|overloaded/i.test(errText)

          // Nếu model này bị 404 (không tồn tại) hoặc 503 (bận), thử model tiếp theo trong cùng key
          if ((is404 || is503) && modIdx < candidateModels.length - 1) {
            console.warn(`[GeminiOCR] Model ${activeModel} trả về ${res.status}. Tự động thử model dự phòng: ${candidateModels[modIdx + 1]}...`)
            lastError = new Error(`Model ${activeModel} lỗi ${res.status}: ${errText.slice(0, 120)}`)
            continue
          }

          // Nếu key này hết hạn mức (429/403), chuyển sang key tiếp theo
          if (isQuota && keyIdx < candidateKeys.length - 1) {
            console.warn(
              `[GeminiOCR] Key thứ ${keyIdx + 1}/${candidateKeys.length} đạt hạn mức (${res.status}). Tự động thử key dự phòng tiếp theo...`
            )
            lastError = new Error(`Key ${keyIdx + 1} hết hạn mức (${res.status}): ${errText.slice(0, 150)}`)
            break // nhảy sang key tiếp theo
          }

          throw new Error(
            `Gemini API lỗi (${res.status}) với model ${activeModel}: ${errText.slice(0, 200)}`
          )
        }

        const json: any = await res.json()
        const textOut: string = json?.candidates?.[0]?.content?.parts?.[0]?.text || ''

        let parsed: any = {}
        try {
          parsed = JSON.parse(textOut)
        } catch {
          const match = textOut.match(/\{[\s\S]*\}/)
          if (match) {
            parsed = JSON.parse(match[0])
          }
        }

        const line1 = cleanStampNumericString(String(parsed?.line1 || ''))
        const line2 = cleanStampNumericString(String(parsed?.line2 || '')).replace(/-/g, '')
        const rawAllLine2: string[] = Array.isArray(parsed?.allLine2)
          ? parsed.allLine2
              .map((v: any) => cleanStampNumericString(String(v || '')).replace(/-/g, ''))
              .filter((s: string) => s.length >= 10)
          : []
        const allLine2 = Array.from(new Set([line2, ...rawAllLine2].filter(Boolean)))
        const rawConf = Number(parsed?.confidence)
        const confidence = !isNaN(rawConf) ? Math.max(0, Math.min(100, Math.round(rawConf))) : undefined
        const uncertainNotes = typeof parsed?.uncertainNotes === 'string' ? parsed.uncertainNotes.trim() : undefined

        return {
          line1,
          line2,
          allLine2: allLine2.length > 0 ? allLine2 : undefined,
          rawText: `${line1}\n${line2}`.trim(),
          usedKeyIndex: keyIdx,
          usedModel: activeModel,
          confidence,
          uncertainNotes: uncertainNotes || undefined,
          imageCount: imageList.length,
        }
      } catch (fetchErr: any) {
        lastError = fetchErr
        if (modIdx < candidateModels.length - 1) {
          console.warn(`[GeminiOCR] Lỗi với ${activeModel}: ${fetchErr?.message}. Thử model tiếp theo...`)
          continue
        }
      }
    }
  }

  throw lastError || new Error('Tất cả Gemini API Key và Model dự phòng đều gặp lỗi.')
}

export function buildDecodedStampPayload(
  line1: string,
  line2: string,
  dictMap: Record<string, Record<string, string>>
) {
  return decodeStampBox(
    {
      metadata: {
        scan_type: 'stamp',
        stamp_line1: line1,
        stamp_line2: line2,
      },
    },
    dictMap
  )
}
