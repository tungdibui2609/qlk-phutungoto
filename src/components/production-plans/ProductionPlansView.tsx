'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
    Factory,
    Plus,
    RefreshCw,
    FileSpreadsheet,
    Scale,
    Boxes,
    Clock,
    AlertTriangle,
    CheckCircle2,
    Filter
} from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { useToast } from '@/components/ui/ToastProvider'
import { useSystem } from '@/contexts/SystemContext'
import { useUser } from '@/contexts/UserContext'
import PageHeader from '@/components/ui/PageHeader'
import EmptyState from '@/components/ui/EmptyState'
import { ProductSearchInput } from '@/components/shared/ProductSearchInput'
import { matchSearch } from '@/lib/searchUtils'
import OutboundOrderModal from '@/components/inventory/outbound/OutboundOrderModal'
import InboundOrderModal from '@/components/inventory/inbound/InboundOrderModal'
import { calculatePlanMassBalance } from '@/lib/productionPlanService'
import { exportProductionPlansSummaryExcel } from '@/lib/productionPlanExcelExport'
import {
    MassBalanceSummary,
    PLAN_STATUS_CONFIG,
    PlanMode,
    PlanStatus,
    ProductLite,
    ProductionPlan
} from './types'
import { CreateProductionPlanModal } from './CreateProductionPlanModal'
import PlanCardList from './PlanCardList'
import StagingAllocationModal from './StagingAllocationModal'
import { PlanDetailDrawer } from './PlanDetailDrawer'

interface ProductionPlansViewProps {
    isSanxuatPortal?: boolean
}

