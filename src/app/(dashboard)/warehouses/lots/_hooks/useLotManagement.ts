import { useState, useEffect, useRef } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { Database } from '@/lib/database.types'
import { useSystem } from '@/contexts/SystemContext'
import { useUser } from '@/contexts/UserContext'
import { useToast } from '@/components/ui/ToastProvider'
import { matchSearch, advancedMatchSearch, normalizeSearchString, calculateSearchScore } from '@/lib/searchUtils'
import { matchDateRange } from '@/lib/dateUtils'
import { groupWarehouseData } from '@/lib/warehouseUtils'
import { DateFilterField } from '@/components/warehouse/DateRangeFilter'
import { SearchMode } from '@/app/(dashboard)/warehouses/map/_hooks/useMapFilters'
import { encodeSTT, decodeSTT, setLastUpdatedSTT, getLastUpdatedSTT, getNextSTT } from '@/lib/numberUtils'
import { logLotsDeletion } from '@/lib/lotDeleteLogger'
import { getBranchesOfCompany, getDefaultBranchName, BRANCH_FILTER_ALL, BRANCH_FILTER_NONE } from '@/lib/branches'
import { fetchAffixTagSet } from '@/lib/productNameResolver'

export type Lot = Database['public']['Tables']['lots']['Row'] & {
    system_code?: string
    lot_items: (Database['public']['Tables']['lot_items']['Row'] & {
        products: { name: string; unit: string | null; product_code?: string; sku: string; weight_kg?: number | null; cost_price?: number | null; internal_code?: string | null; internal_name?: string | null; category_id?: string | null } | null
        unit?: string | null
    })[] | null
    suppliers: { name: string } | null
    qc_info: { name: string } | null
    positions: {
        id: string
        code: string
        zone_positions?: { zone_id: string }[] | null
    }[] | null
    lot_tags?: { tag: string; lot_item_id: string | null }[] | null
    // Production link
    productions?: { code: string; name: string; production_lots: { lot_code: string, product_id: string }[] } | null
    // Legacy support for display if needed
    products?: { name: string; unit: string | null; product_code?: string; sku?: string; weight_kg?: number | null; cost_price?: number | null; internal_code?: string | null; internal_name?: string | null } | null
    images?: any
    metadata?: any
    // Added for type safety in forms/filters
    qc_id?: string | null
    packaging_date?: string | null
    warehouse_name?: string | null
    staging_area_code?: string | null
    raw_material_date?: string | null
    production_code?: string | null
    production_id?: string | null
    daily_seq?: number | null
    batch_code?: string | null
    box_labels?: {
        id: string
        code: string
        quantity: string
        unit: string
        semi_finished_lot_code: string | null
        finished_lot_code: string | null
        status: string
        metadata?: any
    }[] | null
}

export type Product = Database['public']['Tables']['products']['Row']
export type Supplier = any
export type QCInfo = any
export type Unit = any
export type ProductUnit = any

