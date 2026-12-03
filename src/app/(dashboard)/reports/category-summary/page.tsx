'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
    BarChart3,
    Building2,
    ChevronDown,
    ChevronRight,
    ExternalLink,
    FileSpreadsheet,
    Filter,
    Layers,
    Loader2,
    Lock,
    Package,
    PieChart as PieChartIcon,
    RefreshCw,
    Scale,
    SlidersHorizontal,
    Warehouse,
    X
} from 'lucide-react'
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    Pie,
    PieChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis
} from 'recharts'
import { supabase } from '@/lib/supabaseClient'
import { useSystem } from '@/contexts/SystemContext'
import { useUser } from '@/contexts/UserContext'
import { useToast } from '@/components/ui/ToastProvider'
import { useUnitConversion } from '@/hooks/useUnitConversion'
import { usePrintCompanyInfo } from '@/hooks/usePrintCompanyInfo'
import { useInventoryByLot } from '@/components/inventory/by-lot/useInventoryByLot'
import { ProductSearchInput } from '@/components/shared/ProductSearchInput'
import { formatQuantityFull } from '@/lib/numberUtils'
import { matchSearch } from '@/lib/searchUtils'
import { CHART_PALETTE } from '@/lib/chartImage'
import {
    buildCategorySummaryReport,
    type ConsignmentOrderLike,
    type LotProductInput
} from '@/lib/categorySummaryReport'
import { exportCategorySummaryToExcel } from '@/lib/categorySummaryExcelExport'
import { buildDistributionChartImages } from '@/lib/inventoryDistributionCharts'
import { fetchCategoryPositionRaw, fetchDistributionCategories } from '@/lib/inventoryDistributionData'
import { buildCategoryPositionStats, type CategoryPositionStat } from '@/lib/categoryPositionStats'
import { readUiConfig } from '@/lib/systemUiSettings'

interface BranchOption {
    id: string
    name: string
    is_default?: boolean
}

interface ConsignmentWarehouseOption {
    id: string
    code?: string | null
    name: string
    is_active?: boolean
}

function formatKg(val: number): string {
    return formatQuantityFull(val)
}

