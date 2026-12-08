-- ============================================================================
-- Thêm nhóm quyền riêng cho chức năng Đối chiếu ERP (GE)
-- ge.view   : Xem Nhập Ge / Xuất Ge, xem ảnh & xuất Excel
-- ge.manage : Nhập mã GE, đổi trạng thái, ghi chú & upload/xóa ảnh phiếu GE
-- ============================================================================

INSERT INTO public.permissions (code, name, description, module, company_id)
VALUES
    ('ge.view', 'Xem Đối chiếu GE', 'Xem danh sách Nhập Ge / Xuất Ge, xem chi tiết phiếu, xem ảnh GE và xuất Excel', 'Đối chiếu GE', NULL),
    ('ge.manage', 'Thao tác Đối chiếu GE', 'Điền mã phiếu ERP (GE), đổi trạng thái, ghi chú và upload/xóa ảnh chụp màn hình phiếu GE', 'Đối chiếu GE', NULL)
ON CONFLICT (code) DO UPDATE
SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    module = EXCLUDED.module;
