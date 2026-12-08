-- ============================================================================
-- Migration: Bảng Sổ cái Cử động Vị trí Sơ đồ kho (position_movements)
-- Mục tiêu:
--   1. Tách riêng lịch sử cử động vị trí khỏi bảng audit_logs JSONB nặng (185MB+),
--      lưu phẳng các cột nghiệp vụ và tự động ghép cặp Di chuyển (Từ ô A -> Đến ô B)
--      ngay tại thời điểm phát sinh qua DB Trigger.
--   2. Backfill toàn bộ lịch sử vị trí từ audit_logs sang position_movements.
--   3. Tuân thủ 100% chuẩn Supabase Security & Performance Advisors:
--      - RLS Enabled + PERMISSIVE policies tách biệt (không chồng chéo, bọc SELECT auth.jwt())
--      - Mọi Foreign Key đều có B-Tree Index tương ứng
--      - Mọi Function đều khai báo SET search_path = public, extensions, pg_temp
--      - Trigger bọc EXCEPTION WHEN OTHERS bảo toàn tuyệt đối vận hành Kho Đông Lạnh.
-- ============================================================================

-- 1. Tạo bảng position_movements
CREATE TABLE IF NOT EXISTS public.position_movements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid DEFAULT public.get_user_company_id() REFERENCES public.companies(id) ON DELETE CASCADE,
    system_code text NOT NULL,
    movement_type text NOT NULL CHECK (movement_type IN ('assigned', 'moved', 'exported', 'replaced')),
    position_id uuid,
    position_code text NOT NULL,
    source_position_id uuid,
    source_position_code text,
    lot_id uuid,
    old_lot_id uuid,
    performed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Hệ thống Index tối ưu cho truy vấn phân trang, đếm KPI, tra cứu vị trí & kiện LOT
