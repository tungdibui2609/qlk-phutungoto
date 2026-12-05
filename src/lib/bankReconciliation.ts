import ExcelJS from 'exceljs'
import { saveAs } from 'file-saver'
import { StocktakeReconciliation, StocktakeDiffRow, QTY_EPSILON } from './stocktakeReconciliation'
import { ParsedStocktake, foldText } from './stocktakeSnapshotParser'

export type BankMovementDirection = 'inbound' | 'outbound' | 'unchanged'

export interface BankMovementRow {
    key: string
    category: string
    sku: string
    productName: string
    unit: string
    openingQty: number
    inboundQty: number
    outboundQty: number
    closingQty: number
    openingKg: number
    closingKg: number
    diffKg: number
    direction: BankMovementDirection
    kind: StocktakeDiffRow['kind']
    srcRow: number
}

export interface BankUnitSummary {
    unit: string
    openingQty: number
    inboundQty: number
    outboundQty: number
    closingQty: number
    rowCount: number
}

export interface BankReconciliationData {
    rows: BankMovementRow[]
    inboundRows: BankMovementRow[]
    outboundRows: BankMovementRow[]
    byUnit: BankUnitSummary[]
    dateFromText: string
    dateToText: string
    dateFromIso: string
    dateToIso: string
    warehouseLabel: string
}

export interface BankOrderPrefillItem {
    productId: string
    productName: string
    sku?: string
    unit: string
    quantity: number
    document_quantity: number
    price: number
    note: string
    categoryId?: string | null
}

export interface BankOrderPrefillPayload {
    source: 'bank_reconciliation'
    systemCode: string
    warehouseName?: string
    description: string
    orderTypeName?: string
    dateFromText?: string
    dateToText?: string
    items: BankOrderPrefillItem[]
    createdAt: string
}

export interface BankPrintReportPayload {
    source: 'bank_reconciliation'
    systemCode: string
    warehouseName?: string
    dateFromText: string
    dateToText: string
    dateFromIso: string
    dateToIso: string
    items: Array<{
        id: string
        productName: string
        unit: string
        opening: number
        qtyIn: number
        qtyOut: number
        balance: number
        totalValue: string | number
    }>
}

export const BANK_REPORT_PRINT_KEY = 'bank_report_print_payload'
export const BANK_INBOUND_PREFILL_KEY = 'bank_report_inbound_prefill'
export const BANK_OUTBOUND_PREFILL_KEY = 'bank_report_outbound_prefill'
export const ACCOUNTING_INBOUND_PREFILL_KEY = 'bank_report_accounting_inbound_prefill'
export const ACCOUNTING_OUTBOUND_PREFILL_KEY = 'bank_report_accounting_outbound_prefill'

export type SerializableStocktake = Omit<ParsedStocktake, 'sourceSheet'>

export interface BankLinkedActions {
    printBankReport?: boolean
    bankInbound?: boolean
    bankOutbound?: boolean
    accountingInbound?: boolean
    accountingOutbound?: boolean
}

export interface BankReportWorkspaceDraft {
    systemCode: string
    before: SerializableStocktake | null
    after: SerializableStocktake | null
    selectedInboundKeys?: string[]
    selectedOutboundKeys?: string[]
    linkedActions?: BankLinkedActions
    activeArchiveId?: string | null
    updatedAt: string
}

export interface SavedBankReportRecord {
    id: string
    title: string
    systemCode: string
    dateFromText: string
    dateToText: string
    warehouseLabel: string
    totalRows: number
    inboundCount: number
    outboundCount: number
    before: SerializableStocktake
    after: SerializableStocktake
    linkedActions?: BankLinkedActions
    savedAt: string
}

function draftStorageKey(systemCode: string): string {
    return `bank_report_workspace_draft::${systemCode.toUpperCase()}`
}

function archiveStorageKey(systemCode: string): string {
    return `bank_report_saved_archive::${systemCode.toUpperCase()}`
}

