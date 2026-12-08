-- ============================================================================
-- Hỗ trợ đính kèm nhiều ảnh chụp màn hình phiếu GE trên bảng ge_order_records
-- Đồng bộ sẵn dữ liệu từ ge_image_url (nếu đã có) sang mảng ge_image_urls
-- ============================================================================

ALTER TABLE public.ge_order_records
    ADD COLUMN IF NOT EXISTS ge_image_urls jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE public.ge_order_records
SET ge_image_urls = jsonb_build_array(ge_image_url)
WHERE ge_image_url IS NOT NULL
  AND ge_image_url <> ''
  AND (ge_image_urls IS NULL OR ge_image_urls = '[]'::jsonb);
