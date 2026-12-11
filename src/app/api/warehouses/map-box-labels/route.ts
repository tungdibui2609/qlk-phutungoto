import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabaseServer'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 1000
const EXCLUDED_LOT_STATUSES = '("exported","Archived","archived","Đã xuất hết cho công trình")'

// Chỉ lấy các trường nhẹ của box_labels.metadata (tránh kéo crop_base64 / photo_base64)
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

const META_KEYS = [
    'stamp_line1', 'stamp_line2', 'scan_type', 'spec', 'shift_group',
    'packaging_date', 'pkg_date', 'raw_material_date', 'production_date',
    'peeling_date', 'inbound_date', 'region', 'pallet_stt', 'product_name',
    'factory', 'production_place', 'special_12_name', 'sku', 'tag',
    'stamp_image_url', 'drive_view_url', 'drive_file_id'
] as const

function normalizeLightBoxLabel(bl: any) {
    const metadata: Record<string, any> = {}
    for (const k of META_KEYS) {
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
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        }

        const boxLabelsByLotId: Record<string, any[]> = {}
        let from = 0
        while (true) {
            const { data, error } = await (supabase.from('box_labels') as any)
                .select(`${BOX_LABELS_LIGHT_SELECT}, lots!inner(system_code, status)`)
                .not('lot_id', 'is', null)
                .eq('lots.system_code', systemCode)
                .not('lots.status', 'in', EXCLUDED_LOT_STATUSES)
                .order('id', { ascending: true })
                .range(from, from + PAGE_SIZE - 1)

            if (error) throw error
            if (!data || data.length === 0) break

            for (const bl of data) {
                if (!bl?.lot_id) continue
                if (!boxLabelsByLotId[bl.lot_id]) {
                    boxLabelsByLotId[bl.lot_id] = []
                }
                boxLabelsByLotId[bl.lot_id].push(normalizeLightBoxLabel(bl))
            }

            if (data.length < PAGE_SIZE) break
            from += PAGE_SIZE
        }

        return NextResponse.json(
            {
                boxLabelsByLotId,
                fetchedAt: Date.now()
            },
            {
                headers: {
                    'Cache-Control': 'private, no-store'
                }
            }
        )
    } catch (error: any) {
        console.error('[API /api/warehouses/map-box-labels] Error:', error)
        const status = error?.code === 'PGRST301' ? 401 : 500
        return NextResponse.json(
            { error: error?.message || 'Lỗi tải box_labels sơ đồ kho.' },
            { status }
        )
    }
}
