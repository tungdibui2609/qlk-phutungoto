-- RPC bắc cầu bảng quy tắc con dấu (stamp_dictionaries.special_12) sang bảng sản phẩm (products)
-- để hỗ trợ gõ tên viết tắt (aliases, internal_code, internal_name, SKU, tên SP) -> gợi ý ra dãy mã Dòng 1.

CREATE OR REPLACE FUNCTION public.get_stamp_product_aliases(
    p_system_code text DEFAULT 'KHO_DONG_LANH'
)
RETURNS TABLE (
    code text,
    rule_name text,
    product_sku text,
    aliases text,
    internal_code text,
    internal_name text,
    product_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
    SELECT DISTINCT ON (sd.code)
        TRIM(sd.code) AS code,
        COALESCE(sd.name, '') AS rule_name,
        COALESCE(sd.product_sku, p.sku, '') AS product_sku,
        COALESCE(p.aliases, '') AS aliases,
        COALESCE(p.internal_code, '') AS internal_code,
        COALESCE(p.internal_name, '') AS internal_name,
        COALESCE(p.name, sd.name, '') AS product_name
    FROM public.stamp_dictionaries sd
    LEFT JOIN public.products p
        ON UPPER(TRIM(p.sku)) = UPPER(TRIM(sd.product_sku))
        AND (p_system_code IS NULL OR p_system_code = '' OR p.system_type IS NULL OR p.system_type = p_system_code)
    WHERE sd.category = 'special_12'
      AND sd.is_active = true
      AND sd.code IS NOT NULL
      AND TRIM(sd.code) <> ''
    ORDER BY sd.code, (CASE WHEN p.aliases IS NOT NULL AND TRIM(p.aliases) <> '' THEN 0 ELSE 1 END);
$$;

GRANT EXECUTE ON FUNCTION public.get_stamp_product_aliases(text) TO anon, authenticated, service_role;
