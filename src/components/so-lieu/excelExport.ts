import { DeliveryJournalRecord } from './types'
import { formatCompactRange, formatDateTime, getShiftLocalDateString } from './utils'

export interface SubShiftProductSummaryRow {
    product_name: string
    unit: string
    lot_code?: string
    in_qty: number
    out_qty: number
    count: number
}

const sanitizeFileName = (name: string) =>
    (name || 'Bao_cao')
        .replace(/[\\/:*?"<>|]/g, '_')
        .replace(/\s+/g, '_')
        .slice(0, 80)

export function extractSubShiftProducts(
    subShift: any,
    summarizeLines: (lines: DeliveryJournalRecord[], shift?: any) => any[]
): SubShiftProductSummaryRow[] {
    const subLines: DeliveryJournalRecord[] = subShift?._subLines || []
    if (subLines.length > 0) {
        return summarizeLines(subLines).map((p: any) => ({
            product_name: p.lot_code ? `${p.product_name || 'Hàng hóa'} [Lô: ${p.lot_code}]` : (p.product_name || 'Hàng hóa'),
            unit: p.unit || '',
            lot_code: p.lot_code || undefined,
            in_qty: Number(p.in_qty) || 0,
            out_qty: Number(p.out_qty) || 0,
            count: Number(p.count) || 0,
        }))
    }
    return Object.values(subShift?.summary_data?.products_summary || {}).map((p: any) => ({
        product_name: p.lot_code ? `${p.product_name || 'Hàng hóa'} [Lô: ${p.lot_code}]` : (p.product_name || 'Hàng hóa'),
        unit: p.unit || '',
        lot_code: p.lot_code || undefined,
        in_qty: Number(p.in_qty) || 0,
        out_qty: Number(p.out_qty) || 0,
        count: (Number(p.in_count) || 0) + (Number(p.out_count) || 0),
    }))
}

export async function exportSubShiftToExcel(params: {
    systemName: string
    jobName: string
    subShift: any
    isClosedShift?: boolean
    summarizeLines: (lines: DeliveryJournalRecord[], shift?: any) => any[]
}) {
    const { systemName, jobName, subShift, isClosedShift = true, summarizeLines } = params
    try {
        const ExcelJS = (await import('exceljs')).default
        const wb = new ExcelJS.Workbook()
        const subNum = subShift?.sub_shift_number ?? 1
        const subLines: DeliveryJournalRecord[] = subShift?._subLines || []
        const subProds = extractSubShiftProducts(subShift, summarizeLines)
        const totalIn = subProds.reduce((s, p) => s + p.in_qty, 0)
        const totalOut = subProds.reduce((s, p) => s + p.out_qty, 0)
        const totalCount = subLines.length > 0
            ? subLines.length
            : (subShift?.summary_data?.total_records ?? subProds.reduce((s, p) => s + p.count, 0))

        const isOngoing = Boolean(subShift?.is_auto_final && !isClosedShift)
        const rangeText = formatCompactRange(subShift?.from_time, subShift?.to_time, isOngoing)
        const titleLabel = subShift?.is_auto_final
            ? (isClosedShift ? `ĐỢT CUỐI CA #${subNum}` : `ĐỢT #${subNum} (ĐANG NHẬP)`)
            : `LẦN CHỐT CA TẠM #${subNum}`

        const ws1 = wb.addWorksheet(`Chốt ca tạm #${subNum}`)
        const rTitle = ws1.addRow([`BÁO CÁO ${titleLabel}`])
        rTitle.font = { bold: true, size: 14, color: { argb: 'FFB45309' } }
        ws1.mergeCells('A1:F1')

        ws1.addRow([`Công việc: ${jobName}`]).font = { bold: true, size: 11 }
        ws1.mergeCells('A2:F2')
        if (systemName) {
            ws1.addRow([`Kho: ${systemName}`])
            ws1.mergeCells(`A${ws1.rowCount}:F${ws1.rowCount}`)
        }
        ws1.addRow([`Thời gian: ${rangeText}`])
        ws1.mergeCells(`A${ws1.rowCount}:F${ws1.rowCount}`)
        ws1.addRow([`Người bàn giao: ${subShift?.closed_by_name || 'Nhân viên'}`])
        ws1.mergeCells(`A${ws1.rowCount}:F${ws1.rowCount}`)
        if (subShift?.notes) {
            ws1.addRow([`Ghi chú: ${subShift.notes}`])
            ws1.mergeCells(`A${ws1.rowCount}:F${ws1.rowCount}`)
        }
        ws1.addRow([`Tổng quan: Nhập +${totalIn} | Xuất -${totalOut} | ${totalCount} đợt giao nhận`]).font = { bold: true }
        ws1.mergeCells(`A${ws1.rowCount}:F${ws1.rowCount}`)
        ws1.addRow([])

        const h1 = ws1.addRow(['STT', 'Sản phẩm', 'ĐVT', 'Nhập (+)', 'Xuất (-)', 'Số đợt'])
        h1.font = { bold: true, color: { argb: 'FF1C1917' } }
        h1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } }
        h1.alignment = { vertical: 'middle' }
        h1.eachCell((cell, colNumber) => {
            cell.border = {
                top: { style: 'thin', color: { argb: 'FFD6D3D1' } },
                bottom: { style: 'thin', color: { argb: 'FFD6D3D1' } },
                left: { style: 'thin', color: { argb: 'FFD6D3D1' } },
                right: { style: 'thin', color: { argb: 'FFD6D3D1' } },
            }
            if (colNumber >= 4) cell.alignment = { horizontal: 'right', vertical: 'middle' }
            if (colNumber === 1) cell.alignment = { horizontal: 'center', vertical: 'middle' }
        })

        if (subProds.length === 0) {
            const emptyRow = ws1.addRow(['', '(Không có phát sinh hàng hóa trong đợt này)', '', 0, 0, 0])
            emptyRow.font = { italic: true, color: { argb: 'FF78716C' } }
        } else {
            subProds.forEach((p, idx) => {
                const row = ws1.addRow([idx + 1, p.product_name, p.unit, p.in_qty, p.out_qty, p.count])
                row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }
                row.getCell(2).alignment = { wrapText: true, vertical: 'middle' }
                row.getCell(3).alignment = { vertical: 'middle' }
                row.getCell(4).alignment = { horizontal: 'right', vertical: 'middle' }
                row.getCell(4).font = { bold: p.in_qty > 0, color: { argb: p.in_qty > 0 ? 'FF059669' : 'FF78716C' } }
                row.getCell(5).alignment = { horizontal: 'right', vertical: 'middle' }
                row.getCell(5).font = { bold: p.out_qty > 0, color: { argb: p.out_qty > 0 ? 'FFE11D48' : 'FF78716C' } }
                row.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' }
                row.eachCell(cell => {
                    cell.border = {
                        top: { style: 'hair', color: { argb: 'FFE7E5E4' } },
                        bottom: { style: 'hair', color: { argb: 'FFE7E5E4' } },
                        left: { style: 'hair', color: { argb: 'FFE7E5E4' } },
                        right: { style: 'hair', color: { argb: 'FFE7E5E4' } },
                    }
                })
            })
        }

        const totalRow = ws1.addRow(['', 'TỔNG CỘNG', '', totalIn, totalOut, totalCount])
        totalRow.font = { bold: true }
        totalRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F5F4' } }
        totalRow.getCell(4).font = { bold: true, color: { argb: 'FF059669' } }
        totalRow.getCell(4).alignment = { horizontal: 'right', vertical: 'middle' }
        totalRow.getCell(5).font = { bold: true, color: { argb: 'FFE11D48' } }
        totalRow.getCell(5).alignment = { horizontal: 'right', vertical: 'middle' }
        totalRow.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' }
        totalRow.eachCell(cell => {
            cell.border = {
                top: { style: 'thin', color: { argb: 'FFA8A29E' } },
                bottom: { style: 'thin', color: { argb: 'FFA8A29E' } },
                left: { style: 'thin', color: { argb: 'FFD6D3D1' } },
                right: { style: 'thin', color: { argb: 'FFD6D3D1' } },
            }
        })

        // Tổng hợp theo ĐVT nếu có >= 1 ĐVT
        const unitMap: Record<string, { unit: string; in_qty: number; out_qty: number }> = {}
        subProds.forEach(p => {
            const u = p.unit || 'ĐVT'
            if (!unitMap[u]) unitMap[u] = { unit: u, in_qty: 0, out_qty: 0 }
            unitMap[u].in_qty += p.in_qty
            unitMap[u].out_qty += p.out_qty
        })
        const unitRows = Object.values(unitMap)
        if (unitRows.length > 0) {
            ws1.addRow([])
            const uSec = ws1.addRow(['TỔNG HỢP THEO ĐƠN VỊ TÍNH'])
            uSec.font = { bold: true, size: 11 }
            const uHeader = ws1.addRow(['STT', 'Đơn vị tính', '', 'Tổng nhập (+)', 'Tổng xuất (-)', ''])
            uHeader.font = { bold: true }
            uHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E7FF' } }
            uHeader.getCell(4).alignment = { horizontal: 'right' }
            uHeader.getCell(5).alignment = { horizontal: 'right' }
            unitRows.forEach((u, idx) => {
                const ur = ws1.addRow([idx + 1, u.unit, '', u.in_qty, u.out_qty, ''])
                ur.getCell(1).alignment = { horizontal: 'center' }
                ur.getCell(4).alignment = { horizontal: 'right' }
                ur.getCell(4).font = { bold: true, color: { argb: 'FF059669' } }
                ur.getCell(5).alignment = { horizontal: 'right' }
                ur.getCell(5).font = { bold: true, color: { argb: 'FFE11D48' } }
            })
        }

        ws1.columns = [
            { width: 6 },
            { width: 52 },
            { width: 16 },
            { width: 14 },
            { width: 14 },
            { width: 10 },
        ]

        // Sheet 2: Chi tiết từng lượt giao nhận trong đợt (nếu có)
        if (subLines.length > 0) {
            const ws2 = wb.addWorksheet(`Chi tiết đợt #${subNum}`)
            const h2 = ws2.addRow(['STT', 'Thời gian', 'Mã đợt', 'Sản phẩm', 'Loại', 'Số lượng', 'ĐVT', 'Người thực hiện', 'Ghi chú'])
            h2.font = { bold: true }
            h2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } }
            subLines.forEach((l, idx) => {
                const isImport = l.to_department === 'Kho'
                ws2.addRow([
                    idx + 1,
                    formatDateTime(l.sent_at),
                    l.delivery_code || '',
                    l.item_name,
                    isImport ? 'Nhập (+)' : 'Xuất (-)',
                    Number(l.quantity_sent) || 0,
                    l.unit || '',
                    l.sent_by_name || '',
                    l.notes || '',
                ])
            })
            ws2.columns = [
                { width: 6 },
                { width: 20 },
                { width: 12 },
                { width: 48 },
                { width: 11 },
                { width: 11 },
                { width: 16 },
                { width: 22 },
                { width: 28 },
            ]
        }

        const buf = await wb.xlsx.writeBuffer()
        const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        const day = getShiftLocalDateString(subShift?.to_time || subShift?.from_time) || getShiftLocalDateString(new Date().toISOString())
        a.href = url
        a.download = `Chot-ca-tam_Dot-${subNum}_${sanitizeFileName(jobName)}_${day}.xlsx`
        a.click()
        URL.revokeObjectURL(url)
    } catch (err: any) {
        alert('Lỗi xuất Excel chốt ca tạm: ' + (err?.message || err))
    }
}

