'use client'

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { supabase } from '@/lib/supabaseClient'
import {
    Map as MapIcon, Search, RefreshCcw, Download, Calendar,
    History, ArrowRight, Package, MapPin, Globe,
    ChevronLeft, ChevronRight, Info, Activity, Clock,
    User, Move, LogOut, PackagePlus, SlidersHorizontal,
    X, LayoutList, Table2, RotateCcw, Sparkles, CornerDownLeft, Scale, CheckCircle2, Loader2
} from 'lucide-react'
import { useToast } from '@/components/ui/ToastProvider'
import { useSystem } from '@/contexts/SystemContext'
import { format, subDays, parseISO, startOfDay, endOfDay, isToday, isYesterday } from 'date-fns'
import { vi } from 'date-fns/locale'
import { exportWarehouseMovementsToExcel } from '@/lib/warehouseMovementExcelExport'
import { extractWeightFromName } from '@/lib/unitConversion'
import { decodeSTT, encodeSTT } from '@/lib/numberUtils'
import { calculateSearchScore, matchSearch } from '@/lib/searchUtils'
import { fetchAffixTagSet, resolveDisplayProductName } from '@/lib/productNameResolver'

type MovementType = 'assigned' | 'moved' | 'exported' | 'replaced' | 'unknown'
type DatePreset = 'today' | '3days' | '7days' | '30days' | 'all' | 'custom'
type ViewMode = 'timeline' | 'table'

interface MovementProductItem {
    name: string
    sku: string
    quantity: number
    unit: string
    aliases?: string | null
    internalCode?: string | null
    internalName?: string | null
}

interface MovementLotInfo {
    id: string
    code: string
    productionOrderCode?: string | null
    productionLotCode?: string | null
    dailySeq?: number | string | null
    inboundDate?: string | null
    status?: string | null
    isDeleted?: boolean
    products: MovementProductItem[]
    totalWeightKg: number
}

interface MapMovement {
    id: string
    type: MovementType
    createdAt: string
    performedBy: {
        id: string
        fullName: string
        email: string
    } | null
    position: {
        id: string
        code: string
    }
    lot: MovementLotInfo | null
    oldLot: MovementLotInfo | null
    sourcePositionCode?: string
}

interface PositionMovementRow {
    id: string
    company_id: string | null
    system_code: string
    movement_type: MovementType
    position_id: string | null
    position_code: string
    source_position_id: string | null
    source_position_code: string | null
    lot_id: string | null
    old_lot_id: string | null
    performed_by: string | null
    created_at: string
}

interface ProductCatalogItem {
    id: string
    name: string
    sku: string
    unit: string | null
    weight_kg?: number | null
    aliases?: string | null
    internal_code?: string | null
    internal_name?: string | null
}

interface PositionCatalogItem {
    id: string
    code: string
    lot_id: string | null
}

interface MovementCounts {
    all: number
    assigned: number
    moved: number
    exported: number
    replaced: number
}

