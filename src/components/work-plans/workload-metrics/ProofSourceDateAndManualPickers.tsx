'use client'

import React from 'react'
import Link from 'next/link'
import { ExternalLink, Check, Loader2, Calendar } from 'lucide-react'
import { WorkloadMetrics, LinkedLotDateSummary, LinkedApprovedAssignmentSummary, DailyFluctuationScope, LinkedDailyFluctuationSummary, OperationHistoryGroup, LinkedOperationHistorySummary, formatVNDateSlash } from '../types'
import type { ProofSourceTab } from './helpers'

interface ProofSourceDateAndManualPickersProps {
    activeSourceTab: ProofSourceTab
    value: WorkloadMetrics
    isStatistics: boolean
    quickDatePills: { date: string; label: string }[]
    lotDates: string[]
    lotDateInput: string
    setLotDateInput: React.Dispatch<React.SetStateAction<string>>
    handleToggleLotDate: (dateStr: string) => void
    handleAddLotDate: (dateStr: string) => void
    handleRemoveLotDate: (dateStr: string) => void
    loadingLotSummaries: boolean
    lotDateSummaries: LinkedLotDateSummary[]
    handleToggleLotSummary: (summary: LinkedLotDateSummary) => void
    assignDates: string[]
    assignDateInput: string
    setAssignDateInput: React.Dispatch<React.SetStateAction<string>>
    handleToggleAssignDate: (dateStr: string) => void
    handleAddAssignDate: (dateStr: string) => void
    handleRemoveAssignDate: (dateStr: string) => void
    loadingAssignSummaries: boolean
    assignSummaries: LinkedApprovedAssignmentSummary[]
    handleToggleApprovedAssignment: (summary: LinkedApprovedAssignmentSummary) => void
    fluctDates: string[]
    fluctDateInput: string
    setFluctDateInput: React.Dispatch<React.SetStateAction<string>>
    fluctScope: DailyFluctuationScope
    setFluctScope: React.Dispatch<React.SetStateAction<DailyFluctuationScope>>
    fluctPerformerId: string
    setFluctPerformerId: React.Dispatch<React.SetStateAction<string>>
    fluctPerformers: Array<{ id: string; name: string; email: string; eventsCount: number }>
    handleToggleFluctDate: (dateStr: string) => void
    handleAddFluctDate: (dateStr: string) => void
    handleRemoveFluctDate: (dateStr: string) => void
    loadingFluctSummaries: boolean
    fluctSummaries: LinkedDailyFluctuationSummary[]
    handleToggleDailyFluctuation: (summary: LinkedDailyFluctuationSummary) => void
    opHistDates: string[]
    opHistDateInput: string
    setOpHistDateInput: React.Dispatch<React.SetStateAction<string>>
    opHistGroup: OperationHistoryGroup
    setOpHistGroup: React.Dispatch<React.SetStateAction<OperationHistoryGroup>>
    opHistPerformerId: string
    setOpHistPerformerId: React.Dispatch<React.SetStateAction<string>>
    opHistPerformers: Array<{ id: string; name: string; email: string; count: number }>
    handleToggleOpHistDate: (dateStr: string) => void
    handleAddOpHistDate: (dateStr: string) => void
    handleRemoveOpHistDate: (dateStr: string) => void
    loadingOpHistSummaries: boolean
    opHistSummaries: LinkedOperationHistorySummary[]
    handleToggleOperationHistory: (summary: LinkedOperationHistorySummary) => void
    manualMetricInputs: React.ReactNode
}

