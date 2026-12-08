'use client'
import { useState, useRef, useEffect, useMemo } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import Image from 'next/image'
import { LayoutDashboard, Package, Truck, Settings, LogOut, Warehouse, ChevronRight, ChevronDown, ChevronsDown, ChevronsUp, Building2, Car, List, FolderTree, Map, MapPin, ArrowDownToLine, ArrowUpFromLine, Boxes, ClipboardCheck, Users, BookUser, Shield, BarChart3, History, FileText, TrendingUp, AlertTriangle, PackageSearch, DollarSign, PieChart, Globe, Key, ShieldCheck, Tag, Tags, Layers, ArrowRightLeft, Activity, Star, StickyNote, HardHat, ShieldAlert, QrCode, Printer, Smartphone, Factory, Leaf, ClipboardList, CheckSquare, Hash, Stamp, LayoutGrid, Clock, CalendarClock, FileCheck, Zap, Link2, Scale, Handshake, Sprout, UserCheck, Keyboard, Briefcase, Images, Sparkles, FileSpreadsheet, Landmark, FlaskConical } from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { useRouter } from 'next/navigation'
import { useSidebar } from './SidebarContext'
import { useSystem } from '@/contexts/SystemContext'
import { useUser } from '@/contexts/UserContext'

type MenuItem = {
    id: string // [NEW] Mandatory unique ID
    name: string
    href?: string
    icon: any
    requiredPermission?: string // [NEW] Permissions key
    requiredModule?: string // [NEW] Commercial Module Code
    children?: MenuItem[] // Recursive support
}

