import { SupabaseClient } from '@supabase/supabase-js'

/**
 * Common aggregation logic used by both Audit and Reconciliation.
 */
export function aggregateLotData(lots: any[]) {
    const totals = new Map<string, number>()

    lots.forEach((lot: any) => {
        const processItem = (pid: string, qty: number, unit: string) => {
            const key = `${pid}_${unit || 'Cái'}`
            totals.set(key, (totals.get(key) || 0) + (qty || 0))
        }

        if (lot.lot_items && lot.lot_items.length > 0) {
            lot.lot_items.forEach((item: any) => {
                if (!item.product_id) return
                processItem(
                    item.product_id,
                    item.quantity,
                    item.unit || item.products?.unit
                )
            })
        } else if (lot.product_id) {
            processItem(
                lot.product_id,
                lot.quantity,
                lot.products?.unit
            )
        }
    })

    // Round to 3 decimal places to eliminate floating point issues (e.g. 14381.200000000003)
    totals.forEach((val, k) => {
        totals.set(k, Math.round((val + Number.EPSILON) * 1000) / 1000)
    })

    return totals
}

/**
 * Aggregates physical inventory from lots and lot_items.
 * Returns a Map where key is `${product_id}_${unit}` and value is total quantity.
 */
export async function getPhysicalInventorySnapshot(
    supabase: SupabaseClient,
    systemCode: string,
    warehouseName?: string
) {
    const lots = await getLotInventoryForReconciliation(supabase, systemCode, warehouseName)
    return aggregateLotData(lots || [])
}

/**
 * Fetches lot-based inventory specifically for reconciliation.
 */
export async function getLotInventoryForReconciliation(
    supabase: SupabaseClient,
    systemType: string,
    warehouseName?: string
) {
    let normalizedSystemType = systemType;
    if (systemType === 'FROZEN' || !systemType) normalizedSystemType = 'KHO_DONG_LANH';
    else if (systemType === 'DRY') normalizedSystemType = 'KHO_VAT_TU_BAO_BI';

    let allData: any[] = []
    let from = 0
    const PAGE_SIZE = 1000

    while (true) {
        let query = supabase
            .from('lots')
            .select(`
                id,
                code,
                product_id,
                quantity,
                warehouse_name,
                is_locked,
                positions!positions_lot_id_fkey(id, code),
                lot_tags (tag, lot_item_id),
                lot_items (
                    id,
                    product_id,
                    quantity,
                    unit,
                    products (name, sku, unit, system_type)
                ),
                products (name, sku, unit, system_type)
            `)
            .eq('status', 'active')
            .eq('system_code', normalizedSystemType)
            .order('id') // Always order for deterministic pagination
            .range(from, from + PAGE_SIZE - 1)

        if (warehouseName && warehouseName !== 'Tất cả') {
            query = query.eq('warehouse_name', warehouseName)
        }

        const { data, error } = await query
        if (error) {
            console.error('Error fetching lot inventory page:', error)
            throw error
        }

        if (!data || data.length === 0) break
        allData = [...allData, ...data]
        if (data.length < PAGE_SIZE) break
        from += PAGE_SIZE
    }

    return allData
}