type QuickSuggestionItem =
    | { kind: 'position'; position: PositionCatalogItem; score: number }
    | { kind: 'product'; product: ProductCatalogItem; score: number; matchedAlias?: string }

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export default function WarehouseMapLogPage() {
    const { currentSystem, hasModule } = useSystem()
    const { showToast } = useToast()

    const [loading, setLoading] = useState(true)
    const [exporting, setExporting] = useState(false)
    const [datePreset, setDatePreset] = useState<DatePreset>('7days')
    const [dateFrom, setDateFrom] = useState(() => format(subDays(new Date(), 7), 'yyyy-MM-dd'))
    const [dateTo, setDateTo] = useState(() => format(new Date(), 'yyyy-MM-dd'))
    const [autoExpandedAllTime, setAutoExpandedAllTime] = useState(false)

    // Server-side paginated movements & KPI counts
    const [movements, setMovements] = useState<MapMovement[]>([])
    const [stats, setStats] = useState<MovementCounts>({
        all: 0,
        assigned: 0,
        moved: 0,
        exported: 0,
        replaced: 0
    })

    const [catalogProducts, setCatalogProducts] = useState<ProductCatalogItem[]>([])
    const [positionSuggestions, setPositionSuggestions] = useState<PositionCatalogItem[]>([])
    const [exactMatchedPosition, setExactMatchedPosition] = useState<PositionCatalogItem | null>(null)
    const [spotlightCurrentLot, setSpotlightCurrentLot] = useState<MovementLotInfo | null>(null)

    // View & Server Pagination
    const [viewMode, setViewMode] = useState<ViewMode>('timeline')
    const [showAdvancedFilters, setShowAdvancedFilters] = useState(true)
    const [currentPage, setCurrentPage] = useState(1)
    const [pageSize, setPageSize] = useState(30)

    // Filter Inputs
    const [searchTerm, setSearchTerm] = useState('')
    const [typeFilter, setTypeFilter] = useState<'all' | MovementType>('all')
    const [prodOrderSearch, setProdOrderSearch] = useState('')
    const [prodLotSearch, setProdLotSearch] = useState('')
    const [productSearch, setProductSearch] = useState('')
    const [inboundDateFilter, setInboundDateFilter] = useState('')

    // Debounced terms for server queries
    const [debouncedSearch, setDebouncedSearch] = useState('')
    const [debouncedProdOrder, setDebouncedProdOrder] = useState('')
    const [debouncedProdLot, setDebouncedProdLot] = useState('')
    const [debouncedProduct, setDebouncedProduct] = useState('')

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchTerm.trim())
            setDebouncedProdOrder(prodOrderSearch.trim())
            setDebouncedProdLot(prodLotSearch.trim())
            setDebouncedProduct(productSearch.trim())
        }, 260)
        return () => clearTimeout(timer)
    }, [searchTerm, prodOrderSearch, prodLotSearch, productSearch])

    // Reset to page 1 when filters change
    useEffect(() => {
        setCurrentPage(1)
    }, [
        debouncedSearch,
        typeFilter,
        debouncedProdOrder,
        debouncedProdLot,
        debouncedProduct,
        inboundDateFilter,
        dateFrom,
        dateTo,
        datePreset
    ])

    // Autocomplete dropdown refs
    const [showProductSuggestions, setShowProductSuggestions] = useState(false)
    const [highlightedProdIdx, setHighlightedProdIdx] = useState(-1)
    const productSearchRef = useRef<HTMLDivElement>(null)

    const [showQuickSuggestions, setShowQuickSuggestions] = useState(false)
    const [highlightedQuickIdx, setHighlightedQuickIdx] = useState(-1)
    const quickSearchRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (productSearchRef.current && !productSearchRef.current.contains(e.target as Node)) {
                setShowProductSuggestions(false)
            }
            if (quickSearchRef.current && !quickSearchRef.current.contains(e.target as Node)) {
                setShowQuickSuggestions(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    // Load lightweight product catalog once per system (supports aliases & autocomplete without loading 7,000 positions upfront!)
    useEffect(() => {
        if (!currentSystem?.code) return
        let isMounted = true

        const loadProducts = async () => {
            const { data } = await supabase
                .from('products')
                .select('id, name, sku, unit, weight_kg, aliases, internal_code, internal_name')
                .eq('system_code', currentSystem.code)
                .order('name')
                .limit(3000)
            if (isMounted && data) {
                setCatalogProducts(data as ProductCatalogItem[])
            }
        }

        loadProducts()
        return () => {
            isMounted = false
        }
    }, [currentSystem?.code])

    const catalogProdMap = useMemo(() => {
        return new Map<string, ProductCatalogItem>(catalogProducts.map(p => [p.id, p]))
    }, [catalogProducts])

    // Live lightweight autocomplete query for top 8 positions when typing (>= 2 chars)
    useEffect(() => {
        if (!currentSystem?.code) return
        const q = searchTerm.trim()
        if (q.length < 2) {
            setPositionSuggestions([])
            return
        }

        let isMounted = true
        const timer = setTimeout(async () => {
            const safeQ = q.replace(/[%_]/g, '')
            if (!safeQ) return
            const { data } = await supabase
                .from('positions')
                .select('id, code, lot_id')
                .eq('system_type', currentSystem.code)
                .ilike('code', `%${safeQ}%`)
                .order('code', { ascending: true })
                .limit(8)
            if (isMounted) {
                setPositionSuggestions((data as PositionCatalogItem[]) || [])
            }
        }, 160)

        return () => {
            isMounted = false
            clearTimeout(timer)
        }
    }, [searchTerm, currentSystem?.code])

    const handleDatePreset = (preset: DatePreset) => {
        const now = new Date()
        const todayStr = format(now, 'yyyy-MM-dd')
        setDatePreset(preset)
        setAutoExpandedAllTime(false)
        if (preset === 'today') {
            setDateFrom(todayStr)
            setDateTo(todayStr)
        } else if (preset === '3days') {
            setDateFrom(format(subDays(now, 3), 'yyyy-MM-dd'))
            setDateTo(todayStr)
        } else if (preset === '7days') {
            setDateFrom(format(subDays(now, 7), 'yyyy-MM-dd'))
            setDateTo(todayStr)
        } else if (preset === '30days') {
            setDateFrom(format(subDays(now, 30), 'yyyy-MM-dd'))
            setDateTo(todayStr)
        }
    }

    const selectPositionToInspect = useCallback((posCode: string) => {
        setSearchTerm(posCode)
        setDebouncedSearch(posCode)
        setTypeFilter('all')
        setCurrentPage(1)
        setShowQuickSuggestions(false)
    }, [])

    // Helper: Enrich raw position_movements rows with Lot details, Products, Deleted Lot recovery & User profiles
    const enrichMovementRows = useCallback(
        async (rows: PositionMovementRow[], sysCode: string, extraLotId?: string | null) => {
            const userIds = Array.from(
                new Set(rows.map(r => r.performed_by).filter((id): id is string => typeof id === 'string' && UUID_REGEX.test(id)))
            )

            const lotIdsSet = new Set<string>()
            rows.forEach(r => {
                if (r.lot_id && UUID_REGEX.test(r.lot_id)) lotIdsSet.add(r.lot_id)
                if (r.old_lot_id && UUID_REGEX.test(r.old_lot_id)) lotIdsSet.add(r.old_lot_id)
            })
            if (extraLotId && UUID_REGEX.test(extraLotId)) {
                lotIdsSet.add(extraLotId)
            }
            const lotIds = Array.from(lotIdsSet)

            const fetchInChunks = async (table: string, selectQuery: string, ids: string[], chunkSize = 150) => {
                if (!ids || ids.length === 0) return []
                const results: any[] = []
                for (let i = 0; i < ids.length; i += chunkSize) {
                    const chunk = ids.slice(i, i + chunkSize)
                    const { data, error } = await supabase.from(table as any).select(selectQuery).in('id', chunk)
                    if (error) throw error
                    results.push(...(data || []))
                }
                return results
            }

            const [usersData, allLots, affixTagSet] = await Promise.all([
                fetchInChunks('user_profiles', 'id, full_name, email', userIds),
                fetchInChunks(
                    'lots',
                    `
                        id, code, status, production_code, daily_seq, production_lot_id, inbound_date, quantity,
                        products(name, sku, unit, weight_kg, aliases, internal_code, internal_name),
                        productions(code, production_lots(lot_code)),
                        lot_items(id, quantity, unit, products(name, sku, unit, weight_kg, aliases, internal_code, internal_name)),
                        lot_tags(tag, lot_item_id)
                    `,
                    lotIds
                ),
                fetchAffixTagSet(supabase, sysCode)
            ])

            const userMap = new Map<string, any>(usersData.map((u: any) => [u.id, u]))
            const lotMap = new Map<string, MovementLotInfo>()

            allLots.forEach((l: any) => {
                const products: MovementProductItem[] = []

                if (Array.isArray(l.lot_items) && l.lot_items.length > 0) {
                    l.lot_items.forEach((li: any) => {
                        if (li.products) {
                            const itemTags = (l.lot_tags || []).filter((t: any) => !t.lot_item_id || t.lot_item_id === li.id)
                            products.push({
                                name: resolveDisplayProductName(li.products.name, itemTags, affixTagSet) || li.products.name || 'Unknown',
                                sku: li.products.sku || 'N/A',
                                quantity: li.quantity || 0,
                                unit: li.unit || li.products.unit || 'Kg',
                                aliases: li.products.aliases || null,
                                internalCode: li.products.internal_code || null,
                                internalName: li.products.internal_name || null
                            })
                        }
                    })
                } else if (l.products) {
                    products.push({
                        name: resolveDisplayProductName(l.products.name, l.lot_tags || [], affixTagSet) || l.products.name || 'Unknown',
                        sku: l.products.sku || 'N/A',
                        quantity: l.quantity || 0,
                        unit: l.products.unit || 'Kg',
                        aliases: l.products.aliases || null,
                        internalCode: l.products.internal_code || null,
                        internalName: l.products.internal_name || null
                    })
                }

                let totalWeightKg =
                    l.lot_items?.reduce((sum: number, li: any) => {
                        const weightFactor = extractWeightFromName(li.unit) || (li.products as any)?.weight_kg || 0
                        return sum + (li.quantity || 0) * weightFactor
                    }, 0) || 0

                if (totalWeightKg === 0 && l.products) {
                    const weightFactor = extractWeightFromName(l.products.unit) || l.products.weight_kg || 0
                    totalWeightKg = (l.quantity || 0) * weightFactor
                }

                lotMap.set(l.id, {
                    id: l.id,
                    code: l.code,
                    status: l.status || null,
                    productionOrderCode: l.productions?.code || null,
                    productionLotCode:
                        (Array.isArray(l.productions?.production_lots)
                            ? l.productions.production_lots[0]?.lot_code
                            : l.productions?.production_lots?.lot_code) ||
                        l.production_code ||
                        null,
                    inboundDate: l.inbound_date || null,
                    dailySeq: l.daily_seq || null,
                    products,
                    totalWeightKg
                })
            })

            // Recover any hard-deleted historical lots from audit_logs snapshot
            const missingLotIds = lotIds.filter(id => !lotMap.has(id))
            if (missingLotIds.length > 0) {
                for (let i = 0; i < missingLotIds.length; i += 100) {
                    const chunk = missingLotIds.slice(i, i + 100)
                    const { data: deletedLogs } = await supabase
                        .from('audit_logs')
                        .select('record_id, action, old_data, new_data, created_at')
                        .eq('table_name', 'lots')
                        .in('record_id', chunk)
                        .order('created_at', { ascending: false })

                    ;(deletedLogs || []).forEach((dl: any) => {
                        if (lotMap.has(dl.record_id)) return
                        const snap = dl.old_data || dl.new_data
                        if (!snap || typeof snap !== 'object') return

                        const recoveredProducts: MovementProductItem[] = []
                        if (Array.isArray(snap.lot_items) && snap.lot_items.length > 0) {
                            snap.lot_items.forEach((it: any) => {
                                const p = it.products || (it.product_id ? catalogProdMap.get(it.product_id) : null)
                                recoveredProducts.push({
                                    name: p?.name || it.product_name || 'Sản phẩm (lịch sử)',
                                    sku: p?.sku || it.sku || 'N/A',
                                    quantity: Number(it.quantity) || 0,
                                    unit: it.unit || p?.unit || 'Kg',
                                    aliases: p?.aliases || null,
                                    internalCode: p?.internal_code || null,
                                    internalName: p?.internal_name || null
                                })
                            })
                        } else if (snap.product_id || snap.products) {
                            const p = snap.products || (snap.product_id ? catalogProdMap.get(snap.product_id) : null)
                            if (p || snap.quantity) {
                                recoveredProducts.push({
                                    name: p?.name || 'Sản phẩm (lịch sử)',
                                    sku: p?.sku || 'N/A',
                                    quantity: Number(snap.quantity) || 0,
                                    unit: snap.unit || p?.unit || 'Kg',
                                    aliases: p?.aliases || null,
                                    internalCode: p?.internal_code || null,
                                    internalName: p?.internal_name || null
                                })
                            }
                        }

                        const weightKg = recoveredProducts.reduce((sum, rp) => {
                            const catP = snap.product_id ? catalogProdMap.get(snap.product_id) : null
                            const factor = extractWeightFromName(rp.unit) || catP?.weight_kg || 0
                            return sum + rp.quantity * factor
                        }, 0)

                        if (snap.code) {
                            lotMap.set(dl.record_id, {
                                id: dl.record_id,
                                code: snap.code,
                                status: 'deleted',
                                isDeleted: dl.action === 'DELETE',
                                productionOrderCode: snap.productions?.code || null,
                                productionLotCode: snap.production_code || snap.batch_code || null,
                                inboundDate: snap.inbound_date || null,
                                dailySeq: snap.daily_seq || null,
                                products: recoveredProducts,
                                totalWeightKg: weightKg
                            })
                        }
                    })
                }
            }

            const getLotData = (id: string | null): MovementLotInfo | null => {
                if (!id) return null
                return lotMap.get(id) || { id, code: `LOT-ID:${id.slice(0, 8)}...`, products: [], totalWeightKg: 0, dailySeq: null }
            }

            const mapped: MapMovement[] = rows.map(r => {
                const u = r.performed_by ? userMap.get(r.performed_by) : null
                return {
                    id: r.id,
                    type: r.movement_type,
                    createdAt: r.created_at,
                    performedBy: u
                        ? {
                              id: u.id,
                              fullName: u.full_name || u.email || 'Người dùng',
                              email: u.email || ''
                          }
                        : null,
                    position: {
                        id: r.position_id || r.position_code,
                        code: r.position_code || 'Unknown'
                    },
                    sourcePositionCode: r.source_position_code || undefined,
                    lot: getLotData(r.lot_id),
                    oldLot: getLotData(r.old_lot_id)
                }
            })

            return {
                mapped,
                extraLotInfo: extraLotId ? lotMap.get(extraLotId) || null : null
            }
        },
        [catalogProdMap]
    )

    // Helper: Resolve server-side filter constraints (Advanced Lot IDs + Quick Search OR clause + Exact Position)
    const resolveServerFilterContext = useCallback(
        async (sysCode: string) => {
            // 1. Check if debouncedSearch matches an exact position in this system
            let exactPos: PositionCatalogItem | null = null
            if (debouncedSearch && !debouncedSearch.includes(' ')) {
                const safePosCode = debouncedSearch.replace(/[%_,()]/g, '')
                if (safePosCode) {
                    const { data: posExactData } = await supabase
                        .from('positions')
                        .select('id, code, lot_id')
                        .eq('system_type', sysCode)
                        .ilike('code', safePosCode)
                        .limit(1)
                    if (posExactData && posExactData.length === 1) {
                        exactPos = posExactData[0] as PositionCatalogItem
                    }
                }
            }

            // 2. Resolve Advanced Filters (Intersection of matching Lot IDs)
            const hasAdvanced = Boolean(debouncedProdOrder || debouncedProdLot || debouncedProduct || inboundDateFilter)
            let advancedLotIds: string[] | null = null

            if (hasAdvanced) {
                const sets: Set<string>[] = []

                if (debouncedProdOrder) {
                    const { data: prods } = await supabase
                        .from('productions')
                        .select('id')
                        .ilike('code', `%${debouncedProdOrder}%`)
                        .limit(50)
                    const prodIds = (prods || []).map((p: any) => p.id)
                    if (prodIds.length === 0) {
                        sets.push(new Set())
                    } else {
                        const { data: lotsByOrder } = await supabase
                            .from('lots')
                            .select('id')
                            .eq('system_code', sysCode)
                            .in('production_id', prodIds)
                            .order('created_at', { ascending: false })
                            .limit(300)
                        sets.push(new Set((lotsByOrder || []).map((l: any) => l.id)))
                    }
                }

                if (debouncedProdLot) {
                    const { data: lotsByProdLot } = await supabase
                        .from('lots')
                        .select('id')
                        .eq('system_code', sysCode)
                        .ilike('production_code', `%${debouncedProdLot}%`)
                        .order('created_at', { ascending: false })
                        .limit(300)
                    sets.push(new Set((lotsByProdLot || []).map((l: any) => l.id)))
                }

                if (debouncedProduct) {
                    const matchedProds = catalogProducts.filter(p => matchSearch(p, debouncedProduct)).slice(0, 80)
                    if (matchedProds.length === 0) {
                        sets.push(new Set())
                    } else {
                        const pIds = matchedProds.map(p => p.id)
                        const [directRes, itemRes] = await Promise.all([
                            supabase
                                .from('lots')
                                .select('id')
                                .eq('system_code', sysCode)
                                .in('product_id', pIds)
                                .order('created_at', { ascending: false })
                                .limit(300),
                            supabase
                                .from('lot_items')
                                .select('lot_id, lots!inner(id, system_code, created_at)')
                                .eq('lots.system_code', sysCode)
                                .in('product_id', pIds)
                                .limit(300)
                        ])
                        const s = new Set<string>()
                        ;(directRes.data || []).forEach((r: any) => s.add(r.id))
                        ;(itemRes.data || []).forEach((r: any) => s.add(r.lot_id))
                        sets.push(s)
                    }
                }

                if (inboundDateFilter) {
                    const { data: lotsByInbound } = await supabase
                        .from('lots')
                        .select('id')
                        .eq('system_code', sysCode)
                        .gte('inbound_date', `${inboundDateFilter}T00:00:00`)
                        .lte('inbound_date', `${inboundDateFilter}T23:59:59`)
                        .order('created_at', { ascending: false })
                        .limit(300)
                    sets.push(new Set((lotsByInbound || []).map((l: any) => l.id)))
                }

                if (sets.length > 0) {
                    let intersection = Array.from(sets[0])
                    for (let i = 1; i < sets.length; i++) {
                        intersection = intersection.filter(id => sets[i].has(id))
                    }
                    advancedLotIds = intersection.slice(0, 120)
                }
            }

            // 3. Resolve Quick Search OR Clause on position_movements
            let quickSearchOrClause: string | null = null
            if (debouncedSearch) {
                if (exactPos) {
                    quickSearchOrClause = `position_code.ilike.${exactPos.code},source_position_code.ilike.${exactPos.code}`
                } else {
                    const safeQ = debouncedSearch.replace(/[,()]/g, ' ').trim()
                    const orParts: string[] = []
                    if (safeQ) {
                        orParts.push(`position_code.ilike.%${safeQ}%`)
                        orParts.push(`source_position_code.ilike.%${safeQ}%`)
                    }

                    const cleanStt = debouncedSearch.replace(/^(#|stt[:\s-#]*)/i, '')
                    const encodedStt = encodeSTT(cleanStt)
                    const matchedProdsForQuick = catalogProducts.filter(p => matchSearch(p, debouncedSearch)).slice(0, 40)

                    const [lotsByTextRes, lotsBySttRes, lotsByProdRes, itemLotsByProdRes, usersRes] = await Promise.all([
                        safeQ
                            ? supabase
                                  .from('lots')
                                  .select('id')
                                  .eq('system_code', sysCode)
                                  .or(`code.ilike.%${safeQ}%,production_code.ilike.%${safeQ}%`)
                                  .order('created_at', { ascending: false })
                                  .limit(80)
                            : Promise.resolve({ data: [] }),
                        encodedStt !== null
                            ? supabase
                                  .from('lots')
                                  .select('id')
                                  .eq('system_code', sysCode)
                                  .eq('daily_seq', encodedStt)
                                  .order('created_at', { ascending: false })
                                  .limit(60)
                            : Promise.resolve({ data: [] }),
                        matchedProdsForQuick.length > 0
                            ? supabase
                                  .from('lots')
                                  .select('id')
                                  .eq('system_code', sysCode)
                                  .in(
                                      'product_id',
                                      matchedProdsForQuick.map(p => p.id)
                                  )
                                  .order('created_at', { ascending: false })
                                  .limit(80)
                            : Promise.resolve({ data: [] }),
                        matchedProdsForQuick.length > 0
                            ? supabase
                                  .from('lot_items')
                                  .select('lot_id, lots!inner(id, system_code)')
                                  .eq('lots.system_code', sysCode)
                                  .in(
                                      'product_id',
                                      matchedProdsForQuick.map(p => p.id)
                                  )
                                  .limit(80)
                            : Promise.resolve({ data: [] }),
                        safeQ
                            ? supabase
                                  .from('user_profiles' as any)
                                  .select('id')
                                  .ilike('full_name', `%${safeQ}%`)
                                  .limit(25)
                            : Promise.resolve({ data: [] })
                    ])

                    const quickLotIdsSet = new Set<string>()
                    ;(lotsByTextRes.data || []).forEach((r: any) => quickLotIdsSet.add(r.id))
                    ;(lotsBySttRes.data || []).forEach((r: any) => quickLotIdsSet.add(r.id))
                    ;(lotsByProdRes.data || []).forEach((r: any) => quickLotIdsSet.add(r.id))
                    ;(itemLotsByProdRes.data || []).forEach((r: any) => quickLotIdsSet.add(r.lot_id))

                    const quickLotIds = Array.from(quickLotIdsSet)
                        .filter(id => UUID_REGEX.test(id))
                        .slice(0, 100)
                    if (quickLotIds.length > 0) {
                        const list = quickLotIds.join(',')
                        orParts.push(`lot_id.in.(${list})`)
                        orParts.push(`old_lot_id.in.(${list})`)
                    }

                    const quickUserIds = ((usersRes.data || []) as any[])
                        .map(u => u.id)
                        .filter((id: string) => Boolean(id) && UUID_REGEX.test(id))
                    if (quickUserIds.length > 0) {
                        orParts.push(`performed_by.in.(${quickUserIds.join(',')})`)
                    }

                    if (orParts.length > 0) {
                        quickSearchOrClause = orParts.join(',')
                    }
                }
            }

            return {
                exactPos,
                advancedLotIds,
                quickSearchOrClause,
                hasSpecificSearch: Boolean(debouncedSearch || hasAdvanced)
            }
        },
        [debouncedSearch, debouncedProdOrder, debouncedProdLot, debouncedProduct, inboundDateFilter, catalogProducts]
    )

    // Main Server-Side Fetch from public.position_movements
    const fetchMovements = useCallback(async () => {
        if (!currentSystem?.code) return
        setLoading(true)
        try {
            const sysCode = currentSystem.code
            const fromIso = startOfDay(parseISO(dateFrom)).toISOString()
            const toIso = endOfDay(parseISO(dateTo)).toISOString()
            const isAllTimeRequested = datePreset === 'all'

            const ctx = await resolveServerFilterContext(sysCode)
            setExactMatchedPosition(ctx.exactPos)

            // If advanced filter yielded 0 matching lots, short-circuit immediately!
            if (ctx.advancedLotIds !== null && ctx.advancedLotIds.length === 0) {
                setStats({ all: 0, assigned: 0, moved: 0, exported: 0, replaced: 0 })
                setMovements([])
                setAutoExpandedAllTime(false)
                if (ctx.exactPos?.lot_id) {
                    const { extraLotInfo } = await enrichMovementRows([], sysCode, ctx.exactPos.lot_id)
                    setSpotlightCurrentLot(extraLotInfo)
                } else {
                    setSpotlightCurrentLot(null)
                }
                setLoading(false)
                return
            }

            const applyCommonFilters = (query: any, applyDate: boolean, specificType?: MovementType) => {
                let q = query.eq('system_code', sysCode)
                if (specificType) {
                    q = q.eq('movement_type', specificType)
                }
                if (applyDate) {
                    q = q.gte('created_at', fromIso).lte('created_at', toIso)
                }
                if (ctx.advancedLotIds && ctx.advancedLotIds.length > 0) {
                    const advList = ctx.advancedLotIds.join(',')
                    q = q.or(`lot_id.in.(${advList}),old_lot_id.in.(${advList})`)
                }
                if (ctx.quickSearchOrClause) {
                    q = q.or(ctx.quickSearchOrClause)
                }
                return q
            }

            const fetchCountsForMode = async (applyDate: boolean): Promise<MovementCounts> => {
                const types: MovementType[] = ['assigned', 'moved', 'exported', 'replaced']
                const countResults = await Promise.all(
                    types.map(async t => {
                        const q = applyCommonFilters(
                            (supabase.from('position_movements' as any) as any).select('id', { count: 'exact', head: true }),
                            applyDate,
                            t
                        )
                        const { count, error } = await q
                        if (error) throw error
                        return count || 0
                    })
                )
                const [assigned, moved, exported, replaced] = countResults
                return {
                    all: assigned + moved + exported + replaced,
                    assigned,
                    moved,
                    exported,
                    replaced
                }
            }

            let applyDate = !isAllTimeRequested
            let counts = await fetchCountsForMode(applyDate)
            let didAutoExpand = false

            // Auto-expand to full history if user typed a specific search (e.g. position K2D6C08T202) and current date window has 0 movements!
            if (applyDate && counts.all === 0 && ctx.hasSpecificSearch) {
                const allTimeCounts = await fetchCountsForMode(false)
                if (allTimeCounts.all > 0) {
                    counts = allTimeCounts
                    applyDate = false
                    didAutoExpand = true
                }
            }

            setAutoExpandedAllTime(didAutoExpand)
            setStats(counts)

            const activeTotal = typeFilter === 'all' ? counts.all : counts[typeFilter as keyof MovementCounts] || 0
            if (activeTotal === 0) {
                setMovements([])
                if (ctx.exactPos?.lot_id) {
                    const { extraLotInfo } = await enrichMovementRows([], sysCode, ctx.exactPos.lot_id)
                    setSpotlightCurrentLot(extraLotInfo)
                } else {
                    setSpotlightCurrentLot(null)
                }
                setLoading(false)
                return
            }

            // Fetch ONLY the current page from position_movements!
            const safePage = Math.min(currentPage, Math.max(1, Math.ceil(activeTotal / pageSize)))
            const rangeFrom = (safePage - 1) * pageSize
            const rangeTo = rangeFrom + pageSize - 1

            const dataQuery = applyCommonFilters(
                (supabase.from('position_movements' as any) as any).select('*'),
                applyDate,
                typeFilter === 'all' ? undefined : typeFilter
            )
                .order('created_at', { ascending: false })
                .range(rangeFrom, rangeTo)

            const { data: rawRows, error: rowsError } = await dataQuery
            if (rowsError) throw rowsError

            const { mapped, extraLotInfo } = await enrichMovementRows(
                (rawRows || []) as PositionMovementRow[],
                sysCode,
                ctx.exactPos?.lot_id || null
            )

            setMovements(mapped)
            setSpotlightCurrentLot(extraLotInfo)
        } catch (e: any) {
            console.error('Error fetching position movements:', e)
            const detail = e.details || e.message || JSON.stringify(e)
            showToast('Lỗi tải dữ liệu: ' + detail, 'error')
        } finally {
            setLoading(false)
        }
    }, [
        currentSystem?.code,
        dateFrom,
        dateTo,
        datePreset,
        typeFilter,
        currentPage,
        pageSize,
        resolveServerFilterContext,
        enrichMovementRows,
        showToast
    ])

    // Tự động kéo lùi khoảng thời gian truy vết khi chọn ngày nhập kho
    useEffect(() => {
        if (inboundDateFilter && datePreset !== 'all' && dateFrom > inboundDateFilter) {
            setDateFrom(inboundDateFilter)
            setDatePreset('custom')
        }
    }, [inboundDateFilter, dateFrom, datePreset])

    useEffect(() => {
        if (currentSystem?.code) {
            fetchMovements()
        }
    }, [fetchMovements, currentSystem?.code])

    // Export full filtered dataset to Excel (fetches up to 5,000 matching rows across pages)
    const handleExportExcel = async () => {
        if (!currentSystem?.code || exporting) return
        setExporting(true)
        try {
            const sysCode = currentSystem.code
            const fromIso = startOfDay(parseISO(dateFrom)).toISOString()
            const toIso = endOfDay(parseISO(dateTo)).toISOString()
            const applyDate = datePreset !== 'all' && !autoExpandedAllTime
            const ctx = await resolveServerFilterContext(sysCode)

            const allRows: PositionMovementRow[] = []
            const chunk = 1000
            let offset = 0
            while (offset < 5000) {
                let q = (supabase.from('position_movements' as any) as any)
                    .select('*')
                    .eq('system_code', sysCode)
                    .order('created_at', { ascending: false })
                    .range(offset, offset + chunk - 1)

                if (typeFilter !== 'all') q = q.eq('movement_type', typeFilter)
                if (applyDate) q = q.gte('created_at', fromIso).lte('created_at', toIso)
                if (ctx.advancedLotIds && ctx.advancedLotIds.length > 0) {
                    const advList = ctx.advancedLotIds.join(',')
                    q = q.or(`lot_id.in.(${advList}),old_lot_id.in.(${advList})`)
                }
                if (ctx.quickSearchOrClause) {
                    q = q.or(ctx.quickSearchOrClause)
                }

                const { data, error } = await q
                if (error) throw error
                if (!data || data.length === 0) break
                allRows.push(...(data as PositionMovementRow[]))
                if (data.length < chunk) break
                offset += chunk
            }

            const { mapped } = await enrichMovementRows(allRows, sysCode)
            const rangeLabel = !applyDate
                ? 'Toàn bộ lịch sử'
                : `${format(parseISO(dateFrom), 'dd/MM/yyyy')} - ${format(parseISO(dateTo), 'dd/MM/yyyy')}`

            await exportWarehouseMovementsToExcel({
                systemName: currentSystem.name || 'Unknown System',
                dateRange: rangeLabel,
                movements: mapped
            })
        } catch (err: any) {
            console.error('Export Excel error:', err)
            showToast('Lỗi xuất Excel: ' + (err?.message || 'Không xác định'), 'error')
        } finally {
            setExporting(false)
        }
    }

    // Build product autocomplete suggestions helper (supports aliases, internal_code, internal_name, sku, name)
    const buildProductSuggestions = useCallback(
        (rawTerm: string) => {
            const term = rawTerm.trim()
            if (!term || catalogProducts.length === 0) return []

            const scored: Array<{
                product: ProductCatalogItem
                score: number
                matchedAlias?: string
            }> = []

            for (const p of catalogProducts) {
                const score = calculateSearchScore(p, term)
                if (score > 0 || matchSearch(p, term)) {
                    let matchedAlias: string | undefined
                    if (p.aliases) {
                        const aliasList = p.aliases.split(/[,;\n]/).map(s => s.trim()).filter(Boolean)
                        matchedAlias = aliasList.find(a => matchSearch(a, term)) || aliasList[0]
                    }
                    scored.push({ product: p, score: Math.max(score, 10), matchedAlias })
                }
            }

            return scored.sort((a, b) => b.score - a.score).slice(0, 8)
        },
        [catalogProducts]
    )

    const productSuggestions = useMemo(
        () => buildProductSuggestions(productSearch),
        [buildProductSuggestions, productSearch]
    )

    const quickSuggestions = useMemo<QuickSuggestionItem[]>(() => {
        const term = searchTerm.trim()
        if (term.length < 2) return []

        const results: QuickSuggestionItem[] = []
        positionSuggestions.forEach((pos, i) => {
            results.push({ kind: 'position', position: pos, score: 4000 - i * 10 })
        })

        const prodMatches = buildProductSuggestions(term).slice(0, 5)
        prodMatches.forEach(pm =>
            results.push({
                kind: 'product',
                product: pm.product,
                score: pm.score,
                matchedAlias: pm.matchedAlias
            })
        )

        return results
    }, [searchTerm, positionSuggestions, buildProductSuggestions])

    const activeTotalCount = useMemo(() => {
        if (typeFilter === 'all') return stats.all
        return stats[typeFilter as keyof MovementCounts] || 0
    }, [stats, typeFilter])

    const totalPages = Math.max(1, Math.ceil(activeTotalCount / pageSize))

    const groupedByDate = useMemo(() => {
        const groups: Array<{ dateKey: string; label: string; items: MapMovement[] }> = []
        const map = new Map<string, MapMovement[]>()

        movements.forEach(m => {
            const d = parseISO(m.createdAt)
            const key = format(d, 'yyyy-MM-dd')
            if (!map.has(key)) {
                map.set(key, [])
            }
            map.get(key)!.push(m)
        })

        map.forEach((items, key) => {
            const d = parseISO(key)
            let prefix = ''
            if (isToday(d)) prefix = 'Hôm nay • '
            else if (isYesterday(d)) prefix = 'Hôm qua • '
            const formatted = format(d, 'EEEE, dd/MM/yyyy', { locale: vi })
            const capitalized = formatted.charAt(0).toUpperCase() + formatted.slice(1)
            groups.push({
                dateKey: key,
                label: `${prefix}${capitalized}`,
                items
            })
        })

        return groups
    }, [movements])

    const activeAdvancedFilterCount = useMemo(() => {
        return [prodOrderSearch, prodLotSearch, productSearch, inboundDateFilter].filter(v => v.trim() !== '').length
    }, [prodOrderSearch, prodLotSearch, productSearch, inboundDateFilter])

    const hasAnyFilter = searchTerm.trim() !== '' || typeFilter !== 'all' || activeAdvancedFilterCount > 0

    const handleResetFilters = () => {
        setSearchTerm('')
        setDebouncedSearch('')
        setTypeFilter('all')
        setProdOrderSearch('')
        setDebouncedProdOrder('')
        setProdLotSearch('')
        setDebouncedProdLot('')
        setProductSearch('')
        setDebouncedProduct('')
        setInboundDateFilter('')
        setAutoExpandedAllTime(false)
        setCurrentPage(1)
    }

    if (currentSystem && !hasModule('report_warehouse_map_log')) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-8">
                <div className="w-20 h-20 bg-stone-100 dark:bg-stone-800 rounded-3xl flex items-center justify-center mb-6">
                    <MapIcon size={40} className="text-stone-400" />
                </div>
                <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100 mb-2">Nhật ký sơ đồ kho</h2>
                <p className="text-stone-500 max-w-md">
                    Tính năng chưa được kích hoạt cho kho này. Vui lòng vào Cài đặt → Cấu hình Phân hệ để bật.
                </p>
            </div>
        )
    }

    const getMovementMeta = (type: MovementType) => {
        switch (type) {
            case 'assigned':
                return {
                    label: 'Nhập vị trí',
                    icon: PackagePlus,
                    badgeClass:
                        'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
                    iconBoxClass:
                        'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200/60 dark:border-emerald-800/60',
                    accentBorder: 'border-l-emerald-500'
                }
            case 'moved':
                return {
                    label: 'Di chuyển',
                    icon: Move,
                    badgeClass:
                        'bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60',
                    iconBoxClass:
                        'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200/60 dark:border-blue-800/60',
                    accentBorder: 'border-l-blue-500'
                }
            case 'exported':
                return {
                    label: 'Gỡ vị trí / Dọn ô',
                    icon: LogOut,
                    badgeClass:
                        'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
                    iconBoxClass:
                        'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-200/60 dark:border-rose-800/60',
                    accentBorder: 'border-l-rose-500'
                }
            case 'replaced':
                return {
                    label: 'Thay thế',
                    icon: RefreshCcw,
                    badgeClass:
                        'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
                    iconBoxClass:
                        'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200/60 dark:border-amber-800/60',
                    accentBorder: 'border-l-amber-500'
                }
            default:
                return {
                    label: 'Khác',
                    icon: Activity,
                    badgeClass:
                        'bg-stone-100 text-stone-700 border-stone-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
                    iconBoxClass:
                        'bg-stone-100 text-stone-600 dark:bg-slate-800 dark:text-slate-400 border-stone-200 dark:border-slate-700',
                    accentBorder: 'border-l-stone-400'
                }
        }
    }

    const renderProductAutocomplete = (
        suggestions: Array<{ product: ProductCatalogItem; score: number; matchedAlias?: string }>,
        highlightedIdx: number,
        onSelect: (p: ProductCatalogItem) => void
    ) => {
        if (suggestions.length === 0) return null
        return (
            <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white dark:bg-slate-900 rounded-xl border border-stone-200 dark:border-slate-700 shadow-xl overflow-hidden max-h-72 overflow-y-auto">
                <div className="px-3 py-1.5 bg-stone-50 dark:bg-slate-800/80 border-b border-stone-100 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400 flex items-center gap-1">
                        <Sparkles size={11} className="text-blue-500" />
                        Gợi ý sản phẩm (Tên gõ tắt / SKU)
                    </span>
                    <span className="text-[10px] text-stone-400 flex items-center gap-1">
                        <CornerDownLeft size={10} /> Chọn nhanh
                    </span>
                </div>
                <div className="divide-y divide-stone-100 dark:divide-slate-800/60">
                    {suggestions.map((item, idx) => {
                        const isActive = idx === highlightedIdx
                        return (
                            <button
                                key={item.product.id}
                                type="button"
                                onMouseDown={(e) => {
                                    e.preventDefault()
                                    onSelect(item.product)
                                }}
                                className={`w-full text-left px-3 py-2 flex items-start justify-between gap-2 transition-colors ${
                                    isActive
                                        ? 'bg-blue-50 dark:bg-blue-950/40'
                                        : 'hover:bg-stone-50 dark:hover:bg-slate-800/60'
                                }`}
                            >
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        {item.matchedAlias && (
                                            <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 text-[10px] font-bold border border-amber-200/70 dark:border-amber-800/60 shrink-0">
                                                ⚡ {item.matchedAlias}
                                            </span>
                                        )}
                                        <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-[10px] font-mono font-bold border border-blue-100 dark:border-blue-800/60 shrink-0">
                                            {item.product.sku}
                                        </span>
                                        {item.product.internal_code && (
                                            <span className="text-[10px] font-mono text-stone-500 dark:text-slate-400">
                                                NB: {item.product.internal_code}
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-xs font-semibold text-stone-800 dark:text-slate-100 truncate mt-1">
                                        {item.product.name}
                                    </div>
                                </div>
                                {item.product.unit && (
                                    <span className="text-[10px] font-bold text-stone-400 dark:text-slate-500 uppercase shrink-0 mt-0.5">
                                        {item.product.unit}
                                    </span>
                                )}
                            </button>
                        )
                    })}
                </div>
            </div>
        )
    }

    const kpiCards: Array<{
        key: 'all' | MovementType
        label: string
        sublabel: string
        count: number
        icon: React.ElementType
        activeClass: string
        iconClass: string
    }> = [
        {
            key: 'all',
            label: 'Tất cả cử động',
            sublabel: 'Tổng biến động vị trí',
            count: stats.all,
            icon: Activity,
            activeClass:
                'border-slate-900 dark:border-white ring-2 ring-slate-900/10 dark:ring-white/15 bg-white dark:bg-slate-900',
            iconClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
        },
        {
            key: 'assigned',
            label: 'Nhập vị trí',
            sublabel: 'Đưa kiện vào ô kệ',
            count: stats.assigned,
            icon: PackagePlus,
            activeClass: 'border-emerald-500 ring-2 ring-emerald-500/15 bg-emerald-50/30 dark:bg-emerald-950/20',
            iconClass: 'bg-emerald-100/80 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400'
        },
        {
            key: 'moved',
            label: 'Di chuyển',
            sublabel: 'Luân chuyển nội bộ',
            count: stats.moved,
            icon: Move,
            activeClass: 'border-blue-500 ring-2 ring-blue-500/15 bg-blue-50/30 dark:bg-blue-950/20',
            iconClass: 'bg-blue-100/80 text-blue-600 dark:bg-blue-900/40 dark:text-blue-400'
        },
        {
            key: 'exported',
            label: 'Gỡ vị trí / Dọn ô',
            sublabel: 'Lấy kiện ra khỏi ô',
            count: stats.exported,
            icon: LogOut,
            activeClass: 'border-rose-500 ring-2 ring-rose-500/15 bg-rose-50/30 dark:bg-rose-950/20',
            iconClass: 'bg-rose-100/80 text-rose-600 dark:bg-rose-900/40 dark:text-rose-400'
        }
    ]

    if (stats.replaced > 0 || typeFilter === 'replaced') {
        kpiCards.push({
            key: 'replaced',
            label: 'Thay thế',
            sublabel: 'Đổi kiện trực tiếp',
            count: stats.replaced,
            icon: RefreshCcw,
            activeClass: 'border-amber-500 ring-2 ring-amber-500/15 bg-amber-50/30 dark:bg-amber-950/20',
            iconClass: 'bg-amber-100/80 text-amber-600 dark:bg-amber-900/40 dark:text-amber-400'
        })
    }

    return (
        <div className="space-y-5 pb-8">
            {/* 1. Compact Header & Quick Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-600/20 shrink-0 mt-0.5">
                        <MapIcon size={22} />
                    </div>
                    <div>
                        <div className="flex items-center gap-2.5 flex-wrap">
                            <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 dark:text-white">
                                Nhật Ký Sơ Đồ Kho
                            </h1>
                            {currentSystem?.name && (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/70">
                                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
                                    {currentSystem.name}
                                </span>
                            )}
                        </div>
                        <p className="text-xs sm:text-sm text-stone-500 dark:text-slate-400 mt-0.5">
                            Theo dõi toàn diện lịch sử đặt kệ, luân chuyển vị trí và dọn ô theo thời gian thực.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-center">
                    <div className="inline-flex items-center bg-white dark:bg-slate-900 p-1 rounded-xl border border-stone-200 dark:border-slate-800 shadow-sm">
                        <button
                            type="button"
                            onClick={() => setViewMode('timeline')}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                                viewMode === 'timeline'
                                    ? 'bg-stone-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                                    : 'text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                            }`}
                            title="Xem dạng thẻ dòng thời gian"
                        >
                            <LayoutList size={14} />
                            <span className="hidden md:inline">Dòng thời gian</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('table')}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                                viewMode === 'table'
                                    ? 'bg-stone-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                                    : 'text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                            }`}
                            title="Xem dạng bảng đối chiếu"
                        >
                            <Table2 size={14} />
                            <span className="hidden md:inline">Bảng chi tiết</span>
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={fetchMovements}
                        disabled={loading}
                        className="p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl text-stone-600 dark:text-slate-300 hover:bg-stone-50 dark:hover:bg-slate-800 transition-all shadow-sm disabled:opacity-50"
                        title="Làm mới dữ liệu"
                    >
                        <RefreshCcw size={16} className={loading ? 'animate-spin text-blue-600' : ''} />
                    </button>

                    <button
                        type="button"
                        onClick={handleExportExcel}
                        disabled={activeTotalCount === 0 || exporting}
                        className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl flex items-center gap-2 transition-all shadow-sm shadow-emerald-600/20"
                    >
                        {exporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                        <span>{exporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
                    </button>
                </div>
            </div>

            {/* 2. Interactive KPI Filter Cards */}
            <div className={`grid grid-cols-2 ${kpiCards.length === 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-3`}>
                {kpiCards.map(card => {
                    const Icon = card.icon
                    const isSelected = typeFilter === card.key
                    return (
                        <button
                            key={card.key}
                            type="button"
                            onClick={() => {
                                setTypeFilter(card.key)
                                setCurrentPage(1)
                            }}
                            className={`text-left p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 shadow-sm ${
                                isSelected
                                    ? card.activeClass
                                    : 'bg-white dark:bg-slate-900 border-stone-200/80 dark:border-slate-800 hover:border-stone-300 dark:hover:border-slate-700'
                            }`}
                        >
                            <div className="min-w-0">
                                <div className="text-xs font-bold text-stone-600 dark:text-slate-300 truncate">
                                    {card.label}
                                </div>
                                <div className="text-2xl font-black text-stone-900 dark:text-white tabular-nums mt-0.5 leading-tight">
                                    {loading ? '—' : card.count.toLocaleString('vi-VN')}
                                </div>
                                <div className="text-[11px] text-stone-400 dark:text-slate-500 truncate mt-0.5">
                                    {card.sublabel}
                                </div>
                            </div>
                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${card.iconClass}`}>
                                <Icon size={20} />
                            </div>
                        </button>
                    )
                })}
            </div>

            {/* 3. Unified Compact Filter Bar */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/90 dark:border-slate-800 shadow-sm p-4 space-y-3.5">
                <div className="flex flex-col xl:flex-row items-stretch xl:items-center gap-3">
                    {/* Quick Search Input with Live Position & Product Alias Suggestions */}
                    <div ref={quickSearchRef} className="relative flex-1 min-w-[240px]">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" size={16} />
                        <input
                            type="text"
                            placeholder="Nhập Mã vị trí (VD: K2D6C08T202), Mã kiện, STT (#16), Tên gõ tắt SP..."
                            value={searchTerm}
                            onFocus={() => setShowQuickSuggestions(true)}
                            onChange={(e) => {
                                setSearchTerm(e.target.value)
                                setShowQuickSuggestions(true)
                                setHighlightedQuickIdx(-1)
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                    setShowQuickSuggestions(false)
                                    return
                                }
                                if (e.key === 'Enter') {
                                    if (showQuickSuggestions && highlightedQuickIdx >= 0 && quickSuggestions[highlightedQuickIdx]) {
                                        e.preventDefault()
                                        const chosen = quickSuggestions[highlightedQuickIdx]
                                        const val =
                                            chosen.kind === 'position'
                                                ? chosen.position.code
                                                : chosen.product.sku || chosen.product.name
                                        setSearchTerm(val)
                                        setDebouncedSearch(val)
                                        setShowQuickSuggestions(false)
                                    } else {
                                        setDebouncedSearch(searchTerm.trim())
                                        setShowQuickSuggestions(false)
                                    }
                                    return
                                }
                                if (!showQuickSuggestions || quickSuggestions.length === 0) return
                                if (e.key === 'ArrowDown') {
                                    e.preventDefault()
                                    setHighlightedQuickIdx(prev => (prev + 1) % quickSuggestions.length)
                                } else if (e.key === 'ArrowUp') {
                                    e.preventDefault()
                                    setHighlightedQuickIdx(prev => (prev <= 0 ? quickSuggestions.length - 1 : prev - 1))
                                }
                            }}
                            className="w-full pl-10 pr-8 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 text-xs sm:text-sm font-medium text-stone-900 dark:text-white placeholder:text-stone-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-all"
                        />
                        {searchTerm && (
                            <button
                                type="button"
                                onClick={() => {
                                    setSearchTerm('')
                                    setDebouncedSearch('')
                                }}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-stone-400 hover:text-stone-600 hover:bg-stone-200/60 dark:hover:bg-slate-800"
                            >
                                <X size={14} />
                            </button>
                        )}

                        {showQuickSuggestions && quickSuggestions.length > 0 && (
                            <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white dark:bg-slate-900 rounded-xl border border-stone-200 dark:border-slate-700 shadow-xl overflow-hidden max-h-80 overflow-y-auto">
                                <div className="px-3 py-1.5 bg-stone-50 dark:bg-slate-800/80 border-b border-stone-100 dark:border-slate-800 flex items-center justify-between">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400 flex items-center gap-1">
                                        <Sparkles size={11} className="text-blue-500" />
                                        Gợi ý Vị trí kho & Sản phẩm
                                    </span>
                                    <span className="text-[10px] text-stone-400 flex items-center gap-1">
                                        <CornerDownLeft size={10} /> Xem lịch sử ngay
                                    </span>
                                </div>
                                <div className="divide-y divide-stone-100 dark:divide-slate-800/60">
                                    {quickSuggestions.map((item, idx) => {
                                        const isActive = idx === highlightedQuickIdx
                                        if (item.kind === 'position') {
                                            const hasLot = Boolean(item.position.lot_id)
                                            return (
                                                <button
                                                    key={`pos-${item.position.id}`}
                                                    type="button"
                                                    onMouseDown={(e) => {
                                                        e.preventDefault()
                                                        selectPositionToInspect(item.position.code)
                                                    }}
                                                    className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 transition-colors ${
                                                        isActive
                                                            ? 'bg-blue-50 dark:bg-blue-950/40'
                                                            : 'hover:bg-stone-50 dark:hover:bg-slate-800/60'
                                                    }`}
                                                >
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <span className="w-6 h-6 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                                                            <MapPin size={13} />
                                                        </span>
                                                        <div>
                                                            <span className="font-mono text-xs font-extrabold text-stone-900 dark:text-white">
                                                                {item.position.code}
                                                            </span>
                                                            <span className="text-[11px] text-stone-400 dark:text-slate-500 ml-2">
                                                                Xem toàn bộ lịch sử vị trí này
                                                            </span>
                                                        </div>
                                                    </div>
                                                    <span
                                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                                            hasLot
                                                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
                                                                : 'bg-stone-100 text-stone-500 dark:bg-slate-800 dark:text-slate-400'
                                                        }`}
                                                    >
                                                        {hasLot ? 'Đang có kiện' : 'Đang trống'}
                                                    </span>
                                                </button>
                                            )
                                        }

                                        return (
                                            <button
                                                key={`prod-${item.product.id}`}
                                                type="button"
                                                onMouseDown={(e) => {
                                                    e.preventDefault()
                                                    const val = item.product.sku || item.product.name
                                                    setSearchTerm(val)
                                                    setDebouncedSearch(val)
                                                    setShowQuickSuggestions(false)
                                                }}
                                                className={`w-full text-left px-3 py-2 flex items-start justify-between gap-2 transition-colors ${
                                                    isActive
                                                        ? 'bg-blue-50 dark:bg-blue-950/40'
                                                        : 'hover:bg-stone-50 dark:hover:bg-slate-800/60'
                                                }`}
                                            >
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        {item.matchedAlias && (
                                                            <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 text-[10px] font-bold border border-amber-200/70 dark:border-amber-800/60 shrink-0">
                                                                ⚡ {item.matchedAlias}
                                                            </span>
                                                        )}
                                                        <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-[10px] font-mono font-bold border border-blue-100 dark:border-blue-800/60 shrink-0">
                                                            {item.product.sku}
                                                        </span>
                                                    </div>
                                                    <div className="text-xs font-semibold text-stone-800 dark:text-slate-100 truncate mt-1">
                                                        {item.product.name}
                                                    </div>
                                                </div>
                                                {item.product.unit && (
                                                    <span className="text-[10px] font-bold text-stone-400 uppercase shrink-0 mt-0.5">
                                                        {item.product.unit}
                                                    </span>
                                                )}
                                            </button>
                                        )
                                    })}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Date Presets + Range Picker */}
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex items-center bg-stone-100/90 dark:bg-slate-800/80 p-1 rounded-xl">
                            {([
                                { id: 'today', label: 'Hôm nay' },
                                { id: '3days', label: '3 ngày' },
                                { id: '7days', label: '7 ngày' },
                                { id: '30days', label: '30 ngày' },
                                { id: 'all', label: 'Toàn lịch sử' }
                            ] as const).map(p => (
                                <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => handleDatePreset(p.id)}
                                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-all ${
                                        datePreset === p.id
                                            ? p.id === 'all'
                                                ? 'bg-indigo-600 text-white shadow-sm'
                                                : 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                                            : 'text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                                    }`}
                                >
                                    {p.id === 'all' && <Globe size={12} />}
                                    <span>{p.label}</span>
                                </button>
                            ))}
                        </div>

                        {datePreset !== 'all' && (
                            <div className="flex items-center gap-1.5 bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-xl px-3 py-1.5">
                                <Calendar size={14} className="text-blue-500 shrink-0" />
                                <input
                                    type="date"
                                    value={dateFrom}
                                    onChange={(e) => {
                                        setDateFrom(e.target.value)
                                        setDatePreset('custom')
                                        setAutoExpandedAllTime(false)
                                    }}
                                    className="bg-transparent text-xs font-bold text-stone-800 dark:text-slate-200 focus:outline-none cursor-pointer"
                                />
                                <span className="text-stone-300 dark:text-slate-600 text-xs font-bold">→</span>
                                <input
                                    type="date"
                                    value={dateTo}
                                    onChange={(e) => {
                                        setDateTo(e.target.value)
                                        setDatePreset('custom')
                                        setAutoExpandedAllTime(false)
                                    }}
                                    className="bg-transparent text-xs font-bold text-stone-800 dark:text-slate-200 focus:outline-none cursor-pointer"
                                />
                            </div>
                        )}

                        <button
                            type="button"
                            onClick={() => setShowAdvancedFilters(prev => !prev)}
                            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all ${
                                showAdvancedFilters || activeAdvancedFilterCount > 0
                                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                                    : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-800 text-stone-600 dark:text-slate-300 hover:bg-stone-50'
                            }`}
                        >
                            <SlidersHorizontal size={14} />
                            <span>Bộ lọc chi tiết</span>
                            {activeAdvancedFilterCount > 0 && (
                                <span className="px-1.5 py-0.2 rounded-full bg-blue-600 text-white text-[10px] font-black">
                                    {activeAdvancedFilterCount}
                                </span>
                            )}
                        </button>

                        {hasAnyFilter && (
                            <button
                                type="button"
                                onClick={handleResetFilters}
                                className="px-2.5 py-2 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1 transition-colors"
                                title="Xóa tất cả điều kiện lọc"
                            >
                                <RotateCcw size={13} />
                                <span>Đặt lại</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* Secondary Row: 4 Compact Columns */}
                {showAdvancedFilters && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-stone-100 dark:border-slate-800/80">
                        <div className="space-y-1">
                            <label className="text-[10px] font-bold text-stone-500 dark:text-slate-400 uppercase tracking-wider block">
                                Lệnh sản xuất (LSX)
                            </label>
                            <div className="relative">
                                <Package className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={14} />
                                <input
                                    type="text"
                                    placeholder="VD: LSX-2026..."
                                    value={prodOrderSearch}
                                    onChange={(e) => setProdOrderSearch(e.target.value)}
                                    className="w-full pl-8 pr-7 py-2 rounded-xl bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 text-xs font-semibold text-stone-800 dark:text-slate-200 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-blue-500 transition-all"
                                />
                                {prodOrderSearch && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setProdOrderSearch('')
                                            setDebouncedProdOrder('')
                                        }}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                                    >
                                        <X size={13} />
                                    </button>
                                )}
                            </div>
                        </div>

                        <div className="space-y-1">
                            <label className="text-[10px] font-bold text-stone-500 dark:text-slate-400 uppercase tracking-wider block">
                                Lô sản xuất (LOT SX)
                            </label>
                            <div className="relative">
                                <Info className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={14} />
                                <input
                                    type="text"
                                    placeholder="VD: L015DD260..."
                                    value={prodLotSearch}
                                    onChange={(e) => setProdLotSearch(e.target.value)}
                                    className="w-full pl-8 pr-7 py-2 rounded-xl bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 text-xs font-semibold text-stone-800 dark:text-slate-200 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-blue-500 transition-all"
                                />
                                {prodLotSearch && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setProdLotSearch('')
                                            setDebouncedProdLot('')
                                        }}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                                    >
                                        <X size={13} />
                                    </button>
                                )}
                            </div>
                        </div>

                        <div ref={productSearchRef} className="space-y-1 relative">
                            <label className="text-[10px] font-bold text-stone-500 dark:text-slate-400 uppercase tracking-wider block">
                                Sản phẩm (Tên gõ tắt / SKU)
                            </label>
                            <div className="relative">
                                <PackagePlus className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={14} />
                                <input
                                    type="text"
                                    placeholder="Gõ tên viết tắt, tên SP hoặc SKU..."
                                    value={productSearch}
                                    onFocus={() => setShowProductSuggestions(true)}
                                    onChange={(e) => {
                                        setProductSearch(e.target.value)
                                        setShowProductSuggestions(true)
                                        setHighlightedProdIdx(-1)
                                    }}
                                    onKeyDown={(e) => {
                                        if (!showProductSuggestions || productSuggestions.length === 0) return
                                        if (e.key === 'ArrowDown') {
                                            e.preventDefault()
                                            setHighlightedProdIdx(prev => (prev + 1) % productSuggestions.length)
                                        } else if (e.key === 'ArrowUp') {
                                            e.preventDefault()
                                            setHighlightedProdIdx(prev => (prev <= 0 ? productSuggestions.length - 1 : prev - 1))
                                        } else if (e.key === 'Enter' && highlightedProdIdx >= 0) {
                                            e.preventDefault()
                                            const chosen = productSuggestions[highlightedProdIdx]
                                            if (chosen) {
                                                const val = chosen.product.sku || chosen.product.name
                                                setProductSearch(val)
                                                setDebouncedProduct(val)
                                                setShowProductSuggestions(false)
                                            }
                                        } else if (e.key === 'Escape') {
                                            setShowProductSuggestions(false)
                                        }
                                    }}
                                    className="w-full pl-8 pr-7 py-2 rounded-xl bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 text-xs font-semibold text-stone-800 dark:text-slate-200 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-blue-500 transition-all"
                                />
                                {productSearch && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setProductSearch('')
                                            setDebouncedProduct('')
                                        }}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                                    >
                                        <X size={13} />
                                    </button>
                                )}
                            </div>

                            {showProductSuggestions &&
                                productSearch.trim() !== '' &&
                                renderProductAutocomplete(productSuggestions, highlightedProdIdx, prod => {
                                    const val = prod.sku || prod.name
                                    setProductSearch(val)
                                    setDebouncedProduct(val)
                                    setShowProductSuggestions(false)
                                })}
                        </div>

                        <div className="space-y-1">
                            <label className="text-[10px] font-bold text-stone-500 dark:text-slate-400 uppercase tracking-wider block">
                                Ngày nhập kho (Inbound)
                            </label>
                            <div className="relative">
                                <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" size={14} />
                                <input
                                    type="date"
                                    value={inboundDateFilter}
                                    onChange={(e) => setInboundDateFilter(e.target.value)}
                                    className="w-full pl-8 pr-7 py-2 rounded-xl bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 text-xs font-semibold text-stone-800 dark:text-slate-200 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-blue-500 transition-all cursor-pointer"
                                />
                                {inboundDateFilter && (
                                    <button
                                        type="button"
                                        onClick={() => setInboundDateFilter('')}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                                        title="Xóa lọc ngày nhập"
                                    >
                                        <X size={13} />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* 3b. Position Spotlight Card (when inspecting a specific position like K2D6C08T202) */}
            {exactMatchedPosition && !loading && (
                <div className="bg-gradient-to-r from-indigo-50/90 via-blue-50/60 to-white dark:from-indigo-950/40 dark:via-slate-900 dark:to-slate-900 rounded-2xl border border-indigo-200/80 dark:border-indigo-800/60 p-4 shadow-sm">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="flex items-start gap-3.5 min-w-0">
                            <div className="w-11 h-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-indigo-600/25">
                                <MapPin size={20} />
                            </div>
                            <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                                        Hồ sơ vị trí
                                    </span>
                                    <span className="px-2.5 py-0.5 rounded-lg bg-indigo-600 text-white font-mono text-sm font-black">
                                        {exactMatchedPosition.code}
                                    </span>
                                    {exactMatchedPosition.lot_id ? (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold border border-emerald-200 dark:border-emerald-800">
                                            <CheckCircle2 size={12} />
                                            Hiện đang chứa kiện
                                        </span>
                                    ) : (
                                        <span className="px-2 py-0.5 rounded-full bg-stone-200/80 dark:bg-slate-800 text-stone-600 dark:text-slate-400 text-[11px] font-bold">
                                            Hiện đang trống
                                        </span>
                                    )}
                                </div>

                                {exactMatchedPosition.lot_id && spotlightCurrentLot ? (
                                    <div className="flex items-center gap-2 flex-wrap text-xs text-stone-700 dark:text-slate-200 pt-0.5">
                                        <span>Kiện hiện tại:</span>
                                        <span className="font-mono font-extrabold text-stone-900 dark:text-white bg-white dark:bg-slate-800 px-2 py-0.5 rounded border border-stone-200 dark:border-slate-700">
                                            {spotlightCurrentLot.code}
                                        </span>
                                        {spotlightCurrentLot.dailySeq && (
                                            <span className="px-1.5 py-0.5 rounded bg-orange-600 text-white font-mono text-[10px] font-black">
                                                STT: {decodeSTT(spotlightCurrentLot.dailySeq)}
                                            </span>
                                        )}
                                        {spotlightCurrentLot.products.map((p, idx) => (
                                            <span key={idx} className="text-xs font-semibold text-stone-700 dark:text-slate-300">
                                                • <strong className="font-mono text-blue-700 dark:text-blue-400">{p.sku}</strong>: {p.name} (
                                                {Number(p.quantity).toLocaleString('vi-VN')} {p.unit})
                                            </span>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-xs text-stone-500 dark:text-slate-400">
                                        Đã ghi nhận <strong className="text-stone-800 dark:text-white">{stats.all}</strong> biến động lịch sử tại vị trí này.
                                    </p>
                                )}
                            </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-start lg:self-center">
                            {datePreset !== 'all' && !autoExpandedAllTime && (
                                <button
                                    type="button"
                                    onClick={() => handleDatePreset('all')}
                                    className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors"
                                >
                                    <Globe size={13} />
                                    <span>Xem toàn thời gian</span>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => {
                                    setSearchTerm('')
                                    setDebouncedSearch('')
                                }}
                                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-600 dark:text-slate-300 hover:bg-stone-50 flex items-center gap-1 transition-colors"
                            >
                                <X size={13} />
                                <span>Đóng hồ sơ vị trí</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Auto-expanded All-Time Notice Banner */}
            {autoExpandedAllTime && !loading && movements.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-indigo-50/90 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/70 text-xs text-indigo-800 dark:text-indigo-200">
                    <div className="flex items-center gap-2">
                        <Globe size={15} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span>
                            Không có biến động trong khoảng ngày đang chọn — hệ thống đã tự động mở rộng hiển thị{' '}
                            <strong>toàn bộ lịch sử từ trước đến nay</strong> cho tra cứu của bạn.
                        </span>
                    </div>
                </div>
            )}

            {/* 4. Result Summary Bar */}
            {!loading && activeTotalCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <div className="text-xs font-semibold text-stone-500 dark:text-slate-400">
                        Hiển thị{' '}
                        <span className="font-bold text-stone-800 dark:text-slate-200">
                            {((currentPage - 1) * pageSize + 1).toLocaleString('vi-VN')}–
                            {Math.min(currentPage * pageSize, activeTotalCount).toLocaleString('vi-VN')}
                        </span>{' '}
                        trên tổng số{' '}
                        <span className="font-bold text-blue-600 dark:text-blue-400">
                            {activeTotalCount.toLocaleString('vi-VN')}
                        </span>{' '}
                        cử động
                        {(datePreset === 'all' || autoExpandedAllTime) && (
                            <span className="ml-1.5 text-indigo-600 dark:text-indigo-400 font-bold">(Toàn lịch sử)</span>
                        )}
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                        <span className="text-stone-400 dark:text-slate-500 font-medium">Mỗi trang:</span>
                        <select
                            value={pageSize}
                            onChange={(e) => {
                                setPageSize(Number(e.target.value))
                                setCurrentPage(1)
                            }}
                            className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg px-2 py-1 text-xs font-bold text-stone-700 dark:text-slate-300 focus:outline-none focus:border-blue-500"
                        >
                            <option value={30}>30 dòng</option>
                            <option value={50}>50 dòng</option>
                            <option value={100}>100 dòng</option>
                        </select>
                    </div>
                </div>
            )}

            {/* 5. Main Content Area */}
            {loading ? (
                <div className="flex flex-col items-center justify-center py-20 bg-white dark:bg-slate-900 rounded-2xl border border-stone-200 dark:border-slate-800 shadow-sm">
                    <div className="relative">
                        <div className="w-14 h-14 border-4 border-blue-500/15 border-t-blue-600 rounded-full animate-spin" />
                        <Activity className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-blue-600" size={22} />
                    </div>
                    <p className="text-stone-500 dark:text-slate-400 font-semibold text-xs uppercase tracking-widest mt-5">
                        Đang tải sổ cái cử động vị trí...
                    </p>
                </div>
            ) : movements.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 px-4 bg-white dark:bg-slate-900 rounded-2xl border border-stone-200 dark:border-slate-800 shadow-sm text-center">
                    <div className="w-16 h-16 bg-stone-100 dark:bg-slate-800 rounded-2xl flex items-center justify-center mb-4 text-stone-400">
                        <History size={32} />
                    </div>
                    <h3 className="text-base font-bold text-stone-800 dark:text-white mb-1">
                        {exactMatchedPosition
                            ? `Vị trí ${exactMatchedPosition.code} chưa có nhật ký biến động nào`
                            : 'Không tìm thấy cử động nào'}
                    </h3>
                    <p className="text-xs sm:text-sm text-stone-500 dark:text-slate-400 max-w-md">
                        {exactMatchedPosition
                            ? 'Đã tra cứu trên toàn bộ lịch sử kho nhưng vị trí này chưa từng phát sinh thao tác đặt hoặc dọn kệ.'
                            : 'Chưa có bản ghi khớp với khoảng thời gian hoặc điều kiện lọc hiện tại.'}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                        {datePreset !== 'all' && !exactMatchedPosition && (
                            <button
                                type="button"
                                onClick={() => handleDatePreset('all')}
                                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm"
                            >
                                <Globe size={13} />
                                <span>Tìm trên toàn bộ lịch sử kho</span>
                            </button>
                        )}
                        {hasAnyFilter && (
                            <button
                                type="button"
                                onClick={handleResetFilters}
                                className="px-4 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 text-xs font-bold hover:bg-blue-100 transition-colors flex items-center gap-1.5"
                            >
                                <RotateCcw size={13} />
                                <span>Xóa bộ lọc</span>
                            </button>
                        )}
                    </div>
                </div>
            ) : viewMode === 'timeline' ? (
                /* TIMELINE GROUPED BY DATE VIEW */
                <div className="space-y-6">
                    {groupedByDate.map(group => (
                        <div key={group.dateKey} className="space-y-2.5">
                            <div className="flex items-center gap-3 px-1">
                                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-stone-200/70 dark:bg-slate-800 text-stone-700 dark:text-slate-200 text-xs font-bold">
                                    <Calendar size={13} className="text-blue-600 dark:text-blue-400" />
                                    <span>{group.label}</span>
                                </div>
                                <div className="h-px flex-1 bg-stone-200/80 dark:bg-slate-800" />
                                <span className="text-[11px] font-bold text-stone-400 dark:text-slate-500">
                                    {group.items.length} cử động
                                </span>
                            </div>

                            <div className="space-y-2.5">
                                {group.items.map((m, idx) => {
                                    const meta = getMovementMeta(m.type)
                                    const Icon = meta.icon
                                    const activeLot = m.lot || m.oldLot
                                    const displayProducts = m.lot?.products?.length ? m.lot.products : m.oldLot?.products || []
                                    const sttValue = activeLot?.dailySeq ? decodeSTT(activeLot.dailySeq) : null
                                    const prodOrder = m.lot?.productionOrderCode || m.oldLot?.productionOrderCode
                                    const prodLot = m.lot?.productionLotCode || m.oldLot?.productionLotCode
                                    const weightKg = m.lot?.totalWeightKg || m.oldLot?.totalWeightKg || 0
                                    const inboundDate = m.lot?.inboundDate || m.oldLot?.inboundDate

                                    return (
                                        <div
                                            key={`${m.id}-${m.type}-${idx}`}
                                            className={`group bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/90 dark:border-slate-800 border-l-4 ${meta.accentBorder} p-4 shadow-sm hover:shadow-md hover:border-stone-300 dark:hover:border-slate-700 transition-all`}
                                        >
                                            <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                                                {/* Column 1: Time, Movement Badge & Performer */}
                                                <div className="flex flex-row lg:flex-col items-center lg:items-start justify-between gap-2 lg:w-44 shrink-0">
                                                    <div className="flex items-center gap-2.5">
                                                        <div
                                                            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${meta.iconBoxClass}`}
                                                        >
                                                            <Icon size={18} strokeWidth={2.2} />
                                                        </div>
                                                        <div>
                                                            <span
                                                                className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider border ${meta.badgeClass}`}
                                                            >
                                                                {meta.label}
                                                            </span>
                                                            <div className="flex items-center gap-1.5 text-stone-500 dark:text-slate-400 mt-1">
                                                                <Clock size={12} />
                                                                <span className="text-xs font-extrabold text-stone-800 dark:text-slate-100 tabular-nums">
                                                                    {format(parseISO(m.createdAt), 'HH:mm:ss')}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-slate-400 lg:pl-0.5 lg:pt-1">
                                                        <User size={12} className="text-stone-400 shrink-0" />
                                                        <span
                                                            className="font-semibold text-stone-700 dark:text-slate-300 truncate max-w-[140px]"
                                                            title={m.performedBy?.fullName || 'Hệ thống'}
                                                        >
                                                            {m.performedBy?.fullName || 'Hệ thống'}
                                                        </span>
                                                    </div>
                                                </div>

                                                {/* Column 2: Visual Route / Position Bridge */}
                                                <div className="lg:w-72 xl:w-80 shrink-0 bg-stone-50/90 dark:bg-slate-950/70 rounded-xl border border-stone-200/60 dark:border-slate-800/80 px-3.5 py-2.5 flex items-center justify-center">
                                                    {m.type === 'moved' && (
                                                        <div className="flex items-center justify-between gap-2 w-full">
                                                            <div className="flex flex-col items-center min-w-0 flex-1">
                                                                <span className="text-[9px] font-bold uppercase tracking-wider text-stone-400 mb-0.5">
                                                                    Vị trí gốc
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        m.sourcePositionCode &&
                                                                        m.sourcePositionCode !== 'Unknown' &&
                                                                        selectPositionToInspect(m.sourcePositionCode)
                                                                    }
                                                                    title="Bấm để xem lịch sử vị trí này"
                                                                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 hover:border-blue-400 font-mono text-xs sm:text-sm font-bold text-stone-500 dark:text-slate-400 line-through truncate max-w-full transition-colors"
                                                                >
                                                                    {m.sourcePositionCode}
                                                                </button>
                                                            </div>
                                                            <div className="flex flex-col items-center text-blue-600 dark:text-blue-400 shrink-0 px-1">
                                                                <ArrowRight size={18} strokeWidth={2.5} />
                                                            </div>
                                                            <div className="flex flex-col items-center min-w-0 flex-1">
                                                                <span className="text-[9px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 mb-0.5">
                                                                    Vị trí đích
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        m.position.code !== 'Unknown' && selectPositionToInspect(m.position.code)
                                                                    }
                                                                    title="Bấm để xem lịch sử vị trí này"
                                                                    className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-mono text-xs sm:text-sm font-extrabold shadow-sm shadow-blue-600/20 truncate max-w-full transition-colors"
                                                                >
                                                                    {m.position.code}
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {m.type === 'assigned' && (
                                                        <div className="flex items-center justify-between gap-2 w-full">
                                                            <div className="flex flex-col items-center flex-1">
                                                                <span className="text-[9px] font-bold uppercase tracking-wider text-stone-400 mb-0.5">
                                                                    Nguồn
                                                                </span>
                                                                <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-dashed border-stone-300 dark:border-slate-700 text-[11px] font-semibold text-stone-500 dark:text-slate-400">
                                                                    Đưa vào kệ
                                                                </span>
                                                            </div>
                                                            <ArrowRight size={18} strokeWidth={2.5} className="text-emerald-500 shrink-0" />
                                                            <div className="flex flex-col items-center min-w-0 flex-1">
                                                                <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-0.5">
                                                                    Tại vị trí
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        m.position.code !== 'Unknown' && selectPositionToInspect(m.position.code)
                                                                    }
                                                                    title="Bấm để xem lịch sử vị trí này"
                                                                    className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-mono text-xs sm:text-sm font-extrabold shadow-sm shadow-emerald-600/20 truncate max-w-full transition-colors"
                                                                >
                                                                    {m.position.code}
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {m.type === 'exported' && (
                                                        <div className="flex items-center justify-between gap-2 w-full">
                                                            <div className="flex flex-col items-center min-w-0 flex-1">
                                                                <span className="text-[9px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 mb-0.5">
                                                                    Từ vị trí
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        m.position.code !== 'Unknown' && selectPositionToInspect(m.position.code)
                                                                    }
                                                                    title="Bấm để xem lịch sử vị trí này"
                                                                    className="px-3 py-1 rounded-lg bg-white dark:bg-slate-900 border-2 border-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 dark:text-rose-400 font-mono text-xs sm:text-sm font-extrabold truncate max-w-full transition-colors"
                                                                >
                                                                    {m.position.code}
                                                                </button>
                                                            </div>
                                                            <ArrowRight size={18} strokeWidth={2.5} className="text-rose-500 shrink-0" />
                                                            <div className="flex flex-col items-center flex-1">
                                                                <span className="text-[9px] font-bold uppercase tracking-wider text-stone-400 mb-0.5">
                                                                    Trạng thái
                                                                </span>
                                                                <span className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                                                                    Đã dọn ô
                                                                </span>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {m.type === 'replaced' && (
                                                        <div className="flex flex-col items-center gap-1.5 w-full">
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    m.position.code !== 'Unknown' && selectPositionToInspect(m.position.code)
                                                                }
                                                                title="Bấm để xem lịch sử vị trí này"
                                                                className="text-[10px] font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-400 hover:underline"
                                                            >
                                                                Thay thế tại ô <span className="font-mono text-xs underline">{m.position.code}</span>
                                                            </button>
                                                            <div className="flex items-center gap-2 text-xs font-mono">
                                                                <span className="px-2 py-0.5 rounded bg-stone-200/70 dark:bg-slate-800 text-stone-500 line-through truncate max-w-[110px]">
                                                                    {m.oldLot?.code || 'N/A'}
                                                                </span>
                                                                <ArrowRight size={14} className="text-amber-500 shrink-0" />
                                                                <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-bold truncate max-w-[110px]">
                                                                    {m.lot?.code || 'N/A'}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Column 3: Lot Metadata & Products */}
                                                <div className="flex-1 min-w-0 space-y-2">
                                                    {activeLot && (
                                                        <>
                                                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            if (!activeLot.code.startsWith('LOT-ID:')) {
                                                                                setSearchTerm(activeLot.code)
                                                                                setDebouncedSearch(activeLot.code)
                                                                                setCurrentPage(1)
                                                                            }
                                                                        }}
                                                                        title="Bấm để xem toàn bộ lịch sử di chuyển của kiện này"
                                                                        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-stone-100 hover:bg-stone-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 border border-stone-200/80 dark:border-slate-700 font-mono text-xs font-extrabold text-stone-900 dark:text-white transition-colors"
                                                                    >
                                                                        <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                                                                        {activeLot.code}
                                                                    </button>

                                                                    {sttValue && (
                                                                        <span className="px-1.5 py-0.5 rounded-md bg-orange-600 text-white font-mono text-[10px] font-black shadow-sm">
                                                                            STT: {sttValue}
                                                                        </span>
                                                                    )}

                                                                    {activeLot.isDeleted && (
                                                                        <span className="px-1.5 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-[10px] font-bold border border-rose-200 dark:border-rose-800">
                                                                            Kiện đã xóa
                                                                        </span>
                                                                    )}

                                                                    {prodOrder && (
                                                                        <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60 font-mono text-[10px] font-bold">
                                                                            LSX: {prodOrder}
                                                                        </span>
                                                                    )}

                                                                    {prodLot && (
                                                                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 font-mono text-[10px] font-bold">
                                                                            LOT SX: {prodLot}
                                                                        </span>
                                                                    )}

                                                                    {inboundDate && (
                                                                        <span className="px-2 py-0.5 rounded-md bg-stone-50 dark:bg-slate-800/70 text-stone-500 dark:text-slate-400 border border-stone-200/60 dark:border-slate-700 text-[10px] font-semibold">
                                                                            Nhập: {format(parseISO(inboundDate), 'dd/MM/yyyy')}
                                                                        </span>
                                                                    )}
                                                                </div>

                                                                {weightKg > 0 && (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[11px] font-extrabold border border-slate-200 dark:border-slate-700">
                                                                        <Scale size={11} className="text-slate-400" />
                                                                        {Number(weightKg).toLocaleString('vi-VN')} Kg
                                                                    </span>
                                                                )}
                                                            </div>

                                                            {displayProducts.length > 0 ? (
                                                                <div className="space-y-1.5">
                                                                    {displayProducts.map((p, pIdx) => (
                                                                        <div
                                                                            key={pIdx}
                                                                            className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-xl bg-stone-50/80 dark:bg-slate-950/60 border border-stone-100 dark:border-slate-800/80"
                                                                        >
                                                                            <div className="flex items-center gap-2 min-w-0">
                                                                                <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-mono text-[10px] font-bold border border-blue-100 dark:border-blue-800/60 shrink-0">
                                                                                    {p.sku}
                                                                                </span>
                                                                                <span
                                                                                    className="text-xs font-bold text-stone-800 dark:text-slate-100 truncate"
                                                                                    title={p.name}
                                                                                >
                                                                                    {p.name}
                                                                                </span>
                                                                            </div>
                                                                            <span className="text-xs font-extrabold text-blue-600 dark:text-blue-400 tabular-nums shrink-0">
                                                                                {Number(p.quantity).toLocaleString('vi-VN')} {p.unit}
                                                                            </span>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            ) : (
                                                                <div className="text-[11px] italic text-stone-400 dark:text-slate-500">
                                                                    Không có thông tin chi tiết sản phẩm
                                                                </div>
                                                            )}
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                        </div>
                    ))}
                </div>
            ) : (
                /* COMPACT TABLE VIEW */
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200 dark:border-slate-800 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                            <thead>
                                <tr className="bg-stone-50 dark:bg-slate-800/60 border-b border-stone-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                                    <th className="px-4 py-3.5 whitespace-nowrap">Thời gian</th>
                                    <th className="px-4 py-3.5 whitespace-nowrap">Hình thức</th>
                                    <th className="px-4 py-3.5 whitespace-nowrap">Lộ trình vị trí</th>
                                    <th className="px-4 py-3.5 whitespace-nowrap">Mã kiện & STT</th>
                                    <th className="px-4 py-3.5 whitespace-nowrap">LSX / Lô SX</th>
                                    <th className="px-4 py-3.5 min-w-[260px]">Sản phẩm & Số lượng</th>
                                    <th className="px-4 py-3.5 whitespace-nowrap">Người thao tác</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                {movements.map((m, idx) => {
                                    const meta = getMovementMeta(m.type)
                                    const activeLot = m.lot || m.oldLot
                                    const displayProducts = m.lot?.products?.length ? m.lot.products : m.oldLot?.products || []
                                    const sttValue = activeLot?.dailySeq ? decodeSTT(activeLot.dailySeq) : null
                                    const prodOrder = m.lot?.productionOrderCode || m.oldLot?.productionOrderCode
                                    const prodLot = m.lot?.productionLotCode || m.oldLot?.productionLotCode

                                    return (
                                        <tr
                                            key={`${m.id}-${m.type}-${idx}`}
                                            className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40 transition-colors"
                                        >
                                            <td className="px-4 py-3 whitespace-nowrap">
                                                <div className="font-bold text-stone-800 dark:text-slate-200 tabular-nums">
                                                    {format(parseISO(m.createdAt), 'HH:mm:ss')}
                                                </div>
                                                <div className="text-[11px] text-stone-400 tabular-nums">
                                                    {format(parseISO(m.createdAt), 'dd/MM/yyyy')}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 whitespace-nowrap">
                                                <span
                                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase border ${meta.badgeClass}`}
                                                >
                                                    {meta.label}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 whitespace-nowrap font-mono">
                                                {m.type === 'moved' ? (
                                                    <div className="inline-flex items-center gap-1.5">
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                m.sourcePositionCode &&
                                                                m.sourcePositionCode !== 'Unknown' &&
                                                                selectPositionToInspect(m.sourcePositionCode)
                                                            }
                                                            className="px-2 py-0.5 rounded bg-stone-100 hover:bg-stone-200 dark:bg-slate-800 text-stone-500 line-through font-bold"
                                                        >
                                                            {m.sourcePositionCode}
                                                        </button>
                                                        <ArrowRight size={13} className="text-blue-500" />
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                m.position.code !== 'Unknown' && selectPositionToInspect(m.position.code)
                                                            }
                                                            className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-extrabold"
                                                        >
                                                            {m.position.code}
                                                        </button>
                                                    </div>
                                                ) : m.type === 'assigned' ? (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            m.position.code !== 'Unknown' && selectPositionToInspect(m.position.code)
                                                        }
                                                        className="px-2.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold"
                                                    >
                                                        {m.position.code}
                                                    </button>
                                                ) : m.type === 'exported' ? (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            m.position.code !== 'Unknown' && selectPositionToInspect(m.position.code)
                                                        }
                                                        className="px-2.5 py-0.5 rounded border border-rose-400 hover:bg-rose-50 text-rose-600 dark:text-rose-400 font-extrabold"
                                                    >
                                                        {m.position.code}
                                                    </button>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            m.position.code !== 'Unknown' && selectPositionToInspect(m.position.code)
                                                        }
                                                        className="px-2.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-extrabold"
                                                    >
                                                        {m.position.code}
                                                    </button>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 whitespace-nowrap">
                                                {activeLot ? (
                                                    <div className="flex items-center gap-1.5">
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                if (!activeLot.code.startsWith('LOT-ID:')) {
                                                                    setSearchTerm(activeLot.code)
                                                                    setDebouncedSearch(activeLot.code)
                                                                    setCurrentPage(1)
                                                                }
                                                            }}
                                                            className="font-mono font-bold text-stone-800 dark:text-slate-200 hover:text-blue-600"
                                                        >
                                                            {activeLot.code}
                                                        </button>
                                                        {sttValue && (
                                                            <span className="px-1.5 py-0.5 rounded bg-orange-600 text-white font-mono text-[10px] font-black">
                                                                STT: {sttValue}
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-stone-400">—</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 whitespace-nowrap">
                                                <div className="flex flex-col gap-0.5">
                                                    {prodOrder ? (
                                                        <span className="font-mono text-[11px] font-bold text-amber-700 dark:text-amber-400">
                                                            LSX: {prodOrder}
                                                        </span>
                                                    ) : null}
                                                    {prodLot ? (
                                                        <span className="font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                                                            Lô: {prodLot}
                                                        </span>
                                                    ) : null}
                                                    {!prodOrder && !prodLot && <span className="text-stone-400">—</span>}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3">
                                                {displayProducts.length > 0 ? (
                                                    <div className="space-y-1">
                                                        {displayProducts.map((p, pIdx) => (
                                                            <div key={pIdx} className="flex items-center justify-between gap-2">
                                                                <div className="min-w-0 truncate">
                                                                    <span className="font-mono text-[10px] font-bold text-blue-600 dark:text-blue-400 mr-1.5">
                                                                        [{p.sku}]
                                                                    </span>
                                                                    <span
                                                                        className="font-semibold text-stone-800 dark:text-slate-200"
                                                                        title={p.name}
                                                                    >
                                                                        {p.name}
                                                                    </span>
                                                                </div>
                                                                <span className="font-extrabold text-stone-900 dark:text-white tabular-nums shrink-0">
                                                                    {Number(p.quantity).toLocaleString('vi-VN')} {p.unit}
                                                                </span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <span className="text-stone-400 italic">—</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 whitespace-nowrap font-semibold text-stone-700 dark:text-slate-300">
                                                {m.performedBy?.fullName || 'Hệ thống'}
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* 6. Server-Side Pagination Footer */}
            {!loading && totalPages > 1 && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
                    <div className="text-xs text-stone-500 dark:text-slate-400 font-medium">
                        Trang <span className="font-bold text-stone-800 dark:text-white">{currentPage}</span> /{' '}
                        {totalPages.toLocaleString('vi-VN')}
                    </div>
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            disabled={currentPage === 1}
                            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                            className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 text-xs font-bold text-stone-700 dark:text-slate-300 hover:bg-stone-50 disabled:opacity-40 flex items-center gap-1 transition-all shadow-sm"
                        >
                            <ChevronLeft size={14} />
                            <span>Trước</span>
                        </button>

                        {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                            let pageNum = i + 1
                            if (totalPages > 5) {
                                if (currentPage <= 3) pageNum = i + 1
                                else if (currentPage >= totalPages - 2) pageNum = totalPages - 4 + i
                                else pageNum = currentPage - 2 + i
                            }
                            return (
                                <button
                                    key={pageNum}
                                    type="button"
                                    onClick={() => setCurrentPage(pageNum)}
                                    className={`min-w-[2rem] h-8 px-2 rounded-xl text-xs font-bold transition-all ${
                                        currentPage === pageNum
                                            ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/25'
                                            : 'bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 text-stone-600 dark:text-slate-400 hover:bg-stone-50'
                                    }`}
                                >
                                    {pageNum}
                                </button>
                            )
                        })}

                        <button
                            type="button"
                            disabled={currentPage === totalPages}
                            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                            className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 text-xs font-bold text-stone-700 dark:text-slate-300 hover:bg-stone-50 disabled:opacity-40 flex items-center gap-1 transition-all shadow-sm"
                        >
                            <span>Sau</span>
                            <ChevronRight size={14} />
                        </button>
                    </div>
                </div>
            )}
        </div>
    )
}
