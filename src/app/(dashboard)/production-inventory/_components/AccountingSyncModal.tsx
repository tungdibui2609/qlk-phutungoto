'use client'

import React, { useEffect, useMemo, useState } from 'react'
import {
    X,
    FileCheck2,
    Calendar,
    ArrowUpRight,
    ArrowDownLeft,
    RefreshCw,
    CheckCircle2,
    Info,
    Factory,
    ChevronRight,
    ArrowLeft,
    Check
} from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import {
    productionLoanService,
    isPendingAccountingLoan,
    isPendingAccountingReturn,
    countPendingAccountingGroups
} from '@/services/production-inventory/productionLoanService'
import { useSystem } from '@/contexts/SystemContext'
import { useUser } from '@/contexts/UserContext'
import { useToast } from '@/components/ui/ToastProvider'
import { formatQuantityFull } from '@/lib/numberUtils'

interface AccountingSyncModalProps {
    isOpen: boolean
    onClose: () => void
    onSuccess: () => void
    defaultProductionId?: string
}

type DateFilterMode = 'today' | 'date' | 'all'

interface PendingOrderGroup {
    key: string
    kind: 'issue' | 'return'
    productionId: string | null
    productionCode: string | null
    productionName: string
    workers: string[]
    warehouses: string[]
    loans: any[]
    items: Array<{
        productId: string
        name: string
        sku: string
        unit: string
        warehouse: string
        issuedQty: number
        returnedQty: number
        netQty: number
        loanCount: number
        workers: string[]
    }>
    zeroNetCount: number
}

const toLocalDateKey = (isoStr?: string | null) => {
    if (!isoStr) return ''
    const d = new Date(isoStr)
    if (isNaN(d.getTime())) return ''
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
}

const formatVNDate = (dateKey: string) => {
    if (!dateKey) return ''
    const [y, m, d] = dateKey.split('-')
    if (!y || !m || !d) return dateKey
    return `${d}/${m}/${y}`
}

