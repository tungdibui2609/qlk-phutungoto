import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { Database } from '@/lib/database.types'
import { getServerSupabaseUrl, AUTH_COOKIE_NAME } from '@/lib/supabaseUrl'
import { SUPER_ADMIN_EMAIL } from '@/lib/constants'
import { canonicalizeUnit, normalizeUnit, isKg } from '@/lib/unitConversion'
import { normalizeAccountingSystemCode, formatDateVN } from '@/lib/accountingPeriodUtils'
import { fetchAffixTagSet, resolveDisplayProductName, buildAffixedGroupKey, getMatchedAffixTags } from '@/lib/productNameResolver'

export const dynamic = 'force-dynamic'

const normalizeWarehouseName = (name: string) => {
    if (!name) return ''
    return name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/[^a-zA-Z0-9]/g, '')
        .toLowerCase()
}

const extractBatchLotFromOrderNote = (note?: string | null): string => {
    if (!note) return ''
    const m = note.match(/Lô:\s*([^•\]]+)/i)
    return m ? m[1].trim() : ''
}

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
        profile,
        userId: user.id,
        fullName: profile?.full_name || email || 'Admin',
        companyId: profile?.company_id || null,
        isAdmin,
    }
}

export async function GET(req: NextRequest) {
    try {
        const authCtx = await getAuthenticatedUserContext(req)
        if (!authCtx) {
            return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 })
        }

        const { searchParams } = new URL(req.url)
        const systemType = searchParams.get('systemType') || 'KHO_DONG_LANH'
        const systemCode = normalizeAccountingSystemCode(systemType)

        const service = createServiceClient()
        let query = (service.from('accounting_periods') as any)
            .select('*')
            .eq('system_code', systemCode)
            .order('closing_date', { ascending: false })
            .order('created_at', { ascending: false })

        if (authCtx.companyId) {
            query = query.eq('company_id', authCtx.companyId)
        }

        const { data: periods, error } = await query
        if (error) {
            // Nếu bảng chưa được migrate, trả về rỗng an toàn thay vì crash trang
            if (error.code === '42P01' || error.message?.includes('does not exist')) {
                return NextResponse.json({
                    ok: true,
                    periods: [],
                    activePeriod: null,
                    activeLockDate: null,
                    migrationMissing: true,
                })
            }
            throw error
        }

        const list = (periods || []) as any[]
        const activePeriod = list.find(p => p.status === 'locked') || null

        return NextResponse.json({
            ok: true,
            periods: list,
            activePeriod,
            activeLockDate: activePeriod?.closing_date || null,
            canManage: authCtx.isAdmin,
        })
    } catch (error: any) {
        return NextResponse.json({ ok: false, error: error.message || 'Lỗi tải kỳ khóa sổ' }, { status: 500 })
    }
}

