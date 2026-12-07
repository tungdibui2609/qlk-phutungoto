'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
    FlaskConical,
    Upload,
    FileSpreadsheet,
    Download,
    Trash2,
    Loader2,
    Search,
    Plus,
    ArrowRightLeft,
    CheckCircle2,
    AlertTriangle,
    Layers,
    RotateCcw,
    SlidersHorizontal,
    Info,
    X,
} from 'lucide-react'
import { useSystem } from '@/contexts/SystemContext'
import { useToast } from '@/components/ui/ToastProvider'
import { usePrintCompanyInfo } from '@/hooks/usePrintCompanyInfo'
import { foldText } from '@/lib/stocktakeSnapshotParser'
import {
    AdjustmentField,
    ParsedBalanceFile,
    ParsedGeFile,
    ParsedMovementsFile,
    ReconciliationItem,
    SimulationAdjustment,
    SimulationOffsetPair,
    SimulationSlotKind,
    SimulationWorkspaceState,
    computeReconciliation,
    parseBalanceExcel,
    parseGeExcel,
    parseMovementsExcel,
    roundKg,
} from '@/lib/simulationReconciliation'
import { exportSimulationReconciliationToExcel } from '@/lib/simulationExcelExport'

type WorkspaceTab = 'summary' | 'adjustments' | 'pairs'
type StatusFilter = 'all' | 'diff_only' | 'matched' | 'surplus' | 'shortage' | 'adjusted'

const STORAGE_PREFIX = 'anywarehouse_sim_reconciliation_v1_'

function createEmptyState(warehouseName?: string): SimulationWorkspaceState {
    return {
        sessionName: 'Đối chiếu tồn kho mô phỏng',
        periodLabel: '',
        warehouseLabel: warehouseName || '',
        includeOutsideProduction: false,
        opening: null,
        movements: null,
        closing: null,
        ge: null,
        adjustments: [],
        offsetPairs: [],
        notes: {},
    }
}

function fmtKg(val: number | null | undefined): string {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—'
    return val.toLocaleString('vi-VN', { maximumFractionDigits: 2 })
}

function fmtSignedKg(val: number | null | undefined): string {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—'
    if (Math.abs(val) < 0.005) return '0'
    const prefix = val > 0 ? '+' : ''
    return prefix + val.toLocaleString('vi-VN', { maximumFractionDigits: 2 })
}

interface UploadCardProps {
    title: string
    subtitle: string
    accent: string
    optional?: boolean
    loading: boolean
    fileName?: string
    metaLine1?: string
    metaLine2?: string
    warnings?: string[]
    onPick: (file: File) => void
    onClear: () => void
    extraControl?: React.ReactNode
}

function UploadSlotCard({
    title,
    subtitle,
    accent,
    optional,
    loading,
    fileName,
    metaLine1,
    metaLine2,
    warnings,
    onPick,
    onClear,
    extraControl,
}: UploadCardProps) {
    const inputRef = useRef<HTMLInputElement>(null)
    const hasFile = Boolean(fileName)

    return (
        <div
            className={`rounded-xl border-2 border-dashed p-3.5 transition-colors flex flex-col justify-between ${
                hasFile ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-300 bg-white hover:border-indigo-300'
            }`}
        >
            <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`text-xs font-bold uppercase tracking-wide truncate ${accent}`}>
                            {title}
                        </span>
                        {optional && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-medium shrink-0">
                                Tùy chọn
                            </span>
                        )}
                    </div>
                    {hasFile && (
                        <button
                            onClick={onClear}
                            className="text-slate-400 hover:text-red-500 p-0.5 rounded"
                            title="Gỡ file này"
                        >
                            <Trash2 size={14} />
                        </button>
                    )}
                </div>

                <input
                    ref={inputRef}
                    type="file"
                    accept=".xlsx,.xls"
                    className="hidden"
                    onChange={e => {
                        const f = e.target.files?.[0]
                        if (f) onPick(f)
                        e.target.value = ''
                    }}
                />

                {loading ? (
                    <div className="flex items-center gap-2 text-slate-500 py-4 text-sm">
                        <Loader2 size={16} className="animate-spin" /> Đang đọc Excel...
                    </div>
                ) : hasFile ? (
                    <div className="space-y-1 text-xs">
                        <div className="flex items-start gap-1.5 font-semibold text-slate-800 break-all">
                            <FileSpreadsheet size={15} className="text-emerald-600 shrink-0 mt-0.5" />
                            <span>{fileName}</span>
                        </div>
                        {metaLine1 && <div className="text-slate-600">{metaLine1}</div>}
                        {metaLine2 && <div className="text-slate-500">{metaLine2}</div>}
                        {warnings && warnings.length > 0 && (
                            <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1 mt-1">
                                {warnings.join(' ')}
                            </div>
                        )}
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={() => inputRef.current?.click()}
                        className="flex flex-col items-center justify-center gap-1 py-4 w-full text-slate-500 hover:text-indigo-600 transition-colors"
                    >
                        <Upload size={18} />
                        <span className="text-xs font-medium text-center">{subtitle}</span>
                        <span className="text-[11px] text-slate-400">Chọn file .xlsx</span>
                    </button>
                )}
            </div>

            {hasFile && (
                <div className="mt-2 pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2">
                    <button
                        type="button"
                        onClick={() => inputRef.current?.click()}
                        className="text-[11px] font-medium text-indigo-600 hover:text-indigo-800"
                    >
                        Thay file khác
                    </button>
                    {extraControl}
                </div>
            )}
        </div>
    )
}

