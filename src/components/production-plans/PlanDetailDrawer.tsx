'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { format } from 'date-fns'
import {
    AlertTriangle,
    ArrowDownLeft,
    ArrowUpRight,
    Boxes,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Clock,
    FileSpreadsheet,
    FileText,
    History,
    Link2,
    Loader2,
    Lock,
    PackageCheck,
    Pause,
    Play,
    Plus,
    RefreshCw,
    Scale,
    Sparkles,
    Trash2,
    Unlock,
    X
} from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { useToast } from '@/components/ui/ToastProvider'
import { usePrintCompanyInfo } from '@/hooks/usePrintCompanyInfo'
import {
    calculatePlanMassBalance,
    formatDurationMinutes,
    recalculatePlanAggregates,
    resolveUnitWeightKg,
    syncWarehouseLiveNumbers
} from '@/lib/productionPlanService'
import { exportProductionPlanSettlementExcel } from '@/lib/productionPlanExcelExport'
import { PlanProductAutocomplete } from './PlanProductAutocomplete'
import {
    MassBalanceSummary,
    PLAN_MODE_CONFIG,
    PLAN_STATUS_CONFIG,
    PlanLogType,
    ProductLite,
    ProductionPlan
} from './types'

export interface PlanDetailDrawerProps {
    isOpen: boolean
    onClose: () => void
    planId: string | null
    systemCode: string
    products: ProductLite[]
    isSanxuatPortal?: boolean
    onPlanChanged: () => void
    onOpenStaging: (plan: ProductionPlan) => void
    onCreateAccountingOutbound?: (plan: ProductionPlan, summary: MassBalanceSummary) => void
    onCreateAccountingInbound?: (plan: ProductionPlan, summary: MassBalanceSummary) => void
}

type DrawerTab = 'track' | 'settlement' | 'logs'

