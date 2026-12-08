// @ts-nocheck
'use client'

import { useState, useEffect, useMemo } from 'react'
import { X, Save, Loader2, CheckCircle2, AlertTriangle, Layers } from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { useToast } from '@/components/ui/ToastProvider'
import { Product } from '@/app/(dashboard)/warehouses/lots/_hooks/useLotManagement'
import { useSystem } from '@/contexts/SystemContext'
import { useUser } from '@/contexts/UserContext'
import { Combobox } from '@/components/ui/Combobox'

interface LotBulkChangeProductModalProps {
    onClose: () => void
    onSuccess: () => void
    products: Product[]
    lotIds?: string[]
    preselectedProductId?: string
}

export function LotBulkChangeProductModal({ onClose, onSuccess, products, lotIds, preselectedProductId }: LotBulkChangeProductModalProps) {
    const { showToast } = useToast()
    const { currentSystem } = useSystem()
    const { user } = useUser()
    const [loading, setLoading] = useState(false)
    const [checking, setChecking] = useState(false)

    // Form states
    const [sourceProductId, setSourceProductId] = useState(preselectedProductId || '')
    const [targetProductId, setTargetProductId] = useState('')

    // Danh sách product_id thực tế có trong các LOT được tích chọn (nếu truyền lotIds)
    const [lotProductCounts, setLotProductCounts] = useState<Record<string, number> | null>(null)

    useEffect(() => {
        if (preselectedProductId) {
            setSourceProductId(preselectedProductId)
        }
    }, [preselectedProductId])

    // Khi mở từ các LOT được tích chọn, lấy danh sách sản phẩm thực tế có trong các LOT đó
    useEffect(() => {
        if (!lotIds || lotIds.length === 0 || !currentSystem?.code) {
            setLotProductCounts(null)
            return
        }

        let isMounted = true
        const fetchProductsInSelectedLots = async () => {
            const { data, error } = await supabase
                .from('lot_items')
                .select('product_id, lot_id, lots!inner(system_code)')
                .in('lot_id', lotIds)
                .eq('lots.system_code', currentSystem.code)

            if (!isMounted || error || !data) return

            const counts: Record<string, Set<string>> = {}
            data.forEach((row: any) => {
                if (row.product_id) {
                    if (!counts[row.product_id]) counts[row.product_id] = new Set()
                    counts[row.product_id].add(row.lot_id)
                }
            })

            const countMap: Record<string, number> = {}
            Object.entries(counts).forEach(([pid, set]) => {
                countMap[pid] = set.size
            })
            setLotProductCounts(countMap)

            const availableIds = Object.keys(countMap)
            if (availableIds.length > 0) {
                setSourceProductId(prev => (prev && countMap[prev] ? prev : availableIds[0]))
            }
        }

        fetchProductsInSelectedLots()
        return () => {
            isMounted = false
        }
    }, [lotIds, currentSystem?.code])

    // Thống kê ảnh hưởng
    const [affectedItems, setAffectedItems] = useState<any[]>([])
    const [affectedQty, setAffectedQty] = useState(0)

    // Trạng thái kết quả
    const [results, setResults] = useState<{
        updatedCount: number;
        mergedCount: number;
        deletedCount: number;
        success: boolean;
    } | null>(null)

    // Lọc danh sách sản phẩm thuộc hệ thống hiện tại
    const activeProducts = products.filter(p => p.is_active !== false)

    // Danh sách gợi ý sản phẩm nguồn (nếu có chọn sẵn LOT thì chỉ hiển thị các mã có trong các LOT đã chọn)
    const sourceProductOptions = useMemo(() => {
        const list =
            lotIds && lotIds.length > 0 && lotProductCounts && Object.keys(lotProductCounts).length > 0
                ? products.filter(p => lotProductCounts[p.id])
                : activeProducts

        return list.map(p => ({
            value: p.id,
            label: `[${p.sku}] ${p.name}`,
            sku: p.sku,
            name: p.name,
            aliases: (p as any).aliases || '',
            internal_code: (p as any).internal_code || '',
            internal_name: (p as any).internal_name || '',
            lotCount: lotProductCounts?.[p.id] || 0,
        }))
    }, [products, activeProducts, lotIds, lotProductCounts])

    // Danh sách gợi ý sản phẩm đích (loại bỏ sản phẩm nguồn đang chọn)
    const targetProductOptions = useMemo(() => {
        return activeProducts
            .filter(p => p.id !== sourceProductId)
            .map(p => ({
                value: p.id,
                label: `[${p.sku}] ${p.name}`,
                sku: p.sku,
                name: p.name,
                aliases: (p as any).aliases || '',
                internal_code: (p as any).internal_code || '',
                internal_name: (p as any).internal_name || '',
            }))
    }, [activeProducts, sourceProductId])

    // Nếu mã nguồn trùng với mã đích đang chọn thì xóa mã đích
    useEffect(() => {
        if (targetProductId && targetProductId === sourceProductId) {
            setTargetProductId('')
        }
    }, [sourceProductId, targetProductId])

    // 1. Kiểm tra số lượng LOT bị ảnh hưởng khi chọn sản phẩm nguồn
    useEffect(() => {
        if (!sourceProductId || !currentSystem?.code) {
            setAffectedItems([])
            setAffectedQty(0)
            return
        }

        const checkAffectedLots = async () => {
            setChecking(true)
            try {
                let query = supabase
                    .from('lot_items')
                    .select('id, lot_id, quantity, unit, lots!inner(code, system_code)')
                    .eq('product_id', sourceProductId)
                    .eq('lots.system_code', currentSystem.code)

                if (lotIds && lotIds.length > 0) {
                    query = query.in('lot_id', lotIds)
                }

                const { data, error } = await query

                if (error) {
                    console.error('Error fetching affected lots:', error)
                    showToast('Không thể kiểm tra số lượng lô hàng bị ảnh hưởng.', 'error')
                    return
                }

                if (data) {
                    setAffectedItems(data)
                    const total = data.reduce((sum, item) => sum + (item.quantity || 0), 0)
                    setAffectedQty(total)
                }
            } catch (err) {
                console.error('Exception checking affected lots:', err)
            } finally {
                setChecking(false)
            }
        }

        checkAffectedLots()
    }, [sourceProductId, currentSystem?.code, lotIds])

    // 2. Xử lý đổi mã hàng loạt
    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()

        if (!currentSystem?.code) {
            showToast('Không tìm thấy mã phân hệ kho hiện tại.', 'error')
            return
        }

        if (!sourceProductId || !targetProductId) {
            showToast('Vui lòng chọn đầy đủ sản phẩm nguồn và sản phẩm đích.', 'warning')
            return
        }

        if (sourceProductId === targetProductId) {
            showToast('Sản phẩm đích phải khác sản phẩm nguồn.', 'warning')
            return
        }

        if (affectedItems.length === 0) {
            showToast('Không có lô hàng nào chứa sản phẩm nguồn để thay đổi.', 'warning')
            return
        }

        setLoading(true)
        setResults(null)

        try {
            // Lấy toàn bộ các lot_items của sản phẩm đích trong hệ thống hiện hành để so sánh trùng lặp
            let targetQuery = supabase
                .from('lot_items')
                .select('id, lot_id, quantity, unit, lots!inner(code, system_code)')
                .eq('product_id', targetProductId)
                .eq('lots.system_code', currentSystem.code)

            if (lotIds && lotIds.length > 0) {
                targetQuery = targetQuery.in('lot_id', lotIds)
            }

            const { data: targetLotItems, error: targetError } = await targetQuery

            if (targetError) {
                showToast('Lỗi khi kiểm tra trùng lặp lô hàng.', 'error')
                setLoading(false)
                return
            }

            // Tạo map các lot_id chứa sản phẩm đích để check trùng lặp nhanh
            const targetLotItemsMap: Record<string, any> = {}
            targetLotItems?.forEach(item => {
                targetLotItemsMap[item.lot_id] = item
            })

            let updatedCount = 0
            let mergedCount = 0
            let deletedCount = 0

            // Tiến hành cập nhật từng lot_item bị ảnh hưởng
            for (const sourceItem of affectedItems) {
                const duplicateTargetItem = targetLotItemsMap[sourceItem.lot_id]

                if (duplicateTargetItem) {
                    // TRƯỜNG HỢP TRÙNG LẶP: Cả 2 sản phẩm cùng tồn tại trong 1 lot
                    // -> Cộng dồn số lượng vào dòng sản phẩm đích
                    const newQty = (duplicateTargetItem.quantity || 0) + (sourceItem.quantity || 0)
                    
                    const { error: updateError } = await supabase
                        .from('lot_items')
                        .update({ quantity: newQty })
                        .eq('id', duplicateTargetItem.id)

                    if (updateError) {
                        console.error(`Error merging lot_item ${duplicateTargetItem.id}:`, updateError)
                        showToast(`Lỗi khi cộng dồn số lượng trong lô ${sourceItem.lots?.code}`, 'error')
                        continue
                    }

                    // -> Xóa dòng sản phẩm nguồn
                    const { error: deleteError } = await supabase
                        .from('lot_items')
                        .delete()
                        .eq('id', sourceItem.id)

                    if (deleteError) {
                        console.error(`Error deleting lot_item ${sourceItem.id}:`, deleteError)
                    } else {
                        deletedCount++
                    }

                    mergedCount++
                } else {
                    // TRƯỜNG HỢP KHÔNG TRÙNG LẶP: Lot chỉ chứa sản phẩm nguồn
                    // -> Chỉ cần cập nhật product_id thành sản phẩm đích
                    // Danh mục cấp dòng bị gỡ vì nó được chọn cho sản phẩm cũ
                    const { error: updateError } = await supabase
                        .from('lot_items')
                        .update({ product_id: targetProductId, category_id: null })
                        .eq('id', sourceItem.id)

                    if (updateError) {
                        console.error(`Error updating lot_item ${sourceItem.id}:`, updateError)
                        showToast(`Lỗi khi đổi mã trong lô ${sourceItem.lots?.code}`, 'error')
                        continue
                    }

                    updatedCount++
                }
            }

            // Đồng bộ cột product_id trên bảng lots (legacy fallback) cho các LOT vừa đổi mã
            const affectedLotIds = Array.from(new Set(affectedItems.map(item => item.lot_id).filter(Boolean)))
            if (affectedLotIds.length > 0) {
                await supabase
                    .from('lots')
                    .update({ product_id: targetProductId })
                    .in('id', affectedLotIds)
                    .eq('product_id', sourceProductId)
                    .eq('system_code', currentSystem.code)
            }

            // Ghi nhận Audit Log
            const sourceSku = products.find(p => p.id === sourceProductId)?.sku || sourceProductId
            const targetSku = products.find(p => p.id === targetProductId)?.sku || targetProductId
            
            await supabase.from('audit_logs').insert({
                action: 'UPDATE',
                table_name: 'lot_items',
                record_id: sourceProductId,
                changed_by: user?.email || 'system_bulk_change',
                old_data: { sku: sourceSku, count: affectedItems.length, lot_ids: lotIds || null },
                new_data: { sku: targetSku, updatedCount, mergedCount },
                system_code: currentSystem.code
            })

            setResults({
                updatedCount,
                mergedCount,
                deletedCount,
                success: true
            })

            showToast(`Đổi mã thành công cho ${affectedItems.length} lô hàng!`, 'success')

        } catch (err) {
            console.error('Exception during bulk change product:', err)
            showToast('Đã xảy ra lỗi hệ thống khi đổi mã.', 'error')
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden transform transition-all">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
                    <div className="flex items-center gap-2">
                        <div className="p-2 bg-teal-50 dark:bg-teal-950/30 rounded-lg text-teal-600 dark:text-teal-400">
                            <Layers size={20} />
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                                Đổi mã hàng hàng loạt
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                {lotIds && lotIds.length > 0
                                    ? `Áp dụng cho ${lotIds.length} LOT đã chọn`
                                    : 'Chỉ tác động tới dữ liệu trong quản lý lô hàng (LOT)'}
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={() => {
                            if (results?.success) {
                                onSuccess()
                            }
                            onClose()
                        }}
                        disabled={loading}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-all"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Body */}
                <div className="p-6">
                    {results && results.success ? (
                        /* Màn hình kết quả */
                        <div className="space-y-6 text-center py-4">
                            <div className="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-emerald-100 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 size={30} />
                            </div>
                            <div>
                                <h4 className="text-lg font-bold text-slate-900 dark:text-white">
                                    Thực hiện đổi mã thành công!
                                </h4>
                                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                                    Dữ liệu của các lô hàng đã được cập nhật thành công.
                                </p>
                            </div>

                            <div className="bg-slate-50 dark:bg-slate-800/40 rounded-xl p-4 text-left border border-slate-150 dark:border-slate-800 space-y-2">
                                <div className="flex justify-between text-sm text-slate-600 dark:text-slate-300">
                                    <span>Lô hàng cập nhật mã mới trực tiếp:</span>
                                    <span className="font-bold text-slate-950 dark:text-white">{results.updatedCount}</span>
                                </div>
                                <div className="flex justify-between text-sm text-slate-600 dark:text-slate-300">
                                    <span>Lô hàng cộng dồn (trùng lặp):</span>
                                    <span className="font-bold text-slate-950 dark:text-white">{results.mergedCount}</span>
                                </div>
                                <div className="flex justify-between text-sm text-slate-600 dark:text-slate-300">
                                    <span>Bản ghi lot_items cũ đã xóa:</span>
                                    <span className="font-bold text-slate-950 dark:text-white">{results.deletedCount}</span>
                                </div>
                            </div>

                            <button
                                onClick={() => {
                                    onSuccess()
                                    onClose()
                                }}
                                className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold hover:bg-slate-800 dark:hover:bg-slate-100 transition-all cursor-pointer"
                            >
                                Đóng
                            </button>
                        </div>
                    ) : (
                        /* Màn hình Form */
                        <form onSubmit={handleSubmit} className="space-y-5">
                            {/* Cảnh báo an toàn */}
                            <div className="p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-xl flex gap-3 text-amber-800 dark:text-amber-300 text-xs">
                                <AlertTriangle size={18} className="shrink-0 text-amber-500" />
                                <div>
                                    <span className="font-bold">Cảnh báo:</span> Hành động này sẽ thay đổi trực tiếp sản phẩm của {lotIds && lotIds.length > 0 ? (
                                        <><span className="font-bold text-slate-900 dark:text-white">{affectedItems.length > 0 ? `${affectedItems.length} lô hàng trong các LOT được chọn` : 'các LOT được chọn'}</span> thuộc phân hệ </>
                                    ) : (
                                        <>toàn bộ các lô hàng tương ứng trong phân hệ </>
                                    )}<span className="font-bold text-slate-900 dark:text-white">{(currentSystem?.name || currentSystem?.code)?.toUpperCase()}</span>. Vui lòng kiểm tra kỹ trước khi bấm xác nhận.
                                </div>
                            </div>

                            {/* Combobox Sản phẩm nguồn */}
                            <div className="space-y-1.5">
                                <label className="block text-sm font-bold text-slate-700 dark:text-slate-300">
                                    Mã sản phẩm hiện tại (Nguồn)
                                </label>
                                <Combobox
                                    options={sourceProductOptions}
                                    value={sourceProductId}
                                    onChange={(val) => setSourceProductId(val || '')}
                                    placeholder="-- Chọn hoặc gõ tìm mã cần thay đổi --"
                                    suggestionLabel="Sản phẩm nguồn cần đổi"
                                    emptyText="Không tìm thấy sản phẩm phù hợp"
                                    disabled={loading}
                                    className="w-full text-sm"
                                    renderOption={(option) => (
                                        <div className="flex flex-col text-left py-1 min-w-0 flex-1 pr-2">
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-200/60 dark:border-amber-800/40 shrink-0">
                                                    {option.sku}
                                                </span>
                                                <span className="truncate font-medium text-slate-800 dark:text-slate-200 text-sm flex-1">
                                                    {option.name}
                                                </span>
                                                {option.lotCount > 0 && (
                                                    <span className="text-[11px] font-bold text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/50 px-1.5 py-0.5 rounded-md shrink-0">
                                                        {option.lotCount} LOT
                                                    </span>
                                                )}
                                            </div>
                                            {option.aliases && (
                                                <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                                                    Viết tắt: {option.aliases}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                    renderValue={(option) => (
                                        <div className="flex items-center gap-2 truncate">
                                            <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-200/60 dark:border-amber-800/40 shrink-0">
                                                {option.sku}
                                            </span>
                                            <span className="truncate font-medium text-slate-800 dark:text-slate-200 text-sm">
                                                {option.name}
                                            </span>
                                        </div>
                                    )}
                                />
                            </div>

                            {/* Thống kê ảnh hưởng */}
                            {sourceProductId && (
                                <div className="bg-teal-50/50 dark:bg-teal-950/10 rounded-xl p-3 border border-teal-100 dark:border-teal-900/30 space-y-1 text-xs">
                                    {checking ? (
                                        <div className="flex items-center gap-2 text-slate-500">
                                            <Loader2 size={14} className="animate-spin text-teal-600" />
                                            Đang kiểm tra số lượng lô hàng ảnh hưởng...
                                        </div>
                                    ) : (
                                        <>
                                            <div className="flex justify-between text-slate-600 dark:text-slate-400">
                                                <span>Số lượng lô hàng chứa mã này:</span>
                                                <span className="font-bold text-teal-700 dark:text-teal-400">{affectedItems.length} lô</span>
                                            </div>
                                            <div className="flex justify-between text-slate-600 dark:text-slate-400 mt-1">
                                                <span>Tổng số lượng tồn kho (Thùng/Kg):</span>
                                                <span className="font-bold text-teal-700 dark:text-teal-400">
                                                    {affectedQty.toLocaleString('vi-VN')} {affectedItems[0]?.unit || ''}
                                                </span>
                                            </div>
                                        </>
                                    )}
                                </div>
                            )}

                            {/* Combobox Sản phẩm đích */}
                            <div className="space-y-1.5">
                                <label className="block text-sm font-bold text-slate-700 dark:text-slate-300">
                                    Mã sản phẩm mới (Đích)
                                </label>
                                <Combobox
                                    options={targetProductOptions}
                                    value={targetProductId}
                                    onChange={(val) => setTargetProductId(val || '')}
                                    placeholder="-- Nhập mã hoặc tên sản phẩm để tìm kiếm --"
                                    suggestionLabel="Gợi ý sản phẩm"
                                    emptyText="Không tìm thấy sản phẩm phù hợp"
                                    disabled={loading}
                                    className="w-full text-sm"
                                    renderOption={(option) => (
                                        <div className="flex flex-col text-left py-1 min-w-0 flex-1 pr-2">
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono text-xs font-bold text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/40 px-1.5 py-0.5 rounded border border-teal-200/50 dark:border-teal-800/40 shrink-0">
                                                    {option.sku}
                                                </span>
                                                <span className="truncate font-medium text-slate-800 dark:text-slate-200 text-sm">
                                                    {option.name}
                                                </span>
                                            </div>
                                            {option.aliases && (
                                                <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                                                    Viết tắt: {option.aliases}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                    renderValue={(option) => (
                                        <div className="flex items-center gap-2 truncate">
                                            <span className="font-mono text-xs font-bold text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/40 px-1.5 py-0.5 rounded border border-teal-200/50 dark:border-teal-800/40 shrink-0">
                                                {option.sku}
                                            </span>
                                            <span className="truncate font-medium text-slate-800 dark:text-slate-200 text-sm">
                                                {option.name}
                                            </span>
                                        </div>
                                    )}
                                />
                            </div>

                            {/* Footer Actions */}
                            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                                <button
                                    type="button"
                                    onClick={onClose}
                                    disabled={loading}
                                    className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-bold hover:bg-slate-50 dark:hover:bg-slate-800 transition-all text-sm cursor-pointer disabled:opacity-50"
                                >
                                    Hủy
                                </button>
                                <button
                                    type="submit"
                                    disabled={loading || checking || affectedItems.length === 0 || !targetProductId}
                                    className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold transition-all text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-teal-600/10"
                                >
                                    {loading ? (
                                        <>
                                            <Loader2 size={16} className="animate-spin" />
                                            Đang đổi mã...
                                        </>
                                    ) : (
                                        <>
                                            <Save size={16} />
                                            Xác nhận đổi mã
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            </div>
        </div>
    )
}
