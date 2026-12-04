import { supabase } from './supabaseClient'

/**
 * Tạo tiền tố viết tắt không dấu từ tên loại phiếu.
 * Ví dụ: "Nhập Mới" -> "NM", "Sản Xuất" -> "SX", "Xuất Bán" -> "XB"
 */
export function getOrderTypePrefix(orderTypeName?: string | null): string {
    if (!orderTypeName) return ''
    const cleaned = orderTypeName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .trim()
    if (!cleaned) return ''
    const words = cleaned.split(/[\s\-_/().,]+/).filter(Boolean)
    if (words.length === 0) return ''
    return words
        .map(w => w.charAt(0).toUpperCase())
        .join('')
        .replace(/[^A-Z0-9]/g, '')
}

export interface GenerateOrderCodeOptions {
    orderTypePrefix?: string | null
    date?: string | Date | null
}

/**
 * Generates an order code following the format:
 * - Mặc định: xxxx/mmyy/A or xxxx/mmyy/B
 * - Khi có tiền tố loại phiếu (VD: NM): NM/xxxx/mmyy/A or XB/xxxx/mmyy/B
 * xxxx: 4-digit sequential number (nhảy đúng STT riêng theo tiền tố & tháng/năm)
 */
export async function generateOrderCode(
    type: 'PNK' | 'PXK' | 'SITE' | 'PROD',
    systemCode?: string,
    options?: GenerateOrderCodeOptions
) {
    const rawDate = options?.date ? new Date(options.date) : new Date()
    const targetDate = isNaN(rawDate.getTime()) ? new Date() : rawDate
    const month = String(targetDate.getMonth() + 1).padStart(2, '0')
    const year = String(targetDate.getFullYear()).slice(-2)
    const mmyy = `${month}${year}`

    let suffix = 'A'
    let tableName = 'inbound_orders'
    let prefix = ''

    if (type === 'PNK') {
        suffix = 'A'
        tableName = 'inbound_orders'
    } else if (type === 'PXK') {
        suffix = 'B'
        tableName = 'outbound_orders'
    } else if (type === 'SITE') {
        suffix = 'S'
        tableName = 'lots'
        prefix = 'SITE-'
    } else if (type === 'PROD') {
        suffix = 'P'
        tableName = 'lots'
        prefix = 'PROD-'
    }

    const cleanTypePrefix = (options?.orderTypePrefix || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')

    // Khi có tiền tố loại phiếu (VD: NM -> NM/0001/1226/A)
    if (cleanTypePrefix && (type === 'PNK' || type === 'PXK')) {
        const pattern = `${cleanTypePrefix}/%/${mmyy}/${suffix}`
        let query = supabase
            .from(tableName as any)
            .select('code')
            .like('code', pattern)
            .order('code', { ascending: false })
            .limit(500)

        if (systemCode) {
            query = query.eq('system_code', systemCode)
        }

        const { data } = await query
        let maxStt = 0

        if (Array.isArray(data) && data.length > 0) {
            for (const row of data as any[]) {
                const c = String(row?.code || '')
                const parts = c.split('/')
                // Format: PREFIX/xxxx/mmyy/suffix -> parts.length === 4, parts[1] là xxxx
                if (parts.length === 4 && parts[0] === cleanTypePrefix && parts[2] === mmyy && parts[3] === suffix) {
                    const num = parseInt(parts[1], 10)
                    if (!isNaN(num) && num > maxStt) {
                        maxStt = num
                    }
                }
            }
        }

        const xxxx = String(maxStt + 1).padStart(4, '0')
        return `${cleanTypePrefix}/${xxxx}/${mmyy}/${suffix}`
    }

    // Logic mặc định cũ: xxxx/mmyy/A hoặc xxxx/mmyy/B (giữ nguyên tương thích ngược 100%)
    const pattern = prefix ? `${prefix}%/${mmyy}/${suffix}` : `%/${mmyy}/${suffix}`

    let query = supabase
        .from(tableName as any)
        .select('code')
        .like('code', pattern)
        .order('code', { ascending: false })
        .limit(200)

    if (systemCode && (type === 'PNK' || type === 'PXK')) {
        query = query.eq('system_code', systemCode)
    }

    const { data } = await query

    let maxStt = 0

    if (data && (data as any[]).length > 0) {
        for (const row of data as any[]) {
            const lastCode = String(row?.code || '')
            const parts = lastCode.split('/')
            // Bỏ qua các mã có tiền tố loại phiếu (4 phần) khi tính STT cho mã mặc định (3 phần)
            if (parts.length !== 3) continue
            const sttPart = prefix ? parts[0].replace(prefix, '') : parts[0]
            const lastStt = parseInt(sttPart, 10)
            if (!isNaN(lastStt) && lastStt > maxStt) {
                maxStt = lastStt
            }
        }
    }

    const xxxx = String(maxStt + 1).padStart(4, '0')
    return `${prefix}${xxxx}/${mmyy}/${suffix}`
}

/**
 * Generates sequential code for Bank orders:
 * xxxx/mmyy/LNK (Inbound / Lệnh Nhập Kho) or xxxx/mmyy/LXK (Outbound / Lệnh Xuất Kho)
 */
export async function generateBankOrderCode(type: 'BANK_INBOUND' | 'BANK_OUTBOUND') {
    const today = new Date()
    const month = String(today.getMonth() + 1).padStart(2, '0')
    const year = String(today.getFullYear()).slice(-2)
    const mmyy = `${month}${year}`

    const suffix = type === 'BANK_INBOUND' ? 'LNK' : 'LXK'
    const tableName = type === 'BANK_INBOUND' ? 'bank_inbound_orders' : 'bank_outbound_orders'
    const pattern = `%/${mmyy}/${suffix}`

    const { data } = await supabase
        .from(tableName as any)
        .select('code')
        .like('code', pattern)
        .order('code', { ascending: false })
        .limit(1)

    let nextStt = 1
    if (data && (data as any[]).length > 0) {
        const lastCode = (data as any[])[0].code
        const parts = lastCode.split('/')
        const lastStt = parseInt(parts[0], 10)
        if (!isNaN(lastStt)) {
            nextStt = lastStt + 1
        }
    }

    const xxxx = String(nextStt).padStart(4, '0')
    return `${xxxx}/${mmyy}/${suffix}`
}
