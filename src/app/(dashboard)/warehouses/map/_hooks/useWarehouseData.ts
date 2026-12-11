import { resolveDisplayProductName } from '@/lib/productNameResolver'
import { useState, useEffect, useRef, useCallback } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { Database } from '@/lib/database.types'
import { useSystem } from '@/contexts/SystemContext'
import { useToast } from '@/components/ui/ToastProvider'
import { extractProductCategories } from '@/lib/productCategory'
import {
    readWarehouseMapCache,
    writeWarehouseMapCache,
    patchWarehouseMapBoxLabelsCache,
    type WarehouseMapSnapshot
} from '@/lib/warehouseMapCache'

type Position = Database['public']['Tables']['positions']['Row']
type Zone = Database['public']['Tables']['zones']['Row']
type ZoneLayout = Database['public']['Tables']['zone_layouts']['Row']

export interface PositionWithZone extends Position {
    zone_id?: string | null
}

// Chỉ lấy các trường nhẹ của box_labels.metadata (tránh kéo crop_base64 / photo_base64 ~22MB)
const BOX_LABELS_LIGHT_SELECT = [
    'id',
    'lot_id',
    'code',
    'quantity',
    'unit',
    'semi_finished_lot_code',
    'finished_lot_code',
    'status',
    'stamp_line1:metadata->>stamp_line1',
    'stamp_line2:metadata->>stamp_line2',
    'scan_type:metadata->>scan_type',
    'spec:metadata->>spec',
    'shift_group:metadata->>shift_group',
    'packaging_date:metadata->>packaging_date',
    'pkg_date:metadata->>pkg_date',
    'raw_material_date:metadata->>raw_material_date',
    'production_date:metadata->>production_date',
    'peeling_date:metadata->>peeling_date',
    'inbound_date:metadata->>inbound_date',
    'region:metadata->>region',
    'pallet_stt:metadata->>pallet_stt',
    'product_name:metadata->>product_name',
    'factory:metadata->>factory',
    'production_place:metadata->>production_place',
    'special_12_name:metadata->>special_12_name',
    'sku:metadata->>sku',
    'tag:metadata->>tag',
    'stamp_image_url:metadata->>stamp_image_url',
    'drive_view_url:metadata->>drive_view_url',
    'drive_file_id:metadata->>drive_file_id'
].join(', ')

function normalizeLightBoxLabel(bl: any) {
    const metadata: Record<string, any> = {}
    const metaKeys = [
        'stamp_line1', 'stamp_line2', 'scan_type', 'spec', 'shift_group',
        'packaging_date', 'pkg_date', 'raw_material_date', 'production_date',
        'peeling_date', 'inbound_date', 'region', 'pallet_stt', 'product_name',
        'factory', 'production_place', 'special_12_name', 'sku', 'tag',
        'stamp_image_url', 'drive_view_url', 'drive_file_id'
    ]
    for (const k of metaKeys) {
        if (bl[k] !== null && bl[k] !== undefined) {
            metadata[k] = bl[k]
        }
    }
    return {
        id: bl.id,
        code: bl.code,
        quantity: bl.quantity,
        unit: bl.unit,
        semi_finished_lot_code: bl.semi_finished_lot_code,
        finished_lot_code: bl.finished_lot_code,
        status: bl.status,
        metadata
    }
}

