'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { X, Plus, Trash2, ArrowDownToLine, ArrowUpFromLine, Shuffle, Save, Upload, Loader2, Image as ImageIcon, ZoomIn, Tag } from 'lucide-react'
import {
    SimplePlanItemDraft,
    SimplePlanItemRole,
    SimplePlanMode,
    SimpleProductOption,
    SimpleProductionPlan,
    generateSimplePlanCode,
    getSimpleProductUnitOptions,
    parseProductAliases,
} from '@/lib/simpleProductionPlanService'
import { SimpleProductAutocomplete } from './SimpleProductAutocomplete'

interface SimplePlanFormModalProps {
    open: boolean
    editingPlan: SimpleProductionPlan | null
    products: SimpleProductOption[]
    unitsMap: Record<string, string>
    saving: boolean
    onClose: () => void
    onSubmit: (payload: {
        code: string
        name: string
        productionLotCode: string
        planImages: string[]
        mode: SimplePlanMode
        notes: string
        items: SimplePlanItemDraft[]
    }) => Promise<void>
}

interface DraftRow extends SimplePlanItemDraft {
    _key: string
}

const createEmptyRow = (role: SimplePlanItemRole): DraftRow => ({
    _key: `${role}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    role,
    product_id: null,
    product_sku: null,
    product_name: '',
    product_alias: null,
    unit: 'Kg',
    weight_kg_per_unit: 1,
    planned_quantity: 0,
    is_open_quantity: false,
    notes: '',
})

const MODE_OPTIONS: Array<{
    value: SimplePlanMode
    label: string
    desc: string
    icon: any
}> = [
    {
        value: 'INPUT',
        label: 'Đầu vào',
        desc: 'Theo dõi hàng lấy ra sản xuất',
        icon: ArrowUpFromLine,
    },
    {
        value: 'OUTPUT',
        label: 'Đầu ra',
        desc: 'Theo dõi mục tiêu thành phẩm',
        icon: ArrowDownToLine,
    },
    {
        value: 'HYBRID',
        label: 'Hỗn hợp',
        desc: 'Kết hợp cả đầu vào & đầu ra',
        icon: Shuffle,
    },
]

export function SimplePlanFormModal({
    open,
    editingPlan,
    products,
    unitsMap,
    saving,
    onClose,
    onSubmit,
}: SimplePlanFormModalProps) {
    const [code, setCode] = useState('')
    const [name, setName] = useState('')
    const [productionLotCode, setProductionLotCode] = useState('')
    const [planImages, setPlanImages] = useState<string[]>([])
    const [uploadingImages, setUploadingImages] = useState(false)
    const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null)
    const fileInputRef = useRef<HTMLInputElement>(null)
    const [mode, setMode] = useState<SimplePlanMode>('INPUT')
    const [notes, setNotes] = useState('')
    const [rows, setRows] = useState<DraftRow[]>([])
    const [error, setError] = useState<string | null>(null)

    const MAX_PLAN_IMAGES = 10

    const uploadFiles = useCallback(async (fileList: File[]) => {
        const imageFiles = fileList.filter(f => f.type.startsWith('image/'))
        if (imageFiles.length === 0) return

        const remaining = MAX_PLAN_IMAGES - planImages.length
        if (remaining <= 0) {
            setError(`Chỉ được tải lên tối đa ${MAX_PLAN_IMAGES} ảnh phiếu kế hoạch.`)
            return
        }

        const toUpload = imageFiles.slice(0, remaining)
        setUploadingImages(true)
        setError(null)
        const uploadedUrls: string[] = []

        try {
            for (const file of toUpload) {
                if (file.size > 10 * 1024 * 1024) {
                    setError(`Ảnh "${file.name}" vượt quá 10MB, vui lòng chọn ảnh nhỏ hơn.`)
                    continue
                }
                const formData = new FormData()
                formData.append('file', file)
                formData.append('folder', 'simple-production-plans')

                const res = await fetch('/api/upload', {
                    method: 'POST',
                    body: formData,
                })
                if (!res.ok) {
                    const errData = await res.json().catch(() => ({}))
                    throw new Error(errData?.message || errData?.error || `Tải ảnh thất bại (${res.status})`)
                }
                const data = await res.json()
                if (data?.secureUrl) {
                    uploadedUrls.push(data.secureUrl)
                }
            }

            if (uploadedUrls.length > 0) {
                setPlanImages(prev => [...prev, ...uploadedUrls])
            }
        } catch (err: any) {
            setError(err?.message || 'Lỗi khi tải ảnh phiếu kế hoạch lên.')
        } finally {
            setUploadingImages(false)
            if (fileInputRef.current) {
                fileInputRef.current.value = ''
            }
        }
    }, [planImages.length])

    useEffect(() => {
        if (!open) return
        setError(null)
        setPreviewImageUrl(null)
        if (editingPlan) {
            setCode(editingPlan.code)
            setName(editingPlan.name)
            setProductionLotCode(editingPlan.production_lot_code || '')
            setPlanImages(Array.isArray(editingPlan.plan_images) ? editingPlan.plan_images : [])
            setMode(editingPlan.mode)
            setNotes(editingPlan.notes || '')
            setRows(
                editingPlan.items.map(it => ({
                    _key: it.id,
                    id: it.id,
                    role: it.role,
                    product_id: it.product_id,
                    product_sku: it.product_sku,
                    product_name: it.product_name,
                    product_alias: it.product_alias,
                    unit: it.unit,
                    weight_kg_per_unit: it.weight_kg_per_unit,
                    planned_quantity: it.planned_quantity,
                    is_open_quantity: it.is_open_quantity,
                    notes: it.notes || '',
                }))
            )
        } else {
            setCode(generateSimplePlanCode())
            setName('')
            setProductionLotCode('')
            setPlanImages([])
            setMode('INPUT')
            setNotes('')
            setRows([createEmptyRow('INPUT')])
        }
    }, [open, editingPlan])

    // Cho phép dán ảnh trực tiếp bằng Ctrl+V khi đang mở modal
    useEffect(() => {
        if (!open) return
        const handlePaste = (e: ClipboardEvent) => {
            const items = e.clipboardData?.items
            if (!items) return
            const files: File[] = []
            for (let i = 0; i < items.length; i++) {
                const item = items[i]
                if (item.type.startsWith('image/')) {
                    const file = item.getAsFile()
                    if (file) files.push(file)
                }
            }
            if (files.length > 0) {
                e.preventDefault()
                uploadFiles(files)
            }
        }
        window.addEventListener('paste', handlePaste)
        return () => window.removeEventListener('paste', handlePaste)
    }, [open, uploadFiles])

    if (!open) return null

    const showInputSection = mode === 'INPUT' || mode === 'HYBRID'
    const showOutputSection = mode === 'OUTPUT' || mode === 'HYBRID'

    const inputRows = rows.filter(r => r.role === 'INPUT')
    const outputRows = rows.filter(r => r.role === 'OUTPUT')

    const handleModeChange = (nextMode: SimplePlanMode) => {
        setMode(nextMode)
        setRows(prev => {
            const next = [...prev]
            if ((nextMode === 'INPUT' || nextMode === 'HYBRID') && !next.some(r => r.role === 'INPUT')) {
                next.push(createEmptyRow('INPUT'))
            }
            if ((nextMode === 'OUTPUT' || nextMode === 'HYBRID') && !next.some(r => r.role === 'OUTPUT')) {
                next.push(createEmptyRow('OUTPUT'))
            }
            return next
        })
    }

    const updateRow = (key: string, patch: Partial<DraftRow>) => {
        setRows(prev => prev.map(r => (r._key === key ? { ...r, ...patch } : r)))
    }

    const removeRow = (key: string) => {
        setRows(prev => prev.filter(r => r._key !== key))
    }

    const addRow = (role: SimplePlanItemRole) => {
        setRows(prev => [...prev, createEmptyRow(role)])
    }

    const handleSelectProduct = (key: string, product: SimpleProductOption) => {
        const unitOpts = getSimpleProductUnitOptions(product, unitsMap)
        const defaultOpt = unitOpts[0] || { name: product.unit || 'Kg', weightKg: 1 }
        const primaryAlias = parseProductAliases(product.aliases)[0] || null
        updateRow(key, {
            product_id: product.id,
            product_sku: product.sku || null,
            product_name: product.name,
            product_alias: primaryAlias,
            unit: defaultOpt.name,
            weight_kg_per_unit: defaultOpt.weightKg,
        })
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setError(null)

        if (!code.trim()) {
            setError('Vui lòng nhập mã kế hoạch.')
            return
        }
        if (!name.trim()) {
            setError('Vui lòng nhập tên kế hoạch.')
            return
        }

        const activeRoles: SimplePlanItemRole[] =
            mode === 'INPUT' ? ['INPUT'] : mode === 'OUTPUT' ? ['OUTPUT'] : ['INPUT', 'OUTPUT']

        const validItems: SimplePlanItemDraft[] = rows
            .filter(r => activeRoles.includes(r.role) && r.product_name.trim() !== '')
            .map(({ _key, ...rest }) => rest)

        try {
            await onSubmit({
                code: code.trim(),
                name: name.trim(),
                productionLotCode: productionLotCode.trim(),
                planImages,
                mode,
                notes: notes.trim(),
                items: validItems,
            })
        } catch (err: any) {
            setError(err?.message || 'Không thể lưu kế hoạch. Vui lòng thử lại.')
        }
    }

    const renderProductSection = (
        role: SimplePlanItemRole,
        title: string,
        accentClass: string,
        sectionRows: DraftRow[]
    ) => (
        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-stone-50/50 dark:bg-zinc-900/40 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${accentClass}`} />
                    <h4 className="text-xs font-semibold text-stone-800 dark:text-stone-100">
                        {title} ({sectionRows.length})
                    </h4>
                </div>
                <button
                    type="button"
                    onClick={() => addRow(role)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-stone-200 hover:border-orange-400 hover:text-orange-600 transition-colors"
                >
                    <Plus className="w-3.5 h-3.5" />
                    Thêm sản phẩm
                </button>
            </div>

            {sectionRows.length === 0 ? (
                <div className="text-xs text-stone-400 text-center py-3">
                    Chưa có sản phẩm nào. Bấm &ldquo;+ Thêm sản phẩm&rdquo; để thêm.
                </div>
            ) : (
                <div className="space-y-2">
                    {sectionRows.map(row => {
                        const matchedProduct = row.product_id
                            ? products.find(p => p.id === row.product_id) || null
                            : null
                        const unitOptions = getSimpleProductUnitOptions(matchedProduct, unitsMap)
                        const hasCurrentUnit = unitOptions.some(
                            u => u.name.toLowerCase() === (row.unit || '').toLowerCase()
                        )
                        const allUnitOptions = hasCurrentUnit
                            ? unitOptions
                            : [{ name: row.unit || 'Kg', weightKg: row.weight_kg_per_unit || 1 }, ...unitOptions]

                        const totalKg = row.is_open_quantity
                            ? 0
                            : Number(((row.planned_quantity || 0) * (row.weight_kg_per_unit || 1)).toFixed(2))

                        return (
                            <div
                                key={row._key}
                                className="rounded-lg bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 p-2.5 space-y-2"
                            >
                                <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-start">
                                    {/* Chọn sản phẩm */}
                                    <div className="md:col-span-5">
                                        <SimpleProductAutocomplete
                                            products={products}
                                            valueProductId={row.product_id}
                                            valueProductName={row.product_name}
                                            onSelect={p => handleSelectProduct(row._key, p)}
                                            onClear={() =>
                                                updateRow(row._key, {
                                                    product_id: null,
                                                    product_sku: null,
                                                    product_name: '',
                                                    product_alias: null,
                                                })
                                            }
                                        />
                                    </div>

                                    {/* Số lượng */}
                                    <div className="md:col-span-2">
                                        <input
                                            type="number"
                                            min="0"
                                            step="any"
                                            disabled={row.is_open_quantity}
                                            value={row.is_open_quantity ? '' : row.planned_quantity || ''}
                                            onChange={e =>
                                                updateRow(row._key, {
                                                    planned_quantity: parseFloat(e.target.value) || 0,
                                                })
                                            }
                                            placeholder={row.is_open_quantity ? 'Xuất mở' : 'Số lượng'}
                                            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-stone-100 disabled:bg-stone-100 dark:disabled:bg-zinc-800 disabled:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                                        />
                                        {!row.is_open_quantity && totalKg > 0 && row.unit.toLowerCase() !== 'kg' && (
                                            <div className="text-[10px] text-stone-500 mt-0.5 pl-0.5">
                                                ≈ {totalKg.toLocaleString('vi-VN')} kg
                                            </div>
                                        )}
                                    </div>

                                    {/* Đơn vị tính (theo product_units) */}
                                    <div className="md:col-span-3">
                                        <select
                                            value={row.unit}
                                            onChange={e => {
                                                const picked = allUnitOptions.find(u => u.name === e.target.value)
                                                updateRow(row._key, {
                                                    unit: e.target.value,
                                                    weight_kg_per_unit: picked?.weightKg ?? 1,
                                                })
                                            }}
                                            className="w-full px-2 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                                        >
                                            {allUnitOptions.map(opt => (
                                                <option key={opt.name} value={opt.name}>
                                                    {opt.name}
                                                    {opt.name.toLowerCase() !== 'kg' && opt.weightKg !== 1
                                                        ? ` (${opt.weightKg} kg)`
                                                        : ''}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    {/* Mở + Xóa */}
                                    <div className="md:col-span-2 flex items-center justify-between md:justify-end gap-2 pt-1">
                                        <label
                                            className="inline-flex items-center gap-1 text-[11px] text-stone-600 dark:text-stone-300 cursor-pointer select-none"
                                            title="Không chốt cứng số lượng ban đầu"
                                        >
                                            <input
                                                type="checkbox"
                                                checked={row.is_open_quantity}
                                                onChange={e =>
                                                    updateRow(row._key, {
                                                        is_open_quantity: e.target.checked,
                                                        planned_quantity: e.target.checked ? 0 : row.planned_quantity,
                                                    })
                                                }
                                                className="rounded border-stone-300 text-orange-600 focus:ring-orange-500"
                                            />
                                            Mở
                                        </label>
                                        <button
                                            type="button"
                                            onClick={() => removeRow(row._key)}
                                            className="p-1 rounded-md text-stone-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                                            title="Xóa dòng"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}
        </div>
    )

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-3">
            <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-zinc-950 border border-stone-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 dark:border-zinc-800">
                    <div>
                        <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                            {editingPlan ? `Chỉnh sửa kế hoạch ${editingPlan.code}` : 'Tạo Kế hoạch Sản xuất mới'}
                        </h3>
                        <p className="text-[11px] text-stone-500">
                            Chọn chế độ Đầu vào, Đầu ra hoặc Hỗn hợp — có thể tạo kế hoạch trước rồi thêm sản phẩm sau
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 dark:hover:bg-zinc-800"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Body */}
                <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 space-y-4">
                    {error && (
                        <div className="px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                            {error}
                        </div>
                    )}

                    {/* Chế độ kế hoạch */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                            Loại kế hoạch
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                            {MODE_OPTIONS.map(opt => {
                                const Icon = opt.icon
                                const active = mode === opt.value
                                return (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => handleModeChange(opt.value)}
                                        className={`flex items-start gap-2 p-2.5 rounded-xl border text-left transition-all ${
                                            active
                                                ? 'border-orange-500 bg-orange-50/70 dark:bg-orange-950/30 ring-1 ring-orange-500/30'
                                                : 'border-stone-200 dark:border-zinc-800 hover:border-stone-300 dark:hover:border-zinc-700'
                                        }`}
                                    >
                                        <Icon
                                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                                                active ? 'text-orange-600' : 'text-stone-400'
                                            }`}
                                        />
                                        <div className="min-w-0">
                                            <div
                                                className={`text-xs font-semibold ${
                                                    active
                                                        ? 'text-orange-700 dark:text-orange-300'
                                                        : 'text-stone-800 dark:text-stone-200'
                                                }`}
                                            >
                                                {opt.label}
                                            </div>
                                            <div className="text-[10px] text-stone-500 leading-tight mt-0.5">
                                                {opt.desc}
                                            </div>
                                        </div>
                                    </button>
                                )
                            })}
                        </div>
                    </div>

                    {/* Mã + Lô sản xuất + Tên kế hoạch */}
                    <div className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div className="space-y-1 min-w-0">
                                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                                    Mã kế hoạch
                                </label>
                                <input
                                    type="text"
                                    value={code}
                                    onChange={e => setCode(e.target.value)}
                                    placeholder="KH-291126-001"
                                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                                />
                            </div>
                            <div className="space-y-1 min-w-0">
                                <label className="text-xs font-medium text-stone-700 dark:text-stone-300 flex items-center gap-1">
                                    <Tag className="w-3 h-3 text-purple-500 shrink-0" />
                                    Lô sản xuất
                                </label>
                                <input
                                    type="text"
                                    value={productionLotCode}
                                    onChange={e => setProductionLotCode(e.target.value)}
                                    placeholder="VD: L015DD260-TN"
                                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-500"
                                />
                            </div>
                        </div>
                        <div className="space-y-1">
                            <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                                Tên kế hoạch *
                            </label>
                            <input
                                type="text"
                                value={name}
                                onChange={e => setName(e.target.value)}
                                placeholder="VD: Đóng 500 thùng khay Ri6 hoặc Lựa múi A + C..."
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                            />
                        </div>
                    </div>

                    {/* Ảnh phiếu kế hoạch sản xuất */}
                    <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-stone-50/50 dark:bg-zinc-900/40 p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                                <ImageIcon className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                                <label className="text-xs font-semibold text-stone-800 dark:text-stone-100">
                                    Ảnh phiếu kế hoạch sản xuất ({planImages.length}/{MAX_PLAN_IMAGES})
                                </label>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="text-[10px] text-stone-400 hidden sm:inline">
                                    Hỗ trợ chọn ảnh hoặc dán Ctrl+V
                                </span>
                                {planImages.length < MAX_PLAN_IMAGES && (
                                    <button
                                        type="button"
                                        disabled={uploadingImages}
                                        onClick={() => fileInputRef.current?.click()}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-sky-700 dark:text-sky-300 hover:border-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/30 disabled:opacity-50 transition-colors"
                                    >
                                        {uploadingImages ? (
                                            <>
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                Đang tải lên...
                                            </>
                                        ) : (
                                            <>
                                                <Upload className="w-3.5 h-3.5" />
                                                Tải ảnh phiếu
                                            </>
                                        )}
                                    </button>
                                )}
                            </div>
                        </div>

                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={e => {
                                const files = e.target.files ? Array.from(e.target.files) : []
                                if (files.length > 0) uploadFiles(files)
                            }}
                        />

                        {planImages.length === 0 ? (
                            <button
                                type="button"
                                disabled={uploadingImages}
                                onClick={() => fileInputRef.current?.click()}
                                className="w-full py-4 rounded-lg border border-dashed border-stone-300 dark:border-zinc-700 hover:border-sky-400 dark:hover:border-sky-600 hover:bg-sky-50/40 dark:hover:bg-sky-950/20 text-xs text-stone-500 dark:text-stone-400 flex flex-col items-center justify-center gap-1 transition-colors"
                            >
                                {uploadingImages ? (
                                    <Loader2 className="w-5 h-5 animate-spin text-sky-600" />
                                ) : (
                                    <Upload className="w-4 h-4 text-stone-400" />
                                )}
                                <span>
                                    {uploadingImages
                                        ? 'Đang tải ảnh phiếu lên...'
                                        : 'Bấm để chọn ảnh phiếu kế hoạch (hoặc dán ảnh Ctrl+V)'}
                                </span>
                            </button>
                        ) : (
                            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                                {planImages.map((url, idx) => (
                                    <div
                                        key={`${url}_${idx}`}
                                        className="relative group aspect-square rounded-lg overflow-hidden border border-stone-200 dark:border-zinc-700 bg-stone-100 dark:bg-zinc-800"
                                    >
                                        <img
                                            src={url}
                                            alt={`Phiếu KHSX ${idx + 1}`}
                                            onClick={() => setPreviewImageUrl(url)}
                                            className="w-full h-full object-cover cursor-pointer transition-transform group-hover:scale-105"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setPreviewImageUrl(url)}
                                            className="absolute bottom-1 left-1 p-1 rounded-full bg-black/55 text-white opacity-0 group-hover:opacity-100 transition-opacity hover:bg-black/80"
                                            title="Xem phóng to"
                                        >
                                            <ZoomIn className="w-3 h-3" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setPlanImages(prev => prev.filter((_, i) => i !== idx))
                                            }
                                            className="absolute top-1 right-1 p-1 rounded-full bg-black/55 text-white opacity-90 sm:opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-600"
                                            title="Xóa ảnh"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Danh sách sản phẩm theo chế độ */}
                    {showInputSection &&
                        renderProductSection(
                            'INPUT',
                            'Sản phẩm Đầu vào (Hàng lấy ra)',
                            'bg-amber-500',
                            inputRows
                        )}

                    {showOutputSection &&
                        renderProductSection(
                            'OUTPUT',
                            'Sản phẩm Đầu ra (Thành phẩm mục tiêu)',
                            'bg-emerald-500',
                            outputRows
                        )}

                    {/* Ghi chú */}
                    <div className="space-y-1">
                        <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                            Ghi chú (tùy chọn)
                        </label>
                        <textarea
                            rows={2}
                            value={notes}
                            onChange={e => setNotes(e.target.value)}
                            placeholder="Ghi chú thêm về kế hoạch..."
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 resize-none"
                        />
                    </div>

                    {/* Footer actions */}
                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200 dark:border-zinc-800">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={saving}
                            className="px-3 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800"
                        >
                            Hủy
                        </button>
                        <button
                            type="submit"
                            disabled={saving || uploadingImages}
                            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-orange-600 hover:bg-orange-700 text-white disabled:opacity-50 transition-colors"
                        >
                            <Save className="w-3.5 h-3.5" />
                            {uploadingImages
                                ? 'Đang tải ảnh...'
                                : saving
                                  ? 'Đang lưu...'
                                  : editingPlan
                                    ? 'Lưu thay đổi'
                                    : 'Tạo kế hoạch'}
                        </button>
                    </div>
                </form>
            </div>

            {previewImageUrl && (
                <div
                    className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4"
                    onClick={() => setPreviewImageUrl(null)}
                >
                    <button
                        type="button"
                        onClick={() => setPreviewImageUrl(null)}
                        className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white transition"
                    >
                        <X className="w-5 h-5" />
                    </button>
                    <img
                        src={previewImageUrl}
                        alt="Xem phiếu kế hoạch sản xuất"
                        onClick={e => e.stopPropagation()}
                        className="max-w-full max-h-[90vh] object-contain rounded-lg shadow-2xl"
                    />
                </div>
            )}
        </div>
    )
}
