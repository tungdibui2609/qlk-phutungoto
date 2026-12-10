import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { Database } from '@/lib/database.types'
import { getServerSupabaseUrl, AUTH_COOKIE_NAME } from '@/lib/supabaseUrl'
import { SUPER_ADMIN_EMAIL } from '@/lib/constants'
import { canonicalizeUnit, isKg, formatUnitWeight } from '@/lib/unitConversion'
import { normalizeAccountingSystemCode } from '@/lib/accountingPeriodUtils'

export const dynamic = 'force-dynamic'

function createServiceClient() {
    return createClient<Database>(
        getServerSupabaseUrl(),
        process.env.SUPABASE_SERVICE_ROLE_KEY!
    )
}

async function getAuthenticatedUserContext(req: NextRequest) {
    const cookieStore = await cookies()
    const authHeader = req.headers.get('Authorization')

    const authClient = createServerClient<Database>(
        getServerSupabaseUrl(),
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookieOptions: { name: AUTH_COOKIE_NAME },
            cookies: {
                getAll() {
                    return cookieStore.getAll()
                },
                setAll(cookiesToSet) {
                    try {
                        cookiesToSet.forEach(({ name, value, options }) =>
                            cookieStore.set(name, value, options)
                        )
                    } catch {}
                },
            },
            global: {
                headers: authHeader ? { Authorization: authHeader } : {},
            },
        }
    )

    const { data: { user } } = await authClient.auth.getUser()
    if (!user) return null

    const service = createServiceClient()
    const { data: profile } = await (service.from('user_profiles') as any)
        .select('id, full_name, email, company_id, account_level, permissions, roles(code, name)')
        .eq('id', user.id)
        .single()

    const email = profile?.email || user.email || ''
    const accountLevel = profile?.account_level ?? null
    const roleCode = (profile?.roles?.code || '').toUpperCase()
    const permissions: string[] = Array.isArray(profile?.permissions) ? profile.permissions : []

    const isAdmin =
        email === SUPER_ADMIN_EMAIL ||
        accountLevel === 1 ||
        accountLevel === 2 ||
        roleCode === 'ADMIN' ||
        roleCode === 'SUPER_ADMIN' ||
        permissions.includes('accounting_period.manage')

    return {
        user,
        companyId: profile?.company_id || null,
        isAdmin,
    }
}

