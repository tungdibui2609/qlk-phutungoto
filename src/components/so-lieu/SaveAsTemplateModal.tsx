'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { BookmarkPlus, X, Check, Package, Link2 } from 'lucide-react'
import { JobTemplate } from '@/lib/jobTemplates'
import { ProductItem } from './types'

interface SaveAsTemplateModalProps {
    isOpen: boolean
    defaultName: string
    defaultNotes?: string
    linkedPlanName?: string | null
    pinnedProducts: ProductItem[]
    existingTemplates: JobTemplate[]
    saving: boolean
    onClose: () => void
    onConfirm: (payload: { name: string; notes: string; overwriteId?: string }) => Promise<void>
}

export default function SaveAsTemplateModal({
    isOpen,
    defaultName,
    defaultNotes = '',
    linkedPlanName = null,
    pinnedProducts,
    existingTemplates,
    saving,
    onClose,
    onConfirm,
}: SaveAsTemplateModalProps) {
    const [name, setName] = useState('')
    const [notes, setNotes] = useState('')
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        if (!isOpen) return
        setName(defaultName || '')
        setNotes(defaultNotes || '')
        setError(null)
    }, [isOpen, defaultName, defaultNotes])

    const validPinnedProducts = useMemo(
        () => pinnedProducts.filter(p => p.id && !String(p.id).startsWith('custom_')),
        [pinnedProducts]
    )

    const matchedExisting = useMemo(() => {
        const clean = name.trim().toLowerCase()
        if (!clean) return null
        return existingTemplates.find(t => t.name.trim().toLowerCase() === clean) || null
    }, [name, existingTemplates])

    if (!isOpen) return null

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setError(null)
        if (!name.trim()) {
            setError('Vui lòng nhập tên công việc mẫu.')
            return
        }
        try {
            await onConfirm({
                name: name.trim(),
                notes: notes.trim(),
                overwriteId: matchedExisting?.id,
            })
        } catch (err: any) {
            setError(err?.message || 'Không thể lưu công việc mẫu.')
        }
    }

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-3">
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                            <BookmarkPlus className="w-4 h-4" />
                        </div>
                        <div>
                            <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                                Lưu thành Công việc mẫu
                            </h3>
                            <p className="text-[11px] text-stone-500">
                                Tái sử dụng nhanh cho các lần mở ca sau
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-stone-600 hover:bg-stone-100 dark:hover:bg-zinc-800"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-4 space-y-3">
                    {error && (
                        <div className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                            {error}
                        </div>
                    )}

                    <div className="space-y-1">
                        <label className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                            Tên công việc mẫu *
                        </label>
                        <input
                            type="text"
                            value={name}
                            onChange={e => setName(e.target.value)}
                            placeholder="VD: Chuyển túi ri A"
                            autoFocus
                            className="w-full px-3 py-2 text-xs rounded-xl border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                        />
                        {matchedExisting && (
                            <p className="text-[11px] text-amber-600 dark:text-amber-400">
                                Đã có mẫu trùng tên &ldquo;{matchedExisting.name}&rdquo; — bấm lưu sẽ cập nhật danh sách sản phẩm ghim của mẫu này.
                            </p>
                        )}
                    </div>

                    <div className="space-y-1">
                        <label className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                            Ghi chú mẫu (tùy chọn)
                        </label>
                        <input
                            type="text"
                            value={notes}
                            onChange={e => setNotes(e.target.value)}
                            placeholder="Mô tả ngắn cho công việc mẫu..."
                            className="w-full px-3 py-2 text-xs rounded-xl border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                        />
                    </div>

                    {linkedPlanName && (
                        <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-orange-200 dark:border-orange-900/60 bg-orange-50/70 dark:bg-orange-950/20 text-xs text-orange-800 dark:text-orange-300">
                            <Link2 className="w-3.5 h-3.5 shrink-0 text-orange-600" />
                            <span>
                                Tự động lưu kèm Kế hoạch SX: <strong>{linkedPlanName}</strong>
                            </span>
                        </div>
                    )}

                    <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-stone-50/70 dark:bg-zinc-950/40 p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                            <span className="inline-flex items-center gap-1">
                                <Package className="w-3.5 h-3.5 text-indigo-500" />
                                Sản phẩm sẽ lưu theo mẫu
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[10px]">
                                {validPinnedProducts.length} SP
                            </span>
                        </div>
                        {validPinnedProducts.length === 0 ? (
                            <p className="text-[11px] text-stone-400">
                                Chưa ghim sản phẩm nào (mẫu sẽ chỉ lưu tên và ghi chú).
                            </p>
                        ) : (
                            <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                                {validPinnedProducts.map((p, idx) => (
                                    <div
                                        key={p.id}
                                        className="text-[11px] text-stone-700 dark:text-stone-300 flex items-center gap-1.5"
                                    >
                                        <span className="w-4 h-4 rounded bg-stone-200/80 dark:bg-zinc-800 text-[10px] font-bold flex items-center justify-center shrink-0">
                                            {idx + 1}
                                        </span>
                                        <span className="truncate">{p.name}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={saving}
                            className="px-3 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800"
                        >
                            Hủy
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 transition"
                        >
                            <Check className="w-3.5 h-3.5" />
                            {saving
                                ? 'Đang lưu...'
                                : matchedExisting
                                  ? 'Cập nhật mẫu'
                                  : 'Lưu thành mẫu'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}
