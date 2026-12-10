-- Add optional leader_name (Tổ trưởng / Thành viên phụ trách) to productions
ALTER TABLE public.productions
    ADD COLUMN IF NOT EXISTS leader_name text;
