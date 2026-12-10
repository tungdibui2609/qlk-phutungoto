-- Thêm cờ is_virtual cho bảng zones để đánh dấu Kho ảo / Kho tạm
-- Kho ảo vẫn cho phép gán vị trí & tính tồn kho theo LOT bình thường,
-- nhưng được loại khỏi thống kê vị trí (% lấp đầy) và mặc định ẩn khi In / Xuất Excel sơ đồ kho.

ALTER TABLE public.zones
ADD COLUMN IF NOT EXISTS is_virtual boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.zones.is_virtual IS
    'Kho ảo / Kho tạm: loại khỏi thống kê vị trí và mặc định ẩn ở trang In / Xuất sơ đồ kho';

NOTIFY pgrst, 'reload schema';