const menuItems: MenuItem[] = [
    { id: 'overview', name: 'Tổng quan', href: '/', icon: LayoutDashboard },
    {
        id: 'products_cat',
        name: 'Quản lý sản phẩm',
        icon: Package,
        children: [
            { id: 'products', name: 'Sản phẩm', href: '/products', icon: List, requiredPermission: 'product.view' },
            { id: 'internal_products', name: 'Sản phẩm nội bộ', href: '/internal-products', icon: PackageSearch, requiredModule: 'internal_products' },
            { id: 'product_aliases', name: 'Tên gõ tắt', href: '/product-aliases', icon: Keyboard, requiredModule: 'product_aliases', requiredPermission: 'product.view' },
            { id: 'categories', name: 'Danh mục', href: '/categories', icon: FolderTree, requiredPermission: 'product.view' },
            { id: 'units', name: 'Đơn vị', href: '/units', icon: Boxes, requiredPermission: 'product.view' },
            { id: 'origins', name: 'Xuất xứ', href: '/origins', icon: Globe, requiredPermission: 'product.view' },
            { id: 'lot_codes', name: 'Mã phụ', href: '/warehouses/lot-codes', icon: Tag, requiredPermission: 'product.view' },
            { id: 'stamp_rules', name: 'Cấu hình Dấu Đóng', href: '/warehouses/stamp-rules', icon: Stamp, requiredModule: 'stamp_rules', requiredPermission: 'product.view' },
        ]
    },
    {
        id: 'info_cat',
        name: 'Quản lý thông tin',
        icon: BookUser,
        children: [
            { id: 'suppliers', name: 'Nhà cung cấp', href: '/suppliers', icon: Building2, requiredPermission: 'partner.view' },
            { id: 'vehicles', name: 'Dòng xe', href: '/vehicles', icon: Car, requiredPermission: 'vehicle.view' },
            { id: 'customers', name: 'Khách hàng', href: '/customers', icon: Users, requiredPermission: 'partner.view' },
            { id: 'order_types', name: 'Loại phiếu', href: '/order-types', icon: FileText, requiredPermission: 'warehouse.manage' },
            { id: 'qc', name: 'QC', href: '/qc', icon: ShieldCheck, requiredPermission: 'qc.view' },
            { id: 'work_areas', name: 'Khu vực', href: '/work-areas', icon: MapPin, requiredPermission: 'warehouse.manage' },
            { id: 'material_zones', name: 'Vùng trồng / Nguyên liệu', href: '/material-zones', icon: Sprout, requiredModule: 'material_zone' },
            { id: 'production_places', name: 'Nơi sản xuất / Nhà máy', href: '/production-places', icon: Factory, requiredModule: 'production_place' },
            { id: 'production', name: 'Sản xuất', href: '/production', icon: Factory, requiredPermission: 'production.view' },
            { id: 'members_teams', name: 'Thành viên & Đội', href: '/members-teams', icon: UserCheck, requiredModule: 'member_team_manager' },
            { id: 'integrations', name: 'Kết nối AI & Drive', href: '/integrations', icon: Sparkles, requiredPermission: 'warehouse.manage' },
        ]
    },
    {
        id: 'warehouse_cat',
        name: 'Quản lý Kho',
        icon: Warehouse,
        children: [
            { id: 'infrastructure', name: 'Hạ tầng', href: '/warehouses', icon: Warehouse, requiredPermission: 'warehouse.view' },
            { id: 'warehouse_map', name: 'Sơ đồ kho', href: '/warehouses/map', icon: Map, requiredPermission: 'warehousemap.manage' },
            { id: 'lots', name: 'Quản lý LOT', href: '/warehouses/lots', icon: Boxes, requiredPermission: 'warehouse_lot.view' },
            { id: 'hall_lots', name: 'LOT ở Sảnh', href: '/warehouses/hall-lots', icon: Truck, requiredPermission: 'warehouse_lot.view', requiredModule: 'hall_lot_management' },
            { id: 'warehouse_assign', name: 'Gán vị trí', href: '/warehouses/assign', icon: MapPin, requiredPermission: 'warehouse.view' },
            { id: 'assignment_approval', name: 'Duyệt gán vị trí', href: '/production-lot/assignments', icon: ClipboardCheck, requiredPermission: 'warehouse.view' },
            { id: 'requisitions', name: 'Phiếu xuất SX', href: '/warehouses/requisitions', icon: ArrowUpFromLine, requiredPermission: 'inventory.manage' },
            { id: 'stock_warnings', name: 'Cảnh báo tồn kho', href: '/warehouses/stock-warnings', icon: AlertTriangle, requiredModule: 'stock_warning' },
            { id: 'notes', name: 'Ghi chú vận hành', href: '/operations/notes', icon: StickyNote, requiredPermission: 'warehouse.view' },
        ]
    },
    {
        id: 'qr_scan_parent',
        name: 'Quét mã QR',
        icon: QrCode,
        children: [
            { id: 'web_scanner', name: 'Máy Quét Di Động (Web)', href: '/scanner', icon: Smartphone, requiredPermission: 'warehouse_lot.view' },
            { id: 'pallets', name: 'Quản lý Pallet Quét', href: '/warehouses/pallets', icon: Layers, requiredModule: 'qr_pallets', requiredPermission: 'warehouse_lot.view' },
            { id: 'lot_labels', name: 'Liên kết Tem Thùng', href: '/warehouses/lot-labels', icon: Tags, requiredModule: 'qr_lot_labels', requiredPermission: 'warehouse_lot.view' },
            { id: 'lot_labels_mobile', name: 'Liên kết Tem (Mobile)', href: '/mobile/lot-labels', icon: Smartphone, requiredModule: 'qr_lot_labels_mobile', requiredPermission: 'warehouse_lot.view' },
            { id: 'stamp_lookup', name: 'Tra cứu tem', href: '/tra-cuu-tem', icon: Stamp, requiredModule: 'qr_stamp_lookup' },
            { id: 'qr_assign', name: 'Gán vị trí', href: '/warehouses/scan/assign', icon: MapPin, requiredPermission: 'utility.view', requiredModule: 'utility_qr_assign' },
            { id: 'qr_export', name: 'Xuất kho', href: '/warehouses/scan/export', icon: ArrowUpFromLine, requiredModule: 'qr_export', requiredPermission: 'utility.view' },
            { id: 'qr_export_order', name: 'Lệnh xuất', href: '/warehouses/scan/export-order', icon: FileText, requiredModule: 'qr_export_order', requiredPermission: 'utility.view' },
            { id: 'print_station', name: 'Máy in trạm', href: '/print/station', icon: Printer, requiredModule: 'qr_print_station', requiredPermission: 'utility.view' },
            { id: 'mobile_access', name: 'Mobile', href: '/mobile', icon: Smartphone, requiredModule: 'qr_mobile_access', requiredPermission: 'utility.view' },
            { id: 'production_lot', name: 'LOT Sản Xuất', href: '/production-lot', icon: Boxes, requiredModule: 'qr_production_lot', requiredPermission: 'utility.view' },
        ]
    },
    {
        id: 'construction_cat',
        name: 'Cấp phát hàng hóa',
        icon: HardHat,
        requiredModule: 'site_inventory_manager', // Matches Utility Module ID
        children: [
            { id: 'construction_overview', name: 'Tổng quan', href: '/construction', icon: LayoutDashboard, requiredPermission: 'site_inventory.view' },
            { id: 'site_inventory', name: 'Cấp phát', href: '/site-inventory', icon: ClipboardCheck, requiredPermission: 'site_inventory.view' },
        ]
    },
    {
        id: 'production_cat',
        name: 'Cấp phát sản xuất',
        icon: Factory,
        children: [
            { id: 'production_inventory', name: 'Sổ cấp phát', href: '/production-inventory', icon: ClipboardCheck, requiredPermission: 'production_issue.view' },
        ]
    },
    {
        id: 'fresh_materials_cat',
        name: 'Nguyên liệu tươi',
        icon: Leaf,
        children: [
            { id: 'fresh_batches', name: 'Quản lý lô NLT', href: '/fresh-materials', icon: Leaf, requiredPermission: 'fresh_material.view' },
        ]
    },
    {
        id: 'accounting_cat',
        name: 'Kế toán',
        icon: FileText,
        children: [
            { id: 'inbound', name: 'Nhập kho', href: '/inbound', icon: ArrowDownToLine, requiredPermission: 'inbound.view' },
            { id: 'outbound', name: 'Xuất kho', href: '/outbound', icon: ArrowUpFromLine, requiredPermission: 'outbound.view' },
            { id: 'audit', name: 'Kiểm kê', href: '/operations/audit', icon: ClipboardCheck, requiredPermission: 'audit.view' },
            { id: 'handover', name: 'Bàn giao hàng hóa', href: '/handover', icon: Handshake, requiredModule: 'handover' },
            { id: 'consignment', name: 'Hàng ký gửi', href: '/accounting/consignment', icon: Building2, requiredModule: 'consignment_manager' },
            { id: 'reconciliation', name: 'Đối chiếu', href: '/accounting/reconciliation', icon: Scale, requiredPermission: 'report.view' },
        ]
    },
    {
        id: 'ge_cat',
        name: 'Ge',
        icon: FileSpreadsheet,
        requiredModule: 'ge_tracking',
        children: [
            { id: 'ge_inbound', name: 'Nhập Ge', href: '/ge/inbound', icon: ArrowDownToLine, requiredModule: 'ge_tracking', requiredPermission: 'ge.view' },
            { id: 'ge_outbound', name: 'Xuất Ge', href: '/ge/outbound', icon: ArrowUpFromLine, requiredModule: 'ge_tracking', requiredPermission: 'ge.view' },
        ]
    },
    {
        id: 'delivery_journal_cat',
        name: 'Giao nhận',
        icon: ClipboardList,
        requiredModule: 'delivery_journal',
        children: [
            { id: 'delivery_settings_kho', name: 'Cài đặt giao nhận', href: '/delivery-settings', icon: Settings, requiredPermission: 'delivery_journal.manage' },
            { id: 'delivery_journal_kho', name: 'Nhật ký giao nhận kho', href: '/delivery-journal', icon: ClipboardList },
            { id: 'delivery_journal_single', name: 'Giao nhận trực tiếp (1 bên)', href: '/delivery-journal-single', icon: ArrowRightLeft },
            { id: 'so_lieu', name: 'Số liệu', href: '/so-lieu', icon: ArrowRightLeft },
            { id: 'so_lieu_album', name: 'Album hình ảnh', href: '/so-lieu/album-anh', icon: Images },
            { id: 'job_templates', name: 'Công việc mẫu', href: '/so-lieu/mau-cong-viec', icon: Briefcase, requiredModule: 'delivery_journal' },
            { id: 'so_lieu_approvals', name: 'Duyệt thao tác', href: '/so-lieu/duyet-thao-tac', icon: ShieldCheck },
            { id: 'delivery_shifts_kho', name: 'Ca làm & Thống kê', href: '/delivery-shifts', icon: History },
        ]
    },
    {
        id: 'reports_cat',
        name: 'Báo cáo',
        icon: BarChart3,
        children: [
            { id: 'inventory_report', name: 'Tồn kho', href: '/inventory', icon: Package, requiredPermission: 'inventory.view' },
            { id: 'category_summary_report', name: 'Tổng hợp theo danh mục', href: '/reports/category-summary', icon: PieChart, requiredPermission: 'report.view', requiredModule: 'report_category_summary' },
            { id: 'inventory_aging', name: 'Tồn kho lâu ngày', href: '/reports/inventory-aging', icon: CalendarClock, requiredPermission: 'report.view', requiredModule: 'report_inventory_aging' },
            { id: 'warehouse_status', name: 'Trạng thái kho', href: '/warehouses/status', icon: PieChart, requiredPermission: 'warehouse.view' },
            { id: 'hall_summary', name: 'Thống kê sảnh', href: '/warehouses/hall-summary', icon: LayoutGrid, requiredPermission: 'warehouse.view', requiredModule: 'report_hall_summary' },
            { id: 'floor_1_report', name: 'Báo cáo tầng 1', href: '/reports/floor-1', icon: Layers, requiredPermission: 'report.view', requiredModule: 'report_floor_1' },
            { id: 'warehouse_map_log', name: 'Nhật ký sơ đồ kho', href: '/reports/warehouse-map-log', icon: Map, requiredPermission: 'report.view', requiredModule: 'report_warehouse_map_log' },
            { id: 'stocktake_diff', name: 'Đối chiếu kiểm kê', href: '/reports/stocktake-diff', icon: Scale, requiredPermission: 'report.view', requiredModule: 'report_stocktake_diff' },
            { id: 'bank_report_reconciliation', name: 'Báo cáo ngân hàng', href: '/reports/bank-report', icon: Landmark, requiredPermission: 'report.view', requiredModule: 'report_bank_reconciliation' },
            { id: 'warehouse_movements', name: 'Diễn biến kho (Sạch)', href: '/reports/warehouse-movements', icon: TrendingUp, requiredPermission: 'report.view', requiredModule: 'report_warehouse_movements' },
            { id: 'history', name: 'Lịch sử thao tác', href: '/operation-history', icon: Clock, requiredPermission: 'report.view' },
            { id: 'customer_docs', name: 'Chứng từ khách hàng', href: '/reports/customer-docs', icon: FileCheck, requiredPermission: 'report.view' },
            { id: 'supplier_debts', name: 'Công nợ NCC', href: '/reports/supplier-debts', icon: DollarSign, requiredPermission: 'report.view' },
            { id: 'accounting_history', name: 'Nhật ký xuất nhập', href: '/reports/accounting-history', icon: ArrowRightLeft, requiredPermission: 'report.view' },
            { id: 'lot_history', name: 'Nhật ký xuất nhập LOT', href: '/reports/lot-history', icon: History, requiredPermission: 'report.view' },
            { id: 'picking_productivity', name: 'Năng suất lấy hàng', href: '/reports/picking-productivity', icon: Zap, requiredPermission: 'report.view', requiredModule: 'report_picking_productivity' },
            { id: 'linked_journal', name: 'Nhật ký liên kết', href: '/reports/linked-journal', icon: Link2, requiredPermission: 'report.view' },
        ]
    },
    {
        id: 'simulation_cat',
        name: 'Mô phỏng',
        icon: FlaskConical,
        requiredModule: 'simulation_workspace',
        children: [
            { id: 'simulation_reconciliation', name: 'Đối chiếu tồn kho', href: '/simulation/reconciliation', icon: Scale, requiredModule: 'simulation_workspace' },
        ]
    },
    {
        id: 'print_cat',
        name: 'In ấn',
        icon: Printer,
        children: [
            { id: 'print_bank_report', name: 'Phiếu ngân hàng', href: '/print/bank-report', icon: FileText, requiredModule: 'print_bank_report' },
            { id: 'bank_inbound', name: 'Nhập ngân hàng', href: '/bank-inbound', icon: ArrowDownToLine, requiredModule: 'bank_inbound' },
            { id: 'bank_outbound', name: 'Xuất ngân hàng', href: '/bank-outbound', icon: ArrowUpFromLine, requiredModule: 'bank_outbound' },
            { id: 'print_sequence_number', name: 'In số thứ tự', href: '/print/production-lot?type=sheet', icon: Hash, requiredModule: 'print_sequence_number' },
            { id: 'print_goods_recording_map', name: 'In sơ đồ ghi hàng', href: '/print/goods-recording-map', icon: LayoutGrid, requiredModule: 'print_goods_recording_map' },
        ]
    },
    {
        id: 'work_cat',
        name: 'Công việc',
        icon: ClipboardCheck,
        children: [
            { id: 'simple_production_plan', name: 'Kế hoạch Sản xuất', href: '/work/simple-production-plans', icon: ClipboardCheck, requiredModule: 'simple_production_plan' },
            { id: 'production_plan', name: 'Kế hoạch SX & Quyết toán', href: '/work/production-plans', icon: Factory, requiredModule: 'production_plan' },
            { id: 'work_plan', name: 'Kế hoạch & Đánh giá CV', href: '/work/plans', icon: CalendarClock, requiredModule: 'work_plan' },
            { id: 'shift_tasks', name: 'Giao việc & Bàn giao ca', href: '/work/tasks', icon: CheckSquare, requiredModule: 'shift_tasks' },
            { id: 'export_order', name: 'Lệnh xuất kho', href: '/work/export-order', icon: ArrowUpFromLine, requiredModule: 'work_export_order' },
            { id: 'internal_inventory', name: 'Kiểm kê nội bộ', href: '/work/inventory', icon: ClipboardCheck },
        ]
    },
    {
        id: 'users_cat',
        name: 'Người dùng',
        icon: Shield,
        children: [
            { id: 'users_list', name: 'Người dùng', href: '/users', icon: Shield },
            { id: 'roles', name: 'Vai trò', href: '/users/roles', icon: BookUser },
            { id: 'permissions', name: 'Phân quyền', href: '/users/permissions', icon: Key },
        ]
    },
    { id: 'settings', name: 'Cài đặt', href: '/settings', icon: Settings },
]

