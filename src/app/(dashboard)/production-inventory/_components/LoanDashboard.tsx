'use client'

import React, { useState, useEffect, useRef } from 'react'
import { Plus, Search, Hammer, AlertCircle, RefreshCw, CheckCircle2, Factory, Edit2, Trash2, ChevronDown, ChevronUp, Package, MoreVertical, Info, X, Eye, FileCheck2 } from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { productionLoanService, ProductionStockSource, isPendingAccountingLoan, isPendingAccountingReturn, countPendingAccountingGroups } from '@/services/production-inventory/productionLoanService'
import { useSystem } from '@/contexts/SystemContext'
import { useUser } from '@/contexts/UserContext'
import { useToast } from '@/components/ui/ToastProvider'
import { LoanIssueModal } from './LoanIssueModal'
import { LoanReturnModal } from './LoanReturnModal'
import { LoanEditModal } from './LoanEditModal'
import { AccountingSyncModal } from './AccountingSyncModal'
import { QuickProductionModal } from './QuickProductionModal'
import { format } from 'date-fns'

interface LoanDashboardProps {
    isInboundOpen: boolean
    setIsInboundOpen: (open: boolean) => void
    stockSource: ProductionStockSource
}

interface BatchGroup {
    batchId: string | null
    loans: any[]
    workerName: string
    loanDate: string
    production: any | null
    notes: string | null
}

