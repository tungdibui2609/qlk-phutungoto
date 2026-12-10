'use client'

import React, { useState, useEffect } from 'react'
import { X, Check, Loader2, AlertTriangle } from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { useToast } from '@/components/ui/ToastProvider'
import { productionLoanService, isAccountingLoan } from '@/services/production-inventory/productionLoanService'
import { lotService } from '@/services/warehouse/lotService'
import { useSystem } from '@/contexts/SystemContext'
import { useUser } from '@/contexts/UserContext'

interface LoanEditModalProps {
    loan: any
    onClose: () => void
    onSuccess: () => void
}

export const LoanEditModal: React.FC<LoanEditModalProps> = ({ loan, onClose, onSuccess }) => {
    const { showToast } = useToast()
    const { systemType } = useSystem()
    const { profile } = useUser()
    const [workerName, setWorkerName] = useState(loan.worker_name)
    const [quantity, setQuantity] = useState<number>(loan.quantity)
    const [unit, setUnit] = useState(loan.unit)
    const [availableUnits, setAvailableUnits] = useState<any[]>([])
    const [notes, setNotes] = useState(loan.notes || '')
    const [productionId, setProductionId] = useState(loan.production_id || '')
    const [productions, setProductions] = useState<any[]>([])
    const [submitting, setSubmitting] = useState(false)
    const [loadingProductions, setLoadingProductions] = useState(false)

    useEffect(() => {
        fetchProductions()
        fetchUnits()
    }, [])

    const fetchProductions = async () => {
        setLoadingProductions(true)
        try {
            const product = Array.isArray(loan.products) ? loan.products[0] : loan.products
            const data = await productionLoanService.getInProgressProductions(
                supabase, 
                product?.company_id || '',
                loan.production_id
            )
            setProductions(data || [])
        } catch (error) {
            console.error(error)
        } finally {
            setLoadingProductions(false)
        }
    }

    const fetchUnits = async () => {
        try {
            const units = await productionLoanService.getProductUnits(supabase, loan.product_id)
            setAvailableUnits(units)
        } catch (error) {
            console.error('Fetch units error:', error)
        }
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!workerName || quantity <= 0) {
            showToast('Vui lòng điền đầy đủ thông tin', 'error')
            return
        }

        // Calculate delta in BASE unit (usually stored in lot_items)
        // Note: We assuming lot_items is stored in the PRODUCT's base unit (rate = 1)
        const oldUnitData = availableUnits.find(u => normalizeUnitUI(u.name) === normalizeUnitUI(loan.unit))
        const newUnitData = availableUnits.find(u => normalizeUnitUI(u.name) === normalizeUnitUI(unit))
        
        const oldRate = oldUnitData?.rate || 1
        const newRate = newUnitData?.rate || 1

        const oldBaseQty = loan.quantity * oldRate
        const newBaseQty = quantity * newRate
        const delta = newBaseQty - oldBaseQty

        setSubmitting(true)
        try {
            if (isAccountingLoan(loan)) {
                await productionLoanService.updateLoanAccounting({
                    supabase,
                    loan,
                    workerName,
                    quantity,
                    unit,
                    notes: notes || loan.notes,
                    productionId: productionId || undefined,
                    systemCode: (systemType || loan.system_code) as string,
                    companyId: profile?.company_id || null
                })
                showToast('Đã cập nhật thông tin cấp phát & đồng bộ Kế toán', 'success')
                onSuccess()
                onClose()
                return
            }

            // 1. If quantity increased, check stock (in base unit)
            if (delta > 0) {
                const { data: item } = await (supabase.from('lot_items') as any).select('quantity').eq('id', loan.lot_item_id).single()
                if (!item || (item.quantity || 0) < delta) {
                    showToast('Không đủ tồn kho để cấp phát thêm', 'error')
                    setSubmitting(false)
                    return
                }
            }

            // 2. Update Stock if quantity changed (in base unit)
            if (Math.abs(delta) > 0.000001) {
                const { data: item } = await (supabase.from('lot_items') as any).select('quantity').eq('id', loan.lot_item_id).single()
                if (item) {
                    const newQty = (item.quantity || 0) - delta
                    await (supabase.from('lot_items') as any).update({ quantity: newQty }).eq('id', loan.lot_item_id)
                    
                    // Sync LOT
                    const { data: lotItem } = await (supabase.from('lot_items') as any).select('lot_id').eq('id', loan.lot_item_id).single()
                    if (lotItem) {
                        await lotService.syncLotStatus({ supabase, lotId: lotItem.lot_id, isSiteIssuance: true })
                    }
                }
            }

            // 3. Update Loan Record
            await productionLoanService.updateLoan({
                supabase,
                loanId: loan.id,
                workerName,
                quantity,
                unit,
                notes: notes || loan.notes,
                productionId: productionId || undefined
            })

            showToast('Đã cập nhật thông tin cấp phát', 'success')
            onSuccess()
            onClose()
        } catch (error: any) {
            showToast(error.message, 'error')
        } finally {
            setSubmitting(false)
        }
    }

    const normalizeUnitUI = (s: string | null | undefined): string => {
        if (!s) return '';
        return s.normalize('NFC').toLowerCase().trim();
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white dark:bg-zinc-900 rounded-3xl max-w-md w-full shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                <div className="p-6 border-b border-stone-100 dark:border-zinc-800 flex justify-between items-center bg-orange-50/50 dark:bg-orange-950/10 shrink-0">
                    <h3 className="text-xl font-bold flex items-center gap-2 text-orange-700 dark:text-orange-400">
                        Chỉnh sửa Cấp phát
                    </h3>
                    <button onClick={onClose}><X className="text-stone-400 hover:text-stone-600 transition-colors" /></button>
                </div>

                <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto custom-scrollbar flex-1">
                    <div className="bg-stone-50 dark:bg-zinc-800/50 p-3 rounded-xl border border-stone-100 dark:border-zinc-800 flex items-center gap-3">
                         <div className="bg-orange-100 dark:bg-orange-900/30 p-2 rounded-lg text-orange-600 dark:text-orange-400">
                            <AlertTriangle size={18} />
                         </div>
                         <div className="text-xs text-stone-500 font-medium">
                            Lưu ý: Thay đổi số lượng sẽ trực tiếp cộng/trừ vào tồn kho của vật tư.
                         </div>
                    </div>

                    <div className="space-y-2">
                        <label className="text-xs font-bold text-stone-500 uppercase tracking-wider ml-1">Vật tư</label>
                        <div className="p-3 bg-stone-50 dark:bg-zinc-800 rounded-xl font-bold text-stone-700 dark:text-gray-300 border border-stone-200 dark:border-zinc-700">
                            {loan.products?.name}
                        </div>
                    </div>

                    <div className="space-y-2">
                        <label className="text-xs font-bold text-stone-500 uppercase tracking-wider ml-1">Người nhận</label>
                        <input
                            type="text"
                            value={workerName}
                            onChange={e => setWorkerName(e.target.value)}
                            className="w-full p-3 rounded-xl border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 outline-none focus:ring-2 focus:ring-orange-500 font-bold"
                            placeholder="Tên công nhân / Tổ sản xuất..."
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-stone-500 uppercase tracking-wider ml-1">Số lượng</label>
                            <input
                                type="number"
                                value={quantity}
                                onChange={e => setQuantity(Number(e.target.value))}
                                step="any"
                                min={0.001}
                                className="w-full p-3 rounded-xl border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 outline-none focus:ring-2 focus:ring-orange-500 font-bold"
                            />
                        </div>

                        <div className="space-y-2">
                            <label className="text-xs font-bold text-stone-500 uppercase tracking-wider ml-1">Đơn vị</label>
                            {availableUnits.length > 1 ? (
                                <select
                                    value={unit}
                                    onChange={e => setUnit(e.target.value)}
                                    className="w-full p-3 rounded-xl border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 outline-none focus:ring-2 focus:ring-orange-500 font-bold"
                                >
                                    {availableUnits.map(u => (
                                        <option key={u.name} value={u.name}>{u.name}</option>
                                    ))}
                                </select>
                            ) : (
                                <div className="p-3 bg-stone-50 dark:bg-zinc-800 rounded-xl font-bold text-stone-500 border border-stone-100 dark:border-zinc-800">
                                    {unit}
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="space-y-2">
                        <label className="text-xs font-bold text-stone-500 uppercase tracking-wider ml-1">Lệnh sản xuất</label>
                        <select
                            value={productionId}
                            onChange={e => setProductionId(e.target.value)}
                            className="w-full p-3 rounded-xl border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 outline-none focus:ring-2 focus:ring-orange-500 font-bold"
                        >
                            <option value="">--- Không gắn lệnh ---</option>
                            {productions.map(prod => (
                                <option key={prod.id} value={prod.id}>{prod.code} - {prod.name}</option>
                            ))}
                        </select>
                        {loadingProductions && <p className="text-[10px] text-stone-400 animate-pulse">Đang tải...</p>}
                    </div>

                    <div className="space-y-2">
                        <label className="text-xs font-bold text-stone-500 uppercase tracking-wider ml-1">Ghi chú</label>
                        <textarea
                            value={notes}
                            onChange={e => setNotes(e.target.value)}
                            className="w-full p-3 rounded-xl border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 outline-none focus:ring-2 focus:ring-orange-500 h-20 resize-none text-sm"
                            placeholder="Thêm lưu ý nếu có..."
                        />
                    </div>

                    <div className="pt-2 flex gap-3">
                        <button 
                            type="button"
                            onClick={onClose} 
                            className="flex-1 py-3 rounded-xl text-stone-500 font-bold hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                        >
                            Hủy
                        </button>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="flex-[2] py-3 bg-orange-600 text-white rounded-xl font-bold flex items-center justify-center gap-2 shadow-lg shadow-orange-500/20 active:scale-[0.98] transition-all disabled:opacity-50"
                        >
                            {submitting ? <Loader2 className="animate-spin" size={20} /> : <><Check size={20} /> Lưu thay đổi</>}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}
