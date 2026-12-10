'use client'

import React, { useState, useEffect, useMemo } from 'react'
import { supabase } from '@/lib/supabaseClient'
import {
    X, Calendar, Package, User, Users, FileText, CheckCircle, Printer,
    ChevronDown, Landmark, Hash, Tag, Trash2, Building2, Factory, Truck,
    ClipboardList, ArrowRightLeft, Layers
} from 'lucide-react'
import TransferToConsignmentModal from '@/components/accounting/consignment/TransferToConsignmentModal'
import { format } from 'date-fns'
import { useToast } from '@/components/ui/ToastProvider'
import { useUser } from '@/contexts/UserContext'
import { useSystem } from '@/contexts/SystemContext'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/Dialog'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { formatQuantityFull } from '@/lib/numberUtils'
import { useUnitConversion } from '@/hooks/useUnitConversion'
import { getOrderTypeBadgeColor } from '@/lib/orderTypeUtils'

interface OutboundOrder {
    id: string
    code: string
    status: string | null
    type?: string | null
    created_at: string
    customer_name: string | null
    customer_address: string | null
    customer_phone: string | null
    warehouse_name: string | null
    description: string | null
    member_name?: string | null
    production_id?: string | null
    production_code?: string | null
    image_url?: string | null
    images?: string[] | null
    metadata?: {
        vehicleNumber?: string
        driverName?: string
        containerNumber?: string
        sealNumber?: string
        targetUnit?: string
        batch_code?: string
        customer_name?: string
        oem_brand?: string
        simplePlanId?: string | null
        simplePlanCode?: string | null
        simplePlanName?: string | null
        simplePlanLotCode?: string | null
        source?: string | null
        [key: string]: any
    } | null
    order_types?: { name: string } | { name: string }[] | null
}

interface OrderItem {
    id: string
    product_id: string | null
    product_name: string | null
    unit: string | null
    quantity: number
    document_quantity: number
    price: number
    note: string | null
    tag?: string | null
    batch_code?: string | null
    customer_name?: string | null
    [key: string]: any
    products: {
        sku: string
        unit?: string
        internal_code?: string | null
        internal_name?: string | null
    } | null
}

interface OutboundOrderDetailModalProps {
    order: OutboundOrder | null
    onClose: () => void
    onUpdate?: () => void
}

function extractBatchFromNote(note?: string | null): string | null {
    if (!note) return null
    const m = note.match(/Lô:\s*([^•\]]+)/i)
    return m ? m[1].trim() : null
}

function extractOemFromNote(note?: string | null): string | null {
    if (!note) return null
    const m = note.match(/OEM:\s*([^•\]]+)/i)
    return m ? m[1].trim() : null
}

function cleanItemNote(note?: string | null, stripBatch?: boolean, stripOem?: boolean): string {
    if (!note) return ''
    let cleaned = note
    if (stripBatch || stripOem) {
        cleaned = cleaned.replace(/\[([^\]]+)\]/g, (full, inner: string) => {
            const parts = inner.split('•').map(p => p.trim()).filter(Boolean)
            const kept = parts.filter(part => {
                if (stripBatch && /^Lô:/i.test(part)) return false
                if (stripOem && /^OEM:/i.test(part)) return false
                return true
            })
            return kept.length > 0 ? `[${kept.join(' • ')}]` : ''
        })
    }
    return cleaned.replace(/\s{2,}/g, ' ').trim()
}