export function serializeSnapshot(snapshot: ParsedStocktake | null): SerializableStocktake | null {
    if (!snapshot) return null
    const { sourceSheet: _omit, ...rest } = snapshot
    return rest
}

export function hydrateSnapshot(raw: SerializableStocktake | null | undefined): ParsedStocktake | null {
    if (!raw || !Array.isArray(raw.rows)) return null
    return {
        ...raw,
        sourceSheet: undefined as any,
    }
}

export function saveBankWorkspaceDraft(systemCode: string, draft: BankReportWorkspaceDraft): void {
    if (typeof window === 'undefined' || !systemCode) return
    try {
        localStorage.setItem(draftStorageKey(systemCode), JSON.stringify(draft))
    } catch (err) {
        console.warn('Không thể lưu phiên làm việc báo cáo ngân hàng:', err)
    }
}

export function loadBankWorkspaceDraft(systemCode: string): BankReportWorkspaceDraft | null {
    if (typeof window === 'undefined' || !systemCode) return null
    try {
        const raw = localStorage.getItem(draftStorageKey(systemCode))
        if (!raw) return null
        const parsed = JSON.parse(raw) as BankReportWorkspaceDraft
        if (!parsed || parsed.systemCode?.toUpperCase() !== systemCode.toUpperCase()) return null
        return parsed
    } catch {
        return null
    }
}

export function clearBankWorkspaceDraft(systemCode: string): void {
    if (typeof window === 'undefined' || !systemCode) return
    try {
        localStorage.removeItem(draftStorageKey(systemCode))
    } catch {
        // ignore
    }
}

export function loadSavedBankReports(systemCode: string): SavedBankReportRecord[] {
    if (typeof window === 'undefined' || !systemCode) return []
    try {
        const raw = localStorage.getItem(archiveStorageKey(systemCode))
        if (!raw) return []
        const parsed = JSON.parse(raw)
        return Array.isArray(parsed) ? parsed : []
    } catch {
        return []
    }
}

export function saveBankReportToArchive(
    systemCode: string,
    record: SavedBankReportRecord
): SavedBankReportRecord[] {
    const existing = loadSavedBankReports(systemCode)
    const idx = existing.findIndex(item => item.id === record.id)
    const next = idx >= 0
        ? existing.map((item, i) => (i === idx ? record : item))
        : [record, ...existing].slice(0, 30)
    if (typeof window !== 'undefined' && systemCode) {
        try {
            localStorage.setItem(archiveStorageKey(systemCode), JSON.stringify(next))
        } catch (err) {
            console.warn('Không thể lưu lịch sử báo cáo ngân hàng:', err)
        }
    }
    return next
}

export function deleteSavedBankReport(systemCode: string, id: string): SavedBankReportRecord[] {
    const existing = loadSavedBankReports(systemCode)
    const next = existing.filter(item => item.id !== id)
    if (typeof window !== 'undefined' && systemCode) {
        try {
            localStorage.setItem(archiveStorageKey(systemCode), JSON.stringify(next))
        } catch {
            // ignore
        }
    }
    return next
}

function round3(value: number): number {
    return Math.round(value * 1000) / 1000
}

/** Tách ngày dạng dd/MM/yyyy từ chuỗi exportDate (VD: "Tính đến ngày: 30/11/2026") hoặc tên file (VD: "Ton_kho_2026-11-30.xlsx"). */
export function extractSnapshotDate(snapshot: ParsedStocktake | null): { text: string; iso: string } {
    if (!snapshot) return { text: '', iso: '' }

    const rawDate = snapshot.exportDate || ''
    // dd/MM/yyyy or dd-MM-yyyy
    const dmy = rawDate.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/)
    if (dmy) {
        const d = dmy[1].padStart(2, '0')
        const m = dmy[2].padStart(2, '0')
        const y = dmy[3]
        return { text: `${d}/${m}/${y}`, iso: `${y}-${m}-${d}` }
    }

    // yyyy-MM-dd in exportDate or fileName
    const ymdSource = `${rawDate} ${snapshot.fileName || ''}`
    const ymd = ymdSource.match(/(\d{4})[-_/](\d{1,2})[-_/](\d{1,2})/)
    if (ymd) {
        const y = ymd[1]
        const m = ymd[2].padStart(2, '0')
        const d = ymd[3].padStart(2, '0')
        return { text: `${d}/${m}/${y}`, iso: `${y}-${m}-${d}` }
    }

    return { text: rawDate.trim(), iso: '' }
}

