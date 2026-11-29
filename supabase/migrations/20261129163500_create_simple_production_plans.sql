-- ============================================================================
-- Module: Kế hoạch Sản xuất (Tối giản - CSDL độc lập)
-- Module ID: simple_production_plan
-- Không dùng chung bảng với module 1 (production_plans)
-- Chuẩn RLS & Performance Advisors Supabase Local
-- ============================================================================

-- 1. Bảng Kế hoạch sản xuất tối giản
CREATE TABLE IF NOT EXISTS public.simple_production_plans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL DEFAULT public.get_user_company_id(),
    system_code text NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    mode text NOT NULL DEFAULT 'INPUT' CHECK (mode IN ('INPUT', 'OUTPUT', 'HYBRID')),
    status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('DRAFT', 'ACTIVE', 'COMPLETED', 'CANCELLED')),
    notes text,
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by_name text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT simple_production_plans_company_system_code_key UNIQUE (company_id, system_code, code)
);

-- 2. Bảng Sản phẩm trong Kế hoạch (Đầu vào & Đầu ra)
CREATE TABLE IF NOT EXISTS public.simple_production_plan_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL DEFAULT public.get_user_company_id(),
    system_code text NOT NULL,
    plan_id uuid NOT NULL REFERENCES public.simple_production_plans(id) ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('INPUT', 'OUTPUT')),
    product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
    product_sku text,
    product_name text NOT NULL,
    product_alias text,
    unit text NOT NULL DEFAULT 'Kg',
    weight_kg_per_unit numeric(12, 4) NOT NULL DEFAULT 1,
    planned_quantity numeric(14, 3) NOT NULL DEFAULT 0,
    planned_weight_kg numeric(14, 3) NOT NULL DEFAULT 0,
    is_open_quantity boolean NOT NULL DEFAULT false,
    sort_order integer NOT NULL DEFAULT 0,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Indexes cho FK & truy vấn cô lập theo system_code / company_id
CREATE INDEX IF NOT EXISTS idx_simple_prod_plans_company_system
    ON public.simple_production_plans (company_id, system_code, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_simple_prod_plans_created_by
    ON public.simple_production_plans (created_by);

CREATE INDEX IF NOT EXISTS idx_simple_prod_plan_items_plan_id
    ON public.simple_production_plan_items (plan_id, role, sort_order);

CREATE INDEX IF NOT EXISTS idx_simple_prod_plan_items_company_system
    ON public.simple_production_plan_items (company_id, system_code);

CREATE INDEX IF NOT EXISTS idx_simple_prod_plan_items_product_id
    ON public.simple_production_plan_items (product_id);

-- 4. Trigger tự động cập nhật updated_at (có SET search_path chuẩn Advisor)
CREATE OR REPLACE FUNCTION public.set_simple_production_plans_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_simple_production_plans_updated_at ON public.simple_production_plans;
CREATE TRIGGER trg_simple_production_plans_updated_at
    BEFORE UPDATE ON public.simple_production_plans
    FOR EACH ROW
    EXECUTE FUNCTION public.set_simple_production_plans_updated_at();

-- 5. Bật RLS & tạo đúng 4 PERMISSIVE policies mỗi bảng (TO authenticated, không chồng chéo)
ALTER TABLE public.simple_production_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.simple_production_plan_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "simple_prod_plans_select" ON public.simple_production_plans;
DROP POLICY IF EXISTS "simple_prod_plans_insert" ON public.simple_production_plans;
DROP POLICY IF EXISTS "simple_prod_plans_update" ON public.simple_production_plans;
DROP POLICY IF EXISTS "simple_prod_plans_delete" ON public.simple_production_plans;

CREATE POLICY "simple_prod_plans_select"
    ON public.simple_production_plans
    FOR SELECT
    TO authenticated
    USING (company_id = public.get_user_company_id());

CREATE POLICY "simple_prod_plans_insert"
    ON public.simple_production_plans
    FOR INSERT
    TO authenticated
    WITH CHECK (company_id = public.get_user_company_id());

CREATE POLICY "simple_prod_plans_update"
    ON public.simple_production_plans
    FOR UPDATE
    TO authenticated
    USING (company_id = public.get_user_company_id())
    WITH CHECK (company_id = public.get_user_company_id());

CREATE POLICY "simple_prod_plans_delete"
    ON public.simple_production_plans
    FOR DELETE
    TO authenticated
    USING (company_id = public.get_user_company_id());

DROP POLICY IF EXISTS "simple_prod_plan_items_select" ON public.simple_production_plan_items;
DROP POLICY IF EXISTS "simple_prod_plan_items_insert" ON public.simple_production_plan_items;
DROP POLICY IF EXISTS "simple_prod_plan_items_update" ON public.simple_production_plan_items;
DROP POLICY IF EXISTS "simple_prod_plan_items_delete" ON public.simple_production_plan_items;

CREATE POLICY "simple_prod_plan_items_select"
    ON public.simple_production_plan_items
    FOR SELECT
    TO authenticated
    USING (company_id = public.get_user_company_id());

CREATE POLICY "simple_prod_plan_items_insert"
    ON public.simple_production_plan_items
    FOR INSERT
    TO authenticated
    WITH CHECK (company_id = public.get_user_company_id());

CREATE POLICY "simple_prod_plan_items_update"
    ON public.simple_production_plan_items
    FOR UPDATE
    TO authenticated
    USING (company_id = public.get_user_company_id())
    WITH CHECK (company_id = public.get_user_company_id());

CREATE POLICY "simple_prod_plan_items_delete"
    ON public.simple_production_plan_items
    FOR DELETE
    TO authenticated
    USING (company_id = public.get_user_company_id());

-- 6. Đăng ký module mới vào bảng app_modules
INSERT INTO public.app_modules (id, name, description, category, is_basic)
VALUES (
    'simple_production_plan',
    'Kế hoạch Sản xuất',
    'Quản lý kế hoạch sản xuất tối giản: tạo kế hoạch Đầu vào, Đầu ra hoặc Hỗn hợp và danh sách sản phẩm đi kèm (CSDL độc lập).',
    'utility',
    true
)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    category = EXCLUDED.category,
    is_basic = EXCLUDED.is_basic;
