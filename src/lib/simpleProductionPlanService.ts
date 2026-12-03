import { supabase } from '@/lib/supabaseClient'

export type SimplePlanMode = 'INPUT' | 'OUTPUT' | 'HYBRID'
export type SimplePlanStatus = 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED'
export type SimplePlanItemRole = 'INPUT' | 'OUTPUT'

export interface SimpleUnitOption {
    name: string
    weightKg: number
    isBase?: boolean
}

export interface SimpleProductOption {
    id: string
    sku: string
    name: string
    unit: string | null
    aliases?: string | string[] | null
    internal_code?: string | null
    internal_name?: string | null
    product_units?: Array<{
        unit_id: string
        conversion_rate: number | null
    }>
}

export function parseProductAliases(aliases?: string | string[] | null): string[] {
    if (!aliases) return []
    if (Array.isArray(aliases)) {
        return aliases.map(a => String(a || '').trim()).filter(Boolean)
    }
    return String(aliases)
        .split(/[,;\n]/)
        .map(s => s.trim())
        .filter(Boolean)
}

export interface SimpleProductionPlanItem {
    id: string
    company_id: string
    system_code: string
    plan_id: string
    role: SimplePlanItemRole
    product_id: string | null
    product_sku: string | null
    product_name: string
    product_alias: string | null
    unit: string
    weight_kg_per_unit: number
    planned_quantity: number
    planned_weight_kg: number
    is_open_quantity: boolean
    sort_order: number
    notes: string | null
    created_at: string
}

export interface LinkedSoLieuShift {
    id: string
    system_code: string
    status: string
    job_name: string
    opened_at: string
    closed_at: string | null
    opened_by_name: string | null
    simple_plan_id: string | null
}

export interface LinkedExportTask {
    id: string
    code: string
    status: string
    notes: string | null
    system_code: string | null
    created_at: string
    simple_plan_id: string | null
}

export interface SimpleProductionPlan {
    id: string
    company_id: string
    system_code: string
    code: string
    name: string
    production_lot_code: string | null
    plan_images: string[]
    mode: SimplePlanMode
    status: SimplePlanStatus
    notes: string | null
    created_by: string | null
    created_by_name: string | null
    created_at: string
    updated_at: string
    items: SimpleProductionPlanItem[]
    linked_shifts?: LinkedSoLieuShift[]
    linked_export_tasks?: LinkedExportTask[]
}

export interface SimplePlanItemDraft {
    id?: string
    role: SimplePlanItemRole
    product_id: string | null
    product_sku: string | null
    product_name: string
    product_alias: string | null
    unit: string
    weight_kg_per_unit: number
    planned_quantity: number
    is_open_quantity: boolean
    notes?: string | null
}

export function normalizeVietnameseText(input: string): string {
    return (input || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/\s+/g, ' ')
        .trim()
}

export function extractWeightFromUnitName(unitName?: string | null): number | null {
    if (!unitName) return null
    const lower = unitName.toLowerCase().trim()
    if (lower === 'kg' || lower === 'kilogram' || lower === 'ký') return 1
    if (lower === 'tấn' || lower === 'tan' || lower === 'ton') return 1000
    if (lower === 'tạ' || lower === 'ta') return 100
    if (lower === 'g' || lower === 'gr' || lower === 'gram') return 0.001

    const kgMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*kg/)
    if (kgMatch) {
        const val = parseFloat(kgMatch[1].replace(',', '.'))
        if (Number.isFinite(val) && val > 0) return val
    }

    const gMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:g|gr|gram)\b/)
    if (gMatch) {
        const val = parseFloat(gMatch[1].replace(',', '.'))
        if (Number.isFinite(val) && val > 0) return val / 1000
    }

    return null
}

export function getSimpleProductUnitOptions(
    product: SimpleProductOption | null | undefined,
    unitsMap: Record<string, string>
): SimpleUnitOption[] {
    if (!product) {
        return [{ name: 'Kg', weightKg: 1, isBase: true }]
    }

    const options: SimpleUnitOption[] = []
    const seen = new Set<string>()
    const addOption = (name: string, weightKg: number, isBase = false) => {
        const clean = (name || '').trim()
        if (!clean) return
        const key = clean.toLowerCase()
        if (seen.has(key)) return
        seen.add(key)
        options.push({
            name: clean,
            weightKg: Number.isFinite(weightKg) && weightKg > 0 ? weightKg : 1,
            isBase,
        })
    }

    // 1. Đơn vị gốc của sản phẩm
    const baseUnit = (product.unit || 'Kg').trim()
    const baseWeight = extractWeightFromUnitName(baseUnit) ?? 1
    addOption(baseUnit, baseWeight, true)

    // 2. Các đơn vị quy đổi trong product_units
    if (Array.isArray(product.product_units)) {
        for (const pu of product.product_units) {
            const unitName = unitsMap[pu.unit_id]
            if (!unitName) continue
            const rate = Number(pu.conversion_rate || 0)
            const weightKg =
                rate > 0
                    ? rate * baseWeight
                    : extractWeightFromUnitName(unitName) ?? 1
            addOption(unitName, weightKg, false)
        }
    }

    // 3. Luôn có lựa chọn Kg để tiện quy đổi kế hoạch
    if (!seen.has('kg')) {
        addOption('Kg', 1, false)
    }

    return options
}