const LOG_LABELS: Record<PlanLogType, { label: string; color: string }> = {
    ISSUE_INPUT: { label: 'Xuất NL ra chuyền', color: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300' },
    RETURN_INPUT: { label: 'Trả dư NL về kho', color: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300' },
    PRODUCE_PRIMARY: { label: 'Thu Thành phẩm', color: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300' },
    PRODUCE_BYPRODUCT: { label: 'Thu Phụ phẩm', color: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300' },
    RECORD_SCRAP: { label: 'Ghi Phế phẩm', color: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300' }
}

export function PlanDetailDrawer({
    isOpen,
    onClose,
    planId,
    products,
    isSanxuatPortal = false,
    onPlanChanged,
    onOpenStaging,
    onCreateAccountingOutbound,
    onCreateAccountingInbound
}: PlanDetailDrawerProps) {
    const { showToast, showConfirm } = useToast()
    const { companyInfo } = usePrintCompanyInfo()

    const [plan, setPlan] = useState<ProductionPlan | null>(null)
    const [loading, setLoading] = useState(false)
    const [activeTab, setActiveTab] = useState<DrawerTab>('track')
    const [syncingWarehouse, setSyncingWarehouse] = useState(false)
    const [exportingExcel, setExportingExcel] = useState(false)
    const [settling, setSettling] = useState(false)
    const [showAccountingOptions, setShowAccountingOptions] = useState(false)

    // Quick log form state
    const [logType, setLogType] = useState<PlanLogType>('ISSUE_INPUT')
    const [selectedAllocationId, setSelectedAllocationId] = useState('')
    const [selectedInputId, setSelectedInputId] = useState('')
    const [selectedOutputId, setSelectedOutputId] = useState('')
    const [customProduct, setCustomProduct] = useState<ProductLite | null>(null)
    const [customName, setCustomName] = useState('')
    const [logQty, setLogQty] = useState<string>('')
    const [logUnit, setLogUnit] = useState<string>('Kg')
    const [logWeightPerUnit, setLogWeightPerUnit] = useState<number>(1)
    const [shiftName, setShiftName] = useState('Đợt 1')
    const [operatorName, setOperatorName] = useState('')
    const [logNotes, setLogNotes] = useState('')
    const [submittingLog, setSubmittingLog] = useState(false)

    // Settlement & time controls
    const [pausedMinutes, setPausedMinutes] = useState<number>(0)
    const [settlementNotes, setSettlementNotes] = useState('')

    const fetchDetail = useCallback(async () => {
        if (!planId) return
        setLoading(true)
        try {
            const { data, error } = await (supabase.from('production_plans' as any) as any)
                .select(`
                    *,
                    customers(id, name),
                    productions(id, code, name),
                    boms(id, code, name, quantity),
                    outbound_orders(id, code, status),
                    inbound_orders(id, code, status),
                    production_plan_inputs(*, products(id, name, sku, unit, aliases, internal_code, weight_kg, cost_price, price, category_id)),
                    production_plan_outputs(*, products(id, name, sku, unit, aliases, internal_code, weight_kg, cost_price, price, category_id)),
                    production_plan_allocations(*, products(id, name, sku, unit, aliases), export_tasks(id, code, status)),
                    production_plan_logs(*)
                `)
                .eq('id', planId)
                .single()

            if (error) throw error
            const p = data as ProductionPlan
            if (p.production_plan_logs) {
                p.production_plan_logs.sort(
                    (a, b) => new Date(b.event_at).getTime() - new Date(a.event_at).getTime()
                )
            }
            setPlan(p)
            setPausedMinutes(Number(p.paused_minutes) || 0)
            setSettlementNotes(p.settlement_notes || '')
        } catch (err: any) {
            showToast('Lỗi tải chi tiết kế hoạch: ' + err.message, 'error')
        } finally {
            setLoading(false)
        }
    }, [planId, showToast])

    useEffect(() => {
        if (isOpen && planId) {
            fetchDetail()
        }
    }, [isOpen, planId, fetchDetail])

    const inputs = plan?.production_plan_inputs || []
    const outputs = plan?.production_plan_outputs || []
    const allocations = (plan?.production_plan_allocations || []).filter(a => a.status !== 'RELEASED')
    const logs = plan?.production_plan_logs || []

    const summary = useMemo(() => {
        if (!plan) return null
        return calculatePlanMassBalance(plan, inputs, outputs, logs)
    }, [plan, inputs, outputs, logs])

    const isClosed = plan?.status === 'COMPLETED' || plan?.status === 'CANCELED'

    // Đồng bộ 1 chạm cả 2 chiều từ dữ liệu thực tế của Kho (/work/export-order + /production)
    const handleSyncWarehouse = async () => {
        if (!plan) return
        setSyncingWarehouse(true)
        try {
            const res = await syncWarehouseLiveNumbers(plan)
            if (res.exportedSynced === 0 && res.outputSynced === 0) {
                showToast('Số liệu Kho đã mới nhất (chưa có phát sinh mới từ Lệnh xuất / Lệnh SX)', 'info')
            } else {
                const parts: string[] = []
                if (res.exportedSynced > 0) parts.push(`+${res.exportedAddedKg} kg xuất từ Lệnh xuất`)
                if (res.outputSynced > 0) parts.push(`+${res.outputAddedKg} kg TP từ Lệnh SX`)
                showToast(`Đã đồng bộ: ${parts.join(' • ')}`, 'success')
                await fetchDetail()
                onPlanChanged()
            }
        } catch (err: any) {
            showToast('Lỗi đồng bộ Kho: ' + err.message, 'error')
        } finally {
            setSyncingWarehouse(false)
        }
    }

    const handleTimeStatusAction = async (action: 'START' | 'PAUSE' | 'RESUME') => {
        if (!plan) return
        const patch: Record<string, any> = { updated_at: new Date().toISOString() }
        if (action === 'START' || action === 'RESUME') {
            patch.status = 'IN_PROGRESS'
            if (!plan.actual_start_at) patch.actual_start_at = new Date().toISOString()
        } else if (action === 'PAUSE') {
            patch.status = 'PAUSED'
        }
        const { error } = await (supabase.from('production_plans' as any) as any).update(patch).eq('id', plan.id)
        if (error) showToast('Lỗi cập nhật trạng thái: ' + error.message, 'error')
        else {
            showToast(action === 'PAUSE' ? 'Đã tạm dừng kế hoạch' : 'Kế hoạch đang chạy', 'success')
            await fetchDetail()
            onPlanChanged()
        }
    }

    const handleSubmitLog = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!plan) return
        const qty = parseFloat(logQty)
        if (!qty || qty <= 0) {
            showToast('Vui lòng nhập số lượng > 0', 'error')
            return
        }

        setSubmittingLog(true)
        try {
            let itemName = customName.trim()
            let prodId: string | null = customProduct?.id || null
            let unit = logUnit || 'Kg'
            let weightPerUnit = logWeightPerUnit > 0 ? logWeightPerUnit : 1
            let targetInputId: string | null = null
            let targetOutputId: string | null = null
            let targetAllocId: string | null = null
            let lotId: string | null = null
            let lotCode: string | null = null
            let productionCode: string | null = null
            let positionCode: string | null = null

            if (logType === 'ISSUE_INPUT' || logType === 'RETURN_INPUT') {
                if (selectedAllocationId) {
                    const alloc = allocations.find(a => a.id === selectedAllocationId)
                    if (alloc) {
                        targetAllocId = alloc.id
                        targetInputId = alloc.plan_input_id || null
                        prodId = alloc.product_id
                        itemName = alloc.products?.name || 'Nguyên liệu'
                        unit = alloc.unit
                        weightPerUnit = Number(alloc.weight_per_unit_kg) || 1
                        lotId = alloc.lot_id
                        lotCode = alloc.lot_code || null
                        productionCode = alloc.production_code || null
                        positionCode = alloc.position_code || null
                    }
                } else if (selectedInputId) {
                    const inp = inputs.find(i => i.id === selectedInputId)
                    if (inp) {
                        targetInputId = inp.id
                        prodId = inp.product_id
                        itemName = inp.products?.name || 'Nguyên liệu'
                        unit = inp.unit
                        weightPerUnit = Number(inp.weight_per_unit_kg) || 1
                    }
                } else if (customProduct) {
                    itemName = customProduct.name
                }
            } else {
                if (selectedOutputId) {
                    const out = outputs.find(o => o.id === selectedOutputId)
                    if (out) {
                        targetOutputId = out.id
                        prodId = out.product_id || null
                        itemName = out.item_name
                        unit = out.unit
                        weightPerUnit = Number(out.weight_per_unit_kg) || 1
                    }
                } else {
                    // Tự động thêm dòng BYPRODUCT / SCRAP / PRIMARY mới vào outputs nếu người dùng gõ mặt hàng mới
                    const outType =
                        logType === 'PRODUCE_PRIMARY'
                            ? 'PRIMARY'
                            : logType === 'PRODUCE_BYPRODUCT'
                              ? 'BYPRODUCT'
                              : 'SCRAP'
                    const resolvedName = itemName || customProduct?.name || (outType === 'SCRAP' ? 'Phế phẩm cân xưởng' : 'Phụ phẩm thu hồi')
                    itemName = resolvedName

                    const { data: newOut, error: outErr } = await (supabase.from('production_plan_outputs' as any) as any)
                        .insert({
                            system_code: plan.system_code,
                            plan_id: plan.id,
                            product_id: prodId,
                            item_name: resolvedName,
                            output_type: outType,
                            unit,
                            weight_per_unit_kg: weightPerUnit,
                            target_quantity: 0,
                            produced_quantity: 0
                        })
                        .select('id')
                        .single()
                    if (!outErr && newOut) targetOutputId = newOut.id
                }
            }

            if (!itemName) {
                showToast('Vui lòng chọn mặt hàng hoặc nhập tên', 'error')
                setSubmittingLog(false)
                return
            }

            const weightKg = Math.round(qty * weightPerUnit * 100) / 100

            const { error: logErr } = await (supabase.from('production_plan_logs' as any) as any).insert({
                system_code: plan.system_code,
                plan_id: plan.id,
                log_type: logType,
                plan_input_id: targetInputId,
                plan_output_id: targetOutputId,
                allocation_id: targetAllocId,
                lot_id: lotId,
                product_id: prodId,
                item_name: itemName,
                lot_code: lotCode,
                production_code: productionCode,
                position_code: positionCode,
                quantity: qty,
                unit,
                weight_kg: weightKg,
                shift_name: shiftName.trim() || null,
                operator_name: operatorName.trim() || null,
                notes: logNotes.trim() || null
            })
            if (logErr) throw logErr

            // Cập nhật allocation nếu chọn từ pallet đã soạn
            if (targetAllocId) {
                const alloc = allocations.find(a => a.id === targetAllocId)
                if (alloc) {
                    if (logType === 'ISSUE_INPUT') {
                        const nextIssued = (Number(alloc.issued_quantity) || 0) + qty
                        const nextStatus = nextIssued >= Number(alloc.allocated_quantity) - 0.0001 ? 'ISSUED' : 'PARTIAL_ISSUED'
                        await (supabase.from('production_plan_allocations' as any) as any)
                            .update({ issued_quantity: nextIssued, status: nextStatus })
                            .eq('id', targetAllocId)
                    } else if (logType === 'RETURN_INPUT') {
                        const nextReturned = (Number(alloc.returned_quantity) || 0) + qty
                        await (supabase.from('production_plan_allocations' as any) as any)
                            .update({ returned_quantity: nextReturned, status: 'RETURNED' })
                            .eq('id', targetAllocId)
                    }
                }
            }

            // Tự chuyển trạng thái IN_PROGRESS & ghi actual_start_at
            if (['DRAFT', 'APPROVED', 'STAGING'].includes(plan.status)) {
                await (supabase.from('production_plans' as any) as any)
                    .update({
                        status: 'IN_PROGRESS',
                        actual_start_at: plan.actual_start_at || new Date().toISOString(),
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', plan.id)
            }

            await recalculatePlanAggregates(plan.id)
            showToast(`Đã ghi nhận ${qty} ${unit} (${weightKg} kg)`, 'success')
            setLogQty('')
            setLogNotes('')
            await fetchDetail()
            onPlanChanged()
        } catch (err: any) {
            showToast('Lỗi ghi nhận: ' + err.message, 'error')
        } finally {
            setSubmittingLog(false)
        }
    }

    const handleDeleteLog = async (logItem: any) => {
        if (!plan || isClosed) return
        const ok = await showConfirm(`Xóa dòng nhật ký "${logItem.item_name} (${logItem.quantity} ${logItem.unit})"?`)
        if (!ok) return
        try {
            if (logItem.allocation_id) {
                const alloc = allocations.find(a => a.id === logItem.allocation_id)
                if (alloc) {
                    if (logItem.log_type === 'ISSUE_INPUT') {
                        const nextIssued = Math.max(0, (Number(alloc.issued_quantity) || 0) - Number(logItem.quantity))
                        await (supabase.from('production_plan_allocations' as any) as any)
                            .update({ issued_quantity: nextIssued, status: nextIssued > 0 ? 'PARTIAL_ISSUED' : 'STAGED' })
                            .eq('id', alloc.id)
                    } else if (logItem.log_type === 'RETURN_INPUT') {
                        const nextReturned = Math.max(0, (Number(alloc.returned_quantity) || 0) - Number(logItem.quantity))
                        await (supabase.from('production_plan_allocations' as any) as any)
                            .update({ returned_quantity: nextReturned })
                            .eq('id', alloc.id)
                    }
                }
            }
            await (supabase.from('production_plan_logs' as any) as any).delete().eq('id', logItem.id)
            await recalculatePlanAggregates(plan.id)
            showToast('Đã xóa dòng nhật ký và cập nhật lại tổng số', 'success')
            await fetchDetail()
            onPlanChanged()
        } catch (err: any) {
            showToast('Lỗi xóa nhật ký: ' + err.message, 'error')
        }
    }

    const handleSettlePlan = async () => {
        if (!plan || !summary) return
        if (summary.isOverAllowedLoss && !settlementNotes.trim()) {
            showToast('Tỉ lệ hao hụt vượt định mức cho phép. Vui lòng nhập lý do giải trình trước khi chốt.', 'warning')
            return
        }
        const ok = await showConfirm(`Chốt kết thúc kế hoạch ${plan.code}? Số liệu hao hụt (${summary.totalLossKg} kg / ${summary.lossPercent}%) và thời gian chạy sẽ được lưu cố định.`)
        if (!ok) return

        setSettling(true)
        try {
            const nowIso = new Date().toISOString()
            const { error } = await (supabase.from('production_plans' as any) as any)
                .update({
                    status: 'COMPLETED',
                    actual_start_at: plan.actual_start_at || plan.created_at,
                    actual_end_at: nowIso,
                    paused_minutes: Number(pausedMinutes) || 0,
                    settled_gross_input_kg: summary.grossInputKg,
                    settled_returned_input_kg: summary.returnedInputKg,
                    settled_net_input_kg: summary.netInputKg,
                    settled_primary_output_kg: summary.primaryOutputKg,
                    settled_byproduct_output_kg: summary.byproductOutputKg,
                    settled_scrap_kg: summary.recordedScrapKg,
                    settled_unaccounted_loss_kg: summary.unaccountedShrinkageKg,
                    settled_total_loss_kg: summary.totalLossKg,
                    settled_loss_percent: summary.lossPercent,
                    settled_yield_percent: summary.primaryYieldPercent,
                    settlement_notes: settlementNotes.trim() || null,
                    settled_at: nowIso,
                    updated_at: nowIso
                })
                .eq('id', plan.id)
            if (error) throw error
            showToast(`Đã chốt hoàn thành kế hoạch ${plan.code}!`, 'success')
            await fetchDetail()
            onPlanChanged()
        } catch (err: any) {
            showToast('Lỗi chốt kế hoạch: ' + err.message, 'error')
        } finally {
            setSettling(false)
        }
    }

    const handleReopenPlan = async () => {
        if (!plan) return
        const ok = await showConfirm(`Mở lại kế hoạch ${plan.code} để cập nhật bổ sung?`)
        if (!ok) return
        const { error } = await (supabase.from('production_plans' as any) as any)
            .update({ status: 'IN_PROGRESS', actual_end_at: null, updated_at: new Date().toISOString() })
            .eq('id', plan.id)
        if (error) showToast('Lỗi mở lại: ' + error.message, 'error')
        else {
            showToast('Đã mở lại kế hoạch', 'success')
            await fetchDetail()
            onPlanChanged()
        }
    }

    const handleExportExcel = async () => {
        if (!plan) return
        setExportingExcel(true)
        try {
            await exportProductionPlanSettlementExcel(plan, companyInfo?.name)
            showToast('Đã xuất Biên bản Quyết toán Excel', 'success')
        } catch (err: any) {
            showToast('Lỗi xuất Excel: ' + err.message, 'error')
        } finally {
            setExportingExcel(false)
        }
    }

    if (!isOpen || !planId) return null

    const statusCfg = plan ? PLAN_STATUS_CONFIG[plan.status] : PLAN_STATUS_CONFIG.DRAFT
    const modeCfg = plan ? PLAN_MODE_CONFIG[plan.plan_mode] : PLAN_MODE_CONFIG.INPUT_DRIVEN

    return (
        <div className="fixed inset-0 z-[100] flex justify-end bg-black/45 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white dark:bg-zinc-900 w-full max-w-4xl h-full flex flex-col shadow-2xl border-l border-stone-200 dark:border-zinc-800 animate-in slide-in-from-right duration-200">
                {/* Compact Drawer Header */}
                <div className="px-5 py-3.5 border-b border-stone-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-stone-900 dark:bg-zinc-100 text-white dark:text-zinc-900">
                                {plan?.code || '...'}
                            </span>
                            {plan && (
                                <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${statusCfg.badgeClass}`}>
                                    {statusCfg.label}
                                </span>
                            )}
                            {plan && (
                                <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${modeCfg.badgeClass}`}>
                                    {modeCfg.shortLabel}
                                </span>
                            )}
                            {plan?.productions?.code && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-orange-50 text-orange-700 border border-orange-200">
                                    <Link2 size={10} /> LSX: {plan.productions.code}
                                </span>
                            )}
                        </div>
                        <h2 className="text-sm font-bold text-stone-900 dark:text-white truncate mt-1">
                            {plan?.name || 'Đang tải...'}
                        </h2>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        {plan && !isClosed && (
                            <>
                                <button
                                    onClick={handleSyncWarehouse}
                                    disabled={syncingWarehouse}
                                    className="h-8 px-2.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                    title="Tự động kéo số đã xuất từ Lệnh xuất kho & số thành phẩm đã nhập từ Lệnh SX"
                                >
                                    <RefreshCw size={13} className={syncingWarehouse ? 'animate-spin' : ''} />
                                    Đồng bộ Kho
                                </button>
                                <button
                                    onClick={() => onOpenStaging(plan)}
                                    className="h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                    <Boxes size={13} /> Soạn LOT ({allocations.length})
                                </button>
                            </>
                        )}
                        <button
                            onClick={onClose}
                            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>

                {/* Compact Tabs */}
                <div className="px-5 py-2 border-b border-stone-200/80 dark:border-zinc-800 bg-stone-50/70 dark:bg-zinc-900 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-1">
                        {[
                            { id: 'track' as DrawerTab, label: 'Theo dõi & Cập nhật', icon: PackageCheck },
                            { id: 'settlement' as DrawerTab, label: 'Chốt Kế hoạch & Hao hụt', icon: Scale },
                            { id: 'logs' as DrawerTab, label: `Lịch sử (${logs.length})`, icon: History }
                        ].map(t => {
                            const Icon = t.icon
                            return (
                                <button
                                    key={t.id}
                                    onClick={() => setActiveTab(t.id)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                                        activeTab === t.id
                                            ? 'bg-white dark:bg-zinc-800 text-orange-600 shadow-xs border border-stone-200 dark:border-zinc-700'
                                            : 'text-stone-500 hover:text-stone-800 dark:text-zinc-400'
                                    }`}
                                >
                                    <Icon size={13} /> {t.label}
                                </button>
                            )
                        })}
                    </div>

                    {plan && summary && (
                        <div className="hidden sm:flex items-center gap-3 text-[11px] text-stone-500">
                            <span className="inline-flex items-center gap-1">
                                <Clock size={12} className="text-amber-500" />
                                <strong>{formatDurationMinutes(summary.activeDurationMinutes)}</strong>
                            </span>
                            {!isClosed && (
                                plan.status === 'IN_PROGRESS' ? (
                                    <button
                                        onClick={() => handleTimeStatusAction('PAUSE')}
                                        className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                    >
                                        <Pause size={10} /> Tạm dừng
                                    </button>
                                ) : (
                                    <button
                                        onClick={() => handleTimeStatusAction(plan.status === 'PAUSED' ? 'RESUME' : 'START')}
                                        className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                    >
                                        <Play size={10} /> {plan.status === 'PAUSED' ? 'Tiếp tục' : 'Bắt đầu'}
                                    </button>
                                )
                            )}
                        </div>
                    )}
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-stone-50/40 dark:bg-zinc-950/30">
                    {loading || !plan || !summary ? (
                        <div className="py-16 text-center">
                            <Loader2 size={24} className="animate-spin mx-auto text-orange-500 mb-2" />
                            <p className="text-xs text-stone-400">Đang tải dữ liệu kế hoạch...</p>
                        </div>
                    ) : activeTab === 'track' ? (
                        <>
                            {/* Bảng tiến độ 2 chiều gọn gàng */}
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                                {/* Đầu vào */}
                                <div className="bg-white dark:bg-zinc-900 rounded-xl p-3.5 border border-stone-200 dark:border-zinc-800 space-y-2.5">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-xs font-bold text-blue-700 dark:text-blue-400">
                                            Nguyên liệu Đầu vào ({inputs.length})
                                        </h3>
                                        <span className="text-[11px] font-bold text-stone-600 dark:text-zinc-300">
                                            Tiêu hao ròng: {summary.netInputKg.toLocaleString('vi-VN')} kg
                                        </span>
                                    </div>
                                    <div className="divide-y divide-stone-100 dark:divide-zinc-800">
                                        {inputs.map(inp => {
                                            const net = Math.max(0, (Number(inp.issued_quantity) || 0) - (Number(inp.returned_quantity) || 0))
                                            const req = Number(inp.required_quantity) || 0
                                            const pct = !inp.is_open_quantity && req > 0 ? Math.min(100, Math.round((net / req) * 100)) : 0
                                            return (
                                                <div key={inp.id} className="py-2 first:pt-0 last:pb-0 space-y-1">
                                                    <div className="flex items-center justify-between text-xs gap-2">
                                                        <span className="font-semibold text-stone-800 dark:text-zinc-100 truncate">
                                                            {inp.products?.name || 'NL'}
                                                        </span>
                                                        <span className="font-mono text-[11px] shrink-0">
                                                            Ròng <strong className="text-blue-600">{net.toLocaleString('vi-VN')}</strong>
                                                            {!inp.is_open_quantity && req > 0 ? `/${req.toLocaleString('vi-VN')}` : ''} {inp.unit}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center justify-between text-[10px] text-stone-400">
                                                        <span>Đã soạn: {Number(inp.allocated_quantity || 0).toLocaleString('vi-VN')} • Xuất: {Number(inp.issued_quantity || 0).toLocaleString('vi-VN')} • Trả dư: {Number(inp.returned_quantity || 0).toLocaleString('vi-VN')}</span>
                                                        {!inp.is_open_quantity && req > 0 && <span className="font-bold text-blue-600">{pct}%</span>}
                                                    </div>
                                                </div>
                                            )
                                        })}
                                    </div>
                                </div>

                                {/* Đầu ra */}
                                <div className="bg-white dark:bg-zinc-900 rounded-xl p-3.5 border border-stone-200 dark:border-zinc-800 space-y-2.5">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                                            Thành phẩm & Phụ phẩm Đầu ra ({outputs.length})
                                        </h3>
                                        <span className="text-[11px] font-bold text-emerald-600">
                                            Thu hồi TP: {summary.primaryOutputKg.toLocaleString('vi-VN')} kg
                                        </span>
                                    </div>
                                    {outputs.length === 0 ? (
                                        <p className="text-xs text-stone-400 italic py-2">
                                            Chưa có dòng thành phẩm. Ghi nhận ở form bên dưới hoặc bấm &ldquo;Đồng bộ Kho&rdquo; nếu đã gắn Lệnh SX.
                                        </p>
                                    ) : (
                                        <div className="divide-y divide-stone-100 dark:divide-zinc-800">
                                            {outputs.map(out => {
                                                const prod = Number(out.produced_quantity) || 0
                                                const target = Number(out.target_quantity) || 0
                                                const pct = target > 0 ? Math.min(100, Math.round((prod / target) * 100)) : 0
                                                return (
                                                    <div key={out.id} className="py-2 first:pt-0 last:pb-0 space-y-1">
                                                        <div className="flex items-center justify-between text-xs gap-2">
                                                            <span className="font-semibold text-stone-800 dark:text-zinc-100 truncate">
                                                                <span className="text-[10px] px-1 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-500 mr-1.5">
                                                                    {out.output_type === 'PRIMARY' ? 'TP' : out.output_type === 'BYPRODUCT' ? 'Phụ' : 'Phế'}
                                                                </span>
                                                                {out.item_name}
                                                            </span>
                                                            <span className="font-mono text-[11px] shrink-0">
                                                                <strong className="text-emerald-600">{prod.toLocaleString('vi-VN')}</strong>
                                                                {target > 0 ? `/${target.toLocaleString('vi-VN')}` : ''} {out.unit}
                                                            </span>
                                                        </div>
                                                        {target > 0 && (
                                                            <div className="flex items-center gap-2">
                                                                <div className="flex-1 h-1.5 bg-stone-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                                                                    <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                                                                </div>
                                                                <span className="text-[10px] font-bold text-emerald-600">{pct}%</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Form ghi nhận nhanh trong kho */}
                            {!isClosed && (
                                <form
                                    onSubmit={handleSubmitLog}
                                    className="bg-white dark:bg-zinc-900 rounded-xl p-4 border border-stone-200 dark:border-zinc-800 space-y-3"
                                >
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                        <h3 className="text-xs font-bold text-stone-800 dark:text-zinc-100">
                                            Cập nhật nhanh đợt Xuất / Nhập / Trả dư
                                        </h3>
                                        <div className="flex items-center gap-1 flex-wrap">
                                            {(Object.keys(LOG_LABELS) as PlanLogType[]).map(t => (
                                                <button
                                                    key={t}
                                                    type="button"
                                                    onClick={() => {
                                                        setLogType(t)
                                                        setSelectedAllocationId('')
                                                        setSelectedInputId('')
                                                        setSelectedOutputId('')
                                                    }}
                                                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                                                        logType === t
                                                            ? LOG_LABELS[t].color
                                                            : 'bg-stone-50 dark:bg-zinc-800 text-stone-500 border-stone-200 dark:border-zinc-700'
                                                    }`}
                                                >
                                                    {LOG_LABELS[t].label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                                        {(logType === 'ISSUE_INPUT' || logType === 'RETURN_INPUT') ? (
                                            <>
                                                {allocations.length > 0 && (
                                                    <div className="md:col-span-5">
                                                        <label className="text-[10px] font-semibold text-stone-500 block mb-1">
                                                            Chọn từ Pallet đã soạn (nếu có)
                                                        </label>
                                                        <select
                                                            value={selectedAllocationId}
                                                            onChange={e => {
                                                                setSelectedAllocationId(e.target.value)
                                                                setSelectedInputId('')
                                                                const a = allocations.find(x => x.id === e.target.value)
                                                                if (a) {
                                                                    setLogUnit(a.unit)
                                                                    setLogWeightPerUnit(Number(a.weight_per_unit_kg) || 1)
                                                                    const rem = Math.max(0, Number(a.allocated_quantity) - Number(a.issued_quantity))
                                                                    if (logType === 'ISSUE_INPUT' && rem > 0) setLogQty(String(rem))
                                                                }
                                                            }}
                                                            className="w-full h-8 px-2 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs"
                                                        >
                                                            <option value="">-- Không chọn theo Pallet --</option>
                                                            {allocations.map(a => (
                                                                <option key={a.id} value={a.id}>
                                                                    {a.lot_code || 'LOT'} ({a.position_code || 'Kệ'}) • {a.products?.name} — Giữ {a.allocated_quantity} {a.unit}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                )}
                                                <div className={allocations.length > 0 ? 'md:col-span-4' : 'md:col-span-7'}>
                                                    <label className="text-[10px] font-semibold text-stone-500 block mb-1">
                                                        Hoặc chọn dòng Nguyên liệu
                                                    </label>
                                                    <select
                                                        value={selectedInputId}
                                                        disabled={!!selectedAllocationId}
                                                        onChange={e => {
                                                            setSelectedInputId(e.target.value)
                                                            const inp = inputs.find(x => x.id === e.target.value)
                                                            if (inp) {
                                                                setLogUnit(inp.unit)
                                                                setLogWeightPerUnit(Number(inp.weight_per_unit_kg) || 1)
                                                            }
                                                        }}
                                                        className="w-full h-8 px-2 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs disabled:opacity-50"
                                                    >
                                                        <option value="">-- Chọn nguyên liệu --</option>
                                                        {inputs.map(i => (
                                                            <option key={i.id} value={i.id}>
                                                                {i.products?.name} ({i.unit})
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                            </>
                                        ) : (
                                            <>
                                                <div className="md:col-span-5">
                                                    <label className="text-[10px] font-semibold text-stone-500 block mb-1">
                                                        Chọn dòng Thành phẩm / Phụ phẩm có sẵn
                                                    </label>
                                                    <select
                                                        value={selectedOutputId}
                                                        onChange={e => {
                                                            setSelectedOutputId(e.target.value)
                                                            const o = outputs.find(x => x.id === e.target.value)
                                                            if (o) {
                                                                setLogUnit(o.unit)
                                                                setLogWeightPerUnit(Number(o.weight_per_unit_kg) || 1)
                                                            }
                                                        }}
                                                        className="w-full h-8 px-2 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs"
                                                    >
                                                        <option value="">-- Hoặc nhập mặt hàng mới bên cạnh --</option>
                                                        {outputs.map(o => (
                                                            <option key={o.id} value={o.id}>
                                                                [{o.output_type === 'PRIMARY' ? 'TP' : o.output_type === 'BYPRODUCT' ? 'Phụ' : 'Phế'}] {o.item_name} ({o.unit})
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                                {!selectedOutputId && (
                                                    <div className="md:col-span-4">
                                                        <label className="text-[10px] font-semibold text-stone-500 block mb-1">
                                                            Tìm SP hoặc gõ tên mặt hàng mới
                                                        </label>
                                                        <PlanProductAutocomplete
                                                            products={products}
                                                            selectedProductId={customProduct?.id}
                                                            allowCustomFreeText={true}
                                                            customTextValue={customName}
                                                            onCustomTextChange={setCustomName}
                                                            onSelect={p => {
                                                                setCustomProduct(p)
                                                                if (p) {
                                                                    setCustomName(p.name)
                                                                    setLogUnit(p.unit || 'Kg')
                                                                    setLogWeightPerUnit(resolveUnitWeightKg(p.unit, p))
                                                                }
                                                            }}
                                                            placeholder="VD: Hàng C thu hồi, vỏ hỏng..."
                                                        />
                                                    </div>
                                                )}
                                            </>
                                        )}

                                        <div className="md:col-span-3">
                                            <label className="text-[10px] font-semibold text-stone-500 block mb-1">
                                                Số lượng ({logUnit}) • {logWeightPerUnit}kg/đvt
                                            </label>
                                            <input
                                                type="number"
                                                step="0.01"
                                                value={logQty}
                                                onChange={e => setLogQty(e.target.value)}
                                                placeholder="Nhập số lượng..."
                                                className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-stone-300 dark:border-zinc-700 text-xs font-bold"
                                                required
                                            />
                                        </div>

                                        <div className="md:col-span-3">
                                            <input
                                                type="text"
                                                value={shiftName}
                                                onChange={e => setShiftName(e.target.value)}
                                                placeholder="Ca / Đợt (VD: Đợt 1)"
                                                className="w-full h-8 px-2.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs"
                                            />
                                        </div>
                                        <div className="md:col-span-3">
                                            <input
                                                type="text"
                                                value={operatorName}
                                                onChange={e => setOperatorName(e.target.value)}
                                                placeholder="Người giao / nhận"
                                                className="w-full h-8 px-2.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs"
                                            />
                                        </div>
                                        <div className="md:col-span-4">
                                            <input
                                                type="text"
                                                value={logNotes}
                                                onChange={e => setLogNotes(e.target.value)}
                                                placeholder="Ghi chú đợt..."
                                                className="w-full h-8 px-2.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs"
                                            />
                                        </div>
                                        <div className="md:col-span-2">
                                            <button
                                                type="submit"
                                                disabled={submittingLog}
                                                className="w-full h-8 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-60 cursor-pointer"
                                            >
                                                {submittingLog ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                                                Ghi nhận
                                            </button>
                                        </div>
                                    </div>
                                </form>
                            )}
                        </>
                    ) : activeTab === 'settlement' ? (
                        /* TAB CHỐT KẾ HOẠCH & HAO HỤT */
                        <div className="space-y-4">
                            {/* Bảng cân bằng khối lượng rút gọn */}
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                                <div className="bg-white dark:bg-zinc-900 p-3 rounded-xl border border-stone-200 dark:border-zinc-800">
                                    <p className="text-[10px] font-semibold uppercase text-stone-400">Tiêu hao ròng (Đầu vào)</p>
                                    <p className="text-base font-bold text-blue-600 mt-0.5">{summary.netInputKg.toLocaleString('vi-VN')} kg</p>
                                    <p className="text-[10px] text-stone-400">Xuất {summary.grossInputKg} • Trả {summary.returnedInputKg}</p>
                                </div>
                                <div className="bg-white dark:bg-zinc-900 p-3 rounded-xl border border-stone-200 dark:border-zinc-800">
                                    <p className="text-[10px] font-semibold uppercase text-stone-400">Thành phẩm chính</p>
                                    <p className="text-base font-bold text-emerald-600 mt-0.5">{summary.primaryOutputKg.toLocaleString('vi-VN')} kg</p>
                                    <p className="text-[10px] text-emerald-600 font-semibold">Thu hồi: {summary.primaryYieldPercent}%</p>
                                </div>
                                <div className="bg-white dark:bg-zinc-900 p-3 rounded-xl border border-stone-200 dark:border-zinc-800">
                                    <p className="text-[10px] font-semibold uppercase text-stone-400">Phụ phẩm thu hồi</p>
                                    <p className="text-base font-bold text-purple-600 mt-0.5">{summary.byproductOutputKg.toLocaleString('vi-VN')} kg</p>
                                    <p className="text-[10px] text-stone-400">Tổng có ích: {summary.totalRecoveryPercent}%</p>
                                </div>
                                <div
                                    className={`p-3 rounded-xl border ${
                                        summary.isOverAllowedLoss
                                            ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800'
                                            : 'bg-white dark:bg-zinc-900 border-stone-200 dark:border-zinc-800'
                                    }`}
                                >
                                    <p className="text-[10px] font-semibold uppercase text-stone-500 flex items-center gap-1">
                                        {summary.isOverAllowedLoss && <AlertTriangle size={11} className="text-rose-500" />}
                                        Tổng Hao hụt (ĐM {plan.allowed_loss_percent}%)
                                    </p>
                                    <p className={`text-base font-bold mt-0.5 ${summary.isOverAllowedLoss ? 'text-rose-600' : 'text-stone-800 dark:text-zinc-100'}`}>
                                        {summary.totalLossKg.toLocaleString('vi-VN')} kg ({summary.lossPercent}%)
                                    </p>
                                    <p className="text-[10px] text-stone-500">
                                        Phế: {summary.recordedScrapKg} kg • Ngót: {summary.unaccountedShrinkageKg} kg
                                    </p>
                                </div>
                            </div>

                            {/* Thời gian & Chốt sổ */}
                            <div className="bg-white dark:bg-zinc-900 p-4 rounded-xl border border-stone-200 dark:border-zinc-800 space-y-3">
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                                    <div>
                                        <span className="text-[10px] font-semibold text-stone-400 block">Bắt đầu thực tế</span>
                                        <span className="font-semibold text-stone-800 dark:text-zinc-100">
                                            {plan.actual_start_at ? format(new Date(plan.actual_start_at), 'dd/MM/yyyy HH:mm') : 'Chưa bắt đầu'}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] font-semibold text-stone-400 block">Tổng thời gian chạy ròng</span>
                                        <span className="font-bold text-amber-600">
                                            {formatDurationMinutes(summary.activeDurationMinutes)} ({summary.throughputInputKgPerHour} kg/giờ)
                                        </span>
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-semibold text-stone-400 block">Trừ thời gian nghỉ (phút)</label>
                                        <input
                                            type="number"
                                            disabled={isClosed}
                                            value={pausedMinutes}
                                            onChange={e => setPausedMinutes(parseInt(e.target.value, 10) || 0)}
                                            className="w-28 h-7 px-2 mt-0.5 rounded-md bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs font-semibold disabled:opacity-60"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="text-[11px] font-semibold text-stone-500 block mb-1">
                                        Ghi chú chốt kế hoạch / Giải trình hao hụt {summary.isOverAllowedLoss && <span className="text-rose-500">*</span>}
                                    </label>
                                    <textarea
                                        rows={2}
                                        disabled={isClosed}
                                        value={settlementNotes}
                                        onChange={e => setSettlementNotes(e.target.value)}
                                        placeholder="Ghi rõ nguyên nhân hao hụt hoặc bàn giao cuối kế hoạch..."
                                        className="w-full px-3 py-2 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs disabled:opacity-60"
                                    />
                                </div>

                                <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                                    <button
                                        onClick={handleExportExcel}
                                        disabled={exportingExcel}
                                        className="h-8 px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                    >
                                        <FileSpreadsheet size={14} />
                                        {exportingExcel ? 'Đang xuất...' : 'Xuất Biên Bản Excel'}
                                    </button>

                                    {plan.status === 'COMPLETED' ? (
                                        <button
                                            onClick={handleReopenPlan}
                                            className="h-8 px-3.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                        >
                                            <Unlock size={13} /> Mở lại kế hoạch
                                        </button>
                                    ) : (
                                        <button
                                            onClick={handleSettlePlan}
                                            disabled={settling}
                                            className="h-8 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                                        >
                                            {settling ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                                            Chốt Kết Thúc & Lưu Hao Hụt
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Mục Kế toán thu gọn (chỉ mở khi cần lập PXK / PNK) */}
                            {!isSanxuatPortal && (
                                <div className="bg-white dark:bg-zinc-900 rounded-xl border border-stone-200 dark:border-zinc-800 overflow-hidden">
                                    <button
                                        type="button"
                                        onClick={() => setShowAccountingOptions(prev => !prev)}
                                        className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-stone-600 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800/50 cursor-pointer"
                                    >
                                        <span className="inline-flex items-center gap-1.5">
                                            <FileText size={14} className="text-orange-500" />
                                            Tùy chọn Kế toán: Chứng từ PXK / PNK & Giá vốn
                                        </span>
                                        {showAccountingOptions ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                                    </button>

                                    {showAccountingOptions && (
                                        <div className="p-4 pt-2 border-t border-stone-100 dark:border-zinc-800 space-y-3">
                                            <div className="flex flex-wrap gap-4 text-xs text-stone-600 dark:text-zinc-300">
                                                <span>
                                                    Tổng vốn NL tiêu hao: <strong>{summary.totalInputMaterialCost.toLocaleString('vi-VN')} đ</strong>
                                                </span>
                                                <span>
                                                    Ước tính giá vốn / 1 kg TP chính:{' '}
                                                    <strong className="text-orange-600">
                                                        {summary.estimatedCostPerPrimaryKg.toLocaleString('vi-VN')} đ/kg
                                                    </strong>
                                                </span>
                                            </div>
                                            <div className="flex flex-wrap gap-2">
                                                {plan.outbound_orders?.code ? (
                                                    <span className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 text-xs font-semibold">
                                                        Đã lập PXK: {plan.outbound_orders.code}
                                                    </span>
                                                ) : (
                                                    <button
                                                        onClick={() => onCreateAccountingOutbound?.(plan, summary)}
                                                        className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                                    >
                                                        <ArrowUpRight size={13} /> Lập PXK Tiêu Hao Ròng
                                                    </button>
                                                )}

                                                {plan.inbound_orders?.code ? (
                                                    <span className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
                                                        Đã lập PNK: {plan.inbound_orders.code}
                                                    </span>
                                                ) : (
                                                    <button
                                                        onClick={() => onCreateAccountingInbound?.(plan, summary)}
                                                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                                    >
                                                        <ArrowDownLeft size={13} /> Lập PNK Thành Phẩm & Phụ Phẩm
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ) : (
                        /* TAB LỊCH SỬ */
                        <div className="bg-white dark:bg-zinc-900 rounded-xl border border-stone-200 dark:border-zinc-800 overflow-hidden">
                            {logs.length === 0 ? (
                                <div className="p-8 text-center text-xs text-stone-400">Chưa có lịch sử xuất/nhập nào.</div>
                            ) : (
                                <table className="w-full text-left border-collapse text-xs">
                                    <thead>
                                        <tr className="bg-stone-50 dark:bg-zinc-800/60 border-b border-stone-200 dark:border-zinc-800 text-[10px] uppercase text-stone-500">
                                            <th className="px-3 py-2">Thời gian</th>
                                            <th className="px-3 py-2">Loại</th>
                                            <th className="px-3 py-2">Mặt hàng / LOT</th>
                                            <th className="px-3 py-2 text-right">Số lượng</th>
                                            <th className="px-3 py-2 text-right">Quy Kg</th>
                                            <th className="px-3 py-2 text-right"></th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                                        {logs.map(l => (
                                            <tr key={l.id} className="hover:bg-stone-50/70 dark:hover:bg-zinc-800/30">
                                                <td className="px-3 py-2 whitespace-nowrap text-[11px] text-stone-500">
                                                    {format(new Date(l.event_at), 'dd/MM HH:mm')}
                                                    {l.shift_name && <div className="text-[10px] text-stone-400">{l.shift_name}</div>}
                                                </td>
                                                <td className="px-3 py-2 whitespace-nowrap">
                                                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${LOG_LABELS[l.log_type]?.color || ''}`}>
                                                        {LOG_LABELS[l.log_type]?.label || l.log_type}
                                                    </span>
                                                </td>
                                                <td className="px-3 py-2">
                                                    <div className="font-semibold text-stone-800 dark:text-zinc-100">{l.item_name}</div>
                                                    {(l.lot_code || l.notes) && (
                                                        <div className="text-[10px] text-stone-400">
                                                            {[l.lot_code, l.position_code, l.notes].filter(Boolean).join(' • ')}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2 text-right font-mono font-semibold whitespace-nowrap">
                                                    {Number(l.quantity).toLocaleString('vi-VN')} {l.unit}
                                                </td>
                                                <td className="px-3 py-2 text-right font-mono text-stone-600 dark:text-zinc-300 whitespace-nowrap">
                                                    {Number(l.weight_kg).toLocaleString('vi-VN')} kg
                                                </td>
                                                <td className="px-3 py-2 text-right">
                                                    {!isClosed && (
                                                        <button
                                                            onClick={() => handleDeleteLog(l)}
                                                            className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                                                            title="Xóa dòng này"
                                                        >
                                                            <Trash2 size={13} />
                                                        </button>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}

export default PlanDetailDrawer
