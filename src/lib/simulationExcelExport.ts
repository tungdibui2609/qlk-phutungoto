import ExcelJS from 'exceljs'
import {
    ReconciliationItem,
    ReconciliationSummary,
    SimulationWorkspaceState,
    roundKg,
} from './simulationReconciliation'

const HEADER_FILL: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E3A5F' },
}

const SUBHEADER_ERP_FILL: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF334155' },
}

const SUBHEADER_ADJ_FILL: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F766E' },
}

const TOTAL_FILL: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2E8F0' },
}

const BORDER_THIN: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
}

const NUM_FMT = '#,##0.##'

function statusLabel(status: ReconciliationItem['statusAfter']): string {
    if (status === 'matched') return 'Khớp'
    if (status === 'surplus') return 'Thừa (TT > LT)'
    return 'Thiếu (TT < LT)'
}

function applyStatusStyle(cell: ExcelJS.Cell, status: ReconciliationItem['statusAfter']) {
    if (status === 'matched') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } }
        cell.font = { bold: true, color: { argb: 'FF166534' }, size: 10 }
    } else if (status === 'surplus') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } }
        cell.font = { bold: true, color: { argb: 'FF92400E' }, size: 10 }
    } else {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } }
        cell.font = { bold: true, color: { argb: 'FF991B1B' }, size: 10 }
    }
}

