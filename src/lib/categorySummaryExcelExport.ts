'use client'

import ExcelJS from 'exceljs'
import { saveAs } from 'file-saver'
import { format } from 'date-fns'
import type { CompanyInfo } from '@/hooks/usePrintCompanyInfo'
import type { CategorySummaryReportResult } from '@/lib/categorySummaryReport'
import type { DistributionChartImages } from '@/lib/inventoryDistributionCharts'
import { renderChartPng, CHART_PALETTE } from '@/lib/chartImage'

export interface CategorySummaryExcelOptions {
    report: CategorySummaryReportResult
    companyInfo: CompanyInfo | null
    systemName: string
    branchLabel: string
    filterSummary: string
    reportTitle?: string
    /** Hai biểu đồ phân bổ tại kho (không tính kho ký gửi ngoài) giống báo cáo Tồn kho theo LOT. */
    distributionImages?: DistributionChartImages | null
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

function calcWrappedRowHeight(text: string, charsPerLine = 46, minHeight = 23): number {
    if (!text) return minHeight
    const lines = Math.max(1, Math.ceil(text.length / charsPerLine))
    return Math.max(minHeight, lines * 18 + 8)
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
        reportTitle = 'TỔNG TỒN KHO HÀNG HÓA THEO DANH MỤC',
        distributionImages = null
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
        { key: 'l_name', width: 54 },    // B - rộng để thấy rõ toàn bộ tên sản phẩm
        { key: 'l_kg', width: 18 },      // C
        { key: 'spacer', width: 3 },     // D
        { key: 'r_c1', width: 8 },       // E
        { key: 'r_c2', width: 42 },      // F
        { key: 'r_c3', width: 16 },      // G
        { key: 'r_c4', width: 16 },      // H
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

    // Chia danh mục LOT cân đối 2 bên giống mẫu:
    // - Cột trái: danh mục lớn nhất đầu tiên (vd: HÀNG HÓA - CTG)
    // - Cột phải: Bảng tổng hợp -> các danh mục LOT còn lại (vd: HÀNG HÓA KÝ GỬI tại kho) -> từng Kho ký gửi ngoài (vd: KHO LOTTE)
    const leftLotSections = report.lotSections.length > 0 ? [report.lotSections[0]] : []
    const rightLotSections = report.lotSections.length > 1 ? report.lotSections.slice(1) : []

    // -------------------------------------------------------------------------
    // CỤM TRÁI (Cột A-C): DANH MỤC CHÍNH LỚN NHẤT (TỒN KHO THEO LOT)
    // -------------------------------------------------------------------------
    let leftRow = startTableRow

    if (leftLotSections.length === 0) {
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

        for (const section of leftLotSections) {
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
                r.height = calcWrappedRowHeight(item.productName, 48, 23)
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
        const leftTotalKg = leftLotSections.reduce((s, sec) => s + sec.totalKg, 0)
        lt.getCell(1).value =
            leftLotSections.length === 1
                ? `TỔNG ${leftLotSections[0].categoryName.toUpperCase()}`
                : 'TỔNG TỒN KHO TẠI KHO (LOT)'
        lt.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' }
        setNumFormat(lt.getCell(3), leftTotalKg)
        styleRange(ws, leftRow, 1, 3, {
            fill: TOTAL_YELLOW_FILL,
            font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FF0F172A' } },
            border: DARK_BORDER
        })
        leftRow++
    }

    // -------------------------------------------------------------------------
    // CỤM PHẢI (Cột E-J):
    //   1. BẢNG TỔNG HỢP CÁC DANH MỤC & KHO KÝ GỬI NGOÀI
    //   2. CÁC DANH MỤC LOT CÒN LẠI (vd: DANH MỤC HÀNG HÓA KÝ GỬI TẠI KHO)
    //   3. CHI TIẾT TỪNG KHO KÝ GỬI NGOÀI (chỉ hiện 1 lần, đầy đủ Nhập/Xuất/Tồn/Kg/Cont)
    // -------------------------------------------------------------------------
    let rightRow = startTableRow

    // --- 1. Bảng tổng hợp ---
    const ovHeader = ws.getRow(rightRow)
    ovHeader.height = 24
    ovHeader.getCell(5).value = 'STT'
    ws.mergeCells(`F${rightRow}:G${rightRow}`)
    ovHeader.getCell(6).value = 'Danh mục hàng hóa'
    ovHeader.getCell(8).value = 'Quy đổi (Kg)'
    ws.mergeCells(`I${rightRow}:J${rightRow}`)
    ovHeader.getCell(9).value = 'Tỷ trọng (%)'
    styleRange(ws, rightRow, 5, 10, {
        fill: HEADER_BLUE_FILL,
        font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FFFFFFFF' } },
        border: DARK_BORDER
    })
    for (let c = 5; c <= 10; c++) {
        ovHeader.getCell(c).alignment = { horizontal: 'center', vertical: 'middle' }
    }
    rightRow++

    report.overviewRows.forEach((ov, idx) => {
        const r = ws.getRow(rightRow)
        r.height = 22
        r.getCell(5).value = idx + 1
        r.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' }
        ws.mergeCells(`F${rightRow}:G${rightRow}`)
        r.getCell(6).value = ov.label.toUpperCase()
        r.getCell(6).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }
        setNumFormat(r.getCell(8), ov.totalKg)
        ws.mergeCells(`I${rightRow}:J${rightRow}`)
        r.getCell(9).value = ov.percent / 100
        r.getCell(9).numFmt = '0.0%'
        r.getCell(9).alignment = { horizontal: 'right', vertical: 'middle' }
        styleRange(ws, rightRow, 5, 10, {
            fill: GROUP_YELLOW_FILL,
            font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FF0F172A' } },
            border: DARK_BORDER
        })
        rightRow++
    })

    // Tổng cộng toàn hệ thống
    ws.mergeCells(`E${rightRow}:G${rightRow}`)
    const ovTotal = ws.getRow(rightRow)
    ovTotal.height = 24
    ovTotal.getCell(5).value = 'TỔNG CỘNG TOÀN BỘ'
    ovTotal.getCell(5).alignment = { horizontal: 'left', vertical: 'middle' }
    setNumFormat(ovTotal.getCell(8), report.totals.grandTotalKg)
    ws.mergeCells(`I${rightRow}:J${rightRow}`)
    ovTotal.getCell(9).value = 1
    ovTotal.getCell(9).numFmt = '0.0%'
    ovTotal.getCell(9).alignment = { horizontal: 'right', vertical: 'middle' }
    styleRange(ws, rightRow, 5, 10, {
        fill: TOTAL_YELLOW_FILL,
        font: { name: 'Arial', bold: true, size: 11, color: { argb: 'FF0F172A' } },
        border: DARK_BORDER
    })
    rightRow += 2

    // --- 2. Các danh mục LOT còn lại (vd: DANH MỤC: HÀNG HÓA KÝ GỬI tại kho mình) ---
    for (const section of rightLotSections) {
        const sh = ws.getRow(rightRow)
        sh.height = 24
        sh.getCell(5).value = 'STT'
        ws.mergeCells(`F${rightRow}:H${rightRow}`)
        sh.getCell(6).value = 'Tên sản phẩm'
        ws.mergeCells(`I${rightRow}:J${rightRow}`)
        sh.getCell(9).value = 'Quy đổi (Kg)'
        styleRange(ws, rightRow, 5, 10, {
            fill: HEADER_BLUE_FILL,
            font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FFFFFFFF' } },
            border: DARK_BORDER
        })
        sh.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' }
        sh.getCell(6).alignment = { horizontal: 'center', vertical: 'middle' }
        sh.getCell(9).alignment = { horizontal: 'center', vertical: 'middle' }
        rightRow++

        ws.mergeCells(`E${rightRow}:H${rightRow}`)
        const sg = ws.getRow(rightRow)
        sg.height = 22
        sg.getCell(5).value = `DANH MỤC: ${section.categoryName.toUpperCase()}`
        sg.getCell(5).alignment = { horizontal: 'left', vertical: 'middle' }
        ws.mergeCells(`I${rightRow}:J${rightRow}`)
        setNumFormat(sg.getCell(9), section.totalKg)
        styleRange(ws, rightRow, 5, 10, {
            fill: GROUP_YELLOW_FILL,
            font: { name: 'Arial', bold: true, italic: true, size: 10, color: { argb: 'FF7C2D12' } },
            border: DARK_BORDER
        })
        rightRow++

        section.items.forEach((item, idx) => {
            const r = ws.getRow(rightRow)
            r.height = calcWrappedRowHeight(item.productName, 54, 23)
            r.getCell(5).value = idx + 1
            r.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' }
            ws.mergeCells(`F${rightRow}:H${rightRow}`)
            r.getCell(6).value = item.productName
            r.getCell(6).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }
            ws.mergeCells(`I${rightRow}:J${rightRow}`)
            setNumFormat(r.getCell(9), item.qtyKg)
            styleRange(ws, rightRow, 5, 10, {
                fill: idx % 2 === 1 ? ZEBRA_FILL : undefined,
                font: { name: 'Arial', size: 10, color: { argb: 'FF0F172A' } },
                border: THIN_BORDER
            })
            r.getCell(9).font = { name: 'Arial', bold: true, size: 10, color: { argb: 'FF0F172A' } }
            rightRow++
        })

        rightRow++
    }

