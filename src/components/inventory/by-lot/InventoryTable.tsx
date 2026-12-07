import React, { useMemo, useState } from 'react'
import { ChevronRight, ChevronDown, Loader2, Calendar } from 'lucide-react'
import { formatQuantityFull } from '@/lib/numberUtils'
import { TagDisplay } from '@/components/lots/TagDisplay'
import { GroupedProduct } from './types'

interface InventoryTableProps {
    groupedInventory: GroupedProduct[]
    expandedProducts: Set<string>
    toggleExpand: (key: string) => void
    loading: boolean
    viewMode?: 'lot' | 'month'
    categoryMap?: Record<string, string>
}

export function InventoryTable({
    groupedInventory,
    expandedProducts,
    toggleExpand,
    loading,
    viewMode = 'lot',
    categoryMap = {}
}: InventoryTableProps) {
    const [expandedLsx, setExpandedLsx] = useState<Set<string>>(new Set())
    const [expandedMonths, setExpandedMonths] = useState<Set<string>>(new Set())

    const toggleLsxExpand = (lsxKey: string) => {
        setExpandedLsx(prev => {
            const next = new Set(prev)
            if (next.has(lsxKey)) next.delete(lsxKey)
            else next.add(lsxKey)
            return next
        })
    }

    const toggleMonthExpand = (monthKey: string) => {
        setExpandedMonths(prev => {
            const next = new Set(prev)
            if (next.has(monthKey)) next.delete(monthKey)
            else next.add(monthKey)
            return next
        })
    }

    // Gom nhóm theo Danh mục để hiển thị tiêu đề lớn giống báo cáo Excel & tab Tồn kho kế toán
    // (Đặt trước early return `if (loading)` để tuân thủ Rules of Hooks)
    const categoryGroups = useMemo(() => {
        const UNCATEGORIZED = 'Chưa phân loại'
        const map = new Map<string, {
            categoryName: string
            items: GroupedProduct[]
            totalQuantity: number
        }>()

        groupedInventory.forEach(item => {
            const firstCatId = item.categoryIds?.[0]
            const catName = (firstCatId && categoryMap[firstCatId]) ? categoryMap[firstCatId] : UNCATEGORIZED
            if (!map.has(catName)) {
                map.set(catName, { categoryName: catName, items: [], totalQuantity: 0 })
            }
            const g = map.get(catName)!
            g.items.push(item)
            g.totalQuantity += item.totalQuantity || 0
        })

        return Array.from(map.values()).sort((a, b) => {
            if (a.categoryName === UNCATEGORIZED && b.categoryName !== UNCATEGORIZED) return 1
            if (b.categoryName === UNCATEGORIZED && a.categoryName !== UNCATEGORIZED) return -1
            return a.categoryName.localeCompare(b.categoryName, 'vi')
        })
    }, [groupedInventory, categoryMap])

    if (loading) {
        return (
            <div className="p-8 text-center text-stone-500 bg-white dark:bg-stone-900 rounded-lg border border-stone-200 dark:border-stone-800">
                <div className="flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang tải dữ liệu...</span>
                </div>
            </div>
        )
    }

    // Check if any product with variants is currently expanded
    const hasAnyExpanded = groupedInventory.some(item => {
        const variantKeys = Array.from(item.variants.keys())
        const hasOnlyNoTag = item.variants.size === 1 && variantKeys[0] === 'Không có mã phụ'
        const hasVariants = item.variants.size > 0 && !hasOnlyNoTag
        return expandedProducts.has(item.key) && hasVariants
    })
    const hasCategories = Object.keys(categoryMap).length > 0
    const columnCount = hasAnyExpanded ? 5 : 4

    return (
        <div className="rounded-md border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                    <thead className="bg-stone-50 dark:bg-stone-800/50 text-stone-500 dark:text-stone-400 font-medium">
                        <tr>
                            <th className="px-4 py-3">Mã SP</th>
                            <th className="px-4 py-3">Tên sản phẩm</th>
                            <th className="px-4 py-3 text-right">Số lượng</th>
                            {hasAnyExpanded && <th className="px-4 py-3 text-right w-28">SL chi tiết</th>}
                            <th className="px-4 py-3 text-center w-24">ĐVT</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
                        {groupedInventory.length === 0 ? (
                            <tr>
                                <td colSpan={columnCount} className="px-4 py-8 text-center text-stone-500">
                                    Không tìm thấy dữ liệu.
                                </td>
                            </tr>
                        ) : (
                            categoryGroups.map((group) => (
                                <React.Fragment key={`lot_cat_${group.categoryName}`}>
                                    {hasCategories && (
                                        <tr className="bg-amber-50/90 dark:bg-amber-950/35 border-y-2 border-amber-200/80 dark:border-amber-800/60">
                                            <td colSpan={2} className="px-4 py-3">
                                                <div className="flex items-center gap-2.5 flex-wrap">
                                                    <span className="text-sm font-extrabold uppercase tracking-wide text-amber-950 dark:text-amber-200">
                                                        DANH MỤC: {group.categoryName}
                                                    </span>
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-200/70 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 tabular-nums">
                                                        {group.items.length} dòng
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 text-right tabular-nums text-sm font-extrabold text-amber-950 dark:text-amber-100">
                                                {formatQuantityFull(group.totalQuantity)}
                                            </td>
                                            {hasAnyExpanded && <td className="px-4 py-3"></td>}
                                            <td className="px-4 py-3"></td>
                                        </tr>
                                    )}
                                    {group.items.map((item) => {
                                        const isExpanded = expandedProducts.has(item.key)
                                        // Check if product has meaningful variants (not just "Không có mã phụ")
                                        const variantKeys = Array.from(item.variants.keys())
                                        const hasOnlyNoTag = item.variants.size === 1 && variantKeys[0] === 'Không có mã phụ'
                                        const hasVariants = item.variants.size > 0 && !hasOnlyNoTag
                                        const variantCount = item.variants.size

                                        return (
                                            <React.Fragment key={item.key}>
                                                <tr
                                                    className={`hover:bg-stone-50 dark:hover:bg-stone-800/50 transition-colors ${hasVariants ? 'cursor-pointer' : ''} ${isExpanded && hasVariants ? 'bg-emerald-50 dark:bg-emerald-900/20 border-l-2 border-emerald-500' : ''}`}
                                                    onClick={() => hasVariants && toggleExpand(item.key)}
                                                >
                                                    <td className="px-4 py-3 font-mono text-emerald-600 font-medium">
                                                        <div className="flex items-center gap-2">
                                                            {item.productSku}
                                                            {hasVariants && (
                                                                <span
                                                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold transition ${isExpanded
                                                                        ? 'bg-emerald-600 text-white'
                                                                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                                                                        }`}
                                                                >
                                                                    {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                                                    {variantCount}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">{item.productName}</td>
                                                    <td className="px-4 py-3 text-right font-bold text-stone-900 dark:text-stone-100 tabular-nums">
                                                        {formatQuantityFull(item.totalQuantity)}
                                                    </td>
                                                    {hasAnyExpanded && (
                                                        <td className="px-4 py-3 text-right font-medium text-stone-700 dark:text-stone-300 tabular-nums">
                                                            {isExpanded && hasVariants ? formatQuantityFull(item.totalQuantity) : '—'}
                                                        </td>
                                                    )}
                                                    <td className="px-4 py-3 text-center text-stone-500">{item.unit}</td>
                                                </tr>
                                        {/* Expanded Variants */}
                                        {isExpanded && hasVariants && (() => {
                                            if (viewMode === 'month') {
                                                const monthGroups = new Map<string, { totalQty: number, items: { tag: string, qty: number }[] }>()
                                                
                                                Array.from(item.variants.entries()).forEach(([variantKey, qty]) => {
                                                    const parts = variantKey.split('__')
                                                    const monthName = parts[0] || 'Không xác định'
                                                    const compositeTag = parts[1] || 'Không có mã phụ'
                                                    
                                                    if (!monthGroups.has(monthName)) {
                                                        monthGroups.set(monthName, { totalQty: 0, items: [] })
                                                    }
                                                    const group = monthGroups.get(monthName)!
                                                    group.totalQty += qty
                                                    group.items.push({ tag: compositeTag, qty })
                                                })

                                                const sortedMonths = Array.from(monthGroups.keys()).sort((a, b) => {
                                                    if (a === 'Không xác định') return 1
                                                    if (b === 'Không xác định') return -1
                                                    const getYearMonth = (s: string) => {
                                                        const m = s.match(/Tháng (\d+)\/(\d+)/)
                                                        if (m) return Number(m[2]) * 100 + Number(m[1])
                                                        return 0
                                                    }
                                                    return getYearMonth(b) - getYearMonth(a)
                                                })

                                                const rows: React.ReactNode[] = []

                                                sortedMonths.forEach((monthName) => {
                                                    const group = monthGroups.get(monthName)!
                                                    const monthKey = `${item.key}-${monthName}`
                                                    const isMonthExpanded = expandedMonths.has(monthKey)

                                                    rows.push(
                                                        <tr key={monthKey} 
                                                            className="bg-emerald-50/20 hover:bg-emerald-50/40 dark:bg-emerald-950/10 dark:hover:bg-emerald-950/20 transition-colors cursor-pointer border-l-2 border-emerald-400"
                                                            onClick={(e) => { e.stopPropagation(); toggleMonthExpand(monthKey); }}
                                                        >
                                                            <td className="px-4 py-2 pl-10" colSpan={2}>
                                                                <div className="flex items-center gap-2 text-sm font-bold text-emerald-800 dark:text-emerald-400">
                                                                    {isMonthExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                                                    <Calendar size={14} className="text-emerald-600" />
                                                                    <span>{monthName}</span>
                                                                </div>
                                                            </td>
                                                            <td className="px-4 py-2 text-right text-stone-400">—</td>
                                                            <td className="px-4 py-2 text-right font-bold text-emerald-700 dark:text-emerald-400">
                                                                {formatQuantityFull(group.totalQty)}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-stone-500">{item.unit}</td>
                                                        </tr>
                                                    )

                                                    if (isMonthExpanded) {
                                                        const lsxGroups = new Map<string, { totalQty: number, items: { tag: string, qty: number }[] }>()
                                                        const nonLsxItems: { tag: string, qty: number }[] = []

                                                        group.items.forEach(subItem => {
                                                            const tagStr = subItem.tag
                                                            const qty = subItem.qty
                                                            
                                                            if (tagStr.includes('LSX: ')) {
                                                                const parts = tagStr.split('; ').map(p => p.trim())
                                                                const lsxPart = parts.find(p => p.startsWith('LSX: '))
                                                                if (lsxPart) {
                                                                    const otherParts = parts.filter(p => !p.startsWith('LSX: '))
                                                                    const subTags = otherParts.length > 0 ? otherParts.join('; ') : 'Không có mã phụ'
                                                                    if (!lsxGroups.has(lsxPart)) {
                                                                        lsxGroups.set(lsxPart, { totalQty: 0, items: [] })
                                                                    }
                                                                    const lsxGrp = lsxGroups.get(lsxPart)!
                                                                    lsxGrp.totalQty += qty
                                                                    lsxGrp.items.push({ tag: subTags, qty })
                                                                    return
                                                                }
                                                            }
                                                            nonLsxItems.push({ tag: tagStr, qty })
                                                        })

                                                        Array.from(lsxGroups.entries()).sort((a, b) => b[1].totalQty - a[1].totalQty).forEach(([lsxName, lsxGrp]) => {
                                                            const lsxKey = `${monthKey}-${lsxName}`
                                                            const isLsxExpanded = expandedLsx.has(lsxKey)

                                                            rows.push(
                                                                <tr key={lsxKey} 
                                                                    className="bg-orange-50/30 hover:bg-orange-100/40 dark:bg-orange-950/10 dark:hover:bg-orange-950/20 transition-colors cursor-pointer border-l-[3px] border-orange-300"
                                                                    onClick={(e) => { e.stopPropagation(); toggleLsxExpand(lsxKey); }}
                                                                >
                                                                    <td className="px-4 py-2 pl-14" colSpan={2}>
                                                                        <div className="flex items-center gap-2 text-xs font-semibold text-orange-700 dark:text-orange-400">
                                                                            {isLsxExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                                                            <TagDisplay tags={[lsxName]} />
                                                                        </div>
                                                                    </td>
                                                                    <td className="px-4 py-2 text-right text-stone-400">—</td>
                                                                    <td className="px-4 py-2 text-right font-semibold text-orange-600 dark:text-orange-400">
                                                                        {formatQuantityFull(lsxGrp.totalQty)}
                                                                    </td>
                                                                    <td className="px-4 py-2 text-center text-stone-500">{item.unit}</td>
                                                                </tr>
                                                            )

                                                            if (isLsxExpanded) {
                                                                lsxGrp.items.sort((a, b) => (a.tag === 'Không có mã phụ' ? 1 : b.tag === 'Không có mã phụ' ? -1 : b.qty - a.qty)).forEach((subItem, sIdx) => {
                                                                    const isNoTag = subItem.tag === 'Không có mã phụ'
                                                                    rows.push(
                                                                        <tr key={`${lsxKey}-sub-${sIdx}`} className="bg-stone-50/30 dark:bg-stone-900/30 hover:bg-stone-100/30 transition-colors border-l border-orange-200">
                                                                            <td className="px-4 py-1.5 pl-20" colSpan={2}>
                                                                                <div className="flex items-center gap-1.5 text-xs">
                                                                                    <ChevronRight size={10} className="text-stone-300" />
                                                                                    {isNoTag ? (
                                                                                        <span className="italic text-stone-400">Không có mã phụ</span>
                                                                                    ) : (
                                                                                        <TagDisplay tags={[subItem.tag]} placeholderMap={{ '@': item.productSku }} />
                                                                                    )}
                                                                                </div>
                                                                            </td>
                                                                            <td className="px-4 py-1.5 text-right text-stone-400">—</td>
                                                                            <td className="px-4 py-1.5 text-right text-xs text-stone-600 dark:text-stone-400">
                                                                                {formatQuantityFull(subItem.qty)}
                                                                            </td>
                                                                            <td className="px-4 py-1.5 text-center text-[11px] text-stone-400">{item.unit}</td>
                                                                        </tr>
                                                                    )
                                                                })
                                                            }
                                                        })

                                                        nonLsxItems.sort((a, b) => (a.tag === 'Không có mã phụ' ? 1 : b.tag === 'Không có mã phụ' ? -1 : b.qty - a.qty)).forEach((subItem, sIdx) => {
                                                            const isNoTag = subItem.tag === 'Không có mã phụ'
                                                            rows.push(
                                                                <tr key={`${monthKey}-nonlsx-${sIdx}`} className={`transition-colors ${isNoTag ? 'bg-amber-50/30 dark:bg-amber-950/10 border-l-[3px] border-amber-300' : 'bg-stone-50/20 dark:bg-stone-900/10 hover:bg-stone-100/20'}`}>
                                                                    <td className="px-4 py-2 pl-14" colSpan={2}>
                                                                        <div className="flex items-center gap-2 text-xs">
                                                                            <ChevronRight size={12} className="text-stone-400" />
                                                                            {isNoTag ? (
                                                                                <span className="italic text-stone-400">Gốc ( còn lại )</span>
                                                                            ) : (
                                                                                <TagDisplay tags={[subItem.tag]} placeholderMap={{ '@': item.productSku }} />
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                    <td className="px-4 py-2 text-right text-stone-400">—</td>
                                                                    <td className="px-4 py-2 text-right text-xs text-stone-700 dark:text-stone-300">
                                                                        {formatQuantityFull(subItem.qty)}
                                                                    </td>
                                                                    <td className="px-4 py-2 text-center text-[11px] text-stone-400">{item.unit}</td>
                                                                </tr>
                                                            )
                                                        })
                                                    }
                                                })

                                                return <>{rows}</>
                                            }

                                            const lsxGroups = new Map<string, { totalQty: number, items: { tag: string, qty: number }[] }>()
                                            const nonLsxItems: { tag: string, qty: number }[] = []

                                            Array.from(item.variants.entries()).forEach(([tagStr, qty]) => {
                                                if (tagStr.includes('LSX: ')) {
                                                    const parts = tagStr.split('; ').map(p => p.trim())
                                                    const lsxPart = parts.find(p => p.startsWith('LSX: '))
                                                    if (lsxPart) {
                                                        const otherParts = parts.filter(p => !p.startsWith('LSX: '))
                                                        const subTags = otherParts.length > 0 ? otherParts.join('; ') : 'Không có mã phụ'
                                                        if (!lsxGroups.has(lsxPart)) {
                                                            lsxGroups.set(lsxPart, { totalQty: 0, items: [] })
                                                        }
                                                        const group = lsxGroups.get(lsxPart)!
                                                        group.totalQty += qty
                                                        group.items.push({ tag: subTags, qty })
                                                        return
                                                    }
                                                }
                                                nonLsxItems.push({ tag: tagStr, qty })
                                            })

                                            const rows: React.ReactNode[] = []

                                            Array.from(lsxGroups.entries()).sort((a, b) => b[1].totalQty - a[1].totalQty).forEach(([lsxName, group], idx) => {
                                                const lsxKey = `${item.key}-${lsxName}`
                                                const isLsxExpanded = expandedLsx.has(lsxKey)

                                                rows.push(
                                                    <tr key={lsxKey} 
                                                        className="bg-orange-50/40 hover:bg-orange-100/50 dark:bg-orange-900/20 dark:hover:bg-orange-900/30 transition-colors cursor-pointer border-l-2 border-orange-400"
                                                        onClick={(e) => { e.stopPropagation(); toggleLsxExpand(lsxKey); }}
                                                    >
                                                        <td className="px-4 py-2 pl-10" colSpan={2}>
                                                            <div className="flex items-center gap-2 text-sm font-bold text-orange-800 dark:text-orange-400">
                                                                {isLsxExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                                                <TagDisplay tags={[lsxName]} />
                                                            </div>
                                                        </td>
                                                        <td className="px-4 py-2 text-right text-stone-400">—</td>
                                                        <td className="px-4 py-2 text-right font-bold text-orange-700 dark:text-orange-300">
                                                            {formatQuantityFull(group.totalQty)}
                                                        </td>
                                                        <td className="px-4 py-2 text-center text-stone-500">{item.unit}</td>
                                                    </tr>
                                                )

                                                if (isLsxExpanded) {
                                                    group.items.sort((a, b) => (a.tag === 'Không có mã phụ' ? 1 : b.tag === 'Không có mã phụ' ? -1 : b.qty - a.qty)).forEach((subItem, sIdx) => {
                                                        const isNoTag = subItem.tag === 'Không có mã phụ'
                                                        rows.push(
                                                            <tr key={`${lsxKey}-sub-${sIdx}`} className="bg-stone-50/50 dark:bg-stone-900/50 transition-colors hover:bg-stone-100/50 dark:hover:bg-stone-800/50 border-l border-orange-200 dark:border-orange-900/30">
                                                                <td className="px-4 py-2 pl-16" colSpan={2}>
                                                                    <div className="flex items-center gap-2 text-sm">
                                                                        <ChevronRight size={14} className="text-stone-300" />
                                                                        {isNoTag ? (
                                                                            <span className="italic text-stone-400">Không có mã phụ</span>
                                                                        ) : (
                                                                            <TagDisplay tags={[subItem.tag]} placeholderMap={{ '@': item.productSku }} />
                                                                        )}
                                                                    </div>
                                                                </td>
                                                                <td className="px-4 py-2 text-right text-stone-400">—</td>
                                                                <td className="px-4 py-2 text-right font-medium text-stone-700 dark:text-stone-300">
                                                                    {formatQuantityFull(subItem.qty)}
                                                                </td>
                                                                <td className="px-4 py-2 text-center text-stone-500">{item.unit}</td>
                                                            </tr>
                                                        )
                                                    })
                                                }
                                            })

                                            nonLsxItems.sort((a, b) => (a.tag === 'Không có mã phụ' ? 1 : b.tag === 'Không có mã phụ' ? -1 : b.qty - a.qty)).forEach((subItem, sIdx) => {
                                                const isNoTag = subItem.tag === 'Không có mã phụ'
                                                rows.push(
                                                    <tr key={`${item.key}-nonlsx-${sIdx}`} className={`transition-colors ${isNoTag ? 'bg-amber-50 dark:bg-amber-900/20 border-l-2 border-amber-400' : 'bg-stone-50/50 dark:bg-stone-900/50 hover:bg-stone-100/50 dark:hover:bg-stone-800/50'}`}>
                                                        <td className="px-4 py-2 pl-10" colSpan={2}>
                                                            <div className="flex items-center gap-2 text-sm">
                                                                <ChevronRight size={14} className="text-stone-400" />
                                                                {isNoTag ? (
                                                                    <span className="italic text-stone-400">Gốc ( còn lại )</span>
                                                                ) : (
                                                                    <TagDisplay tags={[subItem.tag]} placeholderMap={{ '@': item.productSku }} />
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="px-4 py-2 text-right text-stone-400">—</td>
                                                        <td className="px-4 py-2 text-right font-medium text-stone-700 dark:text-stone-300">
                                                            {formatQuantityFull(subItem.qty)}
                                                        </td>
                                                        <td className="px-4 py-2 text-center text-stone-500">{item.unit}</td>
                                                    </tr>
                                                )
                                            })

                                            return <>{rows}</>
                                        })()}
                                    </React.Fragment>
                                )
                            })}
                                </React.Fragment>
                            ))
                        )}
                    </tbody>
                </table>
            </div>
            <div className="text-xs text-stone-500 text-right mt-2 p-2">
                * Dữ liệu được nhóm theo {hasCategories ? 'Danh mục, ' : ''}Sản phẩm và Mã phụ
            </div>
        </div>
    )
}
