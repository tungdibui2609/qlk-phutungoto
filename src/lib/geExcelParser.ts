import * as XLSX from 'xlsx'

export interface GeExcelProductRow {
    sku: string
    name: string
    unit: string
    openingQty: number
    inboundQty: number
    outboundQty: number
    closingQty: number
}

export interface ParsedGeExcelReport {
    fileName: string
    sheetName: string
    periodLabel: string | null
    periodStart: string | null // yyyy-MM-dd
    periodEnd: string | null   // yyyy-MM-dd
    items: GeExcelProductRow[]
    skippedGroupRows: number
    totalOpening: number
    totalInbound: number
    totalOutbound: number
    totalClosing: number
}

function normalizeText(val: unknown): string {
    return String(val ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase()
}

function parseExcelNumber(val: unknown): number {
    if (typeof val === 'number') {
        return Number.isFinite(val) ? val : 0
    }
    const raw = String(val ?? '').trim()
    if (!raw) return 0
    // Handle Vietnamese/US formatted numbers safely
    const cleaned = raw.replace(/\s+/g, '')
    // If both comma and dot exist, figure out which is decimal separator
    if (cleaned.includes(',') && cleaned.includes('.')) {
        const lastComma = cleaned.lastIndexOf(',')
        const lastDot = cleaned.lastIndexOf('.')
        if (lastComma > lastDot) {
            const num = parseFloat(cleaned.replace(/\./g, '').replace(',', '.'))
            return Number.isFinite(num) ? num : 0
        }
        const num = parseFloat(cleaned.replace(/,/g, ''))
        return Number.isFinite(num) ? num : 0
    }
    if (cleaned.includes(',')) {
        // e.g. "12,5" vs "1,234"
        const parts = cleaned.split(',')
        if (parts.length === 2 && parts[1].length !== 3) {
            const num = parseFloat(cleaned.replace(',', '.'))
            return Number.isFinite(num) ? num : 0
        }
        const num = parseFloat(cleaned.replace(/,/g, ''))
        return Number.isFinite(num) ? num : 0
    }
    const num = parseFloat(cleaned)
    return Number.isFinite(num) ? num : 0
}

function extractPeriodDates(rows: unknown[][]): {
    periodLabel: string | null
    periodStart: string | null
    periodEnd: string | null
} {
    const maxScan = Math.min(12, rows.length)
    for (let i = 0; i < maxScan; i++) {
        const line = (rows[i] || []).map((c) => String(c ?? '').trim()).filter(Boolean).join(' ')
        if (!line) continue
        // Match: "Từ ngày 01/11/2026 Đến ngày 30/11/2026"
        const m = line.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4}).*?(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/)
        if (m) {
            const d1 = m[1].padStart(2, '0')
            const mo1 = m[2].padStart(2, '0')
            const y1 = m[3]
            const d2 = m[4].padStart(2, '0')
            const mo2 = m[5].padStart(2, '0')
            const y2 = m[6]
            return {
                periodLabel: `${d1}/${mo1}/${y1} – ${d2}/${mo2}/${y2}`,
                periodStart: `${y1}-${mo1}-${d1}`,
                periodEnd: `${y2}-${mo2}-${d2}`,
            }
        }
    }
    return { periodLabel: null, periodStart: null, periodEnd: null }
}

/**
 * Parse file Excel Tổng hợp Nhập - Xuất - Tồn hàng hóa xuất từ ERP GE (.xls / .xlsx)
 * - Tự động nhận diện hàng tiêu đề & vị trí cột
 * - Tự động loại bỏ dòng nhóm cha (ĐVT rỗng) và dòng Tổng cộng để tránh cộng trùng
 */
