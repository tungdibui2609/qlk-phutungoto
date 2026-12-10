import { FileText, ArrowDownToLine, ArrowUpFromLine, Hash, Printer, LayoutGrid, Package } from 'lucide-react'

export interface PrintModule {
    id: string
    name: string
    description: string
    icon: any
    is_basic?: boolean
}

export const PRINT_MODULES: PrintModule[] = [
    {
        id: 'print_bank_report',
        name: 'Phiếu ngân hàng',
        description: 'In báo cáo, biểu mẫu kê khai tồn kho và chứng từ cầm cố/bảo lãnh ngân hàng.',
        icon: FileText,
        is_basic: true
    },
    {
        id: 'bank_inbound',
        name: 'Nhập ngân hàng',
        description: 'Quản lý và in ấn chứng từ nhập kho phục vụ thủ tục hồ sơ ngân hàng.',
        icon: ArrowDownToLine,
        is_basic: true
    },
    {
        id: 'bank_outbound',
        name: 'Xuất ngân hàng',
        description: 'Quản lý và in ấn chứng từ giải chấp, xuất kho phục vụ thủ tục hồ sơ ngân hàng.',
        icon: ArrowUpFromLine,
        is_basic: true
    },
    {
        id: 'print_sequence_number',
        name: 'In số thứ tự (STT)',
        description: 'In bảng danh sách và biểu mẫu số thứ tự LOT theo ngày / lô sản xuất.',
        icon: Hash,
        is_basic: true
    },
    {
        id: 'print_goods_recording_map',
        name: 'In sơ đồ ghi hàng',
        description: 'In biểu mẫu sơ đồ ghi hàng khổ A4 (2 mặt, mặc định 7 hàng × 2 cột = 14 ô/mặt) phục vụ ghi nhận vị trí kho, dãy, ô và tầng.',
        icon: LayoutGrid,
        is_basic: true
    },
    {
        id: 'print_a5_batch',
        name: 'In nhanh khổ A5 (Mẫu Excel & Hàng loạt)',
        description: 'Ưu tiên in trực tiếp phiếu nội bộ khổ A5 mẫu Excel cho máy in kim và hỗ trợ tích chọn nhiều phiếu để in liên tiếp.',
        icon: Printer
    },
    {
        id: 'print_internal_production',
        name: 'Phiếu nội bộ sản xuất (KHSX & Số lô)',
        description: 'Mẫu in phiếu nhập/xuất nội bộ phiên bản sản xuất có thông tin Kế hoạch Sản xuất, cột Số Lô từng dòng và hỗ trợ xuất Excel.',
        icon: Printer,
        is_basic: true
    },
    {
        id: 'print_packaging_order',
        name: 'Phiếu nhập/xuất Bao bì & Vật tư',
        description: 'Mẫu in chuyên dụng cho kho bao bì, vật tư (hiển thị Lệnh sản xuất, Người nhận/Thành viên, Số Lô, Thương hiệu/OEM, Tag, khổ A4/A5 & xuất Excel).',
        icon: Package
    }
]