type ParentMenuTheme = {
    button: string
    buttonActive: string
    iconBox: string
    iconBoxActive: string
    chevron: string
    subBorder: string
}

const DEFAULT_PARENT_THEME: ParentMenuTheme = {
    button: 'bg-stone-50/80 text-stone-700 border-stone-200/70 hover:bg-stone-100/90',
    buttonActive: 'bg-stone-100 text-stone-900 border-stone-300/80',
    iconBox: 'bg-stone-200/70 text-stone-600 group-hover:bg-stone-300/70',
    iconBoxActive: 'bg-stone-600 text-white shadow-sm',
    chevron: 'text-stone-500',
    subBorder: 'border-stone-200',
}

const PARENT_MENU_THEMES: Record<string, ParentMenuTheme> = {
    products_cat: {
        button: 'bg-blue-50/75 text-blue-800 border-blue-100/90 hover:bg-blue-100/80',
        buttonActive: 'bg-blue-100/90 text-blue-900 border-blue-200',
        iconBox: 'bg-blue-100 text-blue-600 group-hover:bg-blue-200/80',
        iconBoxActive: 'bg-blue-600 text-white shadow-sm',
        chevron: 'text-blue-500',
        subBorder: 'border-blue-200',
    },
    info_cat: {
        button: 'bg-indigo-50/75 text-indigo-800 border-indigo-100/90 hover:bg-indigo-100/80',
        buttonActive: 'bg-indigo-100/90 text-indigo-900 border-indigo-200',
        iconBox: 'bg-indigo-100 text-indigo-600 group-hover:bg-indigo-200/80',
        iconBoxActive: 'bg-indigo-600 text-white shadow-sm',
        chevron: 'text-indigo-500',
        subBorder: 'border-indigo-200',
    },
    warehouse_cat: {
        button: 'bg-emerald-50/75 text-emerald-800 border-emerald-100/90 hover:bg-emerald-100/80',
        buttonActive: 'bg-emerald-100/90 text-emerald-900 border-emerald-200',
        iconBox: 'bg-emerald-100 text-emerald-600 group-hover:bg-emerald-200/80',
        iconBoxActive: 'bg-emerald-600 text-white shadow-sm',
        chevron: 'text-emerald-500',
        subBorder: 'border-emerald-200',
    },
    qr_scan_parent: {
        button: 'bg-violet-50/75 text-violet-800 border-violet-100/90 hover:bg-violet-100/80',
        buttonActive: 'bg-violet-100/90 text-violet-900 border-violet-200',
        iconBox: 'bg-violet-100 text-violet-600 group-hover:bg-violet-200/80',
        iconBoxActive: 'bg-violet-600 text-white shadow-sm',
        chevron: 'text-violet-500',
        subBorder: 'border-violet-200',
    },
    construction_cat: {
        button: 'bg-amber-50/80 text-amber-900 border-amber-200/70 hover:bg-amber-100/80',
        buttonActive: 'bg-amber-100/90 text-amber-950 border-amber-300/80',
        iconBox: 'bg-amber-100 text-amber-600 group-hover:bg-amber-200/80',
        iconBoxActive: 'bg-amber-600 text-white shadow-sm',
        chevron: 'text-amber-600',
        subBorder: 'border-amber-200',
    },
    production_cat: {
        button: 'bg-orange-50/75 text-orange-800 border-orange-100/90 hover:bg-orange-100/80',
        buttonActive: 'bg-orange-100/90 text-orange-900 border-orange-200',
        iconBox: 'bg-orange-100 text-orange-600 group-hover:bg-orange-200/80',
        iconBoxActive: 'bg-orange-600 text-white shadow-sm',
        chevron: 'text-orange-500',
        subBorder: 'border-orange-200',
    },
    fresh_materials_cat: {
        button: 'bg-lime-50/80 text-lime-800 border-lime-200/70 hover:bg-lime-100/80',
        buttonActive: 'bg-lime-100/90 text-lime-900 border-lime-300/80',
        iconBox: 'bg-lime-100 text-lime-700 group-hover:bg-lime-200/80',
        iconBoxActive: 'bg-lime-600 text-white shadow-sm',
        chevron: 'text-lime-600',
        subBorder: 'border-lime-200',
    },
    accounting_cat: {
        button: 'bg-rose-50/75 text-rose-800 border-rose-100/90 hover:bg-rose-100/80',
        buttonActive: 'bg-rose-100/90 text-rose-900 border-rose-200',
        iconBox: 'bg-rose-100 text-rose-600 group-hover:bg-rose-200/80',
        iconBoxActive: 'bg-rose-600 text-white shadow-sm',
        chevron: 'text-rose-500',
        subBorder: 'border-rose-200',
    },
    ge_cat: {
        button: 'bg-teal-50/75 text-teal-800 border-teal-100/90 hover:bg-teal-100/80',
        buttonActive: 'bg-teal-100/90 text-teal-900 border-teal-200',
        iconBox: 'bg-teal-100 text-teal-600 group-hover:bg-teal-200/80',
        iconBoxActive: 'bg-teal-600 text-white shadow-sm',
        chevron: 'text-teal-500',
        subBorder: 'border-teal-200',
    },
    delivery_journal_cat: {
        button: 'bg-sky-50/75 text-sky-800 border-sky-100/90 hover:bg-sky-100/80',
        buttonActive: 'bg-sky-100/90 text-sky-900 border-sky-200',
        iconBox: 'bg-sky-100 text-sky-600 group-hover:bg-sky-200/80',
        iconBoxActive: 'bg-sky-600 text-white shadow-sm',
        chevron: 'text-sky-500',
        subBorder: 'border-sky-200',
    },
    reports_cat: {
        button: 'bg-cyan-50/75 text-cyan-800 border-cyan-100/90 hover:bg-cyan-100/80',
        buttonActive: 'bg-cyan-100/90 text-cyan-900 border-cyan-200',
        iconBox: 'bg-cyan-100 text-cyan-700 group-hover:bg-cyan-200/80',
        iconBoxActive: 'bg-cyan-600 text-white shadow-sm',
        chevron: 'text-cyan-600',
        subBorder: 'border-cyan-200',
    },
    simulation_cat: {
        button: 'bg-fuchsia-50/75 text-fuchsia-800 border-fuchsia-100/90 hover:bg-fuchsia-100/80',
        buttonActive: 'bg-fuchsia-100/90 text-fuchsia-900 border-fuchsia-200',
        iconBox: 'bg-fuchsia-100 text-fuchsia-600 group-hover:bg-fuchsia-200/80',
        iconBoxActive: 'bg-fuchsia-600 text-white shadow-sm',
        chevron: 'text-fuchsia-500',
        subBorder: 'border-fuchsia-200',
    },
    print_cat: {
        button: 'bg-pink-50/75 text-pink-800 border-pink-100/90 hover:bg-pink-100/80',
        buttonActive: 'bg-pink-100/90 text-pink-900 border-pink-200',
        iconBox: 'bg-pink-100 text-pink-600 group-hover:bg-pink-200/80',
        iconBoxActive: 'bg-pink-600 text-white shadow-sm',
        chevron: 'text-pink-500',
        subBorder: 'border-pink-200',
    },
    work_cat: {
        button: 'bg-amber-50/75 text-amber-800 border-amber-100/90 hover:bg-amber-100/80',
        buttonActive: 'bg-amber-100/90 text-amber-900 border-amber-200',
        iconBox: 'bg-amber-100 text-amber-600 group-hover:bg-amber-200/80',
        iconBoxActive: 'bg-amber-600 text-white shadow-sm',
        chevron: 'text-amber-500',
        subBorder: 'border-amber-200',
    },
    users_cat: {
        button: 'bg-slate-100/80 text-slate-800 border-slate-200/80 hover:bg-slate-200/70',
        buttonActive: 'bg-slate-200/80 text-slate-900 border-slate-300',
        iconBox: 'bg-slate-200/80 text-slate-600 group-hover:bg-slate-300/80',
        iconBoxActive: 'bg-slate-700 text-white shadow-sm',
        chevron: 'text-slate-500',
        subBorder: 'border-slate-300',
    },
}

