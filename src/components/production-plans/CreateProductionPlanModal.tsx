'use client'

import React, { useState, useEffect, useMemo, useCallback } from 'react'
import {
    X,
    Plus,
    Trash2,
    Save,
    Loader2,
    ArrowDownToLine,
    Target,
    Layers,
    ChevronDown,
    ChevronUp,
    Sparkles,
    Link2
} from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { useToast } from '@/components/ui/ToastProvider'
import {
    OutputType,
    PlanMode,
    PlanPriority,
    ProductLite,
    ProductionPlan
} from './types'
import {
    convertQuantityViaKg,
    generateProductionPlanCode,
    getProductUnitOptions,
    resolveUnitWeightKg
} from '@/lib/productionPlanService'
import { isKg } from '@/lib/unitConversion'
import { PlanProductAutocomplete } from './PlanProductAutocomplete'

export interface CreateProductionPlanModalProps {
    isOpen: boolean
    onClose: () => void
    onSuccess: (planId: string) => void
    systemCode: string
    allowSelectSystem?: boolean
    availableSystems?: Array<{ code: string; name: string }>
    editPlan?: ProductionPlan | null
    defaultRequestedBy?: string
}

interface InputRowDraft {
    key: string
    existingId?: string
    product_id: string
    product: ProductLite | null
    unit: string
    weight_per_unit_kg: number
    required_quantity: number
    is_open_quantity: boolean
    allocated_quantity: number
    issued_quantity: number
    returned_quantity: number
    unit_cost: number
}

interface OutputRowDraft {
    key: string
    existingId?: string
    product_id: string | null
    product: ProductLite | null
    item_name: string
    output_type: OutputType
    unit: string
    weight_per_unit_kg: number
    target_quantity: number
    produced_quantity: number
    target_lot_code: string
}

const COMMON_UNITS = ['Kg', 'Tấn', 'Thùng', 'Thùng (10kg)', 'Khay', 'Bao', 'Kiện']

function toDatetimeLocal(iso?: string | null): string {
    if (!iso) return ''
    const d = new Date(iso)
    if (isNaN(d.getTime())) return ''
    const offset = d.getTimezoneOffset() * 60000
    return new Date(d.getTime() - offset).toISOString().slice(0, 16)
}