export function useWarehouseData() {
    const { systemType } = useSystem()
    const { showToast } = useToast()
    void showToast

    const [positions, setPositions] = useState<PositionWithZone[]>([])
    const [zones, setZones] = useState<Zone[]>([])
    const [layouts, setLayouts] = useState<ZoneLayout[]>([])
    const [collapsedZones, setCollapsedZones] = useState<Set<string>>(() => new Set())
    const [occupiedIds, setOccupiedIds] = useState<Set<string>>(new Set())
    const [pendingExportPosIds, setPendingExportPosIds] = useState<Set<string>>(new Set())
    const [lotInfo, setLotInfo] = useState<Record<string, any>>({})

    // UI Feedback State
    const [loading, setLoading] = useState(true)
    const [errorMsg, setErrorMsg] = useState<string | null>(null)
    const [recentlyUpdatedPositionIds, setRecentlyUpdatedPositionIds] = useState<Set<string>>(new Set())

    const [session, setSession] = useState<any>(null)
    const lastUserIdRef = useRef<string | null>(null)
    const lastSystemTypeRef = useRef<string | null>(null)
    const affixTagSetRef = useRef<Set<string>>(new Set())

    // Auth Session Check
    useEffect(() => {
        supabase.auth.getSession().then(({ data: { session } }) => setSession(session))
        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => setSession(session))
        return () => subscription.unsubscribe()
    }, [])

    const accessToken = session?.access_token

    const refreshLotInfo = useCallback(async (lotId: string) => {
        if (!accessToken) return

        const [lotRes, boxLabelsRes] = await Promise.all([
            supabase
                .from('lots')
                .select('*, productions(code, name, production_lots(id, lot_code, product_id)), suppliers(name), qc_info(name), products(id, name, unit, sku, internal_code, internal_name, aliases, category_id, categories(id, name), product_category_rel(category_id, is_primary, categories(id, name))), lot_items(id, product_id, quantity, unit, category_id, products(id, name, unit, sku, internal_code, internal_name, aliases, category_id, categories(id, name), product_category_rel(category_id, is_primary, categories(id, name)))), lot_tags(tag, lot_item_id)')
                .eq('id', lotId)
                .single() as any,
            (supabase.from('box_labels') as any)
                .select(BOX_LABELS_LIGHT_SELECT)
                .eq('lot_id', lotId)
        ])

        const l = lotRes.data ? {
            ...lotRes.data,
            box_labels: (boxLabelsRes.data || []).map(normalizeLightBoxLabel)
        } : null
        const error = lotRes.error

        if (error || !l) {
            console.error(`Error refreshing lot info for ${lotId}:`, error?.message || 'Lot not found', error)
            return
        }

        const lotItems = l.lot_items || []
        const allTags = l.lot_tags || []
        let items: any[] = []
        let accumulatedTags: string[] = []

        if (lotItems.length > 0) {
            items = lotItems.map((item: any) => {
                const itemTags = allTags
                    .filter((t: any) => t.lot_item_id === item.id)
                    .map((t: any) => t.tag.replace(/@/g, item.products?.sku || ''))
                    .filter((t: string) => !t.startsWith('MERGED_FROM:') && !t.startsWith('MERGED_DATA:'))
                accumulatedTags.push(...itemTags)
                const catInfo = extractProductCategories(item.products, item.category_id)

                return {
                    product_name: resolveDisplayProductName(item.products?.name, itemTags.length > 0 ? itemTags : allTags.map((t: any) => t.tag), affixTagSetRef.current) || '',
                    sku: item.products?.sku || '',
                    internal_code: item.products?.internal_code || '',
                    internal_name: item.products?.internal_name || '',
                    aliases: item.products?.aliases || '',
                    unit: item.unit || item.products?.unit || '',
                    quantity: item.quantity || 0,
                    tags: itemTags,
                    categoryNames: catInfo.categoryNames,
                    category_ids: catInfo.categoryIds,
                    primary_category_id: catInfo.primary_category_id,
                    primary_category_name: catInfo.primary_category_name
                }
            })
        } else if (l.products) {
            const itemTags = allTags
                .map((t: any) => t.tag.replace(/@/g, l.products?.sku || ''))
                .filter((t: string) => !t.startsWith('MERGED_FROM:') && !t.startsWith('MERGED_DATA:'))
            accumulatedTags.push(...itemTags)
            const catInfo = extractProductCategories(l.products)

            items = [{
                product_name: l.products.name || '',
                sku: l.products.sku || '',
                internal_code: l.products.internal_code || '',
                internal_name: l.products.internal_name || '',
                aliases: l.products.aliases || '',
                unit: l.products.unit || '',
                quantity: l.quantity || 0,
                tags: itemTags,
                categoryNames: catInfo.categoryNames,
                category_ids: catInfo.categoryIds,
                primary_category_id: catInfo.primary_category_id,
                primary_category_name: catInfo.primary_category_name
            }]
        }

        const prodData = Array.isArray(l.productions) ? l.productions[0] : l.productions

        // Lọc mã lot sản xuất: ưu tiên dùng production_lot_id (FK trực tiếp)
        // Fallback sang product_id cho dữ liệu legacy chưa có production_lot_id
        const lotProdLotId = l.production_lot_id
        const allProdLots = (prodData?.production_lots || [])
            .filter((pl: any) => {
                if (lotProdLotId) return pl.id === lotProdLotId
                // Fallback: lọc theo product_id
                const lotProductIds = new Set<string>()
                if (lotItems.length > 0) {
                    lotItems.forEach((item: any) => { if (item.product_id) lotProductIds.add(item.product_id) })
                } else if (l.product_id) {
                    lotProductIds.add(l.product_id)
                }
                return lotProductIds.size === 0 || lotProductIds.has(pl.product_id)
            })
            .map((pl: any) => pl.lot_code)
            .filter(Boolean)

        const info = {
            ...l,
            items,
            tags: accumulatedTags,
            qc_name: l.qc_info?.name,
            supplier_name: l.suppliers?.name,
            productions: prodData,
            production_lot_codes: allProdLots
        }

        setLotInfo(prev => ({
            ...prev,
            [l.id]: info
        }))
    }, [accessToken])

    const hasInitializedCollapsedRef = useRef(false)
    const isFetchingRef = useRef(false)
    const pendingRefetchRef = useRef(false)
    const activeSystemRef = useRef<string | null>(systemType)
    activeSystemRef.current = systemType
    const boxLabelsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const boxLabelsAbortRef = useRef<AbortController | null>(null)

    const positionsRef = useRef<PositionWithZone[]>([])
    positionsRef.current = positions

    const lotInfoRef = useRef<Record<string, any>>({})
    lotInfoRef.current = lotInfo

    useEffect(() => {
        hasInitializedCollapsedRef.current = false
        if (boxLabelsTimerRef.current) {
            clearTimeout(boxLabelsTimerRef.current)
            boxLabelsTimerRef.current = null
        }
        if (boxLabelsAbortRef.current) {
            boxLabelsAbortRef.current.abort()
            boxLabelsAbortRef.current = null
        }
    }, [systemType])

    useEffect(() => {
        return () => {
            if (boxLabelsTimerRef.current) clearTimeout(boxLabelsTimerRef.current)
            if (boxLabelsAbortRef.current) boxLabelsAbortRef.current.abort()
        }
    }, [])

    const applyMapSnapshot = useCallback((
        payload: {
            positions: PositionWithZone[]
            zones: Zone[]
            layouts: ZoneLayout[]
            lots: any[]
            productsById: Record<string, any>
            productionsById: Record<string, any>
            pendingExportItems: Array<{ position_id: string | null; lot_id: string | null }>
            boxLabelsByLotId?: Record<string, any[]>
        }
    ) => {
        const posWithZone = payload.positions || []
        const zoneData = payload.zones || []
        const layoutData = payload.layouts || []
        const lotsData = payload.lots || []
        const productsById = payload.productsById || {}
        const productionsById = payload.productionsById || {}
        const incomingBoxLabels = payload.boxLabelsByLotId
        const existingLotInfo = lotInfoRef.current

        const lotInfoMap: Record<string, any> = {}
        lotsData.forEach((rawLot: any) => {
            const directProduct = rawLot.products || (rawLot.product_id ? productsById[rawLot.product_id] : null)
            const rawLotItems = Array.isArray(rawLot.lot_items) ? rawLot.lot_items : []
            const hydratedLotItems = rawLotItems.map((item: any) => ({
                ...item,
                products: item.products || (item.product_id ? productsById[item.product_id] : null)
            }))
            const hydratedProduction = rawLot.productions || (rawLot.production_id ? productionsById[rawLot.production_id] : null)
            const l = {
                ...rawLot,
                products: directProduct,
                lot_items: hydratedLotItems,
                productions: hydratedProduction
            }

            const lotItems = l.lot_items || []
            const allTags = l.lot_tags || []
            let items: any[] = []
            let accumulatedTags: string[] = []

            if (lotItems.length > 0) {
                items = lotItems.map((item: any) => {
                    const itemTags = allTags
                        .filter((t: any) => t.lot_item_id === item.id)
                        .map((t: any) => t.tag.replace(/@/g, item.products?.sku || ''))
                        .filter((t: string) => !t.startsWith('MERGED_FROM:') && !t.startsWith('MERGED_DATA:'))
                    accumulatedTags.push(...itemTags)
                    const catInfo = extractProductCategories(item.products, item.category_id)

                    return {
                        product_name: resolveDisplayProductName(item.products?.name, itemTags.length > 0 ? itemTags : allTags.map((t: any) => t.tag), affixTagSetRef.current),
                        sku: item.products?.sku,
                        internal_code: item.products?.internal_code,
                        internal_name: item.products?.internal_name,
                        aliases: item.products?.aliases || '',
                        unit: item.unit || item.products?.unit,
                        quantity: item.quantity,
                        tags: itemTags,
                        categoryNames: catInfo.categoryNames,
                        category_ids: catInfo.categoryIds,
                        primary_category_id: catInfo.primary_category_id,
                        primary_category_name: catInfo.primary_category_name
                    } as any
                })
            } else if (l.products) {
                const itemTags = allTags
                    .map((t: any) => t.tag.replace(/@/g, l.products?.sku || ''))
                    .filter((t: string) => !t.startsWith('MERGED_FROM:') && !t.startsWith('MERGED_DATA:'))
                accumulatedTags.push(...itemTags)
                const catInfo = extractProductCategories(l.products)

                items = [{
                    product_name: resolveDisplayProductName(l.products.name, itemTags.length > 0 ? itemTags : allTags.map((t: any) => t.tag), affixTagSetRef.current),
                    sku: l.products.sku,
                    internal_code: l.products.internal_code,
                    internal_name: l.products.internal_name,
                    aliases: l.products.aliases || '',
                    unit: l.products.unit,
                    quantity: l.quantity,
                    tags: itemTags,
                    categoryNames: catInfo.categoryNames,
                    category_ids: catInfo.categoryIds,
                    primary_category_id: catInfo.primary_category_id,
                    primary_category_name: catInfo.primary_category_name
                } as any]
            }

            const prodData = Array.isArray(l.productions) ? l.productions[0] : l.productions
            const lotProdLotId = l.production_lot_id

            // Lấy mã lot sản xuất trực tiếp từ FK production_lot_id trước để tối ưu hóa hiệu năng
            let allProdLots: string[] = []
            if (l.production_lots) {
                const pl = l.production_lots
                allProdLots = Array.isArray(pl)
                    ? pl.map((x: any) => x.lot_code).filter(Boolean)
                    : [pl.lot_code].filter(Boolean)
            } else if (prodData?.production_lots) {
                allProdLots = prodData.production_lots
                    .filter((pl: any) => {
                        if (lotProdLotId) return pl.id === lotProdLotId
                        const lotProductIds = new Set<string>()
                        if (lotItems.length > 0) {
                            lotItems.forEach((item: any) => { if (item.product_id) lotProductIds.add(item.product_id) })
                        } else if (l.product_id) {
                            lotProductIds.add(l.product_id)
                        }
                        return lotProductIds.size === 0 || lotProductIds.has(pl.product_id)
                    })
                    .map((pl: any) => pl.lot_code)
                    .filter(Boolean)
            }

            const preservedBoxLabels = incomingBoxLabels
                ? (incomingBoxLabels[l.id] || [])
                : (existingLotInfo[l.id]?.box_labels || [])

            lotInfoMap[l.id] = {
                ...l,
                box_labels: preservedBoxLabels,
                items,
                tags: accumulatedTags,
                qc_name: l.qc_info?.name,
                supplier_name: l.suppliers?.name,
                productions: prodData,
                production_lot_codes: allProdLots
            }
        })

        setPositions(posWithZone)
        setZones(zoneData)
        setLayouts(layoutData)
        setLotInfo(lotInfoMap)

        // Auto collapse ONLY Root Zones (Warehouses) on initial load
        // This prevents massive DOM rendering while preserving user's expanded zones on subsequent data refreshes
        if (!hasInitializedCollapsedRef.current) {
            const parentZoneIds = new Set<string>()
            zoneData.forEach((z: any) => {
                if (!z.parent_id) {
                    parentZoneIds.add(z.id)
                }
            })
            setCollapsedZones(parentZoneIds)
            hasInitializedCollapsedRef.current = true
        }

        const occupied = new Set<string>()
        posWithZone.forEach(pos => {
            if (pos.lot_id) {
                const lot = lotInfoMap[pos.lot_id]
                if (lot) {
                    const totalQty = lot.items.reduce((sum: number, item: any) => sum + (item.quantity || 0), 0)
                    if (totalQty > 0) {
                        occupied.add(pos.id)
                    }
                } else {
                    occupied.add(pos.id)
                }
            }
        })
        setOccupiedIds(occupied)

        // Resolve pending export positions
        const pendingPos = new Set<string>()
        const pendingItems = payload.pendingExportItems || []
        if (pendingItems.length > 0) {
            const posIdsByLotId = new Map<string, string[]>()
            posWithZone.forEach(p => {
                if (p.lot_id) {
                    const arr = posIdsByLotId.get(p.lot_id)
                    if (arr) arr.push(p.id)
                    else posIdsByLotId.set(p.lot_id, [p.id])
                }
            })
            pendingItems.forEach((item) => {
                if (item.position_id) {
                    pendingPos.add(item.position_id)
                } else if (item.lot_id) {
                    const matched = posIdsByLotId.get(item.lot_id)
                    if (matched) matched.forEach(id => pendingPos.add(id))
                }
            })
        }
        setPendingExportPosIds(pendingPos)
    }, [])

    const fetchBoxLabelsBackground = useCallback((targetSystem: string, userId?: string | null) => {
        if (boxLabelsTimerRef.current) {
            clearTimeout(boxLabelsTimerRef.current)
            boxLabelsTimerRef.current = null
        }
        if (boxLabelsAbortRef.current) {
            boxLabelsAbortRef.current.abort()
            boxLabelsAbortRef.current = null
        }

        boxLabelsTimerRef.current = setTimeout(async () => {
            if (activeSystemRef.current !== targetSystem) return
            const controller = new AbortController()
            boxLabelsAbortRef.current = controller
            try {
                const res = await fetch(
                    `/api/warehouses/map-box-labels?systemCode=${encodeURIComponent(targetSystem)}`,
                    { signal: controller.signal, cache: 'no-store' }
                )
                if (!res.ok) return
                const data = await res.json()
                if (activeSystemRef.current !== targetSystem) return
                const boxLabelsByLotId: Record<string, any[]> = data?.boxLabelsByLotId || {}

                setLotInfo(prev => {
                    const next: Record<string, any> = {}
                    for (const [lotId, info] of Object.entries(prev)) {
                        next[lotId] = {
                            ...info,
                            box_labels: boxLabelsByLotId[lotId] || []
                        }
                    }
                    return next
                })

                if (userId) {
                    patchWarehouseMapBoxLabelsCache(userId, targetSystem, boxLabelsByLotId).catch(() => {})
                }
            } catch (err: any) {
                if (err?.name !== 'AbortError') {
                    console.warn('[Warehouse Map] Background box_labels fetch failed:', err)
                }
            }
        }, 150)
    }, [])

    const fetchData = useCallback(async () => {
        if (!accessToken || !systemType) return
        if (isFetchingRef.current) {
            pendingRefetchRef.current = true
            return
        }
        isFetchingRef.current = true
        const currentSystemCode = systemType
        const currentUserId = session?.user?.id || null

        // 1. Stale-While-Revalidate: hiển thị ngay từ IndexedDB cache nếu có
        let hydratedFromCache = false
        if (!hasInitializedCollapsedRef.current && currentUserId) {
            try {
                const cached: WarehouseMapSnapshot | null = await readWarehouseMapCache(currentUserId, currentSystemCode)
                if (cached && activeSystemRef.current === currentSystemCode && cached.positions?.length > 0) {
                    applyMapSnapshot(cached)
                    setLoading(false)
                    hydratedFromCache = true
                }
            } catch {
                // Bỏ qua lỗi đọc cache
            }
        }

        if (!hasInitializedCollapsedRef.current && !hydratedFromCache) {
            setLoading(true)
        }
        setErrorMsg(null)

        try {
            // 2. Gọi 1 request same-origin duy nhất (Server gọi 127.0.0.1:64321 + loại trùng + nén gzip)
            const res = await fetch(
                `/api/warehouses/map-data?systemCode=${encodeURIComponent(currentSystemCode)}`,
                { cache: 'no-store' }
            )

            if (!res.ok) {
                const errBody = await res.json().catch(() => ({}))
                if (res.status === 401) {
                    setErrorMsg(errBody?.error || 'Phiên đăng nhập hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.')
                    return
                }
                throw new Error(errBody?.error || `HTTP ${res.status}`)
            }

            const payload = await res.json()
            if (activeSystemRef.current !== currentSystemCode) return

            applyMapSnapshot(payload)
            setLoading(false)

            // 3. Lưu cache vào IndexedDB cho lần mở sau
            if (currentUserId) {
                writeWarehouseMapCache(currentUserId, currentSystemCode, {
                    positions: payload.positions || [],
                    zones: payload.zones || [],
                    layouts: payload.layouts || [],
                    lots: payload.lots || [],
                    productsById: payload.productsById || {},
                    productionsById: payload.productionsById || {},
                    pendingExportItems: payload.pendingExportItems || []
                }).catch(() => {})
            }

            // 4. Tải ngầm box_labels sau khi sơ đồ kho đã hiển thị (không chặn first render)
            fetchBoxLabelsBackground(currentSystemCode, currentUserId)

        } catch (error: any) {
            const msg = String(error?.message || error || '')
            const isAbortError =
                error?.name === 'AbortError' ||
                msg.includes('AbortError') ||
                msg.includes('signal is aborted')
            if (isAbortError) {
                console.warn('Warehouse data fetch aborted (ignored):', msg)
                if (positionsRef.current.length === 0) {
                    pendingRefetchRef.current = true
                }
            } else {
                console.error('Error fetching warehouse data:', error)
                if (error?.code === 'PGRST301' || msg.includes('JWT')) {
                    setErrorMsg("Phiên đăng nhập hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.")
                } else if (!hydratedFromCache) {
                    setErrorMsg(error?.message || "Lỗi không xác định khi tải dữ liệu.")
                }
            }
        } finally {
            isFetchingRef.current = false
            setLoading(false)
            if (pendingRefetchRef.current) {
                pendingRefetchRef.current = false
                setTimeout(() => {
                    fetchData()
                }, 150)
            }
        }
    }, [accessToken, systemType, session?.user?.id, applyMapSnapshot, fetchBoxLabelsBackground])

    const refreshPendingExports = useCallback(async () => {
        if (!systemType || !accessToken) return
        try {
            const { data } = await supabase
                .from('export_task_items')
                .select('position_id, lot_id, export_tasks!inner(status, system_code)')
                .eq('export_tasks.system_code', systemType)
                .in('export_tasks.status', ['Pending', 'Processing'])

            const currentPos = positionsRef.current
            const pendingPos = new Set<string>()
            if (data) {
                data.forEach((item: any) => {
                    if (item.position_id) {
                        pendingPos.add(item.position_id)
                    } else if (item.lot_id) {
                        currentPos.forEach(p => {
                            if (p.lot_id === item.lot_id) {
                                pendingPos.add(p.id)
                            }
                        })
                    }
                })
            }
            setPendingExportPosIds(pendingPos)
        } catch (err) {
            console.error('Error refreshing pending export positions:', err)
        }
    }, [systemType, accessToken])

    // Load Data Effect
    const hasFetchedRef = useRef(false)
    useEffect(() => {
        const currentUserId = session?.user?.id
        const userChanged = lastUserIdRef.current !== currentUserId
        const systemChanged = lastSystemTypeRef.current !== systemType

        if (systemType && currentUserId && (userChanged || systemChanged)) {
            lastUserIdRef.current = currentUserId
            lastSystemTypeRef.current = systemType
            hasFetchedRef.current = false
            fetchData().then(() => { hasFetchedRef.current = true })
            return
        }
        if (systemType && accessToken && positions.length === 0 && !loading && !hasFetchedRef.current) {
            fetchData().then(() => { hasFetchedRef.current = true })
        }
    }, [systemType, session?.user?.id, accessToken, fetchData, positions.length, loading])

    // Realtime Subscriptions for positions, lots, lot_items, export_tasks, export_task_items
    useEffect(() => {
        if (!systemType || !accessToken) return

        let posUpdateBatch: Position[] = []
        let posBatchTimeout: NodeJS.Timeout | null = null
        let exportBatchTimeout: NodeJS.Timeout | null = null
        let lotBatchTimeout: NodeJS.Timeout | null = null
        let updatedLotIds = new Set<string>()

        const applyPosBatch = () => {
            if (posUpdateBatch.length === 0) return

            const batch = [...posUpdateBatch]
            posUpdateBatch = []
            posBatchTimeout = null

            const batchIds = new Set(batch.map(p => p.id))
            const updatedPositionsMap = new Map(batch.map(p => [p.id, p]))

            // Batch positions state update
            setPositions(prev => prev.map(p => {
                const latest = updatedPositionsMap.get(p.id)
                return latest ? { ...p, lot_id: latest.lot_id } : p
            }))

            // Batch occupied logic
            setOccupiedIds(prev => {
                const next = new Set(prev)
                batch.forEach(pos => {
                    if (pos.lot_id) {
                        const lot = lotInfoRef.current[pos.lot_id]
                        if (lot && lot.items) {
                            const totalQty = lot.items.reduce((sum: number, item: any) => sum + (item.quantity || 0), 0)
                            if (totalQty > 0) next.add(pos.id)
                            else next.delete(pos.id)
                        } else {
                            next.add(pos.id)
                        }
                    } else {
                        next.delete(pos.id)
                    }
                })
                return next
            })

            // Batch recent updates UI effect
            setRecentlyUpdatedPositionIds(prev => {
                const next = new Set(prev)
                batchIds.forEach(id => next.add(id))
                return next
            })

            // Fetch info for new lots concurrently
            const newLotIds = new Set(batch.map(p => p.lot_id).filter(Boolean))
            newLotIds.forEach(lotId => {
                if (lotId) refreshLotInfo(lotId)
            })

            setTimeout(() => {
                setRecentlyUpdatedPositionIds(prev => {
                    const next = new Set(prev)
                    batchIds.forEach(id => next.delete(id))
                    return next
                })
            }, 1500)
        }

        const applyLotBatch = () => {
            if (updatedLotIds.size === 0) return
            const idsToRefresh = Array.from(updatedLotIds)
            updatedLotIds.clear()
            lotBatchTimeout = null

            idsToRefresh.forEach(lotId => {
                refreshLotInfo(lotId)
            })
        }

        const triggerExportRefresh = () => {
            if (exportBatchTimeout) clearTimeout(exportBatchTimeout)
            exportBatchTimeout = setTimeout(() => {
                refreshPendingExports()
            }, 300)
        }

        const channel = supabase
            .channel(`warehouse-map-${systemType}-${Date.now()}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'positions',
                    filter: `system_type=eq.${systemType}`
                },
                (payload) => {
                    const updatedPos = payload.new as Position
                    if (!updatedPos || !updatedPos.id) return

                    posUpdateBatch.push(updatedPos)
                    if (!posBatchTimeout) {
                        posBatchTimeout = setTimeout(applyPosBatch, 200)
                    }
                }
            )
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'lots',
                    filter: `system_code=eq.${systemType}`
                },
                (payload) => {
                    const eventType = payload.eventType
                    if (eventType === 'DELETE') {
                        const oldLot = payload.old as any
                        if (oldLot?.id) {
                            setLotInfo(prev => {
                                const next = { ...prev }
                                delete next[oldLot.id]
                                return next
                            })
                        }
                    } else {
                        const newLot = payload.new as any
                        if (newLot?.id) {
                            updatedLotIds.add(newLot.id)
                            if (!lotBatchTimeout) {
                                lotBatchTimeout = setTimeout(applyLotBatch, 200)
                            }
                        }
                    }
                }
            )
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'lot_items'
                },
                (payload) => {
                    const lotId = (payload.new as any)?.lot_id || (payload.old as any)?.lot_id
                    if (lotId) {
                        updatedLotIds.add(lotId)
                        if (!lotBatchTimeout) {
                            lotBatchTimeout = setTimeout(applyLotBatch, 200)
                        }
                    }
                }
            )
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'export_tasks'
                },
                () => {
                    triggerExportRefresh()
                }
            )
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'export_task_items'
                },
                () => {
                    triggerExportRefresh()
                }
            )
            .subscribe((status) => {
                if (status === 'SUBSCRIBED') {
                    // Realtime connected
                } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
                    console.warn(`[Warehouse Realtime] Channel status: ${status}`)
                }
            })

        return () => {
            if (posBatchTimeout) clearTimeout(posBatchTimeout)
            if (lotBatchTimeout) clearTimeout(lotBatchTimeout)
            if (exportBatchTimeout) clearTimeout(exportBatchTimeout)
            supabase.removeChannel(channel)
        }
    }, [systemType, accessToken, refreshLotInfo, refreshPendingExports])

    return {
        positions,
        setPositions,
        zones,
        setZones,
        layouts,
        setLayouts,
        occupiedIds,
        setOccupiedIds,
        lotInfo,
        setLotInfo,
        loading,
        errorMsg,
        recentlyUpdatedPositionIds,
        fetchData,
        refreshLotInfo,
        refreshPendingExports,
        // Helper derived
        totalPositions: positions.length,
        totalZones: zones.length,
        collapsedZones,
        setCollapsedZones,
        pendingExportPosIds // export pending state
    }
}
