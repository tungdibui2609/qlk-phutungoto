-- Cho phép lot_item_id NULL trong production_loans để hỗ trợ cấp phát vật tư theo nguồn tồn kho Kế toán (không gắn LOT)
ALTER TABLE public.production_loans
ALTER COLUMN lot_item_id DROP NOT NULL;
