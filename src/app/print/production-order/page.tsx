'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import { Printer, Loader2, Download, FileSpreadsheet, Hash, ClipboardList } from 'lucide-react'
import { toJpeg } from 'html-to-image'
import { formatQuantityFull } from '@/lib/numberUtils'
import { usePrintCompanyInfo, CompanyInfo } from '@/hooks/usePrintCompanyInfo'
import { EditableText } from '@/components/print/PrintHelpers'
import { useUnitConversion } from '@/hooks/useUnitConversion'
import { calculateItemSpecification, isKg } from '@/lib/unitConversion'

interface ProductionOrderItem {
    id: string
    product_id: string | null
    product_name: string | null
    unit: string | null
    quantity: number
    document_quantity?: number | null
    note: string | null
    products?: {
        id: string
        sku: string | null
        internal_code?: string | null
        internal_name?: string | null
        unit: string | null
        product_units?: Array<{
            unit_id?: string
            unit_name?: string
            conversion_rate: number
        }>
    } | null
}

interface ProductionOrderData {
    id: string
    code: string
    status: string
    created_at: string
    warehouse_name: string | null
    description: string | null
    supplier_name?: string | null
    supplier_address?: string | null
    supplier_phone?: string | null
    customer_name?: string | null
    customer_address?: string | null
    customer_phone?: string | null
    metadata?: any
    system_code?: string | null
    company_id?: string | null
}

function extractItemLotCode(note?: string | null): string {
    if (!note) return ''
    const m = note.match(/Lô:\s*([^•\]]+)/i)
    return m ? m[1].trim() : ''
}

