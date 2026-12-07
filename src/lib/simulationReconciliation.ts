import ExcelJS from 'exceljs'
import { foldText, parseQuantityText } from './stocktakeSnapshotParser'

export type SimulationSlotKind = 'opening' | 'movements' | 'closing' | 'ge'

export interface BalanceRow {
    category: string
    sku: string
    productName: string
    unit: string
    quantity: number
    kg: number
}

export interface ParsedBalanceFile {
    fileName: string
    sheetName: string
    reportDate: string
    warehouseName: string
    rows: BalanceRow[]
    totalKg: number
    uniqueSkuCount: number
    warnings: string[]
}

export interface MovementRow {
    date: string
    direction: 'inbound' | 'outbound'
    sku: string
    productName: string
    kg: number
    note: string
    cartons: number | null
    conversionUnit: string
    movementType: string
    erpVoucher: string
    isOutsideProduction?: boolean
}

export interface ParsedMovementsFile {
    fileName: string
    sheetName: string
    rows: MovementRow[]
    outsideRows: MovementRow[]
    totalInboundKg: number
    totalOutboundKg: number
    warnings: string[]
}

export interface GeRow {
    sku: string
    productName: string
    unit: string
    openingKg: number
    inboundKg: number
    outboundKg: number
    closingKg: number
}

export interface ParsedGeFile {
    fileName: string
    sheetName: string
    rows: GeRow[]
    totalClosingKg: number
    warnings: string[]
}

export type AdjustmentField = 'outbound' | 'inbound' | 'opening'

export interface SimulationAdjustment {
    id: string
    date: string
    voucherCode: string
    field: AdjustmentField
    /** Nếu là chuyển mã đối ứng: giảm ở fromSku, tăng ở toSku (tổng toàn kho = 0) */
    mode: 'transfer' | 'single'
    fromSku: string
    toSku?: string
    /** Luôn dương nếu mode='transfer'; có thể âm/dương nếu mode='single' */
    amountKg: number
    reason: string
}

export interface SimulationOffsetPair {
    id: string
    label: string
    category: string
    skus: string[]
    note: string
}

export type ReconciliationStatus = 'matched' | 'surplus' | 'shortage'

export interface ReconciliationItem {
    category: string
    sku: string
    productName: string
    openingKg: number
    inboundKg: number
    outboundKg: number
    theoreticalBeforeKg: number
    actualClosingKg: number
    diffBeforeKg: number
    adjOpeningKg: number
    adjInboundKg: number
    adjOutboundKg: number
    outboundAfterKg: number
    theoreticalAfterKg: number
    diffAfterKg: number
    statusAfter: ReconciliationStatus
    hasAdjustment: boolean
    geOpeningKg: number | null
    geInboundKg: number | null
    geOutboundKg: number | null
    geClosingKg: number | null
    diffActualVsGe: number | null
    note: string
}

export interface ReconciliationSummary {
    totalOpeningKg: number
    totalInboundKg: number
    totalOutboundKg: number
    totalTheoreticalBeforeKg: number
    totalActualClosingKg: number
    totalDiffBeforeKg: number
    totalAdjOutboundKg: number
    totalTheoreticalAfterKg: number
    totalDiffAfterKg: number
    totalGeClosingKg: number
    totalSkuCount: number
    matchedCount: number
    surplusCount: number
    shortageCount: number
    adjustedSkuCount: number
}

export interface SimulationWorkspaceState {
    sessionName: string
    periodLabel: string
    warehouseLabel: string
    includeOutsideProduction: boolean
    opening: ParsedBalanceFile | null
    movements: ParsedMovementsFile | null
    closing: ParsedBalanceFile | null
    ge: ParsedGeFile | null
    adjustments: SimulationAdjustment[]
    offsetPairs: SimulationOffsetPair[]
    notes: Record<string, string>
}

export interface ExcelFileLike {
    name: string
    arrayBuffer(): Promise<ArrayBuffer>
}

