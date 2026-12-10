import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { useToast } from '@/components/ui/ToastProvider'
import { useSystem } from '@/contexts/SystemContext'
import { useUser } from '@/contexts/UserContext'
import { useUnitConversion } from '@/hooks/useUnitConversion'
import { Product, Supplier, Unit, OrderItem, MasterTagOption } from '../types'
import { generateOrderCode, getOrderTypePrefix } from '@/lib/orderCodeUtils'
import { calculateNewInQtyByProduct } from '@/lib/lotSummaryUtils'
import { format } from 'date-fns'
import { formatPeriodLockError } from '@/lib/accountingPeriodUtils'


export function useInboundOrder({ isOpen, editOrderId, duplicateOrderId, initialData, systemCode, onSuccess, onClose }: any) {
    const { showToast } = useToast()
    const { hasModule } = useSystem()
    const { profile } = useUser()
    const { convertUnit } = useUnitConversion()

    // Form State
    const [code, setCode] = useState('')
    const [supplierId, setSupplierId] = useState('')
    const [supplierAddress, setSupplierAddress] = useState('')
    const [supplierPhone, setSupplierPhone] = useState('')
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
    const [createdAt, setCreatedAt] = useState<string>(new Date().toISOString())

    // Data State
    const [products, setProducts] = useState<Product[]>([])
    const [suppliers, setSuppliers] = useState<Supplier[]>([])
    const [branches, setBranches] = useState<any[]>([])
    const [units, setUnits] = useState<Unit[]>([])
    const [orderTypes, setOrderTypes] = useState<any[]>([])
    const [categories, setCategories] = useState<any[]>([])
    const [masterTags, setMasterTags] = useState<MasterTagOption[]>([])
    const [simplePlanId, setSimplePlanId] = useState<string>('')
    const [simplePlans, setSimplePlans] = useState<Array<{ id: string; code: string; name: string; production_lot_code?: string | null; status?: string }>>([])
    const [memberName, setMemberName] = useState<string>('')
    const [memberOptions, setMemberOptions] = useState<Array<{ value: string; label: string; type?: string; id?: string }>>([])
    const [productionId, setProductionId] = useState<string>('')
    const [productions, setProductions] = useState<Array<{ id: string; code: string; name: string; status?: string; leader_name?: string | null }>>([])
    const [loadingData, setLoadingData] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [syncingWithLot, setSyncingWithLot] = useState(false)
    const originalEditMetaRef = useRef<{ code: string; orderTypeId: string; monthKey: string } | null>(null)


    useEffect(() => {
        if (isOpen) {
            fetchData()
        } else {
            resetForm()
        }
    }, [isOpen, editOrderId, duplicateOrderId, systemCode])

    const useCodeByType = hasModule('inbound_code_by_type')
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
        generateOrderCode('PNK', systemCode, {
            orderTypePrefix: prefix || undefined,
            date: createdAt,
        }).then(nextCode => {
            if (!cancelled) setCode(nextCode)
        })
        return () => { cancelled = true }
    }, [isOpen, editOrderId, useCodeByType, loadingData, orderTypeId, orderTypes, createdAtMonthKey, systemCode])

    function resetForm() {
        originalEditMetaRef.current = null
        setItems([])
        setDescription('')
        setSupplierId('')
        setSupplierAddress('')
        setSupplierPhone('')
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
            const [prodRes, suppRes, branchRes, unitRes, typeRes, catRes, plansRes, tagsRes, membersRes, teamsRes, productionsRes] = await Promise.all([
                supabase.from('products').select('*, product_units(unit_id, conversion_rate)').eq('system_type', systemCode).order('name'),
                supabase.from('suppliers').select('*').eq('system_code', systemCode).order('name'),
                supabase.from('branches').select('*').order('is_default', { ascending: false }).order('name'),
                supabase.from('units').select('*').eq('is_active', true).or(`system_code.eq.${systemCode},system_code.is.null`),
                (supabase.from('order_types') as any).select('*').or(`scope.eq.inbound,scope.eq.both`).or(`system_code.eq.${systemCode},system_code.is.null`).eq('is_active', true).order('created_at', { ascending: true }),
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
                hasModule('inbound_member')
                    ? (supabase.from('construction_members') as any)
                        .select('id, full_name')
                        .eq('system_code', systemCode)
                        .eq('is_active', true)
                        .order('full_name', { ascending: true })
                    : Promise.resolve({ data: [] }),
                hasModule('inbound_member')
                    ? (supabase.from('construction_teams') as any)
                        .select('id, name')
                        .eq('system_code', systemCode)
                        .order('name', { ascending: true })
                    : Promise.resolve({ data: [] }),
                hasModule('inbound_production') && profile?.company_id
                    ? (supabase.from('productions') as any)
                        .select('id, code, name, status, leader_name')
                        .eq('company_id', profile.company_id)
                        .order('created_at', { ascending: false })
                        .limit(200)
                    : Promise.resolve({ data: [] })
            ])

            if (prodRes.data) setProducts(prodRes.data)
            if (suppRes.data) setSuppliers(suppRes.data)
            if (unitRes.data) setUnits(unitRes.data)
            if (typeRes.data) setOrderTypes(typeRes.data)
            if (catRes && catRes.data) setCategories(catRes.data)
            if (plansRes && Array.isArray(plansRes.data)) setSimplePlans(plansRes.data)
            if (tagsRes && Array.isArray(tagsRes.data)) setMasterTags(tagsRes.data)
            if (hasModule('inbound_member')) {
                const opts: Array<{ value: string; label: string; type?: string; id?: string }> = []
                ;(membersRes?.data || []).forEach((m: any) => opts.push({ value: m.full_name, label: `[Thành viên] ${m.full_name}`, type: 'member', id: m.id }))
                ;(teamsRes?.data || []).forEach((t: any) => opts.push({ value: t.name, label: `[Đội] ${t.name}`, type: 'team', id: t.id }))
                setMemberOptions(opts)
            }
            if (productionsRes && Array.isArray(productionsRes.data)) setProductions(productionsRes.data)
            const branchesData = branchRes.data as any[] || []
            setBranches(branchesData)

            if (!editOrderId && !warehouseName && branchesData.length > 0) {
                setWarehouseName(branchesData.find(b => b.is_default)?.name || branchesData[0].name)
            }

            if (editOrderId) {
                const { data: orderData, error: orderError } = await (supabase.from('inbound_orders') as any).select('*').eq('id', editOrderId).single()
                if (orderError) throw orderError
                const order = orderData as any
                if (order) {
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
                    setSupplierId(order.supplier_id || '')
                    setSupplierAddress(order.supplier_address || '')
                    setSupplierPhone(order.supplier_phone || '')
                    const storedWarehouseName = order.warehouse_name || ''
                    const isWarehouseValid = branchesData.some((b: any) => b.name === storedWarehouseName)
                    if (isWarehouseValid) {
                        setWarehouseName(storedWarehouseName)
                    } else if (branchesData.length > 0) {
                        setWarehouseName(branchesData.find((b: any) => b.is_default)?.name || branchesData[0].name)
                    } else {
                        setWarehouseName(storedWarehouseName)
                    }
                    setOrderTypeId(order.order_type_id || '')
                    setDescription(order.description || '')
                    setMemberName(order.member_name || '')
                    setProductionId(order.production_id || '')
                    if (Array.isArray(order.images)) setImages(order.images); else if (order.image_url) setImages([order.image_url])
                    const meta = order.metadata || {}
                    setVehicleNumber(meta.vehicleNumber || '')
                    setDriverName(meta.driverName || '')
                    setContainerNumber(meta.containerNumber || '')
                    setSealNumber(meta.sealNumber || '')
                    if (meta.targetUnit) setTargetUnit(meta.targetUnit)
                    if (meta.simplePlanId) setSimplePlanId(meta.simplePlanId)
                    if (order.created_at) setCreatedAt(order.created_at)

                    const { data: itemsData } = await supabase.from('inbound_order_items').select('*').eq('order_id', editOrderId)
                    if (itemsData) setItems(itemsData.map((i: any) => {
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
                        return {
                            id: crypto.randomUUID(),
                            productId: i.product_id || '',
                            productName: i.product_name || '',
                            unit: i.unit || '',
                            quantity: i.quantity,
                            document_quantity: i.document_quantity || i.quantity,
                            price: i.price || 0,
                            note: rawNote,
                            batch_code: batch_code || undefined,
                            customer_name: customer_name || undefined,
                            categoryId: i.category_id || null,
                            tag: i.tag || null
                        }
                    }))
                }
            } else if (duplicateOrderId) {
                // Nhân bản phiếu: fetch dữ liệu gốc nhưng tạo mã mới
                const { data: srcOrder, error: srcError } = await (supabase.from('inbound_orders') as any).select('*').eq('id', duplicateOrderId).single()
                if (srcError) throw srcError
                if (srcOrder) {
                    setSupplierId(srcOrder.supplier_id || '')
                    setSupplierAddress(srcOrder.supplier_address || '')
                    setSupplierPhone(srcOrder.supplier_phone || '')
                    const storedWarehouseName = srcOrder.warehouse_name || ''
                    const isWarehouseValid = branchesData.some((b: any) => b.name === storedWarehouseName)
                    if (isWarehouseValid) {
                        setWarehouseName(storedWarehouseName)
                    } else if (branchesData.length > 0) {
                        setWarehouseName(branchesData.find((b: any) => b.is_default)?.name || branchesData[0].name)
                    }
                    setOrderTypeId(srcOrder.order_type_id || '')
                    setDescription(srcOrder.description || '')
                    setMemberName(srcOrder.member_name || '')
                    setProductionId(srcOrder.production_id || '')
                    if (Array.isArray(srcOrder.images)) setImages(srcOrder.images)
                    const meta = srcOrder.metadata || {}
                    setVehicleNumber(meta.vehicleNumber || '')
                    setDriverName(meta.driverName || '')
                    setContainerNumber(meta.containerNumber || '')
                    setSealNumber(meta.sealNumber || '')
                    if (meta.targetUnit) setTargetUnit(meta.targetUnit)
                    if (meta.simplePlanId) setSimplePlanId(meta.simplePlanId)
                    // Giữ ngày tạo hiện tại cho phiếu mới
                    setCreatedAt(new Date().toISOString())

                    const { data: itemsData } = await supabase.from('inbound_order_items').select('*').eq('order_id', duplicateOrderId)
                    if (itemsData) setItems(itemsData.map((i: any) => {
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
                        return {
                            id: crypto.randomUUID(),
                            productId: i.product_id || '',
                            productName: i.product_name || '',
                            unit: i.unit || '',
                            quantity: i.quantity,
                            document_quantity: i.document_quantity || i.quantity,
                            price: i.price || 0,
                            note: rawNote,
                            batch_code: batch_code || undefined,
                            customer_name: customer_name || undefined,
                            categoryId: i.category_id || null,
                            tag: i.tag || null
                        }
                    }))
                }
                // Sinh mã phiếu mới (khi không bật mã theo loại phiếu; nếu bật thì useEffect riêng sẽ tự sinh theo prefix loại phiếu)
                if (!useCodeByType) {
                    generateOrderCode('PNK', systemCode).then(setCode)
                }
            } else if (initialData) {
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

                // Fix Supplier: Use fetched data instead of waiting for state update
                if (initialData.supplierId) {
                    setSupplierId(initialData.supplierId)
                    const s = (suppRes.data as any[] || []).find((x: any) => x.id === initialData.supplierId)
                    if (s) {
                        setSupplierAddress(s.address || '')
                        setSupplierPhone(s.phone || '')
                    }
                }

                if (initialData.warehouseName) setWarehouseName(initialData.warehouseName)
                if (initialData.targetUnit) setTargetUnit(initialData.targetUnit)
                if (initialData.simplePlanId) setSimplePlanId(initialData.simplePlanId)
                if (initialData.orderTypeId) {
                    setOrderTypeId(initialData.orderTypeId)
                } else if (initialData.orderTypeName) {
                    const matchedType = typeRes.data?.find((t: any) => t.name?.toLowerCase().includes(initialData.orderTypeName.toLowerCase()))
                    if (matchedType) setOrderTypeId(matchedType.id)
                }

                if (initialData.description) setDescription(initialData.description)

                if (!useCodeByType) {
                    generateOrderCode('PNK', systemCode).then(setCode)
                }
            } else {
                if (!editOrderId) {
                    if (!useCodeByType) {
                        generateOrderCode('PNK', systemCode).then(setCode)
                    }
                    const defaultType = typeRes.data?.find((t: any) => t.name?.toLowerCase().includes('nhập mới')) || typeRes.data?.[0]
                    if (defaultType) setOrderTypeId(defaultType.id)
                }
            }
        } catch (error) {
            console.error(error)
            showToast('Lỗi tải dữ liệu', 'error')
        }
        setLoadingData(false)
    }

    const handleSupplierChange = (val: string | null) => {
        setSupplierId(val || '')
        if (val) {
            const supplier = suppliers.find(s => s.id === val)
            if (supplier) {
                setSupplierAddress(supplier.address || '')
                setSupplierPhone(supplier.phone || '')
            }
        } else {
            setSupplierAddress(''); setSupplierPhone('')
        }
    }

    const addItem = useCallback(() => {
        setItems(prev => [...prev, {
            id: crypto.randomUUID(), productId: '', productName: '', unit: '', quantity: 1, document_quantity: 1, price: 0, note: '', categoryId: null, tag: null
        }])
    }, [])

    const updateItem = useCallback((id: string, field: keyof OrderItem, value: any) => {
        setItems(prev => prev.map(item => {
            if (item.id !== id) return item
            if (field === 'productId') {
                const prod = products.find(p => p.id === value)
                let initialUnit = ''
                if (prod && (!prod.product_units || prod.product_units.length === 0) && prod.unit) initialUnit = prod.unit
                return { ...item, productId: value, productName: prod?.name || '', unit: initialUnit, price: (prod as any)?.cost_price || 0, categoryId: prod?.category_id || null }
            }
            if (field === 'quantity') {
                const newValue = Number(value)
                return { ...item, quantity: newValue, document_quantity: !item.isDocQtyVisible ? newValue : item.document_quantity }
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

                return { 
                    ...item, 
                    unit: newVal, 
                    quantity: Number(newQty.toFixed(3)),
                    document_quantity: !item.isDocQtyVisible ? Number(newQty.toFixed(3)) : item.document_quantity
                }
            }
            return { ...item, [field]: value }
        }))
    }, [products, convertUnit])

    const removeItem = useCallback((id: string) => setItems(prev => prev.filter(i => i.id !== id)), [])

    const handleSubmit = async () => {
        if (items.length === 0) return showToast('Vui lòng thêm ít nhất 1 sản phẩm', 'warning')
        if (items.find(i => !i.productId || !i.unit)) return showToast('Vui lòng chọn đầy đủ sản phẩm và đơn vị tính', 'warning')

        setSubmitting(true)
        try {
            let orderId = editOrderId
            const pickedProduction = productionId ? productions.find(p => p.id === productionId) : null
            const payload = {
                supplier_id: supplierId || null,
                supplier_address: supplierAddress,
                supplier_phone: supplierPhone,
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

            if (editOrderId) {
                const { error: updateError } = await (supabase.from('inbound_orders') as any).update({
                    ...payload,
                    ...(code ? { code } : {}),
                }).eq('id', editOrderId)
                if (updateError) throw updateError
                await supabase.from('inbound_order_items').delete().eq('order_id', editOrderId)
            } else {
                const { data: order, error: orderError } = await (supabase.from('inbound_orders') as any).insert({
                    ...payload,
                    code,
                    status: 'Pending',
                    type: 'Purchase',
                    system_code: systemCode,
                    system_type: systemCode,
                }).select().single()
                if (orderError) throw orderError
                orderId = order.id
            }

            if (!orderId) throw new Error('No Order ID')
            const orderItems = items.map(item => {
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

            const { error: itemsError } = await (supabase.from('inbound_order_items') as any).insert(orderItems)
            if (itemsError) throw itemsError

            // Cleanup LOT metadata if this was a buffer sync
            if (initialData?.batchData) {
                for (const p of initialData.batchData) {
                    const { data: lot } = await supabase.from('lots').select('metadata').eq('id', p.batchDataId || p.lot_id).single() as any
                    if (lot) {
                        const metadata = { ...lot.metadata as any }
                        metadata.system_history.inbound = metadata.system_history.inbound.map((inb: any) => {
                            if (inb.id === p.inbound_id) {
                                return { ...inb, draft: false, order_id: orderId, order_code: code }
                            }
                            return inb
                        })
                        await (supabase.from('lots') as any).update({ metadata }).eq('id', p.lot_id)
                    }
                }
            }
            onSuccess(orderId)
            onClose()
        } catch (e: any) {
            showToast(formatPeriodLockError(e?.message) || e.message, 'error')
        } finally {
            setSubmitting(false)
        }
    }

    const handleSyncWithLot = async () => {
        if (!createdAt) {
            showToast('Không tìm thấy ngày của phiếu nhập', 'error')
            return
        }

        setSyncingWithLot(true)
        try {
            const start = new Date(createdAt)
            start.setHours(0, 0, 0, 0)
            const end = new Date(createdAt)
            end.setHours(23, 59, 59, 999)

            const startStr = format(start, "yyyy-MM-dd")
            const endStr = format(end, "yyyy-MM-dd")

            // 1. Fetch lots for this day and systemCode
            const { data: lots, error } = await supabase
                .from('lots')
                .select(`
                    id,
                    code,
                    status,
                    created_at,
                    inbound_date,
                    metadata,
                    product_id,
                    quantity,
                    products(name),
                    lot_items(id, quantity, product_id, unit, products(name, unit))
                `)
                .eq('system_code', systemCode)
                .neq('status', 'hidden')
                .or(`inbound_date.gte.${startStr},created_at.gte.${format(start, "yyyy-MM-dd'T'00:00:00")}`)

            if (error) throw error

            const filteredLots = ((lots as any[]) || []).filter((lot: any) => {
                const effectiveDateStr = lot.inbound_date || lot.created_at
                const effectiveDate = new Date(effectiveDateStr)
                return effectiveDate >= start && effectiveDate <= end
            })

            if (filteredLots.length === 0) {
                showToast(`Không tìm thấy Lot sản xuất nào trong ngày ${format(start, 'dd/MM/yyyy')}`, 'warning')
                return
            }

            // 2. Compute newInQty by product using shared utility
            const newInSummary = calculateNewInQtyByProduct(filteredLots)

            if (newInSummary.size === 0) {
                showToast('Không có sản phẩm nhập mới nào trong các Lot của ngày hôm đó', 'warning')
                return
            }

            // 3. Update current form items
            let updatedCount = 0
            const newItemsList = [...items]

            newInSummary.forEach((summary, pid) => {
                if (summary.newInQty <= 0) return

                const existingItemIndex = newItemsList.findIndex(item => item.productId === pid)
                if (existingItemIndex > -1) {
                    const item = newItemsList[existingItemIndex]
                    if (item.quantity !== summary.newInQty) {
                        newItemsList[existingItemIndex] = {
                            ...item,
                            quantity: summary.newInQty,
                            document_quantity: summary.newInQty
                        }
                        updatedCount++
                    }
                } else {
                    // Add new item to order items list
                    const prod = products.find(p => p.id === pid)
                    newItemsList.push({
                        id: crypto.randomUUID(),
                        productId: pid,
                        productName: summary.product_name,
                        unit: prod?.unit || summary.unit || '-',
                        quantity: summary.newInQty,
                        document_quantity: summary.newInQty,
                        price: (prod as any)?.cost_price || 0,
                        note: `Tự động đồng bộ từ Lot (${summary.lotCodes.join(', ')})`,
                        categoryId: prod?.category_id || null
                    })
                    updatedCount++
                }
            })

            if (updatedCount > 0) {
                setItems(newItemsList)
                showToast(`Đã đồng bộ thành công ${updatedCount} mặt hàng từ Lot thực tế! Hãy nhấn 'Cập Nhật Phiếu' để lưu lại.`, 'success')
            } else {
                showToast('Số lượng trên phiếu nhập hiện tại đã khớp hoàn toàn với Lot sản xuất thực tế!', 'info')
            }
        } catch (e: any) {
            console.error(e)
            showToast('Lỗi khi đồng bộ dữ liệu Lot: ' + e.message, 'error')
        } finally {
            setSyncingWithLot(false)
        }
    }

    return {
        code, setCode,
        supplierId, handleSupplierChange,
        supplierAddress, setSupplierAddress,
        supplierPhone, setSupplierPhone,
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
        products, suppliers, branches, units, orderTypes, categories, masterTags,
        loadingData, submitting, handleSubmit,
        hasModule,
        convertUnit,
        syncingWithLot,
        handleSyncWithLot
    }
}
