import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { Database } from '@/lib/database.types'
import { getServerSupabaseUrl } from '@/lib/supabaseUrl'
import { convertUnit as convertUnitLogic, normalizeUnit, isKg, extractWeightFromName, canonicalizeUnit, getMatchingUnitName, toBaseAmount, getBaseToKgRate } from '@/lib/unitConversion'
import { fetchAffixTagSet, resolveDisplayProductName, buildAffixedGroupKey, getMatchedAffixTags } from '@/lib/productNameResolver'

const normalizeWarehouseName = (name: string) => {
    if (!name) return ''
    return name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/[^a-zA-Z0-9]/g, '')
        .toLowerCase()
}

const extractBatchLotFromOrderNote = (note?: string | null): string => {
    if (!note) return ''
    const m = note.match(/Lô:\s*([^•\]]+)/i)
    return m ? m[1].trim() : ''
}

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
    try {
        const cookieStore = await cookies()

        // Use service role key to bypass RLS - this is a server-side route
        // so it's safe and eliminates all token expiration issues.
        // Use getServerSupabaseUrl() to support 100% offline local running (http://127.0.0.1:64321).
        const supabase = createClient<Database>(
            getServerSupabaseUrl(),
            process.env.SUPABASE_SERVICE_ROLE_KEY!
        )
        const { searchParams } = new URL(request.url)
        const systemParam = searchParams.get('systemType')
        const systemType = systemParam || cookieStore.get('systemType')?.value || 'FROZEN'

        const q = searchParams.get('q')
        const searchMode = searchParams.get('searchMode') || 'all'
        const warehouse = searchParams.get('warehouse')
        const from = searchParams.get('dateFrom')
        const to = searchParams.get('dateTo')

        const convertToKg = searchParams.get('convertToKg') === 'true'
        
        // Normalize systemType: Handle common mismatches (e.g., FROZEN -> KHO_DONG_LANH)
        let normalizedSystemType = systemType;
        if (systemType === 'FROZEN') normalizedSystemType = 'KHO_DONG_LANH';
        else if (systemType === 'DRY') normalizedSystemType = 'KHO_VAT_TU_BAO_BI';

        const PAGE_SIZE = 1000;

        // 0. Kiểm tra kỳ khóa sổ & chốt tồn đầu kỳ gần nhất của phân hệ (nếu bảng đã tồn tại)
        let activePeriod: any = null;
        let basePeriod: any = null;
        let basePeriodEndIso: string | null = null;
        try {
            const { data: lockedPeriods, error: periodErr } = await (supabase.from('accounting_periods' as any) as any)
                .select('id, name, closing_date, status, locked_by_name, locked_at, snapshot_count')
                .eq('system_code', normalizedSystemType)
                .eq('status', 'locked')
                .order('closing_date', { ascending: false });

            if (!periodErr && Array.isArray(lockedPeriods) && lockedPeriods.length > 0) {
                activePeriod = lockedPeriods[0];
                if (from) {
                    // Chỉ dùng snapshot của kỳ khóa liền trước dateFrom để giữ nguyên tra cứu quá khứ
                    basePeriod = lockedPeriods.find((p: any) => p.closing_date < from) || null;
                } else if (to) {
                    // Dùng kỳ khóa gần nhất <= dateTo (nếu chọn đúng ngày chốt sổ 30/11 thì hiện đúng bộ số đã chốt)
                    basePeriod = lockedPeriods.find((p: any) => p.closing_date <= to) || null;
                } else {
                    // Xem mặc định: dùng kỳ khóa mới nhất làm Tồn đầu kỳ
                    basePeriod = activePeriod;
                }
                if (basePeriod) {
                    basePeriodEndIso = `${basePeriod.closing_date}T23:59:59.999+07:00`;
                }
            }
        } catch {
            // Bảng accounting_periods chưa migrate -> giữ nguyên luồng cũ an toàn
        }

        const fetchBaseSnapshots = async () => {
            if (!basePeriod) return [];
            let allSnaps: any[] = [];
            let currentFrom = 0;
            while (true) {
                const { data, error } = await (supabase.from('accounting_period_snapshots' as any) as any)
                    .select('warehouse_name, product_id, unit, unit_canonical, category_id, category_name, closing_quantity, lot_breakdown, tag')
                    .eq('period_id', basePeriod.id)
                    .order('id', { ascending: true })
                    .range(currentFrom, currentFrom + PAGE_SIZE - 1);
                if (error || !data || data.length === 0) break;

                let filtered = data as any[];
                if (warehouse && warehouse !== 'Tất cả') {
                    const targetNorm = normalizeWarehouseName(warehouse);
                    filtered = filtered.filter((s: any) => normalizeWarehouseName(s.warehouse_name) === targetNorm);
                }
                allSnaps = allSnaps.concat(filtered);
                if (data.length < PAGE_SIZE) break;
                currentFrom += PAGE_SIZE;
            }
            return allSnaps;
        };

        // Helper to fetch order items with pagination
        const fetchOrderItems = async (tableName: 'inbound_order_items' | 'outbound_order_items') => {
            let allItems: any[] = [];
            let currentFrom = 0;
            let hasMore = true;
            const orderRelation = tableName === 'inbound_order_items' ? 'inbound_orders' : 'outbound_orders';

            while (hasMore) {
                let query = supabase
                    .from(tableName as any)
                    .select(`
                        product_id,
                        unit,
                        quantity,
                        category_id,
                        tag,
                        note,
                        order:${orderRelation}!inner (
                            warehouse_name,
                            created_at
                        )
                    `)
                    .eq('order.status', 'Completed')
                    .eq('order.system_code', normalizedSystemType)
                    .order('id', { ascending: true })
                    .range(currentFrom, currentFrom + PAGE_SIZE - 1);

                if (basePeriodEndIso) {
                    query = query.gt('order.created_at', basePeriodEndIso)
                }

                if (to) {
                    query = query.lte('order.created_at', `${to}T23:59:59.999+07:00`)
                }

                const { data, error } = await query;
                if (error) throw error;

                if (!data || data.length === 0) {
                    hasMore = false;
                } else {
                    let filteredData = data;
                    if (warehouse && warehouse !== 'Tất cả') {
                        const targetNorm = normalizeWarehouseName(warehouse);
                        filteredData = data.filter((item: any) => {
                            const itemNorm = normalizeWarehouseName(item.order?.warehouse_name);
                            return itemNorm === targetNorm;
                        });
                    }
                    allItems = [...allItems, ...filteredData];
                    if (data.length < PAGE_SIZE) hasMore = false;
                    else currentFrom += PAGE_SIZE;
                }
            }
            return allItems;
        };

        // Helper to fetch active lots for lot balance (synced with InventoryReconciliation: unlocked & positioned LOTs)
        const fetchActiveLots = async () => {
            let allLots: any[] = [];
            let currentFrom = 0;
            while (true) {
                const q = supabase
                    .from('lots')
                    .select(`
                        id,
                        product_id,
                        quantity,
                        warehouse_name,
                        is_locked,
                        positions!positions_lot_id_fkey (id, code),
                        lot_tags (tag, lot_item_id),
                        lot_items (
                            id,
                            product_id,
                            quantity,
                            unit
                        )
                    `)
                    .eq('status', 'active')
                    .eq('system_code', normalizedSystemType)
                    .order('id', { ascending: true })
                    .range(currentFrom, currentFrom + PAGE_SIZE - 1);

                const { data, error } = await q;
                if (error || !data || data.length === 0) break;

                let filtered = (data as any[]).filter((lot: any) =>
                    lot.is_locked !== true &&
                    Array.isArray(lot.positions) &&
                    lot.positions.length > 0
                );

                if (warehouse && warehouse !== 'Tất cả') {
                    const targetNorm = normalizeWarehouseName(warehouse);
                    filtered = filtered.filter((lot: any) => normalizeWarehouseName(lot.warehouse_name) === targetNorm);
                }

                allLots = [...allLots, ...filtered];
                if (data.length < PAGE_SIZE) break;
                currentFrom += PAGE_SIZE;
            }
            return allLots;
        };

        // Helper for support data
        const fetchAllWithPagination = async (tableName: string, select = '*') => {
            let allResults: any[] = [];
            let currentFrom = 0;
            const LIMIT = 1000;
            while (true) {
                const { data, error } = await supabase
                    .from(tableName as any)
                    .select(select)
                    .order('id' as any, { ascending: true })
                    .range(currentFrom, currentFrom + LIMIT - 1);
                if (error) throw error;
                if (!data || data.length === 0) break;
                allResults = [...allResults, ...data];
                if (data.length < LIMIT) break;
                currentFrom += LIMIT;
            }
            return allResults;
        };

        // 1 & 2. Fetch Order Items and Support Data parallelly
        const [
            inboundItems,
            outboundItems,
            productsData,
            unitsData,
            prodUnitsData,
            categoriesData,
            prodCatRelsData,
            activeLotsData,
            baseSnapshotsData,
            affixTagSet
        ] = await Promise.all([
            fetchOrderItems('inbound_order_items'),
            fetchOrderItems('outbound_order_items'),
            fetchAllWithPagination('products'),
            fetchAllWithPagination('units'),
            fetchAllWithPagination('product_units'),
            fetchAllWithPagination('categories'),
            fetchAllWithPagination('product_category_rel', 'id, product_id, category_id, is_primary'),
            fetchActiveLots(),
            fetchBaseSnapshots(),
            fetchAffixTagSet(supabase, normalizedSystemType)
        ]);

        // 3. Conditional fetch for search-related data
        let lotsData: any[] = [];
        let positionsData: any[] = [];
        let lotTagsData: any[] = [];

        if (q) {
            [lotsData, positionsData, lotTagsData] = await Promise.all([
                fetchAllWithPagination('lots', 'id, product_id, warehouse_name, code'),
                fetchAllWithPagination('positions', 'id, lot_id, code'),
                fetchAllWithPagination('lot_tags', 'id, lot_id, tag')
            ]);
        }

        // 3. Aggregate Data
        interface LotBreakdownItem {
            lotCode: string
            opening: number
            qtyIn: number
            qtyOut: number
            balance: number
        }

        interface InventoryItem {
            productId: string
            productCode: string
            productName: string
            internalCode?: string | null
            internalName?: string | null
            warehouse: string
            unit: string
            unitId?: string | null
            unitRaw?: string | null
            opening: number
            qtyIn: number
            qtyOut: number
            balance: number
            categoryName: string | null
            categoryId?: string | null
            tag?: string | null
            isUnconvertible?: boolean
            kg?: number
            lotBalance?: number
            lotDiff?: number
            lotBreakdown?: LotBreakdownItem[]
        }

        // Maps for O(1) Access
        const productMap = new Map<string, any>()
        ; (productsData as any[])?.forEach(p => productMap.set(p.id, p))

        const lotToPositions = new Map<string, any[]>()
        ; (positionsData as any[])?.forEach(p => {
            if (p.lot_id) {
                if (!lotToPositions.has(p.lot_id)) lotToPositions.set(p.lot_id, [])
                lotToPositions.get(p.lot_id)!.push(p)
            }
        })

        const lotToTags = new Map<string, string[]>()
        ; (lotTagsData as any[])?.forEach(t => {
            if (t.lot_id) {
                if (!lotToTags.has(t.lot_id)) lotToTags.set(t.lot_id, [])
                lotToTags.get(t.lot_id)!.push(t.tag)
            }
        })

        const categoryMap = new Map<string, string>() // ID -> Name
        ; (categoriesData as any[])?.forEach(c => categoryMap.set(c.id, c.name))

        // Map toàn bộ danh mục của sản phẩm (gồm products.category_id + product_category_rel)
        const relsByProduct = new Map<string, Array<{ category_id: string; is_primary?: boolean | null }>>()
        ; (prodCatRelsData as any[])?.forEach(r => {
            if (!r.product_id || !r.category_id) return
            if (!relsByProduct.has(r.product_id)) relsByProduct.set(r.product_id, [])
            relsByProduct.get(r.product_id)!.push(r)
        })

        const productCategoryIdsMap = new Map<string, string[]>()
        const productPrimaryCategoryMap = new Map<string, string | null>()
        ; (productsData as any[])?.forEach(p => {
            const ids: string[] = []
            const push = (id?: string | null) => {
                if (id && !ids.includes(id)) ids.push(id)
            }
            push(p.category_id)
            const rels = relsByProduct.get(p.id) || []
            rels.filter(r => r.is_primary === true).forEach(r => push(r.category_id))
            rels.filter(r => r.is_primary !== true).forEach(r => push(r.category_id))
            productCategoryIdsMap.set(p.id, ids)
            productPrimaryCategoryMap.set(p.id, ids[0] || null)
        })

        const unitNameMap = new Map<string, string>() // Canonical Name -> ID
        const unitIdMap = new Map<string, string>()   // ID -> Name
        ; (unitsData as any[])?.forEach(u => {
            const canonical = canonicalizeUnit(u.name)
            unitNameMap.set(canonical, u.id)
            unitIdMap.set(u.id, u.name)
            
            // Also map the name without weight suffix if present
            const withoutWeight = canonical.replace(/\(\d+(\.\d+)?k?g\)/, '').trim()
            if (!unitNameMap.has(withoutWeight)) {
                unitNameMap.set(withoutWeight, u.id)
            }
        })

        // Product Units Map: ProductID -> UnitID -> Rate (to Base)
        const conversionMap = new Map<string, Map<string, number>>()
        ; (prodUnitsData as any[])?.forEach(pu => {
            if (!conversionMap.has(pu.product_id)) {
                conversionMap.set(pu.product_id, new Map())
            }
            const innerMap = conversionMap.get(pu.product_id)!
            innerMap.set(pu.unit_id, pu.conversion_rate)
            
            const normName = unitIdMap.get(pu.unit_id)
            if (normName) {
                innerMap.set(normName, pu.conversion_rate)
            }
        })


        const inventoryMap = new Map<string, InventoryItem>()
        const lotBreakdownMap = new Map<string, Map<string, LotBreakdownItem>>()
        const targetUnitId = searchParams.get('targetUnitId')
        const targetUnit = targetUnitId ? (unitsData as any[])?.find(u => u.id === targetUnitId) : null

        const processItem = (item: any, type: 'in' | 'out', date: Date) => {
            const isBeforePeriod = from ? date < new Date(from) : false
            const isAfterPeriod = to ? date > new Date(to + 'T23:59:59') : false
            if (isAfterPeriod) return

            const pid = item.product_id || 'unknown'
            const wName = item.order.warehouse_name || 'Unknown'
            const uName = item.unit || ''

            let key = ''
            let quantity = item.quantity
            let unitDisplay = uName
            let unitIdVal: string | null = null
            let isUnconvertible = false

            const prod = productMap.get(pid)
            const baseUnitName = prod?.unit || null
            const cid = item.category_id || productPrimaryCategoryMap.get(pid) || prod?.category_id || null
            const cName = cid ? categoryMap.get(cid) || null : null

            // Determine if convertible
            const isTargetKg = targetUnit && isKg(targetUnit.name)
            const hasWeightSuffix = extractWeightFromName(uName) !== null
            
            const isConvertible = targetUnitId && prod && (
                baseUnitName?.toLowerCase() === targetUnit?.name?.toLowerCase() ||
                conversionMap.get(pid)?.has(targetUnitId) ||
                (isTargetKg && hasWeightSuffix)
            )

            const isBaseKg = isKg(baseUnitName)
            const wKey = normalizeWarehouseName(wName) || wName

            if (targetUnitId && isConvertible) {
                // CONVERTIBLE
                unitIdVal = targetUnitId
                key = `${pid}_${wKey}_${targetUnitId}_${cid || 'null'}`
                // Display the suffix if the target unit is not already formatted and has a weight factor (only if base unit is Kg)
                const rate = conversionMap.get(pid)?.get(targetUnitId)
                const suffix = (rate && rate > 1 && !targetUnit!.name.includes('(') && isBaseKg) ? ` (${rate}kg)` : ''
                unitDisplay = targetUnit!.name + suffix
                quantity = convertUnitLogic(pid, uName, targetUnit!.name, quantity, baseUnitName, unitNameMap, conversionMap)
            } else {
                // NOT CONVERTIBLE or NO TARGET UNIT
                const canonicalUName = canonicalizeUnit(uName)
                unitIdVal = unitNameMap.get(canonicalUName) || null
                if (targetUnitId) {
                    isUnconvertible = true
                }
                
                // Even if not converted, try to add suffix for better display if it's missing (only for Kg base unit)
                const normUName = normalizeUnit(uName)
                const productRates = pid ? conversionMap.get(pid) : null
                let rate = undefined
                if (productRates) {
                    const matchingUnit = (unitsData as any[]).find(u => {
                        const n = normalizeUnit(u.name)
                        return (n === normUName || n.replace(/\s*\([^)]*\)/, '').trim() === normUName) && productRates.has(u.id)
                    })
                    if (matchingUnit) rate = productRates.get(matchingUnit.id)
                }

                if (rate && rate > 1 && !unitDisplay.includes('(') && isBaseKg) {
                    unitDisplay = uName + ` (${rate}kg)`
                }

                // Gom nhóm theo đơn vị đã chuẩn hóa (không phân biệt hoa/thường và khoảng trắng,
                // ví dụ "Thùng (20 Kg)" và "Thùng (20kg)", hoặc "Thùng" sau khi gắn quy cách "Thùng (20kg)")
                const canonicalUnitKey = canonicalizeUnit(unitDisplay) || canonicalUName
                key = `${pid}_${wKey}_${canonicalUnitKey}_${cid || 'null'}`
            }

            const itemTags = item.tag ? [String(item.tag)] : []
            const matchedAffix = getMatchedAffixTags(itemTags, affixTagSet)
            const affixTagLabel = matchedAffix.length > 0 ? matchedAffix.sort().join(', ') : null
            const resolvedProductName = resolveDisplayProductName(prod?.name || item.product_name || 'Unknown', itemTags, affixTagSet)
            key = buildAffixedGroupKey(key, itemTags, affixTagSet)

            if (!inventoryMap.has(key)) {
                inventoryMap.set(key, {
                    productId: pid,
                    productCode: prod?.sku || 'N/A',
                    productName: resolvedProductName,
                    internalCode: prod?.internal_code || null,
                    internalName: prod?.internal_name || null,
                    warehouse: wName,
                    unit: unitDisplay,
                    unitId: unitIdVal,
                    unitRaw: uName,
                    opening: 0,
                    qtyIn: 0,
                    qtyOut: 0,
                    balance: 0,
                    categoryName: cName,
                    categoryId: cid,
                    tag: affixTagLabel,
                    isUnconvertible
                })
            }

            const entry = inventoryMap.get(key)!

            if (isBeforePeriod) {
                if (type === 'in') entry.opening += quantity
                else entry.opening -= quantity
            } else {
                if (type === 'in') entry.qtyIn += quantity
                else entry.qtyOut += quantity
            }

            // Balance always affected
            if (type === 'in') entry.balance += quantity
            else entry.balance -= quantity

            // Gom tồn kho chi tiết theo Số Lô (lấy từ [Lô: ...] trong note của dòng phiếu)
            const lotCode = extractBatchLotFromOrderNote(item.note)
            if (!lotBreakdownMap.has(key)) {
                lotBreakdownMap.set(key, new Map())
            }
            const prodLots = lotBreakdownMap.get(key)!
            const lotKey = lotCode || '__NO_LOT__'
            if (!prodLots.has(lotKey)) {
                prodLots.set(lotKey, {
                    lotCode,
                    opening: 0,
                    qtyIn: 0,
                    qtyOut: 0,
                    balance: 0,
                })
            }
            const lotEntry = prodLots.get(lotKey)!
            if (isBeforePeriod) {
                if (type === 'in') lotEntry.opening += quantity
                else lotEntry.opening -= quantity
            } else {
                if (type === 'in') lotEntry.qtyIn += quantity
                else lotEntry.qtyOut += quantity
            }
            if (type === 'in') lotEntry.balance += quantity
            else lotEntry.balance -= quantity
        }

            // Process Base Period Snapshots (Tồn đầu kỳ đã chốt sổ)
            ; (baseSnapshotsData as any[])?.forEach((snap: any) => {
                const pid = snap.product_id || 'unknown'
                const wName = snap.warehouse_name || 'Unknown'
                const wKey = normalizeWarehouseName(wName) || wName
                const uName = snap.unit || ''
                const prod = productMap.get(pid)
                const baseUnitName = prod?.unit || null
                const cid = snap.category_id || productPrimaryCategoryMap.get(pid) || prod?.category_id || null
                const cName = snap.category_name || (cid ? categoryMap.get(cid) || null : null)

                const isTargetKg = targetUnit && isKg(targetUnit.name)
                const hasWeightSuffix = extractWeightFromName(uName) !== null
                const isConvertible = targetUnitId && prod && (
                    baseUnitName?.toLowerCase() === targetUnit?.name?.toLowerCase() ||
                    conversionMap.get(pid)?.has(targetUnitId) ||
                    (isTargetKg && hasWeightSuffix)
                )
                const isBaseKg = isKg(baseUnitName)

                let key = ''
                let unitDisplay = uName
                let unitIdVal: string | null = null
                let isUnconvertible = false
                let openingQty = Number(snap.closing_quantity || 0)

                if (targetUnitId && isConvertible) {
                    unitIdVal = targetUnitId
                    key = `${pid}_${wKey}_${targetUnitId}_${cid || 'null'}`
                    const rate = conversionMap.get(pid)?.get(targetUnitId)
                    const suffix = (rate && rate > 1 && !targetUnit!.name.includes('(') && isBaseKg) ? ` (${rate}kg)` : ''
                    unitDisplay = targetUnit!.name + suffix
                    openingQty = convertUnitLogic(pid, uName, targetUnit!.name, openingQty, baseUnitName, unitNameMap, conversionMap)
                } else {
                    const canonicalUName = snap.unit_canonical || canonicalizeUnit(uName)
                    unitIdVal = unitNameMap.get(canonicalUName) || null
                    if (targetUnitId) isUnconvertible = true
                    const canonicalUnitKey = canonicalizeUnit(unitDisplay) || canonicalUName
                    key = `${pid}_${wKey}_${canonicalUnitKey}_${cid || 'null'}`
                }

                const snapTags = snap.tag ? String(snap.tag).split(',').map((s: string) => s.trim()).filter(Boolean) : []
                const snapMatchedAffix = getMatchedAffixTags(snapTags, affixTagSet)
                const snapAffixLabel = snapMatchedAffix.length > 0 ? snapMatchedAffix.sort().join(', ') : null
                const snapResolvedName = resolveDisplayProductName(prod?.name || 'Unknown', snapTags, affixTagSet)
                key = buildAffixedGroupKey(key, snapTags, affixTagSet)

                if (!inventoryMap.has(key)) {
                    inventoryMap.set(key, {
                        productId: pid,
                        productCode: prod?.sku || 'N/A',
                        productName: snapResolvedName,
                        internalCode: prod?.internal_code || null,
                        internalName: prod?.internal_name || null,
                        warehouse: wName,
                        unit: unitDisplay,
                        unitId: unitIdVal,
                        unitRaw: uName,
                        opening: 0,
                        qtyIn: 0,
                        qtyOut: 0,
                        balance: 0,
                        categoryName: cName,
                        categoryId: cid,
                        tag: snapAffixLabel,
                        isUnconvertible
                    })
                }

                const entry = inventoryMap.get(key)!
                entry.opening += openingQty
                entry.balance += openingQty

                // Nạp tồn đầu kỳ chi tiết theo Số Lô (nếu có)
                if (Array.isArray(snap.lot_breakdown) && snap.lot_breakdown.length > 0) {
                    if (!lotBreakdownMap.has(key)) lotBreakdownMap.set(key, new Map())
                    const prodLots = lotBreakdownMap.get(key)!
                    snap.lot_breakdown.forEach((lb: any) => {
                        const lotCode = lb.lotCode || ''
                        const lotKey = lotCode || '__NO_LOT__'
                        let lQty = Number(lb.balance || 0)
                        if (targetUnitId && isConvertible) {
                            lQty = convertUnitLogic(pid, uName, targetUnit!.name, lQty, baseUnitName, unitNameMap, conversionMap)
                        }
                        if (!prodLots.has(lotKey)) {
                            prodLots.set(lotKey, { lotCode, opening: 0, qtyIn: 0, qtyOut: 0, balance: 0 })
                        }
                        const lotEntry = prodLots.get(lotKey)!
                        lotEntry.opening += lQty
                        lotEntry.balance += lQty
                    })
                }
            })

            // Process Inbound
            ; (inboundItems as any[])?.forEach(item => processItem(item, 'in', new Date(item.order.created_at)))

            // Process Outbound
            ; (outboundItems as any[])?.forEach(item => processItem(item, 'out', new Date(item.order.created_at)))
        
        // Aggregate LOT totals map for instant O(1) balance lookup (synced with InventoryReconciliation)
        const getAffixSuffix = (tags?: Array<string | { tag: string }> | null) => {
            const matched = getMatchedAffixTags(tags, affixTagSet)
            return matched.length > 0 ? `__AFFIX[${matched.sort().join('__')}]` : ''
        }

        const lotTotalsMap = new Map<string, number>();
        (activeLotsData || []).forEach((lot: any) => {
            const wNorm = normalizeWarehouseName(lot.warehouse_name);
            const allLotTags = Array.isArray(lot.lot_tags) ? lot.lot_tags : [];
            const addLotQty = (pid: string, qty: number, u: string, itemId: string | null) => {
                if (!pid || !qty) return;
                const prod = productMap.get(pid);
                const baseUnit = prod?.unit || '';
                const uRaw = (u || baseUnit || '').trim();

                const itemTags = allLotTags
                    .filter((t: any) => (itemId && t.lot_item_id === itemId) || !t.lot_item_id)
                    .map((t: any) => t.tag);
                const affixSuffix = getAffixSuffix(itemTags);

                // Enrich unit with weight suffix (e.g. "Thùng" -> "Thùng (20kg)") matching InventoryReconciliation
                let enrichedUnit = uRaw;
                if (uRaw && !uRaw.includes('(')) {
                    const normU = normalizeUnit(uRaw);
                    const productRates = pid ? conversionMap.get(pid) : null;
                    let rate: number | undefined = undefined;
                    if (productRates) {
                        const unitId = unitNameMap.get(canonicalizeUnit(uRaw));
                        if (unitId && productRates.has(unitId)) {
                            rate = productRates.get(unitId);
                        } else {
                            const matchingUnit = (unitsData as any[]).find(unitRow => {
                                const n = normalizeUnit(unitRow.name);
                                return (n === normU || n.replace(/\s*\([^)]*\)/, '').trim() === normU) && productRates.has(unitRow.id);
                            });
                            if (matchingUnit) rate = productRates.get(matchingUnit.id);
                        }
                    }
                    if (rate && rate > 1 && isKg(baseUnit)) {
                        enrichedUnit = `${uRaw} (${rate}kg)`;
                    }
                }

                // If targetUnitId is requested and convertible, also aggregate into target unit bucket
                const isTargetKg = targetUnit && isKg(targetUnit.name);
                const hasWeightSuffix = extractWeightFromName(enrichedUnit) !== null;
                const isConvertible = targetUnitId && prod && (
                    baseUnit?.toLowerCase() === targetUnit?.name?.toLowerCase() ||
                    conversionMap.get(pid)?.has(targetUnitId) ||
                    (isTargetKg && hasWeightSuffix)
                );
                if (targetUnitId && isConvertible && targetUnit) {
                    const convertedQty = convertUnitLogic(pid, enrichedUnit, targetUnit.name, qty, baseUnit, unitNameMap, conversionMap);
                    const targetKeyWh = `${pid}_${wNorm}_TARGET_${targetUnitId}${affixSuffix}`;
                    const targetKeyAll = `${pid}_TARGET_${targetUnitId}${affixSuffix}`;
                    lotTotalsMap.set(targetKeyWh, (lotTotalsMap.get(targetKeyWh) || 0) + convertedQty);
                    lotTotalsMap.set(targetKeyAll, (lotTotalsMap.get(targetKeyAll) || 0) + convertedQty);
                }

                const unitVariants = new Set<string>(
                    [
                        canonicalizeUnit(enrichedUnit),
                        canonicalizeUnit(uRaw),
                        enrichedUnit,
                        uRaw
                    ].filter(Boolean)
                );

                unitVariants.forEach(uKey => {
                    const keyWithWh = `${pid}_${wNorm}_${uKey}${affixSuffix}`;
                    lotTotalsMap.set(keyWithWh, (lotTotalsMap.get(keyWithWh) || 0) + qty);
                    const keyOverall = `${pid}_${uKey}${affixSuffix}`;
                    lotTotalsMap.set(keyOverall, (lotTotalsMap.get(keyOverall) || 0) + qty);
                });
            };

            if (lot.lot_items && lot.lot_items.length > 0) {
                lot.lot_items.forEach((item: any) => {
                    const prod = productMap.get(item.product_id);
                    addLotQty(item.product_id, item.quantity, item.unit || prod?.unit || '', item.id || null);
                });
            } else if (lot.product_id) {
                const prod = productMap.get(lot.product_id);
                addLotQty(lot.product_id, lot.quantity, prod?.unit || '', null);
            }
        });

        // Precompute total accounting balance per (productId + warehouse + unit + affixTag) across category splits
        // so that multi-category order items (e.g. -33 and +33 summing to 0) match InventoryReconciliation
        const productUnitAccountingTotals = new Map<string, number>();
        inventoryMap.forEach((entry) => {
            const wNorm = normalizeWarehouseName(entry.warehouse);
            const uCanon = canonicalizeUnit(entry.unit);
            const entryTags = entry.tag ? entry.tag.split(',').map(s => s.trim()).filter(Boolean) : [];
            const affixSuffix = getAffixSuffix(entryTags);
            const groupKey = `${entry.productId}_${wNorm}_${uCanon}${affixSuffix}`;
            productUnitAccountingTotals.set(groupKey, (productUnitAccountingTotals.get(groupKey) || 0) + entry.balance);
        });

        // Calculate KG, lotBalance, and lotDiff for each item
        inventoryMap.forEach((entry, key) => {
            const wNorm = normalizeWarehouseName(entry.warehouse);
            const uCanonDisplay = canonicalizeUnit(entry.unit);
            const uCanonRaw = canonicalizeUnit(entry.unitRaw || entry.unit);
            const uDisplay = entry.unit;
            const uRaw = entry.unitRaw || '';
            const entryTags = entry.tag ? entry.tag.split(',').map(s => s.trim()).filter(Boolean) : [];
            const affixSuffix = getAffixSuffix(entryTags);

            let finalLotQty = 0;
            if (targetUnitId && entry.isUnconvertible !== true && targetUnit) {
                const targetWhQty = lotTotalsMap.get(`${entry.productId}_${wNorm}_TARGET_${targetUnitId}${affixSuffix}`);
                const targetAllQty = (!warehouse || warehouse === 'Tất cả')
                    ? lotTotalsMap.get(`${entry.productId}_TARGET_${targetUnitId}${affixSuffix}`)
                    : undefined;
                finalLotQty = targetWhQty ?? targetAllQty ?? 0;
            } else {
                let physicalQty = lotTotalsMap.get(`${entry.productId}_${wNorm}_${uCanonDisplay}${affixSuffix}`);
                if (physicalQty === undefined) {
                    physicalQty = lotTotalsMap.get(`${entry.productId}_${wNorm}_${uCanonRaw}${affixSuffix}`);
                }
                if (physicalQty === undefined && uRaw) {
                    physicalQty = lotTotalsMap.get(`${entry.productId}_${wNorm}_${uRaw}${affixSuffix}`);
                }
                if (physicalQty === undefined) {
                    physicalQty = lotTotalsMap.get(`${entry.productId}_${wNorm}_${uDisplay}${affixSuffix}`);
                }
                if (physicalQty === undefined && (!warehouse || warehouse === 'Tất cả')) {
                    physicalQty = lotTotalsMap.get(`${entry.productId}_${uCanonDisplay}${affixSuffix}`) ?? lotTotalsMap.get(`${entry.productId}_${uCanonRaw}${affixSuffix}`);
                }
                finalLotQty = physicalQty || 0;
            }

            entry.lotBalance = Math.round((finalLotQty + Number.EPSILON) * 1000) / 1000;

            const groupKey = `${entry.productId}_${wNorm}_${uCanonDisplay}${affixSuffix}`;
            const totalAccountingForProductUnit = productUnitAccountingTotals.get(groupKey) ?? entry.balance;
            entry.lotDiff = Math.round(((entry.lotBalance - totalAccountingForProductUnit) + Number.EPSILON) * 1000) / 1000;

            const prod = productMap.get(entry.productId)
            if (prod) {
                const baseUnitName = prod.unit
                const balanceBase = toBaseAmount(entry.productId, entry.unitRaw || '', entry.balance, baseUnitName, unitNameMap, conversionMap)
                const kgRate = getBaseToKgRate(entry.productId, baseUnitName, unitNameMap, conversionMap)
                if (kgRate !== null) {
                    entry.kg = balanceBase * kgRate
                } else {
                    entry.kg = 0
                }
            } else {
                entry.kg = 0
            }

            // Gắn chi tiết tồn theo Số Lô nếu sản phẩm có ít nhất 1 dòng mang mã lô
            const prodLots = lotBreakdownMap.get(key)
            if (prodLots) {
                const lotList = Array.from(prodLots.values())
                const hasAnyRealLot = lotList.some(l => Boolean(l.lotCode))
                if (hasAnyRealLot) {
                    lotList.sort((a, b) => {
                        if (a.lotCode && !b.lotCode) return -1
                        if (!a.lotCode && b.lotCode) return 1
                        return a.lotCode.localeCompare(b.lotCode)
                    })
                    entry.lotBreakdown = lotList
                }
            }
        })

        // Filter and Sort
        let result = Array.from(inventoryMap.values())
        const matchSearch = (val: string | null | undefined, query: string) => {
            if (!query) return true
            if (!val) return false
            const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim()
            const nVal = normalize(val)
            
            const orParts = query.split(';').map(p => p.trim()).filter(Boolean)
            return orParts.some(orPart => {
                const andParts = orPart.split('&').map(p => p.trim()).filter(Boolean)
                return andParts.every(andPart => {
                    return nVal.includes(normalize(andPart))
                })
            })
        }

        // Helper xác định danh sách đầy đủ categoryId dùng cho tìm kiếm & lọc danh mục:
        // - Nếu dòng phiếu/snapshot không có categoryId hoặc trùng danh mục chính mặc định của sản phẩm,
        //   bao gồm cả các danh mục phụ trong product_category_rel.
        // - Nếu dòng phiếu/snapshot bị ghi đè sang một danh mục khác biệt, giữ đúng danh mục ghi đè đó.
        const getItemCategoryIds = (item: InventoryItem): string[] => {
            const prodCatIds = productCategoryIdsMap.get(item.productId) || []
            const prodPrimaryCid = productPrimaryCategoryMap.get(item.productId) || null
            if (!item.categoryId) return prodCatIds
            if (!prodPrimaryCid || item.categoryId === prodPrimaryCid) {
                return [item.categoryId, ...prodCatIds.filter(id => id !== item.categoryId)]
            }
            return [item.categoryId]
        }

        if (q) {
            result = result.filter(i => {
                const prod = productMap.get(i.productId)
                // Kiểm tra cả danh mục chính trên dòng phiếu lẫn các danh mục phụ của sản phẩm
                const itemCatIds = getItemCategoryIds(i)
                const itemCategoryNames = Array.from(new Set([
                    ...(i.categoryName ? [i.categoryName] : []),
                    ...itemCatIds.map(cid => categoryMap.get(cid) || '').filter(Boolean)
                ]))
                
                // Find lots for this product in this warehouse to check tags/positions
                const relatedLots = (lotsData as any[]).filter(l => l.product_id === i.productId && l.warehouse_name === i.warehouse)
                const tags = relatedLots.flatMap(l => lotToTags.get(l.id) || [])
                const positions = relatedLots.flatMap(l => lotToPositions.get(l.id) || [])

                const rawAliases = (prod as any)?.aliases || (prod as any)?.short_name
                const checkAlias = rawAliases ? (
                    matchSearch(rawAliases, q) ||
                    String(rawAliases).split(/[,;]/).some((a: string) => matchSearch(a.trim(), q))
                ) : false
                const checkName = matchSearch(i.productName, q) || matchSearch(i.internalName, q) || checkAlias
                const checkCode = matchSearch(i.productCode, q) || matchSearch(i.internalCode, q) || relatedLots.some(l => matchSearch(l.code, q)) || (i.lotBreakdown || []).some(lb => matchSearch(lb.lotCode, q))
                const checkCategory = itemCategoryNames.some(cn => matchSearch(cn, q))
                const checkTag = matchSearch(i.tag, q) || tags.some(t => matchSearch(t, q)) || (i.lotBreakdown || []).some(lb => matchSearch(lb.lotCode, q))
                const checkPos = positions.some(p => matchSearch(p.code, q))

                if (searchMode === 'name') return checkName
                if (searchMode === 'code') return checkCode
                if (searchMode === 'category') return checkCategory
                if (searchMode === 'tag') return checkTag
                if (searchMode === 'position') return checkPos
                
                return checkName || checkCode || checkCategory || checkTag || checkPos
            })
        }

        // 4. Filter by Category IDs if provided
        const categoryIdsParam = searchParams.get('categoryIds')
        if (categoryIdsParam) {
            const selectedCategoryIds = new Set(categoryIdsParam.split(',').filter(Boolean))
            if (selectedCategoryIds.size > 0) {
                result = result.filter(i => {
                    const itemCatIds = getItemCategoryIds(i)
                    return itemCatIds.some(cid => selectedCategoryIds.has(cid))
                })
            }
        }

        // Sort: Convertible/Normal first, Unconvertible last
        result.sort((a, b) => {
            if (a.isUnconvertible && !b.isUnconvertible) return 1
            if (!a.isUnconvertible && b.isUnconvertible) return -1
            return a.productName.localeCompare(b.productName)
        })

        return NextResponse.json({
            ok: true,
            items: result,
            activePeriod,
            basePeriodUsed: basePeriod,
        })
    } catch (error: any) {
        return NextResponse.json(
            { ok: false, error: error.message },
            { status: 500 }
        )
    }
}
