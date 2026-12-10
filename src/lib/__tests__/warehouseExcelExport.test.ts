import { describe, it, expect, vi, beforeEach } from 'vitest';
import ExcelJS from 'exceljs';

let capturedBlob: Blob | null = null;

vi.mock('file-saver', () => ({
    saveAs: vi.fn((blob: Blob) => {
        capturedBlob = blob;
    }),
}));

import {
    exportWarehouseToExcel,
    exportWarehouseGridToExcel,
    exportWarehouseLobbyDetailToExcel,
} from '../warehouseExcelExport';

async function loadCapturedWorkbook(): Promise<ExcelJS.Workbook> {
    expect(capturedBlob).not.toBeNull();
    const arrayBuffer = await capturedBlob!.arrayBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(arrayBuffer);
    return wb;
}

describe('warehouseExcelExport formulas', () => {
    beforeEach(() => {
        capturedBlob = null;
    });

    it('chèn công thức SUM và SUMIFS cho Excel Dạng Bảng (Sơ đồ kho & Báo cáo tổng hợp)', async () => {
        await exportWarehouseToExcel({
            systemName: 'Kho Đông Lạnh',
            positions: [
                {
                    code: 'K1-D1-O1-T1',
                    warehouse: 'Kho 1',
                    row: 'Dãy 1',
                    bin: 'Ô 1',
                    level: 'T1',
                    lotCode: 'LOT-001',
                    sku: 'SP01',
                    productName: 'Sầu riêng cấp đông',
                    unit: 'Thùng (10 Kg)',
                    quantity: 20,
                    kgQuantity: 200,
                },
                {
                    code: 'K1-D1-O1-T2',
                    warehouse: 'Kho 1',
                    row: 'Dãy 1',
                    bin: 'Ô 1',
                    level: 'T2',
                    lotCode: 'LOT-002',
                    sku: 'SP01',
                    productName: 'Sầu riêng cấp đông',
                    unit: 'Thùng (10kg)',
                    quantity: 30,
                    kgQuantity: 300,
                },
                {
                    code: 'K1-D1-O2-T1',
                    warehouse: 'Kho 1',
                    row: 'Dãy 1',
                    bin: 'Ô 2',
                    level: 'T1',
                    lotCode: 'LOT-003',
                    sku: 'SP02',
                    productName: 'Xoài cắt má',
                    unit: 'Bao',
                    quantity: 15,
                    kgQuantity: null,
                },
            ],
        });

        const wb = await loadCapturedWorkbook();
        const detailSheet = wb.getWorksheet('Sơ đồ kho')!;
        const summarySheet = wb.getWorksheet('Báo cáo tổng hợp')!;

        // Không còn cột Mã Lot: cột I là Sản phẩm, J là SKU, K là ĐVT, L là Số lượng, M là Quy đổi (Kg)
        expect(detailSheet.getCell('I4').value).toBe('Sản phẩm');
        expect(detailSheet.getCell('J4').value).toBe('Mã SP (SKU)');
        expect(detailSheet.getCell('K5').value).toBe('Thùng (10kg)');
        expect(detailSheet.getCell('K6').value).toBe('Thùng (10kg)');

        // Dòng tổng cộng ở sheet Sơ đồ kho (dòng 8)
        expect(detailSheet.getCell('L8').value).toEqual({
            formula: 'SUM(L5:L7)',
            result: 65,
        });
        expect(detailSheet.getCell('M8').value).toEqual({
            formula: 'IF(SUM(M5:M7)>0,SUM(M5:M7),"-")',
            result: 500,
        });

        // Sheet Báo cáo tổng hợp: dòng 5 (SP01) và dòng 6 (SP02)
        expect(summarySheet.getCell('E5').value).toEqual({
            formula: "SUMIFS('Sơ đồ kho'!$L$5:$L$7,'Sơ đồ kho'!$J$5:$J$7,B5,'Sơ đồ kho'!$K$5:$K$7,D5)",
            result: 50,
        });
        expect(summarySheet.getCell('F5').value).toEqual({
            formula: "IF(SUMIFS('Sơ đồ kho'!$M$5:$M$7,'Sơ đồ kho'!$J$5:$J$7,B5,'Sơ đồ kho'!$K$5:$K$7,D5)>0,SUMIFS('Sơ đồ kho'!$M$5:$M$7,'Sơ đồ kho'!$J$5:$J$7,B5,'Sơ đồ kho'!$K$5:$K$7,D5),\"-\")",
            result: 500,
        });
        expect(summarySheet.getCell('F6').value).toEqual({
            formula: "IF(SUMIFS('Sơ đồ kho'!$M$5:$M$7,'Sơ đồ kho'!$J$5:$J$7,B6,'Sơ đồ kho'!$K$5:$K$7,D6)>0,SUMIFS('Sơ đồ kho'!$M$5:$M$7,'Sơ đồ kho'!$J$5:$J$7,B6,'Sơ đồ kho'!$K$5:$K$7,D6),\"-\")",
            result: '-',
        });

        // Dòng tổng cộng ở Báo cáo tổng hợp (dòng 7)
        expect(summarySheet.getCell('E7').value).toEqual({
            formula: 'SUM(E5:E6)',
            result: 65,
        });
        expect(summarySheet.getCell('F7').value).toEqual({
            formula: 'IF(SUM(F5:F6)>0,SUM(F5:F6),"-")',
            result: 500,
        });
    });

    it('chèn công thức SUM và SUMIFS cho Excel Dạng Lưới (Thống kê Khu vực & Thống kê Tổng hợp)', async () => {
        await exportWarehouseGridToExcel({
            systemName: 'Kho Đông Lạnh',
            grids: [
                {
                    name: 'Dãy 1',
                    parentName: 'Kho 1',
                    bins: ['Ô 1'],
                    levels: ['T1'],
                    cells: [
                        {
                            binIndex: 0,
                            levelIndex: 0,
                            items: [
                                { sku: 'SP01', productName: 'Sầu riêng', unit: 'Thùng', quantity: 10 },
                            ],
                        },
                    ],
                },
                {
                    name: 'Dãy 2',
                    parentName: 'Kho 1',
                    bins: ['Ô 1'],
                    levels: ['T1'],
                    cells: [
                        {
                            binIndex: 0,
                            levelIndex: 0,
                            items: [
                                { sku: 'SP01', productName: 'Sầu riêng', unit: 'Thùng', quantity: 25 },
                                { sku: '', productName: 'Hàng chưa có SKU', unit: 'Bao', quantity: 5 },
                            ],
                        },
                    ],
                },
            ],
        });

        const wb = await loadCapturedWorkbook();
        const sheet2 = wb.getWorksheet('Thống kê Khu vực')!;
        const sheet3 = wb.getWorksheet('Thống kê Tổng hợp')!;

        // Sheet 2 có 3 dòng dữ liệu (dòng 2..4) + dòng tổng cộng (dòng 5)
        expect(sheet2.getCell('F5').value).toEqual({
            formula: 'SUM(F2:F4)',
            result: 40,
        });

        // Sheet 3: sort theo tên ('Hàng chưa có SKU' dòng 2, 'Sầu riêng' dòng 3) + dòng tổng cộng (dòng 4)
        expect(sheet3.getCell('E2').value).toEqual({
            formula: "SUMIFS('Thống kê Khu vực'!$F$2:$F$4,'Thống kê Khu vực'!$D$2:$D$4,C2,'Thống kê Khu vực'!$E$2:$E$4,D2)",
            result: 5,
        });
        expect(sheet3.getCell('E3').value).toEqual({
            formula: "SUMIFS('Thống kê Khu vực'!$F$2:$F$4,'Thống kê Khu vực'!$C$2:$C$4,B3,'Thống kê Khu vực'!$E$2:$E$4,D3)",
            result: 35,
        });
        expect(sheet3.getCell('E4').value).toEqual({
            formula: 'SUM(E2:E3)',
            result: 40,
        });
    });

    it('chèn công thức SUM và SUMIFS cho Excel Chi tiết Sảnh (Tổng hợp Sảnh)', async () => {
        await exportWarehouseLobbyDetailToExcel({
            systemName: 'Kho Đông Lạnh',
            lobbies: [
                {
                    name: 'Sảnh 1',
                    parentName: 'Kho 1',
                    columns: 2,
                    positions: [
                        {
                            x: 0,
                            y: 0,
                            code: 'S1-1',
                            items: [
                                { sku: 'SP01', productName: 'Sầu riêng', unit: 'Thùng', quantity: 12, lotCode: 'L1', batchCode: 'B1' },
                            ],
                        },
                    ],
                },
                {
                    name: 'Sảnh 2',
                    parentName: 'Kho 1',
                    columns: 2,
                    positions: [
                        {
                            x: 0,
                            y: 0,
                            code: 'S2-1',
                            items: [
                                { sku: 'SP01', productName: 'Sầu riêng', unit: 'Thùng', quantity: 18, lotCode: 'L2', batchCode: 'B1' },
                            ],
                        },
                    ],
                },
            ],
        });

        const wb = await loadCapturedWorkbook();
        const summarySheet = wb.getWorksheet('Tổng hợp Sảnh')!;

        // Chi tiết từng sảnh ở dòng 5..6, dòng 7 trống, dòng 8 là TỔNG CỘNG CÁC SẢNH, dòng 9 là dòng Tổng SP01
        expect(summarySheet.getCell('G8').value).toEqual({
            formula: 'SUM(G9:G9)',
            result: 30,
        });
        expect(summarySheet.getCell('H8').value).toEqual({
            formula: 'SUM(H9:H9)',
            result: 2,
        });
        expect(summarySheet.getCell('G9').value).toEqual({
            formula: 'SUMIFS($G$5:$G$6,$B$5:$B$6,B9,$C$5:$C$6,C9,$D$5:$D$6,D9,$E$5:$E$6,E9,$F$5:$F$6,F9)',
            result: 30,
        });
        expect(summarySheet.getCell('H9').value).toEqual({
            formula: 'SUMIFS($H$5:$H$6,$B$5:$B$6,B9,$C$5:$C$6,C9,$D$5:$D$6,D9,$E$5:$E$6,E9,$F$5:$F$6,F9)',
            result: 2,
        });
    });
});