export function ProofSourceDateAndManualPickers({
    activeSourceTab,
    value,
    isStatistics,
    quickDatePills,
    lotDates,
    lotDateInput,
    setLotDateInput,
    handleToggleLotDate,
    handleAddLotDate,
    handleRemoveLotDate,
    loadingLotSummaries,
    lotDateSummaries,
    handleToggleLotSummary,
    assignDates,
    assignDateInput,
    setAssignDateInput,
    handleToggleAssignDate,
    handleAddAssignDate,
    handleRemoveAssignDate,
    loadingAssignSummaries,
    assignSummaries,
    handleToggleApprovedAssignment,
    fluctDates,
    fluctDateInput,
    setFluctDateInput,
    fluctScope,
    setFluctScope,
    fluctPerformerId,
    setFluctPerformerId,
    fluctPerformers,
    handleToggleFluctDate,
    handleAddFluctDate,
    handleRemoveFluctDate,
    loadingFluctSummaries,
    fluctSummaries,
    handleToggleDailyFluctuation,
    opHistDates,
    opHistDateInput,
    setOpHistDateInput,
    opHistGroup,
    setOpHistGroup,
    opHistPerformerId,
    setOpHistPerformerId,
    opHistPerformers,
    handleToggleOpHistDate,
    handleAddOpHistDate,
    handleRemoveOpHistDate,
    loadingOpHistSummaries,
    opHistSummaries,
    handleToggleOperationHistory,
    manualMetricInputs,
}: ProofSourceDateAndManualPickersProps) {
    return (
        <>
            {/* TAB 4: LOTs Created by Date Picker (/warehouses/lots) - Supports Selecting Arbitrary Multiple Dates */}
            {activeSourceTab === 'lots_by_date' && (() => {
                const isMulti = lotDates.length > 1
                const rangeItems = lotDateSummaries.filter(s => s.created_date.includes(','))
                const dailyItems = lotDateSummaries.filter(s => !s.created_date.includes(','))

                const renderLotCard = (sum: LinkedLotDateSummary) => {
                    const isSelected = (value.linked_lot_summaries || []).some(
                        s => s.id === sum.id
                    )
                    const isCombined = sum.created_date.includes(',')
                    return (
                        <div
                            key={sum.id}
                            onClick={() => handleToggleLotSummary(sum)}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-all text-xs ${isSelected
                                ? 'bg-teal-50 border-teal-400 text-teal-950 ring-1 ring-teal-400 shadow-2xs'
                                : 'bg-white hover:bg-stone-50 border-stone-200 text-stone-800'
                                }`}
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                    className={`w-4 h-4 rounded-sm border flex items-center justify-center shrink-0 ${isSelected
                                        ? 'bg-teal-600 border-teal-600 text-white'
                                        : 'border-stone-300 bg-white'
                                        }`}
                                >
                                    {isSelected && <Check size={11} />}
                                </div>
                                <div className="truncate">
                                    <div className="font-extrabold flex items-center gap-1.5 text-teal-950">
                                        <span>📚 {isCombined ? `Gộp cả đợt (${sum.date_label || 'nhiều ngày'})` : `Ngày ${sum.date_label || formatVNDateSlash(sum.created_date)}`}</span>
                                        <span className="text-[10px] font-black px-1.5 py-0.2 rounded bg-teal-100 text-teal-800">
                                            Số tổng
                                        </span>
                                    </div>
                                    <div className="text-[10px] text-stone-400">
                                        Toàn bộ các kho cộng dồn
                                    </div>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <span className="px-2 py-0.5 rounded-md bg-teal-100/90 text-teal-900 font-black">
                                    🏷️ {sum.lots_count} LOT
                                </span>
                                {sum.assigned_positions_count > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-800 font-bold text-[10px]">
                                        📍 {sum.assigned_positions_count} vị trí
                                    </span>
                                )}
                                {(sum.packages_count ?? 0) > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold text-[10px]">
                                        📦 {sum.packages_count?.toLocaleString('vi-VN')} {sum.package_unit || 'Thùng'}
                                    </span>
                                )}
                                {sum.estimated_weight_kg && sum.estimated_weight_kg > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[10px]">
                                        ⚖️ {sum.estimated_weight_kg.toLocaleString('vi-VN')} kg
                                    </span>
                                )}
                            </div>
                        </div>
                    )
                }

                return (
                    <div className="bg-white rounded-xl border border-teal-200 p-3 space-y-3 shadow-xs">
                        <div className="flex items-center justify-between pb-1 border-b border-teal-100">
                            <div className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-teal-600"></span>
                                <span className="text-xs font-black text-teal-950 uppercase tracking-wider">
                                    📚 Bảng chọn: Số LOT tạo theo ngày (/warehouses/lots)
                                </span>
                            </div>
                        </div>

                        {/* Header & Date Selector Bar */}
                        <div className="space-y-2 pb-1 border-b border-stone-100">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
                                    <Calendar size={14} className="text-teal-600" />
                                    <span>Tùy chọn các ngày tạo LOT (Chọn nhiều ngày bất kỳ):</span>
                                </div>

                                <Link
                                    href="/warehouses/lots"
                                    target="_blank"
                                    className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-700 text-xs font-bold inline-flex items-center gap-1 shrink-0"
                                >
                                    Mở /warehouses/lots <ExternalLink size={11} />
                                </Link>
                            </div>

                            {/* Quick Toggle Pills */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-bold text-stone-500 mr-0.5">Bấm chọn nhanh:</span>
                                {quickDatePills.map(p => {
                                    const isSelected = lotDates.includes(p.date)
                                    return (
                                        <button
                                            key={p.date}
                                            type="button"
                                            onClick={() => handleToggleLotDate(p.date)}
                                            className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold border transition-all inline-flex items-center gap-1 ${isSelected
                                                ? 'bg-teal-600 text-white border-teal-600 shadow-2xs'
                                                : 'bg-white hover:bg-stone-50 text-stone-700 border-stone-200'
                                                }`}
                                        >
                                            {isSelected && <Check size={11} />}
                                            <span>{p.label}</span>
                                        </button>
                                    )
                                })}
                            </div>

                            {/* Active Dates Chips & Date Input Adder */}
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] font-bold text-stone-600">
                                        Đã chọn ({lotDates.length} ngày):
                                    </span>
                                    {[...lotDates].sort().map(d => (
                                        <span
                                            key={d}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 text-teal-900 border border-teal-200 text-xs font-black"
                                        >
                                            <span>{formatVNDateSlash(d)}</span>
                                            {lotDates.length > 1 && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveLotDate(d)}
                                                    className="text-teal-400 hover:text-rose-600 font-bold ml-0.5"
                                                    title="Bỏ ngày này"
                                                >
                                                    ✕
                                                </button>
                                            )}
                                        </span>
                                    ))}
                                </div>

                                <div className="flex items-center gap-1 ml-auto">
                                    <input
                                        type="date"
                                        value={lotDateInput}
                                        onChange={e => setLotDateInput(e.target.value)}
                                        className="px-2 py-0.5 rounded border border-stone-200 text-xs font-bold text-stone-800 outline-hidden focus:border-teal-500 bg-white"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => handleAddLotDate(lotDateInput)}
                                        className="px-2.5 py-0.5 rounded bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-2xs transition-colors"
                                    >
                                        + Thêm ngày
                                    </button>
                                </div>
                            </div>
                        </div>

                        {loadingLotSummaries ? (
                            <div className="py-5 text-center text-xs text-stone-500 flex items-center justify-center gap-2">
                                <Loader2 size={15} className="animate-spin text-teal-600" />
                                Đang thống kê số LOT tạo cho {lotDates.length} ngày đã chọn...
                            </div>
                        ) : lotDateSummaries.length === 0 ? (
                            <div className="py-4 text-center text-xs text-stone-500">
                                Không có LOT nào được tạo trong các ngày đã chọn ở phân hệ này.
                            </div>
                        ) : isMulti ? (
                            <div className="space-y-3">
                                {rangeItems.length > 0 && (
                                    <div className="p-2.5 rounded-xl bg-teal-50/60 border border-teal-200/80 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[11px] font-extrabold text-teal-900 uppercase flex items-center gap-1.5">
                                                <span>
                                                    📊 Gộp toàn bộ {lotDates.length} ngày đã chọn ({[...lotDates].sort().map(d => formatVNDateSlash(d).slice(0, 5)).join(' & ')})
                                                </span>
                                            </span>
                                            <span className="text-[10px] text-teal-700 font-semibold bg-teal-100/70 px-2 py-0.5 rounded-full">
                                                Chọn nhanh cả đợt
                                            </span>
                                        </div>
                                        <div className="space-y-2">
                                            {rangeItems.map(sum => renderLotCard(sum))}
                                        </div>
                                    </div>
                                )}

                                {dailyItems.length > 0 && (
                                    <div className="space-y-1.5 pt-1">
                                        <div className="text-[11px] font-extrabold uppercase text-stone-600 flex items-center gap-1">
                                            <Calendar size={12} className="text-teal-600" />
                                            <span>Số tổng theo từng ngày (Tích chọn để cộng dồn):</span>
                                        </div>
                                        <div className="space-y-2">
                                            {dailyItems.map(sum => renderLotCard(sum))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-1.5">
                                <div className="text-[11px] text-stone-500">
                                    Số tổng LOT tạo ngày <b>{formatVNDateSlash(lotDates[0])}</b> (toàn kho):
                                </div>
                                <div className="space-y-2">
                                    {lotDateSummaries.map(sum => renderLotCard(sum))}
                                </div>
                            </div>
                        )}
                    </div>
                )
            })()}

            {/* TAB 5: Approved Assignments Picker (/production-lot/assignments) - Supports Selecting Arbitrary Multiple Dates */}
            {activeSourceTab === 'approved_assignments' && (() => {
                const isMulti = assignDates.length > 1
                const rangeItems = assignSummaries.filter(s => s.action_date.includes(','))
                const dailyItems = assignSummaries.filter(s => !s.action_date.includes(','))

                const renderAssignCard = (sum: LinkedApprovedAssignmentSummary) => {
                    const isSelected = (value.linked_approved_assignments || []).some(
                        s => s.id === sum.id
                    )
                    const isCombined = sum.action_date.includes(',')
                    return (
                        <div
                            key={sum.id}
                            onClick={() => handleToggleApprovedAssignment(sum)}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-all text-xs ${isSelected
                                ? 'bg-blue-50 border-blue-400 text-blue-950 ring-1 ring-blue-400 shadow-2xs'
                                : 'bg-white hover:bg-stone-50 border-stone-200 text-stone-800'
                                }`}
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                    className={`w-4 h-4 rounded-sm border flex items-center justify-center shrink-0 ${isSelected
                                        ? 'bg-blue-600 border-blue-600 text-white'
                                        : 'border-stone-300 bg-white'
                                        }`}
                                >
                                    {isSelected && <Check size={11} />}
                                </div>
                                <div className="truncate">
                                    <div className="font-extrabold flex items-center gap-1.5 text-blue-950">
                                        <span>🚜 {isCombined ? `Gộp cả đợt (${sum.date_label || 'nhiều ngày'})` : `Ngày ${sum.date_label || formatVNDateSlash(sum.action_date)}`}</span>
                                        <span className="text-[10px] font-black px-1.5 py-0.2 rounded bg-blue-100 text-blue-800">
                                            Số tổng
                                        </span>
                                    </div>
                                    <div className="text-[10px] text-stone-400">
                                        Toàn bộ các kho cộng dồn
                                    </div>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <span className="px-2 py-0.5 rounded-md bg-blue-100/90 text-blue-900 font-black">
                                    📍 {sum.approved_count} vị trí
                                </span>
                                <span className="px-1.5 py-0.5 rounded-md bg-stone-50 border border-stone-200 text-stone-700 font-bold text-[10px]">
                                    🏷️ {sum.lots_count} LOT
                                </span>
                                {(sum.packages_count ?? 0) > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold text-[10px]">
                                        📦 {sum.packages_count?.toLocaleString('vi-VN')} {sum.package_unit || 'Thùng'}
                                    </span>
                                )}
                                {sum.estimated_weight_kg && sum.estimated_weight_kg > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[10px]">
                                        ⚖️ {sum.estimated_weight_kg.toLocaleString('vi-VN')} kg
                                    </span>
                                )}
                            </div>
                        </div>
                    )
                }

                return (
                    <div className="bg-white rounded-xl border border-blue-200 p-3 space-y-3 shadow-xs">
                        <div className="flex items-center justify-between pb-1 border-b border-blue-100">
                            <div className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-blue-600"></span>
                                <span className="text-xs font-black text-blue-950 uppercase tracking-wider">
                                    🚜 Bảng chọn: Duyệt gán vị trí xe nâng (/production-lot/assignments)
                                </span>
                            </div>
                        </div>

                        {/* Header & Date Selector Bar */}
                        <div className="space-y-2 pb-1 border-b border-stone-100">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
                                    <Calendar size={14} className="text-blue-600" />
                                    <span>Tùy chọn các ngày duyệt lên kệ (Chọn nhiều ngày bất kỳ):</span>
                                </div>

                                <Link
                                    href="/production-lot/assignments"
                                    target="_blank"
                                    className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold inline-flex items-center gap-1 shrink-0"
                                >
                                    Mở /production-lot/assignments <ExternalLink size={11} />
                                </Link>
                            </div>

                            {/* Quick Toggle Pills */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-bold text-stone-500 mr-0.5">Bấm chọn nhanh:</span>
                                {quickDatePills.map(p => {
                                    const isSelected = assignDates.includes(p.date)
                                    return (
                                        <button
                                            key={p.date}
                                            type="button"
                                            onClick={() => handleToggleAssignDate(p.date)}
                                            className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold border transition-all inline-flex items-center gap-1 ${isSelected
                                                ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                                                : 'bg-white hover:bg-stone-50 text-stone-700 border-stone-200'
                                                }`}
                                        >
                                            {isSelected && <Check size={11} />}
                                            <span>{p.label}</span>
                                        </button>
                                    )
                                })}
                            </div>

                            {/* Active Dates Chips & Date Input Adder */}
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] font-bold text-stone-600">
                                        Đã chọn ({assignDates.length} ngày):
                                    </span>
                                    {[...assignDates].sort().map(d => (
                                        <span
                                            key={d}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-900 border border-blue-200 text-xs font-black"
                                        >
                                            <span>{formatVNDateSlash(d)}</span>
                                            {assignDates.length > 1 && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveAssignDate(d)}
                                                    className="text-blue-400 hover:text-rose-600 font-bold ml-0.5"
                                                    title="Bỏ ngày này"
                                                >
                                                    ✕
                                                </button>
                                            )}
                                        </span>
                                    ))}
                                </div>

                                <div className="flex items-center gap-1 ml-auto">
                                    <input
                                        type="date"
                                        value={assignDateInput}
                                        onChange={e => setAssignDateInput(e.target.value)}
                                        className="px-2 py-0.5 rounded border border-stone-200 text-xs font-bold text-stone-800 outline-hidden focus:border-blue-500 bg-white"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => handleAddAssignDate(assignDateInput)}
                                        className="px-2.5 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-2xs transition-colors"
                                    >
                                        + Thêm ngày
                                    </button>
                                </div>
                            </div>
                        </div>

                        {loadingAssignSummaries ? (
                            <div className="py-5 text-center text-xs text-stone-500 flex items-center justify-center gap-2">
                                <Loader2 size={15} className="animate-spin text-blue-600" />
                                Đang tổng hợp vị trí xe nâng cho {assignDates.length} ngày đã chọn...
                            </div>
                        ) : assignSummaries.length === 0 ? (
                            <div className="py-4 text-center text-xs text-stone-500">
                                Không có bản ghi gán vị trí nào được duyệt trong các ngày đã chọn ở phân hệ này.
                            </div>
                        ) : isMulti ? (
                            <div className="space-y-3">
                                {rangeItems.length > 0 && (
                                    <div className="p-2.5 rounded-xl bg-blue-50/60 border border-blue-200/80 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[11px] font-extrabold text-blue-900 uppercase flex items-center gap-1.5">
                                                <span>
                                                    📊 Gộp toàn bộ {assignDates.length} ngày đã chọn ({[...assignDates].sort().map(d => formatVNDateSlash(d).slice(0, 5)).join(' & ')})
                                                </span>
                                            </span>
                                            <span className="text-[10px] text-blue-700 font-semibold bg-blue-100/70 px-2 py-0.5 rounded-full">
                                                Chọn nhanh cả đợt
                                            </span>
                                        </div>
                                        <div className="space-y-2">
                                            {rangeItems.map(sum => renderAssignCard(sum))}
                                        </div>
                                    </div>
                                )}

                                {dailyItems.length > 0 && (
                                    <div className="space-y-1.5 pt-1">
                                        <div className="text-[11px] font-extrabold uppercase text-stone-600 flex items-center gap-1">
                                            <Calendar size={12} className="text-blue-600" />
                                            <span>Số tổng theo từng ngày (Tích chọn để cộng dồn):</span>
                                        </div>
                                        <div className="space-y-2">
                                            {dailyItems.map(sum => renderAssignCard(sum))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-1.5">
                                <div className="text-[11px] text-stone-500">
                                    Số tổng vị trí xe nâng đã đưa lên kệ ngày <b>{formatVNDateSlash(assignDates[0])}</b> (toàn kho):
                                </div>
                                <div className="space-y-2">
                                    {assignSummaries.map(sum => renderAssignCard(sum))}
                                </div>
                            </div>
                        )}
                    </div>
                )
            })()}

            {/* TAB 6: Daily Fluctuation Picker (/reports/lot-history) - Supports Arbitrary Dates & Scope Filter */}
            {activeSourceTab === 'daily_fluctuation' && (() => {
                const isMulti = fluctDates.length > 1
                const rangeItems = fluctSummaries.filter(s => s.action_date.includes(','))
                const dailyItems = fluctSummaries.filter(s => !s.action_date.includes(','))

                const scopeOptions: { value: DailyFluctuationScope; label: string; hint: string }[] = [
                    { value: 'all', label: 'Mọi biến động', hint: 'Tổng hợp tất cả biến động trong ngày' },
                    { value: 'position', label: 'Thay đổi vị trí', hint: 'Xếp vào, gỡ ra, đổi LOT tại vị trí' },
                    { value: 'increase', label: 'Tăng / Nhập', hint: 'Tạo LOT mới & bỏ thêm số lượng' },
                    { value: 'decrease', label: 'Giảm / Xuất / Xóa', hint: 'Bớt số lượng, xuất bán, xóa LOT' },
                ]

                const renderFluctCard = (sum: LinkedDailyFluctuationSummary) => {
                    const isSelected = (value.linked_daily_fluctuations || []).some(
                        s => s.id === sum.id
                    )
                    const isCombined = sum.action_date.includes(',')
                    return (
                        <div
                            key={sum.id}
                            onClick={() => handleToggleDailyFluctuation(sum)}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-all text-xs ${isSelected
                                ? 'bg-orange-50 border-orange-400 text-orange-950 ring-1 ring-orange-400 shadow-2xs'
                                : 'bg-white hover:bg-stone-50 border-stone-200 text-stone-800'
                                }`}
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                    className={`w-4 h-4 rounded-sm border flex items-center justify-center shrink-0 ${isSelected
                                        ? 'bg-orange-600 border-orange-600 text-white'
                                        : 'border-stone-300 bg-white'
                                        }`}
                                >
                                    {isSelected && <Check size={11} />}
                                </div>
                                <div className="truncate">
                                    <div className="font-extrabold flex items-center flex-wrap gap-1.5 text-orange-950">
                                        <span>📈 {isCombined ? `Gộp cả đợt (${sum.date_label || 'nhiều ngày'})` : `Ngày ${sum.date_label || formatVNDateSlash(sum.action_date)}`}</span>
                                        <span className="text-[10px] font-black px-1.5 py-0.2 rounded bg-orange-100 text-orange-800">
                                            {sum.scope_label}
                                        </span>
                                        {sum.performer_name && (
                                            <span className="text-[10px] font-black px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 border border-amber-300">
                                                👤 {sum.performer_name}
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-[10px] text-stone-400">
                                        Nguồn: Biến động LOT theo ngày (/reports/lot-history)
                                    </div>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <span className="px-2 py-0.5 rounded-md bg-orange-100/90 text-orange-900 font-black">
                                    ⚡ {sum.events_count} lượt
                                </span>
                                {sum.positions_count > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-800 font-bold text-[10px]">
                                        📍 {sum.positions_count} vị trí
                                    </span>
                                )}
                                {sum.lots_count > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-stone-50 border border-stone-200 text-stone-700 font-bold text-[10px]">
                                        🏷️ {sum.lots_count} LOT
                                    </span>
                                )}
                                {(sum.packages_count ?? 0) > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold text-[10px]">
                                        📦 {sum.packages_count?.toLocaleString('vi-VN')} {sum.package_unit || 'Thùng'}
                                    </span>
                                )}
                                {sum.estimated_weight_kg && sum.estimated_weight_kg > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[10px]">
                                        ⚖️ {sum.estimated_weight_kg.toLocaleString('vi-VN')} kg
                                    </span>
                                )}
                            </div>
                        </div>
                    )
                }

                return (
                    <div className="bg-white rounded-xl border border-orange-200 p-3 space-y-3 shadow-xs">
                        <div className="flex items-center justify-between pb-1 border-b border-orange-100">
                            <div className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-orange-600"></span>
                                <span className="text-xs font-black text-orange-950 uppercase tracking-wider">
                                    📈 Bảng chọn: Biến động LOT theo ngày (/reports/lot-history)
                                </span>
                            </div>
                        </div>

                        {/* Header & Date Selector Bar */}
                        <div className="space-y-2 pb-1 border-b border-stone-100">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
                                    <Calendar size={14} className="text-orange-600" />
                                    <span>Tùy chọn các ngày biến động (Chọn nhiều ngày bất kỳ):</span>
                                </div>

                                <Link
                                    href="/reports/lot-history?tab=fluctuation"
                                    target="_blank"
                                    className="px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-700 text-xs font-bold inline-flex items-center gap-1 shrink-0"
                                >
                                    Mở /reports/lot-history <ExternalLink size={11} />
                                </Link>
                            </div>

                            {/* Scope Filter Pills */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-bold text-stone-500 mr-0.5">Nhóm biến động:</span>
                                {scopeOptions.map(opt => {
                                    const active = fluctScope === opt.value
                                    return (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => setFluctScope(opt.value)}
                                            title={opt.hint}
                                            className={`px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold border transition-all cursor-pointer ${active
                                                ? 'bg-orange-600 text-white border-orange-600 shadow-2xs'
                                                : 'bg-orange-50/40 hover:bg-orange-50 text-orange-900 border-orange-200'
                                                }`}
                                        >
                                            {opt.label}
                                        </button>
                                    )
                                })}
                            </div>

                            {/* Performer Filter Pills (Lọc riêng thao tác của từng Thủ kho / Nhân sự) */}
                            {fluctPerformers.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] font-bold text-stone-500 mr-0.5">Người thao tác:</span>
                                    <button
                                        type="button"
                                        onClick={() => setFluctPerformerId('all')}
                                        className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold border transition-all cursor-pointer ${
                                            fluctPerformerId === 'all'
                                                ? 'bg-stone-800 text-white border-stone-800 shadow-2xs'
                                                : 'bg-white hover:bg-stone-50 text-stone-700 border-stone-200'
                                        }`}
                                    >
                                        Tất cả ({fluctPerformers.length} người)
                                    </button>
                                    {fluctPerformers.map(perf => {
                                        const active = fluctPerformerId === perf.id
                                        return (
                                            <button
                                                key={perf.id}
                                                type="button"
                                                onClick={() => setFluctPerformerId(perf.id)}
                                                className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold border transition-all inline-flex items-center gap-1 cursor-pointer ${
                                                    active
                                                        ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                                                        : 'bg-amber-50/50 hover:bg-amber-50 text-amber-950 border-amber-200'
                                                }`}
                                                title={`Chỉ lấy thao tác của ${perf.name} (${perf.eventsCount} lượt trong ngày đã chọn)`}
                                            >
                                                <span>👤 {perf.name}</span>
                                                <span
                                                    className={`px-1 rounded text-[10px] ${
                                                        active ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800'
                                                    }`}
                                                >
                                                    {perf.eventsCount}
                                                </span>
                                            </button>
                                        )
                                    })}
                                </div>
                            )}

                            {/* Quick Toggle Pills */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-bold text-stone-500 mr-0.5">Bấm chọn nhanh:</span>
                                {quickDatePills.map(p => {
                                    const isSelected = fluctDates.includes(p.date)
                                    return (
                                        <button
                                            key={p.date}
                                            type="button"
                                            onClick={() => handleToggleFluctDate(p.date)}
                                            className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold border transition-all inline-flex items-center gap-1 cursor-pointer ${isSelected
                                                ? 'bg-orange-600 text-white border-orange-600 shadow-2xs'
                                                : 'bg-white hover:bg-stone-50 text-stone-700 border-stone-200'
                                                }`}
                                        >
                                            {isSelected && <Check size={11} />}
                                            <span>{p.label}</span>
                                        </button>
                                    )
                                })}
                            </div>

                            {/* Active Dates Chips & Date Input Adder */}
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] font-bold text-stone-600">
                                        Đã chọn ({fluctDates.length} ngày):
                                    </span>
                                    {[...fluctDates].sort().map(d => (
                                        <span
                                            key={d}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-50 text-orange-900 border border-orange-200 text-xs font-black"
                                        >
                                            <span>{formatVNDateSlash(d)}</span>
                                            {fluctDates.length > 1 && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveFluctDate(d)}
                                                    className="text-orange-400 hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
                                                    title="Bỏ ngày này"
                                                >
                                                    ✕
                                                </button>
                                            )}
                                        </span>
                                    ))}
                                </div>

                                <div className="flex items-center gap-1 ml-auto">
                                    <input
                                        type="date"
                                        value={fluctDateInput}
                                        onChange={e => setFluctDateInput(e.target.value)}
                                        className="px-2 py-0.5 rounded border border-stone-200 text-xs font-bold text-stone-800 outline-hidden focus:border-orange-500 bg-white"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => handleAddFluctDate(fluctDateInput)}
                                        className="px-2.5 py-0.5 rounded bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                                    >
                                        + Thêm ngày
                                    </button>
                                </div>
                            </div>
                        </div>

                        {loadingFluctSummaries ? (
                            <div className="py-5 text-center text-xs text-stone-500 flex items-center justify-center gap-2">
                                <Loader2 size={15} className="animate-spin text-orange-600" />
                                Đang tổng hợp biến động hàng hóa cho {fluctDates.length} ngày đã chọn...
                            </div>
                        ) : fluctSummaries.length === 0 ? (
                            <div className="py-4 text-center text-xs text-stone-500">
                                Không có biến động nào thuộc nhóm đã chọn trong các ngày này ở phân hệ hiện tại.
                            </div>
                        ) : isMulti ? (
                            <div className="space-y-3">
                                {rangeItems.length > 0 && (
                                    <div className="p-2.5 rounded-xl bg-orange-50/60 border border-orange-200/80 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[11px] font-extrabold text-orange-900 uppercase flex items-center gap-1.5">
                                                <span>
                                                    📊 Gộp toàn bộ {fluctDates.length} ngày đã chọn ({[...fluctDates].sort().map(d => formatVNDateSlash(d).slice(0, 5)).join(' & ')})
                                                </span>
                                            </span>
                                            <span className="text-[10px] text-orange-700 font-semibold bg-orange-100/70 px-2 py-0.5 rounded-full">
                                                Chọn nhanh cả đợt
                                            </span>
                                        </div>
                                        <div className="space-y-2">
                                            {rangeItems.map(sum => renderFluctCard(sum))}
                                        </div>
                                    </div>
                                )}

                                {dailyItems.length > 0 && (
                                    <div className="space-y-1.5 pt-1">
                                        <div className="text-[11px] font-extrabold uppercase text-stone-600 flex items-center gap-1">
                                            <Calendar size={12} className="text-orange-600" />
                                            <span>Số tổng theo từng ngày (Tích chọn để cộng dồn):</span>
                                        </div>
                                        <div className="space-y-2">
                                            {dailyItems.map(sum => renderFluctCard(sum))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-1.5">
                                <div className="text-[11px] text-stone-500">
                                    Biến động ngày <b>{formatVNDateSlash(fluctDates[0])}</b> (nhóm:{' '}
                                    <b>{scopeOptions.find(o => o.value === fluctScope)?.label}</b>):
                                </div>
                                <div className="space-y-2">
                                    {fluctSummaries.map(sum => renderFluctCard(sum))}
                                </div>
                            </div>
                        )}
                    </div>
                )
            })()}

            {/* TAB 7: Operation History Picker (/operation-history) */}
            {activeSourceTab === 'operation_history' && (() => {
                const isMulti = opHistDates.length > 1
                const rangeItems = opHistSummaries.filter(s => s.action_date.includes(','))
                const dailyItems = opHistSummaries.filter(s => !s.action_date.includes(','))

                const groupOptions: { value: OperationHistoryGroup; label: string; hint: string }[] = [
                    { value: 'all', label: 'Tất cả thao tác', hint: 'Tổng hợp toàn bộ 4 cột ở /operation-history' },
                    { value: 'importExport', label: 'Nhập/Xuất tạm', hint: 'inbound_orders, outbound_orders, delivery_journal' },
                    { value: 'lots', label: 'LOT (Nhập/Xuất)', hint: 'lots, lot_items' },
                    { value: 'warehouse', label: 'Thao tác trong kho', hint: 'positions, locations, warehouses, export_tasks' },
                    { value: 'others', label: 'Công việc / Khác', hint: 'Các bảng nghiệp vụ khác' },
                ]

                const renderOpHistCard = (sum: LinkedOperationHistorySummary) => {
                    const isSelected = (value.linked_operation_histories || []).some(
                        s => s.id === sum.id
                    )
                    const isCombined = sum.action_date.includes(',')
                    return (
                        <div
                            key={sum.id}
                            onClick={() => handleToggleOperationHistory(sum)}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-all text-xs ${isSelected
                                ? 'bg-green-50 border-green-400 text-green-950 ring-1 ring-green-400 shadow-2xs'
                                : 'bg-white hover:bg-stone-50 border-stone-200 text-stone-800'
                                }`}
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                    className={`w-4 h-4 rounded-sm border flex items-center justify-center shrink-0 ${isSelected
                                        ? 'bg-green-600 border-green-600 text-white'
                                        : 'border-stone-300 bg-white'
                                        }`}
                                >
                                    {isSelected && <Check size={11} />}
                                </div>
                                <div className="truncate">
                                    <div className="font-extrabold flex items-center flex-wrap gap-1.5 text-green-950">
                                        <span>🕒 {isCombined ? `Gộp cả đợt (${sum.date_label || 'nhiều ngày'})` : `Ngày ${sum.date_label || formatVNDateSlash(sum.action_date)}`}</span>
                                        <span className="text-[10px] font-black px-1.5 py-0.2 rounded bg-green-100 text-green-800">
                                            {sum.group_label}
                                        </span>
                                        {sum.performer_name && (
                                            <span className="text-[10px] font-black px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 border border-amber-300">
                                                👤 {sum.performer_name}
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-[10px] text-stone-400">
                                        Nguồn: Lịch sử thao tác (/operation-history)
                                    </div>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <span className="px-2 py-0.5 rounded-md bg-green-100/90 text-green-900 font-black">
                                    ⚡ {sum.operations_count.toLocaleString('vi-VN')} thao tác
                                </span>
                                {sum.import_export_count > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-800 font-bold text-[10px]">
                                        Nhập/Xuất: {sum.import_export_count}
                                    </span>
                                )}
                                {sum.lots_count > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-orange-50 border border-orange-200 text-orange-800 font-bold text-[10px]">
                                        LOT: {sum.lots_count}
                                    </span>
                                )}
                                {sum.warehouse_count > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 font-bold text-[10px]">
                                        Kho: {sum.warehouse_count}
                                    </span>
                                )}
                                {sum.others_count > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-stone-100 border border-stone-200 text-stone-700 font-bold text-[10px]">
                                        Khác: {sum.others_count}
                                    </span>
                                )}
                            </div>
                        </div>
                    )
                }

                return (
                    <div className="bg-white rounded-xl border border-green-200 p-3 space-y-3 shadow-xs">
                        <div className="flex items-center justify-between pb-1 border-b border-green-100">
                            <div className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-green-600"></span>
                                <span className="text-xs font-black text-green-950 uppercase tracking-wider">
                                    🕒 Bảng chọn: Lịch sử thao tác hệ thống (/operation-history)
                                </span>
                            </div>
                        </div>

                        <div className="space-y-2 pb-1 border-b border-stone-100">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
                                    <Calendar size={14} className="text-green-600" />
                                    <span>Tùy chọn các ngày thao tác (Chọn nhiều ngày bất kỳ):</span>
                                </div>

                                <Link
                                    href="/operation-history"
                                    target="_blank"
                                    className="px-2.5 py-1 rounded-lg bg-green-50 hover:bg-green-100 text-green-700 text-xs font-bold inline-flex items-center gap-1 shrink-0"
                                >
                                    Mở /operation-history <ExternalLink size={11} />
                                </Link>
                            </div>

                            {/* 4-column Group Filter Pills */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-bold text-stone-500 mr-0.5">Nhóm thao tác:</span>
                                {groupOptions.map(opt => {
                                    const active = opHistGroup === opt.value
                                    return (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => setOpHistGroup(opt.value)}
                                            title={opt.hint}
                                            className={`px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold border transition-all cursor-pointer ${active
                                                ? 'bg-green-600 text-white border-green-600 shadow-2xs'
                                                : 'bg-green-50/40 hover:bg-green-50 text-green-900 border-green-200'
                                                }`}
                                        >
                                            {opt.label}
                                        </button>
                                    )
                                })}
                            </div>

                            {/* Performer Filter Pills */}
                            {opHistPerformers.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] font-bold text-stone-500 mr-0.5">Người thao tác:</span>
                                    <button
                                        type="button"
                                        onClick={() => setOpHistPerformerId('all')}
                                        className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold border transition-all cursor-pointer ${
                                            opHistPerformerId === 'all'
                                                ? 'bg-stone-800 text-white border-stone-800 shadow-2xs'
                                                : 'bg-white hover:bg-stone-50 text-stone-700 border-stone-200'
                                        }`}
                                    >
                                        Tất cả ({opHistPerformers.length} người)
                                    </button>
                                    {opHistPerformers.map(perf => {
                                        const active = opHistPerformerId === perf.id
                                        return (
                                            <button
                                                key={perf.id}
                                                type="button"
                                                onClick={() => setOpHistPerformerId(perf.id)}
                                                className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold border transition-all inline-flex items-center gap-1 cursor-pointer ${
                                                    active
                                                        ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                                                        : 'bg-amber-50/50 hover:bg-amber-50 text-amber-950 border-amber-200'
                                                }`}
                                                title={`Chỉ lấy thao tác của ${perf.name} (${perf.count} thao tác trên /operation-history)`}
                                            >
                                                <span>👤 {perf.name}</span>
                                                <span
                                                    className={`px-1 rounded text-[10px] ${
                                                        active ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800'
                                                    }`}
                                                >
                                                    {perf.count}
                                                </span>
                                            </button>
                                        )
                                    })}
                                </div>
                            )}

                            {/* Quick Toggle Pills */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-bold text-stone-500 mr-0.5">Bấm chọn nhanh:</span>
                                {quickDatePills.map(p => {
                                    const isSelected = opHistDates.includes(p.date)
                                    return (
                                        <button
                                            key={p.date}
                                            type="button"
                                            onClick={() => handleToggleOpHistDate(p.date)}
                                            className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold border transition-all inline-flex items-center gap-1 cursor-pointer ${isSelected
                                                ? 'bg-green-600 text-white border-green-600 shadow-2xs'
                                                : 'bg-white hover:bg-stone-50 text-stone-700 border-stone-200'
                                                }`}
                                        >
                                            {isSelected && <Check size={11} />}
                                            <span>{p.label}</span>
                                        </button>
                                    )
                                })}
                            </div>

                            {/* Active Dates Chips & Date Input Adder */}
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] font-bold text-stone-600">
                                        Đã chọn ({opHistDates.length} ngày):
                                    </span>
                                    {[...opHistDates].sort().map(d => (
                                        <span
                                            key={d}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-green-50 text-green-900 border border-green-200 text-xs font-black"
                                        >
                                            <span>{formatVNDateSlash(d)}</span>
                                            {opHistDates.length > 1 && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveOpHistDate(d)}
                                                    className="text-green-400 hover:text-rose-600 font-bold ml-0.5 cursor-pointer"
                                                    title="Bỏ ngày này"
                                                >
                                                    ✕
                                                </button>
                                            )}
                                        </span>
                                    ))}
                                </div>

                                <div className="flex items-center gap-1 ml-auto">
                                    <input
                                        type="date"
                                        value={opHistDateInput}
                                        onChange={e => setOpHistDateInput(e.target.value)}
                                        className="px-2 py-0.5 rounded border border-stone-200 text-xs font-bold text-stone-800 outline-hidden focus:border-green-500 bg-white"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => handleAddOpHistDate(opHistDateInput)}
                                        className="px-2.5 py-0.5 rounded bg-green-600 hover:bg-green-700 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                                    >
                                        + Thêm ngày
                                    </button>
                                </div>
                            </div>
                        </div>

                        {loadingOpHistSummaries ? (
                            <div className="py-5 text-center text-xs text-stone-500 flex items-center justify-center gap-2">
                                <Loader2 size={15} className="animate-spin text-green-600" />
                                Đang tải lịch sử thao tác cho {opHistDates.length} ngày đã chọn...
                            </div>
                        ) : opHistSummaries.length === 0 ? (
                            <div className="py-4 text-center text-xs text-stone-500">
                                Không có thao tác nào phù hợp bộ lọc trong các ngày đã chọn.
                            </div>
                        ) : isMulti ? (
                            <div className="space-y-3">
                                {rangeItems.length > 0 && (
                                    <div className="p-2.5 rounded-xl bg-green-50/60 border border-green-200/80 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[11px] font-extrabold text-green-900 uppercase">
                                                📊 Gộp toàn bộ {opHistDates.length} ngày đã chọn
                                            </span>
                                            <span className="text-[10px] text-green-700 font-semibold bg-green-100/70 px-2 py-0.5 rounded-full">
                                                Chọn nhanh cả đợt
                                            </span>
                                        </div>
                                        <div className="space-y-2">
                                            {rangeItems.map(sum => renderOpHistCard(sum))}
                                        </div>
                                    </div>
                                )}
                                {dailyItems.length > 0 && (
                                    <div className="space-y-1.5 pt-1">
                                        <div className="text-[11px] font-extrabold uppercase text-stone-600 flex items-center gap-1">
                                            <Calendar size={12} className="text-green-600" />
                                            <span>Theo từng ngày (Tích chọn để cộng dồn):</span>
                                        </div>
                                        <div className="space-y-2">
                                            {dailyItems.map(sum => renderOpHistCard(sum))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-1.5">
                                <div className="text-[11px] text-stone-500">
                                    Lịch sử thao tác ngày <b>{formatVNDateSlash(opHistDates[0])}</b>:
                                </div>
                                <div className="space-y-2">
                                    {opHistSummaries.map(sum => renderOpHistCard(sum))}
                                </div>
                            </div>
                        )}
                    </div>
                )
            })()}

            {/* TAB 8: Manual Entry (Tự nhập số liệu khi không có nguồn dữ liệu cụ thể) */}
            {activeSourceTab === 'manual_entry' && (
                <div className="bg-white rounded-xl border border-violet-200 p-3 space-y-3 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-violet-100">
                        <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-violet-600"></span>
                            <span className="text-xs font-black text-violet-950 uppercase tracking-wider">
                                ✍️ Bảng nhập tay số liệu chứng minh
                            </span>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200">
                            Không cần chứng từ / nguồn dữ liệu
                        </span>
                    </div>

                    {isStatistics ? (
                        <p className="text-[11px] font-semibold text-sky-800 bg-sky-50 border border-sky-200 rounded-lg px-2.5 py-1.5">
                            📊 Công việc <b>Thống kê / Ghi chép</b>: nhập <b>Số phiếu / chứng từ</b> và <b>Số dòng dữ liệu</b>
                            (tổng số dòng đã nhập trong các phiếu) để chấm độ chính xác và hoàn thành trong ngày. Bước
                            Báo cáo & Xếp hạng <b>không ghi sản lượng và giờ làm</b> cho việc này.
                        </p>
                    ) : (
                        <>
                            <p className="text-[11px] text-stone-500 leading-relaxed">
                                Nhập trực tiếp số liệu thực tế đã thực hiện (vị trí hạ/xếp, LOT/pallet, thùng/kiện, khối lượng, cont, số giờ).
                                Số liệu nhập tay được dùng ngay để tính độ nặng / nhẹ và phân bổ hiệu suất cho công việc.
                            </p>
                            <p className="text-[11px] font-semibold text-violet-800 bg-violet-50 border border-violet-200 rounded-lg px-2.5 py-1.5">
                                ⚖️ Tự quy đổi khối lượng theo ô vừa nhập: 1 vị trí / LOT / pallet = <b>600 kg</b>; 1 thùng / kiện = <b>20 kg</b>.
                                Nhập tay trực tiếp ô Khối lượng nếu muốn giá trị khác.
                            </p>
                        </>
                    )}

                    {manualMetricInputs}
                </div>
            )}
        </>
    )
}
