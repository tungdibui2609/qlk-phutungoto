'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
    Landmark,
    Upload,
    FileSpreadsheet,
    Download,
    Loader2,
    AlertTriangle,
    CheckCircle2,
    X,
    Search,
    ArrowDownToLine,
    ArrowUpFromLine,
    ArrowRight,
    Printer,
    Trash2,
    Info,
    FileText,
    CheckSquare,
    Square,
    ExternalLink,
    Save,
    History,
    RotateCcw,
    Check,
} from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { useSystem } from '@/contexts/SystemContext'
import { useToast } from '@/components/ui/ToastProvider'
import { usePrintCompanyInfo } from '@/hooks/usePrintCompanyInfo'
import { parseStocktakeFile, ParsedStocktake, foldText } from '@/lib/stocktakeSnapshotParser'
import { reconcileStocktake } from '@/lib/stocktakeReconciliation'
import {
    deriveBankMovements,
    matchProductForBankRow,
    buildOrderPrefillPayload,
    exportBankReconciliationExcel,
    saveSessionPayload,
    BANK_REPORT_PRINT_KEY,
    BANK_INBOUND_PREFILL_KEY,
    BANK_OUTBOUND_PREFILL_KEY,
    ACCOUNTING_INBOUND_PREFILL_KEY,
    ACCOUNTING_OUTBOUND_PREFILL_KEY,
    BankMovementRow,
    MatchableProduct,
    BankLinkedActions,
    SavedBankReportRecord,
    serializeSnapshot,
    hydrateSnapshot,
    saveBankWorkspaceDraft,
    loadBankWorkspaceDraft,
    clearBankWorkspaceDraft,
    loadSavedBankReports,
    saveBankReportToArchive,
    deleteSavedBankReport,
} from '@/lib/bankReconciliation'

type ViewTab = 'summary' | 'inbound' | 'outbound'

function formatQty(value: number): string {
    return value.toLocaleString('vi-VN', { maximumFractionDigits: 3 })
}

function getAliasList(aliases: MatchableProduct['aliases']): string[] {
    if (!aliases) return []
    if (Array.isArray(aliases)) return aliases.map(a => String(a).trim()).filter(Boolean)
    return String(aliases)
        .split(/[,;|]/)
        .map(a => a.trim())
        .filter(Boolean)
}

function SlotUploadCard({
    title,
    accent,
    snapshot,
    loading,
    onPick,
    onClear,
}: {
    title: string
    accent: string
    snapshot: ParsedStocktake | null
    loading: boolean
    onPick: (file: File) => void
    onClear: () => void
}) {
    const inputRef = useRef<HTMLInputElement>(null)

    return (
        <div
            className={`flex-1 rounded-xl border-2 border-dashed p-4 transition ${
                snapshot ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-300 bg-white'
            }`}
        >
            <div className="flex items-center justify-between mb-2">
                <span className={`text-xs font-bold uppercase tracking-wide ${accent}`}>{title}</span>
                {snapshot && (
                    <button
                        onClick={onClear}
                        className="text-slate-400 hover:text-red-500 cursor-pointer"
                        title="Bỏ file này"
                    >
                        <Trash2 size={15} />
                    </button>
                )}
            </div>

            <input
                ref={inputRef}
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={e => {
                    const file = e.target.files?.[0]
                    if (file) onPick(file)
                    e.target.value = ''
                }}
            />

            {loading ? (
                <div className="flex items-center gap-2 text-slate-500 py-3">
                    <Loader2 size={18} className="animate-spin" /> Đang đọc file...
                </div>
            ) : snapshot ? (
                <div className="space-y-1 text-sm">
                    <div className="flex items-center gap-2 font-semibold text-slate-800 break-all">
                        <FileSpreadsheet size={16} className="text-emerald-600 shrink-0" />
                        {snapshot.fileName}
                    </div>
                    <div className="text-xs text-slate-500">
                        Kho: <b>{snapshot.systemName || snapshot.zoneName || '—'}</b> · Ngày xuất:{' '}
                        <b>{snapshot.exportDate || '—'}</b>
                    </div>
                    <div className="text-xs text-slate-500">
                        <b>{snapshot.rows.length}</b> mục sản phẩm × ĐVT ·{' '}
                        {new Set(snapshot.rows.map(r => r.unit)).size} đơn vị tính
                    </div>
                </div>
            ) : (
                <button
                    onClick={() => inputRef.current?.click()}
                    className="flex flex-col items-center justify-center gap-1 py-5 w-full text-slate-500 hover:text-indigo-600 cursor-pointer"
                >
                    <Upload size={20} />
                    <span className="text-sm font-medium">Chọn file Excel Tồn theo LOT</span>
                </button>
            )}
        </div>
    )
}