const EPSILON = 0.005

export function roundKg(value: number): number {
    if (!Number.isFinite(value)) return 0
    const rounded = Math.round(value * 1000) / 1000
    return Math.abs(rounded) < EPSILON ? 0 : rounded
}

export function normalizeSku(raw: string): string {
    return (raw || '').trim()
}

function cellText(cell: ExcelJS.Cell | undefined): string {
    if (!cell) return ''
    const value = cell.value
    if (value === null || value === undefined) return ''
    if (value instanceof Date) {
        const d = String(value.getDate()).padStart(2, '0')
        const m = String(value.getMonth() + 1).padStart(2, '0')
        const y = value.getFullYear()
        return `${y}-${m}-${d}`
    }
    if (typeof value === 'object') {
        const anyValue = value as unknown as Record<string, unknown>
        if (Array.isArray(anyValue.richText)) {
            return (anyValue.richText as Array<{ text?: string }>).map(p => p?.text ?? '').join('')
        }
        if (typeof anyValue.text === 'string') return anyValue.text
        if ('result' in anyValue) {
            const res = anyValue.result
            if (res === null || res === undefined) return ''
            if (res instanceof Date) {
                const d = String(res.getDate()).padStart(2, '0')
                const m = String(res.getMonth() + 1).padStart(2, '0')
                const y = res.getFullYear()
                return `${y}-${m}-${d}`
            }
            return String(res)
        }
        if (typeof anyValue.hyperlink === 'string') return anyValue.hyperlink
        return ''
    }
    return String(value)
}

function cellNumber(cell: ExcelJS.Cell | undefined): number | null {
    if (!cell) return null
    const value = cell.value
    if (typeof value === 'number') return Number.isFinite(value) ? value : null
    if (typeof value === 'object' && value !== null && 'result' in (value as unknown as Record<string, unknown>)) {
        const res = (value as unknown as Record<string, unknown>).result
        if (typeof res === 'number') return Number.isFinite(res) ? res : null
        if (typeof res === 'string') return parseQuantityText(res)
    }
    return parseQuantityText(cellText(cell))
}

async function loadWorkbook(file: ExcelFileLike): Promise<ExcelJS.Workbook> {
    if (file.name.toLowerCase().endsWith('.xls')) {
        throw new Error(
            'Định dạng Excel cũ (.xls) không đọc trực tiếp được trên trình duyệt. Vui lòng mở file bằng Excel → Lưu dưới dạng .xlsx rồi tải lại (hoặc tải file đối chiếu .xlsx đã có sẵn sheet XNT GE).'
        )
    }
    const buffer = await file.arrayBuffer()
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buffer)
    return wb
}

function isSummaryOrHeaderRow(sku: string, name: string, firstCell: string): boolean {
    const fSku = foldText(sku)
    const fName = foldText(name)
    const fFirst = foldText(firstCell)
    if (fFirst.startsWith('danh muc') || fSku.startsWith('danh muc')) return true
    if (fFirst.startsWith('tong cong') || fFirst === 'tong' || fFirst.startsWith('tong ')) return true
    if (fSku === 'tong cong' || fSku === 'tong' || fSku === 'ma sp' || fSku === 'ma so') return true
    if (fName.startsWith('tong cong')) return true
    return false
}

function extractCategoryFromRow(row: ExcelJS.Row, maxCol: number): string | null {
    for (let c = 1; c <= Math.min(maxCol, 4); c++) {
        const txt = cellText(row.getCell(c)).trim()
        const folded = foldText(txt)
        if (folded.startsWith('danh muc:')) {
            return txt.replace(/^DANH\s*MỤC\s*:\s*/i, '').trim()
        }
    }
    return null
}

/**
 * Đọc file Tồn đầu kỳ hoặc Tồn cuối kỳ (hỗ trợ cả Ton_kho_YYYY-MM-DD.xlsx, BBKK, và sheet phẳng DL_Ton_dau).
 */
