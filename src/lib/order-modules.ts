
import { DollarSign, FileText, Truck, Calendar, User, Users, Factory, ShoppingCart, ShieldCheck, MapPin, Image, Minimize, ArrowRightLeft, Hash } from 'lucide-react'

export interface OrderModule {
    id: string
    name: string
    description: string
    icon: any
    type: 'inbound' | 'outbound'
    is_basic?: boolean
}

export const INBOUND_MODULES: OrderModule[] = [
    {
        id: 'inbound_basic',
        name: 'Thông tin cơ bản (Mặc định)',
        description: 'Mã phiếu, Kho nhập, Ngày tạo, Diễn giải',
        icon: FileText,
        type: 'inbound',
        is_basic: true
    },
    {
        id: 'inbound_supplier',
        name: 'Thông tin Nhà cung cấp',
        description: 'Tên NCC, Địa chỉ, Số điện thoại liên hệ',
        icon: User,
        type: 'inbound'
    },
    {
        id: 'inbound_type',
        name: 'Phân loại phiếu',
        description: 'Chọn loại phiếu nhập (từ SX, NCC, Chuyển kho...)',
        icon: FileText,
        type: 'inbound'
    },
    {
        id: 'inbound_financials',
        name: 'Tài chính & Thuế',
        description: 'Đơn giá, Thành tiền, Chiết khấu, VAT',
        icon: DollarSign,
        type: 'inbound'
    },
    {
        id: 'inbound_documents',
        name: 'Chứng từ kèm theo',
        description: 'Số hóa đơn, Số phiếu giao hàng, Chứng từ gốc',
        icon: FileText,
        type: 'inbound'
    },
    {
        id: 'inbound_logistics',
        name: 'Vận chuyển & Kho bãi',
        description: 'Biển số xe, Tên tài xế, Vị trí kho nhập',
        icon: Truck,
        type: 'inbound'
    },
    {
        id: 'inbound_images',
        name: 'Hình ảnh hóa đơn',
        description: 'Chụp hoặc tải lên ảnh hóa đơn, chứng từ',
        icon: Image,
        type: 'inbound'
    },
    {
        id: 'inbound_accounting',
        name: 'Hạch toán Kế toán',
        description: 'Tài khoản Nợ/Có, Diễn giải hạch toán',
        icon: ShieldCheck,
        type: 'inbound'
    },
    {
        id: 'inbound_ui_compact',
        name: 'Giao diện thu gọn',
        description: 'Sử dụng màn hình tạo phiếu nhỏ hơn (Compact Mode)',
        icon: Minimize,
        type: 'inbound'
    },
    {
        id: 'inbound_conversion',
        name: 'Quy đổi đơn vị',
        description: 'Hiển thị cột quy đổi số lượng theo đơn vị đích (VD: Thùng -> Kg)',
        icon: ArrowRightLeft,
        type: 'inbound',
        is_basic: true
    },
    {
        id: 'inbound_batch_lot',
        name: 'Số Lô & Số Batch (NCC)',
        description: 'Nhập và quản lý Số Lô NCC, Số Batch sản xuất cho từng dòng hàng hóa',
        icon: Hash,
        type: 'inbound',
        is_basic: true
    },
    {
        id: 'inbound_oem',
        name: 'Thương hiệu & Khách OEM',
        description: 'Theo dõi khách hàng OEM, thương hiệu đặt hàng bao bì/vật tư',
        icon: ShieldCheck,
        type: 'inbound',
        is_basic: true
    },
    {
        id: 'inbound_code_by_type',
        name: 'Mã phiếu theo Loại phiếu',
        description: 'Gắn tiền tố viết tắt loại phiếu phía trước mã phiếu (VD: NM/0001/1226/A) và nhảy STT riêng theo loại phiếu',
        icon: Hash,
        type: 'inbound',
        is_basic: true
    },
    {
        id: 'inbound_member',
        name: 'Thành viên / Người nộp',
        description: 'Chọn hoặc nhập thành viên/đội liên quan trên phiếu nhập kho và lưu vào CSDL',
        icon: Users,
        type: 'inbound',
        is_basic: true
    },
    {
        id: 'inbound_production',
        name: 'Lệnh sản xuất',
        description: 'Gắn phiếu nhập kho với một Lệnh sản xuất cụ thể và lưu vào CSDL',
        icon: Factory,
        type: 'inbound',
        is_basic: true
    }
]

