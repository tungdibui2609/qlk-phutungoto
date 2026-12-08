-- ============================================================================
-- Thêm cột lưu ảnh chụp màn hình phiếu GE (1 ảnh / phiếu) cho bảng ge_order_records
-- Module: ge_tracking (Nhập Ge & Xuất Ge)
-- ============================================================================

ALTER TABLE public.ge_order_records
    ADD COLUMN IF NOT EXISTS ge_image_url text;
