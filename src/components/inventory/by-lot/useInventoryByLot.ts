import { useState, useEffect, useMemo } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { useSystem } from '@/contexts/SystemContext'
import { useUnitConversion } from '@/hooks/useUnitConversion'
import { normalizeSearchString, advancedMatchSearch } from '@/lib/searchUtils'
import { groupWarehouseData } from '@/lib/warehouseUtils'
import { resolveCategories } from '@/lib/productCategory'
import { 
    normalizeUnit, 
    canonicalizeUnit,
    isKg, 
    extractWeightFromName,
    MAIN_PACKAGE_UNITS 
} from '@/lib/unitConversion'
import { fetchAffixTagSet, resolveDisplayProductName, buildAffixedGroupKey } from '@/lib/productNameResolver'

interface ProductInfo {
    name: string
    unit: string
    product_code?: string
    sku: string
    system_type: string
    category_id?: string | null
    product_category_rel?: { category_id: string; is_primary?: boolean | null }[]
}

export interface Lot {
    id: string
    code: string
    product_id: string | null
    quantity: number | null
    status: string | null
    warehouse_name: string | null
    created_at: string
    lot_items?: any[]
    products?: ProductInfo | null
    suppliers?: { name: string } | null
    positions?: { id: string, code: string }[]
    lot_tags?: { tag: string, lot_item_id: string | null }[]
    production_code?: string | null
    batch_code?: string | null
    productions?: { code: string } | null
    is_locked?: boolean | null
    inbound_date?: string | null
    production_date?: string | null
    packaging_date?: string | null
}

export interface GroupedProduct {
    key: string
    productSku: string
    productCode: string
    productName: string
    unit: string
    totalQuantity: number
    variants: Map<string, number>
    lotCodes: string[]
    categoryIds: string[]
}

