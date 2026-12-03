'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
    X,
    RefreshCw,
    Link2,
    ExternalLink,
    ArrowUpRight,
    ArrowDownLeft,
    Package,
    History,
    Pencil,
    Plus,
    Zap,
    Calendar,
    Clock,
    CheckCircle2,
    RotateCcw,
    FileText,
    Tag,
    Image as ImageIcon,
    ChevronLeft,
    ChevronRight,
    ZoomIn,
} from 'lucide-react'
import {
    PlanSoLieuReport,
    SimplePlanStatus,
    SimpleProductOption,
    SimpleProductionPlan,
    fetchSoLieuDataForSimplePlan,
} from '@/lib/simpleProductionPlanService'

interface SimplePlanDetailDrawerProps {
    plan: SimpleProductionPlan | null
    systemCode: string
    products: SimpleProductOption[]
    unitsMap: Record<string, string>
    onClose: () => void
    onEditPlan: (plan: SimpleProductionPlan) => void
    onOpenLinkShifts: (plan: SimpleProductionPlan) => void
    onOpenLinkExportTasks?: (plan: SimpleProductionPlan) => void
    onToggleStatus?: (plan: SimpleProductionPlan, nextStatus: SimplePlanStatus) => Promise<void>
}

const MODE_LABEL: Record<string, string> = {
    INPUT: 'Đầu vào',
    OUTPUT: 'Đầu ra',
    HYBRID: 'Hỗn hợp',
}

function formatDateTimeShort(iso?: string | null): string {
    if (!iso) return ''
    const d = new Date(iso)
    if (isNaN(d.getTime())) return ''
    const dd = String(d.getDate()).padStart(2, '0')
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const hh = String(d.getHours()).padStart(2, '0')
    const mi = String(d.getMinutes()).padStart(2, '0')
    return `${dd}/${mm} ${hh}:${mi}`
}

function formatKgToBoxText(kg: number, boxUnitName?: string | null, boxWeightKg?: number | null): string | null {
    if (!boxUnitName || !boxWeightKg || boxWeightKg <= 0 || kg <= 0) return null
    const exactBoxes = kg / boxWeightKg
    const fullBoxes = Math.floor(exactBoxes + 1e-6)
    const remKg = Number((kg - fullBoxes * boxWeightKg).toFixed(2))
    if (remKg <= 0.01) {
        return `${fullBoxes.toLocaleString('vi-VN')} ${boxUnitName}`
    }
    if (fullBoxes === 0) {
        return `${Number(exactBoxes.toFixed(2)).toLocaleString('vi-VN')} ${boxUnitName}`
    }
    return `${fullBoxes.toLocaleString('vi-VN')} ${boxUnitName} + ${remKg.toLocaleString('vi-VN')} kg`
}

function formatUnitsRecord(units: Record<string, number>): string {
    const entries = Object.entries(units).filter(([, v]) => v > 0)
    if (entries.length === 0) return '—'
    return entries
        .map(([u, q]) => `${q.toLocaleString('vi-VN')} ${u}`)
        .join(' + ')
}

function formatDurationVi(minutes: number): string {
    if (!Number.isFinite(minutes) || minutes <= 0) return '0p'
    const h = Math.floor(minutes / 60)
    const m = minutes % 60
    if (h === 0) return `${m}p`
    if (m === 0) return `${h}g`
    return `${h}g ${m}p`
}