export async function parseBalanceExcel(file: ExcelFileLike): Promise<ParsedBalanceFile> {
    const wb = await loadWorkbook(file)
    const warnings: string[] = []

    // Chọn sheet tốt nhất: ưu tiên "Tổng hợp", "Kiểm kho", "DL_Ton", hoặc sheet đầu tiên
    const preferredOrder = wb.worksheets.slice().sort((a, b) => {
        const score = (name: string) => {
            const f = foldText(name)
            if (f === 'tong hop') return 100
            if (f.includes('kiem kho')) return 90
            if (f.includes('dl_ton') || f.includes('ton_dau') || f.includes('ton_cuoi')) return 85
            if (f.includes('tong hop')) return 80
            if (f.includes('chi tiet')) return 10
            return 50
        }
        return score(b.name) - score(a.name)
    })

    let targetSheet: ExcelJS.Worksheet | null = null
    let headerRowIdx = -1
    let colCategory = -1
    let colSku = -1
    let colName = -1
    let colUnit = -1
    let colQty = -1
    let colKg = -1

    for (const ws of preferredOrder) {
        const maxRowScan = Math.min(ws.rowCount, 20)
        for (let r = 1; r <= maxRowScan; r++) {
            const row = ws.getRow(r)
            const maxCol = Math.min(ws.columnCount, 20)
            let cCat = -1, cSku = -1, cName = -1, cUnit = -1, cQty = -1, cKg = -1, cClosing = -1

            for (let c = 1; c <= maxCol; c++) {
                const h = foldText(cellText(row.getCell(c)))
                if (!h) continue
                if (cCat === -1 && (h === 'danh muc' || h.includes('danh muc'))) cCat = c
                if (cSku === -1 && (h === 'ma sp' || h.startsWith('ma sp') || h === 'ma so' || h === 'sku' || h === 'ma hang')) cSku = c
                if (cName === -1 && (h.includes('ten san pham') || h === 'ten sp' || h.includes('ten,quy cach'))) cName = c
                if (cUnit === -1 && (h === 'dvt' || h.includes('don vi'))) cUnit = c
                if (cQty === -1 && (h === 'so luong' || h === 'sl')) cQty = c
                if (cKg === -1 && (h.includes('quy doi') && h.includes('kg') || h === 'quy doi (kg)' || h === 'so luong (kg)')) cKg = c
                if (cClosing === -1 && (h === 'ton cuoi' || h.startsWith('ton cuoi') || h === 'sl ton' || h.includes('ton thuc te'))) cClosing = c
            }

            if (cSku !== -1 && (cKg !== -1 || cClosing !== -1 || cQty !== -1)) {
                targetSheet = ws
                headerRowIdx = r
                colCategory = cCat
                colSku = cSku
                colName = cName
                colUnit = cUnit
                colQty = cQty
                colKg = cKg !== -1 ? cKg : (cClosing !== -1 ? cClosing : cQty)
                break
            }
        }
        if (targetSheet) break
    }

    if (!targetSheet || headerRowIdx === -1) {
        throw new Error(`Không tìm thấy bảng dữ liệu tồn kho hợp lệ (cần cột "Mã SP" và "Quy đổi (Kg)" hoặc "Tồn cuối") trong file ${file.name}.`)
    }

    // Đọc metadata (Ngày báo cáo, Kho) từ các dòng phía trên header
    let reportDate = ''
    let warehouseName = ''
    for (let r = 1; r < headerRowIdx; r++) {
        const txt = cellText(targetSheet.getRow(r).getCell(1)).trim()
        const dateMatch = txt.match(/(\d{2}\/\d{2}\/\d{4})/)
        if (!reportDate && dateMatch) reportDate = dateMatch[1]
        const whMatch = txt.match(/Kho\s*:\s*(.+)$/i)
        if (!warehouseName && whMatch) warehouseName = whMatch[1].trim()
    }

    const rows: BalanceRow[] = []
    let currentCategory = 'HÀNG HÓA - CTG'
    const maxCol = Math.min(targetSheet.columnCount, 20)

    for (let r = headerRowIdx + 1; r <= targetSheet.rowCount; r++) {
        const row = targetSheet.getRow(r)
        const detectedCat = extractCategoryFromRow(row, maxCol)
        if (detectedCat) {
            currentCategory = detectedCat
            continue
        }

        const firstCell = cellText(row.getCell(1)).trim()
        const sku = normalizeSku(cellText(row.getCell(colSku)))
        const productName = colName !== -1 ? cellText(row.getCell(colName)).trim() : ''

        if (!sku || isSummaryOrHeaderRow(sku, productName, firstCell)) continue

        const kgVal = cellNumber(row.getCell(colKg))
        const qtyVal = colQty !== -1 ? cellNumber(row.getCell(colQty)) : kgVal
        if (kgVal === null) continue

        const catFromCol = colCategory !== -1 ? cellText(row.getCell(colCategory)).trim() : ''
        const unit = colUnit !== -1 ? cellText(row.getCell(colUnit)).trim() : 'Kg'

        rows.push({
            category: catFromCol || currentCategory,
            sku,
            productName,
            unit,
            quantity: qtyVal ?? kgVal,
            kg: roundKg(kgVal),
        })
    }

    if (rows.length === 0) {
        warnings.push('Không đọc được dòng dữ liệu tồn kho nào từ sheet đã chọn.')
    }

    const totalKg = roundKg(rows.reduce((sum, item) => sum + item.kg, 0))
    const uniqueSkuCount = new Set(rows.map(r => r.sku)).size

    return {
        fileName: file.name,
        sheetName: targetSheet.name,
        reportDate,
        warehouseName,
        rows,
        totalKg,
        uniqueSkuCount,
        warnings,
    }
}

