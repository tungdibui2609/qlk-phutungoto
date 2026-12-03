'use client'

import React, { useMemo } from 'react'
import { AlertTriangle, Calendar, Clock, Layers, X } from 'lucide-react'
import { isLineInSubShift, toTimestampMs } from './utils'

interface EditSubShiftModalProps {
    editingSubShift: any | null
    fromTimeInput: string
    setFromTimeInput: (v: string) => void
    toTimeInput: string
    setToTimeInput: (v: string) => void
    notesInput: string
    setNotesInput: (v: string) => void
    shiftLinesWithSubShift: boolean
    setShiftLinesWithSubShift: (v: boolean) => void
    saving: boolean
    subShifts: any[]
    allJobJournals: any[]
    onClose: () => void
    onSave: () => void
}

/** Modal chỉnh sửa mốc ngày giờ (from_time → to_time) và ghi chú của 1 Lần chốt ca tạm. */
export default function EditSubShiftModal({
    editingSubShift,
    fromTimeInput,
    setFromTimeInput,
    toTimeInput,
    setToTimeInput,
    notesInput,
    setNotesInput,
    shiftLinesWithSubShift,
    setShiftLinesWithSubShift,
    saving,
    subShifts,
    allJobJournals,
    onClose,
    onSave,
}: EditSubShiftModalProps) {
    const subIndex = useMemo(() => {
        if (!editingSubShift) return -1
        return subShifts.findIndex(s => s.id === editingSubShift.id)
    }, [editingSubShift, subShifts])

    // Các dòng hiện đang thuộc đợt này (theo mốc thời gian cũ trước khi chỉnh)
    const currentLines = useMemo(() => {
        if (!editingSubShift || subIndex < 0) return []
        return allJobJournals.filter(l => isLineInSubShift(l.sent_at, subShifts, subIndex))
    }, [editingSubShift, subIndex, subShifts, allJobJournals])

    const currentDatePart = useMemo(() => {
        if (!fromTimeInput || !fromTimeInput.includes('T')) return ''
        return fromTimeInput.split('T')[0]
    }, [fromTimeInput])

    const handleQuickChangeDate = (newDate: string) => {
        if (!newDate) return
        if (fromTimeInput && fromTimeInput.includes('T')) {
            const timePart = fromTimeInput.split('T')[1]
            setFromTimeInput(`${newDate}T${timePart}`)
        }
        if (toTimeInput && toTimeInput.includes('T')) {
            const timePart = toTimeInput.split('T')[1]
            setToTimeInput(`${newDate}T${timePart}`)
        }
    }

    const previewStats = useMemo(() => {
        if (!editingSubShift || !fromTimeInput || !toTimeInput) return null
        const fromDate = new Date(fromTimeInput)
        const toDate = new Date(toTimeInput)
        if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) return null
        const fromMs = fromDate.getTime()
        const toMs = toDate.getTime()
        if (toMs < fromMs) return { invalid: true as const, beforePrev: false, count: 0, totalIn: 0, totalOut: 0 }

        const prevSub = subIndex > 0 ? subShifts[subIndex - 1] : null
        const prevToMs = prevSub ? toTimestampMs(prevSub.to_time) : 0
        const beforePrev = subIndex > 0 && toMs <= prevToMs

        const matched = shiftLinesWithSubShift
            ? currentLines
            : allJobJournals.filter(l => {
                  const lineMs = toTimestampMs(l.sent_at)
                  return subIndex === 0
                      ? lineMs >= fromMs && lineMs <= toMs
                      : lineMs > prevToMs && lineMs <= toMs
              })

        const totalIn = matched
            .filter(l => l.to_department === 'Kho')
            .reduce((s, l) => s + (Number(l.quantity_sent) || 0), 0)
        const totalOut = matched
            .filter(l => l.to_department !== 'Kho')
            .reduce((s, l) => s + (Number(l.quantity_sent) || 0), 0)

        return {
            invalid: false as const,
            beforePrev,
            prevSubNumber: prevSub?.sub_shift_number,
            count: matched.length,
            totalIn,
            totalOut,
        }
    }, [editingSubShift, fromTimeInput, toTimeInput, subIndex, subShifts, allJobJournals, shiftLinesWithSubShift, currentLines])

    if (!editingSubShift) return null

    return (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border-t sm:border border-stone-200 dark:border-zinc-800 animate-in fade-in slide-in-from-bottom-6 sm:zoom-in-95 duration-200 max-h-[92vh] flex flex-col">
                <div className="w-12 h-1.5 bg-stone-300 dark:bg-zinc-700 rounded-full mx-auto mb-3 sm:hidden shrink-0" />

                <div className="flex items-center justify-between pb-3 border-b border-stone-200 dark:border-zinc-800 mb-3 shrink-0">
                    <div className="flex items-center gap-2">
                        <div className="p-2 bg-amber-50 dark:bg-amber-950/60 text-amber-600 rounded-xl">
                            <Layers className="w-4 h-4" />
                        </div>
                        <div>
                            <h3 className="font-bold text-base text-stone-900 dark:text-white">
                                Chỉnh Thời Gian Đợt #{editingSubShift.sub_shift_number}
                            </h3>
                            <p className="text-xs text-stone-400">
                                Hiện có {currentLines.length} dòng số liệu trong đợt này
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="text-stone-400 hover:text-stone-600 p-1 rounded-lg"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="space-y-3.5 overflow-y-auto flex-1 pr-0.5">
                    {/* Đổi nhanh ngày (giữ nguyên giờ:phút:giây của cả đầu và cuối đợt) */}
                    <div className="p-3 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200/70 dark:border-indigo-900/50">
                        <label className="text-xs font-bold text-indigo-700 dark:text-indigo-300 mb-1 flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5" />
                            <span>Đổi nhanh ngày của đợt (giữ nguyên giờ)</span>
                        </label>
                        <input
                            type="date"
                            value={currentDatePart}
                            onChange={e => handleQuickChangeDate(e.target.value)}
                            className="w-full text-xs font-semibold p-2 bg-white dark:bg-zinc-800 border border-indigo-200 dark:border-indigo-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                    </div>

                    <div>
                        <label className="text-xs font-semibold text-stone-600 dark:text-stone-300 mb-1 flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-emerald-500" />
                            <span>Từ ngày giờ</span>
                        </label>
                        <input
                            type="datetime-local"
                            step="1"
                            value={fromTimeInput}
                            onChange={e => setFromTimeInput(e.target.value)}
                            className="w-full text-xs font-semibold p-2.5 bg-white dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                    </div>

                    <div>
                        <label className="text-xs font-semibold text-stone-600 dark:text-stone-300 mb-1 flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-amber-500" />
                            <span>Đến ngày giờ (mốc chốt đợt)</span>
                        </label>
                        <input
                            type="datetime-local"
                            step="1"
                            value={toTimeInput}
                            onChange={e => setToTimeInput(e.target.value)}
                            className="w-full text-xs font-semibold p-2.5 bg-white dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                    </div>

                    {/* Tùy chọn tự động dời ngày giờ của toàn bộ dòng trong đợt */}
                    {currentLines.length > 0 && (
                        <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/50 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={shiftLinesWithSubShift}
                                onChange={e => setShiftLinesWithSubShift(e.target.checked)}
                                className="mt-0.5 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
                            />
                            <div className="text-[11px] leading-snug text-stone-700 dark:text-stone-200">
                                <div className="font-bold text-emerald-800 dark:text-emerald-300">
                                    Dời ngày giờ cho cả {currentLines.length} dòng bên trong đợt
                                </div>
                                <div className="text-stone-500 dark:text-stone-400 mt-0.5">
                                    Giữ nguyên toàn bộ sản phẩm thuộc đợt #{editingSubShift.sub_shift_number}, không bị rơi sang đợt khác khi lùi/tiến ngày.
                                </div>
                            </div>
                        </label>
                    )}

                    {previewStats && (
                        <div
                            className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                                previewStats.invalid || previewStats.beforePrev
                                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                                    : 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/50 text-stone-700 dark:text-stone-200'
                            }`}
                        >
                            {previewStats.invalid ? (
                                <span className="font-semibold">
                                    Mốc &quot;Đến ngày giờ&quot; phải lớn hơn hoặc bằng &quot;Từ ngày giờ&quot;.
                                </span>
                            ) : (
                                <>
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <span>
                                            {shiftLinesWithSubShift && currentLines.length > 0
                                                ? 'Giữ nguyên trong đợt:'
                                                : 'Dự kiến gom theo mốc mới:'}{' '}
                                            <strong>{previewStats.count} đợt</strong>
                                        </span>
                                        <span className="font-bold">
                                            <span className="text-emerald-600">+{previewStats.totalIn}</span>
                                            <span className="mx-1 text-stone-400">|</span>
                                            <span className="text-rose-600">-{previewStats.totalOut}</span>
                                        </span>
                                    </div>
                                    {previewStats.beforePrev && (
                                        <div className="flex items-start gap-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300 pt-1 border-t border-rose-200/60 dark:border-rose-800/60">
                                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                            <span>
                                                Mốc chốt đợt #{editingSubShift.sub_shift_number} đang sớm hơn đợt #{previewStats.prevSubNumber}. Nên chỉnh lùi từ Đợt #1 trước theo đúng thứ tự!
                                            </span>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    )}

                    <div>
                        <label className="block text-xs font-semibold text-stone-500 mb-1">
                            Ghi chú đợt chốt tạm
                        </label>
                        <input
                            type="text"
                            value={notesInput}
                            onChange={e => setNotesInput(e.target.value)}
                            placeholder="Ghi chú lần chốt ca tạm (nếu có)..."
                            className="w-full text-xs p-3 sm:p-2.5 bg-white dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-3 mt-3 border-t border-stone-100 dark:border-zinc-800 shrink-0">
                    <button
                        type="button"
                        onClick={onClose}
                        className="h-11 sm:h-9 px-4 text-xs font-semibold text-stone-600 hover:bg-stone-100 dark:hover:bg-zinc-800 rounded-xl flex items-center justify-center"
                    >
                        Hủy
                    </button>
                    <button
                        type="button"
                        disabled={saving || Boolean(previewStats?.invalid)}
                        onClick={onSave}
                        className="h-11 sm:h-9 px-5 text-xs font-bold bg-amber-600 hover:bg-amber-700 active:scale-95 text-white rounded-xl shadow-md transition disabled:opacity-50 flex items-center justify-center"
                    >
                        {saving ? 'Đang lưu...' : 'Lưu Mốc Đợt'}
                    </button>
                </div>
            </div>
        </div>
    )
}