    // --- 3. Chi tiết từng Kho ký gửi ngoài (STT | Tên sản phẩm | ĐVT | Quy đổi (Kg)) ---
    for (const wh of report.consignmentWarehouseSections) {
        const whHeader = ws.getRow(rightRow)
        whHeader.height = 24
        whHeader.getCell(5).value = 'STT'
        ws.mergeCells(`F${rightRow}:G${rightRow}`)
        whHeader.getCell(6).value = 'Tên sản phẩm'
        whHeader.getCell(8).value = 'ĐVT'
        ws.mergeCells(`I${rightRow}:J${rightRow}`)
        whHeader.getCell(9).value = 'Quy đổi (Kg)'
        styleRange(ws, rightRow, 5, 10, {
            fill: HEADER_BLUE_FILL,
            font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FFFFFFFF' } },
            border: DARK_BORDER
        })
        for (let c = 5; c <= 10; c++) {
            whHeader.getCell(c).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        }
        rightRow++

        ws.mergeCells(`E${rightRow}:H${rightRow}`)
        const whGroup = ws.getRow(rightRow)
        whGroup.height = 22
        whGroup.getCell(5).value = `DANH MỤC: HÀNG HÓA KÝ GỬI TẠI ${wh.warehouseName.toUpperCase()}`
        whGroup.getCell(5).alignment = { horizontal: 'left', vertical: 'middle' }
        ws.mergeCells(`I${rightRow}:J${rightRow}`)
        setNumFormat(whGroup.getCell(9), wh.totalKg)
        styleRange(ws, rightRow, 5, 10, {
            fill: GROUP_YELLOW_FILL,
            font: { name: 'Arial', bold: true, italic: true, size: 10, color: { argb: 'FF7C2D12' } },
            border: DARK_BORDER
        })
        rightRow++

        wh.items.forEach((item, idx) => {
            const r = ws.getRow(rightRow)
            r.height = calcWrappedRowHeight(item.productName, 46, 23)
            r.getCell(5).value = idx + 1
            r.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' }
            ws.mergeCells(`F${rightRow}:G${rightRow}`)
            r.getCell(6).value = item.productName
            r.getCell(6).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }
            r.getCell(8).value = item.unit || ''
            r.getCell(8).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
            ws.mergeCells(`I${rightRow}:J${rightRow}`)
            setNumFormat(r.getCell(9), item.balanceKg)
            styleRange(ws, rightRow, 5, 10, {
                fill: idx % 2 === 1 ? ZEBRA_FILL : undefined,
                font: { name: 'Arial', size: 10, color: { argb: 'FF0F172A' } },
                border: THIN_BORDER
            })
            r.getCell(9).font = { name: 'Arial', bold: true, size: 10, color: { argb: 'FF0F172A' } }
            rightRow++
        })

