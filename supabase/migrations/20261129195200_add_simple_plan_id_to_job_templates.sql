-- ============================================================================
-- Lưu kèm liên kết Kế hoạch Sản xuất vào Công việc mẫu (delivery_job_templates)
-- Khi chọn Mẫu CV để mở ca ngày hôm sau, tự động điền sẵn Kế hoạch Sản xuất đang chạy
-- ============================================================================

ALTER TABLE public.delivery_job_templates
    ADD COLUMN IF NOT EXISTS simple_plan_id uuid REFERENCES public.simple_production_plans(id) ON DELETE SET NULL;