export async function exportAllSubShiftsToExcel(params: {
    systemName: string
    jobName: string
    subShifts: any[]
    isClosedShift?: boolean
    summarizeLines: (lines: DeliveryJournalRecord[], shift?: any) => any[]
}) {
    const { systemName, jobName, subShifts, isClosedShift = true, summarizeLines } = params
    if (!subShifts || subShifts.length === 0) return
    try {
        const ExcelJS = (await import('exceljs')).default
        const wb = new ExcelJS.Workbook()
        const ws = wb.addWorksheet('Tất cả lần chốt tạm')

        const rTitle = ws.addRow([`BÁO CÁO CÁC LẦN CHỐT CA TẠM (ĐỔI CA): ${jobName}`])
        rTitle.font = { bold: true, size: 14, color: { argb: 'FFB45309' } }
        ws.mergeCells('A1:I1')
        if (systemName) {
            ws.addRow([`Kho: ${systemName}`])
            ws.mergeCells(`A${ws.rowCount}:I${ws.rowCount}`)
        }
        ws.addRow([`Số lần chốt: ${subShifts.length} lần • Xuất lúc: ${formatDateTime(new Date().toISOString())}`])
        ws.mergeCells(`A${ws.rowCount}:I${ws.rowCount}`)
        ws.addRow([])

        const h = ws.addRow(['Đợt chốt tạm', 'Thời gian', 'Người bàn giao', 'Sản phẩm', 'ĐVT', 'Nhập (+)', 'Xuất (-)', 'Số đợt', 'Ghi chú'])
        h.font = { bold: true }
        h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } }

        let grandIn = 0
        let grandOut = 0
        let grandCount = 0

        subShifts.forEach(ss => {
            const subLines: DeliveryJournalRecord[] = ss._subLines || []
            const prods = extractSubShiftProducts(ss, summarizeLines)
            const isOngoing = Boolean(ss.is_auto_final && !isClosedShift)
            const rangeText = formatCompactRange(ss.from_time, ss.to_time, isOngoing)
            const label = ss.is_auto_final
                ? (isClosedShift ? `Đợt cuối #${ss.sub_shift_number}` : `Đợt #${ss.sub_shift_number} (Đang nhập)`)
                : `Lần #${ss.sub_shift_number}`

            if (prods.length === 0) {
                ws.addRow([label, rangeText, ss.closed_by_name || '', '(Không phát sinh)', '', 0, 0, 0, ss.notes || ''])
            } else {
                prods.forEach((p, idx) => {
                    const row = ws.addRow([
                        idx === 0 ? label : '',
                        idx === 0 ? rangeText : '',
                        idx === 0 ? (ss.closed_by_name || '') : '',
                        p.product_name,
                        p.unit,
                        p.in_qty,
                        p.out_qty,
                        p.count,
                        idx === 0 ? (ss.notes || '') : '',
                    ])
                    row.getCell(6).font = { bold: p.in_qty > 0, color: { argb: p.in_qty > 0 ? 'FF059669' : 'FF78716C' } }
                    row.getCell(7).font = { bold: p.out_qty > 0, color: { argb: p.out_qty > 0 ? 'FFE11D48' : 'FF78716C' } }
                })
                const subIn = prods.reduce((s, p) => s + p.in_qty, 0)
                const subOut = prods.reduce((s, p) => s + p.out_qty, 0)
                const subCount = subLines.length > 0 ? subLines.length : prods.reduce((s, p) => s + p.count, 0)
                grandIn += subIn
                grandOut += subOut
                grandCount += subCount
                const subTotalRow = ws.addRow(['', '', '', `Cộng ${label}`, '', subIn, subOut, subCount, ''])
                subTotalRow.font = { bold: true }
                subTotalRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F5F4' } }
            }
        })

        const grandRow = ws.addRow(['', '', '', 'TỔNG CỘNG TẤT CẢ CÁC ĐỢT', '', grandIn, grandOut, grandCount, ''])
        grandRow.font = { bold: true }
        grandRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } }

        ws.columns = [
            { width: 20 },
            { width: 28 },
            { width: 20 },
            { width: 46 },
            { width: 16 },
            { width: 12 },
            { width: 12 },
            { width: 10 },
            { width: 28 },
        ]

        const buf = await wb.xlsx.writeBuffer()
        const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        const day = getShiftLocalDateString(subShifts[subShifts.length - 1]?.to_time || new Date().toISOString())
        a.href = url
        a.download = `Chot-ca-tam_Tat-ca_${sanitizeFileName(jobName)}_${day}.xlsx`
        a.click()
        URL.revokeObjectURL(url)
    } catch (err: any) {
        alert('Lỗi xuất Excel tất cả lần chốt ca tạm: ' + (err?.message || err))
    }
}

