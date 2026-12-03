'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
    Plus,
    Search,
    ClipboardList,
    Pencil,
    Trash2,
    ArrowUpFromLine,
    ArrowDownToLine,
    Shuffle,
    RefreshCw,
    Lock,
    Zap,
    Link2,
    ExternalLink,
    X,
    FileText,
    Tag,
    Image as ImageIcon,
    ChevronLeft,
    ChevronRight,
} from 'lucide-react'
import { useSystem } from '@/contexts/SystemContext'
import { useUser } from '@/contexts/UserContext'
import {
    SimplePlanItemDraft,
    SimplePlanMode,
    SimplePlanStatus,
    SimpleProductOption,
    SimpleProductionPlan,
    createSimplePlan,
    deleteSimplePlan,
    fetchSimplePlans,
    fetchSimpleProductsAndUnits,
    linkExportTaskToSimplePlan,
    linkShiftToSimplePlan,
    normalizeVietnameseText,
    syncPlanLinkedExportTasks,
    syncPlanLinkedShifts,
    updateSimplePlan,
    updateSimplePlanStatus,
} from '@/lib/simpleProductionPlanService'
import { SimplePlanFormModal } from './SimplePlanFormModal'
import { LinkSoLieuShiftsModal } from './LinkSoLieuShiftsModal'
import { LinkExportTasksModal } from './LinkExportTasksModal'
import { SimplePlanDetailDrawer } from './SimplePlanDetailDrawer'

const MODE_BADGE: Record<
    SimplePlanMode,
    { label: string; className: string; icon: any }
> = {
    INPUT: {
        label: 'Đầu vào',
        className: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
        icon: ArrowUpFromLine,
    },
    OUTPUT: {
        label: 'Đầu ra',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
        icon: ArrowDownToLine,
    },
    HYBRID: {
        label: 'Hỗn hợp',
        className: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800',
        icon: Shuffle,
    },
}

