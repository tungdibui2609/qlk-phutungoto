import { SupabaseClient } from '@supabase/supabase-js'
import { lotService } from '../warehouse/lotService'

export type ProductionStockSource = 'lot' | 'accounting'

export interface ProductUnitOption {
    name: string
    rate: number // Số đơn vị cơ bản (products.unit) trong 1 đơn vị này
}

export interface AvailableInventoryItem {
    id: string
    productId: string
    name: string
    sku: string
    internal_code?: string | null
    internal_name?: string | null
    aliases?: string | null
    unit: string
    stockUnitRate: number
    availableUnits: ProductUnitOption[]
    tag: string | null
    warehouse?: string | null
    quantity: number
    source: ProductionStockSource
}

export function getProductionStockSource(systemModules: any): ProductionStockSource {
    if (!systemModules) return 'lot'
    try {
        const parsed = typeof systemModules === 'string' ? JSON.parse(systemModules) : systemModules
        const src = parsed?.production_inventory_config?.stock_source
        return src === 'accounting' ? 'accounting' : 'lot'
    } catch {
        return 'lot'
    }
}

export function isAccountingLoan(loan: any): boolean {
    return !loan?.lot_item_id || loan?.metadata?.source === 'accounting'
}

export function isPendingAccountingLoan(loan: any): boolean {
    return isAccountingLoan(loan) && loan?.metadata?.accounting_status === 'pending'
}

export function isPendingAccountingReturn(loan: any): boolean {
    return (
        isAccountingLoan(loan) &&
        loan?.metadata?.accounting_return_status === 'pending' &&
        Number(loan?.metadata?.pending_return_qty || 0) > 0.000001
    )
}

export function countPendingAccountingGroups(loans: any[]): number {
    const keys = new Set<string>()
    ;(loans || []).forEach(loan => {
        if (isPendingAccountingLoan(loan)) {
            const groupKey = loan.production_id
                ? `issue_prod_${loan.production_id}`
                : loan.batch_id
                    ? `issue_batch_${loan.batch_id}`
                    : `issue_loan_${loan.id}`
            keys.add(groupKey)
        }
        if (isPendingAccountingReturn(loan)) {
            const groupKey = loan.production_id
                ? `return_prod_${loan.production_id}`
                : loan.batch_id
                    ? `return_batch_${loan.batch_id}`
                    : `return_loan_${loan.id}`
            keys.add(groupKey)
        }
    })
    return keys.size
}

const generateOrderCode = (prefix: string) => {
    const now = new Date()
    const yy = String(now.getFullYear()).slice(-2)
    const mm = String(now.getMonth() + 1).padStart(2, '0')
    const dd = String(now.getDate()).padStart(2, '0')
    const rand = Math.floor(1000 + Math.random() * 9000)
    return `${prefix}-${yy}${mm}${dd}-${rand}`
}

async function getDefaultWarehouseName(supabase: SupabaseClient): Promise<string> {
    try {
        const { data } = await (supabase.from('branches') as any)
            .select('name, is_default')
            .order('is_default', { ascending: false })
            .order('name', { ascending: true })
            .limit(1)
        if (data && data.length > 0 && data[0].name) return data[0].name
    } catch {
        // ignore fallback
    }
    return 'Kho chính'
}