export async function exportDoneShiftToExcel(params: {
    systemName: string
    shift: any
    lines: DeliveryJournalRecord[]
    doneSubShifts: any[]
    buildEffectiveSubShifts: (subShifts: any[], lines: DeliveryJournalRecord[], shift: any) => any[]
    summarizeLines: (lines: DeliveryJournalRecord[], shift?: any) => any[]
}) {
    const { systemName, shift, lines, doneSubShifts, buildEffectiveSubShifts, summarizeLines } = params
    try {
        const ExcelJS = (await import('exceljs')).default
        const wb = new ExcelJS.Workbook()
        const jobName = shift.summary_data?.job_name || shift.notes || 'Công việc'

        const ws1 = wb.addWorksheet('Tổng hợp')
        ws1.addRow([`BÁO CÁO CÔNG VIỆC: ${jobName}`]).font = { bold: true, size: 14 }
        ws1.addRow([`Kho: ${systemName}`])
        ws1.addRow([`Thời gian: ${formatDateTime(shift.opened_at)} → ${formatDateTime(shift.closed_at)}`])
        ws1.addRow([`Người chốt: ${shift.closed_by_name || ''}`])
        ws1.addRow([])
        const h1 = ws1.addRow(['STT', 'Sản phẩm', 'ĐVT', 'Tổng nhập (+)', 'Tổng xuất (-)', 'Số đợt'])
        h1.font = { bold: true }
        summarizeLines(lines).forEach((r, i) => ws1.addRow([i + 1, r.lot_code ? `${r.product_name} [Lô: ${r.lot_code}]` : r.product_name, r.unit, r.in_qty, r.out_qty, r.count]))
        ws1.columns = [{ width: 6 }, { width: 50 }, { width: 16 }, { width: 14 }, { width: 14 }, { width: 10 }]

        const ws2 = wb.addWorksheet('Chi tiết')
        const h2 = ws2.addRow(['STT', 'Thời gian', 'Đợt', 'Sản phẩm', 'Loại', 'Số lượng', 'ĐVT', 'Người thực hiện'])
        h2.font = { bold: true }
        lines.forEach((l, i) => {
            const isImport = l.to_department === 'Kho'
            ws2.addRow([i + 1, formatDateTime(l.sent_at), l.delivery_code || '', l.item_name, isImport ? 'Nhập' : 'Xuất', l.quantity_sent, l.unit, l.sent_by_name || ''])
        })
        ws2.columns = [{ width: 6 }, { width: 20 }, { width: 10 }, { width: 50 }, { width: 8 }, { width: 10 }, { width: 16 }, { width: 22 }]

        const effectiveSubs = buildEffectiveSubShifts(doneSubShifts, lines, shift)
        if (effectiveSubs.length > 0) {
            const ws3 = wb.addWorksheet('Chốt ca tạm')
            const h3 = ws3.addRow(['Đợt chốt tạm', 'Từ lúc', 'Đến lúc', 'Người chốt tạm', 'Sản phẩm', 'ĐVT', 'Nhập (+)', 'Xuất (-)', 'Ghi chú'])
            h3.font = { bold: true }
            effectiveSubs.forEach(ss => {
                const subLines: DeliveryJournalRecord[] = ss._subLines || []
                const prods = subLines.length > 0
                    ? summarizeLines(subLines)
                    : Object.values(ss.summary_data?.products_summary || {}).map((p: any) => ({
                        product_name: p.product_name,
                        unit: p.unit,
                        in_qty: p.in_qty || 0,
                        out_qty: p.out_qty || 0,
                        count: (p.in_count || 0) + (p.out_count || 0)
                    }))
                if (prods.length === 0) {
                    ws3.addRow([`Lần #${ss.sub_shift_number}`, formatDateTime(ss.from_time), formatDateTime(ss.to_time), ss.closed_by_name || '', '(Không phát sinh)', '', 0, 0, ss.notes || ''])
                } else {
                    prods.forEach((p: any) => {
                        ws3.addRow([`Lần #${ss.sub_shift_number}`, formatDateTime(ss.from_time), formatDateTime(ss.to_time), ss.closed_by_name || '', p.product_name, p.unit, p.in_qty, p.out_qty, ss.notes || ''])
                    })
                }
            })
            ws3.columns = [{ width: 14 }, { width: 20 }, { width: 20 }, { width: 22 }, { width: 45 }, { width: 16 }, { width: 12 }, { width: 12 }, { width: 30 }]
        }

        const buf = await wb.xlsx.writeBuffer()
        const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        const day = shift.closed_at ? new Date(shift.closed_at).toISOString().slice(0, 10) : ''
        a.href = url
        a.download = `So-lieu_${jobName.replace(/[\\/:*?"<>|]/g, '_')}_${day}.xlsx`
        a.click()
        URL.revokeObjectURL(url)
    } catch (err: any) {
        alert('Lỗi xuất Excel: ' + (err?.message || err))
    }
}

