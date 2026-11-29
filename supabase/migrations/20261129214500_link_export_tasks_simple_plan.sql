-- ============================================================================
-- Liên kết 2 chiều: Lệnh Xuất Kho (export_tasks) <-> Kế hoạch Sản xuất tối giản (simple_production_plans)
-- 1 Kế hoạch Sản xuất có thể liên kết nhiều Lệnh Xuất Kho
-- ============================================================================

ALTER TABLE public.export_tasks
    ADD COLUMN IF NOT EXISTS simple_plan_id uuid REFERENCES public.simple_production_plans(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_export_tasks_simple_plan_id
    ON public.export_tasks (simple_plan_id)
    WHERE simple_plan_id IS NOT NULL;
