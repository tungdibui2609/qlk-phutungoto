'use client'

import ExcelJS from 'exceljs'
import { saveAs } from 'file-saver'
import { format } from 'date-fns'
import type { CompanyInfo } from '@/hooks/usePrintCompanyInfo'
import type { CategorySummaryReportResult } from '@/lib/categorySummaryReport'
import { renderChartPng, CHART_PALETTE } from '@/lib/chartImage'

export interface CategorySummaryExcelOptions {
    report: CategorySummaryReportResult
    companyInfo: CompanyInfo | null
    systemName: string
    branchLabel: string
    filterSummary: string
    reportTitle?: string
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
}

const DARK_BORDER: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF334155' } },
    left: { style: 'thin', color: { argb: 'FF334155' } },
    bottom: { style: 'thin', color: { argb: 'FF334155' } },
    right: { style: 'thin', color: { argb: 'FF334155' } }
}

const HEADER_BLUE_FILL: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF00A8E8' }
}

const GROUP_YELLOW_FILL: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFFFF2CC' }
}

const TOTAL_YELLOW_FILL: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFFDE047' }
}

const ZEBRA_FILL: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF8FAFC' }
}

function setNumFormat(cell: ExcelJS.Cell, val: number) {
    cell.value = val
    cell.alignment = { horizontal: 'right', vertical: 'middle' }
    cell.numFmt = Number.isInteger(val) ? '#,##0' : '#,##0.##'
}

function styleRange(
    ws: ExcelJS.Worksheet,
    rowNumber: number,
    startCol: number,
    endCol: number,
    style: {
        fill?: ExcelJS.Fill
        font?: Partial<ExcelJS.Font>
        border?: Partial<ExcelJS.Borders>
    }
) {
    const row = ws.getRow(rowNumber)
    for (let c = startCol; c <= endCol; c++) {
        const cell = row.getCell(c)
        if (style.fill) cell.fill = style.fill
        if (style.font) cell.font = { ...cell.font, ...style.font }
        if (style.border) cell.border = style.border
    }
}

