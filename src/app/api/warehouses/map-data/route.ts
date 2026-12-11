import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabaseServer'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 1000
const IN_BATCH_SIZE = 200
const EXCLUDED_LOT_STATUSES = '("exported","Archived","archived","Đã xuất hết cho công trình")'

async function fetchAllPaged<T = any>(
    buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>
): Promise<T[]> {
    const all: T[] = []
    let from = 0
    while (true) {
        const { data, error } = await buildQuery(from, from + PAGE_SIZE - 1)
        if (error) throw error
        if (!data || data.length === 0) break
        all.push(...data)
        if (data.length < PAGE_SIZE) break
        from += PAGE_SIZE
    }
    return all
}

async function fetchByIdsBatched<T = any>(
    ids: string[],
    buildQuery: (batch: string[]) => PromiseLike<{ data: T[] | null; error: any }>
): Promise<T[]> {
    if (ids.length === 0) return []
    const batches: string[][] = []
    for (let i = 0; i < ids.length; i += IN_BATCH_SIZE) {
        batches.push(ids.slice(i, i + IN_BATCH_SIZE))
    }
    const results = await Promise.all(
        batches.map(async (batch) => {
            const { data, error } = await buildQuery(batch)
            if (error) throw error
            return data || []
        })
    )
    return results.flat()
}

export async function GET(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url)
        const systemCode = searchParams.get('systemCode')?.trim()
        if (!systemCode) {
            return NextResponse.json({ error: 'Missing systemCode' }, { status: 400 })
        }

        const supabase = await createServerSupabaseClient()
        const { data: { user }, error: authError } = await supabase.auth.getUser()
        if (authError || !user) {
            return NextResponse.json(
                { error: 'Phiên đăng nhập hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.' },
                { status: 401 }
            )
        }

        // Gọi song song toàn bộ dữ liệu chính từ Supabase Local (127.0.0.1:64321, <1ms RTT)
        // Bảo toàn 100% RLS + company_id theo session user và cô lập theo systemCode
        const [positionsRaw, zonesRaw, zonePositionsRaw, layoutsRaw, lotsRaw, pendingExportsRes] = await Promise.all([
            fetchAllPaged((from, to) =>
                (supabase.from('positions') as any)
                    .select('id, code, display_order, batch_name, lot_id, system_type')
                    .eq('system_type', systemCode)
                    .order('code', { ascending: true })
                    .order('id', { ascending: true })
                    .range(from, to)
            ),
            fetchAllPaged((from, to) =>
                (supabase.from('zones') as any)
                    .select('id, code, name, parent_id, level, system_type, is_hall, display_order, is_virtual')
                    .eq('system_type', systemCode)
                    .order('level', { ascending: true })
                    .order('code', { ascending: true })
                    .order('id', { ascending: true })
                    .range(from, to)
            ),
            fetchAllPaged((from, to) =>
                (supabase.from('zone_positions') as any)
                    .select('zone_id, position_id, positions!inner(system_type)')
                    .eq('positions.system_type', systemCode)
                    .order('zone_id', { ascending: true })
                    .order('position_id', { ascending: true })
                    .range(from, to)
            ),
            fetchAllPaged((from, to) =>
                (supabase.from('zone_layouts') as any)
                    .select('id, zone_id, position_columns, cell_width, cell_height, child_layout, child_columns, child_width, collapsible, display_type, alternating_rows, header_color, header_text_color, zones!inner(system_type)')
                    .eq('zones.system_type', systemCode)
                    .order('id', { ascending: true })
                    .range(from, to)
            ),
            fetchAllPaged((from, to) =>
                (supabase.from('lots') as any)
                    .select('id, code, status, quantity, inbound_date, created_at, daily_seq, peeling_date, packaging_date, raw_material_date, is_locked, system_code, product_id, production_id, production_lot_id, metadata, lot_items(id, product_id, quantity, unit, category_id), lot_tags(tag, lot_item_id)')
                    .eq('system_code', systemCode)
                    .not('status', 'in', EXCLUDED_LOT_STATUSES)
                    .order('id', { ascending: true })
                    .range(from, to)
            ),
            (supabase.from('export_task_items') as any)
                .select('position_id, lot_id, export_tasks!inner(status, system_code)')
                .eq('export_tasks.system_code', systemCode)
                .in('export_tasks.status', ['Pending', 'Processing'])
        ])

        if (pendingExportsRes.error) {
            throw pendingExportsRes.error
        }

        // Thu thập tập product_id & production_id duy nhất để tránh lặp dữ liệu hàng nghìn lần
        const productIdSet = new Set<string>()
        const productionIdSet = new Set<string>()
        for (const l of lotsRaw) {
            if (l.product_id) productIdSet.add(l.product_id)
            if (l.production_id) productionIdSet.add(l.production_id)
            if (Array.isArray(l.lot_items)) {
                for (const item of l.lot_items) {
                    if (item?.product_id) productIdSet.add(item.product_id)
                }
            }
        }

        const [productsList, productionsList] = await Promise.all([
            fetchByIdsBatched(Array.from(productIdSet), (batch) =>
                (supabase.from('products') as any)
                    .select('id, name, unit, sku, internal_code, internal_name, aliases, category_id, categories(id, name), product_category_rel(category_id, is_primary, categories(id, name))')
                    .in('id', batch)
            ),
            fetchByIdsBatched(Array.from(productionIdSet), (batch) =>
                (supabase.from('productions') as any)
                    .select('id, code, name, production_lots(id, lot_code, product_id)')
                    .in('id', batch)
            )
        ])

        const productsById: Record<string, any> = {}
        for (const p of productsList) {
            if (p?.id) productsById[p.id] = p
        }

        const productionsById: Record<string, any> = {}
        for (const pr of productionsList) {
            if (pr?.id) productionsById[pr.id] = pr
        }

        // Gộp zone_positions trực tiếp vào positions để cắt bỏ mảng trung gian
        const zpLookup = new Map<string, string>()
        for (const zp of zonePositionsRaw) {
            if (zp?.position_id && zp?.zone_id) {
                zpLookup.set(zp.position_id, zp.zone_id)
            }
        }

        const positions = positionsRaw.map((pos: any) => ({
            ...pos,
            zone_id: zpLookup.get(pos.id) || null
        }))

        // Loại bỏ trường join phụ `zones` khỏi layouts
        const layouts = layoutsRaw.map((layout: any) => {
            const { zones: _ignored, ...rest } = layout
            return rest
        })

        const pendingExportItems = (pendingExportsRes.data || []).map((item: any) => ({
            position_id: item.position_id || null,
            lot_id: item.lot_id || null
        }))

        return NextResponse.json(
            {
                positions,
                zones: zonesRaw,
                layouts,
                lots: lotsRaw,
                productsById,
                productionsById,
                pendingExportItems,
                fetchedAt: Date.now()
            },
            {
                headers: {
                    'Cache-Control': 'private, no-store'
                }
            }
        )
    } catch (error: any) {
        console.error('[API /api/warehouses/map-data] Error:', error)
        const status = error?.code === 'PGRST301' ? 401 : 500
        return NextResponse.json(
            { error: error?.message || 'Lỗi không xác định khi tải dữ liệu sơ đồ kho.' },
            { status }
        )
    }
}
