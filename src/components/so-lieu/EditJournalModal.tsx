'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
    ArrowDownLeft,
    ArrowUpRight,
    Calendar,
    Check,
    Layers,
    Pencil,
    Plus,
    Search,
    X,
} from 'lucide-react'
import { matchSearch, calculateSearchScore } from '@/lib/searchUtils'
import { formatCompactRange, getPreferredUnit, isLineInSubShift, toTimestampMs } from './utils'
import { ProductItem } from './types'

export const formatDateTimeLocalWithSeconds = (input?: string | Date | null): string => {
    const d = input ? new Date(input) : new Date()
    if (isNaN(d.getTime())) return ''
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** Tính thời điểm đại diện hợp lệ nằm trong một đợt chốt tạm (hoặc đợt đang nhập). */
export const computeTargetTimeForSubShift = (
    subShifts: any[],
    targetSubShiftId: string | 'current'
): string => {
    if (!subShifts || subShifts.length === 0 || targetSubShiftId === 'current') {
        const latest = subShifts && subShifts.length > 0 ? subShifts[subShifts.length - 1] : null
        const nowMs = Date.now()
        if (latest?.to_time) {
            const latestMs = new Date(latest.to_time).getTime()
            if (!isNaN(latestMs) && nowMs <= latestMs) {
                return formatDateTimeLocalWithSeconds(new Date(latestMs + 60_000))
            }
        }
        return formatDateTimeLocalWithSeconds(new Date(nowMs))
    }

    const idx = subShifts.findIndex(s => s.id === targetSubShiftId)
    if (idx < 0) return formatDateTimeLocalWithSeconds(new Date())

    const ss = subShifts[idx]
    const lowerMs = new Date(idx > 0 ? subShifts[idx - 1].to_time : ss.from_time).getTime()
    const upperMs = new Date(ss.to_time).getTime()

    if (isNaN(upperMs)) return formatDateTimeLocalWithSeconds(new Date())
    if (isNaN(lowerMs) || upperMs <= lowerMs) {
        return formatDateTimeLocalWithSeconds(new Date(upperMs))
    }
    // Ưu tiên sát cuối đợt (trước to_time 1 giây nếu đủ rộng) để nằm chắc chắn trong (prevToTime, to_time]
    const diffMs = upperMs - lowerMs
    const chosenMs = diffMs >= 2000 ? upperMs - 1000 : upperMs
    return formatDateTimeLocalWithSeconds(new Date(chosenMs))
}

/** Xác định 1 thời điểm ISO thuộc đợt chốt tạm nào (hoặc 'current' / 'before_first'). */
export const resolveSubShiftForTime = (
    subShifts: any[],
    localDateTimeStr: string
): { kind: 'none' | 'current' | 'sub' | 'before_first'; subShift?: any } => {
    if (!subShifts || subShifts.length === 0) return { kind: 'none' }
    if (!localDateTimeStr) return { kind: 'current' }
    const parsed = new Date(localDateTimeStr)
    if (isNaN(parsed.getTime())) return { kind: 'current' }
    const iso = parsed.toISOString()

    for (let i = 0; i < subShifts.length; i++) {
        if (isLineInSubShift(iso, subShifts, i)) {
            return { kind: 'sub', subShift: subShifts[i] }
        }
    }

    const latest = subShifts[subShifts.length - 1]
    if (toTimestampMs(iso) > toTimestampMs(latest.to_time)) {
        return { kind: 'current' }
    }
    return { kind: 'before_first', subShift: subShifts[0] }
}

interface EditJournalModalProps {
    mode?: 'edit' | 'add'
    isOpen?: boolean
    editingRecord: any
    editItemName: string
    setEditItemName: (v: string) => void
    editProduct: ProductItem | null
    setEditProduct: (p: ProductItem | null) => void
    editSentAt: string
    setEditSentAt: (v: string) => void
    editType: 'in' | 'out'
    setEditType: (v: 'in' | 'out') => void
    editQuantity: number
    setEditQuantity: (v: number) => void
    editUnit: string
    setEditUnit: (v: string) => void
    editNotes: string
    setEditNotes: (v: string) => void
    enableLotTracking?: boolean
    editLotCode?: string
    setEditLotCode?: (v: string) => void
    suggestedLotCodes?: string[]
    savingEdit: boolean
    subShifts?: any[]
    pinnedProducts: any[]
    allProducts: any[]
    availableUnits: string[]
    getProductUnits: (p: any) => string[]
    cleanUnitLabel: (u: string) => string
    onClose: () => void
    onSave: () => void
}

/** Modal chỉnh sửa hoặc thêm mới từng dòng nhật ký số liệu trên Web. */
export default function EditJournalModal({
    mode = 'edit',
    isOpen,
    editingRecord,
    editItemName,
    setEditItemName,
    editProduct,
    setEditProduct,
    editSentAt,
    setEditSentAt,
    editType,
    setEditType,
    editQuantity,
    setEditQuantity,
    editUnit,
    setEditUnit,
    editNotes,
    setEditNotes,
    enableLotTracking = false,
    editLotCode = '',
    setEditLotCode,
    suggestedLotCodes = [],
    savingEdit,
    subShifts = [],
    pinnedProducts,
    allProducts,
    availableUnits,
    getProductUnits,
    cleanUnitLabel,
    onClose,
    onSave,
}: EditJournalModalProps) {
    const visible = typeof isOpen === 'boolean' ? isOpen : Boolean(editingRecord)

    const [productSearch, setProductSearch] = useState('')
    const [showProductPicker, setShowProductPicker] = useState(false)
    const searchInputRef = useRef<HTMLInputElement>(null)

    useEffect(() => {
        if (!visible) {
            setProductSearch('')
            setShowProductPicker(false)
            return
        }
        if (mode === 'add' && !editItemName) {
            setShowProductPicker(true)
            setProductSearch('')
        } else {
            setShowProductPicker(false)
            setProductSearch('')
        }
    }, [visible, mode, editingRecord?.id])

    useEffect(() => {
        if (showProductPicker) {
            setTimeout(() => searchInputRef.current?.focus(), 60)
        }
    }, [showProductPicker])

    const matchedProduct = useMemo(() => {
        if (editProduct) return editProduct
        if (!editItemName) return null
        return (
            pinnedProducts.find(p => p.name === editItemName) ||
            allProducts.find(p => p.name === editItemName) ||
            null
        )
    }, [editProduct, editItemName, pinnedProducts, allProducts])

    // Danh sách gợi ý sản phẩm (hỗ trợ tên gõ tắt aliases, không dấu, đa từ khóa, SKU, mã nội bộ)
    const searchSuggestions = useMemo(() => {
        const q = productSearch.trim()
        if (!q) {
            // Khi chưa gõ: ưu tiên hiển thị sản phẩm đã ghim trong công việc, sau đó là vài sản phẩm đầu danh mục
            const seen = new Set<string>()
            const list: any[] = []
            for (const p of pinnedProducts) {
                if (!seen.has(p.name)) {
                    seen.add(p.name)
                    list.push({ ...p, _isPinned: true })
                }
            }
            for (const p of allProducts) {
                if (list.length >= 12) break
                if (!seen.has(p.name)) {
                    seen.add(p.name)
                    list.push({ ...p, _isPinned: false })
                }
            }
            return list
        }

        // Gộp pinned + allProducts (tránh trùng theo id/name)
        const poolMap = new Map<string, any>()
        for (const p of allProducts) {
            poolMap.set(p.id || p.name, { ...p, _isPinned: false })
        }
        for (const p of pinnedProducts) {
            const key = p.id || p.name
            poolMap.set(key, { ...p, _isPinned: true })
        }
        const pool = Array.from(poolMap.values())

        return pool
            .filter(p => matchSearch(p, q))
            .sort((a, b) => {
                const scoreDiff = calculateSearchScore(b, q) - calculateSearchScore(a, q)
                if (scoreDiff !== 0) return scoreDiff
                return (b._isPinned ? 1 : 0) - (a._isPinned ? 1 : 0)
            })
            .slice(0, 15)
    }, [productSearch, pinnedProducts, allProducts])

    if (!visible) return null

    const productUnits = matchedProduct ? getProductUnits(matchedProduct) : []
    const baseUnits =
        productUnits.length > 0
            ? productUnits
            : matchedProduct?.id?.startsWith('custom_')
              ? availableUnits
              : matchedProduct?.unit
                ? [matchedProduct.unit]
                : availableUnits
    const currentCleanUnit = cleanUnitLabel(editUnit) || editUnit
    const unitsToShow = Array.from(
        new Set([currentCleanUnit, ...baseUnits].map(u => cleanUnitLabel(u)).filter(Boolean))
    )

    const resolvedBatch = resolveSubShiftForTime(subShifts, editSentAt)
    const selectedBatchValue =
        resolvedBatch.kind === 'sub' && resolvedBatch.subShift
            ? resolvedBatch.subShift.id
            : resolvedBatch.kind === 'current'
              ? 'current'
              : 'custom'

    const handleSelectProduct = (prod: ProductItem) => {
        setEditProduct(prod)
        setEditItemName(prod.name)
        const units = getProductUnits(prod)
        const preferred = getPreferredUnit(units, prod.unit)
        if (preferred) {
            setEditUnit(cleanUnitLabel(preferred) || preferred)
        }
        setProductSearch('')
        setShowProductPicker(false)
    }

    const handleUseCustomProductName = () => {
        const trimmed = productSearch.trim()
        if (!trimmed) return
        const customProd: ProductItem = {
            id: `custom_${Date.now()}`,
            name: trimmed,
            sku: 'TỰ DO',
            unit: editUnit || 'Thùng',
        }
        setEditProduct(customProd)
        setEditItemName(trimmed)
        setProductSearch('')
        setShowProductPicker(false)
    }

    const handleChangeTargetBatch = (val: string) => {
        if (val === 'custom') return
        const nextLocal = computeTargetTimeForSubShift(subShifts, val)
        if (nextLocal) setEditSentAt(nextLocal)
    }

    const isAddMode = mode === 'add'

    return (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border-t sm:border border-stone-200 dark:border-zinc-800 animate-in fade-in slide-in-from-bottom-6 sm:zoom-in-95 duration-200 max-h-[92vh] flex flex-col">
                <div className="w-12 h-1.5 bg-stone-300 dark:bg-zinc-700 rounded-full mx-auto mb-3 sm:hidden shrink-0" />

                <div className="flex items-center justify-between pb-3 border-b border-stone-200 dark:border-zinc-800 mb-3 shrink-0">
                    <div className="flex items-center gap-2">
                        <div
                            className={`p-2 rounded-xl ${
                                isAddMode
                                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600'
                                    : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600'
                            }`}
                        >
                            {isAddMode ? <Plus className="w-4 h-4" /> : <Pencil className="w-4 h-4" />}
                        </div>
                        <div>
                            <h3 className="font-bold text-base text-stone-900 dark:text-white">
                                {isAddMode ? 'Thêm Sản Phẩm Vào Đợt' : 'Chỉnh Sửa Dòng Số Liệu'}
                            </h3>
                            <p className="text-xs text-stone-400">
                                {isAddMode
                                    ? 'Bổ sung dòng ghi nhận mới vào lịch sử đợt'
                                    : editingRecord?.delivery_code || 'Ghi nhận đợt'}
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
                    {/* 1. Sản phẩm (cho phép tìm theo tên viết tắt / aliases + gợi ý Autocomplete) */}
                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label className="block text-xs font-semibold text-stone-500">
                                Sản phẩm
                            </label>
                            {editItemName && !showProductPicker && (
                                <button
                                    type="button"
                                    onClick={() => setShowProductPicker(true)}
                                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                >
                                    Đổi sản phẩm
                                </button>
                            )}
                        </div>

                        {editItemName && !showProductPicker ? (
                            <div className="p-2.5 bg-stone-50 dark:bg-zinc-800/60 rounded-xl font-bold text-xs text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-zinc-700/60 break-words flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                    <div>{editItemName}</div>
                                    {(matchedProduct?.aliases || matchedProduct?.sku) && (
                                        <div className="mt-0.5 text-[10px] font-medium text-stone-400 flex flex-wrap items-center gap-1.5">
                                            {matchedProduct?.aliases && (
                                                <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 font-semibold">
                                                    {matchedProduct.aliases}
                                                </span>
                                            )}
                                            {matchedProduct?.sku && (
                                                <span>SKU: {matchedProduct.sku}</span>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-1.5">
                                <div className="relative">
                                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        ref={searchInputRef}
                                        type="text"
                                        value={productSearch}
                                        onChange={e => setProductSearch(e.target.value)}
                                        placeholder="Gõ tên viết tắt, mã SKU hoặc tên sản phẩm..."
                                        className="w-full pl-8 pr-8 py-2.5 text-xs bg-white dark:bg-zinc-800 border border-indigo-300 dark:border-indigo-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                    {(productSearch || editItemName) && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (productSearch) {
                                                    setProductSearch('')
                                                } else if (editItemName) {
                                                    setShowProductPicker(false)
                                                }
                                            }}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 p-0.5"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>

                                <div className="max-h-44 overflow-y-auto rounded-xl border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 divide-y divide-stone-100 dark:divide-zinc-800 shadow-xs">
                                    {searchSuggestions.length === 0 ? (
                                        <div className="p-3 text-center text-[11px] text-stone-400">
                                            Không tìm thấy sản phẩm khớp từ khóa.
                                        </div>
                                    ) : (
                                        searchSuggestions.map((p: any) => {
                                            const isSelected = editItemName === p.name
                                            return (
                                                <button
                                                    key={p.id || p.name}
                                                    type="button"
                                                    onClick={() => handleSelectProduct(p)}
                                                    className={`w-full text-left px-3 py-2 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 transition flex items-start justify-between gap-2 ${
                                                        isSelected ? 'bg-indigo-50/60 dark:bg-indigo-950/30' : ''
                                                    }`}
                                                >
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            {p.aliases && (
                                                                <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                                                    {p.aliases}
                                                                </span>
                                                            )}
                                                            {p._isPinned && (
                                                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[9px] font-bold">
                                                                    Đã ghim
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="text-xs font-semibold text-stone-800 dark:text-stone-100 leading-snug mt-0.5 break-words">
                                                            {p.name}
                                                        </div>
                                                        {(p.sku || p.internal_code) && (
                                                            <div className="text-[10px] text-stone-400 mt-0.5">
                                                                {[p.sku, p.internal_code].filter(Boolean).join(' • ')}
                                                            </div>
                                                        )}
                                                    </div>
                                                    {isSelected && (
                                                        <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-1" />
                                                    )}
                                                </button>
                                            )
                                        })
                                    )}
                                    {productSearch.trim() && (
                                        <button
                                            type="button"
                                            onClick={handleUseCustomProductName}
                                            className="w-full text-left px-3 py-2 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 flex items-center gap-1.5"
                                        >
                                            <Plus className="w-3.5 h-3.5 shrink-0" />
                                            <span>Dùng tên tự do &quot;{productSearch.trim()}&quot;</span>
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* 2. Ngày giờ & Thuộc đợt chốt ca */}
                    <div className="p-3 rounded-xl bg-stone-50/80 dark:bg-zinc-800/40 border border-stone-200/80 dark:border-zinc-700/60 space-y-2.5">
                        {subShifts.length > 0 && (
                            <div>
                                <label className="text-xs font-semibold text-stone-600 dark:text-stone-300 mb-1 flex items-center gap-1.5">
                                    <Layers className="w-3.5 h-3.5 text-amber-500" />
                                    <span>Thuộc đợt chốt ca</span>
                                </label>
                                <select
                                    value={selectedBatchValue}
                                    onChange={e => handleChangeTargetBatch(e.target.value)}
                                    className="w-full text-xs font-semibold p-2.5 bg-white dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                >
                                    <option value="current">
                                        Đang nhập: Đợt #{subShifts.length + 1} (sau lần chốt gần nhất)
                                    </option>
                                    {[...subShifts].reverse().map(ss => (
                                        <option key={ss.id} value={ss.id}>
                                            Lần chốt ca tạm #{ss.sub_shift_number} ({formatCompactRange(ss.from_time, ss.to_time)})
                                        </option>
                                    ))}
                                    {selectedBatchValue === 'custom' && (
                                        <option value="custom">
                                            Thời gian tùy chỉnh (trước lần chốt #1)
                                        </option>
                                    )}
                                </select>
                            </div>
                        )}

                        <div>
                            <label className="text-xs font-semibold text-stone-600 dark:text-stone-300 mb-1 flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-indigo-500" />
                                <span>Ngày giờ ghi nhận</span>
                            </label>
                            <input
                                type="datetime-local"
                                step="1"
                                value={editSentAt}
                                onChange={e => setEditSentAt(e.target.value)}
                                className="w-full text-xs font-semibold p-2.5 bg-white dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            {subShifts.length > 0 && (
                                <p className="mt-1 text-[10px] text-stone-500 dark:text-stone-400">
                                    {resolvedBatch.kind === 'sub' && resolvedBatch.subShift ? (
                                        <>
                                            Sẽ nằm trong <strong className="text-amber-700 dark:text-amber-400">Lần chốt ca tạm #{resolvedBatch.subShift.sub_shift_number}</strong>.
                                        </>
                                    ) : resolvedBatch.kind === 'current' ? (
                                        <>
                                            Sẽ nằm trong <strong className="text-emerald-700 dark:text-emerald-400">Đợt đang nhập (#{subShifts.length + 1})</strong>.
                                        </>
                                    ) : (
                                        <span className="text-amber-600 dark:text-amber-400">
                                            Lưu ý: Thời điểm này sớm hơn mốc bắt đầu của Lần chốt ca tạm #1.
                                        </span>
                                    )}
                                </p>
                            )}
                        </div>
                    </div>

                    {/* 3. Phân loại thao tác */}
                    <div>
                        <label className="block text-xs font-semibold text-stone-500 mb-1.5">
                            Phân loại thao tác
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                onClick={() => setEditType('in')}
                                className={`h-11 sm:h-9 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition border ${
                                    editType === 'in'
                                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                        : 'bg-white dark:bg-zinc-800 text-stone-600 dark:text-stone-400 border-stone-200 dark:border-zinc-700 hover:bg-stone-50'
                                }`}
                            >
                                <ArrowDownLeft className="w-4 h-4" />
                                Nhập kho (+)
                            </button>
                            <button
                                type="button"
                                onClick={() => setEditType('out')}
                                className={`h-11 sm:h-9 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition border ${
                                    editType === 'out'
                                        ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                                        : 'bg-white dark:bg-zinc-800 text-stone-600 dark:text-stone-400 border-stone-200 dark:border-zinc-700 hover:bg-stone-50'
                                }`}
                            >
                                <ArrowUpRight className="w-4 h-4" />
                                Xuất kho (-)
                            </button>
                        </div>
                    </div>

                    {/* 4. Số lượng & Đơn vị tính */}
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-stone-500 mb-1">
                                Số lượng
                            </label>
                            <input
                                type="number"
                                min={1}
                                value={editQuantity || ''}
                                onChange={e => setEditQuantity(parseFloat(e.target.value) || 0)}
                                placeholder="Nhập số..."
                                className="w-full text-base font-bold p-2.5 bg-white dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-stone-500 mb-1">
                                Đơn vị tính
                            </label>
                            <select
                                value={editUnit}
                                onChange={e => setEditUnit(e.target.value)}
                                className="w-full text-xs font-bold p-2.5 bg-white dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 h-[42px]"
                            >
                                {unitsToShow.map(u => (
                                    <option key={u} value={u}>
                                        {u}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {/* 5. Số lô sản xuất (chỉ hiện khi bật Kế hoạch Sản xuất hoặc dòng đã có lô) */}
                    {(enableLotTracking || Boolean(editLotCode)) && setEditLotCode && (
                        <div>
                            <label className="block text-xs font-semibold text-violet-600 dark:text-violet-400 mb-1">
                                Số lô sản xuất
                            </label>
                            <input
                                type="text"
                                value={editLotCode}
                                onChange={e => setEditLotCode(e.target.value)}
                                placeholder="Nhập số lô (ví dụ: L015DD260-TN)..."
                                className="w-full text-xs font-mono font-bold p-3 sm:p-2.5 bg-white dark:bg-zinc-800 border border-violet-200 dark:border-violet-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-violet-500"
                            />
                            {suggestedLotCodes.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1.5">
                                    {suggestedLotCodes.slice(0, 8).map(code => (
                                        <button
                                            key={code}
                                            type="button"
                                            onClick={() => setEditLotCode(code)}
                                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border transition ${
                                                editLotCode.trim() === code
                                                    ? 'bg-violet-600 text-white border-violet-600'
                                                    : 'bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800'
                                            }`}
                                        >
                                            {code}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* 6. Ghi chú */}
                    <div>
                        <label className="block text-xs font-semibold text-stone-500 mb-1">
                            Ghi chú
                        </label>
                        <input
                            type="text"
                            value={editNotes}
                            onChange={e => setEditNotes(e.target.value)}
                            placeholder="Ghi chú đợt (nếu có)..."
                            className="w-full text-xs p-3 sm:p-2.5 bg-white dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                        disabled={savingEdit || !editItemName.trim()}
                        onClick={onSave}
                        className={`h-11 sm:h-9 px-5 text-xs font-bold active:scale-95 text-white rounded-xl shadow-md transition disabled:opacity-50 flex items-center justify-center ${
                            isAddMode
                                ? 'bg-emerald-600 hover:bg-emerald-700'
                                : 'bg-indigo-600 hover:bg-indigo-700'
                        }`}
                    >
                        {savingEdit
                            ? 'Đang lưu...'
                            : isAddMode
                              ? 'Thêm Vào Đợt'
                              : 'Lưu Thay Đổi'}
                    </button>
                </div>
            </div>
        </div>
    )
}
