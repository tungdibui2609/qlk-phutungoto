import { describe, expect, it } from 'vitest'
import { buildCategorySummaryReport, resolveQtyToKg } from '@/lib/categorySummaryReport'

describe('resolveQtyToKg', () => {
    it('keeps Kg values as-is', () => {
        expect(resolveQtyToKg(125.5, 'Kg', 'p1', 'Kg')).toEqual({ kg: 125.5, converted: true })
    })

    it('extracts weight suffix from unit name like Thùng (20kg)', () => {
        expect(resolveQtyToKg(10, 'Thùng (20kg)', 'p1', 'Kg')).toEqual({ kg: 200, converted: true })
    })

    it('uses convertUnit callback when unit does not contain weight', () => {
        const converter = (_id: string, _from: string, _to: string, qty: number) => qty * 12
        expect(resolveQtyToKg(5, 'Thùng', 'p1', 'Kg', converter)).toEqual({ kg: 60, converted: true })
    })
})

describe('buildCategorySummaryReport', () => {
    it('groups LOT inventory by primary category and merges consignment stock with container counts', () => {
        const converter = (_id: string, fromUnit: string, toUnit: string, qty: number) => {
            if (toUnit === 'Kg' && fromUnit === 'Thùng') return qty * 10
            return qty
        }

        const result = buildCategorySummaryReport({
            lotGroups: [
                {
                    key: 'p1',
                    productSku: 'XOAI-DICE',
                    productName: 'Xoài Dice',
                    unit: 'Kg',
                    totalQuantity: 1500,
                    lotCodes: ['L1', 'L2'],
                    categoryIds: ['cat-ctg'],
                    productId: 'prod-1',
                    baseUnit: 'Kg'
                },
                {
                    key: 'p2',
                    productSku: 'XOAI-DICE',
                    productName: 'Xoài Dice',
                    unit: 'Thùng (10kg)',
                    totalQuantity: 50,
                    lotCodes: ['L3'],
                    categoryIds: ['cat-ctg'],
                    productId: 'prod-1',
                    baseUnit: 'Kg'
                },
                {
                    key: 'p3',
                    productSku: 'MIT-DO',
                    productName: 'Mít đỏ',
                    unit: 'Kg',
                    totalQuantity: 300,
                    lotCodes: ['L4'],
                    categoryIds: ['cat-raw'],
                    productId: 'prod-2',
                    baseUnit: 'Kg'
                }
            ],
            categoryMap: {
                'cat-ctg': 'HÀNG HÓA - CTG',
                'cat-raw': 'NGUYÊN LIỆU'
            },
            consignmentOrders: [
                {
                    id: 'ord-1',
                    status: 'Completed',
                    direction: 'INBOUND',
                    order_date: '2026-11-01',
                    consignment_warehouse_id: 'wh-lotte',
                    consignment_warehouses: { id: 'wh-lotte', name: 'KHO LOTTE' },
                    items: [
                        {
                            id: 'i1',
                            product_id: 'prod-sr',
                            sku: 'SR-MT-B',
                            product_name: 'Múi Monthong B',
                            unit: 'Thùng',
                            quantity: 2700,
                            products: {
                                id: 'prod-sr',
                                sku: 'SR-MT-B',
                                name: 'Múi Monthong B',
                                unit: 'Kg',
                                boxes_per_container: 1350
                            }
                        }
                    ]
                },
                {
                    id: 'ord-2',
                    status: 'Completed',
                    direction: 'OUTBOUND',
                    order_date: '2026-11-10',
                    consignment_warehouse_id: 'wh-lotte',
                    consignment_warehouses: { id: 'wh-lotte', name: 'KHO LOTTE' },
                    items: [
                        {
                            id: 'i2',
                            product_id: 'prod-sr',
                            sku: 'SR-MT-B',
                            product_name: 'Múi Monthong B',
                            unit: 'Thùng',
                            quantity: 1350,
                            products: {
                                id: 'prod-sr',
                                sku: 'SR-MT-B',
                                name: 'Múi Monthong B',
                                unit: 'Kg',
                                boxes_per_container: 1350
                            }
                        }
                    ]
                },
                {
                    // Phiếu nháp phải bị bỏ qua
                    id: 'ord-draft',
                    status: 'Draft',
                    direction: 'INBOUND',
                    order_date: '2026-11-12',
                    consignment_warehouse_id: 'wh-lotte',
                    consignment_warehouses: { id: 'wh-lotte', name: 'KHO LOTTE' },
                    items: [
                        {
                            id: 'i3',
                            product_id: 'prod-sr',
                            sku: 'SR-MT-B',
                            product_name: 'Múi Monthong B',
                            unit: 'Thùng',
                            quantity: 9999
                        }
                    ]
                }
            ],
            convertUnit: converter
        })

        // Xoài Dice: 1500 Kg + 50 * 10 Kg = 2000 Kg
        expect(result.lotSections).toHaveLength(2)
        expect(result.lotSections[0].categoryName).toBe('HÀNG HÓA - CTG')
        expect(result.lotSections[0].totalKg).toBe(2000)
        expect(result.lotSections[0].items[0].lotCount).toBe(3)

        // Ký gửi: 2700 - 1350 = 1350 Thùng = 13500 Kg = 1 Cont
        expect(result.consignmentSummaryRows).toHaveLength(1)
        expect(result.consignmentSummaryRows[0].balance).toBe(1350)
        expect(result.consignmentSummaryRows[0].balanceKg).toBe(13500)
        expect(result.consignmentSummaryRows[0].containers).toBe(1)

        expect(result.consignmentWarehouseSections).toHaveLength(1)
        expect(result.consignmentWarehouseSections[0].totalContainers).toBe(1)

        // Tổng cộng: 2000 + 300 + 13500 = 15800 Kg
        expect(result.totals.lotKg).toBe(2300)
        expect(result.totals.consignmentKg).toBe(13500)
        expect(result.totals.grandTotalKg).toBe(15800)
        expect(result.overviewRows).toHaveLength(3)
        expect(result.overviewRows[2].label).toBe('HÀNG HÓA KÝ GỬI KHO LOTTE')
    })
})