export async function exportSimulationReconciliationToExcel(
    state: SimulationWorkspaceState,
    items: ReconciliationItem[],
    summary: ReconciliationSummary,
    companyName?: string
): Promise<void> {
    const wb = new ExcelJS.Workbook()
    wb.creator = 'AnyWarehouse Simulation'
    wb.created = new Date()

    const hasGe = Boolean(state.ge && state.ge.rows.length > 0)

    // =========================================================================
    // 1. Sheet: Tổng hợp (Trước & Sau ĐC)
    // =========================================================================
    const wsMain = wb.addWorksheet('Tổng hợp (Trước & Sau ĐC)', {
        views: [{ state: 'frozen', xSplit: 4, ySplit: 9 }],
    })

    const titleText = `BẢNG ĐỐI CHIẾU TỒN KHO — ${state.sessionName || 'MÔ PHỎNG'} (TRƯỚC & SAU ĐIỀU CHỈNH)`
    wsMain.mergeCells('A1:P1')
    const r1 = wsMain.getCell('A1')
    r1.value = titleText
    r1.font = { bold: true, size: 14, color: { argb: 'FF0F172A' } }
    r1.alignment = { vertical: 'middle', horizontal: 'left' }
    wsMain.getRow(1).height = 26

    wsMain.mergeCells('A2:P2')
    const r2 = wsMain.getCell('A2')
    r2.value = `${companyName ? companyName + ' | ' : ''}Kho: ${state.warehouseLabel || 'Chưa đặt tên'} | Kỳ: ${state.periodLabel || '—'} | Đơn vị: Kg`
    r2.font = { italic: true, size: 10, color: { argb: 'FF475569' } }

    // KPI Summary Row (Row 4-5)
    const kpiLabels = [
        ['A4:C4', 'TỒN ĐẦU KỲ (Kg)', 'A5:C5', summary.totalOpeningKg],
        ['D4:E4', 'TỔNG NHẬP (Kg)', 'D5:E5', summary.totalInboundKg],
        ['F4:G4', 'TỔNG XUẤT (Kg)', 'F5:G5', summary.totalOutboundKg],
        ['H4:I4', 'TỒN LÝ THUYẾT (Kg)', 'H5:I5', summary.totalTheoreticalAfterKg],
        ['J4:K4', 'TỒN THỰC TẾ (Kg)', 'J5:K5', summary.totalActualClosingKg],
        ['L4:M4', 'ĐC XUẤT NỘI BỘ (Kg)', 'L5:M5', summary.totalAdjOutboundKg],
        ['N4:P4', 'CHÊNH LỆCH TOÀN KHO (TT - LT)', 'N5:P5', summary.totalDiffAfterKg],
    ] as const

    for (const [lblRange, lbl, valRange, val] of kpiLabels) {
        wsMain.mergeCells(lblRange)
        wsMain.mergeCells(valRange)
        const lc = wsMain.getCell(lblRange.split(':')[0])
        lc.value = lbl
        lc.font = { bold: true, size: 9, color: { argb: 'FF475569' } }
        lc.alignment = { horizontal: 'center', vertical: 'middle' }
        lc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }

        const vc = wsMain.getCell(valRange.split(':')[0])
        vc.value = val
        vc.numFmt = NUM_FMT
        vc.font = { bold: true, size: 12, color: { argb: 'FF0F172A' } }
        vc.alignment = { horizontal: 'center', vertical: 'middle' }
    }
    wsMain.getRow(4).height = 18
    wsMain.getRow(5).height = 22

    wsMain.mergeCells('A6:P6')
    const r6 = wsMain.getCell('A6')
    r6.value = `Tổng số mã SP: ${summary.totalSkuCount}  |  Khớp: ${summary.matchedCount} mã  |  Thừa sau ĐC: ${summary.surplusCount} mã  |  Thiếu sau ĐC: ${summary.shortageCount} mã  |  Số mã có ĐC giả định: ${summary.adjustedSkuCount} mã`
    r6.font = { bold: true, size: 10, color: { argb: 'FF1E40AF' } }

    // Group Header (Row 8)
    wsMain.mergeCells('A8:D8')
    wsMain.getCell('A8').value = 'THÔNG TIN SẢN PHẨM'
    wsMain.getCell('A8').fill = HEADER_FILL

    wsMain.mergeCells('E8:J8')
    wsMain.getCell('E8').value = 'SỐ LIỆU TRƯỚC ĐIỀU CHỈNH (THEO CHỨNG TỪ / ERP)'
    wsMain.getCell('E8').fill = SUBHEADER_ERP_FILL

    wsMain.mergeCells('K8:P8')
    wsMain.getCell('K8').value = 'GIẢ ĐỊNH SAU ĐIỀU CHỈNH'
    wsMain.getCell('K8').fill = SUBHEADER_ADJ_FILL

    if (hasGe) {
        wsMain.mergeCells('Q8:R8')
        wsMain.getCell('Q8').value = 'ĐỐI CHIẾU GE'
        wsMain.getCell('Q8').fill = HEADER_FILL
    }

    const r8 = wsMain.getRow(8)
    r8.height = 22
    r8.eachCell(cell => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 }
        cell.alignment = { horizontal: 'center', vertical: 'middle' }
    })

    // Column Header (Row 9)
    const headers = [
        'STT',
        'Danh mục',
        'Mã SP',
        'Tên sản phẩm',
        'Tồn đầu (Kg)',
        'Tổng Nhập (Kg)',
        'Tổng Xuất (Kg)',
        'Tồn LT trước ĐC',
        'Tồn thực tế (Kg)',
        'Chênh lệch trước ĐC',
        'Điều chỉnh Xuất (Kg)',
        'Xuất sau ĐC',
        'Tồn LT sau ĐC',
        'Chênh lệch sau ĐC',
        'Trạng thái sau ĐC',
        'Ghi chú giải trình',
    ]
    if (hasGe) {
        headers.push('Tồn cuối GE (Kg)', 'Lệch TT - GE (Kg)')
    }

    const headerRow = wsMain.getRow(9)
    headerRow.height = 28
    headers.forEach((h, i) => {
        const cell = headerRow.getCell(i + 1)
        cell.value = h
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 }
        cell.fill = i < 4 ? HEADER_FILL : i < 10 ? SUBHEADER_ERP_FILL : i < 16 ? SUBHEADER_ADJ_FILL : HEADER_FILL
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        cell.border = BORDER_THIN
    })

    const dataStartRow = 10
    items.forEach((item, idx) => {
        const rIdx = dataStartRow + idx
        const row = wsMain.getRow(rIdx)
        row.getCell(1).value = idx + 1
        row.getCell(2).value = item.category
        row.getCell(3).value = item.sku
        row.getCell(4).value = item.productName
        row.getCell(5).value = item.openingKg
        row.getCell(6).value = item.inboundKg
        row.getCell(7).value = item.outboundKg
        row.getCell(8).value = { formula: `E${rIdx}+F${rIdx}-G${rIdx}`, result: item.theoreticalBeforeKg }
        row.getCell(9).value = item.actualClosingKg
        row.getCell(10).value = { formula: `I${rIdx}-H${rIdx}`, result: item.diffBeforeKg }
        row.getCell(11).value = item.adjOutboundKg
        row.getCell(12).value = { formula: `G${rIdx}+K${rIdx}`, result: item.outboundAfterKg }
        // Nếu có điều chỉnh tồn đầu hoặc nhập thì phản ánh vào kết quả sau ĐC
        const extraDelta = roundKg(item.adjOpeningKg + item.adjInboundKg)
        row.getCell(13).value =
            extraDelta === 0
                ? { formula: `E${rIdx}+F${rIdx}-L${rIdx}`, result: item.theoreticalAfterKg }
                : { formula: `E${rIdx}+F${rIdx}+(${extraDelta})-L${rIdx}`, result: item.theoreticalAfterKg }
        row.getCell(14).value = { formula: `I${rIdx}-M${rIdx}`, result: item.diffAfterKg }
        row.getCell(15).value = statusLabel(item.statusAfter)
        row.getCell(16).value = item.note

        if (hasGe) {
            row.getCell(17).value = item.geClosingKg ?? ''
            row.getCell(18).value = item.diffActualVsGe ?? ''
        }

        const colCount = headers.length
        for (let c = 1; c <= colCount; c++) {
            const cell = row.getCell(c)
            cell.border = BORDER_THIN
            cell.font = { size: 10 }
            if (c === 1) cell.alignment = { horizontal: 'center' }
            if (c >= 5 && c <= 14) {
                cell.numFmt = NUM_FMT
                cell.alignment = { horizontal: 'right' }
            }
            if (hasGe && (c === 17 || c === 18)) {
                cell.numFmt = NUM_FMT
                cell.alignment = { horizontal: 'right' }
            }
            if (c === 11 && item.adjOutboundKg !== 0) {
                cell.font = { bold: true, color: { argb: 'FF0F766E' }, size: 10 }
            }
            if (c === 14 && item.diffAfterKg !== 0) {
                cell.font = { bold: true, color: { argb: item.diffAfterKg < 0 ? 'FFDC2626' : 'FFD97706' }, size: 10 }
            }
        }
        applyStatusStyle(row.getCell(15), item.statusAfter)
    })

    // Total Row
    const totalRowIdx = dataStartRow + items.length
    const totalRow = wsMain.getRow(totalRowIdx)
    totalRow.height = 24
    totalRow.getCell(1).value = ''
    totalRow.getCell(2).value = 'TỔNG CỘNG TOÀN KHO'
    const lastDataRow = Math.max(dataStartRow, totalRowIdx - 1)
    const sumCols = hasGe ? [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 17, 18] : [5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
    for (const c of sumCols) {
        const colLetter = wsMain.getColumn(c).letter
        totalRow.getCell(c).value = { formula: `SUM(${colLetter}${dataStartRow}:${colLetter}${lastDataRow})` }
        totalRow.getCell(c).numFmt = NUM_FMT
        totalRow.getCell(c).alignment = { horizontal: 'right' }
    }
    for (let c = 1; c <= headers.length; c++) {
        const cell = totalRow.getCell(c)
        cell.fill = TOTAL_FILL
        cell.font = { bold: true, size: 10 }
        cell.border = BORDER_THIN
    }

    const colWidths = [6, 18, 22, 42, 14, 14, 14, 15, 15, 16, 15, 14, 15, 16, 16, 40]
    if (hasGe) colWidths.push(15, 15)
    colWidths.forEach((w, i) => {
        wsMain.getColumn(i + 1).width = w
    })

    // =========================================================================
    // 2. Sheet: Chỉ các mã lệch sau ĐC (sắp xếp theo |Chênh lệch sau ĐC| giảm dần)
    // =========================================================================
    const diffItems = items
        .filter(i => i.statusAfter !== 'matched')
        .sort((a, b) => Math.abs(b.diffAfterKg) - Math.abs(a.diffAfterKg))

    const wsDiff = wb.addWorksheet('Chỉ các mã lệch sau ĐC', {
        views: [{ state: 'frozen', xSplit: 4, ySplit: 4 }],
    })
    wsDiff.mergeCells('A1:P1')
    wsDiff.getCell('A1').value = 'CÁC MÃ CÒN CHÊNH LỆCH THỰC TẾ SAU ĐIỀU CHỈNH (XẾP TỪ LỚN ĐẾN NHỎ)'
    wsDiff.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF991B1B' } }
    wsDiff.getRow(1).height = 24

    wsDiff.mergeCells('A2:P2')
    wsDiff.getCell('A2').value = `Tổng ${diffItems.length} mã lệch | Sắp xếp theo |Chênh lệch sau ĐC| giảm dần`
    wsDiff.getCell('A2').font = { italic: true, size: 10, color: { argb: 'FF475569' } }

    const diffHeaderRow = wsDiff.getRow(4)
    diffHeaderRow.height = 26
    headers.slice(0, 16).forEach((h, i) => {
        const cell = diffHeaderRow.getCell(i + 1)
        cell.value = h
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 }
        cell.fill = HEADER_FILL
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        cell.border = BORDER_THIN
    })

    diffItems.forEach((item, idx) => {
        const row = wsDiff.getRow(5 + idx)
        row.values = [
            idx + 1,
            item.category,
            item.sku,
            item.productName,
            item.openingKg,
            item.inboundKg,
            item.outboundKg,
            item.theoreticalBeforeKg,
            item.actualClosingKg,
            item.diffBeforeKg,
            item.adjOutboundKg,
            item.outboundAfterKg,
            item.theoreticalAfterKg,
            item.diffAfterKg,
            statusLabel(item.statusAfter),
            item.note,
        ]
        for (let c = 1; c <= 16; c++) {
            const cell = row.getCell(c)
            cell.border = BORDER_THIN
            cell.font = { size: 10 }
            if (c >= 5 && c <= 14) {
                cell.numFmt = NUM_FMT
                cell.alignment = { horizontal: 'right' }
            }
        }
        applyStatusStyle(row.getCell(15), item.statusAfter)
    })
    colWidths.slice(0, 16).forEach((w, i) => {
        wsDiff.getColumn(i + 1).width = w
    })

    // =========================================================================
    // 3. Sheet: Bang_dieu_chinh_ERP
    // =========================================================================
    const wsAdj = wb.addWorksheet('Bang_dieu_chinh_ERP')
    const adjHeaders = ['Ngày chứng từ', 'Số phiếu GE2', 'Loại tác động', 'Mã SP tác động', 'Điều chỉnh (Kg)', 'Bút toán điều chỉnh', 'Diễn giải nguyên nhân']
    const adjHRow = wsAdj.getRow(1)
    adjHRow.height = 24
    adjHeaders.forEach((h, i) => {
        const cell = adjHRow.getCell(i + 1)
        cell.value = h
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 }
        cell.fill = SUBHEADER_ADJ_FILL
        cell.alignment = { horizontal: 'center', vertical: 'middle' }
        cell.border = BORDER_THIN
    })

    const fieldLabel = (f: string) => (f === 'opening' ? 'Tồn đầu' : f === 'inbound' ? 'Nhập' : 'Xuất')
    let adjRowIdx = 2
    for (const adj of state.adjustments) {
        if (adj.mode === 'transfer') {
            const amt = Math.abs(adj.amountKg)
            const rFrom = wsAdj.getRow(adjRowIdx++)
            rFrom.values = [
                adj.date,
                adj.voucherCode,
                fieldLabel(adj.field),
                adj.fromSku,
                -amt,
                `Giảm ${fieldLabel(adj.field)} do bị ghi nhầm (thực tế: ${adj.toSku || '—'})`,
                adj.reason,
            ]
            const rTo = wsAdj.getRow(adjRowIdx++)
            rTo.values = [
                adj.date,
                adj.voucherCode,
                fieldLabel(adj.field),
                adj.toSku || '',
                amt,
                `Tăng ${fieldLabel(adj.field)} về đúng mã (ERP ghi nhầm sang ${adj.fromSku})`,
                adj.reason,
            ]
            ;[rFrom, rTo].forEach(r => {
                for (let c = 1; c <= 7; c++) {
                    r.getCell(c).border = BORDER_THIN
                    r.getCell(c).font = { size: 10 }
                }
                r.getCell(5).numFmt = NUM_FMT
            })
        } else {
            const rSingle = wsAdj.getRow(adjRowIdx++)
            rSingle.values = [
                adj.date,
                adj.voucherCode,
                fieldLabel(adj.field),
                adj.fromSku,
                adj.amountKg,
                `Điều chỉnh đơn lẻ ${fieldLabel(adj.field)}`,
                adj.reason,
            ]
            for (let c = 1; c <= 7; c++) {
                rSingle.getCell(c).border = BORDER_THIN
                rSingle.getCell(c).font = { size: 10 }
            }
            rSingle.getCell(5).numFmt = NUM_FMT
        }
    }
    ;[14, 18, 14, 22, 16, 46, 52].forEach((w, i) => {
        wsAdj.getColumn(i + 1).width = w
    })

    // =========================================================================
    // 4. Sheet: Nhóm bù trừ cặp mã (nếu có)
    // =========================================================================
    if (state.offsetPairs.length > 0) {
        const wsPair = wb.addWorksheet('Bu_tru_cap_ma')
        const itemMap = new Map(items.map(i => [i.sku, i]))
        const pHeaders = ['STT', 'Nhóm nguyên nhân', 'Các Mã SP ghép cặp', 'Chênh lệch từng mã (Kg)', 'Chênh lệch ròng (Kg)', 'Diễn giải']
        const pHRow = wsPair.getRow(1)
        pHRow.height = 24
        pHeaders.forEach((h, i) => {
            const c = pHRow.getCell(i + 1)
            c.value = h
            c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 }
            c.fill = HEADER_FILL
            c.border = BORDER_THIN
        })
        state.offsetPairs.forEach((p, idx) => {
            const parts = p.skus.map(s => `${s}: ${itemMap.get(s)?.diffAfterKg ?? 0}`)
            const net = roundKg(p.skus.reduce((acc, s) => acc + (itemMap.get(s)?.diffAfterKg ?? 0), 0))
            const r = wsPair.getRow(2 + idx)
            r.values = [idx + 1, p.category || p.label, p.skus.join(' + '), parts.join(' | '), net, p.note]
            for (let c = 1; c <= 6; c++) {
                r.getCell(c).border = BORDER_THIN
                r.getCell(c).font = { size: 10 }
            }
            r.getCell(5).numFmt = NUM_FMT
        })
        ;[6, 28, 36, 40, 18, 50].forEach((w, i) => {
            wsPair.getColumn(i + 1).width = w
        })
    }

    // =========================================================================
    // 5. Các sheet dữ liệu đầu vào gốc (DL_Ton_dau, DL_Nhap_Xuat, DL_Ton_cuoi, DL_XNT_GE)
    // =========================================================================
    if (state.opening && state.opening.rows.length > 0) {
        const ws = wb.addWorksheet('DL_Ton_dau')
        ws.addRow(['Danh mục', 'Mã SP', 'Tên sản phẩm', 'ĐVT', 'Số lượng', 'Quy đổi (Kg)']).font = { bold: true }
        for (const r of state.opening.rows) {
            ws.addRow([r.category, r.sku, r.productName, r.unit, r.quantity, r.kg])
        }
        ;[18, 22, 42, 16, 12, 14].forEach((w, i) => { ws.getColumn(i + 1).width = w })
    }

    if (state.movements && state.movements.rows.length > 0) {
        const ws = wb.addWorksheet('DL_Nhap_Xuat')
        ws.addRow(['Ngày', 'Loại GD', 'Tên SP', 'Mã SP', 'Số lượng (Kg)', 'Ghi chú', 'Số Thùng', 'ĐV Quy đổi', 'MOVEMENT', 'Phiếu GE2']).font = { bold: true }
        const allMoves = state.includeOutsideProduction
            ? [...state.movements.rows, ...state.movements.outsideRows]
            : state.movements.rows
        for (const r of allMoves) {
            ws.addRow([
                r.date,
                r.direction === 'inbound' ? 'Nhập' : 'Xuất',
                r.productName,
                r.sku,
                r.kg,
                r.note,
                r.cartons ?? '',
                r.conversionUnit,
                r.movementType,
                r.erpVoucher,
            ])
        }
        ;[14, 10, 42, 22, 14, 24, 12, 12, 18, 20].forEach((w, i) => { ws.getColumn(i + 1).width = w })
    }

    if (state.closing && state.closing.rows.length > 0) {
        const ws = wb.addWorksheet('DL_Ton_cuoi')
        ws.addRow(['Danh mục', 'Mã SP', 'Tên sản phẩm', 'ĐVT', 'Số lượng', 'Quy đổi (Kg)']).font = { bold: true }
        for (const r of state.closing.rows) {
            ws.addRow([r.category, r.sku, r.productName, r.unit, r.quantity, r.kg])
        }
        ;[18, 22, 42, 16, 12, 14].forEach((w, i) => { ws.getColumn(i + 1).width = w })
    }

    if (state.ge && state.ge.rows.length > 0) {
        const ws = wb.addWorksheet('DL_XNT_GE')
        ws.addRow(['MÃ SỐ', 'TÊN SẢN PHẨM', 'ĐVT', 'SL TỒN ĐẦU', 'SL NHẬP', 'SL XUẤT', 'SL TỒN']).font = { bold: true }
        for (const r of state.ge.rows) {
            ws.addRow([r.sku, r.productName, r.unit, r.openingKg, r.inboundKg, r.outboundKg, r.closingKg])
        }
        ;[22, 44, 10, 14, 14, 14, 14].forEach((w, i) => { ws.getColumn(i + 1).width = w })
    }

    const buffer = await wb.xlsx.writeBuffer()
    const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    const safeName = (state.sessionName || 'Doi_chieu_ton_kho')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
    link.href = url
    link.download = `${safeName}_MoPhong.xlsx`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
}
