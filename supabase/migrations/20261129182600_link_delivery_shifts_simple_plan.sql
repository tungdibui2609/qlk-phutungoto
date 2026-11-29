-- ============================================================================
-- Liên kết 2 chiều: Công việc Số liệu (delivery_shifts) <-> Kế hoạch Sản xuất tối giản (simple_production_plans)
-- 1 Kế hoạch Sản xuất có thể liên kết nhiều Công việc Số liệu (ca/ngày)
-- ============================================================================

ALTER TABLE public.delivery_shifts
    ADD COLUMN IF NOT EXISTS simple_plan_id uuid REFERENCES public.simple_production_plans(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_shifts_simple_plan_id
    ON public.delivery_shifts (simple_plan_id)
    WHERE simple_plan_id IS NOT NULL;