export function CreateProductionPlanModal({
    isOpen,
    onClose,
    onSuccess,
    systemCode,
    allowSelectSystem = false,
    availableSystems = [],
    editPlan = null,
    defaultRequestedBy = ''
}: CreateProductionPlanModalProps) {
    const { showToast } = useToast()

    const [activeSystemCode, setActiveSystemCode] = useState(systemCode)
    const [code, setCode] = useState('')
    const [name, setName] = useState('')
    const [planMode, setPlanMode] = useState<PlanMode>('INPUT_DRIVEN')
    const [priority, setPriority] = useState<PlanPriority>('NORMAL')
    const [productionId, setProductionId] = useState<string>('')
    const [workAreaName, setWorkAreaName] = useState('')
    const [requestedByName, setRequestedByName] = useState(defaultRequestedBy)
    const [allowedLossPercent, setAllowedLossPercent] = useState<number>(5)
    const [notes, setNotes] = useState('')

    // Mục nâng cao (thu gọn mặc định cho Thủ kho)
    const [showAdvanced, setShowAdvanced] = useState(false)
    const [bomId, setBomId] = useState<string>('')
    const [bomTargetQty, setBomTargetQty] = useState<number>(100)
    const [plannedStartAt, setPlannedStartAt] = useState('')
    const [plannedEndAt, setPlannedEndAt] = useState('')
    const [workerCount, setWorkerCount] = useState<number | ''>('')

    const [inputs, setInputs] = useState<InputRowDraft[]>([])
    const [outputs, setOutputs] = useState<OutputRowDraft[]>([])

    // Master data
    const [products, setProducts] = useState<ProductLite[]>([])
    const [units, setUnits] = useState<Array<{ id: string; name: string }>>([])
    const [productions, setProductions] = useState<Array<{ id: string; code: string; name: string; status: string }>>([])
    const [boms, setBoms] = useState<any[]>([])
    const [saving, setSaving] = useState(false)
    const [loadingMeta, setLoadingMeta] = useState(false)

    const unitsMap = useMemo(() => {
        const m = new Map<string, string>()
        units.forEach(u => m.set(u.id, u.name))
        return m
    }, [units])

    const unitSuggestions = useMemo(() => {
        const set = new Set<string>(COMMON_UNITS)
        units.forEach(u => {
            if (u.name) set.add(u.name)
        })
        return Array.from(set)
    }, [units])

    const fetchMasterData = useCallback(async (sysCode: string) => {
        if (!sysCode) return
        setLoadingMeta(true)
        try {
            const [prodRes, unitRes, moRes, bomRes] = await Promise.all([
                supabase
                    .from('products')
                    .select('id, name, sku, unit, internal_code, internal_name, aliases, weight_kg, cost_price, price, category_id, product_units(unit_id, conversion_rate)')
                    .or(`system_type.eq.${sysCode},system_code.eq.${sysCode}`)
                    .order('name', { ascending: true }),
                supabase
                    .from('units')
                    .select('id, name')
                    .eq('is_active', true)
                    .or(`system_code.eq.${sysCode},system_code.is.null`)
                    .order('name', { ascending: true }),
                (supabase.from('productions' as any) as any)
                    .select('id, code, name, status')
                    .neq('status', 'CANCELED')
                    .order('created_at', { ascending: false })
                    .limit(100),
                (supabase.from('boms' as any) as any)
                    .select('id, code, name, quantity, product_id, products!boms_product_id_fkey(id, name, sku, unit, weight_kg)')
                    .eq('is_active', true)
                    .order('created_at', { ascending: false })
                    .limit(100)
            ])

            setProducts((prodRes.data || []) as ProductLite[])
            setUnits((unitRes.data || []) as Array<{ id: string; name: string }>)
            setProductions((moRes.data || []) as any[])
            setBoms((bomRes.data || []) as any[])
        } catch (err) {
            console.error('Load master data error:', err)
        } finally {
            setLoadingMeta(false)
        }
    }, [])

    // Khởi tạo form khi mở modal
    useEffect(() => {
        if (!isOpen) return
        const targetSys = editPlan?.system_code || systemCode
        setActiveSystemCode(targetSys)
        fetchMasterData(targetSys)

        if (editPlan) {
            setCode(editPlan.code)
            setName(editPlan.name)
            setPlanMode(editPlan.plan_mode)
            setPriority(editPlan.priority)
            setProductionId(editPlan.production_id || '')
            setBomId(editPlan.bom_id || '')
            setWorkAreaName(editPlan.work_area_name || '')
            setRequestedByName(editPlan.requested_by_name || '')
            setAllowedLossPercent(Number(editPlan.allowed_loss_percent) || 5)
            setPlannedStartAt(toDatetimeLocal(editPlan.planned_start_at))
            setPlannedEndAt(toDatetimeLocal(editPlan.planned_end_at))
            setWorkerCount(editPlan.worker_count ?? '')
            setNotes(editPlan.notes || '')
            setShowAdvanced(Boolean(editPlan.bom_id || editPlan.worker_count || editPlan.planned_start_at))

            setInputs(
                (editPlan.production_plan_inputs || []).map(inp => ({
                    key: inp.id,
                    existingId: inp.id,
                    product_id: inp.product_id,
                    product: inp.products || null,
                    unit: inp.unit,
                    weight_per_unit_kg: Number(inp.weight_per_unit_kg) || 1,
                    required_quantity: Number(inp.required_quantity) || 0,
                    is_open_quantity: Boolean(inp.is_open_quantity),
                    allocated_quantity: Number(inp.allocated_quantity) || 0,
                    issued_quantity: Number(inp.issued_quantity) || 0,
                    returned_quantity: Number(inp.returned_quantity) || 0,
                    unit_cost: Number(inp.unit_cost) || 0
                }))
            )

            setOutputs(
                (editPlan.production_plan_outputs || []).map(out => ({
                    key: out.id,
                    existingId: out.id,
                    product_id: out.product_id || null,
                    product: out.products || null,
                    item_name: out.item_name,
                    output_type: out.output_type,
                    unit: out.unit,
                    weight_per_unit_kg: Number(out.weight_per_unit_kg) || 1,
                    target_quantity: Number(out.target_quantity) || 0,
                    produced_quantity: Number(out.produced_quantity) || 0,
                    target_lot_code: out.target_lot_code || ''
                }))
            )
        } else {
            setName('')
            setPlanMode('INPUT_DRIVEN')
            setPriority('NORMAL')
            setProductionId('')
            setBomId('')
            setWorkAreaName('')
            setRequestedByName(defaultRequestedBy)
            setAllowedLossPercent(5)
            setPlannedStartAt('')
            setPlannedEndAt('')
            setWorkerCount('')
            setNotes('')
            setShowAdvanced(false)
            setInputs([
                {
                    key: crypto.randomUUID(),
                    product_id: '',
                    product: null,
                    unit: 'Kg',
                    weight_per_unit_kg: 1,
                    required_quantity: 0,
                    is_open_quantity: false,
                    allocated_quantity: 0,
                    issued_quantity: 0,
                    returned_quantity: 0,
                    unit_cost: 0
                }
            ])
            setOutputs([])
            generateProductionPlanCode(targetSys).then(setCode).catch(() => setCode(`KHSX-${Date.now().toString().slice(-6)}`))
        }
    }, [isOpen, editPlan, systemCode, defaultRequestedBy, fetchMasterData])

    const handleModeChange = (nextMode: PlanMode) => {
        setPlanMode(nextMode)
        if (!editPlan) {
            if (nextMode === 'OUTPUT_DRIVEN') {
                setInputs(prev => prev.map(r => ({ ...r, is_open_quantity: true })))
                if (outputs.length === 0) {
                    setOutputs([
                        {
                            key: crypto.randomUUID(),
                            product_id: null,
                            product: null,
                            item_name: '',
                            output_type: 'PRIMARY',
                            unit: 'Thùng',
                            weight_per_unit_kg: 10,
                            target_quantity: 0,
                            produced_quantity: 0,
                            target_lot_code: ''
                        }
                    ])
                }
            } else if (nextMode === 'INPUT_DRIVEN') {
                setInputs(prev => prev.map(r => ({ ...r, is_open_quantity: false })))
            }
        }
    }

    const handleApplyBom = async () => {
        if (!bomId) return
        const bom = boms.find(b => b.id === bomId)
        if (!bom) return
        try {
            const { data: bomLines } = await (supabase.from('bom_lines' as any) as any)
                .select('material_id, quantity, unit, scrap_percentage, products!bom_lines_material_id_fkey(id, name, sku, unit, weight_kg, cost_price, price, aliases)')
                .eq('bom_id', bomId)

            const ratio = bom.quantity > 0 ? bomTargetQty / Number(bom.quantity) : 1
            if (bom.products) {
                const outUnit = bom.products.unit || 'Kg'
                const w = resolveUnitWeightKg(outUnit, bom.products, unitsMap)
                setOutputs([
                    {
                        key: crypto.randomUUID(),
                        product_id: bom.products.id,
                        product: bom.products,
                        item_name: bom.products.name,
                        output_type: 'PRIMARY',
                        unit: outUnit,
                        weight_per_unit_kg: w,
                        target_quantity: bomTargetQty,
                        produced_quantity: 0,
                        target_lot_code: ''
                    }
                ])
            }
            if (bomLines && bomLines.length > 0) {
                setInputs(
                    bomLines.map((line: any) => {
                        const prod = line.products || products.find(p => p.id === line.material_id) || null
                        const u = line.unit || prod?.unit || 'Kg'
                        const reqQty = Math.round(Number(line.quantity || 0) * ratio * (1 + Number(line.scrap_percentage || 0) / 100) * 100) / 100
                        return {
                            key: crypto.randomUUID(),
                            product_id: line.material_id,
                            product: prod,
                            unit: u,
                            weight_per_unit_kg: resolveUnitWeightKg(u, prod, unitsMap),
                            required_quantity: reqQty,
                            is_open_quantity: planMode === 'OUTPUT_DRIVEN',
                            allocated_quantity: 0,
                            issued_quantity: 0,
                            returned_quantity: 0,
                            unit_cost: Number(prod?.cost_price || prod?.price || 0)
                        }
                    })
                )
            }
            showToast('Đã nạp nguyên liệu & thành phẩm từ BOM', 'success')
        } catch (err: any) {
            showToast('Lỗi nạp BOM: ' + err.message, 'error')
        }
    }

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!code.trim() || !name.trim()) {
            showToast('Vui lòng nhập Mã và Tên kế hoạch', 'error')
            return
        }
        const validInputs = inputs.filter(i => i.product_id)
        const validOutputs = outputs.filter(o => o.item_name.trim() || o.product_id)

        if (planMode === 'INPUT_DRIVEN' && validInputs.length === 0) {
            showToast('Vui lòng chọn ít nhất 1 nguyên liệu đầu vào cần lấy từ tồn kho', 'error')
            return
        }
        if (planMode === 'OUTPUT_DRIVEN' && validOutputs.length === 0) {
            showToast('Vui lòng khai báo ít nhất 1 thành phẩm mục tiêu đầu ra', 'error')
            return
        }

        setSaving(true)
        try {
            const payload = {
                system_code: activeSystemCode,
                code: code.trim().toUpperCase(),
                name: name.trim(),
                plan_mode: planMode,
                priority,
                production_id: productionId || null,
                bom_id: bomId || null,
                work_area_name: workAreaName.trim() || null,
                requested_by_name: requestedByName.trim() || null,
                planned_start_at: plannedStartAt ? new Date(plannedStartAt).toISOString() : null,
                planned_end_at: plannedEndAt ? new Date(plannedEndAt).toISOString() : null,
                worker_count: workerCount === '' ? null : Number(workerCount),
                allowed_loss_percent: Number(allowedLossPercent) || 0,
                notes: notes.trim() || null,
                updated_at: new Date().toISOString()
            }

            let savedPlanId = editPlan?.id || ''

            if (editPlan) {
                const { error } = await (supabase.from('production_plans' as any) as any)
                    .update(payload)
                    .eq('id', editPlan.id)
                if (error) throw error
            } else {
                const { data, error } = await (supabase.from('production_plans' as any) as any)
                    .insert({ ...payload, status: 'APPROVED' })
                    .select('id')
                    .single()
                if (error) throw error
                savedPlanId = data.id
            }

            // Đồng bộ bảng production_plan_inputs (giữ nguyên số liệu lũy kế của dòng cũ)
            if (editPlan) {
                const keepIds = validInputs.map(i => i.existingId).filter(Boolean) as string[]
                const oldIds = (editPlan.production_plan_inputs || []).map(i => i.id)
                const toDelete = oldIds.filter(id => !keepIds.includes(id))
                if (toDelete.length > 0) {
                    await (supabase.from('production_plan_inputs' as any) as any).delete().in('id', toDelete)
                }
            }

            for (let idx = 0; idx < validInputs.length; idx++) {
                const row = validInputs[idx]
                const inputPayload = {
                    system_code: activeSystemCode,
                    plan_id: savedPlanId,
                    product_id: row.product_id,
                    unit: row.unit || 'Kg',
                    weight_per_unit_kg: Number(row.weight_per_unit_kg) > 0 ? Number(row.weight_per_unit_kg) : 1,
                    required_quantity: row.is_open_quantity ? Number(row.required_quantity) || 0 : Number(row.required_quantity) || 0,
                    is_open_quantity: row.is_open_quantity,
                    unit_cost: Number(row.unit_cost) || 0,
                    sort_order: idx
                }
                if (row.existingId) {
                    await (supabase.from('production_plan_inputs' as any) as any)
                        .update(inputPayload)
                        .eq('id', row.existingId)
                } else {
                    await (supabase.from('production_plan_inputs' as any) as any).insert(inputPayload)
                }
            }

            // Đồng bộ bảng production_plan_outputs
            if (editPlan) {
                const keepIds = validOutputs.map(o => o.existingId).filter(Boolean) as string[]
                const oldIds = (editPlan.production_plan_outputs || []).map(o => o.id)
                const toDelete = oldIds.filter(id => !keepIds.includes(id))
                if (toDelete.length > 0) {
                    await (supabase.from('production_plan_outputs' as any) as any).delete().in('id', toDelete)
                }
            }

            for (let idx = 0; idx < validOutputs.length; idx++) {
                const row = validOutputs[idx]
                const outputPayload = {
                    system_code: activeSystemCode,
                    plan_id: savedPlanId,
                    product_id: row.product_id || null,
                    item_name: row.item_name.trim() || row.product?.name || 'Thành phẩm',
                    output_type: row.output_type,
                    unit: row.unit || 'Kg',
                    weight_per_unit_kg: Number(row.weight_per_unit_kg) > 0 ? Number(row.weight_per_unit_kg) : 1,
                    target_quantity: Number(row.target_quantity) || 0,
                    target_lot_code: row.target_lot_code.trim() || null,
                    sort_order: idx
                }
                if (row.existingId) {
                    await (supabase.from('production_plan_outputs' as any) as any)
                        .update(outputPayload)
                        .eq('id', row.existingId)
                } else {
                    await (supabase.from('production_plan_outputs' as any) as any).insert(outputPayload)
                }
            }

            showToast(editPlan ? 'Đã cập nhật kế hoạch' : 'Đã tạo kế hoạch mới thành công', 'success')
            onSuccess(savedPlanId)
        } catch (err: any) {
            showToast('Lỗi lưu kế hoạch: ' + err.message, 'error')
        } finally {
            setSaving(false)
        }
    }

    if (!isOpen) return null

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white dark:bg-zinc-900 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-stone-200 dark:border-zinc-800">
                {/* Compact Header */}
                <div className="px-5 py-3.5 border-b border-stone-200/80 dark:border-zinc-800 flex items-center justify-between shrink-0">
                    <div>
                        <h2 className="text-sm font-bold text-stone-900 dark:text-white">
                            {editPlan ? `Chỉnh sửa kế hoạch ${editPlan.code}` : 'Lập Kế Hoạch Theo Dõi Sản Xuất (Kho)'}
                        </h2>
                        <p className="text-[11px] text-stone-500">
                            Chọn theo Khối lượng đầu vào (A 5 tấn, C 6 tấn...) hoặc Mục tiêu đầu ra (đủ 500 thùng khay...)
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-stone-600 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Body */}
                <form id="plan-compact-form" onSubmit={handleSave} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-stone-50/40 dark:bg-zinc-950/30">
                    {/* 1. Chọn chế độ kế hoạch */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        {[
                            {
                                id: 'INPUT_DRIVEN' as PlanMode,
                                title: 'Rút đủ Đầu vào',
                                desc: 'VD: Lấy A 5 tấn, C 6 tấn → soạn sẵn, làm từ từ đến hết',
                                icon: ArrowDownToLine,
                                active: 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200'
                            },
                            {
                                id: 'OUTPUT_DRIVEN' as PlanMode,
                                title: 'Đạt đủ Đầu ra',
                                desc: 'VD: Đưa Ri A ra lựa đến khi đủ 500 thùng khay → chốt hao hụt',
                                icon: Target,
                                active: 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                            },
                            {
                                id: 'HYBRID' as PlanMode,
                                title: 'Kết hợp cả hai',
                                desc: 'Theo dõi đồng thời cả định mức đầu vào & mục tiêu đầu ra',
                                icon: Layers,
                                active: 'border-purple-500 bg-purple-50/70 dark:bg-purple-950/30 text-purple-800 dark:text-purple-200'
                            }
                        ].map(m => {
                            const Icon = m.icon
                            const selected = planMode === m.id
                            return (
                                <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => handleModeChange(m.id)}
                                    className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                                        selected
                                            ? m.active
                                            : 'border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-300'
                                    }`}
                                >
                                    <div className="flex items-center gap-1.5 text-xs font-bold">
                                        <Icon size={14} /> {m.title}
                                    </div>
                                    <p className="text-[10px] opacity-80 mt-0.5 leading-snug">{m.desc}</p>
                                </button>
                            )
                        })}
                    </div>

                    {/* 2. Thông tin chính */}
                    <div className="bg-white dark:bg-zinc-900 p-3.5 rounded-xl border border-stone-200 dark:border-zinc-800 grid grid-cols-1 md:grid-cols-12 gap-3">
                        {allowSelectSystem && availableSystems.length > 0 && (
                            <div className="md:col-span-4">
                                <label className="text-[11px] font-semibold text-stone-500 block mb-1">Kho nguồn lấy hàng</label>
                                <select
                                    value={activeSystemCode}
                                    onChange={e => {
                                        setActiveSystemCode(e.target.value)
                                        fetchMasterData(e.target.value)
                                    }}
                                    className="w-full h-8 px-2.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs font-semibold"
                                >
                                    {availableSystems.map(s => (
                                        <option key={s.code} value={s.code}>{s.name}</option>
                                    ))}
                                </select>
                            </div>
                        )}

                        <div className={allowSelectSystem ? 'md:col-span-3' : 'md:col-span-3'}>
                            <label className="text-[11px] font-semibold text-stone-500 block mb-1">Mã kế hoạch</label>
                            <input
                                type="text"
                                value={code}
                                onChange={e => setCode(e.target.value.toUpperCase())}
                                className="w-full h-8 px-2.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs font-mono font-bold"
                                required
                            />
                        </div>

                        <div className={allowSelectSystem ? 'md:col-span-5' : 'md:col-span-6'}>
                            <label className="text-[11px] font-semibold text-stone-500 block mb-1">Tên / Nội dung kế hoạch *</label>
                            <input
                                type="text"
                                value={name}
                                onChange={e => setName(e.target.value)}
                                placeholder="VD: Đóng 500 thùng khay Ri6 hoặc Tách múi lô A + C..."
                                className="w-full h-8 px-2.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs font-medium"
                                required
                            />
                        </div>

                        <div className="md:col-span-3">
                            <label className="text-[11px] font-semibold text-stone-500 block mb-1">Hao hụt cho phép (%)</label>
                            <input
                                type="number"
                                step="0.1"
                                value={allowedLossPercent}
                                onChange={e => setAllowedLossPercent(parseFloat(e.target.value) || 0)}
                                className="w-full h-8 px-2.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs font-semibold"
                            />
                        </div>

                        <div className="md:col-span-5">
                            <label className="text-[11px] font-semibold text-stone-500 mb-1 flex items-center gap-1">
                                <Link2 size={11} className="text-orange-500" /> Liên kết Lệnh SX (/production) — tự kéo TP nhập kho
                            </label>
                            <select
                                value={productionId}
                                onChange={e => setProductionId(e.target.value)}
                                className="w-full h-8 px-2.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs font-medium"
                            >
                                <option value="">-- Không liên kết (tự ghi nhận) --</option>
                                {productions.map(p => (
                                    <option key={p.id} value={p.id}>
                                        {p.code} — {p.name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="md:col-span-4">
                            <label className="text-[11px] font-semibold text-stone-500 block mb-1">Khu vực / Chuyền SX</label>
                            <input
                                type="text"
                                value={workAreaName}
                                onChange={e => setWorkAreaName(e.target.value)}
                                placeholder="VD: Phòng lựa 1, Chuyền đóng khay..."
                                className="w-full h-8 px-2.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs"
                            />
                        </div>

                        <div className="md:col-span-3">
                            <label className="text-[11px] font-semibold text-stone-500 block mb-1">Người yêu cầu</label>
                            <input
                                type="text"
                                value={requestedByName}
                                onChange={e => setRequestedByName(e.target.value)}
                                placeholder="Tên tổ trưởng / SX..."
                                className="w-full h-8 px-2.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs"
                            />
                        </div>
                    </div>

                    {/* 3. Danh sách Nguyên liệu đầu vào (Hàng tồn kho cần rút) */}
                    <div className="bg-white dark:bg-zinc-900 p-3.5 rounded-xl border border-stone-200 dark:border-zinc-800 space-y-2.5">
                        <div className="flex items-center justify-between">
                            <div>
                                <h3 className="text-xs font-bold text-blue-700 dark:text-blue-400">
                                    1. Hàng tồn kho cần lấy ra (Đầu vào)
                                </h3>
                                <p className="text-[10px] text-stone-400">
                                    Gõ tên viết tắt, mã SKU hoặc tên hàng • Tích &ldquo;Xuất mở&rdquo; nếu không chốt cứng số xuất ban đầu
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() =>
                                    setInputs(prev => [
                                        ...prev,
                                        {
                                            key: crypto.randomUUID(),
                                            product_id: '',
                                            product: null,
                                            unit: 'Kg',
                                            weight_per_unit_kg: 1,
                                            required_quantity: 0,
                                            is_open_quantity: planMode === 'OUTPUT_DRIVEN',
                                            allocated_quantity: 0,
                                            issued_quantity: 0,
                                            returned_quantity: 0,
                                            unit_cost: 0
                                        }
                                    ])
                                }
                                className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                                <Plus size={13} /> Thêm hàng đầu vào
                            </button>
                        </div>

                        <div className="space-y-2">
                            {inputs.map((row, idx) => {
                                const prodUnitOptions = getProductUnitOptions(row.product, units, true)
                                const boxUnit = prodUnitOptions.find(o => !isKg(o.value) && o.weightKg > 1)
                                const reqKg = (Number(row.required_quantity) || 0) * (Number(row.weight_per_unit_kg) || 1)
                                const estBoxes = boxUnit && reqKg > 0 ? convertQuantityViaKg(reqKg, 1, boxUnit.weightKg) : null

                                return (
                                    <div
                                        key={row.key}
                                        className="p-2 rounded-lg bg-stone-50/70 dark:bg-zinc-800/40 border border-stone-200/70 dark:border-zinc-800 space-y-1.5"
                                    >
                                        <div className="grid grid-cols-12 gap-2 items-start">
                                            <div className="col-span-12 md:col-span-5">
                                                <PlanProductAutocomplete
                                                    products={products}
                                                    selectedProductId={row.product_id}
                                                    placeholder="Tìm hàng tồn (tên gõ tắt, SKU)..."
                                                    onSelect={p => {
                                                        setInputs(prev =>
                                                            prev.map((item, i) => {
                                                                if (i !== idx) return item
                                                                if (!p) return { ...item, product_id: '', product: null }
                                                                const opts = getProductUnitOptions(p, units, true)
                                                                // Mặc định lập kế hoạch bằng Kg (đúng đặc thù kế hoạch kho), vẫn cho chọn sang Thùng (Xkg)
                                                                const kgOpt = opts.find(o => isKg(o.value)) || opts[0]
                                                                return {
                                                                    ...item,
                                                                    product_id: p.id,
                                                                    product: p,
                                                                    unit: kgOpt.value,
                                                                    weight_per_unit_kg: kgOpt.weightKg,
                                                                    unit_cost: Number(p.cost_price || p.price || 0)
                                                                }
                                                            })
                                                        )
                                                    }}
                                                />
                                            </div>

                                            <div className="col-span-4 md:col-span-2">
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    disabled={row.is_open_quantity}
                                                    value={row.is_open_quantity ? '' : row.required_quantity || ''}
                                                    onChange={e =>
                                                        setInputs(prev =>
                                                            prev.map((item, i) =>
                                                                i === idx ? { ...item, required_quantity: parseFloat(e.target.value) || 0 } : item
                                                            )
                                                        )
                                                    }
                                                    placeholder={row.is_open_quantity ? 'Xuất mở' : 'SL yêu cầu'}
                                                    className="w-full h-8 px-2 rounded-lg bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-xs font-semibold disabled:bg-stone-100 disabled:text-stone-400"
                                                />
                                            </div>

                                            <div className="col-span-5 md:col-span-2">
                                                <select
                                                    value={
                                                        prodUnitOptions.some(o => o.value === row.unit)
                                                            ? row.unit
                                                            : prodUnitOptions[0]?.value || 'Kg'
                                                    }
                                                    onChange={e => {
                                                        const selectedVal = e.target.value
                                                        const matchedOpt = prodUnitOptions.find(o => o.value === selectedVal)
                                                        setInputs(prev =>
                                                            prev.map((item, i) =>
                                                                i === idx
                                                                    ? {
                                                                          ...item,
                                                                          unit: selectedVal,
                                                                          weight_per_unit_kg:
                                                                              matchedOpt?.weightKg ||
                                                                              resolveUnitWeightKg(selectedVal, item.product, unitsMap)
                                                                      }
                                                                    : item
                                                            )
                                                        )
                                                    }}
                                                    className="w-full h-8 px-2 rounded-lg bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-xs font-medium"
                                                >
                                                    {prodUnitOptions.map(opt => (
                                                        <option key={opt.value} value={opt.value}>
                                                            {opt.label}
                                                        </option>
                                                    ))}
                                                    {!prodUnitOptions.some(o => o.value === 'Tấn') && (
                                                        <option value="Tấn">Tấn (1000kg)</option>
                                                    )}
                                                </select>
                                            </div>

                                            <div className="col-span-3 md:col-span-1">
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    value={row.weight_per_unit_kg}
                                                    onChange={e =>
                                                        setInputs(prev =>
                                                            prev.map((item, i) =>
                                                                i === idx ? { ...item, weight_per_unit_kg: parseFloat(e.target.value) || 1 } : item
                                                            )
                                                        )
                                                    }
                                                    title="Hệ số quy đổi Kg / 1 ĐVT"
                                                    className="w-full h-8 px-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-xs text-center"
                                                />
                                            </div>

                                            <div className="col-span-9 md:col-span-1 flex items-center h-8">
                                                <label className="inline-flex items-center gap-1 text-[10px] font-semibold text-stone-600 dark:text-zinc-300 cursor-pointer select-none whitespace-nowrap">
                                                    <input
                                                        type="checkbox"
                                                        checked={row.is_open_quantity}
                                                        onChange={e =>
                                                            setInputs(prev =>
                                                                prev.map((item, i) =>
                                                                    i === idx ? { ...item, is_open_quantity: e.target.checked } : item
                                                                )
                                                            )
                                                        }
                                                        className="rounded border-stone-300 text-emerald-600"
                                                    />
                                                    Mở
                                                </label>
                                            </div>

                                            <div className="col-span-3 md:col-span-1 flex items-center justify-end h-8">
                                                <button
                                                    type="button"
                                                    onClick={() => setInputs(prev => prev.filter((_, i) => i !== idx))}
                                                    className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                        </div>

                                        {/* Hiển thị đơn vị quy đổi tồn kho đi kèm (giống Nhập/Xuất Kế toán) */}
                                        {row.product && (
                                            <div className="flex items-center justify-between gap-2 flex-wrap px-1 text-[10px] text-stone-500">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span>Quy đổi SP:</span>
                                                    {prodUnitOptions.map(opt => (
                                                        <button
                                                            key={opt.value}
                                                            type="button"
                                                            onClick={() =>
                                                                setInputs(prev =>
                                                                    prev.map((item, i) =>
                                                                        i === idx
                                                                            ? { ...item, unit: opt.value, weight_per_unit_kg: opt.weightKg }
                                                                            : item
                                                                    )
                                                                )
                                                            }
                                                            className={`px-1.5 py-0.5 rounded border transition cursor-pointer ${
                                                                row.unit === opt.value
                                                                    ? 'bg-blue-50 border-blue-300 text-blue-700 font-bold'
                                                                    : 'bg-white dark:bg-zinc-900 border-stone-200 dark:border-zinc-700 hover:border-blue-300'
                                                            }`}
                                                        >
                                                            {opt.label}
                                                        </button>
                                                    ))}
                                                </div>
                                                {!row.is_open_quantity && reqKg > 0 && (
                                                    <span className="font-semibold text-blue-700 dark:text-blue-400">
                                                        = {reqKg.toLocaleString('vi-VN')} kg
                                                        {estBoxes !== null && boxUnit ? ` (≈ ${estBoxes.toLocaleString('vi-VN')} ${boxUnit.label})` : ''}
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    </div>

                    {/* 4. Danh sách Thành phẩm mục tiêu / Phụ phẩm đầu ra */}
                    <div className="bg-white dark:bg-zinc-900 p-3.5 rounded-xl border border-stone-200 dark:border-zinc-800 space-y-2.5">
                        <div className="flex items-center justify-between">
                            <div>
                                <h3 className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                                    2. Thành phẩm mục tiêu & Phụ phẩm thu hồi (Đầu ra)
                                </h3>
                                <p className="text-[10px] text-stone-400">
                                    Bắt buộc với chế độ Đạt đủ Đầu ra (VD: 500 thùng khay) • Tùy chọn với chế độ Rút đủ Đầu vào
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() =>
                                    setOutputs(prev => [
                                        ...prev,
                                        {
                                            key: crypto.randomUUID(),
                                            product_id: null,
                                            product: null,
                                            item_name: '',
                                            output_type: 'PRIMARY',
                                            unit: 'Thùng',
                                            weight_per_unit_kg: 10,
                                            target_quantity: 0,
                                            produced_quantity: 0,
                                            target_lot_code: ''
                                        }
                                    ])
                                }
                                className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                                <Plus size={13} /> Thêm thành phẩm
                            </button>
                        </div>

                        {outputs.length === 0 ? (
                            <div className="text-[11px] text-stone-400 italic py-2 text-center border border-dashed border-stone-200 dark:border-zinc-800 rounded-lg">
                                Chưa khai báo thành phẩm đầu ra (có thể thêm sau hoặc tự kéo từ Lệnh SX liên kết)
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {outputs.map((row, idx) => {
                                    const outUnitOptions = row.product
                                        ? getProductUnitOptions(row.product, units, true)
                                        : unitSuggestions.map(u => ({
                                              value: u,
                                              label: u,
                                              weightKg: resolveUnitWeightKg(u, null, unitsMap),
                                              isBase: false,
                                              conversionRate: 1
                                          }))
                                    const targetKg = (Number(row.target_quantity) || 0) * (Number(row.weight_per_unit_kg) || 1)

                                    return (
                                        <div
                                            key={row.key}
                                            className="p-2 rounded-lg bg-emerald-50/30 dark:bg-emerald-950/10 border border-emerald-200/60 dark:border-emerald-900/40 space-y-1.5"
                                        >
                                            <div className="grid grid-cols-12 gap-2 items-start">
                                                <div className="col-span-12 md:col-span-2">
                                                    <select
                                                        value={row.output_type}
                                                        onChange={e =>
                                                            setOutputs(prev =>
                                                                prev.map((item, i) =>
                                                                    i === idx ? { ...item, output_type: e.target.value as OutputType } : item
                                                                )
                                                            )
                                                        }
                                                        className="w-full h-8 px-2 rounded-lg bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-[11px] font-semibold"
                                                    >
                                                        <option value="PRIMARY">TP Chính</option>
                                                        <option value="BYPRODUCT">Phụ phẩm</option>
                                                        <option value="SCRAP">Phế phẩm</option>
                                                    </select>
                                                </div>

                                                <div className="col-span-12 md:col-span-4">
                                                    <PlanProductAutocomplete
                                                        products={products}
                                                        selectedProductId={row.product_id}
                                                        allowCustomFreeText={true}
                                                        customTextValue={row.item_name}
                                                        onCustomTextChange={text =>
                                                            setOutputs(prev =>
                                                                prev.map((item, i) => (i === idx ? { ...item, item_name: text } : item))
                                                            )
                                                        }
                                                        placeholder="Tìm SP thành phẩm hoặc nhập tên..."
                                                        onSelect={p => {
                                                            setOutputs(prev =>
                                                                prev.map((item, i) => {
                                                                    if (i !== idx) return item
                                                                    if (!p) return { ...item, product_id: null, product: null }
                                                                    const opts = getProductUnitOptions(p, units, true)
                                                                    // Với thành phẩm đóng thùng/khay, ưu tiên chọn đơn vị thùng/khay đầu tiên nếu có, không thì ĐVT gốc
                                                                    const preferred =
                                                                        opts.find(o => !isKg(o.value)) || opts[0]
                                                                    return {
                                                                        ...item,
                                                                        product_id: p.id,
                                                                        product: p,
                                                                        item_name: p.name,
                                                                        unit: preferred.value,
                                                                        weight_per_unit_kg: preferred.weightKg
                                                                    }
                                                                })
                                                            )
                                                        }}
                                                    />
                                                </div>

                                                <div className="col-span-4 md:col-span-2">
                                                    <input
                                                        type="number"
                                                        step="0.01"
                                                        value={row.target_quantity || ''}
                                                        onChange={e =>
                                                            setOutputs(prev =>
                                                                prev.map((item, i) =>
                                                                    i === idx ? { ...item, target_quantity: parseFloat(e.target.value) || 0 } : item
                                                                )
                                                            )
                                                        }
                                                        placeholder="Mục tiêu"
                                                        className="w-full h-8 px-2 rounded-lg bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-xs font-semibold"
                                                    />
                                                </div>

                                                <div className="col-span-5 md:col-span-2">
                                                    <select
                                                        value={
                                                            outUnitOptions.some(o => o.value === row.unit)
                                                                ? row.unit
                                                                : outUnitOptions[0]?.value || 'Kg'
                                                        }
                                                        onChange={e => {
                                                            const selectedVal = e.target.value
                                                            const matched = outUnitOptions.find(o => o.value === selectedVal)
                                                            setOutputs(prev =>
                                                                prev.map((item, i) =>
                                                                    i === idx
                                                                        ? {
                                                                              ...item,
                                                                              unit: selectedVal,
                                                                              weight_per_unit_kg:
                                                                                  matched?.weightKg ||
                                                                                  resolveUnitWeightKg(selectedVal, item.product, unitsMap)
                                                                          }
                                                                        : item
                                                                )
                                                            )
                                                        }}
                                                        className="w-full h-8 px-2 rounded-lg bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-xs font-medium"
                                                    >
                                                        {outUnitOptions.map(opt => (
                                                            <option key={opt.value} value={opt.value}>
                                                                {opt.label}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>

                                                <div className="col-span-2 md:col-span-1">
                                                    <input
                                                        type="number"
                                                        step="0.01"
                                                        value={row.weight_per_unit_kg}
                                                        onChange={e =>
                                                            setOutputs(prev =>
                                                                prev.map((item, i) =>
                                                                    i === idx ? { ...item, weight_per_unit_kg: parseFloat(e.target.value) || 1 } : item
                                                                )
                                                            )
                                                        }
                                                        title="Kg / 1 ĐVT thành phẩm"
                                                        className="w-full h-8 px-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-xs text-center"
                                                    />
                                                </div>

                                                <div className="col-span-1 flex items-center justify-end h-8">
                                                    <button
                                                        type="button"
                                                        onClick={() => setOutputs(prev => prev.filter((_, i) => i !== idx))}
                                                        className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            </div>

                                            {(row.product || targetKg > 0) && (
                                                <div className="flex items-center justify-between gap-2 flex-wrap px-1 text-[10px] text-stone-500">
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        {row.product && (
                                                            <>
                                                                <span>ĐVT sản phẩm:</span>
                                                                {outUnitOptions.map(opt => (
                                                                    <button
                                                                        key={opt.value}
                                                                        type="button"
                                                                        onClick={() =>
                                                                            setOutputs(prev =>
                                                                                prev.map((item, i) =>
                                                                                    i === idx
                                                                                        ? { ...item, unit: opt.value, weight_per_unit_kg: opt.weightKg }
                                                                                        : item
                                                                                )
                                                                            )
                                                                        }
                                                                        className={`px-1.5 py-0.5 rounded border transition cursor-pointer ${
                                                                            row.unit === opt.value
                                                                                ? 'bg-emerald-50 border-emerald-300 text-emerald-700 font-bold'
                                                                                : 'bg-white dark:bg-zinc-900 border-stone-200 dark:border-zinc-700 hover:border-emerald-300'
                                                                        }`}
                                                                    >
                                                                        {opt.label}
                                                                    </button>
                                                                ))}
                                                            </>
                                                        )}
                                                    </div>
                                                    {targetKg > 0 && (
                                                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                                            = {targetKg.toLocaleString('vi-VN')} kg mục tiêu
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )
                                })}
                            </div>
                        )}
                    </div>

                    {/* 5. Tùy chọn nâng cao (BOM / Thời gian dự kiến / Nhân công) - Thu gọn mặc định */}
                    <div className="bg-white dark:bg-zinc-900 rounded-xl border border-stone-200 dark:border-zinc-800 overflow-hidden">
                        <button
                            type="button"
                            onClick={() => setShowAdvanced(prev => !prev)}
                            className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-stone-600 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800/60 cursor-pointer"
                        >
                            <span>Tùy chọn nâng cao (Nạp BOM, Thời gian dự kiến, Nhân công, Ghi chú)</span>
                            {showAdvanced ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                        </button>

                        {showAdvanced && (
                            <div className="p-3.5 pt-1 border-t border-stone-100 dark:border-zinc-800 space-y-3">
                                {boms.length > 0 && (
                                    <div className="flex flex-wrap items-end gap-2 p-2.5 rounded-lg bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-900/40">
                                        <div className="flex-1 min-w-[180px]">
                                            <label className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 block mb-1">
                                                Nạp nhanh từ Định mức (BOM)
                                            </label>
                                            <select
                                                value={bomId}
                                                onChange={e => setBomId(e.target.value)}
                                                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-zinc-900 border border-amber-200 dark:border-zinc-700 text-xs"
                                            >
                                                <option value="">-- Chọn BOM --</option>
                                                {boms.map(b => (
                                                    <option key={b.id} value={b.id}>{b.code ? `${b.code} - ` : ''}{b.name}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div className="w-24">
                                            <label className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 block mb-1">SL mục tiêu</label>
                                            <input
                                                type="number"
                                                value={bomTargetQty}
                                                onChange={e => setBomTargetQty(parseFloat(e.target.value) || 0)}
                                                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-zinc-900 border border-amber-200 dark:border-zinc-700 text-xs font-semibold"
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            onClick={handleApplyBom}
                                            disabled={!bomId}
                                            className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                                        >
                                            <Sparkles size={13} /> Nạp BOM
                                        </button>
                                    </div>
                                )}

                                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                                    <div>
                                        <label className="text-[11px] font-semibold text-stone-500 block mb-1">Độ ưu tiên</label>
                                        <select
                                            value={priority}
                                            onChange={e => setPriority(e.target.value as PlanPriority)}
                                            className="w-full h-8 px-2.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs"
                                        >
                                            <option value="LOW">Thấp</option>
                                            <option value="NORMAL">Bình thường</option>
                                            <option value="HIGH">Ưu tiên cao</option>
                                            <option value="URGENT">Khẩn cấp</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="text-[11px] font-semibold text-stone-500 block mb-1">Dự kiến bắt đầu</label>
                                        <input
                                            type="datetime-local"
                                            value={plannedStartAt}
                                            onChange={e => setPlannedStartAt(e.target.value)}
                                            className="w-full h-8 px-2 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[11px] font-semibold text-stone-500 block mb-1">Dự kiến kết thúc</label>
                                        <input
                                            type="datetime-local"
                                            value={plannedEndAt}
                                            onChange={e => setPlannedEndAt(e.target.value)}
                                            className="w-full h-8 px-2 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[11px] font-semibold text-stone-500 block mb-1">Số nhân công</label>
                                        <input
                                            type="number"
                                            value={workerCount}
                                            onChange={e => setWorkerCount(e.target.value ? parseInt(e.target.value, 10) : '')}
                                            placeholder="VD: 10"
                                            className="w-full h-8 px-2.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="text-[11px] font-semibold text-stone-500 block mb-1">Ghi chú</label>
                                    <textarea
                                        rows={2}
                                        value={notes}
                                        onChange={e => setNotes(e.target.value)}
                                        placeholder="Ghi chú thêm cho kho hoặc tổ sản xuất..."
                                        className="w-full px-2.5 py-1.5 rounded-lg bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs"
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                    <datalist id="plan-unit-suggestions">
                        {unitSuggestions.map(u => (
                            <option key={u} value={u} />
                        ))}
                    </datalist>
                </form>

                {/* Compact Footer */}
                <div className="px-5 py-3 border-t border-stone-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-between gap-2 shrink-0">
                    <span className="text-[11px] text-stone-400">
                        {loadingMeta ? 'Đang tải danh mục sản phẩm...' : `${products.length} sản phẩm trong kho`}
                    </span>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-3.5 py-2 rounded-lg border border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-zinc-300 text-xs font-semibold hover:bg-stone-50 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                            Hủy bỏ
                        </button>
                        <button
                            form="plan-compact-form"
                            type="submit"
                            disabled={saving}
                            className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                        >
                            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                            {editPlan ? 'Lưu thay đổi' : 'Tạo kế hoạch'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}

export default CreateProductionPlanModal