export function useInventoryByLot(
    units: any[],
    externalFilters?: {
        searchTerm?: string
        searchMode?: 'all' | 'name' | 'code' | 'tag' | 'position' | 'category'
        selectedBranch?: string
        selectedCategoryIds?: string[]
        targetUnitId?: string | null
        selectedZoneId?: string | null
        lockFilter?: 'all' | 'unlocked' | 'locked'
        positionFilter?: 'all' | 'has_position' | 'no_position'
        includeClosedLoose?: boolean
        viewMode?: 'lot' | 'month'
        dateFrom?: string
        dateTo?: string
        enabled?: boolean
    }
) {
    const enabled = externalFilters?.enabled !== undefined ? externalFilters.enabled : true
    const [lots, setLots] = useState<Lot[]>([])
    const [affixTagSet, setAffixTagSet] = useState<Set<string>>(new Set())
    const [loading, setLoading] = useState(enabled)
    const [internalSearchTerm, setInternalSearchTerm] = useState('')
    const [internalBranch, setInternalBranch] = useState('Tất cả')
    const [internalSelectedZoneId, setInternalSelectedZoneId] = useState<string | null>(null)
    const [internalTargetUnitId, setInternalTargetUnitId] = useState<string | null>(null)
    const [internalLockFilter, setInternalLockFilter] = useState<'all' | 'unlocked' | 'locked'>('unlocked')
    const [internalPositionFilter, setInternalPositionFilter] = useState<'all' | 'has_position' | 'no_position'>('has_position')
    const [internalViewMode, setInternalViewMode] = useState<'lot' | 'month'>('lot')
    
    // Sync with external filters if provided
    const searchTerm = externalFilters?.searchTerm !== undefined ? externalFilters.searchTerm : internalSearchTerm
    const searchMode = externalFilters?.searchMode || 'all'
    const setSearchTerm = externalFilters?.searchTerm !== undefined ? (() => {}) : setInternalSearchTerm
    
    const selectedBranch = externalFilters?.selectedBranch !== undefined ? externalFilters.selectedBranch : internalBranch
    const setSelectedBranch = externalFilters?.selectedBranch !== undefined ? (() => {}) : setInternalBranch

    const targetUnitId = externalFilters?.targetUnitId !== undefined ? externalFilters.targetUnitId : internalTargetUnitId
    const setTargetUnitId = externalFilters?.targetUnitId !== undefined ? (() => {}) : setInternalTargetUnitId

    const selectedZoneId = externalFilters?.selectedZoneId !== undefined ? externalFilters.selectedZoneId : internalSelectedZoneId
    const setSelectedZoneId = externalFilters?.selectedZoneId !== undefined ? (() => {}) : setInternalSelectedZoneId

    const lockFilter = externalFilters?.lockFilter !== undefined ? externalFilters.lockFilter : internalLockFilter
    const setLockFilter = externalFilters?.lockFilter !== undefined ? (() => {}) : setInternalLockFilter

    const positionFilter = externalFilters?.positionFilter !== undefined ? externalFilters.positionFilter : internalPositionFilter
    const setPositionFilter = externalFilters?.positionFilter !== undefined ? (() => {}) : setInternalPositionFilter

    const [loosePositionsMap, setLoosePositionsMap] = useState<Record<string, any>>({})
    const [internalIncludeClosedLoose, setInternalIncludeClosedLoose] = useState<boolean>(false)
    const includeClosedLoose = externalFilters?.includeClosedLoose !== undefined ? externalFilters.includeClosedLoose : internalIncludeClosedLoose
    const setIncludeClosedLoose = externalFilters?.includeClosedLoose !== undefined ? (() => {}) : setInternalIncludeClosedLoose

    const viewMode = externalFilters?.viewMode !== undefined ? externalFilters.viewMode : internalViewMode
    const setViewMode = externalFilters?.viewMode !== undefined ? (() => {}) : setInternalViewMode

    const dateFrom = externalFilters?.dateFrom !== undefined ? externalFilters.dateFrom : ''
    const dateTo = externalFilters?.dateTo !== undefined ? externalFilters.dateTo : ''

    const selectedCategoryIds = externalFilters?.selectedCategoryIds || []
    const [branches, setBranches] = useState<{ id: string, name: string, is_default?: boolean }[]>([])
    const [allZones, setAllZones] = useState<any[]>([])
    const [rawZones, setRawZones] = useState<any[]>([])
    const [rawPositions, setRawPositions] = useState<any[]>([])
    const [posToZoneMap, setPosToZoneMap] = useState<Record<string, string>>({})
    const [zoneHierarchy, setZoneHierarchy] = useState<Record<string, string | null>>({})
    const [expandedProducts, setExpandedProducts] = useState<Set<string>>(new Set())
    const [categoryMap, setCategoryMap] = useState<Record<string, string>>({})

    const { systemType } = useSystem()
    const { convertUnit, unitNameMap, conversionMap } = useUnitConversion()

    useEffect(() => {
        if (!enabled) {
            setLoading(false)
            return
        }

        setSelectedZoneId(null)
        fetchBranches()
        fetchLots()

        // Real-time Subscription: Listen for changes in positions with debounce
        let posDebounceTimer: NodeJS.Timeout | null = null
        const channel = supabase
            .channel('inventory-by-lot-positions')
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'positions'
                },
                () => {
                    if (posDebounceTimer) clearTimeout(posDebounceTimer)
                    posDebounceTimer = setTimeout(() => {
                        fetchLots(false)
                    }, 600)
                }
            )
            .subscribe()

        return () => {
            if (posDebounceTimer) clearTimeout(posDebounceTimer)
            supabase.removeChannel(channel)
        }
    }, [systemType, selectedBranch, enabled])

    async function fetchBranches() {
        const { data, error } = await supabase
            .from('branches')
            .select('id, name, is_default')
            .order('is_default', { ascending: false })
            .order('name')

        if (error) {
            console.error('Error fetching branches:', error)
        }
        if (data) {
            setBranches(data as any)
            const branchList = data as any[]
            const defaultBranch = branchList.find(b => b.is_default)
            if (defaultBranch) {
                setSelectedBranch(defaultBranch.name)
            }
        }
    }

    async function fetchLots(showLoading = true) {
        if (showLoading) setLoading(true)

        try {
            const fetchAll = async (tableName: string, selectStr: string = '*', filterFn?: (q: any) => any) => {
                let results: any[] = []
                let from = 0
                const PAGE_SIZE = 1000
                while (true) {
                    let query = supabase
                        .from(tableName as any)
                        .select(selectStr)
                        .order('id', { ascending: true })
                        .range(from, from + PAGE_SIZE - 1)
                    
                    if (filterFn) {
                        query = filterFn(query)
                    }

                    const { data, error } = await query
                    if (error) throw error
                    if (!data || data.length === 0) break
                    results = [...results, ...data]
                    if (data.length < PAGE_SIZE) break
                    from += PAGE_SIZE
                }
                return results
            }

            let sysCode = (systemType || 'FROZEN').trim().toUpperCase()
            if (sysCode === 'FROZEN') sysCode = 'KHO_DONG_LANH'
            else if (sysCode === 'DRY') sysCode = 'KHO_VAT_TU_BAO_BI'

            //@ts-ignore
            const [
                allLots, 
                allLotItems, 
                allProducts, 
                allSuppliers, 
                allTags, 
                allLotPositions,
                allZonePositions,
                allCatRels,
                allZonesData,
                allCategories,
                allProductionLots,
                sysRes,
                loadedAffixTags
            ] = await Promise.all([
                fetchAll('lots', '*, productions(code)', (q: any) => q.eq('system_code', sysCode).eq('status', 'active')),
                fetchAll('lot_items', 'id, lot_id, product_id, quantity, unit, initial_quantity, category_id'),
                fetchAll('products', '*', (q: any) => q.or(`system_code.eq.${sysCode},system_type.eq.${sysCode}`)),
                fetchAll('suppliers', 'id, name'),
                fetchAll('lot_tags', 'tag, lot_id, lot_item_id'),
                fetchAll('positions', 'id, code, lot_id', (q: any) => q.eq('system_type', sysCode)),
                fetchAll('zone_positions', 'position_id, zone_id'),
                fetchAll('product_category_rel', 'product_id, category_id, is_primary'),
                fetchAll('zones', '*', (q: any) => q.eq('system_type', sysCode)),
                fetchAll('categories', 'id, name'),
                fetchAll('production_lots', 'id, lot_code, production_date'),
                supabase.from('systems' as any).select('modules').eq('code', sysCode).single(),
                fetchAffixTagSet(supabase, sysCode)
            ])

            setAffixTagSet(loadedAffixTags)

            const lPos = ((((sysRes as any)?.data as any)?.modules as any)?.loose_positions || {}) as Record<string, any>
            setLoosePositionsMap(lPos)


            const productionLotDateMap = new Map<string, string>()
            if (allProductionLots) {
                allProductionLots.forEach((pl: any) => {
                    if (pl.production_date) {
                        productionLotDateMap.set(pl.id, pl.production_date)
                    }
                })
            }

            const cMap: Record<string, string> = {}
            allCategories.forEach((c: any) => cMap[c.id] = c.name)
            setCategoryMap(cMap)

            const productMap = new Map()
            const prodToCatRelMap = new Map()
            allCatRels.forEach((rel: any) => {
                if (!prodToCatRelMap.has(rel.product_id)) prodToCatRelMap.set(rel.product_id, [])
                prodToCatRelMap.get(rel.product_id).push({ category_id: rel.category_id, is_primary: rel.is_primary })
            })

            allProducts.forEach((p: any) => {
                productMap.set(p.id, {
                    ...p,
                    product_code: p.id,
                    product_category_rel: prodToCatRelMap.get(p.id) || []
                })
            })
            
            const supplierMap = new Map()
            allSuppliers.forEach((s: any) => supplierMap.set(s.id, s))

            const lotItemsMap = new Map()
            allLotItems.forEach((item: any) => {
                if (!lotItemsMap.has(item.lot_id)) lotItemsMap.set(item.lot_id, [])
                const prod = productMap.get(item.product_id)
                lotItemsMap.get(item.lot_id).push({
                    ...item,
                    products: prod || null
                })
            })

            const lotTagsMap = new Map()
            allTags.forEach((t: any) => {
                if (!lotTagsMap.has(t.lot_id)) lotTagsMap.set(t.lot_id, [])
                lotTagsMap.get(t.lot_id).push(t)
            })

            const lotPositionsMap = new Map()
            allLotPositions.forEach((p: any) => {
                if (p.lot_id) {
                    if (!lotPositionsMap.has(p.lot_id)) lotPositionsMap.set(p.lot_id, [])
                    lotPositionsMap.get(p.lot_id).push(p)
                }
            })

            const pToZMap: Record<string, string> = {}
            allZonePositions.forEach((zp: any) => {
                pToZMap[zp.position_id] = zp.zone_id
            })
            setPosToZoneMap(pToZMap)

            const allPositionsWithZones = allLotPositions.map((p: any) => ({
                ...p,
                zone_id: pToZMap[p.id] || null
            }))
            
            const { zones: groupedZones } = groupWarehouseData(allZonesData, allPositionsWithZones)
            setAllZones(groupedZones)
            setRawZones(allZonesData)
            setRawPositions(allPositionsWithZones)
            
            const hierarchy: Record<string, string | null> = {}
            allZonesData.forEach((z: any) => {
                hierarchy[z.id] = z.parent_id
            })
            setZoneHierarchy(hierarchy)

            const assembled = allLots
                .filter((lot: any) => lot.status === 'active')
                .map((lot: any) => {
                    const prod = productMap.get(lot.product_id)
                    return {
                        ...lot,
                        products: prod || null,
                        suppliers: supplierMap.get(lot.supplier_id) || null,
                        lot_items: lotItemsMap.get(lot.id) || [],
                        lot_tags: lotTagsMap.get(lot.id) || [],
                        positions: lotPositionsMap.get(lot.id) || [],
                        production_date: lot.production_lot_id ? productionLotDateMap.get(lot.production_lot_id) : null
                    }
                })

            const filtered = assembled.filter((lot: any) => {
                if (sysCode && lot.system_code && lot.system_code.toUpperCase() !== sysCode) return false
                if (selectedBranch && selectedBranch !== "Tất cả") {
                    const lotWarehouse = (lot.warehouse_name || '').trim()
                    const targetBranch = selectedBranch.trim()
                    if (lotWarehouse !== targetBranch) return false
                }
                return true
            })
            setLots(filtered as any)
        } catch (err: any) {
            console.error('Error in fetchLots:', err)
            alert('Lỗi tải dữ liệu tồn kho: ' + (err.message || 'Unknown error'))
        } finally {
            setLoading(false)
        }
    }

    const groupedInventory = useMemo(() => {
        const searchVal = searchTerm || ''
        
        // Danh mục gán trên dòng LOT thắng tuyệt đối; chỉ suy từ sản phẩm khi dòng chưa được gán
        const getCatNames = (p: any, lineCategoryId?: string | null) => resolveCategories(p, lineCategoryId, categoryMap).names

        const getCatIds = (p: any, lineCategoryId?: string | null) => resolveCategories(p, lineCategoryId).ids

        const getSearchable = (p: any, l: any, mode: string, lineCategoryId?: string | null) => {
            const res: string[] = []
            if (mode === 'all' || mode === 'code') {
                if (l.code) res.push(l.code)
                if (p?.sku) res.push(p.sku)
                if (p?.internal_code) res.push(p.internal_code)
            }
            if (mode === 'all' || mode === 'name') {
                if (p?.name) {
                    res.push(p.name)
                    const tags = l.lot_tags?.map((t: any) => t.tag) || []
                    const affName = resolveDisplayProductName(p.name, tags, affixTagSet)
                    if (affName !== p.name) res.push(affName)
                }
                if (p?.internal_name) res.push(p.internal_name)
                const rawAliases = p?.aliases || p?.short_name
                if (rawAliases) {
                    String(rawAliases).split(/[,;]/).forEach((a: string) => {
                        const tr = a.trim()
                        if (tr) res.push(tr)
                    })
                }
            }
            if (mode === 'all' || mode === 'tag') {
                l.lot_tags?.forEach((t: any) => res.push(t.tag))
            }
            if (mode === 'all' || mode === 'position') {
                l.positions?.forEach((pos: any) => res.push(pos.code))
            }
            if (mode === 'all' || mode === 'category') {
                getCatNames(p, lineCategoryId).forEach(cn => res.push(cn))
            }
            if (mode === 'all') {
                if (l.suppliers?.name) res.push(l.suppliers.name)
                if (l.notes) res.push(l.notes)
                if (l.warehouse_name) res.push(l.warehouse_name)
            }
            return res
        }

        const { virtualToRealMap } = groupWarehouseData(rawZones, rawPositions)

        // Optimization: Pre-calculate all allowed real IDs for the selected zone
        const allAllowedRealIds = new Set<string>()
        if (selectedZoneId) {
            const resolveRealIds = (id: string): string[] => {
                const mapped = virtualToRealMap?.get(id)
                return mapped ? mapped : [id]
            }

            const baseRealIds = resolveRealIds(selectedZoneId)
            
            baseRealIds.forEach(rid => {
                allAllowedRealIds.add(rid)
                const descendants = (parentId: string) => {
                    const children = rawZones.filter((z: any) => z.parent_id === parentId)
                    children.forEach((c: any) => {
                        allAllowedRealIds.add(c.id)
                        descendants(c.id)
                    })
                }
                descendants(rid)
            })
        }

        const fromTime = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null
        const toTime = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null

        const filteredLots = lots.filter(lot => {
            if (lockFilter === 'locked') {
                if (!lot.is_locked) return false
            } else if (lockFilter === 'unlocked') {
                if (lot.is_locked) return false
            }

            if (positionFilter === 'has_position') {
                const hasPos = Array.isArray(lot.positions) && lot.positions.length > 0
                if (!hasPos) return false
            } else if (positionFilter === 'no_position') {
                const hasPos = Array.isArray(lot.positions) && lot.positions.length > 0
                if (hasPos) return false
            }

            // Exclude lots in closed loose positions unless includeClosedLoose is true
            if (!includeClosedLoose && Array.isArray(lot.positions) && lot.positions.length > 0) {
                const hasClosedLoose = lot.positions.some((p: any) => {
                    const cfg = loosePositionsMap[p.id]
                    return cfg && cfg.isClosed
                })
                if (hasClosedLoose) return false
            }

            if (fromTime || toTime) {
                const lotDateRaw = lot.inbound_date || lot.created_at || lot.production_date || lot.packaging_date
                if (!lotDateRaw) return false

                let lotTime: number | null = null
                let str = String(lotDateRaw).trim()
                if (str.length === 10 && str.includes('-')) {
                    str += 'T00:00:00'
                }
                const d = new Date(str)
                if (!isNaN(d.getTime())) {
                    lotTime = d.getTime()
                }

                if (lotTime !== null) {
                    if (fromTime && lotTime < fromTime) return false
                    if (toTime && lotTime > toTime) return false
                }
            }

            if (selectedZoneId) {
                const matchesZone = lot.positions?.some((p: any) => {
                    const zId = posToZoneMap[p.id]
                    return zId && allAllowedRealIds.has(zId)
                })
                if (!matchesZone) return false
            }
            if (selectedCategoryIds.length > 0) {
                const hasItems = lot.lot_items && lot.lot_items.length > 0
                if (hasItems) {
                    const matchesItemCategory = lot.lot_items!.some(item =>
                        getCatIds(item.products, item.category_id).some(id => selectedCategoryIds.includes(id))
                    )
                    if (!matchesItemCategory) return false
                } else {
                    const lotCatIds = getCatIds(lot.products)
                    const matchesCategory = lotCatIds.some(id => selectedCategoryIds.includes(id))
                    if (!matchesCategory) return false
                }
            }
            if (!searchVal) return true
            const matchInLot = advancedMatchSearch(getSearchable(lot.products, lot, searchMode), searchVal)
            const matchInItems = lot.lot_items?.some(item => advancedMatchSearch(getSearchable(item.products, lot, searchMode, item.category_id), searchVal))
            return matchInLot || matchInItems
        })

        const groups = new Map<string, GroupedProduct>()

        filteredLots.forEach(lot => {
            const processItem = (
                sku: string,
                name: string,
                unit: string,
                qty: number,
                itemId: string | null,
                productId: string | null,
                baseUnit: string | null,
                categoryId: string | null,
                productCategoryRel?: { category_id: string; is_primary?: boolean | null }[],
                lineCategoryId?: string | null
            ) => {
                const primaryCategoryId = lineCategoryId || categoryId || ''

                const catIds: string[] = getCatIds(
                    { category_id: categoryId, product_category_rel: productCategoryRel },
                    lineCategoryId
                )

                if (selectedCategoryIds.length > 0 && !catIds.some(id => selectedCategoryIds.includes(id))) {
                    return
                }

                if (searchVal) {
                    const itemSearchVals = getSearchable(productCategoryRel ? { name, sku, category_id: categoryId, product_category_rel: productCategoryRel } : { name, sku, category_id: categoryId }, lot, searchMode, lineCategoryId)
                    if (!advancedMatchSearch(itemSearchVals, searchVal)) return
                }

                let displayQty = qty
                let displayUnit = unit
                let key = `${sku}__${canonicalizeUnit(unit)}__${primaryCategoryId}`
                let isUnconvertible = false

                const targetUnit = targetUnitId ? units.find(u => u.id === targetUnitId) : null
                const isTargetKg = targetUnit && isKg(targetUnit.name)
                const hasWeightSuffix = extractWeightFromName(unit) !== null

                const isConvertible = targetUnitId && productId && baseUnit && (
                    baseUnit.toLowerCase() === targetUnit?.name?.toLowerCase() ||
                    conversionMap.get(productId)?.has(targetUnitId) ||
                    (isTargetKg && hasWeightSuffix)
                )

                if (targetUnitId && isConvertible) {
                    const rate = conversionMap.get(productId)?.get(targetUnitId)
                    const suffix = (rate && rate > 1 && !targetUnit!.name.includes('(') && isKg(baseUnit)) ? ` (${rate}kg)` : ''
                    displayUnit = targetUnit!.name + suffix
                    displayQty = convertUnit(productId, unit, targetUnit!.name, qty, baseUnit)
                    key = `${sku}__${targetUnitId}__${primaryCategoryId}`
                } else if (targetUnitId) {
                    key = `${sku}__${canonicalizeUnit(unit)}__UNCONVERTIBLE__${primaryCategoryId}`
                    isUnconvertible = true
                }
                
                if (!displayUnit.includes('(')) {
                    const normU = normalizeUnit(displayUnit)
                    const productRates = productId ? conversionMap.get(productId) : null
                    let rate = undefined

                    if (productRates) {
                        // Find a unit ID that matches the display name AND has a rule for this product
                        const matchingUnit = units.find(u => {
                            const n = normalizeUnit(u.name)
                            return (n === normU || n.replace(/\s*\([^)]*\)/, '').trim() === normU) && productRates.has(u.id)
                        })
                        if (matchingUnit) {
                            rate = productRates.get(matchingUnit.id)
                        }
                    }

                    if (rate && rate > 1 && isKg(baseUnit)) {
                        displayUnit = displayUnit + ` (${rate}kg)`
                    }
                }

                let tags: string[] = []
                if (lot.lot_tags) {
                    const itemTags = lot.lot_tags.filter(t => t.lot_item_id === itemId).map(t => t.tag)
                    const generalTags = lot.lot_tags.filter(t => !t.lot_item_id).map(t => t.tag)
                    tags = [...new Set([...itemTags, ...generalTags])]
                }

                // Gắn kèm mã phụ vào tên sản phẩm nếu tag có cờ append_to_product_name = true
                const resolvedProductName = resolveDisplayProductName(name, tags, affixTagSet)
                key = buildAffixedGroupKey(key, tags, affixTagSet)

                if (!groups.has(key)) {
                    groups.set(key, {
                        key,
                        productSku: sku,
                        productCode: sku,
                        productName: resolvedProductName,
                        unit: displayUnit,
                        totalQuantity: 0,
                        variants: new Map(),
                        lotCodes: [],
                        categoryIds: catIds
                    })
                }
                const group = groups.get(key)!
                group.totalQuantity += displayQty
                if (!group.lotCodes.includes(lot.code)) group.lotCodes.push(lot.code)
                
                catIds.forEach(cid => {
                    if (!group.categoryIds.includes(cid)) group.categoryIds.push(cid)
                })
                
                const sxCode = lot.production_code || lot.batch_code || lot.productions?.code;
                if (sxCode) {
                    tags.push(`LSX: ${sxCode}`)
                }
                tags = tags.sort()

                const rawDate = lot.inbound_date || lot.production_date || lot.packaging_date || lot.created_at;
                let monthStr = 'Không xác định';
                if (rawDate) {
                    try {
                        const dateObj = new Date(rawDate);
                        if (!isNaN(dateObj.getTime())) {
                            monthStr = `Tháng ${String(dateObj.getMonth() + 1).padStart(2, '0')}/${dateObj.getFullYear()}`;
                        }
                    } catch (e) {
                        console.error('Error parsing date:', e);
                    }
                }

                const compositeTag = tags.length > 0 ? tags.join('; ') : 'Không có mã phụ'
                const finalTag = viewMode === 'month' ? `${monthStr}__${compositeTag}` : compositeTag
                const currentVariantQty = group.variants.get(finalTag) || 0
                group.variants.set(finalTag, currentVariantQty + displayQty)
            }

            if (lot.lot_items && lot.lot_items.length > 0) {
                lot.lot_items.forEach(item => {
                    if (item.products) {
                        processItem(
                            item.products.sku,
                            item.products.name,
                            item.unit || item.products.unit,
                            item.quantity || 0,
                            item.id,
                            item.product_id,
                            item.products.unit,
                            item.products.category_id ?? null,
                            item.products.product_category_rel,
                            item.category_id ?? null
                        )
                    }
                })
            } else if (lot.products) {
                 processItem(
                     lot.products.sku,
                     lot.products.name,
                     lot.products.unit,
                     lot.quantity || 0,
                     null,
                     lot.product_id,
                     lot.products.unit,
                     lot.products.category_id ?? null,
                     lot.products.product_category_rel
                 )
             }
        })

        return Array.from(groups.values()).sort((a, b) => a.productSku.localeCompare(b.productSku))

    }, [lots, searchTerm, searchMode, targetUnitId, unitNameMap, conversionMap, units, convertUnit, selectedZoneId, posToZoneMap, zoneHierarchy, categoryMap, selectedCategoryIds, rawZones, rawPositions, lockFilter, positionFilter, includeClosedLoose, loosePositionsMap, viewMode, dateFrom, dateTo])

    const toggleExpand = (key: string) => {
        const newSet = new Set(expandedProducts)
        if (newSet.has(key)) newSet.delete(key)
        else newSet.add(key)
        setExpandedProducts(newSet)
    }

    return {
        lots,
        loading,
        searchTerm,
        searchMode,
        setSearchTerm,
        selectedBranch,
        setSelectedBranch,
        selectedZoneId,
        setSelectedZoneId,
        lockFilter,
        setLockFilter,
        positionFilter,
        setPositionFilter,
        includeClosedLoose,
        setIncludeClosedLoose,
        loosePositionsMap,
        viewMode,
        setViewMode,
        allZones,
        targetUnitId,
        setTargetUnitId,
        branches,
        groupedInventory,
        expandedProducts,
        toggleExpand,
        systemType,
        categoryMap
    }
}
