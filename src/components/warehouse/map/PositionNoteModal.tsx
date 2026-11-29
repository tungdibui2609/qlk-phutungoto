'use client'

import React, { useState, useEffect, useRef } from 'react'
import { StickyNote, X, Check, Trash2, AlertCircle } from 'lucide-react'

export interface PositionNoteTarget {
    id: string
    code: string
    lot_id?: string | null
}

interface PositionNoteModalProps {
    isOpen: boolean
    onClose: () => void
    positions: PositionNoteTarget[]
    skippedOccupiedCount?: number
    currentNote?: string
    hasExistingNote?: boolean
    onConfirm: (note: string) => void
    onRemove?: () => void
}

const QUICK_POSITION_NOTES = [
    'Chừa lối đi',
    'Khu vực quạt gió / dàn lạnh',
    'Kệ hư / chờ sửa',
    'Vướng cột / kết cấu',
    'Để pallet rỗng',
    'Chờ nhập hàng',
    'Ô trống dự phòng',
]

export function PositionNoteModal({
    isOpen,
    onClose,
    positions,
    skippedOccupiedCount = 0,
    currentNote = '',
    hasExistingNote = false,
    onConfirm,
    onRemove
}: PositionNoteModalProps) {
    const [note, setNote] = useState(currentNote)
    const textareaRef = useRef<HTMLTextAreaElement>(null)

    useEffect(() => {
        if (isOpen) {
            setNote(currentNote || '')
            setTimeout(() => {
                if (textareaRef.current) {
                    textareaRef.current.focus()
                    textareaRef.current.select()
                }
            }, 100)
        }
    }, [isOpen, currentNote])

    if (!isOpen || positions.length === 0) return null

    const isSingle = positions.length === 1
    const singlePos = positions[0]

    const handleQuickNoteClick = (quickNote: string) => {
        if (!note.trim()) {
            setNote(quickNote)
        } else if (!note.includes(quickNote)) {
            setNote(prev => `${prev.trim()}; ${quickNote}`)
        }
        textareaRef.current?.focus()
    }

    const handleSubmit = (e?: React.FormEvent) => {
        if (e) e.preventDefault()
        onConfirm(note.trim())
        onClose()
    }

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || !e.shiftKey)) {
            e.preventDefault()
            handleSubmit()
        } else if (e.key === 'Escape') {
            e.preventDefault()
            onClose()
        }
    }

    return (
        <div
            className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-sky-50/70 dark:bg-sky-950/20">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-sky-600 text-white flex items-center justify-center shadow-md shadow-sky-600/20 shrink-0">
                            <StickyNote size={20} />
                        </div>
                        <div>
                            <h3 className="font-bold text-slate-800 dark:text-slate-100 text-base leading-tight">
                                {hasExistingNote ? 'Cập nhật ghi chú vị trí' : 'Ghi chú vị trí trống'}
                            </h3>
                            <p className="text-xs text-sky-700/80 dark:text-sky-400/80 mt-0.5 font-medium">
                                {isSingle ? `Vị trí: ${singlePos.code}` : `Áp dụng cho ${positions.length} vị trí trống`}
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                        title="Đóng (Esc)"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Body */}
                <div className="p-5 space-y-4">
                    {skippedOccupiedCount > 0 && (
                        <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                            <AlertCircle size={15} className="shrink-0 mt-0.5 text-amber-600" />
                            <span>
                                Đã bỏ qua <strong>{skippedOccupiedCount}</strong> vị trí đang có hàng. Ghi chú vị trí chỉ áp dụng cho ô trống.
                            </span>
                        </div>
                    )}

                    {/* Position Information */}
                    {isSingle ? (
                        <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 rounded-xl p-3 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between">
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                                Mã ô: <span className="text-sky-600 dark:text-sky-400 font-bold font-mono">{singlePos.code}</span>
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 font-semibold text-[11px]">
                                Vị trí trống
                            </span>
                        </div>
                    ) : (
                        <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 rounded-xl p-3">
                            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                Danh sách {positions.length} vị trí trống áp dụng:
                            </div>
                            <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto pr-1">
                                {positions.map(p => (
                                    <span
                                        key={p.id}
                                        className="px-2 py-0.5 text-[11px] font-bold font-mono bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-md text-slate-700 dark:text-slate-200"
                                    >
                                        {p.code}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Note input */}
                    <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                            Nội dung ghi chú vị trí:
                        </label>
                        <textarea
                            ref={textareaRef}
                            value={note}
                            onChange={e => setNote(e.target.value)}
                            onKeyDown={handleKeyDown}
                            rows={3}
                            placeholder="Nhập ghi chú cho ô trống (ví dụ: Chừa lối đi, Kệ hư, Quạt dàn lạnh, Để pallet rỗng...)"
                            className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-sky-500 focus:border-transparent text-slate-800 dark:text-slate-100 placeholder-slate-400 resize-none transition shadow-xs"
                        />
                        <p className="text-[11px] text-slate-400 dark:text-slate-500 flex items-center gap-1">
                            <AlertCircle size={12} className="shrink-0" />
                            Ghi chú hiển thị trên sơ đồ khi ô không có hàng, khi in sơ đồ, Excel dạng lưới (kèm vị trí ngắn A2, B2...) và cột Ghi chú Excel dạng bảng.
                        </p>
                    </div>

                    {/* Quick Notes Chips */}
                    <div className="space-y-1.5">
                        <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            Gợi ý nhanh (bấm để chèn):
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                            {QUICK_POSITION_NOTES.map(item => (
                                <button
                                    key={item}
                                    type="button"
                                    onClick={() => handleQuickNoteClick(item)}
                                    className="px-2.5 py-1 text-xs bg-slate-100 dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-sky-950/60 hover:text-sky-800 dark:hover:text-sky-300 text-slate-700 dark:text-slate-300 rounded-lg transition-colors border border-slate-200 dark:border-slate-700 cursor-pointer text-left active:scale-95"
                                >
                                    {item}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Footer Actions */}
                <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 flex items-center justify-between gap-2">
                    <div>
                        {hasExistingNote && onRemove && (
                            <button
                                type="button"
                                onClick={() => {
                                    onRemove()
                                    onClose()
                                }}
                                className="px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                                title="Xóa ghi chú của vị trí này"
                            >
                                <Trash2 size={14} />
                                <span>Xóa ghi chú</span>
                            </button>
                        )}
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition cursor-pointer"
                        >
                            Hủy
                        </button>
                        <button
                            type="button"
                            onClick={() => handleSubmit()}
                            className="px-4 py-2 text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white rounded-xl shadow-md shadow-sky-600/20 active:scale-95 transition flex items-center gap-1.5 cursor-pointer"
                        >
                            <Check size={15} />
                            <span>Lưu ghi chú</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}