export function generateSimplePlanCode(): string {
    const now = new Date()
    const dd = String(now.getDate()).padStart(2, '0')
    const mm = String(now.getMonth() + 1).padStart(2, '0')
    const yy = String(now.getFullYear()).slice(-2)
    const rand = String(Math.floor(100 + Math.random() * 900))
    return `KH-${dd}${mm}${yy}-${rand}`
}

export async function fetchSimpleProductsAndUnits(systemCode: string): Promise<{
    products: SimpleProductOption[]
    unitsMap: Record<string, string>
}> {
    const [productsRes, unitsRes] = await Promise.all([
        (supabase as any)
            .from('products')
            .select('id, sku, name, unit, aliases, internal_code, internal_name, product_units(unit_id, conversion_rate)')
            .eq('system_type', systemCode)
            .order('name', { ascending: true }),
        (supabase as any)
            .from('units')
            .select('id, name')
            .order('name', { ascending: true }),
    ])

    const unitsMap: Record<string, string> = {}
    if (!unitsRes.error && Array.isArray(unitsRes.data)) {
        for (const u of unitsRes.data) {
            if (u?.id && u?.name) unitsMap[u.id] = u.name
        }
    }

    const products: SimpleProductOption[] =
        !productsRes.error && Array.isArray(productsRes.data) ? productsRes.data : []

    return { products, unitsMap }
}

export async function fetchSimplePlans(systemCode: string): Promise<SimpleProductionPlan[]> {
    const cleanCode = systemCode.trim().replace(/__solieu$/, '')
    const shiftSystemCodes = [cleanCode, `${cleanCode}__solieu`]

    const { data: plansData, error: plansErr } = await (supabase as any)
        .from('simple_production_plans')
        .select('*')
        .eq('system_code', cleanCode)
        .order('created_at', { ascending: false })

    if (plansErr) throw plansErr
    if (!plansData || plansData.length === 0) return []

    const planIds = plansData.map((p: any) => p.id)
    const [itemsRes, shiftsRes, exportTasksRes] = await Promise.all([
        (supabase as any)
            .from('simple_production_plan_items')
            .select('*')
            .eq('system_code', cleanCode)
            .in('plan_id', planIds)
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: true }),
        (supabase as any)
            .from('delivery_shifts')
            .select('id, system_code, status, notes, summary_data, opened_at, closed_at, opened_by_name, simple_plan_id')
            .in('system_code', shiftSystemCodes)
            .in('simple_plan_id', planIds)
            .order('opened_at', { ascending: false }),
        (supabase as any)
            .from('export_tasks')
            .select('id, code, status, notes, system_code, created_at, simple_plan_id')
            .eq('system_code', cleanCode)
            .in('simple_plan_id', planIds)
            .order('created_at', { ascending: false }),
    ])

    if (itemsRes.error) throw itemsRes.error

    const itemsByPlan: Record<string, SimpleProductionPlanItem[]> = {}
    for (const item of itemsRes.data || []) {
        if (!itemsByPlan[item.plan_id]) itemsByPlan[item.plan_id] = []
        itemsByPlan[item.plan_id].push({
            ...item,
            weight_kg_per_unit: Number(item.weight_kg_per_unit || 1),
            planned_quantity: Number(item.planned_quantity || 0),
            planned_weight_kg: Number(item.planned_weight_kg || 0),
        })
    }

    const shiftsByPlan: Record<string, LinkedSoLieuShift[]> = {}
    if (!shiftsRes.error && Array.isArray(shiftsRes.data)) {
        for (const s of shiftsRes.data) {
            if (!s.simple_plan_id) continue
            if (!shiftsByPlan[s.simple_plan_id]) shiftsByPlan[s.simple_plan_id] = []
            shiftsByPlan[s.simple_plan_id].push({
                id: s.id,
                system_code: s.system_code,
                status: s.status,
                job_name: s.summary_data?.job_name || s.notes || 'Công việc không tên',
                opened_at: s.opened_at,
                closed_at: s.closed_at || null,
                opened_by_name: s.opened_by_name || null,
                simple_plan_id: s.simple_plan_id,
            })
        }
    }

    const exportTasksByPlan: Record<string, LinkedExportTask[]> = {}
    if (!exportTasksRes.error && Array.isArray(exportTasksRes.data)) {
        for (const t of exportTasksRes.data) {
            if (!t.simple_plan_id) continue
            if (!exportTasksByPlan[t.simple_plan_id]) exportTasksByPlan[t.simple_plan_id] = []
            exportTasksByPlan[t.simple_plan_id].push({
                id: t.id,
                code: t.code,
                status: t.status,
                notes: t.notes || null,
                system_code: t.system_code || null,
                created_at: t.created_at,
                simple_plan_id: t.simple_plan_id,
            })
        }
    }

    return plansData.map((p: any) => ({
        ...p,
        production_lot_code: p.production_lot_code || null,
        plan_images: Array.isArray(p.plan_images) ? p.plan_images.filter(Boolean) : [],
        items: itemsByPlan[p.id] || [],
        linked_shifts: shiftsByPlan[p.id] || [],
        linked_export_tasks: exportTasksByPlan[p.id] || [],
    }))
}