export default function SimulationReconciliationPage() {
    const { currentSystem, systemType, hasModule } = useSystem()
    const { showToast } = useToast()
    const { companyInfo } = usePrintCompanyInfo()

    const storageKey = `${STORAGE_PREFIX}${systemType || 'default'}`

    const [state, setState] = useState<SimulationWorkspaceState>(() =>
        createEmptyState(currentSystem?.name)
    )
    const [hydrated, setHydrated] = useState(false)
    const [loadingSlot, setLoadingSlot] = useState<SimulationSlotKind | null>(null)
    const [exporting, setExporting] = useState(false)

    // UI Filter states
    const [activeTab, setActiveTab] = useState<WorkspaceTab>('summary')
    const [searchQuery, setSearchQuery] = useState('')
    const [showSuggestions, setShowSuggestions] = useState(false)
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
    const [categoryFilter, setCategoryFilter] = useState<string>('ALL')
    const [sortByAbsDiff, setSortByAbsDiff] = useState(false)

    // Adjustment Form states
    const [adjMode, setAdjMode] = useState<'transfer' | 'single'>('transfer')
    const [adjField, setAdjField] = useState<AdjustmentField>('outbound')
    const [adjDate, setAdjDate] = useState(() => new Date().toISOString().slice(0, 10))
    const [adjVoucher, setAdjVoucher] = useState('')
    const [adjFromSku, setAdjFromSku] = useState('')
    const [adjToSku, setAdjToSku] = useState('')
    const [adjAmount, setAdjAmount] = useState('')
    const [adjReason, setAdjReason] = useState('')

    // Offset Pair Form states
    const [pairCategory, setPairCategory] = useState('Lệch mã cũ / mới')
    const [pairSkuInput, setPairSkuInput] = useState('')
    const [pairSelectedSkus, setPairSelectedSkus] = useState<string[]>([])
    const [pairNote, setPairNote] = useState('')

    // Load saved state per system_code (cô lập tuyệt đối theo phân hệ kho)
    useEffect(() => {
        setHydrated(false)
        try {
            const raw = localStorage.getItem(storageKey)
            if (raw) {
                const parsed = JSON.parse(raw) as SimulationWorkspaceState
                setState({
                    ...createEmptyState(currentSystem?.name),
                    ...parsed,
                    warehouseLabel: parsed.warehouseLabel || currentSystem?.name || '',
                })
            } else {
                setState(createEmptyState(currentSystem?.name))
            }
        } catch {
            setState(createEmptyState(currentSystem?.name))
        } finally {
            setHydrated(true)
        }
    }, [storageKey, currentSystem?.name])

    // Auto-persist workspace to localStorage per system_code
    useEffect(() => {
        if (!hydrated) return
        try {
            localStorage.setItem(storageKey, JSON.stringify(state))
        } catch (err) {
            console.warn('Không thể lưu bộ nhớ tạm mô phỏng (có thể vượt dung lượng localStorage):', err)
        }
    }, [state, hydrated, storageKey])

    const { items, summary } = useMemo(() => computeReconciliation(state), [state])

    const hasAnyData = Boolean(state.opening || state.movements || state.closing || state.ge)
    const hasGe = Boolean(state.ge && state.ge.rows.length > 0)

    const categories = useMemo(() => {
        const set = new Set(items.map(i => i.category))
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'))
    }, [items])

    // Search suggestions (Autocomplete)
    const searchSuggestions = useMemo(() => {
        const q = foldText(searchQuery)
        if (!q) return []
        return items
            .filter(i => foldText(i.sku).includes(q) || foldText(i.productName).includes(q))
            .slice(0, 8)
    }, [items, searchQuery])

    const filteredItems = useMemo(() => {
        const q = foldText(searchQuery)
        let list = items.filter(item => {
            if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false
            if (statusFilter === 'diff_only' && item.statusAfter === 'matched') return false
            if (statusFilter === 'matched' && item.statusAfter !== 'matched') return false
            if (statusFilter === 'surplus' && item.statusAfter !== 'surplus') return false
            if (statusFilter === 'shortage' && item.statusAfter !== 'shortage') return false
            if (statusFilter === 'adjusted' && !item.hasAdjustment) return false
            if (q) {
                const hay = foldText(`${item.sku} ${item.productName} ${item.note}`)
                const tokens = q.split(' ').filter(Boolean)
                if (!tokens.every(t => hay.includes(t))) return false
            }
            return true
        })

        if (sortByAbsDiff || statusFilter === 'diff_only') {
            list = [...list].sort((a, b) => Math.abs(b.diffAfterKg) - Math.abs(a.diffAfterKg))
        }
        return list
    }, [items, categoryFilter, statusFilter, searchQuery, sortByAbsDiff])

    const itemMap = useMemo(() => new Map(items.map(i => [i.sku, i])), [items])

    // File upload handler
    const handleUpload = async (slot: SimulationSlotKind, file: File) => {
        setLoadingSlot(slot)
        try {
            if (slot === 'opening') {
                const parsed: ParsedBalanceFile = await parseBalanceExcel(file)
                setState(prev => ({
                    ...prev,
                    opening: parsed,
                    warehouseLabel: prev.warehouseLabel || parsed.warehouseName || currentSystem?.name || '',
                    periodLabel:
                        prev.periodLabel ||
                        (parsed.reportDate ? `Từ ${parsed.reportDate}` : ''),
                }))
                showToast(`Đã đọc Tồn đầu: ${parsed.uniqueSkuCount} mã SP (${fmtKg(parsed.totalKg)} kg)`, 'success')
            } else if (slot === 'movements') {
                const parsed: ParsedMovementsFile = await parseMovementsExcel(file)
                setState(prev => ({ ...prev, movements: parsed }))
                showToast(
                    `Đã đọc Nhập–Xuất: ${parsed.rows.length} dòng (Nhập ${fmtKg(parsed.totalInboundKg)} / Xuất ${fmtKg(parsed.totalOutboundKg)} kg)`,
                    'success'
                )
            } else if (slot === 'closing') {
                const parsed: ParsedBalanceFile = await parseBalanceExcel(file)
                setState(prev => ({
                    ...prev,
                    closing: parsed,
                    warehouseLabel: prev.warehouseLabel || parsed.warehouseName || currentSystem?.name || '',
                }))
                showToast(`Đã đọc Tồn cuối: ${parsed.uniqueSkuCount} mã SP (${fmtKg(parsed.totalKg)} kg)`, 'success')
            } else if (slot === 'ge') {
                const parsed: ParsedGeFile = await parseGeExcel(file)
                setState(prev => ({ ...prev, ge: parsed }))
                showToast(`Đã đọc XNT GE: ${parsed.rows.length} mã SP (${fmtKg(parsed.totalClosingKg)} kg)`, 'success')
            }
        } catch (err: any) {
            showToast(err?.message || 'Không đọc được file Excel.', 'error')
        } finally {
            setLoadingSlot(null)
        }
    }

    const handleClearSlot = (slot: SimulationSlotKind) => {
        setState(prev => ({ ...prev, [slot]: null }))
    }

    const handleResetAll = () => {
        if (!window.confirm('Xóa toàn bộ dữ liệu file, bút toán điều chỉnh và ghi chú của phiên mô phỏng hiện tại?')) {
            return
        }
        setState(createEmptyState(currentSystem?.name))
        showToast('Đã làm mới phiên mô phỏng.', 'info')
    }

    const handleNoteChange = (sku: string, note: string) => {
        setState(prev => ({
            ...prev,
            notes: { ...prev.notes, [sku]: note },
        }))
    }

    const handleQuickAdjust = (item: ReconciliationItem) => {
        setActiveTab('adjustments')
        setAdjMode('transfer')
        setAdjField('outbound')
        if (item.diffAfterKg > 0) {
            // Thừa (TT > LT) -> Xuất đang bị ghi thừa -> Giảm Xuất ở mã này
            setAdjFromSku(item.sku)
            setAdjToSku('')
            setAdjAmount(String(Math.abs(item.diffAfterKg)))
        } else {
            // Thiếu (TT < LT) -> Xuất đang bị ghi thiếu -> Tăng Xuất về mã này
            setAdjFromSku('')
            setAdjToSku(item.sku)
            setAdjAmount(String(Math.abs(item.diffAfterKg)))
        }
    }

    const handleAddAdjustment = (e: React.FormEvent) => {
        e.preventDefault()
        const amt = Number(adjAmount.replace(/,/g, '.'))
        if (!Number.isFinite(amt) || amt === 0) {
            showToast('Vui lòng nhập số lượng (Kg) hợp lệ khác 0.', 'error')
            return
        }
        if (!adjFromSku.trim()) {
            showToast('Vui lòng chọn Mã SP tác động.', 'error')
            return
        }
        if (adjMode === 'transfer') {
            if (!adjToSku.trim()) {
                showToast('Vui lòng chọn Mã SP đích để chuyển đối ứng.', 'error')
                return
            }
            if (adjFromSku.trim() === adjToSku.trim()) {
                showToast('Hai mã SP chuyển đổi phải khác nhau.', 'error')
                return
            }
        }

        const newAdj: SimulationAdjustment = {
            id: `adj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            date: adjDate,
            voucherCode: adjVoucher.trim(),
            field: adjField,
            mode: adjMode,
            fromSku: adjFromSku.trim(),
            toSku: adjMode === 'transfer' ? adjToSku.trim() : undefined,
            amountKg: adjMode === 'transfer' ? Math.abs(amt) : amt,
            reason: adjReason.trim(),
        }

        setState(prev => ({
            ...prev,
            adjustments: [newAdj, ...prev.adjustments],
        }))
        setAdjAmount('')
        setAdjVoucher('')
        setAdjReason('')
        showToast('Đã thêm bút toán điều chỉnh giả định.', 'success')
    }

    const handleDeleteAdjustment = (id: string) => {
        setState(prev => ({
            ...prev,
            adjustments: prev.adjustments.filter(a => a.id !== id),
        }))
    }

    const handleAddPairSku = (sku: string) => {
        const clean = sku.trim()
        if (!clean || pairSelectedSkus.includes(clean)) return
        setPairSelectedSkus(prev => [...prev, clean])
        setPairSkuInput('')
    }

    const handleAddOffsetPair = (e: React.FormEvent) => {
        e.preventDefault()
        if (pairSelectedSkus.length < 2) {
            showToast('Vui lòng chọn ít nhất 2 Mã SP để ghép cặp bù trừ.', 'error')
            return
        }
        const newPair: SimulationOffsetPair = {
            id: `pair_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            label: pairSelectedSkus.join(' ↔ '),
            category: pairCategory.trim() || 'Bù trừ cặp mã',
            skus: pairSelectedSkus,
            note: pairNote.trim(),
        }
        setState(prev => ({
            ...prev,
            offsetPairs: [newPair, ...prev.offsetPairs],
        }))
        setPairSelectedSkus([])
        setPairNote('')
        showToast('Đã thêm nhóm bù trừ cặp mã.', 'success')
    }

    const handleDeletePair = (id: string) => {
        setState(prev => ({
            ...prev,
            offsetPairs: prev.offsetPairs.filter(p => p.id !== id),
        }))
    }

    const handleExportExcel = async () => {
        if (!hasAnyData) {
            showToast('Chưa có dữ liệu để xuất Excel.', 'error')
            return
        }
        setExporting(true)
        try {
            await exportSimulationReconciliationToExcel(state, items, summary, companyInfo?.name)
            showToast('Đã xuất báo cáo đối chiếu mô phỏng (.xlsx).', 'success')
        } catch (err: any) {
            showToast(err?.message || 'Lỗi khi xuất Excel.', 'error')
        } finally {
            setExporting(false)
        }
    }

    const isModuleEnabled = hasModule('simulation_workspace')

    return (
        <div className="p-4 md:p-6 space-y-5 max-w-[1600px] mx-auto">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                <div className="flex items-start gap-3">
                    <div className="p-2.5 rounded-xl bg-teal-50 text-teal-700 border border-teal-200 shrink-0">
                        <FlaskConical size={22} />
                    </div>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h1 className="text-lg md:text-xl font-bold text-slate-900">
                                Mô phỏng Đối chiếu Tồn kho
                            </h1>
                            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-teal-100 text-teal-800">
                                Sandbox — Không ảnh hưởng dữ liệu thật
                            </span>
                            {currentSystem?.name && (
                                <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                                    Phân hệ: {currentSystem.name}
                                </span>
                            )}
                        </div>
                        <p className="text-xs md:text-sm text-slate-500 mt-0.5">
                            Tải lên Tồn đầu kỳ, Nhật ký Nhập–Xuất, Tồn cuối kiểm kho và XNT GE (tùy chọn) để đối chiếu tự động, thử nghiệm bút toán điều chỉnh giả định và xuất báo cáo Excel.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                        type="button"
                        onClick={handleResetAll}
                        disabled={!hasAnyData && state.adjustments.length === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                        <RotateCcw size={14} /> Làm mới
                    </button>
                    <button
                        type="button"
                        onClick={handleExportExcel}
                        disabled={!hasAnyData || exporting}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 shadow-sm"
                    >
                        {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                        Xuất Excel Đối chiếu
                    </button>
                </div>
            </div>

            {!isModuleEnabled && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                    <Info size={16} className="shrink-0 mt-0.5 text-amber-600" />
                    <div>
                        Phân hệ kho hiện tại chưa bật module <b>Mô phỏng &amp; Đối chiếu</b> trong <b>Cài đặt phân hệ</b>. Bạn có thể bật module này để nhóm menu <b>Mô phỏng</b> xuất hiện trên thanh điều hướng bên trái.
                    </div>
                </div>
            )}

            {/* Session Info Bar */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-white p-3.5 rounded-xl border border-slate-200">
                <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                        Tên phiên mô phỏng
                    </label>
                    <input
                        type="text"
                        value={state.sessionName}
                        onChange={e => setState(prev => ({ ...prev, sessionName: e.target.value }))}
                        placeholder="VD: Đối chiếu kho đông T11/2026"
                        className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                </div>
                <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                        Kỳ đối chiếu
                    </label>
                    <input
                        type="text"
                        value={state.periodLabel}
                        onChange={e => setState(prev => ({ ...prev, periodLabel: e.target.value }))}
                        placeholder="VD: 01/11/2026 – 30/11/2026"
                        className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                </div>
                <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                        Kho / Chi nhánh
                    </label>
                    <input
                        type="text"
                        value={state.warehouseLabel}
                        onChange={e => setState(prev => ({ ...prev, warehouseLabel: e.target.value }))}
                        placeholder="VD: CN Cư M'gar"
                        className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                </div>
            </div>

            {/* 4 Upload Slots */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <UploadSlotCard
                    title="1. Tồn đầu kỳ"
                    subtitle="Tải file Ton_kho đầu kỳ hoặc BBKK tháng trước"
                    accent="text-indigo-700"
                    loading={loadingSlot === 'opening'}
                    fileName={state.opening?.fileName}
                    metaLine1={
                        state.opening
                            ? `Sheet: ${state.opening.sheetName} · ${state.opening.uniqueSkuCount} mã SP (${state.opening.rows.length} dòng)`
                            : undefined
                    }
                    metaLine2={
                        state.opening
                            ? `Tổng tồn đầu: ${fmtKg(state.opening.totalKg)} kg${state.opening.reportDate ? ` · Ngày ${state.opening.reportDate}` : ''}`
                            : undefined
                    }
                    warnings={state.opening?.warnings}
                    onPick={f => handleUpload('opening', f)}
                    onClear={() => handleClearSlot('opening')}
                />

                <UploadSlotCard
                    title="2. Phát sinh Nhập – Xuất"
                    subtitle="Tải file NHAP XUAT trong kỳ (cột Loại GD, Mã SP, Kg)"
                    accent="text-sky-700"
                    loading={loadingSlot === 'movements'}
                    fileName={state.movements?.fileName}
                    metaLine1={
                        state.movements
                            ? `Sheet: ${state.movements.sheetName} · ${state.movements.rows.length} giao dịch`
                            : undefined
                    }
                    metaLine2={
                        state.movements
                            ? `Nhập: ${fmtKg(state.movements.totalInboundKg)} kg · Xuất: ${fmtKg(state.movements.totalOutboundKg)} kg`
                            : undefined
                    }
                    warnings={state.movements?.warnings}
                    onPick={f => handleUpload('movements', f)}
                    onClear={() => handleClearSlot('movements')}
                    extraControl={
                        state.movements && state.movements.outsideRows.length > 0 ? (
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={state.includeOutsideProduction}
                                    onChange={e =>
                                        setState(prev => ({ ...prev, includeOutsideProduction: e.target.checked }))
                                    }
                                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                                />
                                Gộp phiếu ngoài SX ({state.movements.outsideRows.length})
                            </label>
                        ) : undefined
                    }
                />

                <UploadSlotCard
                    title="3. Tồn cuối thực tế"
                    subtitle="Tải file Ton_kho kiểm kê cuối kỳ"
                    accent="text-emerald-700"
                    loading={loadingSlot === 'closing'}
                    fileName={state.closing?.fileName}
                    metaLine1={
                        state.closing
                            ? `Sheet: ${state.closing.sheetName} · ${state.closing.uniqueSkuCount} mã SP (${state.closing.rows.length} dòng)`
                            : undefined
                    }
                    metaLine2={
                        state.closing
                            ? `Tổng thực tế: ${fmtKg(state.closing.totalKg)} kg${state.closing.reportDate ? ` · Ngày ${state.closing.reportDate}` : ''}`
                            : undefined
                    }
                    warnings={state.closing?.warnings}
                    onPick={f => handleUpload('closing', f)}
                    onClear={() => handleClearSlot('closing')}
                />

                <UploadSlotCard
                    title="4. XNT ERP / GE"
                    subtitle="Tải file .xlsx có sheet XNT GE để đối chiếu 3 bên"
                    accent="text-amber-700"
                    optional
                    loading={loadingSlot === 'ge'}
                    fileName={state.ge?.fileName}
                    metaLine1={
                        state.ge ? `Sheet: ${state.ge.sheetName} · ${state.ge.rows.length} mã SP` : undefined
                    }
                    metaLine2={state.ge ? `Tổng tồn cuối GE: ${fmtKg(state.ge.totalClosingKg)} kg` : undefined}
                    warnings={state.ge?.warnings}
                    onPick={f => handleUpload('ge', f)}
                    onClear={() => handleClearSlot('ge')}
                />
            </div>

            {/* KPI Summary Cards */}
            {hasAnyData && (
                <div className="space-y-3">
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
                            <div className="text-[11px] font-semibold text-slate-500 uppercase">Tồn đầu kỳ</div>
                            <div className="text-lg font-bold text-slate-900 mt-0.5">{fmtKg(summary.totalOpeningKg)}</div>
                            <div className="text-[11px] text-slate-400">Kg</div>
                        </div>
                        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
                            <div className="text-[11px] font-semibold text-slate-500 uppercase">Tổng Nhập</div>
                            <div className="text-lg font-bold text-sky-700 mt-0.5">+{fmtKg(summary.totalInboundKg)}</div>
                            <div className="text-[11px] text-slate-400">Kg</div>
                        </div>
                        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
                            <div className="text-[11px] font-semibold text-slate-500 uppercase">Tổng Xuất</div>
                            <div className="text-lg font-bold text-orange-700 mt-0.5">-{fmtKg(summary.totalOutboundKg)}</div>
                            <div className="text-[11px] text-slate-400">
                                ĐC nội bộ: {fmtSignedKg(summary.totalAdjOutboundKg)} kg
                            </div>
                        </div>
                        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
                            <div className="text-[11px] font-semibold text-slate-500 uppercase">Tồn LT (Sau ĐC)</div>
                            <div className="text-lg font-bold text-slate-900 mt-0.5">{fmtKg(summary.totalTheoreticalAfterKg)}</div>
                            <div className="text-[11px] text-slate-400">Tồn đầu + Nhập - Xuất</div>
                        </div>
                        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
                            <div className="text-[11px] font-semibold text-slate-500 uppercase">Tồn thực tế</div>
                            <div className="text-lg font-bold text-emerald-700 mt-0.5">{fmtKg(summary.totalActualClosingKg)}</div>
                            <div className="text-[11px] text-slate-400">
                                {hasGe ? `GE: ${fmtKg(summary.totalGeClosingKg)} kg` : 'Theo file kiểm kho'}
                            </div>
                        </div>
                        <div
                            className={`rounded-xl border p-3.5 ${
                                Math.abs(summary.totalDiffAfterKg) < 0.005
                                    ? 'bg-emerald-50 border-emerald-200'
                                    : summary.totalDiffAfterKg > 0
                                        ? 'bg-amber-50 border-amber-200'
                                        : 'bg-red-50 border-red-200'
                            }`}
                        >
                            <div className="text-[11px] font-semibold text-slate-600 uppercase">Chênh lệch (TT - LT)</div>
                            <div
                                className={`text-lg font-bold mt-0.5 ${
                                    Math.abs(summary.totalDiffAfterKg) < 0.005
                                        ? 'text-emerald-700'
                                        : summary.totalDiffAfterKg > 0
                                            ? 'text-amber-700'
                                            : 'text-red-700'
                                }`}
                            >
                                {fmtSignedKg(summary.totalDiffAfterKg)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                                Trước ĐC: {fmtSignedKg(summary.totalDiffBeforeKg)} kg
                            </div>
                        </div>
                    </div>

                    {/* Quick Status Strip */}
                    <div className="flex flex-wrap items-center gap-2 text-xs bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5">
                        <span className="font-semibold text-slate-700">Tổng {summary.totalSkuCount} mã SP:</span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
                            <CheckCircle2 size={12} /> Khớp: {summary.matchedCount}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                            Thừa (TT &gt; LT): {summary.surplusCount}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-semibold">
                            <AlertTriangle size={12} /> Thiếu (TT &lt; LT): {summary.shortageCount}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 font-semibold">
                            <ArrowRightLeft size={12} /> Có ĐC giả định: {summary.adjustedSkuCount} mã ({state.adjustments.length} bút toán)
                        </span>
                    </div>
                </div>
            )}

            {/* Workspace Tabs */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="flex items-center gap-1 border-b border-slate-200 px-3 pt-2 bg-slate-50/70 overflow-x-auto">
                    <button
                        type="button"
                        onClick={() => setActiveTab('summary')}
                        className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
                            activeTab === 'summary'
                                ? 'border-teal-600 text-teal-700 bg-white rounded-t-lg'
                                : 'border-transparent text-slate-600 hover:text-slate-900'
                        }`}
                    >
                        Tổng hợp Trước &amp; Sau ĐC ({items.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('adjustments')}
                        className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                            activeTab === 'adjustments'
                                ? 'border-teal-600 text-teal-700 bg-white rounded-t-lg'
                                : 'border-transparent text-slate-600 hover:text-slate-900'
                        }`}
                    >
                        <ArrowRightLeft size={15} />
                        Bút toán Điều chỉnh giả định ({state.adjustments.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('pairs')}
                        className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                            activeTab === 'pairs'
                                ? 'border-teal-600 text-teal-700 bg-white rounded-t-lg'
                                : 'border-transparent text-slate-600 hover:text-slate-900'
                        }`}
                    >
                        <Layers size={15} />
                        Ghép cặp Bù trừ ({state.offsetPairs.length})
                    </button>
                </div>

                {/* TAB 1: SUMMARY TABLE */}
                {activeTab === 'summary' && (
                    <div className="p-4 space-y-3">
                        {/* Filter Toolbar */}
                        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 justify-between">
                            <div className="relative flex-1 max-w-md">
                                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onFocus={() => setShowSuggestions(true)}
                                    onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                                    onChange={e => {
                                        setSearchQuery(e.target.value)
                                        setShowSuggestions(true)
                                    }}
                                    placeholder="Tìm theo Mã SP, tên sản phẩm hoặc ghi chú..."
                                    className="w-full pl-9 pr-8 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                                />
                                {searchQuery && (
                                    <button
                                        type="button"
                                        onClick={() => setSearchQuery('')}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                    >
                                        <X size={14} />
                                    </button>
                                )}
                                {showSuggestions && searchSuggestions.length > 0 && (
                                    <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg max-h-64 overflow-y-auto">
                                        {searchSuggestions.map(s => (
                                            <button
                                                key={s.sku}
                                                type="button"
                                                onMouseDown={() => {
                                                    setSearchQuery(s.sku)
                                                    setShowSuggestions(false)
                                                }}
                                                className="w-full text-left px-3 py-2 hover:bg-teal-50 border-b border-slate-100 last:border-0 flex items-center justify-between gap-2"
                                            >
                                                <div className="min-w-0">
                                                    <div className="text-xs font-bold text-slate-900">{s.sku}</div>
                                                    <div className="text-[11px] text-slate-500 truncate">{s.productName}</div>
                                                </div>
                                                <span
                                                    className={`text-xs font-semibold shrink-0 ${
                                                        s.statusAfter === 'matched'
                                                            ? 'text-emerald-600'
                                                            : s.diffAfterKg > 0
                                                                ? 'text-amber-600'
                                                                : 'text-red-600'
                                                    }`}
                                                >
                                                    {fmtSignedKg(s.diffAfterKg)} kg
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <select
                                    value={categoryFilter}
                                    onChange={e => setCategoryFilter(e.target.value)}
                                    className="px-2.5 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-700"
                                >
                                    <option value="ALL">Tất cả danh mục ({categories.length})</option>
                                    {categories.map(c => (
                                        <option key={c} value={c}>
                                            {c}
                                        </option>
                                    ))}
                                </select>

                                <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden text-xs">
                                    {(
                                        [
                                            ['all', 'Tất cả'],
                                            ['diff_only', 'Chỉ mã lệch'],
                                            ['matched', 'Khớp'],
                                            ['surplus', 'Thừa'],
                                            ['shortage', 'Thiếu'],
                                            ['adjusted', 'Có ĐC'],
                                        ] as [StatusFilter, string][]
                                    ).map(([k, lbl]) => (
                                        <button
                                            key={k}
                                            type="button"
                                            onClick={() => setStatusFilter(k)}
                                            className={`px-2.5 py-1.5 font-medium transition-colors ${
                                                statusFilter === k
                                                    ? 'bg-teal-600 text-white'
                                                    : 'bg-white text-slate-600 hover:bg-slate-50'
                                            }`}
                                        >
                                            {lbl}
                                        </button>
                                    ))}
                                </div>

                                <button
                                    type="button"
                                    onClick={() => setSortByAbsDiff(v => !v)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                                        sortByAbsDiff
                                            ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                                            : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                                    }`}
                                >
                                    <SlidersHorizontal size={13} /> Xếp lệch lớn nhất
                                </button>
                            </div>
                        </div>

                        {!hasAnyData ? (
                            <div className="py-16 text-center text-slate-400">
                                <FlaskConical size={36} className="mx-auto mb-2 opacity-40" />
                                <p className="text-sm font-medium text-slate-600">
                                    Chưa có dữ liệu mô phỏng nào được tải lên
                                </p>
                                <p className="text-xs mt-1">
                                    Hãy tải lên ít nhất 1 file ở 4 ô phía trên (Tồn đầu, Nhập–Xuất, Tồn cuối hoặc XNT GE) để bắt đầu đối chiếu.
                                </p>
                            </div>
                        ) : (
                            <div className="overflow-x-auto border border-slate-200 rounded-lg">
                                <table className="w-full text-xs border-collapse">
                                    <thead>
                                        <tr className="bg-slate-800 text-white">
                                            <th className="p-2 text-center border-r border-slate-700 w-9">#</th>
                                            <th className="p-2 text-left border-r border-slate-700 min-w-[150px]">Mã SP</th>
                                            <th className="p-2 text-left border-r border-slate-700 min-w-[230px]">Tên sản phẩm</th>
                                            <th className="p-2 text-right border-r border-slate-700 whitespace-nowrap">Tồn đầu</th>
                                            <th className="p-2 text-right border-r border-slate-700 whitespace-nowrap">Nhập</th>
                                            <th className="p-2 text-right border-r border-slate-700 whitespace-nowrap">Xuất (Gốc)</th>
                                            <th className="p-2 text-right border-r border-slate-700 whitespace-nowrap">Tồn LT (Gốc)</th>
                                            <th className="p-2 text-right border-r border-slate-700 whitespace-nowrap">Tồn TT</th>
                                            <th className="p-2 text-right border-r border-slate-700 whitespace-nowrap">Lệch Trước ĐC</th>
                                            <th className="p-2 text-right border-r border-teal-700 bg-teal-800 whitespace-nowrap">ĐC Xuất</th>
                                            <th className="p-2 text-right border-r border-teal-700 bg-teal-800 whitespace-nowrap">Tồn LT Sau ĐC</th>
                                            <th className="p-2 text-right border-r border-teal-700 bg-teal-800 whitespace-nowrap">Lệch Sau ĐC</th>
                                            <th className="p-2 text-center border-r border-teal-700 bg-teal-800 whitespace-nowrap">Trạng thái</th>
                                            {hasGe && (
                                                <>
                                                    <th className="p-2 text-right border-r border-slate-700 whitespace-nowrap">Tồn GE</th>
                                                    <th className="p-2 text-right border-r border-slate-700 whitespace-nowrap">Lệch TT-GE</th>
                                                </>
                                            )}
                                            <th className="p-2 text-left min-w-[210px]">Ghi chú giải trình</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200">
                                        {filteredItems.map((item, idx) => (
                                            <tr
                                                key={item.sku}
                                                className={`hover:bg-slate-50 ${item.hasAdjustment ? 'bg-teal-50/30' : ''}`}
                                            >
                                                <td className="p-2 text-center text-slate-400 border-r border-slate-100">{idx + 1}</td>
                                                <td className="p-2 border-r border-slate-100">
                                                    <div className="font-mono font-semibold text-slate-900">{item.sku}</div>
                                                    <div className="text-[10px] text-slate-400">{item.category}</div>
                                                </td>
                                                <td className="p-2 border-r border-slate-100 text-slate-700">
                                                    <div className="line-clamp-2" title={item.productName}>
                                                        {item.productName || '—'}
                                                    </div>
                                                </td>
                                                <td className="p-2 text-right font-mono border-r border-slate-100">{fmtKg(item.openingKg)}</td>
                                                <td className="p-2 text-right font-mono text-sky-700 border-r border-slate-100">{fmtKg(item.inboundKg)}</td>
                                                <td className="p-2 text-right font-mono text-orange-700 border-r border-slate-100">{fmtKg(item.outboundKg)}</td>
                                                <td className="p-2 text-right font-mono border-r border-slate-100">{fmtKg(item.theoreticalBeforeKg)}</td>
                                                <td className="p-2 text-right font-mono font-semibold text-slate-900 border-r border-slate-100">
                                                    {fmtKg(item.actualClosingKg)}
                                                </td>
                                                <td
                                                    className={`p-2 text-right font-mono border-r border-slate-100 ${
                                                        Math.abs(item.diffBeforeKg) < 0.005
                                                            ? 'text-slate-400'
                                                            : item.diffBeforeKg > 0
                                                                ? 'text-amber-600'
                                                                : 'text-red-600'
                                                    }`}
                                                >
                                                    {fmtSignedKg(item.diffBeforeKg)}
                                                </td>
                                                <td className="p-2 text-right font-mono font-semibold text-teal-700 border-r border-slate-100 bg-teal-50/20">
                                                    {item.adjOutboundKg !== 0 ? fmtSignedKg(item.adjOutboundKg) : '0'}
                                                    {(item.adjOpeningKg !== 0 || item.adjInboundKg !== 0) && (
                                                        <div className="text-[10px] text-teal-600">
                                                            {item.adjOpeningKg !== 0 ? `ĐK ${fmtSignedKg(item.adjOpeningKg)}` : ''}{' '}
                                                            {item.adjInboundKg !== 0 ? `N ${fmtSignedKg(item.adjInboundKg)}` : ''}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="p-2 text-right font-mono border-r border-slate-100 bg-teal-50/20">
                                                    {fmtKg(item.theoreticalAfterKg)}
                                                </td>
                                                <td
                                                    className={`p-2 text-right font-mono font-bold border-r border-slate-100 bg-teal-50/20 ${
                                                        item.statusAfter === 'matched'
                                                            ? 'text-emerald-600'
                                                            : item.diffAfterKg > 0
                                                                ? 'text-amber-700'
                                                                : 'text-red-600'
                                                    }`}
                                                >
                                                    {fmtSignedKg(item.diffAfterKg)}
                                                </td>
                                                <td className="p-2 text-center border-r border-slate-100 whitespace-nowrap">
                                                    <div className="flex items-center justify-center gap-1">
                                                        {item.statusAfter === 'matched' ? (
                                                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold text-[11px]">
                                                                Khớp
                                                            </span>
                                                        ) : item.statusAfter === 'surplus' ? (
                                                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold text-[11px]">
                                                                Thừa
                                                            </span>
                                                        ) : (
                                                            <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-semibold text-[11px]">
                                                                Thiếu
                                                            </span>
                                                        )}
                                                        {item.statusAfter !== 'matched' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleQuickAdjust(item)}
                                                                title="Tạo bút toán điều chỉnh giả định cho mã này"
                                                                className="p-1 rounded hover:bg-teal-100 text-teal-700"
                                                            >
                                                                <ArrowRightLeft size={12} />
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                                {hasGe && (
                                                    <>
                                                        <td className="p-2 text-right font-mono border-r border-slate-100 text-slate-600">
                                                            {fmtKg(item.geClosingKg)}
                                                        </td>
                                                        <td className="p-2 text-right font-mono border-r border-slate-100 text-slate-600">
                                                            {fmtSignedKg(item.diffActualVsGe)}
                                                        </td>
                                                    </>
                                                )}
                                                <td className="p-1.5">
                                                    <input
                                                        type="text"
                                                        value={item.note}
                                                        onChange={e => handleNoteChange(item.sku, e.target.value)}
                                                        placeholder="Nhập giải trình..."
                                                        className="w-full px-2 py-1 text-xs border border-transparent hover:border-slate-300 focus:border-teal-500 focus:bg-white bg-transparent rounded focus:outline-none"
                                                    />
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {/* TAB 2: HYPOTHETICAL ADJUSTMENTS */}
                {activeTab === 'adjustments' && (
                    <div className="p-4 space-y-5">
                        <form
                            onSubmit={handleAddAdjustment}
                            className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                                    <Plus size={16} className="text-teal-600" />
                                    Thêm bút toán điều chỉnh giả định
                                </h2>
                                <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden text-xs">
                                    <button
                                        type="button"
                                        onClick={() => setAdjMode('transfer')}
                                        className={`px-3 py-1.5 font-medium ${
                                            adjMode === 'transfer' ? 'bg-teal-600 text-white' : 'bg-white text-slate-600'
                                        }`}
                                    >
                                        Chuyển mã đối ứng (2 vế -/+)
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setAdjMode('single')}
                                        className={`px-3 py-1.5 font-medium ${
                                            adjMode === 'single' ? 'bg-teal-600 text-white' : 'bg-white text-slate-600'
                                        }`}
                                    >
                                        Điều chỉnh đơn lẻ (1 vế)
                                    </button>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                                <div>
                                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Ngày chứng từ</label>
                                    <input
                                        type="date"
                                        value={adjDate}
                                        onChange={e => setAdjDate(e.target.value)}
                                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Số phiếu ERP / GE2</label>
                                    <input
                                        type="text"
                                        value={adjVoucher}
                                        onChange={e => setAdjVoucher(e.target.value)}
                                        placeholder="VD: PXTP26/11-0037"
                                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Cột tác động</label>
                                    <select
                                        value={adjField}
                                        onChange={e => setAdjField(e.target.value as AdjustmentField)}
                                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                                    >
                                        <option value="outbound">Xuất trong kỳ</option>
                                        <option value="inbound">Nhập trong kỳ</option>
                                        <option value="opening">Tồn đầu kỳ</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                        Số lượng Kg {adjMode === 'single' ? '(âm hoặc dương)' : '(số dương)'}
                                    </label>
                                    <input
                                        type="number"
                                        step="any"
                                        value={adjAmount}
                                        onChange={e => setAdjAmount(e.target.value)}
                                        placeholder="VD: 5937.5"
                                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                        {adjMode === 'transfer'
                                            ? 'Mã SP bị ghi nhầm (sẽ GIẢM -Kg)'
                                            : 'Mã SP tác động'}
                                    </label>
                                    <input
                                        list="sim-sku-list"
                                        value={adjFromSku}
                                        onChange={e => setAdjFromSku(e.target.value)}
                                        placeholder="Gõ hoặc chọn Mã SP..."
                                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                                    />
                                </div>
                                {adjMode === 'transfer' && (
                                    <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                            Mã SP đúng thực tế (sẽ TĂNG +Kg)
                                        </label>
                                        <input
                                            list="sim-sku-list"
                                            value={adjToSku}
                                            onChange={e => setAdjToSku(e.target.value)}
                                            placeholder="Gõ hoặc chọn Mã SP đúng..."
                                            className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                                        />
                                    </div>
                                )}
                            </div>

                            <datalist id="sim-sku-list">
                                {items.map(i => (
                                    <option key={i.sku} value={i.sku}>
                                        {i.productName} (Lệch: {fmtSignedKg(i.diffAfterKg)} kg)
                                    </option>
                                ))}
                            </datalist>

                            <div className="flex flex-col md:flex-row gap-3 items-end">
                                <div className="flex-1 w-full">
                                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                        Diễn giải nguyên nhân
                                    </label>
                                    <input
                                        type="text"
                                        value={adjReason}
                                        onChange={e => setAdjReason(e.target.value)}
                                        placeholder="VD: Xuất đóng thùng Durivy 12kg — thực tế lấy từ NL nhưng ERP lập phiếu mã TP"
                                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                                    />
                                </div>
                                <button
                                    type="submit"
                                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 shrink-0 inline-flex items-center gap-1.5"
                                >
                                    <Plus size={14} /> Thêm bút toán
                                </button>
                            </div>
                        </form>

                        {state.adjustments.length === 0 ? (
                            <div className="py-10 text-center text-slate-400 text-sm">
                                Chưa có bút toán điều chỉnh giả định nào.
                            </div>
                        ) : (
                            <div className="overflow-x-auto border border-slate-200 rounded-lg">
                                <table className="w-full text-xs">
                                    <thead className="bg-slate-100 text-slate-700">
                                        <tr>
                                            <th className="p-2.5 text-left">Ngày</th>
                                            <th className="p-2.5 text-left">Phiếu GE2</th>
                                            <th className="p-2.5 text-left">Loại</th>
                                            <th className="p-2.5 text-left">Tác động</th>
                                            <th className="p-2.5 text-right">Số lượng (Kg)</th>
                                            <th className="p-2.5 text-left">Diễn giải</th>
                                            <th className="p-2.5 text-center w-12">Xóa</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200">
                                        {state.adjustments.map(adj => (
                                            <tr key={adj.id} className="hover:bg-slate-50">
                                                <td className="p-2.5 whitespace-nowrap font-mono">{adj.date || '—'}</td>
                                                <td className="p-2.5 whitespace-nowrap font-mono font-semibold text-indigo-700">
                                                    {adj.voucherCode || '—'}
                                                </td>
                                                <td className="p-2.5 whitespace-nowrap">
                                                    {adj.field === 'opening' ? 'Tồn đầu' : adj.field === 'inbound' ? 'Nhập' : 'Xuất'}
                                                </td>
                                                <td className="p-2.5">
                                                    {adj.mode === 'transfer' ? (
                                                        <div className="flex items-center gap-1.5 flex-wrap font-mono">
                                                            <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 border border-red-200">
                                                                -{adj.fromSku}
                                                            </span>
                                                            <span>→</span>
                                                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                                +{adj.toSku}
                                                            </span>
                                                        </div>
                                                    ) : (
                                                        <span className="font-mono font-semibold text-slate-800">{adj.fromSku}</span>
                                                    )}
                                                </td>
                                                <td className="p-2.5 text-right font-mono font-bold text-teal-700">
                                                    {adj.mode === 'transfer' ? fmtKg(adj.amountKg) : fmtSignedKg(adj.amountKg)}
                                                </td>
                                                <td className="p-2.5 text-slate-600">{adj.reason || '—'}</td>
                                                <td className="p-2.5 text-center">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteAdjustment(adj.id)}
                                                        className="text-slate-400 hover:text-red-600 p-1"
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {/* TAB 3: OFFSET PAIRS */}
                {activeTab === 'pairs' && (
                    <div className="p-4 space-y-5">
                        <form
                            onSubmit={handleAddOffsetPair}
                            className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3"
                        >
                            <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                                <Layers size={16} className="text-indigo-600" />
                                Ghép cặp / nhóm mã bù trừ (Lệch mã cũ–mới, nhầm quy cách, hàng ký gửi...)
                            </h2>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nhóm nguyên nhân</label>
                                    <input
                                        type="text"
                                        value={pairCategory}
                                        onChange={e => setPairCategory(e.target.value)}
                                        placeholder="VD: Lệch mã cũ / mới"
                                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                                    />
                                </div>
                                <div className="md:col-span-2">
                                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                        Thêm Mã SP vào cặp (chọn từ danh sách rồi bấm Thêm mã)
                                    </label>
                                    <div className="flex gap-2">
                                        <input
                                            list="sim-sku-list"
                                            value={pairSkuInput}
                                            onChange={e => setPairSkuInput(e.target.value)}
                                            placeholder="Nhập hoặc chọn Mã SP..."
                                            className="flex-1 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => handleAddPairSku(pairSkuInput)}
                                            className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                                        >
                                            + Thêm mã
                                        </button>
                                    </div>
                                    {pairSelectedSkus.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5 mt-2">
                                            {pairSelectedSkus.map(s => {
                                                const info = itemMap.get(s)
                                                return (
                                                    <span
                                                        key={s}
                                                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white border border-slate-300 text-xs font-mono"
                                                    >
                                                        {s} ({fmtSignedKg(info?.diffAfterKg ?? 0)} kg)
                                                        <button
                                                            type="button"
                                                            onClick={() => setPairSelectedSkus(prev => prev.filter(x => x !== s))}
                                                            className="text-slate-400 hover:text-red-600"
                                                        >
                                                            <X size={12} />
                                                        </button>
                                                    </span>
                                                )
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="flex flex-col md:flex-row gap-3 items-end">
                                <div className="flex-1 w-full">
                                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Diễn giải</label>
                                    <input
                                        type="text"
                                        value={pairNote}
                                        onChange={e => setPairNote(e.target.value)}
                                        placeholder="VD: Cùng sản phẩm Ri 6 C có hạt, tồn đầu dùng mã cũ .001, kiểm kho dùng mã mới .01.001"
                                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                                    />
                                </div>
                                <button
                                    type="submit"
                                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 shrink-0"
                                >
                                    Lưu cặp bù trừ
                                </button>
                            </div>
                        </form>

                        {state.offsetPairs.length === 0 ? (
                            <div className="py-10 text-center text-slate-400 text-sm">
                                Chưa có cặp mã bù trừ nào.
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                {state.offsetPairs.map(pair => {
                                    const net = roundKg(
                                        pair.skus.reduce((acc, s) => acc + (itemMap.get(s)?.diffAfterKg ?? 0), 0)
                                    )
                                    return (
                                        <div
                                            key={pair.id}
                                            className="p-3.5 rounded-xl border border-slate-200 bg-white flex flex-col md:flex-row md:items-center justify-between gap-3"
                                        >
                                            <div className="space-y-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="text-xs font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
                                                        {pair.category}
                                                    </span>
                                                    {pair.skus.map(s => {
                                                        const d = itemMap.get(s)?.diffAfterKg ?? 0
                                                        return (
                                                            <span
                                                                key={s}
                                                                className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-800"
                                                            >
                                                                {s}:{' '}
                                                                <b className={d < 0 ? 'text-red-600' : d > 0 ? 'text-amber-700' : 'text-emerald-600'}>
                                                                    {fmtSignedKg(d)} kg
                                                                </b>
                                                            </span>
                                                        )
                                                    })}
                                                </div>
                                                {pair.note && <p className="text-xs text-slate-600">{pair.note}</p>}
                                            </div>
                                            <div className="flex items-center gap-3 shrink-0">
                                                <div className="text-right">
                                                    <div className="text-[10px] uppercase text-slate-400 font-semibold">Chênh lệch ròng</div>
                                                    <div
                                                        className={`text-base font-bold font-mono ${
                                                            Math.abs(net) < 0.005
                                                                ? 'text-emerald-600'
                                                                : net > 0
                                                                    ? 'text-amber-700'
                                                                    : 'text-red-600'
                                                        }`}
                                                    >
                                                        {fmtSignedKg(net)} kg
                                                    </div>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeletePair(pair.id)}
                                                    className="text-slate-400 hover:text-red-600 p-1.5"
                                                >
                                                    <Trash2 size={15} />
                                                </button>
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    )
}
