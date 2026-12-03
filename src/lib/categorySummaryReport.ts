import { isKg, extractWeightFromName } from '@/lib/unitConversion'

export interface LotProductInput {
    key: string
    productSku: string
    productName: string
    unit: string
    totalQuantity: number
    lotCodes: string[]
    categoryIds: string[]
    productId?: string | null
    baseUnit?: string | null
    aliases?: string[] | null
    internalCode?: string | null
    internalName?: string | null
}

export interface CategoryProductRow {
    key: string
    sku: string
    productName: string
    qtyKg: number
    rawSummary: string
    lotCount: number
    isUnconvertedKg: boolean
}

export interface CategoryReportSection {
    categoryId: string
    categoryName: string
    totalKg: number
    productCount: number
    items: CategoryProductRow[]
}

export interface ConsignmentOrderLike {
    id: string
    status: string
    direction: 'INBOUND' | 'OUTBOUND'
    order_date: string
    consignment_warehouse_id: string
    consignment_warehouses?: { id: string; code?: string | null; name: string } | null
    items?: Array<{
        id: string
        product_id: string | null
        sku?: string | null
        product_name: string
        unit: string
        quantity: number
        products?: {
            id?: string
            sku?: string | null
            name?: string | null
            unit?: string | null
            boxes_per_container?: number | null
            internal_code?: string | null
            internal_name?: string | null
            aliases?: string[] | null
        } | null
    }>
}

export interface ConsignmentProductSummaryRow {
    key: string
    warehouseId: string
    warehouseName: string
    productId: string | null
    sku: string
    productName: string
    displayName: string
    unit: string
    totalIn: number
    totalOut: number
    balance: number
    balanceKg: number
    containers: number | null
    boxesPerContainer: number | null
    aliases?: string[] | null
    internalCode?: string | null
    internalName?: string | null
}

export interface ConsignmentWarehouseSection {
    warehouseId: string
    warehouseName: string
    totalIn: number
    totalOut: number
    totalBalance: number
    totalKg: number
    totalContainers: number
    hasAnyContainerConfig: boolean
    primaryUnit: string
    items: ConsignmentProductSummaryRow[]
}

export interface OverviewSummaryRow {
    id: string
    label: string
    source: 'lot_category' | 'consignment'
    totalKg: number
    percent: number
    productCount: number
}

export interface TopProductChartItem {
    name: string
    fullName: string
    sku: string
    kg: number
    categoryName: string
    source: 'lot' | 'consignment'
}

export interface CategorySummaryReportResult {
    lotSections: CategoryReportSection[]
    consignmentSummaryRows: ConsignmentProductSummaryRow[]
    consignmentWarehouseSections: ConsignmentWarehouseSection[]
    overviewRows: OverviewSummaryRow[]
    topProducts: TopProductChartItem[]
    totals: {
        lotKg: number
        consignmentKg: number
        grandTotalKg: number
        categoryCount: number
        lotProductCount: number
        consignmentProductCount: number
        consignmentWarehouseCount: number
    }
}

export type UnitConverterFn = (
    productId: string,
    fromUnit: string,
    toUnit: string,
    qty: number,
    baseUnit: string | null
) => number

export function roundQty(val: number, decimals = 2): number {
    if (!Number.isFinite(val)) return 0
    const factor = Math.pow(10, decimals)
    return Math.round(val * factor) / factor
}

/**
 * Chuẩn hóa nhãn hiển thị cho từng kho ký gửi trên bảng tổng hợp & biểu đồ.
 * VD: "Kho Lotte" -> "HÀNG HÓA KÝ GỬI KHO LOTTE", "Lotte" -> "HÀNG HÓA KÝ GỬI KHO LOTTE"
 */
export function formatConsignmentOverviewLabel(warehouseName: string): string {
    const trimmed = (warehouseName || '').trim()
    if (!trimmed) return 'HÀNG HÓA KÝ GỬI'
    const normalized = trimmed.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    if (normalized.startsWith('kho ')) {
        return `HÀNG HÓA KÝ GỬI ${trimmed.toUpperCase()}`
    }
    return `HÀNG HÓA KÝ GỬI KHO ${trimmed.toUpperCase()}`
}

/**
 * Quy đổi một số lượng ở đơn vị bất kỳ sang Kg một cách an toàn.
 */
