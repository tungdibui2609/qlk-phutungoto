'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
    X,
    Search,
    Save,
    Download,
    CopyPlus,
    Trash2,
    Loader2,
    CheckCircle2,
    AlertTriangle,
    Lock,
    Unlock,
    RotateCcw,
    Plus,
    PackagePlus,
} from 'lucide-react'
import ExcelJS from 'exceljs'
import { saveAs } from 'file-saver'
import { formatDateVN } from '@/lib/accountingPeriodUtils'
import { formatQuantityFull } from '@/lib/numberUtils'
import { matchSearch } from '@/lib/searchUtils'

interface SnapshotRow {
    id: string
    warehouse_name: string
    product_id: string
    sku: string
    product_name: string
    unit: string
    available_units?: string[]
    category_id: string | null
    category_name: string | null
    tag: string | null
    closing_quantity: number
    isNew?: boolean
}

interface MasterTagOption {
    name: string
    append_to_product_name?: boolean | null
}

interface CategoryOption {
    id: string
    name: string
}

interface ProductOption {
    id: string
    sku: string
    name: string
    unit: string
    category_id: string | null
    aliases: string | null
    internal_code: string | null
    internal_name: string | null
    available_units: string[]
}

interface AccountingPeriodSnapshotsModalProps {
    isOpen: boolean
    periodId: string | null
    onClose: () => void
    onSaved?: () => void
}

