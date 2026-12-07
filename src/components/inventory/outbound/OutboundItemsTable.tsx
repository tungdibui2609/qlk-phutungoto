import React, { useState, useMemo } from 'react'
import { Trash2, ChevronDown, FileSpreadsheet } from 'lucide-react'
import { Combobox } from '@/components/ui/Combobox'
import { Product, Unit, OrderItem, MasterTagOption } from '@/components/inventory/types'
import { ItemUnitSelect } from '../shared/ItemUnitSelect'
import { QuantityInput } from '@/components/ui/QuantityInput'
import { formatQuantityFull } from '@/lib/numberUtils'
import { useToast } from '@/components/ui/ToastProvider'
import { parseClipboardText, parseClipboardQuantities, applyProductPaste, applyQuantityPaste } from '@/lib/orderPasteUtils'
import { ExcelPasteModal } from '../shared/ExcelPasteModal'
import { CategoryStockHint } from '../shared/CategoryStockHint'

interface OutboundItemsTableProps {
    items: OrderItem[]
    products: Product[]
    units: Unit[]
    categories: any[]
    masterTags?: MasterTagOption[]
    updateItem: (id: string, field: keyof OrderItem, value: any) => void
    removeItem: (id: string) => void
    targetUnit: string
    hasModule: (id: string) => boolean
    compact?: boolean
    displayInternalCode?: boolean
    convertUnit: (productId: string | null, fromUnit: string | null, toUnit: string | null, qty: number, baseUnit: string | null) => number
    setItems?: React.Dispatch<React.SetStateAction<OrderItem[]>>
    checkUnbundle?: (productId: string, unit: string, qty: number) => { needsUnbundle: boolean, unbundleInfo?: string }
    hideStockCheck?: boolean
}