export async function fetchExportTasksForLinking(systemCode: string): Promise<LinkedExportTask[]> {
    const cleanCode = systemCode.trim().replace(/__solieu$/, '')
    const { data, error } = await (supabase as any)
        .from('export_tasks')
        .select('id, code, status, notes, system_code, created_at, simple_plan_id')
        .eq('system_code', cleanCode)
        .order('created_at', { ascending: false })
        .limit(120)

    if (error) throw error
    return (data || []).map((t: any) => ({
        id: t.id,
        code: t.code,
        status: t.status,
        notes: t.notes || null,
        system_code: t.system_code || null,
        created_at: t.created_at,
        simple_plan_id: t.simple_plan_id || null,
    }))
}

export async function linkExportTaskToSimplePlan(
    taskId: string,
    planId: string | null
): Promise<void> {
    const { error } = await (supabase as any)
        .from('export_tasks')
        .update({ simple_plan_id: planId })
        .eq('id', taskId)

    if (error) throw error
}

export async function syncPlanLinkedExportTasks(params: {
    planId: string
    selectedTaskIds: string[]
    previouslyLinkedTaskIds: string[]
}): Promise<void> {
    const selectedSet = new Set(params.selectedTaskIds)
    const prevSet = new Set(params.previouslyLinkedTaskIds)

    const toAdd = params.selectedTaskIds.filter(id => !prevSet.has(id))
    const toRemove = params.previouslyLinkedTaskIds.filter(id => !selectedSet.has(id))

    if (toRemove.length > 0) {
        const { error: remErr } = await (supabase as any)
            .from('export_tasks')
            .update({ simple_plan_id: null })
            .in('id', toRemove)
            .eq('simple_plan_id', params.planId)
        if (remErr) throw remErr
    }

    if (toAdd.length > 0) {
        const { error: addErr } = await (supabase as any)
            .from('export_tasks')
            .update({ simple_plan_id: params.planId })
            .in('id', toAdd)
        if (addErr) throw addErr
    }
}

export async function fetchSoLieuShiftsForLinking(systemCode: string): Promise<LinkedSoLieuShift[]> {
    const cleanCode = systemCode.trim().replace(/__solieu$/, '')
    const shiftSystemCodes = [cleanCode, `${cleanCode}__solieu`]

    const { data, error } = await (supabase as any)
        .from('delivery_shifts')
        .select('id, system_code, status, notes, summary_data, opened_at, closed_at, opened_by_name, simple_plan_id')
        .in('system_code', shiftSystemCodes)
        .order('opened_at', { ascending: false })
        .limit(120)

    if (error) throw error
    return (data || []).map((s: any) => ({
        id: s.id,
        system_code: s.system_code,
        status: s.status,
        job_name: s.summary_data?.job_name || s.notes || 'Công việc không tên',
        opened_at: s.opened_at,
        closed_at: s.closed_at || null,
        opened_by_name: s.opened_by_name || null,
        simple_plan_id: s.simple_plan_id || null,
    }))
}

export async function linkShiftToSimplePlan(
    shiftId: string,
    planId: string | null
): Promise<void> {
    const { error } = await (supabase as any)
        .from('delivery_shifts')
        .update({ simple_plan_id: planId })
        .eq('id', shiftId)

    if (error) throw error
}

export async function syncPlanLinkedShifts(params: {
    planId: string
    systemCode: string
    selectedShiftIds: string[]
    previouslyLinkedShiftIds: string[]
}): Promise<void> {
    const selectedSet = new Set(params.selectedShiftIds)
    const prevSet = new Set(params.previouslyLinkedShiftIds)

    const toAdd = params.selectedShiftIds.filter(id => !prevSet.has(id))
    const toRemove = params.previouslyLinkedShiftIds.filter(id => !selectedSet.has(id))

    if (toRemove.length > 0) {
        const { error: remErr } = await (supabase as any)
            .from('delivery_shifts')
            .update({ simple_plan_id: null })
            .in('id', toRemove)
            .eq('simple_plan_id', params.planId)
        if (remErr) throw remErr
    }

    if (toAdd.length > 0) {
        const { error: addErr } = await (supabase as any)
            .from('delivery_shifts')
            .update({ simple_plan_id: params.planId })
            .in('id', toAdd)
        if (addErr) throw addErr
    }
}

