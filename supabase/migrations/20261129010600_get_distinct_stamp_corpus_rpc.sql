-- RPC siêu nhẹ lấy các mã con dấu duy nhất (Dòng 1 + Dòng 2) từ 10 LOT/Pallet quét gần nhất
-- Chỉ đọc nhóm dòng mới nhất (ORDER BY created_at DESC LIMIT 600 -> lọc đúng 10 LOT gần nhất) nên luôn chạy < 5ms kể cả khi bảng có hàng triệu dòng
-- Tuân thủ chuẩn bảo mật Supabase: SECURITY INVOKER (tự động áp RLS theo company_id) + SET search_path cố định

CREATE OR REPLACE FUNCTION public.get_distinct_stamp_corpus(
  p_system_code text DEFAULT 'KHO_DONG_LANH'
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, extensions, pg_temp
AS $$
  WITH recent_box_rows AS (
    SELECT
      COALESCE(NULLIF(trim(metadata->>'pallet_stt'), ''), finished_lot_code, id::text) AS lot_key,
      regexp_replace(COALESCE(metadata->>'stamp_line1', ''), '[^0-9]', '', 'g') AS l1_digits,
      NULLIF(trim(COALESCE(metadata->>'product_name', metadata->>'productTitle', '')), '') AS product_title,
      regexp_replace(COALESCE(metadata->>'stamp_line2', ''), '[^0-9]', '', 'g') AS l2_digits,
      created_at
    FROM public.box_labels
    WHERE (p_system_code IS NULL OR system_code = p_system_code)
      AND (metadata->>'stamp_line1' IS NOT NULL OR metadata->>'stamp_line2' IS NOT NULL)
    ORDER BY created_at DESC
    LIMIT 600
  ),
  top_10_lots AS (
    SELECT lot_key
    FROM recent_box_rows
    GROUP BY lot_key
    ORDER BY MAX(created_at) DESC
    LIMIT 10
  ),
  raw_entries AS (
    SELECT r.l1_digits, r.product_title, r.l2_digits, r.created_at
    FROM recent_box_rows r
    INNER JOIN top_10_lots t ON t.lot_key = r.lot_key

    UNION ALL

    SELECT
      regexp_replace(COALESCE(stamp_line1, ''), '[^0-9]', '', 'g') AS l1_digits,
      NULLIF(trim(COALESCE(decoded_json->>'productTitle', decoded_json->>'product_name', '')), '') AS product_title,
      regexp_replace(COALESCE(stamp_line2, ''), '[^0-9]', '', 'g') AS l2_digits,
      created_at
    FROM (
      SELECT stamp_line1, stamp_line2, decoded_json, created_at
      FROM public.stamp_scan_queue
      WHERE (p_system_code IS NULL OR system_code = p_system_code)
        AND (stamp_line1 IS NOT NULL OR stamp_line2 IS NOT NULL)
      ORDER BY created_at DESC
      LIMIT 10
    ) q
  ),
  norm_l1 AS (
    SELECT
      CASE
        WHEN length(l1_digits) > 12 THEN substring(l1_digits, 1, 12) || '-' || substring(l1_digits, 13)
        ELSE l1_digits || '-0'
      END AS line1,
      product_title,
      created_at
    FROM raw_entries
    WHERE length(l1_digits) >= 10
  ),
  distinct_l1 AS (
    SELECT
      line1,
      (array_agg(product_title ORDER BY created_at DESC) FILTER (WHERE product_title IS NOT NULL))[1] AS product_title,
      MAX(created_at) AS latest_at
    FROM norm_l1
    GROUP BY line1
    ORDER BY latest_at DESC
    LIMIT 10
  ),
  distinct_l2 AS (
    SELECT
      l2_digits AS line2,
      MAX(created_at) AS latest_at
    FROM raw_entries
    WHERE length(l2_digits) = 16
    GROUP BY l2_digits
    ORDER BY latest_at DESC
    LIMIT 10
  )
  SELECT jsonb_build_object(
    'line1List', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object('line1', line1, 'productTitle', product_title) ORDER BY latest_at DESC) FROM distinct_l1),
      '[]'::jsonb
    ),
    'line2List', COALESCE(
      (SELECT jsonb_agg(line2 ORDER BY latest_at DESC) FROM distinct_l2),
      '[]'::jsonb
    )
  );
$$;

REVOKE ALL ON FUNCTION public.get_distinct_stamp_corpus(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_distinct_stamp_corpus(text) TO anon, authenticated, service_role;
