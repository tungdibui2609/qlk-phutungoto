import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import {
    SimulationWorkspaceState,
    computeReconciliation,
    parseBalanceExcel,
    parseGeExcel,
    parseMovementsExcel,
} from '../simulationReconciliation'

async function workbookToFile(wb: ExcelJS.Workbook, name: string) {
    const buffer = await wb.xlsx.writeBuffer()
    return {
        name,
        async arrayBuffer() {
            return buffer as ArrayBuffer
        },
    }
}

describe('simulationReconciliation', () => {
    it('gộp nhiều dòng ĐVT của cùng Mã SP và tính đúng Trước & Sau điều chỉnh chuyển mã ERP', async () => {
        // 1. Tạo file Tồn đầu mẫu
        const wbOpen = new ExcelJS.Workbook()
        const wsOpen = wbOpen.addWorksheet('Tổng hợp')
        wsOpen.addRow(['BÁO CÁO TỔNG HỢP TỒN KHO'])
        wsOpen.addRow(['Tính đến ngày: 01/11/2026'])
        wsOpen.addRow(['Kho: CN Cư Mgar'])
        wsOpen.addRow(['STT', 'Mã SP', 'Tên sản phẩm', 'ĐVT', 'Số lượng', 'Quy đổi (Kg)'])
        wsOpen.addRow(['DANH MỤC: HÀNG HÓA - CTG'])
        wsOpen.addRow([1, 'NL1010102.02.002', 'NL Ri 6 A', 'Thùng (13kg)', 3004, 39052])
        wsOpen.addRow([2, 'NL1010102.02.002', 'NL Ri 6 A', 'kg', 1232.8, 1232.8])
        wsOpen.addRow([3, 'TP1010102.02.004', 'TP Ri 6 A thùng tạm', 'Kg', 24142, 24142])
        const opening = await parseBalanceExcel(await workbookToFile(wbOpen, 'Ton_kho_2026-11-01.xlsx'))

        expect(opening.uniqueSkuCount).toBe(2)
        expect(opening.totalKg).toBe(64426.8)

        // 2. Tạo file Nhập-Xuất mẫu
        const wbMove = new ExcelJS.Workbook()
        const wsMove = wbMove.addWorksheet('Tháng 11_XNT')
        wsMove.addRow(['Ngày', 'Loại GD', 'Tên SP', 'Mã SP', 'Số lượng (kg)', 'Ghi chú', 'Số Thùng', 'ĐV Quy đổi', 'MOVEMENT', 'Phiếu GE2'])
        wsMove.addRow(['2026-11-20', 'Xuất', 'NL Ri 6 A', 'NL1010102.02.002', 25054.5, '', '', '', 'Xuất Rework', 'PX01'])
        wsMove.addRow(['2026-11-20', 'Xuất', 'TP Ri 6 A thùng tạm', 'TP1010102.02.004', 13490.5, 'Ghi nhầm mã', '', '', 'Xuất Rework', 'PXTP26/11-0037'])
        const movements = await parseMovementsExcel(await workbookToFile(wbMove, 'NHAP XUAT THANG 11.xlsx'))

        expect(movements.totalOutboundKg).toBe(38545)

        // 3. Tạo file Tồn cuối mẫu
        const wbClose = new ExcelJS.Workbook()
        const wsClose = wbClose.addWorksheet('Tổng hợp')
        wsClose.addRow(['STT', 'Mã SP', 'Tên sản phẩm', 'ĐVT', 'Số lượng', 'Quy đổi (Kg)'])
        wsClose.addRow(['DANH MỤC: HÀNG HÓA - CTG'])
        wsClose.addRow([1, 'NL1010102.02.002', 'NL Ri 6 A', 'Kg', 1424.8, 1424.8])
        wsClose.addRow([2, 'TP1010102.02.004', 'TP Ri 6 A thùng tạm', 'Kg', 27383.3, 27383.3])
        const closing = await parseBalanceExcel(await workbookToFile(wbClose, 'Ton_kho_2026-11-30.xlsx'))

        // 4. Tạo file GE mẫu (có dòng tổng nhóm cha không ĐVT phải tự bỏ qua)
        const wbGe = new ExcelJS.Workbook()
        const wsGe = wbGe.addWorksheet('XNT GE T11')
        wsGe.addRow(['MÃ SỐ', 'TÊN', 'ĐVT', 'SL TỒN ĐẦU', 'SL NHẬP', 'SL XUẤT', 'SL TỒN'])
        wsGe.addRow(['HH101', 'Nhóm cha', '', 50000, 0, 0, 50000])
        wsGe.addRow(['TP1010102.02.004', 'TP Ri 6 A thùng tạm', 'Kg', 24142, 0, 13490.5, 10651.5])
        const ge = await parseGeExcel(await workbookToFile(wbGe, 'GE.xlsx'))
        expect(ge.rows.length).toBe(1)

        // 5. Tính toán với bút toán chuyển mã đối ứng 13,490.5 kg
        const state: SimulationWorkspaceState = {
            sessionName: 'Test T11',
            periodLabel: '01/11 - 30/11',
            warehouseLabel: 'CN Cư Mgar',
            includeOutsideProduction: false,
            opening,
            movements,
            closing,
            ge,
            adjustments: [
                {
                    id: 'adj1',
                    date: '2026-11-20',
                    voucherCode: 'PXTP26/11-0037',
                    field: 'outbound',
                    mode: 'transfer',
                    fromSku: 'TP1010102.02.004',
                    toSku: 'NL1010102.02.002',
                    amountKg: 13490.5,
                    reason: 'Xuất nhầm mã',
                },
            ],
            offsetPairs: [],
            notes: {},
        }

        const { items, summary } = computeReconciliation(state)
        const nl = items.find(i => i.sku === 'NL1010102.02.002')!
        const tp = items.find(i => i.sku === 'TP1010102.02.004')!

        // Trước ĐC
        expect(nl.openingKg).toBe(40284.8)
        expect(nl.diffBeforeKg).toBe(-13805.5)
        expect(tp.diffBeforeKg).toBe(16731.8)

        // Sau ĐC
        expect(nl.adjOutboundKg).toBe(13490.5)
        expect(nl.diffAfterKg).toBe(-315)
        expect(tp.adjOutboundKg).toBe(-13490.5)
        expect(tp.diffAfterKg).toBe(3241.3)

        // Tổng điều chỉnh nội bộ = 0, chênh lệch toàn kho không đổi
        expect(summary.totalAdjOutboundKg).toBe(0)
        expect(summary.totalDiffAfterKg).toBe(summary.totalDiffBeforeKg)
    })
})
