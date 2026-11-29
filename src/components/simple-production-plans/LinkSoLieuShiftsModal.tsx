'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { X, Search, Link2, Check, Clock, CheckCircle2 } from 'lucide-react'
import {
    LinkedSoLieuShift,
    SimpleProductionPlan,
    fetchSoLieuShiftsForLinking,
    normalizeVietnameseText,
} from '@/lib/simpleProductionPlanService'

interface LinkSoLieuShiftsModalProps {
    open: boolean
    plan: SimpleProductionPlan | null
    systemCode: string
    allPlans: SimpleProductionPlan[]
    saving: boolean
    onClose: () => void
    onConfirm: (selectedShiftIds: string[]) => Promise<void>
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

export function LinkSoLieuShiftsModal({
    open,
    plan,
    systemCode,
    allPlans,
    saving,
    onClose,
    onConfirm,
}: LinkSoLieuShiftsModalProps) {
    const [shifts, setShifts] = useState<LinkedSoLieuShift[]>([])
    const [loading, setLoading] = useState(false)
    const [query, setQuery] = useState('')
    const [statusFilter, setStatusFilter] = useState<'ALL' | 'open' | 'closed'>('ALL')
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

    const planCodeById = useMemo(() => {
        const map: Record<string, string> = {}
        for (const p of allPlans) map[p.id] = p.code
        return map
    }, [allPlans])

    useEffect(() => {
        if (!open || !plan || !systemCode) return
        setQuery('')
        setStatusFilter('ALL')
        setSelectedIds(new Set((plan.linked_shifts || []).map(s => s.id)))
        setLoading(true)
        fetchSoLieuShiftsForLinking(systemCode)
            .then(list => setShifts(list))
            .catch(err => console.error('Lỗi tải danh sách CV Số liệu:', err))
            .finally(() => setLoading(false))
    }, [open, plan, systemCode])

    const filteredShifts = useMemo(() => {
        const normQ = normalizeVietnameseText(query)
        const tokens = normQ ? normQ.split(' ').filter(Boolean) : []
        return shifts.filter(s => {
            if (statusFilter !== 'ALL' && s.status !== statusFilter) return false
            if (tokens.length === 0) return true
            const hay = normalizeVietnameseText(`${s.job_name} ${s.opened_by_name || ''}`)
            return tokens.every(t => hay.includes(t))
        })
    }, [shifts, query, statusFilter])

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
                            <Link2 className="w-4 h-4 text-indigo-600 shrink-0" />
                            Gắn Công việc Số liệu
                        </h3>
                        <p className="text-[11px] text-stone-500 truncate">
                            {plan.code} — {plan.name}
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
                            placeholder="Tìm tên công việc số liệu..."
                            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                        />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex rounded-lg border border-stone-200 dark:border-zinc-800 p-0.5 bg-stone-50 dark:bg-zinc-900">
                            {(
                                [
                                    { id: 'ALL', label: 'Tất cả' },
                                    { id: 'open', label: 'Đang làm' },
                                    { id: 'closed', label: 'Đã hoàn thành' },
                                ] as const
                            ).map(tab => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setStatusFilter(tab.id)}
                                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                                        statusFilter === tab.id
                                            ? 'bg-indigo-600 text-white'
                                            : 'text-stone-600 dark:text-stone-400'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                        <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                            Đã chọn: {selectedIds.size}
                        </span>
                    </div>
                </div>

                {/* List */}
                <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                    {loading ? (
                        <div className="py-10 text-center text-xs text-stone-400">
                            Đang tải danh sách công việc số liệu...
                        </div>
                    ) : filteredShifts.length === 0 ? (
                        <div className="py-10 text-center text-xs text-stone-400">
                            Không có công việc số liệu nào phù hợp.
                        </div>
                    ) : (
                        filteredShifts.map(s => {
                            const checked = selectedIds.has(s.id)
                            const linkedOtherCode =
                                s.simple_plan_id && s.simple_plan_id !== plan.id
                                    ? planCodeById[s.simple_plan_id] || 'KHSX khác'
                                    : null

                            return (
                                <button
                                    key={s.id}
                                    type="button"
                                    onClick={() => toggleId(s.id)}
                                    className={`w-full text-left px-3 py-2 rounded-xl border transition-all flex items-start gap-2.5 ${
                                        checked
                                            ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                                            : 'border-stone-200 dark:border-zinc-800 hover:border-stone-300 dark:hover:border-zinc-700'
                                    }`}
                                >
                                    <div
                                        className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                                            checked
                                                ? 'bg-indigo-600 border-indigo-600 text-white'
                                                : 'border-stone-300 dark:border-zinc-600 bg-white dark:bg-zinc-900'
                                        }`}
                                    >
                                        {checked && <Check className="w-3 h-3" />}
                                    </div>
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                                                {s.job_name}
                                            </span>
                                            {s.status === 'open' ? (
                                                <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                                                    <Clock className="w-2.5 h-2.5" />
                                                    Đang làm
                                                </span>
                                            ) : (
                                                <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-500 text-[10px] font-medium">
                                                    <CheckCircle2 className="w-2.5 h-2.5" />
                                                    Hoàn thành
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 text-[10px] text-stone-500">
                                            <span>Mở: {formatShortDateTime(s.opened_at)}</span>
                                            {s.opened_by_name && <span>• {s.opened_by_name}</span>}
                                            {linkedOtherCode && (
                                                <span className="px-1.5 py-0.2 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-medium">
                                                    Đang gắn {linkedOtherCode}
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
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 transition-colors"
                    >
                        <Link2 className="w-3.5 h-3.5" />
                        {saving ? 'Đang lưu...' : 'Lưu liên kết'}
                    </button>
                </div>
            </div>
        </div>
    )
}