export async function exportMultiShiftsToExcel(params: {
    systemName: string
    reportTitle: string
    shifts: any[]
    lines: DeliveryJournalRecord[]
    fileName: string
    aggregateShiftsProducts: (shifts: any[], lines: DeliveryJournalRecord[]) => any[]
}) {
    const { systemName, reportTitle, shifts, lines, fileName, aggregateShiftsProducts } = params
    try {
        const ExcelJS = (await import('exceljs')).default
        const wb = new ExcelJS.Workbook()

        // 1. Sheet Tổng hợp
        const ws1 = wb.addWorksheet('Tổng hợp')
        const titleRow = ws1.addRow([reportTitle.toUpperCase()])
        titleRow.font = { bold: true, size: 14 }
        ws1.addRow([`Kho: ${systemName}`])
        ws1.addRow([`Số công việc tham gia: ${shifts.length} công việc`])
        ws1.addRow([`Thời gian xuất: ${formatDateTime(new Date().toISOString())}`])
        ws1.addRow([])

        // Bảng mặt hàng
        const hSec1 = ws1.addRow(['1. TỔNG HỢP THEO MẶT HÀNG'])
        hSec1.font = { bold: true, size: 11 }
        const h1 = ws1.addRow(['STT', 'Sản phẩm', 'Công việc', 'ĐVT', 'Tổng nhập (+)', 'Tổng xuất (-)', 'Số đợt'])
        h1.font = { bold: true }
        h1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E7FF' } }

        const prodRows = aggregateShiftsProducts(shifts, lines)

        prodRows.forEach((r, idx) => {
            const jobListStr = (r.jobs || []).map((j: any) => j.name).join(', ')
            ws1.addRow([
                idx + 1,
                r.product_name,
                jobListStr,
                r.unit,
                r.in_qty,
                r.out_qty,
                r.count
            ])
        })
        ws1.addRow([])

        // Bảng Đơn vị tính
        const hSec2 = ws1.addRow(['2. TỔNG HỢP THEO ĐƠN VỊ TÍNH'])
        hSec2.font = { bold: true, size: 11 }
        const h2 = ws1.addRow(['STT', 'Đơn vị tính', 'Tổng nhập (+)', 'Tổng xuất (-)'])
        h2.font = { bold: true }
        h2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E7FF' } }

        const unitMap: Record<string, { unit: string; in_qty: number; out_qty: number }> = {}
        prodRows.forEach(r => {
            const u = r.unit || 'ĐVT'
            if (!unitMap[u]) unitMap[u] = { unit: u, in_qty: 0, out_qty: 0 }
            unitMap[u].in_qty += r.in_qty
            unitMap[u].out_qty += r.out_qty
        })
        Object.values(unitMap).forEach((u, idx) => {
            ws1.addRow([
                idx + 1,
                u.unit,
                u.in_qty,
                u.out_qty
            ])
        })
        ws1.addRow([])

        // Bảng Danh sách công việc
        const hSec3 = ws1.addRow(['3. DANH SÁCH CÁC CÔNG VIỆC'])
        hSec3.font = { bold: true, size: 11 }
        const h3 = ws1.addRow(['STT', 'Tên công việc', 'Trạng thái', 'Mở lúc', 'Đóng lúc', 'Người phụ trách', 'Số SP', 'Số đợt'])
        h3.font = { bold: true }
        h3.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E7FF' } }

        shifts.forEach((s, idx) => {
            const pCount = Object.keys(s.summary_data?.products_summary || {}).length
            const rCount = s.summary_data?.total_records ?? 0
            ws1.addRow([
                idx + 1,
                s.summary_data?.job_name || s.notes || `Công việc #${idx + 1}`,
                s.status === 'closed' ? 'Đã chốt' : 'Đang mở',
                formatDateTime(s.opened_at),
                s.closed_at ? formatDateTime(s.closed_at) : 'Chưa chốt',
                s.closed_by_name || s.opened_by_name || '',
                pCount,
                rCount
            ])
        })

        ws1.columns = [
            { width: 6 },
            { width: 45 },
            { width: 18 },
            { width: 14 },
            { width: 14 },
            { width: 14 },
            { width: 18 },
            { width: 10 }
        ]

        // 2. Sheet Chi tiết nhật ký
        if (lines.length > 0) {
            const ws2 = wb.addWorksheet('Chi tiết đợt')
            const hLine = ws2.addRow(['STT', 'Thời gian', 'Mã công việc', 'Đợt', 'Sản phẩm', 'Loại', 'Số lượng', 'ĐVT', 'Người thực hiện', 'Ghi chú'])
            hLine.font = { bold: true }
            hLine.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E7FF' } }

            const shiftMap: Record<string, string> = {}
            shifts.forEach(s => {
                shiftMap[s.id] = s.summary_data?.job_name || s.notes || 'Công việc'
            })

            lines.forEach((l, idx) => {
                const isImport = l.to_department === 'Kho'
                const m = (l.notes || '').match(/\[CV_ID:\s*([^\]]+)\]/i)
                const sId = m ? m[1].trim() : ''
                const jName = shiftMap[sId] || ''
                ws2.addRow([
                    idx + 1,
                    formatDateTime(l.sent_at),
                    jName,
                    l.delivery_code || '',
                    l.item_name,
                    isImport ? 'Nhập (+)' : 'Xuất (-)',
                    l.quantity_sent,
                    l.unit,
                    l.sent_by_name || '',
                    l.notes || ''
                ])
            })

            ws2.columns = [
                { width: 6 },
                { width: 20 },
                { width: 30 },
                { width: 10 },
                { width: 45 },
                { width: 12 },
                { width: 12 },
                { width: 14 },
                { width: 22 },
                { width: 30 }
            ]
        }

        const buf = await wb.xlsx.writeBuffer()
        const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${fileName}.xlsx`
        a.click()
        URL.revokeObjectURL(url)
    } catch (err: any) {
        alert('Lỗi xuất Excel: ' + (err?.message || err))
    }
}