function parseMovementSheet(ws: ExcelJS.Worksheet, isOutside: boolean): MovementRow[] {
    let headerRowIdx = -1
    let colDate = -1, colDir = -1, colName = -1, colSku = -1, colKg = -1
    let colNote = -1, colCartons = -1, colConv = -1, colMove = -1, colVoucher = -1

    const maxRowScan = Math.min(ws.rowCount, 10)
    for (let r = 1; r <= maxRowScan; r++) {
        const row = ws.getRow(r)
        const maxCol = Math.min(ws.columnCount, 16)
        for (let c = 1; c <= maxCol; c++) {
            const h = foldText(cellText(row.getCell(c)))
            if (!h) continue
            if (colDate === -1 && (h === 'ngay' || h.includes('ngay'))) colDate = c
            if (colDir === -1 && (h.includes('loai gd') || h === 'loai' || h.includes('nhap/xuat'))) colDir = c
            if (colName === -1 && (h === 'ten sp' || h.includes('ten san pham'))) colName = c
            if (colSku === -1 && (h === 'ma sp' || h.startsWith('ma sp') || h === 'sku')) colSku = c
            if (colKg === -1 && (h.includes('so luong') && h.includes('kg') || h === 'so luong' || h === 'kg')) colKg = c
            if (colNote === -1 && h.includes('ghi chu')) colNote = c
            if (colCartons === -1 && h.includes('so thung')) colCartons = c
            if (colConv === -1 && (h.includes('quy doi') || h.includes('dv quy doi'))) colConv = c
            if (colMove === -1 && h.includes('movement')) colMove = c
            if (colVoucher === -1 && (h.includes('phieu') || h.includes('ge2'))) colVoucher = c
        }
        if (colSku !== -1 && colDir !== -1 && colKg !== -1) {
            headerRowIdx = r
            break
        }
        colDate = colDir = colName = colSku = colKg = colNote = colCartons = colConv = colMove = colVoucher = -1
    }

    if (headerRowIdx === -1) return []

    const results: MovementRow[] = []
    for (let r = headerRowIdx + 1; r <= ws.rowCount; r++) {
        const row = ws.getRow(r)
        const sku = normalizeSku(cellText(row.getCell(colSku)))
        const dirRaw = foldText(cellText(row.getCell(colDir)))
        const kgVal = cellNumber(row.getCell(colKg))
        if (!sku || kgVal === null) continue

        let direction: 'inbound' | 'outbound' | null = null
        if (dirRaw.includes('nhap') || dirRaw === 'in') direction = 'inbound'
        else if (dirRaw.includes('xuat') || dirRaw === 'out') direction = 'outbound'
        if (!direction) continue

        results.push({
            date: colDate !== -1 ? cellText(row.getCell(colDate)).trim() : '',
            direction,
            sku,
            productName: colName !== -1 ? cellText(row.getCell(colName)).trim() : '',
            kg: roundKg(kgVal),
            note: colNote !== -1 ? cellText(row.getCell(colNote)).trim() : '',
            cartons: colCartons !== -1 ? cellNumber(row.getCell(colCartons)) : null,
            conversionUnit: colConv !== -1 ? cellText(row.getCell(colConv)).trim() : '',
            movementType: colMove !== -1 ? cellText(row.getCell(colMove)).trim() : '',
            erpVoucher: colVoucher !== -1 ? cellText(row.getCell(colVoucher)).trim() : '',
            isOutsideProduction: isOutside,
        })
    }

    return results
}

