'use client'

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { useSystem } from '@/contexts/SystemContext'
import { useUser } from '@/contexts/UserContext'
import { useToast } from '@/components/ui/ToastProvider'
import { useUnitConversion } from '@/hooks/useUnitConversion'
import { getOrderTypeBadgeColor } from '@/lib/orderTypeUtils'
import InboundOrderDetailModal from '@/app/(dashboard)/inbound/InboundOrderDetailModal'
import OutboundOrderDetailModal from '@/app/(dashboard)/outbound/OutboundOrderDetailModal'
import GeReconcileModal from '@/components/ge/GeReconcileModal'
import { format, subDays, startOfMonth } from 'date-fns'
import ExcelJS from 'exceljs'
import {
    Search,
    RefreshCw,
    CheckCircle2,
    Clock,
    AlertTriangle,
    Ban,
    Save,
    Eye,
    Copy,
    Check,
    X,
    ArrowDownToLine,
    ArrowUpFromLine,
    Download,
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    ChevronUp,
    ShieldAlert,
    Tag,
    Package,
    ImagePlus,
    Trash2,
    ExternalLink,
    Loader2,
    Upload,
    ClipboardPaste,
    ZoomIn,
    ZoomOut,
    FileSpreadsheet,
} from 'lucide-react'

export type GeDirection = 'inbound' | 'outbound'
export type GeStatus = 'pending' | 'done' | 'issue' | 'not_required'

interface GeRecord {
    id?: string
    order_id: string
    ge_code: string
    ge_status: GeStatus
    ge_diff: string
    ge_note: string
    ge_warehouse: string
    ge_image_urls: string[]
    updated_by_name?: string | null
    updated_at?: string | null
}

function normalizeGeImageUrls(row?: { ge_image_urls?: unknown; ge_image_url?: string | null } | null): string[] {
    if (!row) return []
    if (Array.isArray(row.ge_image_urls)) {
        const clean = row.ge_image_urls.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        if (clean.length > 0) return clean
    }
    if (row.ge_image_url && row.ge_image_url.trim()) {
        return [row.ge_image_url.trim()]
    }
    return []
}

interface OrderItemRow {
    id: string
    product_id?: string | null
    product_name?: string | null
    quantity: number
    unit?: string | null
    document_quantity?: number | null
    document_unit?: string | null
    conversion_rate?: number | null
    note?: string | null
    products?: {
        id?: string
        sku?: string | null
        name?: string | null
        internal_code?: string | null
        internal_name?: string | null
        unit?: string | null
        weight_kg?: number | null
        aliases?: string | null
    } | null
}

interface ProductSuggestion {
    id: string
    sku: string | null
    name: string
    aliases: string | null
    internal_code: string | null
    internal_name: string | null
}

const GE_STATUS_CONFIG: Record<
    GeStatus,
    { label: string; dotClass: string; pillActive: string; selectClass: string; icon: any }
> = {
    pending: {
        label: 'Chưa làm',
        dotClass: 'bg-amber-500',
        pillActive: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700',
        selectClass: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700',
        icon: Clock,
    },
    done: {
        label: 'Đã nhập GE',
        dotClass: 'bg-emerald-500',
        pillActive: 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-700',
        selectClass: 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-700',
        icon: CheckCircle2,
    },
    issue: {
        label: 'Sai sót / Lệch',
        dotClass: 'bg-rose-500',
        pillActive: 'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-700',
        selectClass: 'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-700',
        icon: AlertTriangle,
    },
    not_required: {
        label: 'Không cần GE',
        dotClass: 'bg-slate-400',
        pillActive: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600',
        selectClass: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600',
        icon: Ban,
    },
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

type ConvertUnitFn = (
    productId: string | null,
    fromUnit: string | null,
    toUnit: string | null,
    qty: number,
    baseUnit: string | null
) => number

function getItemKgValue(item: OrderItemRow, convertUnit?: ConvertUnitFn): { kg: number | null; rate: number } {
    const qty = Number(item.quantity) || 0
    const unit = (item.unit || item.products?.unit || '').trim()
    if (qty === 0) return { kg: 0, rate: 0 }

    if (isKgUnit(unit)) {
        return { kg: qty, rate: 1 }
    }

    // 1. Dùng hệ thống quy đổi chính thức useUnitConversion (bảng product_units + units)
    if (convertUnit && unit) {
        const converted = convertUnit(item.product_id || item.products?.id || null, unit, 'Kg', qty, item.products?.unit || null)
        // convertUnit trả về giá trị đã quy đổi; kiểm tra xem có khác qty (hoặc có quy đổi thật sự) không
        if (Number.isFinite(converted) && converted > 0 && (converted !== qty || extractKgFromUnitName(unit) === 1)) {
            return { kg: Math.round(converted * 1000) / 1000, rate: Math.round((converted / qty) * 1000) / 1000 }
        }
    }

    // 2. Fallback: conversion_rate trên dòng phiếu / weight_kg trên product / trích xuất từ tên đơn vị VD "Thùng (20kg)"
    const rate = Number(item.conversion_rate) || 0
    const weightKg = Number(item.products?.weight_kg) || 0
    const nameKg = extractKgFromUnitName(unit)
    const effRate = rate > 0 && rate !== 1 ? rate : weightKg > 0 ? weightKg : nameKg > 0 ? nameKg : 0

    if (effRate > 0) {
        return { kg: Math.round(qty * effRate * 1000) / 1000, rate: Math.round(effRate * 1000) / 1000 }
    }

    return { kg: null, rate: 0 }
}

function computeItemMetrics(items: OrderItemRow[], convertUnit?: ConvertUnitFn) {
    let totalKg = 0
    let hasKg = false
    let totalUnits = 0
    const unitLabels = new Set<string>()
    const rates = new Set<number>()

    for (const item of items) {
        const qty = Number(item.quantity) || 0
        const unit = (item.unit || item.products?.unit || '').trim()
        const { kg, rate } = getItemKgValue(item, convertUnit)

        if (kg !== null) {
            totalKg += kg
            hasKg = true
            if (rate > 0 && !isKgUnit(unit)) {
                rates.add(Math.round(rate * 100) / 100)
            }
        }

        if (isKgUnit(unit)) {
            if (item.document_quantity && Number(item.document_quantity) > 0 && item.document_unit && !isKgUnit(item.document_unit)) {
                totalUnits += Number(item.document_quantity)
                unitLabels.add(item.document_unit)
                const impliedRate = qty / Number(item.document_quantity)
                if (Number.isFinite(impliedRate) && impliedRate > 0) {
                    rates.add(Math.round(impliedRate * 100) / 100)
                }
            }
        } else {
            totalUnits += qty
            if (unit) unitLabels.add(unit)
        }
    }

    const unitList = Array.from(unitLabels)
    const shortUnitLabel = unitList.length === 1 ? unitList[0] : unitList.length > 1 ? 'kiện/ĐV' : ''

    return {
        totalKg: hasKg ? Math.round(totalKg * 1000) / 1000 : null,
        totalUnits: Math.round(totalUnits * 1000) / 1000,
        unitLabel: unitList.join(', '),
        shortUnitLabel,
        conversionRates: Array.from(rates),
    }
}

function formatNum(n: number | null | undefined): string {
    if (n === null || n === undefined || Number.isNaN(n)) return '—'
    return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 }).format(n)
}