export default function ProductionPlansView({ isSanxuatPortal = false }: ProductionPlansViewProps) {
    const { showToast, showConfirm } = useToast()
    const { systemType, systems } = useSystem()
    const { profile } = useUser()

    // Ở cổng Sản Xuất (/sanxuat/production-plans), cho phép lọc theo kho nguồn hoặc xem toàn bộ kho của công ty
    const [selectedSystemFilter, setSelectedSystemFilter] = useState<string>(
        isSanxuatPortal ? 'ALL' : systemType
    )

    useEffect(() => {
        if (!isSanxuatPortal) {
            setSelectedSystemFilter(systemType)
        }
    }, [systemType, isSanxuatPortal])

    const [plans, setPlans] = useState<ProductionPlan[]>([])
    const [products, setProducts] = useState<ProductLite[]>([])
    const [loading, setLoading] = useState(true)
    const [exportingSummary, setExportingSummary] = useState(false)

    // Filters
    const [searchTerm, setSearchTerm] = useState('')
    const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | PlanStatus>('ACTIVE')
    const [modeFilter, setModeFilter] = useState<'ALL' | PlanMode>('ALL')

    // Modals & Drawers
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
    const [editingPlan, setEditingPlan] = useState<ProductionPlan | null>(null)
    const [stagingPlan, setStagingPlan] = useState<ProductionPlan | null>(null)
    const [activeDetailPlanId, setActiveDetailPlanId] = useState<string | null>(null)

    // Accounting Order Modals (WMS / Kế toán)
    const [accountingOutboundState, setAccountingOutboundState] = useState<{
        isOpen: boolean
        plan: ProductionPlan | null
        initialData: any
    }>({ isOpen: false, plan: null, initialData: null })

    const [accountingInboundState, setAccountingInboundState] = useState<{
        isOpen: boolean
        plan: ProductionPlan | null
        initialData: any
    }>({ isOpen: false, plan: null, initialData: null })

    const systemNameMap = useMemo(() => {
        const map: Record<string, string> = {}
        for (const s of systems || []) {
            map[s.code] = s.name
        }
        return map
    }, [systems])

    const activeSystemForModal = useMemo(() => {
        if (!isSanxuatPortal) return systemType
        if (selectedSystemFilter !== 'ALL') return selectedSystemFilter
        return systems?.[0]?.code || systemType || 'KHO_NGUYEN_VAT_LIEU'
    }, [isSanxuatPortal, selectedSystemFilter, systemType, systems])

    const fetchPlansAndProducts = useCallback(async () => {
        setLoading(true)
        try {
            let planQuery = (supabase.from('production_plans' as any) as any)
                .select(`
                    *,
                    customers(id, name),
                    productions(id, code, name),
                    boms(id, code, name, quantity),
                    outbound_orders(id, code, status),
                    inbound_orders(id, code, status),
                    production_plan_inputs(
                        *,
                        products(id, name, sku, unit, aliases, internal_code, internal_name, weight_kg, cost_price, price, category_id)
                    ),
                    production_plan_outputs(
                        *,
                        products(id, name, sku, unit, aliases, internal_code, internal_name, weight_kg, cost_price, price, category_id)
                    ),
                    production_plan_allocations(
                        *,
                        products(id, name, sku, unit, aliases),
                        export_tasks(id, code, status)
                    ),
                    production_plan_logs(*)
                `)
                .order('created_at', { ascending: false })

            // QUY TẮC CÔ LẬP PHÂN HỆ: Ở cổng Kho WMS bắt buộc lọc cứng system_code = systemType
            if (!isSanxuatPortal) {
                planQuery = planQuery.eq('system_code', systemType)
            } else if (selectedSystemFilter !== 'ALL') {
                planQuery = planQuery.eq('system_code', selectedSystemFilter)
            }

            let prodQuery = supabase
                .from('products')
                .select(
                    'id, name, sku, unit, internal_code, internal_name, aliases, weight_kg, cost_price, price, category_id, system_type, system_code, product_units(unit_id, conversion_rate)'
                )
                .order('name', { ascending: true })

            if (!isSanxuatPortal) {
                prodQuery = prodQuery.or(`system_type.eq.${systemType},system_code.eq.${systemType}`)
            } else if (selectedSystemFilter !== 'ALL') {
                prodQuery = prodQuery.or(
                    `system_type.eq.${selectedSystemFilter},system_code.eq.${selectedSystemFilter}`
                )
            }

            const [plansRes, prodsRes] = await Promise.all([planQuery, prodQuery])
            if (plansRes.error) throw plansRes.error

            setPlans((plansRes.data || []) as ProductionPlan[])
            setProducts((prodsRes.data || []) as ProductLite[])
        } catch (err: any) {
            console.error('Error fetching production plans:', err)
            showToast('Lỗi tải danh sách kế hoạch sản xuất: ' + err.message, 'error')
        } finally {
            setLoading(false)
        }
    }, [isSanxuatPortal, selectedSystemFilter, systemType, showToast])

    useEffect(() => {
        fetchPlansAndProducts()
    }, [fetchPlansAndProducts])

    // Lọc danh sách theo từ khóa (hỗ trợ tên gõ tắt aliases trên cả NVL đầu vào & TP đầu ra), trạng thái & chế độ
    const filteredPlans = useMemo(() => {
        return plans.filter(plan => {
            if (statusFilter === 'ACTIVE') {
                if (plan.status === 'COMPLETED' || plan.status === 'CANCELED') return false
            } else if (statusFilter !== 'ALL') {
                if (plan.status !== statusFilter) return false
            }

            if (modeFilter !== 'ALL' && plan.plan_mode !== modeFilter) return false

            if (searchTerm.trim()) {
                const matchHeader = matchSearch(
                    {
                        code: plan.code,
                        name: plan.name,
                        notes: plan.notes,
                        description: `${plan.work_area_name || ''} ${plan.requested_by_name || ''} ${plan.productions?.code || ''}`
                    },
                    searchTerm
                )
                const matchInputs = (plan.production_plan_inputs || []).some(inp =>
                    matchSearch(inp.products || {}, searchTerm)
                )
                const matchOutputs = (plan.production_plan_outputs || []).some(
                    out => matchSearch(out.products || { name: out.item_name }, searchTerm)
                )
                const matchAllocs = (plan.production_plan_allocations || []).some(alloc =>
                    matchSearch(
                        {
                            code: alloc.lot_code,
                            batch_code: alloc.production_code,
                            name: alloc.position_code
                        },
                        searchTerm
                    )
                )

                if (!matchHeader && !matchInputs && !matchOutputs && !matchAllocs) return false
            }

            return true
        })
    }, [plans, statusFilter, modeFilter, searchTerm])

    // KPIs tổng hợp
    const kpiStats = useMemo(() => {
        let runningCount = 0
        let stagingNeededCount = 0
        let overLossCount = 0
        let totalNetInputKg = 0
        let totalPrimaryOutputKg = 0

        for (const p of plans) {
            if (p.status === 'CANCELED') continue
            if (['IN_PROGRESS', 'PAUSED'].includes(p.status)) runningCount++
            if (['DRAFT', 'APPROVED', 'STAGING'].includes(p.status)) stagingNeededCount++

            const mb = calculatePlanMassBalance(
                p,
                p.production_plan_inputs || [],
                p.production_plan_outputs || [],
                p.production_plan_logs || []
            )
            totalNetInputKg += mb.netInputKg
            totalPrimaryOutputKg += mb.primaryOutputKg
            if (mb.isOverAllowedLoss) overLossCount++
        }

        return {
            runningCount,
            stagingNeededCount,
            completedCount: plans.filter(p => p.status === 'COMPLETED').length,
            overLossCount,
            totalNetInputKg: Math.round(totalNetInputKg * 10) / 10,
            totalPrimaryOutputKg: Math.round(totalPrimaryOutputKg * 10) / 10
        }
    }, [plans])

    const handleQuickStatusChange = async (plan: ProductionPlan, nextStatus: PlanStatus) => {
        try {
            const patch: Record<string, any> = {
                status: nextStatus,
                updated_at: new Date().toISOString()
            }
            if (nextStatus === 'IN_PROGRESS' && !plan.actual_start_at) {
                patch.actual_start_at = new Date().toISOString()
            }
            const { error } = await (supabase.from('production_plans' as any) as any)
                .update(patch)
                .eq('id', plan.id)
            if (error) throw error
            showToast(`Đã chuyển kế hoạch ${plan.code} sang "${PLAN_STATUS_CONFIG[nextStatus].label}"`, 'success')
            fetchPlansAndProducts()
        } catch (err: any) {
            showToast('Lỗi cập nhật trạng thái: ' + err.message, 'error')
        }
    }

    const handleDeletePlan = async (plan: ProductionPlan) => {
        const ok = await showConfirm(
            `Bạn có chắc muốn xóa Kế hoạch "${plan.code} - ${plan.name}"? Toàn bộ phân bổ giữ chỗ và nhật ký của kế hoạch này sẽ bị xóa.`
        )
        if (!ok) return
        try {
            const { error } = await (supabase.from('production_plans' as any) as any)
                .delete()
                .eq('id', plan.id)
            if (error) throw error
            showToast(`Đã xóa kế hoạch ${plan.code}`, 'success')
            if (activeDetailPlanId === plan.id) setActiveDetailPlanId(null)
            fetchPlansAndProducts()
        } catch (err: any) {
            showToast('Lỗi xóa kế hoạch: ' + err.message, 'error')
        }
    }

    const handleExportSummaryExcel = async () => {
        if (filteredPlans.length === 0) {
            showToast('Không có dữ liệu kế hoạch nào để xuất Excel', 'warning')
            return
        }
        setExportingSummary(true)
        try {
            const sysLabel = isSanxuatPortal
                ? selectedSystemFilter === 'ALL'
                    ? 'Tất cả phân hệ kho'
                    : systemNameMap[selectedSystemFilter] || selectedSystemFilter
                : systemNameMap[systemType] || systemType
            await exportProductionPlansSummaryExcel(filteredPlans, sysLabel)
            showToast('Đã xuất báo cáo tổng hợp Kế hoạch SX ra Excel', 'success')
        } catch (err: any) {
            showToast('Lỗi xuất Excel: ' + err.message, 'error')
        } finally {
            setExportingSummary(false)
        }
    }

    // Tạo chứng từ PXK Kế toán cho Nguyên liệu thực tiêu hao ròng
    const handleOpenAccountingOutbound = (plan: ProductionPlan, summary: MassBalanceSummary) => {
        const netItems = (plan.production_plan_inputs || [])
            .map(inp => {
                const netQty = Math.max(
                    0,
                    Math.round(((Number(inp.issued_quantity) || 0) - (Number(inp.returned_quantity) || 0)) * 1000) / 1000
                )
                return {
                    id: crypto.randomUUID(),
                    productId: inp.product_id,
                    productName: inp.products?.name || '',
                    unit: inp.unit,
                    quantity: netQty,
                    document_quantity: netQty,
                    price: Number(inp.unit_cost || inp.products?.cost_price || inp.products?.price || 0),
                    note: `Xuất tiêu hao ròng theo KHSX ${plan.code} (Xuất: ${inp.issued_quantity}, Trả dư: ${inp.returned_quantity})`,
                    categoryId: inp.products?.category_id || null
                }
            })
            .filter(i => i.quantity > 0)

        if (netItems.length === 0) {
            showToast('Chưa có số lượng nguyên liệu tiêu hao ròng > 0 để lập Phiếu Xuất Kho Kế toán', 'warning')
            return
        }

        setAccountingOutboundState({
            isOpen: true,
            plan,
            initialData: {
                items: netItems,
                orderTypeName: 'sản xuất',
                description: `[Quyết toán KHSX ${plan.code}] ${plan.name} | Thực tiêu hao: ${summary.netInputKg} Kg | Hao hụt: ${summary.totalLossKg} Kg (${summary.lossPercent}%)`
            }
        })
    }

    // Tạo chứng từ PNK Kế toán cho Thành phẩm chính + Phụ phẩm thu hồi
    const handleOpenAccountingInbound = (plan: ProductionPlan, summary: MassBalanceSummary) => {
        const inboundItems = (plan.production_plan_outputs || [])
            .filter(out => out.output_type !== 'SCRAP' && out.product_id && Number(out.produced_quantity) > 0)
            .map(out => {
                const qty = Math.round(Number(out.produced_quantity) * 1000) / 1000
                const estUnitPrice =
                    out.output_type === 'PRIMARY' && summary.estimatedCostPerPrimaryKg > 0
                        ? Math.round(summary.estimatedCostPerPrimaryKg * (Number(out.weight_per_unit_kg) || 1))
                        : Number(out.products?.cost_price || out.products?.price || 0)
                return {
                    id: crypto.randomUUID(),
                    productId: out.product_id!,
                    productName: out.products?.name || out.item_name,
                    unit: out.unit,
                    quantity: qty,
                    document_quantity: qty,
                    price: estUnitPrice,
                    batch_code: out.target_lot_code || undefined,
                    note:
                        out.output_type === 'PRIMARY'
                            ? `Nhập thành phẩm từ KHSX ${plan.code}`
                            : `Nhập phụ phẩm thu hồi từ KHSX ${plan.code}`,
                    categoryId: out.products?.category_id || null
                }
            })

        if (inboundItems.length === 0) {
            showToast(
                'Chưa có Thành phẩm / Phụ phẩm nào có gắn Mã sản phẩm trong danh mục và sản lượng > 0 để lập PNK Kế toán',
                'warning'
            )
            return
        }

        setAccountingInboundState({
            isOpen: true,
            plan,
            initialData: {
                items: inboundItems,
                orderTypeName: 'sản xuất',
                description: `[Nhập TP từ KHSX ${plan.code}] ${plan.name} | Thu hồi TP: ${summary.primaryOutputKg} Kg (${summary.primaryYieldPercent}%) + Phụ phẩm: ${summary.byproductOutputKg} Kg`
            }
        })
    }

    return (
        <div className="space-y-3.5 pb-10">
            {/* COMPACT HEADER */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                        isSanxuatPortal
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200/70 dark:border-emerald-900/50 text-emerald-600 dark:text-emerald-400'
                            : 'bg-orange-50 dark:bg-orange-950/40 border-orange-200/70 dark:border-orange-900/50 text-orange-600 dark:text-orange-400'
                    }`}>
                        <Factory size={16} />
                    </div>
                    <div>
                        <h1 className="text-base font-bold text-stone-800 dark:text-zinc-100 leading-tight">
                            {isSanxuatPortal ? 'Kế Hoạch Lấy Hàng & Sản Xuất' : 'Theo Dõi Kế Hoạch Sản Xuất (Kho)'}
                        </h1>
                        <p className="text-[11px] text-stone-500 dark:text-zinc-400">
                            {isSanxuatPortal
                                ? 'Gửi yêu cầu lấy hàng tồn kho theo khối lượng đầu vào hoặc mục tiêu đầu ra.'
                                : 'Soạn giữ LOT theo FIFO, đẩy Lệnh xuất kho, kéo sản lượng từ /production và chốt hao hụt - thời gian.'}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        onClick={handleExportSummaryExcel}
                        disabled={exportingSummary}
                        className="h-8 px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                    >
                        <FileSpreadsheet size={14} />
                        <span>{exportingSummary ? 'Đang xuất...' : 'Xuất Excel'}</span>
                    </button>
                    <button
                        onClick={() => {
                            setEditingPlan(null)
                            setIsCreateModalOpen(true)
                        }}
                        className={`h-8 px-3.5 rounded-lg text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 transition cursor-pointer ${
                            isSanxuatPortal
                                ? 'bg-emerald-600 hover:bg-emerald-700'
                                : 'bg-orange-600 hover:bg-orange-700'
                        }`}
                    >
                        <Plus size={14} strokeWidth={2.5} />
                        Lập kế hoạch
                    </button>
                </div>
            </div>

            {/* COMPACT KPI STRIP */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="bg-white dark:bg-zinc-900 rounded-xl px-3.5 py-2.5 border border-stone-200 dark:border-zinc-800 flex items-center justify-between">
                    <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">Chờ duyệt / Soạn LOT</p>
                        <p className="text-lg font-bold text-indigo-600 dark:text-indigo-400 leading-tight mt-0.5">{kpiStats.stagingNeededCount}</p>
                    </div>
                    <Boxes size={18} className="text-indigo-500/70" />
                </div>

                <div className="bg-white dark:bg-zinc-900 rounded-xl px-3.5 py-2.5 border border-stone-200 dark:border-zinc-800 flex items-center justify-between">
                    <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">Đang chạy / Đã chốt</p>
                        <p className="text-lg font-bold text-amber-600 dark:text-amber-400 leading-tight mt-0.5">
                            {kpiStats.runningCount} <span className="text-xs font-medium text-stone-400">/ {kpiStats.completedCount} chốt</span>
                        </p>
                    </div>
                    <Clock size={18} className="text-amber-500/70" />
                </div>

                <div className="bg-white dark:bg-zinc-900 rounded-xl px-3.5 py-2.5 border border-stone-200 dark:border-zinc-800 flex items-center justify-between">
                    <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">Thu hồi TP / Xuất ròng</p>
                        <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400 leading-tight mt-0.5">
                            {kpiStats.totalPrimaryOutputKg.toLocaleString('vi-VN')} /{' '}
                            <span className="text-stone-600 dark:text-zinc-300">{kpiStats.totalNetInputKg.toLocaleString('vi-VN')} kg</span>
                        </p>
                    </div>
                    <Scale size={18} className="text-emerald-500/70" />
                </div>

                <div className="bg-white dark:bg-zinc-900 rounded-xl px-3.5 py-2.5 border border-stone-200 dark:border-zinc-800 flex items-center justify-between">
                    <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">Vượt định mức hao hụt</p>
                        <p className={`text-lg font-bold leading-tight mt-0.5 ${kpiStats.overLossCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                            {kpiStats.overLossCount}
                        </p>
                    </div>
                    {kpiStats.overLossCount > 0 ? (
                        <AlertTriangle size={18} className="text-rose-500" />
                    ) : (
                        <CheckCircle2 size={18} className="text-emerald-500/70" />
                    )}
                </div>
            </div>

            {/* COMPACT FILTER BAR */}
            <div className="bg-white dark:bg-zinc-900 rounded-xl p-2.5 border border-stone-200 dark:border-zinc-800 shadow-xs space-y-2">
                <div className="flex flex-col lg:flex-row gap-2 lg:items-center">
                    <div className="flex-1 min-w-0">
                        <ProductSearchInput
                            value={searchTerm}
                            onChange={setSearchTerm}
                            products={products}
                            placeholder="Tìm theo mã KHSX, tên kế hoạch, mã LOT hoặc tên viết tắt sản phẩm..."
                            theme={isSanxuatPortal ? 'emerald' : 'orange'}
                            inputClassName="!py-1.5 !text-xs"
                        />
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                        {isSanxuatPortal && systems && systems.length > 0 && (
                            <select
                                value={selectedSystemFilter}
                                onChange={e => setSelectedSystemFilter(e.target.value)}
                                className="h-8 px-2.5 rounded-lg text-xs font-semibold bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-zinc-200"
                            >
                                <option value="ALL">Tất cả Kho nguồn</option>
                                {systems.map(s => (
                                    <option key={s.code} value={s.code}>
                                        Kho: {s.name}
                                    </option>
                                ))}
                            </select>
                        )}

                        <select
                            value={modeFilter}
                            onChange={e => setModeFilter(e.target.value as any)}
                            className="h-8 px-2.5 rounded-lg text-xs font-semibold bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-zinc-200"
                        >
                            <option value="ALL">Mọi chế độ</option>
                            <option value="INPUT_DRIVEN">Rút đủ Đầu vào</option>
                            <option value="OUTPUT_DRIVEN">Đạt đủ Đầu ra</option>
                            <option value="HYBRID">Kết hợp</option>
                        </select>

                        <button
                            onClick={fetchPlansAndProducts}
                            className="h-8 w-8 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 flex items-center justify-center text-stone-600 dark:text-zinc-300 transition cursor-pointer"
                            title="Làm mới dữ liệu"
                        >
                            <RefreshCw size={14} className={loading ? 'animate-spin text-orange-600' : ''} />
                        </button>
                    </div>
                </div>

                {/* Compact Status Tabs */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                        {[
                            { id: 'ACTIVE', label: 'Đang mở' },
                            { id: 'ALL', label: 'Tất cả' },
                            { id: 'DRAFT', label: 'Mới yêu cầu' },
                            { id: 'STAGING', label: 'Đã soạn LOT' },
                            { id: 'IN_PROGRESS', label: 'Đang chạy' },
                            { id: 'COMPLETED', label: 'Đã chốt' },
                            { id: 'CANCELED', label: 'Đã hủy' }
                        ].map(tab => (
                            <button
                                key={tab.id}
                                onClick={() => setStatusFilter(tab.id as any)}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                                    statusFilter === tab.id
                                        ? isSanxuatPortal
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-orange-600 text-white'
                                        : 'bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-400 hover:bg-stone-200 dark:hover:bg-zinc-700'
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                    <span className="text-[11px] font-semibold text-stone-400">
                        {filteredPlans.length} / {plans.length} kế hoạch
                    </span>
                </div>
            </div>

            {/* CONTENT */}
            {loading ? (
                <div className="bg-white dark:bg-zinc-900 rounded-xl border border-stone-200 dark:border-zinc-800 p-10 text-center shadow-xs">
                    <div className="w-7 h-7 border-2 border-orange-500 border-t-transparent rounded-full animate-spin mx-auto mb-2.5" />
                    <p className="text-xs font-medium text-stone-400">Đang tải kế hoạch sản xuất...</p>
                </div>
            ) : filteredPlans.length === 0 ? (
                <div className="space-y-3">
                    <EmptyState
                        icon={Factory}
                        title="Chưa có Kế hoạch Sản xuất nào"
                        description="Tạo kế hoạch theo Khối lượng đầu vào (VD: A 5 tấn, C 6 tấn) hoặc theo Mục tiêu đầu ra (VD: đủ 500 thùng khay) để kho soạn LOT và theo dõi hao hụt."
                    />
                    <div className="flex justify-center">
                        <button
                            onClick={() => {
                                setEditingPlan(null)
                                setIsCreateModalOpen(true)
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
                        >
                            <Plus size={14} /> Lập Kế hoạch đầu tiên
                        </button>
                    </div>
                </div>
            ) : (
                <PlanCardList
                    plans={filteredPlans}
                    systemNameMap={systemNameMap}
                    showSystemBadge={isSanxuatPortal}
                    onSelectPlan={plan => setActiveDetailPlanId(plan.id)}
                    onOpenStaging={plan => setStagingPlan(plan)}
                    onEditPlan={plan => {
                        setEditingPlan(plan)
                        setIsCreateModalOpen(true)
                    }}
                    onDeletePlan={handleDeletePlan}
                    onQuickStatusChange={handleQuickStatusChange}
                />
            )}

            {/* MODAL TẠO / SỬA KẾ HOẠCH */}
            <CreateProductionPlanModal
                isOpen={isCreateModalOpen}
                onClose={() => {
                    setIsCreateModalOpen(false)
                    setEditingPlan(null)
                }}
                onSuccess={newPlanId => {
                    setIsCreateModalOpen(false)
                    setEditingPlan(null)
                    fetchPlansAndProducts()
                    if (newPlanId && !editingPlan) {
                        setActiveDetailPlanId(newPlanId)
                    }
                }}
                systemCode={editingPlan?.system_code || activeSystemForModal}
                allowSelectSystem={isSanxuatPortal && !editingPlan}
                availableSystems={(systems || []).map(s => ({ code: s.code, name: s.name }))}
                editPlan={editingPlan}
                defaultRequestedBy={profile?.full_name || ''}
            />

            {/* MODAL SOẠN HÀNG & GIỮ CHỖ LOT THEO FIFO */}
            <StagingAllocationModal
                isOpen={!!stagingPlan}
                onClose={() => setStagingPlan(null)}
                plan={stagingPlan}
                onUpdated={() => {
                    fetchPlansAndProducts()
                }}
            />

            {/* DRAWER THỰC THI CA & QUYẾT TOÁN HAO HỤT / GIÁ THÀNH */}
            <PlanDetailDrawer
                isOpen={!!activeDetailPlanId}
                onClose={() => setActiveDetailPlanId(null)}
                planId={activeDetailPlanId}
                systemCode={systemType}
                products={products}
                isSanxuatPortal={isSanxuatPortal}
                onPlanChanged={fetchPlansAndProducts}
                onOpenStaging={plan => setStagingPlan(plan)}
                onCreateAccountingOutbound={handleOpenAccountingOutbound}
                onCreateAccountingInbound={handleOpenAccountingInbound}
            />

            {/* TÍCH HỢP PHIẾU XUẤT KHO KẾ TOÁN (PXK) */}
            {accountingOutboundState.isOpen && accountingOutboundState.plan && (
                <OutboundOrderModal
                    isOpen={accountingOutboundState.isOpen}
                    onClose={() => setAccountingOutboundState({ isOpen: false, plan: null, initialData: null })}
                    systemCode={accountingOutboundState.plan.system_code}
                    initialData={accountingOutboundState.initialData}
                    onSuccess={async createdOrderId => {
                        if (createdOrderId && accountingOutboundState.plan) {
                            await (supabase.from('production_plans' as any) as any)
                                .update({
                                    outbound_order_id: createdOrderId,
                                    updated_at: new Date().toISOString()
                                })
                                .eq('id', accountingOutboundState.plan.id)
                        }
                        setAccountingOutboundState({ isOpen: false, plan: null, initialData: null })
                        showToast('Đã tạo và liên kết Phiếu Xuất Kho Kế toán thành công!', 'success')
                        fetchPlansAndProducts()
                    }}
                />
            )}

            {/* TÍCH HỢP PHIẾU NHẬP KHO KẾ TOÁN (PNK THÀNH PHẨM & PHỤ PHẨM) */}
            {accountingInboundState.isOpen && accountingInboundState.plan && (
                <InboundOrderModal
                    isOpen={accountingInboundState.isOpen}
                    onClose={() => setAccountingInboundState({ isOpen: false, plan: null, initialData: null })}
                    systemCode={accountingInboundState.plan.system_code}
                    initialData={accountingInboundState.initialData}
                    onSuccess={async createdOrderId => {
                        if (createdOrderId && accountingInboundState.plan) {
                            await (supabase.from('production_plans' as any) as any)
                                .update({
                                    inbound_order_id: createdOrderId,
                                    updated_at: new Date().toISOString()
                                })
                                .eq('id', accountingInboundState.plan.id)
                        }
                        setAccountingInboundState({ isOpen: false, plan: null, initialData: null })
                        showToast('Đã tạo và liên kết Phiếu Nhập Kho Thành phẩm thành công!', 'success')
                        fetchPlansAndProducts()
                    }}
                />
            )}
        </div>
    )
}