export default function OutboundOrderDetailModal({ order, onClose, onUpdate }: OutboundOrderDetailModalProps) {
    const { showToast, showConfirm } = useToast()
    const { hasModule } = useSystem()
    const { hasPermission } = useUser()
    const { convertUnit } = useUnitConversion()

    const [orderDetails, setOrderDetails] = useState<OutboundOrder | null>(order)
    const [items, setItems] = useState<OrderItem[]>([])
    const [loading, setLoading] = useState(false)
    const [showPrintMenu, setShowPrintMenu] = useState(false)
    const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null)
    const [showConfirmApprove, setShowConfirmApprove] = useState(false)
    const [showTransferConsignment, setShowTransferConsignment] = useState(false)

    useEffect(() => {
        setOrderDetails(order)
        if (order) {
            fetchItems(order.id)
        } else {
            setItems([])
        }
        setShowConfirmApprove(false)
        setShowPrintMenu(false)
        setExpandedNoteId(null)
    }, [order])

    async function fetchItems(orderId: string) {
        setLoading(true)

        const [itemsRes, orderRes] = await Promise.all([
            supabase
                .from('outbound_order_items')
                .select('*, products(sku, unit, internal_code, internal_name)')
                .eq('order_id', orderId)
                .order('id', { ascending: true }),
            (supabase.from('outbound_orders') as any)
                .select('id, code, status, type, created_at, customer_name, customer_address, customer_phone, warehouse_name, description, member_name, production_id, production_code, image_url, images, metadata, order_types(name)')
                .eq('id', orderId)
                .single()
        ])

        if (itemsRes.data) {
            setItems(itemsRes.data as any)
        }

        if (orderRes.data) {
            setOrderDetails((prev) => ({
                ...(prev || {}),
                ...orderRes.data
            }))
        }

        setLoading(false)
    }

    const handleApprove = () => {
        if (!orderDetails) return
        setShowConfirmApprove(true)
    }

    const onConfirmApprove = async () => {
        if (!orderDetails) return

        try {
            const { error } = await (supabase
                .from('outbound_orders') as any)
                .update({ status: 'Completed' })
                .eq('id', orderDetails.id)

            if (error) throw error

            showToast('Đã xác nhận phiếu xuất thành công!', 'success')
            if (onUpdate) onUpdate()
            onClose()
        } catch (error: any) {
            showToast('Lỗi: ' + error.message, 'error')
        }
    }

    const handleDeleteOrder = async () => {
        if (!orderDetails) return
        const confirmed = await showConfirm(`Bạn có chắc chắn muốn xóa phiếu xuất ${orderDetails.code}? Hành động này không thể hoàn tác.`)
        if (!confirmed) return

        try {
            const { error: itemsError } = await (supabase
                .from('outbound_order_items') as any)
                .delete()
                .eq('order_id', orderDetails.id)
            if (itemsError) throw itemsError

            const { error: orderError } = await (supabase
                .from('outbound_orders') as any)
                .delete()
                .eq('id', orderDetails.id)
            if (orderError) throw orderError

            showToast(`Đã xóa phiếu ${orderDetails.code} thành công`, 'success')
            if (onUpdate) onUpdate()
            onClose()
        } catch (error: any) {
            showToast('Lỗi khi xóa phiếu: ' + error.message, 'error')
        }
    }

    const targetUnit = orderDetails?.metadata?.targetUnit || ''
    const showFinancials = hasModule('outbound_financials')
    const showConversion = hasModule('outbound_conversion') && !!targetUnit
    const showBatchLot = hasModule('outbound_batch_lot')
    const showOem = hasModule('outbound_oem')
    const showMember = hasModule('outbound_member')
    const showProduction = hasModule('outbound_production')
    const showPackagingPrint = hasModule('print_packaging_order')
    const showProductionPrint = hasModule('print_internal_production')
    const showBankPrint = hasModule('bank_outbound') || hasModule('print_bank_report')

    const totalCols = useMemo(() => {
        return (
            5 + // #, Sản phẩm, ĐVT, SL Thực xuất, Ghi chú
            (showFinancials ? 3 : 0) + // SL Yêu cầu, Đơn giá, Thành tiền
            (showConversion ? 1 : 0) +
            (showBatchLot ? 1 : 0) +
            (showOem ? 1 : 0)
        )
    }, [showFinancials, showConversion, showBatchLot, showOem])

    const totalActualQty = useMemo(() => items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0), [items])
    const totalDocumentQty = useMemo(() => items.reduce((sum, item) => sum + (Number(item.document_quantity || item.quantity) || 0), 0), [items])
    const totalAmount = useMemo(() => items.reduce((sum, item) => sum + ((Number(item.quantity) || 0) * (Number(item.price) || 0)), 0), [items])

    const totalConvertedQty = useMemo(() => {
        if (!showConversion || !targetUnit) return 0
        return items.reduce((sum, item) => {
            if (!item.quantity || !item.unit || !item.products) return sum
            const converted = convertUnit(item.product_id, item.unit, targetUnit, item.quantity, item.products.unit || null)
            return sum + (Number.isFinite(converted) ? converted : 0)
        }, 0)
    }, [items, showConversion, targetUnit, convertUnit])

    if (!orderDetails) return null

    const typeName = (Array.isArray(orderDetails.order_types)
        ? orderDetails.order_types[0]?.name
        : orderDetails.order_types?.name) || (orderDetails.type === 'Internal' ? 'Nội bộ' : 'Bán')

    const memberName = orderDetails.member_name?.trim() || ''
    const customerName = orderDetails.customer_name?.trim() || ''
    const isInternalOrMemberPrimary = Boolean(memberName) || orderDetails.type === 'Internal' || orderDetails.metadata?.source === 'production_inventory_daily_sync'
    const primaryRecipientLabel = isInternalOrMemberPrimary ? 'Người nhận / Thành viên' : 'Khách hàng'
    const primaryRecipientValue = isInternalOrMemberPrimary
        ? (memberName || customerName || 'Nội bộ')
        : (customerName || 'Khách lẻ')
    const showSeparateCustomerCard = Boolean(
        isInternalOrMemberPrimary &&
        customerName &&
        memberName &&
        customerName.toLowerCase() !== memberName.toLowerCase()
    )

    const hasLogistics = Boolean(
        orderDetails.metadata?.vehicleNumber ||
        orderDetails.metadata?.driverName ||
        orderDetails.metadata?.containerNumber ||
        orderDetails.metadata?.sealNumber
    )
    const hasProductionInfo = Boolean(
        orderDetails.production_code ||
        orderDetails.metadata?.simplePlanCode ||
        orderDetails.metadata?.simplePlanName
    )
    const hasOrderBatchOrOem = Boolean(
        orderDetails.metadata?.batch_code ||
        orderDetails.metadata?.oem_brand ||
        orderDetails.metadata?.customer_name
    )

    const allImages = [
        ...(orderDetails.images || []),
        ...(orderDetails.image_url && !(orderDetails.images || []).includes(orderDetails.image_url) ? [orderDetails.image_url] : [])
    ]

    const statusBadge = orderDetails.status === 'Completed'
        ? { label: 'Hoàn thành', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800' }
        : orderDetails.status === 'Cancelled'
            ? { label: 'Đã hủy', cls: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800' }
            : { label: 'Chờ xử lý', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800' }

    return (
        <>
            <Dialog open={!!orderDetails} onOpenChange={onClose}>
                <DialogContent
                    className={`${hasModule('outbound_ui_compact') ? 'max-w-5xl' : 'max-w-6xl'} max-h-[90vh] flex flex-col overflow-hidden p-0 gap-0 bg-stone-50 dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800 shadow-2xl rounded-2xl`}
                >
                    <DialogTitle className="sr-only">Chi tiết phiếu {orderDetails.code}</DialogTitle>
                    <DialogDescription className="sr-only">
                        Xem chi tiết thông tin phiếu xuất {orderDetails.code}
                    </DialogDescription>

                    {/* Header cố định - không che nội dung */}
                    <div className="shrink-0 flex items-center justify-between gap-4 px-6 py-4 bg-white dark:bg-zinc-900 border-b border-stone-200 dark:border-zinc-800">
                        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                            <h2 className="text-xl sm:text-2xl font-bold text-orange-600 dark:text-orange-400 font-mono tracking-tight truncate">
                                {orderDetails.code}
                            </h2>
                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusBadge.cls}`}>
                                {statusBadge.label}
                            </span>
                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${getOrderTypeBadgeColor(typeName)}`}>
                                {typeName}
                            </span>
                        </div>

                        <div className="flex items-center gap-3 shrink-0 pr-8">
                            {showConversion && (
                                <div className="hidden sm:flex items-center gap-1.5 text-xs bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 px-2.5 py-1 rounded-lg border border-orange-200 dark:border-orange-800">
                                    <ArrowRightLeft size={13} />
                                    <span>Quy đổi: <strong>{targetUnit}</strong></span>
                                </div>
                            )}
                        </div>
                    </div>

                    <ConfirmDialog
                        isOpen={showConfirmApprove}
                        title="Xác nhận hoàn thành"
                        message="Xác nhận hoàn thành phiếu xuất này? Kho sẽ bị trừ tồn. Hành động này không thể hoàn tác."
                        confirmText="Xác nhận"
                        variant="warning"
                        onConfirm={onConfirmApprove}
                        onCancel={() => setShowConfirmApprove(false)}
                    />

                    {/* Body cuộn độc lập */}
                    <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-5">
                        {/* Khối thông tin đầu phiếu */}
                        <div className="bg-white dark:bg-zinc-800/60 rounded-xl border border-stone-200/80 dark:border-zinc-700/80 p-4 sm:p-5 space-y-4 shadow-xs">
                            {/* Hàng 1: 4 ô thông tin cốt lõi */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                <div className="min-w-0">
                                    <div className="text-[11px] font-semibold text-stone-400 uppercase tracking-wide flex items-center gap-1.5">
                                        {isInternalOrMemberPrimary ? <Users size={13} className="text-orange-500" /> : <User size={13} className="text-orange-500" />}
                                        {primaryRecipientLabel}
                                    </div>
                                    <p className="font-semibold text-sm text-stone-900 dark:text-zinc-100 mt-1 break-words">
                                        {primaryRecipientValue}
                                    </p>
                                    {!isInternalOrMemberPrimary && orderDetails.customer_address && (
                                        <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5 break-words">
                                            {orderDetails.customer_address}
                                        </p>
                                    )}
                                    {!isInternalOrMemberPrimary && orderDetails.customer_phone && (
                                        <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5">
                                            SĐT: {orderDetails.customer_phone}
                                        </p>
                                    )}
                                </div>

                                <div className="min-w-0">
                                    <div className="text-[11px] font-semibold text-stone-400 uppercase tracking-wide flex items-center gap-1.5">
                                        <Package size={13} className="text-orange-500" />
                                        Kho xuất
                                    </div>
                                    <p className="font-semibold text-sm text-stone-900 dark:text-zinc-100 mt-1 break-words">
                                        {orderDetails.warehouse_name || 'N/A'}
                                    </p>
                                </div>

                                <div className="min-w-0">
                                    <div className="text-[11px] font-semibold text-stone-400 uppercase tracking-wide flex items-center gap-1.5">
                                        <Calendar size={13} className="text-orange-500" />
                                        Ngày lập phiếu
                                    </div>
                                    <p className="font-semibold text-sm text-stone-900 dark:text-zinc-100 mt-1">
                                        {format(new Date(orderDetails.created_at), 'dd/MM/yyyy HH:mm')}
                                    </p>
                                </div>

                                <div className="min-w-0">
                                    <div className="text-[11px] font-semibold text-stone-400 uppercase tracking-wide flex items-center gap-1.5">
                                        <Layers size={13} className="text-orange-500" />
                                        Tổng quan hàng hóa
                                    </div>
                                    <p className="font-semibold text-sm text-stone-900 dark:text-zinc-100 mt-1">
                                        {items.length} dòng • Tổng SL: <span className="text-orange-600 dark:text-orange-400">{formatQuantityFull(totalActualQty)}</span>
                                    </p>
                                </div>
                            </div>

                            {/* Hàng thông tin mở rộng theo module (chỉ hiển thị khi có dữ liệu) */}
                            {(showSeparateCustomerCard || hasProductionInfo || hasLogistics || hasOrderBatchOrOem) && (
                                <div className="pt-3 border-t border-stone-100 dark:border-zinc-700/70 flex flex-wrap gap-3">
                                    {showSeparateCustomerCard && (
                                        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs">
                                            <User size={13} className="text-stone-500" />
                                            <span className="text-stone-500">Khách hàng:</span>
                                            <span className="font-semibold text-stone-800 dark:text-zinc-100">{customerName}</span>
                                        </div>
                                    )}

                                    {(showProduction || orderDetails.production_code) && orderDetails.production_code && (
                                        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs">
                                            <Factory size={13} className="text-indigo-600 dark:text-indigo-400" />
                                            <span className="text-indigo-600 dark:text-indigo-300">Lệnh SX:</span>
                                            <span className="font-mono font-bold text-indigo-800 dark:text-indigo-200">{orderDetails.production_code}</span>
                                        </div>
                                    )}

                                    {(orderDetails.metadata?.simplePlanCode || orderDetails.metadata?.simplePlanName) && (
                                        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-800 text-xs">
                                            <ClipboardList size={13} className="text-violet-600 dark:text-violet-400" />
                                            <span className="text-violet-600 dark:text-violet-300">KHSX:</span>
                                            {orderDetails.metadata?.simplePlanCode && (
                                                <span className="font-mono font-bold text-violet-800 dark:text-violet-200">
                                                    {orderDetails.metadata.simplePlanCode}
                                                </span>
                                            )}
                                            {orderDetails.metadata?.simplePlanName && (
                                                <span className="font-medium text-stone-800 dark:text-zinc-200">
                                                    {orderDetails.metadata.simplePlanName}
                                                </span>
                                            )}
                                        </div>
                                    )}

                                    {orderDetails.metadata?.batch_code && (
                                        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs">
                                            <Hash size={13} className="text-amber-600" />
                                            <span className="text-amber-700 dark:text-amber-300">Số Lô:</span>
                                            <span className="font-bold text-amber-800 dark:text-amber-200">{orderDetails.metadata.batch_code}</span>
                                        </div>
                                    )}

                                    {(orderDetails.metadata?.oem_brand || orderDetails.metadata?.customer_name) && (
                                        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 text-xs">
                                            <Tag size={13} className="text-purple-600" />
                                            <span className="text-purple-700 dark:text-purple-300">OEM:</span>
                                            <span className="font-bold text-purple-800 dark:text-purple-200">
                                                {orderDetails.metadata.oem_brand || orderDetails.metadata.customer_name}
                                            </span>
                                        </div>
                                    )}

                                    {hasLogistics && (
                                        <div className="inline-flex flex-wrap items-center gap-2.5 px-3 py-1.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs text-stone-700 dark:text-zinc-300">
                                            <Truck size={13} className="text-stone-500" />
                                            {orderDetails.metadata?.vehicleNumber && (
                                                <span>Xe: <strong className="font-mono">{orderDetails.metadata.vehicleNumber}</strong></span>
                                            )}
                                            {orderDetails.metadata?.driverName && (
                                                <span>Tài xế: <strong>{orderDetails.metadata.driverName}</strong></span>
                                            )}
                                            {orderDetails.metadata?.containerNumber && (
                                                <span>Cont: <strong className="font-mono">{orderDetails.metadata.containerNumber}</strong></span>
                                            )}
                                            {orderDetails.metadata?.sealNumber && (
                                                <span>Seal: <strong className="font-mono">{orderDetails.metadata.sealNumber}</strong></span>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Diễn giải */}
                            <div className="pt-3 border-t border-stone-100 dark:border-zinc-700/70">
                                <div className="text-[11px] font-semibold text-stone-400 uppercase tracking-wide flex items-center gap-1.5">
                                    <FileText size={13} className="text-stone-400" />
                                    Diễn giải / Lý do
                                </div>
                                <p className="text-sm text-stone-700 dark:text-zinc-300 mt-1 leading-relaxed">
                                    {orderDetails.description || <span className="italic text-stone-400">Không có ghi chú</span>}
                                </p>
                            </div>

                            {/* Hình ảnh đính kèm */}
                            {allImages.length > 0 && (
                                <div className="pt-3 border-t border-stone-100 dark:border-zinc-700/70">
                                    <div className="text-[11px] font-semibold text-stone-400 uppercase tracking-wide mb-2">
                                        Hình ảnh đính kèm ({allImages.length})
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        {allImages.map((img, idx) => (
                                            <img
                                                key={idx}
                                                src={img}
                                                alt={`Chứng từ ${idx + 1}`}
                                                className="h-20 w-24 object-cover rounded-lg border border-stone-200 dark:border-zinc-700 cursor-pointer hover:opacity-85 transition-opacity"
                                                onClick={() => window.open(img, '_blank')}
                                            />
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Bảng Chi tiết hàng hóa */}
                        <div className="bg-white dark:bg-zinc-800/60 rounded-xl border border-stone-200/80 dark:border-zinc-700/80 overflow-hidden shadow-xs">
                            <div className="px-4 py-3 border-b border-stone-100 dark:border-zinc-700/80 flex items-center justify-between">
                                <h3 className="font-bold text-sm text-stone-900 dark:text-white flex items-center gap-2">
                                    <span className="w-1 h-4 bg-orange-500 rounded-full"></span>
                                    Chi tiết hàng hóa
                                </h3>
                                <span className="text-xs text-stone-500 dark:text-zinc-400">
                                    {items.length} mặt hàng
                                </span>
                            </div>

                            {loading ? (
                                <div className="py-10 text-center text-sm text-stone-400">Đang tải chi tiết hàng hóa...</div>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left text-xs border-collapse">
                                        <thead className="bg-stone-50 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400 font-semibold border-b border-stone-200 dark:border-zinc-700">
                                            <tr>
                                                <th className="px-3.5 py-2.5 w-10 text-center">#</th>
                                                <th className="px-3.5 py-2.5 min-w-[220px]">Sản phẩm</th>
                                                <th className="px-3.5 py-2.5 w-24 text-center">ĐVT</th>
                                                {showFinancials && (
                                                    <th className="px-3.5 py-2.5 w-24 text-right whitespace-nowrap">SL Yêu cầu</th>
                                                )}
                                                <th className="px-3.5 py-2.5 w-28 text-center whitespace-nowrap">SL Thực xuất</th>
                                                {showConversion && (
                                                    <th className="px-3.5 py-2.5 w-28 text-center text-orange-600 dark:text-orange-400 whitespace-nowrap">
                                                        SL Quy đổi ({targetUnit})
                                                    </th>
                                                )}
                                                {showBatchLot && (
                                                    <th className="px-3.5 py-2.5 w-32 text-center whitespace-nowrap">Số Lô / Batch</th>
                                                )}
                                                {showOem && (
                                                    <th className="px-3.5 py-2.5 w-36 whitespace-nowrap">Thương hiệu / OEM</th>
                                                )}
                                                {showFinancials && (
                                                    <>
                                                        <th className="px-3.5 py-2.5 w-28 text-right whitespace-nowrap">Đơn giá</th>
                                                        <th className="px-3.5 py-2.5 w-32 text-right whitespace-nowrap">Thành tiền</th>
                                                    </>
                                                )}
                                                <th className="px-3.5 py-2.5 min-w-[140px]">Ghi chú</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-stone-100 dark:divide-zinc-700/70">
                                            {items.map((item, index) => {
                                                const batchVal = item.batch_code || extractBatchFromNote(item.note) || orderDetails.metadata?.batch_code || null
                                                const oemVal = item.customer_name || extractOemFromNote(item.note) || orderDetails.metadata?.oem_brand || orderDetails.metadata?.customer_name || null
                                                const displayNote = cleanItemNote(item.note, showBatchLot, showOem)
                                                const isNoteExpanded = expandedNoteId === item.id

                                                return (
                                                    <tr key={item.id} className="hover:bg-stone-50/80 dark:hover:bg-zinc-800/40 align-middle">
                                                        <td className="px-3.5 py-3 text-center text-stone-400 font-mono">{index + 1}</td>
                                                        <td className="px-3.5 py-3">
                                                            <div className="text-[11px] text-stone-500 dark:text-zinc-400 font-mono">
                                                                {hasModule('internal_products') && item.products?.internal_code
                                                                    ? item.products.internal_code
                                                                    : (item.products?.sku || '-')}
                                                            </div>
                                                            <div className="font-semibold text-stone-900 dark:text-zinc-100 mt-0.5 leading-snug">
                                                                {hasModule('internal_products') && item.products?.internal_name
                                                                    ? item.products.internal_name
                                                                    : (item.product_name || 'N/A')}
                                                            </div>
                                                            {item.tag && (
                                                                <div className="mt-1">
                                                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-mono">
                                                                        {item.tag}
                                                                    </span>
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="px-3.5 py-3 text-center text-stone-600 dark:text-zinc-300">
                                                            {item.unit || '-'}
                                                        </td>
                                                        {showFinancials && (
                                                            <td className="px-3.5 py-3 text-right font-medium text-blue-600 dark:text-blue-400 tabular-nums">
                                                                {formatQuantityFull(item.document_quantity || item.quantity)}
                                                            </td>
                                                        )}
                                                        <td className="px-3.5 py-3 text-center font-bold text-stone-900 dark:text-white tabular-nums">
                                                            {formatQuantityFull(item.quantity)}
                                                        </td>
                                                        {showConversion && (
                                                            <td className="px-3.5 py-3 text-center font-semibold text-orange-600 dark:text-orange-400 tabular-nums">
                                                                {(() => {
                                                                    if (!item.quantity || !item.unit || !item.products) return '-'
                                                                    const result = convertUnit(item.product_id, item.unit, targetUnit, item.quantity, item.products.unit || null)
                                                                    return formatQuantityFull(result)
                                                                })()}
                                                            </td>
                                                        )}
                                                        {showBatchLot && (
                                                            <td className="px-3.5 py-3 text-center">
                                                                {batchVal ? (
                                                                    <span className="inline-block font-semibold text-[11px] px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60">
                                                                        {batchVal}
                                                                    </span>
                                                                ) : (
                                                                    <span className="text-stone-300 dark:text-zinc-600">—</span>
                                                                )}
                                                            </td>
                                                        )}
                                                        {showOem && (
                                                            <td className="px-3.5 py-3">
                                                                {oemVal ? (
                                                                    <span className="inline-block font-semibold text-[11px] px-2 py-0.5 rounded bg-purple-50 dark:bg-purple-900/25 text-purple-700 dark:text-purple-300 border border-purple-200/70 dark:border-purple-800/60">
                                                                        {oemVal}
                                                                    </span>
                                                                ) : (
                                                                    <span className="text-stone-300 dark:text-zinc-600">—</span>
                                                                )}
                                                            </td>
                                                        )}
                                                        {showFinancials && (
                                                            <>
                                                                <td className="px-3.5 py-3 text-right text-stone-600 dark:text-zinc-300 tabular-nums">
                                                                    {(item.price || 0).toLocaleString('vi-VN')}
                                                                </td>
                                                                <td className="px-3.5 py-3 text-right font-bold text-orange-600 dark:text-orange-400 tabular-nums">
                                                                    {((item.quantity || 0) * (item.price || 0)).toLocaleString('vi-VN')}
                                                                </td>
                                                            </>
                                                        )}
                                                        <td className="px-3.5 py-3 text-stone-600 dark:text-zinc-300 max-w-[220px]">
                                                            {displayNote ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setExpandedNoteId(isNoteExpanded ? null : item.id)}
                                                                    className="text-left w-full hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer"
                                                                    title={displayNote}
                                                                >
                                                                    <span className={isNoteExpanded ? 'whitespace-pre-wrap break-words' : 'line-clamp-2 break-words'}>
                                                                        {displayNote}
                                                                    </span>
                                                                </button>
                                                            ) : (
                                                                <span className="text-stone-300 dark:text-zinc-600">—</span>
                                                            )}
                                                        </td>
                                                    </tr>
                                                )
                                            })}

                                            {items.length > 0 && (
                                                <tr className="bg-stone-50 dark:bg-zinc-800/80 font-bold border-t-2 border-stone-200 dark:border-zinc-700">
                                                    <td colSpan={3} className="px-3.5 py-3 text-right text-stone-700 dark:text-zinc-200">
                                                        Tổng cộng:
                                                    </td>
                                                    {showFinancials && (
                                                        <td className="px-3.5 py-3 text-right text-blue-600 dark:text-blue-400 tabular-nums">
                                                            {formatQuantityFull(totalDocumentQty)}
                                                        </td>
                                                    )}
                                                    <td className="px-3.5 py-3 text-center text-stone-900 dark:text-white tabular-nums">
                                                        {formatQuantityFull(totalActualQty)}
                                                    </td>
                                                    {showConversion && (
                                                        <td className="px-3.5 py-3 text-center text-orange-600 dark:text-orange-400 tabular-nums">
                                                            {formatQuantityFull(totalConvertedQty)}
                                                        </td>
                                                    )}
                                                    {showBatchLot && <td className="px-3.5 py-3"></td>}
                                                    {showOem && <td className="px-3.5 py-3"></td>}
                                                    {showFinancials && (
                                                        <>
                                                            <td className="px-3.5 py-3"></td>
                                                            <td className="px-3.5 py-3 text-right text-orange-600 dark:text-orange-400 text-sm tabular-nums">
                                                                {totalAmount.toLocaleString('vi-VN')}
                                                            </td>
                                                        </>
                                                    )}
                                                    <td className="px-3.5 py-3"></td>
                                                </tr>
                                            )}

                                            {items.length === 0 && (
                                                <tr>
                                                    <td colSpan={totalCols} className="px-4 py-10 text-center text-stone-400">
                                                        Không tìm thấy chi tiết hàng hóa
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Footer cố định */}
                    <div className="shrink-0 px-6 py-4 border-t border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-wrap items-center justify-between gap-3">
                        <button
                            type="button"
                            onClick={handleDeleteOrder}
                            className="flex items-center gap-1.5 px-4 py-2 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 dark:bg-red-950/30 dark:border-red-900/50 dark:hover:bg-red-900/50 rounded-lg text-sm font-semibold transition-all active:scale-95 cursor-pointer"
                        >
                            <Trash2 size={15} />
                            <span>Xóa phiếu này</span>
                        </button>

                        <div className="flex flex-wrap items-center gap-2.5">
                            {hasModule('consignment_manager') && orderDetails.status !== 'Cancelled' && (
                                <button
                                    type="button"
                                    onClick={() => setShowTransferConsignment(true)}
                                    className="flex items-center gap-2 px-4 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800 rounded-lg font-semibold text-sm transition-all active:scale-95 cursor-pointer"
                                >
                                    <Building2 size={16} />
                                    Gửi Kho ký gửi
                                </button>
                            )}

                            <div className="relative">
                                <button
                                    type="button"
                                    onClick={() => setShowPrintMenu(!showPrintMenu)}
                                    className="flex items-center gap-2 px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium shadow-sm transition-all active:scale-95 cursor-pointer"
                                >
                                    <Printer size={16} />
                                    In phiếu
                                    <ChevronDown size={15} />
                                </button>

                                {showPrintMenu && (
                                    <>
                                        <div className="fixed inset-0 z-10" onClick={() => setShowPrintMenu(false)} />
                                        <div className="absolute bottom-full right-0 mb-2 w-64 bg-white dark:bg-zinc-800 rounded-xl shadow-xl border border-stone-200 dark:border-zinc-700 overflow-hidden z-20">
                                            {showPackagingPrint && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        window.open(
                                                            hasModule('print_a5_batch')
                                                                ? `/print/packaging-order?id=${orderDetails.id}&kind=outbound&size=A5&autoPrint=1`
                                                                : `/print/packaging-order?id=${orderDetails.id}&kind=outbound`,
                                                            '_blank'
                                                        )
                                                        setShowPrintMenu(false)
                                                    }}
                                                    className="w-full px-4 py-3 text-left hover:bg-teal-50 dark:hover:bg-teal-950/30 flex items-center gap-3 text-stone-700 dark:text-gray-200 border-b border-stone-100 dark:border-zinc-700 cursor-pointer"
                                                >
                                                    <Package size={16} className="text-teal-600 shrink-0" />
                                                    <div>
                                                        <div className="font-semibold text-teal-700 dark:text-teal-300 text-sm">Phiếu Bao bì / Vật tư</div>
                                                        <div className="text-xs text-stone-500">Có LSX, Người nhận, Lô, OEM & Excel</div>
                                                    </div>
                                                </button>
                                            )}

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    window.open(
                                                        hasModule('print_a5_batch')
                                                            ? `/print/outbound?id=${orderDetails.id}&type=internal&size=A5&autoPrint=1&template=excel`
                                                            : `/print/outbound?id=${orderDetails.id}&type=internal`,
                                                        '_blank'
                                                    )
                                                    setShowPrintMenu(false)
                                                }}
                                                className="w-full px-4 py-3 text-left hover:bg-stone-100 dark:hover:bg-zinc-700 flex items-center gap-3 text-stone-700 dark:text-gray-200 cursor-pointer"
                                            >
                                                <Printer size={16} className="text-blue-500 shrink-0" />
                                                <div>
                                                    <div className="font-medium text-sm">Phiếu nội bộ</div>
                                                    <div className="text-xs text-stone-500">Không có đơn giá, thành tiền</div>
                                                </div>
                                            </button>

                                            {showProductionPrint && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        window.open(`/print/production-order?id=${orderDetails.id}&kind=outbound`, '_blank')
                                                        setShowPrintMenu(false)
                                                    }}
                                                    className="w-full px-4 py-3 text-left hover:bg-violet-50 dark:hover:bg-violet-950/30 flex items-center gap-3 text-stone-700 dark:text-gray-200 border-t border-stone-100 dark:border-zinc-700 cursor-pointer"
                                                >
                                                    <Printer size={16} className="text-violet-600 shrink-0" />
                                                    <div>
                                                        <div className="font-medium text-violet-700 dark:text-violet-300 text-sm">Nội bộ (Sản xuất)</div>
                                                        <div className="text-xs text-stone-500">Có KHSX, Số lô & Xuất Excel</div>
                                                    </div>
                                                </button>
                                            )}

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    window.open(`/print/outbound?id=${orderDetails.id}&type=official`, '_blank')
                                                    setShowPrintMenu(false)
                                                }}
                                                className="w-full px-4 py-3 text-left hover:bg-stone-100 dark:hover:bg-zinc-700 flex items-center gap-3 text-stone-700 dark:text-gray-200 border-t border-stone-100 dark:border-zinc-700 cursor-pointer"
                                            >
                                                <Printer size={16} className="text-orange-500 shrink-0" />
                                                <div>
                                                    <div className="font-medium text-sm">Hệ Thống</div>
                                                    <div className="text-xs text-stone-500">Mẫu 02-VT đầy đủ</div>
                                                </div>
                                            </button>

                                            {showBankPrint && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        window.open(`/print/outbound?id=${orderDetails.id}&type=bank`, '_blank')
                                                        setShowPrintMenu(false)
                                                    }}
                                                    className="w-full px-4 py-3 text-left hover:bg-stone-100 dark:hover:bg-zinc-700 flex items-center gap-3 text-stone-700 dark:text-gray-200 border-t border-stone-100 dark:border-zinc-700 cursor-pointer"
                                                >
                                                    <Landmark size={16} className="text-emerald-600 shrink-0" />
                                                    <div>
                                                        <div className="font-medium text-sm">Ngân Hàng</div>
                                                        <div className="text-xs text-stone-500">Lệnh xuất kho VietinBank</div>
                                                    </div>
                                                </button>
                                            )}
                                        </div>
                                    </>
                                )}
                            </div>

                            <button
                                type="button"
                                onClick={onClose}
                                className="px-5 py-2 bg-white dark:bg-zinc-800 border border-stone-300 dark:border-zinc-600 text-stone-700 dark:text-gray-300 rounded-lg text-sm font-medium hover:bg-stone-50 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                            >
                                Đóng
                            </button>

                            {orderDetails.status === 'Pending' && hasPermission('outbound.approve') && (
                                <button
                                    type="button"
                                    onClick={handleApprove}
                                    className="flex items-center gap-2 px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-bold shadow-sm transition-all active:scale-95 cursor-pointer"
                                >
                                    <CheckCircle size={17} />
                                    Xác nhận Xuất kho
                                </button>
                            )}
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            {hasModule('consignment_manager') && (
                <TransferToConsignmentModal
                    isOpen={showTransferConsignment}
                    outboundOrder={orderDetails as any}
                    onClose={() => setShowTransferConsignment(false)}
                    onSuccess={() => {
                        if (onUpdate) onUpdate()
                    }}
                />
            )}
        </>
    )
}