export function parseGeExcelBuffer(buffer: ArrayBuffer | Uint8Array, fileName = 'ge-report.xls'): ParsedGeExcelReport {
    const wb = XLSX.read(buffer, { type: 'array' })
    if (!wb.SheetNames || wb.SheetNames.length === 0) {
        throw new Error('File Excel không có sheet dữ liệu nào')
    }

    const sheetName = wb.SheetNames[0]
    const ws = wb.Sheets[sheetName]
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' })

    if (!rows || rows.length === 0) {
        throw new Error('Sheet Excel trống, không có dữ liệu để đối chiếu')
    }

    const { periodLabel, periodStart, periodEnd } = extractPeriodDates(rows)

    // Find header row containing MÃ SỐ & SL NHẬP / SL XUẤT
    let headerRowIdx = -1
    let colCode = 0
    let colName = 1
    let colUnit = 2
    let colOpening = 3
    let colInbound = 4
    let colOutbound = 5
    let colClosing = 6

    for (let i = 0; i < Math.min(20, rows.length); i++) {
        const normalizedCells = (rows[i] || []).map(normalizeText)
        const idxCode = normalizedCells.findIndex(
            (c) => c === 'MA SO' || c === 'MA HANG' || c === 'MA VT' || c === 'SKU' || c.startsWith('MA SO')
        )
        const idxIn = normalizedCells.findIndex((c) => c.includes('SL NHAP') || c === 'NHAP')
        const idxOut = normalizedCells.findIndex((c) => c.includes('SL XUAT') || c === 'XUAT')

        if (idxCode !== -1 && (idxIn !== -1 || idxOut !== -1)) {
            headerRowIdx = i
            colCode = idxCode
            const idxName = normalizedCells.findIndex((c) => c.includes('TEN') || c.includes('QUY CACH'))
            const idxUnit = normalizedCells.findIndex((c) => c === 'DVT' || c.includes('DON VI'))
            const idxOpen = normalizedCells.findIndex((c) => c.includes('TON DAU') || c.includes('DAU KY'))
            const idxClose = normalizedCells.findIndex(
                (c, idx) => idx !== idxOpen && (c === 'SL TON' || c.includes('TON CUOI') || c.includes('CUOI KY'))
            )

            if (idxName !== -1) colName = idxName
            if (idxUnit !== -1) colUnit = idxUnit
            if (idxOpen !== -1) colOpening = idxOpen
            if (idxIn !== -1) colInbound = idxIn
            if (idxOut !== -1) colOutbound = idxOut
            if (idxClose !== -1) colClosing = idxClose
            break
        }
    }

    if (headerRowIdx === -1) {
        throw new Error(
            'Không tìm thấy dòng tiêu đề chuẩn của báo cáo GE (cần có cột "MÃ SỐ", "SL NHẬP", "SL XUẤT"). Vui lòng kiểm tra lại file.'
        )
    }

    const bySku = new Map<string, GeExcelProductRow>()
    let skippedGroupRows = 0

    for (let i = headerRowIdx + 1; i < rows.length; i++) {
        const row = rows[i] || []
        const rawCode = String(row[colCode] ?? '').trim()
        const rawName = String(row[colName] ?? '').trim()
        const rawUnit = String(row[colUnit] ?? '').trim()

        const normName = normalizeText(rawName)
        const normCode = normalizeText(rawCode)

        // Stop at footer "Tổng cộng" or date signature line
        if (!rawCode && (normName.startsWith('TONG CONG') || normName.startsWith('TONG'))) {
            break
        }
        if (normCode.startsWith('NGAY ') || normCode.startsWith('NGUOI LAP')) {
            break
        }
        if (!rawCode) continue

        // Skip subtotal/parent group rows (e.g. HH001, HH101) where ĐVT is empty
        if (!rawUnit) {
            skippedGroupRows++
            continue
        }

        const openingQty = Math.round(parseExcelNumber(row[colOpening]) * 1000) / 1000
        const inboundQty = Math.round(parseExcelNumber(row[colInbound]) * 1000) / 1000
        const outboundQty = Math.round(parseExcelNumber(row[colOutbound]) * 1000) / 1000
        const closingQty = Math.round(parseExcelNumber(row[colClosing]) * 1000) / 1000

        const key = rawCode.toUpperCase()
        const existing = bySku.get(key)
        if (existing) {
            existing.openingQty = Math.round((existing.openingQty + openingQty) * 1000) / 1000
            existing.inboundQty = Math.round((existing.inboundQty + inboundQty) * 1000) / 1000
            existing.outboundQty = Math.round((existing.outboundQty + outboundQty) * 1000) / 1000
            existing.closingQty = Math.round((existing.closingQty + closingQty) * 1000) / 1000
        } else {
            bySku.set(key, {
                sku: rawCode,
                name: rawName,
                unit: rawUnit,
                openingQty,
                inboundQty,
                outboundQty,
                closingQty,
            })
        }
    }

    const items = Array.from(bySku.values())
    let totalOpening = 0
    let totalInbound = 0
    let totalOutbound = 0
    let totalClosing = 0

    for (const it of items) {
        totalOpening += it.openingQty
        totalInbound += it.inboundQty
        totalOutbound += it.outboundQty
        totalClosing += it.closingQty
    }

    return {
        fileName,
        sheetName,
        periodLabel,
        periodStart,
        periodEnd,
        items,
        skippedGroupRows,
        totalOpening: Math.round(totalOpening * 1000) / 1000,
        totalInbound: Math.round(totalInbound * 1000) / 1000,
        totalOutbound: Math.round(totalOutbound * 1000) / 1000,
        totalClosing: Math.round(totalClosing * 1000) / 1000,
    }
}