export default function AccountingPeriodSnapshotsModal({
    isOpen,
    periodId,
    onClose,
    onSaved,
}: AccountingPeriodSnapshotsModalProps) {
    const [loading, setLoading] = useState(false)
    const [saving, setSaving] = useState(false)
    const [relocking, setRelocking] = useState(false)
    const [relockPendingWarning, setRelockPendingWarning] = useState<string | null>(null)
    const [exporting, setExporting] = useState(false)
    const [errorMsg, setErrorMsg] = useState<string | null>(null)
    const [successMsg, setSuccessMsg] = useState<string | null>(null)

    const [period, setPeriod] = useState<any>(null)
    const [canManage, setCanManage] = useState(false)
    const [categories, setCategories] = useState<CategoryOption[]>([])
    const [masterTags, setMasterTags] = useState<MasterTagOption[]>([])
    const [allUnits, setAllUnits] = useState<string[]>([])
    const [products, setProducts] = useState<ProductOption[]>([])
    const [warehouses, setWarehouses] = useState<string[]>([])
    const [defaultWarehouse, setDefaultWarehouse] = useState<string>('Kho mặc định')

    const [originalRows, setOriginalRows] = useState<SnapshotRow[]>([])
    const [rows, setRows] = useState<SnapshotRow[]>([])
    const [dirtyIds, setDirtyIds] = useState<Set<string>>(new Set())
    const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set())
    const [searchTerm, setSearchTerm] = useState('')

    // State cho chức năng thêm sản phẩm vào kỳ
    const [showAddForm, setShowAddForm] = useState(false)
    const [productQuery, setProductQuery] = useState('')
    const [isProductDropdownOpen, setIsProductDropdownOpen] = useState(false)
    const [selectedProduct, setSelectedProduct] = useState<ProductOption | null>(null)
    const [newWarehouse, setNewWarehouse] = useState('')
    const [newCategoryId, setNewCategoryId] = useState('')
    const [newTag, setNewTag] = useState('')
    const [newUnit, setNewUnit] = useState('')
    const [newQuantity, setNewQuantity] = useState<string>('')
    const productAutocompleteRef = useRef<HTMLDivElement>(null)
    const productSearchInputRef = useRef<HTMLInputElement>(null)

    const fetchSnapshots = async () => {
        if (!periodId) return
        setLoading(true)
        setErrorMsg(null)
        setSuccessMsg(null)
        try {
            const res = await fetch(`/api/inventory/periods/${encodeURIComponent(periodId)}/snapshots`)
            const data = await res.json()
            if (!data.ok) {
                setErrorMsg(data.error || 'Không thể tải dữ liệu kỳ khóa sổ')
                return
            }
            setPeriod(data.period)
            setCanManage(Boolean(data.canManage))
            setCategories(data.categories || [])
            setMasterTags(data.masterTags || [])
            setAllUnits(data.allUnits || [])
            setProducts(data.products || [])
            const loadedWarehouses: string[] = data.warehouses || []
            setWarehouses(loadedWarehouses)
            const defWh = data.defaultWarehouse || loadedWarehouses[0] || 'Kho mặc định'
            setDefaultWarehouse(defWh)
            setNewWarehouse(prev => prev || defWh)
            const loaded: SnapshotRow[] = (data.rows || []).map((r: any) => ({ ...r }))
            setOriginalRows(loaded)
            setRows(loaded)
            setDirtyIds(new Set())
            setDeletedIds(new Set())
        } catch (err: any) {
            setErrorMsg(err?.message || 'Lỗi kết nối máy chủ')
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        if (isOpen && periodId) {
            setSearchTerm('')
            setRelockPendingWarning(null)
            setShowAddForm(false)
            setSelectedProduct(null)
            setProductQuery('')
            setNewQuantity('')
            setNewTag('')
            setNewCategoryId('')
            setNewUnit('')
            fetchSnapshots()
        }
    }, [isOpen, periodId])

    useEffect(() => {
        if (!isProductDropdownOpen) return
        const handleClickOutside = (e: MouseEvent) => {
            if (productAutocompleteRef.current && !productAutocompleteRef.current.contains(e.target as Node)) {
                setIsProductDropdownOpen(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [isProductDropdownOpen])

    const productSuggestions = useMemo(() => {
        const q = productQuery.trim()
        if (!q) return products.slice(0, 30)
        return products.filter(p => matchSearch(p, q)).slice(0, 40)
    }, [products, productQuery])

    const visibleRows = useMemo(() => {
        const q = searchTerm.trim()
        if (!q) return rows
        return rows.filter(r =>
            matchSearch(
                {
                    sku: r.sku,
                    name: r.product_name,
                    category: r.category_name || '',
                    tag: r.tag || '',
                    warehouse: r.warehouse_name,
                    aliases: products.find(p => p.id === r.product_id)?.aliases || '',
                },
                q
            )
        )
    }, [rows, searchTerm, products])

    const totalQty = useMemo(
        () => rows.reduce((sum, r) => sum + (Number(r.closing_quantity) || 0), 0),
        [rows]
    )

    const newRowsCount = useMemo(() => rows.filter(r => r.isNew).length, [rows])
    const changeCount = dirtyIds.size + deletedIds.size + newRowsCount

    if (!isOpen || !periodId) return null

    const updateRow = (id: string, patch: Partial<SnapshotRow>) => {
        setRows(prev => prev.map(r => (r.id === id ? { ...r, ...patch } : r)))
        setDirtyIds(prev => {
            const next = new Set(prev)
            const target = rows.find(r => r.id === id)
            if (target && !target.isNew) next.add(id)
            return next
        })
        setSuccessMsg(null)
    }

    const handleSplitRow = (source: SnapshotRow) => {
        const clone: SnapshotRow = {
            ...source,
            id: `new_${crypto.randomUUID()}`,
            tag: null,
            closing_quantity: 0,
            isNew: true,
        }
        setRows(prev => {
            const idx = prev.findIndex(r => r.id === source.id)
            if (idx === -1) return [...prev, clone]
            return [...prev.slice(0, idx + 1), clone, ...prev.slice(idx + 1)]
        })
        setSuccessMsg(null)
    }

    const handleSelectProductToAdd = (prod: ProductOption) => {
        setSelectedProduct(prod)
        setProductQuery(`${prod.sku} — ${prod.name}`)
        setIsProductDropdownOpen(false)
        setNewCategoryId(prod.category_id || '')
        const firstUnit = prod.available_units[0] || prod.unit || allUnits[0] || 'Kg'
        setNewUnit(firstUnit)
        if (!newWarehouse) {
            setNewWarehouse(defaultWarehouse)
        }
        setErrorMsg(null)
    }

    const handleAddProductRow = () => {
        if (!selectedProduct) {
            setErrorMsg('Vui lòng chọn một sản phẩm từ danh sách gợi ý trước khi thêm.')
            return
        }
        const parsedQty = newQuantity === '' ? 0 : Number(newQuantity)
        if (!Number.isFinite(parsedQty)) {
            setErrorMsg('Số lượng tồn chuẩn không hợp lệ.')
            return
        }
        const chosenCategoryId = newCategoryId || null
        const chosenCategoryName = chosenCategoryId
            ? (categories.find(c => c.id === chosenCategoryId)?.name || null)
            : null
        const chosenUnit = newUnit || selectedProduct.unit || 'Kg'
        const chosenWarehouse = newWarehouse || defaultWarehouse || 'Kho mặc định'

        const newRow: SnapshotRow = {
            id: `new_${crypto.randomUUID()}`,
            warehouse_name: chosenWarehouse,
            product_id: selectedProduct.id,
            sku: selectedProduct.sku,
            product_name: selectedProduct.name,
            unit: chosenUnit,
            available_units: selectedProduct.available_units,
            category_id: chosenCategoryId,
            category_name: chosenCategoryName,
            tag: newTag || null,
            closing_quantity: parsedQty,
            isNew: true,
        }

        setRows(prev => [newRow, ...prev])
        if (searchTerm.trim()) {
            setSearchTerm('')
        }
        setSelectedProduct(null)
        setProductQuery('')
        setNewCategoryId('')
        setNewTag('')
        setNewUnit('')
        setNewQuantity('')
        setErrorMsg(null)
        setSuccessMsg(`Đã thêm "${newRow.sku} — ${newRow.product_name}" lên đầu bảng. Bấm "Lưu thay đổi" để lưu vào kỳ.`)
        setTimeout(() => productSearchInputRef.current?.focus(), 50)
    }

    const handleDeleteRow = (row: SnapshotRow) => {
        setRows(prev => prev.filter(r => r.id !== row.id))
        if (!row.isNew) {
            setDeletedIds(prev => new Set(prev).add(row.id))
            setDirtyIds(prev => {
                const next = new Set(prev)
                next.delete(row.id)
                return next
            })
        }
        setSuccessMsg(null)
    }

    const handleResetChanges = () => {
        setRows(originalRows.map(r => ({ ...r })))
        setDirtyIds(new Set())
        setDeletedIds(new Set())
        setErrorMsg(null)
        setSuccessMsg(null)
    }

    const handleSave = async () => {
        if (!canManage || changeCount === 0) return
        setSaving(true)
        setErrorMsg(null)
        setSuccessMsg(null)
        try {
            const updatedRows = rows
                .filter(r => !r.isNew && dirtyIds.has(r.id))
                .map(r => ({
                    id: r.id,
                    category_id: r.category_id,
                    category_name: r.category_name,
                    tag: r.tag,
                    unit: r.unit,
                    closing_quantity: Number(r.closing_quantity) || 0,
                }))

            const insertedRows = rows
                .filter(r => r.isNew)
                .map(r => ({
                    warehouse_name: r.warehouse_name,
                    product_id: r.product_id,
                    unit: r.unit,
                    category_id: r.category_id,
                    category_name: r.category_name,
                    tag: r.tag,
                    closing_quantity: Number(r.closing_quantity) || 0,
                }))

            const res = await fetch(`/api/inventory/periods/${encodeURIComponent(periodId)}/snapshots`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    updatedRows,
                    insertedRows,
                    deletedIds: Array.from(deletedIds),
                }),
            })
            const data = await res.json()
            if (!data.ok) {
                setErrorMsg(data.error || 'Không thể lưu thay đổi')
                return
            }
            setSuccessMsg(`Đã lưu thay đổi thành công (${data.snapshotCount} dòng tồn đầu kỳ).`)
            await fetchSnapshots()
            onSaved?.()
        } catch (err: any) {
            setErrorMsg(err?.message || 'Lỗi kết nối khi lưu')
        } finally {
            setSaving(false)
        }
    }

    const handleRelock = async (forceConfirm = false) => {
        if (!canManage || !periodId || !period || period.status === 'locked') return
        if (changeCount > 0) {
            setErrorMsg('Bạn có thay đổi chưa lưu. Vui lòng bấm "Lưu thay đổi" hoặc "Hoàn tác" trước khi chốt khóa lại.')
            return
        }
        setRelocking(true)
        setErrorMsg(null)
        setSuccessMsg(null)
        try {
            const res = await fetch('/api/inventory/periods', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'relock',
                    periodId,
                    forceConfirm,
                }),
            })
            const data = await res.json()
            if (res.status === 409 && data.requireConfirm) {
                setRelockPendingWarning(data.error || 'Còn phiếu chưa duyệt (Pending) trong kỳ này.')
                return
            }
            if (!data.ok) {
                setErrorMsg(data.error || 'Không thể chốt khóa lại kỳ này')
                return
            }
            setRelockPendingWarning(null)
            setSuccessMsg(`Đã chốt khóa lại kỳ "${period.name}" (≤ ${formatDateVN(period.closing_date)}).`)
            await fetchSnapshots()
            onSaved?.()
        } catch (err: any) {
            setErrorMsg(err?.message || 'Lỗi kết nối khi khóa lại kỳ')
        } finally {
            setRelocking(false)
        }
    }

    const handleExportExcel = async () => {
        setExporting(true)
        try {
            const wb = new ExcelJS.Workbook()
            const ws = wb.addWorksheet('TonDauKyChuan')
            ws.columns = [
                { header: 'Kho', key: 'warehouse', width: 20 },
                { header: 'Mã SP', key: 'sku', width: 22 },
                { header: 'Tên sản phẩm', key: 'productName', width: 44 },
                { header: 'Danh mục', key: 'category', width: 22 },
                { header: 'Mã phụ (Tag)', key: 'tag', width: 20 },
                { header: 'ĐVT', key: 'unit', width: 16 },
                { header: 'Số lượng tồn chuẩn', key: 'quantity', width: 20 },
            ]

            const headerRow = ws.getRow(1)
            headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } }
            headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEA580C' } }
            headerRow.alignment = { vertical: 'middle', horizontal: 'center' }
            headerRow.height = 24

            rows.forEach(r => {
                const row = ws.addRow({
                    warehouse: r.warehouse_name,
                    sku: r.sku,
                    productName: r.product_name,
                    category: r.category_name || '',
                    tag: r.tag || '',
                    unit: r.unit,
                    quantity: Number(r.closing_quantity) || 0,
                })
                const qtyCell = row.getCell('quantity')
                if (typeof qtyCell.value === 'number') {
                    qtyCell.numFmt = Number.isInteger(qtyCell.value) ? '#,##0' : '#,##0.####'
                }
            })

            const buffer = await wb.xlsx.writeBuffer()
            const blob = new Blob([buffer], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            })
            const datePart = period?.closing_date || 'snapshot'
            saveAs(blob, `Ton_Chot_Ky_${datePart}.xlsx`)
        } catch (err: any) {
            setErrorMsg(err?.message || 'Lỗi xuất Excel')
        } finally {
            setExporting(false)
        }
    }

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 md:p-6">
            <div className="bg-white dark:bg-stone-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-stone-800 w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-800/40 gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            period?.status === 'locked'
                                ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300'
                                : 'bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300'
                        }`}>
                            {period?.status === 'locked' ? <Lock className="w-5 h-5" /> : <Unlock className="w-5 h-5" />}
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-base font-bold text-stone-900 dark:text-stone-100 truncate">
                                    {period?.name || 'Chi tiết dữ liệu chốt tồn đầu kỳ'}
                                </h3>
                                {period?.closing_date && (
                                    <span className="px-2 py-0.5 rounded text-xs font-mono bg-stone-200/70 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
                                        ≤ {formatDateVN(period.closing_date)}
                                    </span>
                                )}
                                {period?.status === 'locked' ? (
                                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                                        Đang khóa
                                    </span>
                                ) : (
                                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-stone-200 text-stone-600">
                                        Đã mở khóa
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-stone-500 mt-0.5">
                                {rows.length} dòng tồn đầu kỳ • Tổng SL: <b className="text-stone-800 dark:text-stone-200 tabular-nums">{formatQuantityFull(totalQty)}</b>
                                {canManage && ' • Có thể thêm sản phẩm, sửa trực tiếp Danh mục, Mã phụ (Tag), Số lượng hoặc tách dòng'}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-lg hover:bg-stone-200/60 dark:hover:bg-stone-800 text-stone-500 transition-colors cursor-pointer"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Toolbar */}
                <div className="px-5 py-3 border-b border-stone-200 dark:border-stone-800 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-stone-900">
                    <div className="relative flex-1 min-w-[220px] max-w-md">
                        <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            placeholder="Tìm theo mã SP, tên SP, danh mục, mã phụ..."
                            className="w-full pl-9 pr-3 py-1.5 text-xs border border-stone-300 dark:border-stone-700 rounded-lg bg-stone-50 dark:bg-stone-800 focus:outline-none focus:ring-2 focus:ring-orange-500"
                        />
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                        {canManage && (
                            <button
                                type="button"
                                onClick={() => {
                                    setShowAddForm(prev => {
                                        const next = !prev
                                        if (next) {
                                            setTimeout(() => productSearchInputRef.current?.focus(), 60)
                                        }
                                        return next
                                    })
                                    setErrorMsg(null)
                                }}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                                    showAddForm
                                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                        : 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800'
                                }`}
                            >
                                <PackagePlus className="w-3.5 h-3.5" />
                                <span>{showAddForm ? 'Đóng khung thêm SP' : 'Thêm sản phẩm'}</span>
                            </button>
                        )}

                        {canManage && period?.status === 'unlocked' && (
                            <button
                                type="button"
                                onClick={() => handleRelock(false)}
                                disabled={relocking || saving}
                                title={changeCount > 0 ? 'Vui lòng lưu hoặc hoàn tác thay đổi trước khi khóa lại' : 'Chốt khóa lại kỳ kế toán này'}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-orange-600 hover:bg-orange-700 text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                            >
                                {relocking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                                <span>Chốt khóa lại kỳ này</span>
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={handleExportExcel}
                            disabled={exporting || rows.length === 0}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors cursor-pointer disabled:opacity-50"
                        >
                            {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                            <span>Xuất Excel kỳ này</span>
                        </button>

                        {canManage && changeCount > 0 && (
                            <>
                                <button
                                    type="button"
                                    onClick={handleResetChanges}
                                    disabled={saving}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-stone-100 hover:bg-stone-200 text-stone-700 border border-stone-200 transition-colors cursor-pointer"
                                >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Hoàn tác</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSave}
                                    disabled={saving}
                                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold bg-orange-600 hover:bg-orange-700 text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                                >
                                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                                    <span>Lưu thay đổi ({changeCount})</span>
                                </button>
                            </>
                        )}
                    </div>
                </div>

                {/* Khung thêm sản phẩm mới vào kỳ */}
                {canManage && showAddForm && (
                    <div className="px-5 py-3.5 bg-blue-50/60 dark:bg-blue-950/20 border-b border-blue-200/80 dark:border-blue-900/50 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900 dark:text-blue-200">
                                <PackagePlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                                <span>Thêm sản phẩm vào kỳ chốt sổ</span>
                                <span className="text-[11px] font-normal text-blue-700/80 dark:text-blue-300/80">
                                    (Tìm theo tên gõ tắt, mã SKU hoặc tên sản phẩm)
                                </span>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
                            {/* Ô tìm kiếm sản phẩm + Autocomplete gợi ý */}
                            <div className="md:col-span-4 relative" ref={productAutocompleteRef}>
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                                    Sản phẩm *
                                </label>
                                <div className="relative">
                                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        ref={productSearchInputRef}
                                        type="text"
                                        value={productQuery}
                                        onFocus={() => setIsProductDropdownOpen(true)}
                                        onChange={e => {
                                            setProductQuery(e.target.value)
                                            setSelectedProduct(null)
                                            setIsProductDropdownOpen(true)
                                        }}
                                        placeholder="Gõ tên viết tắt, mã SP, tên SP..."
                                        className={`w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border bg-white dark:bg-stone-900 outline-none focus:ring-2 focus:ring-blue-500/30 ${
                                            selectedProduct
                                                ? 'border-emerald-400 dark:border-emerald-600 font-semibold text-stone-900 dark:text-stone-100'
                                                : 'border-stone-300 dark:border-stone-700'
                                        }`}
                                    />
                                    {productQuery && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setProductQuery('')
                                                setSelectedProduct(null)
                                                setIsProductDropdownOpen(true)
                                                productSearchInputRef.current?.focus()
                                            }}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 cursor-pointer"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>

                                {isProductDropdownOpen && (
                                    <div className="absolute left-0 right-0 mt-1 z-30 max-h-64 overflow-y-auto rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 shadow-xl divide-y divide-stone-100 dark:divide-stone-800">
                                        {productSuggestions.length === 0 ? (
                                            <div className="px-3 py-4 text-center text-xs text-stone-400">
                                                Không tìm thấy sản phẩm nào khớp "{productQuery}"
                                            </div>
                                        ) : (
                                            productSuggestions.map(p => (
                                                <button
                                                    key={p.id}
                                                    type="button"
                                                    onClick={() => handleSelectProductToAdd(p)}
                                                    className="w-full px-3 py-2 text-left hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors cursor-pointer flex items-start justify-between gap-2"
                                                >
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            {p.aliases && (
                                                                <span className="px-1.5 py-0.5 rounded bg-orange-100 dark:bg-orange-900/40 text-orange-800 dark:text-orange-300 text-[10px] font-bold">
                                                                    {p.aliases}
                                                                </span>
                                                            )}
                                                            <span className="font-mono text-[11px] font-bold text-blue-700 dark:text-blue-300">
                                                                {p.sku}
                                                            </span>
                                                            {p.internal_code && p.internal_code !== p.sku && (
                                                                <span className="font-mono text-[10px] text-stone-400">
                                                                    ({p.internal_code})
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="text-xs font-medium text-stone-800 dark:text-stone-200 truncate mt-0.5">
                                                            {p.name}
                                                        </div>
                                                    </div>
                                                    <span className="text-[10px] font-semibold text-stone-500 bg-stone-100 dark:bg-stone-800 px-1.5 py-0.5 rounded shrink-0">
                                                        {p.unit}
                                                    </span>
                                                </button>
                                            ))
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Danh mục */}
                            <div className="md:col-span-2">
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                                    Danh mục
                                </label>
                                <select
                                    value={newCategoryId}
                                    onChange={e => setNewCategoryId(e.target.value)}
                                    className="w-full px-2 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs outline-none focus:border-blue-500"
                                >
                                    <option value="">-- Chưa phân loại --</option>
                                    {categories.map(c => (
                                        <option key={c.id} value={c.id}>{c.name}</option>
                                    ))}
                                </select>
                            </div>

                            {/* Mã phụ (Tag) */}
                            <div className="md:col-span-2">
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                                    Mã phụ (Tag)
                                </label>
                                <select
                                    value={newTag}
                                    onChange={e => setNewTag(e.target.value)}
                                    className="w-full px-2 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs outline-none focus:border-blue-500"
                                >
                                    <option value="">-- Không gắn --</option>
                                    {masterTags.map(t => (
                                        <option key={t.name} value={t.name}>
                                            {t.append_to_product_name ? `★ ${t.name}` : t.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* ĐVT */}
                            <div className="md:col-span-2">
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                                    ĐVT
                                </label>
                                <select
                                    value={newUnit}
                                    onChange={e => setNewUnit(e.target.value)}
                                    className="w-full px-2 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs outline-none focus:border-blue-500"
                                >
                                    {(() => {
                                        const prodUnits = Array.from(
                                            new Set([
                                                ...(selectedProduct?.available_units || []),
                                                ...(newUnit ? [newUnit] : []),
                                            ])
                                        ).filter(Boolean)
                                        const otherUnits = allUnits.filter(u => !prodUnits.includes(u))
                                        return (
                                            <>
                                                {prodUnits.map(u => (
                                                    <option key={`np_${u}`} value={u}>{u}</option>
                                                ))}
                                                {otherUnits.length > 0 && (
                                                    <optgroup label={prodUnits.length > 0 ? 'Đơn vị khác' : 'Đơn vị tính'}>
                                                        {otherUnits.map(u => (
                                                            <option key={`no_${u}`} value={u}>{u}</option>
                                                        ))}
                                                    </optgroup>
                                                )}
                                            </>
                                        )
                                    })()}
                                </select>
                            </div>

                            {/* Số lượng & Nút thêm */}
                            <div className="md:col-span-2 flex items-end gap-1.5">
                                <div className="flex-1 min-w-0">
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                                        SL tồn chuẩn
                                    </label>
                                    <input
                                        type="number"
                                        step="any"
                                        value={newQuantity}
                                        onChange={e => setNewQuantity(e.target.value)}
                                        onKeyDown={e => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault()
                                                handleAddProductRow()
                                            }
                                        }}
                                        placeholder="0"
                                        className="w-full px-2 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs text-right font-bold tabular-nums outline-none focus:border-blue-500"
                                    />
                                </div>
                                <button
                                    type="button"
                                    onClick={handleAddProductRow}
                                    disabled={!selectedProduct}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                                >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Thêm</span>
                                </button>
                            </div>
                        </div>

                        {warehouses.length > 1 && (
                            <div className="flex items-center gap-2 pt-0.5">
                                <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400">
                                    Kho / Chi nhánh:
                                </span>
                                <select
                                    value={newWarehouse}
                                    onChange={e => setNewWarehouse(e.target.value)}
                                    className="px-2 py-1 rounded-md border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-[11px] outline-none focus:border-blue-500"
                                >
                                    {warehouses.map(w => (
                                        <option key={w} value={w}>{w}</option>
                                    ))}
                                </select>
                            </div>
                        )}
                    </div>
                )}

                {/* Alerts */}
                {(errorMsg || successMsg || relockPendingWarning) && (
                    <div className="px-5 pt-3 space-y-2">
                        {relockPendingWarning && (
                            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-start gap-2">
                                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                                    <span>{relockPendingWarning}</span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => setRelockPendingWarning(null)}
                                        className="px-2.5 py-1 rounded-md border border-stone-300 bg-white text-stone-700 hover:bg-stone-100 font-medium cursor-pointer"
                                    >
                                        Hủy
                                    </button>
                                    <button
                                        type="button"
                                        disabled={relocking}
                                        onClick={() => handleRelock(true)}
                                        className="px-3 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50"
                                    >
                                        Vẫn khóa lại (bỏ qua Pending)
                                    </button>
                                </div>
                            </div>
                        )}
                        {errorMsg && (
                            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                                <AlertTriangle className="w-4 h-4 shrink-0" />
                                <span>{errorMsg}</span>
                            </div>
                        )}
                        {successMsg && (
                            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                <span>{successMsg}</span>
                            </div>
                        )}
                    </div>
                )}

                {/* Table */}
                <div className="flex-1 overflow-auto p-5 pt-3">
                    {loading ? (
                        <div className="py-16 flex items-center justify-center gap-2 text-stone-500 text-sm">
                            <Loader2 className="w-5 h-5 animate-spin" />
                            <span>Đang tải dữ liệu chốt tồn...</span>
                        </div>
                    ) : visibleRows.length === 0 ? (
                        <div className="py-12 text-center text-stone-500 text-sm">
                            Không có dòng dữ liệu nào phù hợp.
                        </div>
                    ) : (
                        <div className="border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
                            <table className="w-full text-xs text-left">
                                <thead className="bg-stone-50 dark:bg-stone-800/80 text-stone-500 font-semibold sticky top-0 z-10">
                                    <tr>
                                        <th className="px-3 py-2.5 w-10 text-center">#</th>
                                        <th className="px-3 py-2.5 w-36">Mã SP</th>
                                        <th className="px-3 py-2.5">Tên sản phẩm</th>
                                        <th className="px-3 py-2.5 w-44">Danh mục</th>
                                        <th className="px-3 py-2.5 w-44">Mã phụ (Tag)</th>
                                        <th className="px-3 py-2.5 w-36 text-center">ĐVT</th>
                                        <th className="px-3 py-2.5 w-32 text-right">SL Tồn chuẩn</th>
                                        {canManage && <th className="px-3 py-2.5 w-20 text-center">Thao tác</th>}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                                    {visibleRows.map((r, idx) => {
                                        const isEdited = r.isNew || dirtyIds.has(r.id)
                                        return (
                                            <tr
                                                key={r.id}
                                                className={`hover:bg-stone-50/80 dark:hover:bg-stone-800/40 ${
                                                    r.isNew
                                                        ? 'bg-emerald-50/50 dark:bg-emerald-950/20'
                                                        : isEdited
                                                        ? 'bg-amber-50/50 dark:bg-amber-950/20'
                                                        : ''
                                                }`}
                                            >
                                                <td className="px-3 py-2 text-center text-stone-400 tabular-nums">{idx + 1}</td>
                                                <td className="px-3 py-2 font-mono font-medium text-stone-700 dark:text-stone-300">
                                                    <div>{r.sku}</div>
                                                    <div className="text-[10px] text-stone-400 font-sans">{r.warehouse_name}</div>
                                                </td>
                                                <td className="px-3 py-2 font-medium text-stone-900 dark:text-stone-100">
                                                    {r.product_name}
                                                </td>
                                                <td className="px-3 py-2">
                                                    {canManage ? (
                                                        <select
                                                            value={r.category_id || ''}
                                                            onChange={e => {
                                                                const cid = e.target.value || null
                                                                const cName = cid ? (categories.find(c => c.id === cid)?.name || null) : null
                                                                updateRow(r.id, { category_id: cid, category_name: cName })
                                                            }}
                                                            className="w-full px-2 py-1 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-[11px] outline-none focus:border-orange-500"
                                                        >
                                                            <option value="">-- Chưa phân loại --</option>
                                                            {categories.map(c => (
                                                                <option key={c.id} value={c.id}>{c.name}</option>
                                                            ))}
                                                        </select>
                                                    ) : (
                                                        <span className="text-stone-600">{r.category_name || '—'}</span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2">
                                                    {canManage ? (
                                                        <select
                                                            value={r.tag || ''}
                                                            onChange={e => updateRow(r.id, { tag: e.target.value || null })}
                                                            className={`w-full px-2 py-1 rounded border text-[11px] outline-none ${
                                                                r.tag
                                                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 font-semibold'
                                                                    : 'bg-white dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-600'
                                                            }`}
                                                        >
                                                            <option value="">-- Không gắn mã phụ --</option>
                                                            {r.tag && !masterTags.some(t => t.name === r.tag) && (
                                                                <option value={r.tag}>{r.tag}</option>
                                                            )}
                                                            {masterTags.map(t => (
                                                                <option key={t.name} value={t.name}>
                                                                    {t.append_to_product_name ? `★ ${t.name}` : t.name}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    ) : r.tag ? (
                                                        <span className="inline-flex px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono text-[10px] font-semibold">
                                                            {r.tag}
                                                        </span>
                                                    ) : (
                                                        <span className="text-stone-400">—</span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2 text-center">
                                                    {canManage ? (
                                                        <select
                                                            value={r.unit || ''}
                                                            onChange={e => updateRow(r.id, { unit: e.target.value })}
                                                            className="w-full px-2 py-1 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-[11px] text-stone-700 dark:text-stone-200 outline-none focus:border-orange-500"
                                                        >
                                                            {(() => {
                                                                const prodUnits = Array.from(new Set([...(r.available_units || []), ...(r.unit ? [r.unit] : [])])).filter(Boolean)
                                                                const otherUnits = allUnits.filter(u => !prodUnits.includes(u))
                                                                return (
                                                                    <>
                                                                        {prodUnits.map(u => (
                                                                            <option key={`p_${u}`} value={u}>{u}</option>
                                                                        ))}
                                                                        {otherUnits.length > 0 && (
                                                                            <optgroup label="Đơn vị khác">
                                                                                {otherUnits.map(u => (
                                                                                    <option key={`o_${u}`} value={u}>{u}</option>
                                                                                ))}
                                                                            </optgroup>
                                                                        )}
                                                                    </>
                                                                )
                                                            })()}
                                                        </select>
                                                    ) : (
                                                        <span className="text-stone-600 dark:text-stone-400">{r.unit}</span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2 text-right">
                                                    {canManage ? (
                                                        <input
                                                            type="number"
                                                            step="any"
                                                            value={r.closing_quantity}
                                                            onChange={e => updateRow(r.id, { closing_quantity: e.target.value === '' ? 0 : Number(e.target.value) })}
                                                            className="w-full px-2 py-1 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-right font-bold tabular-nums outline-none focus:border-orange-500"
                                                        />
                                                    ) : (
                                                        <span className="font-bold tabular-nums">{formatQuantityFull(r.closing_quantity)}</span>
                                                    )}
                                                </td>
                                                {canManage && (
                                                    <td className="px-3 py-2 text-center">
                                                        <div className="inline-flex items-center gap-1">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleSplitRow(r)}
                                                                title="Tách / Nhân bản dòng này (để chia sang mã phụ khác)"
                                                                className="p-1 rounded hover:bg-blue-50 text-stone-400 hover:text-blue-600 transition-colors cursor-pointer"
                                                            >
                                                                <CopyPlus className="w-3.5 h-3.5" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteRow(r)}
                                                                title="Xóa dòng này"
                                                                className="p-1 rounded hover:bg-rose-50 text-stone-400 hover:text-rose-600 transition-colors cursor-pointer"
                                                            >
                                                                <Trash2 className="w-3.5 h-3.5" />
                                                            </button>
                                                        </div>
                                                    </td>
                                                )}
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
