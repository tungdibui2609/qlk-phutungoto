'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { X, Search, FileText, Check, Clock, CheckCircle2 } from 'lucide-react'
import {
    LinkedExportTask,
    SimpleProductionPlan,
    fetchExportTasksForLinking,
    normalizeVietnameseText,
} from '@/lib/simpleProductionPlanService'

interface LinkExportTasksModalProps {
    open: boolean
    plan: SimpleProductionPlan | null
    systemCode: string
    allPlans: SimpleProductionPlan[]
    saving: boolean
    onClose: () => void
    onConfirm: (selectedTaskIds: string[]) => Promise<void>
}

function formatShortDateTime(iso?: string | null) {
    if (!iso) return ''
    const d = new Date(iso)
    if (isNaN(d.getTime())) return ''
    const dd = String(d.getDate()).padStart(2, '0')
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const hh = String(d.getHours()).padStart(2, '0')
    const mi = String(d.getMinutes()).padStart(2, '0')
    return `${dd}/${mm} ${hh}:${mi}`
}

const STATUS_LABEL: Record<string, string> = {
    Pending: 'Chờ xuất',
    'In Progress': 'Đang xuất',
    Picked: 'Đã lấy hàng',
    Completed: 'Hoàn thành',
    Cancelled: 'Đã hủy',
}

export function LinkExportTasksModal({
    open,
    plan,
    systemCode,
    allPlans,
    saving,
    onClose,
    onConfirm,
}: LinkExportTasksModalProps) {
    const [tasks, setTasks] = useState<LinkedExportTask[]>([])
    const [loading, setLoading] = useState(false)
    const [query, setQuery] = useState('')
    const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'COMPLETED'>('ALL')
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

    const planNameById = useMemo(() => {
        const map: Record<string, string> = {}
        for (const p of allPlans) map[p.id] = p.name
        return map
    }, [allPlans])

    useEffect(() => {
        if (!open || !plan || !systemCode) return
        setQuery('')
        setStatusFilter('ALL')
        setSelectedIds(new Set((plan.linked_export_tasks || []).map(t => t.id)))
        setLoading(true)
        fetchExportTasksForLinking(systemCode)
            .then(list => setTasks(list))
            .catch(err => console.error('Lỗi tải danh sách Lệnh xuất kho:', err))
            .finally(() => setLoading(false))
    }, [open, plan, systemCode])

    const filteredTasks = useMemo(() => {
        const normQ = normalizeVietnameseText(query)
        const tokens = normQ ? normQ.split(' ').filter(Boolean) : []
        return tasks.filter(t => {
            const isDone = t.status === 'Completed' || t.status === 'Cancelled'
            if (statusFilter === 'OPEN' && isDone) return false
            if (statusFilter === 'COMPLETED' && !isDone) return false
            if (tokens.length === 0) return true
            const hay = normalizeVietnameseText(`${t.code} ${t.notes || ''}`)
            return tokens.every(tok => hay.includes(tok))
        })
    }, [tasks, query, statusFilter])

    if (!open || !plan) return null

    const toggleId = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-3">
            <div className="w-full max-w-lg max-h-[85vh] flex flex-col rounded-2xl bg-white dark:bg-zinc-950 border border-stone-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 dark:border-zinc-800">
                    <div className="min-w-0">
                        <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 flex items-center gap-1.5">
                            <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                            Gắn Lệnh Xuất Kho
                        </h3>
                        <p className="text-[11px] text-stone-500 truncate">
                            Kế hoạch: {plan.name}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 dark:hover:bg-zinc-800"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Search + filter */}
                <div className="px-4 py-2.5 border-b border-stone-100 dark:border-zinc-800 space-y-2">
                    <div className="relative">
                        <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={query}
                            onChange={e => setQuery(e.target.value)}
                            placeholder="Tìm tên lệnh xuất kho hoặc ghi chú..."
                            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex rounded-lg border border-stone-200 dark:border-zinc-800 p-0.5 bg-stone-50 dark:bg-zinc-900">
                            {(
                                [
                                    { id: 'ALL', label: 'Tất cả' },
                                    { id: 'OPEN', label: 'Đang chạy' },
                                    { id: 'COMPLETED', label: 'Hoàn thành' },
                                ] as const
                            ).map(tab => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setStatusFilter(tab.id)}
                                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                                        statusFilter === tab.id
                                            ? 'bg-blue-600 text-white'
                                            : 'text-stone-600 dark:text-stone-400'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                        <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                            Đã chọn: {selectedIds.size}
                        </span>
                    </div>
                </div>

                {/* List */}
                <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                    {loading ? (
                        <div className="py-10 text-center text-xs text-stone-400">
                            Đang tải danh sách lệnh xuất kho...
                        </div>
                    ) : filteredTasks.length === 0 ? (
                        <div className="py-10 text-center text-xs text-stone-400">
                            Không có lệnh xuất kho nào phù hợp.
                        </div>
                    ) : (
                        filteredTasks.map(t => {
                            const checked = selectedIds.has(t.id)
                            const isDone = t.status === 'Completed' || t.status === 'Cancelled'
                            const linkedOtherName =
                                t.simple_plan_id && t.simple_plan_id !== plan.id
                                    ? planNameById[t.simple_plan_id] || 'KHSX khác'
                                    : null

                            return (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => toggleId(t.id)}
                                    className={`w-full text-left px-3 py-2 rounded-xl border transition-all flex items-start gap-2.5 ${
                                        checked
                                            ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                                            : 'border-stone-200 dark:border-zinc-800 hover:border-stone-300 dark:hover:border-zinc-700'
                                    }`}
                                >
                                    <div
                                        className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                                            checked
                                                ? 'bg-blue-600 border-blue-600 text-white'
                                                : 'border-stone-300 dark:border-zinc-600 bg-white dark:bg-zinc-900'
                                        }`}
                                    >
                                        {checked && <Check className="w-3 h-3" />}
                                    </div>
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                                                {t.code}
                                            </span>
                                            {!isDone ? (
                                                <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-[10px] font-semibold">
                                                    <Clock className="w-2.5 h-2.5" />
                                                    {STATUS_LABEL[t.status] || t.status}
                                                </span>
                                            ) : (
                                                <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-500 text-[10px] font-medium">
                                                    <CheckCircle2 className="w-2.5 h-2.5" />
                                                    {STATUS_LABEL[t.status] || t.status}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 text-[10px] text-stone-500">
                                            <span>Tạo: {formatShortDateTime(t.created_at)}</span>
                                            {t.notes && <span className="truncate max-w-[200px]">• {t.notes}</span>}
                                            {linkedOtherName && (
                                                <span className="px-1.5 py-0.2 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-medium">
                                                    Đang gắn: {linkedOtherName}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </button>
                            )
                        })
                    )}
                </div>

                {/* Footer */}
                <div className="px-4 py-3 border-t border-stone-200 dark:border-zinc-800 flex items-center justify-end gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800"
                    >
                        Hủy
                    </button>
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => onConfirm(Array.from(selectedIds))}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 transition-colors"
                    >
                        <FileText className="w-3.5 h-3.5" />
                        {saving ? 'Đang lưu...' : 'Lưu liên kết'}
                    </button>
                </div>
            </div>
        </div>
    )
}
