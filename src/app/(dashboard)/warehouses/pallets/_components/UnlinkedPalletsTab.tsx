'use client'

import React, { useMemo } from 'react'
import {
    Search,
    Trash2,
    Loader2,
    Check,
    Tag,
    Link2,
    CheckCircle2,
    AlertTriangle,
    Zap,
    Eye,
    Sparkles,
    Clock,
    LayoutGrid,
    List,
    Edit3,
    CheckSquare,
    Square,
    X,
    Package,
} from 'lucide-react'
import type { UnlinkedPalletGroup } from './types'

export interface UnlinkedProductPreview {
    isAutoMatched: boolean
    productSummary: string
    lineCount: number
    matchScore: number
    matchReason: string
    hasIncompleteL1?: boolean
    hasIncompleteL2?: boolean
    incompleteL1Count?: number
    incompleteL2Count?: number
}

interface UnlinkedPalletsTabProps {
    isLoading: boolean
    unlinkedGroups: UnlinkedPalletGroup[]
    filteredUnlinkedGroups: UnlinkedPalletGroup[]
    paginatedUnlinkedGroups: UnlinkedPalletGroup[]
    isAutoLinking: boolean
    isLinking: boolean
    unlinkedDateFilter: 'all' | 'today' | '3days' | '7days'
    setUnlinkedDateFilter: (f: 'all' | 'today' | '3days' | '7days') => void
    unlinkedPage: number
    setUnlinkedPage: React.Dispatch<React.SetStateAction<number>>
    unlinkedPageSize: number
    setUnlinkedPageSize: (size: number) => void
    totalUnlinkedPages: number
    searchQuery: string
    setSearchQuery: (q: string) => void
    unlinkedViewMode: 'grid' | 'table'
    setUnlinkedViewMode: (mode: 'grid' | 'table') => void
    selectedUnlinkedStts: Set<string>
    setSelectedUnlinkedStts: React.Dispatch<React.SetStateAction<Set<string>>>
    quickApprovingStt: string | null
    bulkApproveProgress: {
        current: number
        total: number
        currentStt: string
    } | null
    isBulkDeleting: boolean
    unlinkedProductPreviewMap: Record<string, UnlinkedProductPreview>
    handleAutoLinkAll: () => void
    handleUpdateConflictLot: (group: UnlinkedPalletGroup, targetLotId: string) => void
    handleOpenApproveModal: (group: UnlinkedPalletGroup) => void
    handleQuickApproveGroup: (group: UnlinkedPalletGroup) => void
    handleBulkApproveGroups: (groups: UnlinkedPalletGroup[]) => void
    handleBulkDeleteGroups: (groups: UnlinkedPalletGroup[]) => void
    handleLinkGroupToLot: (group: UnlinkedPalletGroup, targetLotId: string) => void
    handleDeleteUnlinkedGroup: (group: UnlinkedPalletGroup) => void
    onPreviewGroup: (group: UnlinkedPalletGroup) => void
    onOpenManualLink: (group: UnlinkedPalletGroup) => void
}