export async function createSimplePlan(params: {
    systemCode: string
    code: string
    name: string
    productionLotCode?: string | null
    planImages?: string[]
    mode: SimplePlanMode
    notes?: string | null
    createdBy?: string | null
    createdByName?: string | null
    items: SimplePlanItemDraft[]
}): Promise<SimpleProductionPlan> {
    const cleanImages = Array.isArray(params.planImages)
        ? params.planImages.map(u => String(u || '').trim()).filter(Boolean)
        : []

    const { data: plan, error: planErr } = await (supabase as any)
        .from('simple_production_plans')
        .insert({
            system_code: params.systemCode,
            code: params.code.trim(),
            name: params.name.trim(),
            production_lot_code: params.productionLotCode?.trim() || null,
            plan_images: cleanImages,
            mode: params.mode,
            status: 'ACTIVE',
            notes: params.notes?.trim() || null,
            created_by: params.createdBy || null,
            created_by_name: params.createdByName || null,
        })
        .select('*')
        .single()

    if (planErr) throw planErr

    let insertedItems: SimpleProductionPlanItem[] = []
    if (params.items.length > 0) {
        const rows = params.items.map((item, idx) => {
            const qty = item.is_open_quantity ? 0 : Math.max(0, Number(item.planned_quantity || 0))
            const wpu = Number(item.weight_kg_per_unit || 1) > 0 ? Number(item.weight_kg_per_unit) : 1
            return {
                system_code: params.systemCode,
                plan_id: plan.id,
                role: item.role,
                product_id: item.product_id || null,
                product_sku: item.product_sku || null,
                product_name: item.product_name.trim(),
                product_alias: item.product_alias || null,
                unit: item.unit || 'Kg',
                weight_kg_per_unit: wpu,
                planned_quantity: qty,
                planned_weight_kg: Number((qty * wpu).toFixed(3)),
                is_open_quantity: Boolean(item.is_open_quantity),
                sort_order: idx,
                notes: item.notes?.trim() || null,
            }
        })

        const { data: itemsRes, error: itemsErr } = await (supabase as any)
            .from('simple_production_plan_items')
            .insert(rows)
            .select('*')

        if (itemsErr) throw itemsErr
        insertedItems = (itemsRes || []).map((it: any) => ({
            ...it,
            weight_kg_per_unit: Number(it.weight_kg_per_unit || 1),
            planned_quantity: Number(it.planned_quantity || 0),
            planned_weight_kg: Number(it.planned_weight_kg || 0),
        }))
    }

    return {
        ...plan,
        production_lot_code: plan.production_lot_code || null,
        plan_images: Array.isArray(plan.plan_images) ? plan.plan_images.filter(Boolean) : [],
        items: insertedItems,
    }
}

export async function updateSimplePlan(params: {
    planId: string
    systemCode: string
    code: string
    name: string
    productionLotCode?: string | null
    planImages?: string[]
    mode: SimplePlanMode
    notes?: string | null
    items: SimplePlanItemDraft[]
}): Promise<void> {
    const cleanImages = Array.isArray(params.planImages)
        ? params.planImages.map(u => String(u || '').trim()).filter(Boolean)
        : []

    const { error: planErr } = await (supabase as any)
        .from('simple_production_plans')
        .update({
            code: params.code.trim(),
            name: params.name.trim(),
            production_lot_code: params.productionLotCode?.trim() || null,
            plan_images: cleanImages,
            mode: params.mode,
            notes: params.notes?.trim() || null,
        })
        .eq('id', params.planId)
        .eq('system_code', params.systemCode)

    if (planErr) throw planErr

    // Thay thế danh sách sản phẩm gọn gàng theo bản chỉnh sửa mới nhất
    const { error: delErr } = await (supabase as any)
        .from('simple_production_plan_items')
        .delete()
        .eq('plan_id', params.planId)
        .eq('system_code', params.systemCode)

    if (delErr) throw delErr

    if (params.items.length > 0) {
        const rows = params.items.map((item, idx) => {
            const qty = item.is_open_quantity ? 0 : Math.max(0, Number(item.planned_quantity || 0))
            const wpu = Number(item.weight_kg_per_unit || 1) > 0 ? Number(item.weight_kg_per_unit) : 1
            return {
                system_code: params.systemCode,
                plan_id: params.planId,
                role: item.role,
                product_id: item.product_id || null,
                product_sku: item.product_sku || null,
                product_name: item.product_name.trim(),
                product_alias: item.product_alias || null,
                unit: item.unit || 'Kg',
                weight_kg_per_unit: wpu,
                planned_quantity: qty,
                planned_weight_kg: Number((qty * wpu).toFixed(3)),
                is_open_quantity: Boolean(item.is_open_quantity),
                sort_order: idx,
                notes: item.notes?.trim() || null,
            }
        })

        const { error: insErr } = await (supabase as any)
            .from('simple_production_plan_items')
            .insert(rows)

        if (insErr) throw insErr
    }
}