function formatTimeOnlyShort(iso?: string | null): string {
    if (!iso) return ''
    const d = new Date(iso)
    if (isNaN(d.getTime())) return ''
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function SimplePlanDetailDrawer({
    plan,
    systemCode,
    products,
    unitsMap,
    onClose,
    onEditPlan,
    onOpenLinkShifts,
    onOpenLinkExportTasks,
    onToggleStatus,
}: SimplePlanDetailDrawerProps) {
    const [report, setReport] = useState<PlanSoLieuReport | null>(null)
    const [loading, setLoading] = useState(false)
    const [togglingStatus, setTogglingStatus] = useState(false)
    const [activeTab, setActiveTab] = useState<'summary' | 'days' | 'journal'>('summary')
    const [dirFilter, setDirFilter] = useState<'ALL' | 'OUT_TO_PROD' | 'IN_TO_WAREHOUSE'>('ALL')
    const [shiftFilter, setShiftFilter] = useState<string>('ALL')
    const [lightboxIdx, setLightboxIdx] = useState<number | null>(null)

    const loadReport = useCallback(async () => {
        if (!plan || !systemCode) return
        setLoading(true)
        try {
            const data = await fetchSoLieuDataForSimplePlan({
                plan,
                systemCode,
                products,
                unitsMap,
            })
            setReport(data)
        } catch (err) {
            console.error('Lỗi tải dữ liệu Số liệu của KHSX:', err)
        } finally {
            setLoading(false)
        }
    }, [plan, systemCode, products, unitsMap])

    useEffect(() => {
        if (!plan) return
        setActiveTab('summary')
        setDirFilter('ALL')
        setShiftFilter('ALL')
        setLightboxIdx(null)
        loadReport()
    }, [plan?.id, plan?.linked_shifts?.length, plan?.linked_export_tasks?.length, loadReport])

    const filteredEntries = useMemo(() => {
        if (!report) return []
        return report.entries.filter(e => {
            if (dirFilter !== 'ALL' && e.direction !== dirFilter) return false
            if (shiftFilter !== 'ALL' && e.shift_id !== shiftFilter) return false
            return true
        })
    }, [report, dirFilter, shiftFilter])

    if (!plan) return null

    const linkedShifts = plan.linked_shifts || []
    const linkedExportTasks = plan.linked_export_tasks || []
    const hasAnyLink = linkedShifts.length > 0 || linkedExportTasks.length > 0
    const isCompleted = plan.status === 'COMPLETED'
    const totalOutKg = report?.totalOutKg ?? 0
    const totalInKg = report?.totalInKg ?? 0
    const totalPrepReadyKg = report?.totalPrepReadyKg ?? 0
    const totalPrepOrderedKg = report?.totalPrepOrderedKg ?? 0
    const totalPrepReadyCount = report?.totalPrepReadyCount ?? 0
    const totalPrepOrderedCount = report?.totalPrepOrderedCount ?? 0
    const diffKg = Number((totalOutKg - totalInKg).toFixed(2))
    const recoveryPct = totalOutKg > 0 ? Number(((totalInKg / totalOutKg) * 100).toFixed(1)) : null
    const totalDurationMin = report?.totalDurationMinutes ?? 0
    const totalDays = report?.dailyBreakdown.length ?? 0

    const handleToggleStatus = async () => {
        if (!onToggleStatus || togglingStatus) return
        setTogglingStatus(true)
        try {
            await onToggleStatus(plan, isCompleted ? 'ACTIVE' : 'COMPLETED')
        } finally {
            setTogglingStatus(false)
        }
    }

    return (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]">
            <div className="fixed inset-0" onClick={onClose} />
            <div className="relative z-10 w-full max-w-2xl h-full bg-white dark:bg-zinc-950 border-l border-stone-200 dark:border-zinc-800 shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
                {/* Header */}
                <div className="px-4 py-3 border-b border-stone-200 dark:border-zinc-800 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold text-stone-500">
                                {plan.code}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800 text-[10px] font-semibold text-orange-700 dark:text-orange-300">
                                {MODE_LABEL[plan.mode] || plan.mode}
                            </span>
                            {plan.production_lot_code && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 font-mono text-[10px] font-semibold text-purple-700 dark:text-purple-300">
                                    <Tag className="w-2.5 h-2.5" />
                                    Lô SX: {plan.production_lot_code}
                                </span>
                            )}
                            <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                    isCompleted
                                        ? 'bg-stone-100 text-stone-600 border-stone-200 dark:bg-zinc-800 dark:text-stone-300 dark:border-zinc-700'
                                        : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                                }`}
                            >
                                {isCompleted ? 'Đã hoàn thành' : 'Đang chạy'}
                            </span>
                        </div>
                        <h2 className="text-base font-bold text-stone-900 dark:text-stone-100 leading-snug">
                            {plan.name}
                        </h2>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        {onToggleStatus && (
                            <button
                                type="button"
                                onClick={handleToggleStatus}
                                disabled={togglingStatus}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition disabled:opacity-50 ${
                                    isCompleted
                                        ? 'border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800'
                                        : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                                }`}
                                title={
                                    isCompleted
                                        ? 'Mở lại kế hoạch để tiếp tục gắn ca Số liệu'
                                        : 'Đánh dấu hoàn thành kế hoạch (ẩn khỏi danh sách chọn khi mở ca mới)'
                                }
                            >
                                {isCompleted ? (
                                    <>
                                        <RotateCcw className="w-3 h-3" />
                                        Mở lại
                                    </>
                                ) : (
                                    <>
                                        <CheckCircle2 className="w-3 h-3" />
                                        Hoàn thành
                                    </>
                                )}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={loadReport}
                            disabled={loading}
                            className="p-1.5 rounded-lg border border-stone-200 dark:border-zinc-800 text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 transition"
                            title="Làm mới dữ liệu từ trang Số liệu"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                            type="button"
                            onClick={() => onEditPlan(plan)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-zinc-800 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition"
                        >
                            <Pencil className="w-3 h-3" />
                            Sửa
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 dark:hover:bg-zinc-800"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {/* Ảnh phiếu kế hoạch sản xuất */}
                    {plan.plan_images && plan.plan_images.length > 0 && (
                        <div className="rounded-xl border border-sky-200/80 dark:border-sky-900/60 bg-sky-50/40 dark:bg-sky-950/20 p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-sky-700 dark:text-sky-300 inline-flex items-center gap-1.5">
                                    <ImageIcon className="w-3.5 h-3.5" />
                                    Ảnh phiếu kế hoạch sản xuất ({plan.plan_images.length})
                                </span>
                                <button
                                    type="button"
                                    onClick={() => onEditPlan(plan)}
                                    className="text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline"
                                >
                                    Thêm / sửa ảnh
                                </button>
                            </div>
                            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                                {plan.plan_images.map((url, idx) => (
                                    <button
                                        key={`${url}_${idx}`}
                                        type="button"
                                        onClick={() => setLightboxIdx(idx)}
                                        className="relative group aspect-square rounded-lg overflow-hidden border border-sky-200 dark:border-sky-800 bg-white dark:bg-zinc-900"
                                        title={`Xem ảnh phiếu ${idx + 1}`}
                                    >
                                        <img
                                            src={url}
                                            alt={`Phiếu KHSX ${idx + 1}`}
                                            className="w-full h-full object-cover transition-transform group-hover:scale-105"
                                        />
                                        <span className="absolute inset-0 bg-black/0 group-hover:bg-black/25 flex items-center justify-center transition-colors">
                                            <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Công việc Số liệu liên kết */}
                    <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-stone-50/60 dark:bg-zinc-900/50 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5">
                                <Link2 className="w-3.5 h-3.5" />
                                Công việc Số liệu liên kết ({linkedShifts.length})
                            </span>
                            <button
                                type="button"
                                onClick={() => onOpenLinkShifts(plan)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-zinc-800 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 transition"
                            >
                                <Plus className="w-3 h-3" />
                                Chọn CV Số liệu
                            </button>
                        </div>

                        {linkedShifts.length === 0 ? (
                            <p className="text-xs text-stone-500">
                                Kế hoạch này chưa liên kết với công việc số liệu nào. Bấm{' '}
                                <strong>&ldquo;Chọn CV Số liệu&rdquo;</strong> để liên kết và xem dữ liệu ra/vào tự động.
                            </p>
                        ) : (
                            <div className="flex flex-wrap gap-1.5">
                                {linkedShifts.map(sh => (
                                    <Link
                                        key={sh.id}
                                        href={`/so-lieu?shift=${sh.id}`}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-900/70 bg-white dark:bg-zinc-900 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:border-indigo-400 transition"
                                    >
                                        <span
                                            className={`w-1.5 h-1.5 rounded-full ${
                                                sh.status === 'open' ? 'bg-emerald-500' : 'bg-stone-400'
                                            }`}
                                        />
                                        <span>{sh.job_name}</span>
                                        <ExternalLink className="w-3 h-3 opacity-60" />
                                    </Link>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Lệnh Xuất Kho liên kết */}
                    <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-stone-50/60 dark:bg-zinc-900/50 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-blue-700 dark:text-blue-300 inline-flex items-center gap-1.5">
                                <FileText className="w-3.5 h-3.5" />
                                Lệnh Xuất Kho liên kết ({(plan.linked_export_tasks || []).length})
                            </span>
                            {onOpenLinkExportTasks && (
                                <button
                                    type="button"
                                    onClick={() => onOpenLinkExportTasks(plan)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-zinc-800 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 hover:bg-blue-50 transition"
                                >
                                    <Plus className="w-3 h-3" />
                                    Chọn Lệnh xuất
                                </button>
                            )}
                        </div>

                        {(plan.linked_export_tasks || []).length === 0 ? (
                            <p className="text-xs text-stone-500">
                                Chưa liên kết Lệnh Xuất Kho nào.
                            </p>
                        ) : (
                            <div className="flex flex-wrap gap-1.5">
                                {(plan.linked_export_tasks || []).map(t => (
                                    <Link
                                        key={t.id}
                                        href={`/work/export-order/${t.id}`}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-zinc-900 text-xs font-medium text-blue-700 dark:text-blue-300 hover:border-blue-400 transition"
                                    >
                                        <span
                                            className={`w-1.5 h-1.5 rounded-full ${
                                                t.status === 'Completed' || t.status === 'Cancelled'
                                                    ? 'bg-stone-400'
                                                    : 'bg-blue-500'
                                            }`}
                                        />
                                        <span>{t.code}</span>
                                        <ExternalLink className="w-3 h-3 opacity-60" />
                                    </Link>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* KPI tổng hợp Chuẩn bị (Lệnh xuất) + Giao nhận (Số liệu) */}
                    {hasAnyLink && (
                        <>
                            <div className={`grid grid-cols-2 ${linkedExportTasks.length > 0 ? 'sm:grid-cols-5' : 'sm:grid-cols-4'} gap-2`}>
                                {linkedExportTasks.length > 0 && (
                                    <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/20 p-2.5">
                                        <div className="text-[10px] font-semibold text-blue-700 dark:text-blue-400 flex items-center gap-1">
                                            <FileText className="w-3 h-3" />
                                            Chuẩn bị (Khu riêng)
                                        </div>
                                        <div className="text-sm font-black text-blue-900 dark:text-blue-200 mt-1">
                                            {totalPrepReadyKg.toLocaleString('vi-VN')} <span className="text-[11px] font-semibold">kg</span>
                                        </div>
                                        <div className="text-[10px] text-blue-700/80 dark:text-blue-400/80 mt-0.5">
                                            {totalPrepReadyCount}/{totalPrepOrderedCount} vị trí
                                            {totalPrepOrderedKg > totalPrepReadyKg && (
                                                <> • Lệnh: {totalPrepOrderedKg.toLocaleString('vi-VN')} kg</>
                                            )}
                                        </div>
                                    </div>
                                )}

                                <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 p-2.5">
                                    <div className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1">
                                        <ArrowUpRight className="w-3 h-3" />
                                        Xuất ra SX
                                    </div>
                                    <div className="text-sm font-black text-amber-900 dark:text-amber-200 mt-1">
                                        {totalOutKg.toLocaleString('vi-VN')} <span className="text-[11px] font-semibold">kg</span>
                                    </div>
                                    <div className="text-[10px] text-amber-700/80 dark:text-amber-400/80 mt-0.5">
                                        {report?.totalOutCount ?? 0} đợt xuất
                                    </div>
                                </div>

                                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20 p-2.5">
                                    <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                                        <ArrowDownLeft className="w-3 h-3" />
                                        Nhập về Kho
                                    </div>
                                    <div className="text-sm font-black text-emerald-900 dark:text-emerald-200 mt-1">
                                        {totalInKg.toLocaleString('vi-VN')} <span className="text-[11px] font-semibold">kg</span>
                                    </div>
                                    <div className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
                                        {report?.totalInCount ?? 0} đợt nhập
                                    </div>
                                </div>

                                <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-stone-50/80 dark:bg-zinc-900 p-2.5">
                                    <div className="text-[10px] font-semibold text-stone-600 dark:text-stone-400">
                                        Chênh lệch
                                    </div>
                                    <div className="text-sm font-black text-stone-900 dark:text-stone-100 mt-1">
                                        {diffKg.toLocaleString('vi-VN')} <span className="text-[11px] font-semibold">kg</span>
                                    </div>
                                    <div className="text-[10px] text-stone-500 mt-0.5">
                                        {recoveryPct !== null ? `Thu hồi: ${recoveryPct}%` : 'Chưa có xuất'}
                                    </div>
                                </div>

                                <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/20 p-2.5">
                                    <div className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-400 flex items-center gap-1">
                                        <Clock className="w-3 h-3" />
                                        Thời gian chạy
                                    </div>
                                    <div className="text-sm font-black text-indigo-900 dark:text-indigo-200 mt-1">
                                        {formatDurationVi(totalDurationMin)}
                                    </div>
                                    <div className="text-[10px] text-indigo-700/80 dark:text-indigo-400/80 mt-0.5">
                                        {totalDays} ngày • {linkedShifts.length} ca
                                    </div>
                                </div>
                            </div>

                            {/* Tabs chuyển đổi */}
                            <div className="flex items-center justify-between gap-2 border-b border-stone-200 dark:border-zinc-800 pb-2">
                                <div className="inline-flex rounded-lg border border-stone-200 dark:border-zinc-800 bg-stone-50 dark:bg-zinc-900 p-0.5 flex-wrap">
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab('summary')}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                                            activeTab === 'summary'
                                                ? 'bg-white dark:bg-zinc-800 text-orange-600 dark:text-orange-400 shadow-2xs'
                                                : 'text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
                                        }`}
                                    >
                                        <Package className="w-3.5 h-3.5" />
                                        Tổng hợp SP ({report?.productSummaries.length ?? 0})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab('days')}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                                            activeTab === 'days'
                                                ? 'bg-white dark:bg-zinc-800 text-orange-600 dark:text-orange-400 shadow-2xs'
                                                : 'text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
                                        }`}
                                    >
                                        <Calendar className="w-3.5 h-3.5" />
                                        Theo ngày / ca ({totalDays})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab('journal')}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                                            activeTab === 'journal'
                                                ? 'bg-white dark:bg-zinc-800 text-orange-600 dark:text-orange-400 shadow-2xs'
                                                : 'text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
                                        }`}
                                    >
                                        <History className="w-3.5 h-3.5" />
                                        Nhật ký ({report?.entries.length ?? 0})
                                    </button>
                                </div>
                            </div>

                            {loading ? (
                                <div className="py-12 text-center text-xs text-stone-400">
                                    Đang tổng hợp dữ liệu từ trang Số liệu...
                                </div>
                            ) : activeTab === 'summary' ? (
                                /* TAB 1: TỔNG HỢP THEO SẢN PHẨM */
                                <div className="space-y-2">
                                    {!report || report.productSummaries.length === 0 ? (
                                        <div className="py-10 text-center text-xs text-stone-400">
                                            Chưa có dữ liệu sản phẩm nào phát sinh.
                                        </div>
                                    ) : (
                                        report.productSummaries.map(row => {
                                            const actualTargetKg =
                                                row.planned_role === 'OUTPUT' ? row.in_kg : row.out_kg
                                            const hasTarget = row.planned_weight_kg > 0 && !row.is_open_quantity
                                            const progressPct = hasTarget
                                                ? Math.min(100, Math.round((actualTargetKg / row.planned_weight_kg) * 100))
                                                : null
                                            const remainingKg = hasTarget
                                                ? Number((row.planned_weight_kg - actualTargetKg).toFixed(2))
                                                : null
                                            const plannedBoxText =
                                                hasTarget && row.planned_unit?.toLowerCase() === 'kg'
                                                    ? formatKgToBoxText(row.planned_weight_kg, row.box_unit_name, row.box_weight_kg)
                                                    : null
                                            const remainingBoxText =
                                                remainingKg !== null && remainingKg > 0
                                                    ? formatKgToBoxText(remainingKg, row.box_unit_name, row.box_weight_kg)
                                                    : remainingKg !== null && remainingKg < 0
                                                      ? formatKgToBoxText(Math.abs(remainingKg), row.box_unit_name, row.box_weight_kg)
                                                      : null

                                            return (
                                                <div
                                                    key={row.key}
                                                    className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 space-y-2"
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="min-w-0 space-y-0.5">
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <span className="text-xs font-bold text-stone-900 dark:text-stone-100">
                                                                    {row.product_name}
                                                                </span>
                                                                {row.product_alias && (
                                                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-amber-50 dark:bg-amber-900/30 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                                                        <Zap className="w-2.5 h-2.5" />
                                                                        {row.product_alias}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="text-[11px] text-stone-500">
                                                                {row.planned_role === 'INPUT' ? (
                                                                    <span>
                                                                        KH Đầu vào:{' '}
                                                                        <strong className="text-amber-700 dark:text-amber-400">
                                                                            {row.is_open_quantity
                                                                                ? 'Xuất mở'
                                                                                : `${row.planned_quantity.toLocaleString('vi-VN')} ${row.planned_unit || 'Kg'}${
                                                                                      row.planned_unit?.toLowerCase() !== 'kg' && row.planned_weight_kg > 0
                                                                                          ? ` (${row.planned_weight_kg.toLocaleString('vi-VN')} kg)`
                                                                                          : plannedBoxText
                                                                                            ? ` (≈ ${plannedBoxText})`
                                                                                            : ''
                                                                                  }`}
                                                                        </strong>
                                                                    </span>
                                                                ) : row.planned_role === 'OUTPUT' ? (
                                                                    <span>
                                                                        KH Đầu ra:{' '}
                                                                        <strong className="text-emerald-700 dark:text-emerald-400">
                                                                            {row.is_open_quantity
                                                                                ? 'Mở'
                                                                                : `${row.planned_quantity.toLocaleString('vi-VN')} ${row.planned_unit || 'Kg'}${
                                                                                      row.planned_unit?.toLowerCase() !== 'kg' && row.planned_weight_kg > 0
                                                                                          ? ` (${row.planned_weight_kg.toLocaleString('vi-VN')} kg)`
                                                                                          : plannedBoxText
                                                                                            ? ` (≈ ${plannedBoxText})`
                                                                                            : ''
                                                                                  }`}
                                                                        </strong>
                                                                    </span>
                                                                ) : (
                                                                    <span className="px-1.5 py-0.2 rounded bg-stone-100 dark:bg-zinc-800 text-[10px] font-medium text-stone-500">
                                                                        Phát sinh từ Số liệu
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {progressPct !== null && (
                                                            <span className="shrink-0 text-xs font-bold text-orange-600 dark:text-orange-400">
                                                                {progressPct}%
                                                            </span>
                                                        )}
                                                    </div>

                                                    {/* Bước 1: Tiến độ chuẩn bị hàng từ Lệnh Xuất Kho (ra khu riêng chờ SX lấy) */}
                                                    {(linkedExportTasks.length > 0 || row.prep_ordered_count > 0) && row.planned_role !== 'OUTPUT' && (
                                                        (() => {
                                                            const prepPct = hasTarget
                                                                ? Math.min(100, Math.round((row.prep_ready_kg / row.planned_weight_kg) * 100))
                                                                : null
                                                            const prepRemainKg = hasTarget
                                                                ? Number((row.planned_weight_kg - row.prep_ready_kg).toFixed(2))
                                                                : null
                                                            const prepRemainBox =
                                                                prepRemainKg !== null && prepRemainKg > 0
                                                                    ? formatKgToBoxText(prepRemainKg, row.box_unit_name, row.box_weight_kg)
                                                                    : null
                                                            const prepEnough = prepRemainKg !== null && prepRemainKg <= 0

                                                            return (
                                                                <div className="rounded-lg border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 p-2.5 space-y-1.5">
                                                                    <div className="flex items-center justify-between gap-2 text-[11px]">
                                                                        <span className="font-bold text-blue-800 dark:text-blue-300 inline-flex items-center gap-1">
                                                                            <FileText className="w-3 h-3" />
                                                                            Chuẩn bị ra khu riêng (Lệnh xuất)
                                                                        </span>
                                                                        {prepPct !== null && (
                                                                            <span
                                                                                className={`font-bold ${
                                                                                    prepEnough
                                                                                        ? 'text-emerald-600 dark:text-emerald-400'
                                                                                        : 'text-blue-700 dark:text-blue-300'
                                                                                }`}
                                                                            >
                                                                                {prepEnough ? 'Đủ hàng (100%)' : `${prepPct}%`}
                                                                            </span>
                                                                        )}
                                                                    </div>

                                                                    {prepPct !== null && (
                                                                        <div className="w-full h-1.5 rounded-full bg-blue-100 dark:bg-blue-950 overflow-hidden">
                                                                            <div
                                                                                className={`h-full rounded-full transition-all ${
                                                                                    prepEnough ? 'bg-emerald-500' : 'bg-blue-600'
                                                                                }`}
                                                                                style={{ width: `${prepPct}%` }}
                                                                            />
                                                                        </div>
                                                                    )}

                                                                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
                                                                        <span className="text-stone-700 dark:text-stone-200">
                                                                            Đã xuất ra khu:{' '}
                                                                            <strong>
                                                                                {row.prep_ready_count > 0
                                                                                    ? `${formatUnitsRecord(row.prep_ready_units)} (≈ ${row.prep_ready_kg.toLocaleString('vi-VN')} kg)`
                                                                                    : '0 kg'}
                                                                            </strong>{' '}
                                                                            <span className="text-stone-400">
                                                                                ({row.prep_ready_count}/{row.prep_ordered_count} vị trí)
                                                                            </span>
                                                                        </span>
                                                                        {prepRemainKg !== null && prepRemainKg > 0 && (
                                                                            <span className="font-bold text-blue-700 dark:text-blue-300">
                                                                                Thiếu soạn: {prepRemainKg.toLocaleString('vi-VN')} kg
                                                                                {prepRemainBox ? ` (≈ ${prepRemainBox})` : ''}
                                                                            </span>
                                                                        )}
                                                                        {prepRemainKg !== null && prepRemainKg <= 0 && (
                                                                            <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                                                                ✓ Đã chuẩn bị đủ cho kế hoạch
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            )
                                                        })()
                                                    )}

                                                    {/* Bước 2: Tiến độ giao nhận thực tế trên Trang Số liệu */}
                                                    {progressPct !== null && (
                                                        <div className="space-y-1.5">
                                                            <div className="w-full h-1.5 rounded-full bg-stone-100 dark:bg-zinc-800 overflow-hidden">
                                                                <div
                                                                    className={`h-full rounded-full transition-all ${
                                                                        row.planned_role === 'OUTPUT'
                                                                            ? 'bg-emerald-500'
                                                                            : 'bg-amber-500'
                                                                    }`}
                                                                    style={{ width: `${progressPct}%` }}
                                                                />
                                                            </div>

                                                            {remainingKg !== null && (
                                                                <div
                                                                    className={`flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] border ${
                                                                        remainingKg > 0
                                                                            ? 'bg-orange-50/70 dark:bg-orange-950/20 border-orange-200/80 dark:border-orange-900/50 text-orange-800 dark:text-orange-300'
                                                                            : remainingKg === 0
                                                                              ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300'
                                                                              : 'bg-sky-50/70 dark:bg-sky-950/20 border-sky-200/80 dark:border-sky-900/50 text-sky-700 dark:text-sky-300'
                                                                    }`}
                                                                >
                                                                    <span className="font-semibold">
                                                                        {remainingKg > 0
                                                                            ? row.planned_role === 'OUTPUT'
                                                                                ? 'Còn thiếu mục tiêu:'
                                                                                : 'Còn lại cần xuất:'
                                                                            : remainingKg === 0
                                                                              ? 'Đã hoàn thành đủ kế hoạch'
                                                                              : 'Đã vượt kế hoạch:'}
                                                                    </span>
                                                                    {remainingKg !== 0 && (
                                                                        <span className="font-bold">
                                                                            {Math.abs(remainingKg).toLocaleString('vi-VN')} kg
                                                                            {remainingBoxText && (
                                                                                <span className="ml-1.5 font-semibold opacity-90">
                                                                                    (≈ {remainingBoxText})
                                                                                </span>
                                                                            )}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}

                                                    <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                                                        <div className="rounded-lg bg-amber-50/60 dark:bg-amber-950/20 px-2.5 py-1.5">
                                                            <div className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                                                                Xuất SX ({row.out_count} đợt)
                                                            </div>
                                                            <div className="font-bold text-stone-900 dark:text-stone-100">
                                                                {formatUnitsRecord(row.out_units)}
                                                            </div>
                                                            {row.out_kg > 0 && (
                                                                <div className="text-[10px] text-stone-500">
                                                                    ≈ {row.out_kg.toLocaleString('vi-VN')} kg
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div className="rounded-lg bg-emerald-50/60 dark:bg-emerald-950/20 px-2.5 py-1.5">
                                                            <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
                                                                Nhập Kho ({row.in_count} đợt)
                                                            </div>
                                                            <div className="font-bold text-stone-900 dark:text-stone-100">
                                                                {formatUnitsRecord(row.in_units)}
                                                            </div>
                                                            {row.in_kg > 0 && (
                                                                <div className="text-[10px] text-stone-500">
                                                                    ≈ {row.in_kg.toLocaleString('vi-VN')} kg
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            )
                                        })
                                    )}
                                </div>
                            ) : activeTab === 'days' ? (
                                /* TAB 2: THEO NGÀY / CA (XUYÊN SUỐT NHIỀU NGÀY) */
                                <div className="space-y-2.5">
                                    {!report || report.dailyBreakdown.length === 0 ? (
                                        <div className="py-10 text-center text-xs text-stone-400">
                                            Chưa có ca công việc nào.
                                        </div>
                                    ) : (
                                        report.dailyBreakdown.map(day => (
                                            <div
                                                key={day.date_key}
                                                className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden"
                                            >
                                                <div className="px-3 py-2 bg-stone-50 dark:bg-zinc-800/60 border-b border-stone-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                                                    <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800 dark:text-stone-100">
                                                        <Calendar className="w-3.5 h-3.5 text-orange-600" />
                                                        <span>Ngày {day.date_label}</span>
                                                        <span className="text-[10px] font-medium text-stone-400">
                                                            ({day.shifts.length} ca • {formatDurationVi(day.duration_minutes)})
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-2 text-[11px] font-semibold">
                                                        <span className="text-amber-700 dark:text-amber-400">
                                                            Xuất: {day.out_kg.toLocaleString('vi-VN')} kg
                                                        </span>
                                                        <span className="text-stone-300">|</span>
                                                        <span className="text-emerald-700 dark:text-emerald-400">
                                                            Nhập: {day.in_kg.toLocaleString('vi-VN')} kg
                                                        </span>
                                                    </div>
                                                </div>

                                                <div className="divide-y divide-stone-100 dark:divide-zinc-800">
                                                    {day.shifts.map(sh => (
                                                        <div
                                                            key={sh.shift_id}
                                                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                                                        >
                                                            <div className="min-w-0 space-y-0.5">
                                                                <Link
                                                                    href={`/so-lieu?shift=${sh.shift_id}`}
                                                                    className="font-semibold text-indigo-700 dark:text-indigo-300 hover:underline inline-flex items-center gap-1"
                                                                >
                                                                    <span
                                                                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                                            sh.status === 'open'
                                                                                ? 'bg-emerald-500'
                                                                                : 'bg-stone-400'
                                                                        }`}
                                                                    />
                                                                    <span className="truncate">{sh.shift_name}</span>
                                                                    <ExternalLink className="w-2.5 h-2.5 opacity-60 shrink-0" />
                                                                </Link>
                                                                <div className="text-[10px] text-stone-400 flex items-center gap-1.5">
                                                                    <span>
                                                                        {formatTimeOnlyShort(sh.opened_at)} →{' '}
                                                                        {sh.closed_at
                                                                            ? formatTimeOnlyShort(sh.closed_at)
                                                                            : 'Đang chạy'}
                                                                    </span>
                                                                    <span>• {formatDurationVi(sh.duration_minutes)}</span>
                                                                    <span>• {sh.out_count + sh.in_count} đợt</span>
                                                                </div>
                                                            </div>
                                                            <div className="shrink-0 text-right text-[11px] space-y-0.5">
                                                                <div className="font-semibold text-amber-700 dark:text-amber-400">
                                                                    ↗ {sh.out_kg.toLocaleString('vi-VN')} kg
                                                                </div>
                                                                <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                                                                    ↙ {sh.in_kg.toLocaleString('vi-VN')} kg
                                                                </div>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            ) : (
                                /* TAB 3: NHẬT KÝ TỪNG ĐỢT RA / VÀO */
                                <div className="space-y-2.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <div className="inline-flex rounded-lg border border-stone-200 dark:border-zinc-800 p-0.5 text-[11px]">
                                            {(
                                                [
                                                    { id: 'ALL', label: 'Tất cả' },
                                                    { id: 'OUT_TO_PROD', label: 'Xuất SX' },
                                                    { id: 'IN_TO_WAREHOUSE', label: 'Nhập Kho' },
                                                ] as const
                                            ).map(f => (
                                                <button
                                                    key={f.id}
                                                    type="button"
                                                    onClick={() => setDirFilter(f.id)}
                                                    className={`px-2 py-0.5 rounded-md font-semibold transition ${
                                                        dirFilter === f.id
                                                            ? 'bg-orange-600 text-white'
                                                            : 'text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
                                                    }`}
                                                >
                                                    {f.label}
                                                </button>
                                            ))}
                                        </div>

                                        {linkedShifts.length > 1 && (
                                            <select
                                                value={shiftFilter}
                                                onChange={e => setShiftFilter(e.target.value)}
                                                className="px-2 py-1 text-[11px] rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-stone-700 dark:text-stone-200"
                                            >
                                                <option value="ALL">Tất cả CV Số liệu</option>
                                                {linkedShifts.map(sh => (
                                                    <option key={sh.id} value={sh.id}>
                                                        {sh.job_name}
                                                    </option>
                                                ))}
                                            </select>
                                        )}
                                    </div>

                                    {filteredEntries.length === 0 ? (
                                        <div className="py-10 text-center text-xs text-stone-400">
                                            Chưa có đợt ghi nhận ra/vào nào.
                                        </div>
                                    ) : (
                                        <div className="divide-y divide-stone-100 dark:divide-zinc-800 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                                            {filteredEntries.map(entry => {
                                                const isOut = entry.direction === 'OUT_TO_PROD'
                                                return (
                                                    <div
                                                        key={entry.id}
                                                        className="px-3 py-2.5 flex items-start justify-between gap-3"
                                                    >
                                                        <div className="min-w-0 space-y-0.5">
                                                            <div className="flex items-center gap-1.5">
                                                                <span
                                                                    className={`shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                                                        isOut
                                                                            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                                                                            : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                                                    }`}
                                                                >
                                                                    {isOut ? (
                                                                        <>
                                                                            <ArrowUpRight className="w-2.5 h-2.5" />
                                                                            Xuất SX
                                                                        </>
                                                                    ) : (
                                                                        <>
                                                                            <ArrowDownLeft className="w-2.5 h-2.5" />
                                                                            Nhập Kho
                                                                        </>
                                                                    )}
                                                                </span>
                                                                <span className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                                                                    {entry.item_name}
                                                                </span>
                                                            </div>
                                                            <div className="text-[10px] text-stone-400 flex flex-wrap items-center gap-1.5">
                                                                <span>{formatDateTimeShort(entry.sent_at)}</span>
                                                                <span>• {entry.shift_name}</span>
                                                                {entry.sent_by && <span>• {entry.sent_by}</span>}
                                                            </div>
                                                            {entry.clean_notes && (
                                                                <div className="text-[11px] text-stone-500 italic">
                                                                    {entry.clean_notes}
                                                                </div>
                                                            )}
                                                        </div>

                                                        <div className="shrink-0 text-right">
                                                            <div className="text-xs font-bold text-stone-900 dark:text-stone-100">
                                                                {entry.quantity.toLocaleString('vi-VN')} {entry.unit}
                                                            </div>
                                                            {entry.unit.toLowerCase() !== 'kg' && entry.weight_kg > 0 && (
                                                                <div className="text-[10px] text-stone-400">
                                                                    ≈ {entry.weight_kg.toLocaleString('vi-VN')} kg
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    )}
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>

            {lightboxIdx !== null && plan.plan_images && plan.plan_images[lightboxIdx] && (
                <div
                    className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-4"
                    onClick={() => setLightboxIdx(null)}
                >
                    <button
                        type="button"
                        onClick={() => setLightboxIdx(null)}
                        className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white transition"
                        title="Đóng"
                    >
                        <X className="w-5 h-5" />
                    </button>
                    {plan.plan_images.length > 1 && (
                        <>
                            <button
                                type="button"
                                onClick={e => {
                                    e.stopPropagation()
                                    setLightboxIdx(prev =>
                                        prev === null
                                            ? 0
                                            : (prev - 1 + plan.plan_images.length) % plan.plan_images.length
                                    )
                                }}
                                className="absolute left-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white transition"
                                title="Ảnh trước"
                            >
                                <ChevronLeft className="w-6 h-6" />
                            </button>
                            <button
                                type="button"
                                onClick={e => {
                                    e.stopPropagation()
                                    setLightboxIdx(prev =>
                                        prev === null ? 0 : (prev + 1) % plan.plan_images.length
                                    )
                                }}
                                className="absolute right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white transition"
                                title="Ảnh tiếp"
                            >
                                <ChevronRight className="w-6 h-6" />
                            </button>
                        </>
                    )}
                    <div
                        className="flex flex-col items-center gap-2 max-w-full"
                        onClick={e => e.stopPropagation()}
                    >
                        <img
                            src={plan.plan_images[lightboxIdx]}
                            alt={`Phiếu kế hoạch ${lightboxIdx + 1}`}
                            className="max-w-full max-h-[85vh] object-contain rounded-lg shadow-2xl"
                        />
                        <div className="flex items-center gap-3 text-xs text-white/80">
                            <span>
                                Ảnh {lightboxIdx + 1} / {plan.plan_images.length}
                            </span>
                            <a
                                href={plan.plan_images[lightboxIdx]}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 underline hover:text-white"
                            >
                                Mở tab mới <ExternalLink className="w-3 h-3" />
                            </a>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
