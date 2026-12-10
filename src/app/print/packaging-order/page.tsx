'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import { Printer, Loader2, Download, FileSpreadsheet, Package, Hash, Tag } from 'lucide-react'
import { toJpeg } from 'html-to-image'
import { formatQuantityFull } from '@/lib/numberUtils'
import { usePrintCompanyInfo } from '@/hooks/usePrintCompanyInfo'
import { EditableText } from '@/components/print/PrintHelpers'

interface PackagingOrderItem {
    id: string
    product_id: string | null
    product_name: string | null
    unit: string | null
    quantity: number
    document_quantity?: number | null
    note: string | null
    tag?: string | null
    batch_code?: string | null
    customer_name?: string | null
    products?: {
        id: string
        sku: string | null
        internal_code?: string | null
        internal_name?: string | null
        unit: string | null
    } | null
}

interface PackagingOrderData {
    id: string
    code: string
    status: string | null
    type?: string | null
    created_at: string
    warehouse_name: string | null
    description: string | null
    supplier_name?: string | null
    supplier_address?: string | null
    supplier_phone?: string | null
    customer_name?: string | null
    customer_address?: string | null
    customer_phone?: string | null
    member_name?: string | null
    production_id?: string | null
    production_code?: string | null
    metadata?: any
    system_code?: string | null
    company_id?: string | null
    order_types?: { name: string } | { name: string }[] | null
}

function extractBatch(item: PackagingOrderItem, orderMeta?: any): string {
    if (item.batch_code) return item.batch_code
    if (item.note) {
        const m = item.note.match(/Lô:\s*([^•\]]+)/i)
        if (m?.[1]) return m[1].trim()
    }
    return orderMeta?.batch_code || ''
}

function extractOem(item: PackagingOrderItem, orderMeta?: any): string {
    if (item.customer_name) return item.customer_name
    if (item.note) {
        const m = item.note.match(/OEM:\s*([^•\]]+)/i)
        if (m?.[1]) return m[1].trim()
    }
    return orderMeta?.oem_brand || orderMeta?.customer_name || ''
}

function cleanNoteText(note?: string | null, stripBatch?: boolean, stripOem?: boolean): string {
    if (!note) return ''
    let cleaned = note
    if (stripBatch || stripOem) {
        cleaned = cleaned.replace(/\[([^\]]+)\]/g, (_full, inner: string) => {
            const parts = inner.split('•').map(p => p.trim()).filter(Boolean)
            const kept = parts.filter(part => {
                if (stripBatch && /^Lô:/i.test(part)) return false
                if (stripOem && /^OEM:/i.test(part)) return false
                return true
            })
            return kept.length > 0 ? `[${kept.join(' • ')}]` : ''
        })
    }
    return cleaned.replace(/\s{2,}/g, ' ').trim()
}

function getPackagingPrintCss(printSize: 'A4' | 'A5'): string {
    if (printSize === 'A5') {
        return `
            @media print {
                @page {
                    size: A5 landscape !important;
                    margin: 0 !important;
                }
                html, body {
                    width: 210mm !important;
                    height: auto !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    overflow: visible !important;
                    background: white !important;
                }
                .pkg-print-sheet {
                    width: 210mm !important;
                    min-height: 147mm !important;
                    max-width: 210mm !important;
                    margin: 0 !important;
                    padding: 8mm 14mm 6mm 10mm !important;
                    box-sizing: border-box !important;
                    box-shadow: none !important;
                    border: none !important;
                    page-break-inside: avoid !important;
                    break-inside: avoid !important;
                }
                .pkg-print-sheet-break {
                    page-break-after: always !important;
                    break-after: page !important;
                }
                .pkg-print-sheet-last {
                    page-break-after: auto !important;
                    break-after: auto !important;
                }
            }
        `
    }
    return `
        @media print {
            @page {
                size: A4 portrait !important;
                margin: 10mm 14mm 10mm 14mm !important;
            }
            html, body {
                width: 100% !important;
                margin: 0 !important;
                padding: 0 !important;
                background: white !important;
            }
            .pkg-print-sheet {
                width: 100% !important;
                max-width: none !important;
                margin: 0 !important;
                padding: 0 !important;
                box-sizing: border-box !important;
                box-shadow: none !important;
                border: none !important;
            }
            .pkg-print-sheet-break {
                page-break-after: always !important;
                break-after: page !important;
            }
            .pkg-print-sheet-last {
                page-break-after: auto !important;
                break-after: auto !important;
            }
        }
    `
}

