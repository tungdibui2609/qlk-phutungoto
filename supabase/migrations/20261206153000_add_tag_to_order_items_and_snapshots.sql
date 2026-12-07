-- Thêm cột tag (mã phụ) cho dòng phiếu nhập, dòng phiếu xuất kế toán và bảng chốt tồn kỳ kế toán
-- Dùng chung danh sách master_tags (/warehouses/lot-codes) để phân tách tên SP & đối chiếu tồn kho kế toán <-> LOT 1-1

ALTER TABLE public.inbound_order_items
    ADD COLUMN IF NOT EXISTS tag text;

ALTER TABLE public.outbound_order_items
    ADD COLUMN IF NOT EXISTS tag text;

ALTER TABLE public.accounting_period_snapshots
    ADD COLUMN IF NOT EXISTS tag text;

CREATE INDEX IF NOT EXISTS idx_inbound_order_items_tag
    ON public.inbound_order_items (tag)
    WHERE tag IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_outbound_order_items_tag
    ON public.outbound_order_items (tag)
    WHERE tag IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_accounting_period_snapshots_tag
    ON public.accounting_period_snapshots (tag)
    WHERE tag IS NOT NULL;
