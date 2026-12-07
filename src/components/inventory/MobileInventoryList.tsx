import { formatQuantityFull } from '@/lib/numberUtils'

interface LotBreakdownItem {
    lotCode: string
    opening: number
    qtyIn: number
    qtyOut: number
    balance: number
}

interface InventoryItem {
    productCode: string
    productName: string
    warehouse: string
    unit: string
    opening: number
    qtyIn: number
    qtyOut: number
    balance: number
    categoryName?: string | null
    kg?: number
    isUnconvertible?: boolean
    lotBalance?: number
    lotDiff?: number
    lotBreakdown?: LotBreakdownItem[]
}

interface MobileInventoryListProps {
    items: InventoryItem[]
    showLotBalance?: boolean
    showBatchLots?: boolean
}

export default function MobileInventoryList({
    items,
    showLotBalance = false,
    showBatchLots = false,
}: MobileInventoryListProps) {
    if (items.length === 0) {
        return (
            <div className="p-8 text-center text-stone-500 bg-white rounded-xl border border-stone-200">
                Không có dữ liệu tồn kho trong giai đoạn này.
            </div>
        )
    }

    const UNCATEGORIZED = 'Chưa phân loại'
    const groupedMap = new Map<string, { categoryName: string; items: InventoryItem[]; totalBalance: number; totalKg: number }>()
    items.forEach(item => {
        const cat = (item.categoryName || '').trim() || UNCATEGORIZED
        if (!groupedMap.has(cat)) {
            groupedMap.set(cat, { categoryName: cat, items: [], totalBalance: 0, totalKg: 0 })
        }
        const g = groupedMap.get(cat)!
        g.items.push(item)
        g.totalBalance += item.balance || 0
        g.totalKg += item.kg || 0
    })
    const groups = Array.from(groupedMap.values()).sort((a, b) => {
        if (a.categoryName === UNCATEGORIZED && b.categoryName !== UNCATEGORIZED) return 1
        if (b.categoryName === UNCATEGORIZED && a.categoryName !== UNCATEGORIZED) return -1
        return a.categoryName.localeCompare(b.categoryName, 'vi')
    })

    return (
        <div className="space-y-5">
            {groups.map((group) => (
                <div key={group.categoryName} className="space-y-3">
                    <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs font-extrabold uppercase tracking-wide text-amber-950 truncate">
                                DANH MỤC: {group.categoryName}
                            </span>
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-200/70 text-amber-900 shrink-0">
                                {group.items.length}
                            </span>
                        </div>
                        <div className="text-right shrink-0 text-[11px] font-bold text-amber-900 tabular-nums">
                            SL: {formatQuantityFull(group.totalBalance)}
                            {group.totalKg > 0 && (
                                <span className="ml-1.5 font-normal italic">({formatQuantityFull(group.totalKg)} kg)</span>
                            )}
                        </div>
                    </div>
                    {group.items.map((item, idx) => (
                <div
                    key={`${group.categoryName}_${idx}`}
                    className={`bg-white p-4 rounded-xl border border-stone-200 shadow-sm space-y-3 ${item.isUnconvertible ? 'bg-orange-50' : ''}`}
                >
                    {/* Header */}
                    <div className="flex justify-between items-start gap-2">
                        <div>
                            <div className="font-mono text-xs font-medium text-stone-500 mb-0.5">
                                {item.warehouse} • {item.productCode || 'N/A'}
                            </div>
                            <h3 className="font-bold text-stone-900 leading-tight">{item.productName}</h3>
                            {item.isUnconvertible && (
                                <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-100 text-orange-600 border border-orange-200">
                                    Chưa thể quy đổi
                                </span>
                            )}
                        </div>
                        <div className="text-xs font-medium bg-stone-100 px-2 py-1 rounded text-stone-600 shrink-0">
                            {item.unit}
                        </div>
                    </div>

                    {/* Grid Stats */}
                    <div className="grid grid-cols-2 gap-3 pt-2 border-t border-stone-100">
                        <div>
                            <div className="text-xs text-stone-500">Tồn đầu</div>
                            <div className="font-medium text-stone-700">{formatQuantityFull(item.opening)}</div>
                        </div>
                        <div>
                            <div className="text-xs text-stone-500">Tồn cuối</div>
                            <div className="font-bold text-stone-900">{formatQuantityFull(item.balance)}</div>
                        </div>
                        {showLotBalance && (
                            <div className="bg-purple-50 p-1.5 rounded-lg border border-purple-100 col-span-2 flex justify-between items-center">
                                <span className="text-xs text-purple-700 font-bold">Tồn kho theo LOT:</span>
                                <span className={`font-mono font-bold text-sm ${Math.abs(item.lotDiff !== undefined ? item.lotDiff : ((item.lotBalance || 0) - item.balance)) >= 0.001 ? 'text-red-600' : 'text-purple-800'}`}>
                                    {formatQuantityFull(item.lotBalance || 0)}
                                    {Math.abs(item.lotDiff !== undefined ? item.lotDiff : ((item.lotBalance || 0) - item.balance)) >= 0.001 && (
                                        <span className="text-[10px] text-red-500 font-normal ml-1">
                                            (lệch {(item.lotDiff !== undefined ? item.lotDiff : ((item.lotBalance || 0) - item.balance)) > 0 ? '+' : ''}{formatQuantityFull(item.lotDiff !== undefined ? item.lotDiff : ((item.lotBalance || 0) - item.balance))})
                                        </span>
                                    )}
                                </span>
                            </div>
                        )}
                        <div>
                            <div className="text-xs text-stone-500">Nhập</div>
                            <div className="font-medium text-emerald-600">+{formatQuantityFull(item.qtyIn)}</div>
                        </div>
                        <div>
                            <div className="text-xs text-stone-500">Xuất</div>
                            <div className="font-medium text-rose-600">-{formatQuantityFull(item.qtyOut)}</div>
                        </div>
                    </div>

                    {showBatchLots && item.lotBreakdown && item.lotBreakdown.length > 0 && (
                        <div className="pt-2 border-t border-violet-100 space-y-1.5">
                            <div className="text-[11px] font-bold text-violet-700">
                                Chi tiết theo Số Lô ({item.lotBreakdown.length})
                            </div>
                            <div className="space-y-1">
                                {item.lotBreakdown.map((lb, lbIdx) => (
                                    <div
                                        key={lbIdx}
                                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-violet-50/70 border border-violet-100 text-xs"
                                    >
                                        <span className="font-mono font-bold text-violet-800 truncate">
                                            {lb.lotCode ? `Lô: ${lb.lotCode}` : 'Chưa gắn số lô'}
                                        </span>
                                        <div className="flex items-center gap-2 shrink-0 text-[11px]">
                                            <span className="text-emerald-600 font-semibold">+{formatQuantityFull(lb.qtyIn)}</span>
                                            <span className="text-rose-600 font-semibold">-{formatQuantityFull(lb.qtyOut)}</span>
                                            <span className="font-extrabold text-stone-900">
                                                Tồn: {formatQuantityFull(lb.balance)}
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
                    ))}
                </div>
            ))}
        </div>
    )
}
