'use client'

import React, { useEffect, useState, useMemo } from 'react'
import { Search, Loader2, Printer, Warehouse, ChevronDown, ChevronRight, Hash, FileSpreadsheet, HelpCircle, LayoutGrid, Package, Tag, MapPin, Layers, Boxes, Lock } from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { useSystem } from '@/contexts/SystemContext'
import { formatQuantityFull } from '@/lib/numberUtils'
import InventoryByLot from '@/components/inventory/InventoryByLot'
import InventoryByTag from '@/components/inventory/InventoryByTag'
import InventoryByProduction from '@/components/inventory/InventoryByProduction'
import InventoryReconciliation from '@/components/inventory/InventoryReconciliation'
import InventoryByCategory from '@/components/inventory/InventoryByCategory'
import MobileInventoryList from '@/components/inventory/MobileInventoryList'
import { usePrintCompanyInfo } from '@/hooks/usePrintCompanyInfo'
import { useInventoryByLot } from '@/components/inventory/by-lot/useInventoryByLot'
import { useUser } from '@/contexts/UserContext'
import HorizontalZoneFilter from '@/components/warehouse/HorizontalZoneFilter'
import InventoryByBoxLabel from '@/components/inventory/InventoryByBoxLabel'
import { SearchHelpModal } from '@/components/shared/SearchHelpModal'
import { ProductSearchInput } from '@/components/shared/ProductSearchInput'
import AccountingPeriodLockModal from '@/components/inventory/AccountingPeriodLockModal'
import { AccountingPeriod, formatDateVN } from '@/lib/accountingPeriodUtils'

// Types based on API response
interface InventoryItem {
    productCode: string
    productName: string
    internalCode?: string | null
    internalName?: string | null
    warehouse: string
    unit: string
    opening: number
    qtyIn: number
    qtyOut: number
    balance: number
    categoryName: string | null
    isUnconvertible?: boolean
    lotBalance?: number
    lotDiff?: number
    productId?: string
    lotBreakdown?: Array<{
        lotCode: string
        opening: number
        qtyIn: number
        qtyOut: number
        balance: number
    }>
}

interface Branch {
    id: string
    name: string
    is_default?: boolean
}

