'use client'

import React from 'react'
import { ChevronRight, ClipboardPaste, Trash2, ArrowUp, ArrowDown, ClipboardCheck, MessageSquare, Check, X, UserPlus, Edit3, Award, Scale, BookmarkPlus, FileText } from 'lucide-react'
import { WorkPlan, WorkPlanItem, ITEM_STATUS_CONFIG, RATING_CONFIG, PRIORITY_CONFIG, DIFFICULTY_CONFIG, WorkPlanWorkNature, WORK_NATURE_CONFIG, getWarehouseBadge, formatVNDate, hasWorkloadData, getStatisticsDocumentCounts, getEvaluationHours } from '../types'
import type { WorkPlanTopTab } from '../WorkPlansView'

export type WorkItemsViewMode = 'compact' | 'detail'

interface WorkItemsListProps {
    activeTab: WorkPlanTopTab
    viewMode?: WorkItemsViewMode
    loading: boolean
    plan: WorkPlan | null
    items: WorkPlanItem[]
    selectedDate: string
    templatesMap: Map<string, string>
    editingItemId: string | null
    setEditingItemId: React.Dispatch<React.SetStateAction<string | null>>
    editingContent: string
    setEditingContent: React.Dispatch<React.SetStateAction<string>>
    editingDescription: string
    setEditingDescription: React.Dispatch<React.SetStateAction<string>>
    editingLocation: string
    setEditingLocation: React.Dispatch<React.SetStateAction<string>>
    addingAssigneeForItemId: string | null
    setAddingAssigneeForItemId: React.Dispatch<React.SetStateAction<string | null>>
    inlineAssigneeText: string
    setInlineAssigneeText: React.Dispatch<React.SetStateAction<string>>
    startEditingItem: (item: WorkPlanItem) => void
    handleSaveInlineEdit: (item: WorkPlanItem) => Promise<void>
    handleMoveItem: (idx: number, direction: -1 | 1) => Promise<void>
    handleDeleteItem: (item: WorkPlanItem) => Promise<void>
    handleToggleWorkNature: (item: WorkPlanItem) => Promise<void>
    handleSaveItemAsTemplate: (item: WorkPlanItem) => void
    handleAddAssigneeToRow: (item: WorkPlanItem, rawName: string) => Promise<void>
    handleRemoveAssigneeFromRow: (item: WorkPlanItem, name: string) => Promise<void>
    handleToggleAssigneeTaskType: (item: WorkPlanItem, assigneeName: string) => Promise<void>
    setShowBulkModal: React.Dispatch<React.SetStateAction<boolean>>
    setItemForWorkloadModal: React.Dispatch<React.SetStateAction<WorkPlanItem | null>>
    setItemToEvaluate: React.Dispatch<React.SetStateAction<WorkPlanItem | null>>
    setLightboxImages: React.Dispatch<React.SetStateAction<string[]>>
    setLightboxIndex: React.Dispatch<React.SetStateAction<number>>
    setShowLightbox: React.Dispatch<React.SetStateAction<boolean>>
}