export async function GET(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const authCtx = await getAuthenticatedUserContext(req)
        if (!authCtx) {
            return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 })
        }

        const { id: periodId } = await context.params
        if (!periodId) {
            return NextResponse.json({ ok: false, error: 'Thiếu ID kỳ khóa sổ' }, { status: 400 })
        }

        const service = createServiceClient()

        let periodQ = (service.from('accounting_periods') as any)
            .select('*')
            .eq('id', periodId)
        if (authCtx.companyId) {
            periodQ = periodQ.eq('company_id', authCtx.companyId)
        }
        const { data: period, error: periodErr } = await periodQ.single()
        if (periodErr || !period) {
            return NextResponse.json({ ok: false, error: 'Không tìm thấy kỳ khóa sổ' }, { status: 404 })
        }

        const sysCode = normalizeAccountingSystemCode(period.system_code)

        // Phân trang đọc toàn bộ snapshot của kỳ
        const PAGE_SIZE = 1000
        let snapshots: any[] = []
        let fromIdx = 0
        while (true) {
            const { data, error } = await (service.from('accounting_period_snapshots') as any)
                .select('id, period_id, warehouse_name, product_id, unit, unit_canonical, category_id, category_name, tag, closing_quantity, lot_breakdown')
                .eq('period_id', periodId)
                .order('id', { ascending: true })
                .range(fromIdx, fromIdx + PAGE_SIZE - 1)
            if (error) throw error
            if (!data || data.length === 0) break
            snapshots = snapshots.concat(data)
            if (data.length < PAGE_SIZE) break
            fromIdx += PAGE_SIZE
        }

        // Tải danh sách danh mục, mã phụ, đơn vị, chi nhánh và toàn bộ sản phẩm của phân hệ kho này (phân trang)
        let branchesQ = (service.from('branches') as any)
            .select('id, name, is_default')
            .order('is_default', { ascending: false })
            .order('name', { ascending: true })
        if (period.company_id) {
            branchesQ = branchesQ.eq('company_id', period.company_id)
        }

        const [catRes, tagsRes, unitsRes, branchesRes] = await Promise.all([
            (service.from('categories') as any)
                .select('id, name')
                .eq('system_type', sysCode)
                .order('name', { ascending: true }),
            (service.from('master_tags') as any)
                .select('name, append_to_product_name')
                .eq('system_code', sysCode)
                .order('append_to_product_name', { ascending: false })
                .order('name', { ascending: true }),
            (service.from('units') as any)
                .select('id, name')
                .eq('is_active', true)
                .or(`system_code.eq.${sysCode},system_code.is.null`)
                .order('name', { ascending: true }),
            branchesQ,
        ])

        // Tải toàn bộ sản phẩm của phân hệ (cô lập theo system_type & company_id)
        let systemProducts: any[] = []
        let prodFrom = 0
        while (true) {
            let prodQ = (service.from('products') as any)
                .select('id, sku, name, unit, weight_kg, category_id, aliases, internal_code, internal_name')
                .eq('system_type', sysCode)
                .order('sku', { ascending: true })
                .range(prodFrom, prodFrom + PAGE_SIZE - 1)
            if (period.company_id) {
                prodQ = prodQ.eq('company_id', period.company_id)
            }
            const { data, error } = await prodQ
            if (error) throw error
            if (!data || data.length === 0) break
            systemProducts = systemProducts.concat(data)
            if (data.length < PAGE_SIZE) break
            prodFrom += PAGE_SIZE
        }

        const productsMap = new Map<string, {
            id: string
            sku: string
            name: string
            unit: string
            weight_kg: number
            category_id: string | null
            aliases: string | null
            internal_code: string | null
            internal_name: string | null
        }>()
        systemProducts.forEach((p: any) => {
            productsMap.set(p.id, {
                id: p.id,
                sku: p.sku || '',
                name: p.name || '',
                unit: p.unit || '',
                weight_kg: Number(p.weight_kg || 0),
                category_id: p.category_id || null,
                aliases: p.aliases || null,
                internal_code: p.internal_code || null,
                internal_name: p.internal_name || null,
            })
        })

        // Đảm bảo các product_id đã có trong snapshot nhưng không thuộc truy vấn trên vẫn được tải đầy đủ
        const missingSnapshotProductIds = Array.from(
            new Set(snapshots.map(s => s.product_id).filter(Boolean))
        ).filter(id => !productsMap.has(id))

        if (missingSnapshotProductIds.length > 0) {
            for (let i = 0; i < missingSnapshotProductIds.length; i += 500) {
                const chunk = missingSnapshotProductIds.slice(i, i + 500)
                const { data: prods } = await (service.from('products') as any)
                    .select('id, sku, name, unit, weight_kg, category_id, aliases, internal_code, internal_name')
                    .in('id', chunk)
                ;(prods || []).forEach((p: any) => {
                    productsMap.set(p.id, {
                        id: p.id,
                        sku: p.sku || '',
                        name: p.name || '',
                        unit: p.unit || '',
                        weight_kg: Number(p.weight_kg || 0),
                        category_id: p.category_id || null,
                        aliases: p.aliases || null,
                        internal_code: p.internal_code || null,
                        internal_name: p.internal_name || null,
                    })
                })
            }
        }

        // Tải product_units cho toàn bộ sản phẩm liên quan
        const allProductIds = Array.from(productsMap.keys())
        const prodUnitsByProduct = new Map<string, Array<{ unit_id: string; conversion_rate: number }>>()
        if (allProductIds.length > 0) {
            for (let i = 0; i < allProductIds.length; i += 500) {
                const chunk = allProductIds.slice(i, i + 500)
                const { data: pUnits } = await (service.from('product_units') as any)
                    .select('product_id, unit_id, conversion_rate')
                    .in('product_id', chunk)
                ;(pUnits || []).forEach((pu: any) => {
                    if (!prodUnitsByProduct.has(pu.product_id)) prodUnitsByProduct.set(pu.product_id, [])
                    prodUnitsByProduct.get(pu.product_id)!.push({
                        unit_id: pu.unit_id,
                        conversion_rate: Number(pu.conversion_rate || 1),
                    })
                })
            }
        }

        const unitIdToName = new Map<string, string>()
        const allUnitNames: string[] = []
        ;(unitsRes.data || []).forEach((u: any) => {
            if (u.id && u.name) {
                unitIdToName.set(u.id, u.name)
                if (!allUnitNames.includes(u.name)) allUnitNames.push(u.name)
            }
        })

        const buildProductAvailableUnits = (productId: string, currentUnit?: string | null) => {
            const p = productsMap.get(productId)
            const baseUnit = p?.unit || ''
            const baseWeight = p?.weight_kg && p.weight_kg > 0 ? p.weight_kg : (isKg(baseUnit) ? 1 : 0)
            const unitOptions = new Set<string>()
            if (currentUnit) unitOptions.add(currentUnit)
            if (baseUnit) unitOptions.add(formatUnitWeight(baseUnit, baseWeight))
            const pUnits = prodUnitsByProduct.get(productId) || []
            pUnits.forEach(pu => {
                const uName = unitIdToName.get(pu.unit_id)
                if (!uName) return
                const w = (pu.conversion_rate || 1) * baseWeight
                unitOptions.add(formatUnitWeight(uName, w))
            })
            return Array.from(unitOptions)
        }

        const rows = snapshots
            .map(s => {
                const p = productsMap.get(s.product_id)
                return {
                    id: s.id,
                    warehouse_name: s.warehouse_name || '',
                    product_id: s.product_id,
                    sku: p?.sku || '',
                    product_name: p?.name || '',
                    unit: s.unit || p?.unit || '',
                    available_units: buildProductAvailableUnits(s.product_id, s.unit),
                    category_id: s.category_id || null,
                    category_name: s.category_name || null,
                    tag: s.tag || null,
                    closing_quantity: Number(s.closing_quantity || 0),
                }
            })
            .sort((a, b) =>
                (a.category_name || 'zzz').localeCompare(b.category_name || 'zzz', 'vi') ||
                a.sku.localeCompare(b.sku) ||
                (a.tag || '').localeCompare(b.tag || '')
            )

        const productOptions = systemProducts.map((p: any) => {
            const availUnits = buildProductAvailableUnits(p.id)
            return {
                id: p.id,
                sku: p.sku || '',
                name: p.name || '',
                unit: availUnits[0] || p.unit || 'Kg',
                category_id: p.category_id || null,
                aliases: p.aliases || null,
                internal_code: p.internal_code || null,
                internal_name: p.internal_name || null,
                available_units: availUnits,
            }
        })

        const warehouseSet = new Set<string>()
        ;(branchesRes.data || []).forEach((b: any) => {
            if (b?.name) warehouseSet.add(b.name)
        })
        snapshots.forEach(s => {
            if (s.warehouse_name) warehouseSet.add(s.warehouse_name)
        })
        const warehouses = Array.from(warehouseSet)
        const defaultWarehouse =
            (branchesRes.data || []).find((b: any) => b?.is_default)?.name ||
            snapshots[0]?.warehouse_name ||
            warehouses[0] ||
            'Kho mặc định'

        return NextResponse.json({
            ok: true,
            period,
            rows,
            categories: catRes.data || [],
            masterTags: tagsRes.data || [],
            allUnits: allUnitNames,
            products: productOptions,
            warehouses,
            defaultWarehouse,
            canManage: authCtx.isAdmin,
        })
    } catch (error: any) {
        return NextResponse.json({ ok: false, error: error.message || 'Lỗi tải dữ liệu kỳ khóa sổ' }, { status: 500 })
    }
}

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const authCtx = await getAuthenticatedUserContext(req)
        if (!authCtx) {
            return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 })
        }
        if (!authCtx.isAdmin) {
            return NextResponse.json({ ok: false, error: 'Chỉ Quản trị viên mới có quyền chỉnh sửa dữ liệu kỳ khóa sổ.' }, { status: 403 })
        }

        const { id: periodId } = await context.params
        const body = await req.json()
        const updatedRows: Array<{
            id: string
            category_id?: string | null
            category_name?: string | null
            tag?: string | null
            unit?: string
            closing_quantity: number
        }> = Array.isArray(body.updatedRows) ? body.updatedRows : []

        const insertedRows: Array<{
            warehouse_name: string
            product_id: string
            unit: string
            category_id?: string | null
            category_name?: string | null
            tag?: string | null
            closing_quantity: number
        }> = Array.isArray(body.insertedRows) ? body.insertedRows : []

        const deletedIds: string[] = Array.isArray(body.deletedIds) ? body.deletedIds : []

        const service = createServiceClient()

        let periodQ = (service.from('accounting_periods') as any)
            .select('id, company_id, system_code')
            .eq('id', periodId)
        if (authCtx.companyId) {
            periodQ = periodQ.eq('company_id', authCtx.companyId)
        }
        const { data: period, error: periodErr } = await periodQ.single()
        if (periodErr || !period) {
            return NextResponse.json({ ok: false, error: 'Không tìm thấy kỳ khóa sổ' }, { status: 404 })
        }

        // 1. Xóa các dòng bị đánh dấu xóa
        if (deletedIds.length > 0) {
            const { error: delErr } = await (service.from('accounting_period_snapshots') as any)
                .delete()
                .eq('period_id', periodId)
                .in('id', deletedIds)
            if (delErr) throw delErr
        }

        // 2. Cập nhật các dòng đã chỉnh sửa
        for (const r of updatedRows) {
            const qty = Math.round((Number(r.closing_quantity || 0) + Number.EPSILON) * 10000) / 10000
            const cleanTag = r.tag && String(r.tag).trim() ? String(r.tag).trim().toUpperCase() : null
            const patchPayload: any = {
                category_id: r.category_id || null,
                category_name: r.category_name || null,
                tag: cleanTag,
                closing_quantity: qty,
            }
            if (r.unit !== undefined) {
                patchPayload.unit = r.unit
                patchPayload.unit_canonical = canonicalizeUnit(r.unit)
            }
            const { error: updErr } = await (service.from('accounting_period_snapshots') as any)
                .update(patchPayload)
                .eq('id', r.id)
                .eq('period_id', periodId)
            if (updErr) throw updErr
        }

        // 3. Thêm các dòng mới (khi tách dòng hoặc thêm dòng)
        if (insertedRows.length > 0) {
            const toInsert = insertedRows.map(r => {
                const qty = Math.round((Number(r.closing_quantity || 0) + Number.EPSILON) * 10000) / 10000
                const cleanTag = r.tag && String(r.tag).trim() ? String(r.tag).trim().toUpperCase() : null
                return {
                    period_id: periodId,
                    company_id: period.company_id,
                    system_code: period.system_code,
                    warehouse_name: r.warehouse_name || 'Kho mặc định',
                    product_id: r.product_id,
                    unit: r.unit || 'Kg',
                    unit_canonical: canonicalizeUnit(r.unit || 'Kg'),
                    category_id: r.category_id || null,
                    category_name: r.category_name || null,
                    tag: cleanTag,
                    closing_quantity: qty,
                    lot_breakdown: [],
                }
            })
            const { error: insErr } = await (service.from('accounting_period_snapshots') as any)
                .insert(toInsert)
            if (insErr) throw insErr
        }

        // 4. Cập nhật lại tổng số dòng snapshot_count trên kỳ khóa sổ
        const { count: newCount } = await (service.from('accounting_period_snapshots') as any)
            .select('id', { count: 'exact', head: true })
            .eq('period_id', periodId)

        await (service.from('accounting_periods') as any)
            .update({ snapshot_count: newCount ?? 0 })
            .eq('id', periodId)

        return NextResponse.json({
            ok: true,
            snapshotCount: newCount ?? 0,
        })
    } catch (error: any) {
        return NextResponse.json({ ok: false, error: error.message || 'Lỗi lưu chỉnh sửa dữ liệu kỳ khóa sổ' }, { status: 500 })
    }
}