function formatTons(kg: number): string {
    const tons = kg / 1000
    return tons.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export default function CategorySummaryReportPage() {
    const { systemType, currentSystem, hasModule } = useSystem()
    const { profile } = useUser()
    const { showToast } = useToast()
    const { convertUnit, getBaseAmount, getBaseToKgRate } = useUnitConversion()
    const { companyInfo } = usePrintCompanyInfo({ orderCompanyId: profile?.company_id })

    const isGated = Boolean(currentSystem) && !hasModule('report_category_summary')

    // Dữ liệu nền
    const [units, setUnits] = useState<any[]>([])
    const [categories, setCategories] = useState<{ id: string; name: string }[]>([])
    const [products, setProducts] = useState<any[]>([])
    const [branches, setBranches] = useState<BranchOption[]>([])

    // Dữ liệu hàng ký gửi
    const [consignmentWarehouses, setConsignmentWarehouses] = useState<ConsignmentWarehouseOption[]>([])
    const [consignmentOrders, setConsignmentOrders] = useState<ConsignmentOrderLike[]>([])
    const [loadingConsignment, setLoadingConsignment] = useState(false)

    // Dữ liệu biểu đồ phân bổ ô vị trí theo danh mục (chỉ tính tại kho — giống báo cáo Tồn kho theo LOT)
    const [positionCategoryStats, setPositionCategoryStats] = useState<CategoryPositionStat[]>([])
    const [totalOccupiedPositions, setTotalOccupiedPositions] = useState(0)
    const [loadingPosStats, setLoadingPosStats] = useState(false)

    // Bộ lọc
    const [searchQuery, setSearchQuery] = useState('')
    const [selectedBranch, setSelectedBranch] = useState<string>('Tất cả')
    const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([])
    const [lockFilter, setLockFilter] = useState<'all' | 'unlocked' | 'locked'>('unlocked')
    const [positionFilter, setPositionFilter] = useState<'all' | 'has_position' | 'no_position'>('has_position')
    const [includeConsignment, setIncludeConsignment] = useState(true)
    const [selectedConsignmentWhId, setSelectedConsignmentWhId] = useState<string>('ALL')
    const [onlyPositiveConsignment, setOnlyPositiveConsignment] = useState(true)
    const [isCatDropdownOpen, setIsCatDropdownOpen] = useState(false)
    const [showAdvancedFilters, setShowAdvancedFilters] = useState(false)

    // UI state
    const [topN, setTopN] = useState<10 | 15 | 20>(10)
    const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(new Set())
    const [exporting, setExporting] = useState(false)

    // Tải chi nhánh
    useEffect(() => {
        async function loadBranches() {
            const { data } = await supabase
                .from('branches')
                .select('id, name, is_default')
                .order('is_default', { ascending: false })
                .order('name')
            if (data) {
                const list = data as BranchOption[]
                setBranches(list)
                const def = list.find(b => b.is_default)
                if (def) setSelectedBranch(def.name)
            }
        }
        loadBranches()
    }, [])

    // Tải Units, Categories, Products theo phân hệ hiện tại
    const fetchBaseData = useCallback(async () => {
        if (!systemType || isGated) return
        let sysCode = systemType.trim()
        if (sysCode === 'FROZEN') sysCode = 'KHO_DONG_LANH'
        else if (sysCode === 'DRY') sysCode = 'KHO_VAT_TU_BAO_BI'

        const [unitRes, catRes, prodRes] = await Promise.all([
            (supabase.from('units') as any)
                .select('id, name')
                .eq('system_code', systemType)
                .eq('is_active', true)
                .order('name'),
            supabase
                .from('categories')
                .select('id, name')
                .eq('system_type', systemType)
                .order('name'),
            (supabase.from('products') as any)
                .select('id, sku, name, unit, boxes_per_container, internal_code, internal_name, aliases, category_id')
                .or(`system_code.eq.${sysCode},system_type.eq.${sysCode},system_type.eq.${systemType}`)
                .order('name')
        ])

        if (unitRes.data) setUnits(unitRes.data)
        if (catRes.data) setCategories(catRes.data)
        if (prodRes.data) setProducts(prodRes.data)
    }, [systemType, isGated])

    // Tải dữ liệu Hàng ký gửi theo phân hệ (giống /accounting/consignment)
    const fetchConsignmentData = useCallback(async () => {
        if (!systemType || isGated) return
        setLoadingConsignment(true)
        try {
            const [whRes, ordRes] = await Promise.all([
                (supabase.from('consignment_warehouses') as any)
                    .select('id, code, name, is_active')
                    .eq('system_code', systemType)
                    .order('is_active', { ascending: false })
                    .order('name'),
                (supabase.from('consignment_orders') as any)
                    .select(
                        'id, status, direction, order_date, consignment_warehouse_id, consignment_warehouses(id, code, name), items:consignment_order_items(id, product_id, sku, product_name, unit, quantity, products(id, sku, name, unit, boxes_per_container, internal_code, internal_name, aliases))'
                    )
                    .eq('system_code', systemType)
                    .eq('status', 'Completed')
                    .order('order_date', { ascending: false })
                    .limit(2000)
            ])
            if (whRes.data) setConsignmentWarehouses(whRes.data)
            if (ordRes.data) setConsignmentOrders(ordRes.data)
        } catch (err: any) {
            console.error('Lỗi tải dữ liệu ký gửi:', err)
        } finally {
            setLoadingConsignment(false)
        }
    }, [systemType, isGated])

    // Tải thống kê ô vị trí theo danh mục (chỉ tính tại kho — Sầu Riêng, Xoài, Mít...)
    const fetchWarehousePositionStats = useCallback(async () => {
        if (!systemType || isGated) return
        setLoadingPosStats(true)
        try {
            let sysCode = systemType.trim().toUpperCase()
            if (sysCode === 'FROZEN') sysCode = 'KHO_DONG_LANH'
            else if (sysCode === 'DRY') sysCode = 'KHO_VAT_TU_BAO_BI'

            const [cats, posRaw, uiCfg] = await Promise.all([
                fetchDistributionCategories(sysCode),
                fetchCategoryPositionRaw(sysCode),
                readUiConfig(sysCode).catch(() => null)
            ])
            const trackedIds = uiCfg?.warehouse_status_config?.selected_category_ids
            const trackedSet = Array.isArray(trackedIds) && trackedIds.length > 0 ? new Set(trackedIds) : null

            const res = buildCategoryPositionStats({
                categories: cats,
                positions: posRaw.positions,
                lotCategories: posRaw.lotCategories,
                zones: posRaw.zones,
                warehouseId: null
            })
            const filteredStats = (trackedSet
                ? res.stats.filter(s => trackedSet.has(s.categoryId))
                : res.stats
            ).filter(s => s.count > 0)

            const totalShown = filteredStats.reduce((s, item) => s + item.count, 0)
            const recomputed = filteredStats.map(item => ({
                ...item,
                pctOfOccupied: totalShown > 0 ? (item.count / totalShown) * 100 : 0
            }))
            setPositionCategoryStats(recomputed)
            setTotalOccupiedPositions(totalShown)
        } catch (err) {
            console.error('Lỗi tải phân bổ ô vị trí theo danh mục:', err)
            setPositionCategoryStats([])
            setTotalOccupiedPositions(0)
        } finally {
            setLoadingPosStats(false)
        }
    }, [systemType, isGated])

    useEffect(() => {
        setSelectedCategoryIds([])
        setSelectedConsignmentWhId('ALL')
        fetchBaseData()
        fetchConsignmentData()
        fetchWarehousePositionStats()
    }, [fetchBaseData, fetchConsignmentData, fetchWarehousePositionStats])

    // Hook tồn kho theo LOT (nguồn chuẩn 100% giống trang /inventory)
    const lotHook = useInventoryByLot(units, {
        searchTerm: searchQuery,
        searchMode: 'all',
        selectedBranch,
        selectedCategoryIds,
        lockFilter,
        positionFilter,
        enabled: !isGated && Boolean(systemType)
    })

    // Map tra cứu nhanh sản phẩm theo SKU & ID
    const { productBySku, productById } = useMemo(() => {
        const bySku = new Map<string, any>()
        const byId = new Map<string, any>()
        for (const p of products) {
            if (p.sku) bySku.set(p.sku, p)
            if (p.id) byId.set(p.id, p)
        }
        return { productBySku: bySku, productById: byId }
    }, [products])

    // Chuyển đổi groupedInventory -> LotProductInput
    const lotInputs = useMemo<LotProductInput[]>(() => {
        return lotHook.groupedInventory.map(g => {
            const matchedProd = productBySku.get(g.productSku)
            return {
                key: g.key,
                productSku: g.productSku,
                productName: g.productName,
                unit: g.unit,
                totalQuantity: g.totalQuantity,
                lotCodes: g.lotCodes,
                categoryIds: g.categoryIds,
                productId: matchedProd?.id ?? null,
                baseUnit: matchedProd?.unit ?? null,
                aliases: matchedProd?.aliases ?? null,
                internalCode: matchedProd?.internal_code ?? null,
                internalName: matchedProd?.internal_name ?? null
            }
        })
    }, [lotHook.groupedInventory, productBySku])

    // Lọc đơn hàng ký gửi theo searchQuery nếu người dùng đang tìm kiếm
    const filteredConsignmentOrders = useMemo<ConsignmentOrderLike[]>(() => {
        if (!searchQuery.trim()) return consignmentOrders
        return consignmentOrders
            .map(ord => {
                const whMatch = matchSearch({ name: ord.consignment_warehouses?.name }, searchQuery)
                if (whMatch) return ord
                const matchedItems = (ord.items || []).filter(it =>
                    matchSearch(
                        {
                            name: it.product_name || it.products?.name,
                            sku: it.sku || it.products?.sku,
                            internal_code: it.products?.internal_code,
                            internal_name: it.products?.internal_name,
                            aliases: it.products?.aliases,
                            description: ord.consignment_warehouses?.name
                        },
                        searchQuery
                    )
                )
                return { ...ord, items: matchedItems }
            })
            .filter(ord => (ord.items || []).length > 0)
    }, [consignmentOrders, searchQuery])

    // Tổng hợp báo cáo
    const report = useMemo(() => {
        return buildCategorySummaryReport({
            lotGroups: lotInputs,
            categoryMap: lotHook.categoryMap,
            selectedCategoryIds,
            consignmentOrders: filteredConsignmentOrders,
            includeConsignment,
            onlyPositiveConsignment,
            selectedConsignmentWarehouseId: selectedConsignmentWhId,
            productLookup: productById,
            convertUnit
        })
    }, [
        lotInputs,
        lotHook.categoryMap,
        selectedCategoryIds,
        filteredConsignmentOrders,
        includeConsignment,
        onlyPositiveConsignment,
        selectedConsignmentWhId,
        productById,
        convertUnit
    ])

    // Dữ liệu biểu đồ Donut
    const donutData = useMemo(() => {
        const consignmentColors = ['#f59e0b', '#ea580c', '#d97706', '#f97316', '#eab308']
        let consignmentColorIdx = 0
        return report.overviewRows
            .filter(r => r.totalKg > 0)
            .map((r, idx) => ({
                name: r.label,
                value: r.totalKg,
                percent: r.percent,
                color:
                    r.source === 'consignment'
                        ? consignmentColors[consignmentColorIdx++ % consignmentColors.length]
                        : CHART_PALETTE[idx % CHART_PALETTE.length]
            }))
    }, [report.overviewRows])

    // Dữ liệu biểu đồ Top sản phẩm
    const topBarData = useMemo(() => {
        return report.topProducts.slice(0, topN)
    }, [report.topProducts, topN])

    const toggleCategoryCollapse = (catId: string) => {
        setCollapsedCategories(prev => {
            const next = new Set(prev)
            if (next.has(catId)) next.delete(catId)
            else next.add(catId)
            return next
        })
    }

    const toggleCategoryFilter = (catId: string) => {
        setSelectedCategoryIds(prev =>
            prev.includes(catId) ? prev.filter(id => id !== catId) : [...prev, catId]
        )
    }

    const handleRefresh = async () => {
        await Promise.all([fetchBaseData(), fetchConsignmentData(), fetchWarehousePositionStats()])
        showToast('Đã làm mới dữ liệu báo cáo', 'success')
    }

    const handleExportExcel = async () => {
        if (report.totals.grandTotalKg <= 0 && report.lotSections.length === 0 && report.consignmentSummaryRows.length === 0) {
            showToast('Không có dữ liệu để xuất Excel', 'warning')
            return
        }
        setExporting(true)
        try {
            const filterParts: string[] = []
            if (lockFilter === 'unlocked') filterParts.push('LOT chưa khóa')
            else if (lockFilter === 'locked') filterParts.push('LOT đã khóa')
            if (positionFilter === 'has_position') filterParts.push('LOT có vị trí')
            else if (positionFilter === 'no_position') filterParts.push('LOT chưa gán vị trí')
            if (selectedCategoryIds.length > 0) {
                const names = selectedCategoryIds.map(id => lotHook.categoryMap[id]).filter(Boolean)
                filterParts.push(`Danh mục: ${names.join(', ')}`)
            }
            if (includeConsignment) {
                const whName =
                    selectedConsignmentWhId === 'ALL'
                        ? 'Tất cả kho ký gửi'
                        : consignmentWarehouses.find(w => w.id === selectedConsignmentWhId)?.name || 'Kho ký gửi'
                filterParts.push(`Ký gửi: ${whName}`)
            } else {
                filterParts.push('Không gộp hàng ký gửi')
            }
            if (searchQuery.trim()) filterParts.push(`Tìm kiếm: "${searchQuery.trim()}"`)

            let sysCode = (systemType || '').trim().toUpperCase()
            if (sysCode === 'FROZEN') sysCode = 'KHO_DONG_LANH'
            else if (sysCode === 'DRY') sysCode = 'KHO_VAT_TU_BAO_BI'

            const distributionImages = sysCode
                ? await buildDistributionChartImages({
                      systemCode: sysCode,
                      conversion: { toBaseAmount: getBaseAmount, getBaseToKgRate }
                  })
                : null

            await exportCategorySummaryToExcel({
                report,
                companyInfo,
                systemName: currentSystem?.name || systemType || 'Kho',
                branchLabel: selectedBranch,
                filterSummary: filterParts.join('  •  '),
                reportTitle: `TỔNG TỒN KHO HÀNG HÓA — ${(currentSystem?.name || systemType || '').toUpperCase()}`,
                distributionImages
            })
            showToast('Xuất file Excel thành công (gồm 3 sheet: Tổng hợp, Biểu đồ, Chi tiết)', 'success')
        } catch (err: any) {
            console.error(err)
            showToast('Lỗi xuất Excel: ' + (err?.message || 'Không xác định'), 'error')
        } finally {
            setExporting(false)
        }
    }

    const isLoading = lotHook.loading || loadingConsignment
    const leftLotSections = useMemo(
        () => (report.lotSections.length > 0 ? [report.lotSections[0]] : []),
        [report.lotSections]
    )
    const rightLotSections = useMemo(
        () => (report.lotSections.length > 1 ? report.lotSections.slice(1) : []),
        [report.lotSections]
    )
    const leftLotTotalKg = useMemo(
        () => leftLotSections.reduce((s, sec) => s + sec.totalKg, 0),
        [leftLotSections]
    )

    if (isGated) {
        return (
            <div className="p-6 md:p-10 max-w-2xl mx-auto">
                <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-8 text-center shadow-sm space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 flex items-center justify-center mx-auto">
                        <Lock className="w-7 h-7" />
                    </div>
                    <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100">
                        Tính năng Báo cáo tổng hợp theo danh mục chưa được bật
                    </h2>
                    <p className="text-sm text-stone-500 dark:text-stone-400">
                        Vui lòng vào <strong>Cài đặt → Cài đặt phân hệ → Module Báo cáo</strong> và bật module{' '}
                        <code className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-xs">
                            Tổng hợp tồn kho theo danh mục
                        </code>{' '}
                        cho phân hệ kho hiện tại.
                    </p>
                    <Link
                        href="/settings"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium transition-colors"
                    >
                        Mở Cài đặt phân hệ
                    </Link>
                </div>
            </div>
        )
    }

    return (
        <div className="min-h-screen bg-stone-50/70 dark:bg-stone-950 p-4 md:p-6 lg:p-8 space-y-6">
            {/* HEADER */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shadow-sm shadow-sky-500/20">
                            <PieChartIcon className="w-5 h-5" />
                        </div>
                        <div>
                            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
                                Tổng hợp tồn kho theo danh mục
                            </h1>
                            <p className="text-sm text-stone-500 dark:text-stone-400">
                                Tồn kho thực tế theo LOT kết hợp số liệu hàng ký gửi • Phân hệ:{' '}
                                <span className="font-semibold text-sky-700 dark:text-sky-400">
                                    {currentSystem?.name || systemType}
                                </span>
                            </p>
                        </div>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    <Link
                        href="/accounting/consignment"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 text-sm font-medium transition-colors"
                    >
                        <Building2 className="w-4 h-4 text-amber-500" />
                        <span>Hàng ký gửi</span>
                        <ExternalLink className="w-3.5 h-3.5 text-stone-400" />
                    </Link>

                    <button
                        type="button"
                        onClick={handleRefresh}
                        disabled={isLoading}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 text-sm font-medium transition-colors disabled:opacity-50"
                    >
                        <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                        <span>Làm mới</span>
                    </button>

                    <button
                        type="button"
                        onClick={handleExportExcel}
                        disabled={exporting || isLoading}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-sm font-semibold shadow-sm shadow-emerald-600/20 transition-all disabled:opacity-50"
                    >
                        {exporting ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                            <FileSpreadsheet className="w-4 h-4" />
                        )}
                        <span>Xuất Excel đẹp (kèm biểu đồ)</span>
                    </button>
                </div>
            </div>

            {/* THANH BỘ LỌC */}
            <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-4 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                    {/* Tìm kiếm sản phẩm hỗ trợ tên viết tắt (aliases) */}
                    <div className="flex-1 min-w-[240px]">
                        <ProductSearchInput
                            value={searchQuery}
                            onChange={setSearchQuery}
                            products={products}
                            theme="blue"
                            placeholder="Tìm sản phẩm theo tên viết tắt, mã SKU, tên hàng..."
                        />
                    </div>

                    {/* Chọn chi nhánh */}
                    {branches.length > 0 && (
                        <div className="flex items-center gap-1.5">
                            <Warehouse className="w-4 h-4 text-stone-400 shrink-0" />
                            <select
                                value={selectedBranch}
                                onChange={e => setSelectedBranch(e.target.value)}
                                className="h-10 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 px-3 text-sm text-stone-800 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                            >
                                <option value="Tất cả">Tất cả chi nhánh</option>
                                {branches.map(b => (
                                    <option key={b.id} value={b.name}>
                                        {b.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}

                    {/* Chọn nhiều danh mục */}
                    <div className="relative">
                        <button
                            type="button"
                            onClick={() => setIsCatDropdownOpen(v => !v)}
                            className={`h-10 inline-flex items-center gap-2 px-3.5 rounded-xl border text-sm font-medium transition-colors ${
                                selectedCategoryIds.length > 0
                                    ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                                    : 'border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-700 dark:text-stone-200'
                            }`}
                        >
                            <Layers className="w-4 h-4" />
                            <span>
                                {selectedCategoryIds.length > 0
                                    ? `Danh mục (${selectedCategoryIds.length})`
                                    : 'Tất cả danh mục'}
                            </span>
                            <ChevronDown className="w-4 h-4" />
                        </button>

                        {isCatDropdownOpen && (
                            <>
                                <div
                                    className="fixed inset-0 z-20"
                                    onClick={() => setIsCatDropdownOpen(false)}
                                />
                                <div className="absolute right-0 mt-1.5 w-72 max-h-72 overflow-y-auto bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-700 shadow-lg z-30 p-2 space-y-1">
                                    <div className="flex items-center justify-between px-2 py-1 border-b border-stone-100 dark:border-stone-800">
                                        <span className="text-xs font-semibold text-stone-500 uppercase">
                                            Lọc theo danh mục
                                        </span>
                                        {selectedCategoryIds.length > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => setSelectedCategoryIds([])}
                                                className="text-xs text-sky-600 hover:underline"
                                            >
                                                Bỏ chọn
                                            </button>
                                        )}
                                    </div>
                                    {categories.length === 0 ? (
                                        <p className="text-xs text-stone-400 p-2 text-center">
                                            Chưa có danh mục
                                        </p>
                                    ) : (
                                        categories.map(cat => {
                                            const checked = selectedCategoryIds.includes(cat.id)
                                            return (
                                                <label
                                                    key={cat.id}
                                                    className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer text-sm"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        onChange={() => toggleCategoryFilter(cat.id)}
                                                        className="rounded border-stone-300 text-sky-600 focus:ring-sky-500"
                                                    />
                                                    <span className="truncate text-stone-800 dark:text-stone-200">
                                                        {cat.name}
                                                    </span>
                                                </label>
                                            )
                                        })
                                    )}
                                </div>
                            </>
                        )}
                    </div>

                    {/* Bật/Tắt gộp hàng ký gửi */}
                    <label className="h-10 inline-flex items-center gap-2 px-3.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 text-sm font-medium text-amber-800 dark:text-amber-300 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={includeConsignment}
                            onChange={e => setIncludeConsignment(e.target.checked)}
                            className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                        />
                        <span>Gộp hàng ký gửi</span>
                    </label>

                    {/* Nút mở lọc nâng cao */}
                    <button
                        type="button"
                        onClick={() => setShowAdvancedFilters(v => !v)}
                        className={`h-10 inline-flex items-center gap-1.5 px-3 rounded-xl border text-sm font-medium transition-colors ${
                            showAdvancedFilters
                                ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                                : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 hover:bg-stone-50'
                        }`}
                    >
                        <SlidersHorizontal className="w-4 h-4" />
                        <span>Lọc LOT</span>
                    </button>
                </div>

                {showAdvancedFilters && (
                    <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex flex-wrap items-center gap-3 text-sm">
                        <div className="flex items-center gap-1.5">
                            <Filter className="w-3.5 h-3.5 text-stone-400" />
                            <span className="text-stone-500 text-xs font-medium">Trạng thái khóa:</span>
                            <select
                                value={lockFilter}
                                onChange={e => setLockFilter(e.target.value as any)}
                                className="h-8 rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 px-2.5 text-xs"
                            >
                                <option value="unlocked">Chưa khóa (Mặc định)</option>
                                <option value="all">Tất cả LOT</option>
                                <option value="locked">Chỉ LOT đã khóa</option>
                            </select>
                        </div>

                        <div className="flex items-center gap-1.5">
                            <span className="text-stone-500 text-xs font-medium">Vị trí LOT:</span>
                            <select
                                value={positionFilter}
                                onChange={e => setPositionFilter(e.target.value as any)}
                                className="h-8 rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 px-2.5 text-xs"
                            >
                                <option value="has_position">Đã gán vị trí (Mặc định)</option>
                                <option value="all">Tất cả vị trí</option>
                                <option value="no_position">Chưa gán vị trí</option>
                            </select>
                        </div>

                        {includeConsignment && consignmentWarehouses.length > 0 && (
                            <div className="flex items-center gap-1.5">
                                <span className="text-stone-500 text-xs font-medium">Kho ký gửi:</span>
                                <select
                                    value={selectedConsignmentWhId}
                                    onChange={e => setSelectedConsignmentWhId(e.target.value)}
                                    className="h-8 rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 px-2.5 text-xs"
                                >
                                    <option value="ALL">Tất cả kho ký gửi</option>
                                    {consignmentWarehouses.map(wh => (
                                        <option key={wh.id} value={wh.id}>
                                            {wh.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}

                        {includeConsignment && (
                            <label className="inline-flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={onlyPositiveConsignment}
                                    onChange={e => setOnlyPositiveConsignment(e.target.checked)}
                                    className="rounded border-stone-300 text-sky-600"
                                />
                                <span>Chỉ hiện hàng ký gửi còn tồn (&gt; 0)</span>
                            </label>
                        )}

                        {(searchQuery || selectedCategoryIds.length > 0 || selectedConsignmentWhId !== 'ALL') && (
                            <button
                                type="button"
                                onClick={() => {
                                    setSearchQuery('')
                                    setSelectedCategoryIds([])
                                    setSelectedConsignmentWhId('ALL')
                                }}
                                className="ml-auto inline-flex items-center gap-1 text-xs text-rose-600 hover:underline"
                            >
                                <X className="w-3.5 h-3.5" />
                                Xóa bộ lọc
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* KPI CARDS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {/* Tổng cộng toàn hệ thống */}
                <div className="rounded-2xl bg-gradient-to-br from-sky-600 via-blue-600 to-indigo-700 p-5 text-white shadow-md shadow-sky-600/15 relative overflow-hidden">
                    <div className="absolute -right-6 -top-6 w-28 h-28 rounded-full bg-white/10 blur-xl" />
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold uppercase tracking-wider text-sky-100">
                            Tổng tồn kho toàn bộ
                        </span>
                        <Scale className="w-5 h-5 text-sky-200" />
                    </div>
                    <div className="mt-3 flex items-baseline gap-2">
                        <span className="text-3xl font-extrabold tabular-nums">
                            {formatKg(report.totals.grandTotalKg)}
                        </span>
                        <span className="text-sm font-medium text-sky-100">Kg</span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-sky-100/90">
                        <span>≈ {formatTons(report.totals.grandTotalKg)} Tấn</span>
                        <span>
                            {report.totals.lotProductCount + report.totals.consignmentProductCount} dòng SP
                        </span>
                    </div>
                </div>

                {/* Tồn kho tại kho (LOT) */}
                <div className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-5 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                            Tồn kho tại kho (LOT)
                        </span>
                        <div className="w-8 h-8 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                            <Package className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="mt-3 flex items-baseline gap-1.5">
                        <span className="text-2xl font-bold text-stone-900 dark:text-stone-100 tabular-nums">
                            {formatKg(report.totals.lotKg)}
                        </span>
                        <span className="text-xs font-medium text-stone-400">Kg</span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-stone-500">
                        <span>
                            {report.totals.categoryCount} danh mục • {report.totals.lotProductCount} SP
                        </span>
                        <span className="font-semibold text-sky-600 dark:text-sky-400">
                            {report.totals.grandTotalKg > 0
                                ? `${((report.totals.lotKg / report.totals.grandTotalKg) * 100).toFixed(1)}%`
                                : '0%'}
                        </span>
                    </div>
                </div>

                {/* Hàng hóa ký gửi */}
                <div className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-5 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                            Hàng hóa ký gửi
                        </span>
                        <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                            <Building2 className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="mt-3 flex items-baseline gap-1.5">
                        <span className="text-2xl font-bold text-stone-900 dark:text-stone-100 tabular-nums">
                            {formatKg(report.totals.consignmentKg)}
                        </span>
                        <span className="text-xs font-medium text-stone-400">Kg</span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-stone-500">
                        <span>
                            {report.totals.consignmentWarehouseCount} kho ký gửi •{' '}
                            {report.totals.consignmentProductCount} SP
                        </span>
                        <span className="font-semibold text-amber-600 dark:text-amber-400">
                            {report.totals.grandTotalKg > 0
                                ? `${((report.totals.consignmentKg / report.totals.grandTotalKg) * 100).toFixed(1)}%`
                                : '0%'}
                        </span>
                    </div>
                </div>

                {/* Số cont / Tỷ lệ */}
                <div className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-5 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                            Tổng quan danh mục
                        </span>
                        <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                            <BarChart3 className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="mt-3 flex items-baseline gap-1.5">
                        <span className="text-2xl font-bold text-stone-900 dark:text-stone-100 tabular-nums">
                            {report.overviewRows.length}
                        </span>
                        <span className="text-xs font-medium text-stone-400">nhóm hàng</span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-stone-500">
                        <span>≈ {formatTons(report.totals.lotKg)} tấn tại kho</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                            Sẵn sàng xuất Excel
                        </span>
                    </div>
                </div>
            </div>

            {/* LOADING */}
            {isLoading ? (
                <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-16 flex flex-col items-center justify-center gap-3 text-stone-500">
                    <Loader2 className="w-8 h-8 animate-spin text-sky-600" />
                    <p className="text-sm font-medium">Đang tổng hợp dữ liệu tồn kho theo LOT & hàng ký gửi...</p>
                </div>
            ) : (
                <>
                    {/* KHU VỰC BIỂU ĐỒ TRỰC QUAN */}
                    <div className="space-y-5">
                        {/* Hàng 1: 2 biểu đồ Donut song song */}
                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                            {/* Biểu đồ Donut 1: Cơ cấu tồn kho theo danh mục & kho ký gửi (Kg) */}
                            <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 shadow-sm flex flex-col">
                                <div className="flex items-center justify-between mb-3">
                                    <div>
                                        <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
                                            Cơ cấu tồn kho theo danh mục (Kg)
                                        </h3>
                                        <p className="text-xs text-stone-500">
                                            Tỷ trọng quy đổi (Kg) giữa các danh mục & kho ký gửi
                                        </p>
                                    </div>
                                </div>

                                {donutData.length === 0 ? (
                                    <div className="flex-1 min-h-[240px] flex items-center justify-center text-sm text-stone-400">
                                        Chưa có dữ liệu biểu đồ
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                                        <div className="sm:col-span-6 h-[220px] relative">
                                            <ResponsiveContainer width="100%" height="100%">
                                                <PieChart>
                                                    <Pie
                                                        data={donutData}
                                                        dataKey="value"
                                                        nameKey="name"
                                                        cx="50%"
                                                        cy="50%"
                                                        innerRadius={58}
                                                        outerRadius={90}
                                                        paddingAngle={2}
                                                        stroke="none"
                                                    >
                                                        {donutData.map((entry, idx) => (
                                                            <Cell key={`cell-${idx}`} fill={entry.color} />
                                                        ))}
                                                    </Pie>
                                                    <Tooltip
                                                        formatter={(value: any) => [
                                                            `${formatKg(Number(value) || 0)} Kg (${formatTons(Number(value) || 0)} tấn)`,
                                                            'Quy đổi'
                                                        ]}
                                                        contentStyle={{
                                                            borderRadius: 12,
                                                            border: '1px solid #e7e5e4',
                                                            fontSize: 12
                                                        }}
                                                    />
                                                </PieChart>
                                            </ResponsiveContainer>
                                            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                                                <span className="text-[10px] font-medium text-stone-400 uppercase">
                                                    Tổng cộng
                                                </span>
                                                <span className="text-base font-extrabold text-stone-900 dark:text-stone-100 tabular-nums">
                                                    {formatTons(report.totals.grandTotalKg)}
                                                </span>
                                                <span className="text-[10px] font-medium text-stone-500">Tấn</span>
                                            </div>
                                        </div>

                                        <div className="sm:col-span-6 space-y-2.5 max-h-52 overflow-y-auto pr-1">
                                            {donutData.map((item, idx) => (
                                                <div key={idx} className="space-y-0.5 text-xs">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="flex items-center gap-2 min-w-0">
                                                            <span
                                                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                                                style={{ backgroundColor: item.color }}
                                                            />
                                                            <span className="truncate font-semibold text-stone-700 dark:text-stone-200">
                                                                {item.name}
                                                            </span>
                                                        </div>
                                                        <span className="font-bold text-stone-500 tabular-nums shrink-0">
                                                            {item.percent.toFixed(1)}%
                                                        </span>
                                                    </div>
                                                    <div className="pl-4.5 text-[11px] font-bold text-stone-900 dark:text-stone-100 tabular-nums">
                                                        {formatKg(item.value)} Kg
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Biểu đồ Donut 2: Số ô vị trí đang chứa hàng theo danh mục (Chỉ tính tại kho — Sầu Riêng, Xoài, Mít...) */}
                            <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 shadow-sm flex flex-col">
                                <div className="flex items-center justify-between mb-3">
                                    <div>
                                        <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
                                            Số ô vị trí đang chứa hàng theo danh mục
                                        </h3>
                                        <p className="text-xs text-stone-500">
                                            Chỉ tính tại kho (theo cấu hình Trạng thái kho) • Không tính kho ký gửi ngoài
                                        </p>
                                    </div>
                                </div>

                                {loadingPosStats ? (
                                    <div className="flex-1 min-h-[240px] flex items-center justify-center gap-2 text-xs text-stone-400">
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        <span>Đang tải phân bổ ô vị trí...</span>
                                    </div>
                                ) : positionCategoryStats.length === 0 ? (
                                    <div className="flex-1 min-h-[240px] flex items-center justify-center text-sm text-stone-400">
                                        Chưa có dữ liệu ô vị trí đang chứa hàng
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                                        <div className="sm:col-span-6 h-[220px] relative">
                                            <ResponsiveContainer width="100%" height="100%">
                                                <PieChart>
                                                    <Pie
                                                        data={positionCategoryStats}
                                                        dataKey="count"
                                                        nameKey="name"
                                                        cx="50%"
                                                        cy="50%"
                                                        innerRadius={58}
                                                        outerRadius={90}
                                                        paddingAngle={2}
                                                        stroke="none"
                                                    >
                                                        {positionCategoryStats.map((_entry, idx) => (
                                                            <Cell
                                                                key={`pos-cell-${idx}`}
                                                                fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                                                            />
                                                        ))}
                                                    </Pie>
                                                    <Tooltip
                                                        formatter={(value: any, _name: any, props: any) => [
                                                            `${formatKg(Number(value) || 0)} ô (${(props?.payload?.pctOfOccupied || 0).toFixed(1)}%)`,
                                                            'Số ô vị trí'
                                                        ]}
                                                        contentStyle={{
                                                            borderRadius: 12,
                                                            border: '1px solid #e7e5e4',
                                                            fontSize: 12
                                                        }}
                                                    />
                                                </PieChart>
                                            </ResponsiveContainer>
                                            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                                                <span className="text-[10px] font-medium text-stone-400 uppercase">
                                                    Tổng
                                                </span>
                                                <span className="text-base font-extrabold text-stone-900 dark:text-stone-100 tabular-nums">
                                                    {formatKg(totalOccupiedPositions)}
                                                </span>
                                                <span className="text-[10px] font-medium text-stone-500">ô vị trí</span>
                                            </div>
                                        </div>

                                        <div className="sm:col-span-6 space-y-2.5 max-h-52 overflow-y-auto pr-1">
                                            {positionCategoryStats.map((item, idx) => (
                                                <div key={item.categoryId} className="space-y-0.5 text-xs">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="flex items-center gap-2 min-w-0">
                                                            <span
                                                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                                                style={{
                                                                    backgroundColor:
                                                                        CHART_PALETTE[idx % CHART_PALETTE.length]
                                                                }}
                                                            />
                                                            <span className="truncate font-semibold text-stone-700 dark:text-stone-200">
                                                                {item.name}
                                                            </span>
                                                        </div>
                                                        <span className="font-bold text-stone-500 tabular-nums shrink-0">
                                                            {item.pctOfOccupied.toFixed(1)}%
                                                        </span>
                                                    </div>
                                                    <div className="pl-4.5 text-[11px] font-bold text-stone-900 dark:text-stone-100 tabular-nums">
                                                        {formatKg(item.count)} ô
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Hàng 2: Biểu đồ Top sản phẩm tồn kho nhiều nhất (Full width) */}
                        <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 shadow-sm flex flex-col">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                <div>
                                    <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
                                        Top {topN} sản phẩm tồn kho lớn nhất (Kg)
                                    </h3>
                                    <div className="flex items-center gap-3 mt-0.5 text-xs text-stone-500">
                                        <span className="inline-flex items-center gap-1.5">
                                            <span className="w-2.5 h-2.5 rounded-sm bg-sky-500" />
                                            Tồn kho (LOT)
                                        </span>
                                        <span className="inline-flex items-center gap-1.5">
                                            <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
                                            Hàng ký gửi
                                        </span>
                                    </div>
                                </div>

                                <div className="inline-flex rounded-xl bg-stone-100 dark:bg-stone-800 p-0.5 text-xs">
                                    {([10, 15, 20] as const).map(n => (
                                        <button
                                            key={n}
                                            type="button"
                                            onClick={() => setTopN(n)}
                                            className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                                                topN === n
                                                    ? 'bg-white dark:bg-stone-700 text-sky-700 dark:text-sky-300 shadow-xs'
                                                    : 'text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
                                            }`}
                                        >
                                            Top {n}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {topBarData.length === 0 ? (
                                <div className="flex-1 min-h-[280px] flex items-center justify-center text-sm text-stone-400">
                                    Chưa có dữ liệu sản phẩm
                                </div>
                            ) : (
                                <div style={{ height: Math.max(300, topBarData.length * 30 + 30) }}>
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart
                                            data={topBarData}
                                            layout="vertical"
                                            margin={{ top: 4, right: 24, left: 10, bottom: 4 }}
                                        >
                                            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e7e5e4" />
                                            <XAxis
                                                type="number"
                                                tickFormatter={v =>
                                                    v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)
                                                }
                                                tick={{ fontSize: 11, fill: '#78716c' }}
                                            />
                                            <YAxis
                                                type="category"
                                                dataKey="name"
                                                width={280}
                                                tick={{ fontSize: 11, fill: '#44403c' }}
                                            />
                                            <Tooltip
                                                formatter={(value: any) => [`${formatKg(Number(value) || 0)} Kg`, 'Quy đổi']}
                                                labelFormatter={(_label, payload) => {
                                                    const p = payload?.[0]?.payload
                                                    return p ? `${p.fullName} (${p.categoryName})` : ''
                                                }}
                                                contentStyle={{
                                                    borderRadius: 12,
                                                    border: '1px solid #e7e5e4',
                                                    fontSize: 12
                                                }}
                                            />
                                            <Bar dataKey="kg" radius={[0, 6, 6, 0]} barSize={18}>
                                                {topBarData.map((entry, idx) => (
                                                    <Cell
                                                        key={`bar-${idx}`}
                                                        fill={entry.source === 'consignment' ? '#f59e0b' : '#0284c7'}
                                                    />
                                                ))}
                                            </Bar>
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* BỐ CỤC BÁO CÁO 2 CỘT CHUẨN ĐẸP GIỐNG MẪU */}
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                        {/* CỘT TRÁI (7/12): DANH MỤC CHÍNH LỚN NHẤT (TỪ TỒN KHO LOT) */}
                        <div className="xl:col-span-7 bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-sm overflow-hidden">
                            <div className="px-5 py-3.5 bg-gradient-to-r from-sky-600 to-blue-600 text-white flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <Layers className="w-4 h-4" />
                                    <h2 className="font-bold text-sm uppercase tracking-wide">
                                        {leftLotSections.length === 1
                                            ? `Danh mục: ${leftLotSections[0].categoryName}`
                                            : 'Chi tiết tồn kho theo danh mục (Tồn kho LOT)'}
                                    </h2>
                                </div>
                                <span className="text-xs font-semibold bg-white/15 px-2.5 py-0.5 rounded-full tabular-nums">
                                    {formatKg(leftLotTotalKg)} Kg
                                </span>
                            </div>

                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="bg-sky-500/10 dark:bg-sky-900/20 text-sky-900 dark:text-sky-200 border-b border-stone-200 dark:border-stone-800">
                                            <th className="py-2.5 px-3 text-center w-14 font-bold">STT</th>
                                            <th className="py-2.5 px-4 text-left font-bold">Tên sản phẩm</th>
                                            <th className="py-2.5 px-4 text-right w-40 font-bold">Quy đổi (Kg)</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                                        {leftLotSections.length === 0 ? (
                                            <tr>
                                                <td colSpan={3} className="py-12 text-center text-stone-400">
                                                    Không có dữ liệu tồn kho theo LOT phù hợp bộ lọc.
                                                </td>
                                            </tr>
                                        ) : (
                                            leftLotSections.map(section => {
                                                const isCollapsed = collapsedCategories.has(section.categoryId)
                                                return (
                                                    <React.Fragment key={section.categoryId}>
                                                        <tr
                                                            onClick={() => toggleCategoryCollapse(section.categoryId)}
                                                            className="bg-amber-50/90 dark:bg-amber-950/30 hover:bg-amber-100/80 dark:hover:bg-amber-950/50 cursor-pointer transition-colors border-y border-amber-200/70 dark:border-amber-900/50"
                                                        >
                                                            <td
                                                                colSpan={2}
                                                                className="py-2.5 px-4 font-bold text-amber-950 dark:text-amber-200"
                                                            >
                                                                <div className="flex items-center gap-2">
                                                                    {isCollapsed ? (
                                                                        <ChevronRight className="w-4 h-4 text-amber-700 shrink-0" />
                                                                    ) : (
                                                                        <ChevronDown className="w-4 h-4 text-amber-700 shrink-0" />
                                                                    )}
                                                                    <span className="uppercase tracking-wide text-xs sm:text-sm">
                                                                        DANH MỤC: {section.categoryName}
                                                                    </span>
                                                                    <span className="text-[11px] font-normal text-amber-700/80 dark:text-amber-300/80">
                                                                        ({section.productCount} SP)
                                                                    </span>
                                                                </div>
                                                            </td>
                                                            <td className="py-2.5 px-4 text-right font-extrabold italic text-amber-950 dark:text-amber-200 tabular-nums">
                                                                {formatKg(section.totalKg)}
                                                            </td>
                                                        </tr>

                                                        {!isCollapsed &&
                                                            section.items.map((item, idx) => (
                                                                <tr
                                                                    key={item.key}
                                                                    className="hover:bg-sky-50/40 dark:hover:bg-stone-800/60 transition-colors"
                                                                >
                                                                    <td className="py-2 px-3 text-center text-stone-400 tabular-nums text-xs">
                                                                        {idx + 1}
                                                                    </td>
                                                                    <td className="py-2 px-4">
                                                                        <div className="font-medium text-stone-900 dark:text-stone-100">
                                                                            {item.productName}
                                                                        </div>
                                                                        <div className="text-[11px] text-stone-400 flex flex-wrap items-center gap-x-2">
                                                                            {item.sku && (
                                                                                <span className="font-mono uppercase">
                                                                                    {item.sku}
                                                                                </span>
                                                                            )}
                                                                            <span>• {item.rawSummary}</span>
                                                                            <span>• {item.lotCount} LOT</span>
                                                                        </div>
                                                                    </td>
                                                                    <td className="py-2 px-4 text-right font-semibold text-stone-900 dark:text-stone-100 tabular-nums">
                                                                        {formatKg(item.qtyKg)}
                                                                        {item.isUnconvertedKg && (
                                                                            <span
                                                                                title="Chưa cấu hình hệ số quy đổi sang Kg"
                                                                                className="ml-1 text-[10px] text-amber-600"
                                                                            >
                                                                                *
                                                                            </span>
                                                                        )}
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                    </React.Fragment>
                                                )
                                            })
                                        )}

                                        {leftLotSections.length > 0 && (
                                            <tr className="bg-amber-200/70 dark:bg-amber-900/40 font-extrabold text-stone-900 dark:text-stone-100 border-t-2 border-amber-400/70">
                                                <td colSpan={2} className="py-3 px-4 uppercase text-xs sm:text-sm">
                                                    TỔNG {leftLotSections[0].categoryName}
                                                </td>
                                                <td className="py-3 px-4 text-right tabular-nums text-base">
                                                    {formatKg(leftLotTotalKg)}
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* CỘT PHẢI (5/12): BẢNG TỔNG HỢP + CÁC DANH MỤC LOT CÒN LẠI + CHI TIẾT KHO KÝ GỬI NGOÀI */}
                        <div className="xl:col-span-5 space-y-5">
                            {/* KHỐI 1: BẢNG TÓM TẮT TỔNG HỢP */}
                            <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-sm overflow-hidden">
                                <div className="px-4 py-3 bg-gradient-to-r from-sky-600 to-cyan-600 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-between">
                                    <span>Bảng tổng hợp theo danh mục</span>
                                    <span>Quy đổi (Kg)</span>
                                </div>
                                <table className="w-full text-sm">
                                    <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                                        {report.overviewRows.length === 0 ? (
                                            <tr>
                                                <td colSpan={3} className="py-6 text-center text-stone-400 text-xs">
                                                    Chưa có số liệu
                                                </td>
                                            </tr>
                                        ) : (
                                            report.overviewRows.map((row, idx) => (
                                                <tr
                                                    key={row.id}
                                                    className="bg-amber-50/40 dark:bg-amber-950/10 hover:bg-amber-50 dark:hover:bg-amber-950/25 transition-colors"
                                                >
                                                    <td className="py-2.5 px-3 text-center font-bold text-stone-500 w-10 text-xs">
                                                        {idx + 1}
                                                    </td>
                                                    <td className="py-2.5 px-2">
                                                        <div className="font-bold text-stone-800 dark:text-stone-100 uppercase text-xs">
                                                            {row.label}
                                                        </div>
                                                        <div className="mt-1 h-1.5 w-full rounded-full bg-stone-200/80 dark:bg-stone-800 overflow-hidden">
                                                            <div
                                                                className={`h-full rounded-full ${
                                                                    row.source === 'consignment'
                                                                        ? 'bg-amber-500'
                                                                        : 'bg-sky-500'
                                                                }`}
                                                                style={{ width: `${Math.min(100, row.percent)}%` }}
                                                            />
                                                        </div>
                                                    </td>
                                                    <td className="py-2.5 px-4 text-right tabular-nums whitespace-nowrap">
                                                        <div className="font-extrabold text-stone-900 dark:text-stone-100">
                                                            {formatKg(row.totalKg)}
                                                        </div>
                                                        <div className="text-[11px] text-stone-500">
                                                            {row.percent.toFixed(1)}%
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                        {report.overviewRows.length > 0 && (
                                            <tr className="bg-amber-200/80 dark:bg-amber-900/40 font-extrabold text-stone-900 dark:text-stone-100 border-t-2 border-amber-400/70">
                                                <td colSpan={2} className="py-3 px-4 uppercase text-xs">
                                                    TỔNG CỘNG TOÀN BỘ
                                                </td>
                                                <td className="py-3 px-4 text-right tabular-nums text-base">
                                                    {formatKg(report.totals.grandTotalKg)}
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>

                            {/* KHỐI 2: CÁC DANH MỤC LOT CÒN LẠI (vd: DANH MỤC HÀNG HÓA KÝ GỬI TẠI KHO) */}
                            {rightLotSections.map(section => {
                                const isCollapsed = collapsedCategories.has(section.categoryId)
                                return (
                                    <div
                                        key={section.categoryId}
                                        className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-sm overflow-hidden"
                                    >
                                        <div
                                            onClick={() => toggleCategoryCollapse(section.categoryId)}
                                            className="px-4 py-3 bg-gradient-to-r from-sky-600 to-blue-600 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-between cursor-pointer"
                                        >
                                            <div className="flex items-center gap-1.5">
                                                {isCollapsed ? (
                                                    <ChevronRight className="w-4 h-4 shrink-0" />
                                                ) : (
                                                    <ChevronDown className="w-4 h-4 shrink-0" />
                                                )}
                                                <span>Danh mục: {section.categoryName}</span>
                                                <span className="font-normal opacity-80">
                                                    ({section.productCount} SP)
                                                </span>
                                            </div>
                                            <span className="tabular-nums">{formatKg(section.totalKg)} Kg</span>
                                        </div>
                                        {!isCollapsed && (
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-sm">
                                                    <thead>
                                                        <tr className="bg-amber-50/90 dark:bg-amber-950/30 text-amber-950 dark:text-amber-200 border-b border-amber-200/70 dark:border-amber-900/50 text-xs">
                                                            <th className="py-2 px-3 text-center w-10 font-bold">
                                                                STT
                                                            </th>
                                                            <th className="py-2 px-3 text-left font-bold">
                                                                Tên sản phẩm
                                                            </th>
                                                            <th className="py-2 px-4 text-right w-32 font-bold">
                                                                Quy đổi (Kg)
                                                            </th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                                                        {section.items.map((item, idx) => (
                                                            <tr
                                                                key={item.key}
                                                                className="hover:bg-amber-50/40 dark:hover:bg-stone-800/60 transition-colors"
                                                            >
                                                                <td className="py-2 px-3 text-center text-stone-400 text-xs tabular-nums">
                                                                    {idx + 1}
                                                                </td>
                                                                <td className="py-2 px-3">
                                                                    <div className="font-medium text-stone-900 dark:text-stone-100 text-xs sm:text-sm">
                                                                        {item.productName}
                                                                    </div>
                                                                    <div className="text-[11px] text-stone-400">
                                                                        {item.rawSummary} • {item.lotCount} LOT
                                                                    </div>
                                                                </td>
                                                                <td className="py-2 px-4 text-right font-bold text-stone-900 dark:text-stone-100 tabular-nums">
                                                                    {formatKg(item.qtyKg)}
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        )}
                                    </div>
                                )
                            })}

                            {/* KHỐI 3+: CHI TIẾT TỪNG KHO KÝ GỬI NGOÀI (STT | Tên SP | ĐVT | Quy đổi Kg) */}
                            {includeConsignment &&
                                report.consignmentWarehouseSections.map(wh => (
                                    <div
                                        key={wh.warehouseId}
                                        className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-sm overflow-hidden"
                                    >
                                        <div className="px-4 py-2.5 bg-gradient-to-r from-amber-500 to-orange-500 text-white text-xs font-bold uppercase tracking-wider flex items-center justify-between">
                                            <span>Hàng hóa ký gửi tại {wh.warehouseName}</span>
                                            <span className="tabular-nums">{formatKg(wh.totalKg)} Kg</span>
                                        </div>
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-sm">
                                                <thead>
                                                    <tr className="bg-amber-50/80 dark:bg-amber-950/30 text-amber-950 dark:text-amber-200 border-b border-stone-200 dark:border-stone-800 text-xs">
                                                        <th className="py-2 px-3 text-center w-10 font-bold">STT</th>
                                                        <th className="py-2 px-3 text-left font-bold">Tên sản phẩm</th>
                                                        <th className="py-2 px-3 text-center font-bold">ĐVT</th>
                                                        <th className="py-2 px-4 text-right w-32 font-bold">
                                                            Quy đổi (Kg)
                                                        </th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                                                    {wh.items.map((item, idx) => (
                                                        <tr
                                                            key={item.key}
                                                            className="hover:bg-amber-50/40 dark:hover:bg-stone-800/50 transition-colors"
                                                        >
                                                            <td className="py-2 px-3 text-center text-stone-400 text-xs tabular-nums">
                                                                {idx + 1}
                                                            </td>
                                                            <td className="py-2 px-3">
                                                                <div className="font-medium text-stone-900 dark:text-stone-100 text-xs sm:text-sm">
                                                                    {item.productName}
                                                                </div>
                                                            </td>
                                                            <td className="py-2 px-3 text-center text-xs text-stone-600 dark:text-stone-300 whitespace-nowrap">
                                                                {item.unit}
                                                            </td>
                                                            <td className="py-2 px-4 text-right tabular-nums font-bold text-stone-900 dark:text-stone-100">
                                                                {formatKg(item.balanceKg)}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                    <tr className="bg-amber-200/80 dark:bg-amber-900/40 font-extrabold text-stone-900 dark:text-stone-100 border-t border-amber-400/70 text-xs sm:text-sm">
                                                        <td colSpan={3} className="py-2.5 px-3 uppercase">
                                                            TỔNG {wh.warehouseName}
                                                        </td>
                                                        <td className="py-2.5 px-4 text-right tabular-nums">
                                                            {formatKg(wh.totalKg)}
                                                        </td>
                                                    </tr>
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                ))}
                        </div>
                    </div>
                </>
            )}
        </div>
    )
}