export async function POST(req: NextRequest) {
    try {
        const authCtx = await getAuthenticatedUserContext(req)
        if (!authCtx) {
            return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 })
        }
        if (!authCtx.isAdmin) {
            return NextResponse.json({ ok: false, error: 'Chỉ Quản trị viên (Admin) mới có quyền khóa sổ & chốt tồn đầu kỳ.' }, { status: 403 })
        }

        const body = await req.json()
        const systemCode = normalizeAccountingSystemCode(body.systemType || body.systemCode)
        const closingDate: string = (body.closingDate || '').trim()
        const mode: 'auto' | 'manual_excel' = body.mode === 'manual_excel' ? 'manual_excel' : 'auto'
        const validateOnly: boolean = Boolean(body.validateOnly)
        const manualRows: Array<{
            rowIndex?: number
            warehouseName: string
            sku: string
            unit?: string
            categoryName?: string
            quantity: number
            lotCode?: string
            tag?: string
            productName?: string
        }> = Array.isArray(body.manualRows) ? body.manualRows : []
        const name: string = (body.name || '').trim() || `Chốt sổ đến ${formatDateVN(closingDate)}`
        const rawNote: string | null = body.note ? String(body.note).trim() : null
        const note: string | null = mode === 'manual_excel'
            ? (rawNote ? `[Nạp Excel] ${rawNote}` : '[Nạp tồn chuẩn từ Excel]')
            : rawNote
        const forceConfirm: boolean = Boolean(body.forceConfirm)

        if (!validateOnly && !/^\d{4}-\d{2}-\d{2}$/.test(closingDate)) {
            return NextResponse.json({ ok: false, error: 'Ngày khóa sổ không hợp lệ (định dạng YYYY-MM-DD).' }, { status: 400 })
        }

        const service = createServiceClient()

        // Helper phân trang đọc bảng danh mục
        const PAGE_SIZE = 1000
        const fetchAllPaged = async (tableName: string, select = '*') => {
            let all: any[] = []
            let fromIdx = 0
            while (true) {
                const { data, error } = await (service.from(tableName as any) as any)
                    .select(select)
                    .order('id', { ascending: true })
                    .range(fromIdx, fromIdx + PAGE_SIZE - 1)
                if (error) throw error
                if (!data || data.length === 0) break
                all = all.concat(data)
                if (data.length < PAGE_SIZE) break
                fromIdx += PAGE_SIZE
            }
            return all
        }

        // Nhánh đối chiếu / nạp tồn chuẩn từ Excel
        let manualSnapshotRows: any[] | null = null
        if (mode === 'manual_excel') {
            if (manualRows.length === 0) {
                return NextResponse.json({ ok: false, error: 'File Excel không có dòng dữ liệu nào để nạp.' }, { status: 400 })
            }

            const [productsData, unitsData, prodUnitsData, categoriesData, branchesData, affixTagSet] = await Promise.all([
                fetchAllPaged('products', 'id, sku, internal_code, name, unit, category_id, system_code, system_type'),
                fetchAllPaged('units', 'id, name'),
                fetchAllPaged('product_units', 'product_id, unit_id, conversion_rate'),
                fetchAllPaged('categories', 'id, name, system_type'),
                fetchAllPaged('branches', 'id, name, is_default'),
                fetchAffixTagSet(service, systemCode),
            ])
            const sortedAffixTags = Array.from(affixTagSet).sort((a, b) => b.length - a.length)

            const defaultBranchName = branchesData.find((b: any) => b.is_default)?.name || branchesData[0]?.name || 'Kho mặc định'
            const branchNormMap = new Map<string, string>()
            branchesData.forEach((b: any) => {
                if (b.name) branchNormMap.set(normalizeWarehouseName(b.name), b.name)
            })

            const skuMap = new Map<string, any>()
            const sysProducts = productsData.filter((p: any) =>
                !p.system_code && !p.system_type
                    ? true
                    : normalizeAccountingSystemCode(p.system_code || p.system_type) === systemCode
            )
            // Ưu tiên sản phẩm thuộc phân hệ đang chọn trước, rồi fallback toàn bộ
            const addProductToMap = (p: any) => {
                const kSku = (p.sku || '').trim().toLowerCase()
                if (kSku && !skuMap.has(kSku)) skuMap.set(kSku, p)
                const kInt = (p.internal_code || '').trim().toLowerCase()
                if (kInt && !skuMap.has(kInt)) skuMap.set(kInt, p)
            }
            sysProducts.forEach(addProductToMap)
            productsData.forEach(addProductToMap)

            const catByName = new Map<string, { id: string; name: string }>()
            const catById = new Map<string, string>()
            categoriesData.forEach((c: any) => {
                catById.set(c.id, c.name)
                const norm = normalizeWarehouseName(c.name)
                if (!catByName.has(norm) || normalizeAccountingSystemCode(c.system_type) === systemCode) {
                    catByName.set(norm, { id: c.id, name: c.name })
                }
            })

            const conversionMap = new Map<string, Map<string, number>>()
            prodUnitsData.forEach((pu: any) => {
                if (!conversionMap.has(pu.product_id)) conversionMap.set(pu.product_id, new Map())
                conversionMap.get(pu.product_id)!.set(pu.unit_id, pu.conversion_rate)
            })

            interface ManualBucket {
                productId: string
                sku: string
                productName: string
                warehouseName: string
                unit: string
                unitCanonical: string
                categoryId: string | null
                categoryName: string | null
                tag: string | null
                balance: number
                lots: Map<string, number>
            }

            const buckets = new Map<string, ManualBucket>()
            const rowErrors: Array<{ rowIndex: number; sku: string; message: string }> = []

            manualRows.forEach((row, idx) => {
                const excelRowNum = row.rowIndex || (idx + 2)
                const skuRaw = (row.sku || '').trim()
                if (!skuRaw) {
                    rowErrors.push({ rowIndex: excelRowNum, sku: '', message: 'Thiếu Mã SP (SKU)' })
                    return
                }
                const prod = skuMap.get(skuRaw.toLowerCase())
                if (!prod) {
                    rowErrors.push({ rowIndex: excelRowNum, sku: skuRaw, message: `Không tìm thấy mã SP "${skuRaw}" trong hệ thống` })
                    return
                }
                const qty = Number(row.quantity)
                if (!Number.isFinite(qty)) {
                    rowErrors.push({ rowIndex: excelRowNum, sku: skuRaw, message: `Số lượng không hợp lệ (${row.quantity})` })
                    return
                }
                if (Math.abs(qty) < 0.0001) return // Bỏ qua dòng = 0

                const rawWh = (row.warehouseName || '').trim()
                const wName = rawWh ? (branchNormMap.get(normalizeWarehouseName(rawWh)) || rawWh) : defaultBranchName
                const wKey = normalizeWarehouseName(wName) || wName

                let unitDisplay = (row.unit || '').trim() || prod.unit || 'Kg'
                const baseUnitName = prod.unit || null
                const isBaseKg = isKg(baseUnitName)
                const normUName = normalizeUnit(unitDisplay)
                const productRates = conversionMap.get(prod.id)
                let rate: number | undefined
                if (productRates) {
                    const matchingUnit = unitsData.find((u: any) => {
                        const n = normalizeUnit(u.name)
                        return (n === normUName || n.replace(/\s*\([^)]*\)/, '').trim() === normUName) && productRates.has(u.id)
                    })
                    if (matchingUnit) rate = productRates.get(matchingUnit.id)
                }
                if (rate && rate > 1 && !unitDisplay.includes('(') && isBaseKg) {
                    unitDisplay = `${unitDisplay} (${rate}kg)`
                }
                const uCanon = canonicalizeUnit(unitDisplay)

                let cid: string | null = prod.category_id || null
                let cName: string | null = cid ? catById.get(cid) || null : null
                if (row.categoryName && row.categoryName.trim()) {
                    const matchedCat = catByName.get(normalizeWarehouseName(row.categoryName))
                    if (matchedCat) {
                        cid = matchedCat.id
                        cName = matchedCat.name
                    } else {
                        rowErrors.push({
                            rowIndex: excelRowNum,
                            sku: skuRaw,
                            message: `Không tìm thấy danh mục "${row.categoryName.trim()}" trong hệ thống`,
                        })
                        return
                    }
                }

                // Xác định Mã phụ (Tag): ưu tiên cột Mã phụ trong Excel; nếu không có thì tự nhận diện hậu tố "(MÃ_PHỤ)" từ Tên sản phẩm (VD file xuất từ Báo cáo tồn kho theo LOT)
                let rawTag = (row.tag || '').trim().toUpperCase()
                if (!rawTag && row.productName) {
                    const pNameUpper = row.productName.trim().toUpperCase()
                    const matchedFromName = sortedAffixTags.find(t => pNameUpper.endsWith(`(${t})`))
                    if (matchedFromName) rawTag = matchedFromName
                }
                const rowTags = rawTag ? rawTag.split(',').map(s => s.trim()).filter(Boolean) : []
                const matchedAffix = getMatchedAffixTags(rowTags, affixTagSet)
                const tagLabel = matchedAffix.length > 0 ? matchedAffix.sort().join(', ') : (rawTag || null)
                const resolvedProdName = resolveDisplayProductName(prod.name, rowTags, affixTagSet)

                const baseKey = `${prod.id}_${wKey}_${uCanon}_${cid || 'null'}`
                const key = buildAffixedGroupKey(baseKey, rowTags, affixTagSet)
                if (!buckets.has(key)) {
                    buckets.set(key, {
                        productId: prod.id,
                        sku: prod.sku,
                        productName: resolvedProdName,
                        warehouseName: wName,
                        unit: unitDisplay,
                        unitCanonical: uCanon,
                        categoryId: cid,
                        categoryName: cName,
                        tag: tagLabel,
                        balance: 0,
                        lots: new Map(),
                    })
                }
                const b = buckets.get(key)!
                b.balance += qty

                const lotCode = (row.lotCode || '').trim()
                const lotKey = lotCode || '__NO_LOT__'
                b.lots.set(lotKey, (b.lots.get(lotKey) || 0) + qty)
            })

            const previewItems: any[] = []
            manualSnapshotRows = []
            buckets.forEach((b) => {
                const roundedBal = Math.round((b.balance + Number.EPSILON) * 10000) / 10000
                const lotBreakdown: Array<{ lotCode: string; balance: number }> = []
                let hasRealLot = false
                b.lots.forEach((lBal, lKey) => {
                    const rLot = Math.round((lBal + Number.EPSILON) * 10000) / 10000
                    if (Math.abs(rLot) >= 0.0001) {
                        const code = lKey === '__NO_LOT__' ? '' : lKey
                        if (code) hasRealLot = true
                        lotBreakdown.push({ lotCode: code, balance: rLot })
                    }
                })
                if (Math.abs(roundedBal) < 0.0001 && lotBreakdown.length === 0) return

                manualSnapshotRows!.push({
                    company_id: authCtx.companyId,
                    system_code: systemCode,
                    warehouse_name: b.warehouseName,
                    product_id: b.productId,
                    unit: b.unit,
                    unit_canonical: b.unitCanonical,
                    category_id: b.categoryId,
                    category_name: b.categoryName,
                    tag: b.tag,
                    closing_quantity: roundedBal,
                    lot_breakdown: hasRealLot ? lotBreakdown : [],
                })
                previewItems.push({
                    warehouseName: b.warehouseName,
                    sku: b.sku,
                    productName: b.productName,
                    categoryName: b.categoryName,
                    tag: b.tag,
                    unit: b.unit,
                    quantity: roundedBal,
                    lotCount: hasRealLot ? lotBreakdown.length : 0,
                })
            })

            if (validateOnly) {
                return NextResponse.json({
                    ok: rowErrors.length === 0,
                    validCount: previewItems.length,
                    totalQty: Math.round((previewItems.reduce((s, r) => s + r.quantity, 0) + Number.EPSILON) * 1000) / 1000,
                    previewItems: previewItems.slice(0, 100),
                    errors: rowErrors,
                })
            }

            if (rowErrors.length > 0) {
                return NextResponse.json({
                    ok: false,
                    error: `Có ${rowErrors.length} dòng lỗi trong file Excel (dòng đầu tiên: dòng ${rowErrors[0].rowIndex} - ${rowErrors[0].message}). Vui lòng sửa trước khi khóa sổ.`,
                    errors: rowErrors,
                }, { status: 400 })
            }
        }

        // 1. Kiểm tra kỳ khóa gần nhất
        let existingQuery = (service.from('accounting_periods') as any)
            .select('*')
            .eq('system_code', systemCode)
            .eq('status', 'locked')
            .order('closing_date', { ascending: false })
            .limit(1)
        if (authCtx.companyId) {
            existingQuery = existingQuery.eq('company_id', authCtx.companyId)
        }
        const { data: prevLockedList, error: prevErr } = await existingQuery
        if (prevErr) throw prevErr

        const prevLocked = prevLockedList?.[0] || null
        if (prevLocked && prevLocked.closing_date >= closingDate) {
            return NextResponse.json({
                ok: false,
                error: `Phân hệ đã khóa sổ đến ngày ${formatDateVN(prevLocked.closing_date)}. Ngày khóa mới phải lớn hơn ngày này.`,
            }, { status: 400 })
        }

        // Mốc kết thúc ngày khóa sổ theo giờ Việt Nam (UTC+7)
        const closingEndIso = `${closingDate}T23:59:59.999+07:00`
        const prevClosingEndIso = prevLocked ? `${prevLocked.closing_date}T23:59:59.999+07:00` : null

        // 2. Kiểm tra phiếu Pending (chưa duyệt) trong khoảng <= closingDate
        if (!forceConfirm) {
            let inPendingQ = (service.from('inbound_orders') as any)
                .select('id', { count: 'exact', head: true })
                .eq('system_code', systemCode)
                .neq('status', 'Completed')
                .neq('status', 'Cancelled')
                .lte('created_at', closingEndIso)
            let outPendingQ = (service.from('outbound_orders') as any)
                .select('id', { count: 'exact', head: true })
                .eq('system_code', systemCode)
                .neq('status', 'Completed')
                .neq('status', 'Cancelled')
                .lte('created_at', closingEndIso)

            if (prevClosingEndIso) {
                inPendingQ = inPendingQ.gt('created_at', prevClosingEndIso)
                outPendingQ = outPendingQ.gt('created_at', prevClosingEndIso)
            }

            const [inPendRes, outPendRes] = await Promise.all([inPendingQ, outPendingQ])
            const pendingInbound = inPendRes.count || 0
            const pendingOutbound = outPendRes.count || 0

            if (pendingInbound > 0 || pendingOutbound > 0) {
                return NextResponse.json({
                    ok: false,
                    requireConfirm: true,
                    pendingInbound,
                    pendingOutbound,
                    error: `Còn ${pendingInbound} phiếu nhập và ${pendingOutbound} phiếu xuất chưa duyệt (Pending) có ngày ≤ ${formatDateVN(closingDate)}. Bạn nên duyệt hoặc hủy trước khi khóa sổ.`,
                }, { status: 409 })
            }
        }

        // 3. Tính tồn cuối tại thời điểm closingDate (chế độ tự động) hoặc dùng bộ số đã nạp từ Excel
        let snapshotRowsToInsert: any[] = []

        if (mode === 'manual_excel' && manualSnapshotRows) {
            snapshotRowsToInsert = manualSnapshotRows
        } else {
            const fetchOrderItems = async (tableName: 'inbound_order_items' | 'outbound_order_items') => {
            const orderRelation = tableName === 'inbound_order_items' ? 'inbound_orders' : 'outbound_orders'
            let all: any[] = []
            let fromIdx = 0
            while (true) {
                let q = (service.from(tableName as any) as any)
                    .select(`
                        product_id,
                        unit,
                        quantity,
                        category_id,
                        tag,
                        note,
                        order:${orderRelation}!inner (
                            warehouse_name,
                            created_at,
                            status,
                            system_code
                        )
                    `)
                    .eq('order.status', 'Completed')
                    .eq('order.system_code', systemCode)
                    .lte('order.created_at', closingEndIso)
                    .order('id', { ascending: true })
                    .range(fromIdx, fromIdx + PAGE_SIZE - 1)

                if (prevClosingEndIso) {
                    q = q.gt('order.created_at', prevClosingEndIso)
                }

                const { data, error } = await q
                if (error) throw error
                if (!data || data.length === 0) break
                all = all.concat(data)
                if (data.length < PAGE_SIZE) break
                fromIdx += PAGE_SIZE
            }
            return all
        }

        const [inboundItems, outboundItems, productsData, unitsData, prodUnitsData, categoriesData, prevSnapshots, affixTagSet] = await Promise.all([
            fetchOrderItems('inbound_order_items'),
            fetchOrderItems('outbound_order_items'),
            fetchAllPaged('products', 'id, sku, name, unit, category_id'),
            fetchAllPaged('units', 'id, name'),
            fetchAllPaged('product_units', 'product_id, unit_id, conversion_rate'),
            fetchAllPaged('categories', 'id, name'),
            prevLocked
                ? (async () => {
                    let all: any[] = []
                    let fromIdx = 0
                    while (true) {
                        const { data, error } = await (service.from('accounting_period_snapshots') as any)
                            .select('*')
                            .eq('period_id', prevLocked.id)
                            .order('id', { ascending: true })
                            .range(fromIdx, fromIdx + PAGE_SIZE - 1)
                        if (error) throw error
                        if (!data || data.length === 0) break
                        all = all.concat(data)
                        if (data.length < PAGE_SIZE) break
                        fromIdx += PAGE_SIZE
                    }
                    return all
                })()
                : Promise.resolve([]),
            fetchAffixTagSet(service, systemCode),
        ])

        const productMap = new Map<string, any>()
        productsData.forEach((p: any) => productMap.set(p.id, p))

        const categoryMap = new Map<string, string>()
        categoriesData.forEach((c: any) => categoryMap.set(c.id, c.name))

        const conversionMap = new Map<string, Map<string, number>>()
        prodUnitsData.forEach((pu: any) => {
            if (!conversionMap.has(pu.product_id)) conversionMap.set(pu.product_id, new Map())
            conversionMap.get(pu.product_id)!.set(pu.unit_id, pu.conversion_rate)
        })

        interface SnapshotBucket {
            productId: string
            warehouseName: string
            unit: string
            unitCanonical: string
            categoryId: string | null
            categoryName: string | null
            tag: string | null
            balance: number
            lots: Map<string, number>
        }

        const buckets = new Map<string, SnapshotBucket>()

        // Nạp snapshot kỳ trước làm nền (nếu có)
        for (const snap of prevSnapshots) {
            const wKey = normalizeWarehouseName(snap.warehouse_name) || snap.warehouse_name
            const uCanon = snap.unit_canonical || canonicalizeUnit(snap.unit)
            const snapTags = snap.tag ? String(snap.tag).split(',').map((s: string) => s.trim()).filter(Boolean) : []
            const matched = getMatchedAffixTags(snapTags, affixTagSet)
            const tagLabel = matched.length > 0 ? matched.sort().join(', ') : null
            const baseKey = `${snap.product_id}_${wKey}_${uCanon}_${snap.category_id || 'null'}`
            const key = buildAffixedGroupKey(baseKey, snapTags, affixTagSet)
            const lotsMap = new Map<string, number>()
            if (Array.isArray(snap.lot_breakdown)) {
                for (const lb of snap.lot_breakdown) {
                    const lk = lb.lotCode || '__NO_LOT__'
                    lotsMap.set(lk, (lotsMap.get(lk) || 0) + Number(lb.balance || 0))
                }
            }
            buckets.set(key, {
                productId: snap.product_id,
                warehouseName: snap.warehouse_name,
                unit: snap.unit,
                unitCanonical: uCanon,
                categoryId: snap.category_id || null,
                categoryName: snap.category_name || (snap.category_id ? categoryMap.get(snap.category_id) || null : null),
                tag: tagLabel,
                balance: Number(snap.closing_quantity || 0),
                lots: lotsMap,
            })
        }

        const accumulate = (item: any, sign: 1 | -1) => {
            const pid = item.product_id
            if (!pid) return
            const prod = productMap.get(pid)
            const wName = item.order?.warehouse_name || 'Unknown'
            const wKey = normalizeWarehouseName(wName) || wName
            const uName = item.unit || prod?.unit || ''
            const baseUnitName = prod?.unit || null
            const isBaseKg = isKg(baseUnitName)
            const cid = item.category_id || prod?.category_id || null
            const cName = cid ? categoryMap.get(cid) || null : null

            let unitDisplay = uName
            const normUName = normalizeUnit(uName)
            const productRates = conversionMap.get(pid)
            let rate: number | undefined
            if (productRates) {
                const matchingUnit = unitsData.find((u: any) => {
                    const n = normalizeUnit(u.name)
                    return (n === normUName || n.replace(/\s*\([^)]*\)/, '').trim() === normUName) && productRates.has(u.id)
                })
                if (matchingUnit) rate = productRates.get(matchingUnit.id)
            }
            if (rate && rate > 1 && !unitDisplay.includes('(') && isBaseKg) {
                unitDisplay = `${uName} (${rate}kg)`
            }

            const uCanon = canonicalizeUnit(unitDisplay) || canonicalizeUnit(uName)
            const itemTags = item.tag ? [String(item.tag)] : []
            const matched = getMatchedAffixTags(itemTags, affixTagSet)
            const tagLabel = matched.length > 0 ? matched.sort().join(', ') : null
            const baseKey = `${pid}_${wKey}_${uCanon}_${cid || 'null'}`
            const key = buildAffixedGroupKey(baseKey, itemTags, affixTagSet)
            const qty = Number(item.quantity || 0) * sign

            if (!buckets.has(key)) {
                buckets.set(key, {
                    productId: pid,
                    warehouseName: wName,
                    unit: unitDisplay,
                    unitCanonical: uCanon,
                    categoryId: cid,
                    categoryName: cName,
                    tag: tagLabel,
                    balance: 0,
                    lots: new Map(),
                })
            }
            const b = buckets.get(key)!
            b.balance += qty

            const lotCode = extractBatchLotFromOrderNote(item.note)
            const lotKey = lotCode || '__NO_LOT__'
            b.lots.set(lotKey, (b.lots.get(lotKey) || 0) + qty)
        }

        inboundItems.forEach((it: any) => accumulate(it, 1))
        outboundItems.forEach((it: any) => accumulate(it, -1))

        // Chuẩn bị danh sách snapshot (chỉ lưu dòng còn số dư != 0 hoặc có lot != 0)
        buckets.forEach((b) => {
            const roundedBal = Math.round((b.balance + Number.EPSILON) * 10000) / 10000
            const lotBreakdown: Array<{ lotCode: string; balance: number }> = []
            let hasRealLot = false
            b.lots.forEach((lBal, lKey) => {
                const rLot = Math.round((lBal + Number.EPSILON) * 10000) / 10000
                if (Math.abs(rLot) >= 0.0001) {
                    const code = lKey === '__NO_LOT__' ? '' : lKey
                    if (code) hasRealLot = true
                    lotBreakdown.push({ lotCode: code, balance: rLot })
                }
            })

            if (Math.abs(roundedBal) < 0.0001 && lotBreakdown.length === 0) return

            snapshotRowsToInsert.push({
                company_id: authCtx.companyId,
                system_code: systemCode,
                warehouse_name: b.warehouseName,
                product_id: b.productId,
                unit: b.unit,
                unit_canonical: b.unitCanonical,
                category_id: b.categoryId,
                category_name: b.categoryName,
                tag: b.tag,
                closing_quantity: roundedBal,
                lot_breakdown: hasRealLot ? lotBreakdown : [],
            })
        })
        }

        // 4. Tạo bản ghi kỳ khóa sổ
        const { data: createdPeriod, error: createErr } = await (service.from('accounting_periods') as any)
            .insert({
                company_id: authCtx.companyId,
                system_code: systemCode,
                name,
                closing_date: closingDate,
                status: 'locked',
                note,
                snapshot_count: snapshotRowsToInsert.length,
                locked_by: authCtx.userId,
                locked_by_name: authCtx.fullName,
                locked_at: new Date().toISOString(),
            })
            .select()
            .single()

        if (createErr) throw createErr

        // 5. Ghi snapshot theo batch 500 dòng
        if (snapshotRowsToInsert.length > 0) {
            const withPeriodId = snapshotRowsToInsert.map(r => ({ ...r, period_id: createdPeriod.id }))
            const BATCH = 500
            for (let i = 0; i < withPeriodId.length; i += BATCH) {
                const slice = withPeriodId.slice(i, i + BATCH)
                const { error: snapErr } = await (service.from('accounting_period_snapshots') as any).insert(slice)
                if (snapErr) {
                    // Rollback period nếu lỗi insert snapshot
                    await (service.from('accounting_periods') as any).delete().eq('id', createdPeriod.id)
                    throw snapErr
                }
            }
        }

        // 6. Ghi audit log
        try {
            await (service.from('audit_logs') as any).insert({
                table_name: 'accounting_periods',
                record_id: createdPeriod.id,
                action: 'CREATE',
                new_data: createdPeriod,
                changed_by: authCtx.userId,
                system_code: systemCode,
                company_id: authCtx.companyId,
            })
        } catch {}

        return NextResponse.json({
            ok: true,
            period: createdPeriod,
            snapshotCount: snapshotRowsToInsert.length,
        })
    } catch (error: any) {
        return NextResponse.json({ ok: false, error: error.message || 'Lỗi khóa sổ kỳ kế toán' }, { status: 500 })
    }
}