        // Tổng kho ký gửi
        ws.mergeCells(`E${rightRow}:H${rightRow}`)
        const wt = ws.getRow(rightRow)
        wt.height = 24
        wt.getCell(5).value = `TỔNG ${wh.warehouseName.toUpperCase()}`
        wt.getCell(5).alignment = { horizontal: 'left', vertical: 'middle' }
        ws.mergeCells(`I${rightRow}:J${rightRow}`)
        setNumFormat(wt.getCell(9), wh.totalKg)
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
        let nextChartRow = 2
        const placeImage = (img: { base64: string; width: number; height: number }) => {
            const imgId = workbook.addImage({ base64: img.base64, extension: 'png' })
            wsChart.addImage(imgId, {
                tl: { col: 0, row: nextChartRow },
                ext: { width: img.width, height: img.height }
            })
            nextChartRow += Math.ceil(img.height / 20) + 3
        }

        if (report.overviewRows.length > 0) {
            const donutImg = renderChartPng({
                kind: 'donut',
                title: 'Cơ cấu tồn kho theo Danh mục & Kho ký gửi (Kg)',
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
                width: 920
            })
            placeImage(donutImg)
        }

        if (distributionImages?.position) {
            placeImage(distributionImages.position)
        }

        if (distributionImages?.kg) {
            placeImage(distributionImages.kg)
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
                width: 1080,
                maxLabelWidth: 520,
                labelAlign: 'left'
            })
            placeImage(barImg)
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
        { header: 'Ghi chú', key: 'extra', width: 16 }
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
            extra: '-'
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
