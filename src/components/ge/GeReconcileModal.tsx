'use client'

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { useToast } from '@/components/ui/ToastProvider'
import { useUnitConversion } from '@/hooks/useUnitConversion'
import { parseGeExcelBuffer, ParsedGeExcelReport } from '@/lib/geExcelParser'
import { format } from 'date-fns'
import ExcelJS from 'exceljs'
import {
    X,
    Upload,
    FileSpreadsheet,
    CheckCircle2,
    AlertTriangle,
    Search,
    Download,
    RefreshCw,
    ChevronDown,
    ChevronUp,
    Tag,
    Loader2,
    Scale,
    ArrowDownToLine,
    ArrowUpFromLine,
} from 'lucide-react'

export type GeDirection = 'inbound' | 'outbound'

export interface ProductSuggestion {
    id: string
    sku: string | null
    name: string
    aliases: string | null
    internal_code: string | null
    internal_name: string | null
}

interface GeReconcileModalProps {
    direction: GeDirection
    systemType: string
    defaultStartDate: string
    defaultEndDate: string
    productsList: ProductSuggestion[]
    onClose: () => void
}

interface WmsOrderContribution {
    orderId: string
    orderCode: string
    createdAt: string
    status: string
    quantity: number
    unit: string
    kg: number
}

interface WmsSkuAggregate {
    sku: string
    name: string
    unit: string
    aliases: string | null
    internalCode: string | null
    internalName: string | null
    totalKg: number
    orders: WmsOrderContribution[]
}

type ReconcileStatus = 'matched' | 'diff' | 'wms_only' | 'ge_only' | 'zero'

interface ReconcileRow {
    sku: string
    name: string
    unit: string
    aliases: string | null
    internalCode: string | null
    internalName: string | null
    wmsKg: number
    geQty: number
    diff: number // wmsKg - geQty
    status: ReconcileStatus
    orders: WmsOrderContribution[]
}

function removeAccents(str: string): string {
    return (str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase()
}

function isKgUnit(unit?: string | null): boolean {
    const u = (unit || '').trim().toLowerCase()
    return u === 'kg' || u === 'kilogram' || u === 'kgs'
}

function extractKgFromUnitName(unit?: string | null): number {
    if (!unit) return 0
    const match = unit.match(/\(?\s*(\d+(?:[.,]\d+)?)\s*k?g\s*\)?/i)
    if (!match) return 0
    const val = parseFloat(match[1].replace(',', '.'))
    return Number.isFinite(val) && val > 0 ? val : 0
}

function formatNum(n: number): string {
    return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 }).format(n)
}

const STATUS_BADGE: Record<ReconcileStatus, { label: string; badgeClass: string; dotClass: string }> = {
    matched: {
        label: 'Khớp',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
        dotClass: 'bg-emerald-500',
    },
    diff: {
        label: 'Lệch SL',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
        dotClass: 'bg-amber-500',
    },
    wms_only: {
        label: 'Chỉ có WMS',
        badgeClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
        dotClass: 'bg-rose-500',
    },
    ge_only: {
        label: 'Chỉ có GE',
        badgeClass: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800',
        dotClass: 'bg-violet-500',
    },
    zero: {
        label: 'Không phát sinh',
        badgeClass: 'bg-stone-100 text-stone-500 border-stone-200 dark:bg-stone-800 dark:text-stone-400 dark:border-stone-700',
        dotClass: 'bg-stone-400',
    },
}

