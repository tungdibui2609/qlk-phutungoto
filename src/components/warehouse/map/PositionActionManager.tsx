'use client'

import React, { useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import { MoreHorizontal, Plus, Edit, Tag as TagIcon, ArrowRightLeft, FileOutput, Trash2, MapPinOff, Copy, Bookmark, Lock, Unlock, PackageOpen, Eye, EyeOff, StickyNote } from 'lucide-react'
import { useToast } from '@/components/ui/ToastProvider'
import { Database } from '@/lib/database.types'
import { logActivity } from '@/lib/audit'
import { logLotsDeletion } from '@/lib/lotDeleteLogger'
import { confirmNotedPositionsBeforeAssign } from '@/lib/positionNotesGuard'
import { LoosePositionConfig } from '@/app/api/warehouses/positions/loose/route'

import { LotForm } from '@/app/(dashboard)/warehouses/lots/_components/LotForm'
import { Lot, Product, Supplier, QCInfo, Unit, ProductUnit } from '@/app/(dashboard)/warehouses/lots/_hooks/useLotManagement'
import { MarkPositionModal } from './MarkPositionModal'
import { PositionNoteModal } from './PositionNoteModal'

type Position = Database['public']['Tables']['positions']['Row']

interface UsePositionActionManagerProps {
    currentSystemCode?: string
    onRefreshMap: () => void
    onRefreshLot: (lotId: string) => void
    onCloneLot?: (lotId: string) => void
    onToggleMark?: (pos: any) => void
    onMarkWithNote?: (pos: any, note: string) => void
    onUnmarkPosition?: (posId: string) => void
    isMarked?: (posId: string) => boolean
    getMarkNote?: (posId: string) => string
    getPositionNote?: (posId: string) => string
    onSavePositionNote?: (posIds: string[], note: string) => void
    onRemovePositionNote?: (posIds: string[]) => void
    onToggleLock?: (posIds: string[]) => void
    isLocked?: (posId: string) => boolean
    onOpenLooseModal?: (pos: any) => void
    onToggleLooseStatus?: (posId: string) => void
    onRemoveLoosePosition?: (posId: string) => void
    isLoose?: (posId: string) => boolean
    getLooseConfig?: (posId: string) => LoosePositionConfig | undefined
    lotInfo?: Record<string, any>
}

export function usePositionActionManager({
    currentSystemCode,
    onRefreshMap,
    onRefreshLot,
    onCloneLot,
    onToggleMark,
    onMarkWithNote,
    onUnmarkPosition,
    isMarked,
    getMarkNote,
    getPositionNote,
    onSavePositionNote,
    onRemovePositionNote,
    onToggleLock,
    isLocked,
    onOpenLooseModal,
    onToggleLooseStatus,
    onRemoveLoosePosition,
    isLoose,
    getLooseConfig,
    lotInfo
}: UsePositionActionManagerProps) {
    const router = useRouter()
    // Context Menu State
    const [contextMenu, setContextMenu] = useState<{
        x: number
        y: number
        position: any | null
    } | null>(null)
    const { showToast, showConfirm } = useToast()

    // Mark Position Modal State
    const [markingPosition, setMarkingPosition] = useState<any | null>(null)
    // Position Note Modal State (only for empty positions)
    const [notingPosition, setNotingPosition] = useState<any | null>(null)

    // Lot Form State
    const [showLotForm, setShowLotForm] = useState(false)
    const [editingLot, setEditingLot] = useState<Lot | null>(null)
    const [targetPositionId, setTargetPositionId] = useState<string | string[] | null>(null)

    // Common Data for Lot Form
    const [commonData, setCommonData] = useState<{
        products: Product[]
        suppliers: Supplier[]
        qcList: QCInfo[]
        units: Unit[]
        productUnits: ProductUnit[]
        branches: any[]
    }>({
        products: [],
        suppliers: [],
        qcList: [],
        units: [],
        productUnits: [],
        branches: []
    })

    const commonDataLoaded = useRef(false)

    async function fetchCommonData() {
        if (!currentSystemCode || commonDataLoaded.current) return

        const [prodRes, suppRes, qcRes, branchRes, unitRes, pUnitRes] = await Promise.all([
            supabase.from('products').select('*').eq('system_type', currentSystemCode).order('name'),
            supabase.from('suppliers').select('*').eq('system_code', currentSystemCode).order('name'),
            supabase.from('qc_info').select('*').eq('system_code', currentSystemCode).order('name'),
            supabase.from('branches').select('*').order('is_default', { ascending: false }).order('name'),
            supabase.from('units').select('*'),
            supabase.from('product_units').select('*')
        ])

        setCommonData({
            products: prodRes.data as Product[] || [],
            suppliers: suppRes.data as Supplier[] || [],
            qcList: qcRes.data as QCInfo[] || [],
            branches: branchRes.data || [],
            units: unitRes.data as Unit[] || [],
            productUnits: pUnitRes.data as ProductUnit[] || []
        })
        commonDataLoaded.current = true
    }

    const handlePositionMenu = (pos: Position, e: React.MouseEvent) => {
        e.preventDefault()
        setContextMenu({
            x: e.clientX,
            y: e.clientY,
            position: pos
        })
    }

    const handleMenuAction = async (action: 'create' | 'edit' | 'assign' | 'move' | 'export' | 'delete' | 'unassign' | 'clone') => {
        if (!contextMenu?.position) return
        const pos = contextMenu.position
        setContextMenu(null)

        if (action === 'clone') {
            const lotId = pos.lot_id
            if (lotId && onCloneLot) {
                onCloneLot(lotId)
            }
            return
        }

        if (action === 'unassign') {
            const lotId = pos.lot_id
            if (!lotId) return

            if (!await showConfirm('Bạn có chắc chắn muốn gỡ vị trí của ô này? LOT sẽ được chuyển sang trạng thái chưa gán.')) return

            try {
                const realIds = (pos as any).realIds || [pos.id]
                // 1. Clear lot_id in positions (Reference)
                const { error: posError } = await (supabase
                    .from('positions') as any)
                    .update({ lot_id: null })
                    .in('id', realIds)

                if (posError) throw posError

                // Audit Log for clearing position
                for (const id of realIds) {
                    await logActivity({
                        supabase,
                        tableName: 'positions',
                        recordId: id,
                        action: 'UPDATE',
                        oldData: { lot_id: lotId },
                        newData: { lot_id: null },
                        systemCode: currentSystemCode || ''
                    })
                }

                showToast('Đã gỡ vị trí thành công', 'success')
                onRefreshMap()
            } catch (error: any) {
                console.error('Unassign position error:', error)
                showToast(error?.message || "Lỗi khi gỡ vị trí", 'error')
            }
            return
        }

        if (action === 'delete') {
            const lotId = pos.lot_id
            if (!lotId) return

            if (!await showConfirm('Bạn có chắc chắn muốn xóa LOT này?')) return

            try {
                // 0. Lưu snapshot vào audit_logs trước khi gỡ vị trí và xóa LOT
                await logLotsDeletion(supabase, [lotId])

                const realIds = (pos as any).realIds || [pos.id]
                // 1. Clear lot_id in positions (Reference)
                const { error: posError } = await (supabase
                    .from('positions') as any)
                    .update({ lot_id: null })
                    .in('id', realIds)

                if (posError) throw posError

                // Audit Log for deletion (clearing positions)
                for (const id of realIds) {
                    await logActivity({
                        supabase,
                        tableName: 'positions',
                        recordId: id,
                        action: 'UPDATE',
                        oldData: { lot_id: lotId },
                        newData: { lot_id: null },
                        systemCode: currentSystemCode || ''
                    })
                }

                // 2. Delete lot_tags (Child)
                const { error: tagError } = await supabase.from('lot_tags').delete().eq('lot_id', lotId)
                if (tagError) throw tagError

                // 3. Delete lot_items (Child)
                const { error: itemError } = await supabase
                    .from('lot_items')
                    .delete()
                    .eq('lot_id', lotId)

                if (itemError) throw itemError

                // 4. Finally delete the lot (Owner)
                const { error: lotError } = await supabase
                    .from('lots')
                    .delete()
                    .eq('id', lotId)

                if (lotError) throw lotError

                showToast('Đã xóa LOT thành công', 'success')
                onRefreshMap()
            } catch (error: any) {
                console.error('Delete lot error details:', {
                    message: error?.message,
                    details: error?.details,
                    hint: error?.hint,
                    code: error?.code,
                    error
                })
                const errorMsg = error?.message 
                    ? `${error.message}${error.details ? ` (${error.details})` : ''}`
                    : "Lỗi khi xóa LOT (có thể do ràng buộc dữ liệu khác)"
                showToast(errorMsg, 'error')
            }
            return
        }

        if (action === 'export') {
            const lotId = pos.lot_id
            const realIds = (pos as any).realIds || [pos.id]
            router.push(`/work/export-order?posIds=${realIds.join(',')}&lotIds=${lotId || ''}`)
            return
        }

        if (action === 'assign') {
            alert('Tính năng chọn LOT có sẵn đang phát triển')
            return
        }

        if (action === 'move') {
            const lotId = pos.lot_id
            if (lotId) {
                router.push(`/warehouses/map?assignLotId=${lotId}&mode=move`)
            }
            return
        }

        if (action === 'create') {
            const targetIds: string[] = (pos as any).realIds || [pos.id]
            const confirmed = await confirmNotedPositionsBeforeAssign({
                systemCode: currentSystemCode,
                positionIds: targetIds,
                positionCodeById: { [pos.id]: pos.code },
                showConfirm,
                actionLabel: 'tạo và gán LOT vào'
            })
            if (!confirmed) return
            await fetchCommonData()
            setEditingLot(null)
            setTargetPositionId(targetIds)
            setShowLotForm(true)
        }

        if (action === 'edit') {
            if (!pos.lot_id) return
            await fetchCommonData()

            const { data } = await supabase
                .from('lots')
                .select(`
                    *,
                    lot_items (
                        id, quantity, product_id, unit,
                        products (name, unit, sku, product_code:id)
                    ),
                    lot_tags (*)
                `)
                .eq('id', pos.lot_id)
                .single()

            if (data) {
                setEditingLot(data as unknown as Lot)
                setTargetPositionId((pos as any).realIds || [pos.id])
                setShowLotForm(true)
            }
        }
    }

    const handleLotFormSuccess = async (lotData?: any) => {
        if (targetPositionId && lotData?.id) {
            const ids = Array.isArray(targetPositionId) ? targetPositionId : [targetPositionId]
            await (supabase
                .from('positions') as any)
                .update({ lot_id: lotData.id })
                .in('id', ids)

            // Audit Log
            for (const id of ids) {
                await logActivity({
                    supabase,
                    tableName: 'positions',
                    recordId: id,
                    action: 'UPDATE',
                    oldData: { lot_id: editingLot?.id || null },
                    newData: { lot_id: lotData.id },
                    systemCode: currentSystemCode || ''
                })
            }
        }

        setShowLotForm(false)
        setEditingLot(null)
        setTargetPositionId(null)

        if (lotData?.id) {
            onRefreshLot(lotData.id)
        } else {
            onRefreshMap()
        }
    }

    const PositionActionUI = () => (
        <>
            {/* Context Menu */}
            {contextMenu && (
                <>
                    <div className="fixed inset-0 z-40" onClick={() => setContextMenu(null)} />
                    <div
                        className="fixed z-50 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 p-1 min-w-[170px] animate-in fade-in zoom-in-95 duration-100"
                        style={{ top: contextMenu.y, left: contextMenu.x }}
                    >
                        {onSavePositionNote && contextMenu.position && !contextMenu.position.lot_id && (
                            <>
                                {getPositionNote?.(contextMenu.position.id) && (
                                    <div
                                        className="px-3 py-1.5 mx-1 mb-1 text-[11px] text-sky-800 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 rounded-md border border-sky-200 dark:border-sky-800/60 break-words"
                                        title={getPositionNote(contextMenu.position.id)}
                                    >
                                        <span className="font-semibold block text-[10px] text-sky-600 dark:text-sky-400 uppercase tracking-wider">
                                            Ghi chú vị trí:
                                        </span>
                                        "{getPositionNote(contextMenu.position.id)}"
                                    </div>
                                )}
                                <button
                                    onClick={() => {
                                        const p = contextMenu.position
                                        setContextMenu(null)
                                        setNotingPosition(p)
                                    }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-sky-50 dark:hover:bg-sky-950/40 rounded-md transition-colors text-left font-medium"
                                >
                                    <StickyNote size={16} className="text-sky-600" />
                                    <span>{getPositionNote?.(contextMenu.position.id) ? 'Sửa ghi chú vị trí' : 'Ghi chú vị trí trống'}</span>
                                </button>
                                {getPositionNote?.(contextMenu.position.id) && onRemovePositionNote && (
                                    <button
                                        onClick={() => {
                                            const p = contextMenu.position
                                            setContextMenu(null)
                                            onRemovePositionNote(p.realIds || [p.id])
                                        }}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md transition-colors text-left font-medium"
                                    >
                                        <Trash2 size={15} className="text-rose-500" />
                                        <span>Xóa ghi chú vị trí</span>
                                    </button>
                                )}
                                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                            </>
                        )}
                        {onToggleMark && (
                            <>
                                {isMarked?.(contextMenu.position?.id) ? (
                                    <>
                                        {getMarkNote?.(contextMenu.position?.id) && (
                                            <div
                                                className="px-3 py-1.5 mx-1 mb-1 text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-md border border-amber-200 dark:border-amber-800/60 break-words"
                                                title={getMarkNote(contextMenu.position.id)}
                                            >
                                                <span className="font-semibold block text-[10px] text-amber-600 dark:text-amber-400 uppercase tracking-wider">
                                                    Lý do đánh dấu:
                                                </span>
                                                "{getMarkNote(contextMenu.position.id)}"
                                            </div>
                                        )}
                                        <button
                                            onClick={() => {
                                                const p = contextMenu.position
                                                setContextMenu(null)
                                                setMarkingPosition(p)
                                            }}
                                            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md transition-colors text-left font-medium"
                                        >
                                            <Edit size={15} className="text-amber-600" />
                                            <span>Sửa ghi chú đánh dấu</span>
                                        </button>
                                        <button
                                            onClick={() => {
                                                const p = contextMenu.position
                                                setContextMenu(null)
                                                if (onUnmarkPosition) onUnmarkPosition(p.id)
                                                else onToggleMark(p)
                                            }}
                                            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md transition-colors text-left font-medium"
                                        >
                                            <Bookmark size={15} className="text-rose-500 fill-rose-500" />
                                            <span>Bỏ đánh dấu</span>
                                        </button>
                                    </>
                                ) : (
                                    <button
                                        onClick={() => {
                                            const p = contextMenu.position
                                            setContextMenu(null)
                                            setMarkingPosition(p)
                                        }}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md transition-colors text-left font-medium"
                                    >
                                        <Bookmark
                                            size={16}
                                            className="text-amber-500"
                                        />
                                        <span>Đánh dấu kiểm tra</span>
                                    </button>
                                )}
                                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                            </>
                        )}
                        {onToggleLock && contextMenu.position && (
                            <>
                                <button
                                    onClick={() => {
                                        const p = contextMenu.position
                                        setContextMenu(null)
                                        const ids = p.realIds || [p.id]
                                        onToggleLock(ids)
                                    }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors text-left font-medium"
                                >
                                    {isLocked?.(contextMenu.position.id) ? (
                                        <>
                                            <Unlock size={16} className="text-emerald-600" />
                                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Mở khóa vị trí</span>
                                        </>
                                    ) : (
                                        <>
                                            <Lock size={16} className="text-slate-600 dark:text-slate-400" />
                                            <span className="text-slate-700 dark:text-slate-300">Khóa vị trí này</span>
                                        </>
                                    )}
                                </button>
                                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                            </>
                        )}
                        {onOpenLooseModal && contextMenu.position && (
                            <>
                                {isLoose?.(contextMenu.position.id) ? (
                                    <>
                                        <button
                                            onClick={() => {
                                                const p = contextMenu.position
                                                setContextMenu(null)
                                                onToggleLooseStatus?.(p.id)
                                            }}
                                            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md transition-colors text-left font-medium"
                                        >
                                            {getLooseConfig?.(contextMenu.position.id)?.isClosed ? (
                                                <>
                                                    <Eye size={16} className="text-emerald-600" />
                                                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Mở tính tồn (Chốt sổ)</span>
                                                </>
                                            ) : (
                                                <>
                                                    <EyeOff size={16} className="text-amber-600" />
                                                    <span className="text-amber-700 dark:text-amber-400 font-semibold">Đóng tính tồn (Ẩn khỏi tồn)</span>
                                                </>
                                            )}
                                        </button>
                                        <button
                                            onClick={() => {
                                                const p = contextMenu.position
                                                setContextMenu(null)
                                                onOpenLooseModal(p)
                                            }}
                                            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md transition-colors text-left font-medium"
                                        >
                                            <PackageOpen size={16} className="text-amber-600" />
                                            <span>Sửa ô hàng lẻ</span>
                                        </button>
                                        <button
                                            onClick={() => {
                                                const p = contextMenu.position
                                                setContextMenu(null)
                                                onRemoveLoosePosition?.(p.id)
                                            }}
                                            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md transition-colors text-left font-medium"
                                        >
                                            <Trash2 size={15} className="text-rose-500" />
                                            <span>Bỏ ô hàng lẻ</span>
                                        </button>
                                    </>
                                ) : (
                                    <button
                                        onClick={() => {
                                            const p = contextMenu.position
                                            setContextMenu(null)
                                            onOpenLooseModal(p)
                                        }}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md transition-colors text-left font-medium"
                                    >
                                        <PackageOpen size={16} className="text-amber-500" />
                                        <span>Thiết lập Ô Hàng Lẻ</span>
                                    </button>
                                )}
                                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                            </>
                        )}
                        {contextMenu.position?.lot_id ? (
                            <>
                                <button
                                    onClick={() => handleMenuAction('edit')}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors text-left"
                                >
                                    <Edit size={16} className="text-blue-500" />
                                    <span>Sửa thông tin LOT</span>
                                </button>
                                <button
                                    onClick={() => handleMenuAction('clone')}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors text-left"
                                >
                                    <Copy size={16} className="text-purple-500" />
                                    <span>Nhân bản LOT</span>
                                </button>
                                <button
                                    onClick={() => handleMenuAction('export')}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors text-left"
                                >
                                    <FileOutput size={16} className="text-emerald-500" />
                                    <span>Lệnh xuất kho</span>
                                </button>
                                <button
                                    onClick={() => handleMenuAction('move')}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors text-left"
                                >
                                    <ArrowRightLeft size={16} className="text-orange-500" />
                                    <span>Di chuyển sang vị trí khác</span>
                                </button>
                                <button
                                    onClick={() => handleMenuAction('unassign')}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-md transition-colors text-left font-medium"
                                >
                                    <MapPinOff size={16} className="text-amber-500" />
                                    <span>Gỡ vị trí</span>
                                </button>
                                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                                <button
                                    onClick={() => handleMenuAction('delete')}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/20 rounded-md transition-colors text-left font-medium"
                                >
                                    <Trash2 size={16} />
                                    <span>Xóa LOT</span>
                                </button>
                            </>
                        ) : (
                            <>
                                <button
                                    onClick={() => handleMenuAction('create')}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors text-left"
                                >
                                    <Plus size={16} className="text-emerald-500" />
                                    <span>Tạo LOT mới</span>
                                </button>
                                <button
                                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-400 dark:text-gray-500 cursor-not-allowed rounded-md text-left"
                                    disabled
                                >
                                    <TagIcon size={16} />
                                    <span>Gán LOT có sẵn</span>
                                </button>
                            </>
                        )}
                    </div>
                </>
            )}

            {/* Lot Form Modal */}
            <LotForm
                isVisible={showLotForm}
                editingLot={editingLot}
                onClose={() => setShowLotForm(false)}
                onSuccess={handleLotFormSuccess}
                {...commonData}
            />

            {/* Mark Position Modal */}
            <MarkPositionModal
                isOpen={!!markingPosition}
                onClose={() => setMarkingPosition(null)}
                positions={markingPosition ? [{
                    id: markingPosition.id,
                    code: markingPosition.code,
                    lot_id: markingPosition.lot_id,
                    lotDetail: markingPosition.lot_id ? lotInfo?.[markingPosition.lot_id] : null
                }] : []}
                currentNote={markingPosition ? (getMarkNote?.(markingPosition.id) || '') : ''}
                isAlreadyMarked={markingPosition ? (isMarked?.(markingPosition.id) || false) : false}
                onConfirm={(note) => {
                    if (!markingPosition) return
                    if (onMarkWithNote) {
                        onMarkWithNote(markingPosition, note)
                    } else if (onToggleMark) {
                        onToggleMark(markingPosition)
                    }
                }}
                onUnmark={() => {
                    if (!markingPosition) return
                    if (onUnmarkPosition) {
                        onUnmarkPosition(markingPosition.id)
                    } else if (onToggleMark) {
                        onToggleMark(markingPosition)
                    }
                }}
            />

            {/* Position Note Modal (Empty Positions Only) */}
            <PositionNoteModal
                isOpen={!!notingPosition}
                onClose={() => setNotingPosition(null)}
                positions={notingPosition ? [{
                    id: notingPosition.id,
                    code: notingPosition.code,
                    lot_id: notingPosition.lot_id
                }] : []}
                currentNote={notingPosition ? (getPositionNote?.(notingPosition.id) || '') : ''}
                hasExistingNote={notingPosition ? Boolean(getPositionNote?.(notingPosition.id)) : false}
                onConfirm={(note) => {
                    if (!notingPosition || !onSavePositionNote) return
                    onSavePositionNote(notingPosition.realIds || [notingPosition.id], note)
                }}
                onRemove={() => {
                    if (!notingPosition || !onRemovePositionNote) return
                    onRemovePositionNote(notingPosition.realIds || [notingPosition.id])
                }}
            />
        </>
    )

    return {
        handlePositionMenu,
        openMarkModalForPosition: (pos: any) => setMarkingPosition(pos),
        openNoteModalForPosition: (pos: any) => {
            if (pos && !pos.lot_id) setNotingPosition(pos)
        },
        PositionActionUI
    }
}