export default function BankReportReconciliationPage() {
    const router = useRouter()
    const { currentSystem, systemType, hasModule } = useSystem()
    const { showToast } = useToast()
    const { companyInfo } = usePrintCompanyInfo()

    const [beforeSnap, setBeforeSnap] = useState<ParsedStocktake | null>(null)
    const [afterSnap, setAfterSnap] = useState<ParsedStocktake | null>(null)
    const [loadingSlot, setLoadingSlot] = useState<'before' | 'after' | null>(null)
    const [uploadError, setUploadError] = useState<string | null>(null)

    const [activeTab, setActiveTab] = useState<ViewTab>('summary')
    const [onlyChangedSummary, setOnlyChangedSummary] = useState(false)
    const [searchTerm, setSearchTerm] = useState('')
    const [showSuggestions, setShowSuggestions] = useState(false)

    // Checkbox chọn dòng để link tạo phiếu Nhập / Xuất
    const [selectedInboundKeys, setSelectedInboundKeys] = useState<Set<string>>(new Set())
    const [selectedOutboundKeys, setSelectedOutboundKeys] = useState<Set<string>>(new Set())

    // Lưu trữ phiên làm việc & lịch sử báo cáo (cô lập theo phân hệ kho)
    const [draftRestoredForSystem, setDraftRestoredForSystem] = useState<string | null>(null)
    const [linkedActions, setLinkedActions] = useState<BankLinkedActions>({})
    const [activeArchiveId, setActiveArchiveId] = useState<string | null>(null)
    const [savedReports, setSavedReports] = useState<SavedBankReportRecord[]>([])
    const [showArchivePanel, setShowArchivePanel] = useState(false)
    const [reportTitleInput, setReportTitleInput] = useState('')
    const pendingSelectionRestoreRef = useRef<{ inbound?: string[]; outbound?: string[] } | null>(null)

    // Danh mục sản phẩm thuộc phân hệ hiện hành (để map productId & tìm kiếm theo aliases)
    const [products, setProducts] = useState<MatchableProduct[]>([])

    const guard = currentSystem && !hasModule('report_bank_reconciliation')
    const canPrintBankReport = hasModule('print_bank_report')
    const canBankInbound = hasModule('bank_inbound')
    const canBankOutbound = hasModule('bank_outbound')

    // Khôi phục phiên làm việc & danh sách báo cáo đã lưu khi vào trang / đổi phân hệ kho
    useEffect(() => {
        if (!systemType) return
        setSavedReports(loadSavedBankReports(systemType))

        const draft = loadBankWorkspaceDraft(systemType)
        if (draft) {
            setBeforeSnap(hydrateSnapshot(draft.before))
            setAfterSnap(hydrateSnapshot(draft.after))
            setLinkedActions(draft.linkedActions || {})
            setActiveArchiveId(draft.activeArchiveId || null)
            pendingSelectionRestoreRef.current = {
                inbound: draft.selectedInboundKeys,
                outbound: draft.selectedOutboundKeys,
            }
        } else {
            setBeforeSnap(null)
            setAfterSnap(null)
            setLinkedActions({})
            setActiveArchiveId(null)
            pendingSelectionRestoreRef.current = null
        }
        setDraftRestoredForSystem(systemType)
    }, [systemType])

    useEffect(() => {
        if (!systemType) return
        let cancelled = false
        async function fetchProducts() {
            const { data } = await supabase
                .from('products')
                .select('id, sku, internal_code, name, internal_name, aliases, unit, price, cost_price, category_id')
                .eq('system_type', systemType)
                .order('name')
            if (!cancelled && data) {
                setProducts(data as MatchableProduct[])
            }
        }
        fetchProducts()
        return () => {
            cancelled = true
        }
    }, [systemType])

    const handlePick = useCallback(
        async (slot: 'before' | 'after', file: File) => {
            setLoadingSlot(slot)
            setUploadError(null)
            try {
                const snapshot = await parseStocktakeFile(file)
                if (snapshot.format !== 'lot') {
                    const msg =
                        'Báo cáo ngân hàng chỉ nhận file Excel xuất từ trang Tồn kho → tab "Theo LOT". File bạn chọn không phải định dạng Tồn theo LOT.'
                    setUploadError(msg)
                    showToast(msg, 'error')
                    return
                }
                if (slot === 'before') setBeforeSnap(snapshot)
                else setAfterSnap(snapshot)
                setLinkedActions({})
                setActiveArchiveId(null)
                pendingSelectionRestoreRef.current = null
            } catch (err: any) {
                const msg = err?.message || 'Không đọc được file Excel này.'
                setUploadError(msg)
                showToast(msg, 'error')
            } finally {
                setLoadingSlot(null)
            }
        },
        [showToast]
    )

    const reconciliation = useMemo(() => {
        if (!beforeSnap || !afterSnap) return null
        try {
            return reconcileStocktake(beforeSnap, afterSnap)
        } catch (err: any) {
            return { error: err?.message || 'Không đối chiếu được 2 file này.' } as const
        }
    }, [beforeSnap, afterSnap])

    const reconcileResult = reconciliation && 'format' in reconciliation ? reconciliation : null
    const reconcileError = reconciliation && 'error' in reconciliation ? reconciliation.error : null

    const bankData = useMemo(() => {
        if (!reconcileResult) return null
        return deriveBankMovements(reconcileResult)
    }, [reconcileResult])

    // Tự động tick chọn tất cả dòng Nhập & Xuất khi đối chiếu xong (hoặc khôi phục đúng lựa chọn từ phiên đã lưu)
    useEffect(() => {
        if (!bankData) {
            setSelectedInboundKeys(new Set())
            setSelectedOutboundKeys(new Set())
            return
        }
        const pending = pendingSelectionRestoreRef.current
        if (pending) {
            pendingSelectionRestoreRef.current = null
            const validIn = new Set(bankData.inboundRows.map(r => r.key))
            const validOut = new Set(bankData.outboundRows.map(r => r.key))
            setSelectedInboundKeys(
                Array.isArray(pending.inbound)
                    ? new Set(pending.inbound.filter(k => validIn.has(k)))
                    : validIn
            )
            setSelectedOutboundKeys(
                Array.isArray(pending.outbound)
                    ? new Set(pending.outbound.filter(k => validOut.has(k)))
                    : validOut
            )
            return
        }
        setSelectedInboundKeys(new Set(bankData.inboundRows.map(r => r.key)))
        setSelectedOutboundKeys(new Set(bankData.outboundRows.map(r => r.key)))
    }, [bankData])

    // Tự động lưu phiên làm việc hiện tại vào localStorage để quay lại từ trang phiếu/in không mất dữ liệu
    useEffect(() => {
        if (!systemType || draftRestoredForSystem !== systemType) return
        if (!beforeSnap && !afterSnap) {
            clearBankWorkspaceDraft(systemType)
            return
        }
        saveBankWorkspaceDraft(systemType, {
            systemCode: systemType,
            before: serializeSnapshot(beforeSnap),
            after: serializeSnapshot(afterSnap),
            selectedInboundKeys: Array.from(selectedInboundKeys),
            selectedOutboundKeys: Array.from(selectedOutboundKeys),
            linkedActions,
            activeArchiveId,
            updatedAt: new Date().toISOString(),
        })
    }, [
        systemType,
        draftRestoredForSystem,
        beforeSnap,
        afterSnap,
        selectedInboundKeys,
        selectedOutboundKeys,
        linkedActions,
        activeArchiveId,
    ])

    const markActionLinked = useCallback(
        (actionKey: keyof BankLinkedActions) => {
            if (!systemType) return
            const nextLinked: BankLinkedActions = { ...linkedActions, [actionKey]: true }
            setLinkedActions(nextLinked)

            // Lưu ngay vào draft trước khi router.push chuyển trang
            if (beforeSnap || afterSnap) {
                saveBankWorkspaceDraft(systemType, {
                    systemCode: systemType,
                    before: serializeSnapshot(beforeSnap),
                    after: serializeSnapshot(afterSnap),
                    selectedInboundKeys: Array.from(selectedInboundKeys),
                    selectedOutboundKeys: Array.from(selectedOutboundKeys),
                    linkedActions: nextLinked,
                    activeArchiveId,
                    updatedAt: new Date().toISOString(),
                })
            }

            // Nếu đang mở một bản đã lưu trong lịch sử, cập nhật luôn trạng thái đã tạo phiếu cho bản đó
            if (activeArchiveId) {
                const target = savedReports.find(r => r.id === activeArchiveId)
                if (target) {
                    const updated = saveBankReportToArchive(systemType, {
                        ...target,
                        linkedActions: nextLinked,
                    })
                    setSavedReports(updated)
                }
            }
        },
        [systemType, linkedActions, beforeSnap, afterSnap, selectedInboundKeys, selectedOutboundKeys, activeArchiveId, savedReports]
    )

    const handleSaveToArchive = () => {
        if (!bankData || !beforeSnap || !afterSnap || !systemType) return
        const serBefore = serializeSnapshot(beforeSnap)
        const serAfter = serializeSnapshot(afterSnap)
        if (!serBefore || !serAfter) return

        const defaultTitle =
            bankData.dateFromText && bankData.dateToText
                ? `Báo cáo NH ${bankData.dateFromText} → ${bankData.dateToText}`
                : `Báo cáo NH (${new Date().toLocaleDateString('vi-VN')})`
        const title = reportTitleInput.trim() || defaultTitle
        const id = activeArchiveId || `bank-rep-${Date.now()}`

        const record: SavedBankReportRecord = {
            id,
            title,
            systemCode: systemType,
            dateFromText: bankData.dateFromText,
            dateToText: bankData.dateToText,
            warehouseLabel: bankData.warehouseLabel,
            totalRows: bankData.rows.length,
            inboundCount: bankData.inboundRows.length,
            outboundCount: bankData.outboundRows.length,
            before: serBefore,
            after: serAfter,
            linkedActions,
            savedAt: new Date().toISOString(),
        }

        const updated = saveBankReportToArchive(systemType, record)
        setSavedReports(updated)
        setActiveArchiveId(id)
        setReportTitleInput('')
        showToast(`Đã lưu trữ "${title}". Bạn có thể mở lại bất cứ lúc nào.`, 'success')
    }

    const handleRestoreArchivedReport = (record: SavedBankReportRecord) => {
        setBeforeSnap(hydrateSnapshot(record.before))
        setAfterSnap(hydrateSnapshot(record.after))
        setLinkedActions(record.linkedActions || {})
        setActiveArchiveId(record.id)
        pendingSelectionRestoreRef.current = null
        setShowArchivePanel(false)
        showToast(`Đã mở lại báo cáo "${record.title}".`, 'info')
    }

    const handleDeleteArchivedReport = (id: string) => {
        if (!systemType) return
        const updated = deleteSavedBankReport(systemType, id)
        setSavedReports(updated)
        if (activeArchiveId === id) setActiveArchiveId(null)
        showToast('Đã xóa bản lưu báo cáo.', 'info')
    }

    const handleResetWorkspace = () => {
        if (!systemType) return
        setBeforeSnap(null)
        setAfterSnap(null)
        setLinkedActions({})
        setActiveArchiveId(null)
        setUploadError(null)
        clearBankWorkspaceDraft(systemType)
        showToast('Đã làm mới phiên làm việc.', 'info')
    }

    // Map mỗi dòng sang product trong hệ thống (để hiển thị trạng thái khớp & hỗ trợ search aliases)
    const productByKey = useMemo(() => {
        const map = new Map<string, MatchableProduct | undefined>()
        if (!bankData) return map
        bankData.rows.forEach(row => {
            map.set(row.key, matchProductForBankRow(row, products))
        })
        return map
    }, [bankData, products])

    // Danh sách gợi ý khi gõ (hỗ trợ không dấu, đa từ khóa, aliases, internal_code, sku, name)
    const searchSuggestions = useMemo(() => {
        if (!bankData) return []
        const tokens = foldText(searchTerm).split(/\s+/).filter(Boolean)
        if (tokens.length === 0) return []

        const seen = new Set<string>()
        const matches: Array<{
            key: string
            productName: string
            sku: string
            aliases: string[]
            unit: string
            direction: BankMovementRow['direction']
        }> = []

        for (const row of bankData.rows) {
            const matchedProd = productByKey.get(row.key)
            const aliases = getAliasList(matchedProd?.aliases)
            const haystack = foldText(
                [
                    row.productName,
                    row.sku,
                    row.category,
                    row.unit,
                    matchedProd?.internal_code,
                    matchedProd?.internal_name,
                    ...aliases,
                ]
                    .filter(Boolean)
                    .join(' ')
            )
            if (tokens.every(t => haystack.includes(t))) {
                const dedupeKey = `${row.sku}|${row.productName}|${row.unit}`
                if (!seen.has(dedupeKey)) {
                    seen.add(dedupeKey)
                    matches.push({
                        key: row.key,
                        productName: row.productName,
                        sku: row.sku,
                        aliases,
                        unit: row.unit,
                        direction: row.direction,
                    })
                }
            }
            if (matches.length >= 10) break
        }
        return matches
    }, [bankData, searchTerm, productByKey])

    const visibleRows = useMemo(() => {
        if (!bankData) return []
        let base =
            activeTab === 'inbound'
                ? bankData.inboundRows
                : activeTab === 'outbound'
                    ? bankData.outboundRows
                    : onlyChangedSummary
                        ? bankData.rows.filter(r => r.direction !== 'unchanged')
                        : bankData.rows

        const tokens = foldText(searchTerm).split(/\s+/).filter(Boolean)
        if (tokens.length === 0) return base

        return base.filter(row => {
            const matchedProd = productByKey.get(row.key)
            const aliases = getAliasList(matchedProd?.aliases)
            const haystack = foldText(
                [
                    row.productName,
                    row.sku,
                    row.category,
                    row.unit,
                    matchedProd?.internal_code,
                    matchedProd?.internal_name,
                    ...aliases,
                ]
                    .filter(Boolean)
                    .join(' ')
            )
            return tokens.every(t => haystack.includes(t))
        })
    }, [bankData, activeTab, onlyChangedSummary, searchTerm, productByKey])

    const systemMismatch = useMemo(() => {
        if (!currentSystem?.code) return null
        const currentCode = currentSystem.code.toUpperCase()
        const names = [beforeSnap?.systemName, afterSnap?.systemName].filter((n): n is string => Boolean(n))
        return names.find(name => name.toUpperCase() !== currentCode) || null
    }, [currentSystem?.code, beforeSnap, afterSnap])

    // Toggle chọn dòng Nhập / Xuất
    const toggleRowSelection = (direction: 'inbound' | 'outbound', key: string) => {
        const setter = direction === 'inbound' ? setSelectedInboundKeys : setSelectedOutboundKeys
        setter(prev => {
            const next = new Set(prev)
            if (next.has(key)) next.delete(key)
            else next.add(key)
            return next
        })
    }

    const toggleSelectAll = (direction: 'inbound' | 'outbound') => {
        if (!bankData) return
        const source = direction === 'inbound' ? bankData.inboundRows : bankData.outboundRows
        const current = direction === 'inbound' ? selectedInboundKeys : selectedOutboundKeys
        const setter = direction === 'inbound' ? setSelectedInboundKeys : setSelectedOutboundKeys
        if (current.size === source.length) {
            setter(new Set())
        } else {
            setter(new Set(source.map(r => r.key)))
        }
    }

    // --- HÀNH ĐỘNG IN ẤN & LINK TẠO PHIẾU ---
    const handleExportExcel = async () => {
        if (!bankData) return
        try {
            await exportBankReconciliationExcel(bankData, {
                companyName: companyInfo?.name || undefined,
                onlyChangedInSummary: onlyChangedSummary,
            })
            showToast('Đã xuất file Excel Báo cáo Ngân hàng (3 sheet).', 'success')
        } catch (err: any) {
            showToast(err?.message || 'Không xuất được file Excel.', 'error')
        }
    }

    const handleSendToBankPrintReport = () => {
        if (!bankData || !systemType) return
        const rowsToPrint = onlyChangedSummary
            ? bankData.rows.filter(r => r.direction !== 'unchanged')
            : bankData.rows

        if (rowsToPrint.length === 0) {
            showToast('Không có dữ liệu để chuyển sang Phiếu ngân hàng.', 'error')
            return
        }

        saveSessionPayload(BANK_REPORT_PRINT_KEY, {
            source: 'bank_reconciliation',
            systemCode: systemType,
            warehouseName: bankData.warehouseLabel,
            dateFromText: bankData.dateFromText,
            dateToText: bankData.dateToText,
            dateFromIso: bankData.dateFromIso,
            dateToIso: bankData.dateToIso,
            items: rowsToPrint.map((r, idx) => ({
                id: r.sku || `bank-row-${idx}`,
                productName: r.productName,
                unit: r.unit,
                opening: r.openingQty,
                qtyIn: r.inboundQty,
                qtyOut: r.outboundQty,
                balance: r.closingQty,
                totalValue: '',
            })),
        })

        markActionLinked('printBankReport')
        router.push('/print/bank-report?fromBankDiff=1')
    }

    const handleLinkCreateOrder = (target: 'bank_inbound' | 'bank_outbound' | 'accounting_inbound' | 'accounting_outbound') => {
        if (!bankData || !systemType) return

        const isInbound = target === 'bank_inbound' || target === 'accounting_inbound'
        const selectedKeys = isInbound ? selectedInboundKeys : selectedOutboundKeys
        const allDirectionRows = isInbound ? bankData.inboundRows : bankData.outboundRows
        const chosenRows = allDirectionRows.filter(r => selectedKeys.has(r.key))

        if (chosenRows.length === 0) {
            showToast(
                isInbound
                    ? 'Chưa có dòng Nhập nào được chọn để tạo phiếu.'
                    : 'Chưa có dòng Xuất nào được chọn để tạo phiếu.',
                'error'
            )
            return
        }

        const payload = buildOrderPrefillPayload({
            direction: isInbound ? 'inbound' : 'outbound',
            rows: chosenRows,
            products,
            systemCode: systemType,
            warehouseName: bankData.warehouseLabel || undefined,
            dateFromText: bankData.dateFromText,
            dateToText: bankData.dateToText,
            orderTypeName: target === 'accounting_inbound' || target === 'accounting_outbound' ? 'Điều chỉnh' : undefined,
        })

        const unmatchedCount = payload.items.filter(it => !it.productId).length
        if (unmatchedCount > 0) {
            showToast(
                `Đã chuyển ${payload.items.length} dòng sang tạo phiếu (${unmatchedCount} dòng chưa khớp mã sản phẩm tự động — bạn có thể chọn lại trong form).`,
                'info'
            )
        } else {
            showToast(`Đã chuyển ${payload.items.length} dòng sang form tạo phiếu.`, 'success')
        }

        if (target === 'bank_inbound') {
            markActionLinked('bankInbound')
            saveSessionPayload(BANK_INBOUND_PREFILL_KEY, payload)
            router.push('/bank-inbound?fromBankReport=1')
        } else if (target === 'bank_outbound') {
            markActionLinked('bankOutbound')
            saveSessionPayload(BANK_OUTBOUND_PREFILL_KEY, payload)
            router.push('/bank-outbound?fromBankReport=1')
        } else if (target === 'accounting_inbound') {
            markActionLinked('accountingInbound')
            saveSessionPayload(ACCOUNTING_INBOUND_PREFILL_KEY, payload)
            router.push('/inbound?fromBankReport=1')
        } else {
            markActionLinked('accountingOutbound')
            saveSessionPayload(ACCOUNTING_OUTBOUND_PREFILL_KEY, payload)
            router.push('/outbound?fromBankReport=1')
        }
    }

    if (guard) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-8">
                <div className="w-20 h-20 bg-stone-100 dark:bg-stone-800 rounded-3xl flex items-center justify-center mb-6">
                    <Landmark size={40} className="text-stone-400" />
                </div>
                <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100 mb-2">Báo cáo ngân hàng</h2>
                <p className="text-stone-500 max-w-md">
                    Module &quot;Báo cáo ngân hàng&quot; chưa được kích hoạt cho kho này. Vui lòng vào Cài đặt phân hệ → Tính năng → nhóm Báo cáo để bật.
                </p>
            </div>
        )
    }

    const selectedInboundCount = selectedInboundKeys.size
    const selectedOutboundCount = selectedOutboundKeys.size

    return (
        <div className="space-y-5 p-5">
            {/* Header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
                        <Landmark size={24} className="text-indigo-600" /> Báo cáo ngân hàng (Nhập - Xuất - Tồn từ LOT)
                    </h1>
                    <p className="text-sm text-slate-500 mt-1">
                        So sánh 2 file Excel <b>Tồn kho theo LOT</b> (đầu kỳ ↔ cuối kỳ) để tự động suy ra <b>Nhập</b> (số lượng tăng) và{' '}
                        <b>Xuất</b> (số lượng giảm), in ấn Phiếu ngân hàng và link trực tiếp sang tạo phiếu Nhập/Xuất ngân hàng hoặc Kế toán.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        onClick={() => setShowArchivePanel(prev => !prev)}
                        className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border font-medium text-sm cursor-pointer transition ${
                            showArchivePanel
                                ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                    >
                        <History size={16} /> Lịch sử lưu trữ ({savedReports.length})
                    </button>
                    {bankData && (
                        <button
                            onClick={handleSaveToArchive}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-sm cursor-pointer"
                            title="Lưu trữ kỳ đối chiếu này để mở lại sau"
                        >
                            <Save size={16} /> {activeArchiveId ? 'Cập nhật lưu trữ' : 'Lưu báo cáo'}
                        </button>
                    )}
                    {(beforeSnap || afterSnap) && (
                        <button
                            onClick={handleResetWorkspace}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 font-medium text-sm cursor-pointer"
                            title="Xóa dữ liệu phiên hiện tại để đối chiếu cặp file mới"
                        >
                            <RotateCcw size={15} /> Làm mới
                        </button>
                    )}
                    {canPrintBankReport && (
                        <button
                            onClick={handleSendToBankPrintReport}
                            disabled={!bankData}
                            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 text-white font-medium text-sm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-900 cursor-pointer"
                            title="Chuyển toàn bộ bảng Nhập - Xuất - Tồn sang biểu mẫu Phiếu ngân hàng (Khổ A4 Ngang) để in ấn"
                        >
                            <Printer size={16} /> In Phiếu ngân hàng
                            {linkedActions.printBankReport && <Check size={14} className="text-emerald-400" />}
                        </button>
                    )}
                    <button
                        onClick={handleExportExcel}
                        disabled={!bankData}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white font-medium text-sm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-indigo-700 cursor-pointer"
                    >
                        <Download size={16} /> Xuất Excel Ngân hàng
                    </button>
                </div>
            </div>

            {/* Ngăn lịch sử báo cáo đã lưu */}
            {showArchivePanel && (
                <div className="bg-white rounded-xl border border-indigo-200 p-4 space-y-3 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <div className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                                <History size={16} className="text-indigo-600" /> Báo cáo ngân hàng đã lưu ({savedReports.length})
                            </div>
                            <div className="text-xs text-slate-500">
                                Dữ liệu phiên hiện tại luôn được <b>tự động giữ lại</b> khi bạn chuyển sang trang lập phiếu / in ấn rồi quay lại. Bạn cũng có thể lưu nhiều kỳ báo cáo tại đây để mở lại về sau.
                            </div>
                        </div>
                        {bankData && (
                            <div className="flex items-center gap-2">
                                <input
                                    value={reportTitleInput}
                                    onChange={e => setReportTitleInput(e.target.value)}
                                    placeholder="Đặt tên kỳ lưu trữ (tùy chọn)..."
                                    className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg w-56 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                                />
                                <button
                                    onClick={handleSaveToArchive}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                                >
                                    Lưu kỳ hiện tại
                                </button>
                            </div>
                        )}
                    </div>

                    {savedReports.length === 0 ? (
                        <div className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-lg">
                            Chưa có kỳ báo cáo nào được lưu trữ cho kho này.
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {savedReports.map(rec => {
                                const isActive = rec.id === activeArchiveId
                                return (
                                    <div
                                        key={rec.id}
                                        className={`rounded-lg border p-3 flex flex-col justify-between gap-2 ${
                                            isActive ? 'border-indigo-400 bg-indigo-50/40' : 'border-slate-200 bg-slate-50/40'
                                        }`}
                                    >
                                        <div className="space-y-1">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="text-xs font-bold text-slate-800">{rec.title}</div>
                                                <button
                                                    onClick={() => handleDeleteArchivedReport(rec.id)}
                                                    className="text-slate-400 hover:text-red-500 cursor-pointer shrink-0"
                                                    title="Xóa bản lưu"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                            <div className="text-[11px] text-slate-500">
                                                Lưu lúc: {new Date(rec.savedAt).toLocaleString('vi-VN')}
                                            </div>
                                            <div className="text-[11px] text-slate-600">
                                                Tổng {rec.totalRows} dòng · <span className="text-emerald-700 font-semibold">+{rec.inboundCount} nhập</span> ·{' '}
                                                <span className="text-red-600 font-semibold">-{rec.outboundCount} xuất</span>
                                            </div>
                                            {rec.linkedActions && Object.values(rec.linkedActions).some(Boolean) && (
                                                <div className="flex flex-wrap gap-1 pt-0.5">
                                                    {rec.linkedActions.printBankReport && (
                                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">✓ Phiếu NH</span>
                                                    )}
                                                    {rec.linkedActions.bankInbound && (
                                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">✓ Nhập NH</span>
                                                    )}
                                                    {rec.linkedActions.bankOutbound && (
                                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">✓ Xuất NH</span>
                                                    )}
                                                    {rec.linkedActions.accountingInbound && (
                                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-orange-100 text-orange-700">✓ Nhập KT</span>
                                                    )}
                                                    {rec.linkedActions.accountingOutbound && (
                                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">✓ Xuất KT</span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        <button
                                            onClick={() => handleRestoreArchivedReport(rec)}
                                            className="w-full py-1.5 rounded-md bg-white hover:bg-indigo-600 hover:text-white border border-indigo-200 text-indigo-700 text-xs font-semibold transition cursor-pointer"
                                        >
                                            {isActive ? 'Đang mở bản này' : 'Mở lại báo cáo'}
                                        </button>
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* Hướng dẫn ngắn */}
            <div className="flex gap-2 text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-lg p-3">
                <Info size={15} className="shrink-0 mt-0.5" />
                <span>
                    Quy tắc suy diễn: lấy 2 file xuất từ trang <b>Tồn kho → tab &quot;Theo LOT&quot;</b>. Sản phẩm có số lượng mốc sau{' '}
                    <b className="text-emerald-700">nhiều hơn mốc trước (hoặc phát sinh mới)</b> được tính là <b>Nhập trong kỳ</b>;{' '}
                    <b className="text-red-700">ít hơn mốc trước (hoặc về 0)</b> được tính là <b>Xuất trong kỳ</b>.
                </span>
            </div>

            {/* 2 ô tải file */}
            <div className="flex flex-col md:flex-row gap-3">
                <SlotUploadCard
                    title="Mốc ĐẦU KỲ (Trước)"
                    accent="text-slate-600"
                    snapshot={beforeSnap}
                    loading={loadingSlot === 'before'}
                    onPick={file => handlePick('before', file)}
                    onClear={() => setBeforeSnap(null)}
                />
                <div className="hidden md:flex items-center text-slate-400">
                    <ArrowRight size={20} />
                </div>
                <SlotUploadCard
                    title="Mốc CUỐI KỲ (Sau)"
                    accent="text-indigo-600"
                    snapshot={afterSnap}
                    loading={loadingSlot === 'after'}
                    onPick={file => handlePick('after', file)}
                    onClear={() => setAfterSnap(null)}
                />
            </div>

            {uploadError && (
                <div className="flex gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" /> {uploadError}
                </div>
            )}
            {reconcileError && (
                <div className="flex gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" /> {reconcileError}
                </div>
            )}
            {systemMismatch && (
                <div className="flex gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                    File thuộc phân hệ &quot;{systemMismatch}&quot; nhưng bạn đang làm việc với kho {currentSystem?.code}. Kiểm tra lại để không đối chiếu nhầm kho.
                </div>
            )}

            {!bankData ? (
                <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-slate-500 text-sm">
                    <Upload size={26} className="mx-auto mb-3 text-slate-300" />
                    Chọn 2 file Excel <b>Tồn kho theo LOT</b> (mốc đầu kỳ và mốc cuối kỳ) để hệ thống tự động tính Nhập - Xuất - Tồn gửi ngân hàng.
                </div>
            ) : (
                <div className="space-y-4">
                    {/* Thống kê tổng quan */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-3">
                            <FileText size={20} className="text-slate-700" />
                            <div>
                                <div className="text-2xl font-bold text-slate-800">
                                    {bankData.rows.length.toLocaleString('vi-VN')}
                                </div>
                                <div className="text-xs text-slate-500">Tổng dòng hàng hóa</div>
                            </div>
                        </div>
                        <div className="bg-white rounded-xl border border-emerald-200 p-4 flex items-center gap-3">
                            <ArrowDownToLine size={20} className="text-emerald-600" />
                            <div>
                                <div className="text-2xl font-bold text-emerald-600">
                                    {bankData.inboundRows.length.toLocaleString('vi-VN')}
                                </div>
                                <div className="text-xs text-slate-500">Dòng Nhập suy ra (Tăng)</div>
                            </div>
                        </div>
                        <div className="bg-white rounded-xl border border-red-200 p-4 flex items-center gap-3">
                            <ArrowUpFromLine size={20} className="text-red-600" />
                            <div>
                                <div className="text-2xl font-bold text-red-600">
                                    {bankData.outboundRows.length.toLocaleString('vi-VN')}
                                </div>
                                <div className="text-xs text-slate-500">Dòng Xuất suy ra (Giảm)</div>
                            </div>
                        </div>
                        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-3">
                            <CheckCircle2 size={20} className="text-indigo-600" />
                            <div>
                                <div className="text-2xl font-bold text-indigo-600">
                                    {(bankData.rows.length - bankData.inboundRows.length - bankData.outboundRows.length).toLocaleString('vi-VN')}
                                </div>
                                <div className="text-xs text-slate-500">Dòng giữ nguyên tồn</div>
                            </div>
                        </div>
                    </div>

                    {/* Khối Link dữ liệu sang tạo phiếu */}
                    <div className="bg-gradient-to-r from-indigo-50/80 via-white to-emerald-50/80 rounded-xl border border-indigo-200 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <div className="text-sm font-bold text-slate-800">
                                    Link dữ liệu Nhập / Xuất sang lập phiếu
                                </div>
                                <div className="text-xs text-slate-500">
                                    Kỳ báo cáo: <b>{bankData.dateFromText || '—'}</b> → <b>{bankData.dateToText || '—'}</b> · Đang chọn{' '}
                                    <b className="text-emerald-700">{selectedInboundCount}</b> dòng nhập và{' '}
                                    <b className="text-red-700">{selectedOutboundCount}</b> dòng xuất (bạn có thể tick chọn/bỏ chọn ở tab Nhập/Xuất bên dưới).
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {/* Nhóm Nhập */}
                            <div className="bg-white rounded-lg border border-emerald-200 p-3 flex flex-wrap items-center justify-between gap-2">
                                <div className="text-xs font-semibold text-emerald-800 flex items-center gap-1.5">
                                    <ArrowDownToLine size={15} /> Dữ liệu NHẬP ({selectedInboundCount} dòng)
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    {canBankInbound && (
                                        <button
                                            onClick={() => handleLinkCreateOrder('bank_inbound')}
                                            disabled={selectedInboundCount === 0}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                        >
                                            <Landmark size={14} /> Tạo phiếu Nhập ngân hàng
                                            {linkedActions.bankInbound ? <Check size={13} /> : <ExternalLink size={12} />}
                                        </button>
                                    )}
                                    <button
                                        onClick={() => handleLinkCreateOrder('accounting_inbound')}
                                        disabled={selectedInboundCount === 0}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                    >
                                        <ArrowDownToLine size={14} /> Tạo phiếu Nhập kế toán
                                        {linkedActions.accountingInbound ? <Check size={13} /> : <ExternalLink size={12} />}
                                    </button>
                                </div>
                            </div>

                            {/* Nhóm Xuất */}
                            <div className="bg-white rounded-lg border border-red-200 p-3 flex flex-wrap items-center justify-between gap-2">
                                <div className="text-xs font-semibold text-red-800 flex items-center gap-1.5">
                                    <ArrowUpFromLine size={15} /> Dữ liệu XUẤT ({selectedOutboundCount} dòng)
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    {canBankOutbound && (
                                        <button
                                            onClick={() => handleLinkCreateOrder('bank_outbound')}
                                            disabled={selectedOutboundCount === 0}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                        >
                                            <Landmark size={14} /> Tạo phiếu Xuất ngân hàng
                                            {linkedActions.bankOutbound ? <Check size={13} /> : <ExternalLink size={12} />}
                                        </button>
                                    )}
                                    <button
                                        onClick={() => handleLinkCreateOrder('accounting_outbound')}
                                        disabled={selectedOutboundCount === 0}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                    >
                                        <ArrowUpFromLine size={14} /> Tạo phiếu Xuất kế toán
                                        {linkedActions.accountingOutbound ? <Check size={13} /> : <ExternalLink size={12} />}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Tổng hợp theo từng đơn vị tính */}
                    {bankData.byUnit.length > 0 && (
                        <div className="bg-white rounded-xl border border-slate-200 p-3">
                            <div className="text-xs font-semibold text-slate-500 uppercase mb-2">
                                Tổng hợp Nhập - Xuất - Tồn theo từng đơn vị tính
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {bankData.byUnit.map(item => (
                                    <div key={item.unit} className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs">
                                        <span className="font-semibold text-slate-800">{item.unit}</span>
                                        <span className="text-slate-400 mx-1.5">·</span>
                                        <span>Đầu: <b>{formatQty(item.openingQty)}</b></span>
                                        <span className="mx-1.5 text-emerald-700 font-semibold">
                                            +Nhập: {formatQty(item.inboundQty)}
                                        </span>
                                        <span className="mx-1.5 text-red-600 font-semibold">
                                            -Xuất: {formatQty(item.outboundQty)}
                                        </span>
                                        <span>→ Cuối: <b>{formatQty(item.closingQty)}</b></span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Tabs + Bộ lọc tìm kiếm có gợi ý */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200">
                        <div className="flex gap-1">
                            <button
                                onClick={() => setActiveTab('summary')}
                                className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px transition cursor-pointer ${
                                    activeTab === 'summary'
                                        ? 'border-indigo-600 text-indigo-700'
                                        : 'border-transparent text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                Tổng hợp NXT ({bankData.rows.length})
                            </button>
                            <button
                                onClick={() => setActiveTab('inbound')}
                                className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px transition cursor-pointer ${
                                    activeTab === 'inbound'
                                        ? 'border-emerald-600 text-emerald-700'
                                        : 'border-transparent text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                Nhập suy ra ({bankData.inboundRows.length})
                            </button>
                            <button
                                onClick={() => setActiveTab('outbound')}
                                className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px transition cursor-pointer ${
                                    activeTab === 'outbound'
                                        ? 'border-red-600 text-red-700'
                                        : 'border-transparent text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                Xuất suy ra ({bankData.outboundRows.length})
                            </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 pb-2">
                            {activeTab === 'summary' && (
                                <label className="text-xs text-slate-600 flex items-center gap-1.5 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={onlyChangedSummary}
                                        onChange={e => setOnlyChangedSummary(e.target.checked)}
                                        className="rounded"
                                    />
                                    Chỉ hiện dòng có Nhập / Xuất
                                </label>
                            )}

                            <div className="relative">
                                <Search size={15} className="absolute left-2.5 top-2.5 text-slate-400" />
                                <input
                                    value={searchTerm}
                                    onFocus={() => setShowSuggestions(true)}
                                    onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                                    onChange={e => {
                                        setSearchTerm(e.target.value)
                                        setShowSuggestions(true)
                                    }}
                                    placeholder="Tìm tên viết tắt, SKU, tên sản phẩm..."
                                    className="pl-8 pr-7 py-1.5 text-sm border border-slate-200 rounded-lg w-72 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                                />
                                {searchTerm && (
                                    <button
                                        onClick={() => setSearchTerm('')}
                                        className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                                    >
                                        <X size={14} />
                                    </button>
                                )}

                                {/* Gợi ý trực tiếp khi gõ (Autocomplete) */}
                                {showSuggestions && searchSuggestions.length > 0 && (
                                    <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg max-h-64 overflow-auto">
                                        {searchSuggestions.map(item => (
                                            <button
                                                key={item.key}
                                                type="button"
                                                onMouseDown={() => {
                                                    setSearchTerm(item.sku || item.productName)
                                                    setShowSuggestions(false)
                                                }}
                                                className="w-full text-left px-3 py-2 hover:bg-indigo-50 border-b border-slate-100 last:border-b-0 flex items-start justify-between gap-2 cursor-pointer"
                                            >
                                                <div className="min-w-0">
                                                    <div className="text-xs font-semibold text-slate-800 truncate">
                                                        {item.aliases.length > 0 && (
                                                            <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                                                                {item.aliases[0]}
                                                            </span>
                                                        )}
                                                        {item.productName}
                                                    </div>
                                                    <div className="text-[11px] text-slate-500">
                                                        SKU: {item.sku || '—'} · ĐVT: {item.unit || '—'}
                                                    </div>
                                                </div>
                                                <span
                                                    className={`shrink-0 text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                                        item.direction === 'inbound'
                                                            ? 'bg-emerald-50 text-emerald-700'
                                                            : item.direction === 'outbound'
                                                                ? 'bg-red-50 text-red-700'
                                                                : 'bg-slate-100 text-slate-500'
                                                    }`}
                                                >
                                                    {item.direction === 'inbound'
                                                        ? 'Nhập'
                                                        : item.direction === 'outbound'
                                                            ? 'Xuất'
                                                            : 'Giữ nguyên'}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Bảng dữ liệu */}
                    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                        <div className="max-h-[60vh] overflow-auto">
                            <table className="w-full text-sm">
                                <thead className="sticky top-0 bg-slate-50 text-slate-600 text-xs uppercase z-10">
                                    <tr>
                                        {(activeTab === 'inbound' || activeTab === 'outbound') && (
                                            <th className="px-2 py-2.5 text-center w-10">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSelectAll(activeTab)}
                                                    className="text-slate-500 hover:text-indigo-600 cursor-pointer"
                                                    title="Chọn / bỏ chọn tất cả"
                                                >
                                                    {(activeTab === 'inbound'
                                                        ? selectedInboundKeys.size === bankData.inboundRows.length &&
                                                          bankData.inboundRows.length > 0
                                                        : selectedOutboundKeys.size === bankData.outboundRows.length &&
                                                          bankData.outboundRows.length > 0) ? (
                                                        <CheckSquare size={16} className="text-indigo-600" />
                                                    ) : (
                                                        <Square size={16} />
                                                    )}
                                                </button>
                                            </th>
                                        )}
                                        <th className="px-2 py-2.5 text-left w-12">STT</th>
                                        <th className="px-2 py-2.5 text-left">Danh mục</th>
                                        <th className="px-2 py-2.5 text-left">Sản phẩm</th>
                                        <th className="px-2 py-2.5 text-center">ĐVT</th>
                                        <th className="px-2 py-2.5 text-right">Tồn đầu</th>
                                        {activeTab !== 'outbound' && (
                                            <th className="px-2 py-2.5 text-right text-emerald-700">Nhập (Tăng)</th>
                                        )}
                                        {activeTab !== 'inbound' && (
                                            <th className="px-2 py-2.5 text-right text-red-700">Xuất (Giảm)</th>
                                        )}
                                        <th className="px-2 py-2.5 text-right">Tồn cuối</th>
                                        <th className="px-2 py-2.5 text-right">Tồn cuối (Kg)</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {visibleRows.map((row, idx) => {
                                        const matchedProd = productByKey.get(row.key)
                                        const isChecked =
                                            activeTab === 'inbound'
                                                ? selectedInboundKeys.has(row.key)
                                                : activeTab === 'outbound'
                                                    ? selectedOutboundKeys.has(row.key)
                                                    : false

                                        return (
                                            <tr key={row.key} className="border-t border-slate-100 hover:bg-slate-50">
                                                {(activeTab === 'inbound' || activeTab === 'outbound') && (
                                                    <td className="px-2 py-1.5 text-center">
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleRowSelection(activeTab, row.key)}
                                                            className="text-slate-400 hover:text-indigo-600 cursor-pointer"
                                                        >
                                                            {isChecked ? (
                                                                <CheckSquare size={16} className="text-indigo-600" />
                                                            ) : (
                                                                <Square size={16} />
                                                            )}
                                                        </button>
                                                    </td>
                                                )}
                                                <td className="px-2 py-1.5 text-slate-400">{idx + 1}</td>
                                                <td className="px-2 py-1.5 text-slate-600 text-xs">{row.category || '—'}</td>
                                                <td className="px-2 py-1.5 text-slate-800">
                                                    <div className="font-medium">
                                                        {row.productName}
                                                        {row.sku && row.productName !== row.sku && (
                                                            <span className="text-xs text-slate-400"> ({row.sku})</span>
                                                        )}
                                                    </div>
                                                    {!matchedProd && (
                                                        <span className="text-[11px] text-amber-600">
                                                            Chưa khớp tự động mã SP kho này (có thể chọn lại khi lập phiếu)
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-2 py-1.5 text-center text-slate-500">{row.unit || '—'}</td>
                                                <td className="px-2 py-1.5 text-right text-slate-600">
                                                    {formatQty(row.openingQty)}
                                                </td>
                                                {activeTab !== 'outbound' && (
                                                    <td className="px-2 py-1.5 text-right font-bold text-emerald-600">
                                                        {row.inboundQty > 0 ? `+${formatQty(row.inboundQty)}` : '—'}
                                                    </td>
                                                )}
                                                {activeTab !== 'inbound' && (
                                                    <td className="px-2 py-1.5 text-right font-bold text-red-600">
                                                        {row.outboundQty > 0 ? `-${formatQty(row.outboundQty)}` : '—'}
                                                    </td>
                                                )}
                                                <td className="px-2 py-1.5 text-right font-semibold text-slate-800">
                                                    {formatQty(row.closingQty)}
                                                </td>
                                                <td className="px-2 py-1.5 text-right text-slate-500">
                                                    {row.closingKg ? formatQty(row.closingKg) : '—'}
                                                </td>
                                            </tr>
                                        )
                                    })}
                                    {visibleRows.length === 0 && (
                                        <tr>
                                            <td colSpan={10} className="px-4 py-10 text-center text-slate-500">
                                                Không có dòng dữ liệu nào phù hợp với bộ lọc hiện tại.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
