'use client'

import React, { useEffect, useMemo, useState } from 'react'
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
} from 'lucide-react'
import ExcelJS from 'exceljs'
import { saveAs } from 'file-saver'
import { formatDateVN } from '@/lib/accountingPeriodUtils'
import { formatQuantityFull } from '@/lib/numberUtils'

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
    const [exporting, setExporting] = useState(false)
    const [errorMsg, setErrorMsg] = useState<string | null>(null)
    const [successMsg, setSuccessMsg] = useState<string | null>(null)

    const [period, setPeriod] = useState<any>(null)
    const [canManage, setCanManage] = useState(false)
    const [categories, setCategories] = useState<CategoryOption[]>([])
    const [masterTags, setMasterTags] = useState<MasterTagOption[]>([])
    const [allUnits, setAllUnits] = useState<string[]>([])

    const [originalRows, setOriginalRows] = useState<SnapshotRow[]>([])
    const [rows, setRows] = useState<SnapshotRow[]>([])
    const [dirtyIds, setDirtyIds] = useState<Set<string>>(new Set())
    const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set())
    const [searchTerm, setSearchTerm] = useState('')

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
            fetchSnapshots()
        }
    }, [isOpen, periodId])

    const visibleRows = useMemo(() => {
        const q = searchTerm.trim().toLowerCase()
        if (!q) return rows
        return rows.filter(r =>
            r.sku.toLowerCase().includes(q) ||
            r.product_name.toLowerCase().includes(q) ||
            (r.category_name || '').toLowerCase().includes(q) ||
            (r.tag || '').toLowerCase().includes(q) ||
            r.warehouse_name.toLowerCase().includes(q)
        )
    }, [rows, searchTerm])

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
                                {canManage && ' • Có thể sửa trực tiếp Danh mục, Mã phụ (Tag), Số lượng hoặc tách dòng'}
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

                {/* Alerts */}
                {(errorMsg || successMsg) && (
                    <div className="px-5 pt-3">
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
