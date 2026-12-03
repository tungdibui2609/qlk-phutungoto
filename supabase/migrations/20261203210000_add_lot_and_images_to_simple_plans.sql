-- ============================================================================
-- Bổ sung trường Lô sản xuất (production_lot_code) và Hình ảnh phiếu kế hoạch (plan_images)
-- cho bảng simple_production_plans
-- ============================================================================

ALTER TABLE public.simple_production_plans
    ADD COLUMN IF NOT EXISTS production_lot_code text,
    ADD COLUMN IF NOT EXISTS plan_images text[] NOT NULL DEFAULT '{}'::text[];

COMMENT ON COLUMN public.simple_production_plans.production_lot_code IS 'Mã lô sản xuất gắn với kế hoạch (VD: L015DD260-TN)';
COMMENT ON COLUMN public.simple_production_plans.plan_images IS 'Danh sách URL hình ảnh phiếu kế hoạch sản xuất';