async function fetchAllSystemProducts(supabase: SupabaseClient, systemCode: string) {
    const allProducts: any[] = []
    const PAGE_SIZE = 1000
    let from = 0
    while (true) {
        const { data, error } = await (supabase.from('products') as any)
            .select(`
                id, name, sku, unit, internal_code, internal_name, aliases, is_active,
                product_units (
                    conversion_rate,
                    units!product_units_unit_id_fkey (id, name)
                )
            `)
            .eq('system_type', systemCode)
            .order('name', { ascending: true })
            .order('id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1)
        if (error) throw error
        if (!data || data.length === 0) break
        allProducts.push(...data)
        if (data.length < PAGE_SIZE) break
        from += PAGE_SIZE
    }
    return allProducts.filter(p => p.is_active !== false)
}

function buildProductUnitOptions(prod: any, fallbackUnit?: string): ProductUnitOption[] {
    const options: ProductUnitOption[] = []
    const seen = new Set<string>()

    const addOption = (name: string | null | undefined, rate: number) => {
        if (!name || !name.trim()) return
        const norm = normalizeUnit(name)
        if (seen.has(norm)) return
        seen.add(norm)
        options.push({ name: name.trim(), rate: rate > 0 ? rate : 1 })
    }

    if (prod?.unit) {
        addOption(prod.unit, 1)
    }

    const pUnits = Array.isArray(prod?.product_units) ? prod.product_units : []
    pUnits.forEach((pu: any) => {
        const uObj = Array.isArray(pu.units) ? pu.units[0] : pu.units
        const uName = uObj?.name
        const rate = Number(pu.conversion_rate) || 1
        if (uName) addOption(uName, rate)
    })

    if (fallbackUnit) {
        addOption(fallbackUnit, 1)
    }

    if (options.length === 0) {
        options.push({ name: 'Cái', rate: 1 })
    }

    return options
}

function resolveUnitRate(options: ProductUnitOption[], unitName: string | null | undefined): number {
    if (!unitName) return 1
    const norm = normalizeUnit(unitName)
    const found = options.find(u => normalizeUnit(u.name) === norm)
    return found?.rate || 1
}

export const productionLoanService = {
    async saveStockSource(supabase: SupabaseClient, systemCode: string, source: ProductionStockSource) {
        const { data: sys, error: fetchErr } = await (supabase.from('systems') as any)
            .select('modules')
            .eq('code', systemCode)
            .single()
        if (fetchErr) throw fetchErr

        let currentModules: Record<string, any> = {}
        if (sys?.modules) {
            currentModules = typeof sys.modules === 'string' ? JSON.parse(sys.modules) : { ...sys.modules }
        }
        const nextModules = {
            ...currentModules,
            production_inventory_config: {
                ...(currentModules.production_inventory_config || {}),
                stock_source: source
            }
        }
        const { error: updateErr } = await (supabase.from('systems') as any)
            .update({ modules: nextModules })
            .eq('code', systemCode)
        if (updateErr) throw updateErr
        return true
    },

    async getAvailableInventory(
        supabase: SupabaseClient,
        systemCode: string,
        source: ProductionStockSource
    ): Promise<AvailableInventoryItem[]> {
        const [products, defaultWarehouse] = await Promise.all([
            fetchAllSystemProducts(supabase, systemCode),
            getDefaultWarehouseName(supabase)
        ])

        const productMap = new Map<string, any>()
        products.forEach(p => productMap.set(p.id, p))

        if (source === 'accounting') {
            const [res, pendingRes] = await Promise.all([
                fetch(`/api/inventory?systemType=${encodeURIComponent(systemCode)}`, { cache: 'no-store' }),
                (supabase.from('production_loans') as any)
                    .select('id, product_id, quantity, returned_quantity, unit, metadata')
                    .eq('system_code', systemCode)
                    .eq('metadata->>source', 'accounting')
                    .eq('metadata->>accounting_status', 'pending')
            ])
            const json = await res.json()
            if (!json?.ok) {
                throw new Error(json?.error || 'Không thể tải dữ liệu tồn kho Kế toán')
            }

            // Tính lượng cấp phát đang chờ chốt phiếu Kế toán (chưa trừ vào outbound_orders) để trừ tạm vào tồn khả dụng
            const pendingLoans: any[] = Array.isArray(pendingRes?.data) ? pendingRes.data : []
            const pendingDeductionByKey = new Map<string, number>()
            const pendingDeductionByProduct = new Map<string, number>()
            pendingLoans.forEach((loan: any) => {
                const netQty = Math.max(0, Number(loan.quantity || 0) - Number(loan.returned_quantity || 0))
                if (netQty <= 0.000001 || !loan.product_id) return
                const prod = productMap.get(loan.product_id)
                const availableUnits = buildProductUnitOptions(prod, loan.unit)
                const loanRate = Number(loan.metadata?.selected_unit_rate) || resolveUnitRate(availableUnits, loan.unit)
                const baseQty = netQty * loanRate
                const wh = loan.metadata?.warehouse_name || defaultWarehouse
                const whKey = `${loan.product_id}__${wh}`
                pendingDeductionByKey.set(whKey, (pendingDeductionByKey.get(whKey) || 0) + baseQty)
                pendingDeductionByProduct.set(loan.product_id, (pendingDeductionByProduct.get(loan.product_id) || 0) + baseQty)
            })

            const accountingItems: any[] = Array.isArray(json.items) ? json.items : []
            const grouped: Record<string, AvailableInventoryItem> = {}
            const productsWithStockEntry = new Set<string>()

            accountingItems.forEach((item: any) => {
                const pid = item.productId
                if (!pid) return
                const prod = productMap.get(pid)
                const balance = Number(item.balance) || 0
                if (balance <= 0) return

                const unit = item.unit || prod?.unit || 'Cái'
                const warehouse = item.warehouse || defaultWarehouse
                const key = `${pid}__${normalizeUnit(unit)}__${warehouse}`

                productsWithStockEntry.add(pid)
                if (!grouped[key]) {
                    const availableUnits = buildProductUnitOptions(prod, unit)
                    grouped[key] = {
                        id: key,
                        productId: pid,
                        name: prod?.name || item.productName || '',
                        sku: prod?.sku || item.productCode || '',
                        internal_code: prod?.internal_code || item.internalCode || null,
                        internal_name: prod?.internal_name || item.internalName || null,
                        aliases: prod?.aliases || null,
                        unit,
                        stockUnitRate: resolveUnitRate(availableUnits, unit),
                        availableUnits,
                        tag: null,
                        warehouse,
                        quantity: 0,
                        source: 'accounting'
                    }
                }
                grouped[key].quantity += balance
            })

            // Trừ tạm lượng đang chờ lập phiếu Kế toán vào tồn khả dụng của từng kho/sản phẩm
            const remainingDeductByKey = new Map(pendingDeductionByKey)
            Object.values(grouped).forEach(entry => {
                const whKey = `${entry.productId}__${entry.warehouse || defaultWarehouse}`
                const pendingBase = remainingDeductByKey.get(whKey) || 0
                if (pendingBase <= 0.000001) return
                const stockRate = entry.stockUnitRate > 0 ? entry.stockUnitRate : 1
                const entryBase = entry.quantity * stockRate
                const deductBase = Math.min(entryBase, pendingBase)
                entry.quantity = Math.max(0, (entryBase - deductBase) / stockRate)
                remainingDeductByKey.set(whKey, pendingBase - deductBase)
            })

            // Bổ sung các sản phẩm trong Quản lý sản phẩm chưa có tồn kho Kế toán (tồn = 0)
            products.forEach(p => {
                if (!productsWithStockEntry.has(p.id)) {
                    const unit = p.unit || 'Cái'
                    const availableUnits = buildProductUnitOptions(p, unit)
                    const key = `${p.id}__${normalizeUnit(unit)}__${defaultWarehouse}`
                    grouped[key] = {
                        id: key,
                        productId: p.id,
                        name: p.name,
                        sku: p.sku || '',
                        internal_code: p.internal_code || null,
                        internal_name: p.internal_name || null,
                        aliases: p.aliases || null,
                        unit,
                        stockUnitRate: resolveUnitRate(availableUnits, unit),
                        availableUnits,
                        tag: null,
                        warehouse: defaultWarehouse,
                        quantity: 0,
                        source: 'accounting'
                    }
                }
            })

            return Object.values(grouped).sort((a, b) => {
                if ((a.quantity > 0) !== (b.quantity > 0)) return a.quantity > 0 ? -1 : 1
                return a.name.localeCompare(b.name, 'vi')
            })
        }

        // Source = 'lot'
        const { data, error } = await supabase
            .from('lot_items')
            .select(`
                quantity, unit,
                products!inner (id, name, sku, internal_code, internal_name, aliases),
                lots!inner (system_code),
                lot_tags (tag)
            `)
            .eq('lots.system_code', systemCode)
            .gt('quantity', 0)

        if (error) throw error

        const grouped: Record<string, AvailableInventoryItem> = {}
        const productsWithLotStock = new Set<string>()

        ;(data || []).forEach((item: any) => {
            const p = item.products as any
            const prodMeta = productMap.get(p.id) || p
            const tag = item.lot_tags && item.lot_tags.length > 0 ? item.lot_tags[0].tag : null
            const key = `${p.id}-${item.unit}-${tag || 'no-tag'}`
            productsWithLotStock.add(p.id)

            if (!grouped[key]) {
                const availableUnits = buildProductUnitOptions(prodMeta, item.unit)
                grouped[key] = {
                    id: key,
                    productId: p.id,
                    name: prodMeta.name || p.name,
                    sku: prodMeta.sku || p.sku || '',
                    internal_code: prodMeta.internal_code || null,
                    internal_name: prodMeta.internal_name || null,
                    aliases: prodMeta.aliases || null,
                    unit: item.unit,
                    stockUnitRate: resolveUnitRate(availableUnits, item.unit),
                    availableUnits,
                    tag,
                    warehouse: null,
                    quantity: 0,
                    source: 'lot'
                }
            }
            grouped[key].quantity += Number(item.quantity)
        })

        // Bổ sung sản phẩm từ Quản lý sản phẩm chưa có tồn LOT (tồn = 0)
        products.forEach(p => {
            if (!productsWithLotStock.has(p.id)) {
                const unit = p.unit || 'Cái'
                const availableUnits = buildProductUnitOptions(p, unit)
                const key = `${p.id}-${unit}-no-tag`
                grouped[key] = {
                    id: key,
                    productId: p.id,
                    name: p.name,
                    sku: p.sku || '',
                    internal_code: p.internal_code || null,
                    internal_name: p.internal_name || null,
                    aliases: p.aliases || null,
                    unit,
                    stockUnitRate: resolveUnitRate(availableUnits, unit),
                    availableUnits,
                    tag: null,
                    warehouse: null,
                    quantity: 0,
                    source: 'lot'
                }
            }
        })

        return Object.values(grouped).sort((a, b) => {
            if ((a.quantity > 0) !== (b.quantity > 0)) return a.quantity > 0 ? -1 : 1
            return a.name.localeCompare(b.name, 'vi')
        })
    },

    async issueLoanBatchAccounting({
        supabase,
        items,
        workerName,
        systemCode,
        productionId,
        productionCode,
        notes,
        batchId
    }: {
        supabase: SupabaseClient
        items: Array<{
            productId: string
            name: string
            unit: string
            issueQuantity: number
            stockUnit?: string | null
            stockUnitRate?: number
            selectedUnitRate?: number
            warehouse?: string | null
            tag?: string | null
        }>
        workerName: string
        systemCode: string
        companyId?: string | null
        productionId?: string
        productionCode?: string
        notes?: string
        batchId: string
        autoUnbundle?: boolean
        autoBundle?: boolean
    }) {
        const defaultWarehouse = await getDefaultWarehouseName(supabase)

        // Chỉ ghi vào Sổ Cấp Phát (production_loans) ở trạng thái chờ chốt Kế toán.
        // Phiếu Xuất Kho (PXK) Kế toán chỉ được tạo khi người dùng bấm "Tạo phiếu Kế toán" (cuối ngày / cuối đợt).
        const loanPayloads = items.map(it => ({
            lot_item_id: null,
            product_id: it.productId,
            worker_name: workerName,
            quantity: it.issueQuantity,
            unit: it.unit,
            notes: notes || null,
            status: 'active',
            system_code: systemCode,
            production_id: productionId || null,
            tag: it.tag || null,
            batch_id: batchId,
            metadata: {
                source: 'accounting',
                accounting_status: 'pending',
                warehouse_name: it.warehouse || defaultWarehouse,
                stock_unit: it.stockUnit || it.unit,
                stock_unit_rate: it.stockUnitRate || 1,
                selected_unit_rate: it.selectedUnitRate || it.stockUnitRate || 1,
                production_code: productionCode || null
            }
        }))

        const { error: loanErr } = await (supabase.from('production_loans') as any)
            .insert(loanPayloads)

        if (loanErr) throw loanErr

        return { orderCodes: [] as string[], pendingCount: loanPayloads.length }
    },

    async returnLoansAccounting({
        supabase,
        returns,
        returnDate,
        notes
    }: {
        supabase: SupabaseClient
        returns: Array<{ loan: any; returnQty: number }>
        returnDate: string
        notes?: string
        systemCode: string
        companyId?: string | null
    }) {
        // Cập nhật từng bản ghi production_loans, KHÔNG tự tạo PNK Kế toán tức thì:
        // - Nếu loan đang 'pending' (chưa tạo PXK): chỉ ghi nhận returned_quantity; đến khi bấm "Tạo phiếu Kế toán" hệ thống chỉ xuất phần thực dùng (quantity - returned_quantity).
        // - Nếu loan ĐÃ tạo PXK trước đó: ghi nhận pending_return_qty vào metadata để gom vào nút "Tạo phiếu Kế toán" tạo 1 PNK hoàn trả.
        let pendingReturnCount = 0
        for (const { loan, returnQty } of returns) {
            const newNotes = notes ? (loan.notes ? `${loan.notes}\n[Trả]: ${notes}` : notes) : loan.notes
            const prevReturned = Number(loan.returned_quantity || 0)
            const nextReturned = prevReturned + Number(returnQty)
            const totalQty = Number(loan.quantity || 0)
            const nextStatus = nextReturned >= totalQty - 0.000001 ? 'returned' : loan.status

            const currentMeta = loan.metadata || {}
            const isPendingIssue = currentMeta.accounting_status === 'pending' && !currentMeta.outbound_order_id

            const nextMeta: Record<string, any> = {
                ...currentMeta,
                source: 'accounting'
            }

            if (!isPendingIssue && returnQty > 0.000001) {
                nextMeta.pending_return_qty = Number(currentMeta.pending_return_qty || 0) + Number(returnQty)
                nextMeta.accounting_return_status = 'pending'
                nextMeta.last_return_date = returnDate
                pendingReturnCount += 1
            }

            const { error } = await (supabase.from('production_loans') as any)
                .update({
                    return_date: returnDate,
                    notes: newNotes,
                    status: nextStatus,
                    returned_quantity: nextReturned,
                    metadata: nextMeta
                })
                .eq('id', loan.id)

            if (error) throw error
        }

        return { orderCodes: [] as string[], pendingReturnCount }
    },

    async getPendingAccountingLoans(supabase: SupabaseClient, systemCode: string) {
        const { data, error } = await (supabase.from('production_loans') as any)
            .select(`
                *,
                products (id, name, sku, unit, internal_code, internal_name),
                productions (id, code, name)
            `)
            .eq('system_code', systemCode)
            .eq('metadata->>source', 'accounting')
            .or('metadata->>accounting_status.eq.pending,metadata->>accounting_return_status.eq.pending')
            .order('loan_date', { ascending: false })

        if (error) throw error
        return (data || []).filter((loan: any) => isPendingAccountingLoan(loan) || isPendingAccountingReturn(loan))
    },

    async syncPendingLoansToAccounting({
        supabase,
        loans,
        systemCode,
        companyId,
        targetDateLabel,
        orderTypeId,
        notes,
        autoUnbundle = false,
        autoBundle = false
    }: {
        supabase: SupabaseClient
        loans: any[]
        systemCode: string
        companyId?: string | null
        targetDateLabel?: string
        orderTypeId?: string | null
        notes?: string
        autoUnbundle?: boolean
        autoBundle?: boolean
    }) {
        if (!loans || loans.length === 0) {
            return { outboundOrderCodes: [] as string[], inboundOrderCodes: [] as string[], syncedCount: 0 }
        }

        const defaultWarehouse = await getDefaultWarehouseName(supabase)
        const syncedAt = new Date().toISOString()
        const outboundOrderCodes: string[] = []
        const inboundOrderCodes: string[] = []
        let syncedCount = 0

        // Lấy order_type_id của loại phiếu "Chuyển đổi" (nếu phân hệ có khai báo) cho phiếu PXK-AUTO / PNK-AUTO
        let convOrderTypeId: string | null = null
        if (autoUnbundle || autoBundle) {
            try {
                const { data: convTypes } = await (supabase.from('order_types') as any)
                    .select('id, name, scope, is_active')
                    .or(`system_code.eq.${systemCode},system_code.is.null`)
                const matchedConv = (convTypes || []).find(
                    (t: any) =>
                        t.is_active !== false &&
                        ((t.name || '').toLowerCase().includes('chuyển đổi') || t.scope === 'internal')
                )
                convOrderTypeId = matchedConv?.id || null
            } catch {
                convOrderTypeId = null
            }
        }

        // 1. Tách các lượt chờ xuất PXK và các lượt chờ hoàn trả PNK (từ phiếu đã chốt trước đó)
        const pendingIssueLoans = loans.filter(isPendingAccountingLoan)
        const pendingReturnLoans = loans.filter(isPendingAccountingReturn)

        // 1A. Xử lý các lượt chờ xuất đã trả đủ 100% (không phát sinh xuất kho)
        const zeroNetLoans: any[] = []
        const positiveIssueLoans: any[] = []
        pendingIssueLoans.forEach(loan => {
            const netQty = Math.max(0, Number(loan.quantity || 0) - Number(loan.returned_quantity || 0))
            if (netQty <= 0.000001) {
                zeroNetLoans.push(loan)
            } else {
                positiveIssueLoans.push({ ...loan, _netQty: netQty })
            }
        })

        for (const loan of zeroNetLoans) {
            const nextMeta = {
                ...(loan.metadata || {}),
                accounting_status: 'synced',
                accounting_synced_at: syncedAt,
                accounting_note: 'Đã hoàn trả đủ, không phát sinh xuất kho'
            }
            const { error } = await (supabase.from('production_loans') as any)
                .update({ metadata: nextMeta })
                .eq('id', loan.id)
            if (error) throw error
            syncedCount += 1
        }

        // 1B. Gom các lượt có thực xuất > 0 theo (Kho + Lệnh sản xuất) để mỗi Lệnh sản xuất tạo thành 1 PXK riêng
        const issueByGroup = new Map<string, { warehouseName: string; productionId: string | null; loans: any[] }>()
        positiveIssueLoans.forEach(loan => {
            const wh = loan.metadata?.warehouse_name || defaultWarehouse
            const prodKey = loan.production_id || (loan.batch_id ? `batch_${loan.batch_id}` : 'FREE')
            const mapKey = `${wh}__${prodKey}`
            if (!issueByGroup.has(mapKey)) {
                issueByGroup.set(mapKey, {
                    warehouseName: wh,
                    productionId: loan.production_id || null,
                    loans: []
                })
            }
            issueByGroup.get(mapKey)!.loans.push(loan)
        })

        const isMultiOrderSync = issueByGroup.size > 1

        for (const { warehouseName, loans: whLoans } of issueByGroup.values()) {
            const orderCode = generateOrderCode('PXK-CPSX')

            // Gom nhóm sản phẩm cùng (product_id, unit, tag) trong kho này
            const groupedItems = new Map<string, {
                productId: string
                name: string
                unit: string
                totalQty: number
                stockUnit: string
                stockUnitRate: number
                selectedUnitRate: number
                tag: string | null
                workers: Set<string>
                productionCodes: Set<string>
                loans: any[]
            }>()

            whLoans.forEach(loan => {
                const product = Array.isArray(loan.products) ? loan.products[0] : loan.products
                const prod = Array.isArray(loan.productions) ? loan.productions[0] : loan.productions
                const key = `${loan.product_id}__${normalizeUnit(loan.unit)}__${loan.tag || ''}`
                if (!groupedItems.has(key)) {
                    groupedItems.set(key, {
                        productId: loan.product_id,
                        name: product?.name || '',
                        unit: loan.unit,
                        totalQty: 0,
                        stockUnit: loan.metadata?.stock_unit || product?.unit || loan.unit,
                        stockUnitRate: Number(loan.metadata?.stock_unit_rate) || 1,
                        selectedUnitRate: Number(loan.metadata?.selected_unit_rate) || 1,
                        tag: loan.tag || null,
                        workers: new Set<string>(),
                        productionCodes: new Set<string>(),
                        loans: []
                    })
                }
                const g = groupedItems.get(key)!
                g.totalQty += Number(loan._netQty || 0)
                if (loan.worker_name) g.workers.add(loan.worker_name)
                const pCode = prod?.code || loan.metadata?.production_code
                if (pCode) g.productionCodes.add(pCode)
                g.loans.push(loan)
            })

            const aggregatedList = Array.from(groupedItems.values())

            // Nếu phân hệ bật tự động bẻ gói / gộp lẻ và đơn vị xuất khác đơn vị tồn kho -> tạo Conversion cho tổng thực xuất
            for (const it of aggregatedList) {
                const isDifferentUnit = normalizeUnit(it.unit) !== normalizeUnit(it.stockUnit)
                if (isDifferentUnit && it.selectedUnitRate > 0 && it.stockUnitRate > 0) {
                    if (it.selectedUnitRate < it.stockUnitRate && autoUnbundle) {
                        const ratio = it.stockUnitRate / it.selectedUnitRate
                        const sourceToBreak = Math.ceil(it.totalQty / ratio - 0.000001)
                        const gainedTargetQty = sourceToBreak * ratio
                        if (sourceToBreak > 0) {
                            const convPxkCode = generateOrderCode('PXK-AUTO')
                            const convPnkCode = generateOrderCode('PNK-AUTO')
                            const convOutPayload: any = {
                                code: convPxkCode,
                                type: 'Conversion',
                                status: 'Completed',
                                warehouse_name: warehouseName,
                                customer_name: 'Chuyển đổi nội bộ',
                                description: `Tự động bẻ ${sourceToBreak} ${it.stockUnit} → ${gainedTargetQty} ${it.unit} cho ${orderCode}`,
                                system_type: systemCode,
                                system_code: systemCode
                            }
                            const convInPayload: any = {
                                code: convPnkCode,
                                type: 'Conversion',
                                status: 'Completed',
                                warehouse_name: warehouseName,
                                member_name: 'Chuyển đổi nội bộ',
                                description: `Tự động bẻ ${sourceToBreak} ${it.stockUnit} → ${gainedTargetQty} ${it.unit} cho ${orderCode}`,
                                system_type: systemCode,
                                system_code: systemCode
                            }
                            if (convOrderTypeId) {
                                convOutPayload.order_type_id = convOrderTypeId
                                convInPayload.order_type_id = convOrderTypeId
                            }
                            if (companyId) {
                                convOutPayload.company_id = companyId
                                convInPayload.company_id = companyId
                            }
                            const [{ data: cOut, error: cOutErr }, { data: cIn, error: cInErr }] = await Promise.all([
                                (supabase.from('outbound_orders') as any).insert(convOutPayload).select('id').single(),
                                (supabase.from('inbound_orders') as any).insert(convInPayload).select('id').single()
                            ])
                            if (cOutErr || cInErr) {
                                if (cOut?.id) await (supabase.from('outbound_orders') as any).delete().eq('id', cOut.id)
                                if (cIn?.id) await (supabase.from('inbound_orders') as any).delete().eq('id', cIn.id)
                                throw cOutErr || cInErr
                            }

                            const cOutItem: any = {
                                order_id: cOut.id,
                                product_id: it.productId,
                                product_name: it.name,
                                unit: it.stockUnit,
                                quantity: sourceToBreak,
                                document_quantity: sourceToBreak,
                                document_unit: it.stockUnit,
                                conversion_rate: it.stockUnitRate,
                                price: 0,
                                note: `Bẻ gói cho ${orderCode}`
                            }
                            const cInItem: any = {
                                order_id: cIn.id,
                                product_id: it.productId,
                                product_name: it.name,
                                unit: it.unit,
                                quantity: gainedTargetQty,
                                document_quantity: gainedTargetQty,
                                document_unit: it.unit,
                                conversion_rate: it.selectedUnitRate,
                                price: 0,
                                note: `Bẻ gói cho ${orderCode}`
                            }
                            if (companyId) {
                                cOutItem.company_id = companyId
                                cInItem.company_id = companyId
                            }
                            const [{ error: cOutItemErr }, { error: cInItemErr }] = await Promise.all([
                                (supabase.from('outbound_order_items') as any).insert(cOutItem),
                                (supabase.from('inbound_order_items') as any).insert(cInItem)
                            ])
                            if (cOutItemErr) throw cOutItemErr
                            if (cInItemErr) throw cInItemErr
                        }
                    } else if (it.selectedUnitRate > it.stockUnitRate && autoBundle) {
                        const ratio = it.selectedUnitRate / it.stockUnitRate
                        const sourceToConsume = it.totalQty * ratio
                        if (sourceToConsume > 0) {
                            const convPxkCode = generateOrderCode('PXK-AUTO')
                            const convPnkCode = generateOrderCode('PNK-AUTO')
                            const convOutPayload: any = {
                                code: convPxkCode,
                                type: 'Conversion',
                                status: 'Completed',
                                warehouse_name: warehouseName,
                                customer_name: 'Chuyển đổi nội bộ',
                                description: `Tự động gộp ${sourceToConsume} ${it.stockUnit} → ${it.totalQty} ${it.unit} cho ${orderCode}`,
                                system_type: systemCode,
                                system_code: systemCode
                            }
                            const convInPayload: any = {
                                code: convPnkCode,
                                type: 'Conversion',
                                status: 'Completed',
                                warehouse_name: warehouseName,
                                member_name: 'Chuyển đổi nội bộ',
                                description: `Tự động gộp ${sourceToConsume} ${it.stockUnit} → ${it.totalQty} ${it.unit} cho ${orderCode}`,
                                system_type: systemCode,
                                system_code: systemCode
                            }
                            if (convOrderTypeId) {
                                convOutPayload.order_type_id = convOrderTypeId
                                convInPayload.order_type_id = convOrderTypeId
                            }
                            if (companyId) {
                                convOutPayload.company_id = companyId
                                convInPayload.company_id = companyId
                            }
                            const [{ data: cOut, error: cOutErr }, { data: cIn, error: cInErr }] = await Promise.all([
                                (supabase.from('outbound_orders') as any).insert(convOutPayload).select('id').single(),
                                (supabase.from('inbound_orders') as any).insert(convInPayload).select('id').single()
                            ])
                            if (cOutErr || cInErr) {
                                if (cOut?.id) await (supabase.from('outbound_orders') as any).delete().eq('id', cOut.id)
                                if (cIn?.id) await (supabase.from('inbound_orders') as any).delete().eq('id', cIn.id)
                                throw cOutErr || cInErr
                            }

                            const cOutItem: any = {
                                order_id: cOut.id,
                                product_id: it.productId,
                                product_name: it.name,
                                unit: it.stockUnit,
                                quantity: sourceToConsume,
                                document_quantity: sourceToConsume,
                                document_unit: it.stockUnit,
                                conversion_rate: it.stockUnitRate,
                                price: 0,
                                note: `Gộp lẻ cho ${orderCode}`
                            }
                            const cInItem: any = {
                                order_id: cIn.id,
                                product_id: it.productId,
                                product_name: it.name,
                                unit: it.unit,
                                quantity: it.totalQty,
                                document_quantity: it.totalQty,
                                document_unit: it.unit,
                                conversion_rate: it.selectedUnitRate,
                                price: 0,
                                note: `Gộp lẻ cho ${orderCode}`
                            }
                            if (companyId) {
                                cOutItem.company_id = companyId
                                cInItem.company_id = companyId
                            }
                            const [{ error: cOutItemErr }, { error: cInItemErr }] = await Promise.all([
                                (supabase.from('outbound_order_items') as any).insert(cOutItem),
                                (supabase.from('inbound_order_items') as any).insert(cInItem)
                            ])
                            if (cOutItemErr) throw cOutItemErr
                            if (cInItemErr) throw cInItemErr
                        }
                    }
                }
            }

            const allWorkers = Array.from(new Set(whLoans.map(l => l.worker_name).filter(Boolean)))
            const allProdIds = Array.from(new Set(whLoans.map(l => l.production_id).filter(Boolean)))
            const allProdCodes = Array.from(new Set(whLoans.map(l => {
                const p = Array.isArray(l.productions) ? l.productions[0] : l.productions
                return p?.code || l.metadata?.production_code
            }).filter(Boolean)))
            const allProdNames = Array.from(new Set(whLoans.map(l => {
                const p = Array.isArray(l.productions) ? l.productions[0] : l.productions
                return p?.name?.trim() || ''
            }).filter(Boolean)))

            const defaultOrderDesc = allProdNames.length > 0
                ? `Cấp phát ${allProdNames.join(', ')}`
                : `Tổng hợp cấp phát sản xuất${targetDateLabel ? ` (${targetDateLabel})` : ''}`

            const descParts = [
                (!isMultiOrderSync && notes?.trim()) ? notes.trim() : defaultOrderDesc,
                allProdCodes.length > 0 ? `LSX: ${allProdCodes.join(', ')}` : null,
                `${whLoans.length} lượt cấp phát`
            ].filter(Boolean)

            const orderPayload: any = {
                code: orderCode,
                type: 'Internal',
                status: 'Completed',
                warehouse_name: warehouseName,
                customer_name: allWorkers.length === 1 ? allWorkers[0] : `Sản xuất (${allWorkers.length} người nhận)`,
                member_name: allWorkers.length > 0 ? allWorkers.join(', ') : null,
                production_id: allProdIds.length === 1 ? allProdIds[0] : null,
                production_code: allProdCodes.length > 0 ? allProdCodes.join(', ') : null,
                description: descParts.join(' • '),
                system_type: systemCode,
                system_code: systemCode,
                metadata: {
                    source: 'production_inventory_daily_sync',
                    target_date: targetDateLabel || null,
                    loan_ids: whLoans.map(l => l.id)
                }
            }
            if (orderTypeId) orderPayload.order_type_id = orderTypeId
            if (companyId) orderPayload.company_id = companyId

            const { data: order, error: orderErr } = await (supabase.from('outbound_orders') as any)
                .insert(orderPayload)
                .select('id, code')
                .single()

            if (orderErr) throw orderErr
            outboundOrderCodes.push(order.code)

            const orderItemPayloads = aggregatedList.map(it => {
                const payload: any = {
                    order_id: order.id,
                    product_id: it.productId,
                    product_name: it.name,
                    unit: it.unit,
                    quantity: it.totalQty,
                    document_quantity: it.totalQty,
                    document_unit: it.unit,
                    conversion_rate: 1,
                    price: 0,
                    note: null,
                    tag: it.tag || null
                }
                if (companyId) payload.company_id = companyId
                return payload
            })

            const { data: insertedOrderItems, error: itemsErr } = await (supabase.from('outbound_order_items') as any)
                .insert(orderItemPayloads)
                .select('id, product_id, unit')

            if (itemsErr) throw itemsErr

            // Cập nhật trạng thái đã chốt Kế toán cho từng dòng production_loans
            for (let i = 0; i < aggregatedList.length; i++) {
                const grp = aggregatedList[i]
                const singleItemId = grp.loans.length === 1 ? (insertedOrderItems?.[i]?.id || null) : null
                for (const loan of grp.loans) {
                    const nextMeta = {
                        ...(loan.metadata || {}),
                        source: 'accounting',
                        accounting_status: 'synced',
                        accounting_synced_at: syncedAt,
                        accounting_sync_label: targetDateLabel || null,
                        outbound_order_id: order.id,
                        outbound_order_code: order.code,
                        outbound_item_id: singleItemId,
                        outbound_item_grouped: grp.loans.length > 1
                    }
                    const { error: updErr } = await (supabase.from('production_loans') as any)
                        .update({ metadata: nextMeta })
                        .eq('id', loan.id)
                    if (updErr) throw updErr
                    syncedCount += 1
                }
            }
        }

        // 2. Gom các lượt hoàn trả sau chốt (đã tạo PXK từ trước) theo kho -> tạo 1 PNK hoàn trả / kho
        if (pendingReturnLoans.length > 0) {
            const returnByWarehouse = new Map<string, any[]>()
            pendingReturnLoans.forEach(loan => {
                const wh = loan.metadata?.warehouse_name || defaultWarehouse
                const list = returnByWarehouse.get(wh) || []
                list.push(loan)
                returnByWarehouse.set(wh, list)
            })

            for (const [warehouseName, whLoans] of returnByWarehouse.entries()) {
                const orderCode = generateOrderCode('PNK-HTSX')
                const allWorkers = Array.from(new Set(whLoans.map(l => l.worker_name).filter(Boolean)))
                const allRetProdIds = Array.from(new Set(whLoans.map(l => l.production_id).filter(Boolean)))
                const allRetProdCodes = Array.from(new Set(whLoans.map(l => {
                    const p = Array.isArray(l.productions) ? l.productions[0] : l.productions
                    return p?.code || l.metadata?.production_code
                }).filter(Boolean)))
                const orderPayload: any = {
                    code: orderCode,
                    type: 'Return',
                    status: 'Completed',
                    warehouse_name: warehouseName,
                    member_name: allWorkers.length > 0 ? allWorkers.join(', ') : null,
                    production_id: allRetProdIds.length === 1 ? allRetProdIds[0] : null,
                    production_code: allRetProdCodes.length > 0 ? allRetProdCodes.join(', ') : null,
                    description: `Tổng hợp hoàn trả vật tư dư${targetDateLabel ? ` (${targetDateLabel})` : ''}${notes?.trim() ? ` • ${notes.trim()}` : ''}`,
                    system_type: systemCode,
                    system_code: systemCode,
                    metadata: {
                        source: 'production_inventory_return_sync',
                        target_date: targetDateLabel || null,
                        loan_ids: whLoans.map(l => l.id)
                    }
                }
                if (companyId) orderPayload.company_id = companyId

                const { data: order, error: orderErr } = await (supabase.from('inbound_orders') as any)
                    .insert(orderPayload)
                    .select('id, code')
                    .single()

                if (orderErr) throw orderErr
                inboundOrderCodes.push(order.code)

                const groupedRet = new Map<string, {
                    productId: string
                    name: string
                    unit: string
                    totalQty: number
                    tag: string | null
                    workers: Set<string>
                }>()

                whLoans.forEach(loan => {
                    const product = Array.isArray(loan.products) ? loan.products[0] : loan.products
                    const retQty = Number(loan.metadata?.pending_return_qty || 0)
                    if (retQty <= 0.000001) return
                    const key = `${loan.product_id}__${normalizeUnit(loan.unit)}__${loan.tag || ''}`
                    if (!groupedRet.has(key)) {
                        groupedRet.set(key, {
                            productId: loan.product_id,
                            name: product?.name || '',
                            unit: loan.unit,
                            totalQty: 0,
                            tag: loan.tag || null,
                            workers: new Set<string>()
                        })
                    }
                    const g = groupedRet.get(key)!
                    g.totalQty += retQty
                    if (loan.worker_name) g.workers.add(loan.worker_name)
                })

                const itemPayloads = Array.from(groupedRet.values()).map(it => {
                    const payload: any = {
                        order_id: order.id,
                        product_id: it.productId,
                        product_name: it.name,
                        unit: it.unit,
                        quantity: it.totalQty,
                        document_quantity: it.totalQty,
                        document_unit: it.unit,
                        conversion_rate: 1,
                        price: 0,
                        note: null,
                        tag: it.tag || null
                    }
                    if (companyId) payload.company_id = companyId
                    return payload
                })

                const { error: itemsErr } = await (supabase.from('inbound_order_items') as any)
                    .insert(itemPayloads)

                if (itemsErr) throw itemsErr

                for (const loan of whLoans) {
                    const nextMeta = {
                        ...(loan.metadata || {}),
                        accounting_return_status: 'synced',
                        pending_return_qty: 0,
                        return_inbound_order_id: order.id,
                        return_inbound_order_code: order.code,
                        accounting_return_synced_at: syncedAt
                    }
                    const { error: updErr } = await (supabase.from('production_loans') as any)
                        .update({ metadata: nextMeta })
                        .eq('id', loan.id)
                    if (updErr) throw updErr
                    syncedCount += 1
                }
            }
        }

        return { outboundOrderCodes, inboundOrderCodes, syncedCount }
    },

    async getLoansByProduction(supabase: SupabaseClient, systemCode: string, productionId: string) {
        const { data, error } = await (supabase.from('production_loans') as any)
            .select(`
                *,
                products (id, name, sku, unit, internal_code, internal_name),
                productions (id, code, name)
            `)
            .eq('system_code', systemCode)
            .eq('production_id', productionId)
            .order('loan_date', { ascending: false })

        if (error) throw error
        return data || []
    },

    async updateLoanAccounting({
        supabase,
        loan,
        workerName,
        quantity,
        unit,
        notes,
        productionId,
        systemCode,
        companyId
    }: {
        supabase: SupabaseClient
        loan: any
        workerName: string
        quantity: number
        unit: string
        notes?: string
        productionId?: string
        systemCode: string
        companyId?: string | null
    }) {
        const delta = Number(quantity) - Number(loan.quantity || 0)

        // Nếu tăng số lượng, kiểm tra tồn kho Kế toán hiện tại
        if (delta > 0.000001) {
            const available = await this.getAvailableInventory(supabase, systemCode, 'accounting')
            const warehouseName = loan.metadata?.warehouse_name
            const matching = available.filter(
                i =>
                    i.productId === loan.product_id &&
                    normalizeUnit(i.unit) === normalizeUnit(unit) &&
                    (!warehouseName || i.warehouse === warehouseName)
            )
            const currentAvail = matching.reduce((sum, i) => sum + i.quantity, 0)
            if (currentAvail + 0.000001 < delta) {
                throw new Error(`Không đủ tồn kho Kế toán để cấp phát thêm (hiện còn ${currentAvail} ${unit})`)
            }
        }

        const outboundItemId = loan.metadata?.outbound_item_id
        const isPendingIssue = isPendingAccountingLoan(loan) && !loan.metadata?.outbound_order_id
        if (isPendingIssue) {
            // Chưa lập phiếu Kế toán -> chỉ cập nhật trực tiếp trên production_loans, không tạo PXK/PNK điều chỉnh
        } else if (outboundItemId) {
            const { error: itemErr } = await (supabase.from('outbound_order_items') as any)
                .update({
                    quantity,
                    document_quantity: quantity,
                    unit,
                    document_unit: unit
                })
                .eq('id', outboundItemId)
            if (itemErr) throw itemErr
        } else if (Math.abs(delta) > 0.000001) {
            const defaultWarehouse = loan.metadata?.warehouse_name || (await getDefaultWarehouseName(supabase))
            const product = Array.isArray(loan.products) ? loan.products[0] : loan.products
            if (delta > 0) {
                const orderCode = generateOrderCode('PXK-CPSX')
                const orderPayload: any = {
                    code: orderCode,
                    type: 'Internal',
                    status: 'Completed',
                    warehouse_name: defaultWarehouse,
                    customer_name: workerName,
                    description: `Điều chỉnh tăng cấp phát sản xuất cho ${workerName}`,
                    system_type: systemCode,
                    system_code: systemCode
                }
                if (companyId) orderPayload.company_id = companyId
                const { data: order, error: oErr } = await (supabase.from('outbound_orders') as any).insert(orderPayload).select('id').single()
                if (oErr) throw oErr
                const itemPayload: any = {
                    order_id: order.id,
                    product_id: loan.product_id,
                    product_name: product?.name || '',
                    unit,
                    quantity: delta,
                    document_quantity: delta,
                    document_unit: unit,
                    conversion_rate: 1,
                    price: 0
                }
                if (companyId) itemPayload.company_id = companyId
                await (supabase.from('outbound_order_items') as any).insert(itemPayload)
            } else {
                const orderCode = generateOrderCode('PNK-HTSX')
                const orderPayload: any = {
                    code: orderCode,
                    type: 'Return',
                    status: 'Completed',
                    warehouse_name: defaultWarehouse,
                    member_name: workerName,
                    description: `Điều chỉnh giảm cấp phát sản xuất cho ${workerName}`,
                    system_type: systemCode,
                    system_code: systemCode
                }
                if (companyId) orderPayload.company_id = companyId
                const { data: order, error: oErr } = await (supabase.from('inbound_orders') as any).insert(orderPayload).select('id').single()
                if (oErr) throw oErr
                const itemPayload: any = {
                    order_id: order.id,
                    product_id: loan.product_id,
                    product_name: product?.name || '',
                    unit,
                    quantity: Math.abs(delta),
                    document_quantity: Math.abs(delta),
                    document_unit: unit,
                    conversion_rate: 1,
                    price: 0
                }
                if (companyId) itemPayload.company_id = companyId
                await (supabase.from('inbound_order_items') as any).insert(itemPayload)
            }
        }

        await this.updateLoan({
            supabase,
            loanId: loan.id,
            workerName,
            quantity,
            unit,
            notes,
            productionId
        })

        return true
    },
    async getActiveLoans(supabase: SupabaseClient, systemCode: string) {
        const { data, error } = await supabase
            .from('production_loans')
            .select(`
                *,
                products (
                   id, name, sku, system_type, company_id
                ),
                productions (
                   id, code, name
                )
            `)
            .eq('system_code', systemCode)
            .eq('status', 'active')
            .order('created_at', { ascending: false })

        if (error) throw error
        return data || []
    },

    async getHistory(supabase: SupabaseClient, systemCode: string) {
        const { data, error } = await supabase
            .from('production_loans')
            .select(`
                *,
                products (
                   id, name, sku, system_type, company_id
                ),
                productions (
                   id, code, name
                )
            `)
            .eq('system_code', systemCode)
            .order('created_at', { ascending: false })
            .limit(200)

        if (error) throw error
        return data || []
    },

    async issueLoan({ supabase, lotItemId, productId, workerName, quantity, unit, systemCode, productionId, notes }: {
        supabase: SupabaseClient,
        lotItemId: string,
        productId: string,
        workerName: string,
        quantity: number,
        unit: string,
        systemCode: string,
        productionId?: string,
        notes?: string
    }) {
        const { data: loan, error: loanError } = await (supabase.from('production_loans') as any)
            .insert({
                lot_item_id: lotItemId,
                product_id: productId,
                worker_name: workerName,
                quantity,
                unit,
                notes,
                status: 'active',
                system_code: systemCode,
                production_id: productionId
            })
            .select()
            .single()

        if (loanError) throw loanError

        return loan
    },

    async issueLoanFIFO({ supabase, productId, workerName, totalQuantity, unit, systemCode, productionId, notes, tag, batchId }: {
        supabase: SupabaseClient,
        productId: string,
        workerName: string,
        totalQuantity: number,
        unit: string,
        systemCode: string,
        productionId?: string,
        notes?: string,
        tag?: string,
        batchId?: string
    }) {
        const { error } = await supabase.rpc('issue_production_loan_fifo', {
            p_product_id: productId,
            p_worker_name: workerName,
            p_total_quantity: totalQuantity,
            p_unit: unit,
            p_system_code: systemCode,
            p_production_id: productionId || null,
            p_notes: notes || null,
            p_tag: tag || null,
            p_batch_id: batchId || null
        })

        if (error) throw error
        return true
    },

    async returnLoan({ supabase, loanId, returnDate, notes, status = 'returned', returnedQuantity }: {
        supabase: SupabaseClient,
        loanId: string,
        returnDate: string,
        notes?: string,
        status?: 'returned' | 'lost' | 'active' | 'consumed',
        returnedQuantity: number // This is the quantity returned in THIS specific session
    }) {
        // 1. Fetch current loan data to calculate total returned
        const { data: loan, error: fetchError } = await (supabase.from('production_loans') as any)
            .select('quantity, returned_quantity, status')
            .eq('id', loanId)
            .single()

        if (fetchError) throw fetchError

        const qty = Number(loan.quantity)
        const currentReturned = Number(loan.returned_quantity) || 0
        const addingReturned = Number(returnedQuantity) || 0
        const newTotalReturned = currentReturned + addingReturned
        
        // Cập nhật trạng thái chỉ để đồng bộ metadata (đã xong hay chưa)
        let newStatus = status === 'lost' ? 'lost' : (newTotalReturned >= qty - 0.0001 ? 'returned' : 'active')

        const updateData: any = {
            status: newStatus,
            notes: notes,
            returned_quantity: newTotalReturned
        }

        // Ngày thu hồi chỉ set khi thực sự thu hồi (dù ít hay nhiều)
        if (addingReturned > 0 || newStatus === 'returned') {
            updateData.return_date = returnDate
        }

        const { error } = await (supabase.from('production_loans') as any)
            .update(updateData)
            .eq('id', loanId)

        if (error) throw error
        return true
    },

    async updateLoan({ supabase, loanId, workerName, quantity, unit, notes, productionId }: {
        supabase: SupabaseClient,
        loanId: string,
        workerName: string,
        quantity: number,
        unit: string,
        notes?: string,
        productionId?: string
    }) {
        // 1. Lấy số lượng đã trả hiện tại để tính lại trạng thái
        const { data: loan } = await (supabase.from('production_loans') as any)
            .select('returned_quantity, status')
            .eq('id', loanId)
            .single()

        const currentReturned = Number(loan?.returned_quantity) || 0
        const newTotalQty = Number(quantity)
        
        // 2. Tính lại trạng thái: Nếu Cấp > Trả thì là 'active', ngược lại là 'returned'
        let newStatus = loan?.status === 'lost' ? 'lost' : (currentReturned >= newTotalQty - 0.0001 ? 'returned' : 'active')

        const { error } = await (supabase.from('production_loans') as any)
            .update({
                worker_name: workerName,
                quantity: newTotalQty,
                unit: unit,
                notes: notes,
                status: newStatus,
                production_id: productionId || null
            })
            .eq('id', loanId)

        if (error) throw error
        return true
    },

    async getLoanStats(supabase: SupabaseClient, systemCode: string) {
        const { count: activeLoans, error: loanError } = await supabase
            .from('production_loans')
            .select('*', { count: 'exact', head: true })
            .eq('system_code', systemCode)
            .eq('status', 'active')

        if (loanError) throw loanError

        const { data: activeLoanData, error: sumError } = await supabase
            .from('production_loans')
            .select('quantity')
            .eq('system_code', systemCode)
            .eq('status', 'active')

        if (sumError) throw sumError

        const totalIssuedItems = activeLoanData?.reduce((acc, curr) => acc + Number(curr.quantity), 0) || 0

        return {
            activeLoans: activeLoans || 0,
            totalIssuedItems
        }
    },

    async getRecentActivities(supabase: SupabaseClient, systemCode: string, limit = 10) {
        const { data, error } = await supabase
            .from('production_loans')
            .select(`
                *,
                products (
                   id, name, sku, system_type
                )
            `)
            .eq('system_code', systemCode)
            .order('created_at', { ascending: false })
            .limit(limit)

        if (error) throw error
        return data || []
    },

    async getSiteInventorySummary(
        supabase: SupabaseClient,
        systemCode: string,
        source: ProductionStockSource = 'lot'
    ) {
        // 1. Lấy danh sách sản phẩm từ Quản lý sản phẩm + tồn kho theo nguồn đã chọn
        const availableItems = await this.getAvailableInventory(supabase, systemCode, source)

        // 2. Lấy hàng "Đang cấp phát" từ production_loans
        const { data: loanData, error: loanError } = await supabase
            .from('production_loans')
            .select(`
                quantity,
                returned_quantity,
                unit,
                products!inner (id, name, sku, system_type, internal_code, internal_name, aliases)
            `)
            .eq('system_code', systemCode)
            .eq('status', 'active')

        if (loanError) throw loanError

        const summaryMap: Record<string, any> = {}

        availableItems.forEach(item => {
            if (!summaryMap[item.productId]) {
                summaryMap[item.productId] = {
                    productId: item.productId,
                    name: item.name,
                    sku: item.sku,
                    internal_code: item.internal_code,
                    internal_name: item.internal_name,
                    aliases: item.aliases,
                    unit: item.unit,
                    inStock: 0,
                    inUse: 0
                }
            }
            summaryMap[item.productId].inStock += Number(item.quantity) || 0
        })

        loanData?.forEach((item: any) => {
            const p = item.products as any
            if (!summaryMap[p.id]) {
                summaryMap[p.id] = {
                    productId: p.id,
                    name: p.name,
                    sku: p.sku,
                    internal_code: p.internal_code,
                    internal_name: p.internal_name,
                    aliases: p.aliases,
                    unit: item.unit,
                    inStock: 0,
                    inUse: 0
                }
            }
            const remaining = Math.max(0, (Number(item.quantity) || 0) - (Number(item.returned_quantity) || 0))
            summaryMap[p.id].inUse += remaining
        })

        return Object.values(summaryMap).sort((a: any, b: any) => {
            const aActive = a.inStock > 0 || a.inUse > 0
            const bActive = b.inStock > 0 || b.inUse > 0
            if (aActive !== bActive) return aActive ? -1 : 1
            return a.name.localeCompare(b.name, 'vi')
        })
    },

    async getInboundHistory(supabase: SupabaseClient, systemCode: string) {
        const { data, error } = await supabase
            .from('lots')
            .select(`
                *,
                suppliers(name),
                lot_items(
                    quantity,
                    unit,
                    products(name, sku)
                )
            `)
            .eq('system_code', systemCode)
            .ilike('code', 'PROD-%') // Changed from SITE- to PROD-
            .order('created_at', { ascending: false })
            .limit(50)

        if (error) throw error
        return data
    },

    async getInProgressProductions(supabase: SupabaseClient, companyId: string, includeId?: string) {
        let query = supabase
            .from('productions')
            .select('id, code, name, leader_name')
            .eq('company_id', companyId)
        
        if (includeId) {
            query = query.or(`status.eq.IN_PROGRESS,id.eq.${includeId}`)
        } else {
            query = query.eq('status', 'IN_PROGRESS')
        }

        const { data, error } = await query.order('code', { ascending: false })

        if (error) throw error
        return data || []
    },

    async getAllocationStatsByProduction(supabase: SupabaseClient, systemCode: string) {
        // Query directly from production_loans to ensure accuracy with returned_quantity
        const { data, error } = await supabase
            .from('production_loans')
            .select(`
                *,
                products (id, name, sku),
                productions (id, code, name)
            `)
            .eq('system_code', systemCode)

        if (error) throw error
        if (!data) return []

        // Group and Aggregate in JS
        const statsMap: Record<string, any> = {}

        data.forEach((loan: any) => {
            const prod = loan.productions
            const product = loan.products
            if (!prod || !product) return

            const key = `${prod.id}-${product.id}-${loan.unit}`
            
            if (!statsMap[key]) {
                statsMap[key] = {
                    production_id: prod.id,
                    production_code: prod.code,
                    production_name: prod.name,
                    product_id: product.id,
                    product_name: product.name,
                    product_sku: product.sku,
                    total_issued: 0,
                    total_returned: 0,
                    total_lost: 0,
                    unit: loan.unit,
                    system_code: systemCode
                }
            }

            const stats = statsMap[key]
            stats.total_issued += Number(loan.quantity) || 0
            stats.total_returned += Number(loan.returned_quantity) || 0
            if (loan.status === 'lost') {
                stats.total_lost += (Number(loan.quantity) - (Number(loan.returned_quantity) || 0))
            }
        })

        return Object.values(statsMap).sort((a: any, b: any) => b.total_issued - a.total_issued)
    },

    async getProductUnits(supabase: SupabaseClient, productId: string) {
        // 1. Get base unit from products
        const { data: product } = await supabase.from('products').select('unit').eq('id', productId).single()
        
        // 2. Get conversions
        const { data: conversions, error } = await (supabase.from('product_units') as any)
            .select(`
                conversion_rate,
                units!product_units_unit_id_fkey!inner (id, name)
            `)
            .eq('product_id', productId)

        const units: any[] = []
        if (product?.unit) {
            units.push({ name: product.unit, rate: 1 })
        }

        if (conversions) {
            conversions.forEach((c: any) => {
                // Avoid duplicating base unit if it's also in conversions
                if (normalizeUnit(c.units.name) !== normalizeUnit(product?.unit)) {
                    units.push({ name: c.units.name, rate: c.conversion_rate })
                }
            })
        }

        return units
    },

    async deleteLoan(supabase: SupabaseClient, loan: any) {
        // 1. Calculate how much to return (Original quantity - already returned)
        const returnQty = Number(loan.quantity || 0) - Number(loan.returned_quantity || 0)
        const returnedSoFar = Number(loan.returned_quantity || 0)

        if (isAccountingLoan(loan)) {
            const outboundItemId = loan.metadata?.outbound_item_id
            const outboundOrderId = loan.metadata?.outbound_order_id

            if (isPendingAccountingLoan(loan) && !outboundOrderId) {
                // Chưa lập phiếu Kế toán -> chỉ cần xóa bản ghi production_loans bên dưới
            } else if (returnedSoFar <= 0.000001 && outboundItemId) {
                // Chưa có hoàn trả nào -> xóa thẳng dòng PXK gốc để sổ Kế toán sạch
                await (supabase.from('outbound_order_items') as any).delete().eq('id', outboundItemId)
                if (outboundOrderId) {
                    const { count } = await (supabase.from('outbound_order_items') as any)
                        .select('id', { count: 'exact', head: true })
                        .eq('order_id', outboundOrderId)
                    if (!count || count === 0) {
                        await (supabase.from('outbound_orders') as any).delete().eq('id', outboundOrderId)
                    }
                }
            } else if (returnQty > 0.000001 && loan.status === 'active') {
                // Đã hoàn trả 1 phần -> tạo PNK hoàn phần còn lại
                const product = Array.isArray(loan.products) ? loan.products[0] : loan.products
                const warehouseName = loan.metadata?.warehouse_name || (await getDefaultWarehouseName(supabase))
                const orderCode = generateOrderCode('PNK-HTSX')
                const orderPayload: any = {
                    code: orderCode,
                    type: 'Return',
                    status: 'Completed',
                    warehouse_name: warehouseName,
                    member_name: loan.worker_name,
                    description: `Hoàn trả do hủy phiếu cấp phát sản xuất (${loan.worker_name})`,
                    system_type: loan.system_code,
                    system_code: loan.system_code
                }
                if (product?.company_id) orderPayload.company_id = product.company_id
                const { data: order, error: oErr } = await (supabase.from('inbound_orders') as any)
                    .insert(orderPayload)
                    .select('id')
                    .single()
                if (oErr) throw oErr

                const itemPayload: any = {
                    order_id: order.id,
                    product_id: loan.product_id,
                    product_name: product?.name || '',
                    unit: loan.unit,
                    quantity: returnQty,
                    document_quantity: returnQty,
                    document_unit: loan.unit,
                    conversion_rate: 1,
                    price: 0,
                    note: `Hủy phiếu cấp phát (${loan.worker_name})`
                }
                if (product?.company_id) itemPayload.company_id = product.company_id
                await (supabase.from('inbound_order_items') as any).insert(itemPayload)
            }
        } else if (returnQty > 0 && loan.status === 'active' && loan.lot_item_id) {
            // Nguồn LOT: hoàn lại lot_items như cũ
            const units = await this.getProductUnits(supabase, loan.product_id)
            const unitData = units.find((u: any) => normalizeUnit(u.name) === normalizeUnit(loan.unit))
            const rate = unitData?.rate || 1
            const baseReturnQty = returnQty * rate

            const { data: item } = await (supabase.from('lot_items') as any).select('quantity').eq('id', loan.lot_item_id).single()
            if (item) {
                await (supabase.from('lot_items') as any).update({ 
                    quantity: (item.quantity || 0) + baseReturnQty 
                }).eq('id', loan.lot_item_id)
                
                const { data: lotItem } = await (supabase.from('lot_items') as any).select('lot_id').eq('id', loan.lot_item_id).single()
                if (lotItem) {
                    await lotService.syncLotStatus({ supabase, lotId: lotItem.lot_id, isSiteIssuance: true })
                }
            }
        }

        // 2. Delete the record
        const { error } = await supabase.from('production_loans').delete().eq('id', loan.id)
        if (error) throw error
        return true
    }
}

const normalizeUnit = (s: string | null | undefined): string => {
    if (!s) return '';
    return s.normalize('NFC').toLowerCase().trim();
};
