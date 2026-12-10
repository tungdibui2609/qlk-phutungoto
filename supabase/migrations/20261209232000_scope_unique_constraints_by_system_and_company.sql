-- Migration: Scope unique constraints/indexes by company_id and system_code/system_type
-- Purpose: Allow different warehouse systems (e.g., KHO_VAT_TU_BAO_BI vs KHO_DONG_LANH)
--          and different tenants (company_id) to use the same code/SKU independently
--          without violating global unique constraints.

BEGIN;

-- 1. order_types (uses company_id, system_code)
DROP INDEX IF EXISTS public.idx_order_types_code;
CREATE UNIQUE INDEX IF NOT EXISTS idx_order_types_company_system_code
    ON public.order_types (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(system_code, ''),
        code
    )
    WHERE code IS NOT NULL AND btrim(code) <> '';

-- 2. products (uses company_id, system_type)
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_sku_key;
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_internal_code_key;

CREATE UNIQUE INDEX IF NOT EXISTS products_company_system_sku_key
    ON public.products (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(system_type, ''),
        sku
    )
    WHERE sku IS NOT NULL AND btrim(sku) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS products_company_system_internal_code_key
    ON public.products (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(system_type, ''),
        internal_code
    )
    WHERE internal_code IS NOT NULL AND btrim(internal_code) <> '';

-- 3. customers (uses company_id, system_code)
ALTER TABLE public.customers DROP CONSTRAINT IF EXISTS customers_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS customers_company_system_code_key
    ON public.customers (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(system_code, ''),
        code
    )
    WHERE code IS NOT NULL AND btrim(code) <> '';

-- 4. suppliers (uses company_id, system_code)
ALTER TABLE public.suppliers DROP CONSTRAINT IF EXISTS suppliers_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS suppliers_company_system_code_key
    ON public.suppliers (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(system_code, ''),
        code
    )
    WHERE code IS NOT NULL AND btrim(code) <> '';

-- 5. qc_info (uses company_id, system_code)
DROP INDEX IF EXISTS public.idx_qc_info_code;
CREATE UNIQUE INDEX IF NOT EXISTS idx_qc_info_company_system_code
    ON public.qc_info (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(system_code, ''),
        code
    )
    WHERE code IS NOT NULL AND btrim(code) <> '';

-- 6. branches (uses company_id, system_type)
ALTER TABLE public.branches DROP CONSTRAINT IF EXISTS branches_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS branches_company_system_code_key
    ON public.branches (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(system_type, ''),
        code
    )
    WHERE code IS NOT NULL AND btrim(code) <> '';

-- 7. inbound_orders (uses company_id, system_code / system_type)
ALTER TABLE public.inbound_orders DROP CONSTRAINT IF EXISTS inbound_orders_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS inbound_orders_company_system_code_key
    ON public.inbound_orders (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(system_code, system_type, ''),
        code
    )
    WHERE code IS NOT NULL AND btrim(code) <> '';

-- 8. outbound_orders (uses company_id, system_code / system_type)
ALTER TABLE public.outbound_orders DROP CONSTRAINT IF EXISTS outbound_orders_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS outbound_orders_company_system_code_key
    ON public.outbound_orders (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(system_code, system_type, ''),
        code
    )
    WHERE code IS NOT NULL AND btrim(code) <> '';

-- 9. bank_inbound_orders (uses company_id, system_code / system_type)
ALTER TABLE public.bank_inbound_orders DROP CONSTRAINT IF EXISTS bank_inbound_orders_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS bank_inbound_orders_company_system_code_key
    ON public.bank_inbound_orders (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(system_code, system_type, ''),
        code
    )
    WHERE code IS NOT NULL AND btrim(code) <> '';

-- 10. bank_outbound_orders (uses company_id, system_code / system_type)
ALTER TABLE public.bank_outbound_orders DROP CONSTRAINT IF EXISTS bank_outbound_orders_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS bank_outbound_orders_company_system_code_key
    ON public.bank_outbound_orders (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(system_code, system_type, ''),
        code
    )
    WHERE code IS NOT NULL AND btrim(code) <> '';

-- 11. positions (uses company_id, system_type)
ALTER TABLE public.positions DROP CONSTRAINT IF EXISTS positions_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS positions_company_system_code_key
    ON public.positions (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(system_type, ''),
        code
    )
    WHERE code IS NOT NULL AND btrim(code) <> '';

-- 12. warehouses (uses company_id)
ALTER TABLE public.warehouses DROP CONSTRAINT IF EXISTS warehouses_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS warehouses_company_code_key
    ON public.warehouses (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        code
    )
    WHERE code IS NOT NULL AND btrim(code) <> '';

-- 13. export_tasks (uses system_code)
ALTER TABLE public.export_tasks DROP CONSTRAINT IF EXISTS export_tasks_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS export_tasks_system_code_key
    ON public.export_tasks (
        COALESCE(system_code, ''),
        code
    )
    WHERE code IS NOT NULL AND btrim(code) <> '';

-- 14. material_zones (uses company_id, system_code)
ALTER TABLE public.material_zones DROP CONSTRAINT IF EXISTS material_zones_code_unique;
CREATE UNIQUE INDEX IF NOT EXISTS material_zones_company_system_code_key
    ON public.material_zones (
        COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(system_code, ''),
        code
    )
    WHERE code IS NOT NULL AND btrim(code) <> '';

COMMIT;