/**
 * Đọc file Nhật ký Nhập – Xuất trong kỳ (ví dụ NHAP XUAT THANG 11.xlsx hoặc sheet DL_Nhap_Xuat_T11).
 */
export async function parseMovementsExcel(file: ExcelFileLike): Promise<ParsedMovementsFile> {
    const wb = await loadWorkbook(file)
    const warnings: string[] = []

    const sortedSheets = wb.worksheets.slice().sort((a, b) => {
        const score = (name: string) => {
            const f = foldText(name)
            if (f.includes('dl_nhap_xuat')) return 100
            if (f.includes('_xnt') || f.includes('nhap xuat')) return 95
            if (f.includes('ngoai san xuat')) return 10
            return 50
        }
        return score(b.name) - score(a.name)
    })

    let mainSheetName = ''
    let mainRows: MovementRow[] = []
    let outsideRows: MovementRow[] = []

    for (const ws of sortedSheets) {
        const f = foldText(ws.name)
        if (f.includes('ngoai san xuat')) {
            outsideRows = parseMovementSheet(ws, true)
            continue
        }
        if (mainRows.length === 0) {
            const parsed = parseMovementSheet(ws, false)
            if (parsed.length > 0) {
                mainSheetName = ws.name
                mainRows = parsed
            }
        }
    }

    if (mainRows.length === 0) {
        throw new Error(`Không tìm thấy bảng Nhật ký Nhập - Xuất hợp lệ (cần cột "Loại GD", "Mã SP", "Số lượng (kg)") trong file ${file.name}.`)
    }

    const totalInboundKg = roundKg(mainRows.filter(r => r.direction === 'inbound').reduce((s, r) => s + r.kg, 0))
    const totalOutboundKg = roundKg(mainRows.filter(r => r.direction === 'outbound').reduce((s, r) => s + r.kg, 0))

    if (outsideRows.length > 0) {
        warnings.push(`Phát hiện thêm ${outsideRows.length} dòng ở sheet "Phiếu ngoài sản xuất" (mặc định tách riêng).`)
    }

    return {
        fileName: file.name,
        sheetName: mainSheetName,
        rows: mainRows,
        outsideRows,
        totalInboundKg,
        totalOutboundKg,
        warnings,
    }
}