/**
 * Từ kết quả đối chiếu 2 file Tồn theo LOT, suy ra số liệu Nhập - Xuất - Tồn ngân hàng:
 * - Tăng (after > before) => Nhập = after - before
 * - Giảm (after < before) => Xuất = before - after
 * - Không đổi => Nhập = 0, Xuất = 0
 */
export function deriveBankMovements(reconciliation: StocktakeReconciliation): BankReconciliationData {
    const rows: BankMovementRow[] = reconciliation.allRows.map(row => {
        const inboundQty = row.diff >= QTY_EPSILON ? round3(row.diff) : 0
        const outboundQty = row.diff <= -QTY_EPSILON ? round3(Math.abs(row.diff)) : 0
        const direction: BankMovementDirection =
            inboundQty > 0 ? 'inbound' : outboundQty > 0 ? 'outbound' : 'unchanged'

        return {
            key: row.key,
            category: row.category || '',
            sku: row.sku || '',
            productName: row.productName || row.sku || '',
            unit: row.unit || '',
            openingQty: round3(row.beforeQty),
            inboundQty,
            outboundQty,
            closingQty: round3(row.afterQty),
            openingKg: round3(row.beforeKg),
            closingKg: round3(row.afterKg),
            diffKg: round3(row.afterKg - row.beforeKg),
            direction,
            kind: row.kind,
            srcRow: row.srcRow,
        }
    })

    const inboundRows = rows.filter(r => r.inboundQty > 0)
    const outboundRows = rows.filter(r => r.outboundQty > 0)

    const unitMap = new Map<string, BankUnitSummary>()
    rows.forEach(r => {
        const unit = r.unit || '(không rõ ĐVT)'
        const acc = unitMap.get(unit) || {
            unit,
            openingQty: 0,
            inboundQty: 0,
            outboundQty: 0,
            closingQty: 0,
            rowCount: 0,
        }
        acc.openingQty += r.openingQty
        acc.inboundQty += r.inboundQty
        acc.outboundQty += r.outboundQty
        acc.closingQty += r.closingQty
        acc.rowCount += 1
        unitMap.set(unit, acc)
    })

    const byUnit = Array.from(unitMap.values())
        .map(u => ({
            ...u,
            openingQty: round3(u.openingQty),
            inboundQty: round3(u.inboundQty),
            outboundQty: round3(u.outboundQty),
            closingQty: round3(u.closingQty),
        }))
        .sort((a, b) => a.unit.localeCompare(b.unit, undefined, { numeric: true }))

    const beforeDate = extractSnapshotDate(reconciliation.before)
    const afterDate = extractSnapshotDate(reconciliation.after)
    const warehouseLabel =
        reconciliation.after.systemName ||
        reconciliation.before.systemName ||
        reconciliation.after.zoneName ||
        reconciliation.before.zoneName ||
        ''

    return {
        rows,
        inboundRows,
        outboundRows,
        byUnit,
        dateFromText: beforeDate.text,
        dateToText: afterDate.text,
        dateFromIso: beforeDate.iso,
        dateToIso: afterDate.iso,
        warehouseLabel,
    }
}

export interface MatchableProduct {
    id: string
    sku?: string | null
    internal_code?: string | null
    name?: string | null
    internal_name?: string | null
    aliases?: string[] | string | null
    unit?: string | null
    price?: number | null
    cost_price?: number | null
    category_id?: string | null
}

