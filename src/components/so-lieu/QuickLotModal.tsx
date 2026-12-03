'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Hash, X } from 'lucide-react'
import { ProductItem } from './types'

interface QuickLotModalProps {
    product: ProductItem | null
    currentLotCode: string
    defaultPlanLotCode?: string | null
    suggestedLotCodes: string[]
    onClose: () => void
    onConfirm: (product: ProductItem, nextLotCode: string) => void
}

/** Modal bấm nhanh vào badge Lô trên dòng sản phẩm để đổi / nhập số lô cho lượt bấm tiếp theo. */
export default function QuickLotModal({
    product,
    currentLotCode,
    defaultPlanLotCode,
    suggestedLotCodes,
    onClose,
    onConfirm,
}: QuickLotModalProps) {
    const [lotInput, setLotInput] = useState('')
    const inputRef = useRef<HTMLInputElement>(null)

    useEffect(() => {
        if (!product) return
        setLotInput(currentLotCode || '')
        setTimeout(() => {
            inputRef.current?.focus()
            inputRef.current?.select()
        }, 50)
    }, [product?.id, currentLotCode])

    if (!product) return null

    const uniqueSuggestions = Array.from(
        new Set(
            [defaultPlanLotCode, ...suggestedLotCodes]
                .map(s => (s || '').trim())
                .filter(Boolean)
        )
    )

    const handleSubmit = (e?: React.FormEvent) => {
        if (e) e.preventDefault()
        onConfirm(product, lotInput.trim())
        onClose()
    }

    return (
        <div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={onClose}
        >
            <form
                onSubmit={handleSubmit}
                onClick={e => e.stopPropagation()}
                className="bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border-t sm:border border-stone-200 dark:border-zinc-800 space-y-4 animate-in fade-in slide-in-from-bottom-6 sm:zoom-in-95 duration-150"
            >
                <div className="w-12 h-1.5 bg-stone-300 dark:bg-zinc-700 rounded-full mx-auto -mt-1 sm:hidden" />

                <div className="flex items-start justify-between gap-2 pb-3 border-b border-stone-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 min-w-0">
                        <div className="p-2 rounded-xl bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 shrink-0">
                            <Hash className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                            <h3 className="font-bold text-sm sm:text-base text-stone-900 dark:text-white">
                                Chọn / Đổi Số Lô Sản Xuất
                            </h3>
                            <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                                {product.name}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1 text-stone-400 hover:text-stone-600 rounded-lg shrink-0"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div>
                    <label className="block text-xs font-semibold text-stone-500 mb-1.5">
                        Số lô áp dụng cho các lượt nhập/xuất tiếp theo
                    </label>
                    <input
                        ref={inputRef}
                        type="text"
                        value={lotInput}
                        onChange={e => setLotInput(e.target.value)}
                        placeholder="Nhập mã lô (ví dụ: L015DD260-TN)..."
                        className="w-full px-3.5 py-2.5 text-sm font-mono font-bold bg-white dark:bg-zinc-800 border border-violet-300 dark:border-violet-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-violet-500 text-stone-900 dark:text-white"
                    />
                    <p className="mt-1 text-[10.5px] text-stone-400">
                        Để trống nếu không gắn số lô. Một sản phẩm có thể ghi nhận nhiều lô khác nhau trong cùng công việc.
                    </p>
                </div>

                {uniqueSuggestions.length > 0 && (
                    <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-stone-500">
                            Chọn nhanh số lô đã có trong công việc:
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            {uniqueSuggestions.map(code => {
                                const isDefaultPlan = Boolean(defaultPlanLotCode && code === defaultPlanLotCode.trim())
                                const isSelected = lotInput.trim() === code
                                return (
                                    <button
                                        key={code}
                                        type="button"
                                        onClick={() => {
                                            onConfirm(product, code)
                                            onClose()
                                        }}
                                        className={`px-2.5 py-1.5 rounded-lg font-mono text-xs font-bold border transition ${
                                            isSelected
                                                ? 'bg-violet-600 text-white border-violet-600'
                                                : 'bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800 hover:bg-violet-100'
                                        }`}
                                    >
                                        {code}
                                        {isDefaultPlan ? ' (KHSX)' : ''}
                                    </button>
                                )
                            })}
                        </div>
                    </div>
                )}

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-stone-100 dark:border-zinc-800">
                    <button
                        type="button"
                        onClick={() => {
                            onConfirm(product, '')
                            onClose()
                        }}
                        className="h-10 sm:h-9 px-3 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl border border-rose-200 dark:border-rose-900/60"
                    >
                        Xóa lô
                    </button>
                    <button
                        type="button"
                        onClick={onClose}
                        className="h-10 sm:h-9 px-3 text-xs font-semibold text-stone-600 hover:bg-stone-100 dark:hover:bg-zinc-800 rounded-xl"
                    >
                        Hủy
                    </button>
                    <button
                        type="submit"
                        className="h-10 sm:h-9 px-4 text-xs font-bold bg-violet-600 hover:bg-violet-700 text-white rounded-xl shadow-sm active:scale-95 transition"
                    >
                        Áp dụng
                    </button>
                </div>
            </form>
        </div>
    )
}
