-- Thêm cột display_order cho bảng warehouse_layouts để sắp xếp thứ tự hiển thị sơ đồ kho 2D
ALTER TABLE public.warehouse_layouts
ADD COLUMN IF NOT EXISTS display_order integer NOT NULL DEFAULT 0;

-- Khởi tạo thứ tự hiển thị cho các sơ đồ hiện có (theo thời gian tạo tăng dần trong từng phân hệ kho)
WITH ranked_layouts AS (
    SELECT
        id,
        ROW_NUMBER() OVER (
            PARTITION BY system_type
            ORDER BY created_at ASC, id ASC
        ) AS rn
    FROM public.warehouse_layouts
)
UPDATE public.warehouse_layouts wl
SET display_order = rl.rn
FROM ranked_layouts rl
WHERE wl.id = rl.id
  AND (wl.display_order IS NULL OR wl.display_order = 0);

-- Đồng bộ display_order sang bảng zones tương ứng (LAYOUT-<8 ký tự đầu UUID>)
UPDATE public.zones z
SET display_order = wl.display_order
FROM public.warehouse_layouts wl
WHERE z.system_type = wl.system_type
  AND z.code = 'LAYOUT-' || UPPER(LEFT(wl.id::text, 8));
