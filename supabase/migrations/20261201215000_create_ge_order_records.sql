-- ============================================================================
-- Module: Đối chiếu ERP (Ge) - Nhập Ge & Xuất Ge
-- Module ID: ge_tracking
-- Lưu trữ mã phiếu ERP (GE), trạng thái, chênh lệch và ghi chú theo từng phiếu
-- nhập/xuất mà KHÔNG chỉnh sửa cấu trúc bảng inbound_orders / outbound_orders.
-- Chuẩn RLS & Performance Advisors Supabase Local.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ge_order_records (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL DEFAULT public.get_user_company_id(),
    system_code text NOT NULL,
    direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
    order_id uuid NOT NULL,
    ge_code text,
    ge_status text NOT NULL DEFAULT 'pending' CHECK (ge_status IN ('pending', 'done', 'issue', 'not_required')),
    ge_diff numeric(14, 3),
    ge_note text,
    ge_warehouse text,
    updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_by_name text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ge_order_records_unique_order UNIQUE (company_id, system_code, direction, order_id)
);

-- Indexes tối ưu truy vấn cô lập theo company_id, system_code, direction và FK
-- (UNIQUE constraint ge_order_records_unique_order đã tạo index cho (company_id, system_code, direction, order_id))
CREATE INDEX IF NOT EXISTS idx_ge_order_records_status
    ON public.ge_order_records (company_id, system_code, direction, ge_status);

CREATE INDEX IF NOT EXISTS idx_ge_order_records_updated_by
    ON public.ge_order_records (updated_by);

-- Trigger tự động cập nhật updated_at (có SET search_path chuẩn Advisor)
CREATE OR REPLACE FUNCTION public.set_ge_order_records_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ge_order_records_updated_at ON public.ge_order_records;
CREATE TRIGGER trg_ge_order_records_updated_at
    BEFORE UPDATE ON public.ge_order_records
    FOR EACH ROW
    EXECUTE FUNCTION public.set_ge_order_records_updated_at();

-- Bật RLS & tạo đúng 4 PERMISSIVE policies (TO authenticated, không chồng chéo, bọc SELECT auth.*)
ALTER TABLE public.ge_order_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ge_order_records_select" ON public.ge_order_records;
DROP POLICY IF EXISTS "ge_order_records_insert" ON public.ge_order_records;
DROP POLICY IF EXISTS "ge_order_records_update" ON public.ge_order_records;
DROP POLICY IF EXISTS "ge_order_records_delete" ON public.ge_order_records;

CREATE POLICY "ge_order_records_select"
    ON public.ge_order_records
    FOR SELECT
    TO authenticated
    USING (
        company_id = public.get_user_company_id()
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    );

CREATE POLICY "ge_order_records_insert"
    ON public.ge_order_records
    FOR INSERT
    TO authenticated
    WITH CHECK (
        company_id = public.get_user_company_id()
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    );

CREATE POLICY "ge_order_records_update"
    ON public.ge_order_records
    FOR UPDATE
    TO authenticated
    USING (
        company_id = public.get_user_company_id()
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    )
    WITH CHECK (
        company_id = public.get_user_company_id()
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    );

CREATE POLICY "ge_order_records_delete"
    ON public.ge_order_records
    FOR DELETE
    TO authenticated
    USING (
        company_id = public.get_user_company_id()
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    );
