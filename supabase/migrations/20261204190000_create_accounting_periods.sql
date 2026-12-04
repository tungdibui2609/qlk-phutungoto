-- ============================================================================
-- Module: Khóa sổ & Chốt tồn đầu kỳ kế toán
-- Module ID: accounting_period_lock
-- Cô lập theo company_id và system_code.
-- Bảo vệ tuyệt đối phiếu nhập/xuất thuộc kỳ đã khóa sổ ở tầng DB Trigger.
-- Chuẩn RLS & Performance Advisors Supabase Local.
-- ============================================================================

-- 1. Bảng lưu các kỳ khóa sổ kế toán
CREATE TABLE IF NOT EXISTS public.accounting_periods (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL DEFAULT public.get_user_company_id(),
    system_code text NOT NULL,
    name text NOT NULL,
    closing_date date NOT NULL,
    status text NOT NULL DEFAULT 'locked' CHECK (status IN ('locked', 'unlocked')),
    note text,
    snapshot_count integer NOT NULL DEFAULT 0,
    locked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    locked_by_name text,
    locked_at timestamptz NOT NULL DEFAULT now(),
    unlocked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    unlocked_by_name text,
    unlocked_at timestamptz,
    unlock_reason text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_accounting_periods_lookup
    ON public.accounting_periods (company_id, system_code, status, closing_date DESC);

CREATE INDEX IF NOT EXISTS idx_accounting_periods_locked_by
    ON public.accounting_periods (locked_by);

CREATE INDEX IF NOT EXISTS idx_accounting_periods_unlocked_by
    ON public.accounting_periods (unlocked_by);

-- 2. Bảng lưu snapshot tồn cuối kỳ (làm tồn đầu kỳ mới)
CREATE TABLE IF NOT EXISTS public.accounting_period_snapshots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    period_id uuid NOT NULL REFERENCES public.accounting_periods(id) ON DELETE CASCADE,
    company_id uuid NOT NULL DEFAULT public.get_user_company_id(),
    system_code text NOT NULL,
    warehouse_name text NOT NULL,
    product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    unit text NOT NULL,
    unit_canonical text NOT NULL,
    category_id uuid,
    category_name text,
    closing_quantity numeric(16, 4) NOT NULL DEFAULT 0,
    lot_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_accounting_period_snapshots_period
    ON public.accounting_period_snapshots (period_id, system_code);

CREATE INDEX IF NOT EXISTS idx_accounting_period_snapshots_product
    ON public.accounting_period_snapshots (product_id);

-- 3. Trigger tự động cập nhật updated_at cho accounting_periods
CREATE OR REPLACE FUNCTION public.set_accounting_periods_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_accounting_periods_updated_at ON public.accounting_periods;
CREATE TRIGGER trg_accounting_periods_updated_at
    BEFORE UPDATE ON public.accounting_periods
    FOR EACH ROW
    EXECUTE FUNCTION public.set_accounting_periods_updated_at();

-- 4. Bật RLS & tạo đúng 4 PERMISSIVE policies cho accounting_periods
ALTER TABLE public.accounting_periods ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "accounting_periods_select" ON public.accounting_periods;
DROP POLICY IF EXISTS "accounting_periods_insert" ON public.accounting_periods;
DROP POLICY IF EXISTS "accounting_periods_update" ON public.accounting_periods;
DROP POLICY IF EXISTS "accounting_periods_delete" ON public.accounting_periods;

CREATE POLICY "accounting_periods_select"
    ON public.accounting_periods
    FOR SELECT
    TO authenticated
    USING (
        company_id = public.get_user_company_id()
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    );

CREATE POLICY "accounting_periods_insert"
    ON public.accounting_periods
    FOR INSERT
    TO authenticated
    WITH CHECK (
        company_id = public.get_user_company_id()
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    );

CREATE POLICY "accounting_periods_update"
    ON public.accounting_periods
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

CREATE POLICY "accounting_periods_delete"
    ON public.accounting_periods
    FOR DELETE
    TO authenticated
    USING (
        company_id = public.get_user_company_id()
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    );

-- 5. Bật RLS & tạo đúng 4 PERMISSIVE policies cho accounting_period_snapshots
ALTER TABLE public.accounting_period_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "accounting_period_snapshots_select" ON public.accounting_period_snapshots;
DROP POLICY IF EXISTS "accounting_period_snapshots_insert" ON public.accounting_period_snapshots;
DROP POLICY IF EXISTS "accounting_period_snapshots_update" ON public.accounting_period_snapshots;
DROP POLICY IF EXISTS "accounting_period_snapshots_delete" ON public.accounting_period_snapshots;

CREATE POLICY "accounting_period_snapshots_select"
    ON public.accounting_period_snapshots
    FOR SELECT
    TO authenticated
    USING (
        company_id = public.get_user_company_id()
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    );

CREATE POLICY "accounting_period_snapshots_insert"
    ON public.accounting_period_snapshots
    FOR INSERT
    TO authenticated
    WITH CHECK (
        company_id = public.get_user_company_id()
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    );

CREATE POLICY "accounting_period_snapshots_update"
    ON public.accounting_period_snapshots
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

CREATE POLICY "accounting_period_snapshots_delete"
    ON public.accounting_period_snapshots
    FOR DELETE
    TO authenticated
    USING (
        company_id = public.get_user_company_id()
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    );

-- 6. DB Trigger chặn tuyệt đối thêm/sửa/xóa phiếu nhập & xuất thuộc kỳ đã khóa sổ
-- Áp dụng cho TẤT CẢ người dùng (kể cả Admin) cho đến khi mở khóa sổ.
CREATE OR REPLACE FUNCTION public.check_accounting_period_lock_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_system_code text;
    v_company_id uuid;
    v_old_date date;
    v_new_date date;
    v_lock_date date;
BEGIN
    v_system_code := COALESCE(
        CASE WHEN TG_OP = 'DELETE' THEN OLD.system_code ELSE NEW.system_code END,
        CASE WHEN TG_OP = 'DELETE' THEN OLD.system_type ELSE NEW.system_type END
    );
    v_company_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.company_id ELSE NEW.company_id END;

    IF v_system_code IS NULL THEN
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;

    SELECT MAX(ap.closing_date)
    INTO v_lock_date
    FROM public.accounting_periods ap
    WHERE ap.status = 'locked'
      AND ap.system_code = v_system_code
      AND (v_company_id IS NULL OR ap.company_id = v_company_id);

    IF v_lock_date IS NULL THEN
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;

    IF TG_OP = 'INSERT' THEN
        v_new_date := (COALESCE(NEW.created_at, now()) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
        IF v_new_date <= v_lock_date THEN
            RAISE EXCEPTION 'ACCOUNTING_PERIOD_LOCKED: Phân hệ % đã khóa sổ kế toán đến hết ngày %. Không thể tạo phiếu có ngày ≤ ngày khóa sổ. Vui lòng lập phiếu ở ngày sau % hoặc nhờ Admin mở khóa sổ.',
                v_system_code, to_char(v_lock_date, 'DD/MM/YYYY'), to_char(v_lock_date, 'DD/MM/YYYY');
        END IF;
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        v_old_date := (COALESCE(OLD.created_at, now()) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
        IF v_old_date <= v_lock_date THEN
            RAISE EXCEPTION 'ACCOUNTING_PERIOD_LOCKED: Phân hệ % đã khóa sổ kế toán đến hết ngày %. Không thể xóa phiếu thuộc kỳ đã khóa sổ. Vui lòng nhờ Admin mở khóa sổ trước.',
                v_system_code, to_char(v_lock_date, 'DD/MM/YYYY');
        END IF;
        RETURN OLD;
    ELSIF TG_OP = 'UPDATE' THEN
        v_old_date := (COALESCE(OLD.created_at, now()) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
        v_new_date := (COALESCE(NEW.created_at, now()) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
        IF v_old_date <= v_lock_date OR v_new_date <= v_lock_date THEN
            RAISE EXCEPTION 'ACCOUNTING_PERIOD_LOCKED: Phân hệ % đã khóa sổ kế toán đến hết ngày %. Không thể sửa hoặc đổi ngày phiếu vào kỳ đã khóa sổ. Vui lòng lập phiếu điều chỉnh ở ngày sau % hoặc nhờ Admin mở khóa sổ.',
                v_system_code, to_char(v_lock_date, 'DD/MM/YYYY'), to_char(v_lock_date, 'DD/MM/YYYY');
        END IF;
        RETURN NEW;
    END IF;

    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_inbound_orders ON public.inbound_orders;
CREATE TRIGGER trg_lock_inbound_orders
    BEFORE INSERT OR UPDATE OR DELETE ON public.inbound_orders
    FOR EACH ROW
    EXECUTE FUNCTION public.check_accounting_period_lock_order();

DROP TRIGGER IF EXISTS trg_lock_outbound_orders ON public.outbound_orders;
CREATE TRIGGER trg_lock_outbound_orders
    BEFORE INSERT OR UPDATE OR DELETE ON public.outbound_orders
    FOR EACH ROW
    EXECUTE FUNCTION public.check_accounting_period_lock_order();

-- 7. DB Trigger chặn thêm/sửa/xóa chi tiết dòng hàng của phiếu thuộc kỳ đã khóa sổ
CREATE OR REPLACE FUNCTION public.check_accounting_period_lock_order_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_order_id uuid;
    v_system_code text;
    v_company_id uuid;
    v_order_date date;
    v_lock_date date;
BEGIN
    v_order_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.order_id ELSE NEW.order_id END;
    IF v_order_id IS NULL THEN
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;

    IF TG_TABLE_NAME = 'inbound_order_items' THEN
        SELECT COALESCE(o.system_code, o.system_type), o.company_id, (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
        INTO v_system_code, v_company_id, v_order_date
        FROM public.inbound_orders o
        WHERE o.id = v_order_id;
    ELSE
        SELECT COALESCE(o.system_code, o.system_type), o.company_id, (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
        INTO v_system_code, v_company_id, v_order_date
        FROM public.outbound_orders o
        WHERE o.id = v_order_id;
    END IF;

    IF v_system_code IS NULL OR v_order_date IS NULL THEN
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;

    SELECT MAX(ap.closing_date)
    INTO v_lock_date
    FROM public.accounting_periods ap
    WHERE ap.status = 'locked'
      AND ap.system_code = v_system_code
      AND (v_company_id IS NULL OR ap.company_id = v_company_id);

    IF v_lock_date IS NOT NULL AND v_order_date <= v_lock_date THEN
        RAISE EXCEPTION 'ACCOUNTING_PERIOD_LOCKED: Phân hệ % đã khóa sổ kế toán đến hết ngày %. Không thể chỉnh sửa dòng hàng của phiếu thuộc kỳ đã khóa sổ.',
            v_system_code, to_char(v_lock_date, 'DD/MM/YYYY');
    END IF;

    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_inbound_order_items ON public.inbound_order_items;
CREATE TRIGGER trg_lock_inbound_order_items
    BEFORE INSERT OR UPDATE OR DELETE ON public.inbound_order_items
    FOR EACH ROW
    EXECUTE FUNCTION public.check_accounting_period_lock_order_item();

DROP TRIGGER IF EXISTS trg_lock_outbound_order_items ON public.outbound_order_items;
CREATE TRIGGER trg_lock_outbound_order_items
    BEFORE INSERT OR UPDATE OR DELETE ON public.outbound_order_items
    FOR EACH ROW
    EXECUTE FUNCTION public.check_accounting_period_lock_order_item();
