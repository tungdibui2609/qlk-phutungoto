'use client'
import React from 'react'
import { Maximize2, Eye, Package, MoreHorizontal, Layers, Bookmark, Lock, StickyNote } from 'lucide-react'
import { advancedMatchSearch } from '@/lib/searchUtils'
import { canonicalizeUnit } from '@/lib/unitConversion'

const MergedBigCell = React.memo<{
    pos: any,
    isMobile: boolean,
    isOccupied: boolean,
    isSelected: boolean,
    isTargetLot: boolean,
    isMarked?: boolean,
    markNote?: string,
    emptyPositionNotes?: Array<{ code: string; note: string }>,
    isLocked?: boolean,
    aggregatedItems: Array<{ product_name: string, sku: string, unit: string, quantity: number, internal_name?: string, internal_code?: string, production_name?: string, production_code?: string, production_lot_code?: string, lotCodes?: string[] }>,
    isAssignmentMode: boolean,
    isHighlightBlinking: boolean,
    displayInternalCode?: boolean,
    zoneBreadcrumb?: string[],
    onPositionSelect?: (id: string | string[]) => void,
    onViewDetails?: (lotId: string) => void,
    onPositionMenu?: (pos: any, event: React.MouseEvent) => void,
    onEditMarkNote?: (pos: any) => void,
    mergedLevels?: string[],
    levelGroups?: Array<{ name: string, items: Array<{ product_name: string, sku: string, unit: string, quantity: number, internal_name?: string, internal_code?: string, production_name?: string, production_code?: string, production_lot_code?: string, lotCodes?: string[] }>, emptyNotes?: Array<{ code: string; note: string }> }>,
    isPrintPage?: boolean,
    isGrouped?: boolean,
    isSanh?: boolean,
    isManualMerge?: boolean,
    isEmptyMode?: boolean,
    searchTerm?: string,
    lots?: any[]
}>(({ pos, isMobile, isOccupied, isSelected, isTargetLot, isMarked, markNote, emptyPositionNotes = [], isLocked, aggregatedItems, isAssignmentMode, isHighlightBlinking, displayInternalCode, zoneBreadcrumb, onPositionSelect, onViewDetails, onPositionMenu, onEditMarkNote, mergedLevels, levelGroups, isPrintPage, isGrouped, isSanh, isManualMerge, isEmptyMode, searchTerm = '', lots = [] }) => {
    const ids = pos.realIds || [pos.id]
    const mergedCount = pos.mergedCount || ids.length
    const originalCodes = pos.originalCodes || [pos.code]

    const searchStatus = React.useMemo(() => {
        if (!searchTerm || !lots || lots.length === 0) {
            return { isMatch: false, isExact: false, bgClass: '', borderClass: '', badgeText: '', badgeClass: '' }
        }

        const allLabels: any[] = []
        lots.forEach((lot: any) => {
            if (lot?.box_labels) {
                allLabels.push(...lot.box_labels)
            }
        })

        if (allLabels.length === 0) {
            return { isMatch: false, isExact: false, bgClass: '', borderClass: '', badgeText: '', badgeClass: '' }
        }

        const matchedLabels = allLabels.filter((label: any) => {
            const lot = lots.find((l: any) => l.id === label.lot_id) || lots[0]
            const vals = [
                label.code,
                label.semi_finished_lot_code || '',
                label.finished_lot_code || '',
                lot.products?.name || '',
                lot.products?.sku || '',
                lot.products?.internal_code || '',
                lot.products?.internal_name || '',
                ...(lot.items?.map((i: any) => i.product_name || '') || []),
                ...(lot.items?.map((i: any) => i.sku || '') || []),
                ...(lot.items?.map((i: any) => i.internal_code || '') || []),
                ...(lot.items?.map((i: any) => i.internal_name || '') || [])
            ]
            return advancedMatchSearch(vals, searchTerm)
        })

        if (matchedLabels.length === 0) {
            return { isMatch: false, isExact: false, bgClass: '', borderClass: '', badgeText: '', badgeClass: '' }
        }

        if (matchedLabels.length === allLabels.length) {
            return {
                isMatch: true,
                isExact: true,
                bgClass: 'bg-gradient-to-br from-emerald-50 to-emerald-100/50 dark:from-emerald-950/20 dark:to-emerald-900/10',
                borderClass: 'border-emerald-500/80 shadow-[0_0_8px_rgba(16,185,129,0.15)] dark:border-emerald-600/80',
                badgeText: 'Khớp 100%',
                badgeClass: 'bg-emerald-500 text-white dark:bg-emerald-600'
            }
        } else {
            return {
                isMatch: true,
                isExact: false,
                bgClass: 'bg-gradient-to-br from-amber-50 to-amber-100/50 dark:from-amber-950/20 dark:to-amber-900/10',
                borderClass: 'border-amber-500/80 shadow-[0_0_8px_rgba(245,158,11,0.15)] dark:border-amber-600/80',
                badgeText: `Khớp ${matchedLabels.length}/${allLabels.length}`,
                badgeClass: 'bg-amber-500 text-white dark:bg-amber-600'
            }
        }
    }, [searchTerm, lots])

    let bgClass = 'bg-gradient-to-br from-indigo-50 to-purple-50 dark:from-indigo-900/20 dark:to-purple-900/20'
    let borderClass = 'border-indigo-300 dark:border-indigo-700'
    let ringClass = ''
    let opacityClass = ''

    if (isSelected) {
        bgClass = 'bg-gradient-to-br from-blue-100 to-indigo-100 dark:from-blue-900/30 dark:to-indigo-900/30'
        borderClass = 'border-blue-500'
        ringClass = 'ring-2 ring-blue-300'
    } else if (isTargetLot) {
        bgClass = 'bg-gradient-to-br from-purple-100 to-pink-100 dark:from-purple-900/30 dark:to-pink-900/30'
        borderClass = 'border-purple-500'
        ringClass = 'ring-2 ring-purple-300'
    } else if (searchTerm && searchStatus.isMatch) {
        bgClass = searchStatus.bgClass
        borderClass = searchStatus.borderClass
    } else if (isOccupied) {
        bgClass = 'bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-900/10 dark:to-orange-900/10'
        borderClass = 'border-amber-300 dark:border-amber-700'
    }

    if (isMarked) {
        borderClass = 'border-amber-400 dark:border-amber-500'
        ringClass = 'ring-2 ring-amber-400/80 dark:ring-amber-500/80 shadow-md shadow-amber-200/50 dark:shadow-amber-950/50'
        if (!searchTerm || searchStatus.isMatch) {
            bgClass = isOccupied 
                ? 'bg-gradient-to-br from-amber-100/70 to-orange-100/70 dark:from-amber-950/40 dark:to-orange-950/40' 
                : 'bg-amber-50/80 dark:bg-amber-950/30'
        }
    }

    if (isLocked) {
        bgClass = isSelected 
            ? 'bg-rose-50/90 dark:bg-rose-950/40' 
            : 'bg-slate-100/95 dark:bg-slate-900/95'
        borderClass = isSelected
            ? 'border-dashed border-rose-500 ring-2 ring-rose-300 dark:ring-rose-800'
            : 'border-dashed border-rose-400/80 dark:border-rose-500/70 shadow-inner'
        opacityClass = 'opacity-85 hover:opacity-100'
    }

    if (searchTerm) {
        if (!searchStatus.isMatch) {
            opacityClass = 'opacity-30 dark:opacity-20 hover:opacity-80 transition-opacity'
        }
    }

    return (
        <div
            style={{ 
                gridColumn: '1 / -1', 
                minHeight: isEmptyMode 
                    ? '45px' 
                    : (isPrintPage ? (isSanh ? '60px' : (isManualMerge ? '250px' : '125px')) : (isMobile ? '110px' : '150px')),
                height: isPrintPage || isEmptyMode ? 'auto' : '100%',
                width: isEmptyMode ? '100%' : '100%',
                minWidth: isEmptyMode ? '70px' : '0',
                ...(isLocked ? {
                    backgroundImage: `repeating-linear-gradient(
                        -45deg,
                        rgba(244, 63, 94, 0.08),
                        rgba(244, 63, 94, 0.08) 10px,
                        rgba(226, 232, 240, 0.6) 10px,
                        rgba(226, 232, 240, 0.6) 20px
                    )`
                } : {})
            }}
            className={`
                relative ${isAssignmentMode ? (isLocked ? 'cursor-not-allowed opacity-40' : 'cursor-pointer hover:shadow-lg hover:scale-[1.01] hover:z-10') : ''} p-2.5 print:p-1.5 rounded-xl border-2 transition-all
                flex flex-col flex-1 h-full min-h-0 overflow-hidden print:overflow-visible
                ${bgClass} ${borderClass} ${ringClass} ${opacityClass}
                ${isHighlightBlinking ? 'animate-highlight-blink' : ''}
                ${isEmptyMode ? 'items-start justify-start !p-0.5 rounded-md border-[1.5px]' : ''}
            `}
            onClick={() => {
                if (isAssignmentMode) {
                    if (isLocked) return
                    onPositionSelect?.(ids)
                }
            }}
            title={isLocked ? "Vị trí đã bị khóa (không thể gán hàng, không xuất Excel, không tính thống kê)" : undefined}
        >
            {/* Đường gạch chéo */}
            {isLocked && (
                <>
                    <svg className="absolute inset-0 w-full h-full pointer-events-none z-10" preserveAspectRatio="none">
                        <line x1="0" y1="0" x2="100%" y2="100%" stroke="#e11d48" strokeWidth="2" strokeDasharray="6 4" strokeOpacity="0.75" />
                        <line x1="100%" y1="0" x2="0" y2="100%" stroke="#e11d48" strokeWidth="2" strokeDasharray="6 4" strokeOpacity="0.75" />
                    </svg>
                    {!isEmptyMode && (
                        <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-15">
                            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900/90 dark:bg-slate-950/95 text-white shadow-lg border border-rose-500/50 backdrop-blur-xs">
                                <Lock size={12} className="text-rose-400 shrink-0" />
                                <span className="text-[10px] font-black tracking-wider uppercase text-rose-200">ĐÃ KHÓA</span>
                            </div>
                        </div>
                    )}
                </>
            )}
            {/* Top row: badge + code + actions */}
            <div className={`flex items-start justify-between gap-2 ${isEmptyMode ? 'm-0 h-auto' : 'mb-1.5'}`}>
                <div className={`flex items-start gap-2 min-w-0 ${isEmptyMode ? 'justify-center w-full' : ''}`}>
                    {/* Checkbox */}
                    {!isAssignmentMode && !isPrintPage && !isEmptyMode && (
                        <button
                            onClick={(e) => { e.stopPropagation(); onPositionSelect?.(ids) }}
                            className={`w-5 h-5 rounded shrink-0 border-2 transition-all flex items-center justify-center
                                ${isSelected
                                    ? 'bg-blue-500 border-blue-500 text-white shadow-md'
                                    : 'bg-white/90 dark:bg-gray-800/90 border-gray-300 dark:border-gray-500 hover:border-blue-400'
                                }
                            `}
                            title={isSelected ? "Bỏ chọn" : "Chọn vị trí"}
                        >
                            {isSelected && (
                                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                </svg>
                            )}
                        </button>
                    )}
 
                    {/* Big Position Title */}
                    <div className={`flex items-center gap-1.5 min-w-0 ${isEmptyMode ? 'justify-center' : ''}`}>
                        <Maximize2 size={isEmptyMode ? 10 : 14} className="text-indigo-500 dark:text-indigo-400 shrink-0" />
                        <span className={`${isEmptyMode ? 'text-[9px]' : 'text-[9px]'} font-bold text-indigo-700 dark:text-indigo-300 whitespace-nowrap overflow-hidden`}>
                            {zoneBreadcrumb && zoneBreadcrumb.length > 0 && !isEmptyMode
                                ? zoneBreadcrumb.join(' • ')
                                : pos.code
                            }
                        </span>
                        {!isEmptyMode && (
                            <span className="text-[9px] bg-indigo-100 dark:bg-indigo-800/50 text-indigo-600 dark:text-indigo-300 px-1.5 py-0.5 rounded-full font-bold shrink-0 whitespace-nowrap">
                                {mergedLevels && mergedLevels.length > 0 
                                    ? `Gộp ${mergedLevels.length} tầng`
                                    : `${mergedCount} ô gộp`
                                }
                            </span>
                        )}
                        {isLocked && (
                            <span className="flex items-center gap-1 text-[9px] bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-600 px-1.5 py-0.5 rounded-full font-bold shrink-0 whitespace-nowrap animate-in zoom-in-50">
                                <Lock size={10} className="text-slate-600 dark:text-slate-400" />
                                <span>Đã khóa</span>
                            </span>
                        )}
                        {isMarked && (
                            <span
                                onClick={(e) => {
                                    if (onEditMarkNote) {
                                        e.stopPropagation()
                                        onEditMarkNote(pos)
                                    }
                                }}
                                className={`flex items-center gap-1 text-[9px] bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700 px-1.5 py-0.5 rounded-full font-bold shrink-0 whitespace-nowrap animate-in zoom-in-50 ${onEditMarkNote ? 'cursor-pointer hover:bg-amber-200 dark:hover:bg-amber-800 transition' : ''}`}
                                title={markNote ? `Đã đánh dấu: ${markNote}${onEditMarkNote ? ' (Bấm để sửa ghi chú)' : ''}` : `Đã đánh dấu kiểm tra${onEditMarkNote ? ' (Bấm để thêm ghi chú)' : ''}`}
                            >
                                <Bookmark size={10} className="fill-amber-500 text-amber-600" />
                                <span>{markNote ? `Đánh dấu: ${markNote.length > 20 ? markNote.slice(0, 18) + '...' : markNote}` : 'Đã đánh dấu'}</span>
                            </span>
                        )}
                        {searchStatus.isMatch && (
                            <span className={`text-[8px] font-black px-1.5 py-0.5 rounded shrink-0 whitespace-nowrap border border-transparent uppercase tracking-wider ${searchStatus.badgeClass}`}>
                                {searchStatus.badgeText}
                            </span>
                        )}
                    </div>
                </div>
 
                {!isEmptyMode && (
                    <div className="flex items-center gap-1 shrink-0">
                        {!isAssignmentMode && isOccupied && aggregatedItems.length > 0 && !isPrintPage && (
                            <button
                                onClick={(e) => { e.stopPropagation(); onViewDetails?.(pos.lot_id!) }}
                                className="text-gray-400 hover:text-blue-600 dark:text-gray-500 dark:hover:text-blue-400 transition-colors"
                                title="Xem chi tiết LOT"
                            >
                                <Eye size={14} />
                            </button>
                        )}
                        {isTargetLot && (
                            <div className="w-2.5 h-2.5 rounded-full bg-purple-500 animate-pulse" />
                        )}
                        {!isAssignmentMode && !isPrintPage && (
                            <button
                                onClick={(e) => { e.preventDefault(); e.stopPropagation(); onPositionMenu?.(pos, e) }}
                                className="text-gray-300 hover:text-gray-600 dark:text-gray-600 dark:hover:text-gray-300 transition-colors p-0.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
                                title="Tùy chọn"
                            >
                                <MoreHorizontal size={16} />
                            </button>
                        )}
                    </div>
                )}
            </div>
 
            {/* Content: Aggregated product summary */}
            {!isEmptyMode && (aggregatedItems.length > 0 || (levelGroups && levelGroups.length > 0)) ? (
                <div className={`flex flex-col gap-1.5 flex-1 ${isPrintPage ? 'overflow-visible' : 'overflow-y-auto'} custom-scrollbar pr-1`}>
                    {levelGroups && levelGroups.length > 0 ? (
                        <div className="space-y-2">
                            {levelGroups.map((group, gIdx) => (
                                <div key={gIdx} className="border-l-2 border-indigo-200 dark:border-indigo-800 pl-2 py-0.5 bg-indigo-50/30 dark:bg-indigo-900/10 rounded-r">
                                    <div className="text-[9px] font-bold text-indigo-600 dark:text-indigo-400 mb-1 flex items-center gap-1">
                                        <Layers size={10} /> {group.name}
                                    </div>
                                    <div className="grid gap-y-0.5 items-start" style={{ gridTemplateColumns: '1fr auto', columnGap: '6px' }}>
                                        {group.items.length > 0 ? (
                                            group.items.map((item, idx) => {
                                                const nameObj = displayInternalCode && item.internal_name ? item.internal_name : item.product_name;
                                                const codeObj = displayInternalCode && item.internal_code ? item.internal_code : item.sku;
                                                return (
                                                    <React.Fragment key={idx}>
                                                        <span className="text-[10px] text-gray-600 dark:text-gray-300 line-clamp-1">
                                                            {nameObj}{nameObj ? ` (${codeObj || '-'})` : (codeObj || '-')}
                                                            {item.production_name && <span className="ml-1.5 px-1 bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 font-bold rounded text-[8px]" title={`Lệnh SX: ${item.production_code || ''}`}>{item.production_name} {item.production_lot_code ? `| ${item.production_lot_code}` : ''}</span>}
                                                        </span>
                                                        <span className="text-[10px] font-mono text-blue-600 dark:text-blue-400 font-bold whitespace-nowrap text-right">
                                                            : {item.quantity} {item.unit || '-'}
                                                            {item.lotCodes && item.lotCodes.length > 0 && (
                                                                <span className="text-[9px] text-gray-500 font-normal ml-1">
                                                                    ({item.lotCodes.length} PL)
                                                                </span>
                                                            )}
                                                        </span>
                                                    </React.Fragment>
                                                )
                                            })
                                        ) : (
                                            group.emptyNotes && group.emptyNotes.length > 0 ? (
                                                <div className="col-span-2 flex flex-col gap-0.5 text-[9.5px] text-sky-800 dark:text-sky-300 font-medium">
                                                    {group.emptyNotes.map((en, enIdx) => (
                                                        <div key={enIdx} className="flex items-start gap-1">
                                                            <StickyNote size={10} className="shrink-0 mt-0.5 text-sky-600" />
                                                            <span><strong>{en.code}:</strong> {en.note}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <span className={`text-[10px] text-gray-400 dark:text-gray-500 italic col-span-2 ${isPrintPage ? 'not-italic font-mono uppercase' : ''}`}>Trống</span>
                                            )
                                        )}
                                        {group.items.length > 0 && group.emptyNotes && group.emptyNotes.length > 0 && (
                                            <div className="col-span-2 mt-0.5 pt-0.5 border-t border-sky-200/70 dark:border-sky-800/60 flex flex-col gap-0.5 text-[9px] text-sky-800 dark:text-sky-300 font-medium">
                                                {group.emptyNotes.map((en, enIdx) => (
                                                    <div key={enIdx} className="flex items-start gap-1">
                                                        <StickyNote size={9} className="shrink-0 mt-0.5 text-sky-600" />
                                                        <span><strong>{en.code}:</strong> {en.note}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="grid gap-y-0.5 items-start" style={{ gridTemplateColumns: '1fr auto', columnGap: '6px' }}>
                            {aggregatedItems.slice(0, isMobile ? 3 : 5).map((item, idx) => {
                                const nameObj = displayInternalCode && item.internal_name ? item.internal_name : item.product_name;
                                const codeObj = displayInternalCode && item.internal_code ? item.internal_code : item.sku;
                                return (
                                    <React.Fragment key={idx}>
                                        <span className="text-[10px] text-gray-600 dark:text-gray-300">
                                            {nameObj}{nameObj ? ` (${codeObj || '-'})` : (codeObj || '-')}
                                            {item.production_name && <span className="ml-1.5 px-1 bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 font-bold rounded text-[8px]" title={`Lệnh SX: ${item.production_code || ''}`}>{item.production_name} {item.production_lot_code ? `| ${item.production_lot_code}` : ''}</span>}
                                        </span>
                                        <span className="text-[10px] font-mono text-blue-600 dark:text-blue-400 font-bold whitespace-nowrap text-right" style={{ verticalAlign: 'middle' }}>
                                            : {item.quantity} {item.unit || '-'}
                                            {item.lotCodes && item.lotCodes.length > 0 && (
                                                <span className="text-[9px] text-gray-500 font-normal ml-1">
                                                    ({item.lotCodes.length} PL)
                                                </span>
                                            )}
                                        </span>
                                    </React.Fragment>
                                )
                            })}
 
                            {aggregatedItems.length > (isMobile ? 3 : 5) && (() => {
                                const others = aggregatedItems.slice(isMobile ? 3 : 5);
                                const unitSums: Record<string, { display: string, qty: number }> = {};
                                others.forEach((curr: any) => {
                                    const unit = curr.unit || '-';
                                    const key = canonicalizeUnit(unit);
                                    unitSums[key] = {
                                        display: unitSums[key]?.display || unit,
                                        qty: (unitSums[key]?.qty || 0) + curr.quantity
                                    };
                                });

                                const summaryText = Object.values(unitSums)
                                    .map(({ display, qty }) => `${qty} ${display}`)
                                    .join(' và ');
 
                                return (
                                    <React.Fragment>
                                        <span className="text-[10px] text-gray-500 dark:text-gray-400 italic">Các mặt hàng khác</span>
                                        <span className="text-[10px] font-mono text-blue-500 dark:text-blue-500 font-bold whitespace-nowrap text-right">
                                            : {summaryText}
                                        </span>
                                    </React.Fragment>
                                );
                            })()}
                        </div>
                    )}
                </div>
            ) : (
                !isEmptyMode && (
                    emptyPositionNotes.length > 0 ? (
                        <div className="flex-1 flex flex-col items-start justify-center gap-1 px-1 py-0.5">
                            {emptyPositionNotes.map((en, enIdx) => (
                                <div key={enIdx} className="flex items-start gap-1 text-[9.5px] font-medium text-sky-800 dark:text-sky-200">
                                    <StickyNote size={10} className="shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
                                    <span><strong>{en.code}:</strong> {en.note}</span>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="flex-1 flex items-center justify-center">
                            <span className={`text-[10px] text-gray-400 font-medium ${isPrintPage ? 'font-mono uppercase not-italic' : 'italic'}`}>
                                {isPrintPage ? 'Trống' : 'Ô lớn trống — gán LOT để sử dụng'}
                            </span>
                        </div>
                    )
                )
            )}
 
            {/* Footer: original position codes - Hide in print view */}
            {!isPrintPage && (
                <div className="flex items-center gap-1 mt-1 pt-1 border-t border-indigo-200/50 dark:border-indigo-700/30 overflow-hidden">
                    <span className="text-[7px] text-gray-400 dark:text-gray-500 shrink-0">Gồm:</span>
                    <div className="flex gap-0.5 overflow-hidden whitespace-nowrap">
                        {originalCodes.map((code: string, i: number) => (
                            <span key={i} className="text-[7px] px-0.5 bg-white/60 dark:bg-gray-800/40 rounded text-gray-500 dark:text-gray-400 font-mono">
                                {code}
                            </span>
                        ))}
                    </div>
                </div>
            )}
        </div>
    )
}, (prev, next) => {
    return prev.pos.id === next.pos.id &&
        prev.pos.lot_id === next.pos.lot_id &&
        prev.isMobile === next.isMobile &&
        prev.isOccupied === next.isOccupied &&
        prev.isSelected === next.isSelected &&
        prev.isTargetLot === next.isTargetLot &&
        prev.isMarked === next.isMarked &&
        prev.markNote === next.markNote &&
        prev.emptyPositionNotes === next.emptyPositionNotes &&
        prev.levelGroups === next.levelGroups &&
        prev.isLocked === next.isLocked &&
        prev.aggregatedItems === next.aggregatedItems &&
        prev.isAssignmentMode === next.isAssignmentMode &&
        prev.isHighlightBlinking === next.isHighlightBlinking &&
        prev.displayInternalCode === next.displayInternalCode &&
        prev.isPrintPage === next.isPrintPage &&
        prev.isGrouped === next.isGrouped &&
        prev.isSanh === next.isSanh &&
        prev.isManualMerge === next.isManualMerge &&
        prev.isEmptyMode === next.isEmptyMode &&
        prev.searchTerm === next.searchTerm &&
        prev.lots === next.lots
});

export default MergedBigCell;