export const OUTBOUND_MODULES: OrderModule[] = [
    {
        id: 'outbound_basic',
        name: 'Thông tin cơ bản (Mặc định)',
        description: 'Mã phiếu, Kho xuất, Diễn giải',
        icon: ShoppingCart,
        type: 'outbound',
        is_basic: true
    },
    {
        id: 'outbound_customer',
        name: 'Thông tin Khách hàng',
        description: 'Khách hàng, Địa chỉ, Số điện thoại',
        icon: User,
        type: 'outbound'
    },
    {
        id: 'outbound_type',
        name: 'Phân loại phiếu',
        description: 'Chọn loại phiếu xuất (Xuất bán, Hủy, Chuyển kho...)',
        icon: FileText,
        type: 'outbound'
    },
    {
        id: 'outbound_financials',
        name: 'Tài chính & Doanh thu',
        description: 'Đơn giá, Tổng tiền, Chiết khấu thương mại, Thuế',
        icon: DollarSign,
        type: 'outbound'
    },
    {
        id: 'outbound_images',
        name: 'Hình ảnh chứng từ',
        description: 'Chụp hoặc tải lên ảnh phiếu xuất, biên bản',
        icon: Image,
        type: 'outbound'
    },
    {
        id: 'outbound_logistics',
        name: 'Giao nhận & Vận chuyển',
        description: 'Địa điểm giao hàng, Phương thức vận chuyển, Người nhận',
        icon: MapPin,
        type: 'outbound'
    },
    {
        id: 'outbound_documents',
        name: 'Chứng từ xuất kho',
        description: 'Lệnh xuất kho, Hợp đồng kinh tế',
        icon: FileText,
        type: 'outbound'
    },
    {
        id: 'outbound_accounting',
        name: 'Hạch toán Kế toán',
        description: 'Tài khoản Nợ/Có, Doanh thu, Giá vốn',
        icon: ShieldCheck,
        type: 'outbound'
    },
    {
        id: 'outbound_ui_compact',
        name: 'Giao diện thu gọn',
        description: 'Sử dụng màn hình tạo phiếu nhỏ hơn (Compact Mode)',
        icon: Minimize,
        type: 'outbound'
    },
    {
        id: 'outbound_conversion',
        name: 'Quy đổi đơn vị',
        description: 'Hiển thị cột quy đổi số lượng theo đơn vị đích (VD: Thùng -> Kg)',
        icon: ArrowRightLeft,
        type: 'outbound',
        is_basic: true
    },
    {
        id: 'outbound_batch_lot',
        name: 'Số Lô & Số Batch',
        description: 'Xuất kho đích danh theo Số Lô hoặc Batch sản xuất',
        icon: Hash,
        type: 'outbound',
        is_basic: true
    },
    {
        id: 'outbound_oem',
        name: 'Thương hiệu & Khách OEM',
        description: 'Xuất hàng phân loại theo khách hàng/thương hiệu OEM',
        icon: ShieldCheck,
        type: 'outbound',
        is_basic: true
    },
    {
        id: 'outbound_code_by_type',
        name: 'Mã phiếu theo Loại phiếu',
        description: 'Gắn tiền tố viết tắt loại phiếu phía trước mã phiếu (VD: XB/0001/1226/B) và nhảy STT riêng theo loại phiếu',
        icon: Hash,
        type: 'outbound',
        is_basic: true
    },
    {
        id: 'outbound_member',
        name: 'Thành viên / Người nhận',
        description: 'Chọn hoặc nhập thành viên/đội nhận hàng trên phiếu xuất kho và lưu vào CSDL',
        icon: Users,
        type: 'outbound',
        is_basic: true
    },
    {
        id: 'outbound_production',
        name: 'Lệnh sản xuất',
        description: 'Gắn phiếu xuất kho với một Lệnh sản xuất cụ thể và lưu vào CSDL',
        icon: Factory,
        type: 'outbound',
        is_basic: true
    }
]

export function getAllOrderModules(): OrderModule[] {
    return [...INBOUND_MODULES, ...OUTBOUND_MODULES]
}