export const AccountingSyncModal: React.FC<AccountingSyncModalProps> = ({
    isOpen,
    onClose,
    onSuccess,
    defaultProductionId
}) => {
    const { systemType, hasModule } = useSystem()
    const { profile } = useUser()
    const { showToast } = useToast()

    const todayKey = toLocalDateKey(new Date().toISOString())
    const [step, setStep] = useState<'list' | 'confirm'>('list')
    const [dateMode, setDateMode] = useState<DateFilterMode>('today')
    const [selectedDate, setSelectedDate] = useState<string>(todayKey)
    const [selectedGroupKeys, setSelectedGroupKeys] = useState<Set<string>>(new Set())
    const [pendingLoans, setPendingLoans] = useState<any[]>([])
    const [orderTypes, setOrderTypes] = useState<any[]>([])
    const [selectedOrderTypeId, setSelectedOrderTypeId] = useState<string>('')
    const [notes, setNotes] = useState<string>('')
    const [isNotesEdited, setIsNotesEdited] = useState(false)
    const [loading, setLoading] = useState(false)
    const [submitting, setSubmitting] = useState(false)

    useEffect(() => {
        if (!isOpen || !systemType) return
        setStep(defaultProductionId ? 'confirm' : 'list')
        setDateMode('today')
        setSelectedDate(toLocalDateKey(new Date().toISOString()))
        setNotes('')
        setIsNotesEdited(false)
        loadData()
    }, [isOpen, systemType, defaultProductionId])

    const loadData = async () => {
        if (!systemType) return
        setLoading(true)
        try {
            const [loansData, typesRes] = await Promise.all([
                productionLoanService.getPendingAccountingLoans(supabase, systemType),
                (supabase.from('order_types') as any)
                    .select('id, code, name, scope, is_active')
                    .or(`system_code.eq.${systemType},system_code.is.null`)
                    .in('scope', ['outbound', 'both'])
                    .order('name', { ascending: true })
            ])
            setPendingLoans(loansData || [])
            const activeTypes = (typesRes?.data || []).filter((t: any) => t.is_active !== false)
            setOrderTypes(activeTypes)
            const defaultType = activeTypes.find((t: any) =>
                (t.name || '').toLowerCase().includes('cấp phát')
            )
            setSelectedOrderTypeId(defaultType?.id || '')
        } catch (err: any) {
            showToast(err?.message || 'Không thể tải danh sách chờ tạo phiếu Kế toán', 'error')
        } finally {
            setLoading(false)
        }
    }

    const activeDateKey = dateMode === 'today' ? todayKey : selectedDate

    const dateFilteredLoans = useMemo(() => {
        return pendingLoans.filter(loan => {
            if (dateMode === 'all') return true
            if (isPendingAccountingLoan(loan)) {
                return toLocalDateKey(loan.loan_date || loan.created_at) === activeDateKey
            }
            if (isPendingAccountingReturn(loan)) {
                return toLocalDateKey(loan.metadata?.last_return_date || loan.return_date || loan.loan_date) === activeDateKey
            }
            return false
        })
    }, [pendingLoans, dateMode, activeDateKey])

    // Gom thành danh sách từng phiếu theo Lệnh sản xuất (hoặc theo đợt cấp tự do)
    const orderGroups = useMemo<PendingOrderGroup[]>(() => {
        const map = new Map<string, {
            key: string
            kind: 'issue' | 'return'
            productionId: string | null
            productionCode: string | null
            productionName: string
            workers: Set<string>
            warehouses: Set<string>
            loans: any[]
            itemMap: Map<string, {
                productId: string
                name: string
                sku: string
                unit: string
                warehouse: string
                issuedQty: number
                returnedQty: number
                netQty: number
                loanCount: number
                workers: Set<string>
            }>
            zeroNetCount: number
        }>()

        const ensureGroup = (key: string, kind: 'issue' | 'return', loan: any) => {
            if (!map.has(key)) {
                const prod = Array.isArray(loan.productions) ? loan.productions[0] : loan.productions
                map.set(key, {
                    key,
                    kind,
                    productionId: loan.production_id || null,
                    productionCode: prod?.code || loan.metadata?.production_code || null,
                    productionName: prod?.name || (loan.production_id ? 'Lệnh sản xuất' : 'Cấp phát tự do'),
                    workers: new Set<string>(),
                    warehouses: new Set<string>(),
                    loans: [],
                    itemMap: new Map(),
                    zeroNetCount: 0
                })
            }
            return map.get(key)!
        }

        dateFilteredLoans.forEach(loan => {
            const product = Array.isArray(loan.products) ? loan.products[0] : loan.products
            const warehouse = loan.metadata?.warehouse_name || 'Kho mặc định'

            if (isPendingAccountingLoan(loan)) {
                const key = loan.production_id
                    ? `issue_prod_${loan.production_id}`
                    : loan.batch_id
                        ? `issue_batch_${loan.batch_id}`
                        : `issue_loan_${loan.id}`
                const grp = ensureGroup(key, 'issue', loan)
                grp.loans.push(loan)
                if (loan.worker_name) grp.workers.add(loan.worker_name)
                grp.warehouses.add(warehouse)

                const issued = Number(loan.quantity || 0)
                const returned = Number(loan.returned_quantity || 0)
                const net = Math.max(0, issued - returned)
                if (net <= 0.000001) {
                    grp.zeroNetCount += 1
                } else {
                    const iKey = `${warehouse}__${loan.product_id}__${(loan.unit || '').toLowerCase().trim()}__${loan.tag || ''}`
                    if (!grp.itemMap.has(iKey)) {
                        grp.itemMap.set(iKey, {
                            productId: loan.product_id,
                            name: product?.name || 'Vật tư',
                            sku: product?.sku || '',
                            unit: loan.unit || '',
                            warehouse,
                            issuedQty: 0,
                            returnedQty: 0,
                            netQty: 0,
                            loanCount: 0,
                            workers: new Set<string>()
                        })
                    }
                    const it = grp.itemMap.get(iKey)!
                    it.issuedQty += issued
                    it.returnedQty += returned
                    it.netQty += net
                    it.loanCount += 1
                    if (loan.worker_name) it.workers.add(loan.worker_name)
                }
            }

            if (isPendingAccountingReturn(loan)) {
                const retQty = Number(loan.metadata?.pending_return_qty || 0)
                if (retQty <= 0.000001) return
                const key = loan.production_id
                    ? `return_prod_${loan.production_id}`
                    : loan.batch_id
                        ? `return_batch_${loan.batch_id}`
                        : `return_loan_${loan.id}`
                const grp = ensureGroup(key, 'return', loan)
                grp.loans.push(loan)
                if (loan.worker_name) grp.workers.add(loan.worker_name)
                grp.warehouses.add(warehouse)

                const iKey = `${warehouse}__${loan.product_id}__${(loan.unit || '').toLowerCase().trim()}__${loan.tag || ''}`
                if (!grp.itemMap.has(iKey)) {
                    grp.itemMap.set(iKey, {
                        productId: loan.product_id,
                        name: product?.name || 'Vật tư',
                        sku: product?.sku || '',
                        unit: loan.unit || '',
                        warehouse,
                        issuedQty: 0,
                        returnedQty: 0,
                        netQty: 0,
                        loanCount: 0,
                        workers: new Set<string>()
                    })
                }
                const it = grp.itemMap.get(iKey)!
                it.returnedQty += retQty
                it.netQty += retQty
                it.loanCount += 1
                if (loan.worker_name) it.workers.add(loan.worker_name)
            }
        })

        return Array.from(map.values()).map(g => ({
            key: g.key,
            kind: g.kind,
            productionId: g.productionId,
            productionCode: g.productionCode,
            productionName: g.productionName,
            workers: Array.from(g.workers),
            warehouses: Array.from(g.warehouses),
            loans: g.loans,
            items: Array.from(g.itemMap.values()).map(it => ({
                ...it,
                workers: Array.from(it.workers)
            })),
            zeroNetCount: g.zeroNetCount
        }))
    }, [dateFilteredLoans])

    // Đồng bộ selectedGroupKeys mỗi khi orderGroups hoặc defaultProductionId thay đổi
    useEffect(() => {
        if (!isOpen) return
        if (defaultProductionId) {
            const matchingKeys = orderGroups
                .filter(g => g.productionId === defaultProductionId)
                .map(g => g.key)
            setSelectedGroupKeys(new Set(matchingKeys))
        } else {
            setSelectedGroupKeys(new Set(orderGroups.map(g => g.key)))
        }
    }, [isOpen, orderGroups, defaultProductionId])

    const selectedGroups = useMemo(
        () => orderGroups.filter(g => selectedGroupKeys.has(g.key)),
        [orderGroups, selectedGroupKeys]
    )

    const selectedLoans = useMemo(
        () => selectedGroups.flatMap(g => g.loans),
        [selectedGroups]
    )

    const autoNotes = useMemo(() => {
        const prodNames = Array.from(
            new Set(
                selectedGroups
                    .filter(g => g.productionId && g.productionName)
                    .map(g => g.productionName.trim())
            )
        )
        if (prodNames.length === 1) {
            return `Cấp phát ${prodNames[0]}`
        }
        if (prodNames.length > 1) {
            return `Cấp phát ${prodNames.join(', ')}`
        }
        return `Cấp phát sản xuất ngày ${formatVNDate(activeDateKey || todayKey)}`
    }, [selectedGroups, activeDateKey, todayKey])

    useEffect(() => {
        if (!isOpen || isNotesEdited) return
        if (selectedGroups.length > 0) {
            setNotes(autoNotes)
        } else {
            setNotes('')
        }
    }, [isOpen, isNotesEdited, autoNotes, selectedGroups.length])

    const toggleGroupKey = (key: string) => {
        setSelectedGroupKeys(prev => {
            const next = new Set(prev)
            if (next.has(key)) next.delete(key)
            else next.add(key)
            return next
        })
    }

    const openSingleGroupConfirm = (groupKey: string) => {
        setSelectedGroupKeys(new Set([groupKey]))
        setIsNotesEdited(false)
        setStep('confirm')
    }

    const handleSync = async () => {
        if (!systemType || selectedLoans.length === 0) return
        setSubmitting(true)
        try {
            const targetDateLabel =
                dateMode === 'all'
                    ? 'Tất cả lượt chưa chốt'
                    : `Ngày ${formatVNDate(activeDateKey)}`

            const res = await productionLoanService.syncPendingLoansToAccounting({
                supabase,
                loans: selectedLoans,
                systemCode: systemType,
                companyId: profile?.company_id || null,
                targetDateLabel,
                orderTypeId: selectedOrderTypeId || null,
                notes,
                autoUnbundle: hasModule('auto_unbundle_order'),
                autoBundle: hasModule('auto_bundle_order')
            })

            const parts: string[] = []
            if (res.outboundOrderCodes.length > 0) {
                parts.push(`PXK: ${res.outboundOrderCodes.join(', ')}`)
            }
            if (res.inboundOrderCodes.length > 0) {
                parts.push(`PNK hoàn trả: ${res.inboundOrderCodes.join(', ')}`)
            }

            showToast(
                parts.length > 0
                    ? `Đã tạo phiếu Kế toán thành công (${parts.join(' • ')})`
                    : `Đã chốt ${res.syncedCount} lượt hoàn trả đủ (không phát sinh xuất kho)`,
                'success'
            )
            onSuccess()
            onClose()
        } catch (err: any) {
            showToast(err?.message || 'Lỗi khi tạo phiếu Kế toán', 'error')
        } finally {
            setSubmitting(false)
        }
    }

    if (!isOpen) return null

    const hasIssueGroupSelected = selectedGroups.some(g => g.kind === 'issue' && g.items.length > 0)

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white dark:bg-zinc-900 rounded-3xl max-w-3xl w-full max-h-[90vh] shadow-2xl border border-stone-200 dark:border-zinc-800 flex flex-col overflow-hidden">
                {/* Header */}
                <div className="px-6 py-4 border-b border-stone-100 dark:border-zinc-800 flex items-center justify-between bg-indigo-50/50 dark:bg-indigo-950/20 shrink-0">
                    <div className="flex items-center gap-3">
                        {step === 'confirm' && (
                            <button
                                type="button"
                                onClick={() => setStep('list')}
                                className="p-2 rounded-xl bg-white dark:bg-zinc-800 hover:bg-stone-100 dark:hover:bg-zinc-700 border border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-stone-300 transition-colors"
                                title="Quay lại danh sách phiếu theo lệnh"
                            >
                                <ArrowLeft size={16} />
                            </button>
                        )}
                        <div className="p-2.5 rounded-2xl bg-indigo-600 text-white shadow-md shadow-indigo-500/20">
                            <FileCheck2 size={20} />
                        </div>
                        <div>
                            <h3 className="font-black text-stone-900 dark:text-white text-base">
                                {step === 'list'
                                    ? 'Danh sách phiếu Kế toán theo Lệnh'
                                    : `Xác nhận tạo ${selectedGroups.length} phiếu Kế toán`}
                            </h3>
                            <p className="text-xs text-stone-500 dark:text-stone-400">
                                {step === 'list'
                                    ? 'Chọn lệnh sản xuất cần chốt phiếu rồi bấm Tiếp tục (không cộng dồn các lần đã chốt)'
                                    : 'Kiểm tra chi tiết từng phiếu theo lệnh trước khi tạo'}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 hover:bg-stone-200/70 dark:hover:bg-zinc-800 rounded-full transition-colors"
                    >
                        <X size={18} className="text-stone-500" />
                    </button>
                </div>

                {/* Filter Bar (chỉ hiện ở bước danh sách) */}
                {step === 'list' && (
                    <div className="px-6 py-3 border-b border-stone-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 bg-stone-50/60 dark:bg-zinc-800/30 shrink-0">
                        <div className="flex items-center gap-1.5 bg-white dark:bg-zinc-900 p-1 rounded-xl border border-stone-200 dark:border-zinc-700">
                            <button
                                type="button"
                                onClick={() => setDateMode('today')}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                    dateMode === 'today'
                                        ? 'bg-indigo-600 text-white shadow-sm'
                                        : 'text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800'
                                }`}
                            >
                                Hôm nay ({formatVNDate(todayKey)})
                            </button>
                            <button
                                type="button"
                                onClick={() => setDateMode('date')}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${
                                    dateMode === 'date'
                                        ? 'bg-indigo-600 text-white shadow-sm'
                                        : 'text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800'
                                }`}
                            >
                                <Calendar size={13} />
                                Chọn ngày
                            </button>
                            <button
                                type="button"
                                onClick={() => setDateMode('all')}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                    dateMode === 'all'
                                        ? 'bg-indigo-600 text-white shadow-sm'
                                        : 'text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800'
                                }`}
                            >
                                Tất cả chờ chốt ({countPendingAccountingGroups(pendingLoans)})
                            </button>
                        </div>

                        {dateMode === 'date' && (
                            <input
                                type="date"
                                value={selectedDate}
                                onChange={e => setSelectedDate(e.target.value)}
                                className="px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500/20"
                            />
                        )}
                    </div>
                )}

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-6 space-y-4">
                    {loading ? (
                        <div className="py-12 flex justify-center">
                            <RefreshCw className="animate-spin text-indigo-500" size={24} />
                        </div>
                    ) : orderGroups.length === 0 ? (
                        <div className="py-12 text-center space-y-2">
                            <CheckCircle2 className="mx-auto text-emerald-500" size={36} />
                            <p className="font-bold text-stone-700 dark:text-stone-200 text-sm">
                                Không có phiếu nào chờ tạo Kế toán
                            </p>
                            <p className="text-xs text-stone-400">
                                {dateMode === 'all'
                                    ? 'Tất cả các lệnh cấp phát đã được lập phiếu Kế toán.'
                                    : 'Hãy thử chuyển sang "Tất cả chờ chốt" hoặc chọn ngày khác.'}
                            </p>
                        </div>
                    ) : step === 'list' ? (
                        /* BƯỚC 1: DANH SÁCH PHIẾU THEO LỆNH */
                        <div className="space-y-3">
                            <div className="flex items-center justify-between px-1">
                                <span className="text-[11px] font-black uppercase tracking-wider text-stone-500">
                                    {orderGroups.length} phiếu chờ lập theo Lệnh sản xuất
                                </span>
                                {orderGroups.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (selectedGroupKeys.size === orderGroups.length) {
                                                setSelectedGroupKeys(new Set())
                                            } else {
                                                setSelectedGroupKeys(new Set(orderGroups.map(g => g.key)))
                                            }
                                        }}
                                        className="text-xs font-bold text-indigo-600 hover:underline cursor-pointer"
                                    >
                                        {selectedGroupKeys.size === orderGroups.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                                    </button>
                                )}
                            </div>

                            {orderGroups.map(grp => {
                                const isChecked = selectedGroupKeys.has(grp.key)
                                const isReturn = grp.kind === 'return'
                                return (
                                    <div
                                        key={grp.key}
                                        className={`rounded-2xl border-2 transition-all p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                            isChecked
                                                ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/20 shadow-sm'
                                                : 'border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-300'
                                        }`}
                                    >
                                        <div
                                            onClick={() => toggleGroupKey(grp.key)}
                                            className="flex items-start gap-3 flex-1 min-w-0 cursor-pointer"
                                        >
                                            <div
                                                className={`w-5 h-5 rounded-md mt-0.5 flex items-center justify-center border-2 flex-shrink-0 transition-colors ${
                                                    isChecked
                                                        ? 'bg-indigo-600 border-indigo-600 text-white'
                                                        : 'border-stone-300 dark:border-zinc-600 bg-white dark:bg-zinc-800'
                                                }`}
                                            >
                                                {isChecked && <Check size={13} strokeWidth={3} />}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span
                                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black uppercase ${
                                                            isReturn
                                                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                                                : 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300'
                                                        }`}
                                                    >
                                                        {isReturn ? <ArrowDownLeft size={11} /> : <ArrowUpRight size={11} />}
                                                        {isReturn ? 'PNK Hoàn trả' : 'PXK Cấp phát'}
                                                    </span>
                                                    {grp.productionCode && (
                                                        <span className="px-2 py-0.5 rounded-lg bg-blue-600 text-white font-mono text-[10px] font-black">
                                                            {grp.productionCode}
                                                        </span>
                                                    )}
                                                    <span className="font-black text-sm text-stone-900 dark:text-white truncate">
                                                        {grp.productionName}
                                                    </span>
                                                </div>
                                                <div className="text-xs text-stone-500 dark:text-stone-400 mt-1 flex items-center gap-2 flex-wrap">
                                                    {grp.workers.length > 0 && (
                                                        <span className="font-semibold text-stone-700 dark:text-stone-300">
                                                            👤 {grp.workers.join(', ')}
                                                        </span>
                                                    )}
                                                    <span>•</span>
                                                    <span>{grp.items.length} mặt hàng ({grp.loans.length} lượt)</span>
                                                    {grp.warehouses.length > 0 && (
                                                        <>
                                                            <span>•</span>
                                                            <span>{grp.warehouses.join(', ')}</span>
                                                        </>
                                                    )}
                                                </div>
                                                {grp.items.length > 0 && (
                                                    <div className="mt-2 flex flex-wrap gap-1.5">
                                                        {grp.items.slice(0, 4).map((it, i) => (
                                                            <span
                                                                key={i}
                                                                className="px-2 py-0.5 rounded-md bg-white dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-[11px] font-medium text-stone-700 dark:text-stone-300"
                                                            >
                                                                {it.name}: <strong className={isReturn ? 'text-emerald-600' : 'text-orange-600'}>{formatQuantityFull(it.netQty)} {it.unit}</strong>
                                                            </span>
                                                        ))}
                                                        {grp.items.length > 4 && (
                                                            <span className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-zinc-800 text-[11px] font-bold text-stone-500">
                                                                +{grp.items.length - 4} nữa
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => openSingleGroupConfirm(grp.key)}
                                            className="inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-xl bg-white dark:bg-zinc-800 hover:bg-indigo-600 hover:text-white text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 font-bold text-xs transition-all flex-shrink-0 cursor-pointer"
                                        >
                                            <span>Chốt riêng</span>
                                            <ChevronRight size={14} />
                                        </button>
                                    </div>
                                )
                            })}
                        </div>
                    ) : (
                        /* BƯỚC 2: CHI TIẾT TỪNG PHIẾU THEO LỆNH & XÁC NHẬN TẠO */
                        <div className="space-y-5">
                            {selectedGroups.map((grp, gIdx) => {
                                const isReturn = grp.kind === 'return'
                                return (
                                    <div
                                        key={grp.key}
                                        className={`rounded-2xl border overflow-hidden ${
                                            isReturn
                                                ? 'border-emerald-200 dark:border-emerald-900/50'
                                                : 'border-stone-200 dark:border-zinc-800'
                                        }`}
                                    >
                                        <div
                                            className={`px-4 py-2.5 flex items-center justify-between gap-2 flex-wrap border-b ${
                                                isReturn
                                                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200/70 dark:border-emerald-900/40'
                                                    : 'bg-stone-50 dark:bg-zinc-800/70 border-stone-200/70 dark:border-zinc-800'
                                            }`}
                                        >
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-black">
                                                    Phiếu #{gIdx + 1}
                                                </span>
                                                <Factory size={14} className="text-blue-600" />
                                                {grp.productionCode && (
                                                    <span className="font-mono text-xs font-black text-blue-700 dark:text-blue-400">
                                                        [{grp.productionCode}]
                                                    </span>
                                                )}
                                                <span className="font-black text-xs text-stone-900 dark:text-white">
                                                    {grp.productionName}
                                                </span>
                                            </div>
                                            <span className="text-[11px] font-bold text-stone-500">
                                                {grp.workers.length > 0 ? `👤 ${grp.workers.join(', ')} • ` : ''}
                                                {grp.items.length} mặt hàng
                                            </span>
                                        </div>

                                        {grp.items.length > 0 && (
                                            <table className="w-full text-left text-xs">
                                                <thead className="bg-white dark:bg-zinc-900 text-stone-400 font-bold border-b border-stone-100 dark:border-zinc-800">
                                                    <tr>
                                                        <th className="px-4 py-2">Vật tư</th>
                                                        {!isReturn && <th className="px-3 py-2 text-right">Đã cấp</th>}
                                                        {!isReturn && <th className="px-3 py-2 text-right">Trả dư</th>}
                                                        <th className={`px-4 py-2 text-right ${isReturn ? 'text-emerald-600' : 'text-orange-600'}`}>
                                                            {isReturn ? 'Nhập lại PNK' : 'Thực xuất PXK'}
                                                        </th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                                                    {grp.items.map((it, idx) => (
                                                        <tr key={idx}>
                                                            <td className="px-4 py-2.5">
                                                                <div className="font-bold text-stone-900 dark:text-white">{it.name}</div>
                                                                <div className="text-[11px] text-stone-400">
                                                                    {it.sku ? `${it.sku} • ` : ''}{it.warehouse}
                                                                </div>
                                                            </td>
                                                            {!isReturn && (
                                                                <td className="px-3 py-2.5 text-right font-medium text-stone-600 dark:text-stone-300 whitespace-nowrap">
                                                                    {formatQuantityFull(it.issuedQty)} {it.unit}
                                                                </td>
                                                            )}
                                                            {!isReturn && (
                                                                <td className="px-3 py-2.5 text-right font-medium text-emerald-600 whitespace-nowrap">
                                                                    {it.returnedQty > 0 ? `-${formatQuantityFull(it.returnedQty)} ${it.unit}` : '—'}
                                                                </td>
                                                            )}
                                                            <td className={`px-4 py-2.5 text-right font-black whitespace-nowrap ${isReturn ? 'text-emerald-600' : 'text-orange-600 dark:text-orange-400'}`}>
                                                                {isReturn ? '+' : ''}{formatQuantityFull(it.netQty)} {it.unit}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        )}

                                        {grp.zeroNetCount > 0 && (
                                            <div className="px-4 py-2 bg-stone-50 dark:bg-zinc-800/40 text-[11px] text-stone-500 flex items-center gap-1.5">
                                                <Info size={13} />
                                                Có {grp.zeroNetCount} lượt đã hoàn trả đủ 100% (tự chốt sạch, không phát sinh xuất).
                                            </div>
                                        )}
                                    </div>
                                )
                            })}

                            {/* Options */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                                {hasIssueGroupSelected && orderTypes.length > 0 && (
                                    <div className="space-y-1.5">
                                        <label className="text-xs font-bold text-stone-600 dark:text-stone-300">
                                            Loại phiếu xuất Kế toán
                                        </label>
                                        <select
                                            value={selectedOrderTypeId}
                                            onChange={e => setSelectedOrderTypeId(e.target.value)}
                                            className="w-full px-3.5 py-2.5 rounded-xl bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500/20"
                                        >
                                            <option value="">-- Mặc định (Xuất nội bộ) --</option>
                                            {orderTypes.map(t => (
                                                <option key={t.id} value={t.id}>
                                                    {t.name} ({t.code})
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                )}
                                <div className={hasIssueGroupSelected && orderTypes.length > 0 ? 'space-y-1.5' : 'md:col-span-2 space-y-1.5'}>
                                    <label className="text-xs font-bold text-stone-600 dark:text-stone-300">
                                        Ghi chú phiếu Kế toán
                                        {selectedGroups.length > 1 && (
                                            <span className="font-normal text-stone-400 ml-1">(tự đặt riêng theo từng lệnh)</span>
                                        )}
                                    </label>
                                    <input
                                        type="text"
                                        value={notes}
                                        onChange={e => {
                                            setIsNotesEdited(true)
                                            setNotes(e.target.value)
                                        }}
                                        placeholder={autoNotes}
                                        className="w-full px-3.5 py-2.5 rounded-xl bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs font-medium outline-none focus:ring-2 focus:ring-indigo-500/20"
                                    />
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-6 py-4 border-t border-stone-100 dark:border-zinc-800 flex items-center justify-between gap-3 bg-stone-50/50 dark:bg-zinc-800/40 shrink-0">
                    <span className="text-xs text-stone-500">
                        {step === 'list' ? (
                            <>Đã chọn <strong>{selectedGroups.length}</strong> / {orderGroups.length} phiếu ({selectedLoans.length} dòng vật tư)</>
                        ) : (
                            <>Sẽ tạo <strong>{selectedGroups.length}</strong> phiếu Kế toán ({selectedLoans.length} dòng vật tư)</>
                        )}
                    </span>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={step === 'confirm' ? () => setStep('list') : onClose}
                            className="px-4 py-2 rounded-xl text-xs font-bold text-stone-500 hover:bg-stone-200/70 dark:hover:bg-zinc-700 transition-colors"
                        >
                            {step === 'confirm' ? 'Quay lại' : 'Hủy'}
                        </button>
                        {step === 'list' ? (
                            <button
                                type="button"
                                disabled={loading || selectedGroups.length === 0}
                                onClick={() => {
                                    setIsNotesEdited(false)
                                    setStep('confirm')
                                }}
                                className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-lg shadow-indigo-500/20 disabled:opacity-50 transition-all active:scale-95"
                            >
                                <span>Tiếp tục ({selectedGroups.length} phiếu)</span>
                                <ChevronRight size={15} />
                            </button>
                        ) : (
                            <button
                                type="button"
                                disabled={submitting || loading || selectedLoans.length === 0}
                                onClick={handleSync}
                                className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-lg shadow-indigo-500/20 disabled:opacity-50 transition-all active:scale-95"
                            >
                                {submitting ? <RefreshCw size={15} className="animate-spin" /> : <FileCheck2 size={15} />}
                                {submitting ? 'Đang tạo phiếu...' : `Xác nhận tạo ${selectedGroups.length} phiếu`}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    )
}
