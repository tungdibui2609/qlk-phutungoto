'use client'

import React from 'react'
import {
    Boxes,
    Clock,
    Edit2,
    Trash2,
    Play,
    CheckCircle2,
    AlertTriangle,
    Scale,
    ChevronRight,
    Link2
} from 'lucide-react'
import { calculatePlanMassBalance, formatDurationMinutes } from '@/lib/productionPlanService'
import {
    PLAN_MODE_CONFIG,
    PLAN_STATUS_CONFIG,
    PlanStatus,
    ProductionPlan
} from './types'

export interface PlanCardListProps {
    plans: ProductionPlan[]
    systemNameMap?: Record<string, string>
    showSystemBadge?: boolean
    onSelectPlan: (plan: ProductionPlan) => void
    onOpenStaging: (plan: ProductionPlan) => void
    onEditPlan: (plan: ProductionPlan) => void
    onDeletePlan: (plan: ProductionPlan) => void
    onQuickStatusChange: (plan: ProductionPlan, nextStatus: PlanStatus) => void
}

export default function PlanCardList({
    plans,
    systemNameMap = {},
    showSystemBadge = false,
    onSelectPlan,
    onOpenStaging,
    onEditPlan,
    onDeletePlan,
    onQuickStatusChange
}: PlanCardListProps) {
    return (
        <div className="bg-white dark:bg-zinc-900 rounded-xl border border-stone-200 dark:border-zinc-800 shadow-sm overflow-hidden overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[920px]">
                <thead>
                    <tr className="bg-stone-50/80 dark:bg-zinc-800/60 border-b border-stone-200 dark:border-zinc-800">
                        <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-zinc-400">
                            Kế hoạch & Trạng thái
                        </th>
                        <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-zinc-400">
                            Đầu vào (Soạn → Xuất)
                        </th>
                        <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-zinc-400">
                            Đầu ra (Thành phẩm)
                        </th>
                        <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-zinc-400">
                            Hao hụt & Thời gian
                        </th>
                        <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-zinc-400 text-right">
                            Thao tác kho
                        </th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800/70">
                    {plans.map(plan => {
                        const inputs = plan.production_plan_inputs || []
                        const outputs = plan.production_plan_outputs || []
                        const primaryOutputs = outputs.filter(o => o.output_type === 'PRIMARY')
                        const logs = plan.production_plan_logs || []
                        const activeAllocsCount = (plan.production_plan_allocations || []).filter(
                            a => a.status !== 'RELEASED'
                        ).length
                        const summary = calculatePlanMassBalance(plan, inputs, outputs, logs)

                        const modeCfg = PLAN_MODE_CONFIG[plan.plan_mode] || PLAN_MODE_CONFIG.INPUT_DRIVEN
                        const statusCfg = PLAN_STATUS_CONFIG[plan.status] || PLAN_STATUS_CONFIG.DRAFT
                        const isClosed = plan.status === 'COMPLETED' || plan.status === 'CANCELED'

                        return (
                            <tr
                                key={plan.id}
                                onClick={() => onSelectPlan(plan)}
                                className="group hover:bg-stone-50/80 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer"
                            >
                                {/* Cột 1: Thông tin kế hoạch */}
                                <td className="px-3.5 py-2.5 align-top max-w-[270px]">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-mono text-xs font-bold text-stone-900 dark:text-zinc-100">
                                            {plan.code}
                                        </span>
                                        <span
                                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${statusCfg.badgeClass}`}
                                        >
                                            <span className={`w-1.5 h-1.5 rounded-full ${statusCfg.dotClass}`} />
                                            {statusCfg.label}
                                        </span>
                                    </div>

                                    <div className="text-xs font-semibold text-stone-700 dark:text-zinc-200 mt-0.5 line-clamp-1">
                                        {plan.name}
                                    </div>

                                    <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[10px] text-stone-500">
                                        <span className={`px-1.5 py-0.5 rounded border font-medium ${modeCfg.badgeClass}`}>
                                            {modeCfg.shortLabel}
                                        </span>
                                        {plan.productions?.code && (
                                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300 border border-orange-200/70 dark:border-orange-900/50 font-mono font-semibold">
                                                <Link2 size={10} /> {plan.productions.code}
                                            </span>
                                        )}
                                        {showSystemBadge && (
                                            <span className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 font-medium">
                                                {systemNameMap[plan.system_code] || plan.system_code}
                                            </span>
                                        )}
                                    </div>
                                </td>

                                {/* Cột 2: Nguyên liệu đầu vào */}
                                <td className="px-3.5 py-2.5 align-top min-w-[230px]">
                                    {inputs.length === 0 ? (
                                        <span className="text-[11px] text-stone-400 italic">Chưa khai NL</span>
                                    ) : (
                                        <div className="space-y-1.5">
                                            {inputs.slice(0, 2).map(inp => {
                                                const req = Number(inp.required_quantity) || 0
                                                const alloc = Number(inp.allocated_quantity) || 0
                                                const netIssued = Math.max(
                                                    0,
                                                    (Number(inp.issued_quantity) || 0) - (Number(inp.returned_quantity) || 0)
                                                )
                                                const pct =
                                                    !inp.is_open_quantity && req > 0
                                                        ? Math.min(100, Math.round((netIssued / req) * 100))
                                                        : alloc > 0
                                                          ? Math.min(100, Math.round((netIssued / alloc) * 100))
                                                          : 0
                                                const alias = inp.products?.aliases
                                                    ? String(inp.products.aliases).split(/[,;\n]/)[0]?.trim()
                                                    : null

                                                return (
                                                    <div key={inp.id} className="space-y-0.5">
                                                        <div className="flex items-center justify-between gap-2 text-[11px]">
                                                            <span className="font-semibold text-stone-700 dark:text-zinc-200 truncate max-w-[130px]">
                                                                {alias || inp.products?.name || 'NL'}
                                                            </span>
                                                            <span className="font-mono text-[11px] text-stone-600 dark:text-zinc-300 shrink-0">
                                                                {inp.is_open_quantity ? (
                                                                    <>
                                                                        <span className="text-indigo-600 font-semibold">{alloc.toLocaleString('vi-VN')}</span>
                                                                        {' → '}
                                                                        <strong className="text-blue-600 dark:text-blue-400">{netIssued.toLocaleString('vi-VN')}</strong> {inp.unit}
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <strong className="text-blue-600 dark:text-blue-400">{netIssued.toLocaleString('vi-VN')}</strong>
                                                                        /{req.toLocaleString('vi-VN')} {inp.unit}
                                                                    </>
                                                                )}
                                                            </span>
                                                        </div>
                                                        <div className="h-1 w-full bg-stone-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                                                            <div
                                                                className="h-full bg-blue-500 rounded-full"
                                                                style={{ width: `${pct}%` }}
                                                            />
                                                        </div>
                                                    </div>
                                                )
                                            })}
                                            {inputs.length > 2 && (
                                                <div className="text-[10px] text-stone-400 font-medium">
                                                    +{inputs.length - 2} nguyên liệu khác • Ròng {summary.netInputKg.toLocaleString('vi-VN')} kg
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </td>

                                {/* Cột 3: Thành phẩm đầu ra */}
                                <td className="px-3.5 py-2.5 align-top min-w-[200px]">
                                    {primaryOutputs.length === 0 ? (
                                        <span className="text-[11px] text-stone-400 italic">
                                            {summary.primaryOutputKg > 0
                                                ? `${summary.primaryOutputKg.toLocaleString('vi-VN')} kg`
                                                : 'Chưa có sản lượng'}
                                        </span>
                                    ) : (
                                        <div className="space-y-1.5">
                                            {primaryOutputs.slice(0, 2).map(out => {
                                                const target = Number(out.target_quantity) || 0
                                                const prod = Number(out.produced_quantity) || 0
                                                const pct = target > 0 ? Math.min(100, Math.round((prod / target) * 100)) : 0
                                                const reached = target > 0 && prod >= target - 0.0001

                                                return (
                                                    <div key={out.id} className="space-y-0.5">
                                                        <div className="flex items-center justify-between gap-2 text-[11px]">
                                                            <span className="font-semibold text-stone-700 dark:text-zinc-200 truncate max-w-[120px]">
                                                                {out.item_name}
                                                            </span>
                                                            <span className="font-mono text-[11px] shrink-0">
                                                                <strong className={reached ? 'text-emerald-600' : 'text-stone-800 dark:text-zinc-100'}>
                                                                    {prod.toLocaleString('vi-VN')}
                                                                </strong>
                                                                {target > 0 ? `/${target.toLocaleString('vi-VN')}` : ''} {out.unit}
                                                            </span>
                                                        </div>
                                                        {target > 0 && (
                                                            <div className="h-1 w-full bg-emerald-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                                                                <div
                                                                    className="h-full bg-emerald-500 rounded-full"
                                                                    style={{ width: `${pct}%` }}
                                                                />
                                                            </div>
                                                        )}
                                                    </div>
                                                )
                                            })}
                                            {summary.byproductOutputKg > 0 && (
                                                <div className="text-[10px] text-purple-600 dark:text-purple-400 font-medium">
                                                    + Phụ phẩm: {summary.byproductOutputKg.toLocaleString('vi-VN')} kg
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </td>

                                {/* Cột 4: Hao hụt & Thời gian */}
                                <td className="px-3.5 py-2.5 align-top whitespace-nowrap">
                                    <div className="space-y-1">
                                        <div
                                            className={`inline-flex items-center gap-1 text-xs font-bold ${
                                                summary.isOverAllowedLoss
                                                    ? 'text-rose-600 dark:text-rose-400'
                                                    : 'text-stone-700 dark:text-zinc-200'
                                            }`}
                                        >
                                            {summary.isOverAllowedLoss && <AlertTriangle size={12} className="text-rose-500" />}
                                            <span>
                                                {summary.totalLossKg.toLocaleString('vi-VN')} kg ({summary.lossPercent}%)
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2 text-[10px] text-stone-400">
                                            <span>ĐM: {plan.allowed_loss_percent}%</span>
                                            {summary.activeDurationMinutes > 0 && (
                                                <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-semibold">
                                                    <Clock size={10} /> {formatDurationMinutes(summary.activeDurationMinutes)}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </td>

                                {/* Cột 5: Thao tác nhanh cho Thủ kho */}
                                <td className="px-3.5 py-2.5 align-top">
                                    <div
                                        className="flex items-center justify-end gap-1"
                                        onClick={e => e.stopPropagation()}
                                    >
                                        {plan.status === 'DRAFT' && (
                                            <button
                                                onClick={() => onQuickStatusChange(plan, 'APPROVED')}
                                                className="px-2 py-1 rounded-md bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                                title="Duyệt kế hoạch"
                                            >
                                                <CheckCircle2 size={12} /> Duyệt
                                            </button>
                                        )}
                                        {['APPROVED', 'STAGING', 'PAUSED'].includes(plan.status) && (
                                            <button
                                                onClick={() => onQuickStatusChange(plan, 'IN_PROGRESS')}
                                                className="px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                                title="Bắt đầu chạy"
                                            >
                                                <Play size={12} /> Chạy
                                            </button>
                                        )}
                                        {!isClosed && (
                                            <button
                                                onClick={() => onOpenStaging(plan)}
                                                className="px-2 py-1 rounded-md bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                                title="Soạn & Giữ Pallet/LOT theo FIFO"
                                            >
                                                <Boxes size={12} /> Soạn ({activeAllocsCount})
                                            </button>
                                        )}
                                        <button
                                            onClick={() => onSelectPlan(plan)}
                                            className="px-2 py-1 rounded-md bg-stone-900 hover:bg-black dark:bg-orange-600 dark:hover:bg-orange-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                            title="Theo dõi tiến độ & Chốt hao hụt"
                                        >
                                            <Scale size={12} /> {plan.status === 'COMPLETED' ? 'Xem' : 'Chốt'}
                                        </button>
                                        {!isClosed && (
                                            <>
                                                <button
                                                    onClick={() => onEditPlan(plan)}
                                                    className="p-1.5 rounded-md text-stone-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/30 transition cursor-pointer"
                                                    title="Chỉnh sửa"
                                                >
                                                    <Edit2 size={13} />
                                                </button>
                                                <button
                                                    onClick={() => onDeletePlan(plan)}
                                                    className="p-1.5 rounded-md text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
                                                    title="Xóa"
                                                >
                                                    <Trash2 size={13} />
                                                </button>
                                            </>
                                        )}
                                        <ChevronRight size={14} className="text-stone-300 group-hover:text-stone-500 ml-0.5" />
                                    </div>
                                </td>
                            </tr>
                        )
                    })}
                </tbody>
            </table>
        </div>
    )
}