type CompanyInfo = {
    name: string
    logo_url: string | null
}

export default function Sidebar() {
    const pathname = usePathname()
    const router = useRouter()
    const { isCollapsed, setCollapsed, isReady, isMobileMenuOpen, setMobileMenuOpen } = useSidebar()
    const { currentSystem, systemType, hasModule } = useSystem()
    const { profile, toggleFavorite, checkSubscription } = useUser() // Get checkSubscription
    const [expandedMenus, setExpandedMenus] = useState<string[]>([])
    const isInitialized = useRef(false)
    const lastExpandedPathRef = useRef<string>('')

    const [openSubMenus, setOpenSubMenus] = useState<string[]>([])
    const sidebarRef = useRef<HTMLElement>(null)
    const navRef = useRef<HTMLElement>(null)
    const menuGroupRefs = useRef<Record<string, HTMLDivElement | null>>({})
    const [companyInfo, setCompanyInfo] = useState<CompanyInfo>({ name: 'Toàn Thắng', logo_url: null })

    // Utility helper
    const isUtilityEnabled = (utilityId: string) => {
        // 1. Check new structure
        if (Array.isArray(currentSystem?.utility_modules) && currentSystem.utility_modules.includes(utilityId)) {
            return true
        }

        // 2. Fallback for legacy structure
        if (!currentSystem?.modules) return false
        const modules = typeof currentSystem.modules === 'string'
            ? JSON.parse(currentSystem.modules)
            : currentSystem.modules
        return Array.isArray(modules?.utility_modules) && modules.utility_modules.includes(utilityId)
    }

    const isLotSyncEnabled = isUtilityEnabled('lot_accounting_sync')

    // Filter menu items based on hidden_menus from profile (System Specific) and Utility Modules
    const visibleMenuItems = useMemo(() => {
        // Use account_level for simple role checking
        // Level 1 = Super Admin, Level 2 = Company Admin, Level 3 = Employee
        const accountLevel = profile?.account_level ?? 3
        const isSuperUser = profile?.email === 'tungdibui2609@gmail.com'
        const userPermissions = profile?.permissions || []

        // Level 1 (Super Admin) and Level 2 (Company Admin) can see admin menus
        const canAccessAdminMenus = isSuperUser || accountLevel <= 2

        // Helper: Check if user has specific permission (or is Admin)
        const hasPermission = (code?: string) => {
            if (canAccessAdminMenus) return true // Admins have broad access
            if (!code) return true // No permission required
            if (code === 'ge.view' && userPermissions.includes('ge.manage')) return true
            return userPermissions.includes(code) || userPermissions.includes('system.full_access')
        }

        return menuItems.map(item => {
            // 1. Check Commercial Subscription
            if (item.requiredModule && !checkSubscription(item.requiredModule)) {
                return null
            }

            // Check Admin Menu Restriction
            if ((item.name === 'Người dùng' || item.name === 'Cài đặt') && !canAccessAdminMenus) {
                return null
            }
            if (item.id === 'construction_cat' && !isUtilityEnabled('site_inventory_manager')) {
                return null
            }
            if (item.id === 'production_cat' && !isUtilityEnabled('production_inventory_manager')) {
                return null
            }
            if (item.id === 'fresh_materials_cat' && !isUtilityEnabled('fresh_material_manager')) {
                return null
            }
            // Check Item Permission
            if (item.requiredPermission && !hasPermission(item.requiredPermission)) {
                return null
            }

            // Merge System-wide hidden menus AND User-specific hidden menus
            const systemHidden = currentSystem?.hidden_menus || []
            const userHidden = profile?.hidden_menus?.[systemType] || []
            const allHidden = [...new Set([...systemHidden, ...userHidden])]

            // If parent is hidden, don't show
            if (allHidden.includes(item.id) || allHidden.includes(item.name)) return null

            // Filter children
            if (item.children) {
                const visibleChildren = item.children.filter(child => {
                    // Check subscription for child
                    if (child.requiredModule && !checkSubscription(child.requiredModule)) return false

                    // Check Module Gating for children with requiredModule (product, utility, etc.)
                    if (child.requiredModule && !hasModule(child.requiredModule)) return false

                    // Check all hidden menus (both system and user)
                    if (allHidden.includes(child.id) || allHidden.includes(child.name)) return false

                    // Check Permission
                    if (child.requiredPermission && !hasPermission(child.requiredPermission)) return false

                    // Check Utility Module Gating
                    if (child.name === 'Nhật ký liên kết' && !isLotSyncEnabled) return false

                    return true
                })
                if (visibleChildren.length === 0) return null // Hide parent if all children hidden
                return { ...item, children: visibleChildren }
            }

            return item
        }).filter(Boolean) as MenuItem[] // Remove nulls
    }, [profile, systemType, currentSystem, isLotSyncEnabled, checkSubscription, hasModule])

    // Favorites Logic
    const favoriteItems = useMemo(() => {
        const favHrefs = profile?.favorite_menus || []
        if (favHrefs.length === 0) return []

        const allFlatItems: { name: string; href: string; icon: any }[] = []
        visibleMenuItems.forEach(item => {
            if (item.href) {
                allFlatItems.push({ name: item.name, href: item.href, icon: item.icon })
            }
            if (item.children) {
                item.children.forEach(child => {
                    if (child.href) {
                        allFlatItems.push({ name: child.name, href: child.href, icon: child.icon })
                    }
                })
            }
        })

        return allFlatItems.filter(item => favHrefs.includes(item.href))
    }, [profile?.favorite_menus, visibleMenuItems])


    const isMenuActive = (item: MenuItem) => {
        if (item.href) {
            const itemPath = item.href.split('?')[0]
            return pathname === itemPath || (itemPath !== '/' && pathname.startsWith(itemPath))
        }
        if (item.children) {
            return item.children.some(child => {
                if (!child.href) return false
                const childPath = child.href.split('?')[0]
                return pathname === childPath || (childPath !== '/' && pathname.startsWith(childPath))
            })
        }
        return false
    }

    // Collapsed state logic for rendering
    const showCollapsed = !isReady || (isCollapsed && !isMobileMenuOpen)
    const showExpanded = isReady && (!isCollapsed || isMobileMenuOpen)

    // Load expanded menus from localStorage on mount
    useEffect(() => {
        if (!isReady) return
        const saved = localStorage.getItem('sidebar_expanded_menus')
        if (saved) {
            try {
                setExpandedMenus(JSON.parse(saved))
            } catch (e) {
                console.error('Failed to parse sidebar_expanded_menus', e)
            }
        }
        isInitialized.current = true
    }, [isReady])

    // Auto-expand the menu containing the active page on navigation
    useEffect(() => {
        if (!isReady || pathname === lastExpandedPathRef.current) return

        const activeItem = visibleMenuItems.find(item => isMenuActive(item))
        if (activeItem && activeItem.children) {
            setExpandedMenus(prev => {
                if (prev.includes(activeItem.name)) return prev
                return [...prev, activeItem.name]
            })
            // Update ref to avoid expansion on same path
            lastExpandedPathRef.current = pathname
        }
    }, [pathname, isReady, visibleMenuItems])

    // Save expanded menus to localStorage when they change
    useEffect(() => {
        if (isInitialized.current) {
            localStorage.setItem('sidebar_expanded_menus', JSON.stringify(expandedMenus))
        }
    }, [expandedMenus])

    // Fetch company info
    useEffect(() => {
        const companyId = profile?.company_id
        if (!companyId) return

        async function fetchCompanyInfo() {
            const { data } = await supabase
                .from('company_settings')
                .select('name, short_name, logo_url')
                .eq('id', companyId!)
                .single()

            if (data) {
                const info = data as any
                setCompanyInfo({
                    name: info.short_name || info.name,
                    logo_url: info.logo_url ? `${info.logo_url}?t=${new Date().getTime()}` : null
                })
            }
        }
        fetchCompanyInfo()

        // Subscribe to changes
        const channel = supabase
            .channel(`company_settings_${companyId}`)
            .on('postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'company_settings',
                    filter: `id=eq.${companyId}`
                },
                payload => {
                    const newData = payload.new as any
                    setCompanyInfo({
                        name: newData.short_name || newData.name,
                        logo_url: newData.logo_url ? `${newData.logo_url}?t=${new Date().getTime()}` : null
                    })
                }
            )
            .subscribe()

        return () => {
            supabase.removeChannel(channel)
        }
    }, [profile?.company_id])

    // Click outside to collapse (Desktop) or close (Mobile)
    useEffect(() => {
        if (!isReady) return

        function handleClickOutside(event: MouseEvent) {
            if (sidebarRef.current && !sidebarRef.current.contains(event.target as Node)) {
                // Desktop: Auto collapse if expanded (optional, keeping existing behavior)
                // Actually, existing behavior was to collapse on click outside.
                if (window.innerWidth >= 768) {
                    if (!isCollapsed) {
                        setCollapsed(true)
                    }
                } else {
                    // Mobile: Close menu if open (handled by backdrop usually, but good fallback)
                    if (isMobileMenuOpen) {
                        setMobileMenuOpen(false)
                    }
                }
            }
        }

        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [isCollapsed, setCollapsed, isReady, isMobileMenuOpen, setMobileMenuOpen])

    const handleLogout = async () => {
        await supabase.auth.signOut()
        router.push('/login')
    }

    const expandableMenuNames = useMemo(
        () => visibleMenuItems.filter(item => item.children && item.children.length > 0).map(item => item.name),
        [visibleMenuItems]
    )
    const allExpanded = expandableMenuNames.length > 0 && expandableMenuNames.every(name => expandedMenus.includes(name))
    const noneExpanded = expandedMenus.length === 0

    const scrollMenuIntoView = (menuName: string) => {
        requestAnimationFrame(() => {
            const nav = navRef.current
            const groupEl = menuGroupRefs.current[menuName]
            if (!nav || !groupEl) return

            const navRect = nav.getBoundingClientRect()
            const groupRect = groupEl.getBoundingClientRect()
            const padding = 10

            let targetScrollTop: number | null = null

            if (groupRect.height >= navRect.height - padding * 2) {
                // Nhóm quá cao so với màn hình -> đưa đầu menu cha lên sát mép trên để thấy được nhiều mục con nhất
                targetScrollTop = nav.scrollTop + (groupRect.top - navRect.top) - padding
            } else if (groupRect.bottom > navRect.bottom - padding) {
                // Phần đáy của menu con bị khuất bên dưới -> cuộn xuống vừa đủ để thấy trọn cả menu cha lẫn tất cả con
                targetScrollTop = nav.scrollTop + (groupRect.bottom - navRect.bottom) + padding
            } else if (groupRect.top < navRect.top + padding) {
                // Phần đầu bị khuất bên trên -> cuộn lên vừa đủ
                targetScrollTop = nav.scrollTop - (navRect.top - groupRect.top) - padding
            }

            if (targetScrollTop !== null) {
                nav.scrollTo({
                    top: Math.max(0, targetScrollTop),
                    behavior: 'smooth',
                })
            }
        })
    }

    const toggleMenu = (menuName: string) => {
        const willExpand = !expandedMenus.includes(menuName)
        setExpandedMenus(prev =>
            prev.includes(menuName)
                ? prev.filter(m => m !== menuName)
                : [...prev, menuName]
        )
        if (willExpand) {
            scrollMenuIntoView(menuName)
        }
    }

    const expandAllMenus = () => {
        setExpandedMenus(expandableMenuNames)
    }

    const collapseAllMenus = () => {
        setExpandedMenus([])
    }

    const handleMenuClick = () => {
        // Desktop: Expand if collapsed
        if (isCollapsed && window.innerWidth >= 768) {
            setCollapsed(false)
        }
    }

    const handleLinkClick = () => {
        handleMenuClick()
        // Mobile: Close menu on link click
        if (window.innerWidth < 768) {
            setMobileMenuOpen(false)
        }
    }


    // Use consistent initial width for SSR.
    // Desktop: md:w-16 or md:w-56
    // Mobile: w-[280px] fixed
    const sidebarDesktopWidth = isReady ? (isCollapsed ? 'md:w-16' : 'md:w-56') : 'md:w-16'

    return (
        <>
            {/* Mobile Backdrop */}
            {isMobileMenuOpen && (
                <div
                    className="fixed inset-0 bg-black/50 z-40 md:hidden animate-fade-in"
                    onClick={() => setMobileMenuOpen(false)}
                />
            )}

            <aside
                ref={sidebarRef}
                className={`fixed left-0 top-0 z-50 h-screen flex flex-col bg-white border-r border-stone-200 transition-all duration-300
                    w-[280px] ${sidebarDesktopWidth}
                    ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0
                `}
                style={{
                    boxShadow: '4px 0 15px rgba(0, 0, 0, 0.03)',
                }}
            >
                {/* LOGO AREA */}
                <div
                    className="h-14 flex items-center justify-between px-3 border-b border-stone-100 cursor-pointer"
                    style={{
                        background: 'linear-gradient(180deg, rgba(16, 185, 129, 0.05) 0%, transparent 100%)',
                    }}
                    onClick={handleMenuClick}
                >
                    <div className={`relative flex items-center gap-2 ${(!isReady || (isCollapsed && !isMobileMenuOpen)) ? 'justify-center w-full' : ''}`}>
                        <div
                            className="relative w-9 h-9 rounded-lg overflow-hidden flex-shrink-0"
                            style={{
                                background: companyInfo.logo_url ? 'transparent' : 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                                boxShadow: '0 2px 8px rgba(5, 150, 105, 0.3)',
                            }}
                        >
                            <Image
                                src={companyInfo.logo_url || "/logoanywarehouse.png"}
                                alt={companyInfo.name}
                                fill
                                sizes="36px"
                                className="object-contain p-1"
                            />
                        </div>
                        {isReady && (!isCollapsed || isMobileMenuOpen) && (
                            <div>
                                <h1 className="font-bold text-sm text-stone-800 tracking-tight truncate max-w-[150px]">{companyInfo.name}</h1>
                                <p className="text-[10px] font-semibold text-emerald-600">{currentSystem?.name || '...'}</p>
                            </div>
                        )}
                    </div>
                </div>

                {/* NAVIGATION */}
                <nav ref={navRef} className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
                    {/* Quick Access Section */}
                    {favoriteItems.length > 0 && (
                        <div className="mb-4">
                            <div className={`px-3 mb-1 flex items-center gap-2 ${showCollapsed ? 'hidden' : ''}`}>
                                <Star size={12} className="text-amber-500 fill-amber-500" />
                                <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider">Quick Access</span>
                            </div>
                            <div className="space-y-0.5">
                                {favoriteItems.map((item) => {
                                    const Icon = item.icon
                                    const isActive = item.href ? pathname === item.href : false

                                    if (!item.href) return null

                                    return (
                                        <Link
                                            key={`fav-${item.href}`}
                                            href={item.href}
                                            onClick={handleLinkClick}
                                            className={`group relative flex items-center gap-2 px-2.5 py-1.5 rounded-lg transition-all duration-200 ${isActive
                                                ? 'text-white'
                                                : 'text-stone-600 hover:text-emerald-600 hover:bg-emerald-50'
                                                } ${showCollapsed ? 'justify-center px-2' : ''}`}
                                            style={isActive ? {
                                                background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                                                boxShadow: '0 2px 8px rgba(5, 150, 105, 0.3)',
                                            } : {}}
                                            title={showCollapsed ? item.name : undefined}
                                        >
                                            <div className={`p-1 rounded transition-all duration-200 ${isActive
                                                ? 'bg-white/20'
                                                : 'bg-stone-100 group-hover:bg-emerald-100'
                                                }`}>
                                                <Icon size={14} strokeWidth={isActive ? 2.5 : 2} />
                                            </div>
                                            {!showCollapsed && <span className="text-xs font-medium truncate flex-1">{item.name}</span>}
                                        </Link>
                                    )
                                })}
                            </div>
                            {!showCollapsed && <div className="mx-3 mt-2 border-b border-stone-100" />}
                        </div>
                    )}

                    {/* Expand / Collapse All Parent Menus */}
                    {showExpanded && expandableMenuNames.length > 0 && (
                        <div className="mb-2 flex items-center gap-1.5 px-0.5">
                            <button
                                type="button"
                                onClick={expandAllMenus}
                                disabled={allExpanded}
                                className={`flex-1 flex items-center justify-center gap-1 py-1 px-2 rounded-md text-[11px] font-medium border transition-all duration-150 ${allExpanded
                                    ? 'bg-stone-50 text-stone-300 border-stone-100 cursor-not-allowed'
                                    : 'bg-white text-stone-600 border-stone-200 hover:text-emerald-700 hover:bg-emerald-50 hover:border-emerald-200'
                                    }`}
                                title="Mở tất cả menu"
                            >
                                <ChevronsDown size={12} />
                                <span>Mở hết</span>
                            </button>
                            <button
                                type="button"
                                onClick={collapseAllMenus}
                                disabled={noneExpanded}
                                className={`flex-1 flex items-center justify-center gap-1 py-1 px-2 rounded-md text-[11px] font-medium border transition-all duration-150 ${noneExpanded
                                    ? 'bg-stone-50 text-stone-300 border-stone-100 cursor-not-allowed'
                                    : 'bg-white text-stone-600 border-stone-200 hover:text-amber-700 hover:bg-amber-50 hover:border-amber-200'
                                    }`}
                                title="Thu gọn tất cả menu"
                            >
                                <ChevronsUp size={12} />
                                <span>Thu gọn</span>
                            </button>
                        </div>
                    )}

                    {visibleMenuItems.map((item) => {
                        const Icon = item.icon
                        const hasChildren = item.children && item.children.length > 0
                        const isExpanded = expandedMenus.includes(item.name) && showExpanded
                        const isActive = isMenuActive(item)

                        // Parent menu with children
                        if (hasChildren) {
                            const theme = PARENT_MENU_THEMES[item.id] || DEFAULT_PARENT_THEME
                            const isHighlighted = isActive || isExpanded

                            return (
                                <div
                                    key={item.name}
                                    ref={(el) => {
                                        menuGroupRefs.current[item.name] = el
                                    }}
                                >
                                    <button
                                        onClick={() => {
                                            handleMenuClick()
                                            if (showExpanded) toggleMenu(item.name)
                                        }}
                                        className={`group relative flex items-center gap-2 px-2.5 py-2 rounded-lg border transition-all duration-200 w-full ${isHighlighted
                                            ? theme.buttonActive
                                            : theme.button
                                            } ${showCollapsed ? 'justify-center px-2' : ''}`}
                                        title={showCollapsed ? item.name : undefined}
                                    >
                                        <div className={`p-1.5 rounded-md transition-all duration-200 ${isHighlighted
                                            ? theme.iconBoxActive
                                            : theme.iconBox
                                            }`}>
                                            <Icon size={16} strokeWidth={isHighlighted ? 2.5 : 2} />
                                        </div>

                                        {showExpanded && (
                                            <>
                                                <span className="text-xs font-semibold flex-1 text-left tracking-tight">{item.name}</span>
                                                {isExpanded ? (
                                                    <ChevronDown size={14} className={theme.chevron} />
                                                ) : (
                                                    <ChevronRight size={14} className={theme.chevron} />
                                                )}
                                            </>
                                        )}
                                    </button>

                                    {/* Sub-menu */}
                                    {isExpanded && (
                                        <div className={`ml-3 mt-1 pb-1.5 space-y-0.5 border-l-2 ${theme.subBorder} pl-2`}>
                                            {item.children!.map((child) => {
                                                const ChildIcon = child.icon
                                                // Ensure href exists before using it
                                                if (!child.href) return null

                                                const childPath = child.href.split('?')[0]
                                                const isChildActive = child.href.includes('?')
                                                    ? pathname === childPath && (typeof window !== 'undefined' && window.location.search ? window.location.search.includes(child.href.split('?')[1]) : true)
                                                    : pathname === child.href || (child.href !== '/warehouses' && pathname.startsWith(child.href + '/'))

                                                return (
                                                    <Link
                                                        key={child.href}
                                                        href={child.href}
                                                        onClick={handleLinkClick}
                                                        className={`group flex items-center gap-2 px-2.5 py-1.5 rounded-md transition-all duration-200 ${isChildActive
                                                            ? 'text-white'
                                                            : 'text-stone-600 hover:text-emerald-600 hover:bg-emerald-50'
                                                            }`}
                                                        style={isChildActive ? {
                                                            background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                                                            boxShadow: '0 2px 8px rgba(5, 150, 105, 0.3)',
                                                        } : {}}
                                                    >
                                                        <div className={`p-1 rounded transition-all duration-200 ${isChildActive
                                                            ? 'bg-white/20'
                                                            : 'bg-stone-100 group-hover:bg-emerald-100'
                                                            }`}>
                                                            <ChildIcon size={14} strokeWidth={isChildActive ? 2.5 : 2} />
                                                        </div>
                                                        <span className="text-xs font-medium flex-1">{child.name}</span>
                                                        <button
                                                            onClick={(e) => {
                                                                e.preventDefault()
                                                                e.stopPropagation()
                                                                toggleFavorite(child.href!)
                                                            }}
                                                            className={`p-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity ${profile?.favorite_menus?.includes(child.href)
                                                                ? 'text-amber-500 opacity-100'
                                                                : 'text-stone-300 hover:text-emerald-500'
                                                                }`}
                                                        >
                                                            <Star size={12} fill={profile?.favorite_menus?.includes(child.href) ? "currentColor" : "none"} />
                                                        </button>
                                                    </Link>
                                                )
                                            })}
                                        </div>
                                    )}
                                </div>
                            )
                        }

                        // Regular menu item
                        if (!item.href) return null // Skip if no href for leaf item

                        const isItemActive = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href))

                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                onClick={handleLinkClick}
                                className={`group relative flex items-center gap-2 px-2.5 py-2 rounded-lg transition-all duration-200 ${isItemActive
                                    ? 'text-white'
                                    : 'text-stone-600 hover:text-emerald-600 hover:bg-emerald-50'
                                    } ${showCollapsed ? 'justify-center px-2' : ''}`}
                                style={isItemActive ? {
                                    background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                                    boxShadow: '0 2px 8px rgba(5, 150, 105, 0.3)',
                                } : {}}
                                title={showCollapsed ? item.name : undefined}
                            >
                                {/* Active indicator bar */}
                                {isItemActive && showExpanded && (
                                    <div
                                        className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-6 rounded-r-full bg-emerald-400"
                                        style={{
                                            boxShadow: '0 0 6px rgba(16, 185, 129, 0.6)',
                                        }}
                                    />
                                )}

                                <div className={`p-1.5 rounded-md transition-all duration-200 ${isItemActive
                                    ? 'bg-white/20'
                                    : 'bg-stone-100 group-hover:bg-emerald-100'
                                    }`}>
                                    <Icon size={16} strokeWidth={isItemActive ? 2.5 : 2} />
                                </div>

                                {showExpanded && (
                                    <>
                                        <span className="text-xs font-medium flex-1">{item.name}</span>
                                        <div className="flex items-center gap-1">
                                            <button
                                                onClick={(e) => {
                                                    e.preventDefault()
                                                    e.stopPropagation()
                                                    toggleFavorite(item.href!)
                                                }}
                                                className={`p-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity ${profile?.favorite_menus?.includes(item.href)
                                                    ? 'text-amber-500 opacity-100'
                                                    : 'text-stone-300 hover:text-emerald-500'
                                                    }`}
                                            >
                                                <Star size={12} fill={profile?.favorite_menus?.includes(item.href) ? "currentColor" : "none"} />
                                            </button>
                                            <ChevronRight
                                                size={14}
                                                className={`transition-all duration-200 ${isItemActive
                                                    ? 'opacity-100 text-white/70'
                                                    : 'opacity-0 group-hover:opacity-50 -translate-x-2 group-hover:translate-x-0'
                                                    }`}
                                            />
                                        </div>
                                    </>
                                )}
                            </Link>
                        )
                    })}
                    {/* SUPER ADMIN LINK */}
                    {profile?.email === 'tungdibui2609@gmail.com' && (
                        <div className="mt-4 pt-4 border-t border-stone-100 dark:border-zinc-800">
                            <Link
                                href="/admin/companies"
                                onClick={handleLinkClick}
                                className={`group relative flex items-center gap-2 px-2.5 py-2 rounded-lg transition-all duration-200 text-stone-600 hover:text-emerald-600 hover:bg-emerald-50 ${showCollapsed ? 'justify-center px-2' : ''}`}
                                title={showCollapsed ? 'Super Admin' : undefined}
                            >
                                <div className="p-1.5 rounded-md bg-stone-100 group-hover:bg-emerald-100 transition-colors">
                                    <ShieldAlert size={16} />
                                </div>
                                {showExpanded && <span className="text-xs font-bold text-emerald-600 flex-1">Super Admin</span>}
                            </Link>
                        </div>
                    )}

                </nav>

                {/* FOOTER / LOGOUT */}
                <div className="p-2 border-t border-stone-100">
                    <button
                        onClick={handleLogout}
                        className={`group flex items-center gap-2 w-full px-2.5 py-2 rounded-lg transition-all duration-200 text-stone-500 hover:text-red-600 hover:bg-red-50 ${(!isReady || (isCollapsed && !isMobileMenuOpen)) ? 'justify-center px-2' : ''
                            }`}
                        title={(!isReady || (isCollapsed && !isMobileMenuOpen)) ? 'Đăng xuất' : undefined}
                    >
                        <div className="p-1.5 rounded-md bg-stone-100 group-hover:bg-red-100 transition-colors">
                            <LogOut size={16} />
                        </div>
                        {isReady && (!isCollapsed || isMobileMenuOpen) && <span className="text-xs font-medium">Đăng xuất</span>}
                    </button>
                </div>
            </aside>
        </>
    )
}