export default function GeOrderTrackingView({ direction }: { direction: GeDirection }) {
    const { systemType, currentSystem, hasModule } = useSystem()
    const { profile, hasPermission, isLoading: userLoading } = useUser()
    const { showToast } = useToast()
    const { convertUnit } = useUnitConversion()

    const isInbound = direction === 'inbound'
    const moduleEnabled = hasModule('ge_tracking')
    const canViewGe = hasPermission('ge.view') || hasPermission('ge.manage')
    const canManageGe = hasPermission('ge.manage')

    const [orders, setOrders] = useState<any[]>([])
    const [geMap, setGeMap] = useState<Record<string, GeRecord>>({})
    const [draftMap, setDraftMap] = useState<Record<string, GeRecord>>({})
    const [savingIds, setSavingIds] = useState<Set<string>>(new Set())
    const [savedJustNow, setSavedJustNow] = useState<Set<string>>(new Set())
    const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null)
    const [expandedOrderIds, setExpandedOrderIds] = useState<Set<string>>(new Set())

    const [loading, setLoading] = useState(true)
    const [orderTypes, setOrderTypes] = useState<any[]>([])
    const [productsList, setProductsList] = useState<ProductSuggestion[]>([])

    // Filters
    const [searchQuery, setSearchQuery] = useState('')
    const [showSuggestions, setShowSuggestions] = useState(false)
    const searchWrapRef = useRef<HTMLDivElement>(null)
    const [geStatusFilter, setGeStatusFilter] = useState<'all' | GeStatus>('all')
    const [orderTypeFilter, setOrderTypeFilter] = useState('all')
    const [orderStatusFilter, setOrderStatusFilter] = useState('all')
    const [startDate, setStartDate] = useState(() => format(subDays(new Date(), 30), 'yyyy-MM-dd'))
    const [endDate, setEndDate] = useState(() => format(new Date(), 'yyyy-MM-dd'))

    // Pagination
    const [currentPage, setCurrentPage] = useState(0)
    const PAGE_SIZE = 25

    // Detail modal
    const [detailOrder, setDetailOrder] = useState<any | null>(null)
    const [showReconcileModal, setShowReconcileModal] = useState(false)

    // GE Image modal & upload state
    const [imageModalOrder, setImageModalOrder] = useState<any | null>(null)
    const [activeImageIndex, setActiveImageIndex] = useState(0)
    const [uploadingImageOrderId, setUploadingImageOrderId] = useState<string | null>(null)
    const [isDraggingImage, setIsDraggingImage] = useState(false)
    const [isImageZoomed, setIsImageZoomed] = useState(false)
    const geImageInputRef = useRef<HTMLInputElement>(null)

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
                setShowSuggestions(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    useEffect(() => {
        if (!systemType || !moduleEnabled) return
        async function loadMeta() {
            const scopeFilter = isInbound ? 'scope.eq.inbound,scope.eq.both' : 'scope.eq.outbound,scope.eq.both'
            const [{ data: otData }, { data: prodData }] = await Promise.all([
                (supabase.from('order_types') as any)
                    .select('id, name')
                    .or(scopeFilter)
                    .or(`system_code.eq.${systemType},system_code.is.null`)
                    .eq('is_active', true)
                    .order('name'),
                (supabase.from('products') as any)
                    .select('id, sku, name, aliases, internal_code, internal_name')
                    .eq('system_type', systemType)
                    .limit(1000),
            ])
            if (otData) setOrderTypes(otData)
            if (prodData) setProductsList(prodData)
        }
        loadMeta()
    }, [systemType, isInbound, moduleEnabled])

    const fetchData = useCallback(async () => {
        if (!systemType || !moduleEnabled || !canViewGe) {
            setLoading(false)
            return
        }
        setLoading(true)
        try {
            const tableName = isInbound ? 'inbound_orders' : 'outbound_orders'
            const itemsSelect = isInbound
                ? `items:inbound_order_items(id, product_id, product_name, quantity, unit, document_quantity, document_unit, conversion_rate, note, products(id, sku, name, internal_code, internal_name, unit, weight_kg, aliases))`
                : `items:outbound_order_items(id, product_id, product_name, quantity, unit, document_quantity, document_unit, conversion_rate, note, products(id, sku, name, internal_code, internal_name, unit, weight_kg, aliases))`
            const partnerSelect = isInbound ? `, supplier:suppliers(name)` : ''

            let query = (supabase.from(tableName) as any)
                .select(`*, ${itemsSelect}, order_types(name)${partnerSelect}`)
                .eq('system_code', systemType)
                .order('created_at', { ascending: false })
                .limit(500)

            if (startDate) {
                query = query.gte('created_at', new Date(`${startDate}T00:00:00`).toISOString())
            }
            if (endDate) {
                query = query.lte('created_at', new Date(`${endDate}T23:59:59.999`).toISOString())
            }

            const { data: orderRows, error: orderErr } = await query
            if (orderErr) throw orderErr

            const list = orderRows || []
            setOrders(list)

            if (list.length > 0) {
                const orderIds = list.map((o: any) => o.id)
                const recordMap: Record<string, GeRecord> = {}

                for (let i = 0; i < orderIds.length; i += 200) {
                    const chunk = orderIds.slice(i, i + 200)
                    const { data: geRows, error: geErr } = await (supabase.from('ge_order_records') as any)
                        .select('*')
                        .eq('system_code', systemType)
                        .eq('direction', direction)
                        .in('order_id', chunk)
                    if (geErr) throw geErr
                    for (const row of geRows || []) {
                        recordMap[row.order_id] = {
                            id: row.id,
                            order_id: row.order_id,
                            ge_code: row.ge_code || '',
                            ge_status: (row.ge_status as GeStatus) || 'pending',
                            ge_diff: row.ge_diff !== null && row.ge_diff !== undefined ? String(row.ge_diff) : '',
                            ge_note: row.ge_note || '',
                            ge_warehouse: row.ge_warehouse || '',
                            ge_image_urls: normalizeGeImageUrls(row),
                            updated_by_name: row.updated_by_name || null,
                            updated_at: row.updated_at || null,
                        }
                    }
                }
                setGeMap(recordMap)
                setDraftMap({})
            } else {
                setGeMap({})
                setDraftMap({})
            }
        } catch (err: any) {
            showToast('Lỗi tải dữ liệu đối chiếu Ge: ' + (err?.message || 'Không xác định'), 'error')
        } finally {
            setLoading(false)
        }
    }, [systemType, direction, isInbound, startDate, endDate, moduleEnabled, canViewGe, showToast])

    useEffect(() => {
        fetchData()
    }, [fetchData])

    const getOrderTypeName = useCallback(
        (order: any) => {
            const rawName = Array.isArray(order.order_types) ? order.order_types[0]?.name : order.order_types?.name
            if (rawName) return rawName
            if (order.order_type_id && orderTypes.length > 0) {
                const found = orderTypes.find((t: any) => t.id === order.order_type_id)
                if (found) return found.name
            }
            return isInbound ? 'Nhập Kho' : 'Xuất Kho'
        },
        [orderTypes, isInbound]
    )

    const getEffectiveGe = useCallback(
        (orderId: string): GeRecord => {
            if (draftMap[orderId]) return draftMap[orderId]
            if (geMap[orderId]) return geMap[orderId]
            return {
                order_id: orderId,
                ge_code: '',
                ge_status: 'pending',
                ge_diff: '',
                ge_note: '',
                ge_warehouse: '',
                ge_image_urls: [],
            }
        },
        [draftMap, geMap]
    )

    const isDirty = useCallback(
        (orderId: string): boolean => {
            const draft = draftMap[orderId]
            if (!draft) return false
            const saved = geMap[orderId] || {
                ge_code: '',
                ge_status: 'pending',
                ge_diff: '',
                ge_note: '',
                ge_warehouse: '',
                ge_image_urls: [],
            }
            return (
                draft.ge_code !== saved.ge_code ||
                draft.ge_status !== saved.ge_status ||
                draft.ge_diff !== saved.ge_diff ||
                draft.ge_note !== saved.ge_note ||
                draft.ge_warehouse !== saved.ge_warehouse ||
                JSON.stringify(draft.ge_image_urls || []) !== JSON.stringify(saved.ge_image_urls || [])
            )
        },
        [draftMap, geMap]
    )

    const toggleExpand = (orderId: string) => {
        setExpandedOrderIds((prev) => {
            const next = new Set(prev)
            if (next.has(orderId)) next.delete(orderId)
            else next.add(orderId)
            return next
        })
    }

    const updateDraft = (orderId: string, patch: Partial<GeRecord>) => {
        setDraftMap((prev) => {
            const current = prev[orderId] || getEffectiveGe(orderId)
            const next: GeRecord = { ...current, ...patch }

            if (patch.ge_code !== undefined && current.ge_status === 'pending') {
                const trimmed = patch.ge_code.trim()
                const upper = removeAccents(trimmed).toUpperCase()
                if (upper.includes('KHONG CAN')) {
                    next.ge_status = 'not_required'
                } else if (trimmed.length >= 4) {
                    next.ge_status = 'done'
                    if (next.ge_diff === '') {
                        next.ge_diff = '0'
                    }
                }
            }

            return { ...prev, [orderId]: next }
        })
    }

    const saveGeRecord = async (orderId: string, overrideRecord?: GeRecord) => {
        if (!canManageGe) {
            showToast('Bạn chỉ có quyền xem, không có quyền thao tác sửa đổi GE', 'warning')
            return
        }
        const rec = overrideRecord || getEffectiveGe(orderId)
        const existing = geMap[orderId]

        const diffStr = (rec.ge_diff ?? '').toString().trim().replace(',', '.')
        const parsedDiff = diffStr === '' ? null : Number(diffStr)
        if (diffStr !== '' && Number.isNaN(parsedDiff)) {
            showToast('Giá trị Chênh lệch với GE phải là số hợp lệ', 'error')
            return
        }

        setSavingIds((prev) => new Set(prev).add(orderId))
        try {
            const actorName = profile?.full_name || profile?.email || 'Nhân viên'
            const imageUrls = Array.isArray(rec.ge_image_urls) ? rec.ge_image_urls.filter(Boolean) : []
            const payload = {
                ge_code: rec.ge_code.trim() || null,
                ge_status: rec.ge_status,
                ge_diff: parsedDiff,
                ge_note: rec.ge_note.trim() || null,
                ge_warehouse: rec.ge_warehouse.trim() || null,
                ge_image_url: imageUrls[0] || null,
                ge_image_urls: imageUrls,
                updated_by: profile?.id || null,
                updated_by_name: actorName,
            }

            let savedRow: any
            if (existing?.id) {
                const { data, error } = await (supabase.from('ge_order_records') as any)
                    .update(payload)
                    .eq('id', existing.id)
                    .select('*')
                    .single()
                if (error) throw error
                savedRow = data
            } else {
                const resolvedCompanyId = currentSystem?.company_id || profile?.company_id
                const insertPayload: any = {
                    system_code: systemType,
                    direction,
                    order_id: orderId,
                    ...payload,
                }
                if (resolvedCompanyId) {
                    insertPayload.company_id = resolvedCompanyId
                }
                const { data, error } = await (supabase.from('ge_order_records') as any)
                    .upsert(insertPayload, { onConflict: 'company_id,system_code,direction,order_id' })
                    .select('*')
                    .single()
                if (error) throw error
                savedRow = data
            }

            const normalized: GeRecord = {
                id: savedRow.id,
                order_id: orderId,
                ge_code: savedRow.ge_code || '',
                ge_status: (savedRow.ge_status as GeStatus) || 'pending',
                ge_diff: savedRow.ge_diff !== null && savedRow.ge_diff !== undefined ? String(savedRow.ge_diff) : '',
                ge_note: savedRow.ge_note || '',
                ge_warehouse: savedRow.ge_warehouse || '',
                ge_image_urls: normalizeGeImageUrls(savedRow),
                updated_by_name: savedRow.updated_by_name || actorName,
                updated_at: savedRow.updated_at || new Date().toISOString(),
            }

            setGeMap((prev) => ({ ...prev, [orderId]: normalized }))
            setDraftMap((prev) => {
                const next = { ...prev }
                delete next[orderId]
                return next
            })
            setSavedJustNow((prev) => new Set(prev).add(orderId))
            setTimeout(() => {
                setSavedJustNow((prev) => {
                    const next = new Set(prev)
                    next.delete(orderId)
                    return next
                })
            }, 1800)
        } catch (err: any) {
            showToast('Lỗi lưu thông tin Ge: ' + (err?.message || 'Không xác định'), 'error')
        } finally {
            setSavingIds((prev) => {
                const next = new Set(prev)
                next.delete(orderId)
                return next
            })
        }
    }

    const handleUploadGeImages = useCallback(
        async (order: any, fileList: File[] | FileList) => {
            if (!canManageGe) {
                showToast('Bạn chỉ có quyền xem, không có quyền tải ảnh GE', 'warning')
                return
            }
            const files = Array.from(fileList).filter((f) => {
                if (!f.type.startsWith('image/')) {
                    showToast(`Bỏ qua "${f.name}": không phải file ảnh`, 'warning')
                    return false
                }
                if (f.size > 10 * 1024 * 1024) {
                    showToast(`Bỏ qua "${f.name}": vượt quá 10MB`, 'warning')
                    return false
                }
                return true
            })
            if (files.length === 0) return

            setUploadingImageOrderId(order.id)
            try {
                const uploadedUrls: string[] = []
                const safeCode = (order.code || order.id).replace(/[^a-zA-Z0-9_-]/g, '_')

                for (let idx = 0; idx < files.length; idx++) {
                    const file = files[idx]
                    const ext = file.name?.includes('.') ? file.name.split('.').pop() : 'png'
                    const fileName = `GE_${isInbound ? 'IN' : 'OUT'}_${safeCode}_${Date.now()}_${idx + 1}.${ext}`
                    const formData = new FormData()
                    formData.append('file', file, fileName)
                    formData.append('filename', fileName)
                    formData.append('folder', isInbound ? 'ge-inbound' : 'ge-outbound')

                    const res = await fetch('/api/upload', {
                        method: 'POST',
                        body: formData,
                    })

                    if (!res.ok) {
                        const errBody = await res.json().catch(() => ({}))
                        throw new Error(errBody?.message || errBody?.error || `HTTP ${res.status}`)
                    }

                    const data = await res.json()
                    const imageUrl: string | undefined = data.secureUrl || data.viewUrl
                    if (imageUrl) {
                        uploadedUrls.push(imageUrl)
                    }
                }

                if (uploadedUrls.length === 0) {
                    throw new Error('Không nhận được đường dẫn ảnh sau khi tải lên')
                }

                const current = getEffectiveGe(order.id)
                const nextUrls = [...(current.ge_image_urls || []), ...uploadedUrls]
                const updated: GeRecord = { ...current, ge_image_urls: nextUrls }
                updateDraft(order.id, { ge_image_urls: nextUrls })
                await saveGeRecord(order.id, updated)
                setActiveImageIndex(nextUrls.length - 1)
                setIsImageZoomed(false)
                showToast(`Đã đính kèm ${uploadedUrls.length} ảnh phiếu GE`, 'success')
            } catch (err: any) {
                showToast('Lỗi tải ảnh phiếu GE: ' + (err?.message || 'Không xác định'), 'error')
            } finally {
                setUploadingImageOrderId(null)
                if (geImageInputRef.current) {
                    geImageInputRef.current.value = ''
                }
            }
        },
        [isInbound, canManageGe, getEffectiveGe, showToast]
    )

    const handleRemoveGeImageAt = async (orderId: string, indexToRemove: number) => {
        if (!canManageGe) {
            showToast('Bạn chỉ có quyền xem, không có quyền xóa ảnh GE', 'warning')
            return
        }
        const current = getEffectiveGe(orderId)
        const prevUrls = current.ge_image_urls || []
        const nextUrls = prevUrls.filter((_, idx) => idx !== indexToRemove)
        const updated: GeRecord = { ...current, ge_image_urls: nextUrls }
        updateDraft(orderId, { ge_image_urls: nextUrls })
        await saveGeRecord(orderId, updated)
        setActiveImageIndex((prev) => Math.max(0, Math.min(prev, nextUrls.length - 1)))
        setIsImageZoomed(false)
        showToast('Đã xóa ảnh phiếu GE', 'success')
    }

    // Hỗ trợ dán ảnh chụp màn hình (Ctrl + V), nhấn ←/→ chuyển ảnh và Esc đóng khi đang mở modal ảnh GE
    useEffect(() => {
        setIsImageZoomed(false)
        setActiveImageIndex(0)
        if (!imageModalOrder) return

        const handlePaste = (e: ClipboardEvent) => {
            if (!canManageGe) return
            const items = e.clipboardData?.items
            if (!items) return
            const pastedFiles: File[] = []
            for (let i = 0; i < items.length; i++) {
                if (items[i].type.startsWith('image/')) {
                    const file = items[i].getAsFile()
                    if (file) pastedFiles.push(file)
                }
            }
            if (pastedFiles.length > 0) {
                e.preventDefault()
                handleUploadGeImages(imageModalOrder, pastedFiles)
            }
        }

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setImageModalOrder(null)
            } else if (e.key === 'ArrowLeft') {
                const total = getEffectiveGe(imageModalOrder.id).ge_image_urls.length
                if (total > 1) {
                    e.preventDefault()
                    setIsImageZoomed(false)
                    setActiveImageIndex((prev) => (prev - 1 + total) % total)
                }
            } else if (e.key === 'ArrowRight') {
                const total = getEffectiveGe(imageModalOrder.id).ge_image_urls.length
                if (total > 1) {
                    e.preventDefault()
                    setIsImageZoomed(false)
                    setActiveImageIndex((prev) => (prev + 1) % total)
                }
            }
        }

        window.addEventListener('paste', handlePaste)
        window.addEventListener('keydown', handleKeyDown)
        return () => {
            window.removeEventListener('paste', handlePaste)
            window.removeEventListener('keydown', handleKeyDown)
        }
    }, [imageModalOrder, canManageGe, handleUploadGeImages, getEffectiveGe])

    const handleCopyOrderSummary = (order: any) => {
        const items: OrderItemRow[] = order.items || []
        const lines = items.map((it) => {
            const pName = it.product_name || it.products?.name || ''
            const sku = it.products?.sku ? ` [${it.products.sku}]` : ''
            const { kg } = getItemKgValue(it, convertUnit)
            const kgSuffix = kg !== null && !isKgUnit(it.unit || it.products?.unit) ? ` (= ${formatNum(kg)} kg)` : ''
            return `- ${pName}${sku}: ${formatNum(it.quantity)} ${it.unit || ''}${kgSuffix}`
        })
        const partner = isInbound ? order.supplier?.name : order.customer_name
        const text = [
            `Phiếu: ${order.code} (${format(new Date(order.created_at), 'dd/MM/yyyy')})`,
            partner ? `Đối tác: ${partner}` : '',
            order.description ? `Ghi chú: ${order.description}` : '',
            ...lines,
        ]
            .filter(Boolean)
            .join('\n')

        navigator.clipboard.writeText(text)
        setCopiedOrderId(order.id)
        showToast('Đã copy số liệu phiếu để dán lên ERP', 'success')
        setTimeout(() => setCopiedOrderId(null), 1500)
    }

    const productSuggestions = useMemo(() => {
        const q = removeAccents(searchQuery.trim())
        if (!q || q.length < 1) return []
        const tokens = q.split(/\s+/).filter(Boolean)

        const scored: { prod: ProductSuggestion; score: number }[] = []
        for (const prod of productsList) {
            const aliasNorm = removeAccents(prod.aliases || '')
            const skuNorm = removeAccents(prod.sku || '')
            const intCodeNorm = removeAccents(prod.internal_code || '')
            const intNameNorm = removeAccents(prod.internal_name || '')
            const nameNorm = removeAccents(prod.name || '')
            const combined = `${aliasNorm} ${skuNorm} ${intCodeNorm} ${intNameNorm} ${nameNorm}`

            if (tokens.every((t) => combined.includes(t))) {
                let score = 1
                if (aliasNorm && tokens.every((t) => aliasNorm.includes(t))) score = 4
                else if (skuNorm && tokens.every((t) => skuNorm.includes(t))) score = 3
                else if (intCodeNorm && tokens.every((t) => intCodeNorm.includes(t))) score = 2
                scored.push({ prod, score })
            }
        }
        return scored
            .sort((a, b) => b.score - a.score)
            .slice(0, 8)
            .map((s) => s.prod)
    }, [searchQuery, productsList])

    const filteredOrders = useMemo(() => {
        const q = removeAccents(searchQuery.trim())
        const tokens = q ? q.split(/\s+/).filter(Boolean) : []

        return orders.filter((order) => {
            const ge = getEffectiveGe(order.id)

            if (geStatusFilter !== 'all' && ge.ge_status !== geStatusFilter) return false
            if (orderTypeFilter !== 'all' && order.order_type_id !== orderTypeFilter) return false
            if (orderStatusFilter !== 'all' && order.status !== orderStatusFilter) return false

            if (tokens.length > 0) {
                const partner = isInbound ? order.supplier?.name || '' : order.customer_name || ''
                const itemsText = (order.items || [])
                    .map((it: OrderItemRow) =>
                        [
                            it.product_name,
                            it.products?.name,
                            it.products?.sku,
                            it.products?.aliases,
                            it.products?.internal_code,
                            it.products?.internal_name,
                        ]
                            .filter(Boolean)
                            .join(' ')
                    )
                    .join(' ')

                const haystack = removeAccents(
                    [
                        order.code,
                        order.description,
                        partner,
                        order.warehouse_name,
                        getOrderTypeName(order),
                        ge.ge_code,
                        ge.ge_note,
                        ge.ge_warehouse,
                        itemsText,
                    ]
                        .filter(Boolean)
                        .join(' ')
                )
                if (!tokens.every((t) => haystack.includes(t))) return false
            }

            return true
        })
    }, [orders, getEffectiveGe, geStatusFilter, orderTypeFilter, orderStatusFilter, searchQuery, isInbound, getOrderTypeName])

    const stats = useMemo(() => {
        const counts = { total: orders.length, pending: 0, done: 0, issue: 0, not_required: 0 }
        for (const o of orders) {
            const st = getEffectiveGe(o.id).ge_status
            counts[st] = (counts[st] || 0) + 1
        }
        return counts
    }, [orders, getEffectiveGe])

    useEffect(() => {
        setCurrentPage(0)
    }, [searchQuery, geStatusFilter, orderTypeFilter, orderStatusFilter, startDate, endDate])

    const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE))
    const pagedOrders = useMemo(() => {
        const start = currentPage * PAGE_SIZE
        return filteredOrders.slice(start, start + PAGE_SIZE)
    }, [filteredOrders, currentPage])

    const handleQuickDate = (preset: 'today' | '7days' | 'month' | 'all') => {
        const now = new Date()
        if (preset === 'today') {
            const d = format(now, 'yyyy-MM-dd')
            setStartDate(d)
            setEndDate(d)
        } else if (preset === '7days') {
            setStartDate(format(subDays(now, 7), 'yyyy-MM-dd'))
            setEndDate(format(now, 'yyyy-MM-dd'))
        } else if (preset === 'month') {
            setStartDate(format(startOfMonth(now), 'yyyy-MM-dd'))
            setEndDate(format(now, 'yyyy-MM-dd'))
        } else {
            setStartDate('')
            setEndDate('')
        }
    }

    const handleExportExcel = async () => {
        try {
            const workbook = new ExcelJS.Workbook()
            const sheet = workbook.addWorksheet(isInbound ? 'Nhap Ge' : 'Xuat Ge')

            sheet.columns = [
                { header: 'Ngày', key: 'date', width: 13 },
                { header: 'Mã phiếu WMS', key: 'wms_code', width: 20 },
                { header: 'Sản phẩm', key: 'products', width: 38 },
                { header: 'Số lượng (kg)', key: 'total_kg', width: 15 },
                { header: 'Ghi chú phiếu / Đối tác', key: 'desc', width: 30 },
                { header: 'Số Thùng / ĐV', key: 'total_units', width: 18 },
                { header: 'ĐV Quy đổi', key: 'conv_rate', width: 13 },
                { header: 'MOVEMENT', key: 'movement', width: 20 },
                { header: 'KHO', key: 'warehouse', width: 16 },
                { header: 'Phiếu Xuất/Nhập trên GE', key: 'ge_code', width: 28 },
                { header: 'Trạng thái GE', key: 'ge_status', width: 16 },
                { header: 'Chênh lệch với GE', key: 'ge_diff', width: 16 },
                { header: 'Ghi chú GE', key: 'ge_note', width: 28 },
                { header: 'Ảnh phiếu GE', key: 'ge_image_url', width: 34 },
                { header: 'Người cập nhật', key: 'updated_by', width: 18 },
            ]

            const headerRow = sheet.getRow(1)
            headerRow.font = { bold: true, color: { argb: 'FF000000' } }
            headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } }
            headerRow.alignment = { vertical: 'middle', horizontal: 'center' }
            headerRow.height = 24

            filteredOrders.forEach((order) => {
                const ge = getEffectiveGe(order.id)
                const metrics = computeItemMetrics(order.items || [], convertUnit)
                const partner = isInbound ? order.supplier?.name : order.customer_name
                const descText = [partner, order.description].filter(Boolean).join(' - ')
                const productsText = (order.items || [])
                    .map((it: OrderItemRow) => `${it.product_name || it.products?.name || ''} (${formatNum(it.quantity)} ${it.unit || ''})`)
                    .join('; ')

                sheet.addRow({
                    date: order.created_at ? format(new Date(order.created_at), 'dd/MM/yyyy') : '',
                    wms_code: order.code,
                    products: productsText,
                    total_kg: metrics.totalKg ?? '',
                    desc: descText,
                    total_units: metrics.totalUnits ? `${metrics.totalUnits} ${metrics.unitLabel}`.trim() : '',
                    conv_rate: metrics.conversionRates.join(', '),
                    movement: getOrderTypeName(order),
                    warehouse: ge.ge_warehouse || order.warehouse_name || '',
                    ge_code: ge.ge_code,
                    ge_status: GE_STATUS_CONFIG[ge.ge_status]?.label || ge.ge_status,
                    ge_diff: ge.ge_diff !== '' ? Number(ge.ge_diff) : '',
                    ge_note: ge.ge_note,
                    ge_image_url: (ge.ge_image_urls || []).join('\n'),
                    updated_by: ge.updated_by_name || '',
                })
            })

            const buffer = await workbook.xlsx.writeBuffer()
            const blob = new Blob([buffer], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `${isInbound ? 'Nhap_Ge' : 'Xuat_Ge'}_${systemType}_${format(new Date(), 'yyyyMMdd_HHmm')}.xlsx`
            a.click()
            URL.revokeObjectURL(url)
            showToast('Đã xuất file Excel thành công', 'success')
        } catch (err: any) {
            showToast('Lỗi xuất Excel: ' + (err?.message || 'Không xác định'), 'error')
        }
    }

    if (!userLoading && !canViewGe) {
        return (
            <div className="p-6 max-w-2xl mx-auto mt-10">
                <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-2xl p-6 text-center space-y-3">
                    <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
                    <h2 className="text-lg font-bold text-stone-800 dark:text-stone-100">
                        Bạn không có quyền truy cập chức năng Đối chiếu GE
                    </h2>
                    <p className="text-sm text-stone-600 dark:text-stone-400">
                        Vui lòng liên hệ quản trị viên để được cấp quyền <strong>Đối chiếu GE (Xem / Quản lý)</strong> trong mục Phân quyền.
                    </p>
                </div>
            </div>
        )
    }

    if (!moduleEnabled) {
        return (
            <div className="p-6 max-w-2xl mx-auto mt-10">
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-6 text-center space-y-3">
                    <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto" />
                    <h2 className="text-lg font-bold text-stone-800 dark:text-stone-100">
                        Module Đối chiếu ERP (Ge) chưa được bật cho phân hệ này
                    </h2>
                    <p className="text-sm text-stone-600 dark:text-stone-400">
                        Vào <strong>Cài đặt → Phân hệ kho</strong> và bật tiện ích <strong>Đối chiếu ERP (Ge)</strong> để sử dụng Nhập Ge / Xuất Ge.
                    </p>
                </div>
            </div>
        )
    }

    return (
        <div className="p-4 md:p-5 space-y-3.5 max-w-full">
            {/* Compact Header + Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                    <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            isInbound
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                        }`}
                    >
                        {isInbound ? <ArrowDownToLine className="w-5 h-5" /> : <ArrowUpFromLine className="w-5 h-5" />}
                    </div>
                    <div className="min-w-0">
                        <h1 className="text-lg md:text-xl font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                            {isInbound ? 'Nhập Ge' : 'Xuất Ge'}
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-700">
                                Đối chiếu {isInbound ? 'Phiếu Nhập' : 'Phiếu Xuất'} → ERP
                            </span>
                        </h1>
                        <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                            Điền mã phiếu ERP (GE), trạng thái và ghi chú xử lý trực tiếp trên từng phiếu. Nhấn Enter để lưu nhanh.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                        type="button"
                        onClick={() => setShowReconcileModal(true)}
                        className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors cursor-pointer"
                    >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        Đối chiếu file GE
                    </button>
                    <button
                        onClick={handleExportExcel}
                        disabled={filteredOrders.length === 0}
                        className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs disabled:opacity-50 transition-colors cursor-pointer"
                    >
                        <Download className="w-3.5 h-3.5" />
                        Xuất Excel
                    </button>
                    <button
                        onClick={fetchData}
                        disabled={loading}
                        className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-medium bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors cursor-pointer"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                        Làm mới
                    </button>
                </div>
            </div>

            {/* Unified Card: Status Pills + Filters + Table (đồng bộ phong cách /inbound) */}
            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl shadow-xs overflow-hidden">
                {/* Status Filter Bar + Filters */}
                <div className="p-3 border-b border-stone-200 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-900 space-y-2.5">
                    {/* Row 1: Status filter pills */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => setGeStatusFilter('all')}
                                className={`h-8 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                                    geStatusFilter === 'all'
                                        ? 'bg-stone-900 text-white border-stone-900 dark:bg-stone-100 dark:text-stone-900'
                                        : 'bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:bg-stone-100'
                                }`}
                            >
                                Tất cả
                                <span className="px-1.5 py-0.2 rounded-full text-[11px] bg-black/15 dark:bg-white/15">
                                    {stats.total}
                                </span>
                            </button>

                            {(['pending', 'done', 'issue', 'not_required'] as GeStatus[]).map((st) => {
                                const cfg = GE_STATUS_CONFIG[st]
                                const active = geStatusFilter === st
                                return (
                                    <button
                                        key={st}
                                        type="button"
                                        onClick={() => setGeStatusFilter(active ? 'all' : st)}
                                        className={`h-8 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                                            active
                                                ? cfg.pillActive + ' ring-1 ring-inset ring-current/20'
                                                : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:bg-stone-100'
                                        }`}
                                    >
                                        <span className={`w-2 h-2 rounded-full ${cfg.dotClass}`} />
                                        {cfg.label}
                                        <span className="font-bold ml-0.5">{stats[st]}</span>
                                    </button>
                                )
                            })}
                        </div>

                        <div className="text-xs text-stone-500 dark:text-stone-400">
                            Hiển thị <strong className="text-stone-800 dark:text-stone-100">{filteredOrders.length}</strong> phiếu
                        </div>
                    </div>

                    {/* Row 2: Search + Select + Date */}
                    <div className="flex flex-wrap items-center gap-2">
                        <div ref={searchWrapRef} className="relative flex-1 min-w-[240px]">
                            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                value={searchQuery}
                                onFocus={() => setShowSuggestions(true)}
                                onChange={(e) => {
                                    setSearchQuery(e.target.value)
                                    setShowSuggestions(true)
                                }}
                                placeholder="Tìm mã phiếu, mã GE, tên viết tắt / SKU SP, đối tác, ghi chú..."
                                className="w-full h-9 pl-8 pr-7 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                            />
                            {searchQuery && (
                                <button
                                    onClick={() => setSearchQuery('')}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 cursor-pointer"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            )}

                            {showSuggestions && productSuggestions.length > 0 && (
                                <div className="absolute left-0 right-0 top-full mt-1 z-40 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg shadow-lg max-h-60 overflow-y-auto py-1">
                                    <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                                        Gợi ý sản phẩm (tên viết tắt / SKU)
                                    </div>
                                    {productSuggestions.map((p) => (
                                        <button
                                            key={p.id}
                                            type="button"
                                            onClick={() => {
                                                setSearchQuery(p.sku || p.aliases || p.name)
                                                setShowSuggestions(false)
                                            }}
                                            className="w-full px-3 py-1.5 text-left hover:bg-indigo-50 dark:hover:bg-stone-800 flex items-center justify-between gap-2 text-xs cursor-pointer"
                                        >
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                {p.aliases && (
                                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 text-[11px] font-semibold shrink-0">
                                                        <Tag className="w-2.5 h-2.5" />
                                                        {p.aliases}
                                                    </span>
                                                )}
                                                <span className="font-medium text-stone-800 dark:text-stone-100 truncate">
                                                    {p.name}
                                                </span>
                                            </div>
                                            {p.sku && (
                                                <span className="text-[11px] font-mono text-stone-500 shrink-0">{p.sku}</span>
                                            )}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        <select
                            value={orderTypeFilter}
                            onChange={(e) => setOrderTypeFilter(e.target.value)}
                            className="h-9 px-2.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200"
                        >
                            <option value="all">Tất cả loại phiếu</option>
                            {orderTypes.map((t) => (
                                <option key={t.id} value={t.id}>
                                    {t.name}
                                </option>
                            ))}
                        </select>

                        <select
                            value={orderStatusFilter}
                            onChange={(e) => setOrderStatusFilter(e.target.value)}
                            className="h-9 px-2.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200"
                        >
                            <option value="all">Mọi TT kho</option>
                            <option value="Completed">Đã hoàn thành</option>
                            <option value="Pending">Chờ xử lý</option>
                            <option value="Cancelled">Đã hủy</option>
                        </select>

                        <div className="flex items-center gap-1">
                            {[
                                { id: 'today', label: 'Hôm nay' },
                                { id: '7days', label: '7 ngày' },
                                { id: 'month', label: 'Tháng' },
                                { id: 'all', label: 'Tất cả' },
                            ].map((btn) => (
                                <button
                                    key={btn.id}
                                    type="button"
                                    onClick={() => handleQuickDate(btn.id as any)}
                                    className="h-9 px-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-xs font-medium cursor-pointer"
                                >
                                    {btn.label}
                                </button>
                            ))}
                        </div>

                        <div className="flex items-center gap-1 text-xs">
                            <input
                                type="date"
                                value={startDate}
                                onChange={(e) => setStartDate(e.target.value)}
                                className="h-9 px-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-800 dark:text-stone-100 text-xs"
                            />
                            <span className="text-stone-400">–</span>
                            <input
                                type="date"
                                value={endDate}
                                onChange={(e) => setEndDate(e.target.value)}
                                className="h-9 px-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-800 dark:text-stone-100 text-xs"
                            />
                        </div>
                    </div>
                </div>

                {/* Clean 7-Column Full-Fit Table (aligned single-row rhythm) */}
                <div className="overflow-x-auto">
                    <table className="w-full table-fixed text-left border-collapse min-w-[1040px]">
                        <colgroup>
                            <col className="w-[16%]" />
                            <col className="w-[23%]" />
                            <col className="w-[17%]" />
                            <col className="w-[12%]" />
                            <col className="w-[16%]" />
                            <col className="w-[7%]" />
                            <col className="w-[9%]" />
                        </colgroup>
                        <thead>
                            <tr className="bg-stone-50 dark:bg-stone-800/80 border-b border-stone-200 dark:border-stone-700 text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                                <th className="py-2.5 px-3">Phiếu kho</th>
                                <th className="py-2.5 px-3">Nội dung & Số liệu</th>
                                <th className="py-2.5 px-3 border-l border-stone-200/80 dark:border-stone-700">
                                    Mã phiếu ERP (GE)
                                </th>
                                <th className="py-2.5 px-2.5">Trạng thái GE</th>
                                <th className="py-2.5 px-2.5">Ghi chú GE</th>
                                <th className="py-2.5 px-2 text-center">Ảnh GE</th>
                                <th className="py-2.5 px-2 text-right pr-3">Thao tác</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200/80 dark:divide-stone-800">
                            {loading ? (
                                <tr>
                                    <td colSpan={7} className="py-14 text-center text-stone-400 text-sm">
                                        Đang tải danh sách phiếu...
                                    </td>
                                </tr>
                            ) : pagedOrders.length === 0 ? (
                                <tr>
                                    <td colSpan={7} className="py-14 text-center text-stone-400 text-sm">
                                        Không tìm thấy phiếu nào phù hợp bộ lọc.
                                    </td>
                                </tr>
                            ) : (
                                pagedOrders.map((order, rowIdx) => {
                                    const isStriped = rowIdx % 2 === 1
                                    const ge = getEffectiveGe(order.id)
                                    const dirty = isDirty(order.id)
                                    const saving = savingIds.has(order.id)
                                    const justSaved = savedJustNow.has(order.id)
                                    const isExpanded = expandedOrderIds.has(order.id)
                                    const items: OrderItemRow[] = order.items || []
                                    const metrics = computeItemMetrics(items, convertUnit)
                                    const typeName = getOrderTypeName(order)
                                    const partner = isInbound ? order.supplier?.name : order.customer_name
                                    const titleLine = [partner, order.description].filter(Boolean).join(' • ') ||
                                        (items[0]?.product_name || items[0]?.products?.name || '—')

                                    return (
                                        <React.Fragment key={order.id}>
                                            <tr
                                                className={`align-middle transition-colors group ${
                                                    ge.ge_status === 'issue'
                                                        ? isStriped
                                                            ? 'bg-rose-50/75 dark:bg-rose-950/25 hover:bg-rose-100/70'
                                                            : 'bg-rose-50/40 dark:bg-rose-950/15 hover:bg-rose-100/60'
                                                        : ge.ge_status === 'done'
                                                        ? isStriped
                                                            ? 'bg-emerald-50/55 dark:bg-emerald-950/20 hover:bg-emerald-100/50 dark:hover:bg-emerald-950/35'
                                                            : 'bg-emerald-50/20 dark:bg-emerald-950/5 hover:bg-emerald-100/40 dark:hover:bg-emerald-950/30'
                                                        : isStriped
                                                        ? 'bg-slate-100/70 dark:bg-stone-800/45 hover:bg-indigo-50/55 dark:hover:bg-indigo-950/25'
                                                        : 'bg-white dark:bg-stone-900 hover:bg-indigo-50/55 dark:hover:bg-indigo-950/25'
                                                }`}
                                            >
                                                {/* Col 1: Phiếu kho (2 dòng gọn) */}
                                                <td className="py-2.5 px-3">
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        <button
                                                            type="button"
                                                            onClick={() => setDetailOrder(order)}
                                                            className="text-[13px] font-bold font-mono text-indigo-600 dark:text-indigo-400 hover:underline truncate cursor-pointer"
                                                            title={order.code}
                                                        >
                                                            {order.code}
                                                        </button>
                                                        <span
                                                            className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 leading-none ${getOrderTypeBadgeColor(
                                                                typeName
                                                            )}`}
                                                        >
                                                            {typeName}
                                                        </span>
                                                    </div>
                                                    <div className="text-[11px] text-stone-400 mt-1 truncate">
                                                        {order.created_at ? format(new Date(order.created_at), 'dd/MM/yyyy HH:mm') : ''}
                                                        {order.warehouse_name ? ` • ${order.warehouse_name}` : ''}
                                                    </div>
                                                </td>

                                                {/* Col 2: Nội dung & Số liệu (2 dòng gọn) */}
                                                <td className="py-2.5 px-3">
                                                    <div
                                                        className="text-xs font-medium text-stone-800 dark:text-stone-200 truncate"
                                                        title={titleLine}
                                                    >
                                                        {titleLine}
                                                    </div>
                                                    <div className="flex items-center gap-1.5 mt-1 text-[11px]">
                                                        {metrics.totalKg !== null && (
                                                            <span className="font-bold text-stone-800 dark:text-stone-100">
                                                                {formatNum(metrics.totalKg)} kg
                                                            </span>
                                                        )}
                                                        {metrics.totalKg !== null && metrics.totalUnits > 0 && (
                                                            <span className="text-stone-300 dark:text-stone-600">•</span>
                                                        )}
                                                        {metrics.totalUnits > 0 && (
                                                            <span className="font-medium text-blue-600 dark:text-blue-400 truncate">
                                                                {formatNum(metrics.totalUnits)} {metrics.shortUnitLabel}
                                                            </span>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleExpand(order.id)}
                                                            className="ml-auto inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium text-stone-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-stone-800 transition-colors shrink-0 cursor-pointer"
                                                        >
                                                            <Package className="w-3 h-3" />
                                                            {items.length} SP
                                                            {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                                        </button>
                                                    </div>
                                                </td>

                                                {/* Col 3: Mã phiếu ERP (GE) */}
                                                <td className="py-2.5 px-3 border-l border-stone-100 dark:border-stone-800">
                                                    <input
                                                        type="text"
                                                        value={ge.ge_code}
                                                        disabled={!canManageGe}
                                                        onChange={(e) => updateDraft(order.id, { ge_code: e.target.value })}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter' && canManageGe) {
                                                                e.preventDefault()
                                                                saveGeRecord(order.id)
                                                            }
                                                        }}
                                                        placeholder={canManageGe ? 'Nhập mã phiếu GE...' : '—'}
                                                        className="w-full h-8 px-2.5 text-xs font-mono font-medium rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 hover:border-stone-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 disabled:bg-stone-50 disabled:text-stone-500 disabled:cursor-not-allowed transition-colors"
                                                    />
                                                </td>

                                                {/* Col 4: Trạng thái GE */}
                                                <td className="py-2.5 px-2.5">
                                                    <select
                                                        value={ge.ge_status}
                                                        disabled={!canManageGe}
                                                        onChange={(e) => {
                                                            const newStatus = e.target.value as GeStatus
                                                            const updated: GeRecord = {
                                                                ...ge,
                                                                ge_status: newStatus,
                                                            }
                                                            updateDraft(order.id, updated)
                                                            saveGeRecord(order.id, updated)
                                                        }}
                                                        className={`w-full h-8 px-2 text-xs font-semibold rounded-md border focus:outline-none transition-colors disabled:opacity-75 disabled:cursor-not-allowed ${
                                                            canManageGe ? 'cursor-pointer' : ''
                                                        } ${
                                                            GE_STATUS_CONFIG[ge.ge_status].selectClass
                                                        }`}
                                                    >
                                                        <option value="pending">Chưa làm</option>
                                                        <option value="done">Đã nhập GE</option>
                                                        <option value="issue">Sai sót / Lệch</option>
                                                        <option value="not_required">Không cần GE</option>
                                                    </select>
                                                </td>

                                                {/* Col 5: Ghi chú GE */}
                                                <td className="py-2.5 px-2.5">
                                                    <input
                                                        type="text"
                                                        value={ge.ge_note}
                                                        disabled={!canManageGe}
                                                        onChange={(e) => updateDraft(order.id, { ge_note: e.target.value })}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter' && canManageGe) {
                                                                e.preventDefault()
                                                                saveGeRecord(order.id)
                                                            }
                                                        }}
                                                        placeholder={canManageGe ? 'Ghi chú...' : '—'}
                                                        title={
                                                            ge.updated_by_name && ge.updated_at
                                                                ? `Cập nhật bởi ${ge.updated_by_name} lúc ${format(new Date(ge.updated_at), 'dd/MM/yyyy HH:mm')}`
                                                                : undefined
                                                        }
                                                        className="w-full h-8 px-2.5 text-xs rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 hover:border-stone-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 disabled:bg-stone-50 disabled:text-stone-500 disabled:cursor-not-allowed transition-colors"
                                                    />
                                                </td>

                                                {/* Col 6: Ảnh chụp màn hình phiếu GE (nhiều ảnh) */}
                                                <td className="py-2.5 px-2 text-center">
                                                    <div className="flex items-center justify-center">
                                                        {uploadingImageOrderId === order.id ? (
                                                            <div className="w-11 h-8 rounded-md border border-indigo-200 bg-indigo-50/70 dark:bg-indigo-950/40 dark:border-indigo-800 inline-flex items-center justify-center">
                                                                <Loader2 className="w-4 h-4 text-indigo-600 animate-spin" />
                                                            </div>
                                                        ) : ge.ge_image_urls.length > 0 ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => setImageModalOrder(order)}
                                                                title={`Xem ${ge.ge_image_urls.length} ảnh phiếu GE${canManageGe ? ' hoặc tải thêm' : ''}`}
                                                                className="relative group/thumb w-11 h-8 rounded-md overflow-hidden border border-emerald-300 dark:border-emerald-700 bg-stone-100 dark:bg-stone-800 shadow-xs hover:ring-2 hover:ring-emerald-500/40 transition-all cursor-pointer"
                                                            >
                                                                <img
                                                                    src={ge.ge_image_urls[0]}
                                                                    alt={`Phiếu GE ${order.code}`}
                                                                    className="w-full h-full object-cover group-hover/thumb:scale-105 transition-transform"
                                                                />
                                                                {ge.ge_image_urls.length > 1 && (
                                                                    <span className="absolute bottom-0 right-0 px-1 py-0.2 bg-stone-900/80 text-white text-[9px] font-bold leading-tight rounded-tl">
                                                                        +{ge.ge_image_urls.length - 1}
                                                                    </span>
                                                                )}
                                                            </button>
                                                        ) : canManageGe ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => setImageModalOrder(order)}
                                                                title="Đính kèm ảnh chụp màn hình phiếu GE (chọn nhiều file hoặc Ctrl+V)"
                                                                className="w-10 h-8 rounded-md border border-dashed border-stone-300 dark:border-stone-700 text-stone-400 hover:text-indigo-600 hover:border-indigo-400 hover:bg-indigo-50/60 dark:hover:bg-indigo-950/30 inline-flex items-center justify-center transition-colors cursor-pointer"
                                                            >
                                                                <ImagePlus className="w-4 h-4" />
                                                            </button>
                                                        ) : (
                                                            <span className="text-xs text-stone-300 dark:text-stone-600">—</span>
                                                        )}
                                                    </div>
                                                </td>

                                                {/* Col 7: Actions (3 nút nằm ngang thẳng tắp) */}
                                                <td className="py-2.5 px-2 pr-3">
                                                    <div className="flex items-center justify-end gap-1">
                                                        {canManageGe && (
                                                            <button
                                                                type="button"
                                                                onClick={() => saveGeRecord(order.id)}
                                                                disabled={saving || !dirty}
                                                                title={dirty ? 'Lưu thay đổi (Enter)' : 'Đã lưu'}
                                                                className={`w-8 h-8 rounded-md inline-flex items-center justify-center transition-colors ${
                                                                    dirty
                                                                        ? 'bg-orange-600 hover:bg-orange-700 text-white shadow-xs cursor-pointer'
                                                                        : justSaved
                                                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                                        : 'text-stone-300 dark:text-stone-600 cursor-default'
                                                                }`}
                                                            >
                                                                {justSaved ? (
                                                                    <Check className="w-4 h-4" />
                                                                ) : (
                                                                    <Save className="w-4 h-4" />
                                                                )}
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => handleCopyOrderSummary(order)}
                                                            title="Copy số liệu phiếu để nhập ERP"
                                                            className="w-8 h-8 rounded-md text-stone-400 hover:text-stone-800 hover:bg-stone-100 dark:hover:bg-stone-800 inline-flex items-center justify-center transition-colors cursor-pointer"
                                                        >
                                                            {copiedOrderId === order.id ? (
                                                                <Check className="w-4 h-4 text-emerald-600" />
                                                            ) : (
                                                                <Copy className="w-4 h-4" />
                                                            )}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setDetailOrder(order)}
                                                            title="Xem chi tiết phiếu kho"
                                                            className="w-8 h-8 rounded-md text-stone-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-stone-800 inline-flex items-center justify-center transition-colors cursor-pointer"
                                                        >
                                                            <Eye className="w-4 h-4" />
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>

                                            {/* Expandable Items Detail Sub-row */}
                                            {isExpanded && (
                                                <tr className="bg-stone-50/90 dark:bg-stone-800/40">
                                                    <td colSpan={7} className="px-4 py-3 border-t border-dashed border-stone-200 dark:border-stone-700">
                                                        <div className="flex items-center justify-between mb-2">
                                                            <div className="text-xs font-semibold text-stone-700 dark:text-stone-200">
                                                                Chi tiết {items.length} mặt hàng trong phiếu <span className="font-mono text-indigo-600">{order.code}</span>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                onClick={() => toggleExpand(order.id)}
                                                                className="text-xs text-stone-500 hover:text-stone-800 inline-flex items-center gap-1 cursor-pointer"
                                                            >
                                                                Thu gọn <ChevronUp className="w-3.5 h-3.5" />
                                                            </button>
                                                        </div>
                                                        <div className="max-h-64 overflow-y-auto rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900">
                                                            <table className="w-full text-xs">
                                                                <thead className="bg-stone-50 dark:bg-stone-800 text-stone-500 sticky top-0">
                                                                    <tr>
                                                                        <th className="py-1.5 px-2.5 text-left w-10">#</th>
                                                                        <th className="py-1.5 px-2.5 text-left">Mã SKU</th>
                                                                        <th className="py-1.5 px-2.5 text-left">Tên sản phẩm</th>
                                                                        <th className="py-1.5 px-2.5 text-right">Số lượng</th>
                                                                        <th className="py-1.5 px-2.5 text-left">Đơn vị</th>
                                                                        <th className="py-1.5 px-2.5 text-right">Quy đổi (kg)</th>
                                                                    </tr>
                                                                </thead>
                                                                <tbody className="divide-y divide-stone-200/80 dark:divide-stone-800">
                                                                    {items.map((it, idx) => {
                                                                        const unit = it.unit || it.products?.unit || ''
                                                                        const { kg: kgVal } = getItemKgValue(it, convertUnit)
                                                                        return (
                                                                            <tr key={it.id} className="hover:bg-stone-50 dark:hover:bg-stone-800/50">
                                                                                <td className="py-1.5 px-2.5 text-stone-400">{idx + 1}</td>
                                                                                <td className="py-1.5 px-2.5 font-mono text-stone-600 dark:text-stone-300">
                                                                                    {it.products?.sku || '—'}
                                                                                </td>
                                                                                <td className="py-1.5 px-2.5 font-medium text-stone-800 dark:text-stone-100">
                                                                                    {it.product_name || it.products?.name}
                                                                                </td>
                                                                                <td className="py-1.5 px-2.5 text-right font-semibold text-stone-900 dark:text-stone-100">
                                                                                    {formatNum(it.quantity)}
                                                                                </td>
                                                                                <td className="py-1.5 px-2.5 text-stone-600 dark:text-stone-400">
                                                                                    {unit}
                                                                                </td>
                                                                                <td className="py-1.5 px-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                                                                                    {kgVal !== null && kgVal > 0 ? `${formatNum(kgVal)} kg` : '—'}
                                                                                </td>
                                                                            </tr>
                                                                        )
                                                                    })}
                                                                </tbody>
                                                                {metrics.totalKg !== null && (
                                                                    <tfoot className="bg-stone-50 dark:bg-stone-800/80 border-t border-stone-200 dark:border-stone-700 font-semibold">
                                                                        <tr>
                                                                            <td colSpan={3} className="py-1.5 px-2.5 text-right text-stone-600 dark:text-stone-300">
                                                                                Tổng quy đổi:
                                                                            </td>
                                                                            <td className="py-1.5 px-2.5 text-right text-stone-900 dark:text-stone-100">
                                                                                {metrics.totalUnits > 0 ? formatNum(metrics.totalUnits) : '—'}
                                                                            </td>
                                                                            <td className="py-1.5 px-2.5 text-stone-500">
                                                                                {metrics.shortUnitLabel}
                                                                            </td>
                                                                            <td className="py-1.5 px-2.5 text-right text-emerald-700 dark:text-emerald-300">
                                                                                {formatNum(metrics.totalKg)} kg
                                                                            </td>
                                                                        </tr>
                                                                    </tfoot>
                                                                )}
                                                            </table>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                        </React.Fragment>
                                    )
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Pagination */}
                {filteredOrders.length > PAGE_SIZE && (
                    <div className="px-4 py-2.5 border-t border-stone-200 dark:border-stone-800 flex items-center justify-between text-xs text-stone-600 dark:text-stone-400 bg-stone-50/40 dark:bg-stone-900">
                        <div>
                            Trang <strong>{currentPage + 1}</strong> / {totalPages} ({filteredOrders.length} phiếu)
                        </div>
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                disabled={currentPage === 0}
                                onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
                                className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 disabled:opacity-40 hover:bg-stone-50 inline-flex items-center gap-1 cursor-pointer"
                            >
                                <ChevronLeft className="w-3.5 h-3.5" /> Trước
                            </button>
                            <button
                                type="button"
                                disabled={currentPage >= totalPages - 1}
                                onClick={() => setCurrentPage((p) => Math.min(totalPages - 1, p + 1))}
                                className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 disabled:opacity-40 hover:bg-stone-50 inline-flex items-center gap-1 cursor-pointer"
                            >
                                Sau <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Modal Đính kèm & Xem Nhiều Ảnh Chụp Màn Hình Phiếu GE (Gallery) */}
            {imageModalOrder && (() => {
                const modalGe = getEffectiveGe(imageModalOrder.id)
                const modalImages = modalGe.ge_image_urls || []
                const safeIdx = Math.min(activeImageIndex, Math.max(0, modalImages.length - 1))
                const currentRawUrl = modalImages[safeIdx] || null
                const hiResImageUrl = currentRawUrl ? currentRawUrl.replace(/=w\d+$/, '=w2000') : null
                const isUploadingThis = uploadingImageOrderId === imageModalOrder.id

                const goPrev = () => {
                    if (modalImages.length <= 1) return
                    setIsImageZoomed(false)
                    setActiveImageIndex((safeIdx - 1 + modalImages.length) % modalImages.length)
                }
                const goNext = () => {
                    if (modalImages.length <= 1) return
                    setIsImageZoomed(false)
                    setActiveImageIndex((safeIdx + 1) % modalImages.length)
                }

                return (
                    <div
                        className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4"
                        onClick={() => setImageModalOrder(null)}
                    >
                        <div
                            className={`bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-2xl shadow-2xl w-full max-h-[95vh] flex flex-col overflow-hidden transition-all ${
                                modalImages.length > 0 ? 'max-w-[94vw] xl:max-w-7xl' : 'max-w-2xl'
                            }`}
                            onClick={(e) => e.stopPropagation()}
                            onDragOver={(e) => {
                                if (!canManageGe) return
                                e.preventDefault()
                                setIsDraggingImage(true)
                            }}
                            onDragLeave={() => setIsDraggingImage(false)}
                            onDrop={(e) => {
                                if (!canManageGe) return
                                e.preventDefault()
                                setIsDraggingImage(false)
                                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                                    handleUploadGeImages(imageModalOrder, e.dataTransfer.files)
                                }
                            }}
                        >
                            {/* Modal Header */}
                            <div className="px-4 py-2.5 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-3 bg-stone-50/70 dark:bg-stone-900 shrink-0">
                                <div className="min-w-0 flex items-center gap-2 flex-wrap">
                                    <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                                        Ảnh chụp màn hình phiếu GE
                                        <span className="font-mono text-xs px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                            {imageModalOrder.code}
                                        </span>
                                    </h3>
                                    {modalGe.ge_code && (
                                        <span className="text-xs text-stone-500 dark:text-stone-400">
                                            • Mã GE: <span className="font-mono font-semibold text-stone-700 dark:text-stone-200">{modalGe.ge_code}</span>
                                        </span>
                                    )}
                                    {modalImages.length > 0 && (
                                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                            Ảnh {safeIdx + 1} / {modalImages.length}
                                        </span>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setImageModalOrder(null)}
                                    className="w-8 h-8 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/70 dark:hover:bg-stone-800 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            {/* Hidden Multi-File Input */}
                            <input
                                ref={geImageInputRef}
                                type="file"
                                accept="image/*"
                                multiple
                                className="hidden"
                                onChange={(e) => {
                                    if (e.target.files && e.target.files.length > 0) {
                                        handleUploadGeImages(imageModalOrder, e.target.files)
                                    }
                                }}
                            />

                            {/* Modal Body */}
                            <div className="p-3 sm:p-4 flex-1 min-h-0 flex flex-col">
                                {isUploadingThis ? (
                                    <div className="h-64 rounded-xl border-2 border-dashed border-indigo-300 dark:border-indigo-700 bg-indigo-50/40 dark:bg-indigo-950/20 flex flex-col items-center justify-center gap-2.5 text-indigo-600 dark:text-indigo-400">
                                        <Loader2 className="w-8 h-8 animate-spin" />
                                        <p className="text-sm font-medium">Đang tải ảnh phiếu GE lên...</p>
                                    </div>
                                ) : hiResImageUrl ? (
                                    <div className="flex flex-col flex-1 min-h-0 gap-3">
                                        {/* Main Image Viewer with Prev/Next Arrows */}
                                        <div className="relative flex-1 min-h-0">
                                            <div
                                                className={`h-full rounded-xl border transition-colors bg-stone-100/80 dark:bg-stone-950 ${
                                                    isDraggingImage
                                                        ? 'border-indigo-500 ring-2 ring-indigo-500/30'
                                                        : 'border-stone-200 dark:border-stone-700'
                                                } ${
                                                    isImageZoomed
                                                        ? 'overflow-auto p-2 cursor-zoom-out max-h-[70vh]'
                                                        : 'overflow-hidden flex items-center justify-center p-2 cursor-zoom-in'
                                                }`}
                                                onClick={() => setIsImageZoomed((z) => !z)}
                                                title={isImageZoomed ? 'Bấm để thu vừa màn hình' : 'Bấm để phóng to đọc chi tiết'}
                                            >
                                                <img
                                                    src={hiResImageUrl}
                                                    alt={`Ảnh phiếu GE ${imageModalOrder.code} (${safeIdx + 1}/${modalImages.length})`}
                                                    className={
                                                        isImageZoomed
                                                            ? 'max-w-none w-auto h-auto mx-auto'
                                                            : 'max-h-[68vh] max-w-full w-auto h-auto object-contain'
                                                    }
                                                />
                                            </div>

                                            {/* Prev / Next Carousel Buttons */}
                                            {modalImages.length > 1 && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation()
                                                            goPrev()
                                                        }}
                                                        title="Ảnh trước (←)"
                                                        className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-stone-900/70 hover:bg-stone-900 text-white shadow-lg backdrop-blur-xs inline-flex items-center justify-center transition-all cursor-pointer"
                                                    >
                                                        <ChevronLeft className="w-5 h-5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation()
                                                            goNext()
                                                        }}
                                                        title="Ảnh tiếp theo (→)"
                                                        className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-stone-900/70 hover:bg-stone-900 text-white shadow-lg backdrop-blur-xs inline-flex items-center justify-center transition-all cursor-pointer"
                                                    >
                                                        <ChevronRight className="w-5 h-5" />
                                                    </button>
                                                </>
                                            )}
                                        </div>

                                        {/* Thumbnail Strip (khi có >= 1 ảnh) */}
                                        <div className="flex items-center gap-2 overflow-x-auto pb-0.5 shrink-0">
                                            {modalImages.map((url, idx) => (
                                                <button
                                                    key={`${url}-${idx}`}
                                                    type="button"
                                                    onClick={() => {
                                                        setActiveImageIndex(idx)
                                                        setIsImageZoomed(false)
                                                    }}
                                                    className={`relative w-16 h-12 rounded-lg overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                                                        idx === safeIdx
                                                            ? 'border-indigo-600 ring-2 ring-indigo-500/30'
                                                            : 'border-stone-200 dark:border-stone-700 opacity-70 hover:opacity-100'
                                                    }`}
                                                >
                                                    <img
                                                        src={url}
                                                        alt={`Ảnh ${idx + 1}`}
                                                        className="w-full h-full object-cover"
                                                    />
                                                    <span className="absolute bottom-0 right-0 px-1 bg-black/70 text-white text-[9px] font-bold">
                                                        {idx + 1}
                                                    </span>
                                                </button>
                                            ))}
                                            {canManageGe && (
                                                <button
                                                    type="button"
                                                    onClick={() => geImageInputRef.current?.click()}
                                                    title="Thêm ảnh mới"
                                                    className="w-16 h-12 rounded-lg border-2 border-dashed border-stone-300 dark:border-stone-700 hover:border-indigo-500 hover:bg-indigo-50/50 text-stone-400 hover:text-indigo-600 inline-flex flex-col items-center justify-center shrink-0 transition-colors cursor-pointer"
                                                >
                                                    <ImagePlus className="w-4 h-4" />
                                                    <span className="text-[9px] font-medium mt-0.5">Thêm</span>
                                                </button>
                                            )}
                                        </div>

                                        {/* Footer Actions */}
                                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 shrink-0 pt-1 border-t border-stone-100 dark:border-stone-800">
                                            <span className="inline-flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                                                <ClipboardPaste className="w-3.5 h-3.5 text-indigo-500" />
                                                Bấm ảnh để phóng to • Phím <kbd className="px-1 py-0.5 rounded bg-stone-100 dark:bg-stone-800 border border-stone-300 dark:border-stone-600 font-mono text-[10px]">←</kbd> <kbd className="px-1 py-0.5 rounded bg-stone-100 dark:bg-stone-800 border border-stone-300 dark:border-stone-600 font-mono text-[10px]">→</kbd> chuyển ảnh{canManageGe && <> • <kbd className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 border border-stone-300 dark:border-stone-600 font-mono text-[10px]">Ctrl + V</kbd> dán thêm ảnh</>}
                                            </span>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setIsImageZoomed((z) => !z)}
                                                    className="h-8 px-3 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 hover:bg-stone-50 text-stone-700 dark:text-stone-200 inline-flex items-center gap-1.5 font-medium transition-colors cursor-pointer"
                                                >
                                                    {isImageZoomed ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                                                    {isImageZoomed ? 'Thu vừa' : 'Phóng to'}
                                                </button>
                                                <a
                                                    href={hiResImageUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="h-8 px-3 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 hover:bg-stone-50 text-stone-700 dark:text-stone-200 inline-flex items-center gap-1.5 font-medium transition-colors"
                                                >
                                                    <ExternalLink className="w-3.5 h-3.5" />
                                                    Mở tab mới
                                                </a>
                                                {canManageGe && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => geImageInputRef.current?.click()}
                                                            className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5 font-medium transition-colors cursor-pointer"
                                                        >
                                                            <Upload className="w-3.5 h-3.5" />
                                                            Thêm ảnh
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveGeImageAt(imageModalOrder.id, safeIdx)}
                                                            className="h-8 px-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-700 dark:text-rose-300 inline-flex items-center gap-1.5 font-medium transition-colors cursor-pointer"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                            Xóa ảnh này
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                ) : (
                                    <div
                                        onClick={() => geImageInputRef.current?.click()}
                                        className={`h-60 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-3 p-6 text-center transition-colors cursor-pointer ${
                                            isDraggingImage
                                                ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                                                : 'border-stone-300 dark:border-stone-700 bg-stone-50/60 dark:bg-stone-800/40 hover:border-indigo-400 hover:bg-indigo-50/30'
                                        }`}
                                    >
                                        <div className="w-12 h-12 rounded-2xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                                            <ImagePlus className="w-6 h-6" />
                                        </div>
                                        <div className="space-y-1">
                                            <p className="text-sm font-semibold text-stone-800 dark:text-stone-100">
                                                Nhấn <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-stone-800 border border-stone-300 dark:border-stone-600 font-mono text-xs">Ctrl + V</kbd> để dán ảnh chụp màn hình ngay
                                            </p>
                                            <p className="text-xs text-stone-500 dark:text-stone-400">
                                                Hoặc bấm vào đây / kéo thả một hoặc nhiều file ảnh phiếu GE (PNG, JPG, WebP — tối đa 10MB/ảnh)
                                            </p>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )
            })()}

            {/* Modal Đối chiếu File Xuất - Nhập - Tồn GE */}
            {showReconcileModal && (
                <GeReconcileModal
                    direction={direction}
                    systemType={systemType}
                    defaultStartDate={startDate}
                    defaultEndDate={endDate}
                    productsList={productsList}
                    onClose={() => setShowReconcileModal(false)}
                />
            )}

            {/* Detail Modal */}
            {detailOrder &&
                (isInbound ? (
                    <InboundOrderDetailModal
                        order={detailOrder}
                        onClose={() => setDetailOrder(null)}
                        onUpdate={fetchData}
                    />
                ) : (
                    <OutboundOrderDetailModal
                        order={detailOrder}
                        onClose={() => setDetailOrder(null)}
                        onUpdate={fetchData}
                    />
                ))}
        </div>
    )
}