function OutboundItemsTableComponent({
    items, products, units, categories, masterTags = [], updateItem, removeItem, targetUnit, hasModule, compact, displayInternalCode, convertUnit,
    setItems, checkUnbundle, hideStockCheck = false
}: OutboundItemsTableProps) {
    const { showToast } = useToast()
    const [isExcelModalOpen, setIsExcelModalOpen] = useState(false)
    const [editingValue, setEditingValue] = useState<{ id: string, field: string, value: string } | null>(null)

    // Performance: Memoize options, product lookup, and accumulated stock quantity
    const productOptions = useMemo(() => {
        return products.map(p => {
            const displaySku = displayInternalCode && p.internal_code ? p.internal_code : p.sku
            const displayName = displayInternalCode && p.internal_name ? p.internal_name : p.name
            return {
                value: p.id,
                label: `${displaySku} - ${displayName}`,
                sku: displaySku || '',
                name: displayName || '',
                aliases: (p as any).aliases || ''
            }
        })
    }, [products, displayInternalCode])

    const productMap = useMemo(() => {
        const map = new Map<string, Product>()
        for (const p of products) {
            map.set(p.id, p)
        }
        return map
    }, [products])

    const productOptionMap = useMemo(() => {
        const map = new Map<string, any>()
        for (const opt of productOptions) {
            map.set(opt.value, opt)
        }
        return map
    }, [productOptions])

    const productBaseQtyMap = useMemo(() => {
        const map = new Map<string, number>()
        for (const i of items) {
            if (!i.productId) continue
            const rowProd = productMap.get(i.productId)
            const rowBaseQty = (rowProd && i.unit && i.quantity)
                ? convertUnit(i.productId, i.unit, rowProd.unit || null, Number(i.quantity) || 0, rowProd.unit || null)
                : (Number(i.quantity) || 0)
            map.set(i.productId, (map.get(i.productId) || 0) + rowBaseQty)
        }
        return map
    }, [items, productMap, convertUnit])

    const handleInputFocus = (id: string, field: string, currentVal: number | string | null | undefined) => {
        const displayVal = currentVal?.toString().replace('.', ',') || ''
        setEditingValue({ id, field, value: displayVal })
    }

    const handleInputChange = (id: string, field: keyof OrderItem, rawValue: string) => {
        setEditingValue({ id, field, value: rawValue })
        const normalized = rawValue.replace(',', '.')
        const numericVal = parseFloat(normalized)
        if (!isNaN(numericVal)) {
            updateItem(id, field, numericVal)
        } else if (rawValue === '') {
            updateItem(id, field, 0)
        }
    }

    const handleProductPaste = (startIndex: number, e: React.ClipboardEvent) => {
        if (!setItems) return
        const text = e.clipboardData?.getData('text')
        if (!text) return

        if (text.includes('\n') || text.includes('\r') || text.includes('\t')) {
            e.preventDefault()
            e.stopPropagation()

            const parsedRows = parseClipboardText(text)
            if (parsedRows.length === 0) return

            const { newItems, matchedCount, unmatchedCodes } = applyProductPaste({
                currentItems: items,
                startIndex,
                parsedRows,
                products,
                checkUnbundleFn: checkUnbundle
            })

            setItems(newItems)

            if (unmatchedCodes.length === 0) {
                showToast(`Đã dán thành công ${parsedRows.length} dòng sản phẩm từ Excel!`, 'success')
            } else {
                showToast(`Đã dán ${parsedRows.length} dòng (${matchedCount} khớp kho, ${unmatchedCodes.length} mã chưa có trong danh mục).`, 'warning')
            }
        }
    }

    const handleQuantityPaste = (startIndex: number, e: React.ClipboardEvent) => {
        if (!setItems) return
        const text = e.clipboardData?.getData('text')
        if (!text) return

        if (text.includes('\n') || text.includes('\r') || text.includes('\t')) {
            e.preventDefault()
            e.stopPropagation()

            const quantities = parseClipboardQuantities(text)
            if (quantities.length === 0) return

            const { newItems, updatedCount } = applyQuantityPaste({
                currentItems: items,
                startIndex,
                quantities,
                products,
                checkUnbundleFn: checkUnbundle
            })

            setItems(newItems)
            showToast(`Đã gán số lượng cho ${updatedCount} dòng từ Excel!`, 'success')
        }
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <h3 className="font-bold text-stone-900 dark:text-white">Chi tiết hàng hóa</h3>
                    <span className="text-[11px] text-stone-400 font-normal">
                        ({items.length} dòng)
                    </span>
                </div>
                {setItems && (
                    <button
                        type="button"
                        onClick={() => setIsExcelModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 rounded-lg border border-emerald-200/60 dark:border-emerald-800/60 transition-colors cursor-pointer"
                        title="Dán nhanh danh sách mã sản phẩm và số lượng từ Excel"
                    >
                        <FileSpreadsheet size={14} />
                        <span>Dán từ Excel</span>
                    </button>
                )}
            </div>

            {/* Desktop Table View */}
            <div className="hidden md:block border border-stone-200 dark:border-zinc-700 rounded-xl overflow-visible">
                <table className={`w-full text-left ${compact ? 'text-xs' : 'text-xs'}`}>
                    <thead className="bg-stone-50 dark:bg-zinc-800/50 text-stone-500 font-medium text-center text-xs">
                        <tr className="align-top">
                            <th className="px-4 py-3 w-10">#</th>
                            <th className="px-4 py-3 min-w-[370px] text-left">Sản phẩm</th>
                            <th className="px-4 py-3 w-32">ĐVT</th>
                            {hasModule('outbound_batch_lot') && (
                                <th className="px-4 py-3 w-36 text-center text-purple-700 dark:text-purple-400">
                                    <div>Số Lô / Batch</div>
                                    <div className="text-[10px] font-normal text-stone-400">(Xuất theo Lô)</div>
                                </th>
                            )}
                            {hasModule('outbound_oem') && (
                                <th className="px-4 py-3 w-36 text-center text-blue-700 dark:text-blue-400">
                                    <div>Khách hàng OEM</div>
                                    <div className="text-[10px] font-normal text-stone-400">(Thương hiệu)</div>
                                </th>
                            )}
                            <th className="px-4 py-3 w-48 text-right">
                                <div className="flex flex-col items-center w-fit ml-auto">
                                    <span>SL</span>
                                    <span>Thực xuất</span>
                                </div>
                            </th>
                            {hasModule('outbound_conversion') && targetUnit && (
                                <th className="px-4 py-3 w-32 text-center text-orange-600">
                                    <div>SL Quy đổi</div>
                                    <div className="text-[10px] font-normal">({targetUnit})</div>
                                </th>
                            )}
                            {hasModule('outbound_financials') && (
                                <>
                                    <th className="px-4 py-3 w-40 text-right">Đơn giá</th>
                                    <th className="px-4 py-3 w-32 text-right">Thành tiền</th>
                                </>
                            )}
                            <th className="px-4 py-3">Ghi chú</th>
                            <th className="px-4 py-3 w-10"></th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                        {items.map((item, index) => {
                            const product = productMap.get(item.productId)
                            const stockAvailable = product?.stock_quantity ?? 0
                            const totalProductBaseQty = productBaseQtyMap.get(item.productId) || 0
                            const isOverStock = !hideStockCheck && Boolean(product && (totalProductBaseQty > stockAvailable + 0.0001))
                            const isStockZero = !hideStockCheck && Boolean(product && stockAvailable <= 0)

                            return (
                                <tr key={item.id} className="group hover:bg-stone-50 dark:hover:bg-zinc-800/30">
                                    <td className="px-4 py-3 text-stone-400">{index + 1}</td>
                                    <td className="px-4 py-3 align-top">
                                        <Combobox
                                            options={productOptions}
                                            optionsMap={productOptionMap}
                                            value={item.productId}
                                            onChange={(val) => updateItem(item.id, 'productId', val)}
                                            onPaste={(e) => handleProductPaste(index, e)}
                                            placeholder="-- Chọn SP --"
                                            className="w-full"
                                            renderValue={(option) => (
                                                <div className="flex flex-col text-left w-full">
                                                    <div className="text-[10px] text-stone-500 font-mono mb-0.5">{option.sku}</div>
                                                    <div className="font-medium text-xs text-stone-900 dark:text-gray-100 line-clamp-2 leading-tight">
                                                        {option.name}
                                                    </div>
                                                </div>
                                            )}
                                        />
                                        {!hideStockCheck && product && (
                                            <div className="mt-1 flex flex-col gap-0.5 text-[10px]">
                                                <div className="flex items-center gap-1.5 pt-0.5 border-t border-stone-100 dark:border-zinc-800/50 mt-0.5">
                                                    <span className="text-stone-400">Tồn kho:</span>
                                                    <span className={`font-bold ${stockAvailable <= 0 ? 'text-red-500' : 'text-blue-600'}`}>
                                                        {product.stock_details || `${formatQuantityFull(stockAvailable)} ${product.unit}`}
                                                    </span>
                                                </div>
                                                {product.stock_details && product.unit && !product.stock_details.toLowerCase().includes(product.unit.toLowerCase()) && (
                                                    <div className="text-[9px] text-stone-400 italic">
                                                        (~ {formatQuantityFull(stockAvailable)} {product.unit})
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                        <div className="mt-2 space-y-1">
                                            <div className={`grid gap-1.5 ${categories && categories.length > 0 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                                                {categories && categories.length > 0 && (
                                                    <select
                                                        value={item.categoryId || ''}
                                                        onChange={(e) => updateItem(item.id, 'categoryId', e.target.value)}
                                                        className="w-full bg-stone-50 dark:bg-zinc-800/50 border border-stone-200 dark:border-zinc-700 rounded px-2 py-1 text-[10px] text-stone-600 dark:text-stone-300 outline-none focus:border-orange-500"
                                                    >
                                                        <option value="">-- Chọn danh mục --</option>
                                                        {categories.map(c => (
                                                            <option key={c.id} value={c.id}>{c.name}</option>
                                                        ))}
                                                    </select>
                                                )}
                                                <select
                                                    value={item.tag || ''}
                                                    onChange={(e) => updateItem(item.id, 'tag', e.target.value || null)}
                                                    title="Mã phụ (Tag) từ danh sách Quản lý Mã Phụ — mã có dấu ★ sẽ gắn vào tên SP và tách dòng tồn kho"
                                                    className={`w-full rounded px-2 py-1 text-[10px] outline-none transition-colors ${
                                                        item.tag
                                                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 font-semibold focus:border-emerald-500'
                                                            : 'bg-stone-50 dark:bg-zinc-800/50 border border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-stone-300 focus:border-orange-500'
                                                    }`}
                                                >
                                                    <option value="">-- Mã phụ (Tag) --</option>
                                                    {item.tag && !masterTags.some(t => t.name === item.tag) && (
                                                        <option value={item.tag}>{item.tag}</option>
                                                    )}
                                                    {masterTags.map(t => (
                                                        <option key={t.name} value={t.name}>
                                                            {t.append_to_product_name ? `★ ${t.name}` : t.name}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                            {categories && categories.length > 0 && (
                                                <CategoryStockHint productId={item.productId} categoryId={item.categoryId} categories={categories} />
                                            )}
                                        </div>
                                    </td>

                                    <td className="px-4 py-3 text-center">
                                        <ItemUnitSelect
                                            product={product}
                                            units={units}
                                            value={item.unit}
                                            onChange={(val) => updateItem(item.id, 'unit', val)}
                                        />
                                    </td>

                                    {hasModule('outbound_batch_lot') && (
                                        <td className="px-4 py-3 text-center">
                                            <input
                                                type="text"
                                                value={item.batch_code || ''}
                                                onChange={e => updateItem(item.id, 'batch_code', e.target.value)}
                                                placeholder="Lô/Batch..."
                                                className="w-full bg-stone-50 dark:bg-zinc-800/50 border border-stone-200 dark:border-zinc-700 rounded px-2.5 py-1.5 text-xs text-stone-700 dark:text-stone-200 outline-none focus:border-purple-500 text-center font-medium"
                                            />
                                        </td>
                                    )}
                                    {hasModule('outbound_oem') && (
                                        <td className="px-4 py-3 text-center">
                                            <input
                                                type="text"
                                                value={item.customer_name || ''}
                                                onChange={e => updateItem(item.id, 'customer_name', e.target.value)}
                                                placeholder="Khách OEM..."
                                                className="w-full bg-stone-50 dark:bg-zinc-800/50 border border-stone-200 dark:border-zinc-700 rounded px-2.5 py-1.5 text-xs text-stone-700 dark:text-stone-200 outline-none focus:border-blue-500 text-center font-medium"
                                            />
                                        </td>
                                    )}

                                    <td className="px-4 py-3">
                                        <div className="flex flex-col gap-2">
                                            <div className="relative group/qty">
                                                <QuantityInput
                                                    value={item.quantity}
                                                    onChange={(val) => updateItem(item.id, 'quantity', val)}
                                                    onPaste={(e) => handleQuantityPaste(index, e)}
                                                    className={`bg-transparent border-none text-right font-medium pr-6 focus:ring-0 ${isOverStock ? 'text-red-600 font-bold' : ''}`}
                                                />
                                                {/* Warning Indicator */}
                                                {item.needsUnbundle && (
                                                    <div className="text-[10px] text-orange-500 text-right font-medium animate-pulse">
                                                        {item.unbundleInfo}
                                                    </div>
                                                )}
                                                {item.needsBundle && (
                                                    <div className="flex flex-col items-end gap-0.5 mt-0.5">
                                                        <label className={`inline-flex items-center gap-1.5 cursor-pointer text-[10px] font-semibold px-2 py-0.5 rounded border transition-all ${
                                                            item.isBundleConfirmed 
                                                                ? 'bg-blue-600 text-white border-blue-600 shadow-sm' 
                                                                : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                                                        }`}>
                                                            <input
                                                                type="checkbox"
                                                                checked={!!item.isBundleConfirmed}
                                                                onChange={(e) => updateItem(item.id, 'isBundleConfirmed', e.target.checked)}
                                                                className="w-3.5 h-3.5 rounded text-blue-600 focus:ring-0 cursor-pointer"
                                                            />
                                                            <span>{item.isBundleConfirmed ? '✓ Đã đồng ý gộp lẻ' : 'Tích để gộp lẻ'}</span>
                                                        </label>
                                                        <span className="text-[9px] text-blue-600 font-medium">
                                                            {item.bundleInfo}
                                                        </span>
                                                    </div>
                                                )}
                                                {isOverStock && !item.needsUnbundle && !(item.needsBundle && item.isBundleConfirmed) && (
                                                    <div className="text-[10px] text-red-500 text-right font-medium">
                                                        Vượt quá tồn!
                                                    </div>
                                                )}

                                                {hasModule('outbound_financials') && (
                                                    <button
                                                        onClick={() => updateItem(item.id, 'isDocQtyVisible', !item.isDocQtyVisible)}
                                                        className="absolute right-0 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-600 rounded-md hover:bg-stone-100"
                                                        tabIndex={-1}
                                                    >
                                                        <ChevronDown size={14} className={`transition-transform duration-200 ${item.isDocQtyVisible ? 'rotate-180' : ''}`} />
                                                    </button>
                                                )}
                                            </div>

                                            {hasModule('outbound_financials') && item.isDocQtyVisible && (
                                                <div className="relative animate-in slide-in-from-top-2 duration-200">
                                                    <div className="text-[10px] text-stone-500 text-center mb-0.5">SL yêu cầu</div>
                                                    <QuantityInput
                                                        value={item.document_quantity || 0}
                                                        onChange={(val) => updateItem(item.id, 'document_quantity', val)}
                                                        className="bg-stone-50 border border-stone-200 rounded px-2 py-1 text-right text-xs text-stone-600 focus:ring-0"
                                                        placeholder="0"
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </td>

                                    {/* Conversion Logic */}
                                    {hasModule('outbound_conversion') && targetUnit && (
                                        <td className="px-4 py-3 text-center font-medium text-orange-600">
                                            {(() => {
                                                if (!item.quantity || !item.unit || !product) return '-'
                                                const result = convertUnit(item.productId, item.unit, targetUnit, item.quantity, product.unit || null)
                                                return formatQuantityFull(result)
                                            })()}
                                        </td>
                                    )}

                                    {hasModule('outbound_financials') && (
                                        <>
                                            <td className="px-4 py-3">
                                                <input
                                                    type="text"
                                                    value={item.price ? item.price.toLocaleString('vi-VN') : ''}
                                                    onChange={e => {
                                                        const val = e.target.value.replace(/\D/g, '')
                                                        updateItem(item.id, 'price', Number(val))
                                                    }}
                                                    className="w-full bg-transparent outline-none text-right font-medium"
                                                    placeholder="0"
                                                />
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                {((item.quantity || 0) * (item.price || 0)).toLocaleString('vi-VN')}
                                            </td>
                                        </>
                                    )}

                                    <td className="px-4 py-3">
                                        <input
                                            type="text"
                                            value={item.note || ''}
                                            onChange={e => updateItem(item.id, 'note', e.target.value)}
                                            className="w-full bg-transparent outline-none text-sm placeholder:text-stone-300"
                                            placeholder="Ghi chú..."
                                        />
                                    </td>
                                    <td className="px-4 py-3">
                                        <button
                                            onClick={() => removeItem(item.id)}
                                            className="opacity-0 group-hover:opacity-100 p-1.5 text-stone-400 hover:text-red-500 hover:bg-stone-100 rounded transition-all"
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    </td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
            </div>

            {/* Mobile Card View */}
            <div className="md:hidden space-y-4">
                {items.map((item, index) => {
                    const product = productMap.get(item.productId)
                    const stockAvailable = product?.stock_quantity ?? 0
                    const totalProductBaseQty = productBaseQtyMap.get(item.productId) || 0
                    const isOverStock = !hideStockCheck && Boolean(product && (totalProductBaseQty > stockAvailable + 0.0001))

                    return (
                        <div key={item.id} className="bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 rounded-lg p-4 shadow-sm space-y-3">
                            <div className="flex justify-between items-center">
                                <span className="text-xs font-medium text-stone-500">#{index + 1}</span>
                                <button
                                    onClick={() => removeItem(item.id)}
                                    className="p-1.5 text-stone-400 hover:text-red-500 hover:bg-stone-100 rounded transition-all"
                                >
                                    <Trash2 size={16} />
                                </button>
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs text-stone-500">Sản phẩm</label>
                                <Combobox
                                    options={productOptions}
                                    optionsMap={productOptionMap}
                                    value={item.productId}
                                    onChange={(val) => updateItem(item.id, 'productId', val)}
                                    onPaste={(e) => handleProductPaste(index, e)}
                                    placeholder="-- Chọn SP --"
                                    className="w-full"
                                    renderValue={(option) => (
                                        <div className="flex flex-col text-left w-full">
                                            <div className="text-[10px] text-stone-500 font-mono mb-0.5">{option.sku}</div>
                                            <div className="font-medium text-xs text-stone-900 dark:text-gray-100 line-clamp-2 leading-tight">
                                                {option.name}
                                            </div>
                                        </div>
                                    )}
                                />
                                {!hideStockCheck && product && (
                                    <div className="mt-1 flex flex-col gap-0.5 text-[10px] bg-stone-50 dark:bg-zinc-800/50 p-2 rounded-lg border border-stone-100 dark:border-zinc-800">
                                        <div className="flex justify-between items-center">
                                            <span className="text-stone-500">Tồn kho hiện tại:</span>
                                            <span className={`font-bold ${stockAvailable <= 0 ? 'text-red-500' : 'text-blue-600'}`}>
                                                {product.stock_details || `${formatQuantityFull(stockAvailable)} ${product.unit}`}
                                            </span>
                                        </div>
                                        {product.stock_details && product.unit && !product.stock_details.toLowerCase().includes(product.unit.toLowerCase()) && (
                                            <div className="text-right text-[9px] text-stone-400 italic">
                                                (~ {formatQuantityFull(stockAvailable)} {product.unit})
                                            </div>
                                        )}
                                    </div>
                                )}
                                <div className="mt-2 space-y-1.5">
                                    <div className={`grid gap-2 ${categories && categories.length > 0 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                                        {categories && categories.length > 0 && (
                                            <select
                                                value={item.categoryId || ''}
                                                onChange={(e) => updateItem(item.id, 'categoryId', e.target.value)}
                                                className="w-full bg-stone-50 dark:bg-zinc-800/50 border border-stone-200 dark:border-zinc-700 rounded px-2 py-1.5 text-xs text-stone-600 dark:text-stone-300 outline-none focus:border-orange-500"
                                            >
                                                <option value="">-- Chọn danh mục --</option>
                                                {categories.map(c => (
                                                    <option key={c.id} value={c.id}>{c.name}</option>
                                                ))}
                                            </select>
                                        )}
                                        <select
                                            value={item.tag || ''}
                                            onChange={(e) => updateItem(item.id, 'tag', e.target.value || null)}
                                            className={`w-full rounded px-2 py-1.5 text-xs outline-none transition-colors ${
                                                item.tag
                                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 font-semibold focus:border-emerald-500'
                                                    : 'bg-stone-50 dark:bg-zinc-800/50 border border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-stone-300 focus:border-orange-500'
                                            }`}
                                        >
                                            <option value="">-- Mã phụ (Tag) --</option>
                                            {item.tag && !masterTags.some(t => t.name === item.tag) && (
                                                <option value={item.tag}>{item.tag}</option>
                                            )}
                                            {masterTags.map(t => (
                                                <option key={t.name} value={t.name}>
                                                    {t.append_to_product_name ? `★ ${t.name}` : t.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    {categories && categories.length > 0 && (
                                        <CategoryStockHint productId={item.productId} categoryId={item.categoryId} categories={categories} />
                                    )}
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="text-xs text-stone-500">ĐVT</label>
                                    <ItemUnitSelect
                                        product={product}
                                        units={units}
                                        value={item.unit}
                                        onChange={(val) => updateItem(item.id, 'unit', val)}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-xs text-stone-500 text-right block">Thực xuất</label>
                                    <div className="flex flex-col gap-2">
                                        <div className="relative group/qty">
                                            <QuantityInput
                                                value={item.quantity}
                                                onChange={(val) => updateItem(item.id, 'quantity', val)}
                                                onPaste={(e) => handleQuantityPaste(index, e)}
                                                className={`bg-transparent border-none text-right font-bold pr-2 border-b border-stone-200 dark:border-zinc-700 py-1 transition-colors focus:ring-0 ${isOverStock ? 'text-red-600 border-red-200' : 'focus:border-blue-500'}`}
                                                placeholder="0"
                                            />
                                            {hasModule('outbound_financials') && (
                                                <button
                                                    onClick={() => updateItem(item.id, 'isDocQtyVisible', !item.isDocQtyVisible)}
                                                    className={`absolute -right-2 top-1/2 -translate-y-1/2 p-1 rounded-full transition-all ${item.isDocQtyVisible || (item.document_quantity && item.document_quantity !== item.quantity)
                                                        ? 'text-blue-500 bg-blue-50 opacity-100'
                                                        : 'text-stone-300 opacity-100'
                                                        }`}
                                                >
                                                    <ChevronDown size={14} className={`transition-transform duration-200 ${item.isDocQtyVisible || (item.document_quantity && item.document_quantity !== item.quantity) ? 'rotate-180' : ''}`} />
                                                </button>
                                            )}
                                        </div>
                                        {item.needsUnbundle && (
                                            <div className="text-[10px] text-orange-500 text-right font-bold animate-pulse">
                                                {item.unbundleInfo}
                                            </div>
                                        )}
                                        {item.needsBundle && (
                                            <div className="flex flex-col items-end gap-1 mt-1">
                                                <label className={`inline-flex items-center gap-1.5 cursor-pointer text-[10px] font-semibold px-2 py-0.5 rounded border transition-all ${
                                                    item.isBundleConfirmed 
                                                        ? 'bg-blue-600 text-white border-blue-600 shadow-sm' 
                                                        : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                                                }`}>
                                                    <input
                                                        type="checkbox"
                                                        checked={!!item.isBundleConfirmed}
                                                        onChange={(e) => updateItem(item.id, 'isBundleConfirmed', e.target.checked)}
                                                        className="w-3.5 h-3.5 rounded text-blue-600 focus:ring-0 cursor-pointer"
                                                    />
                                                    <span>{item.isBundleConfirmed ? '✓ Đã đồng ý gộp lẻ' : 'Tích để gộp lẻ'}</span>
                                                </label>
                                                <span className="text-[9px] text-blue-600 font-medium">
                                                    {item.bundleInfo}
                                                </span>
                                            </div>
                                        )}
                                        {isOverStock && !item.needsUnbundle && !(item.needsBundle && item.isBundleConfirmed) && (
                                            <div className="text-[10px] text-red-500 text-right font-bold animate-pulse">
                                                Vượt quá tồn kho!
                                            </div>
                                        )}
                                        {hasModule('outbound_financials') && item.isDocQtyVisible && (
                                            <div className="relative animate-in slide-in-from-top-2 duration-200 bg-stone-50 p-2 rounded border border-stone-100">
                                                <div className="text-[10px] text-stone-500 text-center mb-0.5">SL yêu cầu</div>
                                                <QuantityInput
                                                    value={item.document_quantity || 0}
                                                    onChange={(val) => updateItem(item.id, 'document_quantity', val)}
                                                    className="bg-white border border-stone-200 rounded px-2 py-1 text-right text-xs text-stone-600 focus:ring-0"
                                                    placeholder="0"
                                                />
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {(hasModule('outbound_batch_lot') || hasModule('outbound_oem')) && (
                                <div className="grid grid-cols-2 gap-3 pt-1">
                                    {hasModule('outbound_batch_lot') && (
                                        <div className="space-y-1">
                                            <label className="text-[10px] text-purple-700 dark:text-purple-400 font-semibold">Số Lô / Batch</label>
                                            <input
                                                type="text"
                                                value={item.batch_code || ''}
                                                onChange={e => updateItem(item.id, 'batch_code', e.target.value)}
                                                placeholder="Lô/Batch..."
                                                className="w-full bg-stone-50 dark:bg-zinc-800/50 border border-stone-200 dark:border-zinc-700 rounded px-2.5 py-1 text-xs outline-none focus:border-purple-500 font-medium"
                                            />
                                        </div>
                                    )}
                                    {hasModule('outbound_oem') && (
                                        <div className="space-y-1">
                                            <label className="text-[10px] text-blue-700 dark:text-blue-400 font-semibold">Khách OEM</label>
                                            <input
                                                type="text"
                                                value={item.customer_name || ''}
                                                onChange={e => updateItem(item.id, 'customer_name', e.target.value)}
                                                placeholder="Khách OEM..."
                                                className="w-full bg-stone-50 dark:bg-zinc-800/50 border border-stone-200 dark:border-zinc-700 rounded px-2.5 py-1 text-xs outline-none focus:border-blue-500 font-medium"
                                            />
                                        </div>
                                    )}
                                </div>
                            )}

                            {hasModule('outbound_conversion') && targetUnit && (
                                <div className="flex justify-between items-center text-xs bg-orange-50 dark:bg-orange-900/10 p-2 rounded text-orange-700">
                                    <span>SL Quy đổi ({targetUnit}):</span>
                                    <span className="font-bold">
                                        {(() => {
                                            if (!item.quantity || !item.unit || !product) return '-'
                                            const result = convertUnit(item.productId, item.unit, targetUnit, item.quantity, product.unit || null)
                                            return formatQuantityFull(result)
                                        })()}
                                    </span>
                                </div>
                            )}

                            {hasModule('outbound_financials') && (
                                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-dashed border-stone-200 dark:border-zinc-800">
                                    <div className="space-y-1">
                                        <label className="text-xs text-stone-500">Đơn giá</label>
                                        <input
                                            type="text"
                                            value={item.price ? item.price.toLocaleString('vi-VN') : ''}
                                            onChange={e => {
                                                const val = e.target.value.replace(/\D/g, '')
                                                updateItem(item.id, 'price', Number(val))
                                            }}
                                            className="w-full bg-transparent outline-none border-b border-stone-200 dark:border-zinc-700 py-1 text-right font-medium text-sm"
                                            placeholder="0"
                                        />
                                    </div>
                                    <div className="space-y-1 text-right">
                                        <label className="text-xs text-stone-500">Thành tiền</label>
                                        <div className="font-bold text-stone-700 dark:text-stone-300 text-sm mt-1.5 py-1">
                                            {((item.quantity || 0) * (item.price || 0)).toLocaleString('vi-VN')}
                                        </div>
                                    </div>
                                </div>
                            )}

                            <div className="pt-2">
                                <input
                                    type="text"
                                    value={item.note || ''}
                                    onChange={e => updateItem(item.id, 'note', e.target.value)}
                                    className="w-full bg-stone-50 dark:bg-zinc-800/50 rounded px-3 py-2 outline-none text-sm placeholder:text-stone-300"
                                    placeholder="Ghi chú..."
                                />
                            </div>
                        </div>
                    )
                })}
            </div>

            <ExcelPasteModal
                isOpen={isExcelModalOpen}
                onClose={() => setIsExcelModalOpen(false)}
                products={products}
                currentItems={items}
                onApply={(newItems) => {
                    if (setItems) setItems(newItems)
                    showToast(`Đã cập nhật ${newItems.length} dòng sản phẩm vào phiếu!`, 'success')
                }}
                checkUnbundleFn={checkUnbundle}
            />
        </div>
    )
}

export const OutboundItemsTable = React.memo(OutboundItemsTableComponent, (prevProps, nextProps) => {
    // Only re-render if items data or relevant configuration changed
    if (prevProps.items !== nextProps.items) return false
    if (prevProps.products !== nextProps.products) return false
    if (prevProps.units !== nextProps.units) return false
    if (prevProps.categories !== nextProps.categories) return false
    if (prevProps.masterTags !== nextProps.masterTags) return false
    if (prevProps.targetUnit !== nextProps.targetUnit) return false
    if (prevProps.compact !== nextProps.compact) return false
    if (prevProps.displayInternalCode !== nextProps.displayInternalCode) return false
    // Skip re-rendering when parent modal re-renders due to description/header changes!
    return true
})
