'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { X, Search, Link2, Check, ExternalLink, Unlink } from 'lucide-react'
import {
    SimpleProductionPlan,
    normalizeVietnameseText,
} from '@/lib/simpleProductionPlanService'

interface LinkSimplePlanModalProps {
    isOpen: boolean
    jobName: string
    currentPlanId: string | null
    plans: SimpleProductionPlan[]
    saving: boolean
    onClose: () => void
    onConfirm: (planId: string | null, alsoPinProducts: boolean) => Promise<void>
}

const MODE_LABEL: Record<string, string> = {
    INPUT: 'Đầu vào',
    OUTPUT: 'Đầu ra',
    HYBRID: 'Hỗn hợp',
}

export default function LinkSimplePlanModal({
    isOpen,
    jobName,
    currentPlanId,
    plans,
    saving,
    onClose,
    onConfirm,
}: LinkSimplePlanModalProps) {
    const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null)
    const [query, setQuery] = useState('')
    const [alsoPin, setAlsoPin] = useState(true)

    useEffect(() => {
        if (!isOpen) return
        setSelectedPlanId(currentPlanId || null)
        setQuery('')
        setAlsoPin(true)
    }, [isOpen, currentPlanId])

    const filteredPlans = useMemo(() => {
        const normQ = normalizeVietnameseText(query)
        const tokens = normQ ? normQ.split(' ').filter(Boolean) : []
        if (tokens.length === 0) return plans
        return plans.filter(p => {
            const hay = normalizeVietnameseText(
                `${p.code} ${p.name} ${p.items.map(i => `${i.product_name} ${i.product_alias || ''}`).join(' ')}`
            )
            return tokens.every(t => hay.includes(t))
        })
    }, [plans, query])

    if (!isOpen) return null

    const selectedPlan = plans.find(p => p.id === selectedPlanId) || null

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-3">
            <div className="w-full max-w-lg max-h-[85vh] flex flex-col rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 dark:border-zinc-800">
                    <div className="min-w-0">
                        <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 flex items-center gap-1.5">
                            <Link2 className="w-4 h-4 text-orange-600 shrink-0" />
                            Liên kết Kế hoạch Sản xuất
                        </h3>
                        <p className="text-[11px] text-stone-500 truncate">
                            Công việc: <strong className="text-stone-700 dark:text-stone-300">{jobName}</strong>
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-stone-600 hover:bg-stone-100 dark:hover:bg-zinc-800"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Search + open list link */}
                <div className="px-4 py-2.5 border-b border-stone-100 dark:border-zinc-800 flex items-center gap-2">
                    <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={query}
                            onChange={e => setQuery(e.target.value)}
                            placeholder="Tìm mã, tên kế hoạch hoặc sản phẩm..."
                            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                        />
                    </div>
                    <Link
                        href={selectedPlanId ? `/work/simple-production-plans?plan=${selectedPlanId}` : '/work/simple-production-plans'}
                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-stone-300 hover:border-orange-400 hover:text-orange-600 transition"
                    >
                        <span>DS KHSX</span>
                        <ExternalLink className="w-3 h-3" />
                    </Link>
                </div>

                {/* Plans list */}
                <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                    {filteredPlans.length === 0 ? (
                        <div className="py-10 text-center space-y-2">
                            <p className="text-xs text-stone-400">
                                {plans.length === 0
                                    ? 'Chưa có Kế hoạch Sản xuất nào trong kho này.'
                                    : 'Không tìm thấy kế hoạch phù hợp.'}
                            </p>
                            <Link
                                href="/work/simple-production-plans"
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-orange-600 hover:bg-orange-700 text-white"
                            >
                                Mở trang Kế hoạch Sản xuất
                                <ExternalLink className="w-3 h-3" />
                            </Link>
                        </div>
                    ) : (
                        filteredPlans.map(p => {
                            const active = selectedPlanId === p.id
                            return (
                                <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => setSelectedPlanId(active ? null : p.id)}
                                    className={`w-full text-left px-3 py-2 rounded-xl border transition-all flex items-start gap-2.5 ${
                                        active
                                            ? 'border-orange-500 bg-orange-50/70 dark:bg-orange-950/30'
                                            : 'border-stone-200 dark:border-zinc-800 hover:border-stone-300 dark:hover:border-zinc-700'
                                    }`}
                                >
                                    <div
                                        className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center shrink-0 border ${
                                            active
                                                ? 'bg-orange-600 border-orange-600 text-white'
                                                : 'border-stone-300 dark:border-zinc-600 bg-white dark:bg-zinc-900'
                                        }`}
                                    >
                                        {active && <Check className="w-2.5 h-2.5" />}
                                    </div>
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-bold text-stone-900 dark:text-stone-100 truncate">
                                                {p.name}
                                            </span>
                                            <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-stone-300 font-semibold">
                                                {MODE_LABEL[p.mode] || p.mode}
                                            </span>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 text-[10px] text-stone-500">
                                            <span className="font-mono">{p.code}</span>
                                            <span>• {p.items.length} sản phẩm</span>
                                        </div>
                                    </div>
                                </button>
                            )
                        })
                    )}
                </div>

                {/* Footer */}
                <div className="px-4 py-3 border-t border-stone-200 dark:border-zinc-800 space-y-2.5">
                    {selectedPlan && selectedPlan.items.length > 0 && (
                        <label className="flex items-center gap-2 text-xs text-stone-600 dark:text-stone-300 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={alsoPin}
                                onChange={e => setAlsoPin(e.target.checked)}
                                className="rounded border-stone-300 text-orange-600 focus:ring-orange-500"
                            />
                            Ghim thêm {selectedPlan.items.length} sản phẩm của kế hoạch này lên bàn Số liệu
                        </label>
                    )}

                    <div className="flex items-center justify-between gap-2">
                        {currentPlanId ? (
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => onConfirm(null, false)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                            >
                                <Unlink className="w-3.5 h-3.5" />
                                Gỡ liên kết
                            </button>
                        ) : (
                            <span />
                        )}
                        <div className="flex items-center gap-2">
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
                                onClick={() => onConfirm(selectedPlanId, alsoPin)}
                                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold bg-orange-600 hover:bg-orange-700 text-white disabled:opacity-50 transition"
                            >
                                <Link2 className="w-3.5 h-3.5" />
                                {saving ? 'Đang lưu...' : 'Lưu liên kết'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}