export function resolveQtyToKg(
    qty: number,
    unit: string,
    productId: string | null | undefined,
    baseUnit: string | null | undefined,
    convertUnit?: UnitConverterFn
): { kg: number; converted: boolean } {
    const safeQty = Number(qty) || 0
    if (safeQty === 0) return { kg: 0, converted: true }

    if (isKg(unit)) {
        return { kg: safeQty, converted: true }
    }

    const weightFromUnit = extractWeightFromName(unit)
    if (weightFromUnit && weightFromUnit > 0) {
        return { kg: safeQty * weightFromUnit, converted: true }
    }

    if (convertUnit && productId) {
        const converted = convertUnit(productId, unit, 'Kg', safeQty, baseUnit || unit || null)
        if (Number.isFinite(converted) && converted !== 0) {
            return { kg: converted, converted: true }
        }
    }

    // Fallback: giữ nguyên số lượng nếu không tìm thấy quy đổi sang Kg
    return { kg: safeQty, converted: false }
}

/**
 * Xây dựng dữ liệu báo cáo Tổng hợp theo Danh mục (Tồn kho theo LOT + Hàng ký gửi).
 */
export function buildCategorySummaryReport(params: {
    lotGroups: LotProductInput[]
    categoryMap: Record<string, string>
    selectedCategoryIds?: string[]
    consignmentOrders?: ConsignmentOrderLike[]
    includeConsignment?: boolean
    onlyPositiveConsignment?: boolean
    consignmentDateTo?: string
    selectedConsignmentWarehouseId?: string
    productLookup?: Map<string, { id: string; unit?: string | null; boxes_per_container?: number | null }>
    convertUnit?: UnitConverterFn
}): CategorySummaryReportResult {
    const {
        lotGroups,
        categoryMap,
        selectedCategoryIds = [],
        consignmentOrders = [],
        includeConsignment = true,
        onlyPositiveConsignment = true,
        consignmentDateTo = '',
        selectedConsignmentWarehouseId = 'ALL',
        productLookup,
        convertUnit
    } = params

    // 1. Gom nhóm Tồn kho theo LOT -> Danh mục -> Sản phẩm (quy đổi Kg)
    const sectionMap = new Map<
        string,
        {
            categoryId: string
            categoryName: string
            products: Map<
                string,
                {
                    key: string
                    sku: string
                    productName: string
                    qtyKg: number
                    rawParts: Map<string, number>
                    lotCodes: Set<string>
                    isUnconvertedKg: boolean
                }
            >
        }
    >()

    for (const item of lotGroups) {
        if (!item.totalQuantity || item.totalQuantity <= 0) continue

        // Mỗi sản phẩm thuộc về danh mục chính (categoryIds[0]) để không bị nhân đôi tổng tồn toàn kho
        let targetCatId: string | null =
            item.categoryIds && item.categoryIds.length > 0 ? item.categoryIds[0] : null

        if (selectedCategoryIds.length > 0) {
            const matched = (item.categoryIds || []).find(id => selectedCategoryIds.includes(id))
            if (!matched) continue
            targetCatId = matched
        }

        const catKey = targetCatId || '__UNCAT__'
        const catName = targetCatId ? categoryMap[targetCatId] || 'Chưa phân loại' : 'Chưa phân loại'

        if (!sectionMap.has(catKey)) {
            sectionMap.set(catKey, {
                categoryId: catKey,
                categoryName: catName,
                products: new Map()
            })
        }
        const section = sectionMap.get(catKey)!

        const { kg, converted } = resolveQtyToKg(
            item.totalQuantity,
            item.unit,
            item.productId,
            item.baseUnit,
            convertUnit
        )

        const prodKey = `${item.productSku}__${item.productName}`
        let prod = section.products.get(prodKey)
        if (!prod) {
            prod = {
                key: `${catKey}::${prodKey}`,
                sku: item.productSku,
                productName: item.productName,
                qtyKg: 0,
                rawParts: new Map(),
                lotCodes: new Set(),
                isUnconvertedKg: false
            }
            section.products.set(prodKey, prod)
        }

        prod.qtyKg += kg
        if (!converted) prod.isUnconvertedKg = true
        prod.rawParts.set(item.unit, (prod.rawParts.get(item.unit) || 0) + item.totalQuantity)
        item.lotCodes.forEach(code => prod!.lotCodes.add(code))
    }

    const lotSections: CategoryReportSection[] = Array.from(sectionMap.values())
        .map(sec => {
            const items: CategoryProductRow[] = Array.from(sec.products.values())
                .map(p => {
                    const rawSummary = Array.from(p.rawParts.entries())
                        .map(([u, q]) => `${roundQty(q, 2).toLocaleString('vi-VN')} ${u}`)
                        .join(' + ')
                    return {
                        key: p.key,
                        sku: p.sku,
                        productName: p.productName,
                        qtyKg: roundQty(p.qtyKg, 2),
                        rawSummary,
                        lotCount: p.lotCodes.size,
                        isUnconvertedKg: p.isUnconvertedKg
                    }
                })
                .sort((a, b) => b.qtyKg - a.qtyKg || a.productName.localeCompare(b.productName, 'vi'))

            const totalKg = roundQty(items.reduce((sum, it) => sum + it.qtyKg, 0), 2)
            return {
                categoryId: sec.categoryId,
                categoryName: sec.categoryName,
                totalKg,
                productCount: items.length,
                items
            }
        })
        .filter(sec => sec.items.length > 0)
        .sort((a, b) => {
            if (a.categoryId === '__UNCAT__') return 1
            if (b.categoryId === '__UNCAT__') return -1
            return b.totalKg - a.totalKg || a.categoryName.localeCompare(b.categoryName, 'vi')
        })

    // 2. Tổng hợp Hàng hóa ký gửi từ consignment_orders (chỉ phiếu Completed)
    const endTs = consignmentDateTo ? new Date(`${consignmentDateTo}T23:59:59.999`).getTime() : null
    const consignmentMap = new Map<string, ConsignmentProductSummaryRow>()

    if (includeConsignment) {
        for (const order of consignmentOrders) {
            if (order.status !== 'Completed') continue
            if (
                selectedConsignmentWarehouseId !== 'ALL' &&
                order.consignment_warehouse_id !== selectedConsignmentWarehouseId
            ) {
                continue
            }
            if (endTs !== null) {
                const orderTs = new Date(order.order_date).getTime()
                if (Number.isFinite(orderTs) && orderTs > endTs) continue
            }

            const whName = order.consignment_warehouses?.name || 'Kho ký gửi'

            for (const item of order.items || []) {
                const rawQty = Number(item.quantity) || 0
                if (rawQty === 0) continue

                const prodId = item.product_id || null
                const sku = item.sku || item.products?.sku || ''
                const productName = item.product_name || item.products?.name || 'Hàng hóa'
                const unit = item.unit || item.products?.unit || ''

                const key = `${order.consignment_warehouse_id}::${prodId || productName}::${unit}`
                let row = consignmentMap.get(key)
                if (!row) {
                    const lookupProd = prodId && productLookup ? productLookup.get(prodId) : undefined
                    const boxesPerContainer =
                        item.products?.boxes_per_container ?? lookupProd?.boxes_per_container ?? null

                    row = {
                        key,
                        warehouseId: order.consignment_warehouse_id,
                        warehouseName: whName,
                        productId: prodId,
                        sku,
                        productName,
                        displayName: `${productName} (${whName})`,
                        unit,
                        totalIn: 0,
                        totalOut: 0,
                        balance: 0,
                        balanceKg: 0,
                        containers: null,
                        boxesPerContainer:
                            boxesPerContainer && Number(boxesPerContainer) > 0
                                ? Number(boxesPerContainer)
                                : null,
                        aliases: item.products?.aliases || null,
                        internalCode: item.products?.internal_code || null,
                        internalName: item.products?.internal_name || null
                    }
                    consignmentMap.set(key, row)
                }

                if (order.direction === 'INBOUND') {
                    row.totalIn += rawQty
                } else {
                    row.totalOut += rawQty
                }
            }
        }
    }

    const consignmentRowsAll: ConsignmentProductSummaryRow[] = Array.from(consignmentMap.values())
        .map(r => {
            const balance = roundQty(r.totalIn - r.totalOut, 4)
            const lookupProd = r.productId && productLookup ? productLookup.get(r.productId) : undefined
            const baseUnit = lookupProd?.unit || r.unit
            const { kg } = resolveQtyToKg(balance, r.unit, r.productId, baseUnit, convertUnit)
            const containers =
                r.boxesPerContainer && r.boxesPerContainer > 0
                    ? roundQty(balance / r.boxesPerContainer, 2)
                    : null
            return {
                ...r,
                totalIn: roundQty(r.totalIn, 2),
                totalOut: roundQty(r.totalOut, 2),
                balance: roundQty(balance, 2),
                balanceKg: roundQty(kg, 2),
                containers
            }
        })
        .filter(r => (!onlyPositiveConsignment ? true : r.balance > 0))
        .sort((a, b) => b.balanceKg - a.balanceKg || a.productName.localeCompare(b.productName, 'vi'))

    // Gom theo từng kho ký gửi (giống bảng HÀNG HÓA TẠI KHO LOTTE trong ảnh mẫu)
    const whMap = new Map<string, ConsignmentWarehouseSection>()
    for (const r of consignmentRowsAll) {
        if (!whMap.has(r.warehouseId)) {
            whMap.set(r.warehouseId, {
                warehouseId: r.warehouseId,
                warehouseName: r.warehouseName,
                totalIn: 0,
                totalOut: 0,
                totalBalance: 0,
                totalKg: 0,
                totalContainers: 0,
                hasAnyContainerConfig: false,
                primaryUnit: r.unit,
                items: []
            })
        }
        const wh = whMap.get(r.warehouseId)!
        wh.items.push(r)
        wh.totalIn = roundQty(wh.totalIn + r.totalIn, 2)
        wh.totalOut = roundQty(wh.totalOut + r.totalOut, 2)
        wh.totalBalance = roundQty(wh.totalBalance + r.balance, 2)
        wh.totalKg = roundQty(wh.totalKg + r.balanceKg, 2)
        if (r.containers !== null) {
            wh.hasAnyContainerConfig = true
            wh.totalContainers = roundQty(wh.totalContainers + r.containers, 2)
        }
    }

    const consignmentWarehouseSections = Array.from(whMap.values()).sort(
        (a, b) => b.totalKg - a.totalKg || a.warehouseName.localeCompare(b.warehouseName, 'vi')
    )

    // 3. Bảng tổng hợp Overview & Tỷ trọng (%)
    const lotKg = roundQty(lotSections.reduce((s, sec) => s + sec.totalKg, 0), 2)
    const consignmentKg = roundQty(consignmentRowsAll.reduce((s, r) => s + r.balanceKg, 0), 2)
    const grandTotalKg = roundQty(lotKg + consignmentKg, 2)

    const overviewRows: OverviewSummaryRow[] = lotSections.map(sec => ({
        id: sec.categoryId,
        label: sec.categoryName,
        source: 'lot_category',
        totalKg: sec.totalKg,
        percent: grandTotalKg > 0 ? roundQty((sec.totalKg / grandTotalKg) * 100, 1) : 0,
        productCount: sec.productCount
    }))

    if (includeConsignment && consignmentWarehouseSections.length > 0) {
        for (const wh of consignmentWarehouseSections) {
            if (wh.totalKg <= 0 && wh.items.length === 0) continue
            overviewRows.push({
                id: `consignment::${wh.warehouseId}`,
                label: formatConsignmentOverviewLabel(wh.warehouseName),
                source: 'consignment',
                totalKg: wh.totalKg,
                percent: grandTotalKg > 0 ? roundQty((wh.totalKg / grandTotalKg) * 100, 1) : 0,
                productCount: wh.items.length
            })
        }
    }

    // 4. Top sản phẩm cho biểu đồ cột ngang
    const allChartProducts: TopProductChartItem[] = []
    for (const sec of lotSections) {
        for (const it of sec.items) {
            if (it.qtyKg <= 0) continue
            allChartProducts.push({
                name: it.productName.length > 46 ? `${it.productName.slice(0, 45)}…` : it.productName,
                fullName: it.productName,
                sku: it.sku,
                kg: it.qtyKg,
                categoryName: sec.categoryName,
                source: 'lot'
            })
        }
    }
    for (const r of consignmentRowsAll) {
        if (r.balanceKg <= 0) continue
        allChartProducts.push({
            name: r.displayName.length > 46 ? `${r.displayName.slice(0, 45)}…` : r.displayName,
            fullName: r.displayName,
            sku: r.sku,
            kg: r.balanceKg,
            categoryName: formatConsignmentOverviewLabel(r.warehouseName),
            source: 'consignment'
        })
    }

    const topProducts = allChartProducts.sort((a, b) => b.kg - a.kg)

    const lotProductCount = lotSections.reduce((sum, s) => sum + s.productCount, 0)

    return {
        lotSections,
        consignmentSummaryRows: consignmentRowsAll,
        consignmentWarehouseSections,
        overviewRows,
        topProducts,
        totals: {
            lotKg,
            consignmentKg,
            grandTotalKg,
            categoryCount: lotSections.length,
            lotProductCount,
            consignmentProductCount: consignmentRowsAll.length,
            consignmentWarehouseCount: consignmentWarehouseSections.length
        }
    }
}