export async function exportCategorySummaryToExcel(options: CategorySummaryExcelOptions) {
    const {
        report,
        companyInfo,
        systemName,
        branchLabel,
        filterSummary,
        reportTitle = 'TỔNG TỒN KHO HÀNG HÓA THEO DANH MỤC'
    } = options

    const workbook = new ExcelJS.Workbook()
    workbook.creator = 'Anywarehouse WMS'
    workbook.created = new Date()

    // =========================================================================
    // SHEET 1: TỔNG HỢP BÁO CÁO (Bố cục 2 cụm song song chuẩn đẹp như mẫu)
    // =========================================================================
    const ws = workbook.addWorksheet('Tong Hop Bao Cao', {
        views: [{ showGridLines: true }]
    })

    ws.columns = [
        { key: 'l_stt', width: 7 },      // A
        { key: 'l_name', width: 38 },    // B
        { key: 'l_kg', width: 18 },      // C
        { key: 'spacer', width: 3 },     // D
        { key: 'r_c1', width: 8 },       // E
        { key: 'r_c2', width: 36 },      // F
        { key: 'r_c3', width: 16 },      // G
        { key: 'r_c4', width: 15 },      // H
        { key: 'r_c5', width: 15 },      // I
        { key: 'r_c6', width: 13 }       // J
    ]

    ws.pageSetup = {
        orientation: 'landscape',
        paperSize: 9, // A4
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 }
    }

    // Header công ty & Tiêu đề
    let headerEndRow = 1
    if (companyInfo?.name) {
        ws.mergeCells(`A${headerEndRow}:J${headerEndRow}`)
        const c = ws.getCell(`A${headerEndRow}`)
        c.value = companyInfo.name.toUpperCase()
        c.font = { name: 'Arial', bold: true, size: 11, color: { argb: 'FF0F172A' } }
        headerEndRow++
    }
    if (companyInfo?.address) {
        ws.mergeCells(`A${headerEndRow}:J${headerEndRow}`)
        const c = ws.getCell(`A${headerEndRow}`)
        c.value = `Địa chỉ: ${companyInfo.address}${companyInfo.phone ? `  |  ĐT: ${companyInfo.phone}` : ''}`
        c.font = { name: 'Arial', size: 9, color: { argb: 'FF475569' } }
        headerEndRow++
    }

    ws.mergeCells(`A${headerEndRow}:J${headerEndRow}`)
    const titleCell = ws.getCell(`A${headerEndRow}`)
    titleCell.value = reportTitle
    titleCell.font = { name: 'Arial', bold: true, size: 16, color: { argb: 'FF0C4A6E' } }
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' }
    ws.getRow(headerEndRow).height = 28
    headerEndRow++

    ws.mergeCells(`A${headerEndRow}:J${headerEndRow}`)
    const subCell = ws.getCell(`A${headerEndRow}`)
    subCell.value = `Phân hệ: ${systemName}  •  Chi nhánh: ${branchLabel}  •  Ngày xuất: ${format(new Date(), 'dd/MM/yyyy HH:mm')}`
    subCell.font = { name: 'Arial', italic: true, size: 10, color: { argb: 'FF475569' } }
    subCell.alignment = { horizontal: 'center', vertical: 'middle' }
    ws.getRow(headerEndRow).height = 18
    headerEndRow++

    if (filterSummary) {
        ws.mergeCells(`A${headerEndRow}:J${headerEndRow}`)
        const fCell = ws.getCell(`A${headerEndRow}`)
        fCell.value = filterSummary
        fCell.font = { name: 'Arial', size: 9, color: { argb: 'FF64748B' } }
        fCell.alignment = { horizontal: 'center', vertical: 'middle' }
        ws.getRow(headerEndRow).height = 16
        headerEndRow++
    }

    const startTableRow = headerEndRow + 1

    // -------------------------------------------------------------------------
    // CỤM TRÁI (Cột A-C): TỒN KHO THEO DANH MỤC (TỪ TỒN KHO THEO LOT)
    // -------------------------------------------------------------------------
    let leftRow = startTableRow

    if (report.lotSections.length === 0) {
        ws.mergeCells(`A${leftRow}:C${leftRow}`)
        ws.getCell(`A${leftRow}`).value = 'Không có dữ liệu tồn kho theo LOT'
        ws.getCell(`A${leftRow}`).font = { name: 'Arial', italic: true, size: 10, color: { argb: 'FF64748B' } }
        leftRow++
    } else {
        // Header bảng bên trái
        const lh = ws.getRow(leftRow)
        lh.height = 24
        lh.getCell(1).value = 'STT'
        lh.getCell(2).value = 'Tên sản phẩm'
        lh.getCell(3).value = 'Quy đổi (Kg)'
        styleRange(ws, leftRow, 1, 3, {
            fill: HEADER_BLUE_FILL,
            font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FFFFFFFF' } },
            border: DARK_BORDER
        })
        lh.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }
        lh.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' }
        lh.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' }
        leftRow++

        for (const section of report.lotSections) {
            // Dòng tiêu đề danh mục (vàng kem)
            ws.mergeCells(`A${leftRow}:B${leftRow}`)
            const gr = ws.getRow(leftRow)
            gr.height = 22
            gr.getCell(1).value = `DANH MỤC: ${section.categoryName.toUpperCase()}`
            gr.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' }
            setNumFormat(gr.getCell(3), section.totalKg)
            styleRange(ws, leftRow, 1, 3, {
                fill: GROUP_YELLOW_FILL,
                font: { name: 'Arial', bold: true, italic: true, size: 10, color: { argb: 'FF7C2D12' } },
                border: DARK_BORDER
            })
            leftRow++

            section.items.forEach((item, idx) => {
                const r = ws.getRow(leftRow)
                r.height = 20
                r.getCell(1).value = idx + 1
                r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }
                r.getCell(2).value = item.productName
                r.getCell(2).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }
                setNumFormat(r.getCell(3), item.qtyKg)
                styleRange(ws, leftRow, 1, 3, {
                    fill: idx % 2 === 1 ? ZEBRA_FILL : undefined,
                    font: { name: 'Arial', size: 10, color: { argb: 'FF0F172A' } },
                    border: THIN_BORDER
                })
                r.getCell(3).font = { name: 'Arial', bold: true, size: 10, color: { argb: 'FF0F172A' } }
                leftRow++
            })
        }

        // Dòng tổng cộng cụm trái
        ws.mergeCells(`A${leftRow}:B${leftRow}`)
        const lt = ws.getRow(leftRow)
        lt.height = 24
        lt.getCell(1).value = 'TỔNG TỒN KHO TẠI KHO (LOT)'
        lt.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' }
        setNumFormat(lt.getCell(3), report.totals.lotKg)
        styleRange(ws, leftRow, 1, 3, {
            fill: TOTAL_YELLOW_FILL,
            font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FF0F172A' } },
            border: DARK_BORDER
        })
        leftRow++
    }

    // -------------------------------------------------------------------------
    // CỤM PHẢI (Cột E-J):
    //   1. BẢNG TỔNG HỢP CÁC DANH MỤC & KÝ GỬI
    //   2. DANH MỤC: HÀNG HÓA KÝ GỬI (Quy đổi Kg)
    //   3. CHI TIẾT TỪNG KHO KÝ GỬI (Tổng nhập, Tổng xuất, Tồn kho, Số cont)
    // -------------------------------------------------------------------------
    let rightRow = startTableRow

    // --- 1. Bảng tổng hợp ---
    const ovHeader = ws.getRow(rightRow)
    ovHeader.height = 24
    ovHeader.getCell(5).value = 'STT'
    ovHeader.getCell(6).value = 'Danh mục hàng hóa'
    ovHeader.getCell(7).value = 'Quy đổi (Kg)'
    ovHeader.getCell(8).value = 'Tỷ trọng (%)'
    styleRange(ws, rightRow, 5, 8, {
        fill: HEADER_BLUE_FILL,
        font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FFFFFFFF' } },
        border: DARK_BORDER
    })
    for (let c = 5; c <= 8; c++) {
        ovHeader.getCell(c).alignment = { horizontal: 'center', vertical: 'middle' }
    }
    rightRow++

    report.overviewRows.forEach((ov, idx) => {
        const r = ws.getRow(rightRow)
        r.height = 21
        r.getCell(5).value = idx + 1
        r.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' }
        r.getCell(6).value = ov.label.toUpperCase()
        r.getCell(6).alignment = { horizontal: 'left', vertical: 'middle' }
        setNumFormat(r.getCell(7), ov.totalKg)
        r.getCell(8).value = ov.percent / 100
        r.getCell(8).numFmt = '0.0%'
        r.getCell(8).alignment = { horizontal: 'right', vertical: 'middle' }
        styleRange(ws, rightRow, 5, 8, {
            fill: GROUP_YELLOW_FILL,
            font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FF0F172A' } },
            border: DARK_BORDER
        })
        rightRow++
    })

    // Tổng cộng toàn hệ thống
    ws.mergeCells(`E${rightRow}:F${rightRow}`)
    const ovTotal = ws.getRow(rightRow)
    ovTotal.height = 24
    ovTotal.getCell(5).value = 'TỔNG CỘNG TOÀN BỘ'
    ovTotal.getCell(5).alignment = { horizontal: 'left', vertical: 'middle' }
    setNumFormat(ovTotal.getCell(7), report.totals.grandTotalKg)
    ovTotal.getCell(8).value = 1
    ovTotal.getCell(8).numFmt = '0.0%'
    ovTotal.getCell(8).alignment = { horizontal: 'right', vertical: 'middle' }
    styleRange(ws, rightRow, 5, 8, {
        fill: TOTAL_YELLOW_FILL,
        font: { name: 'Arial', bold: true, size: 11, color: { argb: 'FF0F172A' } },
        border: DARK_BORDER
    })
    rightRow += 2

    // --- 2. Bảng DANH MỤC: HÀNG HÓA KÝ GỬI ---
    if (report.consignmentSummaryRows.length > 0) {
        const ch = ws.getRow(rightRow)
        ch.height = 24
        ch.getCell(5).value = 'STT'
        ws.mergeCells(`F${rightRow}:G${rightRow}`)
        ch.getCell(6).value = 'Tên sản phẩm'
        ch.getCell(8).value = 'Quy đổi (Kg)'
        styleRange(ws, rightRow, 5, 8, {
            fill: HEADER_BLUE_FILL,
            font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FFFFFFFF' } },
            border: DARK_BORDER
        })
        ch.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' }
        ch.getCell(6).alignment = { horizontal: 'center', vertical: 'middle' }
        ch.getCell(8).alignment = { horizontal: 'center', vertical: 'middle' }
        rightRow++

        ws.mergeCells(`E${rightRow}:G${rightRow}`)
        const cg = ws.getRow(rightRow)
        cg.height = 22
        cg.getCell(5).value = 'DANH MỤC: HÀNG HÓA KÝ GỬI'
        cg.getCell(5).alignment = { horizontal: 'left', vertical: 'middle' }
        setNumFormat(cg.getCell(8), report.totals.consignmentKg)
        styleRange(ws, rightRow, 5, 8, {
            fill: GROUP_YELLOW_FILL,
            font: { name: 'Arial', bold: true, italic: true, size: 10, color: { argb: 'FF7C2D12' } },
            border: DARK_BORDER
        })
        rightRow++

        report.consignmentSummaryRows.forEach((item, idx) => {
            const r = ws.getRow(rightRow)
            r.height = 20
            r.getCell(5).value = idx + 1
            r.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' }
            ws.mergeCells(`F${rightRow}:G${rightRow}`)
            r.getCell(6).value = item.displayName
            r.getCell(6).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }
            setNumFormat(r.getCell(8), item.balanceKg)
            styleRange(ws, rightRow, 5, 8, {
                fill: idx % 2 === 1 ? ZEBRA_FILL : undefined,
                font: { name: 'Arial', size: 10, color: { argb: 'FF0F172A' } },
                border: THIN_BORDER
            })
            r.getCell(8).font = { name: 'Arial', bold: true, size: 10, color: { argb: 'FF0F172A' } }
            rightRow++
        })

        rightRow++
    }

    // --- 3. Chi tiết từng Kho ký gửi (giống bảng HÀNG HÓA TẠI KHO LOTTE) ---
    for (const wh of report.consignmentWarehouseSections) {
        const whHeader = ws.getRow(rightRow)
        whHeader.height = 26
        ws.mergeCells(`E${rightRow}:F${rightRow}`)
        whHeader.getCell(5).value = 'Tên SP'
        whHeader.getCell(7).value = `Tổng nhập\n(${wh.primaryUnit || 'ĐVT'})`
        whHeader.getCell(8).value = `Tổng xuất\n(${wh.primaryUnit || 'ĐVT'})`
        whHeader.getCell(9).value = `Tồn kho\n(${wh.primaryUnit || 'ĐVT'})`
        whHeader.getCell(10).value = 'Số cont'
        styleRange(ws, rightRow, 5, 10, {
            fill: HEADER_BLUE_FILL,
            font: { name: 'Arial', bold: true, size: 9, color: { argb: 'FFFFFFFF' } },
            border: DARK_BORDER
        })
        for (let c = 5; c <= 10; c++) {
            whHeader.getCell(c).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        }
        rightRow++

        ws.mergeCells(`E${rightRow}:J${rightRow}`)
        const whGroup = ws.getRow(rightRow)
        whGroup.height = 21
        whGroup.getCell(5).value = `DANH MỤC: HÀNG HÓA TẠI ${wh.warehouseName.toUpperCase()}`
        whGroup.getCell(5).alignment = { horizontal: 'left', vertical: 'middle' }
        styleRange(ws, rightRow, 5, 10, {
            fill: GROUP_YELLOW_FILL,
            font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FF7C2D12' } },
            border: DARK_BORDER
        })
        rightRow++

        wh.items.forEach((item, idx) => {
            const r = ws.getRow(rightRow)
            r.height = 20
            ws.mergeCells(`E${rightRow}:F${rightRow}`)
            r.getCell(5).value = item.productName
            r.getCell(5).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }
            setNumFormat(r.getCell(7), item.totalIn)
            setNumFormat(r.getCell(8), item.totalOut)
            setNumFormat(r.getCell(9), item.balance)
            if (item.containers !== null) {
                setNumFormat(r.getCell(10), item.containers)
            } else {
                r.getCell(10).value = '-'
                r.getCell(10).alignment = { horizontal: 'center', vertical: 'middle' }
            }
            styleRange(ws, rightRow, 5, 10, {
                fill: idx % 2 === 1 ? ZEBRA_FILL : undefined,
                font: { name: 'Arial', size: 9, color: { argb: 'FF0F172A' } },
                border: THIN_BORDER
            })
            rightRow++
        })

        // Tổng kho ký gửi
        ws.mergeCells(`E${rightRow}:F${rightRow}`)
        const wt = ws.getRow(rightRow)
        wt.height = 22
        wt.getCell(5).value = `TỔNG ${wh.warehouseName.toUpperCase()}`
        wt.getCell(5).alignment = { horizontal: 'left', vertical: 'middle' }
        setNumFormat(wt.getCell(7), wh.totalIn)
        setNumFormat(wt.getCell(8), wh.totalOut)
        setNumFormat(wt.getCell(9), wh.totalBalance)
        if (wh.hasAnyContainerConfig) {
            setNumFormat(wt.getCell(10), wh.totalContainers)
        } else {
            wt.getCell(10).value = '-'
            wt.getCell(10).alignment = { horizontal: 'center', vertical: 'middle' }
        }
        styleRange(ws, rightRow, 5, 10, {
            fill: TOTAL_YELLOW_FILL,
            font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FF0F172A' } },
            border: DARK_BORDER
        })
        rightRow += 2
    }

    // =========================================================================
    // SHEET 2: BIỂU ĐỒ TRỰC QUAN (Nhúng ảnh PNG độ nét cao)
    // =========================================================================
    const wsChart = workbook.addWorksheet('Bieu Do', { views: [{ showGridLines: false }] })
    wsChart.getCell('A1').value = `${reportTitle} — BIỂU ĐỒ TRỰC QUAN`
    wsChart.getCell('A1').font = { name: 'Arial', bold: true, size: 14, color: { argb: 'FF0C4A6E' } }
    wsChart.getRow(1).height = 26

    try {
        if (report.overviewRows.length > 0) {
            const donutImg = renderChartPng({
                kind: 'donut',
                title: 'Cơ cấu tồn kho theo Danh mục & Hàng ký gửi (Kg)',
                labels: report.overviewRows.map(r => r.label),
                series: [
                    {
                        name: 'Quy đổi (Kg)',
                        color: CHART_PALETTE[0],
                        values: report.overviewRows.map(r => r.totalKg)
                    }
                ],
                unit: 'Kg',
                decimals: 1,
                width: 760
            })
            const donutId = workbook.addImage({ base64: donutImg.base64, extension: 'png' })
            wsChart.addImage(donutId, {
                tl: { col: 0, row: 2 },
                ext: { width: donutImg.width, height: donutImg.height }
            })
        }

        const top15 = report.topProducts.slice(0, 15)
        if (top15.length > 0) {
            const barImg = renderChartPng({
                kind: 'hbar',
                title: 'Top 15 sản phẩm tồn kho nhiều nhất (Kg)',
                labels: top15.map(p => p.fullName),
                series: [
                    {
                        name: 'Quy đổi (Kg)',
                        color: '#0284c7',
                        values: top15.map(p => p.kg)
                    }
                ],
                barColors: top15.map(p => (p.source === 'consignment' ? '#f59e0b' : '#0284c7')),
                unit: 'Kg',
                decimals: 1,
                width: 760
            })
            const barId = workbook.addImage({ base64: barImg.base64, extension: 'png' })
            wsChart.addImage(barId, {
                tl: { col: 0, row: 20 },
                ext: { width: barImg.width, height: barImg.height }
            })
        }
    } catch (e) {
        console.warn('Không thể vẽ biểu đồ PNG cho Excel:', e)
    }

    // =========================================================================
    // SHEET 3: CHI TIẾT DỮ LIỆU PHẲNG (Cho lọc/pivot kế toán)
    // =========================================================================
    const wsDetail = workbook.addWorksheet('Chi Tiet Du Lieu', {
        views: [{ state: 'frozen', ySplit: 1 }]
    })
    wsDetail.columns = [
        { header: 'STT', key: 'stt', width: 7 },
        { header: 'Nguồn dữ liệu', key: 'source', width: 18 },
        { header: 'Danh mục / Kho ký gửi', key: 'group', width: 28 },
        { header: 'Mã SKU', key: 'sku', width: 20 },
        { header: 'Tên sản phẩm', key: 'name', width: 42 },
        { header: 'Chi tiết ĐVT gốc', key: 'raw', width: 28 },
        { header: 'Quy đổi (Kg)', key: 'kg', width: 18 },
        { header: 'Số LOT / Cont', key: 'extra', width: 16 }
    ]

    const dHeader = wsDetail.getRow(1)
    dHeader.height = 24
    styleRange(wsDetail, 1, 1, 8, {
        fill: HEADER_BLUE_FILL,
        font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FFFFFFFF' } },
        border: DARK_BORDER
    })
    dHeader.eachCell(cell => {
        cell.alignment = { horizontal: 'center', vertical: 'middle' }
    })

    let detailStt = 1
    for (const sec of report.lotSections) {
        for (const it of sec.items) {
            const r = wsDetail.addRow({
                stt: detailStt++,
                source: 'Tồn kho (LOT)',
                group: sec.categoryName,
                sku: it.sku,
                name: it.productName,
                raw: it.rawSummary,
                kg: it.qtyKg,
                extra: `${it.lotCount} LOT`
            })
            r.height = 20
            r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }
            setNumFormat(r.getCell(7), it.qtyKg)
            r.getCell(8).alignment = { horizontal: 'center', vertical: 'middle' }
            styleRange(wsDetail, r.number, 1, 8, {
                font: { name: 'Arial', size: 10 },
                border: THIN_BORDER
            })
        }
    }

    for (const item of report.consignmentSummaryRows) {
        const r = wsDetail.addRow({
            stt: detailStt++,
            source: 'Hàng ký gửi',
            group: item.warehouseName,
            sku: item.sku,
            name: item.productName,
            raw: `${item.balance.toLocaleString('vi-VN')} ${item.unit}`,
            kg: item.balanceKg,
            extra: item.containers !== null ? `${item.containers} cont` : '-'
        })
        r.height = 20
        r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }
        setNumFormat(r.getCell(7), item.balanceKg)
        r.getCell(8).alignment = { horizontal: 'center', vertical: 'middle' }
        styleRange(wsDetail, r.number, 1, 8, {
            font: { name: 'Arial', size: 10 },
            border: THIN_BORDER
        })
    }

    wsDetail.autoFilter = 'A1:H1'

    const buffer = await workbook.xlsx.writeBuffer()
    const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    })
    const safeDate = format(new Date(), 'yyyyMMdd_HHmm')
    saveAs(blob, `Bao_Cao_Ton_Kho_Theo_Danh_Muc_${safeDate}.xlsx`)
}
