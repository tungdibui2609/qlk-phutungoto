-- Migration: Add member_name, production_id, production_code to inbound_orders and outbound_orders
-- and register 4 modular feature flags in app_modules (inbound_member, inbound_production, outbound_member, outbound_production)

BEGIN;

-- 1. Columns on inbound_orders
ALTER TABLE public.inbound_orders
    ADD COLUMN IF NOT EXISTS member_name text,
    ADD COLUMN IF NOT EXISTS production_id uuid REFERENCES public.productions(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS production_code text;

CREATE INDEX IF NOT EXISTS idx_inbound_orders_production_id
    ON public.inbound_orders (production_id)
    WHERE production_id IS NOT NULL;

-- 2. Columns on outbound_orders
ALTER TABLE public.outbound_orders
    ADD COLUMN IF NOT EXISTS member_name text,
    ADD COLUMN IF NOT EXISTS production_id uuid REFERENCES public.productions(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS production_code text;

CREATE INDEX IF NOT EXISTS idx_outbound_orders_production_id
    ON public.outbound_orders (production_id)
    WHERE production_id IS NOT NULL;

-- 3. Register modules in app_modules (optional feature flags, disabled by default per system)
INSERT INTO public.app_modules (id, name, description, category, is_basic)
VALUES
    ('inbound_member', 'Thành viên / Người nộp', 'Chọn hoặc nhập thành viên/đội liên quan trên phiếu nhập kho', 'inbound', false),
    ('inbound_production', 'Lệnh sản xuất', 'Gắn phiếu nhập kho với một Lệnh sản xuất cụ thể', 'inbound', false),
    ('outbound_member', 'Thành viên / Người nhận', 'Chọn hoặc nhập thành viên/đội nhận hàng trên phiếu xuất kho', 'outbound', false),
    ('outbound_production', 'Lệnh sản xuất', 'Gắn phiếu xuất kho với một Lệnh sản xuất cụ thể', 'outbound', false)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    category = EXCLUDED.category;

COMMIT;