export function SimpleProductionPlansView() {
    const { systemType, currentSystem, hasModule } = useSystem()
    const { profile } = useUser()

    const isEnabled = hasModule('simple_production_plan')

    const [plans, setPlans] = useState<SimpleProductionPlan[]>([])
    const [products, setProducts] = useState<SimpleProductOption[]>([])
    const [unitsMap, setUnitsMap] = useState<Record<string, string>>({})
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [searchQuery, setSearchQuery] = useState('')
    const [modeFilter, setModeFilter] = useState<'ALL' | SimplePlanMode>('ALL')
    const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'COMPLETED' | 'ALL'>('ACTIVE')

    const [modalOpen, setModalOpen] = useState(false)
    const [editingPlan, setEditingPlan] = useState<SimpleProductionPlan | null>(null)
    const [selectedDetailPlanId, setSelectedDetailPlanId] = useState<string | null>(null)
    const [linkingPlan, setLinkingPlan] = useState<SimpleProductionPlan | null>(null)
    const [savingLinks, setSavingLinks] = useState(false)
    const [linkingExportPlan, setLinkingExportPlan] = useState<SimpleProductionPlan | null>(null)
    const [savingExportLinks, setSavingExportLinks] = useState(false)
    const [highlightPlanId, setHighlightPlanId] = useState<string | null>(null)
    const [lightboxState, setLightboxState] = useState<{ images: string[]; index: number } | null>(null)

    const selectedDetailPlan = useMemo(
        () => (selectedDetailPlanId ? plans.find(p => p.id === selectedDetailPlanId) || null : null),
        [plans, selectedDetailPlanId]
    )

    useEffect(() => {
        if (typeof window === 'undefined') return
        const params = new URLSearchParams(window.location.search)
        const pid = params.get('plan')
        if (pid) {
            setHighlightPlanId(pid)
            setSelectedDetailPlanId(pid)
        }
    }, [])

    const loadAll = useCallback(async () => {
        if (!systemType || !isEnabled) {
            setLoading(false)
            return
        }
        setLoading(true)
        try {
            const [plansRes, prodRes] = await Promise.all([
                fetchSimplePlans(systemType),
                fetchSimpleProductsAndUnits(systemType),
            ])
            setPlans(plansRes)
            setProducts(prodRes.products)
            setUnitsMap(prodRes.unitsMap)
        } catch (err) {
            console.error('Lỗi tải Kế hoạch Sản xuất:', err)
        } finally {
            setLoading(false)
        }
    }, [systemType, isEnabled])

    useEffect(() => {
        loadAll()
    }, [loadAll])

    const activeCount = useMemo(() => plans.filter(p => p.status !== 'COMPLETED' && p.status !== 'CANCELLED').length, [plans])
    const completedCount = useMemo(() => plans.filter(p => p.status === 'COMPLETED').length, [plans])

    const filteredPlans = useMemo(() => {
        const normQ = normalizeVietnameseText(searchQuery)
        const tokens = normQ ? normQ.split(' ').filter(Boolean) : []

        return plans.filter(plan => {
            if (statusFilter === 'ACTIVE' && (plan.status === 'COMPLETED' || plan.status === 'CANCELLED')) return false
            if (statusFilter === 'COMPLETED' && plan.status !== 'COMPLETED') return false
            if (modeFilter !== 'ALL' && plan.mode !== modeFilter) return false
            if (tokens.length === 0) return true

            const haystack = normalizeVietnameseText(
                [
                    plan.code,
                    plan.name,
                    plan.production_lot_code || '',
                    plan.notes || '',
                    ...plan.items.flatMap(it => [
                        it.product_name,
                        it.product_sku || '',
                        it.product_alias || '',
                    ]),
                ].join(' ')
            )
            return tokens.every(t => haystack.includes(t))
        })
    }, [plans, searchQuery, modeFilter, statusFilter])

    const handleSubmitPlan = async (payload: {
        code: string
        name: string
        productionLotCode: string
        planImages: string[]
        mode: SimplePlanMode
        notes: string
        items: SimplePlanItemDraft[]
    }) => {
        if (!systemType) return
        setSaving(true)
        try {
            if (editingPlan) {
                await updateSimplePlan({
                    planId: editingPlan.id,
                    systemCode: systemType,
                    ...payload,
                })
            } else {
                await createSimplePlan({
                    systemCode: systemType,
                    ...payload,
                    createdBy: profile?.id || null,
                    createdByName: profile?.full_name || profile?.email || null,
                })
            }
            setModalOpen(false)
            setEditingPlan(null)
            await loadAll()
        } finally {
            setSaving(false)
        }
    }

    const handleDeletePlan = async (plan: SimpleProductionPlan) => {
        if (!systemType) return
        const ok = window.confirm(`Xóa kế hoạch "${plan.code} — ${plan.name}"?`)
        if (!ok) return
        try {
            await deleteSimplePlan(plan.id, systemType)
            setPlans(prev => prev.filter(p => p.id !== plan.id))
        } catch (err: any) {
            alert(err?.message || 'Không thể xóa kế hoạch.')
        }
    }

    const handleConfirmLinkShifts = async (selectedShiftIds: string[]) => {
        if (!linkingPlan || !systemType) return
        setSavingLinks(true)
        try {
            const prevIds = (linkingPlan.linked_shifts || []).map(s => s.id)
            await syncPlanLinkedShifts({
                planId: linkingPlan.id,
                systemCode: systemType,
                selectedShiftIds,
                previouslyLinkedShiftIds: prevIds,
            })
            setLinkingPlan(null)
            await loadAll()
        } catch (err: any) {
            alert(err?.message || 'Không thể cập nhật liên kết công việc số liệu.')
        } finally {
            setSavingLinks(false)
        }
    }

    const handleUnlinkShift = async (shiftId: string) => {
        try {
            await linkShiftToSimplePlan(shiftId, null)
            setPlans(prev =>
                prev.map(p => ({
                    ...p,
                    linked_shifts: (p.linked_shifts || []).filter(s => s.id !== shiftId),
                }))
            )
        } catch (err: any) {
            alert(err?.message || 'Không thể gỡ liên kết.')
        }
    }

    const handleTogglePlanStatus = async (plan: SimpleProductionPlan, nextStatus: SimplePlanStatus) => {
        if (!systemType) return
        try {
            await updateSimplePlanStatus(plan.id, systemType, nextStatus)
            setPlans(prev => prev.map(p => (p.id === plan.id ? { ...p, status: nextStatus } : p)))
        } catch (err: any) {
            alert(err?.message || 'Không thể cập nhật trạng thái kế hoạch.')
        }
    }

    const handleConfirmLinkExportTasks = async (selectedTaskIds: string[]) => {
        if (!linkingExportPlan) return
        setSavingExportLinks(true)
        try {
            const prevIds = (linkingExportPlan.linked_export_tasks || []).map(t => t.id)
            await syncPlanLinkedExportTasks({
                planId: linkingExportPlan.id,
                selectedTaskIds,
                previouslyLinkedTaskIds: prevIds,
            })
            setLinkingExportPlan(null)
            await loadAll()
        } catch (err: any) {
            alert(err?.message || 'Không thể cập nhật liên kết lệnh xuất kho.')
        } finally {
            setSavingExportLinks(false)
        }
    }

    const handleUnlinkExportTask = async (taskId: string) => {
        try {
            await linkExportTaskToSimplePlan(taskId, null)
            setPlans(prev =>
                prev.map(p => ({
                    ...p,
                    linked_export_tasks: (p.linked_export_tasks || []).filter(t => t.id !== taskId),
                }))
            )
        } catch (err: any) {
            alert(err?.message || 'Không thể gỡ liên kết lệnh xuất kho.')
        }
    }

    if (!isEnabled) {
        return (
            <div className="max-w-xl mx-auto mt-12 p-6 rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-center space-y-2.5">
                <div className="w-10 h-10 mx-auto rounded-full bg-stone-100 dark:bg-zinc-800 flex items-center justify-center text-stone-500">
                    <Lock className="w-5 h-5" />
                </div>
                <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                    Module &ldquo;Kế hoạch Sản xuất&rdquo; chưa được bật
                </h2>
                <p className="text-xs text-stone-500">
                    Vào <strong>Cài đặt → Phân hệ kho ({currentSystem?.name || systemType})</strong> và bật module{' '}
                    <strong>Kế hoạch Sản xuất</strong> để sử dụng.
                </p>
            </div>
        )
    }

    return (
        <div className="p-3 sm:p-4 max-w-6xl mx-auto space-y-3">
            {/* Header tối giản */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-orange-100 dark:bg-orange-950/50 text-orange-600 flex items-center justify-center">
                        <ClipboardList className="w-4 h-4" />
                    </div>
                    <div>
                        <h1 className="text-base font-bold text-stone-900 dark:text-stone-100 leading-tight">
                            Kế hoạch Sản xuất
                        </h1>
                        <p className="text-[11px] text-stone-500">
                            {currentSystem?.name || systemType} • {plans.length} kế hoạch
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={loadAll}
                        disabled={loading}
                        className="p-2 rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 transition-colors"
                        title="Tải lại"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setEditingPlan(null)
                            setModalOpen(true)
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-orange-600 hover:bg-orange-700 text-white shadow-sm transition-colors"
                    >
                        <Plus className="w-3.5 h-3.5" />
                        Tạo kế hoạch
                    </button>
                </div>
            </div>

            {/* Thanh tìm kiếm + lọc chế độ */}
            <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Tìm theo mã, lô sản xuất, tên kế hoạch, sản phẩm hoặc tên viết tắt..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                    />
                </div>

                <div className="inline-flex items-center rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-0.5">
                    {(
                        [
                            { id: 'ACTIVE', label: `Đang chạy (${activeCount})` },
                            { id: 'COMPLETED', label: `Hoàn thành (${completedCount})` },
                            { id: 'ALL', label: 'Tất cả' },
                        ] as const
                    ).map(tab => (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => setStatusFilter(tab.id)}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                                statusFilter === tab.id
                                    ? 'bg-emerald-600 text-white'
                                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                <div className="inline-flex items-center rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-0.5">
                    {(
                        [
                            { id: 'ALL', label: 'Tất cả' },
                            { id: 'INPUT', label: 'Đầu vào' },
                            { id: 'OUTPUT', label: 'Đầu ra' },
                            { id: 'HYBRID', label: 'Hỗn hợp' },
                        ] as const
                    ).map(tab => (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => setModeFilter(tab.id)}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                                modeFilter === tab.id
                                    ? 'bg-orange-600 text-white'
                                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Danh sách kế hoạch */}
            {loading ? (
                <div className="py-12 text-center text-xs text-stone-400">
                    Đang tải danh sách kế hoạch...
                </div>
            ) : filteredPlans.length === 0 ? (
                <div className="py-12 rounded-2xl border border-dashed border-stone-300 dark:border-zinc-800 text-center space-y-2">
                    <p className="text-xs text-stone-500">
                        {plans.length === 0
                            ? 'Chưa có kế hoạch sản xuất nào.'
                            : 'Không tìm thấy kế hoạch khớp bộ lọc.'}
                    </p>
                    {plans.length === 0 && (
                        <button
                            type="button"
                            onClick={() => {
                                setEditingPlan(null)
                                setModalOpen(true)
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-orange-600 hover:bg-orange-700 text-white"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            Tạo kế hoạch đầu tiên
                        </button>
                    )}
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {filteredPlans.map(plan => {
                        const badge = MODE_BADGE[plan.mode]
                        const BadgeIcon = badge.icon
                        const inputItems = plan.items.filter(i => i.role === 'INPUT')
                        const outputItems = plan.items.filter(i => i.role === 'OUTPUT')

                        return (
                            <div
                                key={plan.id}
                                onClick={() => setSelectedDetailPlanId(plan.id)}
                                className={`rounded-xl border bg-white dark:bg-zinc-900 p-3.5 flex flex-col gap-2.5 cursor-pointer transition-colors ${
                                    highlightPlanId === plan.id
                                        ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                                        : 'border-stone-200 dark:border-zinc-800 hover:border-orange-300 dark:hover:border-orange-800/70'
                                }`}
                            >
                                {/* Top row */}
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0 space-y-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="font-mono text-[11px] font-semibold text-stone-500">
                                                {plan.code}
                                            </span>
                                            <span
                                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${badge.className}`}
                                            >
                                                <BadgeIcon className="w-2.5 h-2.5" />
                                                {badge.label}
                                            </span>
                                            {plan.production_lot_code && (
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 font-mono text-[10px] font-semibold">
                                                    <Tag className="w-2.5 h-2.5" />
                                                    {plan.production_lot_code}
                                                </span>
                                            )}
                                            {plan.status === 'COMPLETED' && (
                                                <span className="px-1.5 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-stone-500 text-[10px] font-semibold">
                                                    Hoàn thành
                                                </span>
                                            )}
                                        </div>
                                        <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 leading-snug">
                                            {plan.name}
                                        </h3>
                                    </div>

                                    <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setEditingPlan(plan)
                                                setModalOpen(true)
                                            }}
                                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800"
                                            title="Sửa / Thêm sản phẩm"
                                        >
                                            <Pencil className="w-3 h-3" />
                                            Sửa
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDeletePlan(plan)}
                                            className="p-1 rounded-md text-stone-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                                            title="Xóa kế hoạch"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>

                                {/* Danh sách sản phẩm */}
                                <div className="space-y-2">
                                    {plan.items.length === 0 && (
                                        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-dashed border-stone-200 dark:border-zinc-800 bg-stone-50/50 dark:bg-zinc-950/30">
                                            <span className="text-xs text-stone-400">
                                                Chưa có sản phẩm nào trong kế hoạch
                                            </span>
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    setEditingPlan(plan)
                                                    setModalOpen(true)
                                                }}
                                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-950/30 transition-colors"
                                            >
                                                <Plus className="w-3 h-3" />
                                                Thêm sản phẩm
                                            </button>
                                        </div>
                                    )}
                                    {inputItems.length > 0 && (
                                        <div className="space-y-1">
                                            <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                                                Đầu vào ({inputItems.length})
                                            </div>
                                            <div className="divide-y divide-stone-100 dark:divide-zinc-800 rounded-lg border border-stone-100 dark:border-zinc-800 bg-stone-50/60 dark:bg-zinc-950/40">
                                                {inputItems.map(it => (
                                                    <div
                                                        key={it.id}
                                                        className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs"
                                                    >
                                                        <div className="min-w-0 flex items-center gap-1.5">
                                                            <span className="truncate font-medium text-stone-800 dark:text-stone-200">
                                                                {it.product_name}
                                                            </span>
                                                            {it.product_alias && (
                                                                <span className="shrink-0 inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-50 dark:bg-amber-900/30 text-[10px] text-amber-700 dark:text-amber-300">
                                                                    <Zap className="w-2.5 h-2.5" />
                                                                    {it.product_alias}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="shrink-0 text-right font-semibold text-stone-700 dark:text-stone-200">
                                                            {it.is_open_quantity ? (
                                                                <span className="text-[11px] text-amber-600">Xuất mở</span>
                                                            ) : (
                                                                <>
                                                                    {it.planned_quantity.toLocaleString('vi-VN')} {it.unit}
                                                                    {it.unit.toLowerCase() !== 'kg' && it.planned_weight_kg > 0 && (
                                                                        <span className="ml-1 text-[10px] font-normal text-stone-400">
                                                                            ({it.planned_weight_kg.toLocaleString('vi-VN')} kg)
                                                                        </span>
                                                                    )}
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {outputItems.length > 0 && (
                                        <div className="space-y-1">
                                            <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                                                Đầu ra ({outputItems.length})
                                            </div>
                                            <div className="divide-y divide-stone-100 dark:divide-zinc-800 rounded-lg border border-stone-100 dark:border-zinc-800 bg-stone-50/60 dark:bg-zinc-950/40">
                                                {outputItems.map(it => (
                                                    <div
                                                        key={it.id}
                                                        className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs"
                                                    >
                                                        <div className="min-w-0 flex items-center gap-1.5">
                                                            <span className="truncate font-medium text-stone-800 dark:text-stone-200">
                                                                {it.product_name}
                                                            </span>
                                                            {it.product_alias && (
                                                                <span className="shrink-0 inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-50 dark:bg-amber-900/30 text-[10px] text-amber-700 dark:text-amber-300">
                                                                    <Zap className="w-2.5 h-2.5" />
                                                                    {it.product_alias}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="shrink-0 text-right font-semibold text-stone-700 dark:text-stone-200">
                                                            {it.is_open_quantity ? (
                                                                <span className="text-[11px] text-emerald-600">Mở</span>
                                                            ) : (
                                                                <>
                                                                    {it.planned_quantity.toLocaleString('vi-VN')} {it.unit}
                                                                    {it.unit.toLowerCase() !== 'kg' && it.planned_weight_kg > 0 && (
                                                                        <span className="ml-1 text-[10px] font-normal text-stone-400">
                                                                            ({it.planned_weight_kg.toLocaleString('vi-VN')} kg)
                                                                        </span>
                                                                    )}
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Công việc Số liệu liên kết */}
                                <div
                                    className="pt-2 border-t border-stone-100 dark:border-zinc-800 space-y-1.5"
                                    onClick={e => e.stopPropagation()}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[10px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1">
                                            <Link2 className="w-3 h-3" />
                                            Công việc Số liệu ({(plan.linked_shifts || []).length})
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setLinkingPlan(plan)}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors"
                                        >
                                            <Plus className="w-3 h-3" />
                                            Chọn CV Số liệu
                                        </button>
                                    </div>
                                    {(plan.linked_shifts || []).length > 0 && (
                                        <div className="flex flex-wrap gap-1.5">
                                            {(plan.linked_shifts || []).map(sh => (
                                                <div
                                                    key={sh.id}
                                                    className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/60 dark:bg-indigo-950/30 text-[11px]"
                                                >
                                                    <span
                                                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                            sh.status === 'open' ? 'bg-emerald-500' : 'bg-stone-400'
                                                        }`}
                                                    />
                                                    <Link
                                                        href={`/so-lieu?shift=${sh.id}`}
                                                        className="font-medium text-indigo-700 dark:text-indigo-300 hover:underline inline-flex items-center gap-1"
                                                        title="Mở công việc này tại trang Số liệu"
                                                    >
                                                        <span>{sh.job_name}</span>
                                                        <ExternalLink className="w-2.5 h-2.5 opacity-70" />
                                                    </Link>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleUnlinkShift(sh.id)}
                                                        className="p-0.5 rounded text-stone-400 hover:text-rose-600"
                                                        title="Gỡ liên kết"
                                                    >
                                                        <X className="w-3 h-3" />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {/* Lệnh Xuất Kho liên kết */}
                                <div
                                    className="pt-2 border-t border-stone-100 dark:border-zinc-800 space-y-1.5"
                                    onClick={e => e.stopPropagation()}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[10px] font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400 inline-flex items-center gap-1">
                                            <FileText className="w-3 h-3" />
                                            Lệnh Xuất Kho ({(plan.linked_export_tasks || []).length})
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setLinkingExportPlan(plan)}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                                        >
                                            <Plus className="w-3 h-3" />
                                            Chọn Lệnh xuất
                                        </button>
                                    </div>
                                    {(plan.linked_export_tasks || []).length > 0 && (
                                        <div className="flex flex-wrap gap-1.5">
                                            {(plan.linked_export_tasks || []).map(t => (
                                                <div
                                                    key={t.id}
                                                    className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-lg border border-blue-200 dark:border-blue-900/70 bg-blue-50/60 dark:bg-blue-950/30 text-[11px]"
                                                >
                                                    <span
                                                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                            t.status === 'Completed' || t.status === 'Cancelled'
                                                                ? 'bg-stone-400'
                                                                : 'bg-blue-500'
                                                        }`}
                                                    />
                                                    <Link
                                                        href={`/work/export-order/${t.id}`}
                                                        className="font-medium text-blue-700 dark:text-blue-300 hover:underline inline-flex items-center gap-1"
                                                        title="Mở lệnh xuất kho này"
                                                    >
                                                        <span>{t.code}</span>
                                                        <ExternalLink className="w-2.5 h-2.5 opacity-70" />
                                                    </Link>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleUnlinkExportTask(t.id)}
                                                        className="p-0.5 rounded text-stone-400 hover:text-rose-600"
                                                        title="Gỡ liên kết"
                                                    >
                                                        <X className="w-3 h-3" />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {plan.plan_images && plan.plan_images.length > 0 && (
                                    <div
                                        className="pt-2 border-t border-stone-100 dark:border-zinc-800 space-y-1.5"
                                        onClick={e => e.stopPropagation()}
                                    >
                                        <span className="text-[10px] font-semibold uppercase tracking-wide text-sky-600 dark:text-sky-400 inline-flex items-center gap-1">
                                            <ImageIcon className="w-3 h-3" />
                                            Ảnh phiếu kế hoạch ({plan.plan_images.length})
                                        </span>
                                        <div className="flex flex-wrap gap-1.5">
                                            {plan.plan_images.map((imgUrl, idx) => (
                                                <button
                                                    key={`${imgUrl}_${idx}`}
                                                    type="button"
                                                    onClick={() =>
                                                        setLightboxState({
                                                            images: plan.plan_images,
                                                            index: idx,
                                                        })
                                                    }
                                                    className="relative w-12 h-12 rounded-lg overflow-hidden border border-stone-200 dark:border-zinc-700 bg-stone-100 dark:bg-zinc-800 hover:border-sky-400 transition-colors"
                                                    title={`Xem ảnh phiếu ${idx + 1}`}
                                                >
                                                    <img
                                                        src={imgUrl}
                                                        alt={`Phiếu KHSX ${idx + 1}`}
                                                        className="w-full h-full object-cover"
                                                    />
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {plan.notes && (
                                    <p className="text-[11px] text-stone-500 border-t border-stone-100 dark:border-zinc-800 pt-2">
                                        {plan.notes}
                                    </p>
                                )}
                            </div>
                        )
                    })}
                </div>
            )}

            <SimplePlanFormModal
                open={modalOpen}
                editingPlan={editingPlan}
                products={products}
                unitsMap={unitsMap}
                saving={saving}
                onClose={() => {
                    setModalOpen(false)
                    setEditingPlan(null)
                }}
                onSubmit={handleSubmitPlan}
            />

            <LinkSoLieuShiftsModal
                open={Boolean(linkingPlan)}
                plan={linkingPlan}
                systemCode={systemType || ''}
                allPlans={plans}
                saving={savingLinks}
                onClose={() => setLinkingPlan(null)}
                onConfirm={handleConfirmLinkShifts}
            />

            <LinkExportTasksModal
                open={Boolean(linkingExportPlan)}
                plan={linkingExportPlan}
                systemCode={systemType || ''}
                allPlans={plans}
                saving={savingExportLinks}
                onClose={() => setLinkingExportPlan(null)}
                onConfirm={handleConfirmLinkExportTasks}
            />

            <SimplePlanDetailDrawer
                plan={selectedDetailPlan}
                systemCode={systemType || ''}
                products={products}
                unitsMap={unitsMap}
                onClose={() => setSelectedDetailPlanId(null)}
                onEditPlan={(p) => {
                    setEditingPlan(p)
                    setModalOpen(true)
                }}
                onOpenLinkShifts={(p) => setLinkingPlan(p)}
                onOpenLinkExportTasks={(p) => setLinkingExportPlan(p)}
                onToggleStatus={handleTogglePlanStatus}
            />

            {lightboxState && (
                <div
                    className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-4"
                    onClick={() => setLightboxState(null)}
                >
                    <button
                        type="button"
                        onClick={() => setLightboxState(null)}
                        className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white transition"
                        title="Đóng"
                    >
                        <X className="w-5 h-5" />
                    </button>
                    {lightboxState.images.length > 1 && (
                        <>
                            <button
                                type="button"
                                onClick={e => {
                                    e.stopPropagation()
                                    setLightboxState(prev =>
                                        prev
                                            ? {
                                                  ...prev,
                                                  index:
                                                      (prev.index - 1 + prev.images.length) %
                                                      prev.images.length,
                                              }
                                            : null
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
                                    setLightboxState(prev =>
                                        prev
                                            ? {
                                                  ...prev,
                                                  index: (prev.index + 1) % prev.images.length,
                                              }
                                            : null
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
                            src={lightboxState.images[lightboxState.index]}
                            alt={`Phiếu kế hoạch ${lightboxState.index + 1}`}
                            className="max-w-full max-h-[85vh] object-contain rounded-lg shadow-2xl"
                        />
                        <div className="flex items-center gap-3 text-xs text-white/80">
                            <span>
                                Ảnh {lightboxState.index + 1} / {lightboxState.images.length}
                            </span>
                            <a
                                href={lightboxState.images[lightboxState.index]}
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