/**
 * Đọc file XNT ERP / GE (sheet XNT GE T11 hoặc file Excel xuất từ GE đã lưu .xlsx).
 */
export async function parseGeExcel(file: ExcelFileLike): Promise<ParsedGeFile> {
    const wb = await loadWorkbook(file)
    const warnings: string[] = []

    const sortedSheets = wb.worksheets.slice().sort((a, b) => {
        const score = (name: string) => {
            const f = foldText(name)
            if (f.includes('xnt ge')) return 100
            if (f.includes('ge')) return 80
            return 50
        }
        return score(b.name) - score(a.name)
    })

    let targetSheet: ExcelJS.Worksheet | null = null
    let headerRowIdx = -1
    let colSku = -1, colName = -1, colUnit = -1
    let colOpen = -1, colIn = -1, colOut = -1, colClose = -1

    for (const ws of sortedSheets) {
        const maxRowScan = Math.min(ws.rowCount, 15)
        for (let r = 1; r <= maxRowScan; r++) {
            const row = ws.getRow(r)
            const maxCol = Math.min(ws.columnCount, 12)
            let cSku = -1, cName = -1, cUnit = -1, cOpen = -1, cIn = -1, cOut = -1, cClose = -1
            for (let c = 1; c <= maxCol; c++) {
                const h = foldText(cellText(row.getCell(c)))
                if (!h) continue
                if (cSku === -1 && (h === 'ma so' || h === 'ma sp' || h === 'ma hang')) cSku = c
                if (cName === -1 && (h.includes('ten') || h.includes('quy cach'))) cName = c
                if (cUnit === -1 && (h === 'dvt' || h.includes('don vi'))) cUnit = c
                if (cOpen === -1 && (h.includes('ton dau'))) cOpen = c
                if (cIn === -1 && (h.includes('sl nhap') || h === 'nhap')) cIn = c
                if (cOut === -1 && (h.includes('sl xuat') || h === 'xuat')) cOut = c
                if (cClose === -1 && (h === 'sl ton' || h.includes('ton cuoi'))) cClose = c
            }
            if (cSku !== -1 && cClose !== -1) {
                targetSheet = ws
                headerRowIdx = r
                colSku = cSku
                colName = cName
                colUnit = cUnit
                colOpen = cOpen
                colIn = cIn
                colOut = cOut
                colClose = cClose
                break
            }
        }
        if (targetSheet) break
    }

    if (!targetSheet || headerRowIdx === -1) {
        throw new Error(`Không tìm thấy sheet XNT GE hợp lệ (cần cột "MÃ SỐ" và "SL TỒN") trong file ${file.name}.`)
    }

    const rows: GeRow[] = []
    for (let r = headerRowIdx + 1; r <= targetSheet.rowCount; r++) {
        const row = targetSheet.getRow(r)
        const sku = normalizeSku(cellText(row.getCell(colSku)))
        const unit = colUnit !== -1 ? cellText(row.getCell(colUnit)).trim() : ''
        // Trong XNT GE, các dòng tổng nhóm cha (HH001, HH101...) có ĐVT trống -> bỏ qua để tránh cộng trùng
        if (!sku || (colUnit !== -1 && !unit)) continue
        const closeVal = cellNumber(row.getCell(colClose))
        if (closeVal === null) continue

        rows.push({
            sku,
            productName: colName !== -1 ? cellText(row.getCell(colName)).trim() : '',
            unit,
            openingKg: roundKg(colOpen !== -1 ? (cellNumber(row.getCell(colOpen)) ?? 0) : 0),
            inboundKg: roundKg(colIn !== -1 ? (cellNumber(row.getCell(colIn)) ?? 0) : 0),
            outboundKg: roundKg(colOut !== -1 ? (cellNumber(row.getCell(colOut)) ?? 0) : 0),
            closingKg: roundKg(closeVal),
        })
    }

    const totalClosingKg = roundKg(rows.reduce((s, r) => s + r.closingKg, 0))
    return {
        fileName: file.name,
        sheetName: targetSheet.name,
        rows,
        totalClosingKg,
        warnings,
    }
}

