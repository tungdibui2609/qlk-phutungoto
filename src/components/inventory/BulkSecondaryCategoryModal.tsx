'use client'

import React, { useMemo, useState, useEffect } from 'react'
import { X, Tags, Check, Search, PlusCircle, RefreshCw, MinusCircle, Loader2, ShieldCheck, ChevronDown, ChevronUp, Package } from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { useUser } from '@/contexts/UserContext'
import { useToast } from '@/components/ui/ToastProvider'
import { ProductWithCategory } from './types'

export type BulkSecondaryMode = 'add' | 'replace' | 'remove'

interface CategoryOption {
    id: string
    name: string
}

interface BulkSecondaryCategoryModalProps {
    isOpen: boolean
    onClose: () => void
    selectedProducts: ProductWithCategory[]
    onRemoveProduct?: (productId: string) => void
    categories: CategoryOption[]
    systemType: string
    onSuccess: () => void
}

function normalizeVietnamese(str: string): string {
    return str
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase()
        .trim()
}

export default function BulkSecondaryCategoryModal({
    isOpen,
    onClose,
    selectedProducts,
    onRemoveProduct,
    categories,
    systemType,
    onSuccess,
}: BulkSecondaryCategoryModalProps) {
    const { profile } = useUser()
    const { showToast } = useToast()

    const [mode, setMode] = useState<BulkSecondaryMode>('add')
    const [selectedCatIds, setSelectedCatIds] = useState<Set<string>>(new Set())
    const [searchQuery, setSearchQuery] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [showProductList, setShowProductList] = useState(true)

    useEffect(() => {
        if (isOpen) {
            setMode('add')
            setSelectedCatIds(new Set())
            setSearchQuery('')
            setShowProductList(true)
        }
    }, [isOpen])

    const filteredCategories = useMemo(() => {
        if (!searchQuery.trim()) return categories
        const q = normalizeVietnamese(searchQuery)
        return categories.filter((c) => normalizeVietnamese(c.name).includes(q))
    }, [categories, searchQuery])

    // Đếm xem mỗi danh mục đang là danh mục chính / phụ của bao nhiêu sản phẩm trong nhóm đã chọn
    const categoryUsageMap = useMemo(() => {
        const primaryCount = new Map<string, number>()
        const secondaryCount = new Map<string, number>()

        selectedProducts.forEach((p) => {
            const rels = p.product_category_rel || []
            const primaryRel = rels.find((r) => r.is_primary)
            const primaryId = primaryRel?.category_id || p.category_id || null

            if (primaryId) {
                primaryCount.set(primaryId, (primaryCount.get(primaryId) || 0) + 1)
            }

            rels.forEach((r) => {
                if (!r.is_primary && r.category_id && r.category_id !== primaryId) {
                    secondaryCount.set(r.category_id, (secondaryCount.get(r.category_id) || 0) + 1)
                }
            })
        })

        return { primaryCount, secondaryCount }
    }, [selectedProducts])

    if (!isOpen) return null

    const toggleCategory = (catId: string) => {
        if (submitting) return
        setSelectedCatIds((prev) => {
            const next = new Set(prev)
            if (next.has(catId)) next.delete(catId)
            else next.add(catId)
            return next
        })
    }

    const canSubmit =
        !submitting &&
        selectedProducts.length > 0 &&
        (mode === 'replace' ? true : selectedCatIds.size > 0)

    const handleApply = async () => {
        if (!canSubmit || !systemType) return
        setSubmitting(true)

        try {
            const productIds = selectedProducts.map((p) => p.id)
            const chosenCatIds = Array.from(selectedCatIds)
            const companyId = profile?.company_id || null

            // Lấy trạng thái product_category_rel mới nhất từ DB cho các sản phẩm đã chọn
            const existingRels: { product_id: string; category_id: string; is_primary: boolean | null }[] = []
            const CHUNK_SIZE = 100
            for (let i = 0; i < productIds.length; i += CHUNK_SIZE) {
                const chunk = productIds.slice(i, i + CHUNK_SIZE)
                const { data, error } = await (supabase as any)
                    .from('product_category_rel')
                    .select('product_id, category_id, is_primary')
                    .in('product_id', chunk)
                if (error) throw error
                if (data) existingRels.push(...data)
            }

            const relsByProduct = new Map<string, { category_id: string; is_primary: boolean }[]>()
            existingRels.forEach((r) => {
                const list = relsByProduct.get(r.product_id) || []
                list.push({ category_id: r.category_id, is_primary: r.is_primary === true })
                relsByProduct.set(r.product_id, list)
            })

            // Xác định danh mục chính thực tế của từng sản phẩm để bảo toàn tuyệt đối
            const primaryByProduct = new Map<string, string | null>()
            const missingPrimaryRows: {
                product_id: string
                category_id: string
                is_primary: boolean
                system_type: string
                company_id: string | null
            }[] = []

            selectedProducts.forEach((p) => {
                const pRels = relsByProduct.get(p.id) || []
                const primaryRel = pRels.find((r) => r.is_primary)
                const primaryId = primaryRel?.category_id || p.category_id || null
                primaryByProduct.set(p.id, primaryId)

                // Nếu sản phẩm cũ chỉ có products.category_id nhưng chưa có dòng trong product_category_rel,
                // đồng bộ dòng is_primary = true để không bị mất hiển thị danh mục chính khi thêm danh mục phụ
                if (primaryId && !pRels.some((r) => r.category_id === primaryId)) {
                    missingPrimaryRows.push({
                        product_id: p.id,
                        category_id: primaryId,
                        is_primary: true,
                        system_type: systemType,
                        company_id: companyId,
                    })
                }
            })

            if (mode === 'add') {
                const rowsToInsert: {
                    product_id: string
                    category_id: string
                    is_primary: boolean
                    system_type: string
                    company_id: string | null
                }[] = [...missingPrimaryRows]

                let skippedPrimaryCount = 0

                selectedProducts.forEach((p) => {
                    const pRels = relsByProduct.get(p.id) || []
                    const existingCatSet = new Set(pRels.map((r) => r.category_id))
                    const primaryId = primaryByProduct.get(p.id)

                    chosenCatIds.forEach((catId) => {
                        if (catId === primaryId) {
                            skippedPrimaryCount++
                            return
                        }
                        if (!existingCatSet.has(catId)) {
                            rowsToInsert.push({
                                product_id: p.id,
                                category_id: catId,
                                is_primary: false,
                                system_type: systemType,
                                company_id: companyId,
                            })
                        }
                    })
                })

                for (let i = 0; i < rowsToInsert.length; i += CHUNK_SIZE) {
                    const chunk = rowsToInsert.slice(i, i + CHUNK_SIZE)
                    const { error } = await (supabase as any)
                        .from('product_category_rel')
                        .upsert(chunk, { onConflict: 'product_id,category_id', ignoreDuplicates: true })
                    if (error) throw error
                }

                const note =
                    skippedPrimaryCount > 0
                        ? ` (bỏ qua ${skippedPrimaryCount} lượt trùng với danh mục chính)`
                        : ''
                showToast(
                    `Đã gắn ${chosenCatIds.length} danh mục phụ cho ${selectedProducts.length} sản phẩm${note}`,
                    'success'
                )
            } else if (mode === 'replace') {
                // 1. Bảo đảm danh mục chính được lưu rõ is_primary = true
                if (missingPrimaryRows.length > 0) {
                    for (let i = 0; i < missingPrimaryRows.length; i += CHUNK_SIZE) {
                        const chunk = missingPrimaryRows.slice(i, i + CHUNK_SIZE)
                        const { error } = await (supabase as any)
                            .from('product_category_rel')
                            .upsert(chunk, { onConflict: 'product_id,category_id', ignoreDuplicates: true })
                        if (error) throw error
                    }
                }

                // 2. Xóa toàn bộ danh mục phụ cũ (is_primary = false) của các sản phẩm đã chọn,
                //    bảo vệ mọi dòng trùng với primaryId (kể cả dữ liệu cũ có is_primary = false)
                for (const p of selectedProducts) {
                    const primaryId = primaryByProduct.get(p.id)
                    let query = (supabase as any)
                        .from('product_category_rel')
                        .delete()
                        .eq('product_id', p.id)
                        .eq('is_primary', false)
                    if (primaryId) {
                        query = query.neq('category_id', primaryId)
                    }
                    const { error } = await query
                    if (error) throw error
                }

                // 3. Chèn danh mục phụ mới (bỏ qua nếu trùng danh mục chính của từng SP)
                const rowsToInsert: {
                    product_id: string
                    category_id: string
                    is_primary: boolean
                    system_type: string
                    company_id: string | null
                }[] = []

                selectedProducts.forEach((p) => {
                    const primaryId = primaryByProduct.get(p.id)
                    chosenCatIds.forEach((catId) => {
                        if (catId !== primaryId) {
                            rowsToInsert.push({
                                product_id: p.id,
                                category_id: catId,
                                is_primary: false,
                                system_type: systemType,
                                company_id: companyId,
                            })
                        }
                    })
                })

                for (let i = 0; i < rowsToInsert.length; i += CHUNK_SIZE) {
                    const chunk = rowsToInsert.slice(i, i + CHUNK_SIZE)
                    const { error } = await (supabase as any)
                        .from('product_category_rel')
                        .upsert(chunk, { onConflict: 'product_id,category_id', ignoreDuplicates: true })
                    if (error) throw error
                }

                showToast(
                    chosenCatIds.length > 0
                        ? `Đã thay thế danh mục phụ cho ${selectedProducts.length} sản phẩm (giữ nguyên danh mục chính)`
                        : `Đã xóa toàn bộ danh mục phụ của ${selectedProducts.length} sản phẩm (giữ nguyên danh mục chính)`,
                    'success'
                )
            } else if (mode === 'remove') {
                // Chỉ gỡ các danh mục phụ (is_primary = false và khác primaryId)
                for (const p of selectedProducts) {
                    const primaryId = primaryByProduct.get(p.id)
                    const removableCats = chosenCatIds.filter((catId) => catId !== primaryId)
                    if (removableCats.length === 0) continue

                    const { error } = await (supabase as any)
                        .from('product_category_rel')
                        .delete()
                        .eq('product_id', p.id)
                        .eq('is_primary', false)
                        .in('category_id', removableCats)
                    if (error) throw error
                }

                showToast(
                    `Đã gỡ ${chosenCatIds.length} danh mục phụ khỏi ${selectedProducts.length} sản phẩm`,
                    'success'
                )
            }

            onSuccess()
            onClose()
        } catch (error: any) {
            console.error('Bulk secondary category error:', error)
            showToast('Lỗi khi cập nhật danh mục phụ: ' + (error?.message || 'Không xác định'), 'error')
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150"
            onClick={() => !submitting && onClose()}
        >
            <div
                className="bg-white rounded-2xl shadow-2xl border border-stone-200 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between bg-stone-50/70">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center">
                            <Tags size={20} />
                        </div>
                        <div>
                            <h2 className="text-base font-bold text-stone-900">
                                Gắn danh mục phụ hàng loạt
                            </h2>
                            <p className="text-xs text-stone-500">
                                Đang áp dụng cho <span className="font-bold text-orange-600">{selectedProducts.length} sản phẩm</span> đã chọn
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        disabled={submitting}
                        className="p-2 rounded-xl text-stone-400 hover:text-stone-600 hover:bg-stone-100 transition-colors disabled:opacity-50"
                        aria-label="Đóng"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Body */}
                <div className="p-6 space-y-4 overflow-y-auto flex-1">
                    {/* Guarantee note */}
                    <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200/80 text-xs text-amber-900">
                        <ShieldCheck size={16} className="text-amber-600 shrink-0 mt-0.5" />
                        <span>
                            Thao tác này chỉ cập nhật <strong>Danh mục phụ</strong>. <strong>Danh mục chính</strong> của từng sản phẩm luôn được giữ nguyên và tự động bỏ qua nếu trùng.
                        </span>
                    </div>

                    {/* Selected products preview */}
                    <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
                        <button
                            type="button"
                            onClick={() => setShowProductList((v) => !v)}
                            className="w-full px-3.5 py-2.5 flex items-center justify-between bg-stone-50 hover:bg-stone-100/70 transition-colors text-xs font-bold text-stone-700"
                        >
                            <span className="flex items-center gap-2">
                                <Package size={14} className="text-orange-500" />
                                Danh sách sản phẩm sẽ áp dụng ({selectedProducts.length})
                            </span>
                            {showProductList ? <ChevronUp size={15} className="text-stone-400" /> : <ChevronDown size={15} className="text-stone-400" />}
                        </button>
                        {showProductList && (
                            <div className="max-h-36 overflow-y-auto divide-y divide-stone-100">
                                {selectedProducts.map((p) => (
                                    <div key={p.id} className="px-3.5 py-1.5 flex items-center justify-between gap-2 text-xs hover:bg-stone-50/60">
                                        <div className="min-w-0 flex items-center gap-2">
                                            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 border border-orange-200 shrink-0">
                                                {p.sku}
                                            </span>
                                            <span className="text-stone-700 truncate" title={p.name}>
                                                {p.name}
                                            </span>
                                        </div>
                                        {onRemoveProduct && !submitting && (
                                            <button
                                                type="button"
                                                onClick={() => onRemoveProduct(p.id)}
                                                className="p-1 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                                                title="Bỏ sản phẩm này khỏi danh sách áp dụng"
                                            >
                                                <X size={13} />
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Mode selector */}
                    <div className="grid grid-cols-3 gap-2">
                        <button
                            type="button"
                            onClick={() => setMode('add')}
                            disabled={submitting}
                            className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-bold transition-all ${
                                mode === 'add'
                                    ? 'bg-orange-50 border-orange-400 text-orange-700 ring-2 ring-orange-100'
                                    : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
                            }`}
                        >
                            <PlusCircle size={15} />
                            <span>Gắn thêm</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setMode('replace')}
                            disabled={submitting}
                            className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-bold transition-all ${
                                mode === 'replace'
                                    ? 'bg-blue-50 border-blue-400 text-blue-700 ring-2 ring-blue-100'
                                    : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
                            }`}
                        >
                            <RefreshCw size={15} />
                            <span>Thay thế</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setMode('remove')}
                            disabled={submitting}
                            className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-bold transition-all ${
                                mode === 'remove'
                                    ? 'bg-red-50 border-red-400 text-red-700 ring-2 ring-red-100'
                                    : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
                            }`}
                        >
                            <MinusCircle size={15} />
                            <span>Gỡ bỏ</span>
                        </button>
                    </div>

                    <p className="text-[11px] text-stone-500">
                        {mode === 'add' && 'Giữ nguyên các danh mục phụ hiện có và thêm các danh mục bạn chọn bên dưới.'}
                        {mode === 'replace' && 'Xóa danh mục phụ cũ của các sản phẩm đã chọn và thay bằng danh mục bạn chọn bên dưới (để trống để xóa hết danh mục phụ).'}
                        {mode === 'remove' && 'Gỡ các danh mục bạn chọn khỏi danh mục phụ của các sản phẩm đã chọn.'}
                    </p>

                    {/* Search categories */}
                    {categories.length > 6 && (
                        <div className="relative">
                            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Tìm nhanh danh mục..."
                                className="w-full pl-9 pr-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-xs font-medium text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
                            />
                        </div>
                    )}

                    {/* Category list */}
                    <div className="bg-stone-50/80 border border-stone-200 border-dashed rounded-xl p-3 max-h-64 overflow-y-auto">
                        {filteredCategories.length === 0 ? (
                            <p className="text-center text-xs text-stone-400 py-6 italic">
                                {categories.length === 0
                                    ? 'Phân hệ này chưa có danh mục nào.'
                                    : 'Không tìm thấy danh mục phù hợp.'}
                            </p>
                        ) : (
                            <div className="flex flex-wrap gap-2">
                                {filteredCategories.map((cat) => {
                                    const isSelected = selectedCatIds.has(cat.id)
                                    const primCount = categoryUsageMap.primaryCount.get(cat.id) || 0
                                    const secCount = categoryUsageMap.secondaryCount.get(cat.id) || 0

                                    return (
                                        <button
                                            key={cat.id}
                                            type="button"
                                            onClick={() => toggleCategory(cat.id)}
                                            disabled={submitting}
                                            className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-all text-xs font-semibold ${
                                                isSelected
                                                    ? mode === 'remove'
                                                        ? 'bg-red-50 border-red-400 text-red-800 ring-1 ring-red-200'
                                                        : 'bg-orange-50 border-orange-400 text-orange-900 ring-1 ring-orange-200'
                                                    : 'bg-white border-stone-200 text-stone-700 hover:border-stone-300 hover:bg-stone-50'
                                            }`}
                                        >
                                            <span
                                                className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                                    isSelected
                                                        ? mode === 'remove'
                                                            ? 'bg-red-600 border-red-600 text-white'
                                                            : 'bg-orange-600 border-orange-600 text-white'
                                                        : 'bg-white border-stone-300'
                                                }`}
                                            >
                                                {isSelected && <Check size={11} strokeWidth={3} />}
                                            </span>
                                            <span>{cat.name}</span>
                                            {secCount > 0 && (
                                                <span
                                                    className="text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-500 font-bold"
                                                    title={`Đang là danh mục phụ của ${secCount} sản phẩm đã chọn`}
                                                >
                                                    Phụ: {secCount}
                                                </span>
                                            )}
                                            {primCount > 0 && (
                                                <span
                                                    className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100/80 text-amber-700 font-bold"
                                                    title={`Đang là danh mục chính của ${primCount} sản phẩm đã chọn (sẽ giữ nguyên)`}
                                                >
                                                    Chính: {primCount}
                                                </span>
                                            )}
                                        </button>
                                    )
                                })}
                            </div>
                        )}
                    </div>
                </div>

                {/* Footer */}
                <div className="px-6 py-4 border-t border-stone-200 bg-stone-50/70 flex items-center justify-between gap-3">
                    <div className="text-xs text-stone-500">
                        Đã chọn <span className="font-bold text-stone-800">{selectedCatIds.size}</span> danh mục phụ
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={submitting}
                            className="px-4 py-2 rounded-xl bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 font-bold text-xs transition-colors disabled:opacity-50"
                        >
                            Hủy bỏ
                        </button>
                        <button
                            type="button"
                            onClick={handleApply}
                            disabled={!canSubmit}
                            className={`px-5 py-2 rounded-xl text-white font-bold text-xs flex items-center gap-2 transition-all shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed ${
                                mode === 'remove'
                                    ? 'bg-red-600 hover:bg-red-700'
                                    : mode === 'replace'
                                        ? 'bg-blue-600 hover:bg-blue-700'
                                        : 'bg-orange-600 hover:bg-orange-700'
                            }`}
                        >
                            {submitting && <Loader2 size={14} className="animate-spin" />}
                            <span>
                                {submitting
                                    ? 'Đang cập nhật...'
                                    : mode === 'add'
                                        ? `Gắn danh mục phụ (${selectedProducts.length} SP)`
                                        : mode === 'replace'
                                            ? `Thay thế danh mục phụ (${selectedProducts.length} SP)`
                                            : `Gỡ danh mục phụ (${selectedProducts.length} SP)`}
                            </span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}