function getProductionPrintCss(printSize: 'A4' | 'A5'): string {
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
                .prod-print-sheet {
                    width: 210mm !important;
                    height: 147.5mm !important;
                    max-height: 147.5mm !important;
                    max-width: 210mm !important;
                    min-width: 210mm !important;
                    margin: 0 !important;
                    padding: 9mm 18mm 5mm 8mm !important;
                    box-sizing: border-box !important;
                    box-shadow: none !important;
                    border: none !important;
                    overflow: hidden !important;
                    page-break-inside: avoid !important;
                    break-inside: avoid !important;
                }
                .prod-print-sheet-break {
                    page-break-after: always !important;
                    break-after: page !important;
                }
                .prod-print-sheet-last {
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
                margin: 10mm 20mm 10mm 12mm !important;
            }
            html, body {
                width: 100% !important;
                margin: 0 !important;
                padding: 0 !important;
                background: white !important;
            }
            .prod-print-sheet {
                width: 100% !important;
                max-width: none !important;
                margin: 0 !important;
                padding: 0 2mm 0 0 !important;
                box-sizing: border-box !important;
                box-shadow: none !important;
                border: none !important;
            }
            .prod-print-sheet-break {
                page-break-after: always !important;
                break-after: page !important;
            }
            .prod-print-sheet-last {
                page-break-after: auto !important;
                break-after: auto !important;
            }
        }
    `
}

export default function ProductionOrderPrintPage() {
    return (
        <React.Suspense fallback={<div className="p-8 text-center text-sm text-stone-500">Đang tải mẫu in sản xuất...</div>}>
            <ProductionOrderPrintRouter />
        </React.Suspense>
    )
}

function ProductionOrderPrintRouter() {
    const searchParams = useSearchParams()
    const idsParam = searchParams.get('ids')
    const orderIds = idsParam
        ? idsParam.split(',').map(s => s.trim()).filter(Boolean)
        : []

    if (orderIds.length > 0) {
        return <BatchProductionOrderPrint orderIds={orderIds} />
    }

    return <ProductionOrderPrintContent />
}

function BatchProductionOrderPrint({ orderIds }: { orderIds: string[] }) {
    const searchParams = useSearchParams()
    const sizeParam = searchParams.get('size')?.toUpperCase() === 'A4' ? 'A4' : 'A5'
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

    const pageStyle = getProductionPrintCss(printSize)

    return (
        <div className="min-h-screen bg-stone-100 print:bg-white py-5 print:py-0 px-3 print:px-0">
            <style>{pageStyle}</style>

            {/* Thanh trạng thái & thao tác in hàng loạt (ẩn khi in) */}
            <div className="max-w-4xl mx-auto mb-4 bg-white border border-stone-200 rounded-xl p-3 shadow-xs flex flex-wrap items-center justify-between gap-2 print:hidden">
                <div className="flex flex-wrap items-center gap-2 text-xs text-stone-600">
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-violet-50 border border-violet-200 text-violet-700 font-bold">
                        <ClipboardList className="w-3.5 h-3.5" />
                        In hàng loạt Nội bộ Sản xuất
                    </span>
                    <span>
                        <strong className="text-stone-900">{orderIds.length}</strong> phiếu
                        {' • '}Khổ: <strong className="text-emerald-700">{printSize === 'A5' ? 'A5 ngang' : 'A4 đứng'}</strong>
                    </span>
                    {readyIds.size < orderIds.length ? (
                        <span className="text-amber-600 font-medium">(Đang tải {readyIds.size}/{orderIds.length}...)</span>
                    ) : (
                        <span className="text-emerald-600 font-medium">(Đã sẵn sàng)</span>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setPrintSize(prev => (prev === 'A4' ? 'A5' : 'A4'))}
                        className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-bold text-stone-700 cursor-pointer"
                    >
                        Khổ: {printSize === 'A5' ? 'A5 ngang' : 'A4 đứng'}
                    </button>

                    <button
                        type="button"
                        onClick={() => setDisplayInternalCode(v => !v)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1 cursor-pointer ${
                            displayInternalCode
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                        }`}
                    >
                        <Hash className="w-3.5 h-3.5" />
                        <span>Mã nội bộ</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => window.print()}
                        className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
                    >
                        <Printer className="w-3.5 h-3.5" />
                        <span>In tất cả ({orderIds.length})</span>
                    </button>
                </div>
            </div>

            <div className="flex flex-col items-center gap-6 print:block print:gap-0">
                {orderIds.map((id, idx) => (
                    <ProductionOrderPrintContent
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
        </div>
    )
}

interface ProductionOrderPrintContentProps {
    orderIdOverride?: string
    isBatchItem?: boolean
    isLastBatchItem?: boolean
    batchPrintSize?: 'A4' | 'A5'
    batchDisplayInternalCode?: boolean
    onBatchReady?: (id: string) => void
}

function ProductionOrderPrintContent({
    orderIdOverride,
    isBatchItem = false,
    isLastBatchItem = true,
    batchPrintSize,
    batchDisplayInternalCode,
    onBatchReady,
}: ProductionOrderPrintContentProps = {}) {
    const searchParams = useSearchParams()
    const orderId = orderIdOverride || searchParams.get('id')
    const kind = (searchParams.get('kind') === 'outbound' ? 'outbound' : 'inbound') as 'inbound' | 'outbound'
    const sizeParam = searchParams.get('size')?.toUpperCase() === 'A4' ? 'A4' : 'A5'
    const autoPrintParam = !isBatchItem && (searchParams.get('autoPrint') === '1' || searchParams.get('autoPrint') === 'true')

    const [loading, setLoading] = useState(true)
    const [order, setOrder] = useState<ProductionOrderData | null>(null)
    const [orderCompanyInfo, setOrderCompanyInfo] = useState<CompanyInfo | null>(null)
    const [items, setItems] = useState<ProductionOrderItem[]>([])
    const [unitsMap, setUnitsMap] = useState<Record<string, string>>({})
    const [localPrintSize, setLocalPrintSize] = useState<'A4' | 'A5'>(sizeParam)
    const [localDisplayInternalCode, setLocalDisplayInternalCode] = useState(false)
    const printSize = isBatchItem && batchPrintSize ? batchPrintSize : localPrintSize
    const setPrintSize = setLocalPrintSize
    const displayInternalCode = isBatchItem && batchDisplayInternalCode !== undefined ? batchDisplayInternalCode : localDisplayInternalCode
    const setDisplayInternalCode = setLocalDisplayInternalCode
    const [exportingExcel, setExportingExcel] = useState(false)
    const [downloadingImg, setDownloadingImg] = useState(false)

    // Editable fields
    const [editTitle, setEditTitle] = useState('')
    const [editDateStr, setEditDateStr] = useState('')
    const [editPartnerName, setEditPartnerName] = useState('')
    const [editWarehouse, setEditWarehouse] = useState('')
    const [editLocation, setEditLocation] = useState('')
    const [editDescription, setEditDescription] = useState('')
    const [editPlanLabel, setEditPlanLabel] = useState('')
    const [editVehicle, setEditVehicle] = useState('')
    const [sigCreator, setSigCreator] = useState('')
    const [sigDeliverer, setSigDeliverer] = useState('')
    const [sigKeeper, setSigKeeper] = useState('')
    const [sigAccountant, setSigAccountant] = useState('')

    const sigKeys = {
        creator: `print_prod_${kind}_sig_creator`,
        deliverer: `print_prod_${kind}_sig_deliverer`,
        keeper: 'print_prod_sig_keeper',
        accountant: 'print_prod_sig_accountant',
    }

    useEffect(() => {
        if (typeof window === 'undefined') return
        const readKey = (primary: string, fallback?: string) => {
            const val = localStorage.getItem(primary)
            if (val !== null) return val
            return fallback ? (localStorage.getItem(fallback) || '') : ''
        }
        setSigCreator(readKey(sigKeys.creator, `print_excel_${kind}_sign_1`))
        setSigDeliverer(readKey(sigKeys.deliverer))
        setSigKeeper(readKey(sigKeys.keeper, 'print_excel_sign_thu_kho'))
        setSigAccountant(readKey(sigKeys.accountant))

        const onSync = (e: Event) => {
            const detail = (e as CustomEvent<{ field: keyof typeof sigKeys; value: string }>).detail
            if (!detail) return
            if (detail.field === 'creator') setSigCreator(detail.value)
            if (detail.field === 'deliverer') setSigDeliverer(detail.value)
            if (detail.field === 'keeper') setSigKeeper(detail.value)
            if (detail.field === 'accountant') setSigAccountant(detail.value)
        }
        window.addEventListener('prod-print-sig-sync', onSync)
        return () => window.removeEventListener('prod-print-sig-sync', onSync)
    }, [kind])

    const updateSignature = (field: keyof typeof sigKeys, value: string) => {
        if (field === 'creator') setSigCreator(value)
        if (field === 'deliverer') setSigDeliverer(value)
        if (field === 'keeper') setSigKeeper(value)
        if (field === 'accountant') setSigAccountant(value)
        if (typeof window !== 'undefined') {
            localStorage.setItem(sigKeys[field], value)
            window.dispatchEvent(new CustomEvent('prod-print-sig-sync', { detail: { field, value } }))
        }
    }

    const printRef = useRef<HTMLDivElement>(null)
    const hasAutoPrintedRef = useRef(false)
    const { companyInfo: hookCompanyInfo, logoSrc: hookLogoSrc, loading: companyLoading } = usePrintCompanyInfo({
        orderCompanyId: order?.company_id,
        initialCompanyInfo: orderCompanyInfo,
    })
    const companyInfo = orderCompanyInfo || hookCompanyInfo
    const logoSrc = hookLogoSrc || orderCompanyInfo?.logo_url || null
    const { convertUnit, loading: conversionLoading } = useUnitConversion()

    useEffect(() => {
        if (companyInfo?.address && !editLocation) {
            setEditLocation(companyInfo.address)
        }
    }, [companyInfo])

    useEffect(() => {
        if (!orderId) {
            setLoading(false)
            return
        }
        let active = true
        async function loadOrder() {
            setLoading(true)
            try {
                const { data: unitsData } = await supabase.from('units').select('id, name')
                if (active && unitsData) {
                    const map: Record<string, string> = {}
                    unitsData.forEach((u: any) => {
                        map[u.id] = u.name
                    })
                    setUnitsMap(map)
                }

                if (kind === 'inbound') {
                    const { data: ord, error: ordErr } = await (supabase.from('inbound_orders') as any)
                        .select('*, supplier:suppliers(name)')
                        .eq('id', orderId)
                        .single()
                    if (ordErr) throw ordErr

                    const [{ data: its }, compRes] = await Promise.all([
                        (supabase.from('inbound_order_items') as any)
                            .select('*, products(id, sku, internal_code, internal_name, unit, product_units(unit_id, conversion_rate))')
                            .eq('order_id', orderId)
                            .order('id', { ascending: true }),
                        ord?.company_id
                            ? supabase.from('company_settings').select('*').eq('id', ord.company_id).maybeSingle()
                            : Promise.resolve({ data: null }),
                    ])

                    if (!active) return
                    const mapped: ProductionOrderData = {
                        ...ord,
                        supplier_name: ord?.supplier?.name || null,
                    }
                    if (compRes?.data) {
                        setOrderCompanyInfo(compRes.data as CompanyInfo)
                    }
                    setOrder(mapped)
                    setItems((its || []) as ProductionOrderItem[])
                    await hydrateEditableState(mapped, 'inbound')
                } else {
                    const { data: ord, error: ordErr } = await (supabase.from('outbound_orders') as any)
                        .select('*')
                        .eq('id', orderId)
                        .single()
                    if (ordErr) throw ordErr

                    const [{ data: its }, compRes] = await Promise.all([
                        (supabase.from('outbound_order_items') as any)
                            .select('*, products(id, sku, internal_code, internal_name, unit, product_units(unit_id, conversion_rate))')
                            .eq('order_id', orderId)
                            .order('id', { ascending: true }),
                        ord?.company_id
                            ? supabase.from('company_settings').select('*').eq('id', ord.company_id).maybeSingle()
                            : Promise.resolve({ data: null }),
                    ])

                    if (!active) return
                    if (compRes?.data) {
                        setOrderCompanyInfo(compRes.data as CompanyInfo)
                    }
                    setOrder(ord as ProductionOrderData)
                    setItems((its || []) as ProductionOrderItem[])
                    await hydrateEditableState(ord as ProductionOrderData, 'outbound')
                }
            } catch (err) {
                console.error('Error loading production order for print:', err)
            } finally {
                if (active) setLoading(false)
            }
        }

        async function hydrateEditableState(ord: ProductionOrderData, orderKind: 'inbound' | 'outbound') {
            const d = ord.created_at ? new Date(ord.created_at) : new Date()
            setEditTitle(
                orderKind === 'inbound'
                    ? 'PHIẾU NHẬP KHO NỘI BỘ (SẢN XUẤT)'
                    : 'PHIẾU XUẤT KHO NỘI BỘ (SẢN XUẤT)'
            )
            setEditDateStr(
                `Ngày ${String(d.getDate()).padStart(2, '0')} tháng ${String(d.getMonth() + 1).padStart(2, '0')} năm ${d.getFullYear()}`
            )
            setEditPartnerName(
                orderKind === 'inbound'
                    ? (ord.supplier_name || 'Nội bộ / Bộ phận sản xuất')
                    : (ord.customer_name || 'Nội bộ / Bộ phận sản xuất')
            )
            setEditWarehouse(ord.warehouse_name || '')
            setEditDescription(ord.description || '')
            const meta = ord.metadata || {}
            const vehicleParts = [meta.vehicleNumber, meta.driverName].filter(Boolean)
            setEditVehicle(vehicleParts.join(' - '))

            let pCode = meta.simplePlanCode || ''
            let pName = meta.simplePlanName || ''

            if (meta.simplePlanId) {
                const { data: pRow } = await (supabase.from('simple_production_plans') as any)
                    .select('code, name')
                    .eq('id', meta.simplePlanId)
                    .maybeSingle()
                if (pRow) {
                    pCode = pRow.code || pCode
                    pName = pRow.name || pName
                }
            }

            if (pCode || pName) {
                setEditPlanLabel([pCode, pName].filter(Boolean).join(' — '))
            } else {
                setEditPlanLabel('')
            }
        }

        loadOrder()
        return () => { active = false }
    }, [orderId, kind])

    useEffect(() => {
        if (loading || companyLoading || conversionLoading) return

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
    }, [isBatchItem, orderId, onBatchReady, autoPrintParam, loading, companyLoading, conversionLoading, order])

    const targetUnit: string = order?.metadata?.targetUnit || ''

    const computeConversion = (item: ProductionOrderItem): { qty: number | null; unitLabel: string } => {
        const productSource = item.products || null
        if (targetUnit && item.quantity && item.unit && productSource) {
            const res = convertUnit(
                productSource.id || item.product_id || null,
                item.unit,
                targetUnit,
                item.quantity,
                productSource.unit || null
            )
            if (res !== null && Number.isFinite(res)) {
                return { qty: res, unitLabel: targetUnit }
            }
        }
        const spec = calculateItemSpecification(item.unit, item.quantity, productSource, unitsMap)
        const baseRaw = (productSource?.unit || 'Kg').trim()
        const baseLabel = isKg(baseRaw) ? 'Kg' : (baseRaw || 'Kg')
        return {
            qty: Number.isFinite(spec.convertedQty) ? spec.convertedQty : null,
            unitLabel: baseLabel,
        }
    }

    const totalQty = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0)
    const itemConversions = items.map(it => computeConversion(it))
    const totalConverted = itemConversions.reduce((s, c) => s + (c.qty || 0), 0)
    const distinctConvUnits = Array.from(
        new Set(itemConversions.map(c => c.unitLabel).filter(Boolean))
    )
    const commonConvUnit = targetUnit || (distinctConvUnits.length === 1 ? distinctConvUnits[0] : '')
    const convColumnHeader = commonConvUnit ? `Quy đổi (${commonConvUnit})` : 'Quy đổi'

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
            link.download = `${kind === 'inbound' ? 'Phieu_Nhap_SX' : 'Phieu_Xuat_SX'}_${order.code}.jpg`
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
            const ws = wb.addWorksheet(kind === 'inbound' ? 'Phieu Nhap SX' : 'Phieu Xuat SX', {
                pageSetup: {
                    paperSize: printSize === 'A5' ? 11 : 9,
                    orientation: printSize === 'A5' ? 'landscape' : 'portrait',
                    fitToPage: true,
                    fitToWidth: 1,
                    fitToHeight: 0,
                },
            })

            const lastColLetter = 'F'

            ws.columns = [
                { width: 6 },
                { width: 46 },
                { width: 18 },
                { width: 15 },
                { width: 13 },
                { width: 16 },
            ]

            // 1. Tiêu đề công ty
            const r1 = ws.addRow([companyInfo?.name || 'CÔNG TY'])
            ws.mergeCells(`A${r1.number}:${lastColLetter}${r1.number}`)
            r1.font = { name: 'Times New Roman', size: 12, bold: true }

            if (companyInfo?.address) {
                const rAddr = ws.addRow([companyInfo.address])
                ws.mergeCells(`A${rAddr.number}:${lastColLetter}${rAddr.number}`)
                rAddr.font = { name: 'Times New Roman', size: 10, italic: true }
            }

            ws.addRow([])

            // 2. Tên phiếu & ngày tháng
            const rTitle = ws.addRow([editTitle])
            ws.mergeCells(`A${rTitle.number}:${lastColLetter}${rTitle.number}`)
            rTitle.font = { name: 'Times New Roman', size: 15, bold: true }
            rTitle.alignment = { horizontal: 'center', vertical: 'middle' }

            const rMeta = ws.addRow([`${editDateStr}   |   Số phiếu: ${order.code}`])
            ws.mergeCells(`A${rMeta.number}:${lastColLetter}${rMeta.number}`)
            rMeta.font = { name: 'Times New Roman', size: 12, bold: true }
            rMeta.alignment = { horizontal: 'center', vertical: 'middle' }

            ws.addRow([])

            // 3. Thông tin chung + Kế hoạch Sản xuất
            const infoRows: Array<[string, string]> = [
                [kind === 'inbound' ? 'Đơn vị / Nhà cung cấp:' : 'Khách hàng / Bộ phận nhận:', editPartnerName || '-'],
                ['Kế hoạch Sản xuất:', editPlanLabel || '(Không liên kết)'],
                [kind === 'inbound' ? 'Kho nhập:' : 'Kho xuất:', editWarehouse || '-'],
                ...(editLocation ? [['Địa chỉ:', editLocation] as [string, string]] : []),
                ...(editVehicle ? [['Số xe / Tài xế:', editVehicle] as [string, string]] : []),
                ['Diễn giải / Lý do:', editDescription || '-'],
            ]

            infoRows.forEach(([label, val]) => {
                const r = ws.addRow([label, '', val])
                ws.mergeCells(`A${r.number}:B${r.number}`)
                ws.mergeCells(`C${r.number}:${lastColLetter}${r.number}`)
                r.getCell(1).font = { name: 'Times New Roman', size: 11, bold: true }
                r.getCell(3).font = {
                    name: 'Times New Roman',
                    size: 11,
                    bold: label.includes('Kế hoạch') || label.includes('Mã lô'),
                }
            })

            ws.addRow([])

            // 4. Header bảng hàng hóa (6 cột: STT | Tên SP / Mã SP | Số Lô | ĐVT | Số lượng | Quy đổi)
            const headers = ['STT', 'Tên sản phẩm / Mã SP', 'Số Lô', 'ĐVT', 'Số lượng', convColumnHeader]

            const headerRow = ws.addRow(headers)
            headerRow.height = 24
            headerRow.eachCell(cell => {
                cell.font = { name: 'Times New Roman', size: 11, bold: true }
                cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } }
                cell.border = {
                    top: { style: 'thin' },
                    left: { style: 'thin' },
                    bottom: { style: 'thin' },
                    right: { style: 'thin' },
                }
            })

            // 5. Dữ liệu từng dòng hàng hóa
            items.forEach((it, idx) => {
                const codeStr =
                    displayInternalCode && it.products?.internal_code
                        ? it.products.internal_code
                        : (it.products?.sku || '')
                const nameStr =
                    displayInternalCode && it.products?.internal_name
                        ? it.products.internal_name
                        : (it.product_name || '')
                const combinedProduct = codeStr ? `${nameStr} / ${codeStr}` : nameStr
                const lotStr = extractItemLotCode(it.note)
                const conv = itemConversions[idx]
                const convCellVal =
                    conv?.qty !== null && conv?.qty !== undefined
                        ? commonConvUnit
                            ? Number(conv.qty)
                            : `${formatQuantityFull(conv.qty)} ${conv.unitLabel}`
                        : ''

                const rowVals = [idx + 1, combinedProduct, lotStr, it.unit || '', Number(it.quantity) || 0, convCellVal]

                const row = ws.addRow(rowVals)
                row.eachCell((cell, colNum) => {
                    cell.font = {
                        name: 'Times New Roman',
                        size: 11,
                        bold: colNum === 3 && Boolean(lotStr),
                    }
                    cell.alignment = {
                        horizontal: colNum === 1 || colNum === 3 || colNum === 4 ? 'center' : colNum === 5 || colNum === 6 ? 'right' : 'left',
                        vertical: 'middle',
                        wrapText: true,
                    }
                    cell.border = {
                        top: { style: 'thin' },
                        left: { style: 'thin' },
                        bottom: { style: 'thin' },
                        right: { style: 'thin' },
                    }
                })
            })

            // 6. Dòng Tổng cộng
            const totalConvDisplay = commonConvUnit
                ? totalConverted
                : totalConverted > 0
                    ? formatQuantityFull(totalConverted)
                    : ''
            const tRow = ws.addRow(['', `TỔNG CỘNG (${items.length} dòng)`, '', '', totalQty, totalConvDisplay])
            tRow.height = 22
            tRow.eachCell((cell, colNum) => {
                cell.font = { name: 'Times New Roman', size: 11, bold: true }
                cell.alignment = {
                    horizontal: colNum === 2 ? 'center' : colNum === 5 || colNum === 6 ? 'right' : 'left',
                    vertical: 'middle',
                }
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAFA' } }
                cell.border = {
                    top: { style: 'thin' },
                    left: { style: 'thin' },
                    bottom: { style: 'thin' },
                    right: { style: 'thin' },
                }
            })

            ws.addRow([])
            ws.addRow([])

            // 7. Chữ ký
            const sigRow = ws.addRow(['Người lập phiếu', '', 'Người giao / nhận', 'Thủ kho', 'Phụ trách sản xuất', ''])
            ws.mergeCells(`A${sigRow.number}:B${sigRow.number}`)
            ws.mergeCells(`E${sigRow.number}:F${sigRow.number}`)
            sigRow.eachCell(cell => {
                cell.font = { name: 'Times New Roman', size: 11, bold: true }
                cell.alignment = { horizontal: 'center', vertical: 'middle' }
            })

            const buffer = await wb.xlsx.writeBuffer()
            const blob = new Blob([buffer], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `${kind === 'inbound' ? 'Phieu_Nhap_SX' : 'Phieu_Xuat_SX'}_${order.code}.xlsx`
            a.click()
            URL.revokeObjectURL(url)
        } catch (err) {
            console.error('Export Excel error:', err)
            alert('Lỗi xuất file Excel. Vui lòng thử lại.')
        } finally {
            setExportingExcel(false)
        }
    }

    if (loading) {
        if (isBatchItem) {
            return (
                <div className="max-w-[210mm] mx-auto bg-white p-6 rounded shadow-xs flex items-center justify-center text-stone-500 gap-2 text-xs print:hidden">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang tải phiếu...</span>
                </div>
            )
        }
        return (
            <div className="min-h-screen flex items-center justify-center bg-stone-100 text-stone-600 gap-2 text-sm">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Đang tải phiếu in phiên bản sản xuất...</span>
            </div>
        )
    }

    if (!order) {
        if (isBatchItem) return null
        return (
            <div className="min-h-screen flex items-center justify-center bg-stone-100 text-stone-500 text-sm">
                Không tìm thấy phiếu cần in.
            </div>
        )
    }

    const pageStyle = getProductionPrintCss(printSize)

    const sheetClassName = `prod-print-sheet ${
        isBatchItem ? (isLastBatchItem ? 'prod-print-sheet-last' : 'prod-print-sheet-break') : 'prod-print-sheet-last'
    } mx-auto bg-white text-black font-bold shadow-md print:shadow-none ${
        printSize === 'A5'
            ? 'w-full max-w-[210mm] p-4 sm:p-5 text-[11px]'
            : 'w-full max-w-[210mm] p-6 sm:p-8 text-[13px]'
    }`

    return (
        <div className={isBatchItem ? 'contents' : 'min-h-screen bg-stone-100 print:bg-white py-5 print:py-0 px-3 print:px-0'}>
            {!isBatchItem && <style>{pageStyle}</style>}

            {/* Thanh thao tác (ẩn khi in) */}
            {!isBatchItem && (
            <div className="max-w-4xl mx-auto mb-4 bg-white border border-stone-200 rounded-xl p-3 shadow-xs flex flex-wrap items-center justify-between gap-2 print:hidden">
                <div className="flex items-center gap-2 text-xs text-stone-600">
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-violet-50 border border-violet-200 text-violet-700 font-bold">
                        <ClipboardList className="w-3.5 h-3.5" />
                        Mẫu Nội bộ Sản xuất
                    </span>
                    <span className="font-mono font-bold text-stone-800">{order.code}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setPrintSize(prev => (prev === 'A4' ? 'A5' : 'A4'))}
                        className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-bold text-stone-700"
                    >
                        Khổ: {printSize === 'A5' ? 'A5 ngang' : 'A4 đứng'}
                    </button>

                    <button
                        type="button"
                        onClick={() => setDisplayInternalCode(v => !v)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1 ${
                            displayInternalCode
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                        }`}
                    >
                        <Hash className="w-3.5 h-3.5" />
                        <span>Mã nội bộ</span>
                    </button>

                    <button
                        type="button"
                        disabled={exportingExcel}
                        onClick={handleExportExcel}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                    >
                        {exportingExcel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
                        <span>Xuất Excel</span>
                    </button>

                    <button
                        type="button"
                        disabled={downloadingImg}
                        onClick={handleDownloadImage}
                        className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                    >
                        {downloadingImg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                        <span>Tải ảnh</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => window.print()}
                        className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
                    >
                        <Printer className="w-3.5 h-3.5" />
                        <span>In phiếu</span>
                    </button>
                </div>
            </div>
            )}

            {/* Khung tờ phiếu in */}
            <div
                ref={printRef}
                className={sheetClassName}
                style={{ fontFamily: '"Times New Roman", Times, serif' }}
            >
                {/* Header công ty */}
                <div className="flex items-start justify-between gap-4 border-b border-black/40 pb-2.5 mb-3">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div className="shrink-0">
                            {logoSrc || companyInfo?.logo_url ? (
                                <img
                                    src={logoSrc || companyInfo?.logo_url || ''}
                                    alt="Logo"
                                    className={printSize === 'A5' ? 'h-12 w-auto object-contain' : 'h-14 w-auto object-contain'}
                                />
                            ) : (
                                <div className={`${printSize === 'A5' ? 'h-12 w-12 text-lg' : 'h-14 w-14 text-xl'} bg-orange-500 rounded-lg flex items-center justify-center text-white font-bold`}>
                                    {companyInfo?.short_name?.[0] || 'C'}
                                </div>
                            )}
                        </div>
                        <div className="flex flex-col justify-center gap-0.5 min-w-0 flex-1">
                            <div className={`text-black font-bold uppercase leading-tight ${printSize === 'A5' ? 'text-[12.5px]' : 'text-sm'}`}>
                                {companyInfo?.name || 'CÔNG TY'}
                            </div>
                            {companyInfo?.address && (
                                <div className={`font-bold text-black leading-tight ${printSize === 'A5' ? 'text-[10.5px]' : 'text-xs'}`}>
                                    Địa chỉ: {companyInfo.address}
                                </div>
                            )}
                            <div className={`font-bold text-black leading-tight ${printSize === 'A5' ? 'text-[10.5px]' : 'text-xs'}`}>
                                {companyInfo?.email && `Email: ${companyInfo.email}`}
                                {companyInfo?.email && companyInfo?.phone && <span className="mx-1.5">|</span>}
                                {companyInfo?.phone && `ĐT: ${companyInfo.phone}`}
                            </div>
                        </div>
                    </div>
                    <div className="text-right shrink-0 space-y-0.5">
                        <div className="text-xs font-bold uppercase text-black">
                            Mẫu nội bộ sản xuất
                        </div>
                        <div className="font-mono font-bold text-sm text-black">
                            Số: {order.code}
                        </div>
                    </div>
                </div>

                {/* Tiêu đề phiếu */}
                <div className="text-center mb-3">
                    <h1 className={`${printSize === 'A5' ? 'text-lg' : 'text-2xl'} font-bold uppercase tracking-wide`}>
                        <EditableText value={editTitle} onChange={setEditTitle} className="w-full text-center font-bold uppercase" />
                    </h1>
                    <div className={`${printSize === 'A5' ? 'text-sm' : 'text-base'} font-bold text-black mt-0.5`}>
                        <EditableText value={editDateStr} onChange={setEditDateStr} className="w-full text-center font-bold text-black" />
                    </div>
                </div>

                {/* Thông tin chung & Kế hoạch Sản xuất */}
                <div className="grid grid-cols-1 sm:grid-cols-[35%_1fr] print:grid-cols-[35%_1fr] gap-x-4 gap-y-1.5 mb-3">
                    <div className="flex gap-1.5">
                        <span className="font-bold shrink-0">
                            {kind === 'inbound' ? 'Đơn vị / NCC:' : 'Khách hàng / Bộ phận:'}
                        </span>
                        <EditableText value={editPartnerName} onChange={setEditPartnerName} className="flex-1 min-w-0 font-bold text-black" />
                    </div>

                    <div className="flex gap-1.5">
                        <span className="font-bold shrink-0">Kế hoạch Sản xuất:</span>
                        <EditableText
                            value={editPlanLabel || '(Chưa gắn kế hoạch)'}
                            onChange={setEditPlanLabel}
                            className="flex-1 min-w-0 font-bold text-black"
                        />
                    </div>

                    <div className="flex gap-1.5">
                        <span className="font-bold shrink-0">
                            {kind === 'inbound' ? 'Kho nhập:' : 'Kho xuất:'}
                        </span>
                        <EditableText value={editWarehouse} onChange={setEditWarehouse} className="flex-1 min-w-0 font-bold text-black" />
                    </div>

                    <div className="flex items-baseline gap-1.5 min-w-0">
                        <span className="font-bold shrink-0">Địa chỉ:</span>
                        <input
                            type="text"
                            value={editLocation}
                            onChange={(e) => setEditLocation(e.target.value)}
                            className="print:hidden flex-1 min-w-0 font-bold text-black bg-transparent border-b border-dashed border-gray-300 focus:border-blue-500 focus:outline-none"
                        />
                        <span className="hidden print:inline flex-1 font-bold text-black break-words whitespace-normal">
                            {editLocation || '\u00A0'}
                        </span>
                    </div>

                    {editVehicle && (
                        <div className="flex gap-1.5">
                            <span className="font-bold shrink-0">Số xe / Tài xế:</span>
                            <EditableText value={editVehicle} onChange={setEditVehicle} className="flex-1 min-w-0 font-bold text-black" />
                        </div>
                    )}

                    <div className={`flex gap-1.5 ${editVehicle ? '' : 'sm:col-span-2 print:col-span-2'}`}>
                        <span className="font-bold shrink-0">Diễn giải:</span>
                        <EditableText value={editDescription || '-'} onChange={setEditDescription} className="flex-1 min-w-0 font-bold text-black" />
                    </div>
                </div>

                {/* Bảng chi tiết hàng hóa (6 cột gọn cho A5: STT | Tên SP / Mã SP | Số Lô | ĐVT | Số lượng | Quy đổi) */}
                <table className="w-full border-collapse border border-black mb-4">
                    <thead>
                        <tr className="bg-stone-100 print:bg-stone-100">
                            <th className="border border-black px-1.5 py-1.5 text-center w-9">STT</th>
                            <th className="border border-black px-2 py-1.5 text-left">Tên sản phẩm / Mã SP</th>
                            <th className="border border-black px-2 py-1.5 text-center w-28">Số Lô</th>
                            <th className="border border-black px-1.5 py-1.5 text-center w-24">ĐVT</th>
                            <th className="border border-black px-2 py-1.5 text-right w-20">Số lượng</th>
                            <th className="border border-black px-2 py-1.5 text-right w-24">
                                {convColumnHeader}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((item, idx) => {
                            const skuText =
                                displayInternalCode && item.products?.internal_code
                                    ? item.products.internal_code
                                    : (item.products?.sku || '')
                            const nameText =
                                displayInternalCode && item.products?.internal_name
                                    ? item.products.internal_name
                                    : (item.product_name || 'N/A')
                            const lotText = extractItemLotCode(item.note)
                            const conv = itemConversions[idx]
                            const convDisplay =
                                conv?.qty !== null && conv?.qty !== undefined
                                    ? commonConvUnit
                                        ? formatQuantityFull(conv.qty)
                                        : `${formatQuantityFull(conv.qty)} ${conv.unitLabel}`
                                    : '-'

                            return (
                                <tr key={item.id || idx}>
                                    <td className="border border-black px-1.5 py-1.5 text-center font-bold">{idx + 1}</td>
                                    <td className="border border-black px-2 py-1.5 font-bold">
                                        <span className="font-bold">{nameText}</span>
                                        {skuText && (
                                            <span className="font-mono text-[10.5px] font-bold text-black">
                                                {' / '}{skuText}
                                            </span>
                                        )}
                                    </td>
                                    <td className="border border-black px-2 py-1.5 text-center font-mono font-bold">
                                        {lotText || '-'}
                                    </td>
                                    <td className="border border-black px-1.5 py-1.5 text-center font-bold">{item.unit || '-'}</td>
                                    <td className="border border-black px-2 py-1.5 text-right font-bold tabular-nums">
                                        {formatQuantityFull(item.quantity)}
                                    </td>
                                    <td className="border border-black px-2 py-1.5 text-right font-bold tabular-nums">
                                        {convDisplay}
                                    </td>
                                </tr>
                            )
                        })}
                        <tr className="font-bold bg-stone-50 print:bg-transparent">
                            <td colSpan={4} className="border border-black px-2 py-1.5 text-center uppercase">
                                Tổng cộng ({items.length} dòng)
                            </td>
                            <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                                {formatQuantityFull(totalQty)}
                            </td>
                            <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                                {totalConverted > 0
                                    ? commonConvUnit
                                        ? formatQuantityFull(totalConverted)
                                        : formatQuantityFull(totalConverted)
                                    : '-'}
                            </td>
                        </tr>
                    </tbody>
                </table>

                {/* 4 ô chữ ký */}
                <div className="grid grid-cols-4 gap-4 text-center pt-2">
                    <div className="space-y-12">
                        <div>
                            <div className="font-bold">Người lập phiếu</div>
                            <div className="text-xs font-bold text-black">(Ký, họ tên)</div>
                        </div>
                        <div className="text-xs font-bold">
                            <EditableText value={sigCreator} onChange={(v) => updateSignature('creator', v)} placeholder="...................." className="w-full text-center font-bold text-black" />
                        </div>
                    </div>
                    <div className="space-y-12">
                        <div>
                            <div className="font-bold">{kind === 'inbound' ? 'Người giao hàng' : 'Người nhận hàng'}</div>
                            <div className="text-xs font-bold text-black">(Ký, họ tên)</div>
                        </div>
                        <div className="text-xs font-bold">
                            <EditableText value={sigDeliverer} onChange={(v) => updateSignature('deliverer', v)} placeholder="...................." className="w-full text-center font-bold text-black" />
                        </div>
                    </div>
                    <div className="space-y-12">
                        <div>
                            <div className="font-bold">Thủ kho</div>
                            <div className="text-xs font-bold text-black">(Ký, họ tên)</div>
                        </div>
                        <div className="text-xs font-bold">
                            <EditableText value={sigKeeper} onChange={(v) => updateSignature('keeper', v)} placeholder="...................." className="w-full text-center font-bold text-black" />
                        </div>
                    </div>
                    <div className="space-y-12">
                        <div>
                            <div className="font-bold">Phụ trách sản xuất</div>
                            <div className="text-xs font-bold text-black">(Ký, họ tên)</div>
                        </div>
                        <div className="text-xs font-bold">
                            <EditableText value={sigAccountant} onChange={(v) => updateSignature('accountant', v)} placeholder="...................." className="w-full text-center font-bold text-black" />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}