export async function PATCH(req: NextRequest) {
    try {
        const authCtx = await getAuthenticatedUserContext(req)
        if (!authCtx) {
            return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 })
        }
        if (!authCtx.isAdmin) {
            return NextResponse.json({ ok: false, error: 'Chỉ Quản trị viên (Admin) mới có quyền khóa/mở khóa sổ kế toán.' }, { status: 403 })
        }

        const body = await req.json()
        const action: 'unlock' | 'relock' = body.action === 'relock' ? 'relock' : 'unlock'
        const periodId: string = (body.periodId || '').trim()
        const unlockReason: string = (body.unlockReason || '').trim()
        const forceConfirm: boolean = Boolean(body.forceConfirm)

        if (!periodId) {
            return NextResponse.json({ ok: false, error: 'Thiếu mã kỳ kế toán.' }, { status: 400 })
        }

        const service = createServiceClient()
        const { data: period, error: fetchErr } = await (service.from('accounting_periods') as any)
            .select('*')
            .eq('id', periodId)
            .single()

        if (fetchErr || !period) {
            return NextResponse.json({ ok: false, error: 'Không tìm thấy kỳ khóa sổ.' }, { status: 404 })
        }
        if (authCtx.companyId && period.company_id && period.company_id !== authCtx.companyId) {
            return NextResponse.json({ ok: false, error: 'Không có quyền thao tác trên kỳ khóa sổ của đơn vị khác.' }, { status: 403 })
        }

        if (action === 'relock') {
            if (period.status === 'locked') {
                return NextResponse.json({ ok: false, error: 'Kỳ này hiện đang ở trạng thái khóa sổ.' }, { status: 400 })
            }

            // Không cho khóa lại nếu đang có kỳ khác có ngày khóa >= kỳ này đang ở trạng thái locked
            let conflictQ = (service.from('accounting_periods') as any)
                .select('id, name, closing_date')
                .eq('system_code', period.system_code)
                .eq('status', 'locked')
                .gte('closing_date', period.closing_date)
                .neq('id', periodId)
                .order('closing_date', { ascending: false })
                .limit(1)
            if (period.company_id) {
                conflictQ = conflictQ.eq('company_id', period.company_id)
            }
            const { data: conflictPeriods, error: conflictErr } = await conflictQ
            if (conflictErr) throw conflictErr

            if (conflictPeriods && conflictPeriods.length > 0) {
                const c = conflictPeriods[0]
                return NextResponse.json({
                    ok: false,
                    error: `Không thể khóa lại kỳ này vì đang có kỳ "${c.name}" (≤ ${formatDateVN(c.closing_date)}) đang khóa. Hãy mở khóa kỳ đó trước.`,
                }, { status: 400 })
            }

            // Kiểm tra phiếu Pending (chưa duyệt) trong khoảng từ sau kỳ khóa liền trước đến <= closing_date
            if (!forceConfirm) {
                let prevLockedQ = (service.from('accounting_periods') as any)
                    .select('closing_date')
                    .eq('system_code', period.system_code)
                    .eq('status', 'locked')
                    .lt('closing_date', period.closing_date)
                    .order('closing_date', { ascending: false })
                    .limit(1)
                if (period.company_id) {
                    prevLockedQ = prevLockedQ.eq('company_id', period.company_id)
                }
                const { data: prevLockedList } = await prevLockedQ
                const prevClosingEndIso = prevLockedList?.[0]?.closing_date
                    ? `${prevLockedList[0].closing_date}T23:59:59.999+07:00`
                    : null
                const closingEndIso = `${period.closing_date}T23:59:59.999+07:00`

                let inPendingQ = (service.from('inbound_orders') as any)
                    .select('id', { count: 'exact', head: true })
                    .eq('system_code', period.system_code)
                    .neq('status', 'Completed')
                    .neq('status', 'Cancelled')
                    .lte('created_at', closingEndIso)
                let outPendingQ = (service.from('outbound_orders') as any)
                    .select('id', { count: 'exact', head: true })
                    .eq('system_code', period.system_code)
                    .neq('status', 'Completed')
                    .neq('status', 'Cancelled')
                    .lte('created_at', closingEndIso)

                if (prevClosingEndIso) {
                    inPendingQ = inPendingQ.gt('created_at', prevClosingEndIso)
                    outPendingQ = outPendingQ.gt('created_at', prevClosingEndIso)
                }

                const [inPendRes, outPendRes] = await Promise.all([inPendingQ, outPendingQ])
                const pendingInbound = inPendRes.count || 0
                const pendingOutbound = outPendRes.count || 0

                if (pendingInbound > 0 || pendingOutbound > 0) {
                    return NextResponse.json({
                        ok: false,
                        requireConfirm: true,
                        pendingInbound,
                        pendingOutbound,
                        error: `Còn ${pendingInbound} phiếu nhập và ${pendingOutbound} phiếu xuất chưa duyệt (Pending) có ngày ≤ ${formatDateVN(period.closing_date)}. Bạn nên duyệt hoặc hủy trước khi khóa lại.`,
                    }, { status: 409 })
                }
            }

            const { data: updated, error: updErr } = await (service.from('accounting_periods') as any)
                .update({
                    status: 'locked',
                    locked_by: authCtx.userId,
                    locked_by_name: authCtx.fullName,
                    locked_at: new Date().toISOString(),
                    unlocked_by: null,
                    unlocked_by_name: null,
                    unlocked_at: null,
                    unlock_reason: null,
                })
                .eq('id', periodId)
                .select()
                .single()

            if (updErr) throw updErr

            try {
                await (service.from('audit_logs') as any).insert({
                    table_name: 'accounting_periods',
                    record_id: periodId,
                    action: 'UPDATE',
                    old_data: period,
                    new_data: updated,
                    changed_by: authCtx.userId,
                    system_code: period.system_code,
                    company_id: period.company_id,
                })
            } catch {}

            return NextResponse.json({ ok: true, period: updated })
        }

        // Nhánh mở khóa sổ (mặc định)
        if (unlockReason.length < 5) {
            return NextResponse.json({ ok: false, error: 'Vui lòng nhập lý do mở khóa sổ (ít nhất 5 ký tự) để lưu lịch sử.' }, { status: 400 })
        }
        if (period.status !== 'locked') {
            return NextResponse.json({ ok: false, error: 'Kỳ này đã được mở khóa trước đó.' }, { status: 400 })
        }

        // Chỉ cho mở khóa kỳ mới nhất đang khóa để đảm bảo chuỗi snapshot nhất quán
        let newerQ = (service.from('accounting_periods') as any)
            .select('id, name, closing_date')
            .eq('system_code', period.system_code)
            .eq('status', 'locked')
            .gt('closing_date', period.closing_date)
            .limit(1)
        if (period.company_id) {
            newerQ = newerQ.eq('company_id', period.company_id)
        }
        const { data: newerPeriods } = await newerQ
        if (newerPeriods && newerPeriods.length > 0) {
            return NextResponse.json({
                ok: false,
                error: `Không thể mở khóa kỳ này vì đang có kỳ mới hơn (${newerPeriods[0].name} - ${formatDateVN(newerPeriods[0].closing_date)}) đang khóa. Hãy mở khóa kỳ mới nhất trước.`,
            }, { status: 400 })
        }

        const { data: updated, error: updErr } = await (service.from('accounting_periods') as any)
            .update({
                status: 'unlocked',
                unlocked_by: authCtx.userId,
                unlocked_by_name: authCtx.fullName,
                unlocked_at: new Date().toISOString(),
                unlock_reason: unlockReason,
            })
            .eq('id', periodId)
            .select()
            .single()

        if (updErr) throw updErr

        try {
            await (service.from('audit_logs') as any).insert({
                table_name: 'accounting_periods',
                record_id: periodId,
                action: 'UPDATE',
                old_data: period,
                new_data: updated,
                changed_by: authCtx.userId,
                system_code: period.system_code,
                company_id: period.company_id,
            })
        } catch {}

        return NextResponse.json({ ok: true, period: updated })
    } catch (error: any) {
        return NextResponse.json({ ok: false, error: error.message || 'Lỗi cập nhật trạng thái kỳ khóa sổ' }, { status: 500 })
    }
}