export default function PackagingOrderPrintPage() {
    return (
        <React.Suspense fallback={<div className="p-8 text-center text-sm text-stone-500">Đang tải mẫu in bao bì / vật tư...</div>}>
            <PackagingOrderPrintRouter />
        </React.Suspense>
    )
}

function PackagingOrderPrintRouter() {
    const searchParams = useSearchParams()
    const idsParam = searchParams.get('ids')
    const orderIds = idsParam
        ? idsParam.split(',').map(s => s.trim()).filter(Boolean)
        : []

    if (orderIds.length > 0) {
        return <BatchPackagingOrderPrint orderIds={orderIds} />
    }

    return <PackagingOrderPrintContent />
}

function BatchPackagingOrderPrint({ orderIds }: { orderIds: string[] }) {
    const searchParams = useSearchParams()
    const sizeParam = searchParams.get('size')?.toUpperCase() === 'A5' ? 'A5' : 'A4'
    const autoPrintParam = searchParams.get('autoPrint') === '1' || searchParams.get('autoPrint') === 'true'

    const [printSize, setPrintSize] = useState<'A4' | 'A5'>(sizeParam)
    const [displayInternalCode, setDisplayInternalCode] = useState(false)
    const [readyIds, setReadyIds] = useState<Set<string>>(new Set())
    const hasAutoPrintedRef = useRef(false)

    const handleBatchReady = useCallback((id: string) => {
        setReadyIds(prev => {
            if (prev.has(id)) return prev
            const next = new Set(prev)
            next.add(id)
            return next
        })
    }, [])

    useEffect(() => {
        if (!autoPrintParam || hasAutoPrintedRef.current) return
        if (readyIds.size < orderIds.length) return

        hasAutoPrintedRef.current = true
        const timer = setTimeout(() => {
            window.print()
        }, 450)
        return () => clearTimeout(timer)
    }, [autoPrintParam, readyIds.size, orderIds.length])

    return (
        <div className="min-h-screen bg-stone-100 print:bg-white py-4 print:py-0">
            <div className="max-w-4xl mx-auto mb-4 px-4 py-2.5 bg-white border border-stone-200 rounded-xl shadow-xs flex flex-wrap items-center justify-between gap-3 print:hidden">
                <div className="flex items-center gap-2 text-xs text-stone-600">
                    <Package size={15} className="text-teal-600" />
                    <span>
                        In hàng loạt phiếu Bao bì / Vật tư: <strong className="text-stone-900">{orderIds.length}</strong> phiếu
                    </span>
                    {readyIds.size < orderIds.length ? (
                        <span className="text-amber-600">(Đang tải {readyIds.size}/{orderIds.length}...)</span>
                    ) : (
                        <span className="text-emerald-600 font-medium">(Đã sẵn sàng)</span>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => setPrintSize(prev => prev === 'A4' ? 'A5' : 'A4')}
                        className="px-3 py-1.5 rounded-lg border border-stone-200 text-xs font-medium hover:bg-stone-50 cursor-pointer"
                    >
                        Khổ giấy: <strong>{printSize}</strong>
                    </button>
                    <button
                        onClick={() => setDisplayInternalCode(prev => !prev)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${displayInternalCode ? 'bg-teal-50 border-teal-300 text-teal-700' : 'border-stone-200 hover:bg-stone-50'}`}
                    >
                        {displayInternalCode ? 'Đang dùng Mã nội bộ' : 'Dùng Mã nội bộ'}
                    </button>
                    <button
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                    >
                        <Printer size={14} />
                        In tất cả ({orderIds.length})
                    </button>
                </div>
            </div>

            <div className="flex flex-col items-center print:block gap-6 print:gap-0">
                {orderIds.map((id, idx) => (
                    <PackagingOrderPrintContent
                        key={id}
                        orderIdOverride={id}
                        isBatchItem
                        isLastBatchItem={idx === orderIds.length - 1}
                        batchPrintSize={printSize}
                        batchDisplayInternalCode={displayInternalCode}
                        onBatchReady={handleBatchReady}
                    />
                ))}
            </div>

            <style>{getPackagingPrintCss(printSize)}</style>
        </div>
    )
}

interface PackagingOrderPrintContentProps {
    orderIdOverride?: string
    isBatchItem?: boolean
    isLastBatchItem?: boolean
    batchPrintSize?: 'A4' | 'A5'
    batchDisplayInternalCode?: boolean
    onBatchReady?: (id: string) => void
}

function PackagingOrderPrintContent({
    orderIdOverride,
    isBatchItem = false,
    isLastBatchItem = true,
    batchPrintSize,
    batchDisplayInternalCode,
    onBatchReady,
}: PackagingOrderPrintContentProps) {
    const searchParams = useSearchParams()
    const orderId = orderIdOverride || searchParams.get('id')
    const kind = (searchParams.get('kind') === 'inbound' ? 'inbound' : 'outbound') as 'inbound' | 'outbound'
    const sizeParam = searchParams.get('size')?.toUpperCase() === 'A5' ? 'A5' : 'A4'
    const autoPrintParam = searchParams.get('autoPrint') === '1' || searchParams.get('autoPrint') === 'true'

    const [localPrintSize, setLocalPrintSize] = useState<'A4' | 'A5'>(sizeParam)
    const [localDisplayInternalCode, setLocalDisplayInternalCode] = useState(false)
    const [showBatchCol, setShowBatchCol] = useState(false)
    const [showOemCol, setShowOemCol] = useState(false)

    const printSize = isBatchItem && batchPrintSize ? batchPrintSize : localPrintSize
    const displayInternalCode = isBatchItem && batchDisplayInternalCode !== undefined ? batchDisplayInternalCode : localDisplayInternalCode

    const [order, setOrder] = useState<PackagingOrderData | null>(null)
    const [items, setItems] = useState<PackagingOrderItem[]>([])
    const [loading, setLoading] = useState(true)
    const [downloadingImg, setDownloadingImg] = useState(false)
    const [exportingExcel, setExportingExcel] = useState(false)

    const [editTitle, setEditTitle] = useState('')
    const [editDateStr, setEditDateStr] = useState('')
    const [editPartnerLabel, setEditPartnerLabel] = useState('')
    const [editPartnerName, setEditPartnerName] = useState('')
    const [editWarehouse, setEditWarehouse] = useState('')
    const [editProductionCode, setEditProductionCode] = useState('')
    const [editPlanLabel, setEditPlanLabel] = useState('')
    const [editVehicle, setEditVehicle] = useState('')
    const [editDescription, setEditDescription] = useState('')

    const printRef = useRef<HTMLDivElement>(null)
    const hasAutoPrintedRef = useRef(false)

    const { companyInfo, loading: companyLoading } = usePrintCompanyInfo({
        orderCompanyId: order?.company_id || null,
    })

    useEffect(() => {
        if (!orderId) {
            setLoading(false)
            return
        }
        let active = true

        async function loadOrder() {
            setLoading(true)
            const orderTable = kind === 'inbound' ? 'inbound_orders' : 'outbound_orders'
            const itemTable = kind === 'inbound' ? 'inbound_order_items' : 'outbound_order_items'

            const [orderRes, itemsRes] = await Promise.all([
                (supabase.from(orderTable) as any)
                    .select('*, order_types(name)')
                    .eq('id', orderId)
                    .single(),
                (supabase.from(itemTable) as any)
                    .select('*, products(id, sku, internal_code, internal_name, unit)')
                    .eq('order_id', orderId)
                    .order('id', { ascending: true })
            ])

            if (!active) return

            const ord: PackagingOrderData | null = orderRes.data || null
            const its: PackagingOrderItem[] = itemsRes.data || []

            setOrder(ord)
            setItems(its)

            if (ord) {
                const d = new Date(ord.created_at)
                const typeName = (Array.isArray(ord.order_types) ? ord.order_types[0]?.name : ord.order_types?.name) || ''
                const isAllocation =
                    kind === 'outbound' &&
                    (ord.type === 'Internal' ||
                        ord.code?.startsWith('PXK-CPSX') ||
                        typeName.toLowerCase().includes('cấp phát'))

                if (kind === 'inbound') {
                    setEditTitle('PHIẾU NHẬP KHO BAO BÌ - VẬT TƯ')
                } else if (isAllocation) {
                    setEditTitle('PHIẾU XUẤT CẤP PHÁT VẬT TƯ - BAO BÌ')
                } else {
                    setEditTitle('PHIẾU XUẤT KHO BAO BÌ - VẬT TƯ')
                }

                setEditDateStr(
                    `Ngày ${String(d.getDate()).padStart(2, '0')} tháng ${String(d.getMonth() + 1).padStart(2, '0')} năm ${d.getFullYear()}`
                )

                if (kind === 'inbound') {
                    setEditPartnerLabel(ord.member_name ? 'Người nộp / Bộ phận:' : 'Nhà cung cấp / Đơn vị:')
                    setEditPartnerName(ord.member_name || ord.supplier_name || 'Nội bộ')
                } else {
                    const hasMember = Boolean(ord.member_name?.trim())
                    setEditPartnerLabel(hasMember || isAllocation ? 'Người nhận / Bộ phận:' : 'Khách hàng / Đơn vị nhận:')
                    setEditPartnerName(ord.member_name?.trim() || ord.customer_name?.trim() || 'Nội bộ')
                }

                setEditWarehouse(ord.warehouse_name || '')
                setEditProductionCode(ord.production_code || '')
                setEditDescription(ord.description || '')

                const meta = ord.metadata || {}
                const vehicleParts = [meta.vehicleNumber, meta.driverName].filter(Boolean)
                setEditVehicle(vehicleParts.join(' - '))

                const planText = [meta.simplePlanCode, meta.simplePlanName].filter(Boolean).join(' — ')
                setEditPlanLabel(planText)

                // Tự động bật cột Số Lô / OEM nếu dữ liệu thực sự có giá trị
                const hasAnyBatch = its.some(it => Boolean(extractBatch(it, meta)))
                const hasAnyOem = its.some(it => Boolean(extractOem(it, meta)))
                setShowBatchCol(hasAnyBatch)
                setShowOemCol(hasAnyOem)
            }

            setLoading(false)
        }

        loadOrder()
        return () => { active = false }
    }, [orderId, kind])

    useEffect(() => {
        if (loading || companyLoading) return

        if (isBatchItem) {
            if (orderId) onBatchReady?.(orderId)
            return
        }

        if (!autoPrintParam || hasAutoPrintedRef.current || !order) return
        hasAutoPrintedRef.current = true
        const timer = setTimeout(() => {
            window.print()
        }, 400)
        return () => clearTimeout(timer)
    }, [isBatchItem, orderId, onBatchReady, autoPrintParam, loading, companyLoading, order])

    const totalQty = items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0)

    const handleDownloadImage = async () => {
        if (!printRef.current || !order) return
        setDownloadingImg(true)
        try {
            const dataUrl = await toJpeg(printRef.current, {
                quality: 0.96,
                backgroundColor: '#ffffff',
                pixelRatio: 2,
            })
            const link = document.createElement('a')
            link.download = `${kind === 'inbound' ? 'Phieu_Nhap_BaoBi' : 'Phieu_Xuat_BaoBi'}_${order.code}.jpg`
            link.href = dataUrl
            link.click()
        } catch (err) {
            console.error('Download JPG failed:', err)
            alert('Không thể xuất ảnh phiếu. Vui lòng thử lại.')
        } finally {
            setDownloadingImg(false)
        }
    }

    const handleExportExcel = async () => {
        if (!order) return
        setExportingExcel(true)
        try {
            const ExcelJS = (await import('exceljs')).default
            const wb = new ExcelJS.Workbook()
            const ws = wb.addWorksheet(kind === 'inbound' ? 'Phieu Nhap Bao Bi' : 'Phieu Xuat Bao Bi', {
                pageSetup: {
                    paperSize: printSize === 'A5' ? 11 : 9,
                    orientation: printSize === 'A5' ? 'landscape' : 'portrait',
                    fitToPage: true,
                    fitToWidth: 1,
                    fitToHeight: 0,
                },
            })

            const headers = ['STT', 'Mã hàng', 'Tên bao bì / vật tư', 'ĐVT', 'Số lượng']
            if (showBatchCol) headers.push('Số Lô')
            if (showOemCol) headers.push('Thương hiệu / OEM')
            headers.push('Ghi chú')

            const colWidths = [6, 16, 40, 10, 12]
            if (showBatchCol) colWidths.push(16)
            if (showOemCol) colWidths.push(18)
            colWidths.push(24)

            ws.columns = colWidths.map(width => ({ width }))
            const lastColLetter = String.fromCharCode(64 + headers.length)

            const r1 = ws.addRow([companyInfo?.name || 'CÔNG TY'])
            ws.mergeCells(`A${r1.number}:${lastColLetter}${r1.number}`)
            r1.font = { name: 'Times New Roman', size: 12, bold: true }

            if (companyInfo?.address) {
                const rAddr = ws.addRow([companyInfo.address])
                ws.mergeCells(`A${rAddr.number}:${lastColLetter}${rAddr.number}`)
                rAddr.font = { name: 'Times New Roman', size: 10, italic: true }
            }

            ws.addRow([])

            const rTitle = ws.addRow([editTitle])
            ws.mergeCells(`A${rTitle.number}:${lastColLetter}${rTitle.number}`)
            rTitle.font = { name: 'Times New Roman', size: 14, bold: true }
            rTitle.alignment = { horizontal: 'center', vertical: 'middle' }

            const rMeta = ws.addRow([`${editDateStr}   |   Số phiếu: ${order.code}`])
            ws.mergeCells(`A${rMeta.number}:${lastColLetter}${rMeta.number}`)
            rMeta.font = { name: 'Times New Roman', size: 11, bold: true }
            rMeta.alignment = { horizontal: 'center', vertical: 'middle' }

            ws.addRow([])

            const infoRows: Array<[string, string]> = [
                [editPartnerLabel, editPartnerName || '-'],
                [kind === 'inbound' ? 'Kho nhập:' : 'Kho xuất:', editWarehouse || '-'],
                ...(editProductionCode ? [['Lệnh sản xuất:', editProductionCode] as [string, string]] : []),
                ...(editPlanLabel ? [['Kế hoạch sản xuất:', editPlanLabel] as [string, string]] : []),
                ...(editVehicle ? [['Số xe / Tài xế:', editVehicle] as [string, string]] : []),
                ['Diễn giải / Lý do:', editDescription || '-'],
            ]

            infoRows.forEach(([label, val]) => {
                const r = ws.addRow([label, '', val])
                ws.mergeCells(`A${r.number}:B${r.number}`)
                ws.mergeCells(`C${r.number}:${lastColLetter}${r.number}`)
                r.getCell(1).font = { name: 'Times New Roman', size: 11, bold: true }
                r.getCell(3).font = { name: 'Times New Roman', size: 11 }
            })

            ws.addRow([])

            const headerRow = ws.addRow(headers)
            headerRow.height = 24
            headerRow.eachCell(cell => {
                cell.font = { name: 'Times New Roman', size: 11, bold: true }
                cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } }
                cell.border = {
                    top: { style: 'thin' }, left: { style: 'thin' },
                    bottom: { style: 'thin' }, right: { style: 'thin' }
                }
            })

            items.forEach((it, idx) => {
                const code = displayInternalCode && it.products?.internal_code
                    ? it.products.internal_code
                    : (it.products?.sku || '-')
                const name = displayInternalCode && it.products?.internal_name
                    ? it.products.internal_name
                    : (it.product_name || 'N/A')
                const displayName = it.tag ? `${name} [${it.tag}]` : name
                const rowVals: any[] = [idx + 1, code, displayName, it.unit || '-', Number(it.quantity) || 0]
                if (showBatchCol) rowVals.push(extractBatch(it, order.metadata) || '-')
                if (showOemCol) rowVals.push(extractOem(it, order.metadata) || '-')
                rowVals.push(cleanNoteText(it.note, showBatchCol, showOemCol))

                const row = ws.addRow(rowVals)
                row.eachCell((cell, colNum) => {
                    cell.font = { name: 'Times New Roman', size: 10.5 }
                    cell.alignment = {
                        horizontal: colNum === 1 || colNum === 4 || colNum === 5 ? 'center' : 'left',
                        vertical: 'middle',
                        wrapText: true
                    }
                    cell.border = {
                        top: { style: 'thin' }, left: { style: 'thin' },
                        bottom: { style: 'thin' }, right: { style: 'thin' }
                    }
                })
            })

            const totalRowVals: any[] = ['', '', 'TỔNG CỘNG', '', totalQty]
            if (showBatchCol) totalRowVals.push('')
            if (showOemCol) totalRowVals.push('')
            totalRowVals.push('')
            const totalRow = ws.addRow(totalRowVals)
            totalRow.eachCell((cell, colNum) => {
                cell.font = { name: 'Times New Roman', size: 11, bold: true }
                cell.alignment = { horizontal: colNum === 5 ? 'center' : 'right', vertical: 'middle' }
                cell.border = {
                    top: { style: 'thin' }, left: { style: 'thin' },
                    bottom: { style: 'thin' }, right: { style: 'thin' }
                }
            })

            const buffer = await wb.xlsx.writeBuffer()
            const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `${kind === 'inbound' ? 'Phieu_Nhap_BaoBi' : 'Phieu_Xuat_BaoBi'}_${order.code}.xlsx`
            a.click()
            URL.revokeObjectURL(url)
        } catch (err) {
            console.error('Export Excel failed:', err)
            alert('Không thể xuất Excel. Vui lòng thử lại.')
        } finally {
            setExportingExcel(false)
        }
    }

    if (loading || companyLoading) {
        return (
            <div className="p-10 flex items-center justify-center gap-2 text-sm text-stone-500">
                <Loader2 size={18} className="animate-spin text-teal-600" />
                Đang tải dữ liệu phiếu...
            </div>
        )
    }

    if (!order) {
        return <div className="p-10 text-center text-sm text-red-500">Không tìm thấy phiếu #{orderId}</div>
    }

    const typeName = (Array.isArray(order.order_types) ? order.order_types[0]?.name : order.order_types?.name) || ''
    const isA5 = printSize === 'A5'

    return (
        <div className={isBatchItem ? '' : 'min-h-screen bg-stone-100 print:bg-white py-5 print:py-0'}>
            {!isBatchItem && (
                <div className="max-w-4xl mx-auto mb-4 px-4 py-2.5 bg-white border border-stone-200 rounded-xl shadow-xs flex flex-wrap items-center justify-between gap-2 print:hidden">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-lg border border-teal-200">
                            <Package size={14} />
                            Mẫu Bao bì / Vật tư
                        </span>
                        <button
                            onClick={() => setLocalPrintSize(prev => prev === 'A4' ? 'A5' : 'A4')}
                            className="px-2.5 py-1.5 rounded-lg border border-stone-200 text-xs font-medium hover:bg-stone-50 cursor-pointer"
                        >
                            Khổ giấy: <strong>{printSize}</strong>
                        </button>
                        <button
                            onClick={() => setLocalDisplayInternalCode(prev => !prev)}
                            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${displayInternalCode ? 'bg-teal-50 border-teal-300 text-teal-700' : 'border-stone-200 hover:bg-stone-50'}`}
                        >
                            {displayInternalCode ? '✓ Mã nội bộ' : 'Mã nội bộ'}
                        </button>
                        <button
                            onClick={() => setShowBatchCol(prev => !prev)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${showBatchCol ? 'bg-amber-50 border-amber-300 text-amber-800' : 'border-stone-200 hover:bg-stone-50 text-stone-600'}`}
                        >
                            <Hash size={12} />
                            Cột Số Lô
                        </button>
                        <button
                            onClick={() => setShowOemCol(prev => !prev)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${showOemCol ? 'bg-purple-50 border-purple-300 text-purple-800' : 'border-stone-200 hover:bg-stone-50 text-stone-600'}`}
                        >
                            <Tag size={12} />
                            Cột OEM
                        </button>
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            onClick={handleDownloadImage}
                            disabled={downloadingImg}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-xs font-medium text-stone-700 cursor-pointer disabled:opacity-50"
                        >
                            <Download size={14} />
                            {downloadingImg ? 'Đang xuất...' : 'Tải ảnh'}
                        </button>
                        <button
                            onClick={handleExportExcel}
                            disabled={exportingExcel}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-700 cursor-pointer disabled:opacity-50"
                        >
                            <FileSpreadsheet size={14} />
                            {exportingExcel ? 'Đang xuất...' : 'Xuất Excel'}
                        </button>
                        <button
                            onClick={() => window.print()}
                            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer shadow-xs"
                        >
                            <Printer size={14} />
                            In phiếu
                        </button>
                    </div>
                </div>
            )}

            <div
                ref={printRef}
                className={`pkg-print-sheet mx-auto bg-white text-black shadow-md border border-stone-200 print:shadow-none print:border-none ${
                    isA5 ? 'w-[210mm] min-h-[147mm] px-7 py-5 text-[11px]' : 'w-[210mm] min-h-[280mm] px-10 py-8 text-[12.5px]'
                } ${isBatchItem ? (isLastBatchItem ? 'pkg-print-sheet-last' : 'pkg-print-sheet-break') : ''}`}
                style={{ fontFamily: '"Times New Roman", Times, serif' }}
            >
                {/* Header công ty & số phiếu */}
                <div className="flex items-start justify-between gap-4 border-b border-black pb-2 mb-3">
                    <div className="flex-1 min-w-0">
                        <div className={`font-bold uppercase ${isA5 ? 'text-[12px]' : 'text-[13.5px]'}`}>
                            {companyInfo?.name || 'CÔNG TY'}
                        </div>
                        {companyInfo?.address && (
                            <div className={`italic text-stone-700 ${isA5 ? 'text-[10px]' : 'text-[11px]'}`}>
                                {companyInfo.address}
                            </div>
                        )}
                        {companyInfo?.phone && (
                            <div className={`${isA5 ? 'text-[10px]' : 'text-[11px]'}`}>
                                ĐT: {companyInfo.phone}
                            </div>
                        )}
                    </div>
                    <div className="text-right shrink-0">
                        <div className="font-bold">
                            Số: <span className="font-mono">{order.code}</span>
                        </div>
                        {typeName && (
                            <div className={`${isA5 ? 'text-[10px]' : 'text-[11px]'} mt-0.5`}>
                                Loại: <strong>{typeName}</strong>
                            </div>
                        )}
                    </div>
                </div>

                {/* Tiêu đề phiếu */}
                <div className="text-center mb-3">
                    <h1 className={`font-bold uppercase tracking-wide ${isA5 ? 'text-[15px]' : 'text-[18px]'}`}>
                        <EditableText value={editTitle} onChange={setEditTitle} />
                    </h1>
                    <div className={`italic mt-0.5 ${isA5 ? 'text-[11px]' : 'text-[12px]'}`}>
                        <EditableText value={editDateStr} onChange={setEditDateStr} />
                    </div>
                </div>

                {/* Thông tin chung */}
                <div className={`grid grid-cols-2 gap-x-6 gap-y-1 mb-3 ${isA5 ? 'text-[11px]' : 'text-[12.5px]'}`}>
                    <div className="flex gap-1.5">
                        <span className="font-bold shrink-0">{editPartnerLabel}</span>
                        <EditableText value={editPartnerName} onChange={setEditPartnerName} className="font-semibold" />
                    </div>
                    <div className="flex gap-1.5">
                        <span className="font-bold shrink-0">{kind === 'inbound' ? 'Kho nhập:' : 'Kho xuất:'}</span>
                        <EditableText value={editWarehouse} onChange={setEditWarehouse} />
                    </div>

                    {editProductionCode && (
                        <div className="flex gap-1.5">
                            <span className="font-bold shrink-0">Lệnh sản xuất:</span>
                            <EditableText value={editProductionCode} onChange={setEditProductionCode} className="font-mono font-bold" />
                        </div>
                    )}

                    {editPlanLabel && (
                        <div className="flex gap-1.5">
                            <span className="font-bold shrink-0">Kế hoạch SX:</span>
                            <EditableText value={editPlanLabel} onChange={setEditPlanLabel} />
                        </div>
                    )}

                    {editVehicle && (
                        <div className="flex gap-1.5">
                            <span className="font-bold shrink-0">Số xe / Tài xế:</span>
                            <EditableText value={editVehicle} onChange={setEditVehicle} />
                        </div>
                    )}

                    <div className="col-span-2 flex gap-1.5">
                        <span className="font-bold shrink-0">Diễn giải / Lý do:</span>
                        <EditableText value={editDescription} onChange={setEditDescription} className="flex-1" />
                    </div>
                </div>

                {/* Bảng hàng hóa */}
                <table className={`w-full border-collapse border border-black ${isA5 ? 'text-[10.5px]' : 'text-[12px]'}`}>
                    <thead>
                        <tr className="bg-stone-100 print:bg-stone-100">
                            <th className="border border-black px-1.5 py-1.5 w-8 text-center">STT</th>
                            <th className="border border-black px-2 py-1.5 w-24 text-left">Mã hàng</th>
                            <th className="border border-black px-2 py-1.5 text-left">Tên bao bì / vật tư</th>
                            <th className="border border-black px-1.5 py-1.5 w-14 text-center">ĐVT</th>
                            <th className="border border-black px-1.5 py-1.5 w-16 text-center">Số lượng</th>
                            {showBatchCol && (
                                <th className="border border-black px-1.5 py-1.5 w-24 text-center">Số Lô</th>
                            )}
                            {showOemCol && (
                                <th className="border border-black px-1.5 py-1.5 w-24 text-left">Thương hiệu / OEM</th>
                            )}
                            <th className="border border-black px-2 py-1.5 w-32 text-left">Ghi chú</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((item, idx) => {
                            const sku = displayInternalCode && item.products?.internal_code
                                ? item.products.internal_code
                                : (item.products?.sku || '-')
                            const name = displayInternalCode && item.products?.internal_name
                                ? item.products.internal_name
                                : (item.product_name || 'N/A')
                            const batchVal = extractBatch(item, order.metadata)
                            const oemVal = extractOem(item, order.metadata)
                            const noteVal = cleanNoteText(item.note, showBatchCol, showOemCol)

                            return (
                                <tr key={item.id}>
                                    <td className="border border-black px-1.5 py-1 text-center">{idx + 1}</td>
                                    <td className="border border-black px-2 py-1 font-mono text-[10.5px]">{sku}</td>
                                    <td className="border border-black px-2 py-1">
                                        <span className="font-medium">{name}</span>
                                        {item.tag && (
                                            <span className="ml-1.5 text-[10px] font-mono font-bold">[{item.tag}]</span>
                                        )}
                                    </td>
                                    <td className="border border-black px-1.5 py-1 text-center">{item.unit || '-'}</td>
                                    <td className="border border-black px-1.5 py-1 text-center font-bold">
                                        {formatQuantityFull(item.quantity)}
                                    </td>
                                    {showBatchCol && (
                                        <td className="border border-black px-1.5 py-1 text-center">{batchVal || '-'}</td>
                                    )}
                                    {showOemCol && (
                                        <td className="border border-black px-1.5 py-1">{oemVal || '-'}</td>
                                    )}
                                    <td className="border border-black px-2 py-1">{noteVal}</td>
                                </tr>
                            )
                        })}
                        <tr className="font-bold bg-stone-50 print:bg-transparent">
                            <td colSpan={4} className="border border-black px-2 py-1.5 text-right uppercase">
                                Tổng cộng
                            </td>
                            <td className="border border-black px-1.5 py-1.5 text-center">
                                {formatQuantityFull(totalQty)}
                            </td>
                            {showBatchCol && <td className="border border-black px-1.5 py-1.5"></td>}
                            {showOemCol && <td className="border border-black px-1.5 py-1.5"></td>}
                            <td className="border border-black px-2 py-1.5"></td>
                        </tr>
                    </tbody>
                </table>

                {/* Khu vực chữ ký */}
                <div className={`grid grid-cols-4 gap-3 text-center ${isA5 ? 'mt-4 text-[10.5px]' : 'mt-8 text-[12px]'}`}>
                    <div>
                        <div className="font-bold">Người lập phiếu</div>
                        <div className="italic text-[10px]">(Ký, ghi rõ họ tên)</div>
                        <div className={isA5 ? 'h-12' : 'h-20'}></div>
                    </div>
                    <div>
                        <div className="font-bold">{kind === 'inbound' ? 'Người giao hàng' : 'Người nhận hàng'}</div>
                        <div className="italic text-[10px]">(Ký, ghi rõ họ tên)</div>
                        <div className={isA5 ? 'h-12' : 'h-20'}></div>
                        {editPartnerName && (
                            <div className="font-semibold">{editPartnerName}</div>
                        )}
                    </div>
                    <div>
                        <div className="font-bold">Thủ kho</div>
                        <div className="italic text-[10px]">(Ký, ghi rõ họ tên)</div>
                        <div className={isA5 ? 'h-12' : 'h-20'}></div>
                    </div>
                    <div>
                        <div className="font-bold">Quản lý / Kế toán</div>
                        <div className="italic text-[10px]">(Ký, ghi rõ họ tên)</div>
                        <div className={isA5 ? 'h-12' : 'h-20'}></div>
                    </div>
                </div>
            </div>

            {!isBatchItem && <style>{getPackagingPrintCss(printSize)}</style>}
        </div>
    )
}