export function UnlinkedPalletsTab({
    isLoading,
    unlinkedGroups,
    filteredUnlinkedGroups,
    paginatedUnlinkedGroups,
    isAutoLinking,
    isLinking,
    unlinkedDateFilter,
    setUnlinkedDateFilter,
    unlinkedPage,
    setUnlinkedPage,
    unlinkedPageSize,
    setUnlinkedPageSize,
    totalUnlinkedPages,
    searchQuery,
    setSearchQuery,
    unlinkedViewMode,
    setUnlinkedViewMode,
    selectedUnlinkedStts,
    setSelectedUnlinkedStts,
    quickApprovingStt,
    bulkApproveProgress,
    isBulkDeleting,
    unlinkedProductPreviewMap,
    handleAutoLinkAll,
    handleUpdateConflictLot,
    handleOpenApproveModal,
    handleQuickApproveGroup,
    handleBulkApproveGroups,
    handleBulkDeleteGroups,
    handleLinkGroupToLot,
    handleDeleteUnlinkedGroup,
    onPreviewGroup,
    onOpenManualLink,
}: UnlinkedPalletsTabProps) {
    // Các Pallet chờ duyệt tạo LOT mới (trong bộ lọc hiện tại & trên trang hiện tại)
    const approvableFilteredGroups = useMemo(
        () => filteredUnlinkedGroups.filter(g => !g.isConflict && !g.matchedLot),
        [filteredUnlinkedGroups]
    )
    const approvablePageGroups = useMemo(
        () => paginatedUnlinkedGroups.filter(g => !g.isConflict && !g.matchedLot),
        [paginatedUnlinkedGroups]
    )
    const selectedGroups = useMemo(
        () => approvableFilteredGroups.filter(g => selectedUnlinkedStts.has(g.pallet_stt)),
        [approvableFilteredGroups, selectedUnlinkedStts]
    )
    const selectedAutoReadyCount = useMemo(
        () => selectedGroups.filter(g => unlinkedProductPreviewMap[g.pallet_stt]?.isAutoMatched).length,
        [selectedGroups, unlinkedProductPreviewMap]
    )
    const allAutoReadyCount = useMemo(
        () => approvableFilteredGroups.filter(g => unlinkedProductPreviewMap[g.pallet_stt]?.isAutoMatched).length,
        [approvableFilteredGroups, unlinkedProductPreviewMap]
    )

    const isAllPageSelected =
        approvablePageGroups.length > 0 &&
        approvablePageGroups.every(g => selectedUnlinkedStts.has(g.pallet_stt))

    const isBusy = !!bulkApproveProgress || !!quickApprovingStt || isBulkDeleting

    const toggleSelectStt = (stt: string) => {
        if (isBusy) return
        setSelectedUnlinkedStts(prev => {
            const next = new Set(prev)
            if (next.has(stt)) next.delete(stt)
            else next.add(stt)
            return next
        })
    }

    const toggleSelectAllOnPage = () => {
        if (isBusy || approvablePageGroups.length === 0) return
        setSelectedUnlinkedStts(prev => {
            const next = new Set(prev)
            if (isAllPageSelected) {
                approvablePageGroups.forEach(g => next.delete(g.pallet_stt))
            } else {
                approvablePageGroups.forEach(g => next.add(g.pallet_stt))
            }
            return next
        })
    }

    const selectAllApprovableFiltered = () => {
        if (isBusy) return
        setSelectedUnlinkedStts(new Set(approvableFilteredGroups.map(g => g.pallet_stt)))
    }

    const clearSelection = () => {
        if (isBusy) return
        setSelectedUnlinkedStts(new Set())
    }

    const selectedTotalBoxes = useMemo(
        () => selectedGroups.reduce((sum, g) => sum + g.boxes.length, 0),
        [selectedGroups]
    )
    const selectedTotalWeight = useMemo(
        () => selectedGroups.reduce((sum, g) => sum + g.total_weight, 0),
        [selectedGroups]
    )

    const matchedCount = useMemo(
        () => unlinkedGroups.filter(g => !!g.matchedLot && !g.isConflict).length,
        [unlinkedGroups]
    )

    return (
        <div className="flex flex-col flex-1 min-h-0 bg-white dark:bg-zinc-900 rounded-2xl border border-stone-200 dark:border-zinc-800 shadow-xs overflow-hidden">
            {/* Toolbar tab Chưa kết nối */}
            <div className="px-3 py-1.5 border-b border-stone-100 dark:border-zinc-800 bg-amber-50/40 dark:bg-amber-950/20 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="inline-flex items-center gap-1 text-xs font-black text-amber-800 dark:text-amber-300">
                        <AlertTriangle size={14} className="text-amber-500 shrink-0" />
                        <span>Chờ kết nối ({filteredUnlinkedGroups.length})</span>
                    </span>

                    {/* Nút Duyệt tất cả (khi có Pallet chờ duyệt LOT & chưa tích chọn lẻ) */}
                    {approvableFilteredGroups.length > 0 && selectedGroups.length === 0 && (
                        <button
                            type="button"
                            onClick={() => handleBulkApproveGroups(approvableFilteredGroups)}
                            disabled={isBusy || allAutoReadyCount === 0}
                            className="flex items-center gap-1 px-2.5 py-1 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white rounded-lg text-[11px] font-bold transition-all shadow-2xs cursor-pointer disabled:opacity-40"
                            title={
                                allAutoReadyCount > 0
                                    ? `Duyệt tạo tự động ${allAutoReadyCount} LOT đã khớp sản phẩm`
                                    : 'Chưa có Pallet nào tự khớp sản phẩm để duyệt nhanh'
                            }
                        >
                            {bulkApproveProgress ? (
                                <Loader2 size={11} className="animate-spin" />
                            ) : (
                                <Zap size={11} />
                            )}
                            <span>
                                {bulkApproveProgress
                                    ? `Đang duyệt ${bulkApproveProgress.current}/${bulkApproveProgress.total}...`
                                    : `Duyệt tất cả (${allAutoReadyCount})`}
                            </span>
                        </button>
                    )}

                    {/* Nút Chọn tất cả để duyệt nhiều (tiện cho cả dạng Thẻ lẫn Bảng) */}
                    {approvableFilteredGroups.length > 1 && selectedGroups.length === 0 && !bulkApproveProgress && (
                        <button
                            type="button"
                            onClick={selectAllApprovableFiltered}
                            disabled={isBusy}
                            className="flex items-center gap-1 px-2 py-1 bg-white dark:bg-zinc-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-lg text-[11px] font-bold transition-all cursor-pointer disabled:opacity-40"
                            title="Tích chọn tất cả các Pallet chờ duyệt LOT"
                        >
                            <CheckSquare size={11} />
                            <span>Chọn nhiều</span>
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={handleAutoLinkAll}
                        disabled={isAutoLinking || isBusy || matchedCount === 0}
                        className="flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold transition-all shadow-2xs cursor-pointer disabled:opacity-40"
                        title="Tự động kết nối tất cả các nhóm đã khớp STT"
                    >
                        {isAutoLinking ? <Loader2 size={11} className="animate-spin" /> : <Link2 size={11} />}
                        <span>Tự động kết nối ({matchedCount})</span>
                    </button>
                </div>

                {/* Date Filter & Search & Chuyển đổi Dạng Lưới / Dạng Danh Sách */}
                <div className="flex flex-wrap items-center gap-1.5 flex-1 justify-end">
                    <div className="flex items-center gap-0.5 bg-stone-100 dark:bg-zinc-800 p-0.5 rounded-lg border border-stone-200 dark:border-zinc-700 text-[11px] shrink-0">
                        <button
                            type="button"
                            onClick={() => { setUnlinkedDateFilter('all'); setUnlinkedPage(1); }}
                            className={`px-2 py-0.5 rounded font-bold transition-all cursor-pointer ${
                                unlinkedDateFilter === 'all'
                                    ? 'bg-white dark:bg-zinc-700 text-stone-900 dark:text-zinc-100 shadow-2xs'
                                    : 'text-stone-500 hover:text-stone-800 dark:text-zinc-400'
                            }`}
                        >
                            Tất cả
                        </button>
                        <button
                            type="button"
                            onClick={() => { setUnlinkedDateFilter('today'); setUnlinkedPage(1); }}
                            className={`px-2 py-0.5 rounded font-bold transition-all cursor-pointer ${
                                unlinkedDateFilter === 'today'
                                    ? 'bg-white dark:bg-zinc-700 text-stone-900 dark:text-zinc-100 shadow-2xs'
                                    : 'text-stone-500 hover:text-stone-800 dark:text-zinc-400'
                            }`}
                        >
                            Hôm nay
                        </button>
                        <button
                            type="button"
                            onClick={() => { setUnlinkedDateFilter('3days'); setUnlinkedPage(1); }}
                            className={`px-2 py-0.5 rounded font-bold transition-all cursor-pointer ${
                                unlinkedDateFilter === '3days'
                                    ? 'bg-white dark:bg-zinc-700 text-stone-900 dark:text-zinc-100 shadow-2xs'
                                    : 'text-stone-500 hover:text-stone-800 dark:text-zinc-400'
                            }`}
                        >
                            3 ngày
                        </button>
                        <button
                            type="button"
                            onClick={() => { setUnlinkedDateFilter('7days'); setUnlinkedPage(1); }}
                            className={`px-2 py-0.5 rounded font-bold transition-all cursor-pointer ${
                                unlinkedDateFilter === '7days'
                                    ? 'bg-white dark:bg-zinc-700 text-stone-900 dark:text-zinc-100 shadow-2xs'
                                    : 'text-stone-500 hover:text-stone-800 dark:text-zinc-400'
                            }`}
                        >
                            7 ngày
                        </button>
                    </div>

                    <div className="relative flex-1 min-w-[130px] max-w-[190px]">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" size={13} />
                        <input
                            type="text"
                            placeholder="Tìm STT (G56...)..."
                            value={searchQuery}
                            onChange={e => { setSearchQuery(e.target.value); setUnlinkedPage(1); }}
                            className="w-full pl-8 pr-2.5 py-1 bg-white dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 rounded-lg text-xs text-stone-800 dark:text-zinc-200 placeholder-stone-400 focus:outline-none focus:ring-1 focus:ring-amber-500"
                        />
                    </div>

                    <div className="flex items-center gap-0.5 bg-white dark:bg-zinc-800 p-0.5 rounded-lg border border-stone-200 dark:border-zinc-700 shrink-0 shadow-2xs">
                        <button
                            type="button"
                            onClick={() => setUnlinkedViewMode('grid')}
                            className={`flex items-center gap-1 px-2 py-0.5 text-xs font-bold rounded transition-all cursor-pointer ${
                                unlinkedViewMode === 'grid'
                                    ? 'bg-amber-500 text-white shadow-2xs'
                                    : 'text-stone-600 dark:text-zinc-400 hover:bg-stone-100 dark:hover:bg-zinc-700'
                            }`}
                            title="Xem dạng thẻ (3 cột - hiển thị nhiều hàng)"
                        >
                            <LayoutGrid size={12} />
                            <span>Thẻ</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setUnlinkedViewMode('table')}
                            className={`flex items-center gap-1 px-2 py-0.5 text-xs font-bold rounded transition-all cursor-pointer ${
                                unlinkedViewMode === 'table'
                                    ? 'bg-amber-500 text-white shadow-2xs'
                                    : 'text-stone-600 dark:text-zinc-400 hover:bg-stone-100 dark:hover:bg-zinc-700'
                            }`}
                            title="Xem dạng danh sách hàng ngang (nhiều hàng nhất)"
                        >
                            <List size={12} />
                            <span>Bảng</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* Thanh tiến trình duyệt hàng loạt / Thanh thao tác khi đã tích chọn nhiều Pallet */}
            {(bulkApproveProgress || selectedGroups.length > 0) && (
                <div className="px-3 py-1.5 border-b border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/90 dark:bg-indigo-950/40 flex flex-wrap items-center justify-between gap-2">
                    {bulkApproveProgress ? (
                        <div className="flex items-center gap-3 w-full">
                            <Loader2 size={14} className="animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between text-xs font-bold text-indigo-900 dark:text-indigo-200 mb-1">
                                    <span>
                                        Đang duyệt tạo LOT ({bulkApproveProgress.current}/{bulkApproveProgress.total}) — STT:{' '}
                                        <span className="font-mono">{bulkApproveProgress.currentStt}</span>
                                    </span>
                                    <span>
                                        {Math.round((bulkApproveProgress.current / Math.max(1, bulkApproveProgress.total)) * 100)}%
                                    </span>
                                </div>
                                <div className="w-full h-1.5 bg-indigo-200/80 dark:bg-indigo-900 rounded-full overflow-hidden">
                                    <div
                                        className="h-full bg-gradient-to-r from-indigo-600 to-blue-500 transition-all duration-300"
                                        style={{
                                            width: `${Math.round((bulkApproveProgress.current / Math.max(1, bulkApproveProgress.total)) * 100)}%`,
                                        }}
                                    />
                                </div>
                            </div>
                        </div>
                    ) : (
                        <>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="inline-flex items-center gap-1.5 font-black text-indigo-900 dark:text-indigo-200">
                                    <CheckSquare size={14} className="text-indigo-600 dark:text-indigo-400" />
                                    Đã chọn {selectedGroups.length}/{approvableFilteredGroups.length} Pallet
                                </span>
                                <span className="text-[11px] font-semibold text-indigo-700/80 dark:text-indigo-300/80">
                                    ({selectedTotalBoxes} thùng · {selectedTotalWeight.toFixed(1)} Kg)
                                </span>
                                {selectedGroups.length < approvableFilteredGroups.length && (
                                    <button
                                        type="button"
                                        onClick={selectAllApprovableFiltered}
                                        className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 underline hover:text-indigo-900 cursor-pointer"
                                    >
                                        Chọn tất cả {approvableFilteredGroups.length}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={clearSelection}
                                    className="inline-flex items-center gap-0.5 text-[11px] font-bold text-stone-500 dark:text-zinc-400 hover:text-stone-800 dark:hover:text-zinc-200 cursor-pointer"
                                >
                                    <X size={11} /> Bỏ chọn
                                </button>
                            </div>

                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => handleBulkApproveGroups(selectedGroups)}
                                    disabled={isBusy || selectedAutoReadyCount === 0}
                                    className="flex items-center gap-1 px-3 py-1 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white rounded-lg text-xs font-bold shadow-xs transition-all cursor-pointer disabled:opacity-40"
                                    title={
                                        selectedAutoReadyCount > 0
                                            ? `Duyệt tạo nhanh ${selectedAutoReadyCount} LOT`
                                            : 'Các Pallet đã chọn chưa tự khớp sản phẩm'
                                    }
                                >
                                    <Zap size={12} />
                                    <span>Duyệt tạo {selectedAutoReadyCount} LOT</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => handleBulkDeleteGroups(selectedGroups)}
                                    disabled={isBusy}
                                    className="flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 rounded-lg text-xs font-bold transition-all cursor-pointer disabled:opacity-40"
                                    title={`Xóa ${selectedGroups.length} Pallet đã chọn`}
                                >
                                    {isBulkDeleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                                    <span>Xóa ({selectedGroups.length})</span>
                                </button>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* Danh sách Pallet chưa kết nối */}
            <div className="flex-1 overflow-y-auto p-2 md:p-2.5">
                {isLoading ? (
                    <div className="flex flex-col items-center justify-center py-16 text-stone-400">
                        <Loader2 className="animate-spin mb-2" size={24} />
                        <span className="text-xs">Đang tải danh sách chờ kết nối...</span>
                    </div>
                ) : filteredUnlinkedGroups.length === 0 ? (
                    <div className="text-center py-16 px-4">
                        <CheckCircle2 className="mx-auto text-emerald-500 mb-2" size={36} />
                        <p className="text-sm font-bold text-stone-800 dark:text-zinc-200">
                            Tuyệt vời! Không có Pallet nào đang chờ kết nối
                        </p>
                        <p className="text-xs text-stone-400 dark:text-zinc-500 mt-1 max-w-md mx-auto">
                            Mọi đợt quét từ điện thoại đều đã được ghép đúng vào các LOT hàng trên Web mẹ.
                        </p>
                    </div>
                ) : unlinkedViewMode === 'table' ? (
                    /* DẠNG BẢNG DANH SÁCH HÀNG NGANG */
                    <div className="border border-stone-200 dark:border-zinc-800 rounded-xl overflow-hidden bg-white dark:bg-zinc-900 shadow-2xs">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead className="bg-stone-50 dark:bg-zinc-800/70 border-b border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-zinc-300 text-[11px] uppercase font-bold">
                                <tr>
                                    <th className="py-2 pl-3 pr-1 w-8 text-center">
                                        {approvablePageGroups.length > 0 && (
                                            <button
                                                type="button"
                                                onClick={toggleSelectAllOnPage}
                                                disabled={isBusy}
                                                className="inline-flex items-center justify-center text-stone-500 hover:text-indigo-600 dark:text-zinc-400 dark:hover:text-indigo-400 cursor-pointer disabled:opacity-40"
                                                title={isAllPageSelected ? 'Bỏ chọn trang này' : 'Chọn tất cả chờ duyệt trên trang này'}
                                            >
                                                {isAllPageSelected ? (
                                                    <CheckSquare size={15} className="text-indigo-600 dark:text-indigo-400" />
                                                ) : (
                                                    <Square size={15} />
                                                )}
                                            </button>
                                        )}
                                    </th>
                                    <th className="py-2 px-2.5">STT</th>
                                    <th className="py-2 px-2.5">Sản phẩm nhận diện</th>
                                    <th className="py-2 px-2.5">Số lượng & Khối lượng</th>
                                    <th className="py-2 px-2.5">Ghi chú / Thẻ</th>
                                    <th className="py-2 px-2.5">Trạng thái</th>
                                    <th className="py-2 px-3 text-right">Thao tác</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                                {paginatedUnlinkedGroups.map((group) => {
                                    const hasMatch = !!group.matchedLot
                                    const canSelectForApprove = !group.isConflict && !hasMatch
                                    const isSelected = selectedUnlinkedStts.has(group.pallet_stt)
                                    const isThisApproving =
                                        quickApprovingStt === group.pallet_stt ||
                                        bulkApproveProgress?.currentStt === group.pallet_stt
                                    const preview = unlinkedProductPreviewMap[group.pallet_stt]

                                    return (
                                        <tr
                                            key={group.pallet_stt}
                                            className={`transition-colors ${
                                                isSelected
                                                    ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                                                    : 'hover:bg-amber-50/30 dark:hover:bg-zinc-800/40'
                                            }`}
                                        >
                                            <td className="py-1.5 pl-3 pr-1 text-center">
                                                {canSelectForApprove ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleSelectStt(group.pallet_stt)}
                                                        disabled={isBusy}
                                                        className="inline-flex items-center justify-center text-stone-400 hover:text-indigo-600 dark:text-zinc-500 dark:hover:text-indigo-400 cursor-pointer disabled:opacity-40"
                                                        title={isSelected ? 'Bỏ chọn Pallet này' : 'Chọn Pallet để duyệt nhiều'}
                                                    >
                                                        {isSelected ? (
                                                            <CheckSquare size={15} className="text-indigo-600 dark:text-indigo-400" />
                                                        ) : (
                                                            <Square size={15} />
                                                        )}
                                                    </button>
                                                ) : (
                                                    <span className="text-stone-200 dark:text-zinc-700">—</span>
                                                )}
                                            </td>
                                            <td className="py-1.5 px-2.5 font-mono font-black text-stone-900 dark:text-zinc-100 whitespace-nowrap">
                                                <button
                                                    type="button"
                                                    onClick={() => canSelectForApprove && toggleSelectStt(group.pallet_stt)}
                                                    className={`px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 border text-xs shadow-2xs ${
                                                        isSelected
                                                            ? 'border-indigo-400 text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60'
                                                            : 'border-stone-200 dark:border-zinc-700'
                                                    } ${canSelectForApprove ? 'cursor-pointer' : 'cursor-default'}`}
                                                >
                                                    {group.pallet_stt}
                                                </button>
                                            </td>
                                            <td className="py-1.5 px-2.5 max-w-[260px]">
                                                {preview?.isAutoMatched ? (
                                                    <div className="flex items-center gap-1.5 min-w-0" title={`${preview.productSummary} (${preview.matchReason})`}>
                                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                                                        <span className="font-semibold text-stone-700 dark:text-zinc-200 truncate">
                                                            {preview.productSummary}
                                                        </span>
                                                        {preview.hasIncompleteL2 && (
                                                            <span
                                                                className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-[10px] font-bold shrink-0"
                                                                title={`Có ${preview.incompleteL2Count} thùng thiếu số Dòng 2 (< 16 số)`}
                                                            >
                                                                Thiếu D2
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : preview?.hasIncompleteL1 ? (
                                                    <span
                                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 dark:text-rose-400"
                                                        title={preview.matchReason}
                                                    >
                                                        <AlertTriangle size={11} />
                                                        Thiếu số Dòng 1 ({preview.incompleteL1Count} thùng)
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                                                        <Package size={11} />
                                                        Cần chọn SP thủ công
                                                    </span>
                                                )}
                                            </td>
                                            <td className="py-1.5 px-2.5 whitespace-nowrap">
                                                <span className="font-bold text-stone-700 dark:text-zinc-300">{group.boxes.length} thùng</span>
                                                <span className="mx-1.5 text-stone-300 dark:text-zinc-600">·</span>
                                                <span className="font-black text-emerald-600 dark:text-emerald-400">{group.total_weight.toFixed(1)} Kg</span>
                                            </td>
                                            <td className="py-1.5 px-2.5">
                                                {group.pallet_tag && (
                                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-orange-700 dark:text-orange-400 bg-orange-100/70 dark:bg-orange-950/40 px-1.5 py-0.2 rounded border border-orange-200 dark:border-orange-800 mr-1.5">
                                                        <Tag size={10} /> {group.pallet_tag}
                                                    </span>
                                                )}
                                                {group.pallet_notes ? (
                                                    <span className="text-[11px] text-stone-600 dark:text-zinc-400 font-medium">
                                                        📝 {group.pallet_notes}
                                                    </span>
                                                ) : !group.pallet_tag ? (
                                                    <span className="text-stone-300 dark:text-zinc-600 text-[11px]">---</span>
                                                ) : null}
                                            </td>
                                            <td className="py-1.5 px-2.5 whitespace-nowrap">
                                                {group.isConflict ? (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.2 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                                                        <AlertTriangle size={11} /> Trùng STT: {group.matchedLot!.code}
                                                    </span>
                                                ) : hasMatch ? (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.2 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                                                        <Check size={11} /> Khớp LOT: {group.matchedLot!.code}
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.2 rounded-full text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                                        <Clock size={11} /> Chờ duyệt LOT
                                                    </span>
                                                )}
                                            </td>
                                            <td className="py-1.5 px-3 text-right whitespace-nowrap">
                                                <div className="inline-flex items-center gap-1">
                                                    {group.isConflict ? (
                                                        <>
                                                            <button
                                                                onClick={() => handleUpdateConflictLot(group, group.matchedLot!.id)}
                                                                disabled={isLinking || isBusy}
                                                                className="px-2 py-0.5 bg-amber-600 hover:bg-amber-700 text-white rounded text-[11px] font-bold transition-all cursor-pointer disabled:opacity-40"
                                                            >
                                                                Gộp
                                                            </button>
                                                            <button
                                                                onClick={() => handleOpenApproveModal(group)}
                                                                disabled={isBusy}
                                                                className="px-2 py-0.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-[11px] font-bold transition-all cursor-pointer disabled:opacity-40"
                                                            >
                                                                Tách
                                                            </button>
                                                        </>
                                                    ) : hasMatch ? (
                                                        <button
                                                            onClick={() => handleLinkGroupToLot(group, group.matchedLot!.id)}
                                                            disabled={isLinking || isBusy}
                                                            className="px-2.5 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer disabled:opacity-40"
                                                        >
                                                            <Check size={11} />
                                                            <span>Ghép {group.matchedLot!.code}</span>
                                                        </button>
                                                    ) : (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleQuickApproveGroup(group)}
                                                                disabled={isBusy}
                                                                className={`px-2.5 py-0.5 rounded-lg text-xs font-bold flex items-center gap-1 shadow-2xs transition-all cursor-pointer disabled:opacity-50 ${
                                                                    preview?.isAutoMatched
                                                                        ? 'bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white'
                                                                        : 'bg-amber-500 hover:bg-amber-600 text-white'
                                                                }`}
                                                                title={
                                                                    preview?.isAutoMatched
                                                                        ? 'Duyệt tạo LOT ngay 1 chạm không cần mở bảng'
                                                                        : 'Mở bảng duyệt để chọn sản phẩm'
                                                                }
                                                            >
                                                                {isThisApproving ? (
                                                                    <Loader2 size={11} className="animate-spin" />
                                                                ) : preview?.isAutoMatched ? (
                                                                    <Zap size={11} />
                                                                ) : (
                                                                    <Sparkles size={11} />
                                                                )}
                                                                <span>
                                                                    {isThisApproving
                                                                        ? 'Đang duyệt...'
                                                                        : preview?.isAutoMatched
                                                                            ? 'Duyệt nhanh'
                                                                            : 'Chọn SP & Duyệt'}
                                                                </span>
                                                            </button>

                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenApproveModal(group)}
                                                                disabled={isBusy}
                                                                className="p-1 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded cursor-pointer disabled:opacity-40"
                                                                title="Sửa chi tiết trước khi duyệt (mở bảng duyệt đầy đủ)"
                                                            >
                                                                <Edit3 size={12} />
                                                            </button>
                                                        </>
                                                    )}

                                                    <button
                                                        type="button"
                                                        onClick={() => onPreviewGroup(group)}
                                                        className="p-1 text-stone-500 dark:text-zinc-400 hover:bg-stone-100 dark:hover:bg-zinc-800 rounded cursor-pointer"
                                                        title="Xem chi tiết các thùng"
                                                    >
                                                        <Eye size={12} />
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => onOpenManualLink(group)}
                                                        className="p-1 text-stone-500 dark:text-zinc-400 hover:bg-stone-100 dark:hover:bg-zinc-800 rounded cursor-pointer"
                                                        title="Ghép thủ công vào LOT khác"
                                                    >
                                                        <Link2 size={12} />
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteUnlinkedGroup(group)}
                                                        disabled={isBusy}
                                                        className="p-1 text-stone-400 hover:text-rose-600 rounded cursor-pointer disabled:opacity-40"
                                                        title="Xóa đợt này"
                                                    >
                                                        <Trash2 size={12} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    /* DẠNG THẺ SIÊU GỌN */
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                        {paginatedUnlinkedGroups.map(group => {
                            const hasMatch = !!group.matchedLot
                            const canSelectForApprove = !group.isConflict && !hasMatch
                            const isSelected = selectedUnlinkedStts.has(group.pallet_stt)
                            const isThisApproving =
                                quickApprovingStt === group.pallet_stt ||
                                bulkApproveProgress?.currentStt === group.pallet_stt
                            const preview = unlinkedProductPreviewMap[group.pallet_stt]

                            return (
                                <div
                                    key={group.pallet_stt}
                                    className={`p-2 rounded-xl border transition-all flex flex-col justify-between shadow-2xs hover:shadow-xs ${
                                        isSelected
                                            ? 'bg-indigo-50/50 dark:bg-indigo-950/30 border-indigo-500 ring-1 ring-indigo-400/40'
                                            : group.isConflict
                                                ? 'bg-amber-50/50 dark:bg-amber-950/30 border-amber-400 dark:border-amber-700'
                                                : hasMatch
                                                    ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800'
                                                    : 'bg-white dark:bg-zinc-800/70 border-stone-200 dark:border-zinc-700'
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-1 mb-1">
                                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                            {canSelectForApprove && (
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSelectStt(group.pallet_stt)}
                                                    disabled={isBusy}
                                                    className="inline-flex items-center justify-center text-stone-400 hover:text-indigo-600 dark:text-zinc-500 dark:hover:text-indigo-400 cursor-pointer shrink-0 disabled:opacity-40"
                                                    title={isSelected ? 'Bỏ chọn' : 'Chọn để duyệt nhiều'}
                                                >
                                                    {isSelected ? (
                                                        <CheckSquare size={15} className="text-indigo-600 dark:text-indigo-400" />
                                                    ) : (
                                                        <Square size={15} />
                                                    )}
                                                </button>
                                            )}
                                            <span className="font-mono font-black text-xs text-stone-900 dark:text-zinc-100 bg-stone-100 dark:bg-zinc-700 px-1.5 py-0.5 rounded border border-stone-200 dark:border-zinc-600 shadow-2xs shrink-0">
                                                STT: {group.pallet_stt}
                                            </span>
                                            <span className="text-[11px] font-bold text-stone-600 dark:text-zinc-300 shrink-0">
                                                {group.boxes.length} th
                                            </span>
                                            <span className="text-[11px] font-black text-emerald-600 dark:text-emerald-400 shrink-0">
                                                {group.total_weight.toFixed(1)} Kg
                                            </span>
                                            {group.pallet_tag && (
                                                <span className="text-[9px] font-bold text-orange-700 dark:text-orange-400 bg-orange-100/90 dark:bg-orange-950/60 px-1 py-0.2 rounded border border-orange-200 dark:border-orange-800 shrink-0">
                                                    {group.pallet_tag}
                                                </span>
                                            )}
                                            {group.pallet_notes && (
                                                <span className="text-[9px] font-bold text-blue-700 dark:text-blue-400 bg-blue-100/90 dark:bg-blue-950/60 px-1 py-0.2 rounded border border-blue-200 dark:border-blue-800 max-w-[80px] truncate shrink-0" title={group.pallet_notes}>
                                                    📝 {group.pallet_notes}
                                                </span>
                                            )}
                                        </div>

                                        <div className="flex items-center gap-0.5 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => onPreviewGroup(group)}
                                                className="p-1 text-stone-500 hover:text-stone-800 dark:text-zinc-400 dark:hover:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-700 rounded transition-colors cursor-pointer"
                                                title={`Xem chi tiết ${group.boxes.length} thùng`}
                                            >
                                                <Eye size={12} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onOpenManualLink(group)}
                                                className="p-1 text-stone-500 hover:text-blue-600 dark:text-zinc-400 dark:hover:text-blue-400 hover:bg-stone-100 dark:hover:bg-zinc-700 rounded transition-colors cursor-pointer"
                                                title="Ghép thủ công vào LOT khác"
                                            >
                                                <Link2 size={12} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteUnlinkedGroup(group)}
                                                disabled={isBusy}
                                                className="p-1 text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded transition-colors cursor-pointer disabled:opacity-40"
                                                title="Xóa đợt quét này"
                                            >
                                                <Trash2 size={12} />
                                            </button>
                                        </div>
                                    </div>

                                    {/* Dòng xem trước sản phẩm tự nhận diện */}
                                    {canSelectForApprove && (
                                        <div className="mb-1.5 text-[11px] truncate">
                                            {preview?.isAutoMatched ? (
                                                <div className="flex items-center gap-1.5 min-w-0">
                                                    <span className="inline-flex items-center gap-1 text-stone-600 dark:text-zinc-300 font-medium min-w-0 truncate" title={preview.productSummary}>
                                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                                                        <span className="truncate">{preview.productSummary}</span>
                                                    </span>
                                                    {preview.hasIncompleteL2 && (
                                                        <span
                                                            className="px-1 py-0.2 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-[9px] font-bold shrink-0"
                                                            title={`Có ${preview.incompleteL2Count} thùng thiếu số Dòng 2 (< 16 số)`}
                                                        >
                                                            Thiếu D2
                                                        </span>
                                                    )}
                                                </div>
                                            ) : preview?.hasIncompleteL1 ? (
                                                <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-bold" title={preview.matchReason}>
                                                    <AlertTriangle size={11} /> Thiếu số D1 ({preview.incompleteL1Count} thùng)
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold">
                                                    <Package size={11} /> Cần chọn SP thủ công
                                                </span>
                                            )}
                                        </div>
                                    )}

                                    {group.isConflict ? (
                                        <div className="flex items-center justify-between gap-1 p-1 bg-amber-500/10 dark:bg-amber-950/40 rounded border border-amber-500/30 text-[10px]">
                                            <span className="font-bold text-amber-800 dark:text-amber-300 truncate max-w-[120px]" title={`Trùng STT: ${group.matchedLot!.code}`}>
                                                ⚠️ Trùng: {group.matchedLot!.code}
                                            </span>
                                            <div className="flex items-center gap-1">
                                                <button
                                                    onClick={() => handleUpdateConflictLot(group, group.matchedLot!.id)}
                                                    disabled={isLinking || isBusy}
                                                    className="px-2 py-0.5 bg-amber-600 hover:bg-amber-700 text-white rounded font-bold cursor-pointer disabled:opacity-40"
                                                    title="Gộp / Cập nhật vào LOT"
                                                >
                                                    Gộp
                                                </button>
                                                <button
                                                    onClick={() => handleOpenApproveModal(group)}
                                                    disabled={isBusy}
                                                    className="px-2 py-0.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded font-bold cursor-pointer disabled:opacity-40"
                                                    title="Tách LOT mới riêng"
                                                >
                                                    Tách
                                                </button>
                                            </div>
                                        </div>
                                    ) : hasMatch ? (
                                        <button
                                            onClick={() => handleLinkGroupToLot(group, group.matchedLot!.id)}
                                            disabled={isLinking || isBusy}
                                            className="w-full flex items-center justify-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs shadow-2xs transition-all cursor-pointer active:scale-98 disabled:opacity-40"
                                        >
                                            <Check size={12} />
                                            <span className="truncate">Ghép vào LOT {group.matchedLot!.code}</span>
                                        </button>
                                    ) : (
                                        <div className="flex items-center gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() => handleQuickApproveGroup(group)}
                                                disabled={isBusy}
                                                className={`flex-1 flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg font-bold text-xs shadow-2xs hover:shadow-xs transition-all cursor-pointer active:scale-98 disabled:opacity-50 ${
                                                    preview?.isAutoMatched
                                                        ? 'bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white'
                                                        : 'bg-amber-500 hover:bg-amber-600 text-white'
                                                }`}
                                                title={
                                                    preview?.isAutoMatched
                                                        ? 'Duyệt tạo LOT ngay 1 chạm'
                                                        : 'Mở bảng duyệt để chọn sản phẩm'
                                                }
                                            >
                                                {isThisApproving ? (
                                                    <Loader2 size={12} className="animate-spin" />
                                                ) : preview?.isAutoMatched ? (
                                                    <Zap size={12} />
                                                ) : (
                                                    <Sparkles size={12} />
                                                )}
                                                <span>
                                                    {isThisApproving
                                                        ? 'Đang duyệt...'
                                                        : preview?.isAutoMatched
                                                            ? 'Duyệt nhanh'
                                                            : 'Chọn SP & Duyệt'}
                                                </span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => handleOpenApproveModal(group)}
                                                disabled={isBusy}
                                                className="px-2 py-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-lg font-bold text-xs flex items-center gap-1 transition-all cursor-pointer disabled:opacity-40"
                                                title="Mở bảng duyệt đầy đủ để chỉnh sửa trước khi duyệt"
                                            >
                                                <Edit3 size={12} />
                                                <span>Sửa</span>
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                )}
            </div>

            {/* Thanh Phân Trang Cố Định */}
            {filteredUnlinkedGroups.length > 0 && (
                <div className="px-3 py-1.5 border-t border-stone-200 dark:border-zinc-800 bg-stone-50/90 dark:bg-zinc-900/90 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 text-stone-500 dark:text-zinc-400">
                        <span>
                            Hiển thị <strong>{(unlinkedPage - 1) * unlinkedPageSize + 1} - {Math.min(unlinkedPage * unlinkedPageSize, filteredUnlinkedGroups.length)}</strong> trong <strong>{filteredUnlinkedGroups.length}</strong> Pallet
                        </span>

                        <select
                            value={unlinkedPageSize}
                            onChange={e => {
                                setUnlinkedPageSize(Number(e.target.value))
                                setUnlinkedPage(1)
                            }}
                            className="px-1.5 py-0.5 rounded border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-[11px] font-bold text-stone-700 dark:text-zinc-300"
                        >
                            <option value={18}>18 Pallet / trang (6 hàng)</option>
                            <option value={30}>30 Pallet / trang (10 hàng)</option>
                            <option value={60}>60 Pallet / trang</option>
                            <option value={9999}>Xem tất cả</option>
                        </select>
                    </div>

                    {totalUnlinkedPages > 1 && (
                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                onClick={() => setUnlinkedPage(p => Math.max(1, p - 1))}
                                disabled={unlinkedPage <= 1}
                                className="px-2 py-0.5 rounded border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 font-bold text-stone-700 dark:text-zinc-300 hover:bg-stone-100 disabled:opacity-40 cursor-pointer transition-colors"
                            >
                                ← Trước
                            </button>

                            <div className="flex items-center gap-0.5">
                                {Array.from({ length: totalUnlinkedPages }, (_, i) => i + 1)
                                    .filter(page => page === 1 || page === totalUnlinkedPages || Math.abs(page - unlinkedPage) <= 1)
                                    .map((page, idx, arr) => {
                                        const prevPage = arr[idx - 1]
                                        return (
                                            <span key={page} className="flex items-center">
                                                {prevPage && page - prevPage > 1 && (
                                                    <span className="px-1 text-stone-400">...</span>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => setUnlinkedPage(page)}
                                                    className={`w-6 h-6 rounded flex items-center justify-center font-bold text-xs cursor-pointer transition-all ${
                                                        unlinkedPage === page
                                                            ? 'bg-amber-500 text-white shadow-2xs'
                                                            : 'text-stone-600 dark:text-zinc-400 hover:bg-stone-200 dark:hover:bg-zinc-800'
                                                    }`}
                                                >
                                                    {page}
                                                </button>
                                            </span>
                                        )
                                    })}
                            </div>

                            <button
                                type="button"
                                onClick={() => setUnlinkedPage(p => Math.min(totalUnlinkedPages, p + 1))}
                                disabled={unlinkedPage >= totalUnlinkedPages}
                                className="px-2 py-0.5 rounded border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 font-bold text-stone-700 dark:text-zinc-300 hover:bg-stone-100 disabled:opacity-40 cursor-pointer transition-colors"
                            >
                                Sau →
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