-- (Bao phủ đầy đủ cả 2 cột FK company_id và performed_by để Advisor xanh 100%)
CREATE INDEX IF NOT EXISTS idx_position_movements_company_system_time
    ON public.position_movements (company_id, system_code, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_position_movements_system_type_time
    ON public.position_movements (system_code, movement_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_position_movements_position_code
    ON public.position_movements (system_code, position_code, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_position_movements_source_position_code
    ON public.position_movements (system_code, source_position_code, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_position_movements_lot_id
    ON public.position_movements (system_code, lot_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_position_movements_old_lot_id
    ON public.position_movements (system_code, old_lot_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_position_movements_performed_by
    ON public.position_movements (performed_by);

-- 3. Bật RLS & tạo PERMISSIVE Policies chuẩn (không dùng user_metadata trực tiếp, không chồng chéo)
ALTER TABLE public.position_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "position_movements_select" ON public.position_movements;
DROP POLICY IF EXISTS "position_movements_insert" ON public.position_movements;
DROP POLICY IF EXISTS "position_movements_update" ON public.position_movements;
DROP POLICY IF EXISTS "position_movements_delete" ON public.position_movements;

CREATE POLICY "position_movements_select"
    ON public.position_movements
    FOR SELECT
    TO authenticated
    USING (
        company_id = public.get_user_company_id()
        OR company_id IS NULL
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    );

CREATE POLICY "position_movements_insert"
    ON public.position_movements
    FOR INSERT
    TO authenticated
    WITH CHECK (
        company_id = public.get_user_company_id()
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    );

CREATE POLICY "position_movements_update"
    ON public.position_movements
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

CREATE POLICY "position_movements_delete"
    ON public.position_movements
    FOR DELETE
    TO authenticated
    USING (
        company_id = public.get_user_company_id()
        OR ((SELECT auth.jwt()) ->> 'email') = 'tungdibui2609@gmail.com'
    );

-- 4. Trigger tự động ghi nhận & tự ghép cặp cử động vị trí khi positions.lot_id thay đổi
CREATE OR REPLACE FUNCTION public.fn_record_position_movement_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_user_id uuid;
    v_system_code text;
    v_company_id uuid;
    v_recent_export_id uuid;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (OLD.lot_id IS NOT DISTINCT FROM NEW.lot_id) THEN
            RETURN NEW;
        END IF;
    ELSIF TG_OP = 'INSERT' THEN
        IF NEW.lot_id IS NULL THEN
            RETURN NEW;
        END IF;
    ELSE
        RETURN OLD;
    END IF;

    BEGIN
        BEGIN
            v_user_id := (SELECT auth.uid());
        EXCEPTION WHEN OTHERS THEN
            v_user_id := NULL;
        END;

        v_system_code := COALESCE(
            NEW.system_type,
            CASE WHEN TG_OP = 'UPDATE' THEN OLD.system_type ELSE NULL END,
            'KHO_DONG_LANH'
        );

        v_company_id := COALESCE(
            NEW.company_id,
            CASE WHEN TG_OP = 'UPDATE' THEN OLD.company_id ELSE NULL END,
            public.get_user_company_id()
        );

        IF TG_OP = 'INSERT' THEN
            INSERT INTO public.position_movements (
                company_id, system_code, movement_type,
                position_id, position_code, lot_id, performed_by, created_at
            ) VALUES (
                v_company_id, v_system_code, 'assigned',
                NEW.id, NEW.code, NEW.lot_id, v_user_id, now()
            );

        ELSIF TG_OP = 'UPDATE' THEN
            -- TH1: Đặt kiện vào ô trống (OLD.lot_id IS NULL -> NEW.lot_id IS NOT NULL)
            IF OLD.lot_id IS NULL AND NEW.lot_id IS NOT NULL THEN
                -- Kiểm tra xem kiện này có vừa được gỡ khỏi một ô khác trong vòng 24 giờ qua không
                SELECT pm.id
                INTO v_recent_export_id
                FROM public.position_movements pm
                WHERE pm.system_code = v_system_code
                  AND pm.movement_type = 'exported'
                  AND pm.old_lot_id = NEW.lot_id
                  AND (pm.position_id IS DISTINCT FROM NEW.id)
                  AND pm.created_at >= (now() - interval '24 hours')
                ORDER BY pm.created_at DESC
                LIMIT 1;

                IF v_recent_export_id IS NOT NULL THEN
                    -- Ghép thành 1 dòng Di chuyển (moved): source = ô cũ, position = ô đích mới
                    UPDATE public.position_movements
                    SET movement_type = 'moved',
                        source_position_id = position_id,
                        source_position_code = position_code,
                        position_id = NEW.id,
                        position_code = NEW.code,
                        lot_id = NEW.lot_id,
                        old_lot_id = NULL,
                        performed_by = COALESCE(v_user_id, performed_by),
                        company_id = COALESCE(v_company_id, company_id),
                        created_at = now()
                    WHERE id = v_recent_export_id;
                ELSE
                    INSERT INTO public.position_movements (
                        company_id, system_code, movement_type,
                        position_id, position_code, lot_id, performed_by, created_at
                    ) VALUES (
                        v_company_id, v_system_code, 'assigned',
                        NEW.id, NEW.code, NEW.lot_id, v_user_id, now()
                    );
                END IF;

            -- TH2: Gỡ kiện khỏi ô (OLD.lot_id IS NOT NULL -> NEW.lot_id IS NULL)
            ELSIF OLD.lot_id IS NOT NULL AND NEW.lot_id IS NULL THEN
                INSERT INTO public.position_movements (
                    company_id, system_code, movement_type,
                    position_id, position_code, old_lot_id, performed_by, created_at
                ) VALUES (
                    v_company_id, v_system_code, 'exported',
                    OLD.id, OLD.code, OLD.lot_id, v_user_id, now()
                );

            -- TH3: Thay thế trực tiếp kiện cũ bằng kiện mới trên cùng 1 ô
            ELSIF OLD.lot_id IS NOT NULL AND NEW.lot_id IS NOT NULL AND OLD.lot_id <> NEW.lot_id THEN
                INSERT INTO public.position_movements (
                    company_id, system_code, movement_type,
                    position_id, position_code, lot_id, old_lot_id, performed_by, created_at
                ) VALUES (
                    v_company_id, v_system_code, 'replaced',
                    NEW.id, NEW.code, NEW.lot_id, OLD.lot_id, v_user_id, now()
                );
            END IF;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        -- Tuyệt đối không bao giờ làm gián đoạn thao tác nghiệp vụ kho
        RAISE WARNING 'fn_record_position_movement_trigger failed: %', SQLERRM;
    END;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_record_position_movements ON public.positions;
CREATE TRIGGER trg_record_position_movements
    AFTER INSERT OR UPDATE OF lot_id ON public.positions
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_record_position_movement_trigger();

-- 5. Backfill toàn bộ lịch sử vị trí từ public.audit_logs sang public.position_movements (chỉ chạy khi bảng đang trống)
DO $$
DECLARE
    rec RECORD;
    v_recent_export_id uuid;
BEGIN
    IF EXISTS (SELECT 1 FROM public.position_movements LIMIT 1) THEN
        RETURN;
    END IF;

    FOR rec IN
        SELECT
            al.id,
            COALESCE(al.company_id, p.company_id) AS resolved_company_id,
            COALESCE(al.system_code, p.system_type, 'KHO_DONG_LANH') AS resolved_system_code,
            CASE
                WHEN al.record_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                THEN al.record_id::uuid
                ELSE NULL
            END AS pos_id,
            COALESCE(
                p.code,
                NULLIF(al.new_data ->> '_position_code', ''),
                NULLIF(al.old_data ->> '_position_code', ''),
                NULLIF(al.new_data ->> 'code', ''),
                NULLIF(al.old_data ->> 'code', ''),
                'Unknown'
            ) AS pos_code,
            CASE
                WHEN (al.old_data ->> 'lot_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                THEN (al.old_data ->> 'lot_id')::uuid
                ELSE NULL
            END AS old_lot,
            CASE
                WHEN (al.new_data ->> 'lot_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                THEN (al.new_data ->> 'lot_id')::uuid
                ELSE NULL
            END AS new_lot,
            al.changed_by,
            al.created_at
        FROM public.audit_logs al
        LEFT JOIN public.positions p
            ON (al.record_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND p.id = al.record_id::uuid)
        WHERE al.table_name = 'positions'
        ORDER BY al.created_at ASC, al.id ASC
    LOOP
        -- Bỏ qua những dòng không làm thay đổi lot_id
        IF rec.old_lot IS NOT DISTINCT FROM rec.new_lot THEN
            CONTINUE;
        END IF;

        IF rec.old_lot IS NULL AND rec.new_lot IS NOT NULL THEN
            v_recent_export_id := NULL;

            SELECT pm.id
            INTO v_recent_export_id
            FROM public.position_movements pm
            WHERE pm.system_code = rec.resolved_system_code
              AND pm.movement_type = 'exported'
              AND pm.old_lot_id = rec.new_lot
              AND (pm.position_id IS DISTINCT FROM rec.pos_id)
              AND pm.created_at >= (rec.created_at - interval '24 hours')
              AND pm.created_at <= (rec.created_at + interval '1 minute')
            ORDER BY pm.created_at DESC
            LIMIT 1;

            IF v_recent_export_id IS NOT NULL THEN
                UPDATE public.position_movements
                SET movement_type = 'moved',
                    source_position_id = position_id,
                    source_position_code = position_code,
                    position_id = rec.pos_id,
                    position_code = rec.pos_code,
                    lot_id = rec.new_lot,
                    old_lot_id = NULL,
                    performed_by = COALESCE(rec.changed_by, performed_by),
                    company_id = COALESCE(rec.resolved_company_id, company_id),
                    created_at = rec.created_at
                WHERE id = v_recent_export_id;
            ELSE
                INSERT INTO public.position_movements (
                    company_id, system_code, movement_type,
                    position_id, position_code, lot_id, performed_by, created_at
                ) VALUES (
                    rec.resolved_company_id, rec.resolved_system_code, 'assigned',
                    rec.pos_id, rec.pos_code, rec.new_lot, rec.changed_by, rec.created_at
                );
            END IF;

        ELSIF rec.old_lot IS NOT NULL AND rec.new_lot IS NULL THEN
            -- Kiểm tra cả trường hợp ngược (dòng gán mới ghi trước dòng gỡ cũ vài giây trong cùng thao tác)
            v_recent_export_id := NULL;

            SELECT pm.id
            INTO v_recent_export_id
            FROM public.position_movements pm
            WHERE pm.system_code = rec.resolved_system_code
              AND pm.movement_type = 'assigned'
              AND pm.lot_id = rec.old_lot
              AND (pm.position_id IS DISTINCT FROM rec.pos_id)
              AND pm.created_at >= (rec.created_at - interval '60 seconds')
              AND pm.created_at <= rec.created_at
            ORDER BY pm.created_at DESC
            LIMIT 1;

            IF v_recent_export_id IS NOT NULL THEN
                UPDATE public.position_movements
                SET movement_type = 'moved',
                    source_position_id = rec.pos_id,
                    source_position_code = rec.pos_code
                WHERE id = v_recent_export_id;
            ELSE
                INSERT INTO public.position_movements (
                    company_id, system_code, movement_type,
                    position_id, position_code, old_lot_id, performed_by, created_at
                ) VALUES (
                    rec.resolved_company_id, rec.resolved_system_code, 'exported',
                    rec.pos_id, rec.pos_code, rec.old_lot, rec.changed_by, rec.created_at
                );
            END IF;

        ELSIF rec.old_lot IS NOT NULL AND rec.new_lot IS NOT NULL AND rec.old_lot <> rec.new_lot THEN
            INSERT INTO public.position_movements (
                company_id, system_code, movement_type,
                position_id, position_code, lot_id, old_lot_id, performed_by, created_at
            ) VALUES (
                rec.resolved_company_id, rec.resolved_system_code, 'replaced',
                rec.pos_id, rec.pos_code, rec.new_lot, rec.old_lot, rec.changed_by, rec.created_at
            );
        END IF;
    END LOOP;
END;
$$;