export async function addSimplePlanItem(params: {
    planId: string
    systemCode: string
    item: SimplePlanItemDraft
    sortOrder?: number
}): Promise<SimpleProductionPlanItem> {
    const qty = params.item.is_open_quantity ? 0 : Math.max(0, Number(params.item.planned_quantity || 0))
    const wpu = Number(params.item.weight_kg_per_unit || 1) > 0 ? Number(params.item.weight_kg_per_unit) : 1

    const { data, error } = await (supabase as any)
        .from('simple_production_plan_items')
        .insert({
            system_code: params.systemCode,
            plan_id: params.planId,
            role: params.item.role,
            product_id: params.item.product_id || null,
            product_sku: params.item.product_sku || null,
            product_name: params.item.product_name.trim(),
            product_alias: params.item.product_alias || null,
            unit: params.item.unit || 'Kg',
            weight_kg_per_unit: wpu,
            planned_quantity: qty,
            planned_weight_kg: Number((qty * wpu).toFixed(3)),
            is_open_quantity: Boolean(params.item.is_open_quantity),
            sort_order: params.sortOrder ?? 99,
            notes: params.item.notes?.trim() || null,
        })
        .select('*')
        .single()

    if (error) throw error
    return {
        ...data,
        weight_kg_per_unit: Number(data.weight_kg_per_unit || 1),
        planned_quantity: Number(data.planned_quantity || 0),
        planned_weight_kg: Number(data.planned_weight_kg || 0),
    }
}

export async function deleteSimplePlanItem(itemId: string, systemCode: string): Promise<void> {
    const { error } = await (supabase as any)
        .from('simple_production_plan_items')
        .delete()
        .eq('id', itemId)
        .eq('system_code', systemCode)

    if (error) throw error
}

export async function updateSimplePlanStatus(
    planId: string,
    systemCode: string,
    status: SimplePlanStatus
): Promise<void> {
    const { error } = await (supabase as any)
        .from('simple_production_plans')
        .update({ status })
        .eq('id', planId)
        .eq('system_code', systemCode)

    if (error) throw error
}

export interface PlanSoLieuJournalEntry {
    id: string
    shift_id: string
    shift_name: string
    direction: 'OUT_TO_PROD' | 'IN_TO_WAREHOUSE'
    item_name: string
    quantity: number
    unit: string
    weight_kg: number
    sent_at: string
    sent_by: string | null
    clean_notes: string | null
}

export interface PlanSoLieuProductSummary {
    key: string
    product_id: string | null
    product_name: string
    product_alias: string | null
    planned_role: SimplePlanItemRole | null
    planned_quantity: number
    planned_unit: string | null
    planned_weight_kg: number
    is_open_quantity: boolean
    out_kg: number
    out_count: number
    out_units: Record<string, number>
    in_kg: number
    in_count: number
    in_units: Record<string, number>
    // Chuẩn bị hàng từ Lệnh Xuất Kho (xuất ra khu riêng chờ SX lấy — tách biệt với Số liệu)
    prep_ordered_kg: number
    prep_ordered_count: number
    prep_ordered_units: Record<string, number>
    prep_ready_kg: number
    prep_ready_count: number
    prep_ready_units: Record<string, number>
    box_unit_name: string | null
    box_weight_kg: number | null
}

export interface PlanDailyShiftBreakdown {
    shift_id: string
    shift_name: string
    status: string
    opened_at: string
    closed_at: string | null
    duration_minutes: number
    out_kg: number
    in_kg: number
    out_count: number
    in_count: number
}

export interface PlanDailyBreakdown {
    date_key: string // YYYY-MM-DD (local)
    date_label: string // DD/MM/YYYY
    shifts: PlanDailyShiftBreakdown[]
    out_kg: number
    in_kg: number
    out_count: number
    in_count: number
    duration_minutes: number
}

export interface PlanSoLieuReport {
    entries: PlanSoLieuJournalEntry[]
    productSummaries: PlanSoLieuProductSummary[]
    dailyBreakdown: PlanDailyBreakdown[]
    totalOutKg: number
    totalInKg: number
    totalOutCount: number
    totalInCount: number
    totalPrepOrderedKg: number
    totalPrepReadyKg: number
    totalPrepOrderedCount: number
    totalPrepReadyCount: number
    totalDurationMinutes: number
}

function resolveJournalWeightKg(
    itemName: string,
    unit: string,
    qty: number,
    products: SimpleProductOption[],
    unitsMap: Record<string, string>
): number {
    if (!Number.isFinite(qty) || qty === 0) return 0
    const cleanUnit = (unit || '').trim()
    const direct = extractWeightFromUnitName(cleanUnit)
    if (direct !== null) return Number((qty * direct).toFixed(3))

    const normName = normalizeVietnameseText(itemName)
    const matchedProd = products.find(p => normalizeVietnameseText(p.name) === normName)
    if (matchedProd) {
        const opts = getSimpleProductUnitOptions(matchedProd, unitsMap)
        const foundOpt = opts.find(o => o.name.toLowerCase() === cleanUnit.toLowerCase())
        if (foundOpt && foundOpt.weightKg > 0) {
            return Number((qty * foundOpt.weightKg).toFixed(3))
        }
    }
    return Number(qty.toFixed(3))
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function cleanJournalNoteText(notes?: string | null): string | null {
    if (!notes) return null
    const cleaned = notes
        .replace(/\[CV_ID:[^\]]+\]/gi, '')
        .replace(/\[CV:[^\]]+\]/gi, '')
        .replace(/\[PID:[^\]]+\]/gi, '')
        .replace(/\[SKU:[^\]]+\]/gi, '')
        .replace(/\[Đợt\s*\d+\]/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
    if (!cleaned) return null
    const lower = cleaned.toLowerCase()
    if (lower === 'nhập kho' || lower === 'xuất kho' || lower === 'xuất sản xuất') {
        return null
    }
    return cleaned
}