export default function GeReconcileModal({
    direction,
    systemType,
    defaultStartDate,
    defaultEndDate,
    productsList,
    onClose,
}: GeReconcileModalProps) {
    const { showToast } = useToast()
    const { convertUnit } = useUnitConversion()
    const isInbound = direction === 'inbound'

    const fileInputRef = useRef<HTMLInputElement>(null)
    const searchWrapRef = useRef<HTMLDivElement>(null)

    const [parsedReport, setParsedReport] = useState<ParsedGeExcelReport | null>(null)
    const [isDragging, setIsDragging] = useState(false)
    const [parsing, setParsing] = useState(false)

    // Date range & WMS query options
    const [startDate, setStartDate] = useState(defaultStartDate)
    const [endDate, setEndDate] = useState(defaultEndDate)
    const [onlyCompleted, setOnlyCompleted] = useState(true)
    const [loadingWms, setLoadingWms] = useState(false)
    const [wmsOrdersCount, setWmsOrdersCount] = useState(0)
    const [wmsAggMap, setWmsAggMap] = useState<Record<string, WmsSkuAggregate>>({})

    // Filter & UI state
    const [statusFilter, setStatusFilter] = useState<'all_active' | ReconcileStatus>('all_active')
    const [showZeroRows, setShowZeroRows] = useState(false)
    const [searchQuery, setSearchQuery] = useState('')
    const [showSuggestions, setShowSuggestions] = useState(false)
    const [expandedSkus, setExpandedSkus] = useState<Set<string>>(new Set())

    // Build product metadata map by SKU (uppercase) for alias lookup
    const productBySku = useMemo(() => {
        const map = new Map<string, ProductSuggestion>()
        for (const p of productsList) {
            if (p.sku) map.set(p.sku.trim().toUpperCase(), p)
            if (p.internal_code) {
                const k = p.internal_code.trim().toUpperCase()
                if (!map.has(k)) map.set(k, p)
            }
        }
        return map
    }, [productsList])

    useEffect(() => {
        const handleOutside = (e: MouseEvent) => {
            if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
                setShowSuggestions(false)
            }
        }
        const handleEsc = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose()
        }
        document.addEventListener('mousedown', handleOutside)
        window.addEventListener('keydown', handleEsc)
        return () => {
            document.removeEventListener('mousedown', handleOutside)
            window.removeEventListener('keydown', handleEsc)
        }
    }, [onClose])

    const fetchWmsData = useCallback(
        async (fromDate: string, toDate: string, completedOnly: boolean) => {
            if (!systemType) return
            setLoadingWms(true)
            try {
                const tableName = isInbound ? 'inbound_orders' : 'outbound_orders'
                const itemsSelect = isInbound
                    ? `items:inbound_order_items(id, product_id, product_name, quantity, unit, conversion_rate, products(id, sku, name, internal_code, internal_name, unit, weight_kg, aliases))`
                    : `items:outbound_order_items(id, product_id, product_name, quantity, unit, conversion_rate, products(id, sku, name, internal_code, internal_name, unit, weight_kg, aliases))`

                const PAGE = 500
                let from = 0
                const allOrders: any[] = []

                while (true) {
                    let query = (supabase.from(tableName) as any)
                        .select(`id, code, status, created_at, ${itemsSelect}`)
                        .eq('system_code', systemType)
                        .neq('status', 'Cancelled')
                        .order('created_at', { ascending: false })
                        .range(from, from + PAGE - 1)

                    if (completedOnly) {
                        query = query.eq('status', 'Completed')
                    }
                    if (fromDate) {
                        query = query.gte('created_at', new Date(`${fromDate}T00:00:00`).toISOString())
                    }
                    if (toDate) {
                        query = query.lte('created_at', new Date(`${toDate}T23:59:59.999`).toISOString())
                    }

                    const { data, error } = await query
                    if (error) throw error
                    const batch = data || []
                    allOrders.push(...batch)
                    if (batch.length < PAGE) break
                    from += PAGE
                }

                setWmsOrdersCount(allOrders.length)

                const agg: Record<string, WmsSkuAggregate> = {}

                for (const order of allOrders) {
                    const items: any[] = order.items || []
                    for (const item of items) {
                        const qty = Number(item.quantity) || 0
                        if (qty === 0) continue

                        const rawSku = (item.products?.sku || item.products?.internal_code || '').trim()
                        if (!rawSku) continue
                        const key = rawSku.toUpperCase()
                        const unit = (item.unit || item.products?.unit || '').trim()

                        let kgVal = qty
                        if (!isKgUnit(unit)) {
                            const converted = convertUnit(
                                item.product_id || item.products?.id || null,
                                unit,
                                'Kg',
                                qty,
                                item.products?.unit || null
                            )
                            if (Number.isFinite(converted) && converted > 0 && (converted !== qty || extractKgFromUnitName(unit) === 1)) {
                                kgVal = converted
                            } else {
                                const rate = Number(item.conversion_rate) || 0
                                const weightKg = Number(item.products?.weight_kg) || 0
                                const nameKg = extractKgFromUnitName(unit)
                                const effRate = rate > 0 && rate !== 1 ? rate : weightKg > 0 ? weightKg : nameKg > 0 ? nameKg : 1
                                kgVal = qty * effRate
                            }
                        }
                        kgVal = Math.round(kgVal * 1000) / 1000

                        if (!agg[key]) {
                            agg[key] = {
                                sku: rawSku,
                                name: item.products?.name || item.product_name || rawSku,
                                unit: 'Kg',
                                aliases: item.products?.aliases || null,
                                internalCode: item.products?.internal_code || null,
                                internalName: item.products?.internal_name || null,
                                totalKg: 0,
                                orders: [],
                            }
                        }

                        agg[key].totalKg = Math.round((agg[key].totalKg + kgVal) * 1000) / 1000
                        agg[key].orders.push({
                            orderId: order.id,
                            orderCode: order.code,
                            createdAt: order.created_at,
                            status: order.status,
                            quantity: qty,
                            unit: unit || 'Kg',
                            kg: kgVal,
                        })
                    }
                }

                setWmsAggMap(agg)
            } catch (err: any) {
                showToast('Lỗi tải dữ liệu WMS để đối chiếu: ' + (err?.message || 'Không xác định'), 'error')
            } finally {
                setLoadingWms(false)
            }
        },
        [systemType, isInbound, convertUnit, showToast]
    )

    // Re-fetch WMS when report is loaded or date/status filter changes
    useEffect(() => {
        if (!parsedReport) return
        fetchWmsData(startDate, endDate, onlyCompleted)
    }, [parsedReport, startDate, endDate, onlyCompleted, fetchWmsData])

    const handleFileSelected = async (file: File) => {
        const lower = file.name.toLowerCase()
        if (!lower.endsWith('.xls') && !lower.endsWith('.xlsx')) {
            showToast('Vui lòng chọn file Excel xuất từ GE (.xls hoặc .xlsx)', 'warning')
            return
        }
        setParsing(true)
        try {
            const buffer = await file.arrayBuffer()
            const parsed = parseGeExcelBuffer(buffer, file.name)
            if (parsed.items.length === 0) {
                showToast('Không đọc được dòng hàng hóa nào trong file GE', 'warning')
                return
            }
            if (parsed.periodStart && parsed.periodEnd) {
                setStartDate(parsed.periodStart)
                setEndDate(parsed.periodEnd)
            }
            setParsedReport(parsed)
            setStatusFilter('all_active')
            setExpandedSkus(new Set())
            showToast(
                `Đã đọc ${parsed.items.length} mã hàng từ file GE${parsed.periodLabel ? ` (${parsed.periodLabel})` : ''}`,
                'success'
            )
        } catch (err: any) {
            showToast('Lỗi đọc file GE: ' + (err?.message || 'Không xác định'), 'error')
        } finally {
            setParsing(false)
            if (fileInputRef.current) fileInputRef.current.value = ''
        }
    }

    // Merge GE items and WMS aggregates by SKU
    const allRows = useMemo<ReconcileRow[]>(() => {
        if (!parsedReport) return []
        const geByKey = new Map<string, (typeof parsedReport.items)[number]>()
        for (const it of parsedReport.items) {
            geByKey.set(it.sku.trim().toUpperCase(), it)
        }

        const allKeys = new Set<string>([...geByKey.keys(), ...Object.keys(wmsAggMap)])
        const rows: ReconcileRow[] = []

        for (const key of allKeys) {
            const geItem = geByKey.get(key)
            const wmsItem = wmsAggMap[key]
            const prodMeta = productBySku.get(key)

            const geQty = geItem ? (isInbound ? geItem.inboundQty : geItem.outboundQty) : 0
            const wmsKg = wmsItem ? wmsItem.totalKg : 0
            const diff = Math.round((wmsKg - geQty) * 1000) / 1000

            let status: ReconcileStatus
            if (Math.abs(wmsKg) <= 0.001 && Math.abs(geQty) <= 0.001) {
                status = 'zero'
            } else if (Math.abs(diff) <= 0.01) {
                status = 'matched'
            } else if (wmsKg > 0 && geQty <= 0) {
                status = 'wms_only'
            } else if (geQty > 0 && wmsKg <= 0) {
                status = 'ge_only'
            } else {
                status = 'diff'
            }

            rows.push({
                sku: wmsItem?.sku || geItem?.sku || key,
                name: wmsItem?.name || geItem?.name || prodMeta?.name || key,
                unit: geItem?.unit || wmsItem?.unit || 'Kg',
                aliases: wmsItem?.aliases || prodMeta?.aliases || null,
                internalCode: wmsItem?.internalCode || prodMeta?.internal_code || null,
                internalName: wmsItem?.internalName || prodMeta?.internal_name || null,
                wmsKg,
                geQty,
                diff,
                status,
                orders: wmsItem?.orders || [],
            })
        }

        // Sort: issues first (diff, wms_only, ge_only), then matched, then zero; within group by |diff| desc
        const orderRank: Record<ReconcileStatus, number> = {
            diff: 0,
            wms_only: 1,
            ge_only: 2,
            matched: 3,
            zero: 4,
        }
        return rows.sort((a, b) => {
            if (orderRank[a.status] !== orderRank[b.status]) return orderRank[a.status] - orderRank[b.status]
            return Math.abs(b.diff) - Math.abs(a.diff) || a.sku.localeCompare(b.sku)
        })
    }, [parsedReport, wmsAggMap, productBySku, isInbound])

    const summary = useMemo(() => {
        let totalWms = 0
        let totalGe = 0
        let matched = 0
        let diff = 0
        let wms_only = 0
        let ge_only = 0
        let zero = 0

        for (const r of allRows) {
            totalWms += r.wmsKg
            totalGe += r.geQty
            if (r.status === 'matched') matched++
            else if (r.status === 'diff') diff++
            else if (r.status === 'wms_only') wms_only++
            else if (r.status === 'ge_only') ge_only++
            else zero++
        }

        const activeTotal = matched + diff + wms_only + ge_only
        return {
            totalWms: Math.round(totalWms * 1000) / 1000,
            totalGe: Math.round(totalGe * 1000) / 1000,
            totalDiff: Math.round((totalWms - totalGe) * 1000) / 1000,
            activeTotal,
            matched,
            diff,
            wms_only,
            ge_only,
            zero,
        }
    }, [allRows])

    const productSuggestions = useMemo(() => {
        const q = removeAccents(searchQuery.trim())
        if (!q) return []
        const tokens = q.split(/\s+/).filter(Boolean)
        return allRows
            .filter((r) => {
                const hay = removeAccents([r.aliases, r.sku, r.internalCode, r.internalName, r.name].filter(Boolean).join(' '))
                return tokens.every((t) => hay.includes(t))
            })
            .slice(0, 8)
    }, [searchQuery, allRows])

    const filteredRows = useMemo(() => {
        const q = removeAccents(searchQuery.trim())
        const tokens = q ? q.split(/\s+/).filter(Boolean) : []

        return allRows.filter((r) => {
            if (statusFilter === 'all_active') {
                if (!showZeroRows && r.status === 'zero') return false
            } else if (r.status !== statusFilter) {
                return false
            }

            if (tokens.length > 0) {
                const hay = removeAccents(
                    [r.aliases, r.sku, r.internalCode, r.internalName, r.name, ...r.orders.map((o) => o.orderCode)]
                        .filter(Boolean)
                        .join(' ')
                )
                if (!tokens.every((t) => hay.includes(t))) return false
            }
            return true
        })
    }, [allRows, statusFilter, showZeroRows, searchQuery])

    const toggleExpandSku = (sku: string) => {
        setExpandedSkus((prev) => {
            const next = new Set(prev)
            if (next.has(sku)) next.delete(sku)
            else next.add(sku)
            return next
        })
    }

    const handleExportReconcileExcel = async () => {
        try {
            const wb = new ExcelJS.Workbook()
            const ws = wb.addWorksheet(isInbound ? 'Doi chieu Nhap GE' : 'Doi chieu Xuat GE')

            ws.columns = [
                { header: 'Mã SKU', key: 'sku', width: 22 },
                { header: 'Tên sản phẩm', key: 'name', width: 42 },
                { header: 'Tên viết tắt', key: 'aliases', width: 18 },
                { header: 'ĐVT', key: 'unit', width: 10 },
                { header: isInbound ? 'SL Nhập WMS (kg)' : 'SL Xuất WMS (kg)', key: 'wmsKg', width: 18 },
                { header: isInbound ? 'SL Nhập GE (kg)' : 'SL Xuất GE (kg)', key: 'geQty', width: 18 },
                { header: 'Chênh lệch (WMS - GE)', key: 'diff', width: 20 },
                { header: 'Trạng thái', key: 'status', width: 16 },
                { header: 'Số phiếu WMS', key: 'orderCount', width: 14 },
                { header: 'Danh sách phiếu WMS', key: 'orderCodes', width: 36 },
            ]

            const header = ws.getRow(1)
            header.font = { bold: true }
            header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }
            header.height = 24

            for (const r of filteredRows) {
                const row = ws.addRow({
                    sku: r.sku,
                    name: r.name,
                    aliases: r.aliases || '',
                    unit: r.unit,
                    wmsKg: r.wmsKg,
                    geQty: r.geQty,
                    diff: r.diff,
                    status: STATUS_BADGE[r.status].label,
                    orderCount: r.orders.length,
                    orderCodes: r.orders.map((o) => `${o.orderCode} (${formatNum(o.kg)}kg)`).join('; '),
                })
                if (r.status === 'diff' || r.status === 'wms_only' || r.status === 'ge_only') {
                    row.getCell('diff').font = { bold: true, color: { argb: 'FFB91C1C' } }
                } else if (r.status === 'matched') {
                    row.getCell('status').font = { bold: true, color: { argb: 'FF047857' } }
                }
            }

            const buf = await wb.xlsx.writeBuffer()
            const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `DoiChieu_${isInbound ? 'Nhap' : 'Xuat'}_GE_${systemType}_${format(new Date(), 'yyyyMMdd_HHmm')}.xlsx`
            a.click()
            URL.revokeObjectURL(url)
            showToast('Đã xuất báo cáo đối chiếu GE ra Excel', 'success')
        } catch (err: any) {
            showToast('Lỗi xuất Excel: ' + (err?.message || 'Không xác định'), 'error')
        }
    }

    return (
        <div
            className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-2xl shadow-2xl w-full max-w-[95vw] xl:max-w-7xl max-h-[94vh] flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-4 py-3 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-3 bg-stone-50/80 dark:bg-stone-900 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                isInbound
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                            }`}
                        >
                            <Scale className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-sm sm:text-base font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2 flex-wrap">
                                Đối chiếu file Xuất - Nhập - Tồn GE ({isInbound ? 'Cột SL NHẬP' : 'Cột SL XUẤT'})
                                {parsedReport?.periodLabel && (
                                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                        Kỳ file GE: {parsedReport.periodLabel}
                                    </span>
                                )}
                            </h2>
                            <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                                Tự động đọc file <code>.xls</code> / <code>.xlsx</code> từ ERP GE, lọc bỏ dòng nhóm cha và so khớp từng mã SKU với tổng {isInbound ? 'Phiếu Nhập' : 'Phiếu Xuất'} WMS.
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {parsedReport && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => fileInputRef.current?.click()}
                                    className="h-8 px-3 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 hover:bg-stone-50 text-stone-700 dark:text-stone-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                    <Upload className="w-3.5 h-3.5" />
                                    Đổi file GE
                                </button>
                                <button
                                    type="button"
                                    onClick={handleExportReconcileExcel}
                                    disabled={filteredRows.length === 0}
                                    className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                >
                                    <Download className="w-3.5 h-3.5" />
                                    Xuất kết quả
                                </button>
                            </>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            className="w-8 h-8 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/70 dark:hover:bg-stone-800 inline-flex items-center justify-center cursor-pointer"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                {/* Hidden File Input */}
                <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xls,.xlsx"
                    className="hidden"
                    onChange={(e) => {
                        const file = e.target.files?.[0]
                        if (file) handleFileSelected(file)
                    }}
                />

                {/* Body */}
                {!parsedReport ? (
                    <div className="p-6 sm:p-10 flex-1 flex items-center justify-center">
                        <div
                            onDragOver={(e) => {
                                e.preventDefault()
                                setIsDragging(true)
                            }}
                            onDragLeave={() => setIsDragging(false)}
                            onDrop={(e) => {
                                e.preventDefault()
                                setIsDragging(false)
                                const file = e.dataTransfer.files?.[0]
                                if (file) handleFileSelected(file)
                            }}
                            onClick={() => fileInputRef.current?.click()}
                            className={`w-full max-w-2xl rounded-2xl border-2 border-dashed p-10 text-center space-y-4 transition-all cursor-pointer ${
                                isDragging
                                    ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                                    : 'border-stone-300 dark:border-stone-700 bg-stone-50/70 dark:bg-stone-800/40 hover:border-indigo-400 hover:bg-indigo-50/30'
                            }`}
                        >
                            {parsing ? (
                                <div className="flex flex-col items-center gap-3 text-indigo-600">
                                    <Loader2 className="w-10 h-10 animate-spin" />
                                    <p className="text-sm font-semibold">Đang đọc dữ liệu từ file GE...</p>
                                </div>
                            ) : (
                                <>
                                    <div className="w-14 h-14 rounded-2xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
                                        <FileSpreadsheet className="w-7 h-7" />
                                    </div>
                                    <div className="space-y-1">
                                        <p className="text-base font-bold text-stone-800 dark:text-stone-100">
                                            Tải lên file Tổng hợp Nhập - Xuất - Tồn từ ERP GE
                                        </p>
                                        <p className="text-xs text-stone-500 dark:text-stone-400">
                                            Kéo thả hoặc bấm để chọn file <strong>.xls</strong> / <strong>.xlsx</strong> (ví dụ: <em>Tong hop Nhap - Xuat - Ton hang hoa GE.xls</em>)
                                        </p>
                                    </div>
                                    <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs">
                                        <Upload className="w-4 h-4" />
                                        Chọn file Excel GE
                                    </div>
                                    <p className="text-[11px] text-stone-400 pt-1">
                                        Hệ thống tự nhận diện kỳ báo cáo (Từ ngày – Đến ngày), tự loại dòng nhóm cha và đối chiếu cột <strong>{isInbound ? 'SL NHẬP' : 'SL XUẤT'}</strong> theo từng mã SKU.
                                    </p>
                                </>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                        {/* Top Controls: Period + KPIs */}
                        <div className="p-3 sm:p-4 border-b border-stone-200 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-900 space-y-3 shrink-0">
                            {/* Row 1: File info + WMS Date Range */}
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 font-medium text-stone-700 dark:text-stone-200">
                                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                                        {parsedReport.fileName}
                                        <span className="text-stone-400">({parsedReport.items.length} SP)</span>
                                    </span>
                                    <span className="text-stone-500 dark:text-stone-400">
                                        WMS: <strong>{wmsOrdersCount}</strong> phiếu {isInbound ? 'nhập' : 'xuất'}
                                    </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                    <label className="inline-flex items-center gap-1.5 text-stone-600 dark:text-stone-300 cursor-pointer select-none">
                                        <input
                                            type="checkbox"
                                            checked={onlyCompleted}
                                            onChange={(e) => setOnlyCompleted(e.target.checked)}
                                            className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                        />
                                        Chỉ phiếu Đã hoàn thành
                                    </label>
                                    <div className="flex items-center gap-1">
                                        <input
                                            type="date"
                                            value={startDate}
                                            onChange={(e) => setStartDate(e.target.value)}
                                            className="h-8 px-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-xs"
                                        />
                                        <span className="text-stone-400">–</span>
                                        <input
                                            type="date"
                                            value={endDate}
                                            onChange={(e) => setEndDate(e.target.value)}
                                            className="h-8 px-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-xs"
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => fetchWmsData(startDate, endDate, onlyCompleted)}
                                        disabled={loadingWms}
                                        className="h-8 px-2.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 hover:bg-stone-100 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                                    >
                                        <RefreshCw className={`w-3.5 h-3.5 ${loadingWms ? 'animate-spin' : ''}`} />
                                        Đối chiếu lại
                                    </button>
                                </div>
                            </div>

                            {/* Row 2: 4 KPI Summary Cards */}
                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                                <div className="bg-white dark:bg-stone-800/70 rounded-xl border border-stone-200 dark:border-stone-700 px-3.5 py-2.5">
                                    <div className="text-[11px] font-medium text-stone-500 flex items-center gap-1">
                                        {isInbound ? <ArrowDownToLine className="w-3.5 h-3.5 text-emerald-600" /> : <ArrowUpFromLine className="w-3.5 h-3.5 text-indigo-600" />}
                                        Tổng {isInbound ? 'Nhập' : 'Xuất'} WMS
                                    </div>
                                    <div className="text-base font-bold text-stone-900 dark:text-stone-100 mt-0.5 font-mono">
                                        {formatNum(summary.totalWms)} <span className="text-xs font-normal text-stone-400">kg</span>
                                    </div>
                                </div>

                                <div className="bg-white dark:bg-stone-800/70 rounded-xl border border-stone-200 dark:border-stone-700 px-3.5 py-2.5">
                                    <div className="text-[11px] font-medium text-stone-500 flex items-center gap-1">
                                        <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
                                        Tổng {isInbound ? 'SL Nhập' : 'SL Xuất'} File GE
                                    </div>
                                    <div className="text-base font-bold text-blue-700 dark:text-blue-300 mt-0.5 font-mono">
                                        {formatNum(summary.totalGe)} <span className="text-xs font-normal text-stone-400">kg</span>
                                    </div>
                                </div>

                                <div
                                    className={`rounded-xl border px-3.5 py-2.5 ${
                                        Math.abs(summary.totalDiff) <= 0.01
                                            ? 'bg-emerald-50/70 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800'
                                            : 'bg-rose-50/70 border-rose-200 dark:bg-rose-950/30 dark:border-rose-800'
                                    }`}
                                >
                                    <div className="text-[11px] font-medium text-stone-600 dark:text-stone-300 flex items-center gap-1">
                                        {Math.abs(summary.totalDiff) <= 0.01 ? (
                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                        ) : (
                                            <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                                        )}
                                        Chênh lệch (WMS − GE)
                                    </div>
                                    <div
                                        className={`text-base font-bold mt-0.5 font-mono ${
                                            Math.abs(summary.totalDiff) <= 0.01
                                                ? 'text-emerald-700 dark:text-emerald-300'
                                                : 'text-rose-700 dark:text-rose-300'
                                        }`}
                                    >
                                        {summary.totalDiff > 0 ? '+' : ''}
                                        {formatNum(summary.totalDiff)} <span className="text-xs font-normal">kg</span>
                                    </div>
                                </div>

                                <div className="bg-white dark:bg-stone-800/70 rounded-xl border border-stone-200 dark:border-stone-700 px-3.5 py-2.5">
                                    <div className="text-[11px] font-medium text-stone-500">Tỷ lệ khớp theo mã SP</div>
                                    <div className="text-base font-bold text-stone-900 dark:text-stone-100 mt-0.5">
                                        <span className="text-emerald-600">{summary.matched}</span> / {summary.activeTotal}{' '}
                                        <span className="text-xs font-medium text-stone-400">
                                            ({summary.activeTotal > 0 ? Math.round((summary.matched / summary.activeTotal) * 100) : 100}%)
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Row 3: Status Pills + Search with Autocomplete */}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => setStatusFilter('all_active')}
                                        className={`h-8 px-2.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                                            statusFilter === 'all_active'
                                                ? 'bg-stone-900 text-white border-stone-900 dark:bg-stone-100 dark:text-stone-900'
                                                : 'bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:bg-stone-100'
                                        }`}
                                    >
                                        Có phát sinh ({summary.activeTotal})
                                    </button>
                                    {(['matched', 'diff', 'wms_only', 'ge_only'] as ReconcileStatus[]).map((st) => {
                                        const count =
                                            st === 'matched'
                                                ? summary.matched
                                                : st === 'diff'
                                                ? summary.diff
                                                : st === 'wms_only'
                                                ? summary.wms_only
                                                : summary.ge_only
                                        const active = statusFilter === st
                                        return (
                                            <button
                                                key={st}
                                                type="button"
                                                onClick={() => setStatusFilter(active ? 'all_active' : st)}
                                                className={`h-8 px-2.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer ${
                                                    active
                                                        ? STATUS_BADGE[st].badgeClass + ' ring-1 ring-inset ring-current/20'
                                                        : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:bg-stone-100'
                                                }`}
                                            >
                                                <span className={`w-2 h-2 rounded-full ${STATUS_BADGE[st].dotClass}`} />
                                                {STATUS_BADGE[st].label}
                                                <span className="font-bold">{count}</span>
                                            </button>
                                        )
                                    })}
                                    {statusFilter === 'all_active' && summary.zero > 0 && (
                                        <label className="ml-1 inline-flex items-center gap-1.5 text-xs text-stone-500 cursor-pointer select-none">
                                            <input
                                                type="checkbox"
                                                checked={showZeroRows}
                                                onChange={(e) => setShowZeroRows(e.target.checked)}
                                                className="rounded border-stone-300 text-indigo-600 cursor-pointer"
                                            />
                                            Hiện SP = 0 ({summary.zero})
                                        </label>
                                    )}
                                </div>

                                {/* Search Input + Product Alias Suggestions */}
                                <div ref={searchWrapRef} className="relative w-full sm:w-72">
                                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="text"
                                        value={searchQuery}
                                        onFocus={() => setShowSuggestions(true)}
                                        onChange={(e) => {
                                            setSearchQuery(e.target.value)
                                            setShowSuggestions(true)
                                        }}
                                        placeholder="Tìm tên viết tắt, SKU, tên SP, mã phiếu..."
                                        className="w-full h-8 pl-8 pr-7 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                    />
                                    {searchQuery && (
                                        <button
                                            type="button"
                                            onClick={() => setSearchQuery('')}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 cursor-pointer"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                    {showSuggestions && productSuggestions.length > 0 && (
                                        <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg shadow-xl max-h-56 overflow-y-auto py-1">
                                            {productSuggestions.map((p) => (
                                                <button
                                                    key={p.sku}
                                                    type="button"
                                                    onClick={() => {
                                                        setSearchQuery(p.sku)
                                                        setShowSuggestions(false)
                                                    }}
                                                    className="w-full px-3 py-1.5 text-left hover:bg-indigo-50 dark:hover:bg-stone-800 flex items-center justify-between gap-2 text-xs cursor-pointer"
                                                >
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        {p.aliases && (
                                                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 text-[10px] font-semibold shrink-0">
                                                                <Tag className="w-2.5 h-2.5" />
                                                                {p.aliases}
                                                            </span>
                                                        )}
                                                        <span className="truncate text-stone-800 dark:text-stone-100">{p.name}</span>
                                                    </div>
                                                    <span className="font-mono text-[10px] text-stone-500 shrink-0">{p.sku}</span>
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Table */}
                        <div className="flex-1 overflow-auto">
                            {loadingWms ? (
                                <div className="py-16 flex flex-col items-center justify-center gap-2 text-stone-500 text-sm">
                                    <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
                                    Đang tổng hợp phiếu {isInbound ? 'Nhập' : 'Xuất'} từ WMS...
                                </div>
                            ) : filteredRows.length === 0 ? (
                                <div className="py-16 text-center text-sm text-stone-400">
                                    Không có mã hàng nào khớp điều kiện lọc.
                                </div>
                            ) : (
                                <table className="w-full text-left border-collapse min-w-[920px]">
                                    <thead className="sticky top-0 z-10 bg-stone-100 dark:bg-stone-800 border-b border-stone-200 dark:border-stone-700 text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                                        <tr>
                                            <th className="py-2.5 px-3 w-[16%]">Mã SKU</th>
                                            <th className="py-2.5 px-3 w-[30%]">Tên sản phẩm</th>
                                            <th className="py-2.5 px-2 text-center w-[6%]">ĐVT</th>
                                            <th className="py-2.5 px-3 text-right w-[12%]">WMS (kg)</th>
                                            <th className="py-2.5 px-3 text-right w-[12%]">File GE (kg)</th>
                                            <th className="py-2.5 px-3 text-right w-[11%]">Chênh lệch</th>
                                            <th className="py-2.5 px-2.5 text-center w-[13%]">Trạng thái</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-200/80 dark:divide-stone-800 text-xs">
                                        {filteredRows.map((row, idx) => {
                                            const isStriped = idx % 2 === 1
                                            const isExpanded = expandedSkus.has(row.sku)
                                            const cfg = STATUS_BADGE[row.status]

                                            return (
                                                <React.Fragment key={row.sku}>
                                                    <tr
                                                        className={`transition-colors ${
                                                            isStriped
                                                                ? 'bg-slate-100/70 dark:bg-stone-800/45 hover:bg-indigo-50/55'
                                                                : 'bg-white dark:bg-stone-900 hover:bg-indigo-50/55'
                                                        }`}
                                                    >
                                                        <td className="py-2.5 px-3 font-mono font-semibold text-indigo-700 dark:text-indigo-400">
                                                            {row.sku}
                                                        </td>
                                                        <td className="py-2.5 px-3">
                                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                                {row.aliases && (
                                                                    <span className="px-1.5 py-0.5 rounded bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 text-[10px] font-semibold">
                                                                        {row.aliases}
                                                                    </span>
                                                                )}
                                                                <span className="font-medium text-stone-800 dark:text-stone-100">
                                                                    {row.name}
                                                                </span>
                                                            </div>
                                                        </td>
                                                        <td className="py-2.5 px-2 text-center text-stone-500">{row.unit}</td>
                                                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-stone-900 dark:text-stone-100">
                                                            {formatNum(row.wmsKg)}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-blue-700 dark:text-blue-300">
                                                            {formatNum(row.geQty)}
                                                        </td>
                                                        <td
                                                            className={`py-2.5 px-3 text-right font-mono font-bold ${
                                                                Math.abs(row.diff) <= 0.01
                                                                    ? 'text-emerald-600'
                                                                    : row.diff > 0
                                                                    ? 'text-rose-600'
                                                                    : 'text-amber-600'
                                                            }`}
                                                        >
                                                            {row.diff > 0 ? '+' : ''}
                                                            {formatNum(row.diff)}
                                                        </td>
                                                        <td className="py-2.5 px-2.5 text-center">
                                                            <div className="inline-flex items-center gap-1">
                                                                <span
                                                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${cfg.badgeClass}`}
                                                                >
                                                                    <span className={`w-1.5 h-1.5 rounded-full ${cfg.dotClass}`} />
                                                                    {cfg.label}
                                                                </span>
                                                                {row.orders.length > 0 && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => toggleExpandSku(row.sku)}
                                                                        title={`Xem ${row.orders.length} phiếu WMS`}
                                                                        className="px-1.5 py-0.5 rounded text-[11px] font-medium text-stone-500 hover:text-indigo-600 hover:bg-indigo-50 inline-flex items-center gap-0.5 cursor-pointer"
                                                                    >
                                                                        {row.orders.length}
                                                                        {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>

                                                    {isExpanded && row.orders.length > 0 && (
                                                        <tr className="bg-stone-50/95 dark:bg-stone-800/60">
                                                            <td colSpan={7} className="px-4 py-2.5 border-t border-dashed border-stone-200 dark:border-stone-700">
                                                                <div className="text-[11px] font-semibold text-stone-600 dark:text-stone-300 mb-1.5">
                                                                    Chi tiết {row.orders.length} phiếu {isInbound ? 'nhập' : 'xuất'} WMS của mã <span className="font-mono text-indigo-600">{row.sku}</span>:
                                                                </div>
                                                                <div className="flex flex-wrap gap-1.5">
                                                                    {row.orders.map((o, i) => (
                                                                        <span
                                                                            key={`${o.orderId}-${i}`}
                                                                            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-[11px]"
                                                                        >
                                                                            <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                                                                                {o.orderCode}
                                                                            </span>
                                                                            <span className="text-stone-400">
                                                                                {o.createdAt ? format(new Date(o.createdAt), 'dd/MM/yyyy') : ''}
                                                                            </span>
                                                                            <span className="font-semibold text-stone-800 dark:text-stone-100">
                                                                                {formatNum(o.quantity)} {o.unit}
                                                                            </span>
                                                                            {!isKgUnit(o.unit) && (
                                                                                <span className="text-emerald-700 dark:text-emerald-400 font-mono">
                                                                                    (= {formatNum(o.kg)} kg)
                                                                                </span>
                                                                            )}
                                                                        </span>
                                                                    ))}
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </React.Fragment>
                                            )
                                        })}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    )
}