export function useLotManagement() {
    const { currentSystem, hasModule } = useSystem()
    const { profile } = useUser()
    const { showToast, showConfirm } = useToast()
    const [lots, setLots] = useState<Lot[]>([])
    const [loading, setLoading] = useState(true)

    // Pagination State
    const [page, setPage] = useState(0)
    const [pageSize, setPageSize] = useState(21)
    const [totalLots, setTotalLots] = useState(0)
    const [unassignedTotal, setUnassignedTotal] = useState(0)

    const [searchTerm, setSearchTerm] = useState('')
    const [searchMode, setSearchMode] = useState<SearchMode>('all')
    const [positionFilter, setPositionFilter] = useState<'all' | 'assigned' | 'unassigned'>('all')
    const [lockFilter, setLockFilter] = useState<'all' | 'unlocked' | 'locked'>('all')
    const [sttFilter, setSttFilter] = useState<'all' | 'has_stt' | 'no_stt'>('all')
    const [branchFilter, setBranchFilter] = useState<string>(BRANCH_FILTER_ALL)
    const [branchReady, setBranchReady] = useState(false)
    const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null)
    const [dateFilterField, setDateFilterField] = useState<DateFilterField>('created_at')
    const [startDate, setStartDate] = useState<string>('')
    const [endDate, setEndDate] = useState<string>('')

    // Đọc tham số lọc ngày tạo / khu vực từ URL (nếu mở từ link chứng minh Kế hoạch công việc)
    useEffect(() => {
        if (typeof window === 'undefined') return
        const params = new URLSearchParams(window.location.search)
        const createdDateParam = params.get('createdDate')
        const startParam = params.get('startDate') || createdDateParam
        const endParam = params.get('endDate') || createdDateParam
        const zoneParam = params.get('zoneId')

        if (startParam && /^\d{4}-\d{2}-\d{2}$/.test(startParam)) {
            setDateFilterField('created_at')
            setStartDate(startParam)
        }
        if (endParam && /^\d{4}-\d{2}-\d{2}$/.test(endParam)) {
            setDateFilterField('created_at')
            setEndDate(endParam)
        }
        if (zoneParam) {
            setSelectedZoneId(zoneParam)
        }
    }, [])

    // FIFO Toggle (local, defaults to OFF)
    const [fifoActive, setFifoActive] = useState(false)
    const isFifoAvailable = hasModule('fifo_priority')
    const isFifoActive = isFifoAvailable && fifoActive

    // Data for Selection
    const [products, setProducts] = useState<Product[]>([])
    const [suppliers, setSuppliers] = useState<Supplier[]>([])
    const [qcList, setQCList] = useState<QCInfo[]>([])
    const [units, setUnits] = useState<Unit[]>([])
    const [productUnits, setProductUnits] = useState<ProductUnit[]>([])
    const [branches, setBranches] = useState<any[]>([])
    const [existingTags, setExistingTags] = useState<string[]>([])
    const [productions, setProductions] = useState<any[]>([])
    const [zones, setZones] = useState<any[]>([])
    const [affixTagSet, setAffixTagSet] = useState<Set<string>>(new Set())

    useEffect(() => {
        if (!currentSystem?.code) return
        fetchAffixTagSet(supabase, currentSystem.code).then(setAffixTagSet)
    }, [currentSystem?.code])

    // Use Ref to access latest fetchLots in subscription without re-subscribing
    const fetchLotsRef = useRef(fetchLots)
    fetchLotsRef.current = fetchLots
    const fetchLotsSeqRef = useRef(0)

    useEffect(() => {
        if (currentSystem?.code) {
            // Reset page & đợi chi nhánh mặc định sẵn sàng trước khi gọi fetchLots lần đầu
            setBranchReady(false)
            setPage(0)
            fetchCommonData()
        }

        // Debounce timer for realtime events
        let realtimeDebounceTimer: NodeJS.Timeout | null = null

        // 🟢 Real-time Subscription: Listen for changes in positions
        const channel = supabase
            .channel('lot-management-positions')
            .on(
                'postgres_changes',
                {
                    event: '*', // Listen for ALL changes (UPDATE, INSERT, DELETE)
                    schema: 'public',
                    table: 'positions'
                },
                (payload) => {
                    // Use Debounce to avoid 100 API calls for 100 rapid position updates
                    if (realtimeDebounceTimer) clearTimeout(realtimeDebounceTimer)
                    realtimeDebounceTimer = setTimeout(() => {
                        fetchLotsRef.current(false)
                    }, 500)
                }
            )
            .subscribe()

        return () => {
            if (realtimeDebounceTimer) clearTimeout(realtimeDebounceTimer)
            supabase.removeChannel(channel)
        }
    }, [currentSystem?.code])

    // Re-fetch when filters change (debounce search term?)
    // For now, let the UI trigger fetchLots explicitly or we add effects here?
    // Let's add an effect for filters to trigger fetch, but debounce searchTerm
    useEffect(() => {
        if (!currentSystem?.code || !branchReady) return

        const timer = setTimeout(() => {
            setPage(0) // Reset to first page on filter change
            fetchLots()
        }, searchTerm ? 350 : 0)

        return () => clearTimeout(timer)
    }, [branchReady, searchTerm, searchMode, positionFilter, selectedZoneId, dateFilterField, startDate, endDate, fifoActive, lockFilter, sttFilter, branchFilter])

    // Effect for page change ONLY
    useEffect(() => {
        if (!currentSystem?.code || !branchReady) return
        fetchLots()
    }, [page, pageSize])


    // Helper to fetch all records with pagination (overcomes Supabase 1000 default)
    async function fetchAllPaginated(table: string, filter?: (query: any) => any, selectFields = '*', pageSize = 1000) {
        let allData: any[] = []
        let from = 0
        while (true) {
            let query = (supabase.from(table as any) as any).select(selectFields).range(from, from + pageSize - 1)
            if (filter) query = filter(query)
            const { data, error } = await query
            if (error) { console.error(`Error fetching ${table}:`, error); break }
            if (!data || data.length === 0) break
            allData = [...allData, ...data]
            if (data.length < pageSize) break
            from += pageSize
        }
        return allData
    }

    async function fetchCommonData() {
        if (!currentSystem?.code) return

        const [prodData, suppData, qcData, branchData, unitData, pUnitData, tagData, productionData, zoneData, affixData] = await Promise.all([
            fetchAllPaginated('products', q => q.eq('system_type', currentSystem!.code).order('name')),
            fetchAllPaginated('suppliers', q => q.eq('system_code', currentSystem!.code).order('name')),
            fetchAllPaginated('qc_info', q => q.eq('system_code', currentSystem!.code).order('name')),
            fetchAllPaginated('branches', q => q.order('is_default', { ascending: false }).order('name')),
            fetchAllPaginated('units'),
            fetchAllPaginated('product_units'),
            fetchAllPaginated('lot_tags', q => q.eq('lots.system_code', currentSystem!.code).order('tag'), 'tag, lots!inner(system_code)'),
            fetchAllPaginated('productions', q => q.order('code', { ascending: false }), '*, products:product_id(*), production_lots(*, products(*))'),
            fetchAllPaginated('zones', q => q.eq('system_type', currentSystem!.code).order('level').order('name').order('id'), 'id, parent_id, name, code, level, display_order, system_type, is_hall'),
            fetchAffixTagSet(supabase, currentSystem!.code)
        ])

        setProducts(prodData)
        setSuppliers(suppData)
        setQCList(qcData)
        // Chi nhánh là cấp công ty → kho nào trong công ty cũng chọn được (cô lập multi-tenant)
        const companyBranches = getBranchesOfCompany(branchData, currentSystem.company_id)
        setBranches(companyBranches)
        // Bộ lọc chi nhánh mặc định: chọn sẵn chi nhánh mặc định của công ty (VD: CN Cư M'gar)
        setBranchFilter(getDefaultBranchName(companyBranches, currentSystem.company_id) || BRANCH_FILTER_ALL)
        setBranchReady(true)
        setUnits(unitData)
        setProductUnits(pUnitData)
        setProductions(productionData)
        setZones(zoneData)
        setAffixTagSet(affixData)
        
        const uniqueTags = Array.from(new Set(tagData.map((t: any) => t.tag))).filter(Boolean) as string[]
        setExistingTags(uniqueTags)
    }

    // Helper to apply date filter to subqueries with high-robustness checks
    const applyDateFilterToSubQuery = (q: any, fieldPrefix = '') => {
        if (!startDate || !endDate || startDate === 'Invalid date' || endDate === 'Invalid date') return q;
        const field = fieldPrefix ? `${fieldPrefix}.${dateFilterField}` : dateFilterField;
        if (dateFilterField === 'created_at' || dateFilterField === 'peeling_date' || dateFilterField === 'raw_material_date') {
            const startLocal = new Date(`${startDate}T00:00:00`);
            const endLocal = new Date(`${endDate}T23:59:59.999`);
            if (isNaN(startLocal.getTime()) || isNaN(endLocal.getTime())) {
                console.warn('[applyDateFilterToSubQuery] Invalid date values detected:', startDate, endDate);
                return q;
            }

            // Xử lý riêng cho 'peeling_date' (Ngày sản xuất): hỗ trợ cả peeling_date chính và các ngày trong metadata.peeling_dates
            if (dateFilterField === 'peeling_date') {
                const dStart = new Date(startDate);
                const dEnd = new Date(endDate);
                const dateStrings: string[] = [];
                if (!isNaN(dStart.getTime()) && !isNaN(dEnd.getTime()) && dStart <= dEnd) {
                    const maxDays = 90;
                    let count = 0;
                    for (let d = new Date(dStart); d <= dEnd && count < maxDays; d.setDate(d.getDate() + 1)) {
                        dateStrings.push(d.toISOString().split('T')[0]);
                        count++;
                    }
                }

                const metaConds: string[] = [];
                dateStrings.forEach(ds => {
                    metaConds.push(`metadata.cs.{"peeling_dates":["${ds}"]}`);
                    metaConds.push(`metadata.cs.{"production_dates":["${ds}"]}`);
                });

                const orCond = `and(peeling_date.gte.${startLocal.toISOString()},peeling_date.lte.${endLocal.toISOString()})${metaConds.length > 0 ? ',' + metaConds.join(',') : ''}`;

                if (fieldPrefix) {
                    return q.or(orCond, { referencedTable: fieldPrefix });
                } else {
                    return q.or(orCond);
                }
            }

            return q.gte(field, startLocal.toISOString()).lte(field, endLocal.toISOString());
        } else {
            return q.gte(field, startDate).lte(field, endDate);
        }
    };

    // Helper to get matching product IDs supporting aliases, accents, special characters
    const getMatchingProductIds = async (
        termString: string,
        mode: 'name' | 'code' | 'all' = 'all',
        exact = false
    ): Promise<string[]> => {
        let currentProds = products;
        if (!currentProds || currentProds.length === 0) {
            try {
                currentProds = await fetchAllPaginated('products', q => q.eq('system_type', currentSystem!.code));
                if (currentProds && currentProds.length > 0) {
                    setProducts(currentProds);
                }
            } catch (e) {
                console.warn('[getMatchingProductIds] Error loading products:', e);
            }
        }

        const norm = normalizeSearchString(termString);
        const unacc = normalizeSearchString(termString, true);
        const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(termString);

        let matchedIds: string[] = [];

        if (currentProds && currentProds.length > 0) {
            matchedIds = currentProds
                .filter(p => {
                    if (isUUID && p.id === termString) return true;

                    const pName = p.name || '';
                    const pSku = (p as any).sku || '';
                    const pCode = (p as any).internal_code || '';
                    const pInternal = (p as any).internal_name || '';
                    const pAliases = (p as any).aliases || '';

                    if (exact) {
                        const lower = termString.toLowerCase().trim();
                        if (mode === 'code') {
                            return pSku.toLowerCase() === lower || pCode.toLowerCase() === lower;
                        }
                        if (mode === 'name') {
                            const aliasArr = pAliases ? pAliases.toLowerCase().split(',').map((a: string) => a.trim()) : [];
                            return pName.toLowerCase() === lower || pInternal.toLowerCase() === lower || aliasArr.includes(lower);
                        }
                        const aliasArr = pAliases ? pAliases.toLowerCase().split(',').map((a: string) => a.trim()) : [];
                        return pName.toLowerCase() === lower || pSku.toLowerCase() === lower || pCode.toLowerCase() === lower || pInternal.toLowerCase() === lower || aliasArr.includes(lower);
                    }

                    if (mode === 'code') {
                        return (
                            (pSku && matchSearch(pSku, termString)) ||
                            (pCode && matchSearch(pCode, termString)) ||
                            (pSku && normalizeSearchString(pSku).includes(norm)) ||
                            (pCode && normalizeSearchString(pCode).includes(norm))
                        );
                    }

                    if (mode === 'name') {
                        return (
                            matchSearch(pName, termString) ||
                            (pInternal && matchSearch(pInternal, termString)) ||
                            (pAliases && matchSearch(pAliases, termString)) ||
                            normalizeSearchString(pName).includes(norm) ||
                            normalizeSearchString(pName, true).includes(unacc)
                        );
                    }

                    // mode === 'all'
                    return (
                        matchSearch(pName, termString) ||
                        (pSku && matchSearch(pSku, termString)) ||
                        (pCode && matchSearch(pCode, termString)) ||
                        (pInternal && matchSearch(pInternal, termString)) ||
                        (pAliases && matchSearch(pAliases, termString)) ||
                        normalizeSearchString(pName).includes(norm) ||
                        normalizeSearchString(pName, true).includes(unacc) ||
                        (pSku && normalizeSearchString(pSku).includes(norm)) ||
                        (pCode && normalizeSearchString(pCode).includes(norm))
                    );
                })
                .map(p => p.id);
        }

        // Fallback query database nếu vẫn chưa tìm thấy và products rỗng
        if (matchedIds.length === 0 && (!currentProds || currentProds.length === 0)) {
            try {
                const safe = termString.replace(/[(),]/g, ' ').replace(/\s+/g, ' ').trim();
                if (safe) {
                    const sTerm = exact ? safe : `%${safe}%`;
                    let orConds: string[] = [];
                    if (mode === 'code') {
                        orConds = [`sku.ilike.${sTerm}`, `internal_code.ilike.${sTerm}`];
                    } else if (mode === 'name') {
                        orConds = [`name.ilike.${sTerm}`, `internal_name.ilike.${sTerm}`, `aliases.ilike.${sTerm}`];
                    } else {
                        orConds = [`name.ilike.${sTerm}`, `sku.ilike.${sTerm}`, `internal_code.ilike.${sTerm}`, `internal_name.ilike.${sTerm}`, `aliases.ilike.${sTerm}`];
                    }
                    const { data: pMatched } = await (supabase.from('products') as any)
                        .select('id')
                        .or(orConds.join(','))
                        .eq('system_type', currentSystem!.code);
                    matchedIds = pMatched?.map((p: any) => p.id) || [];
                }
            } catch (e) {
                console.warn('[getMatchingProductIds] DB fallback error:', e);
            }
        }

        return matchedIds;
    };

    async function fetchLots(showLoading = true) {
        if (!currentSystem?.code) return;

        const reqSeq = ++fetchLotsSeqRef.current
        if (showLoading) setLoading(true)

        try {
            // 1. Dynamic Select Query Builder
            let selectQuery = `
    *,
    raw_material_date,
    production_code,
    production_id,
    productions!lots_production_id_fkey(code, name, production_lots(id, lot_code, product_id)),
    packaging_date,
    warehouse_name,
    images,
    metadata,
    lot_items(
        id,
        quantity,
        product_id,
        products(
            name,
            unit,
            sku,
            cost_price,
            internal_code,
            internal_name,
            aliases,
            product_code: id,
            weight_kg,
            category_id,
            product_category_rel(categories(name))
        ),
        unit,
        category_id
    ),
    suppliers(name),
    qc_info(name),
    lot_tags(tag, lot_item_id),
    products(name, unit, sku, weight_kg, cost_price, internal_code, internal_name, aliases, category_id, product_category_rel(categories(name))),
    box_labels(id, code, quantity, unit, semi_finished_lot_code, finished_lot_code, status, metadata)
        `

            let query: any;

            // === PRE-STEP: Zone filter — resolve lot IDs via server-side RPC ===
            // Previously this used 3 separate paginated client-side fetches (zones, zone_positions, positions)
            // which was slow and caused "Bad Request" errors from URL length limits.
            // Now uses a single RPC call that runs server-side via POST.
            let zoneLotIds: string[] | null = null;
            if (selectedZoneId && positionFilter !== 'unassigned') {
                let realZoneIds: string[] = [];

                // Check if this is a virtual zone (created by groupWarehouseData, e.g. "v-bin-xxx")
                const isVirtualZone = selectedZoneId.startsWith('v-');

                if (isVirtualZone) {
                    // Virtual zones don't exist in DB — resolve to real zone IDs
                    let rawZones = zones;
                    if (rawZones.length === 0) {
                        rawZones = await fetchAllPaginated('zones',
                            q => q.eq('system_type', currentSystem.code).order('level').order('name').order('id'),
                            'id, parent_id, name, code, level, display_order, system_type'
                        );
                    }
                    const { virtualToRealMap } = groupWarehouseData(rawZones as any[], []);
                    const mapped = virtualToRealMap?.get(selectedZoneId);
                    realZoneIds = mapped && mapped.length > 0 ? [...mapped] : [];
                } else {
                    realZoneIds = [selectedZoneId];
                }

                if (realZoneIds.length > 0) {
                    // RPC handles: zone descendants (recursive CTE) + zone_positions + positions
                    // All server-side, single call, no URL length issues
                    const { data: rpcData, error: rpcError } = await (supabase.rpc as any)(
                        'get_lot_ids_in_zone',
                        { p_system_code: currentSystem.code, p_zone_ids: realZoneIds }
                    );

                    if (rpcError) {
                        console.error('[Zone Filter RPC] Error:', rpcError);
                        zoneLotIds = [];
                    } else {
                        zoneLotIds = (rpcData || []).map((r: any) => r.lot_id);
                    }
                } else if (isVirtualZone) {
                    // Virtual zone not found in mapping → no results
                    zoneLotIds = [];
                }
            }

            if (positionFilter === 'unassigned' && !searchTerm) {
                // Unassigned & No search: Use RPC for scalable filtering
                // Left Join on positions is still needed to fetch (empty) positions array for type consistency
                selectQuery += `, positions!positions_lot_id_fkey(id, code, zone_positions!left(zone_id))`

                query = (supabase.rpc as any)('get_unassigned_lots', { p_system_code: currentSystem.code }, { count: 'exact' })
                    .select(selectQuery)
                // RPC handles system_code and status check internally
                if (lockFilter === 'locked') {
                    query = query.eq('is_locked', true)
                } else if (lockFilter === 'unlocked') {
                    query = query.or('is_locked.eq.false,is_locked.is.null')
                }
            } else {
                // Standard Logic — use left join for positions
                if (positionFilter === 'assigned') {
                    selectQuery += `, positions!positions_lot_id_fkey!inner(id, code, zone_positions!left(zone_id))`
                } else {
                    selectQuery += `, positions!positions_lot_id_fkey(id, code, zone_positions!left(zone_id))`
                }

                query = supabase
                    .from('lots')
                    .select(selectQuery, { count: 'exact' })
                if (currentSystem?.code) {
                    query = query.eq('system_code', currentSystem.code)
                }
                query = query.neq('status', 'hidden').neq('status', 'exported')

                if (lockFilter === 'locked') {
                    query = query.eq('is_locked', true)
                } else if (lockFilter === 'unlocked') {
                    query = query.or('is_locked.eq.false,is_locked.is.null')
                }

                // Không áp zoneLotIds trực tiếp vào query ở đây để tránh chồng 2 danh sách UUID
                // lên URL GET (>8KB gây lỗi HTTP 414 / TypeError: Failed to fetch) khi kết hợp searchTerm.
                // zoneLotIds sẽ được giao (intersect) với kết quả tìm kiếm và chia chunk an toàn ở bước thực thi cuối.
            }

            if (sttFilter === 'has_stt') {
                query = query.not('daily_seq', 'is', null)
            } else if (sttFilter === 'no_stt') {
                query = query.is('daily_seq', null)
            }

            if (branchFilter !== BRANCH_FILTER_ALL) {
                if (branchFilter === BRANCH_FILTER_NONE) {
                    query = query.is('warehouse_name', null)
                } else {
                    query = query.eq('warehouse_name', branchFilter)
                }
            }

            // Implementation Strategy for filters:
            // Since complex filtering (OR across tables, Existence checks) is hard in one go,
            // we use RPC for unassigned, and matching IDs for search term.

            let matchingIds: string[] | null = null

            // 1. Search Term Logic (Deep Search)
            if (searchTerm) {
                // Escape special LIKE characters (% and _) to prevent SQL parsing issues
                const escapeLike = (s: string) => s.replace(/[%_]/g, '\\$&');
                const normalizedTerm = normalizeSearchString(searchTerm);
                const unaccentedTerm = normalizeSearchString(searchTerm, true);
                const escapedTerm = escapeLike(normalizedTerm);
                const term = `%${escapedTerm}%`;

                // Helper to match accent-insensitive locally
                const localMatch = (value: string | null | undefined) => {
                    const v = normalizeSearchString(String(value || ''));
                    const vu = normalizeSearchString(String(value || ''), true);
                    return (
                        v === normalizedTerm ||
                        vu === unaccentedTerm ||
                        v.startsWith(normalizedTerm) ||
                        vu.startsWith(unaccentedTerm) ||
                        v.includes(normalizedTerm) ||
                        vu.includes(unaccentedTerm)
                    );
                };

                // Check UUID
                const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(searchTerm);

                // 🟢 ADVANCED SEARCH: Production Code : STT
                if (searchTerm.includes(':')) {
                    const parts = searchTerm.split(':').map(p => p.trim());
                    if (parts.length === 2 && parts[0] && parts[1]) {
                        const lsxTerm = parts[0];
                        const sttTerm = encodeSTT(parts[1]);

                        if (sttTerm !== null) {
                            // 1. Find production IDs
                            let matchedProdsQuery = (supabase.from('productions') as any)
                                .select('id')
                                .or(`code.ilike.%${lsxTerm}%,name.ilike.%${lsxTerm}%`);
                            if (currentSystem.company_id) {
                                matchedProdsQuery = matchedProdsQuery.eq('company_id', currentSystem.company_id);
                            }
                            const { data: matchedProds } = await matchedProdsQuery;
                            
                            const prodIds = matchedProds?.map((p: any) => p.id) || [];
                            
                            if (prodIds.length > 0) {
                                // 2. Find lots with these prods AND stt
                                let subQuery = (supabase.from('lots') as any)
                                    .select('id')
                                    .in('production_id', prodIds)
                                    .eq('daily_seq', sttTerm)
                                    .eq('system_code', currentSystem.code)
                                    .neq('status', 'hidden')
                                    .neq('status', 'exported');
                                
                                // Apply date filter to advanced search too
                                subQuery = applyDateFilterToSubQuery(subQuery);

                                const { data: foundLots } = await subQuery;
                                
                                if (foundLots && foundLots.length > 0) {
                                    let lsxMatchIds: string[] = foundLots.map((l: any) => l.id);
                                    if (zoneLotIds !== null) {
                                        const zoneSet = new Set(zoneLotIds);
                                        lsxMatchIds = lsxMatchIds.filter(id => zoneSet.has(id));
                                    }
                                    if (lsxMatchIds.length === 0) {
                                        if (reqSeq === fetchLotsSeqRef.current) {
                                            setLots([]);
                                            setTotalLots(0);
                                            setLoading(false);
                                        }
                                        return;
                                    }
                                    query = query.in('id', lsxMatchIds.slice(0, 100));
                                    
                                    // Apply date filter again to the main query for absolute safety
                                    query = applyDateFilterToSubQuery(query);

                                    const { data, error, count } = await query
                                        .range(page * pageSize, (page + 1) * pageSize - 1);
                                    
                                    if (reqSeq !== fetchLotsSeqRef.current) return;
                                    if (error) {
                                        console.error('Error fetching lots (LSX:STT):', JSON.stringify(error, null, 2));
                                        showToast('Lỗi tải dữ liệu: ' + error.message, 'error');
                                    } else if (data) {
                                        setLots(data as unknown as Lot[]);
                                        setTotalLots(count || 0);
                                    }
                                    setLoading(false);
                                    return;
                                }
                            }
                        }
                    }
                }

                // Prefer local filtering on preloaded products to support accent-insensitive search
                let prodIds: string[] = [];
                if (products && products.length > 0) {
                    prodIds = products
                        .filter(p =>
                            localMatch(p.name) ||
                            localMatch((p as any).sku) ||
                            localMatch((p as any).internal_code) ||
                            localMatch((p as any).internal_name) ||
                            localMatch((p as any).aliases) ||
                            (isUUID && p.id === searchTerm)
                        )
                        .map(p => p.id);
                } else {
                    let orConditionsProd = [`name.ilike.${term}`, `sku.ilike.${term}`, `internal_code.ilike.${term}`, `internal_name.ilike.${term}`, `aliases.ilike.${term}`];
                    if (isUUID) orConditionsProd.push(`id.eq.${searchTerm}`);
                    const { data: prods } = await (supabase.from('products') as any).select('id').or(orConditionsProd.join(',')).eq('system_type', currentSystem.code);
                    prodIds = prods?.map((p: any) => p.id) || [];
                }

                // Helper tìm lot_id từ box_labels (hỗ trợ cả Dòng 1 & Dòng 2 dấu mực đóng + phân trang > 1.000 dòng)
                const fetchBoxLabelLotIdsByTerm = async (rawTerm: string): Promise<string[]> => {
                    const safeOrTerm = rawTerm.replace(/[(),]/g, ' ').replace(/\s+/g, ' ').trim();
                    if (!safeOrTerm || safeOrTerm === '%%') return [];
                    const rows = await fetchAllPaginated(
                        'box_labels',
                        (q) => {
                            let bq = q
                                .or(`semi_finished_lot_code.ilike.${safeOrTerm},finished_lot_code.ilike.${safeOrTerm},code.ilike.${safeOrTerm},metadata->>stamp_line1.ilike.${safeOrTerm},metadata->>stamp_line2.ilike.${safeOrTerm}`)
                                .not('lot_id', 'is', null)
                                .eq('lots.system_code', currentSystem.code)
                                .neq('lots.status', 'hidden')
                                .neq('lots.status', 'exported')
                                .order('id', { ascending: true });
                            return applyDateFilterToSubQuery(bq, 'lots');
                        },
                        'id, lot_id, lots!inner(id, system_code, status)'
                    );
                    return Array.from(new Set((rows || []).map((b: any) => b.lot_id).filter(Boolean))) as string[];
                };

                // Advanced parser for server-side
                const orQueries = searchTerm.split(';').map((q: any) => q.trim()).filter(Boolean);

                for (const orQuery of orQueries) {
                    const andParts = orQuery.split('&').map((q: any) => q.trim()).filter(Boolean);
                    if (andParts.length === 0) continue;

                    let groupLotIds: string[] | null = null;

                    for (const rawPart of andParts) {
                        let isExact = false;
                        let part = rawPart;
                        if ((part.startsWith('"') && part.endsWith('"')) || (part.startsWith("'") && part.endsWith("'"))) {
                            isExact = true;
                            part = part.substring(1, part.length - 1).trim();
                        } else if (part.startsWith('=')) {
                            isExact = true;
                            part = part.substring(1).trim();
                        }

                        const partNormalized = normalizeSearchString(part);
                        // If exact match, we do not use % wrapping
                        const partTerm = isExact ? part : `%${part}%`;
                        const partUnaccented = isExact ? normalizeSearchString(part, true) : `%${normalizeSearchString(part, true)}%`;
                        
                        let currentMatchIds: string[] = [];

                        if (searchMode === 'all') {
                            // Fetch all IDs for this part with smart local matching (accents, aliases, special characters)
                            const pIds = await getMatchingProductIds(part, 'all', isExact);
                            
                            let tagLotsQuery = (supabase.from('lot_tags') as any)
                                .select('lot_id, lots!inner(id, system_code, status)')
                                .ilike('tag', `%${partNormalized}%`)
                                .eq('lots.system_code', currentSystem.code)
                                .neq('lots.status', 'hidden')
                                .neq('lots.status', 'exported');
                            tagLotsQuery = applyDateFilterToSubQuery(tagLotsQuery, 'lots');
                            const { data: tagLots } = await tagLotsQuery;
                            const tagLotIds = (tagLots || []).map((t: any) => t.lot_id).filter(Boolean);

                            let itemLotIds: string[] = [];
                            if (pIds.length > 0) {
                                let itemQuery = (supabase.from('lot_items') as any)
                                    .select('lot_id, lots!inner(id, system_code, status)')
                                    .in('product_id', pIds)
                                    .eq('lots.system_code', currentSystem.code)
                                    .neq('lots.status', 'hidden')
                                    .neq('lots.status', 'exported');
                                itemQuery = applyDateFilterToSubQuery(itemQuery, 'lots');
                                const { data: items } = await itemQuery;
                                if (items) itemLotIds.push(...items.map((i: any) => i.lot_id));

                                let directQuery = (supabase.from('lots') as any)
                                    .select('id')
                                    .in('product_id', pIds)
                                    .eq('system_code', currentSystem.code)
                                    .neq('status', 'hidden')
                                    .neq('status', 'exported');
                                directQuery = applyDateFilterToSubQuery(directQuery);
                                const { data: direct } = await directQuery;
                                if (direct) itemLotIds.push(...direct.map((l: any) => l.id));

                                let prodQuery = (supabase.from('lots') as any)
                                    .select('id, productions!inner(id, product_id)')
                                    .in('productions.product_id', pIds)
                                    .eq('system_code', currentSystem.code)
                                    .neq('status', 'hidden')
                                    .neq('status', 'exported');
                                prodQuery = applyDateFilterToSubQuery(prodQuery);
                                const { data: prodLots } = await prodQuery;
                                if (prodLots) itemLotIds.push(...prodLots.map((l: any) => l.id));
                            }
                            
                            let posQuery = (supabase.from('positions') as any)
                                .select('lot_id, lots!inner(id, system_code, status)')
                                .ilike('code', partTerm)
                                .not('lot_id', 'is', null)
                                .eq('lots.system_code', currentSystem.code)
                                .neq('lots.status', 'hidden')
                                .neq('lots.status', 'exported');
                            posQuery = applyDateFilterToSubQuery(posQuery, 'lots');
                            const { data: posLots } = await posQuery;
                            const posIds = (posLots?.map((p: any) => p.lot_id).filter(Boolean) || []) as string[];

                            // Production Orders search in 'all' mode
                            let prodMatchedQuery = (supabase.from('productions') as any).select('id').or(`code.ilike.${partTerm},name.ilike.${partTerm}`);
                            if (currentSystem.company_id) {
                                prodMatchedQuery = prodMatchedQuery.eq('company_id', currentSystem.company_id);
                            }
                            const { data: prodMatched } = await prodMatchedQuery;
                            const prodIdsInAll = prodMatched?.map((p: any) => p.id) || [];
                            
                            let prodLotsBridgeQuery = (supabase.from('production_lots') as any)
                                .select('id, production_id, product_id')
                                .ilike('lot_code', partTerm);
                            if (currentSystem.company_id) {
                                prodLotsBridgeQuery = prodLotsBridgeQuery.eq('company_id', currentSystem.company_id);
                            }
                            const { data: prodLotsBridge } = await prodLotsBridgeQuery;
                            
                            let prodLotIds: string[] = [];

                            // 1. Direct match by Production Order ID
                            if (prodIdsInAll.length > 0) {
                                let linkedQuery = (supabase.from('lots') as any)
                                    .select('id')
                                    .in('production_id', prodIdsInAll)
                                    .eq('system_code', currentSystem.code)
                                    .neq('status', 'hidden')
                                    .neq('status', 'exported');
                                linkedQuery = applyDateFilterToSubQuery(linkedQuery);
                                const { data: linkedLots } = await linkedQuery;
                                if (linkedLots) prodLotIds.push(...linkedLots.map((l: any) => l.id));
                            }

                            // 2. Bridge match: production_lots -> lots via production_lot_id (chính xác)
                            if (prodLotsBridge && prodLotsBridge.length > 0) {
                                const bridgePLIds = prodLotsBridge.map((b: any) => b.id).filter(Boolean);
                                if (bridgePLIds.length > 0) {
                                    // Ưu tiên: match trực tiếp qua FK production_lot_id
                                    let directMatchQuery = (supabase.from('lots') as any)
                                        .select('id')
                                        .in('production_lot_id', bridgePLIds)
                                        .eq('system_code', currentSystem.code)
                                        .neq('status', 'hidden')
                                        .neq('status', 'exported');
                                    directMatchQuery = applyDateFilterToSubQuery(directMatchQuery);
                                    const { data: directMatch } = await directMatchQuery;
                                    if (directMatch) prodLotIds.push(...directMatch.map((l: any) => l.id));
                                }
                                // Fallback cho dữ liệu legacy (chưa có production_lot_id)
                                for (const bridge of prodLotsBridge) {
                                    if (!bridge.production_id || !bridge.product_id) continue;
                                    let lotsByProdQuery = (supabase.from('lots') as any)
                                        .select('id')
                                        .eq('production_id', bridge.production_id)
                                        .is('production_lot_id', null)
                                        .eq('system_code', currentSystem.code)
                                        .neq('status', 'hidden')
                                        .neq('status', 'exported');
                                    lotsByProdQuery = applyDateFilterToSubQuery(lotsByProdQuery);
                                    const { data: lotsByProd } = await lotsByProdQuery;
                                    if (lotsByProd && lotsByProd.length > 0) {
                                        const candidateIds = lotsByProd.map((l: any) => l.id);
                                        const { data: matchingItems } = await (supabase.from('lot_items') as any).select('lot_id').in('lot_id', candidateIds).eq('product_id', bridge.product_id);
                                        if (matchingItems) prodLotIds.push(...matchingItems.map((mi: any) => mi.lot_id));
                                    }
                                }
                            }

                            let directLotsQuery = (supabase.from('lots') as any)
                                .select('id')
                                .or(`code.ilike.${partTerm},notes.ilike.${partTerm},production_code.ilike.${partTerm}`)
                                .eq('system_code', currentSystem.code)
                                .neq('status', 'hidden')
                                .neq('status', 'exported');
                            directLotsQuery = applyDateFilterToSubQuery(directLotsQuery);
                            const { data: lotsDirect } = await directLotsQuery;
                            const directIds = lotsDirect?.map((l: any) => l.id) || [];

                            // STT search in 'all' mode
                            let sttIds: string[] = [];
                            const sttNum = encodeSTT(part);
                            if (sttNum !== null) {
                                let sttLotsQuery = (supabase.from('lots') as any)
                                    .select('id')
                                    .eq('daily_seq', sttNum)
                                    .eq('system_code', currentSystem.code)
                                    .neq('status', 'hidden')
                                    .neq('status', 'exported');
                                sttLotsQuery = applyDateFilterToSubQuery(sttLotsQuery);
                                const { data: sttLots } = await sttLotsQuery;
                                if (sttLots) sttIds = sttLots.map((l: any) => l.id);
                            }

                            // Tìm kiếm tem thùng & dấu mực đóng (box_labels) trong chế độ 'all' (Dòng 1, Dòng 2, mã lô TP/BTP, mã tem)
                            const boxLotIds = await fetchBoxLabelLotIdsByTerm(partTerm);

                            // Tìm kiếm theo số lượng thùng trong chế độ 'all' (chỉ chạy với số nguyên ngắn 1-5 chữ số, tránh quét thừa với mã con dấu 12-16 số)
                            let boxCountIds: string[] = [];
                            if (/^\d{1,5}$/.test(part.trim())) {
                                const boxCountNum = parseInt(part.trim(), 10);
                                let labelQuery = (supabase.from('box_labels') as any)
                                    .select('lot_id, lots!inner(id, system_code, status)')
                                    .not('lot_id', 'is', null)
                                    .eq('lots.system_code', currentSystem.code)
                                    .neq('lots.status', 'hidden')
                                    .neq('lots.status', 'exported');
                                labelQuery = applyDateFilterToSubQuery(labelQuery, 'lots');
                                const { data: boxLabels } = await labelQuery;

                                const counts: Record<string, number> = {};
                                boxLabels?.forEach((b: any) => {
                                    if (b.lot_id) {
                                        counts[b.lot_id] = (counts[b.lot_id] || 0) + 1;
                                    }
                                });
                                boxCountIds = Object.keys(counts).filter(lotId => counts[lotId] === boxCountNum);
                            }

                            currentMatchIds = Array.from(new Set([...itemLotIds, ...tagLotIds, ...posIds, ...directIds, ...prodLotIds, ...sttIds, ...boxLotIds, ...boxCountIds]));
                        }
                        else if (searchMode === 'stt') {
                            let matchIds: string[] = [];
                            const sttNum = encodeSTT(part);
                            if (sttNum !== null) {
                                let sttLotsQuery = (supabase.from('lots') as any)
                                    .select('id')
                                    .eq('daily_seq', sttNum)
                                    .eq('system_code', currentSystem.code)
                                    .neq('status', 'hidden')
                                    .neq('status', 'exported');
                                sttLotsQuery = applyDateFilterToSubQuery(sttLotsQuery);
                                const { data: sttLots } = await sttLotsQuery;
                                if (sttLots) matchIds.push(...sttLots.map((l: any) => l.id));
                            }

                            // Tìm kiếm theo STT tem thùng (đuôi mã tem dạng -012 hoặc -12) trong chế độ 'stt'
                            let boxLotsQuery = (supabase.from('box_labels') as any)
                                .select('lot_id, lots!inner(id, system_code, status)')
                                .or(`code.ilike.%-${part},code.ilike.%-${sttNum}`)
                                .not('lot_id', 'is', null)
                                .eq('lots.system_code', currentSystem.code)
                                .neq('lots.status', 'hidden')
                                .neq('lots.status', 'exported');
                            boxLotsQuery = applyDateFilterToSubQuery(boxLotsQuery, 'lots');
                            const { data: boxLots } = await boxLotsQuery;
                            if (boxLots) {
                                matchIds.push(...boxLots.map((b: any) => b.lot_id).filter(Boolean));
                            }

                            currentMatchIds = Array.from(new Set(matchIds));
                        }
                        else if (searchMode === 'production') {
                            let prodMatchedQuery = (supabase.from('productions') as any).select('id').or(`code.ilike.${partTerm},name.ilike.${partTerm}`);
                            if (currentSystem.company_id) {
                                prodMatchedQuery = prodMatchedQuery.eq('company_id', currentSystem.company_id);
                            }
                            const { data: prodMatched } = await prodMatchedQuery;
                            const prodIds = prodMatched?.map((p: any) => p.id) || [];
                            
                            // 🟢 Search in production_lots (Bridge Search)
                            let prodLotsBridgeQuery = (supabase.from('production_lots') as any)
                                .select('id, production_id, product_id')
                                .ilike('lot_code', partTerm);
                            if (currentSystem.company_id) {
                                prodLotsBridgeQuery = prodLotsBridgeQuery.eq('company_id', currentSystem.company_id);
                            }
                            const { data: prodLotsBridge } = await prodLotsBridgeQuery;

                            // Match by parent production ID
                            if (prodIds.length > 0) {
                                let linkedQuery = (supabase.from('lots') as any)
                                    .select('id')
                                    .in('production_id', prodIds)
                                    .eq('system_code', currentSystem.code)
                                    .neq('status', 'hidden')
                                    .neq('status', 'exported');
                                linkedQuery = applyDateFilterToSubQuery(linkedQuery);
                                const { data: linkedLots } = await linkedQuery;
                                if (linkedLots) currentMatchIds.push(...linkedLots.map((l: any) => l.id));
                            }

                            // Match by bridge: production_lots -> lots via production_lot_id (chính xác)
                            if (prodLotsBridge && prodLotsBridge.length > 0) {
                                const bridgePLIds = prodLotsBridge.map((b: any) => b.id).filter(Boolean);
                                if (bridgePLIds.length > 0) {
                                    // Ưu tiên: match trực tiếp qua FK production_lot_id
                                    let directMatchQuery = (supabase.from('lots') as any)
                                        .select('id')
                                        .in('production_lot_id', bridgePLIds)
                                        .eq('system_code', currentSystem.code)
                                        .neq('status', 'hidden')
                                        .neq('status', 'exported');
                                    directMatchQuery = applyDateFilterToSubQuery(directMatchQuery);
                                    const { data: directMatch } = await directMatchQuery;
                                    if (directMatch) currentMatchIds.push(...directMatch.map((l: any) => l.id));
                                }
                                // Fallback cho dữ liệu legacy (chưa có production_lot_id)
                                for (const bridge of prodLotsBridge) {
                                    if (!bridge.production_id || !bridge.product_id) continue;
                                    let lotsByProdQuery = (supabase.from('lots') as any)
                                        .select('id')
                                        .eq('production_id', bridge.production_id)
                                        .is('production_lot_id', null)
                                        .eq('system_code', currentSystem.code)
                                        .neq('status', 'hidden')
                                        .neq('status', 'exported');
                                    lotsByProdQuery = applyDateFilterToSubQuery(lotsByProdQuery);
                                    const { data: lotsByProd } = await lotsByProdQuery;
                                    if (lotsByProd && lotsByProd.length > 0) {
                                        const candidateIds = lotsByProd.map((l: any) => l.id);
                                        const { data: matchingItems } = await (supabase.from('lot_items') as any).select('lot_id').in('lot_id', candidateIds).eq('product_id', bridge.product_id);
                                        if (matchingItems) currentMatchIds.push(...matchingItems.map((mi: any) => mi.lot_id));
                                    }
                                }
                            }
                            
                            // Include direct lot production_code matches
                            let lotsProdCodeQuery = (supabase.from('lots') as any)
                                .select('id')
                                .ilike('production_code', partTerm)
                                .eq('system_code', currentSystem.code)
                                .neq('status', 'hidden')
                                .neq('status', 'exported');
                            lotsProdCodeQuery = applyDateFilterToSubQuery(lotsProdCodeQuery);
                            const { data: lotsProdCode } = await lotsProdCodeQuery;
                            if (lotsProdCode) currentMatchIds.push(...lotsProdCode.map((l: any) => l.id));

                            // Include products to support "Production & Product" combination queries
                            const pIdsProd = await getMatchingProductIds(part, 'all', isExact);
                            if (pIdsProd.length > 0) {
                                let itemQuery = (supabase.from('lot_items') as any)
                                    .select('lot_id, lots!inner(id, system_code, status)')
                                    .in('product_id', pIdsProd)
                                    .eq('lots.system_code', currentSystem.code)
                                    .neq('lots.status', 'hidden')
                                    .neq('lots.status', 'exported');
                                itemQuery = applyDateFilterToSubQuery(itemQuery, 'lots');
                                const { data: items } = await itemQuery;
                                if (items) currentMatchIds.push(...items.map((i: any) => i.lot_id));

                                let directProductQuery = (supabase.from('lots') as any)
                                    .select('id')
                                    .in('product_id', pIdsProd)
                                    .eq('system_code', currentSystem.code)
                                    .neq('status', 'hidden')
                                    .neq('status', 'exported');
                                directProductQuery = applyDateFilterToSubQuery(directProductQuery);
                                const { data: directProductLots } = await directProductQuery;
                                if (directProductLots) currentMatchIds.push(...directProductLots.map((l: any) => l.id));
                            }
                        }
                        else if (searchMode === 'name') {
                            const pIds = await getMatchingProductIds(part, 'name', isExact);
                            if (pIds.length > 0) {
                                let itemQuery = (supabase.from('lot_items') as any)
                                    .select('lot_id, lots!inner(id, system_code, status)')
                                    .in('product_id', pIds)
                                    .eq('lots.system_code', currentSystem.code)
                                    .neq('lots.status', 'hidden')
                                    .neq('lots.status', 'exported');
                                itemQuery = applyDateFilterToSubQuery(itemQuery, 'lots');
                                const { data: items } = await itemQuery;
                                if (items) currentMatchIds.push(...items.map((i: any) => i.lot_id));

                                let directQuery = (supabase.from('lots') as any)
                                    .select('id')
                                    .in('product_id', pIds)
                                    .eq('system_code', currentSystem.code)
                                    .neq('status', 'hidden')
                                    .neq('status', 'exported');
                                directQuery = applyDateFilterToSubQuery(directQuery);
                                const { data: direct } = await directQuery;
                                if (direct) currentMatchIds.push(...direct.map((l: any) => l.id));

                                let prodQuery = (supabase.from('lots') as any)
                                    .select('id, productions!inner(id, product_id)')
                                    .in('productions.product_id', pIds)
                                    .eq('system_code', currentSystem.code)
                                    .neq('status', 'hidden')
                                    .neq('status', 'exported');
                                prodQuery = applyDateFilterToSubQuery(prodQuery);
                                const { data: prodLots } = await prodQuery;
                                if (prodLots) currentMatchIds.push(...prodLots.map((l: any) => l.id));
                            }
                            currentMatchIds = Array.from(new Set(currentMatchIds)).filter(Boolean) as string[];
                        }
                        else if (searchMode === 'code') {
                            const pIds = await getMatchingProductIds(part, 'code', isExact);
                            
                            let directQuery = (supabase.from('lots') as any)
                                .select('id')
                                .ilike('code', partTerm)
                                .eq('system_code', currentSystem.code)
                                .neq('status', 'hidden')
                                .neq('status', 'exported');
                            directQuery = applyDateFilterToSubQuery(directQuery);
                            const { data: lotsDirect } = await directQuery;
                            const directIds = lotsDirect?.map((l: any) => l.id) || [];
                            
                            let itemLotIds: string[] = [];
                            if (pIds.length > 0) {
                                let itemQuery = (supabase.from('lot_items') as any)
                                    .select('lot_id, lots!inner(id, system_code, status)')
                                    .in('product_id', pIds)
                                    .eq('lots.system_code', currentSystem.code)
                                    .neq('lots.status', 'hidden')
                                    .neq('lots.status', 'exported');
                                itemQuery = applyDateFilterToSubQuery(itemQuery, 'lots');
                                const { data: items } = await itemQuery;
                                if (items) itemLotIds.push(...items.map((i: any) => i.lot_id));
                            }

                            // Tìm kiếm theo mã lô thành phẩm, bán thành phẩm, mã tem thùng và dấu mực đóng trong chế độ 'code'
                            const boxLotIds = await fetchBoxLabelLotIdsByTerm(partTerm);

                            currentMatchIds = Array.from(new Set([...itemLotIds, ...directIds, ...boxLotIds]));
                        }
                        else if (searchMode === 'stamp') {
                            // Tìm chuyên biệt theo Lô & Dấu mực đóng (Dòng 1, Dòng 2, mã lô TP/BTP, mã tem thùng, mã lot pallet/sản xuất)
                            const safeOrTerm = partTerm.replace(/[(),]/g, ' ').replace(/\s+/g, ' ').trim();
                            const [boxLotIds, directLotRes] = await Promise.all([
                                fetchBoxLabelLotIdsByTerm(partTerm),
                                (async () => {
                                    if (!safeOrTerm || safeOrTerm === '%%') return [] as string[];
                                    let directLotQuery = (supabase.from('lots') as any)
                                        .select('id')
                                        .or(`code.ilike.${safeOrTerm},production_code.ilike.${safeOrTerm}`)
                                        .eq('system_code', currentSystem.code)
                                        .neq('status', 'hidden')
                                        .neq('status', 'exported');
                                    directLotQuery = applyDateFilterToSubQuery(directLotQuery);
                                    const { data: directLots } = await directLotQuery;
                                    return (directLots || []).map((l: any) => l.id).filter(Boolean) as string[];
                                })()
                            ]);

                            currentMatchIds = Array.from(new Set([...boxLotIds, ...directLotRes]));
                        }
                        else if (searchMode === 'tag') {
                            const tagLots = await fetchAllPaginated(
                                'lot_tags',
                                q => {
                                    let tagQuery = q
                                        .ilike('tag', `%${partNormalized}%`)
                                        .eq('lots.system_code', currentSystem.code)
                                        .neq('lots.status', 'hidden')
                                        .neq('lots.status', 'exported')
                                        .order('lot_id', { ascending: true })
                                        .order('tag', { ascending: true });
                                    return applyDateFilterToSubQuery(tagQuery, 'lots');
                                },
                                'lot_id, lots!inner(id, system_code, status)'
                            );
                            currentMatchIds = Array.from(new Set((tagLots || []).map((t: any) => t.lot_id).filter(Boolean))) as string[];
                        }
                        else if (searchMode === 'position') {
                            let posQuery = (supabase.from('positions') as any)
                                .select('lot_id, lots!inner(id, system_code, status)')
                                .ilike('code', partTerm)
                                .not('lot_id', 'is', null)
                                .eq('lots.system_code', currentSystem.code)
                                .neq('lots.status', 'hidden')
                                .neq('lots.status', 'exported');
                            posQuery = applyDateFilterToSubQuery(posQuery, 'lots');
                            const { data: posLots } = await posQuery;
                            currentMatchIds = (posLots?.map((p: any) => p.lot_id).filter(Boolean) || []) as string[];
                        }
                        else if (searchMode === 'category') {
                             const { data: matchedCats } = await (supabase.from('categories') as any).select('id').or(`name.ilike.${partTerm},name.ilike.${partUnaccented}`).eq('system_type', currentSystem.code);
                             const catIds = matchedCats?.map((c: any) => c.id) || [];
                             if (catIds.length > 0) {
                                 const { data: lineCategoryItems } = await (supabase.from('lot_items') as any)
                                     .select('lot_id, lots!inner(id, system_code, status)')
                                     .in('category_id', catIds)
                                     .eq('lots.system_code', currentSystem.code)
                                     .neq('lots.status', 'hidden')
                                     .neq('lots.status', 'exported');
                                 if (lineCategoryItems) currentMatchIds.push(...lineCategoryItems.map((i: any) => i.lot_id));

                                 const { data: rels } = await (supabase.from('product_category_rel') as any).select('product_id').in('category_id', catIds);
                                 const pIds = rels?.map((r: any) => r.product_id) || [];
                                 if (pIds.length > 0) {
                                     let itemQuery = (supabase.from('lot_items') as any)
                                         .select('lot_id, lots!inner(id, system_code, status)')
                                         .in('product_id', pIds)
                                         .eq('lots.system_code', currentSystem.code)
                                         .neq('lots.status', 'hidden')
                                         .neq('lots.status', 'exported');
                                     itemQuery = applyDateFilterToSubQuery(itemQuery, 'lots');
                                     const { data: items } = await itemQuery;
                                     if (items) currentMatchIds.push(...items.map((i: any) => i.lot_id));

                                     let directQuery = (supabase.from('lots') as any)
                                         .select('id')
                                         .in('product_id', pIds)
                                         .eq('system_code', currentSystem.code)
                                         .neq('status', 'hidden')
                                         .neq('status', 'exported');
                                     directQuery = applyDateFilterToSubQuery(directQuery);
                                     const { data: directLots } = await directQuery;
                                     if (directLots) currentMatchIds.push(...directLots.map((l: any) => l.id));
                                 }
                             }
                        }
                        else if (searchMode === 'box_count') {
                            let matchIds: string[] = [];
                            const boxCountNum = parseInt(part, 10);
                            if (!isNaN(boxCountNum)) {
                                let labelQuery = (supabase.from('box_labels') as any)
                                    .select('lot_id, lots!inner(id, system_code, status)')
                                    .not('lot_id', 'is', null)
                                    .eq('lots.system_code', currentSystem.code)
                                    .neq('lots.status', 'hidden')
                                    .neq('lots.status', 'exported');
                                labelQuery = applyDateFilterToSubQuery(labelQuery, 'lots');
                                const { data: boxLabels } = await labelQuery;

                                const counts: Record<string, number> = {};
                                boxLabels?.forEach((b: any) => {
                                    if (b.lot_id) {
                                        counts[b.lot_id] = (counts[b.lot_id] || 0) + 1;
                                    }
                                });
                                matchIds = Object.keys(counts).filter(lotId => counts[lotId] === boxCountNum);
                            }
                            currentMatchIds = matchIds;
                        }

                        // Intersect IDs for AND
                        if (groupLotIds === null) groupLotIds = currentMatchIds;
                        else groupLotIds = groupLotIds.filter(id => currentMatchIds.includes(id));
                        
                        if (groupLotIds.length === 0) break; // Optimization
                    }

                    if (positionFilter === 'unassigned' && groupLotIds && groupLotIds.length > 0) {
                        const assignedIdsSet = new Set<string>();
                        const POS_CHUNK = 100;
                        for (let i = 0; i < groupLotIds.length; i += POS_CHUNK) {
                            const slice = groupLotIds.slice(i, i + POS_CHUNK);
                            const { data: assigned } = await supabase
                                .from('positions')
                                .select('lot_id')
                                .in('lot_id', slice)
                                .not('lot_id', 'is', null);
                            (assigned || []).forEach((p: any) => {
                                if (p.lot_id) assignedIdsSet.add(p.lot_id);
                            });
                        }
                        groupLotIds = groupLotIds.filter(id => !assignedIdsSet.has(id));
                    }

                    if (groupLotIds && groupLotIds.length > 0) {
                        if (matchingIds === null) matchingIds = [];
                        matchingIds.push(...groupLotIds);
                    }
                }

                // Hợp tất cả ID từ các nhánh OR và loại trùng
                matchingIds = Array.from(new Set(matchingIds || []));
            }

            // Giao (intersect) tập ID từ bộ lọc khu vực (zoneLotIds) và kết quả tìm kiếm (matchingIds)
            // thành MỘT tập duy nhất để không bao giờ vượt giới hạn URL ~8KB và không bỏ sót kết quả.
            let constrainedLotIds: string[] | null = null;
            if (zoneLotIds !== null && matchingIds !== null) {
                const zoneSet = new Set(zoneLotIds);
                constrainedLotIds = matchingIds.filter(id => zoneSet.has(id));
            } else if (matchingIds !== null) {
                constrainedLotIds = matchingIds;
            } else if (zoneLotIds !== null) {
                constrainedLotIds = zoneLotIds;
            }

            // 2. Date Range
            query = applyDateFilterToSubQuery(query);

            // Pagination
            const from = page * pageSize
            const to = from + pageSize - 1

            let data: any[] | null = null
            let error: any = null
            let count: number | null = 0

            const SAFE_ID_CHUNK = 100

            if (constrainedLotIds !== null && constrainedLotIds.length === 0) {
                data = []
                count = 0
            } else if (constrainedLotIds !== null && constrainedLotIds.length > SAFE_ID_CHUNK) {
                // Có hơn 100 LOT khớp: lọc nhẹ theo chunk 100 ID rồi chỉ fetch chi tiết cho đúng trang hiện tại
                const lightSelect = positionFilter === 'assigned'
                    ? 'id, created_at, inbound_date, positions!positions_lot_id_fkey!inner(id)'
                    : 'id, created_at, inbound_date'

                const chunks: string[][] = []
                for (let i = 0; i < constrainedLotIds.length; i += SAFE_ID_CHUNK) {
                    chunks.push(constrainedLotIds.slice(i, i + SAFE_ID_CHUNK))
                }

                const metaMap = new Map<string, { id: string; created_at: string | null; inbound_date: string | null }>()
                const CONCURRENCY = 5
                for (let i = 0; i < chunks.length && !error; i += CONCURRENCY) {
                    const batch = chunks.slice(i, i + CONCURRENCY)
                    const results = await Promise.all(
                        batch.map(async (idChunk) => {
                            let lightQ: any = supabase
                                .from('lots')
                                .select(lightSelect)
                                .eq('system_code', currentSystem.code)
                                .neq('status', 'hidden')
                                .neq('status', 'exported')
                                .in('id', idChunk)

                            if (lockFilter === 'locked') {
                                lightQ = lightQ.eq('is_locked', true)
                            } else if (lockFilter === 'unlocked') {
                                lightQ = lightQ.or('is_locked.eq.false,is_locked.is.null')
                            }

                            if (sttFilter === 'has_stt') {
                                lightQ = lightQ.not('daily_seq', 'is', null)
                            } else if (sttFilter === 'no_stt') {
                                lightQ = lightQ.is('daily_seq', null)
                            }

                            if (branchFilter !== BRANCH_FILTER_ALL) {
                                if (branchFilter === BRANCH_FILTER_NONE) {
                                    lightQ = lightQ.is('warehouse_name', null)
                                } else {
                                    lightQ = lightQ.eq('warehouse_name', branchFilter)
                                }
                            }

                            lightQ = applyDateFilterToSubQuery(lightQ)
                            return lightQ
                        })
                    )

                    for (const res of results) {
                        if (res.error) {
                            error = res.error
                            break
                        }
                        for (const row of (res.data || [])) {
                            if (row?.id && !metaMap.has(row.id)) {
                                metaMap.set(row.id, {
                                    id: row.id,
                                    created_at: row.created_at ?? null,
                                    inbound_date: row.inbound_date ?? null,
                                })
                            }
                        }
                    }
                }

                if (!error) {
                    const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
                    const allMatched = Array.from(metaMap.values()).sort((a, b) => {
                        if (isFifoActive) {
                            if (a.inbound_date && b.inbound_date && a.inbound_date !== b.inbound_date) {
                                return cmpStr(a.inbound_date, b.inbound_date)
                            }
                            if (a.inbound_date && !b.inbound_date) return -1
                            if (!a.inbound_date && b.inbound_date) return 1
                            const cCmp = cmpStr(a.created_at || '', b.created_at || '')
                            if (cCmp !== 0) return cCmp
                            return cmpStr(a.id, b.id)
                        }
                        const cCmp = cmpStr(b.created_at || '', a.created_at || '')
                        if (cCmp !== 0) return cCmp
                        return cmpStr(a.id, b.id)
                    })

                    count = allMatched.length
                    const pageIds = allMatched.slice(from, to + 1).map(r => r.id)

                    if (pageIds.length === 0) {
                        data = []
                    } else {
                        const detailRes = await query.in('id', pageIds)
                        if (detailRes.error) {
                            error = detailRes.error
                        } else {
                            const orderIndex = new Map(pageIds.map((id, idx) => [id, idx]))
                            data = [...(detailRes.data || [])].sort(
                                (a: any, b: any) => (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0)
                            )
                        }
                    }
                }
            } else {
                if (constrainedLotIds !== null) {
                    query = query.in('id', constrainedLotIds)
                }

                // Ordering: FIFO-aware when toggle is active
                if (isFifoActive) {
                    // FIFO: oldest inbound_date first (nulls last), then created_at ascending
                    query = query
                        .order('inbound_date', { ascending: true, nullsFirst: false })
                        .order('created_at', { ascending: true })
                        .order('id', { ascending: true })
                } else {
                    query = query
                        .order('created_at', { ascending: false })
                        .order('id', { ascending: true })
                }

                const res = await query.range(from, to)
                data = res.data
                error = res.error
                count = res.count
            }

            if (reqSeq !== fetchLotsSeqRef.current) return

            if (error) {
                console.error('Error fetching lots:', JSON.stringify(error, null, 2))
                showToast('Lỗi tải dữ liệu: ' + error.message, 'error')
            } else if (data) {
                let sortedLots = data as unknown as Lot[];

                if (searchTerm && !isFifoActive) {
                    sortedLots = [...sortedLots].sort((a, b) => calculateSearchScore(b, searchTerm) - calculateSearchScore(a, searchTerm));
                }

                setLots(sortedLots)
                setTotalLots(count || 0)

                // Also fetch a separate count for unassigned if not currently filtered by unassigned
                if (positionFilter === 'unassigned') {
                    setUnassignedTotal(count || 0)
                } else {
                    // Quick count for unassigned only using robust join logic
                    const { count: unassignedCount } = await (supabase.from('lots') as any)
                        .select('id, positions!positions_lot_id_fkey(id)', { count: 'exact', head: true })
                        .eq('system_code', currentSystem.code)
                        .is('positions', null)
                        .neq('status', 'hidden')
                        .neq('status', 'exported');
                    if (reqSeq === fetchLotsSeqRef.current) setUnassignedTotal(unassignedCount || 0)
                }
            }
        } catch (err: any) {
            console.error('Error in fetchLots:', err)
        } finally {
            if (reqSeq === fetchLotsSeqRef.current) setLoading(false)
        }
    }

    async function fetchUnassignedLotsForBulkAssign(limit: number): Promise<Lot[]> {
        if (!currentSystem?.code) return [];

        try {
            let selectQuery = `
    *,
    packaging_date,
    warehouse_name,
    images,
    metadata,
    lot_items(
        id,
        quantity,
        product_id,
        products(name, unit, sku, cost_price, internal_code, internal_name, product_code: id, category_id),
        unit,
        category_id
    ),
    suppliers(name),
    qc_info(name),
    lot_tags(tag, lot_item_id),
    products(name, unit, sku, cost_price, internal_code, internal_name),
    positions!positions_lot_id_fkey(id, code, zone_positions(zone_id))
        `;

            let query = (supabase.rpc as any)('get_unassigned_lots', { p_system_code: currentSystem.code })
                .select(selectQuery)
                .or('is_locked.eq.false,is_locked.is.null');

            if (searchTerm) {
                // Escape special LIKE characters (% and _) to prevent SQL parsing issues
                const escapeLike = (s: string) => s.replace(/[%_]/g, '\\$&');
                const normalizedTerm = normalizeSearchString(searchTerm);
                const unaccentedTerm = normalizeSearchString(searchTerm, true);
                const escapedTerm = escapeLike(normalizedTerm);
                const term = `%${escapedTerm}%`;

                const localMatch = (value: string | null | undefined) => {
                    const v = normalizeSearchString(String(value || ''));
                    const vu = normalizeSearchString(String(value || ''), true);
                    return (
                        v === normalizedTerm ||
                        vu === unaccentedTerm ||
                        v.startsWith(normalizedTerm) ||
                        vu.startsWith(unaccentedTerm) ||
                        v.includes(normalizedTerm) ||
                        vu.includes(unaccentedTerm)
                    );
                };

                const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(searchTerm);

                let prodIds: string[] = await getMatchingProductIds(searchTerm, 'all', false);

                let suppIds: string[] = [];
                if (suppliers && suppliers.length > 0) {
                    suppIds = suppliers.filter(s => localMatch(s.name)).map(s => s.id);
                } else {
                    const { data: supps } = await (supabase.from('suppliers') as any).select('id').ilike('name', term).eq('system_code', currentSystem.code);
                    suppIds = supps?.map((s: any) => s.id) || [];
                }

                const tagLots = await fetchAllPaginated(
                    'lot_tags',
                    q => {
                        let filteredQuery = q.ilike('tag', `%${escapedTerm}%`)
                            .eq('lots.system_code', currentSystem.code)
                            .neq('lots.status', 'hidden')
                            .neq('lots.status', 'exported');
                        return applyDateFilterToSubQuery(filteredQuery, 'lots');
                    },
                    'lot_id, lots!inner(id, system_code, status)'
                );
                const tagLotIds = (tagLots || []).map((t: any) => t.lot_id).filter(Boolean);

                let qcIds: string[] = [];
                if (qcList && qcList.length > 0) {
                    qcIds = qcList.filter(q => localMatch(q.name)).map(q => q.id);
                } else {
                    const { data: qcs } = await (supabase.from('qc_info') as any).select('id').ilike('name', term).eq('system_code', currentSystem.code);
                    qcIds = qcs?.map((q: any) => q.id) || [];
                }

                let itemLotIds: string[] = [];
                if (prodIds.length > 0) {
                    const CHUNK = 500;
                    for (let i = 0; i < prodIds.length; i += CHUNK) {
                        const slice = prodIds.slice(i, i + CHUNK);
                        let itemQuery = (supabase.from('lot_items') as any)
                            .select('lot_id, lots!inner(id, system_code, status)')
                            .in('product_id', slice)
                            .eq('lots.system_code', currentSystem.code)
                            .neq('lots.status', 'hidden')
                            .neq('lots.status', 'exported');
                        itemQuery = applyDateFilterToSubQuery(itemQuery, 'lots');
                        const { data: items } = await itemQuery;
                        if (items) itemLotIds.push(...items.map((i: any) => i.lot_id));
                    }
                    
                    // Also search in lots.product_id directly (for lots created without lot_items)
                    let lotsWithProductQuery = (supabase.from('lots') as any)
                        .select('id')
                        .in('product_id', prodIds)
                        .eq('system_code', currentSystem.code)
                        .neq('status', 'hidden')
                        .neq('status', 'exported');
                    lotsWithProductQuery = applyDateFilterToSubQuery(lotsWithProductQuery);
                    const { data: lotsWithProductId } = await lotsWithProductQuery;
                    if (lotsWithProductId) {
                        itemLotIds.push(...lotsWithProductId.map((l: any) => l.id));
                    }
                }

                const combinedLotIds = Array.from(new Set([...itemLotIds, ...tagLotIds])).slice(0, 300);
                const safeSuppIds = suppIds.slice(0, 50);
                const safeQcIds = qcIds.slice(0, 50);

                let orConditions = [`code.ilike.${term}`, `notes.ilike.${term}`, `metadata->>extra_info.ilike.${term}`];
                if (combinedLotIds.length > 0) orConditions.push(`id.in.(${combinedLotIds.join(',')})`);
                if (safeSuppIds.length > 0) orConditions.push(`supplier_id.in.(${safeSuppIds.join(',')})`);
                if (safeQcIds.length > 0) orConditions.push(`qc_id.in.(${safeQcIds.join(',')})`);

                query = query.or(orConditions.join(','));
            }

            query = applyDateFilterToSubQuery(query);

            if (selectedZoneId) {
                const { data: allZones } = await (supabase.from('zones') as any).select('id, parent_id').eq('system_type', currentSystem.code);
                if (allZones) {
                    const descendantIds = new Set<string>([selectedZoneId]);
                    let changed = true;
                    while (changed) {
                        changed = false;
                        for (const zone of (allZones as any[])) {
                            if (zone.parent_id && descendantIds.has(zone.parent_id) && !descendantIds.has(zone.id)) {
                                descendantIds.add(zone.id);
                                changed = true;
                            }
                        }
                    }
                    const zoneIds = Array.from(descendantIds);
                    query = query.in('positions.zone_positions.zone_id', zoneIds);
                }
            }

            if (isFifoActive) {
                query = query.order('inbound_date', { ascending: true, nullsFirst: false }).order('created_at', { ascending: true }).order('id', { ascending: true });
            } else {
                query = query.order('created_at', { ascending: false }).order('id', { ascending: true });
            }

            const { data, error } = await query.range(0, limit - 1);

            if (error) {
                console.error('Error fetching unassigned lots for bulk assign:', error);
                throw error;
            }

            let resultLots = (data || []) as unknown as Lot[];

            if (searchTerm) {
                resultLots.sort((a, b) => calculateSearchScore(b, searchTerm) - calculateSearchScore(a, searchTerm));
            }

            return resultLots;
        } catch (err) {
            console.error('Error in fetchUnassignedLotsForBulkAssign:', err);
            throw err;
        }
    }

    async function fetchUntaggedLotsForBulkAssign(limit: number): Promise<Lot[]> {
        if (!currentSystem?.code) return [];

        try {
            let selectQuery = `
    *,
    packaging_date,
    warehouse_name,
    images,
    metadata,
    lot_items(
        id,
        quantity,
        product_id,
        products(name, unit, sku, cost_price, internal_code, internal_name, product_code: id, category_id),
        unit,
        category_id
    ),
    suppliers(name),
    qc_info(name),
    lot_tags(tag, lot_item_id),
    products(name, unit, sku, cost_price, internal_code, internal_name),
    positions!positions_lot_id_fkey(id, code, zone_positions(zone_id))
        `;

            let query = supabase
                .from('lots')
                .select(selectQuery)
                .eq('system_code', currentSystem.code)
                .neq('status', 'hidden')
                .or('is_locked.eq.false,is_locked.is.null');

            if (searchTerm) {
                // Escape special LIKE characters (% and _) to prevent SQL parsing issues
                const escapeLike = (s: string) => s.replace(/[%_]/g, '\\$&');
                const normalizedTerm = normalizeSearchString(searchTerm);
                const unaccentedTerm = normalizeSearchString(searchTerm, true);
                const escapedTerm = escapeLike(normalizedTerm);
                const term = `%${escapedTerm}%`;

                const localMatch = (value: string | null | undefined) => {
                    const v = normalizeSearchString(String(value || ''));
                    const vu = normalizeSearchString(String(value || ''), true);
                    return (
                        v === normalizedTerm ||
                        vu === unaccentedTerm ||
                        v.startsWith(normalizedTerm) ||
                        vu.startsWith(unaccentedTerm) ||
                        v.includes(normalizedTerm) ||
                        vu.includes(unaccentedTerm)
                    );
                };

                const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(searchTerm);

                let prodIds: string[] = await getMatchingProductIds(searchTerm, 'all', false);

                let suppIds: string[] = [];
                if (suppliers && suppliers.length > 0) {
                    suppIds = suppliers.filter(s => localMatch(s.name)).map(s => s.id);
                } else {
                    const { data: supps } = await (supabase.from('suppliers') as any).select('id').ilike('name', term).eq('system_code', currentSystem.code);
                    suppIds = supps?.map((s: any) => s.id) || [];
                }

                let qcIds: string[] = [];
                if (qcList && qcList.length > 0) {
                    qcIds = qcList.filter(q => localMatch(q.name)).map(q => q.id);
                } else {
                    const { data: qcs } = await (supabase.from('qc_info') as any).select('id').ilike('name', term).eq('system_code', currentSystem.code);
                    qcIds = qcs?.map((q: any) => q.id) || [];
                }

                let itemLotIds: string[] = [];
                if (prodIds.length > 0) {
                    const CHUNK = 500;
                    for (let i = 0; i < prodIds.length; i += CHUNK) {
                        const slice = prodIds.slice(i, i + CHUNK);
                        let itemQuery = (supabase.from('lot_items') as any)
                            .select('lot_id, lots!inner(id, system_code, status)')
                            .in('product_id', slice)
                            .eq('lots.system_code', currentSystem.code)
                            .neq('lots.status', 'hidden')
                            .neq('lots.status', 'exported');
                        itemQuery = applyDateFilterToSubQuery(itemQuery, 'lots');
                        const { data: items } = await itemQuery;
                        if (items) itemLotIds.push(...items.map((i: any) => i.lot_id));
                    }

                    // Also search in lots.product_id directly (for lots created without lot_items)
                    let lotsWithProductQuery = (supabase.from('lots') as any)
                        .select('id')
                        .in('product_id', prodIds)
                        .eq('system_code', currentSystem.code)
                        .neq('status', 'hidden')
                        .neq('status', 'exported');
                    lotsWithProductQuery = applyDateFilterToSubQuery(lotsWithProductQuery);
                    const { data: lotsWithProductId } = await lotsWithProductQuery;
                    if (lotsWithProductId) {
                        itemLotIds.push(...lotsWithProductId.map((l: any) => l.id));
                    }
                }

                const combinedLotIds = Array.from(new Set(itemLotIds)).slice(0, 300);
                const safeSuppIds = suppIds.slice(0, 50);
                const safeQcIds = qcIds.slice(0, 50);

                let orConditions = [`code.ilike.${term}`, `notes.ilike.${term}`, `metadata->>extra_info.ilike.${term}`];
                if (combinedLotIds.length > 0) orConditions.push(`id.in.(${combinedLotIds.join(',')})`);
                if (safeSuppIds.length > 0) orConditions.push(`supplier_id.in.(${safeSuppIds.join(',')})`);
                if (safeQcIds.length > 0) orConditions.push(`qc_id.in.(${safeQcIds.join(',')})`);

                query = query.or(orConditions.join(','));
            }

            query = applyDateFilterToSubQuery(query);

            // Fetch ALL lots then filter untagged client-side for accuracy
            // Use pagination to overcome Supabase limits
            let allData: any[] = []
            let fetchFrom = 0
            const FETCH_PAGE_SIZE = 1000
            while (true) {
                const { data: pageData, error: pageError } = await (query as any)
                    .order('created_at', { ascending: false })
                    .range(fetchFrom, fetchFrom + FETCH_PAGE_SIZE - 1)
                if (pageError) throw pageError
                if (!pageData || pageData.length === 0) break
                allData = [...allData, ...pageData]
                if (pageData.length < FETCH_PAGE_SIZE) break
                fetchFrom += FETCH_PAGE_SIZE
            }
            const data = allData
            const error = null;

            if (error) {
                console.error('Error in fetchUntaggedLotsForBulkAssign query:', error);
                throw error;
            }

            console.log(`[BulkTag] Fetched ${data?.length || 0} lots for system ${currentSystem.code}.Target limit: ${limit} `);
            let resultLots = ((data || []) as Lot[]).filter(l => !l.lot_tags || l.lot_tags.length === 0);
            console.log(`[BulkTag] Found ${resultLots.length} untagged lots after filtering.`);

            if (positionFilter === 'unassigned') {
                resultLots = resultLots.filter(l => !l.positions || l.positions.length === 0);
            } else if (positionFilter === 'assigned') {
                resultLots = resultLots.filter(l => l.positions && l.positions.length > 0);
            }

            return resultLots.slice(0, limit);
        } catch (err) {
            console.error('Error in fetchUntaggedLotsForBulkAssign:', err);
            throw err;
        }
    }

    async function cleanupLotRelations(ids: string[]) {
        if (!ids || ids.length === 0) return

        // 1. Gỡ liên kết tem thùng (box_labels)
        try {
            // Xóa hẳn thùng quét Pallet / Đóng Dấu (có metadata.pallet_stt) để không sống lại thành 'Chờ duyệt LOT'
            await (supabase.from('box_labels') as any)
                .delete()
                .in('lot_id', ids)
                .not('metadata->pallet_stt', 'is', null)

            // Các tem in truyền thống không gắn pallet_stt vẫn gỡ liên kết bình thường
            await (supabase.from('box_labels') as any)
                .update({ lot_id: null, status: 'printed' })
                .in('lot_id', ids)
        } catch (e) {
            console.warn('[cleanupLotRelations] box_labels unlink warning:', e)
        }

        // 2. Giải phóng vị trí kho (positions)
        try {
            await (supabase.from('positions') as any)
                .update({ lot_id: null })
                .in('lot_id', ids)
        } catch (e) {
            console.warn('[cleanupLotRelations] positions unlink warning:', e)
        }

        // 3. Gỡ liên kết sản xuất / xuất kho / in ấn nếu có
        try {
            await (supabase.from('production_inputs') as any)
                .update({ lot_id: null })
                .in('lot_id', ids)
        } catch (e) {}

        try {
            await (supabase.from('material_requisition_lines') as any)
                .update({ lot_id: null })
                .in('lot_id', ids)
        } catch (e) {}

        try {
            await (supabase.from('production_records') as any)
                .update({ lot_id: null })
                .in('lot_id', ids)
        } catch (e) {}

        try {
            await (supabase.from('export_task_items') as any)
                .update({ lot_id: null })
                .in('lot_id', ids)
        } catch (e) {}

        try {
            await (supabase.from('print_queue') as any)
                .delete()
                .in('lot_id', ids)
        } catch (e) {}

        // 4. Xóa tags và items con của LOT
        try {
            await (supabase.from('lot_tags') as any)
                .delete()
                .in('lot_id', ids)
        } catch (e) {}

        try {
            await (supabase.from('lot_items') as any)
                .delete()
                .in('lot_id', ids)
        } catch (e) {}
    }

    async function handleDeleteLot(id: string): Promise<boolean> {
        if (!await showConfirm('Bạn có chắc chắn muốn xóa LOT này? Thao tác này sẽ giải phóng vị trí kho và tem thùng liên quan.')) return false

        // 1. Lưu snapshot vào audit_logs với action = 'DELETE' để bảo toàn lịch sử tra cứu & khôi phục
        await logLotsDeletion(supabase, [id])

        // 2. Dọn dẹp quan hệ khóa ngoại trước khi xóa
        await cleanupLotRelations([id])

        const { error } = await (supabase
            .from('lots') as any)
            .delete()
            .eq('id', id)

        if (error) {
            showToast('Lỗi xóa LOT: ' + error.message, 'error')
            return false
        } else {
            showToast('Đã xóa LOT thành công', 'success')
            // refetch for correct pagination
            fetchLots(false)
            return true
        }
    }

    async function handleToggleLock(id: string, currentLocked: boolean): Promise<boolean> {
        const nextLocked = !currentLocked
        const actionText = nextLocked ? 'Khóa' : 'Mở khóa'
        
        if (!await showConfirm(`Bạn có chắc chắn muốn ${actionText.toLowerCase()} LOT này?`)) return false

        // Update lot lock status in DB
        const { error: lotError } = await (supabase
            .from('lots') as any)
            .update({ is_locked: nextLocked })
            .eq('id', id)

        if (lotError) {
            showToast(`Lỗi ${actionText.toLowerCase()} LOT: ` + lotError.message, 'error')
            return false
        }

        // Nếu chuyển sang khóa, bắt buộc phải giải phóng vị trí (gỡ lot_id ra khỏi positions)
        if (nextLocked) {
            const { error: posError } = await (supabase
                .from('positions') as any)
                .update({ lot_id: null })
                .eq('lot_id', id)

            if (posError) {
                console.error('Lỗi khi giải phóng vị trí của LOT:', posError)
                showToast('LOT đã khóa, nhưng gặp lỗi khi giải phóng vị trí: ' + posError.message, 'warning')
            }
        }

        showToast(`Đã ${actionText.toLowerCase()} LOT thành công`, 'success')
        fetchLots(false)
        return true
    }

    async function handleBulkDeleteLots(ids: string[]): Promise<boolean> {
        if (!ids || ids.length === 0) return false
        if (!await showConfirm(`Bạn có chắc chắn muốn xóa ${ids.length} LOT đã chọn? Thao tác này sẽ giải phóng vị trí kho, tem thùng liên quan và không thể hoàn tác.`)) return false

        // 1. Lưu snapshot vào audit_logs với action = 'DELETE' để bảo toàn lịch sử tra cứu & khôi phục
        await logLotsDeletion(supabase, ids)

        // 2. Dọn dẹp quan hệ khóa ngoại trước khi xóa
        await cleanupLotRelations(ids)

        // 3. Xóa các lot trong bảng lots
        const { error } = await (supabase
            .from('lots') as any)
            .delete()
            .in('id', ids)

        if (error) {
            showToast('Lỗi xóa hàng loạt LOT: ' + error.message, 'error')
            return false
        } else {
            showToast(`Đã xóa thành công ${ids.length} LOT`, 'success')
            fetchLots(false)
            return true
        }
    }

    async function handleBulkToggleLock(ids: string[], nextLocked: boolean): Promise<boolean> {
        if (!ids || ids.length === 0) return false
        const actionText = nextLocked ? 'Khóa' : 'Mở khóa'
        if (!await showConfirm(`Bạn có chắc chắn muốn ${actionText.toLowerCase()} ${ids.length} LOT đã chọn?`)) return false

        const { error } = await (supabase
            .from('lots') as any)
            .update({ is_locked: nextLocked })
            .in('id', ids)

        if (error) {
            showToast(`Lỗi ${actionText.toLowerCase()} LOT: ` + error.message, 'error')
            return false
        }

        if (nextLocked) {
            try {
                await (supabase.from('positions') as any)
                    .update({ lot_id: null })
                    .in('lot_id', ids)
            } catch (e) {
                console.error('Lỗi khi giải phóng vị trí:', e)
            }
        }

        showToast(`Đã ${actionText.toLowerCase()} thành công ${ids.length} LOT`, 'success')
        fetchLots(false)
        return true
    }

    async function handleBulkClearSTT(ids: string[]): Promise<boolean> {
        if (!ids || ids.length === 0) return false
        if (!await showConfirm(`Bạn có chắc chắn muốn xóa STT của ${ids.length} LOT đã chọn?`)) return false

        const selectedLotsList = lots.filter(l => ids.includes(l.id))
        const lockedLots = selectedLotsList.filter(l => l.is_locked)
        let targetIds = ids

        if (lockedLots.length > 0) {
            if (lockedLots.length === ids.length) {
                showToast('Tất cả LOT đã chọn đều đang bị khóa. Vui lòng mở khóa trước khi xóa STT.', 'warning')
                return false
            }
            const confirmed = await showConfirm(`Phát hiện ${lockedLots.length} LOT đang bị khóa. Bạn có muốn bỏ qua các LOT bị khóa và tiếp tục xóa STT cho ${ids.length - lockedLots.length} LOT còn lại không?`)
            if (!confirmed) return false
            targetIds = ids.filter(id => !lockedLots.some(l => l.id === id))
        }

        const { error } = await (supabase
            .from('lots') as any)
            .update({ daily_seq: null })
            .in('id', targetIds)

        if (error) {
            showToast('Lỗi xóa STT của LOT: ' + error.message, 'error')
            return false
        }

        // Cập nhật state cục bộ ngay lập tức
        setLots(prev => prev.map(lot => targetIds.includes(lot.id) ? { ...lot, daily_seq: null } : lot))

        showToast(`Đã xóa STT thành công cho ${targetIds.length} LOT`, 'success')
        fetchLots(false)
        return true
    }

    async function handleQuickUpdateSTT(lotId: string, newSttStr: string): Promise<boolean> {
        const targetLot = lots.find(l => l.id === lotId)
        if (targetLot?.is_locked) {
            showToast('Lô hàng đã bị khóa. Vui lòng mở khóa để sửa STT.', 'warning')
            return false
        }

        const trimmed = (newSttStr || '').trim().toUpperCase()
        let encodedVal: number | null = null

        if (trimmed) {
            encodedVal = encodeSTT(trimmed)
            if (encodedVal === null || isNaN(encodedVal)) {
                showToast('Định dạng STT không hợp lệ. Vui lòng nhập số (ví dụ: 125) hoặc 1 chữ cái kèm số (ví dụ: F3174).', 'warning')
                return false
            }

            // Nếu không thay đổi so với STT hiện tại thì không cần lưu
            if (targetLot && (targetLot as any).daily_seq === encodedVal) {
                return true
            }

            // Kiểm tra trùng STT trên toàn hệ thống
            const { data: matchedLots, error: checkSttError } = await (supabase.from('lots') as any)
                .select('id, code, inbound_date')
                .eq('system_code', currentSystem?.code || '')
                .eq('daily_seq', encodedVal)
                .neq('status', 'hidden')
                .neq('status', 'exported')
                .neq('id', lotId)

            if (checkSttError) {
                showToast('Lỗi kiểm tra trùng STT: ' + checkSttError.message, 'error')
                return false
            }

            if (matchedLots && matchedLots.length > 0) {
                const existingLot = matchedLots[0]
                const formattedDate = existingLot.inbound_date 
                    ? existingLot.inbound_date.split('-').reverse().join('/') 
                    : 'không rõ ngày'
                showToast(`Số Thứ Tự (STT) "${decodeSTT(encodedVal)}" đang được sử dụng bởi lô hàng "${existingLot.code}" (nhập ngày ${formattedDate}). Vui lòng chọn STT khác.`, 'warning')
                return false
            }
        } else {
            // Trường hợp xóa STT (chuỗi rỗng)
            if (targetLot && !(targetLot as any).daily_seq) {
                return true
            }
        }

        const { error } = await (supabase.from('lots') as any)
            .update({ daily_seq: encodedVal })
            .eq('id', lotId)

        if (error) {
            showToast('Lỗi cập nhật STT: ' + error.message, 'error')
            return false
        }

        // Cập nhật state cục bộ ngay lập tức
        setLots(prev => prev.map(l => l.id === lotId ? { ...l, daily_seq: encodedVal } : l))
        if (encodedVal !== null) {
            setLastUpdatedSTT(decodeSTT(encodedVal))
        }
        showToast(encodedVal !== null ? `Đã cập nhật STT thành công: ${decodeSTT(encodedVal)}` : 'Đã xóa STT của lô hàng', 'success')
        return true
    }

    async function handleQuickUpdateQuantity(lotId: string, itemId: string, newQuantity: number): Promise<boolean> {
        const targetLot = lots.find(l => l.id === lotId)
        const targetItem = targetLot?.lot_items?.find(item => item.id === itemId)

        if (!targetLot || !targetItem) {
            showToast('Không tìm thấy dòng sản phẩm cần cập nhật.', 'error')
            return false
        }
        if (targetLot.is_locked) {
            showToast('Lô hàng đã bị khóa. Vui lòng mở khóa để sửa số lượng.', 'warning')
            return false
        }
        if (!Number.isFinite(newQuantity) || newQuantity <= 0) {
            showToast('Số lượng phải là một số lớn hơn 0.', 'warning')
            return false
        }

        const normalizedQuantity = Number(newQuantity.toFixed(6))
        const previousQuantity = Number(targetItem.quantity) || 0
        if (Math.abs(previousQuantity - normalizedQuantity) < 0.000001) return true

        const updatedItems = (targetLot.lot_items || []).map(item =>
            item.id === itemId ? { ...item, quantity: normalizedQuantity } : item
        )
        const totalQuantity = Number(updatedItems.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0).toFixed(6))
        const unit = targetItem.unit || targetItem.products?.unit || ''
        const sku = targetItem.products?.sku || 'Sản phẩm'
        const metadata = targetLot.metadata && typeof targetLot.metadata === 'object' ? { ...targetLot.metadata } : {}
        const systemHistory = metadata.system_history && typeof metadata.system_history === 'object'
            ? { ...metadata.system_history }
            : { exports: [], inbound: [] }

        systemHistory.edits = [
            ...(Array.isArray(systemHistory.edits) ? systemHistory.edits : []),
            {
                id: crypto.randomUUID(),
                date: new Date().toISOString(),
                actor: profile?.full_name || profile?.email || 'Unknown',
                description: 'Cập nhật nhanh số lượng lô hàng',
                changes: [`${sku}: ${previousQuantity} → ${normalizedQuantity} ${unit}`.trim()]
            }
        ]

        if (hasModule('lot_accounting_sync')) {
            systemHistory.inbound = Array.isArray(systemHistory.inbound) ? [...systemHistory.inbound] : []
            const freshCreationDraftIdx = systemHistory.inbound.findIndex((inb: any) => inb.draft === true && !inb.is_adjustment)

            if (freshCreationDraftIdx >= 0) {
                const inboundItems: Record<string, any> = {}
                updatedItems.filter(item => item.quantity > 0).forEach((item, idx) => {
                    const product = products.find(p => p.id === item.product_id) || item.products
                    inboundItems[idx] = {
                        product_id: item.product_id,
                        product_sku: product?.sku,
                        product_name: product?.name,
                        quantity: item.quantity,
                        unit: item.unit || product?.unit || '',
                        price: (product as any)?.cost_price || 0,
                        category_id: (item as any).category_id || (product as any)?.category_id || null
                    }
                })
                systemHistory.inbound[freshCreationDraftIdx] = {
                    ...systemHistory.inbound[freshCreationDraftIdx],
                    items: inboundItems,
                    is_edit: true,
                    updated_at: new Date().toISOString()
                }
            } else {
                const product = products.find(p => p.id === targetItem.product_id) || targetItem.products
                const difference = Number((normalizedQuantity - previousQuantity).toFixed(6))
                const adjustmentItem = {
                    product_id: targetItem.product_id,
                    product_sku: product?.sku,
                    product_name: product?.name,
                    unit,
                    category_id: (targetItem as any).category_id || (product as any)?.category_id || null
                }

                systemHistory.accounting_sync = systemHistory.accounting_sync && typeof systemHistory.accounting_sync === 'object'
                    ? { ...systemHistory.accounting_sync }
                    : {}

                if (difference > 0) {
                    systemHistory.accounting_sync.inbound = [
                        ...(Array.isArray(systemHistory.accounting_sync.inbound) ? systemHistory.accounting_sync.inbound : []),
                        {
                            id: crypto.randomUUID(),
                            date: new Date().toISOString(),
                            supplier_id: targetLot.supplier_id || null,
                            supplier_name: targetLot.suppliers?.name || 'N/A',
                            items: {
                                0: {
                                    ...adjustmentItem,
                                    quantity: difference,
                                    price: (product as any)?.cost_price || 0
                                }
                            },
                            draft: true,
                            is_edit: true,
                            is_adjustment: true,
                            description: `Điều chỉnh tăng số lượng LOT ${targetLot.code}`
                        }
                    ]
                } else {
                    systemHistory.accounting_sync.exports = [
                        ...(Array.isArray(systemHistory.accounting_sync.exports) ? systemHistory.accounting_sync.exports : []),
                        {
                            id: crypto.randomUUID(),
                            date: new Date().toISOString(),
                            customer: 'Hệ thống (Điều chỉnh)',
                            description: `Điều chỉnh giảm số lượng LOT ${targetLot.code}`,
                            location_code: targetLot.warehouse_name || null,
                            items: {
                                0: {
                                    ...adjustmentItem,
                                    exported_quantity: Math.abs(difference),
                                    cost_price: (product as any)?.cost_price || 0
                                }
                            },
                            draft: true,
                            is_edit: true,
                            is_adjustment: true
                        }
                    ]
                }
            }
        }

        const updatedMetadata = { ...metadata, system_history: systemHistory }
        const { data: updatedItem, error: itemError } = await (supabase.from('lot_items') as any)
            .update({ quantity: normalizedQuantity })
            .eq('id', itemId)
            .eq('lot_id', lotId)
            .select('id')
            .maybeSingle()

        if (itemError || !updatedItem) {
            showToast('Lỗi cập nhật số lượng: ' + (itemError?.message || 'Dòng sản phẩm không tồn tại hoặc không thể chỉnh sửa.'), 'error')
            return false
        }

        const { data: updatedLot, error: lotError } = await (supabase.from('lots') as any)
            .update({ quantity: totalQuantity, metadata: updatedMetadata })
            .eq('id', lotId)
            .eq('system_code', currentSystem?.code || '')
            .select('id')
            .maybeSingle()

        if (lotError || !updatedLot) {
            await (supabase.from('lot_items') as any)
                .update({ quantity: previousQuantity })
                .eq('id', itemId)
                .eq('lot_id', lotId)
            showToast('Lỗi đồng bộ tổng số lượng LOT: ' + (lotError?.message || 'LOT không tồn tại trong phân hệ hiện tại.'), 'error')
            fetchLots(false)
            return false
        }

        setLots(prev => prev.map(lot => lot.id === lotId
            ? {
                ...lot,
                quantity: totalQuantity,
                metadata: updatedMetadata,
                lot_items: lot.lot_items
                    ? lot.lot_items.map(item => item.id === itemId ? { ...item, quantity: normalizedQuantity } : item)
                    : null
            }
            : lot
        ))
        showToast(`Đã cập nhật số lượng ${sku} thành công.`, 'success')
        return true
    }

    const handleToggleStar = async (lot: Lot) => {
        const metadata = lot.metadata ? { ...lot.metadata } : {};
        metadata.is_starred = !metadata.is_starred;

        const { error } = await (supabase
            .from('lots') as any)
            .update({ metadata: metadata as any })
            .eq('id', lot.id);

        if (error) {
            console.error('Error toggling star:', error);
            showToast('Lỗi khi đánh dấu: ' + error.message, 'error');
        } else {
            // Optimistic update
            setLots(lots.map((l: any) => l.id === lot.id ? { ...l, metadata } : l));
        }
    };


    return {
        affixTagSet,
        // State
        lots, // Now contains only one page
        rawLots: lots, // naming compatibility
        loading,
        searchTerm,
        setSearchTerm,
        searchMode,
        setSearchMode,
        positionFilter,
        setPositionFilter,
        lockFilter,
        setLockFilter,
        sttFilter,
        setSttFilter,
        branchFilter,
        setBranchFilter,
        setSelectedZoneId, // Zone filter effectively disabled for now or needs updates
        dateFilterField,
        setDateFilterField,
        startDate,
        setStartDate,
        endDate,
        setEndDate,
        selectedZoneId,

        // Pagination
        page,
        setPage,
        pageSize,
        setPageSize,
        totalLots,
        unassignedTotal,

        // Common Data
        products,
        suppliers,
        qcList,
        units,
        productUnits,
        branches,
        existingTags,
        productions,
        zones,

        // Actions
        fetchLots,
        fetchUnassignedLotsForBulkAssign,
        fetchUntaggedLotsForBulkAssign,
        handleDeleteLot,
        handleBulkDeleteLots,
        handleToggleLock,
        handleBulkToggleLock,
        handleBulkClearSTT,
        handleQuickUpdateSTT,
        handleQuickUpdateQuantity,
        handleToggleStar,
        isModuleEnabled: hasModule,
        isUtilityEnabled: hasModule,
        fetchCommonData,

        // FIFO
        isFifoAvailable,
        isFifoActive,
        toggleFifo: () => setFifoActive(prev => !prev)
    }
}