export function WorkItemsList({
    activeTab,
    viewMode = 'compact',
    loading,
    plan,
    items,
    selectedDate,
    templatesMap,
    editingItemId,
    setEditingItemId,
    editingContent,
    setEditingContent,
    editingDescription,
    setEditingDescription,
    editingLocation,
    setEditingLocation,
    addingAssigneeForItemId,
    setAddingAssigneeForItemId,
    inlineAssigneeText,
    setInlineAssigneeText,
    startEditingItem,
    handleSaveInlineEdit,
    handleMoveItem,
    handleDeleteItem,
    handleToggleWorkNature,
    handleSaveItemAsTemplate,
    handleAddAssigneeToRow,
    handleRemoveAssigneeFromRow,
    handleToggleAssigneeTaskType,
    setShowBulkModal,
    setItemForWorkloadModal,
    setItemToEvaluate,
    setLightboxImages,
    setLightboxIndex,
    setShowLightbox,
}: WorkItemsListProps) {
    if (loading) {
        return (
            <div className="p-8 text-center text-xs text-stone-500">
                Đang tải bảng kế hoạch ngày {formatVNDate(selectedDate)}...
            </div>
        )
    }

    if (items.length === 0) {
        return (
            <div className="p-8 sm:p-10 text-center space-y-3">
                <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto border border-indigo-100">
                    <ClipboardCheck size={24} />
                </div>
                <div className="max-w-md mx-auto space-y-1">
                    <h3 className="text-sm font-bold text-stone-800">
                        Chưa có công việc nào trong ngày {formatVNDate(selectedDate)}
                    </h3>
                    <p className="text-xs text-stone-500 leading-relaxed">
                        Bạn có thể thêm từng việc ở thanh phía trên, hoặc bấm nút{' '}
                        <b>&ldquo;Nhập nhanh nhiều dòng (Zalo/Excel)&rdquo;</b> để dán
                        toàn bộ kế hoạch 1, 2, 3... chỉ trong vài giây.
                    </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                        type="button"
                        onClick={() => setShowBulkModal(true)}
                        className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer"
                    >
                        <ClipboardPaste size={14} />
                        Nhập nhanh danh sách 1, 2, 3...
                    </button>
                </div>
            </div>
        )
    }

    // =========================================================================
    // CHẾ ĐỘ TOÀN CẢNH (COMPACT TABLE/ROW VIEW — MẶC ĐỊNH)
    // Mật độ cao, nhìn rõ 8–12 công việc cùng lúc trên 1 màn hình
    // =========================================================================
    if (viewMode === 'compact') {
        return (
            <div className="divide-y divide-stone-200/80">
                {/* Desktop Column Header */}
                <div className="hidden lg:grid lg:grid-cols-[44px_minmax(0,1.6fr)_minmax(180px,0.95fr)_minmax(210px,1.05fr)_116px] items-center gap-2.5 px-3 py-1.5 bg-stone-100/90 text-[10px] font-extrabold uppercase tracking-wider text-stone-500 border-b border-stone-200">
                    <div className="text-center">#</div>
                    <div>Nội dung công việc</div>
                    <div>Nhân sự phân công</div>
                    <div>Khối lượng / Số liệu</div>
                    <div className="text-right">Thao tác</div>
                </div>

                {items.map((item, idx) => {
                    const st = ITEM_STATUS_CONFIG[item.status]
                    const pri = PRIORITY_CONFIG[item.priority]
                    const isEditing = editingItemId === item.id
                    const desc =
                        item.description !== null && item.description !== undefined
                            ? item.description
                            : templatesMap.get(item.content.trim().toLowerCase()) || ''
                    const nature: WorkPlanWorkNature = item.work_nature || 'labor'
                    const natureCfg = WORK_NATURE_CONFIG[nature]
                    const wl = item.workload_metrics
                    const hasData = hasWorkloadData(wl)
                    const isEvaluated = Boolean(
                        item.evaluated_at ||
                            item.rating_stars ||
                            (item.status !== 'pending' && item.status !== 'cancelled')
                    )
                    const hoursOptions = {
                        assigneeCount: Array.isArray(item.assignees) ? item.assignees.length : 0,
                        assumeStandardShift: isEvaluated,
                    }

                    return (
                        <div
                            key={item.id}
                            className={`group/row px-3 py-2 transition-colors ${
                                activeTab === 'evaluate'
                                    ? item.status === 'completed'
                                        ? 'bg-emerald-50/30 hover:bg-emerald-50/55'
                                        : item.status === 'uncompleted'
                                        ? 'bg-rose-50/30 hover:bg-rose-50/55'
                                        : 'hover:bg-stone-50'
                                    : idx % 2 === 1
                                    ? 'bg-stone-50/35 hover:bg-indigo-50/30'
                                    : 'bg-white hover:bg-indigo-50/30'
                            }`}
                        >
                            {isEditing ? (
                                <div className="space-y-1.5 py-0.5">
                                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
                                        <span className="w-6 h-6 rounded-md bg-stone-900 text-white text-[11px] font-black flex items-center justify-center shrink-0">
                                            {idx + 1}
                                        </span>
                                        <input
                                            type="text"
                                            value={editingContent}
                                            onChange={e => setEditingContent(e.target.value)}
                                            placeholder="Tên công việc..."
                                            className="flex-1 px-2.5 py-1 rounded-md border border-indigo-400 text-xs font-semibold text-stone-900 outline-hidden bg-white"
                                            autoFocus
                                        />
                                        <input
                                            type="text"
                                            value={editingLocation}
                                            onChange={e => setEditingLocation(e.target.value)}
                                            placeholder="Khu vực / Kho..."
                                            className="w-36 px-2 py-1 rounded-md border border-stone-300 text-xs text-stone-700 outline-hidden bg-white"
                                        />
                                        <div className="flex items-center gap-1 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => handleSaveInlineEdit(item)}
                                                className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                                            >
                                                Lưu
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setEditingItemId(null)}
                                                className="px-2.5 py-1 rounded-md bg-stone-200 hover:bg-stone-300 text-stone-700 text-xs font-bold cursor-pointer"
                                            >
                                                Hủy
                                            </button>
                                        </div>
                                    </div>
                                    <div className="pl-7 flex items-center gap-2">
                                        <input
                                            type="text"
                                            value={editingDescription}
                                            onChange={e => setEditingDescription(e.target.value)}
                                            placeholder="Mô tả công việc thực tế hôm nay (không làm đổi mẫu gốc)..."
                                            className="flex-1 px-2.5 py-1 rounded-md border border-indigo-200 focus:border-indigo-500 text-xs text-stone-700 outline-hidden bg-white"
                                        />
                                        {editingDescription && (
                                            <button
                                                type="button"
                                                onClick={() => setEditingDescription('')}
                                                className="text-[11px] text-rose-500 hover:text-rose-700 font-semibold shrink-0 cursor-pointer"
                                            >
                                                Xóa mô tả
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 lg:grid-cols-[44px_minmax(0,1.6fr)_minmax(180px,0.95fr)_minmax(210px,1.05fr)_116px] items-start lg:items-center gap-2 lg:gap-2.5">
                                    {/* CỘT 1: STT + Reorder */}
                                    <div className="flex lg:flex-col items-center justify-between lg:justify-center gap-1 shrink-0">
                                        <div className="flex items-center gap-1.5">
                                            <span
                                                className={`w-6 h-6 rounded-md font-black text-[11px] flex items-center justify-center ${
                                                    activeTab === 'evaluate' && item.status === 'completed'
                                                        ? 'bg-emerald-600 text-white'
                                                        : activeTab === 'evaluate' && item.status === 'uncompleted'
                                                        ? 'bg-rose-600 text-white'
                                                        : 'bg-stone-800 text-white'
                                                }`}
                                            >
                                                {idx + 1}
                                            </span>
                                            <div className="flex lg:hidden items-center gap-0.5">
                                                <button
                                                    type="button"
                                                    disabled={idx === 0}
                                                    onClick={() => handleMoveItem(idx, -1)}
                                                    className="p-0.5 text-stone-400 hover:text-stone-700 disabled:opacity-25"
                                                    title="Chuyển lên"
                                                >
                                                    <ArrowUp size={11} />
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={idx === items.length - 1}
                                                    onClick={() => handleMoveItem(idx, 1)}
                                                    className="p-0.5 text-stone-400 hover:text-stone-700 disabled:opacity-25"
                                                    title="Chuyển xuống"
                                                >
                                                    <ArrowDown size={11} />
                                                </button>
                                            </div>
                                        </div>
                                        <div className="hidden lg:flex items-center gap-0.5 opacity-35 group-hover/row:opacity-100 transition-opacity">
                                            <button
                                                type="button"
                                                disabled={idx === 0}
                                                onClick={() => handleMoveItem(idx, -1)}
                                                className="p-0.5 text-stone-400 hover:text-stone-700 disabled:opacity-20 cursor-pointer"
                                                title="Chuyển lên"
                                            >
                                                <ArrowUp size={10} />
                                            </button>
                                            <button
                                                type="button"
                                                disabled={idx === items.length - 1}
                                                onClick={() => handleMoveItem(idx, 1)}
                                                className="p-0.5 text-stone-400 hover:text-stone-700 disabled:opacity-20 cursor-pointer"
                                                title="Chuyển xuống"
                                            >
                                                <ArrowDown size={10} />
                                            </button>
                                        </div>
                                    </div>

                                    {/* CỘT 2: Nội dung + Badges gọn + Mô tả 1 dòng + Đánh giá */}
                                    <div className="min-w-0 space-y-0.5">
                                        <div className="flex items-center flex-wrap gap-1.5">
                                            <span
                                                onDoubleClick={() => startEditingItem(item)}
                                                className={`text-[13px] font-bold leading-snug cursor-pointer ${
                                                    item.status === 'cancelled'
                                                        ? 'line-through text-stone-400'
                                                        : 'text-stone-900 hover:text-indigo-800'
                                                }`}
                                                title="Nhấp đúp để sửa nhanh nội dung & mô tả"
                                            >
                                                {item.content}
                                            </span>

                                            {item.priority !== 'normal' && (
                                                <span
                                                    className={`px-1.5 py-0 rounded border text-[10px] font-bold ${pri.bgClass} ${pri.textClass} ${pri.borderClass}`}
                                                >
                                                    {pri.label}
                                                </span>
                                            )}

                                            {item.location_note && (() => {
                                                const sysBadge = getWarehouseBadge(item.location_note)
                                                return (
                                                    <span
                                                        className={`px-1.5 py-0 rounded-full border text-[10px] font-bold inline-flex items-center gap-0.5 ${sysBadge.badgeClass}`}
                                                        title={`Phân hệ kho: ${item.location_note}`}
                                                    >
                                                        <span>{sysBadge.icon}</span>
                                                        <span>{sysBadge.label}</span>
                                                    </span>
                                                )
                                            })()}

                                            {item.category && (
                                                <span className="px-1.5 py-0 rounded bg-stone-100 text-stone-600 border border-stone-200/80 text-[10px] font-semibold">
                                                    {item.category}
                                                </span>
                                            )}

                                            <button
                                                type="button"
                                                onClick={() => handleToggleWorkNature(item)}
                                                className={`px-1.5 py-0 rounded border text-[10px] font-bold inline-flex items-center gap-0.5 transition-colors cursor-pointer ${natureCfg.badgeClass} ${
                                                    nature === 'statistics' ? 'ring-1 ring-sky-300' : 'opacity-75 hover:opacity-100'
                                                }`}
                                                title={`${natureCfg.description} — Bấm để đổi`}
                                            >
                                                <span>{natureCfg.badgeEmoji}</span>
                                                <span>{natureCfg.shortLabel}</span>
                                            </button>

                                            {activeTab === 'evaluate' && (
                                                <span
                                                    className={`px-1.5 py-0 rounded border text-[10px] font-bold ${st.bgClass} ${st.textClass} ${st.borderClass}`}
                                                >
                                                    {st.label}
                                                    {item.progress_percent > 0 && item.status !== 'completed'
                                                        ? ` ${item.progress_percent}%`
                                                        : ''}
                                                </span>
                                            )}

                                            {activeTab === 'evaluate' && item.rating_stars ? (
                                                <span className="px-1.5 py-0 rounded bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-black">
                                                    ⭐ {item.rating_stars}/5
                                                </span>
                                            ) : null}

                                            {item.carried_to_date && (
                                                <span className="px-1.5 py-0 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                                    ↪ {formatVNDate(item.carried_to_date).slice(0, 5)}
                                                </span>
                                            )}
                                        </div>

                                        {/* Mô tả 1 dòng mảnh (chỉ hiện nếu có) */}
                                        {desc && (
                                            <div
                                                onClick={() => startEditingItem(item)}
                                                className="text-[11px] text-stone-500 hover:text-indigo-800 truncate cursor-pointer"
                                                title={`${desc} (Bấm để sửa)`}
                                            >
                                                {desc}
                                            </div>
                                        )}

                                        {/* Ghi chú đánh giá + ảnh minh chứng siêu gọn */}
                                        {(item.evaluation_note ||
                                            (Array.isArray(item.completion_images) &&
                                                item.completion_images.length > 0)) && (
                                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                                {item.evaluation_note && (
                                                    <span
                                                        className="inline-flex items-center gap-1 text-[11px] text-emerald-800 bg-emerald-50/80 border border-emerald-200/70 rounded px-1.5 py-0 max-w-full truncate"
                                                        title={item.evaluation_note}
                                                    >
                                                        <MessageSquare size={10} className="shrink-0" />
                                                        <span className="truncate">{item.evaluation_note}</span>
                                                    </span>
                                                )}
                                                {Array.isArray(item.completion_images) &&
                                                    item.completion_images.length > 0 && (
                                                        <div className="flex items-center gap-1">
                                                            {item.completion_images.map((imgUrl, imgIdx) => (
                                                                <button
                                                                    key={imgIdx}
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setLightboxImages(item.completion_images)
                                                                        setLightboxIndex(imgIdx)
                                                                        setShowLightbox(true)
                                                                    }}
                                                                    className="w-6 h-6 rounded overflow-hidden border border-stone-200 hover:ring-2 hover:ring-emerald-500 shrink-0 cursor-pointer"
                                                                    title="Xem ảnh minh chứng"
                                                                >
                                                                    <img
                                                                        src={imgUrl}
                                                                        alt="Minh chứng"
                                                                        className="w-full h-full object-cover"
                                                                    />
                                                                </button>
                                                            ))}
                                                        </div>
                                                    )}
                                            </div>
                                        )}
                                    </div>

                                    {/* CỘT 3: Nhân sự phân công (gọn) */}
                                    <div className="flex flex-wrap items-center gap-1 min-w-0">
                                        {Array.isArray(item.assignees) &&
                                            item.assignees.map(a => {
                                                const isSec = a.task_type === 'secondary'
                                                return (
                                                    <span
                                                        key={a.name}
                                                        className="inline-flex items-center gap-1 pl-1.5 pr-1 py-0.5 rounded-full bg-indigo-50/90 text-indigo-900 border border-indigo-200/80 text-[11px] font-bold"
                                                    >
                                                        <span className="truncate max-w-[110px]">{a.name}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                handleToggleAssigneeTaskType(item, a.name)
                                                            }
                                                            className={`px-1 rounded text-[9px] font-black border transition-colors cursor-pointer ${
                                                                isSec
                                                                    ? 'bg-purple-100 text-purple-800 border-purple-300 hover:bg-purple-200'
                                                                    : 'bg-emerald-100 text-emerald-900 border-emerald-300 hover:bg-emerald-200'
                                                            }`}
                                                            title={
                                                                isSec
                                                                    ? '➕ Việc hỗ trợ (tích lũy theo kỳ) — Bấm để đổi sang Việc chính'
                                                                    : '⭐ Việc chính (chấm điểm ngày, chuẩn 100đ) — Bấm để đổi sang Việc hỗ trợ'
                                                            }
                                                        >
                                                            {isSec ? '➕' : '⭐'}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                handleRemoveAssigneeFromRow(item, a.name)
                                                            }
                                                            className="text-indigo-400 hover:text-rose-600 cursor-pointer"
                                                            title="Gỡ người này"
                                                        >
                                                            <X size={10} />
                                                        </button>
                                                    </span>
                                                )
                                            })}

                                        {addingAssigneeForItemId === item.id ? (
                                            <div className="inline-flex items-center gap-1">
                                                <input
                                                    type="text"
                                                    list="work-plan-assignees-datalist"
                                                    value={inlineAssigneeText}
                                                    onChange={e => setInlineAssigneeText(e.target.value)}
                                                    onKeyDown={e => {
                                                        if (e.key === 'Enter') {
                                                            e.preventDefault()
                                                            handleAddAssigneeToRow(item, inlineAssigneeText)
                                                        } else if (e.key === 'Escape') {
                                                            setAddingAssigneeForItemId(null)
                                                        }
                                                    }}
                                                    placeholder="Tên NV (Enter)"
                                                    className="px-1.5 py-0.5 rounded border border-indigo-400 text-[11px] w-28 outline-hidden bg-white"
                                                    autoFocus
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        handleAddAssigneeToRow(item, inlineAssigneeText)
                                                    }
                                                    className="p-0.5 rounded bg-indigo-600 text-white cursor-pointer"
                                                >
                                                    <Check size={10} />
                                                </button>
                                            </div>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setAddingAssigneeForItemId(item.id)
                                                    setInlineAssigneeText('')
                                                }}
                                                className="px-1.5 py-0.5 rounded-full border border-dashed border-stone-300 hover:border-indigo-400 text-[10px] font-semibold text-stone-400 hover:text-indigo-600 inline-flex items-center gap-0.5 transition-colors cursor-pointer"
                                                title="Thêm người thực hiện"
                                            >
                                                <UserPlus size={10} />
                                                {(!item.assignees || item.assignees.length === 0) && (
                                                    <span>Giao</span>
                                                )}
                                            </button>
                                        )}
                                    </div>

                                    {/* CỘT 4: Khối lượng / Số liệu (Inline Pills gọn) */}
                                    <div className="min-w-0">
                                        {(() => {
                                            if (item.work_nature === 'statistics') {
                                                const statsCounts = getStatisticsDocumentCounts(wl)
                                                const docs = statsCounts.documents
                                                const rows = statsCounts.rows
                                                const ops = statsCounts.operations
                                                const pos = statsCounts.positions
                                                const evalHours = getEvaluationHours(wl, hoursOptions)
                                                const hasAnyStat = docs > 0 || rows > 0 || ops > 0 || pos > 0
                                                return (
                                                    <button
                                                        type="button"
                                                        onClick={() => setItemForWorkloadModal(item)}
                                                        className="w-full text-left flex flex-wrap items-center gap-1 px-2 py-1 rounded-lg border border-sky-200/80 bg-sky-50/60 hover:border-sky-400 transition-colors cursor-pointer"
                                                        title="Bấm để sửa số thao tác, vị trí biến động, số phiếu / dòng dữ liệu"
                                                    >
                                                        {ops > 0 && (
                                                            <span className="text-[10px] font-extrabold text-orange-900 bg-orange-50 px-1.5 py-0.5 rounded border border-orange-200">
                                                                ⚡ {ops.toLocaleString('vi-VN')} thao tác
                                                            </span>
                                                        )}
                                                        {pos > 0 && (
                                                            <span className="text-[10px] font-bold text-amber-900 bg-white px-1.5 py-0.5 rounded border border-amber-200">
                                                                📍 {pos.toLocaleString('vi-VN')} vị trí
                                                            </span>
                                                        )}
                                                        {(docs > 0 || !hasAnyStat) && (
                                                            <span className="text-[10px] font-bold text-sky-900 bg-white px-1.5 py-0.5 rounded border border-sky-100">
                                                                📄 {docs > 0 ? `${docs.toLocaleString('vi-VN')} phiếu` : '-'}
                                                            </span>
                                                        )}
                                                        {rows > 0 && (
                                                            <span className="text-[10px] font-bold text-sky-900 bg-white px-1.5 py-0.5 rounded border border-sky-100">
                                                                📋 {rows.toLocaleString('vi-VN')} dòng
                                                            </span>
                                                        )}
                                                        {evalHours.hasData && evalHours.total > 0 && (
                                                            <span className="text-[10px] font-bold text-sky-800 bg-white px-1.5 py-0.5 rounded border border-sky-100">
                                                                ⏱️ {evalHours.total.toLocaleString('vi-VN')}h
                                                                {evalHours.overtime > 0 ? ` (+${evalHours.overtime}h)` : ''}
                                                            </span>
                                                        )}
                                                    </button>
                                                )
                                            }

                                            if (!hasData || !wl) {
                                                if (activeTab === 'evaluate' && item.status === 'completed') {
                                                    return (
                                                        <button
                                                            type="button"
                                                            onClick={() => setItemForWorkloadModal(item)}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-extrabold text-emerald-800 transition-colors cursor-pointer"
                                                            title="Công việc đã hoàn thành (không có số liệu định lượng) — Bấm nếu muốn bổ sung số liệu"
                                                        >
                                                            <span>✅ Đã hoàn thành</span>
                                                        </button>
                                                    )
                                                }
                                                return (
                                                    <button
                                                        type="button"
                                                        onClick={() => setItemForWorkloadModal(item)}
                                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-dashed border-stone-300 hover:border-indigo-400 bg-stone-50/70 hover:bg-indigo-50/50 text-[11px] font-semibold text-stone-500 hover:text-indigo-700 transition-colors cursor-pointer"
                                                        title="Bấm để gắn số liệu khối lượng (tấn, pallet/vị trí, thùng, cont...)"
                                                    >
                                                        <Scale size={11} />
                                                        <span>+ Số liệu</span>
                                                    </button>
                                                )
                                            }

                                            const diffCfg =
                                                wl.difficulty && DIFFICULTY_CONFIG[wl.difficulty]
                                                    ? DIFFICULTY_CONFIG[wl.difficulty]
                                                    : null
                                            const evalHours = getEvaluationHours(wl, hoursOptions)
                                            const displayHours = evalHours.hasData
                                                ? evalHours.total
                                                : Number(wl.hours_spent) || 0
                                            const displayOvertime = evalHours.hasData
                                                ? evalHours.overtime
                                                : 0

                                            return (
                                                <button
                                                    type="button"
                                                    onClick={() => setItemForWorkloadModal(item)}
                                                    className="w-full text-left flex flex-wrap items-center gap-1 px-2 py-1 rounded-lg border border-indigo-200/80 bg-indigo-50/40 hover:border-indigo-400 transition-colors cursor-pointer"
                                                    title="Bấm để xem chứng từ hoặc sửa số liệu khối lượng"
                                                >
                                                    {Boolean(wl.positions_count) && (
                                                        <span className="text-[10px] font-extrabold text-indigo-950 bg-white px-1.5 py-0.5 rounded border border-indigo-100">
                                                            📍 {wl.positions_count} PL
                                                        </span>
                                                    )}
                                                    {Boolean(wl.weight_kg) && (
                                                        <span className="text-[10px] font-extrabold text-emerald-800 bg-white px-1.5 py-0.5 rounded border border-indigo-100">
                                                            ⚖️{' '}
                                                            {wl.weight_kg! >= 1000
                                                                ? `${(wl.weight_kg! / 1000).toFixed(1)}t`
                                                                : `${wl.weight_kg!.toLocaleString('vi-VN')}kg`}
                                                        </span>
                                                    )}
                                                    {Boolean(wl.packages_count) && (
                                                        <span className="text-[10px] font-extrabold text-amber-900 bg-white px-1.5 py-0.5 rounded border border-indigo-100">
                                                            📦 {wl.packages_count!.toLocaleString('vi-VN')}{' '}
                                                            {wl.package_unit || 'Thùng'}
                                                        </span>
                                                    )}
                                                    {Boolean(wl.containers_count) && (
                                                        <span className="text-[10px] font-extrabold text-blue-800 bg-white px-1.5 py-0.5 rounded border border-indigo-100">
                                                            🚢 {wl.containers_count} Cont
                                                        </span>
                                                    )}
                                                    {Boolean(wl.lots_count) && (
                                                        <span className="text-[10px] font-extrabold text-purple-800 bg-white px-1.5 py-0.5 rounded border border-indigo-100">
                                                            🏷️ {wl.lots_count} LOT
                                                        </span>
                                                    )}
                                                    {diffCfg && (
                                                        <span className="text-[10px] font-bold text-stone-700 bg-white px-1.5 py-0.5 rounded border border-indigo-100">
                                                            {diffCfg.badgeEmoji} x{diffCfg.multiplier}
                                                        </span>
                                                    )}
                                                    {displayHours > 0 && (
                                                        <span className="text-[10px] font-bold text-indigo-800 bg-white px-1.5 py-0.5 rounded border border-indigo-100">
                                                            ⏱️ {displayHours.toLocaleString('vi-VN')}h
                                                            {displayOvertime > 0
                                                                ? `+${displayOvertime}h`
                                                                : ''}
                                                        </span>
                                                    )}
                                                </button>
                                            )
                                        })()}
                                    </div>

                                    {/* CỘT 5: Thao tác */}
                                    <div className="flex items-center justify-end gap-1 shrink-0">
                                        {activeTab === 'evaluate' ? (
                                            <button
                                                type="button"
                                                onClick={() => setItemToEvaluate(item)}
                                                className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                                title="Đánh giá chi tiết, tiến độ %, chấm sao, chia khối lượng & lỗi vi phạm"
                                            >
                                                <Award size={12} className="text-emerald-600" />
                                                <span>Đánh giá</span>
                                            </button>
                                        ) : (
                                            <div className="flex items-center gap-0.5 text-stone-400">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSaveItemAsTemplate(item)}
                                                    className="p-1.5 rounded-md hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                                                    title="Lưu việc này vào Thư viện công việc mẫu"
                                                >
                                                    <BookmarkPlus size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => startEditingItem(item)}
                                                    className="p-1.5 rounded-md hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                                                    title="Sửa nội dung & mô tả hôm nay"
                                                >
                                                    <Edit3 size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteItem(item)}
                                                    className="p-1.5 rounded-md hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                                    title="Xóa đầu việc"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>
        )
    }

    // =========================================================================
    // CHẾ ĐỘ CHI TIẾT (DETAIL CARD VIEW — TÙY CHỌN KHI CẦN XEM SÂU)
    // =========================================================================
    return (
        <div className="divide-y divide-stone-200">
            {items.map((item, idx) => {
                const pri = PRIORITY_CONFIG[item.priority]
                const isEditing = editingItemId === item.id

                return (
                    <div
                        key={item.id}
                        className={`p-3 sm:px-4 sm:py-3 transition-colors ${
                            activeTab === 'evaluate'
                                ? item.status === 'completed'
                                    ? 'bg-emerald-50/25 hover:bg-emerald-50/40'
                                    : item.status === 'uncompleted'
                                    ? 'bg-rose-50/25 hover:bg-rose-50/40'
                                    : 'hover:bg-stone-50/80'
                                : 'hover:bg-stone-50/80'
                        }`}
                    >
                        <div className="flex flex-col lg:flex-row items-stretch gap-3 w-full">
                            {/* NỬA BÊN TRÁI */}
                            <div className="flex items-start gap-3 flex-1 min-w-0">
                                {/* STT Badge + Reorder Arrows */}
                                <div className="flex flex-col items-center gap-1 shrink-0 pt-0.5">
                                    <div
                                        className={`w-7 h-7 rounded-lg font-black text-xs flex items-center justify-center border ${
                                            activeTab === 'evaluate' && item.status === 'completed'
                                                ? 'bg-emerald-600 text-white border-emerald-600'
                                                : 'bg-stone-900 text-white border-stone-900'
                                        }`}
                                    >
                                        {idx + 1}.
                                    </div>
                                    <div className="flex items-center gap-0.5">
                                        <button
                                            type="button"
                                            disabled={idx === 0}
                                            onClick={() => handleMoveItem(idx, -1)}
                                            className="p-0.5 text-stone-400 hover:text-stone-700 disabled:opacity-25"
                                            title="Chuyển lên"
                                        >
                                            <ArrowUp size={11} />
                                        </button>
                                        <button
                                            type="button"
                                            disabled={idx === items.length - 1}
                                            onClick={() => handleMoveItem(idx, 1)}
                                            className="p-0.5 text-stone-400 hover:text-stone-700 disabled:opacity-25"
                                            title="Chuyển xuống"
                                        >
                                            <ArrowDown size={11} />
                                        </button>
                                    </div>
                                </div>

                                {/* Content & Details */}
                                <div className="flex-1 min-w-0 flex flex-col justify-between space-y-2">
                                    <div className="space-y-1.5">
                                        {isEditing ? (
                                            <div className="space-y-2">
                                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                                    <input
                                                        type="text"
                                                        value={editingContent}
                                                        onChange={e => setEditingContent(e.target.value)}
                                                        placeholder="Tên công việc..."
                                                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-indigo-400 text-sm font-semibold text-stone-900 outline-hidden"
                                                        autoFocus
                                                    />
                                                    <input
                                                        type="text"
                                                        value={editingLocation}
                                                        onChange={e => setEditingLocation(e.target.value)}
                                                        placeholder="Khu vực..."
                                                        className="w-36 px-2.5 py-1.5 rounded-lg border border-stone-300 text-xs text-stone-700 outline-hidden"
                                                    />
                                                    <div className="flex items-center gap-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSaveInlineEdit(item)}
                                                            className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer transition-colors shadow-2xs"
                                                        >
                                                            Lưu
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setEditingItemId(null)}
                                                            className="px-2.5 py-1.5 rounded-lg bg-stone-200 hover:bg-stone-300 text-stone-700 text-xs font-bold cursor-pointer transition-colors"
                                                        >
                                                            Hủy
                                                        </button>
                                                    </div>
                                                </div>
                                                <div className="space-y-1">
                                                    <textarea
                                                        rows={2}
                                                        value={editingDescription}
                                                        onChange={e => setEditingDescription(e.target.value)}
                                                        placeholder="Mô tả công việc thực tế hôm nay (nhập, sửa hoặc xóa lại theo ý bạn)..."
                                                        className="w-full px-3 py-1.5 rounded-lg border border-indigo-300 focus:border-indigo-500 text-xs text-stone-800 outline-hidden bg-white"
                                                    />
                                                    <div className="text-[10px] text-stone-400 italic flex items-center justify-between">
                                                        <span>💡 Sửa mô tả tại đây chỉ áp dụng cho ca hôm nay, không làm thay đổi mẫu gốc trong thư viện.</span>
                                                        {editingDescription && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setEditingDescription('')}
                                                                className="text-rose-500 hover:text-rose-700 font-medium hover:underline cursor-pointer"
                                                            >
                                                                Xóa mô tả
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        ) : (
                                            <>
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="flex items-center flex-wrap gap-1.5">
                                                        <span
                                                            onDoubleClick={() => startEditingItem(item)}
                                                            className={`text-sm font-bold leading-snug cursor-pointer ${
                                                                item.status === 'cancelled'
                                                                    ? 'line-through text-stone-400'
                                                                    : 'text-stone-900 hover:text-indigo-900'
                                                            }`}
                                                            title="Nhấp đúp để sửa nhanh nội dung & mô tả"
                                                        >
                                                            {item.content}
                                                        </span>

                                                        {item.location_note && (() => {
                                                            const sysBadge = getWarehouseBadge(item.location_note)
                                                            return (
                                                                <span
                                                                    className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold inline-flex items-center gap-1 shadow-2xs ${sysBadge.badgeClass}`}
                                                                    title={`Phân hệ kho: ${item.location_note}`}
                                                                >
                                                                    <span>{sysBadge.icon}</span>
                                                                    <span>{sysBadge.label}</span>
                                                                </span>
                                                            )
                                                        })()}

                                                        {item.category && (
                                                            <span className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-600 border border-stone-200 text-[10px] font-semibold">
                                                                {item.category}
                                                            </span>
                                                        )}

                                                        {(() => {
                                                            const nature: WorkPlanWorkNature = item.work_nature || 'labor'
                                                            const cfg = WORK_NATURE_CONFIG[nature]
                                                            return (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleToggleWorkNature(item)}
                                                                    className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold inline-flex items-center gap-1 transition-colors cursor-pointer ${cfg.badgeClass} ${
                                                                        nature === 'statistics' ? 'ring-1 ring-sky-300' : 'opacity-80 hover:opacity-100'
                                                                    }`}
                                                                    title={`${cfg.description} — Bấm để đổi`}
                                                                >
                                                                    <span>{cfg.badgeEmoji}</span>
                                                                    <span>{cfg.shortLabel}</span>
                                                                </button>
                                                            )
                                                        })()}
                                                    </div>
                                                </div>

                                                {(() => {
                                                    const desc =
                                                        item.description !== null && item.description !== undefined
                                                            ? item.description
                                                            : templatesMap.get(item.content.trim().toLowerCase()) || ''

                                                    if (desc) {
                                                        return (
                                                            <div
                                                                onClick={() => startEditingItem(item)}
                                                                className="group/desc inline-flex items-center gap-1.5 cursor-pointer rounded-md -mx-1 px-1 py-0.5 hover:bg-indigo-50/80 border border-transparent hover:border-indigo-200 transition-all text-xs text-stone-600 leading-relaxed"
                                                                title="Nhấp để sửa hoặc xóa mô tả cho ca hôm nay"
                                                            >
                                                                <p className="line-clamp-2 group-hover/desc:text-indigo-950">
                                                                    {desc}
                                                                </p>
                                                                <span className="opacity-0 group-hover/desc:opacity-100 text-[10px] text-indigo-600 font-bold flex items-center gap-0.5 shrink-0 transition-opacity">
                                                                    <Edit3 size={11} /> Sửa
                                                                </span>
                                                            </div>
                                                        )
                                                    }

                                                    return (
                                                        <button
                                                            type="button"
                                                            onClick={() => startEditingItem(item)}
                                                            className="text-[11px] text-stone-400 hover:text-indigo-600 font-medium flex items-center gap-1 hover:underline cursor-pointer"
                                                        >
                                                            <span>+ Thêm mô tả cho ca hôm nay...</span>
                                                        </button>
                                                    )
                                                })()}
                                            </>
                                        )}

                                        {/* Badges Row: Priority, Assignees */}
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {item.priority !== 'normal' && (
                                                <span
                                                    className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${pri.bgClass} ${pri.textClass} ${pri.borderClass}`}
                                                >
                                                    {pri.label}
                                                </span>
                                            )}

                                            {Array.isArray(item.assignees) &&
                                                item.assignees.map(a => {
                                                    const isSec = a.task_type === 'secondary'
                                                    return (
                                                        <span
                                                            key={a.name}
                                                            className="inline-flex items-center gap-1.5 pl-2 pr-1 py-0.5 rounded-full bg-indigo-50 text-indigo-900 border border-indigo-200 text-xs font-bold"
                                                        >
                                                            <span>👤 {a.name}</span>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleToggleAssigneeTaskType(item, a.name)}
                                                                className={`px-1.5 rounded text-[10px] font-black border transition-all cursor-pointer ${
                                                                    isSec
                                                                        ? 'bg-purple-100 text-purple-800 border-purple-300 hover:bg-purple-200'
                                                                        : 'bg-emerald-100 text-emerald-900 border-emerald-300 hover:bg-emerald-200'
                                                                }`}
                                                                title="Bấm để chuyển đổi giữa ⭐ Việc chính và ➕ Việc hỗ trợ"
                                                            >
                                                                {isSec ? '➕ Hỗ trợ' : '⭐ Chính'}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleRemoveAssigneeFromRow(item, a.name)}
                                                                className="hover:text-rose-600 cursor-pointer"
                                                                title="Gỡ người này"
                                                            >
                                                                <X size={11} />
                                                            </button>
                                                        </span>
                                                    )
                                                })}

                                            {addingAssigneeForItemId === item.id ? (
                                                <div className="inline-flex items-center gap-1">
                                                    <input
                                                        type="text"
                                                        list="work-plan-assignees-datalist"
                                                        value={inlineAssigneeText}
                                                        onChange={e => setInlineAssigneeText(e.target.value)}
                                                        onKeyDown={e => {
                                                            if (e.key === 'Enter') {
                                                                e.preventDefault()
                                                                handleAddAssigneeToRow(item, inlineAssigneeText)
                                                            } else if (e.key === 'Escape') {
                                                                setAddingAssigneeForItemId(null)
                                                            }
                                                        }}
                                                        placeholder="Tên NV/Đội (Enter)"
                                                        className="px-2 py-0.5 rounded-lg border border-indigo-400 text-xs w-36 outline-hidden"
                                                        autoFocus
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => handleAddAssigneeToRow(item, inlineAssigneeText)}
                                                        className="p-1 rounded-md bg-indigo-600 text-white"
                                                    >
                                                        <Check size={11} />
                                                    </button>
                                                </div>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setAddingAssigneeForItemId(item.id)
                                                        setInlineAssigneeText('')
                                                    }}
                                                    className="px-2 py-0.5 rounded-full border border-dashed border-stone-300 hover:border-indigo-400 text-[11px] font-semibold text-stone-500 hover:text-indigo-600 flex items-center gap-1 transition-colors"
                                                >
                                                    <UserPlus size={11} />
                                                    Giao người
                                                </button>
                                            )}

                                            {item.carried_to_date && (
                                                <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold">
                                                    ↪ Đã chuyển sang {formatVNDate(item.carried_to_date)}
                                                </span>
                                            )}
                                        </div>

                                        {/* Evaluation Note & Proof Images */}
                                        {(item.evaluation_note ||
                                            (Array.isArray(item.completion_images) &&
                                                item.completion_images.length > 0)) && (
                                            <div className="mt-1.5 p-2 rounded-lg bg-white border border-stone-200/90 space-y-1.5">
                                                {item.evaluation_note && (
                                                    <div className="text-xs text-stone-700 flex items-start gap-1.5">
                                                        <MessageSquare size={12} className="text-emerald-600 shrink-0 mt-0.5" />
                                                        <span>
                                                            <b className="text-stone-900">Đánh giá: </b>
                                                            {item.evaluation_note}
                                                        </span>
                                                    </div>
                                                )}

                                                {Array.isArray(item.completion_images) &&
                                                    item.completion_images.length > 0 && (
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            {item.completion_images.map((imgUrl, imgIdx) => (
                                                                <button
                                                                    key={imgIdx}
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setLightboxImages(item.completion_images)
                                                                        setLightboxIndex(imgIdx)
                                                                        setShowLightbox(true)
                                                                    }}
                                                                    className="w-10 h-10 rounded-lg overflow-hidden border border-stone-200 hover:ring-2 hover:ring-emerald-500 transition-all"
                                                                >
                                                                    <img
                                                                        src={imgUrl}
                                                                        alt="Minh chứng"
                                                                        className="w-full h-full object-cover"
                                                                    />
                                                                </button>
                                                            ))}
                                                        </div>
                                                    )}
                                            </div>
                                        )}
                                    </div>

                                    {/* Bottom Actions */}
                                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-stone-100">
                                        <div>
                                            {activeTab === 'evaluate' && (
                                                <button
                                                    type="button"
                                                    onClick={() => setItemToEvaluate(item)}
                                                    className="px-3 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                                                >
                                                    <Award size={13} className="text-emerald-600" />
                                                    <span>Đánh giá</span>
                                                </button>
                                            )}
                                        </div>

                                        {activeTab === 'dispatch' && (
                                            <div className="flex items-center gap-1 text-stone-400 ml-auto">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSaveItemAsTemplate(item)}
                                                    className="p-1.5 rounded-lg hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                                                    title="Lưu việc này vào Thư viện công việc mẫu"
                                                >
                                                    <BookmarkPlus size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => startEditingItem(item)}
                                                    className="p-1.5 rounded-lg hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                                                    title="Sửa nội dung & mô tả hôm nay"
                                                >
                                                    <Edit3 size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteItem(item)}
                                                    className="p-1.5 rounded-lg hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                                    title="Xóa đầu việc"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* NỬA BÊN PHẢI: KHỐI SỐ LIỆU */}
                            <div className="w-full lg:w-[300px] xl:w-[340px] shrink-0 self-stretch flex flex-col justify-center">
                                {(() => {
                                    const wl = item.workload_metrics
                                    const hasData = hasWorkloadData(wl)
                                    const isEvaluated = Boolean(
                                        item.evaluated_at ||
                                            item.rating_stars ||
                                            (item.status !== 'pending' && item.status !== 'cancelled')
                                    )
                                    const hoursOptions = {
                                        assigneeCount: Array.isArray(item.assignees) ? item.assignees.length : 0,
                                        assumeStandardShift: isEvaluated,
                                    }

                                    if (item.work_nature === 'statistics') {
                                        const statsCounts = getStatisticsDocumentCounts(wl)
                                        const docs = statsCounts.documents
                                        const rows = statsCounts.rows
                                        const ops = statsCounts.operations
                                        const pos = statsCounts.positions
                                        return (
                                            <div
                                                onClick={() => setItemForWorkloadModal(item)}
                                                className="group/stats cursor-pointer rounded-xl border border-sky-200 bg-gradient-to-br from-sky-50/80 via-white to-sky-50/40 p-2.5 hover:border-sky-400 hover:shadow-xs transition-all flex flex-col justify-between h-full space-y-1.5"
                                            >
                                                <div className="flex items-center justify-between text-xs pb-1 border-b border-sky-100">
                                                    <span className="font-black text-sky-950 flex items-center gap-1 text-[10px] uppercase tracking-wider">
                                                        <FileText size={12} className="text-sky-700" />
                                                        <span>Dữ liệu thống kê</span>
                                                    </span>
                                                    <span className="text-[10px] font-bold text-sky-700 group-hover/stats:underline flex items-center gap-0.5">
                                                        Sửa <ChevronRight size={11} />
                                                    </span>
                                                </div>
                                                <div className="grid grid-cols-2 gap-1.5 text-xs">
                                                    <div className="bg-orange-50/70 p-1 rounded-lg border border-orange-200 flex flex-col text-center">
                                                        <span className="text-[10px] text-orange-700 font-semibold">⚡ Thao tác</span>
                                                        <span className="text-xs font-black text-orange-900 truncate">
                                                            {ops > 0 ? ops.toLocaleString('vi-VN') : '-'}
                                                        </span>
                                                    </div>
                                                    <div className="bg-white/95 p-1 rounded-lg border border-amber-200 flex flex-col text-center">
                                                        <span className="text-[10px] text-amber-700 font-semibold">📍 Vị trí</span>
                                                        <span className="text-xs font-black text-amber-900 truncate">
                                                            {pos > 0 ? pos.toLocaleString('vi-VN') : '-'}
                                                        </span>
                                                    </div>
                                                    <div className="bg-white/95 p-1 rounded-lg border border-sky-100 flex flex-col text-center">
                                                        <span className="text-[10px] text-stone-500">📄 Phiếu</span>
                                                        <span className="text-xs font-black text-sky-900 truncate">
                                                            {docs > 0 ? docs.toLocaleString('vi-VN') : '-'}
                                                        </span>
                                                    </div>
                                                    <div className="bg-white/95 p-1 rounded-lg border border-sky-100 flex flex-col text-center">
                                                        <span className="text-[10px] text-stone-500">📋 Dòng</span>
                                                        <span className="text-xs font-black text-sky-900 truncate">
                                                            {rows > 0 ? rows.toLocaleString('vi-VN') : '-'}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        )
                                    }

                                    if (!hasData || !wl) {
                                        if (activeTab === 'evaluate' && item.status === 'completed') {
                                            return (
                                                <button
                                                    type="button"
                                                    onClick={() => setItemForWorkloadModal(item)}
                                                    className="w-full h-full min-h-[70px] rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-50 p-2.5 flex flex-col items-center justify-center gap-1 text-emerald-800 transition-all cursor-pointer"
                                                    title="Công việc đã hoàn thành — Bấm nếu muốn bổ sung số liệu"
                                                >
                                                    <span className="text-xs font-extrabold">✅ Đã hoàn thành</span>
                                                    <span className="text-[10px] text-emerald-700/80">(Không có số liệu định lượng)</span>
                                                </button>
                                            )
                                        }
                                        return (
                                            <button
                                                type="button"
                                                onClick={() => setItemForWorkloadModal(item)}
                                                className="w-full h-full min-h-[70px] rounded-xl border border-dashed border-stone-300 hover:border-indigo-400 bg-stone-50/70 hover:bg-indigo-50/40 p-2.5 flex flex-col items-center justify-center gap-1 text-stone-500 hover:text-indigo-800 transition-all cursor-pointer"
                                            >
                                                <Scale size={14} className="text-stone-400" />
                                                <span className="text-[11px] font-bold">+ Gắn số liệu khối lượng</span>
                                            </button>
                                        )
                                    }

                                    const diffCfg =
                                        wl.difficulty && DIFFICULTY_CONFIG[wl.difficulty]
                                            ? DIFFICULTY_CONFIG[wl.difficulty]
                                            : null
                                    const evalHours = getEvaluationHours(wl, hoursOptions)
                                    const displayHours = evalHours.hasData
                                        ? evalHours.total
                                        : Number(wl.hours_spent) || 0
                                    const displayOvertime = evalHours.hasData ? evalHours.overtime : 0

                                    return (
                                        <div
                                            onClick={() => setItemForWorkloadModal(item)}
                                            className="group/wl cursor-pointer rounded-xl border border-indigo-200/90 bg-gradient-to-br from-indigo-50/60 via-white to-purple-50/40 p-2.5 hover:border-indigo-400 hover:shadow-xs transition-all flex flex-col justify-between h-full space-y-1.5"
                                        >
                                            <div className="flex items-center justify-between text-xs pb-1 border-b border-indigo-100/90">
                                                <span className="font-black text-indigo-950 flex items-center gap-1 text-[10px] uppercase tracking-wider">
                                                    <Scale size={12} className="text-indigo-600" />
                                                    <span>Số liệu khối lượng</span>
                                                </span>
                                                <span className="text-[10px] font-bold text-indigo-600 group-hover/wl:underline flex items-center gap-0.5">
                                                    Sửa <ChevronRight size={11} />
                                                </span>
                                            </div>

                                            <div className="grid grid-cols-3 gap-1 text-xs">
                                                <div className="bg-white/95 p-1 rounded-lg border border-indigo-100 flex flex-col text-center">
                                                    <span className="text-[9px] text-stone-500">📍 PL</span>
                                                    <span className="text-[11px] font-black text-indigo-950 truncate">
                                                        {wl.positions_count ? `${wl.positions_count} PL` : '-'}
                                                    </span>
                                                </div>
                                                <div className="bg-white/95 p-1 rounded-lg border border-indigo-100 flex flex-col text-center">
                                                    <span className="text-[9px] text-stone-500">⚖️ Tấn/Kg</span>
                                                    <span className="text-[11px] font-black text-emerald-800 truncate">
                                                        {wl.weight_kg
                                                            ? wl.weight_kg >= 1000
                                                                ? `${(wl.weight_kg / 1000).toFixed(1)}t`
                                                                : `${wl.weight_kg.toLocaleString('vi-VN')}kg`
                                                            : '-'}
                                                    </span>
                                                </div>
                                                <div className="bg-white/95 p-1 rounded-lg border border-indigo-100 flex flex-col text-center">
                                                    <span className="text-[9px] text-stone-500">📦 Đóng gói</span>
                                                    <span className="text-[11px] font-black text-amber-900 truncate">
                                                        {wl.packages_count
                                                            ? `${wl.packages_count.toLocaleString('vi-VN')} ${wl.package_unit || 'Thùng'}`
                                                            : '-'}
                                                    </span>
                                                </div>
                                                {Boolean(wl.containers_count) && (
                                                    <div className="bg-white/95 p-1 rounded-lg border border-indigo-100 flex flex-col text-center">
                                                        <span className="text-[9px] text-stone-500">🚢 Cont</span>
                                                        <span className="text-[11px] font-black text-blue-800 truncate">
                                                            {wl.containers_count} Cont
                                                        </span>
                                                    </div>
                                                )}
                                                {diffCfg && (
                                                    <div className="bg-white/95 p-1 rounded-lg border border-indigo-100 flex flex-col text-center">
                                                        <span className="text-[9px] text-stone-500">⚡ Độ nặng</span>
                                                        <span className="text-[11px] font-black text-stone-800 truncate">
                                                            {diffCfg.badgeEmoji} x{diffCfg.multiplier}
                                                        </span>
                                                    </div>
                                                )}
                                                {Boolean(wl.lots_count) && (
                                                    <div className="bg-white/95 p-1 rounded-lg border border-indigo-100 flex flex-col text-center">
                                                        <span className="text-[9px] text-stone-500">🏷️ LOT</span>
                                                        <span className="text-[11px] font-black text-purple-800 truncate">
                                                            {wl.lots_count} LOT
                                                        </span>
                                                    </div>
                                                )}
                                                <div className="bg-white/95 p-1 rounded-lg border border-indigo-100 flex flex-col text-center">
                                                    <span className="text-[9px] text-stone-500">⏱️ Giờ</span>
                                                    <span className="text-[11px] font-black text-indigo-800 truncate">
                                                        {displayHours > 0 ? `${displayHours.toLocaleString('vi-VN')}h` : '-'}
                                                        {displayOvertime > 0 ? `+${displayOvertime}` : ''}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    )
                                })()}
                            </div>
                        </div>
                    </div>
                )
            })}
        </div>
    )
}
