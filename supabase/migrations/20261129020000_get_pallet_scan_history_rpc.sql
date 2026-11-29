-- RPC siêu nhẹ trả về danh sách lịch sử các Pallet đã gửi lên Server (gom theo pallet_stt),
-- kèm bộ lọc thời gian theo múi giờ Việt Nam (Hôm nay / 3 ngày / 7 ngày / Tất cả)
-- và thông tin người tạo (created_by, created_by_name) + trạng thái duyệt LOT.

CREATE OR REPLACE FUNCTION public.get_pallet_scan_history(
    p_system_code text DEFAULT 'KHO_DONG_LANH',
    p_days integer DEFAULT 1,
    p_limit integer DEFAULT 100
)
RETURNS TABLE (
    pallet_stt text,
    box_count bigint,
    total_weight numeric,
    product_name text,
    pallet_tag text,
    lot_id uuid,
    lot_code text,
    created_by uuid,
    created_by_name text,
    device_platform text,
    created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
    WITH cutoff AS (
        SELECT
            CASE
                WHEN p_days IS NULL OR p_days <= 0 THEN NULL::timestamptz
                ELSE (
                    date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh')
                    - make_interval(days => GREATEST(p_days - 1, 0))
                ) AT TIME ZONE 'Asia/Ho_Chi_Minh'
            END AS since_ts
    ),
    grouped AS (
        SELECT
            UPPER(TRIM(bl.metadata->>'pallet_stt')) AS pallet_stt,
            COUNT(*)::bigint AS box_count,
            COALESCE(SUM(COALESCE(bl.quantity, 0)), 0)::numeric AS total_weight,
            MAX(NULLIF(TRIM(bl.metadata->>'product_name'), '')) AS product_name,
            MAX(COALESCE(NULLIF(TRIM(bl.metadata->>'pallet_tag'), ''), NULLIF(TRIM(bl.metadata->>'tag'), ''))) AS pallet_tag,
            (ARRAY_AGG(bl.lot_id ORDER BY bl.created_at DESC) FILTER (WHERE bl.lot_id IS NOT NULL))[1] AS lot_id,
            (ARRAY_AGG(bl.created_by ORDER BY bl.created_at DESC) FILTER (WHERE bl.created_by IS NOT NULL))[1] AS created_by,
            MAX(NULLIF(TRIM(bl.metadata->>'created_by_name'), '')) AS meta_creator_name,
            MAX(NULLIF(TRIM(bl.metadata->>'device_platform'), '')) AS device_platform,
            MAX(bl.created_at) AS created_at
        FROM public.box_labels bl
        CROSS JOIN cutoff c
        WHERE bl.metadata->>'pallet_stt' IS NOT NULL
          AND TRIM(bl.metadata->>'pallet_stt') <> ''
          AND (p_system_code IS NULL OR p_system_code = '' OR bl.system_code = p_system_code)
          AND (c.since_ts IS NULL OR bl.created_at >= c.since_ts)
        GROUP BY UPPER(TRIM(bl.metadata->>'pallet_stt'))
    )
    SELECT
        g.pallet_stt,
        g.box_count,
        g.total_weight,
        COALESCE(g.product_name, p.name, '') AS product_name,
        g.pallet_tag,
        g.lot_id,
        l.code AS lot_code,
        g.created_by,
        COALESCE(g.meta_creator_name, up.full_name, up.email, 'Không rõ') AS created_by_name,
        g.device_platform,
        g.created_at
    FROM grouped g
    LEFT JOIN public.lots l ON l.id = g.lot_id
    LEFT JOIN public.products p ON p.id = l.product_id
    LEFT JOIN public.user_profiles up ON up.id = g.created_by
    ORDER BY g.created_at DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
$$;

GRANT EXECUTE ON FUNCTION public.get_pallet_scan_history(text, integer, integer) TO anon, authenticated, service_role;