/**
 * Lõi tính toán đối chiếu song song Trước & Sau điều chỉnh giả định.
 */
export function computeReconciliation(state: SimulationWorkspaceState): {
    items: ReconciliationItem[]
    summary: ReconciliationSummary
} {
    const skuMeta = new Map<string, { category: string; productName: string }>()
    const openingMap = new Map<string, number>()
    const inboundMap = new Map<string, number>()
    const outboundMap = new Map<string, number>()
    const closingMap = new Map<string, number>()
    const geMap = new Map<string, GeRow>()

    const registerMeta = (sku: string, productName?: string, category?: string) => {
        const existing = skuMeta.get(sku)
        if (!existing) {
            skuMeta.set(sku, {
                category: category || 'HÀNG HÓA - CTG',
                productName: productName || '',
            })
        } else {
            if (!existing.productName && productName) existing.productName = productName
            if ((!existing.category || existing.category === 'HÀNG HÓA - CTG') && category && category !== 'HÀNG HÓA - CTG') {
                existing.category = category
            }
        }
    }

    if (state.opening) {
        for (const r of state.opening.rows) {
            registerMeta(r.sku, r.productName, r.category)
            openingMap.set(r.sku, roundKg((openingMap.get(r.sku) ?? 0) + r.kg))
        }
    }

    if (state.movements) {
        const allMoves = state.includeOutsideProduction
            ? [...state.movements.rows, ...state.movements.outsideRows]
            : state.movements.rows
        for (const r of allMoves) {
            registerMeta(r.sku, r.productName)
            if (r.direction === 'inbound') {
                inboundMap.set(r.sku, roundKg((inboundMap.get(r.sku) ?? 0) + r.kg))
            } else {
                outboundMap.set(r.sku, roundKg((outboundMap.get(r.sku) ?? 0) + r.kg))
            }
        }
    }

    if (state.closing) {
        for (const r of state.closing.rows) {
            registerMeta(r.sku, r.productName, r.category)
            closingMap.set(r.sku, roundKg((closingMap.get(r.sku) ?? 0) + r.kg))
        }
    }

    if (state.ge) {
        for (const r of state.ge.rows) {
            geMap.set(r.sku, r)
        }
    }

    // Tổng hợp các bút toán điều chỉnh giả định
    const adjOpenMap = new Map<string, number>()
    const adjInMap = new Map<string, number>()
    const adjOutMap = new Map<string, number>()

    const applyDelta = (field: AdjustmentField, sku: string, delta: number) => {
        if (!sku || !Number.isFinite(delta) || delta === 0) return
        registerMeta(sku)
        const target = field === 'opening' ? adjOpenMap : field === 'inbound' ? adjInMap : adjOutMap
        target.set(sku, roundKg((target.get(sku) ?? 0) + delta))
    }

    for (const adj of state.adjustments) {
        if (adj.mode === 'transfer') {
            const amt = Math.abs(adj.amountKg)
            if (amt === 0) continue
            // Giảm ở mã bị ghi nhầm (fromSku), tăng về mã đúng thực tế (toSku)
            applyDelta(adj.field, normalizeSku(adj.fromSku), -amt)
            if (adj.toSku) {
                applyDelta(adj.field, normalizeSku(adj.toSku), amt)
            }
        } else {
            applyDelta(adj.field, normalizeSku(adj.fromSku), adj.amountKg)
        }
    }

    const items: ReconciliationItem[] = []

    for (const [sku, meta] of skuMeta.entries()) {
        const openingKg = openingMap.get(sku) ?? 0
        const inboundKg = inboundMap.get(sku) ?? 0
        const outboundKg = outboundMap.get(sku) ?? 0
        const theoreticalBeforeKg = roundKg(openingKg + inboundKg - outboundKg)
        const actualClosingKg = closingMap.get(sku) ?? 0
        const diffBeforeKg = roundKg(actualClosingKg - theoreticalBeforeKg)

        const adjOpeningKg = adjOpenMap.get(sku) ?? 0
        const adjInboundKg = adjInMap.get(sku) ?? 0
        const adjOutboundKg = adjOutMap.get(sku) ?? 0
        const outboundAfterKg = roundKg(outboundKg + adjOutboundKg)
        const theoreticalAfterKg = roundKg((openingKg + adjOpeningKg) + (inboundKg + adjInboundKg) - outboundAfterKg)
        const diffAfterKg = roundKg(actualClosingKg - theoreticalAfterKg)

        let statusAfter: ReconciliationStatus = 'matched'
        if (diffAfterKg > EPSILON) statusAfter = 'surplus'
        else if (diffAfterKg < -EPSILON) statusAfter = 'shortage'

        const geRow = geMap.get(sku) ?? null

        items.push({
            category: meta.category,
            sku,
            productName: meta.productName,
            openingKg,
            inboundKg,
            outboundKg,
            theoreticalBeforeKg,
            actualClosingKg,
            diffBeforeKg,
            adjOpeningKg,
            adjInboundKg,
            adjOutboundKg,
            outboundAfterKg,
            theoreticalAfterKg,
            diffAfterKg,
            statusAfter,
            hasAdjustment: Math.abs(adjOpeningKg) > EPSILON || Math.abs(adjInboundKg) > EPSILON || Math.abs(adjOutboundKg) > EPSILON,
            geOpeningKg: geRow ? geRow.openingKg : null,
            geInboundKg: geRow ? geRow.inboundKg : null,
            geOutboundKg: geRow ? geRow.outboundKg : null,
            geClosingKg: geRow ? geRow.closingKg : null,
            diffActualVsGe: geRow ? roundKg(actualClosingKg - geRow.closingKg) : null,
            note: state.notes[sku] || '',
        })
    }

    // Sắp xếp theo Danh mục rồi đến Mã SP
    items.sort((a, b) => {
        const catCmp = a.category.localeCompare(b.category, 'vi')
        if (catCmp !== 0) return catCmp
        return a.sku.localeCompare(b.sku, 'vi')
    })

    const summary: ReconciliationSummary = {
        totalOpeningKg: roundKg(items.reduce((s, i) => s + i.openingKg, 0)),
        totalInboundKg: roundKg(items.reduce((s, i) => s + i.inboundKg, 0)),
        totalOutboundKg: roundKg(items.reduce((s, i) => s + i.outboundKg, 0)),
        totalTheoreticalBeforeKg: roundKg(items.reduce((s, i) => s + i.theoreticalBeforeKg, 0)),
        totalActualClosingKg: roundKg(items.reduce((s, i) => s + i.actualClosingKg, 0)),
        totalDiffBeforeKg: roundKg(items.reduce((s, i) => s + i.diffBeforeKg, 0)),
        totalAdjOutboundKg: roundKg(items.reduce((s, i) => s + i.adjOutboundKg, 0)),
        totalTheoreticalAfterKg: roundKg(items.reduce((s, i) => s + i.theoreticalAfterKg, 0)),
        totalDiffAfterKg: roundKg(items.reduce((s, i) => s + i.diffAfterKg, 0)),
        totalGeClosingKg: roundKg(items.reduce((s, i) => s + (i.geClosingKg ?? 0), 0)),
        totalSkuCount: items.length,
        matchedCount: items.filter(i => i.statusAfter === 'matched').length,
        surplusCount: items.filter(i => i.statusAfter === 'surplus').length,
        shortageCount: items.filter(i => i.statusAfter === 'shortage').length,
        adjustedSkuCount: items.filter(i => i.hasAdjustment).length,
    }

    return { items, summary }
}
