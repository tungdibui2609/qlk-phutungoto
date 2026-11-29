'use client'
import React from 'react'
import { Eye, MoreHorizontal, Package, Bookmark, Lock, PackageOpen, Plus, Calendar, X, StickyNote } from 'lucide-react'
import { Database } from '@/lib/database.types'
import { TagDisplay } from '@/components/lots/TagDisplay'
import { advancedMatchSearch } from '@/lib/searchUtils'
import { decodeSTT } from '@/lib/numberUtils'
import { LoosePositionConfig } from '@/app/api/warehouses/positions/loose/route'
import { ProposalItem } from '@/lib/warehouseAdjustmentService'

type Position = Database['public']['Tables']['positions']['Row']

interface PositionWithZone extends Position {
    zone_id?: string | null
}

const PositionCell = React.memo<{
    pos: PositionWithZone,
    cellHeight: number,
    cellWidth: number,
    isMobile: boolean,
    isOccupied: boolean,
    isSelected: boolean,
    isTargetLot: boolean,
    isMarked?: boolean,
    markNote?: string,
    positionNote?: string,
    isLocked?: boolean,
    looseConfig?: LoosePositionConfig | null,
    lotDetail: any,
    isAssignmentMode: boolean,
    isHighlightBlinking: boolean,
    displayInternalCode?: boolean,
    isGrouped?: boolean,
    onPositionSelect?: (id: string | string[]) => void,
    onViewDetails?: (lotId: string) => void,
    onPositionMenu?: (pos: any, event: React.MouseEvent) => void,
    onEditMarkNote?: (pos: any) => void,
    onEditPositionNote?: (pos: any) => void,
    isPrintPage?: boolean,
    isSanh?: boolean,
    isEmptyMode?: boolean,
    searchTerm?: string,
    visualReviewItem?: ProposalItem | null,
    visualReviewTargetItem?: ProposalItem | null,
    isCurrentActiveReview?: boolean,
    onSelectVisualReviewItem?: (posId: string) => void
}>(({
    pos, cellHeight, cellWidth, isMobile, isOccupied, isSelected,
    isTargetLot, isMarked, markNote, positionNote, isLocked, looseConfig, lotDetail, isAssignmentMode, isHighlightBlinking, displayInternalCode, isGrouped,
    onPositionSelect, onViewDetails, onPositionMenu, onEditMarkNote, onEditPositionNote, isPrintPage, isSanh, isEmptyMode, searchTerm = '',
    visualReviewItem, visualReviewTargetItem, isCurrentActiveReview, onSelectVisualReviewItem
}) => {
    const ids = (pos as any).realIds || [pos.id]
    const lotStt = lotDetail?.daily_seq ? decodeSTT(lotDetail.daily_seq) : ''

    const [showPeelingDatesModal, setShowPeelingDatesModal] = React.useState(false)

    const peelingDatesList: string[] = React.useMemo(() => {
        if (!lotDetail) return []
        const fromMeta = Array.isArray(lotDetail.metadata?.peeling_dates)
            ? lotDetail.metadata.peeling_dates
            : (Array.isArray(lotDetail.metadata?.production_dates) ? lotDetail.metadata.production_dates : [])
        const set = new Set<string>()
        if (lotDetail.peeling_date) {
            try {
                const s = new Date(lotDetail.peeling_date).toISOString().split('T')[0]
                if (s) set.add(s)
            } catch {
                set.add(String(lotDetail.peeling_date).split('T')[0])
            }
        }
        fromMeta.forEach((d: any) => {
            if (!d) return
            try {
                const s = new Date(d).toISOString().split('T')[0]
                if (s) set.add(s)
            } catch {
                set.add(String(d).split('T')[0])
            }
        })
        return Array.from(set).filter(Boolean).sort()
    }, [lotDetail])

    const searchStatus = React.useMemo(() => {
        if (!searchTerm || !lotDetail || !lotDetail.box_labels || lotDetail.box_labels.length === 0) {
            return { isMatch: false, isExact: false, bgClass: '', borderClass: '', badgeText: '', badgeClass: '' }
        }

        const labels = lotDetail.box_labels
        const matchedLabels = labels.filter((label: any) => {
            const vals = [
                label.code,
                label.semi_finished_lot_code || '',
                label.finished_lot_code || '',
                lotDetail.code || '',
                lotStt || '',
                lotStt ? `STT: ${lotStt}` : '',
                lotStt ? `#${lotStt}` : '',
                lotDetail.products?.name || '',
                lotDetail.products?.sku || '',
                lotDetail.products?.internal_code || '',
                lotDetail.products?.internal_name || '',
                ...(lotDetail.items?.map((i: any) => i.product_name || '') || []),
                ...(lotDetail.items?.map((i: any) => i.sku || '') || []),
                ...(lotDetail.items?.map((i: any) => i.internal_code || '') || []),
                ...(lotDetail.items?.map((i: any) => i.internal_name || '') || [])
            ]
            return advancedMatchSearch(vals, searchTerm)
        })

        if (matchedLabels.length === 0) {
            return { isMatch: false, isExact: false, bgClass: '', borderClass: '', badgeText: '', badgeClass: '' }
        }

        if (matchedLabels.length === labels.length) {
            return {
                isMatch: true,
                isExact: true,
                bgClass: 'bg-emerald-50 dark:bg-emerald-950/20',
                borderClass: 'border-emerald-500/80 shadow-[0_0_8px_rgba(16,185,129,0.15)] dark:border-emerald-600/80',
                badgeText: '100%',
                badgeClass: 'bg-emerald-500 text-white dark:bg-emerald-600'
            }
        } else {
            return {
                isMatch: true,
                isExact: false,
                bgClass: 'bg-amber-50 dark:bg-amber-950/20',
                borderClass: 'border-amber-500/80 shadow-[0_0_8px_rgba(245,158,11,0.15)] dark:border-amber-600/80',
                badgeText: `${matchedLabels.length}/${labels.length}`,
                badgeClass: 'bg-amber-500 text-white dark:bg-amber-600'
            }
        }
    }, [searchTerm, lotDetail])

    let bgClass = 'bg-white dark:bg-gray-700'
    let borderClass = 'border-gray-200 dark:border-gray-600'
    let ringClass = ''
    let opacityClass = ''

    const effectivePositionNote = !isOccupied && !pos.lot_id ? (positionNote || '').trim() : ''

    if (isSelected) {
        bgClass = 'bg-blue-50 dark:bg-blue-900/30'
        borderClass = 'border-blue-500'
        ringClass = 'ring-2 ring-blue-300'
    } else if (isTargetLot) {
        bgClass = 'bg-purple-100 dark:bg-purple-900/40'
        borderClass = 'border-purple-500'
        ringClass = 'ring-2 ring-purple-300'
    } else if (searchTerm && searchStatus.isMatch) {
        bgClass = searchStatus.bgClass
        borderClass = searchStatus.borderClass
    } else if (isOccupied) {
        bgClass = 'bg-amber-50 dark:bg-amber-900/10'
        borderClass = 'border-amber-200 dark:border-amber-800'
    } else if (effectivePositionNote) {
        bgClass = 'bg-sky-50/75 dark:bg-sky-950/30'
        borderClass = 'border-sky-300 dark:border-sky-700'
    }

    if (isMarked) {
        borderClass = 'border-amber-400 dark:border-amber-500'
        ringClass = 'ring-2 ring-amber-400/80 dark:ring-amber-500/80 shadow-sm'
        if (!searchTerm || searchStatus.isMatch) {
            bgClass = isOccupied 
                ? 'bg-amber-100/60 dark:bg-amber-950/40' 
                : 'bg-amber-50/90 dark:bg-amber-950/30'
        }
    }

    if (looseConfig) {
        if (!isLocked && !isMarked) {
            borderClass = looseConfig.isClosed
                ? 'border-amber-400/90 dark:border-amber-500/90 shadow-xs'
                : 'border-emerald-500 dark:border-emerald-400 ring-1 ring-emerald-400/50 shadow-xs'
            if (!searchTerm || searchStatus.isMatch) {
                bgClass = looseConfig.isClosed
                    ? (isOccupied ? 'bg-amber-50/90 dark:bg-amber-950/40' : 'bg-amber-50/50 dark:bg-amber-950/20')
                    : (isOccupied ? 'bg-emerald-50/90 dark:bg-emerald-950/40' : 'bg-emerald-50/50 dark:bg-emerald-950/20')
            }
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

    // ── CHẾ ĐỘ DUYỆT TRỰC QUAN TRÊN BẢN ĐỒ (Visual Map Review Mode) ──
    if (visualReviewItem) {
        if (visualReviewItem.action_type === 'CLEAR') {
            borderClass = 'border-rose-500 dark:border-rose-500'
            ringClass = 'ring-3 ring-rose-500/80 shadow-[0_0_12px_rgba(244,63,94,0.45)]'
            bgClass = 'bg-rose-50 dark:bg-rose-950/60'
        } else if (visualReviewItem.action_type === 'SET_QTY') {
            borderClass = 'border-amber-500 dark:border-amber-400'
            ringClass = 'ring-3 ring-amber-400/80 shadow-[0_0_12px_rgba(251,191,36,0.45)]'
            bgClass = 'bg-amber-50 dark:bg-amber-950/60'
        } else if (visualReviewItem.action_type === 'MOVE') {
            borderClass = 'border-cyan-500 dark:border-cyan-400'
            ringClass = 'ring-3 ring-cyan-400/80 shadow-[0_0_12px_rgba(6,182,212,0.45)]'
            bgClass = 'bg-cyan-50 dark:bg-cyan-950/60'
        } else if (visualReviewItem.action_type === 'ASSIGN_LOT') {
            borderClass = 'border-purple-500 dark:border-purple-400'
            ringClass = 'ring-3 ring-purple-400/80 shadow-[0_0_12px_rgba(168,85,247,0.45)]'
            bgClass = 'bg-purple-50 dark:bg-purple-950/60'
        } else if (visualReviewItem.action_type === 'NOTE') {
            borderClass = 'border-emerald-500 dark:border-emerald-400'
            ringClass = 'ring-3 ring-emerald-400/80 shadow-[0_0_12px_rgba(16,185,129,0.45)]'
            bgClass = 'bg-emerald-50 dark:bg-emerald-950/60'
        }

        if (isCurrentActiveReview) {
            ringClass = 'ring-4 ring-amber-500 ring-offset-2 ring-offset-white dark:ring-offset-slate-900 shadow-[0_0_20px_rgba(245,158,11,0.75)] z-20 scale-[1.03]'
        }
    } else if (visualReviewTargetItem) {
        borderClass = 'border-dashed border-sky-500 dark:border-sky-400'
        ringClass = 'ring-2 ring-sky-400/70 shadow-[0_0_10px_rgba(56,189,248,0.4)]'
        bgClass = 'bg-sky-50/90 dark:bg-sky-950/50'
    }

    return (
        <div
            id={`pos-${pos.id}`}
            data-position-id={pos.id}
            data-position-code={pos.code}
            style={{
                height: isEmptyMode 
                    ? 'auto'
                    : (cellHeight > 0 
                        ? `${cellHeight}px` 
                        : (isPrintPage ? '100%' : (isMobile ? '100px' : '145px'))),
                minHeight: isEmptyMode
                    ? '45px'
                    : (cellHeight > 0 
                        ? `${cellHeight}px` 
                        : (isPrintPage ? (isSanh ? '60px' : '145px') : (isMobile ? '100px' : '145px'))),
                width: isEmptyMode 
                    ? '100%' 
                    : (cellWidth > 0 ? `${cellWidth}px` : '100%'),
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
                relative ${isAssignmentMode ? (isLocked ? 'cursor-not-allowed opacity-40' : 'cursor-pointer hover:shadow-lg hover:scale-[1.02] hover:z-10') : ''} ${isMobile ? 'p-0.5' : 'p-1'} rounded-lg border-2 transition-all
                flex flex-col justify-between overflow-hidden
                ${bgClass} ${borderClass} ${ringClass} ${opacityClass}
                ${isHighlightBlinking ? 'animate-highlight-blink' : ''}
                ${isPrintPage && !isEmptyMode ? `min-h-${isSanh ? '0' : '[125px]'} h-${isSanh ? 'auto' : '[125px]'} print:overflow-visible` : ''}
                ${isEmptyMode ? 'items-start justify-start !p-0.5 rounded-md border-[1.5px] print:rounded-none print:border-stone-300' : ''}
            `}
            onClick={() => {
                if (visualReviewItem && onSelectVisualReviewItem) {
                    onSelectVisualReviewItem(pos.id)
                    return
                }
                if (visualReviewTargetItem && onSelectVisualReviewItem) {
                    onSelectVisualReviewItem(visualReviewTargetItem.position_id)
                    return
                }
                if (isAssignmentMode) {
                    if (isLocked) return
                    onPositionSelect?.(ids)
                }
            }}
            title={isLocked ? "Vị trí đã bị khóa (không thể gán hàng, không xuất Excel, không tính thống kê)" : (visualReviewItem ? `Đang đề xuất: ${visualReviewItem.action_type === 'CLEAR' ? 'Xuất rỗng' : (visualReviewItem.action_type === 'SET_QTY' ? `Sửa SL: ${visualReviewItem.current_quantity ?? '?'} ➔ ${visualReviewItem.new_quantity}` : (visualReviewItem.action_type === 'ASSIGN_LOT' ? `Gắn STT ${visualReviewItem.lot_stt || visualReviewItem.lot_code}` : (visualReviewItem.action_type === 'NOTE' ? `Ghi chú: ${visualReviewItem.note || ''}` : `Chuyển sang ${visualReviewItem.target_position_code}`)))}` : (visualReviewTargetItem ? `Đích nhận hàng chuyển từ ${visualReviewTargetItem.position_code}` : undefined))}
        >
            {/* Huy hiệu Chế Độ Duyệt Trực Quan (Visual Review Badge) */}
            {visualReviewItem && (
                <div className="absolute top-0 inset-x-0 z-20 flex items-center justify-between px-1 py-0.5 pointer-events-none text-[8.5px] font-black uppercase tracking-wider shadow-sm backdrop-blur-xs">
                    {visualReviewItem.action_type === 'CLEAR' && (
                        <span className="w-full text-center bg-rose-600 text-white py-0.5 rounded text-[8px] font-black shadow-xs">
                            🔴 XUẤT RỖNG (X)
                        </span>
                    )}
                    {visualReviewItem.action_type === 'SET_QTY' && (
                        <span className="w-full text-center bg-amber-500 text-slate-950 py-0.5 rounded text-[8px] font-black shadow-xs truncate px-0.5">
                            {visualReviewItem.current_quantity ?? '?'} ➔ {visualReviewItem.new_quantity} {visualReviewItem.unit || 'th'}
                        </span>
                    )}
                    {visualReviewItem.action_type === 'MOVE' && (
                        <span className="w-full text-center bg-cyan-600 text-white py-0.5 rounded text-[8px] font-black shadow-xs truncate px-0.5">
                            ➔ {visualReviewItem.target_position_code || '---'}
                        </span>
                    )}
                    {visualReviewItem.action_type === 'ASSIGN_LOT' && (
                        <span className="w-full text-center bg-purple-600 text-white py-0.5 rounded text-[8px] font-black shadow-xs truncate px-0.5">
                            🏷️ GẮN {visualReviewItem.lot_stt || visualReviewItem.lot_code || 'LOT'}
                        </span>
                    )}
                    {visualReviewItem.action_type === 'NOTE' && (
                        <span className="w-full text-center bg-emerald-600 text-white py-0.5 rounded text-[8px] font-black shadow-xs truncate px-0.5">
                            📝 GHI CHÚ
                        </span>
                    )}
                </div>
            )}
            {!visualReviewItem && visualReviewTargetItem && (
                <div className="absolute top-0 inset-x-0 z-20 flex items-center justify-between px-1 py-0.5 pointer-events-none text-[8px] font-black uppercase tracking-wider shadow-sm backdrop-blur-xs">
                    <span className="w-full text-center bg-sky-600 text-white py-0.5 rounded text-[8px] font-black shadow-xs truncate px-0.5">
                        📥 TỪ {visualReviewTargetItem.position_code}
                    </span>
                </div>
            )}
            {/* Đường gạch chéo & Huy hiệu ĐÃ KHÓA */}
            {isLocked && (
                <>
                    {/* SVG đường gạch chéo X nổi bật */}
                    <svg className="absolute inset-0 w-full h-full pointer-events-none z-10" preserveAspectRatio="none">
                        <line x1="0" y1="0" x2="100%" y2="100%" stroke="#e11d48" strokeWidth="2" strokeDasharray="6 4" strokeOpacity="0.75" />
                        <line x1="100%" y1="0" x2="0" y2="100%" stroke="#e11d48" strokeWidth="2" strokeDasharray="6 4" strokeOpacity="0.75" />
                    </svg>
                    {!isEmptyMode && (
                        <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-15">
                            <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900/90 dark:bg-slate-950/95 text-white shadow-lg border border-rose-500/50 backdrop-blur-xs">
                                <Lock size={10} className="text-rose-400 shrink-0" />
                                <span className="text-[8.5px] font-black tracking-wider uppercase text-rose-200">ĐÃ KHÓA</span>
                            </div>
                        </div>
                    )}
                </>
            )}
            {!isAssignmentMode && !isPrintPage && (
                <button
                    onClick={(e) => {
                        e.stopPropagation()
                        onPositionSelect?.(ids)
                    }}
                    className={`
                        absolute bottom-1 left-1 z-20 w-4 h-4 rounded
                        border-2 transition-all duration-150
                        flex items-center justify-center
                        ${isSelected
                            ? 'bg-blue-500 border-blue-500 text-white shadow-md'
                            : 'bg-white/90 dark:bg-gray-800/90 border-gray-300 dark:border-gray-500 hover:border-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30'
                        }
                    `}
                    title={isSelected ? "Bỏ chọn vị trí" : "Chọn vị trí"}
                >
                    {isSelected && (
                        <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                        </svg>
                    )}
                </button>
            )}
            
            <div className={`flex justify-center items-start w-full relative mb-1 shrink-0 ${isEmptyMode ? 'h-auto !mb-0' : ''}`}>
                {!isAssignmentMode && isOccupied && lotDetail && !isPrintPage && (
                    <button
                        onClick={(e) => {
                            e.stopPropagation()
                            onViewDetails?.(pos.lot_id!)
                        }}
                        className="absolute left-0 top-0 text-gray-400 hover:text-blue-600 dark:text-gray-500 dark:hover:text-blue-400 transition-colors z-20"
                        title="Xem chi tiết LOT"
                    >
                        <Eye size={12} />
                    </button>
                )}

                <div className={`font-mono ${isGrouped ? 'text-[8px]' : 'text-[10px]'} flex justify-center items-center gap-1 ${isLocked ? 'text-rose-700 dark:text-rose-400 font-extrabold' : 'text-black dark:text-white font-bold'} leading-tight w-full text-center ${isEmptyMode ? 'whitespace-nowrap px-1 overflow-hidden' : (cellWidth === 0 && !isGrouped ? 'whitespace-nowrap px-1' : 'break-all px-0.5')}`} style={{ minWidth: 0 }}>
                    {isLocked && <Lock size={10} className="text-rose-500 shrink-0" />}
                    <span>{pos.code}</span>
                </div>

                {!isAssignmentMode && !isPrintPage && (
                    <button
                        onClick={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            onPositionMenu?.(pos, e)
                        }}
                        className="absolute right-0 top-0 text-gray-300 hover:text-gray-600 dark:text-gray-600 dark:hover:text-gray-300 transition-colors z-40 p-0.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-bl-lg"
                        title="Tùy chọn"
                    >
                        <MoreHorizontal size={14} />
                    </button>
                )}

                <div className={`flex items-center gap-0.5 absolute ${!isAssignmentMode && !isPrintPage ? 'right-5' : 'right-0'} top-0`}>
                    {isLocked && (
                        <div title="Vị trí đã bị khóa" className="text-slate-400 dark:text-slate-500 animate-in zoom-in-50 duration-150">
                            <Lock size={12} />
                        </div>
                    )}
                    {isMarked && (
                        <div
                            title={markNote ? `Đánh dấu kiểm tra: ${markNote}${onEditMarkNote ? ' (Bấm để sửa ghi chú)' : ''}` : `Vị trí đánh dấu kiểm tra${onEditMarkNote ? ' (Bấm để thêm ghi chú)' : ''}`}
                            onClick={(e) => {
                                if (onEditMarkNote) {
                                    e.stopPropagation()
                                    onEditMarkNote(pos)
                                }
                            }}
                            className={`text-amber-500 animate-in zoom-in-50 duration-150 ${onEditMarkNote ? 'cursor-pointer hover:scale-125 transition-transform' : ''}`}
                        >
                            <Bookmark size={12} className="fill-amber-500 text-amber-600" />
                        </div>
                    )}
                    {isTargetLot && (
                        <div title="Đang chọn" className="w-2 h-2 rounded-full bg-purple-500 animate-pulse" />
                    )}
                </div>
            </div>

            {lotDetail && isOccupied && !isEmptyMode ? (
                <div className="flex flex-col items-center w-full flex-1 min-h-0 gap-0.5 mt-0.5">
                    {/* Loose Position Header if configured */}
                    {looseConfig && (
                        <div
                            className={`w-full px-1 py-0.5 mb-0.5 rounded text-[8px] font-bold flex items-center justify-between gap-1 shadow-2xs shrink-0 select-none ${
                                looseConfig.isClosed
                                    ? 'bg-amber-500/15 dark:bg-amber-500/25 text-amber-900 dark:text-amber-200 border border-amber-400/50'
                                    : 'bg-emerald-500/15 dark:bg-emerald-500/25 text-emerald-900 dark:text-emerald-200 border border-emerald-500/50'
                            }`}
                            title={`Ô Hàng Lẻ: ${looseConfig.productName} (${looseConfig.isClosed ? 'Đang Đóng - Không tính tồn kho' : 'Đang Mở - Tính vào tồn kho chốt sổ'})`}
                        >
                            <div className="flex items-center gap-1 min-w-0">
                                <PackageOpen size={9} className={looseConfig.isClosed ? 'text-amber-600 shrink-0' : 'text-emerald-600 shrink-0'} />
                                <span className="truncate font-black uppercase text-[7.5px] tracking-tight">{looseConfig.productName}</span>
                            </div>
                            <span className={`px-1 py-0.2 rounded text-[6.5px] font-extrabold uppercase shrink-0 ${
                                looseConfig.isClosed
                                    ? 'bg-amber-600/20 text-amber-800 dark:text-amber-300'
                                    : 'bg-emerald-600/20 text-emerald-800 dark:text-emerald-300'
                            }`}>
                                {looseConfig.isClosed ? '⏸️ ĐÓNG' : '🟢 MỞ'}
                            </span>
                        </div>
                    )}
                    {searchStatus.isMatch && (
                        <div className="mb-0.5 shrink-0">
                            <div className={`text-[8px] font-black px-1 rounded leading-tight text-center w-fit mx-auto border border-transparent uppercase tracking-wider ${searchStatus.badgeClass}`}>
                                Khớp {searchStatus.badgeText}
                            </div>
                        </div>
                    )}
                    {/* Lot STT / Code at top */}
                    <div className="flex items-center justify-center gap-1 w-full shrink-0 px-0.5 flex-wrap">
                        {lotStt ? (
                            <span 
                                className="inline-flex items-center px-1.5 py-0.5 rounded text-[8px] font-black bg-orange-600 text-white shadow-2xs leading-none tracking-tight shrink-0" 
                                title={lotDetail.code ? `Số thứ tự LOT: ${lotStt} (Mã LOT: ${lotDetail.code})` : `Số thứ tự LOT: ${lotStt}`}
                            >
                                STT: {lotStt}
                            </span>
                        ) : (
                            <span 
                                className="inline-flex items-center px-1 py-0.2 rounded text-[7.5px] font-medium text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 leading-none shrink-0" 
                                title={lotDetail.code ? `Lô hàng này chưa được gán STT (Mã LOT: ${lotDetail.code})` : "Lô hàng này chưa được gán STT"}
                            >
                                Ko có STT
                            </span>
                        )}
                        {!searchTerm && (
                            <span 
                                className={`${isGrouped ? 'text-[8px]' : 'text-[9.5px]'} font-bold leading-tight ${isTargetLot ? 'text-purple-700 dark:text-purple-300' : 'text-gray-900 dark:text-gray-100'} ${isGrouped ? 'break-all' : 'truncate max-w-full'}`} 
                                title={lotDetail.code}
                            >
                                {lotDetail.code}
                            </span>
                        )}
                    </div>

                    {lotDetail.productions?.name && (
                        <div className="flex flex-col gap-0.5 items-center w-full">
                            <div className="text-[9px] font-bold text-rose-500 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/30 px-1 rounded leading-tight line-clamp-1 text-center w-fit mx-auto" title={`Lệnh SX: ${lotDetail.productions.code || ''}`}>
                                {lotDetail.productions.name}
                            </div>
                            {lotDetail.production_lot_code && (
                                <div className="text-[8px] font-mono font-medium text-slate-500 dark:text-slate-400 leading-tight truncate w-full text-center" title={`Mã Lot SX: ${lotDetail.production_lot_code}`}>
                                    {lotDetail.production_lot_code}
                                </div>
                            )}
                        </div>
                    )}

                    <div className="w-full space-y-1 flex-1 min-h-0">
                        {lotDetail.items?.map((item: any, idx: number) => {
                            const nameObj = displayInternalCode && item.internal_name ? item.internal_name : item.product_name;
                            const codeObj = displayInternalCode && item.internal_code ? item.internal_code : item.sku;
                            return (
                                <div key={idx} className="flex flex-col gap-0.5 w-full text-center border-b border-black/5 dark:border-white/5 last:border-0 pb-0.5 last:pb-0 shrink-0">
                                    {nameObj && (
                                        <div className="text-[9px] text-gray-600 dark:text-gray-300 leading-tight line-clamp-2" title={nameObj}>
                                            {nameObj}
                                        </div>
                                    )}
                                    <div className="text-[9px] font-mono text-blue-600 dark:text-blue-400 font-bold break-words">
                                        {codeObj || '-'} : {item.quantity} {item.unit || '-'}
                                        {isPrintPage && lotDetail.code && (
                                            <span className="text-[8px] text-gray-500 font-normal ml-1">
                                                (1 PL)
                                            </span>
                                        )}
                                    </div>
                                    {item.tags && item.tags.length > 0 && (
                                        <TagDisplay
                                            tags={item.tags}
                                            variant="compact"
                                            placeholderMap={{ '@': codeObj || '' }}
                                            className="mt-0.5"
                                        />
                                    )}
                                </div>
                            )
                        })}
                    </div>

                    {/* Date info at bottom: Ngày sản xuất trên, Ngày nhập kho dưới */}
                    {(() => {
                        const formatDate = (dateStr: string) => {
                            if (!dateStr) return '';
                            try {
                                const d = new Date(dateStr);
                                if (isNaN(d.getTime())) {
                                    const parts = String(dateStr).split('T')[0].split('-');
                                    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0].slice(-2)}`;
                                    return dateStr;
                                }
                                const day = String(d.getDate()).padStart(2, '0');
                                const month = String(d.getMonth() + 1).padStart(2, '0');
                                const year = String(d.getFullYear()).slice(-2);
                                return `${day}/${month}/${year}`;
                            } catch {
                                return dateStr;
                            }
                        };

                        const formatFullDate = (dateStr: string) => {
                            if (!dateStr) return '';
                            try {
                                const d = new Date(dateStr);
                                if (isNaN(d.getTime())) {
                                    const parts = String(dateStr).split('T')[0].split('-');
                                    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
                                    return dateStr;
                                }
                                const day = String(d.getDate()).padStart(2, '0');
                                const month = String(d.getMonth() + 1).padStart(2, '0');
                                const year = String(d.getFullYear());
                                return `${day}/${month}/${year}`;
                            } catch {
                                return dateStr;
                            }
                        };

                        const primaryMfgDate = peelingDatesList.length > 0 ? peelingDatesList[0] : lotDetail.peeling_date;
                        const mfg = primaryMfgDate ? `SX:${formatDate(primaryMfgDate)}` : '';
                        const inbound = lotDetail.inbound_date ? `N:${formatDate(lotDetail.inbound_date)}` : '';
                        const packaging = (!mfg && !inbound && lotDetail.packaging_date) ? `Đ:${formatDate(lotDetail.packaging_date)}` : '';

                        if (!mfg && !inbound && !packaging) return null;

                        const hasMultipleMfg = peelingDatesList.length > 1;
                        const allMfgTooltip = hasMultipleMfg
                            ? `Tất cả ngày sản xuất (${peelingDatesList.length} ngày):\n${peelingDatesList.map((d, i) => `${i + 1}. ${formatFullDate(d)}`).join('\n')}`
                            : (primaryMfgDate ? `Ngày sản xuất: ${formatFullDate(primaryMfgDate)}` : '');

                        return (
                            <div className="flex flex-col items-center justify-center w-full px-0.5 mt-auto pt-0.5 text-[8px] text-gray-500 dark:text-gray-400 font-mono shrink-0 leading-tight">
                                {mfg && (
                                    <div className="w-full flex items-center justify-center gap-0.5 truncate">
                                        <span className="truncate" title={allMfgTooltip}>
                                            {mfg}
                                        </span>
                                        {hasMultipleMfg && (
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setShowPeelingDatesModal(true);
                                                }}
                                                className="inline-flex items-center justify-center px-1 py-0 rounded bg-orange-100 hover:bg-orange-200 dark:bg-orange-950/70 dark:hover:bg-orange-900 text-orange-700 dark:text-orange-300 text-[7.5px] font-black border border-orange-300 dark:border-orange-800 shadow-2xs transition-transform active:scale-95 cursor-pointer leading-none shrink-0"
                                                title={`${allMfgTooltip}\n\n👉 Bấm để xem chi tiết!`}
                                            >
                                                +{peelingDatesList.length - 1}
                                            </button>
                                        )}
                                    </div>
                                )}
                                {inbound && (
                                    <span className="w-full text-center truncate" title={`Ngày nhập kho: ${formatFullDate(lotDetail.inbound_date)}`}>
                                        {inbound}
                                    </span>
                                )}
                                {packaging && (
                                    <span className="w-full text-center truncate" title={`Ngày đóng bao bì: ${formatFullDate(lotDetail.packaging_date)}`}>
                                        {packaging}
                                    </span>
                                )}
                            </div>
                        );
                    })()}
                </div>
            ) : (
                !isEmptyMode ? (
                    looseConfig ? (
                        <div className="flex-1 shrink-0 flex flex-col items-center justify-center p-1 text-center w-full min-h-[50px]">
                            <div className="text-[8.5px] font-black text-amber-800 dark:text-amber-300 uppercase tracking-tight flex items-center gap-1">
                                <PackageOpen size={11} className="text-amber-600" />
                                <span>HÀNG LẺ</span>
                            </div>
                            <div className="text-[8.5px] font-bold text-slate-800 dark:text-slate-100 truncate max-w-full px-0.5 mt-0.5" title={looseConfig.productName}>
                                {looseConfig.productName}
                            </div>
                            <div className="mt-1">
                                <span className={`text-[7px] font-extrabold px-1.5 py-0.5 rounded-full border ${
                                    looseConfig.isClosed
                                        ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                                        : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                                }`}>
                                    {looseConfig.isClosed ? '⏸️ Tồn tạm ẩn' : '🟢 Đang tính tồn'}
                                </span>
                            </div>
                            {effectivePositionNote && (
                                <div
                                    onClick={(e) => {
                                        if (onEditPositionNote && !isPrintPage && !isAssignmentMode) {
                                            e.stopPropagation()
                                            onEditPositionNote(pos)
                                        }
                                    }}
                                    title={`Ghi chú vị trí: ${effectivePositionNote}${onEditPositionNote && !isPrintPage ? ' (Bấm để sửa)' : ''}`}
                                    className={`mt-1 px-1.5 py-0.5 rounded bg-sky-100/90 dark:bg-sky-900/40 border border-sky-300/80 dark:border-sky-700 text-[8.5px] font-semibold text-sky-900 dark:text-sky-200 line-clamp-2 break-words max-w-full ${onEditPositionNote && !isPrintPage && !isAssignmentMode ? 'cursor-pointer hover:bg-sky-200/80' : ''}`}
                                >
                                    {effectivePositionNote}
                                </div>
                            )}
                        </div>
                    ) : effectivePositionNote ? (
                        <div
                            onClick={(e) => {
                                if (onEditPositionNote && !isPrintPage && !isAssignmentMode) {
                                    e.stopPropagation()
                                    onEditPositionNote(pos)
                                }
                            }}
                            title={`Ghi chú vị trí: ${effectivePositionNote}${onEditPositionNote && !isPrintPage ? ' (Bấm để sửa)' : ''}`}
                            className={`flex-1 shrink-0 flex flex-col items-center justify-center p-1 text-center w-full gap-1 ${onEditPositionNote && !isPrintPage && !isAssignmentMode ? 'cursor-pointer group/note' : ''}`}
                        >
                            <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 text-[8px] font-bold uppercase tracking-wider shrink-0">
                                <StickyNote size={9} className="shrink-0" />
                                <span>Ghi chú</span>
                            </div>
                            <div className={`text-[9.5px] font-semibold text-sky-900 dark:text-sky-100 leading-snug break-words w-full px-1 ${isPrintPage ? '' : 'line-clamp-4'} group-hover/note:underline`}>
                                {effectivePositionNote}
                            </div>
                        </div>
                    ) : (
                        <div className={`flex-1 shrink-0 flex items-center justify-center ${isPrintPage ? 'opacity-100' : 'opacity-0 hover:opacity-100'} transition-opacity`}>
                            <span className="text-[10px] text-gray-400 font-medium font-mono uppercase">Trống</span>
                        </div>
                    )
                ) : (
                    effectivePositionNote ? (
                        <div
                            title={`Ghi chú vị trí: ${effectivePositionNote}`}
                            className="w-full px-1 pb-0.5 text-[8px] font-semibold text-sky-800 dark:text-sky-300 leading-tight break-words text-center line-clamp-2"
                        >
                            {effectivePositionNote}
                        </div>
                    ) : null
                )
            )}

            {/* Modal danh sách tất cả ngày sản xuất */}
            {showPeelingDatesModal && (
                <div 
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
                    onClick={(e) => {
                        e.stopPropagation();
                        setShowPeelingDatesModal(false);
                    }}
                >
                    <div 
                        className="w-full max-w-xs bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 animate-in zoom-in-95 duration-150 text-left font-sans normal-case"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                            <div className="flex items-center gap-2">
                                <div className="p-1.5 bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 rounded-lg shrink-0">
                                    <Calendar size={16} />
                                </div>
                                <div>
                                    <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase">Ngày sản xuất</h4>
                                    <p className="text-[10px] text-slate-400 font-mono">LOT: {lotDetail?.code || 'N/A'}</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setShowPeelingDatesModal(false);
                                }}
                                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                            {peelingDatesList.map((dStr, idx) => (
                                <div 
                                    key={idx}
                                    className="flex items-center justify-between p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800/80 text-xs"
                                >
                                    <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
                                        <span className="w-5 h-5 flex items-center justify-center rounded-full bg-orange-100 dark:bg-orange-900/40 text-[10px] font-bold text-orange-600 dark:text-orange-400 shrink-0">
                                            {idx + 1}
                                        </span>
                                        <span>{(() => {
                                            try {
                                                const d = new Date(dStr);
                                                if (isNaN(d.getTime())) {
                                                    const parts = String(dStr).split('T')[0].split('-');
                                                    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
                                                    return dStr;
                                                }
                                                return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
                                            } catch {
                                                return dStr;
                                            }
                                        })()}</span>
                                    </div>
                                    {idx === 0 && (
                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
                                            Chính
                                        </span>
                                    )}
                                </div>
                            ))}
                        </div>

                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                            <span>Tổng cộng: <strong className="text-slate-900 dark:text-white font-bold">{peelingDatesList.length}</strong> ngày</span>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setShowPeelingDatesModal(false);
                                }}
                                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg text-slate-700 dark:text-slate-300 font-bold text-[10px] transition-colors cursor-pointer"
                            >
                                Đóng
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}, (prev, next) => {
    return prev.pos.id === next.pos.id &&
        prev.pos.lot_id === next.pos.lot_id &&
        prev.cellHeight === next.cellHeight &&
        prev.cellWidth === next.cellWidth &&
        prev.isMobile === next.isMobile &&
        prev.isOccupied === next.isOccupied &&
        prev.isSelected === next.isSelected &&
        prev.isTargetLot === next.isTargetLot &&
        prev.isMarked === next.isMarked &&
        prev.markNote === next.markNote &&
        prev.positionNote === next.positionNote &&
        prev.isLocked === next.isLocked &&
        prev.looseConfig === next.looseConfig &&
        prev.lotDetail === next.lotDetail &&
        prev.isAssignmentMode === next.isAssignmentMode &&
        prev.isHighlightBlinking === next.isHighlightBlinking &&
        prev.displayInternalCode === next.displayInternalCode &&
        prev.isGrouped === next.isGrouped &&
        prev.isPrintPage === next.isPrintPage &&
        prev.isSanh === next.isSanh &&
        prev.isEmptyMode === next.isEmptyMode &&
        prev.searchTerm === next.searchTerm
});

export default PositionCell;
