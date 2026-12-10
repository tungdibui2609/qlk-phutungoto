import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { useToast } from '@/components/ui/ToastProvider'
import { useSystem } from '@/contexts/SystemContext'
import { useUnitConversion } from '@/hooks/useUnitConversion'
import { useUser } from '@/contexts/UserContext'
import { unbundleService } from '@/services/inventory/unbundleService'
import { formatQuantityFull } from '@/lib/numberUtils'
import { Product, Customer, Unit, OrderItem, MasterTagOption } from '../types'
import { generateOrderCode, getOrderTypePrefix } from '@/lib/orderCodeUtils'
import { lotService } from '@/services/warehouse/lotService'
import { normalizeUnit, canonicalizeUnit, isKg } from '@/lib/unitConversion'
import { formatPeriodLockError } from '@/lib/accountingPeriodUtils'

export function useOutboundOrder({ isOpen, initialData, systemCode, onSuccess, onClose, editOrderId, duplicateOrderId }: any) {
    const { showToast, showConfirm } = useToast()
    const { currentSystem, hasModule } = useSystem()
    const { profile } = useUser()
    const { getBaseAmount: toBaseAmount, convertUnit, unitNameMap, conversionMap, unitIdMap } = useUnitConversion()

    // Form State
    const [code, setCode] = useState('')
    const [customerName, setCustomerName] = useState('')
    const [customerAddress, setCustomerAddress] = useState('')
    const [customerPhone, setCustomerPhone] = useState('')
    const [warehouseName, setWarehouseName] = useState('')
    const [description, setDescription] = useState('')
    const [items, setItems] = useState<OrderItem[]>([])
    // Logistics State
    const [vehicleNumber, setVehicleNumber] = useState('')
    const [driverName, setDriverName] = useState('')
    const [containerNumber, setContainerNumber] = useState('')
    const [sealNumber, setSealNumber] = useState('')
    const [orderTypeId, setOrderTypeId] = useState('')
    // Images State
    const [images, setImages] = useState<string[]>([])
    // Conversion State
    const [targetUnit, setTargetUnit] = useState<string>('')
    const [simplePlanId, setSimplePlanId] = useState<string>('')
    const [simplePlans, setSimplePlans] = useState<Array<{ id: string; code: string; name: string; production_lot_code?: string | null; status?: string }>>([])
    const [memberName, setMemberName] = useState<string>('')
    const [memberOptions, setMemberOptions] = useState<Array<{ value: string; label: string; type?: string; id?: string }>>([])
    const [productionId, setProductionId] = useState<string>('')
    const [productions, setProductions] = useState<Array<{ id: string; code: string; name: string; status?: string; leader_name?: string | null }>>([])
    const [createdAt, setCreatedAt] = useState<string>(new Date().toISOString())

    // Data State
    const [products, setProducts] = useState<Product[]>([])
    const [customers, setCustomers] = useState<Customer[]>([])
    const [branches, setBranches] = useState<any[]>([])
    const [units, setUnits] = useState<Unit[]>([])
    const [orderTypes, setOrderTypes] = useState<any[]>([])
    const [categories, setCategories] = useState<any[]>([])
    const [masterTags, setMasterTags] = useState<MasterTagOption[]>([])
    const [loadingData, setLoadingData] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [confirmDialog, setConfirmDialog] = useState<{ isOpen: boolean, title: string, message: string, onConfirm: () => void }>({ isOpen: false, title: '', message: '', onConfirm: () => { } })
    const [unitStockMap, setUnitStockMap] = useState<Map<string, number>>(new Map()) // "productId_unitName" -> balance
    const originalEditMetaRef = useRef<{ code: string; orderTypeId: string; monthKey: string } | null>(null)

    // Helper: Config Check
    const outboundModules = currentSystem?.outbound_modules
        ? (typeof currentSystem.outbound_modules === 'string' ? JSON.parse(currentSystem.outbound_modules) : currentSystem.outbound_modules)
        : []


    const isUtilityEnabled = (utilityId: string) => {
        // [ROBUST] Check both pre-parsed array and raw JSON structure
        if (Array.isArray(currentSystem?.utility_modules) && currentSystem.utility_modules.includes(utilityId)) return true
        
        const rawUtils = (currentSystem?.modules as any)?.utility_modules
        if (Array.isArray(rawUtils) && rawUtils.includes(utilityId)) return true

        return false
    }


    useEffect(() => {
        if (isOpen) {
            fetchData()
            if (editOrderId) {
                fetchOrderDetails(editOrderId)
            } else if (duplicateOrderId) {
                fetchOrderDetails(duplicateOrderId, true)
            }
        } else {
            resetForm()
        }
    }, [isOpen, systemCode, editOrderId, duplicateOrderId])

    const useCodeByType = hasModule('outbound_code_by_type')
    const createdAtMonthKey = createdAt ? (() => {
        const d = new Date(createdAt)
        return isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${d.getMonth() + 1}`
    })() : ''

    useEffect(() => {
        if (!isOpen || !useCodeByType || loadingData) return
        if (editOrderId) {
            const orig = originalEditMetaRef.current
            if (!orig) return
            if (orderTypeId === orig.orderTypeId && createdAtMonthKey === orig.monthKey) {
                setCode(orig.code)
                return
            }
        }
        let cancelled = false
        const selectedType = orderTypes.find((t: any) => t.id === orderTypeId)
        const prefix = getOrderTypePrefix(selectedType?.name)
        generateOrderCode('PXK', systemCode, {
            orderTypePrefix: prefix || undefined,
            date: createdAt,
        }).then(nextCode => {
            if (!cancelled) setCode(nextCode)
        })
        return () => { cancelled = true }
    }, [isOpen, editOrderId, useCodeByType, loadingData, orderTypeId, orderTypes, createdAtMonthKey, systemCode])

    async function fetchOrderDetails(id: string, isDuplicate: boolean = false) {
        try {
            const { data: order, error } = await supabase
                .from('outbound_orders')
                .select('*, items:outbound_order_items(*)')
                .eq('id', id)
                .single() as { data: any, error: any }

            if (error) throw error
            if (!order) return

            if (!isDuplicate) {
                const origDate = order.created_at ? new Date(order.created_at) : null
                const origMonthKey = origDate && !isNaN(origDate.getTime())
                    ? `${origDate.getFullYear()}-${origDate.getMonth() + 1}`
                    : ''
                originalEditMetaRef.current = {
                    code: order.code || '',
                    orderTypeId: order.order_type_id || '',
                    monthKey: origMonthKey,
                }
                setCode(order.code)
            }
            // Khi nhân bản, giữ ngày tạo hiện tại
            if (!isDuplicate && order.created_at) setCreatedAt(order.created_at)

            setCustomerName(order.customer_name || '')
            setCustomerAddress(order.customer_address || '')
            setCustomerPhone(order.customer_phone || '')
            setWarehouseName(order.warehouse_name || '')
            setDescription(order.description || '')
            setImages((order.images as string[]) || [])
            setOrderTypeId(order.order_type_id || '')
            setMemberName(order.member_name || '')
            setProductionId(order.production_id || '')

            if (order.metadata) {
                const meta = order.metadata as any
                setSealNumber(meta.sealNumber || '')
                setVehicleNumber(meta.vehicleNumber || '')
                setDriverName(meta.driverName || '')
                setContainerNumber(meta.containerNumber || '')
                if (meta.targetUnit) setTargetUnit(meta.targetUnit)
                if (meta.simplePlanId) setSimplePlanId(meta.simplePlanId)
            }

            if (order.items) {
                const formattedItems = order.items.map((i: any) => {
                    let rawNote = i.note || ''
                    let batch_code = ''
                    let customer_name = ''
                    if (rawNote) {
                        const lotMatch = rawNote.match(/Lô:\s*([^•\]]+)/)
                        if (lotMatch) batch_code = lotMatch[1].trim()
                        const oemMatch = rawNote.match(/OEM:\s*([^•\]]+)/)
                        if (oemMatch) customer_name = oemMatch[1].trim()
                        rawNote = rawNote.replace(/\[\s*(?:Lô:[^•\]]+)?(?:\s*•\s*)?(?:OEM:[^•\]]+)?\s*\]/g, '').trim()
                    }
                    const item: OrderItem = {
                        id: crypto.randomUUID(),
                        productId: i.product_id,
                        productName: i.product_name,
                        unit: i.unit,
                        quantity: i.quantity,
                        document_quantity: i.document_quantity,
                        price: i.price,
                        note: rawNote,
                        batch_code: batch_code || undefined,
                        customer_name: customer_name || undefined,
                        categoryId: i.category_id || null,
                        tag: i.tag || null,
                        isDocQtyVisible: i.document_quantity !== i.quantity
                    }
                    
                    // Check unbundle or bundle for existing items
                    let itemWithConv: OrderItem = { ...item }
                    if (isUtilityEnabled('auto_unbundle_order')) {
                        const { needsUnbundle, unbundleInfo } = checkUnbundle(item.productId, item.unit, item.quantity)
                        if (needsUnbundle) itemWithConv = { ...itemWithConv, needsUnbundle, unbundleInfo }
                    }
                    if (!itemWithConv.needsUnbundle && isUtilityEnabled('auto_bundle_order')) {
                        const { needsBundle, bundleInfo } = checkBundle(item.productId, item.unit, item.quantity)
                        if (needsBundle) itemWithConv = { ...itemWithConv, needsBundle, bundleInfo }
                    }

                    return itemWithConv
                })
                setItems(formattedItems)
            }

        } catch (e: any) {
            console.error(e)
            showToast('Lỗi tải thông tin phiếu: ' + e.message, 'error')
        }
    }

    function resetForm() {
        originalEditMetaRef.current = null
        setItems([])
        setDescription('')
        setCustomerName('')
        setCustomerAddress('')
        setCustomerPhone('')
        setCode('')
        setVehicleNumber('')
        setDriverName('')
        setContainerNumber('')
        setSealNumber('')
        setOrderTypeId('')
        setImages([])
        setTargetUnit('')
        setSimplePlanId('')
        setMemberName('')
        setProductionId('')
        setCreatedAt(new Date().toISOString())
    }

    async function fetchData() {
        setLoadingData(true)
        try {
            // Fetch original completed items if editing a completed order
            let originalCompletedItems: any[] = []
            if (editOrderId) {
                const { data: editOrder } = await (supabase.from('outbound_orders') as any)
                    .select('status, items:outbound_order_items(*)')
                    .eq('id', editOrderId)
                    .eq('system_code', systemCode)
                    .maybeSingle()
                if (editOrder && editOrder.status === 'Completed' && editOrder.items) {
                    originalCompletedItems = editOrder.items
                }
            }

            const [prodRes, branchRes, custRes, invRes, unitRes, typeRes, catRes, plansRes, tagsRes, membersRes, teamsRes, productionsRes] = await Promise.all([
                supabase.from('products').select('*, product_units(unit_id, conversion_rate)').eq('system_type', systemCode).order('name'),
                supabase.from('branches').select('*').order('is_default', { ascending: false }).order('name'),
                supabase.from('customers').select('*').eq('system_code', systemCode).order('name'),
                fetch(`/api/inventory?systemType=${systemCode}`).then(res => res.json()),
                supabase.from('units').select('*').eq('is_active', true).or(`system_code.eq.${systemCode},system_code.is.null`),
                (supabase.from('order_types') as any).select('*').or(`scope.eq.outbound,scope.eq.both`).or(`system_code.eq.${systemCode},system_code.is.null`).eq('is_active', true).order('created_at', { ascending: true }),
                supabase.from('categories').select('*').eq('system_type', systemCode).order('name'),
                hasModule('simple_production_plan')
                    ? (supabase.from('simple_production_plans') as any)
                        .select('id, code, name, production_lot_code, status')
                        .eq('system_code', systemCode)
                        .order('created_at', { ascending: false })
                        .limit(200)
                    : Promise.resolve({ data: [] }),
                (supabase.from('master_tags') as any)
                    .select('name, append_to_product_name')
                    .eq('system_code', systemCode === 'FROZEN' ? 'KHO_DONG_LANH' : systemCode === 'DRY' ? 'KHO_VAT_TU_BAO_BI' : systemCode)
                    .order('append_to_product_name', { ascending: false })
                    .order('name', { ascending: true }),
                hasModule('outbound_member')
                    ? (supabase.from('construction_members') as any)
                        .select('id, full_name')
                        .eq('system_code', systemCode)
                        .eq('is_active', true)
                        .order('full_name', { ascending: true })
                    : Promise.resolve({ data: [] }),
                hasModule('outbound_member')
                    ? (supabase.from('construction_teams') as any)
                        .select('id, name')
                        .eq('system_code', systemCode)
                        .order('name', { ascending: true })
                    : Promise.resolve({ data: [] }),
                hasModule('outbound_production') && profile?.company_id
                    ? (supabase.from('productions') as any)
                        .select('id, code, name, status, leader_name')
                        .eq('company_id', profile.company_id)
                        .order('created_at', { ascending: false })
                        .limit(200)
                    : Promise.resolve({ data: [] })
            ])
            if (plansRes && Array.isArray(plansRes.data)) setSimplePlans(plansRes.data)
            if (tagsRes && Array.isArray(tagsRes.data)) setMasterTags(tagsRes.data)
            if (hasModule('outbound_member')) {
                const opts: Array<{ value: string; label: string; type?: string; id?: string }> = []
                ;(membersRes?.data || []).forEach((m: any) => opts.push({ value: m.full_name, label: `[Thành viên] ${m.full_name}`, type: 'member', id: m.id }))
                ;(teamsRes?.data || []).forEach((t: any) => opts.push({ value: t.name, label: `[Đội] ${t.name}`, type: 'team', id: t.id }))
                setMemberOptions(opts)
            }
            if (productionsRes && Array.isArray(productionsRes.data)) setProductions(productionsRes.data)

            if (prodRes.data) {
                let productsWithStock: Product[] = prodRes.data as Product[]
                if (invRes.ok && Array.isArray(invRes.items)) {
                    const totalStockMap = new Map<string, number>()
                    const localUnitStockMap = new Map<string, number>()
                    const productUnitBalances = new Map<string, Map<string, number>>()

                    // Optimization: Use a lookup map for products instead of repeating .find() inside the loop.
                    // This improves performance from O(N*M) to O(N+M).
                    const productLookup = new Map<string, any>()
                    ;(prodRes.data as any[]).forEach(p => productLookup.set(p.id, p))

                    // Build local unit dictionary and conversion rates directly from freshly fetched data
                    const localUnitIdToName = new Map<string, string>()
                    const localUnitNameToId = new Map<string, string>()
                    ;(unitRes.data || []).forEach((u: any) => {
                        localUnitIdToName.set(u.id, u.name)
                        const norm = normalizeUnit(u.name)
                        localUnitNameToId.set(norm, u.id)
                        const can = canonicalizeUnit(u.name)
                        if (can !== norm) localUnitNameToId.set(can, u.id)
                    })

                    const localProductRates = new Map<string, Map<string, number>>()
                    ;(prodRes.data as any[]).forEach(p => {
                        if (p.product_units && p.product_units.length > 0) {
                            const inner = new Map<string, number>()
                            p.product_units.forEach((pu: any) => {
                                inner.set(pu.unit_id, pu.conversion_rate)
                                const uName = localUnitIdToName.get(pu.unit_id)
                                if (uName) {
                                    inner.set(normalizeUnit(uName), pu.conversion_rate)
                                    inner.set(canonicalizeUnit(uName), pu.conversion_rate)
                                }
                            })
                            localProductRates.set(p.id, inner)
                        }
                    })

                    const resolveBaseQty = (productId: string, unitName: string | null, qty: number, baseUnitName: string | null): number => {
                        if (!unitName || !qty) return qty
                        const normUnit = normalizeUnit(unitName)
                        const normBase = normalizeUnit(baseUnitName)
                        if (normUnit === normBase || (isKg(normUnit) && isKg(normBase))) return qty

                        // 1. Direct rate from product_units
                        const rates = localProductRates.get(productId)
                        if (rates) {
                            let rate = rates.get(normUnit) || rates.get(canonicalizeUnit(unitName))
                            if (rate !== undefined && rate > 0) return qty * rate

                            const uid = localUnitNameToId.get(normUnit) || localUnitNameToId.get(canonicalizeUnit(unitName))
                            if (uid) {
                                rate = rates.get(uid)
                                if (rate !== undefined && rate > 0) return qty * rate
                            }
                        }

                        // 2. Fallback to hook's toBaseAmount
                        return toBaseAmount(productId, unitName, qty, baseUnitName)
                    }

                    // A. Duyệt qua tồn kho hiện tại từ DB
                    invRes.items.forEach((item: any) => {
                        if (item.productId) {
                            const prod = productLookup.get(item.productId)
                            const baseQty = resolveBaseQty(item.productId, item.unit, item.balance, prod?.unit || null)
                            totalStockMap.set(item.productId, (totalStockMap.get(item.productId) || 0) + baseQty)

                            const normUnit = (item.unit || '').toLowerCase().trim()
                            const uKey = `${item.productId}_${normUnit}`
                            localUnitStockMap.set(uKey, (localUnitStockMap.get(uKey) || 0) + item.balance)

                            if (!productUnitBalances.has(item.productId)) {
                                productUnitBalances.set(item.productId, new Map())
                            }
                            const unitBalances = productUnitBalances.get(item.productId)!
                            unitBalances.set(item.unit, (unitBalances.get(item.unit) || 0) + item.balance)
                        }
                    })

                    // B. Cộng ngược lại số lượng từ phiếu xuất đang sửa (nếu có trạng thái Completed)
                    originalCompletedItems.forEach((item: any) => {
                        if (item.product_id) {
                            const prod = productLookup.get(item.product_id)
                            const baseQty = resolveBaseQty(item.product_id, item.unit, item.quantity, prod?.unit || null)
                            totalStockMap.set(item.product_id, (totalStockMap.get(item.product_id) || 0) + baseQty)

                            const normUnit = (item.unit || '').toLowerCase().trim()
                            const uKey = `${item.product_id}_${normUnit}`
                            localUnitStockMap.set(uKey, (localUnitStockMap.get(uKey) || 0) + item.quantity)

                            if (!productUnitBalances.has(item.product_id)) {
                                productUnitBalances.set(item.product_id, new Map())
                            }
                            const unitBalances = productUnitBalances.get(item.product_id)!
                            unitBalances.set(item.unit, (unitBalances.get(item.unit) || 0) + item.quantity)
                        }
                    })

                    // C. Xây dựng detailedStockMap từ productUnitBalances
                    const detailedStockMap = new Map<string, string[]>()
                    productUnitBalances.forEach((unitBalances, productId) => {
                        const details: string[] = []
                        unitBalances.forEach((balance, unitName) => {
                            if (balance > 0.000001) {
                                details.push(`${formatQuantityFull(balance)} ${unitName}`)
                            }
                        })
                        if (details.length > 0) {
                            detailedStockMap.set(productId, details)
                        }
                    })

                    setUnitStockMap(localUnitStockMap)
                    productsWithStock = prodRes.data.map((p: any) => ({
                        ...p,
                        stock_quantity: totalStockMap.get(p.id) ?? 0,
                        stock_details: detailedStockMap.get(p.id)?.join('; ') || ''
                    })) as Product[]
                }
                setProducts(productsWithStock)
            }
            if (custRes.data) setCustomers(custRes.data as any)
            if (unitRes.data) setUnits(unitRes.data)
            if (typeRes.data) setOrderTypes(typeRes.data)
            if (catRes && catRes.data) setCategories(catRes.data)

            const branchesData = branchRes.data as any[] || []
            setBranches(branchesData)
            if (!warehouseName && branchesData.length > 0) {
                setWarehouseName(branchesData.find(b => b.is_default)?.name || branchesData[0].name)
            }

            if (initialData) {
                if (initialData.items) {
                    const mappedItems = initialData.items.map((item: any) => {
                        let catId = item.categoryId
                        if (!catId && item.productId && prodRes.data) {
                            const p = (prodRes.data as any[]).find((prod: any) => prod.id === item.productId)
                            if (p?.category_id) catId = p.category_id
                        }
                        return {
                            ...item,
                            categoryId: catId || null,
                            tag: item.tag || null
                        }
                    })
                    setItems(mappedItems)
                }
                if (initialData.customerName) setCustomerName(initialData.customerName)
                if (initialData.orderTypeId) {
                    setOrderTypeId(initialData.orderTypeId)
                } else if (initialData.orderTypeName) {
                    const matchedType = typeRes.data?.find((t: any) => t.name?.toLowerCase().includes(initialData.orderTypeName.toLowerCase()))
                    if (matchedType) setOrderTypeId(matchedType.id)
                }
                if (initialData.warehouseName) setWarehouseName(initialData.warehouseName)
                if (initialData.targetUnit) setTargetUnit(initialData.targetUnit)
                if (initialData.simplePlanId) setSimplePlanId(initialData.simplePlanId)
                if (initialData.description) setDescription(initialData.description)
            }
            if (!editOrderId && !duplicateOrderId && !initialData?.orderTypeId && !initialData?.orderTypeName) {
                const defaultType = typeRes.data?.find((t: any) => t.name?.toLowerCase().includes('bán')) || typeRes.data?.[0]
                if (defaultType) setOrderTypeId(defaultType.id)
            }
            if (!editOrderId && !useCodeByType) {
                generateOrderCode('PXK', systemCode).then(setCode)
            }
        } catch (error) {
            console.error(error)
            showToast('Lỗi tải dữ liệu', 'error')
        }
        setLoadingData(false)
    }

    const handleCustomerSelect = (val: string | null) => {
        if (!val) return
        const c = customers.find(cus => cus.id === val)
        if (c) {
            setCustomerName(c.name)
            setCustomerAddress(c.address || '')
            setCustomerPhone(c.phone || '')
        }
    }

    const addItem = useCallback(() => {
        setItems(prev => [...prev, {
            id: crypto.randomUUID(), productId: '', productName: '', unit: '', quantity: 1, document_quantity: 1, price: 0, note: '', categoryId: null, tag: null
        }])
    }, [])

    const checkUnbundle = useCallback((productId: string, unit: string, qty: number): { needsUnbundle: boolean, unbundleInfo?: string, sourceUnit?: string, rate?: number } => {
        return unbundleService.checkUnbundle({
            productId,
            unit,
            qty,
            products,
            units,
            unitNameMap,
            unitIdMap,
            conversionMap,
            unitStockMap
        })
    }, [products, units, unitNameMap, unitIdMap, conversionMap, unitStockMap])

    const checkBundle = useCallback((productId: string, unit: string, qty: number): { needsBundle: boolean, bundleInfo?: string, sourceUnit?: string, sourceQty?: number, targetQty?: number, rate?: number } => {
        return unbundleService.checkBundle({
            productId,
            unit,
            qty,
            products,
            units,
            unitNameMap,
            unitIdMap,
            conversionMap,
            unitStockMap
        })
    }, [products, units, unitNameMap, unitIdMap, conversionMap, unitStockMap])

    const updateItem = useCallback((id: string, field: keyof OrderItem, value: any) => {
        setItems(prev => prev.map(item => {
            if (item.id !== id) return item
            if (field === 'productId') {
                const prod = products.find(p => p.id === value)
                let initialUnit = ''
                if (prod) {
                    if (prod.unit) {
                        initialUnit = prod.unit
                    } else if (prod.product_units && prod.product_units.length > 0) {
                        const firstUnitId = prod.product_units[0]?.unit_id
                        const firstUnit = units.find(u => u.id === firstUnitId)
                        if (firstUnit) initialUnit = firstUnit.name
                    }
                }
                
                let returnItem: OrderItem = { ...item, productId: value, productName: prod?.name || '', unit: initialUnit, price: (prod as any)?.price || 0, categoryId: prod?.category_id || null, needsUnbundle: false, unbundleInfo: undefined, needsBundle: false, bundleInfo: undefined }
                
                // Check unbundle or bundle
                if (isUtilityEnabled('auto_unbundle_order')) {
                    const { needsUnbundle, unbundleInfo } = checkUnbundle(value, initialUnit, item.quantity)
                    if (needsUnbundle) returnItem = { ...returnItem, needsUnbundle, unbundleInfo }
                }
                if (!returnItem.needsUnbundle && isUtilityEnabled('auto_bundle_order')) {
                    const { needsBundle, bundleInfo } = checkBundle(value, initialUnit, item.quantity)
                    if (needsBundle) returnItem = { ...returnItem, needsBundle, bundleInfo }
                }

                return returnItem
            }
            if (field === 'quantity') {
                const newValue = Number(value)
                let returnItem: OrderItem = { ...item, quantity: newValue, document_quantity: !item.isDocQtyVisible ? newValue : item.document_quantity, needsUnbundle: false, unbundleInfo: undefined, needsBundle: false, bundleInfo: undefined }
                
                // Check unbundle or bundle
                if (isUtilityEnabled('auto_unbundle_order')) {
                    const { needsUnbundle, unbundleInfo } = checkUnbundle(item.productId, item.unit, newValue)
                    if (needsUnbundle) returnItem = { ...returnItem, needsUnbundle, unbundleInfo }
                }
                if (!returnItem.needsUnbundle && isUtilityEnabled('auto_bundle_order')) {
                    const { needsBundle, bundleInfo } = checkBundle(item.productId, item.unit, newValue)
                    if (needsBundle) returnItem = { ...returnItem, needsBundle, bundleInfo }
                }

                return returnItem
            }
            if (field === 'unit') {
                const newVal = value as string
                const oldVal = item.unit
                const prod = products.find(p => p.id === item.productId)
                const baseUnitName = prod?.unit || ''
                
                const newQty = convertUnit(
                    item.productId,
                    oldVal,
                    newVal,
                    item.quantity || 0,
                    baseUnitName
                )

                let returnItem: OrderItem = { 
                    ...item, 
                    unit: newVal, 
                    quantity: Number(newQty.toFixed(3)),
                    document_quantity: !item.isDocQtyVisible ? Number(newQty.toFixed(3)) : item.document_quantity,
                    needsUnbundle: false,
                    unbundleInfo: undefined,
                    needsBundle: false,
                    bundleInfo: undefined
                }

                // Check unbundle or bundle
                if (isUtilityEnabled('auto_unbundle_order')) {
                    const { needsUnbundle, unbundleInfo } = checkUnbundle(item.productId, newVal, Number(newQty.toFixed(3)))
                    if (needsUnbundle) returnItem = { ...returnItem, needsUnbundle, unbundleInfo }
                }
                if (!returnItem.needsUnbundle && isUtilityEnabled('auto_bundle_order')) {
                    const { needsBundle, bundleInfo } = checkBundle(item.productId, newVal, Number(newQty.toFixed(3)))
                    if (needsBundle) returnItem = { ...returnItem, needsBundle, bundleInfo }
                }

                return returnItem
            }
            return { ...item, [field]: value }
        }))
    }, [products, convertUnit, currentSystem, checkUnbundle, checkBundle])

    const removeItem = useCallback((id: string) => setItems(prev => prev.filter(i => i.id !== id)), [])

    const handleSubmit = async () => {
        if (items.length === 0) return showToast('Vui lòng thêm ít nhất 1 sản phẩm', 'warning')
        if (items.find(i => !i.productId || !i.unit)) return showToast('Vui lòng chọn đầy đủ sản phẩm và đơn vị tính', 'warning')

        // Validating total quantity
        const totalItemsQty = items.reduce((acc, item) => acc + (item.quantity || 0), 0)
        if (totalItemsQty === 0) return showToast('Tổng số lượng phải lớn hơn 0', 'warning')

        setSubmitting(true)
        try {
            // Unbundle processing if enabled
            let processedItems = [...items]
            if (isUtilityEnabled('auto_unbundle_order')) {
                const { processed, unbundledCount } = unbundleService.processUnbundle(items, products, units, unitNameMap, unitIdMap, conversionMap, unitStockMap)
                if (unbundledCount > 0) {
                    processedItems = processed
                    showToast(`Đã tự động rã ${unbundledCount} dòng sản phẩm từ kho lẻ`, 'info')
                }
            }

            // Bundle processing if enabled
            if (isUtilityEnabled('auto_bundle_order')) {
                const { processed, bundledCount } = unbundleService.processBundle(processedItems, products, units, unitNameMap, unitIdMap, conversionMap, unitStockMap)
                if (bundledCount > 0) {
                    processedItems = processed
                    showToast(`Đã tự động gộp ${bundledCount} dòng sản phẩm thành kiện lớn`, 'info')
                }
            }

            let orderId = editOrderId
            const pickedProduction = productionId ? productions.find(p => p.id === productionId) : null
            const payload = {
                customer_name: customerName,
                customer_address: customerAddress,
                customer_phone: customerPhone,
                warehouse_name: warehouseName,
                description,
                order_type_id: orderTypeId || null,
                member_name: memberName.trim() || null,
                production_id: productionId || null,
                production_code: pickedProduction?.code || null,
                images,
                updated_at: new Date().toISOString(),
                metadata: (() => {
                    const pickedPlan = simplePlanId ? simplePlans.find(p => p.id === simplePlanId) : null
                    return {
                        vehicleNumber,
                        driverName,
                        containerNumber,
                        sealNumber,
                        targetUnit,
                        ...(simplePlanId
                            ? {
                                  simplePlanId,
                                  simplePlanCode: pickedPlan?.code || initialData?.simplePlanCode || null,
                                  simplePlanName: pickedPlan?.name || initialData?.simplePlanName || null,
                                  simplePlanLotCode: pickedPlan?.production_lot_code || initialData?.simplePlanLotCode || null,
                              }
                            : {
                                  simplePlanId: null,
                                  simplePlanCode: null,
                                  simplePlanName: null,
                                  simplePlanLotCode: null,
                              }),
                    }
                })(),
                company_id: profile?.company_id || null,
                created_at: createdAt
            }

            // Execute automatic unbundling for marked items FIRST (before modifying database)
            if (isUtilityEnabled('auto_unbundle_order')) {
                const convType = orderTypes.find(t => t.name?.toLowerCase().includes('chuyển đổi') || t.scope === 'internal')
                for (const item of processedItems as any[]) {
                    if (item.needsUnbundle && item.unbundleMeta) {
                        const meta = item.unbundleMeta
                        const normReqUnit = (item.unit || '').toLowerCase().trim()
                        let currentLiquid = unitStockMap.get(`${item.productId}_${normReqUnit}`)
                        if (currentLiquid === undefined) {
                            const strippedReq = normReqUnit.replace(/\s*\([^)]*\)/g, '').trim()
                            for (const [key, qty] of unitStockMap.entries()) {
                                if (key.startsWith(`${item.productId}_`)) {
                                    const uPart = key.split(`${item.productId}_`)[1]
                                    if (uPart.replace(/\s*\([^)]*\)/g, '').trim() === strippedReq) {
                                        currentLiquid = qty
                                        break
                                    }
                                }
                            }
                        }
                        
                        const prod = products.find(p => p.id === item.productId)
                        await unbundleService.executeAutoUnbundle({
                            supabase,
                            productId: item.productId,
                            productName: item.productName,
                            baseUnit: meta.sourceUnit,
                            reqUnit: item.unit,
                            reqQty: item.quantity,
                            currentLiquid: currentLiquid || 0,
                            costPrice: item.price,
                            rate: meta.rate,
                            warehouseName,
                            systemCode,
                            mainOrderCode: code,
                            convTypeId: convType?.id,
                            conversionMap,
                            unitNameMap,
                            unitIdMap,
                            generateOrderCode: (type: 'PNK' | 'PXK') => generateOrderCode(type, systemCode),
                            categoryId: item.categoryId || null,
                            productBaseUnit: prod?.unit || null
                        })
                    }
                }
            }

            // Execute automatic bundling for marked items FIRST (only if user confirmed)
            if (isUtilityEnabled('auto_bundle_order')) {
                // If there are bundle candidates that user hasn't ticked yet, prompt for explicit consent
                const unconfirmed = (processedItems as any[]).filter(i => i.needsBundle && !i.isBundleConfirmed)
                if (unconfirmed.length > 0) {
                    const confirmList = unconfirmed.map(i => `• ${i.productName}: ${i.bundleInfo}`).join('\n')
                    const userApproved = await showConfirm(
                        `Phát hiện các mặt hàng sau thiếu đơn vị lớn nhưng có đủ hàng lẻ:\n\n${confirmList}\n\nBạn có ĐỒNG Ý tự động tạo phiếu gộp lẻ để xuất kho không?\n(Chọn "Hủy" nếu bạn muốn xuất bình thường mà không gộp lẻ)`
                    )
                    if (userApproved) {
                        unconfirmed.forEach(i => i.isBundleConfirmed = true)
                    }
                }

                const convType = orderTypes.find(t => t.name?.toLowerCase().includes('chuyển đổi') || t.scope === 'internal')
                for (const item of processedItems as any[]) {
                    // ONLY execute bundle if explicitly confirmed by user
                    if (item.needsBundle && item.bundleMeta && item.isBundleConfirmed) {
                        const meta = item.bundleMeta
                        const prod = products.find(p => p.id === item.productId)
                        await unbundleService.executeAutoBundle({
                            supabase,
                            productId: item.productId,
                            productName: item.productName,
                            sourceUnit: meta.sourceUnit,
                            targetUnit: item.unit,
                            sourceQty: meta.sourceQty,
                            targetQty: meta.targetQty,
                            costPrice: item.price,
                            rate: meta.rate,
                            warehouseName,
                            systemCode,
                            mainOrderCode: code,
                            convTypeId: convType?.id,
                            conversionMap,
                            unitNameMap,
                            unitIdMap,
                            generateOrderCode: (type: 'PNK' | 'PXK') => generateOrderCode(type, systemCode),
                            categoryId: item.categoryId || null,
                            productBaseUnit: prod?.unit || null
                        })
                    }
                }
            }

            if (editOrderId) {
                const { error: updateError } = await (supabase.from('outbound_orders') as any).update({
                    ...payload,
                    ...(code ? { code } : {}),
                }).eq('id', editOrderId)
                if (updateError) throw updateError
                await supabase.from('outbound_order_items').delete().eq('order_id', editOrderId)
            } else {
                const { data: order, error: orderError } = await (supabase.from('outbound_orders') as any).insert({
                    ...payload,
                    code,
                    status: 'Pending',
                    type: 'Sale',
                    system_code: systemCode,
                    system_type: systemCode,
                }).select().single()
                if (orderError) throw orderError
                orderId = order.id
            }

            if (!orderId) throw new Error('No Order ID')

            const orderItems = processedItems.map(item => {
                let note = item.note || ''
                const tags: string[] = []
                if (item.batch_code) tags.push(`Lô: ${item.batch_code}`)
                if (item.customer_name) tags.push(`OEM: ${item.customer_name}`)
                if (tags.length > 0) {
                    const tagStr = `[${tags.join(' • ')}]`
                    if (!note.includes(tagStr)) {
                        note = note ? `${note} ${tagStr}` : tagStr
                    }
                }
                return {
                    order_id: orderId,
                    product_id: item.productId,
                    product_name: item.productName,
                    unit: item.unit,
                    quantity: item.quantity,
                    document_quantity: item.document_quantity || item.quantity,
                    price: item.price,
                    note: note || null,
                    category_id: item.categoryId || null,
                    tag: item.tag?.trim() ? item.tag.trim().toUpperCase() : null
                }
            })

            const { error: itemsError } = await (supabase.from('outbound_order_items') as any).insert(orderItems)
            if (itemsError) throw itemsError

            onSuccess(orderId)
            onClose()
        } catch (e: any) {
            showToast(formatPeriodLockError(e?.message) || e.message, 'error')
        } finally {
            setSubmitting(false)
        }
    }

    const localConvertUnit = useCallback((
        productId: string | null,
        fromUnit: string | null,
        toUnit: string | null,
        qty: number,
        baseUnit: string | null
    ): number => {
        if (!productId || !fromUnit || !toUnit || !qty) return qty
        const normFrom = normalizeUnit(fromUnit)
        const normTo = normalizeUnit(toUnit)
        const normBase = normalizeUnit(baseUnit)
        if (normFrom === normTo) return qty

        const prod = products.find(p => p.id === productId)
        const effBase = baseUnit || prod?.unit || null
        const normEffBase = normalizeUnit(effBase)

        // 1. Convert fromUnit to baseUnit
        let baseQty = qty
        if (normFrom !== normEffBase && !(isKg(normFrom) && isKg(normEffBase))) {
            const pu = prod?.product_units?.find((u: any) => {
                const uName = units.find(unitItem => unitItem.id === u.unit_id)?.name
                return normalizeUnit(uName) === normFrom || canonicalizeUnit(uName) === canonicalizeUnit(fromUnit)
            })
            if (pu && pu.conversion_rate) {
                baseQty = qty * pu.conversion_rate
            } else {
                baseQty = toBaseAmount(productId, fromUnit, qty, effBase)
            }
        }

        // 2. If target is baseUnit, done
        if (normTo === normEffBase || (isKg(normTo) && isKg(normEffBase))) {
            return baseQty
        }

        // 3. Convert baseUnit to toUnit
        const puTarget = prod?.product_units?.find((u: any) => {
            const uName = units.find(unitItem => unitItem.id === u.unit_id)?.name
            return normalizeUnit(uName) === normTo || canonicalizeUnit(uName) === canonicalizeUnit(toUnit)
        })
        if (puTarget && puTarget.conversion_rate) {
            return baseQty / puTarget.conversion_rate
        }

        return convertUnit(productId, fromUnit, toUnit, qty, effBase)
    }, [products, units, toBaseAmount, convertUnit])

    return {
        code, setCode,
        customerName, setCustomerName,
        customerAddress, setCustomerAddress,
        customerPhone, setCustomerPhone,
        warehouseName, setWarehouseName,
        description, setDescription,
        items, setItems, addItem, updateItem, removeItem,
        vehicleNumber, setVehicleNumber,
        driverName, setDriverName,
        containerNumber, setContainerNumber,
        sealNumber, setSealNumber,
        orderTypeId, setOrderTypeId,
        images, setImages,
        targetUnit, setTargetUnit,
        simplePlanId, setSimplePlanId, simplePlans,
        memberName, setMemberName, memberOptions,
        productionId, setProductionId, productions,
        createdAt, setCreatedAt,
        products, customers, branches, units, orderTypes, categories, masterTags,
        loadingData, submitting, handleSubmit,
        handleCustomerSelect,
        confirmDialog, setConfirmDialog,
        hasModule,
        convertUnit: localConvertUnit,
        checkUnbundle
    }
}