function cleanSenderName(sentBy?: string | null): string | null {
    if (!sentBy) return null
    const trimmed = String(sentBy).trim()
    if (!trimmed || UUID_REGEX.test(trimmed)) return null
    return trimmed
}

export async function fetchSoLieuDataForSimplePlan(params: {
    plan: SimpleProductionPlan
    systemCode: string
    products: SimpleProductOption[]
    unitsMap: Record<string, string>
}): Promise<PlanSoLieuReport> {
    const { plan, systemCode, products, unitsMap } = params
    const linkedShifts = plan.linked_shifts || []
    const cleanCode = systemCode.trim().replace(/__solieu$/, '')
    const journalSystemCodes = [cleanCode, `${cleanCode}__solieu`]

    const allEntries: PlanSoLieuJournalEntry[] = []

    if (linkedShifts.length > 0) {
        const results = await Promise.all(
            linkedShifts.map(async shift => {
                const { data, error } = await (supabase as any)
                    .from('delivery_journal')
                    .select('id, item_name, quantity_sent, unit, from_department, to_department, sent_at, sent_by, notes')
                    .in('system_code', journalSystemCodes)
                    .ilike('notes', `%[CV_ID: ${shift.id}]%`)
                    .order('sent_at', { ascending: false })

                if (error || !Array.isArray(data)) return []
                return data.map((row: any): PlanSoLieuJournalEntry => {
                    const isImport = row.to_department === 'Kho'
                    const qty = Number(row.quantity_sent || 0)
                    const unit = (row.unit || 'Kg').trim()
                    const weightKg = resolveJournalWeightKg(row.item_name || '', unit, qty, products, unitsMap)
                    return {
                        id: row.id,
                        shift_id: shift.id,
                        shift_name: shift.job_name,
                        direction: isImport ? 'IN_TO_WAREHOUSE' : 'OUT_TO_PROD',
                        item_name: (row.item_name || '').trim(),
                        quantity: qty,
                        unit,
                        weight_kg: weightKg,
                        sent_at: row.sent_at,
                        sent_by: cleanSenderName(row.sent_by),
                        clean_notes: cleanJournalNoteText(row.notes),
                    }
                })
            })
        )

        const seenEntryIds = new Set<string>()
        for (const list of results) {
            for (const entry of list) {
                if (seenEntryIds.has(entry.id)) continue
                seenEntryIds.add(entry.id)
                allEntries.push(entry)
            }
        }
        allEntries.sort((a, b) => new Date(b.sent_at).getTime() - new Date(a.sent_at).getTime())
    }

    // Tổng hợp theo sản phẩm (khởi tạo từ danh sách sản phẩm trong kế hoạch trước)
    const summaryMap = new Map<string, PlanSoLieuProductSummary>()

    for (const item of plan.items || []) {
        const normKey = normalizeVietnameseText(item.product_name)
        if (!normKey) continue
        const existing = summaryMap.get(normKey)
        if (!existing) {
            summaryMap.set(normKey, {
                key: normKey,
                product_id: item.product_id,
                product_name: item.product_name,
                product_alias: item.product_alias,
                planned_role: item.role,
                planned_quantity: item.planned_quantity,
                planned_unit: item.unit,
                planned_weight_kg: item.planned_weight_kg,
                is_open_quantity: item.is_open_quantity,
                out_kg: 0,
                out_count: 0,
                out_units: {},
                in_kg: 0,
                in_count: 0,
                in_units: {},
                prep_ordered_kg: 0,
                prep_ordered_count: 0,
                prep_ordered_units: {},
                prep_ready_kg: 0,
                prep_ready_count: 0,
                prep_ready_units: {},
                box_unit_name: null,
                box_weight_kg: null,
            })
        } else {
            existing.planned_weight_kg = Number((existing.planned_weight_kg + item.planned_weight_kg).toFixed(3))
        }
    }

    let totalOutKg = 0
    let totalInKg = 0
    let totalOutCount = 0
    let totalInCount = 0

    for (const entry of allEntries) {
        const normKey = normalizeVietnameseText(entry.item_name)
        let row = summaryMap.get(normKey)
        if (!row) {
            const matchedProd = products.find(p => normalizeVietnameseText(p.name) === normKey)
            row = {
                key: normKey,
                product_id: matchedProd?.id || null,
                product_name: entry.item_name,
                product_alias: matchedProd ? parseProductAliases(matchedProd.aliases)[0] || null : null,
                planned_role: null,
                planned_quantity: 0,
                planned_unit: null,
                planned_weight_kg: 0,
                is_open_quantity: false,
                out_kg: 0,
                out_count: 0,
                out_units: {},
                in_kg: 0,
                in_count: 0,
                in_units: {},
                prep_ordered_kg: 0,
                prep_ordered_count: 0,
                prep_ordered_units: {},
                prep_ready_kg: 0,
                prep_ready_count: 0,
                prep_ready_units: {},
                box_unit_name: null,
                box_weight_kg: null,
            }
            summaryMap.set(normKey, row)
        }

        if (entry.direction === 'OUT_TO_PROD') {
            row.out_kg = Number((row.out_kg + entry.weight_kg).toFixed(3))
            row.out_count += 1
            row.out_units[entry.unit] = Number(((row.out_units[entry.unit] || 0) + entry.quantity).toFixed(3))
            totalOutKg = Number((totalOutKg + entry.weight_kg).toFixed(3))
            totalOutCount += 1
        } else {
            row.in_kg = Number((row.in_kg + entry.weight_kg).toFixed(3))
            row.in_count += 1
            row.in_units[entry.unit] = Number(((row.in_units[entry.unit] || 0) + entry.quantity).toFixed(3))
            totalInKg = Number((totalInKg + entry.weight_kg).toFixed(3))
            totalInCount += 1
        }
    }

    // Truy vấn dữ liệu Chuẩn bị hàng từ các Lệnh Xuất Kho liên kết (tách biệt hoàn toàn với Số liệu)
    let totalPrepOrderedKg = 0
    let totalPrepReadyKg = 0
    let totalPrepOrderedCount = 0
    let totalPrepReadyCount = 0

    const linkedExportTasks = plan.linked_export_tasks || []
    if (linkedExportTasks.length > 0) {
        const taskIds = linkedExportTasks.map(t => t.id)
        const { data: exportItems, error: expErr } = await (supabase as any)
            .from('export_task_items')
            .select('id, task_id, product_id, quantity, exported_quantity, unit, status')
            .in('task_id', taskIds)

        if (!expErr && Array.isArray(exportItems)) {
            const productById = new Map<string, SimpleProductOption>()
            for (const p of products) productById.set(p.id, p)

            for (const it of exportItems) {
                const prod = it.product_id ? productById.get(it.product_id) || null : null
                const itemName = prod?.name || 'Sản phẩm trong lệnh xuất'
                const normKey = normalizeVietnameseText(itemName)
                const unit = (it.unit || prod?.unit || 'Kg').trim()
                const orderedQty = Number(it.quantity || 0)
                const orderedKg = resolveJournalWeightKg(itemName, unit, orderedQty, products, unitsMap)

                const isExported = it.status === 'Exported'
                const readyQty = isExported
                    ? Number(it.exported_quantity ?? it.quantity ?? 0)
                    : 0
                const readyKg = isExported
                    ? resolveJournalWeightKg(itemName, unit, readyQty, products, unitsMap)
                    : 0

                let row = summaryMap.get(normKey)
                if (!row) {
                    row = {
                        key: normKey,
                        product_id: prod?.id || it.product_id || null,
                        product_name: itemName,
                        product_alias: prod ? parseProductAliases(prod.aliases)[0] || null : null,
                        planned_role: null,
                        planned_quantity: 0,
                        planned_unit: null,
                        planned_weight_kg: 0,
                        is_open_quantity: false,
                        out_kg: 0,
                        out_count: 0,
                        out_units: {},
                        in_kg: 0,
                        in_count: 0,
                        in_units: {},
                        prep_ordered_kg: 0,
                        prep_ordered_count: 0,
                        prep_ordered_units: {},
                        prep_ready_kg: 0,
                        prep_ready_count: 0,
                        prep_ready_units: {},
                        box_unit_name: null,
                        box_weight_kg: null,
                    }
                    summaryMap.set(normKey, row)
                }

                row.prep_ordered_kg = Number((row.prep_ordered_kg + orderedKg).toFixed(3))
                row.prep_ordered_count += 1
                row.prep_ordered_units[unit] = Number(((row.prep_ordered_units[unit] || 0) + orderedQty).toFixed(3))
                totalPrepOrderedKg = Number((totalPrepOrderedKg + orderedKg).toFixed(3))
                totalPrepOrderedCount += 1

                if (isExported) {
                    row.prep_ready_kg = Number((row.prep_ready_kg + readyKg).toFixed(3))
                    row.prep_ready_count += 1
                    row.prep_ready_units[unit] = Number(((row.prep_ready_units[unit] || 0) + readyQty).toFixed(3))
                    totalPrepReadyKg = Number((totalPrepReadyKg + readyKg).toFixed(3))
                    totalPrepReadyCount += 1
                }
            }
        }
    }

    // Xác định đơn vị Thùng/Kiện quy đổi cho từng sản phẩm (ưu tiên đơn vị thực tế ở Số liệu & Lệnh xuất, sau đó đến product_units)
    for (const row of summaryMap.values()) {
        const matchedProd =
            (row.product_id ? products.find(p => p.id === row.product_id) : null) ||
            products.find(p => normalizeVietnameseText(p.name) === row.key) ||
            null
        const unitOpts = getSimpleProductUnitOptions(matchedProd, unitsMap)

        const candidateUnits = [
            ...Object.keys(row.out_units),
            ...Object.keys(row.in_units),
            ...Object.keys(row.prep_ready_units),
            ...Object.keys(row.prep_ordered_units),
            ...(row.planned_unit ? [row.planned_unit] : []),
        ].filter(u => u && u.toLowerCase() !== 'kg')

        let pickedName: string | null = null
        let pickedWeight: number | null = null

        for (const u of candidateUnits) {
            const wFromName = extractWeightFromUnitName(u)
            const wFromOpt = unitOpts.find(o => o.name.toLowerCase() === u.toLowerCase())?.weightKg ?? null
            const w = wFromName ?? wFromOpt
            if (w && w > 0 && Math.abs(w - 1) > 0.0001) {
                pickedName = u
                pickedWeight = w
                break
            }
        }

        if (!pickedName) {
            const boxOpt =
                unitOpts.find(o => o.name.toLowerCase() !== 'kg' && /thùng|thung|kiện|kien|bao|khay/i.test(o.name) && o.weightKg > 0 && Math.abs(o.weightKg - 1) > 0.0001) ||
                unitOpts.find(o => o.name.toLowerCase() !== 'kg' && o.weightKg > 0 && Math.abs(o.weightKg - 1) > 0.0001)
            if (boxOpt) {
                pickedName = boxOpt.name
                pickedWeight = boxOpt.weightKg
            }
        }

        row.box_unit_name = pickedName
        row.box_weight_kg = pickedWeight
    }

    // Tổng hợp theo từng Ngày / từng Ca + tổng thời gian chạy thực tế
    const shiftStatsMap = new Map<string, { out_kg: number; in_kg: number; out_count: number; in_count: number }>()
    for (const entry of allEntries) {
        const cur = shiftStatsMap.get(entry.shift_id) || { out_kg: 0, in_kg: 0, out_count: 0, in_count: 0 }
        if (entry.direction === 'OUT_TO_PROD') {
            cur.out_kg = Number((cur.out_kg + entry.weight_kg).toFixed(3))
            cur.out_count += 1
        } else {
            cur.in_kg = Number((cur.in_kg + entry.weight_kg).toFixed(3))
            cur.in_count += 1
        }
        shiftStatsMap.set(entry.shift_id, cur)
    }

    const dailyMap = new Map<string, PlanDailyBreakdown>()
    let totalDurationMinutes = 0
    const nowMs = Date.now()

    for (const shift of linkedShifts) {
        const openedMs = new Date(shift.opened_at).getTime()
        const closedMs = shift.closed_at ? new Date(shift.closed_at).getTime() : nowMs
        const durationMin =
            Number.isFinite(openedMs) && Number.isFinite(closedMs) && closedMs >= openedMs
                ? Math.round((closedMs - openedMs) / 60000)
                : 0
        totalDurationMinutes += durationMin

        const d = Number.isFinite(openedMs) ? new Date(openedMs) : new Date()
        const yyyy = d.getFullYear()
        const mm = String(d.getMonth() + 1).padStart(2, '0')
        const dd = String(d.getDate()).padStart(2, '0')
        const dateKey = `${yyyy}-${mm}-${dd}`
        const dateLabel = `${dd}/${mm}/${yyyy}`

        const st = shiftStatsMap.get(shift.id) || { out_kg: 0, in_kg: 0, out_count: 0, in_count: 0 }
        const shiftItem: PlanDailyShiftBreakdown = {
            shift_id: shift.id,
            shift_name: shift.job_name,
            status: shift.status,
            opened_at: shift.opened_at,
            closed_at: shift.closed_at,
            duration_minutes: durationMin,
            out_kg: st.out_kg,
            in_kg: st.in_kg,
            out_count: st.out_count,
            in_count: st.in_count,
        }

        const day = dailyMap.get(dateKey)
        if (!day) {
            dailyMap.set(dateKey, {
                date_key: dateKey,
                date_label: dateLabel,
                shifts: [shiftItem],
                out_kg: st.out_kg,
                in_kg: st.in_kg,
                out_count: st.out_count,
                in_count: st.in_count,
                duration_minutes: durationMin,
            })
        } else {
            day.shifts.push(shiftItem)
            day.out_kg = Number((day.out_kg + st.out_kg).toFixed(3))
            day.in_kg = Number((day.in_kg + st.in_kg).toFixed(3))
            day.out_count += st.out_count
            day.in_count += st.in_count
            day.duration_minutes += durationMin
        }
    }

    const dailyBreakdown = Array.from(dailyMap.values()).sort((a, b) =>
        b.date_key.localeCompare(a.date_key)
    )

    return {
        entries: allEntries,
        productSummaries: Array.from(summaryMap.values()),
        dailyBreakdown,
        totalOutKg,
        totalInKg,
        totalOutCount,
        totalInCount,
        totalPrepOrderedKg,
        totalPrepReadyKg,
        totalPrepOrderedCount,
        totalPrepReadyCount,
        totalDurationMinutes,
    }
}

export async function deleteSimplePlan(planId: string, systemCode: string): Promise<void> {
    const { error } = await (supabase as any)
        .from('simple_production_plans')
        .delete()
        .eq('id', planId)
        .eq('system_code', systemCode)

    if (error) throw error
}