function normalizeAliases(aliases: MatchableProduct['aliases']): string[] {
    if (!aliases) return []
    if (Array.isArray(aliases)) return aliases.map(a => foldText(String(a))).filter(Boolean)
    return String(aliases)
        .split(/[,;|]/)
        .map(a => foldText(a))
        .filter(Boolean)
}

/** Khớp dòng báo cáo ngân hàng với danh mục sản phẩm thuộc phân hệ kho hiện tại để điền productId khi tạo phiếu. */
export function matchProductForBankRow<T extends MatchableProduct>(
    row: Pick<BankMovementRow, 'sku' | 'productName'>,
    products: T[]
): T | undefined {
    const foldedSku = foldText(row.sku)
    const foldedName = foldText(row.productName)

    if (foldedSku) {
        const bySku = products.find(p => foldText(p.sku || '') === foldedSku)
        if (bySku) return bySku

        const byInternalCode = products.find(p => foldText(p.internal_code || '') === foldedSku)
        if (byInternalCode) return byInternalCode
    }

    if (foldedName) {
        const byName = products.find(
            p => foldText(p.name || '') === foldedName || foldText(p.internal_name || '') === foldedName
        )
        if (byName) return byName

        const byAlias = products.find(p => normalizeAliases(p.aliases).includes(foldedName))
        if (byAlias) return byAlias
    }

    return undefined
}

export function buildOrderPrefillPayload(params: {
    direction: 'inbound' | 'outbound'
    rows: BankMovementRow[]
    products: MatchableProduct[]
    systemCode: string
    warehouseName?: string
    dateFromText?: string
    dateToText?: string
    orderTypeName?: string
}): BankOrderPrefillPayload {
    const { direction, rows, products, systemCode, warehouseName, dateFromText, dateToText, orderTypeName } = params
    const periodText =
        dateFromText && dateToText
            ? `kỳ ${dateFromText} → ${dateToText}`
            : dateToText
                ? `đến ngày ${dateToText}`
                : 'từ đối chiếu tồn LOT'

    const label = direction === 'inbound' ? 'Nhập kho' : 'Xuất kho'
    const description = `${label} theo báo cáo đối chiếu ngân hàng (${periodText})`

    const items: BankOrderPrefillItem[] = rows
        .filter(r => (direction === 'inbound' ? r.inboundQty > 0 : r.outboundQty > 0))
        .map(r => {
            const qty = direction === 'inbound' ? r.inboundQty : r.outboundQty
            const matched = matchProductForBankRow(r, products)
            return {
                productId: matched?.id || '',
                productName: matched?.name || r.productName || r.sku,
                sku: matched?.sku || r.sku || '',
                unit: r.unit || matched?.unit || 'kg',
                quantity: qty,
                document_quantity: qty,
                price: Number(matched?.price ?? matched?.cost_price ?? 0) || 0,
                note: '',
                categoryId: matched?.category_id || null,
            }
        })

    return {
        source: 'bank_reconciliation',
        systemCode,
        warehouseName,
        description,
        orderTypeName,
        dateFromText,
        dateToText,
        items,
        createdAt: new Date().toISOString(),
    }
}

export function saveSessionPayload<T>(key: string, payload: T): void {
    if (typeof window === 'undefined') return
    sessionStorage.setItem(key, JSON.stringify(payload))
}

export function consumeSessionPayload<T extends { systemCode?: string }>(
    key: string,
    expectedSystemCode?: string | null
): T | null {
    if (typeof window === 'undefined') return null
    try {
        const raw = sessionStorage.getItem(key)
        if (!raw) return null
        const parsed = JSON.parse(raw) as T
        if (
            expectedSystemCode &&
            parsed?.systemCode &&
            parsed.systemCode.toUpperCase() !== expectedSystemCode.toUpperCase()
        ) {
            return null
        }
        sessionStorage.removeItem(key)
        return parsed
    } catch {
        return null
    }
}