export default function InventoryPage() {
    const { systemType, hasModule } = useSystem()
    const { profile } = useUser()
    const { companyInfo, loading: loadingCompany } = usePrintCompanyInfo({
        orderCompanyId: profile?.company_id
    })

    const [activeTab, setActiveTab] = useState<'accounting' | 'category' | 'lot' | 'tags' | 'production' | 'reconciliation' | 'labels'>('accounting')
    const [items, setItems] = useState<InventoryItem[]>([])
    const [loading, setLoading] = useState(false)
    const [displayInternalCode, setDisplayInternalCode] = useState(false)
    const hasLotBalanceModule = hasModule('inventory_show_lot_balance')
    const hasAccountingPeriodLock = hasModule('accounting_period_lock')
    const hasAccountingBatchLot =
        hasModule('inbound_batch_lot') ||
        hasModule('outbound_batch_lot')
    const [showLotBalance, setShowLotBalance] = useState(true)
    const [expandedAccountingLots, setExpandedAccountingLots] = useState<Set<string>>(new Set())
    const [activePeriod, setActivePeriod] = useState<AccountingPeriod | null>(null)
    const [basePeriodUsed, setBasePeriodUsed] = useState<AccountingPeriod | null>(null)
    const [isPeriodModalOpen, setIsPeriodModalOpen] = useState(false)

    const toggleAccountingLotRow = (rowKey: string) => {
        setExpandedAccountingLots(prev => {
            const next = new Set(prev)
            if (next.has(rowKey)) next.delete(rowKey)
            else next.add(rowKey)
            return next
        })
    }

    // Branches
    const [branches, setBranches] = useState<Branch[]>([])
    const [selectedBranch, setSelectedBranch] = useState<string>('Tất cả')

    // Filters
    const [q, setQ] = useState('')
    const [dateFrom, setDateFrom] = useState('')
    const [dateTo, setDateTo] = useState('')
    const [units, setUnits] = useState<any[]>([])
    const [targetUnitId, setTargetUnitId] = useState<string | null>(null)
    const [categories, setCategories] = useState<any[]>([])
    const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([])
    const [products, setProducts] = useState<any[]>([])
    const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null)
    const [isHelpOpen, setIsHelpOpen] = useState(false)
    const [searchMode, setSearchMode] = useState<'all' | 'name' | 'code' | 'tag' | 'position' | 'category'>('all')

    const searchModes = [
        { id: 'all', label: 'Tổng hợp', icon: LayoutGrid, color: 'text-blue-600' },
        { id: 'name', label: 'Theo Tên', icon: Package, color: 'text-green-600' },
        { id: 'code', label: 'Theo Mã', icon: Hash, color: 'text-amber-600' },
        { id: 'tag', label: 'Mã phụ', icon: Tag, color: 'text-purple-600' },
        { id: 'position', label: 'Vị trí', icon: MapPin, color: 'text-red-600' },
        { id: 'category', label: 'Danh mục', icon: Layers, color: 'text-teal-600' },
    ] as const

    const currentMode = searchModes.find(m => m.id === searchMode) || searchModes[0]

    const [lockFilter, setLockFilter] = useState<'all' | 'unlocked' | 'locked'>('unlocked')
    const [positionFilter, setPositionFilter] = useState<'all' | 'has_position' | 'no_position'>('has_position')
    const [viewMode, setViewMode] = useState<'lot' | 'month'>('lot')

    const isLotTabActive = activeTab === 'lot' || activeTab === 'category'
    const [hasLoadedLotData, setHasLoadedLotData] = useState(false)

    useEffect(() => {
        if (isLotTabActive && !hasLoadedLotData) {
            setHasLoadedLotData(true)
        }
    }, [isLotTabActive, hasLoadedLotData])

    // LOT Hook for LOT and Category tabs (Lazy-loaded only when user enters LOT or Category tab)
    const lotHookData = useInventoryByLot(units || [], {
        searchTerm: q,
        searchMode: searchMode,
        selectedBranch: selectedBranch,
        selectedCategoryIds: selectedCategoryIds,
        targetUnitId: targetUnitId,
        selectedZoneId: selectedZoneId,
        lockFilter: lockFilter,
        positionFilter: positionFilter,
        viewMode: viewMode,
        dateFrom: dateFrom,
        dateTo: dateTo,
        enabled: hasLoadedLotData
    })

    // Load Branches
    useEffect(() => {
        async function fetchBranches() {
            const { data, error } = await supabase
                .from('branches')
                .select('id, name, is_default')
                .order('is_default', { ascending: false })
                .order('name')

            if (error) {
                console.error('Error fetching branches:', error)
            }
            if (data) {
                const branchList = data as Branch[]
                setBranches(branchList)
                const defaultBranch = branchList.find(b => b.is_default)
                if (defaultBranch) {
                    setSelectedBranch(defaultBranch.name)
                }
            }
        }
        fetchBranches()
    }, [])

    // Load Units của riêng phân hệ đang làm việc
    useEffect(() => {
        if (!systemType) return
        setTargetUnitId(null)
        async function fetchUnits() {
            const { data } = await (supabase.from('units') as any)
                .select('id, name')
                .eq('system_code', systemType)
                .eq('is_active', true)
                .order('name')
            if (data) setUnits(data)
        }
        fetchUnits()
    }, [systemType])

    // Load Categories
    useEffect(() => {
        if (!systemType) return
        async function fetchCategories() {
            const { data } = await supabase
                .from('categories')
                .select('id, name')
                .eq('system_type', systemType)
                .order('name')
            if (data) setCategories(data)
        }
        fetchCategories()
        setSelectedCategoryIds([]) // Reset selected categories when system changes

        async function fetchProducts() {
            let sysCode = (systemType || '').trim()
            if (sysCode === 'FROZEN') sysCode = 'KHO_DONG_LANH'
            else if (sysCode === 'DRY') sysCode = 'KHO_VAT_TU_BAO_BI'

            const { data } = await (supabase
                .from('products') as any)
                .select('id, sku, name, internal_name, internal_code, aliases, unit, category_id')
                .or(`system_code.eq.${sysCode},system_type.eq.${sysCode},system_type.eq.${systemType}`)
                .order('name')
            if (data) setProducts(data)
        }
        fetchProducts()
    }, [systemType])



    // Load Inventory Data
    const loadInventory = async () => {
        setLoading(true)
        try {
            const params = new URLSearchParams()
            if (q) params.set('q', q)
            if (searchMode) params.set('searchMode', searchMode)
            if (dateFrom) params.set('dateFrom', dateFrom)
            if (dateTo) params.set('dateTo', dateTo)
            if (selectedBranch) params.set('warehouse', selectedBranch)
            if (systemType) params.set('systemType', systemType)
            if (targetUnitId) params.set('targetUnitId', targetUnitId)
            if (selectedCategoryIds.length > 0) {
                params.set('categoryIds', selectedCategoryIds.join(','))
            }

            const res = await fetch(`/api/inventory?${params.toString()}`)
            const data = await res.json()

            if (data.ok && Array.isArray(data.items)) {
                setItems(data.items)
                setActivePeriod(data.activePeriod || null)
                setBasePeriodUsed(data.basePeriodUsed || null)
            } else {
                setItems([])
                setActivePeriod(null)
                setBasePeriodUsed(null)
            }
        } catch (error) {
            console.error('Failed to load inventory', error)
            setItems([])
        } finally {
            setLoading(false)
        }
    }

    // Reload when filters change (debounce search)
    useEffect(() => {
        const timer = setTimeout(() => {
            if (activeTab === 'accounting' && selectedBranch) {
                loadInventory()
            }
        }, 300)
        return () => clearTimeout(timer)
    }, [q, searchMode, dateFrom, dateTo, activeTab, selectedBranch, systemType, targetUnitId, selectedCategoryIds])

    // Calculate Totals
    const totals = useMemo(() => {
        return items.reduce((acc, item) => ({
            opening: acc.opening + item.opening,
            qtyIn: acc.qtyIn + item.qtyIn,
            qtyOut: acc.qtyOut + item.qtyOut,
            balance: acc.balance + item.balance,
            lotBalance: acc.lotBalance + (item.lotBalance || 0)
        }), { opening: 0, qtyIn: 0, qtyOut: 0, balance: 0, lotBalance: 0 })
    }, [items])

    // Gom nhóm tồn kho kế toán theo Danh mục (hiển thị tiêu đề lớn giống báo cáo Excel)
    const groupedAccountingCategories = useMemo(() => {
        const UNCATEGORIZED = 'Chưa phân loại'
        const groupMap = new Map<string, {
            categoryName: string
            entries: Array<{ item: InventoryItem; origIdx: number }>
            opening: number
            qtyIn: number
            qtyOut: number
            balance: number
            lotBalance: number
            totalKg: number
        }>()

        items.forEach((item, origIdx) => {
            const catName = (item.categoryName || '').trim() || UNCATEGORIZED
            if (!groupMap.has(catName)) {
                groupMap.set(catName, {
                    categoryName: catName,
                    entries: [],
                    opening: 0,
                    qtyIn: 0,
                    qtyOut: 0,
                    balance: 0,
                    lotBalance: 0,
                    totalKg: 0,
                })
            }
            const g = groupMap.get(catName)!
            g.entries.push({ item, origIdx })
            g.opening += item.opening || 0
            g.qtyIn += item.qtyIn || 0
            g.qtyOut += item.qtyOut || 0
            g.balance += item.balance || 0
            g.lotBalance += item.lotBalance || 0
            g.totalKg += (item as any).kg || 0
        })

        return Array.from(groupMap.values()).sort((a, b) => {
            if (a.categoryName === UNCATEGORIZED && b.categoryName !== UNCATEGORIZED) return 1
            if (b.categoryName === UNCATEGORIZED && a.categoryName !== UNCATEGORIZED) return -1
            return a.categoryName.localeCompare(b.categoryName, 'vi')
        })
    }, [items])

    return (
        <div className="h-full flex flex-col space-y-4 p-4 md:p-8 pt-6">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-100">Kho hàng</h2>
                    <p className="text-stone-500 dark:text-stone-400">Quản lý nhập xuất tồn kho</p>
                </div>
            </div>

            {/* Tabs Navigation */}
            <div className="border-b border-stone-200 dark:border-stone-800 overflow-x-auto">
                <nav className="-mb-px flex space-x-4 md:space-x-8 min-w-max px-1" aria-label="Tabs">
                    {[
                        { id: 'accounting', name: 'Tồn kho kế toán' },
                        { id: 'category', name: 'Tồn theo danh mục' },
                        { id: 'lot', name: 'Tồn kho theo LOT' },
                        { id: 'tags', name: 'Tồn theo Mã phụ' },
                        // Module bật/tắt theo phân hệ: Cài đặt phân hệ → Tính năng → "Tồn theo Lệnh sản xuất"
                        ...(hasModule('report_inventory_by_production') ? [{ id: 'production', name: 'Tồn theo Lệnh SX' }] : []),
                        { id: 'labels', name: 'Tồn theo Tem nhãn' },
                        { id: 'reconciliation', name: 'Đối chiếu' },
                    ].map((tab) => (
                        <button
                            key={tab.id}
                            onClick={() => setActiveTab(tab.id as any)}
                            className={`
                                py-3 md:py-4 px-1 border-b-2 font-medium text-sm whitespace-nowrap transition-colors
                                ${activeTab === tab.id
                                    ? 'border-orange-500 text-orange-600 dark:text-orange-500'
                                    : 'border-transparent text-stone-500 hover:text-stone-700 hover:border-stone-300 cursor-pointer'
                                }
                            `}
                        >
                            {tab.name}
                        </button>
                    ))}
                </nav>
            </div>

            {/* Global Filters - Visible for Accounting, Category, Lot tabs */}
            {(activeTab === 'accounting' || activeTab === 'category' || activeTab === 'lot' || activeTab === 'production' || activeTab === 'labels') && (
                <div className="flex flex-col gap-4 bg-white dark:bg-stone-900 p-4 rounded-lg border border-stone-200 dark:border-stone-800 shadow-sm">
                    {/* Row 1: Search - Full Width */}
                    <div className="w-full">
                        <label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-1 block flex items-center gap-1">
                            Tìm kiếm
                            <button
                                onClick={() => setIsHelpOpen(true)}
                                className="p-1 text-orange-500 hover:text-orange-600 transition-colors"
                                title="Hướng dẫn tìm kiếm"
                            >
                                <HelpCircle size={14} />
                            </button>
                        </label>
                        <div className="flex gap-2">
                            <div className="relative min-w-[130px]">
                                <currentMode.icon size={16} className={`absolute left-3 top-1/2 -translate-y-1/2 ${currentMode.color}`} />
                                <select
                                    value={searchMode}
                                    onChange={(e) => setSearchMode(e.target.value as any)}
                                    className="w-full pl-9 pr-10 py-2 text-sm border border-stone-300 dark:border-stone-700 rounded-md bg-stone-50 dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors appearance-none focus:outline-none focus:ring-2 focus:ring-orange-500 cursor-pointer"
                                >
                                    {searchModes.map((mode) => (
                                        <option key={mode.id} value={mode.id}>
                                            {mode.label}
                                        </option>
                                    ))}
                                </select>
                                <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                            </div>

                            <ProductSearchInput
                                value={q}
                                onChange={setQ}
                                products={products}
                                searchMode={searchMode}
                                placeholder={`Tìm ${currentMode.label.toLowerCase()}... (hỗ trợ viết tắt, SKU; dùng ; để tìm nhiều, & để kết hợp)`}
                                theme="orange"
                                className="flex-1"
                                inputClassName="py-2 pl-9 bg-transparent rounded-md border-stone-300 dark:border-stone-700 text-sm focus:ring-orange-500"
                                iconSize={16}
                            />
                        </div>
                    </div>

                    {/* Row 2: Warehouse, Dates, Units & Actions */}
                    <div className="flex flex-wrap gap-4 items-end">
                        {/* Branch */}
                        <div className="flex-1 min-w-[180px] max-w-xs">
                            <label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-1 block">Chi nhánh / Kho</label>
                            <div className="relative">
                                <Warehouse className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
                                <select
                                    value={selectedBranch}
                                    onChange={e => setSelectedBranch(e.target.value)}
                                    className="w-full pl-9 pr-10 py-2 text-sm border border-stone-300 dark:border-stone-700 rounded-md bg-stone-50 dark:bg-stone-800/50 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors focus:outline-none focus:ring-2 focus:ring-orange-500 appearance-none cursor-pointer"
                                >
                                    <option value="Tất cả">Tất cả chi nhánh</option>
                                    {branches.map(b => (
                                        <option key={b.id} value={b.name}>{b.name}</option>
                                    ))}
                                </select>
                                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400 pointer-events-none" />
                            </div>
                        </div>

                        {/* Lock Filter */}
                        {(activeTab === 'lot' || activeTab === 'category') && (
                            <div className="flex-1 min-w-[160px] max-w-xs">
                                <label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-1 block">Trạng thái khóa</label>
                                <div className="relative">
                                    <select
                                        value={lockFilter}
                                        onChange={e => setLockFilter(e.target.value as any)}
                                        className="w-full pr-10 pl-3 py-2 text-sm border border-stone-300 dark:border-stone-700 rounded-md bg-stone-50 dark:bg-stone-800/50 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors focus:outline-none focus:ring-2 focus:ring-orange-500 appearance-none cursor-pointer"
                                    >
                                        <option value="all">Tất cả LOT</option>
                                        <option value="unlocked">Chưa khóa (Hoạt động)</option>
                                        <option value="locked">Đã khóa</option>
                                    </select>
                                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400 pointer-events-none" />
                                </div>
                            </div>
                        )}

                        {/* Position Filter (Chỉ tính LOT đã có vị trí) */}
                        {(activeTab === 'lot' || activeTab === 'category') && (
                            <div className="flex-1 min-w-[190px] max-w-xs">
                                <label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-1 flex items-center gap-1">
                                    <MapPin size={14} className="text-orange-500" />
                                    Vị trí lưu kho
                                </label>
                                <div className="relative">
                                    <select
                                        value={positionFilter}
                                        onChange={e => setPositionFilter(e.target.value as any)}
                                        className="w-full pr-10 pl-3 py-2 text-sm border border-stone-300 dark:border-stone-700 rounded-md bg-stone-50 dark:bg-stone-800/50 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors focus:outline-none focus:ring-2 focus:ring-orange-500 appearance-none cursor-pointer font-medium text-stone-800 dark:text-stone-200"
                                    >
                                        <option value="has_position">📍 Chỉ LOT đã có vị trí (Mặc định)</option>
                                        <option value="all">Tất cả LOT</option>
                                        <option value="no_position">⚠️ Chỉ LOT chưa có vị trí</option>
                                    </select>
                                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400 pointer-events-none" />
                                </div>
                            </div>
                        )}

                        {/* View Mode Filter */}
                        {activeTab === 'lot' && (
                            <div className="flex-1 min-w-[170px] max-w-xs">
                                <label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-1 block">Kiểu hiển thị</label>
                                <div className="relative">
                                    <select
                                        value={viewMode}
                                        onChange={e => setViewMode(e.target.value as any)}
                                        className="w-full pr-10 pl-3 py-2 text-sm border border-stone-300 dark:border-stone-700 rounded-md bg-stone-50 dark:bg-stone-800/50 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors focus:outline-none focus:ring-2 focus:ring-orange-500 appearance-none cursor-pointer"
                                    >
                                        <option value="lot">Mặc định (Theo Lot)</option>
                                        <option value="month">Theo Tháng sản xuất</option>
                                    </select>
                                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400 pointer-events-none" />
                                </div>
                            </div>
                        )}

                        {/* Dates */}
                        <div className="flex flex-wrap gap-2 flex-1 min-w-[280px] max-w-md">
                            <div className="flex-1 min-w-[130px]">
                                <label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-1 block">
                                    {activeTab !== 'accounting' ? 'Từ ngày nhập' : 'Từ ngày'}
                                </label>
                                <input
                                    type="date"
                                    value={dateFrom}
                                    onChange={e => setDateFrom(e.target.value)}
                                    className="w-full px-3 py-2 text-sm border border-stone-300 dark:border-stone-700 rounded-md bg-stone-50 dark:bg-stone-800/50 focus:outline-none focus:ring-2 focus:ring-orange-500"
                                />
                            </div>
                            <div className="flex-1 min-w-[130px]">
                                <label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-1 block">
                                    {activeTab !== 'accounting' ? 'Đến ngày nhập' : 'Đến ngày'}
                                </label>
                                <input
                                    type="date"
                                    value={dateTo}
                                    onChange={e => setDateTo(e.target.value)}
                                    className="w-full px-3 py-2 text-sm border border-stone-300 dark:border-stone-700 rounded-md bg-stone-50 dark:bg-stone-800/50 focus:outline-none focus:ring-2 focus:ring-orange-500"
                                />
                            </div>
                        </div>

                        {/* Unit & Actions */}
                        <div className="flex items-end gap-3 flex-wrap">
                            <div className="min-w-[140px]">
                                <label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-1 block">Quy đổi</label>
                                <div className="relative">
                                    <select
                                        value={targetUnitId || ''}
                                        onChange={e => setTargetUnitId(e.target.value || null)}
                                        className="w-full pr-8 pl-3 py-2 text-sm border border-stone-300 dark:border-stone-700 rounded-md bg-stone-50 dark:bg-stone-800/50 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors focus:outline-none focus:ring-2 focus:ring-orange-500 appearance-none cursor-pointer"
                                    >
                                        <option value="">Đơn vị gốc</option>
                                        {units.map(u => (
                                            <option key={u.id} value={u.id}>{u.name}</option>
                                        ))}
                                    </select>
                                    <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400 pointer-events-none" />
                                </div>
                            </div>

                            <div className="flex gap-2">
                                {hasLotBalanceModule && (
                                    <button
                                        onClick={() => setShowLotBalance(!showLotBalance)}
                                        className={`p-2 border border-stone-300 dark:border-stone-700 rounded-md transition-all flex items-center justify-center ${showLotBalance ? 'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400 border-purple-200 dark:border-purple-800' : 'text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200 active:scale-95'}`}
                                        title={showLotBalance ? "Đang hiện cột Tồn kho theo LOT (bấm để ẩn)" : "Hiện cột Tồn kho theo LOT"}
                                    >
                                        <Boxes className="w-5 h-4" />
                                    </button>
                                )}
                                <button
                                    onClick={() => setDisplayInternalCode(!displayInternalCode)}
                                    className={`p-2 border border-stone-300 dark:border-stone-700 rounded-md transition-all flex items-center justify-center ${displayInternalCode ? 'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400 border-purple-200 dark:border-purple-800' : 'text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200 active:scale-95'}`}
                                    title={displayInternalCode ? "Đang hiển thị mã nội bộ" : "Hiển thị mã nội bộ"}
                                >
                                    <Hash className="w-5 h-4" />
                                </button>
                                <button
                                    onClick={async () => {
                                        if (loadingCompany) return
                                        const params = new URLSearchParams()
                                        params.set('type', activeTab)
                                        params.set('export', 'excel')
                                        if (systemType) params.set('systemType', systemType)
                                        if (dateFrom) params.set('dateFrom', dateFrom)
                                        if (dateTo) params.set('dateTo', dateTo)
                                        if (selectedBranch && selectedBranch !== 'Tất cả') params.set('warehouse', selectedBranch)
                                        if (q) params.set('search', q)
                                        if (searchMode) params.set('searchMode', searchMode)
                                        if (selectedZoneId) params.set('zoneId', selectedZoneId)
                                        if (targetUnitId) params.set('targetUnitId', targetUnitId)
                                        if (selectedCategoryIds.length > 0) params.set('categoryIds', selectedCategoryIds.join(','))
                                        if (displayInternalCode) params.set('internalCode', 'true')
                                        if (activeTab === 'lot' && viewMode) params.set('viewMode', viewMode)
                                        if ((activeTab === 'lot' || activeTab === 'category') && lockFilter) {
                                            params.set('lockFilter', lockFilter)
                                        }
                                        if ((activeTab === 'lot' || activeTab === 'category') && positionFilter) {
                                            params.set('positionFilter', positionFilter)
                                        }
                                        const { data: { session } } = await supabase.auth.getSession()
                                        if (session?.access_token) params.set('token', session.access_token)
                                        if (companyInfo) {
                                            if (companyInfo.name) params.set('cmp_name', companyInfo.name)
                                            if (companyInfo.address) params.set('cmp_address', companyInfo.address)
                                            if (companyInfo.phone) params.set('cmp_phone', companyInfo.phone)
                                            if (companyInfo.email) params.set('cmp_email', companyInfo.email)
                                            if (companyInfo.logo_url) params.set('cmp_logo', companyInfo.logo_url)
                                            if (companyInfo.short_name) params.set('cmp_short', companyInfo.short_name)
                                        }
                                        window.open(`/print/inventory?${params.toString()}`, '_blank')
                                    }}
                                    disabled={loadingCompany}
                                    className={`p-2 border border-stone-300 dark:border-stone-700 rounded-md transition-all ${loadingCompany ? 'opacity-50 cursor-wait bg-stone-100' : 'text-orange-600 hover:text-orange-700 dark:text-orange-400 dark:hover:text-orange-300 active:scale-95'}`}
                                    title="Xuất Excel"
                                >
                                    <FileSpreadsheet className="w-5 h-4" />
                                </button>
                                <button
                                    onClick={async () => {
                                        if (loadingCompany) return
                                        const params = new URLSearchParams()
                                        params.set('type', activeTab)
                                        if (systemType) params.set('systemType', systemType)
                                        if (dateFrom) params.set('dateFrom', dateFrom)
                                        if (dateTo) params.set('dateTo', dateTo)
                                        if (selectedBranch && selectedBranch !== 'Tất cả') params.set('warehouse', selectedBranch)
                                        if (q) params.set('search', q)
                                        if (searchMode) params.set('searchMode', searchMode)
                                        if (selectedZoneId) params.set('zoneId', selectedZoneId)
                                        if (targetUnitId) params.set('targetUnitId', targetUnitId)
                                        if (selectedCategoryIds.length > 0) params.set('categoryIds', selectedCategoryIds.join(','))
                                        if (displayInternalCode) params.set('internalCode', 'true')
                                        if (activeTab === 'lot' && viewMode) params.set('viewMode', viewMode)
                                        if ((activeTab === 'lot' || activeTab === 'category') && lockFilter) {
                                            params.set('lockFilter', lockFilter)
                                        }
                                        if ((activeTab === 'lot' || activeTab === 'category') && positionFilter) {
                                            params.set('positionFilter', positionFilter)
                                        }
                                        const { data: { session } } = await supabase.auth.getSession()
                                        if (session?.access_token) params.set('token', session.access_token)
                                        if (companyInfo) {
                                            if (companyInfo.name) params.set('cmp_name', companyInfo.name)
                                            if (companyInfo.address) params.set('cmp_address', companyInfo.address)
                                            if (companyInfo.phone) params.set('cmp_phone', companyInfo.phone)
                                            if (companyInfo.email) params.set('cmp_email', companyInfo.email)
                                            if (companyInfo.logo_url) params.set('cmp_logo', companyInfo.logo_url)
                                            if (companyInfo.short_name) params.set('cmp_short', companyInfo.short_name)
                                        }
                                        window.open(`/print/inventory?${params.toString()}`, '_blank')
                                    }}
                                    disabled={loadingCompany}
                                    className={`p-2 border border-stone-300 dark:border-stone-700 rounded-md transition-all ${loadingCompany ? 'opacity-50 cursor-wait bg-stone-100' : 'text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200 active:scale-95'}`}
                                    title="In báo cáo"
                                >
                                    <Printer className="w-5 h-4" />
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Row 2: Category Multi-select (Full Width) */}
                    <div className="w-full">
                        <label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-1 block">
                            Danh mục
                        </label>
                        <div className="relative group min-h-[42px] w-full border border-stone-300 dark:border-stone-700 rounded-md bg-transparent focus-within:ring-2 focus-within:ring-orange-500 transition-all flex flex-wrap gap-2 p-2">
                            {selectedCategoryIds.length === 0 && (
                                <span className="text-stone-400 text-sm px-2 py-1 italic">Tất cả danh mục sản phẩm (hoặc chọn bên dưới)</span>
                            )}
                            {selectedCategoryIds.map(id => {
                                const cat = categories.find(c => c.id === id)
                                return (
                                    <span key={id} className="relative z-20 bg-orange-50 dark:bg-orange-900/20 text-orange-700 dark:text-orange-400 text-xs pl-2.5 pr-1.5 py-1 rounded-full border border-orange-200 dark:border-orange-800/50 flex items-center gap-1.5 group/chip hover:bg-orange-100 dark:hover:bg-orange-900/40 transition-colors">
                                        {cat?.name || id}
                                        <button 
                                            onClick={(e) => {
                                                e.stopPropagation()
                                                e.preventDefault()
                                                setSelectedCategoryIds(prev => prev.filter(x => x !== id))
                                            }}
                                            className="w-4 h-4 rounded-full flex items-center justify-center hover:bg-orange-200 dark:hover:bg-orange-800 text-orange-400 hover:text-orange-800 dark:hover:text-orange-100 transition-colors font-bold cursor-pointer"
                                        >
                                            ×
                                        </button>
                                    </span>
                                )
                            })}
                            
                            <div className="relative flex-1 min-w-[120px]">
                                <select
                                    className="opacity-0 absolute inset-0 w-full h-full cursor-pointer z-10"
                                    onChange={(e) => {
                                        const val = e.target.value
                                        if (val && !selectedCategoryIds.includes(val)) {
                                            setSelectedCategoryIds(prev => [...prev, val])
                                        }
                                        e.target.value = ""
                                    }}
                                >
                                    <option value="">+ Thêm danh mục...</option>
                                    {categories.map(c => (
                                        <option key={c.id} value={c.id}>{c.name}</option>
                                    ))}
                                </select>
                                <div className="text-sm text-orange-500 py-1 px-2 flex items-center gap-1 pointer-events-none">
                                    <span className="text-lg">+</span> Thêm...
                                </div>
                            </div>
                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400 pointer-events-none group-focus-within:text-orange-500 transition-colors" />
                        </div>
                    </div>

                    {/* Row 3: Zone selector (Only for LOT tab) */}
                    {activeTab === 'lot' && (
                        <div className="w-full pt-2 border-t border-stone-100 dark:border-stone-800">
                            <label className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2 block">
                                Khu vực / Dãy hàng
                            </label>
                            <HorizontalZoneFilter
                                selectedZoneId={selectedZoneId}
                                onZoneSelect={setSelectedZoneId}
                                zones={lotHookData.allZones}
                                showSearch={false}
                                variant="subtle"
                                compact={true}
                            />
                        </div>
                    )}
                </div>
            )}

            {/* Main Content Area */}
            <div className="flex-1 overflow-hidden">
                {activeTab === 'accounting' && (
                    <div className="h-full space-y-4 overflow-y-auto">
                        {hasAccountingPeriodLock && (
                            <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg border text-xs ${
                                activePeriod
                                    ? 'bg-amber-50/80 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                                    : 'bg-stone-50 dark:bg-stone-900 border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-400'
                            }`}>
                                <div className="flex flex-wrap items-center gap-2">
                                    <Lock className={`w-4 h-4 shrink-0 ${activePeriod ? 'text-amber-600 dark:text-amber-400' : 'text-stone-400'}`} />
                                    {activePeriod ? (
                                        <span>
                                            <strong>Đã khóa sổ đến hết {formatDateVN(activePeriod.closing_date)}</strong> ({activePeriod.name})
                                            {basePeriodUsed && (
                                                <span className="ml-1.5 text-amber-700 dark:text-amber-300">
                                                    • Tồn đầu kỳ đang lấy từ chốt sổ {formatDateVN(basePeriodUsed.closing_date)}
                                                </span>
                                            )}
                                        </span>
                                    ) : (
                                        <span>Chưa khóa sổ kế toán cho phân hệ này — các phiếu cũ vẫn có thể bị chỉnh sửa.</span>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsPeriodModalOpen(true)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-stone-800 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700 shadow-2xs transition-colors cursor-pointer"
                                >
                                    <Lock className="w-3.5 h-3.5" />
                                    <span>{activePeriod ? 'Quản lý khóa sổ' : 'Khóa sổ & Chốt tồn đầu kỳ'}</span>
                                </button>
                            </div>
                        )}

                        {loading ? (
                            <div className="p-8 text-center text-stone-500 bg-white dark:bg-stone-900 rounded-lg border border-stone-200 dark:border-stone-800">
                                <div className="flex items-center justify-center gap-2">
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>Đang tải dữ liệu...</span>
                                </div>
                            </div>
                        ) : (
                            <>
                                <div className="md:hidden">
                                    <MobileInventoryList
                                        items={items}
                                        showLotBalance={hasLotBalanceModule && showLotBalance}
                                        showBatchLots={hasAccountingBatchLot}
                                    />
                                </div>

                                {hasAccountingBatchLot && items.some(it => (it.lotBreakdown?.length || 0) > 0) && (
                                    <div className="hidden md:flex items-center justify-end">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const lotKeys = items
                                                    .map((it, i) => ((it.lotBreakdown?.length || 0) > 0 ? `${it.productId || it.productCode}_${it.warehouse}_${it.unit}_${i}` : null))
                                                    .filter((k): k is string => Boolean(k))
                                                if (expandedAccountingLots.size >= lotKeys.length) {
                                                    setExpandedAccountingLots(new Set())
                                                } else {
                                                    setExpandedAccountingLots(new Set(lotKeys))
                                                }
                                            }}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-violet-50 hover:bg-violet-100 dark:bg-violet-950/40 dark:hover:bg-violet-900/50 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800 transition"
                                        >
                                            <Layers className="w-3.5 h-3.5" />
                                            <span>
                                                {expandedAccountingLots.size > 0 ? 'Thu gọn chi tiết Số Lô' : 'Mở tất cả chi tiết Số Lô'}
                                            </span>
                                        </button>
                                    </div>
                                )}

                                <div className="hidden md:block rounded-md border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 shadow-sm overflow-hidden">
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm text-left">
                                            <thead className="bg-stone-50 dark:bg-stone-800/50 text-stone-500 dark:text-stone-400 font-medium">
                                                <tr>
                                                    <th className="px-4 py-3">Kho</th>
                                                    <th className="px-4 py-3">Mã SP</th>
                                                    <th className="px-4 py-3">Tên sản phẩm</th>
                                                    <th className="px-4 py-3 text-right">Tồn đầu</th>
                                                    <th className="px-4 py-3 text-right">Nhập</th>
                                                    <th className="px-4 py-3 text-right">Xuất</th>
                                                    <th className="px-4 py-3 text-right">Tồn cuối</th>
                                                    {hasLotBalanceModule && showLotBalance && (
                                                        <th className="px-4 py-3 text-right bg-purple-50/50 dark:bg-purple-950/20 text-purple-700 dark:text-purple-300 font-bold">
                                                            Tồn LOT
                                                        </th>
                                                    )}
                                                    <th className="px-4 py-3 text-center">ĐVT</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
                                                {items.length === 0 ? (
                                                    <tr>
                                                        <td colSpan={hasLotBalanceModule && showLotBalance ? 9 : 8} className="px-4 py-8 text-center text-stone-500">
                                                            Không có dữ liệu tồn kho trong giai đoạn này.
                                                        </td>
                                                    </tr>
                                                ) : (
                                                    <>
                                                        {groupedAccountingCategories.map((group) => (
                                                            <React.Fragment key={`cat_${group.categoryName}`}>
                                                                {/* Tiêu đề lớn của Danh mục giống báo cáo Excel */}
                                                                <tr className="bg-amber-50/90 dark:bg-amber-950/35 border-y-2 border-amber-200/80 dark:border-amber-800/60">
                                                                    <td colSpan={3} className="px-4 py-3">
                                                                        <div className="flex items-center gap-2.5 flex-wrap">
                                                                            <span className="text-sm font-extrabold uppercase tracking-wide text-amber-950 dark:text-amber-200">
                                                                                DANH MỤC: {group.categoryName}
                                                                            </span>
                                                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-200/70 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 tabular-nums">
                                                                                {group.entries.length} dòng
                                                                            </span>
                                                                        </div>
                                                                    </td>
                                                                    <td className="px-4 py-3 text-right tabular-nums text-xs font-bold text-amber-900/80 dark:text-amber-200/80">
                                                                        {formatQuantityFull(group.opening)}
                                                                    </td>
                                                                    <td className="px-4 py-3 text-right tabular-nums text-xs font-bold text-emerald-700 dark:text-emerald-400">
                                                                        +{formatQuantityFull(group.qtyIn)}
                                                                    </td>
                                                                    <td className="px-4 py-3 text-right tabular-nums text-xs font-bold text-rose-700 dark:text-rose-400">
                                                                        -{formatQuantityFull(group.qtyOut)}
                                                                    </td>
                                                                    <td className="px-4 py-3 text-right tabular-nums text-sm font-extrabold text-amber-950 dark:text-amber-100">
                                                                        {formatQuantityFull(group.balance)}
                                                                    </td>
                                                                    {hasLotBalanceModule && showLotBalance && (
                                                                        <td className="px-4 py-3 text-right tabular-nums text-xs font-extrabold text-purple-800 dark:text-purple-300 bg-purple-100/40 dark:bg-purple-950/25">
                                                                            {formatQuantityFull(group.lotBalance)}
                                                                        </td>
                                                                    )}
                                                                    <td className="px-4 py-3 text-center whitespace-nowrap">
                                                                        {group.totalKg > 0 && (
                                                                            <span className="text-[11px] font-bold italic text-amber-900 dark:text-amber-200 tabular-nums">
                                                                                Tổng KG: {formatQuantityFull(group.totalKg)}
                                                                            </span>
                                                                        )}
                                                                    </td>
                                                                </tr>

                                                                {group.entries.map(({ item, origIdx }) => {
                                                                    const displayCode = displayInternalCode && item.internalCode ? item.internalCode : item.productCode || 'N/A'
                                                                    const displayName = displayInternalCode && item.internalName ? item.internalName : item.productName
                                                                    const rowKey = `${item.productId || item.productCode}_${item.warehouse}_${item.unit}_${origIdx}`
                                                                    const lotList = hasAccountingBatchLot ? (item.lotBreakdown || []) : []
                                                                    const hasLots = lotList.length > 0
                                                                    const isExpanded = hasLots && expandedAccountingLots.has(rowKey)

                                                                    return (
                                                                        <React.Fragment key={rowKey}>
                                                                            <tr
                                                                                onClick={hasLots ? () => toggleAccountingLotRow(rowKey) : undefined}
                                                                                className={`hover:bg-stone-50 dark:hover:bg-stone-800/50 transition-colors ${
                                                                                    hasLots ? 'cursor-pointer' : ''
                                                                                } ${
                                                                                    isExpanded ? 'bg-violet-50/40 dark:bg-violet-950/20 border-l-2 border-l-violet-500' : ''
                                                                                } ${item.isUnconvertible ? 'bg-orange-50 dark:bg-orange-950/20' : ''}`}
                                                                            >
                                                                                <td className="px-4 py-3 text-stone-600 dark:text-stone-400">{item.warehouse}</td>
                                                                                <td className="px-4 py-3 font-mono text-stone-600 dark:text-stone-400">
                                                                                    <div className="inline-flex items-center gap-1.5">
                                                                                        <span>{displayCode}</span>
                                                                                        {hasLots && (
                                                                                            <button
                                                                                                type="button"
                                                                                                onClick={e => {
                                                                                                    e.stopPropagation()
                                                                                                    toggleAccountingLotRow(rowKey)
                                                                                                }}
                                                                                                title="Xem tồn kho chi tiết theo từng Số Lô"
                                                                                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-violet-600 hover:bg-violet-700 text-white text-[10px] font-bold transition"
                                                                                            >
                                                                                                {isExpanded ? (
                                                                                                    <ChevronDown className="w-3 h-3" />
                                                                                                ) : (
                                                                                                    <ChevronRight className="w-3 h-3" />
                                                                                                )}
                                                                                                <span>{lotList.length}</span>
                                                                                            </button>
                                                                                        )}
                                                                                    </div>
                                                                                </td>
                                                                                <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                                                                                    <div className="flex items-center gap-2 flex-wrap">
                                                                                        <span>{displayName}</span>
                                                                                        {item.isUnconvertible && (
                                                                                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-100 text-orange-600 border border-orange-200">
                                                                                                Chưa thể quy đổi
                                                                                            </span>
                                                                                        )}
                                                                                    </div>
                                                                                </td>
                                                                                <td className="px-4 py-3 text-right tabular-nums text-stone-600">{formatQuantityFull(item.opening)}</td>
                                                                                <td className="px-4 py-3 text-right tabular-nums text-emerald-600 font-medium">+{formatQuantityFull(item.qtyIn)}</td>
                                                                                <td className="px-4 py-3 text-right tabular-nums text-rose-600 font-medium">-{formatQuantityFull(item.qtyOut)}</td>
                                                                                <td className="px-4 py-3 text-right tabular-nums font-bold text-stone-900 dark:text-stone-100">{formatQuantityFull(item.balance)}</td>
                                                                                {hasLotBalanceModule && showLotBalance && (
                                                                                    <td className={`px-4 py-3 text-right tabular-nums font-bold bg-purple-50/30 dark:bg-purple-950/10 ${
                                                                                        Math.abs(item.lotDiff !== undefined ? item.lotDiff : ((item.lotBalance || 0) - item.balance)) >= 0.001
                                                                                            ? 'text-red-600 dark:text-red-400 font-black'
                                                                                            : 'text-purple-700 dark:text-purple-300'
                                                                                    }`}>
                                                                                        {formatQuantityFull(item.lotBalance || 0)}
                                                                                        {Math.abs(item.lotDiff !== undefined ? item.lotDiff : ((item.lotBalance || 0) - item.balance)) >= 0.001 && (
                                                                                            <span className="block text-[10px] font-normal text-red-500">
                                                                                                (Lệch: {formatQuantityFull(item.lotDiff !== undefined ? item.lotDiff : ((item.lotBalance || 0) - item.balance))})
                                                                                            </span>
                                                                                        )}
                                                                                    </td>
                                                                                )}
                                                                                <td className="px-4 py-3 text-center text-stone-500">{item.unit}</td>
                                                                            </tr>

                                                                            {isExpanded && lotList.map((lb, lbIdx) => (
                                                                                <tr
                                                                                    key={`${rowKey}_lot_${lbIdx}`}
                                                                                    className="bg-violet-50/20 dark:bg-violet-950/10 border-l-2 border-l-violet-300 dark:border-l-violet-800 text-xs"
                                                                                >
                                                                                    <td className="px-4 py-2 text-right text-stone-400">↳</td>
                                                                                    <td colSpan={2} className="px-4 py-2">
                                                                                        <div className="inline-flex items-center gap-1.5">
                                                                                            {lb.lotCode ? (
                                                                                                <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/50 font-mono text-[11px] font-bold text-violet-700 dark:text-violet-300">
                                                                                                    Lô: {lb.lotCode}
                                                                                                </span>
                                                                                            ) : (
                                                                                                <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-[11px] italic text-stone-500">
                                                                                                    Chưa gắn số lô
                                                                                                </span>
                                                                                            )}
                                                                                        </div>
                                                                                    </td>
                                                                                    <td className="px-4 py-2 text-right tabular-nums text-stone-500">{formatQuantityFull(lb.opening)}</td>
                                                                                    <td className="px-4 py-2 text-right tabular-nums text-emerald-600 font-semibold">+{formatQuantityFull(lb.qtyIn)}</td>
                                                                                    <td className="px-4 py-2 text-right tabular-nums text-rose-600 font-semibold">-{formatQuantityFull(lb.qtyOut)}</td>
                                                                                    <td className="px-4 py-2 text-right tabular-nums font-bold text-stone-800 dark:text-stone-100">{formatQuantityFull(lb.balance)}</td>
                                                                                    {hasLotBalanceModule && showLotBalance && (
                                                                                        <td className="px-4 py-2 text-right text-stone-400">—</td>
                                                                                    )}
                                                                                    <td className="px-4 py-2 text-center text-stone-500">{item.unit}</td>
                                                                                </tr>
                                                                            ))}
                                                                        </React.Fragment>
                                                                    )
                                                                })}
                                                            </React.Fragment>
                                                        ))}
                                                        <tr className="bg-stone-100/50 dark:bg-stone-800 font-bold border-t-2 border-stone-300 dark:border-stone-700">
                                                            <td colSpan={3} className="px-4 py-3 text-right text-stone-600 dark:text-stone-400">Tổng cộng:</td>
                                                            <td className="px-4 py-3 text-right tabular-nums">{formatQuantityFull(totals.opening)}</td>
                                                            <td className="px-4 py-3 text-right tabular-nums text-emerald-700">+{formatQuantityFull(totals.qtyIn)}</td>
                                                            <td className="px-4 py-3 text-right tabular-nums text-rose-700">-{formatQuantityFull(totals.qtyOut)}</td>
                                                            <td className="px-4 py-3 text-right tabular-nums text-stone-900 dark:text-white">{formatQuantityFull(totals.balance)}</td>
                                                            {hasLotBalanceModule && showLotBalance && (
                                                                <td className="px-4 py-3 text-right tabular-nums font-bold text-purple-700 dark:text-purple-300 bg-purple-100/50 dark:bg-purple-950/30">
                                                                    {formatQuantityFull(totals.lotBalance)}
                                                                </td>
                                                            )}
                                                            <td></td>
                                                        </tr>
                                                    </>
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                )}

                {activeTab === 'category' && (
                    <InventoryByCategory 
                        groupedInventory={lotHookData.groupedInventory} 
                        loading={lotHookData.loading}
                        categoryMap={lotHookData.categoryMap}
                        displayInternalCode={displayInternalCode}
                        selectedCategoryIds={selectedCategoryIds}
                    />
                )}

                {activeTab === 'lot' && (
                    <InventoryByLot units={units} hookData={lotHookData} hideFilters={true} viewMode={viewMode} />
                )}

                {activeTab === 'tags' && (
                    <InventoryByTag
                        units={units}
                        systemType={systemType}
                        selectedBranch={selectedBranch}
                        targetUnitId={targetUnitId}
                        searchTerm={q}
                        searchMode={searchMode}
                        onClearFilters={() => {
                            setQ('')
                            setSearchMode('all')
                            setTargetUnitId(null)
                            setSelectedBranch('Tất cả')
                        }}
                    />
                )}

                {activeTab === 'production' && (
                    <InventoryByProduction
                        units={units}
                        systemType={systemType}
                        selectedBranch={selectedBranch}
                        targetUnitId={targetUnitId}
                        searchTerm={q}
                        searchMode={searchMode}
                        onClearFilters={() => {
                            setQ('')
                            setSearchMode('all')
                            setTargetUnitId(null)
                            setSelectedBranch('Tất cả')
                        }}
                    />
                )}

                {activeTab === 'reconciliation' && (
                    <InventoryReconciliation units={units} products={products} />
                )}

                {activeTab === 'labels' && (
                    <InventoryByBoxLabel
                        units={units}
                        systemType={systemType}
                        selectedBranch={selectedBranch}
                        targetUnitId={targetUnitId}
                        searchTerm={q}
                        searchMode={searchMode}
                        selectedCategoryIds={selectedCategoryIds}
                    />
                )}
            </div>

            <SearchHelpModal
                isOpen={isHelpOpen}
                onOpenChange={setIsHelpOpen}
            />

            {hasAccountingPeriodLock && (
                <AccountingPeriodLockModal
                    isOpen={isPeriodModalOpen}
                    onClose={() => setIsPeriodModalOpen(false)}
                    systemType={systemType}
                    onChanged={() => {
                        loadInventory()
                    }}
                />
            )}
        </div>
    )
}
