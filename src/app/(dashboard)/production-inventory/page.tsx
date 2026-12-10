'use client'

import React, { useState, useEffect } from 'react'
import { Factory, History, Hammer, Plus, BarChart3, Truck, Settings2, Database, Boxes, Check, X } from 'lucide-react'
import { useSystem } from '@/contexts/SystemContext'
import { supabase } from '@/lib/supabaseClient'
import { useToast } from '@/components/ui/ToastProvider'
import { getProductionStockSource, productionLoanService, ProductionStockSource } from '@/services/production-inventory/productionLoanService'
import { LoanDashboard } from './_components/LoanDashboard'
import { LoanHistory } from './_components/LoanHistory'
import { SiteDirectInboundModal } from './_components/SiteDirectInboundModal'
import { SiteStockReport } from './_components/SiteStockReport'
import { SiteInboundHistory } from './_components/SiteInboundHistory'
import { AllocationStats } from './_components/AllocationStats'

import { useUser } from '@/contexts/UserContext'

export default function ProductionInventoryPage() {
    const { currentSystem, refreshSystems } = useSystem()
    const { hasPermission } = useUser()
    const { showToast } = useToast()
    const canManage = hasPermission('production_issue.manage')
    const [activeTab, setActiveTab] = useState<'dashboard' | 'history' | 'inbound' | 'summary' | 'allocation-stats'>('dashboard')
    const [isInboundOpen, setIsInboundOpen] = useState(false)
    const [isSettingsOpen, setIsSettingsOpen] = useState(false)
    const [savingSource, setSavingSource] = useState(false)

    const stockSource: ProductionStockSource = getProductionStockSource(currentSystem?.modules)
    const [draftSource, setDraftSource] = useState<ProductionStockSource>(stockSource)

    useEffect(() => {
        setDraftSource(stockSource)
    }, [stockSource])

    const handleSaveSource = async () => {
        if (!currentSystem?.code) return
        setSavingSource(true)
        try {
            await productionLoanService.saveStockSource(supabase, currentSystem.code, draftSource)
            await refreshSystems()
            showToast(
                draftSource === 'accounting'
                    ? 'Đã chuyển nguồn số lượng sang Kế toán (Xuất nhập tồn)'
                    : 'Đã chuyển nguồn số lượng sang Kho LOT',
                'success'
            )
            setIsSettingsOpen(false)
        } catch (err: any) {
            showToast(err?.message || 'Lỗi khi lưu cài đặt nguồn dữ liệu', 'error')
        } finally {
            setSavingSource(false)
        }
    }

    // Check if module is enabled
    const isModuleEnabled = () => {
        if (!currentSystem?.modules) return false
        const modules = typeof currentSystem.modules === 'string'
            ? JSON.parse(currentSystem.modules)
            : currentSystem.modules
        return Array.isArray(modules?.utility_modules) && modules.utility_modules.includes('production_inventory_manager')
    }

    if (!currentSystem) return null

    if (!isModuleEnabled()) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-8">
                <div className="w-20 h-20 bg-slate-100 dark:bg-slate-800 rounded-3xl flex items-center justify-center mb-6">
                    <Factory size={40} className="text-slate-400" />
                </div>
                <h2 className="text-2xl font-bold text-stone-800 dark:text-stone-100 mb-2">
                    Cấp phát sản xuất
                </h2>
                <p className="text-stone-500 max-w-md">
                    Tính năng "Cấp phát sản xuất" chưa được bật cho kho này.
                    Vui lòng vào Cài đặt {'>'} Tiện ích hệ thống để kích hoạt.
                </p>
            </div>
        )
    }

    return (
        <div className="min-h-screen bg-gray-50 dark:bg-zinc-900 text-gray-900 dark:text-gray-100 p-6">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-8">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight text-stone-900 dark:text-white flex items-center gap-3">
                        <Factory className="text-blue-600" size={32} />
                        Cấp phát sản xuất
                    </h1>
                    <p className="text-stone-500 dark:text-gray-400 mt-1">
                        Theo dõi việc cấp phát vật tư/linh kiện cho sản xuất.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <div
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl text-xs font-bold border ${
                            stockSource === 'accounting'
                                ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-300 dark:border-indigo-800'
                                : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800'
                        }`}
                    >
                        {stockSource === 'accounting' ? <Database size={15} /> : <Boxes size={15} />}
                        <span>
                            Nguồn tồn kho: {stockSource === 'accounting' ? 'Kế toán (Xuất nhập tồn)' : 'Kho LOT'}
                        </span>
                    </div>

                    {canManage && (
                        <>
                            <button
                                onClick={() => {
                                    setDraftSource(stockSource)
                                    setIsSettingsOpen(true)
                                }}
                                className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-zinc-800 hover:bg-stone-100 dark:hover:bg-zinc-700 text-stone-700 dark:text-stone-200 border border-stone-200 dark:border-zinc-700 rounded-2xl font-bold text-sm shadow-sm transition-all active:scale-95"
                                title="Cài đặt nguồn lấy số lượng tồn kho"
                            >
                                <Settings2 size={18} />
                                Nguồn dữ liệu
                            </button>
                            {stockSource === 'lot' && (
                                <button
                                    onClick={() => setIsInboundOpen(true)}
                                    className="flex items-center gap-2 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-bold shadow-lg shadow-emerald-500/20 transition-all active:scale-95"
                                >
                                    <Plus size={20} />
                                    Nhập hàng trực tiếp
                                </button>
                            )}
                        </>
                    )}
                </div>
            </div>

            {/* Tabs */}
            <div className="flex items-center gap-1 mb-6 border-b border-stone-200 dark:border-zinc-800">
                <button
                    onClick={() => setActiveTab('dashboard')}
                    className={`flex items-center gap-2 px-4 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'dashboard'
                        ? 'border-orange-500 text-orange-600 dark:text-orange-500'
                        : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-300'
                        }`}
                >
                    <Hammer size={18} />
                    Sổ Cấp Phát
                </button>
                <button
                    onClick={() => setActiveTab('history')}
                    className={`flex items-center gap-2 px-4 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'history'
                        ? 'border-orange-500 text-orange-600 dark:text-orange-500'
                        : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-300'
                        }`}
                >
                    <History size={18} />
                    Lịch sử Cấp phát
                </button>
                <button
                    onClick={() => setActiveTab('inbound')}
                    className={`flex items-center gap-2 px-4 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'inbound'
                        ? 'border-emerald-500 text-emerald-600 dark:text-emerald-500'
                        : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-300'
                        }`}
                >
                    <Truck size={18} />
                    Lịch sử Nhập hàng
                </button>
                <button
                    onClick={() => setActiveTab('summary')}
                    className={`flex items-center gap-2 px-4 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'summary'
                        ? 'border-orange-500 text-orange-600 dark:text-orange-500'
                        : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-300'
                        }`}
                >
                    <BarChart3 size={18} />
                    Tồn kho Tổng hợp
                </button>
                <button
                    onClick={() => setActiveTab('allocation-stats')}
                    className={`flex items-center gap-2 px-4 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'allocation-stats'
                        ? 'border-blue-500 text-blue-600 dark:text-blue-500'
                        : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-300'
                        }`}
                >
                    <BarChart3 size={18} />
                    Thống kê Cấp phát
                </button>
            </div>

            {/* Content */}
            <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
                {activeTab === 'dashboard' && (
                    <LoanDashboard 
                        isInboundOpen={isInboundOpen} 
                        setIsInboundOpen={setIsInboundOpen}
                        stockSource={stockSource}
                    />
                )}
                {activeTab === 'history' && <LoanHistory />}
                {activeTab === 'inbound' && <SiteInboundHistory />}
                {activeTab === 'summary' && <SiteStockReport stockSource={stockSource} />}
                {activeTab === 'allocation-stats' && <AllocationStats />}
            </div>

            {isSettingsOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white dark:bg-zinc-900 rounded-3xl max-w-lg w-full shadow-2xl border border-stone-200 dark:border-zinc-800 overflow-hidden">
                        <div className="px-6 py-4 border-b border-stone-100 dark:border-zinc-800 flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400">
                                    <Settings2 size={18} />
                                </div>
                                <div>
                                    <h3 className="font-black text-stone-900 dark:text-white text-base">
                                        Cài đặt nguồn dữ liệu Cấp phát
                                    </h3>
                                    <p className="text-xs text-stone-500">
                                        Áp dụng riêng cho phân hệ {currentSystem.name}
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={() => setIsSettingsOpen(false)}
                                className="p-2 hover:bg-stone-100 dark:hover:bg-zinc-800 rounded-full transition-colors"
                            >
                                <X size={18} className="text-stone-400" />
                            </button>
                        </div>

                        <div className="p-6 space-y-4">
                            <p className="text-xs text-stone-500 dark:text-stone-400">
                                Danh mục sản phẩm luôn được lấy trực tiếp từ <strong>Quản lý sản phẩm</strong>. Chọn nguồn lấy số lượng tồn kho và đồng bộ khi cấp phát/hoàn trả:
                            </p>

                            <button
                                type="button"
                                onClick={() => setDraftSource('accounting')}
                                className={`w-full text-left p-4 rounded-2xl border-2 transition-all flex items-start gap-3 ${
                                    draftSource === 'accounting'
                                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-900/20'
                                        : 'border-stone-200 dark:border-zinc-700 hover:border-stone-300'
                                }`}
                            >
                                <div className={`p-2.5 rounded-xl mt-0.5 ${draftSource === 'accounting' ? 'bg-indigo-600 text-white' : 'bg-stone-100 dark:bg-zinc-800 text-stone-500'}`}>
                                    <Database size={18} />
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center justify-between">
                                        <span className="font-bold text-stone-900 dark:text-white text-sm">
                                            Kế toán (Xuất nhập tồn)
                                        </span>
                                        {draftSource === 'accounting' && <Check size={18} className="text-indigo-600" />}
                                    </div>
                                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 leading-relaxed">
                                        Lấy số lượng tồn từ báo cáo Xuất nhập tồn Kế toán (tự trừ tạm các lượt cấp phát đang chờ chốt). Trong ngày chỉ ghi Sổ Cấp Phát; cuối ngày bấm "Tạo phiếu Kế toán" để gom thành 1 phiếu PXK/PNK duy nhất.
                                    </p>
                                </div>
                            </button>

                            <button
                                type="button"
                                onClick={() => setDraftSource('lot')}
                                className={`w-full text-left p-4 rounded-2xl border-2 transition-all flex items-start gap-3 ${
                                    draftSource === 'lot'
                                        ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-900/20'
                                        : 'border-stone-200 dark:border-zinc-700 hover:border-stone-300'
                                }`}
                            >
                                <div className={`p-2.5 rounded-xl mt-0.5 ${draftSource === 'lot' ? 'bg-amber-600 text-white' : 'bg-stone-100 dark:bg-zinc-800 text-stone-500'}`}>
                                    <Boxes size={18} />
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center justify-between">
                                        <span className="font-bold text-stone-900 dark:text-white text-sm">
                                            Kho LOT (Quản lý kiện/lô)
                                        </span>
                                        {draftSource === 'lot' && <Check size={18} className="text-amber-600" />}
                                    </div>
                                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 leading-relaxed">
                                        Lấy số lượng tồn trực tiếp từ các LOT trong kho. Khi cấp phát/hoàn trả sẽ trừ và cộng trực tiếp vào từng LOT theo thứ tự FIFO.
                                    </p>
                                </div>
                            </button>
                        </div>

                        <div className="px-6 py-4 border-t border-stone-100 dark:border-zinc-800 flex justify-end gap-2 bg-stone-50/50 dark:bg-zinc-800/40">
                            <button
                                type="button"
                                onClick={() => setIsSettingsOpen(false)}
                                className="px-4 py-2 rounded-xl text-sm font-bold text-stone-500 hover:bg-stone-200/70 dark:hover:bg-zinc-700 transition-colors"
                            >
                                Hủy
                            </button>
                            <button
                                type="button"
                                disabled={savingSource}
                                onClick={handleSaveSource}
                                className="px-5 py-2 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md disabled:opacity-50 transition-all"
                            >
                                {savingSource ? 'Đang lưu...' : 'Lưu cài đặt'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <SiteDirectInboundModal 
                isOpen={isInboundOpen} 
                onClose={() => setIsInboundOpen(false)} 
                onSuccess={() => {
                    // Refresh dashboard if needed
                    window.location.reload()
                }}
            />
        </div>
    )
}