/** Xuất Excel Báo cáo Ngân hàng gồm 3 sheet: Tổng hợp NXT, Chi tiết Nhập suy ra, Chi tiết Xuất suy ra. */
export async function exportBankReconciliationExcel(
    data: BankReconciliationData,
    options?: {
        companyName?: string
        onlyChangedInSummary?: boolean
    }
): Promise<void> {
    const workbook = new ExcelJS.Workbook()
    workbook.creator = 'AnyWarehouse Modular WMS'
    workbook.created = new Date()

    const companyName = options?.companyName || 'CÔNG TY CP TẬP ĐOÀN XNK TRÁI CÂY CHÁNH THU'
    const periodLine =
        data.dateFromText || data.dateToText
            ? `Từ ngày: ${data.dateFromText || '...'}  —  Đến ngày: ${data.dateToText || '...'}`
            : 'Đối chiếu tồn kho theo LOT'

    const borderThin: Partial<ExcelJS.Borders> = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    }

    // --- SHEET 1: TỔNG HỢP NHẬP - XUẤT - TỒN NGÂN HÀNG ---
    const summarySheet = workbook.addWorksheet('Tong hop NXT Ngan hang', {
        pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    })

    summarySheet.columns = [
        { width: 6 },  // STT
        { width: 22 }, // Danh mục
        { width: 18 }, // Mã SKU
        { width: 38 }, // Tên sản phẩm
        { width: 14 }, // ĐVT
        { width: 14 }, // Tồn đầu
        { width: 14 }, // Nhập trong kỳ
        { width: 14 }, // Xuất trong kỳ
        { width: 14 }, // Tồn cuối
        { width: 15 }, // Tồn cuối (Kg)
    ]

    summarySheet.mergeCells('A1:J1')
    summarySheet.getCell('A1').value = companyName
    summarySheet.getCell('A1').font = { name: 'Times New Roman', size: 11, bold: true }

    summarySheet.mergeCells('A2:J2')
    summarySheet.getCell('A2').value = 'BÁO CÁO TỔNG HỢP NHẬP - XUẤT - TỒN GỬI NGÂN HÀNG'
    summarySheet.getCell('A2').font = { name: 'Times New Roman', size: 15, bold: true }
    summarySheet.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' }

    summarySheet.mergeCells('A3:J3')
    summarySheet.getCell('A3').value = `${periodLine}${data.warehouseLabel ? `  |  Kho: ${data.warehouseLabel}` : ''}`
    summarySheet.getCell('A3').font = { name: 'Times New Roman', size: 11, italic: true }
    summarySheet.getCell('A3').alignment = { horizontal: 'center', vertical: 'middle' }

    const summaryHeaders = [
        'STT',
        'Danh mục',
        'Mã hàng',
        'Tên sản phẩm',
        'ĐVT',
        'Tồn đầu kỳ',
        'Nhập (Tăng)',
        'Xuất (Giảm)',
        'Tồn cuối kỳ',
        'Quy đổi (Kg)',
    ]
    const hRow = summarySheet.getRow(5)
    summaryHeaders.forEach((h, i) => {
        const cell = hRow.getCell(i + 1)
        cell.value = h
        cell.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF0F172A' } }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        cell.border = borderThin
    })
    hRow.height = 24

    const summaryRows = options?.onlyChangedInSummary
        ? data.rows.filter(r => r.direction !== 'unchanged')
        : data.rows

    let rIdx = 6
    summaryRows.forEach((row, idx) => {
        const xlRow = summarySheet.getRow(rIdx++)
        xlRow.values = [
            idx + 1,
            row.category || '',
            row.sku || '',
            row.productName,
            row.unit,
            row.openingQty,
            row.inboundQty || 0,
            row.outboundQty || 0,
            row.closingQty,
            row.closingKg || 0,
        ]
        xlRow.eachCell((cell, colNumber) => {
            cell.font = { name: 'Times New Roman', size: 11 }
            cell.border = borderThin
            if (colNumber === 1 || colNumber === 5) {
                cell.alignment = { horizontal: 'center', vertical: 'middle' }
            } else if (colNumber >= 6) {
                cell.alignment = { horizontal: 'right', vertical: 'middle' }
                cell.numFmt = '#,##0.###'
            } else {
                cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }
            }
        })
        if (row.inboundQty > 0) {
            xlRow.getCell(7).font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF047857' } }
        }
        if (row.outboundQty > 0) {
            xlRow.getCell(8).font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FFDC2626' } }
        }
    })

    // Helper tạo sheet Chi tiết Nhập / Chi tiết Xuất
    const addMovementSheet = (title: string, sheetName: string, list: BankMovementRow[], isInbound: boolean) => {
        const ws = workbook.addWorksheet(sheetName, {
            pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
        })
        ws.columns = [
            { width: 6 },
            { width: 22 },
            { width: 18 },
            { width: 40 },
            { width: 14 },
            { width: 14 },
            { width: 14 },
            { width: 16 },
        ]
        ws.mergeCells('A1:H1')
        ws.getCell('A1').value = title
        ws.getCell('A1').font = { name: 'Times New Roman', size: 14, bold: true }
        ws.getCell('A1').alignment = { horizontal: 'center' }

        ws.mergeCells('A2:H2')
        ws.getCell('A2').value = `${periodLine}${data.warehouseLabel ? `  |  Kho: ${data.warehouseLabel}` : ''}`
        ws.getCell('A2').font = { name: 'Times New Roman', size: 11, italic: true }
        ws.getCell('A2').alignment = { horizontal: 'center' }

        const headers = [
            'STT',
            'Danh mục',
            'Mã hàng',
            'Tên sản phẩm',
            'ĐVT',
            'Tồn trước',
            'Tồn sau',
            isInbound ? 'SL Nhập suy ra' : 'SL Xuất suy ra',
        ]
        const hr = ws.getRow(4)
        headers.forEach((h, i) => {
            const c = hr.getCell(i + 1)
            c.value = h
            c.font = { name: 'Times New Roman', size: 11, bold: true }
            c.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: isInbound ? 'FFD1FAE5' : 'FFFEE2E2' },
            }
            c.alignment = { horizontal: 'center', vertical: 'middle' }
            c.border = borderThin
        })
        hr.height = 24

        let idxRow = 5
        list.forEach((item, i) => {
            const r = ws.getRow(idxRow++)
            r.values = [
                i + 1,
                item.category || '',
                item.sku || '',
                item.productName,
                item.unit,
                item.openingQty,
                item.closingQty,
                isInbound ? item.inboundQty : item.outboundQty,
            ]
            r.eachCell((cell, colNumber) => {
                cell.font = { name: 'Times New Roman', size: 11 }
                cell.border = borderThin
                if (colNumber === 1 || colNumber === 5) {
                    cell.alignment = { horizontal: 'center', vertical: 'middle' }
                } else if (colNumber >= 6) {
                    cell.alignment = { horizontal: 'right', vertical: 'middle' }
                    cell.numFmt = '#,##0.###'
                } else {
                    cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }
                }
            })
            r.getCell(8).font = {
                name: 'Times New Roman',
                size: 11,
                bold: true,
                color: { argb: isInbound ? 'FF047857' : 'FFDC2626' },
            }
        })
    }

    addMovementSheet('BẢNG KÊ NHẬP KHO SUY RA TỪ ĐỐI CHIẾU TỒN LOT', 'Chi tiet Nhap suy ra', data.inboundRows, true)
    addMovementSheet('BẢNG KÊ XUẤT KHO SUY RA TỪ ĐỐI CHIẾU TỒN LOT', 'Chi tiet Xuat suy ra', data.outboundRows, false)

    const buffer = await workbook.xlsx.writeBuffer()
    const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const suffix = data.dateToIso || new Date().toISOString().slice(0, 10)
    saveAs(blob, `Bao_cao_ngan_hang_${suffix}.xlsx`)
}