export const LoanDashboard: React.FC<LoanDashboardProps> = ({ isInboundOpen, setIsInboundOpen, stockSource }) => {
    const { systemType } = useSystem()
    const { showToast } = useToast()
    const { hasPermission, profile } = useUser()
    const canManage = hasPermission('production_issue.manage')
    const [loans, setLoans] = useState<any[]>([])
    const [inProgressProductions, setInProgressProductions] = useState<any[]>([])
    const [loading, setLoading] = useState(true)
    const [isIssueModalOpen, setIsIssueModalOpen] = useState(false)
    const [appendingBatch, setAppendingBatch] = useState<BatchGroup | null>(null) // For appending to existing batch
    const [editingBatch, setEditingBatch] = useState<BatchGroup | null>(null) // For batch info edit
    const [viewingBatch, setViewingBatch] = useState<BatchGroup | null>(null) // For viewing full details
    const [viewingLoans, setViewingLoans] = useState<any[]>([])
    const [loadingViewingLoans, setLoadingViewingLoans] = useState(false)
    const [syncDefaultProdId, setSyncDefaultProdId] = useState<string | undefined>(undefined)
    const [selectedBatch, setSelectedBatch] = useState<any[] | null>(null) // For return modal (array of loans)
    const [editingLoan, setEditingLoan] = useState<any>(null) // For edit modal
    const [searchTerm, setSearchTerm] = useState('')
    const [selectedProductionId, setSelectedProductionId] = useState<string>('all')
    const [expandedBatches, setExpandedBatches] = useState<Set<string>>(new Set())
    const [openMenuId, setOpenMenuId] = useState<string | null>(null)
    const [isAccountingSyncOpen, setIsAccountingSyncOpen] = useState(false)
    const [isQuickProdOpen, setIsQuickProdOpen] = useState(false)
    const [pendingAccountingCount, setPendingAccountingCount] = useState(0)
    const menuRef = useRef<HTMLDivElement>(null)

    const [error, setError] = useState<any>(null)

    useEffect(() => {
        if (systemType) fetchLoans()
    }, [systemType, stockSource, profile?.company_id])

    useEffect(() => {
        if (!viewingBatch) {
            setViewingLoans([])
            return
        }
        if (viewingBatch.production?.id && systemType) {
            setLoadingViewingLoans(true)
            productionLoanService
                .getLoansByProduction(supabase, systemType, viewingBatch.production.id)
                .then(data => setViewingLoans(data && data.length > 0 ? data : viewingBatch.loans))
                .catch(() => setViewingLoans(viewingBatch.loans))
                .finally(() => setLoadingViewingLoans(false))
        } else {
            setViewingLoans(viewingBatch.loans)
        }
    }, [viewingBatch, systemType])

    // Close menu when clicking outside
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
                setOpenMenuId(null)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    const fetchLoans = async () => {
        setLoading(true)
        setError(null)
        try {
            const [data, pendingList, prodList] = await Promise.all([
                productionLoanService.getActiveLoans(supabase, systemType!),
                stockSource === 'accounting'
                    ? productionLoanService.getPendingAccountingLoans(supabase, systemType!)
                    : Promise.resolve([]),
                profile?.company_id
                    ? productionLoanService.getInProgressProductions(supabase, profile.company_id)
                    : Promise.resolve([])
            ])
            setLoans(data || [])
            setPendingAccountingCount(countPendingAccountingGroups(pendingList || []))
            setInProgressProductions(prodList || [])
        } catch (error: any) {
            console.error('Fetch Loans Error:', JSON.stringify(error, null, 2))
            setError(error)
        } finally {
            setLoading(false)
        }
    }

    const handleDeleteBatch = async (batch: BatchGroup) => {
        if (!window.confirm(`Bạn có chắc muốn XÓA TOÀN BỘ lệnh cấp phát này?\n- Người nhận: ${batch.workerName}\n- Số lượng: ${batch.loans.length} sản phẩm\n\nHệ thống sẽ tự động HOÀN LẠI tồn kho cho toàn bộ sản phẩm.`)) {
            return
        }

        setLoading(true)
        try {
            for (const loan of batch.loans) {
                await productionLoanService.deleteLoan(supabase, loan)
            }
            showToast('Đã xóa toàn bộ lệnh và hoàn lại tồn kho', 'success')
            fetchLoans()
        } catch (error: any) {
            showToast(error.message, 'error')
        } finally {
            setLoading(false)
        }
    }

    const handleDelete = async (loan: any) => {
        if (!window.confirm(`Bạn có chắc muốn XÓA cấp phát này?\n- Vật tư: ${loan.products?.name}\n- Người nhận: ${loan.worker_name}\n\nLưu ý: Hệ thống sẽ tự động HOÀN LẠI số lượng tồn kho tương ứng.`)) {
            return
        }

        try {
            await productionLoanService.deleteLoan(supabase, loan)
            showToast('Đã xóa và hoàn lại tồn kho', 'success')
            fetchLoans()
        } catch (error: any) {
            showToast(error.message, 'error')
        }
    }

    // Group loans by batch_id
    const groupByBatch = (loanList: any[]): BatchGroup[] => {
        const groups: Record<string, BatchGroup> = {}
        const standalone: BatchGroup[] = []

        loanList.forEach(loan => {
            if (loan.batch_id) {
                if (!groups[loan.batch_id]) {
                    groups[loan.batch_id] = {
                        batchId: loan.batch_id,
                        loans: [],
                        workerName: loan.worker_name || 'Không tên',
                        loanDate: loan.loan_date || loan.created_at,
                        production: (Array.isArray(loan.productions) ? loan.productions[0] : loan.productions) || null,
                        notes: loan.notes
                    }
                }
                groups[loan.batch_id].loans.push(loan)
            } else {
                // Loans without batch_id → standalone card
                standalone.push({
                    batchId: loan.id, // use loan id as key
                    loans: [loan],
                    workerName: loan.worker_name || 'Không tên',
                    loanDate: loan.loan_date || loan.created_at,
                    production: (Array.isArray(loan.productions) ? loan.productions[0] : loan.productions) || null,
                    notes: loan.notes
                })
            }
        })

        return [...Object.values(groups), ...standalone].sort(
            (a, b) => new Date(b.loanDate || 0).getTime() - new Date(a.loanDate || 0).getTime()
        )
    }

    // Gộp danh sách Lệnh sản xuất đang chạy + các lệnh đã có trong Sổ Cấp Phát
    const uniqueProductions = (() => {
        const map = new Map<string, { id: string; code: string; name: string; leader_name?: string | null }>()
        inProgressProductions.forEach((p: any) => {
            if (p?.id && !map.has(p.id)) {
                map.set(p.id, { id: p.id, code: p.code, name: p.name, leader_name: p.leader_name || null })
            }
        })
        loans.forEach(l => {
            const p = Array.isArray(l.productions) ? l.productions[0] : l.productions
            if (p?.id && !map.has(p.id)) {
                map.set(p.id, { id: p.id, code: p.code, name: p.name, leader_name: p.leader_name || null })
            }
        })
        return Array.from(map.values())
    })()

    const filteredLoans = loans.filter(loan => {
        const wn = (loan.worker_name || '').toLowerCase()
        const pn = (loan.products?.name || '').toLowerCase()
        const ps = (loan.products?.sku || '').toLowerCase()
        const st = searchTerm.toLowerCase()
        const matchesSearch = wn.includes(st) || pn.includes(st) || ps.includes(st)
        
        const matchesProduction = selectedProductionId === 'all' || loan.production_id === selectedProductionId

        return matchesSearch && matchesProduction
    })

    const batches = groupByBatch(filteredLoans)
    const selectedProduction = selectedProductionId !== 'all'
        ? uniqueProductions.find((p: any) => p.id === selectedProductionId) || null
        : null

    const toggleBatch = (batchId: string) => {
        setExpandedBatches(prev => {
            const next = new Set(prev)
            if (next.has(batchId)) next.delete(batchId)
            else next.add(batchId)
            return next
        })
    }

    const formatQty = (n: number) => Number(n).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')

    if (error) {
        return (
            <div className="p-6 bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800 rounded-xl text-center animate-in fade-in zoom-in-95 duration-200">
                <AlertCircle className="mx-auto text-red-500 mb-2" size={32} />
                <h3 className="text-lg font-bold text-red-700 dark:text-red-400">Đã xảy ra lỗi khi tải dữ liệu</h3>
                <p className="text-sm text-red-600 dark:text-red-300 mb-4 max-w-md mx-auto">
                    {error.message || 'Lỗi không xác định.'}
                </p>
                <button
                    onClick={fetchLoans}
                    className="px-4 py-2 bg-red-600 text-white rounded-lg font-bold hover:bg-red-700 transition-colors flex items-center justify-center gap-2 mx-auto"
                >
                    <RefreshCw size={16} /> Thử lại
                </button>
            </div>
        )
    }

    return (
        <div className="space-y-6">
            <div className="flex flex-col md:flex-row gap-4 justify-between items-center bg-white dark:bg-zinc-800 p-4 rounded-xl shadow-sm border border-stone-200 dark:border-zinc-700">
                <div className="relative flex-1 w-full md:w-auto">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={20} />
                    <input
                        type="text"
                        placeholder="Tìm theo tên người nhận, tên vật tư..."
                        className="w-full pl-10 pr-4 py-2.5 bg-stone-50 dark:bg-zinc-900 border-none rounded-xl font-medium outline-none focus:ring-2 focus:ring-orange-500/20"
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                    />
                </div>
                <div className="flex items-center gap-2 w-full md:w-auto">
                    <div className="relative flex-1 md:w-64">
                        <Factory className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={18} />
                        <select
                            value={selectedProductionId}
                            onChange={e => setSelectedProductionId(e.target.value)}
                            className="w-full pl-10 pr-4 py-2.5 bg-stone-50 dark:bg-zinc-900 border-none rounded-xl font-medium outline-none focus:ring-2 focus:ring-orange-500/20 appearance-none text-sm"
                        >
                            <option value="all">Tất cả Lệnh sản xuất</option>
                            {uniqueProductions.map((p: any) => (
                                <option key={p.id} value={p.id}>[{p.code}] {p.name}</option>
                            ))}
                        </select>
                    </div>
                    {canManage && (
                        <button
                            type="button"
                            onClick={() => setIsQuickProdOpen(true)}
                            className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-bold text-xs whitespace-nowrap transition-all active:scale-95"
                            title="Tạo nhanh Lệnh sản xuất mới"
                        >
                            <Plus size={15} />
                            <span>Tạo LSX</span>
                        </button>
                    )}
                </div>
                {canManage && (
                    <div className="flex flex-wrap gap-2 w-full md:w-auto">
                        {stockSource === 'accounting' && (
                            <button
                                onClick={() => {
                                    setSyncDefaultProdId(undefined)
                                    setIsAccountingSyncOpen(true)
                                }}
                                className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl font-bold shadow-lg shadow-indigo-500/20 transition-all active:scale-95"
                                title="Tổng hợp các lượt cấp phát trong ngày để tạo phiếu Kế toán"
                            >
                                <FileCheck2 size={18} />
                                <span>Tạo phiếu Kế toán</span>
                                {pendingAccountingCount > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-white text-[11px] font-black leading-none">
                                        {pendingAccountingCount}
                                    </span>
                                )}
                            </button>
                        )}
                        <button
                            onClick={() => setIsInboundOpen(true)}
                            className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2.5 rounded-xl font-bold shadow-lg shadow-emerald-500/20 transition-all active:scale-95"
                        >
                            <Plus size={20} />
                            Nhập hàng
                        </button>
                        <button
                            onClick={() => setIsIssueModalOpen(true)}
                            className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 text-white px-6 py-2.5 rounded-xl font-bold shadow-lg shadow-orange-500/20 transition-all active:scale-95"
                        >
                            <Plus size={20} />
                            Cấp phát
                        </button>
                    </div>
                )}
            </div>

            {selectedProduction && (
                <div className="bg-gradient-to-r from-blue-50 via-white to-indigo-50/60 dark:from-blue-950/30 dark:via-zinc-800 dark:to-indigo-950/20 rounded-2xl border border-blue-200/80 dark:border-blue-800/50 p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 animate-in fade-in duration-200">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20 flex-shrink-0">
                            <Factory size={20} />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="px-2 py-0.5 rounded-lg bg-blue-600 text-white text-[10px] font-black font-mono uppercase">
                                    {selectedProduction.code}
                                </span>
                                <h3 className="font-black text-base text-stone-900 dark:text-white truncate">
                                    {selectedProduction.name}
                                </h3>
                            </div>
                            <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 flex items-center gap-2 flex-wrap">
                                <span>Sổ cấp phát riêng cho lệnh này</span>
                                {selectedProduction.leader_name && (
                                    <>
                                        <span>•</span>
                                        <span className="font-bold text-blue-600 dark:text-blue-400">👤 {selectedProduction.leader_name}</span>
                                    </>
                                )}
                                <span>•</span>
                                <span className="font-bold text-stone-700 dark:text-stone-200">{filteredLoans.length} lượt đang cấp</span>
                                {stockSource === 'accounting' && (() => {
                                    const syncedCodes = new Set(filteredLoans.map(l => l.metadata?.outbound_order_code).filter(Boolean))
                                    const pendingCnt = filteredLoans.filter(l => isPendingAccountingLoan(l) || isPendingAccountingReturn(l)).length
                                    return (
                                        <>
                                            {syncedCodes.size > 0 && (
                                                <span className="font-bold text-emerald-600">• Đã chốt {syncedCodes.size} phiếu KT</span>
                                            )}
                                            {pendingCnt > 0 && (
                                                <span className="font-bold text-amber-600">• {pendingCnt} lượt chờ chốt</span>
                                            )}
                                        </>
                                    )
                                })()}
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                        <button
                            type="button"
                            onClick={() => setViewingBatch({
                                batchId: selectedProduction.id,
                                loans: filteredLoans,
                                workerName: filteredLoans[0]?.worker_name || 'Sản xuất',
                                loanDate: filteredLoans[0]?.loan_date || new Date().toISOString(),
                                production: selectedProduction,
                                notes: null
                            })}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-zinc-900 hover:bg-blue-50 dark:hover:bg-zinc-800 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-bold text-xs transition-all"
                        >
                            <Eye size={14} />
                            Tổng hợp & Đợt chốt
                        </button>
                        {canManage && stockSource === 'accounting' && filteredLoans.some(l => isPendingAccountingLoan(l) || isPendingAccountingReturn(l)) && (
                            <button
                                type="button"
                                onClick={() => {
                                    setSyncDefaultProdId(selectedProduction.id)
                                    setIsAccountingSyncOpen(true)
                                }}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-sm transition-all active:scale-95"
                            >
                                <FileCheck2 size={14} />
                                Chốt phiếu KT
                            </button>
                        )}
                        {canManage && (
                            <button
                                type="button"
                                onClick={() => setIsIssueModalOpen(true)}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md shadow-orange-500/20 transition-all active:scale-95"
                            >
                                <Plus size={15} />
                                Cấp phát cho lệnh này
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setSelectedProductionId('all')}
                            className="p-2 rounded-xl text-stone-400 hover:text-stone-600 hover:bg-stone-200/60 dark:hover:bg-zinc-700 transition-colors"
                            title="Xem tất cả lệnh sản xuất"
                        >
                            <X size={16} />
                        </button>
                    </div>
                </div>
            )}

            {loading ? (
                <div className="flex justify-center py-20"><RefreshCw className="animate-spin text-stone-400" /></div>
            ) : batches.length === 0 ? (
                <div className="text-center py-16 bg-white dark:bg-zinc-800 rounded-3xl border border-dashed border-stone-200 dark:border-zinc-700 space-y-4">
                    <Hammer className="mx-auto text-stone-300 dark:text-zinc-600" size={44} />
                    <div>
                        <h3 className="text-base font-bold text-stone-600 dark:text-zinc-300">
                            {selectedProduction
                                ? `Lệnh [${selectedProduction.code}] ${selectedProduction.name} chưa có vật tư nào được cấp phát`
                                : 'Chưa có vật tư nào được cấp phát'}
                        </h3>
                        {selectedProduction && (
                            <p className="text-xs text-stone-400 mt-1">
                                Bấm nút bên dưới để bắt đầu cấp phát vật tư cho lệnh sản xuất này.
                            </p>
                        )}
                    </div>
                    {canManage && selectedProduction && (
                        <button
                            type="button"
                            onClick={() => setIsIssueModalOpen(true)}
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm shadow-lg shadow-orange-500/20 transition-all active:scale-95"
                        >
                            <Plus size={18} />
                            Cấp phát vật tư ngay
                        </button>
                    )}
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {batches.map(batch => {
                        const isExpanded = expandedBatches.has(batch.batchId!)
                        const isMulti = batch.loans.length > 1
                        const totalItems = batch.loans.length
                        const totalRemaining = batch.loans.reduce((sum, l) => sum + (Number(l.quantity) - (Number(l.returned_quantity) || 0)), 0)

                        return (
                            <div key={batch.batchId} className="bg-white dark:bg-zinc-800 rounded-2xl border border-stone-200 dark:border-zinc-700 shadow-sm hover:shadow-md transition-all overflow-hidden">
                                {/* Batch Header */}
                                <div className="p-4 flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-full bg-stone-200 dark:bg-zinc-700 flex items-center justify-center font-black text-stone-600 dark:text-gray-300 text-sm flex-shrink-0">
                                        {batch.workerName?.charAt(0) || '?'}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        {batch.production && (
                                            <div className="font-black text-base text-blue-600 dark:text-blue-400 truncate leading-tight uppercase tracking-tight">
                                                {batch.production.name}
                                            </div>
                                        )}
                                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                            <span className="font-bold text-xs text-stone-800 dark:text-gray-200">{batch.workerName}</span>
                                            {batch.production && (
                                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-700 text-stone-500 border border-stone-200 dark:border-zinc-600">
                                                    {batch.production.code}
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-[9px] text-stone-400 font-bold mt-0.5 flex items-center gap-2 flex-wrap">
                                            <span>📅 {batch.loanDate ? format(new Date(batch.loanDate), 'dd/MM/yyyy HH:mm') : '---'}</span>
                                            {stockSource === 'accounting' && (() => {
                                                const syncedCodes = new Set(batch.loans.map(l => l.metadata?.outbound_order_code).filter(Boolean))
                                                const pendingCnt = batch.loans.filter(l => isPendingAccountingLoan(l) || isPendingAccountingReturn(l)).length
                                                return (
                                                    <>
                                                        {syncedCodes.size > 0 && (
                                                            <span className="text-emerald-600 dark:text-emerald-400">
                                                                • Đã chốt {syncedCodes.size} phiếu KT
                                                            </span>
                                                        )}
                                                        {pendingCnt > 0 && (
                                                            <span className="text-amber-600 dark:text-amber-400">
                                                                • {pendingCnt} lượt chờ chốt
                                                            </span>
                                                        )}
                                                    </>
                                                )
                                            })()}
                                        </div>
                                    </div>
                                    <div className="flex flex-col items-end gap-1">
                                        <div className="flex items-center gap-1">
                                            <button 
                                                onClick={() => setViewingBatch(batch)}
                                                className="p-2 hover:bg-stone-100 dark:hover:bg-zinc-700 rounded-xl transition-colors text-blue-500 bg-blue-50 dark:bg-blue-900/20"
                                                title="Xem chi tiết"
                                            >
                                                <Eye size={18} />
                                            </button>
                                            <div className="bg-orange-600 text-white text-xs font-black px-3 py-1.5 rounded-xl shadow-lg shadow-orange-500/20 flex flex-col items-center min-w-[70px]">
                                                <span className="text-[9px] font-bold uppercase opacity-80 leading-none mb-0.5">Đang cấp</span>
                                                <span>{formatQty(totalRemaining)}</span>
                                            </div>
                                            {canManage && (
                                                <div className="relative" ref={openMenuId === batch.batchId ? menuRef : undefined}>
                                                    <button 
                                                        onClick={() => setOpenMenuId(openMenuId === batch.batchId ? null : batch.batchId)}
                                                        className="p-2 hover:bg-stone-100 dark:hover:bg-zinc-700 rounded-xl transition-colors text-stone-400"
                                                    >
                                                        <MoreVertical size={18} />
                                                    </button>
                                                    {openMenuId === batch.batchId && (
                                                        <div className="absolute right-0 top-full mt-1 w-48 bg-white dark:bg-zinc-800 rounded-2xl shadow-xl border border-stone-100 dark:border-zinc-700 py-2 z-20 animate-in fade-in slide-in-from-top-2 duration-200">
                                                            <button 
                                                                onClick={() => { setOpenMenuId(null); setEditingBatch(batch) }}
                                                                className="w-full px-4 py-2.5 text-left text-xs font-bold text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-zinc-700 flex items-center gap-2"
                                                            >
                                                                <Edit2 size={14} className="text-orange-500" /> Sửa thông tin lệnh
                                                            </button>
                                                            <button 
                                                                onClick={() => { setOpenMenuId(null); handleDeleteBatch(batch) }}
                                                                className="w-full px-4 py-2.5 text-left text-xs font-bold text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 flex items-center gap-2"
                                                            >
                                                                <Trash2 size={14} /> Xóa toàn bộ lệnh
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        {isMulti && (
                                            <span className="text-[9px] font-black text-stone-400 uppercase">{totalItems} sản phẩm</span>
                                        )}
                                    </div>
                                </div>

                                {/* Batch Notes Summary */}
                                {batch.notes && (
                                    <div className="px-4 pb-3 flex items-start gap-2">
                                        <Info className="text-stone-300 flex-shrink-0 mt-0.5" size={12} />
                                        <p className="text-[10px] text-stone-500 italic font-medium line-clamp-1">{batch.notes}</p>
                                    </div>
                                )}

                                {/* Product List */}
                                <div className="border-t border-stone-100 dark:border-zinc-700">
                                    {(isMulti && !isExpanded ? batch.loans.slice(0, 2) : batch.loans).map((loan, idx) => {
                                        const remaining = Number(loan.quantity) - (Number(loan.returned_quantity) || 0)
                                        return (
                                            <div key={loan.id} className={`px-4 py-2.5 flex items-center justify-between gap-2 ${idx > 0 ? 'border-t border-stone-50 dark:border-zinc-700/50' : ''}`}>
                                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                                    <span className="w-5 h-5 rounded-full bg-stone-100 dark:bg-zinc-700 text-[9px] font-black flex items-center justify-center text-stone-400 flex-shrink-0">
                                                        {idx + 1}
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div className="font-bold text-xs text-stone-700 dark:text-gray-300 truncate flex items-center gap-1.5">
                                                            {loan.products?.name}
                                                            {loan.tag && (
                                                                <span className="px-1 py-0.5 rounded bg-orange-50 dark:bg-orange-900/40 text-orange-600 dark:text-orange-400 text-[8px] font-bold font-mono flex-shrink-0">
                                                                    {loan.tag.replace('@', loan.products?.sku || '')}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="text-[9px] text-stone-400 font-medium mt-0.5 flex items-center gap-1.5 flex-wrap">
                                                            <span>{(loan.loan_date || loan.created_at) ? format(new Date(loan.loan_date || loan.created_at), 'HH:mm dd/MM') : '---'}</span>
                                                            {stockSource === 'accounting' && (
                                                                isPendingAccountingLoan(loan) ? (
                                                                    <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/50 font-bold">
                                                                        Chờ tạo phiếu KT
                                                                    </span>
                                                                ) : isPendingAccountingReturn(loan) ? (
                                                                    <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/50 font-bold">
                                                                        Chờ tạo PNK trả dư
                                                                    </span>
                                                                ) : loan.metadata?.outbound_order_code ? (
                                                                    <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/50 font-bold">
                                                                        Đã lập {loan.metadata.outbound_order_code}
                                                                    </span>
                                                                ) : null
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-2 flex-shrink-0">
                                                    <div className="text-right">
                                                        <div className="text-[10px] font-black text-orange-600">{formatQty(remaining)} {loan.unit}</div>
                                                        {Number(loan.returned_quantity) > 0 && (
                                                            <div className="text-[9px] text-emerald-500 font-bold">Đã hoàn trả: {formatQty(loan.returned_quantity)}</div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        )
                                    })}

                                    {/* Expand/Collapse for multi-item batches */}
                                    {isMulti && batch.loans.length > 2 && (
                                        <button
                                            onClick={() => toggleBatch(batch.batchId!)}
                                            className="w-full py-1.5 text-[10px] font-black text-blue-500 hover:text-blue-600 uppercase tracking-widest flex items-center justify-center gap-1 hover:bg-blue-50/50 dark:hover:bg-blue-950/20 transition-colors border-t border-stone-50 dark:border-zinc-700/50"
                                        >
                                            {isExpanded ? <><ChevronUp size={12} /> Thu gọn</> : <><ChevronDown size={12} /> Xem thêm {batch.loans.length - 2} sản phẩm</>}
                                        </button>
                                    )}
                                </div>

                                {canManage && (
                                    <div className="border-t border-stone-100 dark:border-zinc-700 p-3 flex gap-2">
                                        <button
                                            onClick={() => setAppendingBatch(batch)}
                                            className="flex-1 py-2 rounded-xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-zinc-900 font-bold text-xs text-blue-600 dark:text-blue-400 hover:bg-blue-50 hover:border-blue-300 transition-colors flex items-center justify-center gap-1.5"
                                        >
                                            <Plus size={14} />
                                            Thêm vật tư
                                        </button>
                                        <button
                                            onClick={() => setSelectedBatch(batch.loans)}
                                            className="flex-1 py-2 rounded-xl border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 font-bold text-xs text-stone-600 dark:text-stone-400 hover:bg-orange-50 hover:text-orange-600 hover:border-orange-200 transition-colors flex items-center justify-center gap-1.5"
                                        >
                                            <CheckCircle2 size={14} />
                                            Hoàn trả / Trả dư
                                        </button>
                                    </div>
                                )}
                            </div>
                        )
                    })}
                </div>
            )}

            <QuickProductionModal
                isOpen={isQuickProdOpen}
                onClose={() => setIsQuickProdOpen(false)}
                onCreated={(created) => {
                    setInProgressProductions(prev => [created, ...prev.filter(p => p.id !== created.id)])
                    setSelectedProductionId(created.id)
                    fetchLoans()
                }}
            />

            <AccountingSyncModal
                isOpen={isAccountingSyncOpen}
                onClose={() => {
                    setIsAccountingSyncOpen(false)
                    setSyncDefaultProdId(undefined)
                }}
                onSuccess={() => fetchLoans()}
                defaultProductionId={syncDefaultProdId}
            />

            <LoanIssueModal
                isOpen={isIssueModalOpen || !!appendingBatch}
                onClose={() => { setIsIssueModalOpen(false); setAppendingBatch(null) }}
                onSuccess={() => fetchLoans()}
                existingBatchId={appendingBatch?.batchId || undefined}
                defaultWorkerName={appendingBatch?.workerName || selectedProduction?.leader_name || undefined}
                defaultProductionId={appendingBatch?.production?.id || (selectedProductionId !== 'all' ? selectedProductionId : undefined)}
                stockSource={stockSource}
            />

            {selectedBatch && (
                <LoanReturnModal
                    loans={selectedBatch}
                    onClose={() => setSelectedBatch(null)}
                    onSuccess={() => fetchLoans()}
                />
            )}

            {editingLoan && (
                <LoanEditModal
                    loan={editingLoan}
                    onClose={() => setEditingLoan(null)}
                    onSuccess={fetchLoans}
                />
            )}

            {editingBatch && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
                    <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4">
                        <div className="flex justify-between items-center mb-2">
                            <h3 className="font-black text-stone-900 dark:text-white uppercase tracking-tight">Cập nhật thông tin Lệnh</h3>
                            <button onClick={() => setEditingBatch(null)}><X size={18} className="text-stone-400" /></button>
                        </div>
                        
                        <div className="space-y-4">
                            <div className="space-y-1">
                                <label className="text-[10px] font-black text-stone-400 uppercase">Người nhận mới</label>
                                <input 
                                    type="text" 
                                    className="w-full p-3 rounded-xl bg-stone-50 dark:bg-zinc-800 border-none font-bold text-sm"
                                    value={editingBatch.workerName}
                                    onChange={e => setEditingBatch({...editingBatch, workerName: e.target.value})}
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-[10px] font-black text-stone-400 uppercase">Lệnh sản xuất</label>
                                <select 
                                    className="w-full p-3 rounded-xl bg-stone-50 dark:bg-zinc-800 border-none font-bold text-sm"
                                    value={editingBatch.production?.id || ''}
                                    onChange={e => {
                                        const pId = e.target.value
                                        const p = uniqueProductions.find(up => up.id === pId)
                                        setEditingBatch({...editingBatch, production: p || null})
                                    }}
                                >
                                    <option value="">-- Tự do --</option>
                                    {uniqueProductions.map((p: any) => (
                                        <option key={p.id} value={p.id}>[{p.code}] {p.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="space-y-1">
                                <label className="text-[10px] font-black text-stone-400 uppercase">Ghi chú lệnh</label>
                                <textarea 
                                    className="w-full p-3 rounded-xl bg-stone-50 dark:bg-zinc-800 border-none font-medium text-xs h-20 resize-none"
                                    value={editingBatch.notes || ''}
                                    onChange={e => setEditingBatch({...editingBatch, notes: e.target.value})}
                                    placeholder="Ghi chú chung cho tất cả sản phẩm..."
                                />
                            </div>
                        </div>

                        <button 
                            onClick={async () => {
                                setLoading(true)
                                try {
                                    for (const loan of editingBatch.loans) {
                                        await (supabase.from('production_loans') as any)
                                            .update({ 
                                                worker_name: editingBatch.workerName,
                                                production_id: editingBatch.production?.id || null,
                                                notes: editingBatch.notes
                                            })
                                            .eq('id', loan.id)
                                    }
                                    showToast('Đã cập nhật thông tin lệnh thành công', 'success')
                                    setEditingBatch(null)
                                    fetchLoans()
                                } catch (e: any) {
                                    showToast(e.message, 'error')
                                } finally {
                                    setLoading(false)
                                }
                            }}
                            className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-black uppercase text-xs tracking-widest transition-all shadow-lg shadow-blue-500/20 active:scale-95"
                        >
                            Lưu thay đổi
                        </button>
                    </div>
                </div>
            )}
            {viewingBatch && (() => {
                const detailLoans = viewingLoans.length > 0 ? viewingLoans : viewingBatch.loans

                // 1. Tổng hợp theo sản phẩm + đơn vị cho toàn bộ lệnh
                const productSummaryMap = new Map<string, {
                    name: string
                    sku: string
                    unit: string
                    totalIssued: number
                    totalReturned: number
                    totalNet: number
                    syncedNet: number
                    pendingNet: number
                    count: number
                }>()

                detailLoans.forEach(loan => {
                    const prod = Array.isArray(loan.products) ? loan.products[0] : loan.products
                    const key = `${loan.product_id}__${(loan.unit || '').toLowerCase().trim()}`
                    if (!productSummaryMap.has(key)) {
                        productSummaryMap.set(key, {
                            name: prod?.name || 'Vật tư',
                            sku: prod?.sku || '',
                            unit: loan.unit || '',
                            totalIssued: 0,
                            totalReturned: 0,
                            totalNet: 0,
                            syncedNet: 0,
                            pendingNet: 0,
                            count: 0
                        })
                    }
                    const g = productSummaryMap.get(key)!
                    const issued = Number(loan.quantity || 0)
                    const returned = Number(loan.returned_quantity || 0)
                    const net = Math.max(0, issued - returned)
                    g.totalIssued += issued
                    g.totalReturned += returned
                    g.totalNet += net
                    g.count += 1
                    if (isPendingAccountingLoan(loan)) {
                        g.pendingNet += net
                    } else {
                        g.syncedNet += net
                    }
                })
                const productSummaries = Array.from(productSummaryMap.values())

                // 2. Nhóm các lượt theo từng lần chốt phiếu Kế toán (và nhóm Chờ chốt)
                const pendingGroupLoans = detailLoans.filter(l => isPendingAccountingLoan(l))
                const syncedGroupsMap = new Map<string, {
                    orderCode: string
                    syncedAt: string | null
                    label: string | null
                    loans: any[]
                }>()
                const zeroSyncedLoans: any[] = []

                detailLoans.forEach(loan => {
                    if (isPendingAccountingLoan(loan)) return
                    const code = loan.metadata?.outbound_order_code
                    if (code) {
                        if (!syncedGroupsMap.has(code)) {
                            syncedGroupsMap.set(code, {
                                orderCode: code,
                                syncedAt: loan.metadata?.accounting_synced_at || loan.loan_date || loan.created_at || null,
                                label: loan.metadata?.accounting_sync_label || null,
                                loans: []
                            })
                        }
                        syncedGroupsMap.get(code)!.loans.push(loan)
                    } else {
                        zeroSyncedLoans.push(loan)
                    }
                })

                const syncedGroups = Array.from(syncedGroupsMap.values()).sort(
                    (a, b) => new Date(a.syncedAt || 0).getTime() - new Date(b.syncedAt || 0).getTime()
                )

                const renderLoanRow = (loan: any, idx: number) => {
                    const remaining = Math.max(0, Number(loan.quantity || 0) - Number(loan.returned_quantity || 0))
                    const prod = Array.isArray(loan.products) ? loan.products[0] : loan.products
                    return (
                        <div key={loan.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-stone-50/70 dark:hover:bg-zinc-800/30 transition-colors group">
                            <div className="flex items-center gap-3 min-w-0">
                                <span className="text-[11px] font-black text-stone-300 w-5">{(idx + 1).toString().padStart(2, '0')}</span>
                                <div className="min-w-0">
                                    <div className="font-bold text-xs text-stone-800 dark:text-gray-200 truncate">{prod?.name || 'Vật tư'}</div>
                                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                        <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">👤 {loan.worker_name || 'Không tên'}</span>
                                        <span className="text-[10px] text-stone-300">•</span>
                                        <span className="text-[10px] font-medium text-stone-400">
                                            📅 {(loan.loan_date || loan.created_at) ? format(new Date(loan.loan_date || loan.created_at), 'HH:mm dd/MM/yyyy') : '---'}
                                        </span>
                                        {loan.metadata?.return_inbound_order_code && (
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 text-[9px] font-bold">
                                                PNK trả: {loan.metadata.return_inbound_order_code}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>
                            <div className="flex items-center gap-3 flex-shrink-0">
                                <div className="text-right">
                                    <div className="text-xs font-black text-orange-600">{formatQty(remaining)} {loan.unit}</div>
                                    <div className="text-[10px] font-medium text-stone-400">
                                        Cấp: {formatQty(loan.quantity)}
                                        {Number(loan.returned_quantity) > 0 && (
                                            <span className="text-emerald-600 ml-1">• Trả: {formatQty(loan.returned_quantity)}</span>
                                        )}
                                    </div>
                                </div>
                                {canManage && (
                                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <button
                                            onClick={() => { setViewingBatch(null); setEditingLoan(loan) }}
                                            className="p-1.5 hover:bg-orange-50 dark:hover:bg-orange-900/20 text-orange-500 rounded-lg transition-colors"
                                            title="Sửa"
                                        >
                                            <Edit2 size={14} />
                                        </button>
                                        <button
                                            onClick={async () => {
                                                if (confirm('Bạn có chắc muốn xóa dòng này?')) {
                                                    setLoading(true)
                                                    try {
                                                        await productionLoanService.deleteLoan(supabase, loan)
                                                        showToast('Đã xóa thành công', 'success')
                                                        fetchLoans()
                                                        setViewingBatch(null)
                                                    } catch (e: any) {
                                                        showToast(e.message, 'error')
                                                    } finally {
                                                        setLoading(false)
                                                    }
                                                }
                                            }}
                                            className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 text-red-500 rounded-lg transition-colors"
                                            title="Xóa"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    )
                }

                return (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
                        <div className="bg-white dark:bg-zinc-900 rounded-3xl max-w-3xl w-full shadow-2xl flex flex-col max-h-[90vh] overflow-hidden border border-stone-200 dark:border-zinc-800">
                            {/* Header */}
                            <div className="px-6 py-4 border-b border-stone-100 dark:border-zinc-800 flex justify-between items-center bg-stone-50/50 dark:bg-zinc-800/30">
                                <div>
                                    <h3 className="text-lg font-black text-stone-900 dark:text-white uppercase tracking-tight">
                                        Chi tiết cấp phát {viewingBatch.production ? `• ${viewingBatch.production.code}` : ''}
                                    </h3>
                                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                        <span className="text-xs font-bold text-blue-600 uppercase">{viewingBatch.production?.name || 'Cấp tự do'}</span>
                                        <span className="text-xs text-stone-400">•</span>
                                        <span className="text-xs font-bold text-stone-500">{detailLoans.length} lượt cấp phát</span>
                                        {stockSource === 'accounting' && (
                                            <>
                                                <span className="text-xs text-stone-400">•</span>
                                                <span className="text-xs font-bold text-emerald-600">{syncedGroups.length} lần chốt phiếu KT</span>
                                            </>
                                        )}
                                    </div>
                                </div>
                                <button onClick={() => setViewingBatch(null)} className="p-2 hover:bg-stone-200/70 dark:hover:bg-zinc-800 rounded-xl"><X size={20} className="text-stone-400" /></button>
                            </div>

                            {/* Content */}
                            <div className="flex-1 overflow-auto p-6 space-y-6">
                                {loadingViewingLoans ? (
                                    <div className="py-12 flex justify-center">
                                        <RefreshCw className="animate-spin text-stone-400" size={24} />
                                    </div>
                                ) : (
                                    <>
                                        {viewingBatch.notes && (
                                            <div className="bg-stone-50 dark:bg-zinc-800/50 px-4 py-3 rounded-2xl italic text-xs text-stone-600 dark:text-zinc-400 border border-stone-100 dark:border-zinc-800">
                                                "{viewingBatch.notes}"
                                            </div>
                                        )}

                                        {/* 1. Tổng hợp toàn lệnh đã cấp phát */}
                                        <div className="space-y-2.5">
                                            <h4 className="text-[11px] font-black text-stone-500 uppercase tracking-wider px-1">
                                                Tổng hợp toàn lệnh đã cấp phát ({productSummaries.length} vật tư)
                                            </h4>
                                            <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 overflow-hidden">
                                                <table className="w-full text-left text-xs">
                                                    <thead className="bg-stone-50 dark:bg-zinc-800/70 text-stone-500 font-bold">
                                                        <tr>
                                                            <th className="px-4 py-2.5">Vật tư</th>
                                                            <th className="px-3 py-2.5 text-right">Tổng cấp</th>
                                                            <th className="px-3 py-2.5 text-right">Trả dư</th>
                                                            <th className="px-3 py-2.5 text-right text-orange-600">Thực dùng</th>
                                                            {stockSource === 'accounting' && (
                                                                <>
                                                                    <th className="px-3 py-2.5 text-right text-emerald-600">Đã chốt KT</th>
                                                                    <th className="px-4 py-2.5 text-right text-amber-600">Chờ chốt</th>
                                                                </>
                                                            )}
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                                                        {productSummaries.map((s, idx) => (
                                                            <tr key={idx}>
                                                                <td className="px-4 py-2.5">
                                                                    <div className="font-bold text-stone-900 dark:text-white">{s.name}</div>
                                                                    <div className="text-[10px] text-stone-400">{s.count} lượt cấp</div>
                                                                </td>
                                                                <td className="px-3 py-2.5 text-right font-semibold text-stone-600 dark:text-stone-300 whitespace-nowrap">
                                                                    {formatQty(s.totalIssued)} {s.unit}
                                                                </td>
                                                                <td className="px-3 py-2.5 text-right font-semibold text-emerald-600 whitespace-nowrap">
                                                                    {s.totalReturned > 0 ? `-${formatQty(s.totalReturned)} ${s.unit}` : '—'}
                                                                </td>
                                                                <td className="px-3 py-2.5 text-right font-black text-orange-600 whitespace-nowrap">
                                                                    {formatQty(s.totalNet)} {s.unit}
                                                                </td>
                                                                {stockSource === 'accounting' && (
                                                                    <>
                                                                        <td className="px-3 py-2.5 text-right font-bold text-emerald-600 whitespace-nowrap">
                                                                            {s.syncedNet > 0 ? `${formatQty(s.syncedNet)} ${s.unit}` : '—'}
                                                                        </td>
                                                                        <td className="px-4 py-2.5 text-right font-bold text-amber-600 whitespace-nowrap">
                                                                            {s.pendingNet > 0 ? `${formatQty(s.pendingNet)} ${s.unit}` : '—'}
                                                                        </td>
                                                                    </>
                                                                )}
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>

                                        {/* 2. Chi tiết theo từng lần chốt phiếu Kế toán */}
                                        {stockSource === 'accounting' ? (
                                            <div className="space-y-4">
                                                <h4 className="text-[11px] font-black text-stone-500 uppercase tracking-wider px-1">
                                                    Chi tiết theo từng lần chốt phiếu Kế toán
                                                </h4>

                                                {/* Nhóm chờ chốt */}
                                                {pendingGroupLoans.length > 0 && (
                                                    <div className="rounded-2xl border border-amber-200 dark:border-amber-800/60 overflow-hidden">
                                                        <div className="px-4 py-2.5 bg-amber-50/80 dark:bg-amber-950/30 border-b border-amber-200/70 dark:border-amber-800/50 flex items-center justify-between gap-2">
                                                            <div className="flex items-center gap-2">
                                                                <span className="px-2 py-0.5 rounded-lg bg-amber-500 text-white text-[10px] font-black uppercase">Chờ chốt KT</span>
                                                                <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                                                                    {pendingGroupLoans.length} lượt chưa lập phiếu Kế toán
                                                                </span>
                                                            </div>
                                                            {canManage && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const prodId = viewingBatch.production?.id
                                                                        setViewingBatch(null)
                                                                        setSyncDefaultProdId(prodId || undefined)
                                                                        setIsAccountingSyncOpen(true)
                                                                    }}
                                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition-colors"
                                                                >
                                                                    <FileCheck2 size={12} /> Chốt phiếu ngay
                                                                </button>
                                                            )}
                                                        </div>
                                                        <div className="divide-y divide-stone-100 dark:divide-zinc-800 bg-white dark:bg-zinc-900">
                                                            {pendingGroupLoans.map((loan, idx) => renderLoanRow(loan, idx))}
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Từng lần chốt phiếu đã lập */}
                                                {syncedGroups.map((grp, gIdx) => (
                                                    <div key={grp.orderCode} className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 overflow-hidden">
                                                        <div className="px-4 py-2.5 bg-emerald-50/70 dark:bg-emerald-950/30 border-b border-emerald-200/70 dark:border-emerald-900/50 flex items-center justify-between gap-2 flex-wrap">
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <span className="px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[10px] font-black uppercase">
                                                                    Lần chốt #{gIdx + 1}
                                                                </span>
                                                                <span className="font-mono font-black text-xs text-emerald-800 dark:text-emerald-300">
                                                                    {grp.orderCode}
                                                                </span>
                                                                {grp.label && (
                                                                    <span className="text-[11px] font-semibold text-emerald-700/80 dark:text-emerald-400">
                                                                        • {grp.label}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <span className="text-[10px] font-bold text-stone-500">
                                                                {grp.syncedAt ? format(new Date(grp.syncedAt), 'HH:mm dd/MM/yyyy') : ''} • {grp.loans.length} lượt
                                                            </span>
                                                        </div>
                                                        <div className="divide-y divide-stone-100 dark:divide-zinc-800 bg-white dark:bg-zinc-900">
                                                            {grp.loans.map((loan, idx) => renderLoanRow(loan, idx))}
                                                        </div>
                                                    </div>
                                                ))}

                                                {zeroSyncedLoans.length > 0 && (
                                                    <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 overflow-hidden">
                                                        <div className="px-4 py-2 bg-stone-50 dark:bg-zinc-800/70 border-b border-stone-200 dark:border-zinc-800 text-[11px] font-bold text-stone-500">
                                                            Các lượt đã hoàn trả đủ / không phát sinh xuất ({zeroSyncedLoans.length})
                                                        </div>
                                                        <div className="divide-y divide-stone-100 dark:divide-zinc-800 bg-white dark:bg-zinc-900">
                                                            {zeroSyncedLoans.map((loan, idx) => renderLoanRow(loan, idx))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        ) : (
                                            <div className="space-y-2.5">
                                                <h4 className="text-[11px] font-black text-stone-500 uppercase tracking-wider px-1">
                                                    Danh sách từng lượt cấp phát ({detailLoans.length})
                                                </h4>
                                                <div className="divide-y divide-stone-100 dark:divide-zinc-800 bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
                                                    {detailLoans.map((loan, idx) => renderLoanRow(loan, idx))}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>

                            {/* Footer */}
                            <div className="px-6 py-4 border-t border-stone-100 dark:border-zinc-800">
                                <button
                                    onClick={() => setViewingBatch(null)}
                                    className="w-full py-2.5 bg-stone-100 dark:bg-zinc-800 hover:bg-stone-200 dark:hover:bg-zinc-700 text-stone-600 dark:text-stone-300 rounded-xl font-black uppercase text-xs tracking-widest transition-all"
                                >
                                    Đóng
                                </button>
                            </div>
                        </div>
                    </div>
                )
            })()}
        </div>
    )
}
