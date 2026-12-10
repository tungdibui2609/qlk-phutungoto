import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { parsePositionCodeFallback, extractSubPosition, parseDetailedPositionInfo, sortPositionsByBinAndLevel, DetailedPositionInfo } from './warehouseUtils';

/**
 * Chuẩn hóa đơn vị tính để tránh trùng lặp khi nhóm.
 * Ví dụ: "Thùng (10 Kg)" → "Thùng (10kg)", "Thùng (10kg)" → "Thùng (10kg)"
 * Xử lý: loại bỏ khoảng trắng thừa bên trong ngoặc và viết thường đơn vị trọng lượng.
 */
export function normalizeUnit(unit: string): string {
    if (!unit) return '';
    // Chuẩn hóa khoảng trắng thừa trước
    let normalized = unit.trim().replace(/\s+/g, ' ');
    // Chuẩn hóa phần bên trong ngoặc: loại bỏ khoảng trắng giữa số và đơn vị, viết thường đơn vị
    normalized = normalized.replace(/\(([^)]+)\)/g, (match, inner) => {
        // Loại bỏ khoảng trắng thừa và viết thường toàn bộ nội dung trong ngoặc
        const cleanInner = inner.trim().replace(/\s+/g, '').toLowerCase();
        return `(${cleanInner})`;
    });
    return normalized;
}

interface ExcelPosition {
    code: string;
    warehouse?: string;
    row?: string;
    bin?: string;
    level?: string;
    subPosition?: string;
    lotCode?: string;
    productName?: string;
    sku?: string;
    unit?: string;
    quantity?: number;
    kgQuantity?: number | null;
    tags?: string;
    notes?: string;
    isMapPositionNote?: boolean;
    inboundDate?: string | null;
}

interface ExportWarehouseData {
    systemName: string;
    zoneName?: string;
    searchTerm?: string;
    positions: ExcelPosition[];
}

export interface ExportOrderExcelData {
    order: {
        code: string;
        created_at: string;
        notes?: string | null;
    };
    items: Array<{
        id: string;
        quantity: number;
        unit: string | null;
        product_name: string;
        sku: string;
        lot_code?: string;
        position_code?: string;
        inbound_date?: string;
        peeling_date?: string;
        notes?: string;
        stt_lot?: number | string;
        convertedQty?: number | string;
    }>;
    companyInfo: any;
    editableFields: {
        customerSupplierName: string;
        customerSupplierAddress: string;
        reasonDescription: string;
        warehouse: string;
        location: string;
        note: string;
        day: string;
        month: string;
        year: string;
        vehicleNumber?: string;
        containerNumber?: string;
        sealNumber?: string;
        signatures: Array<{ title: string; name: string }>;
    };
}

export async function exportWarehouseToExcel(data: ExportWarehouseData) {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Sơ đồ kho');

    // 1. Cấu hình cột
    worksheet.columns = [
        { header: 'STT', key: 'stt', width: 6 },
        { header: 'Kho', key: 'warehouse', width: 15 },
        { header: 'Dãy', key: 'row', width: 15 },
        { header: 'Ô / Khu vực', key: 'bin', width: 15 },
        { header: 'Tầng', key: 'level', width: 12 },
        { header: 'Vị trí', key: 'subPosition', width: 10 },
        { header: 'Mã vị trí', key: 'code', width: 20 },
        { header: 'Ngày nhập kho', key: 'inboundDate', width: 15 },
        { header: 'Sản phẩm', key: 'productName', width: 40 },
        { header: 'Mã SP (SKU)', key: 'sku', width: 20 },
        { header: 'ĐVT', key: 'unit', width: 10 },
        { header: 'Số lượng', key: 'quantity', width: 12 },
        { header: 'Quy đổi (Kg)', key: 'kgQuantity', width: 15 },
        { header: 'Mã phụ / Tags', key: 'tags', width: 30 },
        { header: 'Ghi chú', key: 'notes', width: 30 },
    ];

    // 2. Header công ty / Tiêu đề báo cáo
    worksheet.mergeCells('A1:O1');
    const titleCell = worksheet.getCell('A1');
    titleCell.value = 'BÁO CÁO CHI TIẾT SƠ ĐỒ KHO';
    titleCell.font = { bold: true, size: 16 };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

    worksheet.mergeCells('A2:O2');
    const infoCell = worksheet.getCell('A2');
    infoCell.value = `Kho: ${data.systemName}${data.zoneName ? ` | Khu vực: ${data.zoneName}` : ''} | Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}`;
    infoCell.alignment = { horizontal: 'center' };

    if (data.searchTerm) {
        worksheet.mergeCells('A3:O3');
        const filterCell = worksheet.getCell('A3');
        filterCell.value = `Lọc theo: "${data.searchTerm}"`;
        filterCell.alignment = { horizontal: 'center' };
        filterCell.font = { italic: true };
    }

    // 3. Định dạng Header bảng (Row 5)
    const headerRowIdx = data.searchTerm ? 5 : 4;
    const headerRow = worksheet.getRow(headerRowIdx);
    
    // Copy headers to the specific row
    ['STT', 'Kho', 'Dãy', 'Ô / Khu vực', 'Tầng', 'Vị trí', 'Mã vị trí', 'Ngày nhập kho', 'Sản phẩm', 'Mã SP (SKU)', 'ĐVT', 'Số lượng', 'Quy đổi (Kg)', 'Mã phụ / Tags', 'Ghi chú'].forEach((h, i) => {
        const cell = headerRow.getCell(i + 1);
        cell.value = h;
        cell.font = { bold: true, color: { argb: 'FFFFFF' } };
        cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: '4F46E5' } // Indigo-600 appearance
        };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = {
            top: { style: 'thin' },
            left: { style: 'thin' },
            bottom: { style: 'thin' },
            right: { style: 'thin' }
        };
    });

    // Kích hoạt AutoFilter cho các cột từ A đến O tại dòng header
    worksheet.autoFilter = {
        from: { row: headerRowIdx, column: 1 },
        to: { row: headerRowIdx, column: 15 }
    };

    // 4. Đổ dữ liệu
    const dataStartRow = headerRowIdx + 1;
    let currentRowIdx = dataStartRow;
    data.positions.forEach((pos, index) => {
        const row = worksheet.getRow(currentRowIdx);
        
        row.getCell(1).value = index + 1;
        row.getCell(2).value = pos.warehouse || '';
        row.getCell(3).value = pos.row || '';
        row.getCell(4).value = pos.bin || '';
        row.getCell(5).value = pos.level || '';
        row.getCell(6).value = pos.subPosition || extractSubPosition(pos.code);
        row.getCell(7).value = pos.code;
        row.getCell(8).value = pos.inboundDate ? new Date(pos.inboundDate).toLocaleDateString('vi-VN') : '';
        row.getCell(9).value = pos.productName || '';
        row.getCell(10).value = pos.sku || '';
        row.getCell(11).value = normalizeUnit(pos.unit || '');
        const q = Number(pos.quantity) || 0;
        row.getCell(12).value = Math.round(q * 1000) / 1000;
        const kgQ = pos.kgQuantity !== null && pos.kgQuantity !== undefined ? Number(pos.kgQuantity) : null;
        row.getCell(13).value = kgQ !== null ? Math.round(kgQ * 1000) / 1000 : '-';
        row.getCell(14).value = pos.tags || '';
        row.getCell(15).value = pos.notes || '';

        const isMapNoteRow = Boolean(pos.isMapPositionNote && !pos.lotCode && pos.notes);

        // Định dạng style cho row dữ liệu
        for (let i = 1; i <= 15; i++) {
            const cell = row.getCell(i);
            cell.border = {
                top: { style: 'thin' },
                left: { style: 'thin' },
                bottom: { style: 'thin' },
                right: { style: 'thin' }
            };
            if (i === 1 || [2, 3, 4, 5, 6, 7, 8].includes(i) || i === 11) {
                cell.alignment = { horizontal: 'center' };
            }
            if (i === 12 || i === 13) {
                cell.alignment = { horizontal: 'right' };
                // Conditional format: No decimals for integers, up to 2 for others
                const val = typeof cell.value === 'number' ? cell.value : null;
                if (val !== null) {
                    if (Math.floor(val) === val) {
                        cell.numFmt = '#,##0';
                    } else {
                        cell.numFmt = '#,##0.###';
                    }
                }
            }
            if (isMapNoteRow) {
                cell.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: 'FEE2E2' } // Red-100: tô đỏ nổi bật hàng có ghi chú trên sơ đồ
                };
                cell.font = {
                    bold: i === 7 || i === 15,
                    color: { argb: 'B91C1C' } // Red-700
                };
                if (i === 15) {
                    cell.alignment = { wrapText: true, vertical: 'middle', horizontal: 'left' };
                }
            } else if (!pos.lotCode) {
                cell.font = { italic: true, color: { argb: '9CA3AF' } }; // Gray-400
            } else if (i === 15 && pos.notes) {
                cell.alignment = { wrapText: true, vertical: 'middle', horizontal: 'left' };
            }
        }

        currentRowIdx++;
    });

    const dataEndRow = currentRowIdx - 1;
    const hasDetailData = dataEndRow >= dataStartRow;

    // 5. Dòng tổng kết
    const totalRow = worksheet.getRow(currentRowIdx);
    totalRow.getCell(1).value = 'TỔNG CỘNG';
    worksheet.mergeCells(`A${currentRowIdx}:K${currentRowIdx}`);
    totalRow.getCell(1).font = { bold: true };
    totalRow.getCell(1).alignment = { horizontal: 'center' };

    // Total Quantity
    const totalQty = data.positions.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0);
    const roundedTotal = Math.round(totalQty * 1000) / 1000;
    totalRow.getCell(12).value = hasDetailData
        ? { formula: `SUM(L${dataStartRow}:L${dataEndRow})`, result: roundedTotal }
        : roundedTotal;
    totalRow.getCell(12).font = { bold: true };
    if (Math.floor(roundedTotal) === roundedTotal) {
        totalRow.getCell(12).numFmt = '#,##0';
    } else {
        totalRow.getCell(12).numFmt = '#,##0.##';
    }
    totalRow.getCell(12).alignment = { horizontal: 'right' };

    // Total Kg
    const totalKg = data.positions.reduce((sum, p) => sum + (Number(p.kgQuantity) || 0), 0);
    const roundedTotalKg = Math.round(totalKg * 1000) / 1000;
    totalRow.getCell(13).value = hasDetailData
        ? {
            formula: `IF(SUM(M${dataStartRow}:M${dataEndRow})>0,SUM(M${dataStartRow}:M${dataEndRow}),"-")`,
            result: totalKg > 0 ? roundedTotalKg : '-'
        }
        : (totalKg > 0 ? roundedTotalKg : '-');
    totalRow.getCell(13).font = { bold: true };
    if (Math.floor(roundedTotalKg) === roundedTotalKg) {
        totalRow.getCell(13).numFmt = '#,##0';
    } else {
        totalRow.getCell(13).numFmt = '#,##0.##';
    }
    totalRow.getCell(13).alignment = { horizontal: 'right' };

    // ==========================================
    // 6. Sheet 2: Báo cáo tổng hợp số lượng (Aggregation)
    // ==========================================
    const summarySheet = workbook.addWorksheet('Báo cáo tổng hợp');
    
    summarySheet.columns = [
        { header: 'STT', key: 'stt', width: 8 },
        { header: 'Mã sản phẩm', key: 'sku', width: 20 },
        { header: 'Tên sản phẩm', key: 'productName', width: 50 },
        { header: 'Đơn vị', key: 'unit', width: 15 },
        { header: 'Số lượng', key: 'totalQuantity', width: 15 },
        { header: 'Quy đổi (Kg)', key: 'totalKg', width: 15 },
    ];

    // Header Title for Summary Sheet
    summarySheet.mergeCells('A1:F1');
    const sTitle = summarySheet.getCell('A1');
    sTitle.value = 'BÁO CÁO TỔNG HỢP SỐ LƯỢNG HÀNG HÓA';
    sTitle.font = { bold: true, size: 16 };
    sTitle.alignment = { horizontal: 'center' };

    summarySheet.mergeCells('A2:F2');
    const sInfo = summarySheet.getCell('A2');
    sInfo.value = `Kho: ${data.systemName} | Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}`;
    sInfo.alignment = { horizontal: 'center' };

    // Grouping logic
    const summaryMap = new Map<string, { sku: string, name: string, unit: string, qty: number, kg: number }>();
    data.positions.forEach(p => {
        if (!p.sku || !p.productName) return;
        const normUnit = normalizeUnit(p.unit || '');
        const key = `${p.sku}_${normUnit}`;
        const existing = summaryMap.get(key);
        if (existing) {
            existing.qty += (Number(p.quantity) || 0);
            existing.kg += (Number(p.kgQuantity) || 0);
        } else {
            summaryMap.set(key, {
                sku: p.sku,
                name: p.productName,
                unit: normUnit,
                qty: (Number(p.quantity) || 0),
                kg: (Number(p.kgQuantity) || 0)
            });
        }
    });

    // Header Row (Row 4)
    const sHeaderRow = summarySheet.getRow(4);
    ['STT', 'Mã sản phẩm', 'Tên sản phẩm', 'Đơn vị', 'Số lượng', 'Quy đổi (Kg)'].forEach((h, i) => {
        const cell = sHeaderRow.getCell(i + 1);
        cell.value = h;
        cell.font = { bold: true, color: { argb: 'FFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '4F46E5' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    });

    const sDataStartRow = 5;
    let sRowIdx = sDataStartRow;
    let sStt = 1;
    summaryMap.forEach((val) => {
        const row = summarySheet.getRow(sRowIdx);
        row.getCell(1).value = sStt++;
        row.getCell(2).value = val.sku;
        row.getCell(3).value = val.name;
        row.getCell(4).value = val.unit;
        
        const q = Math.round(val.qty * 1000) / 1000;
        const qtySumIfs = `SUMIFS('Sơ đồ kho'!$L$${dataStartRow}:$L$${dataEndRow},'Sơ đồ kho'!$J$${dataStartRow}:$J$${dataEndRow},B${sRowIdx},'Sơ đồ kho'!$K$${dataStartRow}:$K$${dataEndRow},D${sRowIdx})`;
        row.getCell(5).value = hasDetailData ? { formula: qtySumIfs, result: q } : q;
        row.getCell(5).numFmt = Math.floor(q) === q ? '#,##0' : '#,##0.##';
        
        const k = Math.round(val.kg * 1000) / 1000;
        const kgSumIfs = `SUMIFS('Sơ đồ kho'!$M$${dataStartRow}:$M$${dataEndRow},'Sơ đồ kho'!$J$${dataStartRow}:$J$${dataEndRow},B${sRowIdx},'Sơ đồ kho'!$K$${dataStartRow}:$K$${dataEndRow},D${sRowIdx})`;
        row.getCell(6).value = hasDetailData
            ? { formula: `IF(${kgSumIfs}>0,${kgSumIfs},"-")`, result: k > 0 ? k : '-' }
            : (k > 0 ? k : '-');
        row.getCell(6).numFmt = Math.floor(k) === k ? '#,##0' : '#,##0.##';

        // Styling
        for (let i = 1; i <= 6; i++) {
            const cell = row.getCell(i);
            cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
            if ([1, 2, 4].includes(i)) cell.alignment = { horizontal: 'center' };
            if ([5, 6].includes(i)) cell.alignment = { horizontal: 'right' };
        }
        sRowIdx++;
    });

    const sDataEndRow = sRowIdx - 1;
    const hasSummaryData = sDataEndRow >= sDataStartRow;

    // Total Row for Summary Sheet
    const sTotalRow = summarySheet.getRow(sRowIdx);
    sTotalRow.getCell(1).value = 'TỔNG CỘNG';
    summarySheet.mergeCells(`A${sRowIdx}:D${sRowIdx}`);
    sTotalRow.getCell(1).font = { bold: true };
    sTotalRow.getCell(1).alignment = { horizontal: 'center' };
    
    const sSumQty = Array.from(summaryMap.values()).reduce((sum, v) => sum + v.qty, 0);
    const sSumKg = Array.from(summaryMap.values()).reduce((sum, v) => sum + v.kg, 0);

    const rSumQty = Math.round(sSumQty * 1000) / 1000;
    const rSumKg = Math.round(sSumKg * 1000) / 1000;

    sTotalRow.getCell(5).value = hasSummaryData
        ? { formula: `SUM(E${sDataStartRow}:E${sDataEndRow})`, result: rSumQty }
        : rSumQty;
    sTotalRow.getCell(5).font = { bold: true };
    sTotalRow.getCell(5).numFmt = Math.floor(rSumQty) === rSumQty ? '#,##0' : '#,##0.##';
    sTotalRow.getCell(5).alignment = { horizontal: 'right' };

    sTotalRow.getCell(6).value = hasSummaryData
        ? {
            formula: `IF(SUM(F${sDataStartRow}:F${sDataEndRow})>0,SUM(F${sDataStartRow}:F${sDataEndRow}),"-")`,
            result: rSumKg > 0 ? rSumKg : '-'
        }
        : (rSumKg > 0 ? rSumKg : '-');
    sTotalRow.getCell(6).font = { bold: true };
    sTotalRow.getCell(6).numFmt = Math.floor(rSumKg) === rSumKg ? '#,##0' : '#,##0.##';
    sTotalRow.getCell(6).alignment = { horizontal: 'right' };

    for (let i = 1; i <= 6; i++) {
        const cell = sTotalRow.getCell(i);
        cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const fileName = `So_do_kho_${data.systemName.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.xlsx`;
    saveAs(new Blob([buffer]), fileName);
}

interface GridCellNote {
    positions: string;
    note: string;
}

interface GridCellData {
    binIndex: number;
    levelIndex: number;
    items: Array<{
        productName: string;
        sku: string;
        unit: string;
        quantity: number;
        kgQuantity?: number | null;
        lotCode?: string;
        lotCodes?: string[];
    }>;
    notes?: GridCellNote[];
    isMerged?: boolean;
    rowSpan?: number;
}

export interface ExportWarehouseGridData {
    systemName: string;
    zoneName?: string;
    searchTerm?: string;
    splitHalf?: boolean;
    grids: Array<{
        name: string;
        parentName?: string;
        bins: string[];
        levels: string[];
        cells: GridCellData[];
    }>;
}

function getExcelColumnLetter(colIndex: number): string {
    let temp = colIndex;
    let letter = '';
    while (temp > 0) {
        const mod = (temp - 1) % 26;
        letter = String.fromCharCode(65 + mod) + letter;
        temp = Math.floor((temp - mod) / 26);
    }
    return letter;
}

function makeSafeSheetName(rawName: string, usedNames: Set<string>): string {
    const cleaned = rawName
        .replace(/[\\/*?:[\]]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim() || 'Sheet';
    let candidate = cleaned.slice(0, 31);
    let suffix = 2;
    while (usedNames.has(candidate.toLowerCase())) {
        const suffixStr = ` (${suffix++})`;
        candidate = cleaned.slice(0, 31 - suffixStr.length).trim() + suffixStr;
    }
    usedNames.add(candidate.toLowerCase());
    return candidate;
}

export async function exportWarehouseGridToExcel(data: ExportWarehouseGridData) {
    const workbook = new ExcelJS.Workbook();
    const isSplitHalf = Boolean(data.splitHalf);

    // Phân loại và sắp xếp Grids theo Parent (KHO 1, KHO 2...)
    const extractNumber = (name: string) => {
        const match = name.match(/\d+/);
        return match ? parseInt(match[0], 10) : 999;
    };

    const dayRegex = /Dãy|D\d|D\s\d|Kệ|Khu|Rack|Row/i;
    const sanhRegex = /Sảnh|S\d|S\s\d|Lobby|Aisle/i;

    const gridsByParent: Record<string, any[]> = {};
    data.grids.forEach((g: any) => {
        const pName = g.parentName || 'KHU VỰC CHUNG';
        if (!gridsByParent[pName]) gridsByParent[pName] = [];
        gridsByParent[pName].push(g);
    });

    const parents = Object.keys(gridsByParent).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    const buildOrderedGridsForParent = (groupGrids: any[]) => {
        let dayGrids = groupGrids.filter(g => dayRegex.test(g.name))
            .sort((a, b) => extractNumber(a.name) - extractNumber(b.name));

        let sanhGrids = groupGrids.filter(g => sanhRegex.test(g.name))
            .sort((a, b) => extractNumber(a.name) - extractNumber(b.name));

        if (dayGrids.length === 0 && groupGrids.length > 0) {
            dayGrids = [...groupGrids].sort((a, b) => extractNumber(a.name) - extractNumber(b.name));
            sanhGrids = [];
        }

        const orderedGrids: Array<{ type: 'day' | 'sanh', grid: any }> = [];
        if (dayGrids.length > 0) {
            for (let i = 0; i < dayGrids.length; i += 2) {
                orderedGrids.push({ type: 'day', grid: dayGrids[i] });
                const sanhIdx = Math.floor(i / 2);
                if (sanhGrids[sanhIdx]) orderedGrids.push({ type: 'sanh', grid: sanhGrids[sanhIdx] });
                if (dayGrids[i + 1]) orderedGrids.push({ type: 'day', grid: dayGrids[i + 1] });
            }
        } else {
            groupGrids.forEach(g => {
                orderedGrids.push({ type: sanhRegex.test(g.name) ? 'sanh' : 'day', grid: g });
            });
        }
        return { dayGrids, sanhGrids, orderedGrids };
    };

    const renderSanhRow = (
        ws: ExcelJS.Worksheet,
        rowIdx: number,
        grid: any,
        totalCols: number,
        headerFontSize: number,
        itemFontSize: number,
        colWidth: number
    ) => {
        const row = ws.getRow(rowIdx);
        row.getCell(1).value = grid.name.toUpperCase();
        row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF00' } };
        row.getCell(1).font = { bold: true, size: headerFontSize };
        row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell(1).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };

        const allSanhItems: any[] = [];
        const allSanhNotes: GridCellNote[] = [];
        grid.cells.forEach((c: any) => {
            if (Array.isArray(c.items)) allSanhItems.push(...c.items);
            if (Array.isArray(c.notes)) allSanhNotes.push(...c.notes);
        });

        if (totalCols >= 2) {
            try {
                ws.mergeCells(rowIdx, 2, rowIdx, totalCols);
            } catch (e) {
                // ignore overlap
            }
        }

        let estimatedTextLen = 0;

        if (allSanhItems.length > 0 || allSanhNotes.length > 0) {
            const richText: any[] = [];
            const summary: Record<string, { name: string, qty: number, unit: string, lotCodes: Set<string> }> = {};
            allSanhItems.forEach(it => {
                const normUnit = normalizeUnit(it.unit);
                const key = `${normalizeUnit(it.sku || it.productName)}_${normUnit}`;
                if (!summary[key]) summary[key] = { name: it.productName, qty: 0, unit: normUnit, lotCodes: new Set() };
                summary[key].qty += (Number(it.quantity) || 0);
                if (it.lotCode) summary[key].lotCodes.add(it.lotCode);
                if (it.lotCodes) it.lotCodes.forEach((code: string) => summary[key].lotCodes.add(code));
            });

            const summaryEntries = Object.values(summary);
            summaryEntries.forEach((v: any, idx) => {
                const roundedQty = Math.round(v.qty * 1000) / 1000;

                let plSuffix = '';
                if (v.lotCodes && v.lotCodes.size > 0) {
                    const uniquePLs = Array.from(v.lotCodes) as string[];
                    plSuffix = ` (${uniquePLs.length} PL)`;
                }

                const part1 = `• ${v.name} : `;
                const part2 = `${roundedQty} ${v.unit}${plSuffix}`;
                const sep = idx < summaryEntries.length - 1 ? '    |    ' : '';
                estimatedTextLen += part1.length + part2.length + sep.length;

                richText.push({ text: part1, font: { size: itemFontSize, bold: true } });
                richText.push({ text: part2, font: { size: itemFontSize, bold: true, color: { argb: '0000FF' } } });
                if (sep) richText.push({ text: sep, font: { size: itemFontSize, color: { argb: '888888' } } });
            });

            if (allSanhNotes.length > 0) {
                if (summaryEntries.length > 0) {
                    richText.push({ text: '    |    ', font: { size: itemFontSize, color: { argb: '888888' } } });
                    estimatedTextLen += 9;
                }
                allSanhNotes.forEach((n, nIdx) => {
                    const prefix = `• [${n.positions}] `;
                    const noteText = n.note;
                    const sep = nIdx < allSanhNotes.length - 1 ? '    |    ' : '';
                    estimatedTextLen += prefix.length + noteText.length + sep.length;

                    richText.push({ text: prefix, font: { size: itemFontSize, bold: true, color: { argb: '0369A1' } } });
                    richText.push({ text: noteText, font: { size: itemFontSize, italic: true, color: { argb: '0369A1' } } });
                    if (sep) richText.push({ text: sep, font: { size: itemFontSize, color: { argb: '888888' } } });
                });
            }

            row.getCell(2).value = { richText };
            row.getCell(2).alignment = { wrapText: true, vertical: 'middle', horizontal: 'left' };
        } else {
            row.getCell(2).value = 'TRỐNG';
            row.getCell(2).font = { size: itemFontSize };
            row.getCell(2).alignment = { horizontal: 'left', vertical: 'middle' };
        }

        for (let c = 2; c <= totalCols; c++) {
            row.getCell(c).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
        }

        // Excel không tự AutoFit cho ô đã merge ngang, nên tự tính chiều cao vừa sát nội dung thực tế
        const mergedWidthChars = Math.max((totalCols - 1) * colWidth * 0.9, 40);
        const estimatedLines = estimatedTextLen > 0 ? Math.ceil(estimatedTextLen / mergedWidthChars) : 1;
        const lineHeight = itemFontSize >= 11 ? 19 : 16;
        row.height = Math.max(24, estimatedLines * lineHeight + 8);
    };

    if (isSplitHalf) {
        // ============================================================
        // CHẾ ĐỘ CHIA ĐÔI A3 (½): MỖI DÃY 1 SHEET RIÊNG + 1 SHEET TỔNG HỢP SẢNH
        // ============================================================
        const usedSheetNames = new Set<string>(['thống kê khu vực', 'thống kê tổng hợp']);
        const itemFontSize = 11;
        const headerFontSize = 11;
        const binColWidth = 36;

        const allSanhByParent: Array<{ parentName: string; sanhList: any[] }> = [];

        parents.forEach(pName => {
            const { orderedGrids } = buildOrderedGridsForParent(gridsByParent[pName]);
            const dayItems = orderedGrids.filter(i => i.type === 'day');
            const sanhItems = orderedGrids.filter(i => i.type === 'sanh').map(i => i.grid);

            if (sanhItems.length > 0) {
                allSanhByParent.push({ parentName: pName, sanhList: sanhItems });
            }

            dayItems.forEach(({ grid }) => {
                const binsCount = (grid.bins || []).length;
                const splitPoint = binsCount > 1 ? Math.ceil(binsCount / 2) : Math.max(binsCount, 1);
                const binChunks = binsCount > 1
                    ? [
                        { label: `Ô 1-${splitPoint}`, binStart: 0, binEnd: splitPoint },
                        { label: `Ô ${splitPoint + 1}-${binsCount}`, binStart: splitPoint, binEnd: binsCount }
                    ]
                    : [{ label: '', binStart: 0, binEnd: binsCount }];

                const totalCols = Math.max(splitPoint + 1, 6);
                const lastColLetter = getExcelColumnLetter(totalCols);

                const rawSheetTitle = `${pName} - ${grid.name}`;
                const sheetName = makeSafeSheetName(rawSheetTitle, usedSheetNames);

                const ws = workbook.addWorksheet(sheetName, {
                    pageSetup: {
                        paperSize: 8 as any, // Khổ A3
                        orientation: 'landscape',
                        fitToPage: true,
                        fitToWidth: 1, // Vừa đúng 1 trang ngang A3
                        fitToHeight: 1, // 1 Dãy (2 nửa trên-dưới) gói gọn trong đúng 1 tờ A3
                        horizontalCentered: true,
                        verticalCentered: false,
                        margins: { left: 0.1, right: 0.1, top: 0.15, bottom: 0.15, header: 0, footer: 0 }
                    },
                    views: [{ showGridLines: true }]
                });

                // Header riêng cho Sheet Dãy
                ws.mergeCells(`A1:${lastColLetter}1`);
                const titleCell = ws.getCell('A1');
                titleCell.value = `SƠ ĐỒ MẶT BẰNG KHO — ${pName.toUpperCase()} - ${grid.name.toUpperCase()}`;
                titleCell.font = { bold: true, size: 17, color: { argb: '1E3A8A' } };
                titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
                ws.getRow(1).height = 26;

                ws.mergeCells(`A2:${lastColLetter}2`);
                const subCell = ws.getCell('A2');
                subCell.value = `Hệ thống: ${data.systemName}${data.zoneName ? ` | Khu vực: ${data.zoneName}` : ''}${data.searchTerm ? ` | Lọc theo: "${data.searchTerm}"` : ''} | Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}`;
                subCell.font = { italic: true, size: 11 };
                subCell.alignment = { horizontal: 'center', vertical: 'middle' };
                ws.getRow(2).height = 18;
                ws.getRow(3).height = 6;

                let rowIdx = 4;

                binChunks.forEach((chunk, chunkIdx) => {
                    const slicedBins = (grid.bins || []).slice(chunk.binStart, chunk.binEnd);
                    if (slicedBins.length === 0) return;

                    if (chunkIdx > 0) {
                        ws.getRow(rowIdx).height = 6;
                        rowIdx++;
                    }

                    const headerRow = ws.getRow(rowIdx);
                    headerRow.getCell(1).value = chunk.label
                        ? `${grid.name.toUpperCase()} (${chunk.label})`
                        : grid.name.toUpperCase();
                    headerRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF00' } };
                    headerRow.getCell(1).font = { bold: true, size: headerFontSize };
                    headerRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
                    headerRow.getCell(1).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
                    headerRow.height = 24;

                    slicedBins.forEach((binName: string, localIdx: number) => {
                        const cell = headerRow.getCell(localIdx + 2);
                        cell.value = binName;
                        cell.font = { bold: true, size: headerFontSize };
                        cell.alignment = { horizontal: 'center', vertical: 'middle' };
                        cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
                        ws.getColumn(localIdx + 2).width = binColWidth;
                    });
                    const dayStartRowIdx = rowIdx;
                    rowIdx++;

                    const sortedLevels = [...grid.levels].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

                    sortedLevels.forEach((lvlName) => {
                        const row = ws.getRow(rowIdx);
                        row.getCell(1).value = lvlName === 'DỮ LIỆU' ? '' : lvlName.toUpperCase();
                        row.getCell(1).font = { bold: true, size: headerFontSize };
                        row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
                        row.getCell(1).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };

                        let maxItems = 1;
                        slicedBins.forEach((_binName: string, localIdx: number) => {
                            const origBinIdx = chunk.binStart + localIdx;
                            const excelColIdx = localIdx + 2;
                            const cell = row.getCell(excelColIdx);

                            const levelIdxInOriginal = grid.levels.indexOf(lvlName);
                            const cellData = grid.cells.find((c: any) => c.binIndex === origBinIdx && c.levelIndex === levelIdxInOriginal);

                            const hasItems = cellData && cellData.items && cellData.items.length > 0;
                            const cellNotes: GridCellNote[] = (cellData && Array.isArray(cellData.notes)) ? cellData.notes : [];

                            if (hasItems || cellNotes.length > 0) {
                                const totalEntries = (hasItems ? cellData.items.length : 0) + cellNotes.length;
                                if (totalEntries > maxItems) maxItems = totalEntries;
                                const richText: any[] = [];
                                if (hasItems) {
                                    cellData.items.forEach((it: any, itIdx: number) => {
                                        const roundedQty = Math.round((Number(it.quantity) || 0) * 1000) / 1000;
                                        const sttPrefix = it.batchCode ? `[${it.batchCode}] ` : '';

                                        let plSuffix = '';
                                        if (it.lotCodes && it.lotCodes.length > 0) {
                                            const uniquePLs = Array.from(new Set(it.lotCodes)) as string[];
                                            plSuffix = ` (${uniquePLs.length} PL)`;
                                        } else if (it.lotCode) {
                                            plSuffix = ` (1 PL)`;
                                        }

                                        richText.push({ text: `• ${sttPrefix}${it.productName}`, font: { bold: true, size: itemFontSize } });
                                        richText.push({ text: ` : ${roundedQty} ${it.unit}${plSuffix}`, font: { size: itemFontSize, bold: true, color: { argb: '0000FF' } } });

                                        if (itIdx < cellData.items.length - 1 || cellNotes.length > 0) {
                                            richText.push({ text: '\n', font: { size: itemFontSize } });
                                        }
                                    });
                                }
                                cellNotes.forEach((n, nIdx) => {
                                    richText.push({ text: `• [${n.positions}] `, font: { bold: true, size: itemFontSize, color: { argb: '0369A1' } } });
                                    richText.push({ text: n.note, font: { italic: true, size: itemFontSize, color: { argb: '0369A1' } } });
                                    if (nIdx < cellNotes.length - 1) {
                                        richText.push({ text: '\n', font: { size: itemFontSize } });
                                    }
                                });
                                cell.value = { richText };
                                cell.alignment = { wrapText: true, vertical: 'top', horizontal: 'left' };

                                if (cellData.isMerged && cellData.rowSpan && cellData.rowSpan > 1) {
                                    try {
                                        ws.mergeCells(dayStartRowIdx + 1, excelColIdx, dayStartRowIdx + cellData.rowSpan, excelColIdx);
                                    } catch (e) {
                                        // Overlap catch
                                    }
                                }
                            }
                            cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
                        });

                        // Không gán cứng row.height để Excel tự động co giãn độ cao (AutoFit) theo nội dung
                        rowIdx++;
                    });
                });

                ws.getColumn(1).width = 15;
                ws.pageSetup.printArea = `A1:${lastColLetter}${Math.max(rowIdx - 1, 1)}`;
            });
        });

        // Sheet riêng bao gồm TẤT CẢ CÁC SẢNH
        if (allSanhByParent.length > 0) {
            const sanhSheetName = makeSafeSheetName('Tổng hợp Sảnh', usedSheetNames);
            const sanhCols = 8;
            const sanhLastCol = getExcelColumnLetter(sanhCols);
            const sanhWs = workbook.addWorksheet(sanhSheetName, {
                pageSetup: {
                    paperSize: 8 as any,
                    orientation: 'landscape',
                    fitToPage: true,
                    fitToWidth: 1,
                    fitToHeight: 0,
                    horizontalCentered: true,
                    verticalCentered: false,
                    margins: { left: 0.15, right: 0.15, top: 0.2, bottom: 0.2, header: 0, footer: 0 }
                },
                views: [{ showGridLines: true }]
            });

            sanhWs.mergeCells(`A1:${sanhLastCol}1`);
            const sTitle = sanhWs.getCell('A1');
            sTitle.value = 'SƠ ĐỒ TỔNG HỢP TẤT CẢ CÁC SẢNH';
            sTitle.font = { bold: true, size: 17, color: { argb: '1E3A8A' } };
            sTitle.alignment = { horizontal: 'center', vertical: 'middle' };
            sanhWs.getRow(1).height = 30;

            sanhWs.mergeCells(`A2:${sanhLastCol}2`);
            const sSub = sanhWs.getCell('A2');
            sSub.value = `Hệ thống: ${data.systemName}${data.zoneName ? ` | Khu vực: ${data.zoneName}` : ''}${data.searchTerm ? ` | Lọc theo: "${data.searchTerm}"` : ''} | Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}`;
            sSub.font = { italic: true, size: 11 };
            sSub.alignment = { horizontal: 'center', vertical: 'middle' };
            sanhWs.getRow(2).height = 20;

            let sRowIdx = 4;
            allSanhByParent.forEach(({ parentName, sanhList }) => {
                sanhWs.mergeCells(`A${sRowIdx}:${sanhLastCol}${sRowIdx}`);
                const grpCell = sanhWs.getCell(`A${sRowIdx}`);
                grpCell.value = `KHU VỰC: ${parentName.toUpperCase()}`;
                grpCell.font = { bold: true, size: 13 };
                grpCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD700' } };
                grpCell.alignment = { horizontal: 'left', vertical: 'middle' };
                grpCell.border = { bottom: { style: 'medium' } };
                sanhWs.getRow(sRowIdx).height = 24;
                sRowIdx++;

                sanhList.forEach(sanhGrid => {
                    renderSanhRow(sanhWs, sRowIdx, sanhGrid, sanhCols, headerFontSize, itemFontSize, binColWidth);
                    sRowIdx++;
                });

                sRowIdx++; // Spacer giữa các khu vực
            });

            sanhWs.getColumn(1).width = 18;
            for (let c = 2; c <= sanhCols; c++) {
                sanhWs.getColumn(c).width = binColWidth;
            }
            sanhWs.pageSetup.printArea = `A1:${sanhLastCol}${Math.max(sRowIdx - 1, 1)}`;
        }
    } else {
        // ============================================================
        // CHẾ ĐỘ MẶC ĐỊNH (FULL A3): GIỮ NGUYÊN 100% NHƯ BAN ĐẦU
        // ============================================================
        let maxBins = 1;
        data.grids.forEach((g: any) => {
            if (g.bins && g.bins.length > maxBins) {
                maxBins = g.bins.length;
            }
        });
        const totalCols = Math.max(maxBins + 1, 6);
        const lastColLetter = getExcelColumnLetter(totalCols);

        const worksheet = workbook.addWorksheet('Sơ đồ mặt bằng', {
            pageSetup: {
                paperSize: 8 as any, // 8 = Khổ A3 (297 mm x 420 mm)
                orientation: 'landscape',
                fitToPage: true,
                fitToWidth: 1,
                fitToHeight: 2,
                horizontalCentered: true,
                verticalCentered: false,
                margins: { left: 0.1, right: 0.1, top: 0.15, bottom: 0.15, header: 0, footer: 0 }
            },
            views: [{ showGridLines: true }]
        });

        worksheet.mergeCells(`A1:${lastColLetter}1`);
        const titleCell = worksheet.getCell('A1');
        titleCell.value = 'MẪU XUẤT FILE EXCEL SƠ ĐỒ';
        titleCell.font = { bold: true, size: 16 };
        titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
        worksheet.getRow(1).height = 28;

        worksheet.mergeCells(`A2:${lastColLetter}2`);
        const subTitle1 = worksheet.getCell('A2');
        subTitle1.value = 'DÃY : XẾP DỌC';
        subTitle1.alignment = { horizontal: 'center' };

        worksheet.mergeCells(`A3:${lastColLetter}3`);
        const subTitle2 = worksheet.getCell('A3');
        subTitle2.value = 'Ô : XẾP NGANG';
        subTitle2.alignment = { horizontal: 'center' };

        worksheet.mergeCells(`A4:${lastColLetter}4`);
        const subTitle3 = worksheet.getCell('A4');
        subTitle3.value = `Hệ thống: ${data.systemName}${data.zoneName ? ` | Khu vực: ${data.zoneName}` : ''}${data.searchTerm ? ` | Lọc theo: "${data.searchTerm}"` : ''} | Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}`;
        subTitle3.alignment = { horizontal: 'center' };
        subTitle3.font = { italic: true };

        let currentRowIdx = 6;

        parents.forEach(pName => {
            worksheet.mergeCells(`A${currentRowIdx}:${lastColLetter}${currentRowIdx}`);
            const groupCell = worksheet.getCell(`A${currentRowIdx}`);
            groupCell.value = `KHU VỰC: ${pName.toUpperCase()}`;
            groupCell.font = { bold: true, size: 12 };
            groupCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD700' } };
            groupCell.alignment = { horizontal: 'left' };
            groupCell.border = { bottom: { style: 'medium' } };
            currentRowIdx++;

            const { orderedGrids } = buildOrderedGridsForParent(gridsByParent[pName]);

            orderedGrids.forEach((item) => {
                const { type, grid } = item;

                if (type === 'day') {
                    const headerRow = worksheet.getRow(currentRowIdx);
                    headerRow.getCell(1).value = grid.name.toUpperCase();
                    headerRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF00' } };
                    headerRow.getCell(1).font = { bold: true };
                    headerRow.getCell(1).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };

                    grid.bins.forEach((binName: string, bIdx: number) => {
                        const cell = headerRow.getCell(bIdx + 2);
                        cell.value = binName;
                        cell.font = { bold: true };
                        cell.alignment = { horizontal: 'center' };
                        cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
                        worksheet.getColumn(bIdx + 2).width = 24;
                    });
                    const dãyStartRowIdx = currentRowIdx;
                    currentRowIdx++;

                    const sortedLevels = [...grid.levels].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

                    sortedLevels.forEach((lvlName) => {
                        const row = worksheet.getRow(currentRowIdx);
                        row.getCell(1).value = lvlName === 'DỮ LIỆU' ? '' : lvlName.toUpperCase();
                        row.getCell(1).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };

                        let maxItems = 1;
                        grid.bins.forEach((_binName: string, bIdx: number) => {
                            const excelColIdx = bIdx + 2;
                            const cell = row.getCell(excelColIdx);

                            const levelIdxInOriginal = grid.levels.indexOf(lvlName);
                            const cellData = grid.cells.find((c: any) => c.binIndex === bIdx && c.levelIndex === levelIdxInOriginal);

                            const hasItems = cellData && cellData.items && cellData.items.length > 0;
                            const cellNotes: GridCellNote[] = (cellData && Array.isArray(cellData.notes)) ? cellData.notes : [];

                            if (hasItems || cellNotes.length > 0) {
                                const totalEntries = (hasItems ? cellData.items.length : 0) + cellNotes.length;
                                if (totalEntries > maxItems) maxItems = totalEntries;
                                const richText: any[] = [];
                                if (hasItems) {
                                    cellData.items.forEach((it: any, itIdx: number) => {
                                        const roundedQty = Math.round((Number(it.quantity) || 0) * 1000) / 1000;
                                        const sttPrefix = it.batchCode ? `[${it.batchCode}] ` : '';

                                        let plSuffix = '';
                                        if (it.lotCodes && it.lotCodes.length > 0) {
                                            const uniquePLs = Array.from(new Set(it.lotCodes)) as string[];
                                            plSuffix = ` (${uniquePLs.length} PL)`;
                                        } else if (it.lotCode) {
                                            plSuffix = ` (1 PL)`;
                                        }

                                        richText.push({ text: `• ${sttPrefix}${it.productName}`, font: { bold: true, size: 9 } });
                                        richText.push({ text: ` : ${roundedQty} ${it.unit}${plSuffix}`, font: { size: 9, bold: true, color: { argb: '0000FF' } } });

                                        if (itIdx < cellData.items.length - 1 || cellNotes.length > 0) {
                                            richText.push({ text: '\n', font: { size: 2 } });
                                            richText.push({ text: '----------------------------------', font: { size: 4, color: { argb: 'BBBBBB' } } });
                                            richText.push({ text: '\n', font: { size: 2 } });
                                        }
                                    });
                                }
                                cellNotes.forEach((n, nIdx) => {
                                    richText.push({ text: `• [${n.positions}] `, font: { bold: true, size: 9, color: { argb: '0369A1' } } });
                                    richText.push({ text: n.note, font: { italic: true, size: 9, color: { argb: '0369A1' } } });
                                    if (nIdx < cellNotes.length - 1) {
                                        richText.push({ text: '\n', font: { size: 9 } });
                                    }
                                });
                                cell.value = { richText };
                                cell.alignment = { wrapText: true, vertical: 'top', horizontal: 'left' };

                                if (cellData.isMerged && cellData.rowSpan && cellData.rowSpan > 1) {
                                    try {
                                        worksheet.mergeCells(dãyStartRowIdx + 1, excelColIdx, dãyStartRowIdx + cellData.rowSpan, excelColIdx);
                                    } catch (e) {
                                        // Overlap catch
                                    }
                                }
                            }
                            cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
                        });

                        // Không gán cứng row.height để Excel tự động co giãn độ cao (AutoFit) theo nội dung
                        currentRowIdx++;
                    });
                } else if (type === 'sanh') {
                    renderSanhRow(worksheet, currentRowIdx, grid, totalCols, 10, 9, 24);
                    currentRowIdx++;
                }
                currentRowIdx++;
            });

            currentRowIdx++;
        });

        worksheet.getColumn(1).width = 14;
        worksheet.pageSetup.printArea = `A1:${lastColLetter}${Math.max(currentRowIdx - 1, 1)}`;
    }

    // --- SHEET 2: THỐNG KÊ KHU VỰC ---
    const sheet2 = workbook.addWorksheet('Thống kê Khu vực', {
        pageSetup: {
            paperSize: 8 as any,
            orientation: 'landscape',
            fitToPage: true,
            fitToWidth: 1,
            fitToHeight: 0,
            margins: { left: 0.2, right: 0.2, top: 0.2, bottom: 0.2, header: 0, footer: 0 }
        }
    });
    sheet2.columns = [
        { header: 'Khu vực (KHO)', key: 'parent', width: 20 },
        { header: 'Dãy / Sảnh', key: 'group', width: 15 },
        { header: 'Mã SP', key: 'sku', width: 15 },
        { header: 'Tên sản phẩm', key: 'name', width: 35 },
        { header: 'ĐVT', key: 'unit', width: 10 },
        { header: 'Số lượng', key: 'qty', width: 12 },
    ];
    sheet2.getRow(1).font = { bold: true };
    sheet2.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'EEEEEE' } };

    const s2StartRow = 2;
    let s2RowIdx = s2StartRow;
    let s2TotalQty = 0;
    parents.forEach(pName => {
        const groupGrids = gridsByParent[pName];
        groupGrids.forEach(grid => {
            // Aggregate items in this Dãy/Sảnh
            const gridSummary: Record<string, { sku: string, name: string, unit: string, qty: number }> = {};
            grid.cells.forEach((c: any) => {
                c.items.forEach((it: any) => {
                    const normUnit = normalizeUnit(it.unit);
                    const key = `${normalizeUnit(it.sku || it.productName)}_${normUnit}`;
                    if (!gridSummary[key]) {
                        gridSummary[key] = { sku: it.sku, name: it.productName, unit: normUnit, qty: 0 };
                    }
                    gridSummary[key].qty += (Number(it.quantity) || 0);
                });
            });

            Object.values(gridSummary).forEach(v => {
                const qtyVal = Number(v.qty) || 0;
                const roundedQty = Math.round(qtyVal * 1000) / 1000;
                s2TotalQty += qtyVal;
                const row = sheet2.addRow({
                    parent: pName,
                    group: grid.name,
                    sku: v.sku || '',
                    name: v.name || '',
                    unit: v.unit || '',
                    qty: roundedQty
                });
                const qtyCell = row.getCell(6);
                qtyCell.numFmt = (Math.floor(roundedQty) === roundedQty) ? '#,##0' : '#,##0.###';
                s2RowIdx++;
            });
        });
    });

    const s2EndRow = s2RowIdx - 1;
    const hasS2Data = s2EndRow >= s2StartRow;
    if (hasS2Data) {
        const s2TotalRow = sheet2.getRow(s2RowIdx);
        s2TotalRow.getCell(1).value = 'TỔNG CỘNG';
        sheet2.mergeCells(`A${s2RowIdx}:E${s2RowIdx}`);
        s2TotalRow.getCell(1).font = { bold: true };
        s2TotalRow.getCell(1).alignment = { horizontal: 'center' };
        const roundedS2Total = Math.round(s2TotalQty * 1000) / 1000;
        const s2TotalCell = s2TotalRow.getCell(6);
        s2TotalCell.value = { formula: `SUM(F${s2StartRow}:F${s2EndRow})`, result: roundedS2Total };
        s2TotalCell.font = { bold: true };
        s2TotalCell.numFmt = (Math.floor(roundedS2Total) === roundedS2Total) ? '#,##0' : '#,##0.###';
        for (let i = 1; i <= 6; i++) {
            s2TotalRow.getCell(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'EEEEEE' } };
            s2TotalRow.getCell(i).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
        }
    }

    // --- SHEET 3: THỐNG KÊ TỔNG HỢP ---
    const sheet3 = workbook.addWorksheet('Thống kê Tổng hợp', {
        pageSetup: {
            paperSize: 8 as any,
            orientation: 'landscape',
            fitToPage: true,
            fitToWidth: 1,
            fitToHeight: 0,
            margins: { left: 0.2, right: 0.2, top: 0.2, bottom: 0.2, header: 0, footer: 0 }
        }
    });
    sheet3.columns = [
        { header: 'STT', key: 'stt', width: 6 },
        { header: 'Mã sản phẩm', key: 'sku', width: 15 },
        { header: 'Tên sản phẩm', key: 'name', width: 40 },
        { header: 'Đơn vị tính', key: 'unit', width: 12 },
        { header: 'Tổng số lượng', key: 'qty', width: 15 },
    ];
    sheet3.getRow(1).font = { bold: true };
    sheet3.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'EEEEEE' } };

    const globalSummary: Record<string, { sku: string, name: string, unit: string, qty: number }> = {};
    data.grids.forEach((grid: any) => {
        grid.cells.forEach((c: any) => {
            c.items.forEach((it: any) => {
                const normUnit = normalizeUnit(it.unit);
                const key = `${normalizeUnit(it.sku || it.productName)}_${normUnit}`;
                if (!globalSummary[key]) {
                    globalSummary[key] = { sku: it.sku, name: it.productName, unit: normUnit, qty: 0 };
                }
                globalSummary[key].qty += (Number(it.quantity) || 0);
            });
        });
    });

    const s3StartRow = 2;
    let s3RowIdx = s3StartRow;
    let s3TotalQty = 0;
    Object.values(globalSummary)
        .sort((a, b) => a.name.localeCompare(b.name))
        .forEach((v, idx) => {
            const qtyVal = Number(v.qty) || 0;
            const roundedQty = Math.round(qtyVal * 1000) / 1000;
            s3TotalQty += qtyVal;
            const row = sheet3.addRow({
                stt: idx + 1,
                sku: v.sku || '',
                name: v.name || '',
                unit: v.unit || '',
                qty: roundedQty
            });
            const qtyCell = row.getCell(5);
            if (hasS2Data) {
                const formula = v.sku
                    ? `SUMIFS('Thống kê Khu vực'!$F$${s2StartRow}:$F$${s2EndRow},'Thống kê Khu vực'!$C$${s2StartRow}:$C$${s2EndRow},B${s3RowIdx},'Thống kê Khu vực'!$E$${s2StartRow}:$E$${s2EndRow},D${s3RowIdx})`
                    : `SUMIFS('Thống kê Khu vực'!$F$${s2StartRow}:$F$${s2EndRow},'Thống kê Khu vực'!$D$${s2StartRow}:$D$${s2EndRow},C${s3RowIdx},'Thống kê Khu vực'!$E$${s2StartRow}:$E$${s2EndRow},D${s3RowIdx})`;
                qtyCell.value = { formula, result: roundedQty };
            }
            qtyCell.numFmt = (Math.floor(roundedQty) === roundedQty) ? '#,##0' : '#,##0.###';
            qtyCell.font = { bold: true };
            s3RowIdx++;
        });

    const s3EndRow = s3RowIdx - 1;
    if (s3EndRow >= s3StartRow) {
        const s3TotalRow = sheet3.getRow(s3RowIdx);
        s3TotalRow.getCell(1).value = 'TỔNG CỘNG';
        sheet3.mergeCells(`A${s3RowIdx}:D${s3RowIdx}`);
        s3TotalRow.getCell(1).font = { bold: true };
        s3TotalRow.getCell(1).alignment = { horizontal: 'center' };
        const roundedS3Total = Math.round(s3TotalQty * 1000) / 1000;
        const s3TotalCell = s3TotalRow.getCell(5);
        s3TotalCell.value = { formula: `SUM(E${s3StartRow}:E${s3EndRow})`, result: roundedS3Total };
        s3TotalCell.font = { bold: true };
        s3TotalCell.numFmt = (Math.floor(roundedS3Total) === roundedS3Total) ? '#,##0' : '#,##0.###';
        for (let i = 1; i <= 5; i++) {
            s3TotalRow.getCell(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'EEEEEE' } };
            s3TotalRow.getCell(i).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
        }
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const filePrefix = isSplitHalf ? 'So_do_kho_A3_ChiaDoi' : 'So_do_kho_Custom';
    const fileName = `${filePrefix}_${data.systemName.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.xlsx`;
    saveAs(new Blob([buffer]), fileName);
}

export interface ExportWarehouseLobbyData {
    systemName: string;
    lobbies: Array<{
        name: string;
        parentName?: string;
        columns: number;
        positions: Array<{
            x: number;
            y: number;
            code: string;
            note?: string;
            items: Array<{
                productName: string;
                sku: string;
                unit: string;
                quantity: number;
                lotCode?: string;
                batchCode?: string;
                lotTags?: string[];
            }>;
        }>;
    }>;
}

export async function exportWarehouseLobbyDetailToExcel(data: ExportWarehouseLobbyData) {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Sơ đồ chi tiết sảnh');

    // 1. Header Tiêu đề
    worksheet.mergeCells('A1:Z1');
    const titleCell = worksheet.getCell('A1');
    titleCell.value = 'SƠ ĐỒ CHI TIẾT SẢNH / KHU VỰC';
    titleCell.font = { bold: true, size: 16 };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    worksheet.getRow(1).height = 30;

    worksheet.mergeCells('A2:Z2');
    const infoCell = worksheet.getCell('A2');
    infoCell.value = `Hệ thống: ${data.systemName} | Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}`;
    infoCell.alignment = { horizontal: 'center' };
    infoCell.font = { italic: true };

    let currentRowIdx = 4;

    data.lobbies.forEach((lobby) => {
        // Render Lobby Name & Parent Name
        worksheet.mergeCells(`A${currentRowIdx}:Z${currentRowIdx}`);
        const lobbyCell = worksheet.getCell(`A${currentRowIdx}`);
        const lobbyTitle = lobby.parentName ? `${lobby.parentName.toUpperCase()} - ${lobby.name.toUpperCase()}` : lobby.name.toUpperCase();
        lobbyCell.value = lobbyTitle;
        lobbyCell.font = { bold: true, size: 14, color: { argb: 'FFFFFF' } };
        lobbyCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '10B981' } }; // Emerald-500
        lobbyCell.alignment = { horizontal: 'left' };
        currentRowIdx += 2;

        const lobbyStartRowIdx = currentRowIdx;
        const columns = lobby.columns || 8;
        
        // Sắp xếp các vị trí theo tọa độ Y (hàng) và X (cột)
        const posMap = new Map<string, any>();
        let maxY = 0;
        lobby.positions.forEach(p => {
            const y = Number(p.y) || 0;
            const x = Number(p.x) || 0;
            posMap.set(`${y}-${x}`, p);
            if (y > maxY) maxY = y;
        });

        // Loop qua từng HÀNG dữ liệu (Y)
        for (let y = 0; y <= maxY; y++) {
            // TẠO 2 HÀNG EXCEL CHO MỖI HÀNG DỮ LIỆU
            const codeRow = worksheet.getRow(currentRowIdx);
            const contentRow = worksheet.getRow(currentRowIdx + 1);
            
            codeRow.height = 20;    // Hàng chứa mã vị trí cao vừa đủ
            contentRow.height = 90; // Hàng chứa sản phẩm cao hơn

            // Loop qua từng CỘT (dựa trên cấu hình columns)
            for (let x = 0; x < columns; x++) {
                const excelColIdx = x + 1;
                const pos = posMap.get(`${y}-${x}`);

                const codeCell = codeRow.getCell(excelColIdx);
                const contentCell = contentRow.getCell(excelColIdx);

                if (pos) {
                    // 1. Ghi mã vị trí vào hàng trên
                    codeCell.value = pos.code;
                    codeCell.font = { bold: true, size: 10, color: { argb: '374151' } };
                    codeCell.alignment = { horizontal: 'center', vertical: 'middle' };
                    codeCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F9FAFB' } }; // Light gray for header
                    codeCell.border = {
                        top: { style: 'thin' },
                        left: { style: 'thin' },
                        right: { style: 'thin' }
                    };

                    // 2. Ghi nội dung sản phẩm vào hàng dưới
                    if (pos.items && pos.items.length > 0) {
                        const richText: any[] = [];
                        pos.items.forEach((it: any, idx: number) => {
                            const roundedQty = Math.round((Number(it.quantity) || 0) * 1000) / 1000;
                            richText.push({ text: `• ${it.productName}`, font: { size: 9, bold: true } });
                            richText.push({ text: ` : ${roundedQty} ${it.unit}`, font: { size: 9, bold: true, color: { argb: '0000FF' } } });
                            
                            if (idx < pos.items.length - 1) {
                                richText.push({ text: '\n', font: { size: 4 } });
                            }
                        });
                        contentCell.value = { richText };
                        contentCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F0FDF4' } }; // Light green
                    } else if (pos.note) {
                        contentCell.value = {
                            richText: [
                                { text: 'Ghi chú: ', font: { bold: true, size: 8.5, color: { argb: '0369A1' } } },
                                { text: pos.note, font: { italic: true, size: 8.5, color: { argb: '0369A1' } } }
                            ]
                        };
                        contentCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F0F9FF' } }; // Light sky
                    } else {
                        contentCell.value = { richText: [{ text: '(Trống)', font: { italic: true, size: 8, color: { argb: '9CA3AF' } } }] };
                    }

                    contentCell.alignment = { wrapText: true, vertical: 'top', horizontal: 'left' };
                    contentCell.border = {
                        left: { style: 'thin' },
                        bottom: { style: 'thin' },
                        right: { style: 'thin' }
                    };
                } else {
                    // Ô trống hoàn toàn
                    codeCell.border = { top: { style: 'dotted' }, left: { style: 'dotted' }, right: { style: 'dotted' } };
                    contentCell.border = { bottom: { style: 'dotted' }, left: { style: 'dotted' }, right: { style: 'dotted' } };
                }
                worksheet.getColumn(excelColIdx).width = 30;
            }
            currentRowIdx += 2; // Tăng 2 hàng cho mỗi vòng lặp Y
        }

        currentRowIdx += 3; // Spacer between lobbies
    });

    // --- SHEET 2: TỔNG HỢP SẢNH ---
    const summarySheet = workbook.addWorksheet('Tổng hợp Sảnh');
    
    // Header for Summary
    summarySheet.mergeCells('A1:H1');
    const sTitle = summarySheet.getCell('A1');
    sTitle.value = 'BÁO CÁO TỔNG HỢP SẢNH';
    sTitle.font = { bold: true, size: 16 };
    sTitle.alignment = { horizontal: 'center', vertical: 'middle' };
    
    summarySheet.mergeCells('A2:H2');
    const sSubtitle = summarySheet.getCell('A2');
    sSubtitle.value = `Hệ thống: ${data.systemName} | Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}`;
    sSubtitle.alignment = { horizontal: 'center' };
    sSubtitle.font = { italic: true };
    
    // Headers for table
    const sHeaderRow = summarySheet.getRow(4);
    ['Sảnh', 'Mã SP', 'Tên sản phẩm', 'Mã SX (Lô)', 'Mã phụ (Tags)', 'ĐVT', 'Số lượng', 'Số LOT (Pallet)'].forEach((h, i) => {
        const cell = sHeaderRow.getCell(i + 1);
        cell.value = h;
        cell.font = { bold: true, color: { argb: 'FFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '4F46E5' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    });
    
    summarySheet.columns = [
        { key: 'lobby', width: 25 },
        { key: 'sku', width: 15 },
        { key: 'name', width: 35 },
        { key: 'batchCode', width: 15 },
        { key: 'tags', width: 25 },
        { key: 'unit', width: 10 },
        { key: 'qty', width: 15 },
        { key: 'lotCount', width: 15 },
    ];

    const lobbyStartRow = 5;
    let sumRowIdx = lobbyStartRow;
    const globalSummary: Record<string, { sku: string; name: string; batchCode: string; tags: string; unit: string; qty: number; lots: Set<string>; sumLobbyLots: number }> = {};

    data.lobbies.forEach(lobby => {
        const lobbyName = lobby.parentName ? `${lobby.parentName} - ${lobby.name}` : lobby.name;
        const lobbySummary: Record<string, { sku: string; name: string; batchCode: string; tags: string; unit: string; qty: number; lots: Set<string> }> = {};

        lobby.positions.forEach(pos => {
            if (!pos.items) return;
            pos.items.forEach(it => {
                const tagsStr = (it.lotTags || []).join(', ');
                const batch = it.batchCode || '';
                const lot = it.lotCode || '';
                const normUnit = normalizeUnit(it.unit);
                const key = `${normalizeUnit(it.sku || it.productName)}_${normUnit}_${batch}_${tagsStr}`;

                if (!lobbySummary[key]) {
                    lobbySummary[key] = { sku: it.sku, name: it.productName, batchCode: batch, tags: tagsStr, unit: normUnit, qty: 0, lots: new Set() };
                }
                lobbySummary[key].qty += (Number(it.quantity) || 0);
                if (lot) lobbySummary[key].lots.add(lot);

                if (!globalSummary[key]) {
                    globalSummary[key] = { sku: it.sku, name: it.productName, batchCode: batch, tags: tagsStr, unit: normUnit, qty: 0, lots: new Set(), sumLobbyLots: 0 };
                }
                globalSummary[key].qty += (Number(it.quantity) || 0);
                if (lot) globalSummary[key].lots.add(lot);
            });
        });

        // Add rows for this lobby
        Object.entries(lobbySummary).forEach(([key, v]) => {
            if (globalSummary[key]) {
                globalSummary[key].sumLobbyLots += v.lots.size;
            }
            const row = summarySheet.getRow(sumRowIdx);
            row.getCell(1).value = lobbyName;
            row.getCell(2).value = v.sku || '';
            row.getCell(3).value = v.name || '';
            row.getCell(4).value = v.batchCode || '';
            row.getCell(5).value = v.tags || '';
            row.getCell(6).value = v.unit || '';
            row.getCell(7).value = Math.round(v.qty * 1000) / 1000;
            row.getCell(8).value = v.lots.size;
            
            const qtyCell = row.getCell(7);
            qtyCell.numFmt = (Math.floor(v.qty) === v.qty) ? '#,##0' : '#,##0.###';
            const lotCell = row.getCell(8);
            lotCell.numFmt = '#,##0';
            
            for (let i = 1; i <= 8; i++) {
                const c = row.getCell(i);
                c.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
                if (i !== 3) c.alignment = { horizontal: i >= 7 ? 'right' : 'center', vertical: 'middle' };
                else c.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
            }
            
            sumRowIdx++;
        });
    });

    const lobbyEndRow = sumRowIdx - 1;
    const hasLobbyRows = lobbyEndRow >= lobbyStartRow;

    // Add empty row separator
    sumRowIdx++;

    const sortedGlobalItems = Object.values(globalSummary)
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    const globalStartRow = sumRowIdx + 1;
    const globalEndRow = globalStartRow + sortedGlobalItems.length - 1;
    const hasGlobalRows = sortedGlobalItems.length > 0;

    // Add Global Summary Header
    const totalHeaderRow = summarySheet.getRow(sumRowIdx);
    totalHeaderRow.getCell(1).value = 'TỔNG CỘNG CÁC SẢNH';
    summarySheet.mergeCells(`A${sumRowIdx}:F${sumRowIdx}`);
    totalHeaderRow.getCell(1).font = { bold: true };
    totalHeaderRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD700' } }; // Gold
    totalHeaderRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    for (let i = 1; i <= 8; i++) {
         totalHeaderRow.getCell(i).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    }
    
    const totalAllQty = sortedGlobalItems.reduce((s, v) => s + v.qty, 0);
    const roundedTotalAllQty = Math.round(totalAllQty * 1000) / 1000;
    const totalAllLots = sortedGlobalItems.reduce((s, v) => s + v.lots.size, 0);
    
    const tCell = totalHeaderRow.getCell(7);
    tCell.value = hasGlobalRows
        ? { formula: `SUM(G${globalStartRow}:G${globalEndRow})`, result: roundedTotalAllQty }
        : roundedTotalAllQty;
    tCell.font = { bold: true };
    tCell.numFmt = (Math.floor(roundedTotalAllQty) === roundedTotalAllQty) ? '#,##0' : '#,##0.###';
    tCell.alignment = { horizontal: 'right', vertical: 'middle' };
    tCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD700' } };
    
    const lCell = totalHeaderRow.getCell(8);
    lCell.value = hasGlobalRows
        ? { formula: `SUM(H${globalStartRow}:H${globalEndRow})`, result: totalAllLots }
        : totalAllLots;
    lCell.font = { bold: true };
    lCell.numFmt = '#,##0';
    lCell.alignment = { horizontal: 'right', vertical: 'middle' };
    lCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD700' } };
    
    sumRowIdx++;

    // Global items
    sortedGlobalItems.forEach(v => {
        const row = summarySheet.getRow(sumRowIdx);
        const roundedQty = Math.round(v.qty * 1000) / 1000;
        row.getCell(1).value = 'Tổng';
        row.getCell(2).value = v.sku || '';
        row.getCell(3).value = v.name || '';
        row.getCell(4).value = v.batchCode || '';
        row.getCell(5).value = v.tags || '';
        row.getCell(6).value = v.unit || '';

        const criteriaArgs = `$B$${lobbyStartRow}:$B$${lobbyEndRow},B${sumRowIdx},$C$${lobbyStartRow}:$C$${lobbyEndRow},C${sumRowIdx},$D$${lobbyStartRow}:$D$${lobbyEndRow},D${sumRowIdx},$E$${lobbyStartRow}:$E$${lobbyEndRow},E${sumRowIdx},$F$${lobbyStartRow}:$F$${lobbyEndRow},F${sumRowIdx}`;
        row.getCell(7).value = hasLobbyRows
            ? { formula: `SUMIFS($G$${lobbyStartRow}:$G$${lobbyEndRow},${criteriaArgs})`, result: roundedQty }
            : roundedQty;
        row.getCell(8).value = (hasLobbyRows && v.sumLobbyLots === v.lots.size)
            ? { formula: `SUMIFS($H$${lobbyStartRow}:$H$${lobbyEndRow},${criteriaArgs})`, result: v.lots.size }
            : v.lots.size;
        
        const qtyCell = row.getCell(7);
        qtyCell.numFmt = (Math.floor(roundedQty) === roundedQty) ? '#,##0' : '#,##0.###';
        qtyCell.font = { bold: true };
        
        const lotCell = row.getCell(8);
        lotCell.numFmt = '#,##0';
        lotCell.font = { bold: true };
        
        for (let i = 1; i <= 8; i++) {
            const c = row.getCell(i);
            c.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
            if (i !== 3) c.alignment = { horizontal: i >= 7 ? 'right' : 'center', vertical: 'middle' };
            else c.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
            c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F9FAFB' } }; // Light gray
        }
        
        sumRowIdx++;
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const fileName = `So_do_chi_tiet_sanh_${data.systemName.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.xlsx`;
    saveAs(new Blob([buffer]), fileName);
}

export async function exportExportOrderToExcel(data: ExportOrderExcelData) {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Lệnh xuất kho');

    // 1. Cấu hình cột
    worksheet.columns = [
        { header: 'STT', key: 'stt', width: 6 },
        { header: 'Mã LOT', key: 'lotCode', width: 22 },
        { header: 'Vị trí', key: 'position', width: 18 },
        { header: 'Mã SP (SKU)', key: 'sku', width: 18 },
        { header: 'Sản phẩm', key: 'productName', width: 40 },
        { header: 'Ngày sản xuất', key: 'peelingDate', width: 15 },
        { header: 'Ngày nhập kho', key: 'inboundDate', width: 15 },
        { header: 'Số lượng', key: 'quantity', width: 12 },
        { header: 'ĐVT', key: 'unit', width: 10 },
        { header: 'STT (LOT)', key: 'stt_lot', width: 12 },
        { header: 'Ghi chú', key: 'notes', width: 25 },
    ];

    // 2. Header công ty
    if (data.companyInfo) {
        worksheet.mergeCells('A1:K1');
        const nameCell = worksheet.getCell('A1');
        nameCell.value = data.companyInfo.name?.toUpperCase();
        nameCell.font = { bold: true, size: 11 };

        worksheet.mergeCells('A2:K2');
        const addrCell = worksheet.getCell('A2');
        addrCell.value = `Địa chỉ: ${data.companyInfo.address || ''}`;
        addrCell.font = { size: 10 };

        worksheet.mergeCells('A3:K3');
        const contactCell = worksheet.getCell('A3');
        contactCell.value = `ĐT: ${data.companyInfo.phone || ''} | Email: ${data.companyInfo.email || ''}`;
        contactCell.font = { size: 10 };
    }

    // 3. Tiêu đề Lệnh xuất kho
    worksheet.mergeCells('A5:K5');
    const titleCell = worksheet.getCell('A5');
    titleCell.value = 'LỆNH XUẤT KHO';
    titleCell.font = { bold: true, size: 18 };
    titleCell.alignment = { horizontal: 'center' };

    worksheet.mergeCells('A6:K6');
    const dateCell = worksheet.getCell('A6');
    dateCell.value = `Ngày ${data.editableFields.day} tháng ${data.editableFields.month} năm ${data.editableFields.year}`;
    dateCell.alignment = { horizontal: 'center' };
    dateCell.font = { italic: true };

    worksheet.mergeCells('A7:K7');
    const codeCell = worksheet.getCell('A7');
    codeCell.value = `Số: ${data.order.code}`;
    codeCell.alignment = { horizontal: 'center' };
    codeCell.font = { bold: true, color: { argb: 'FF0000' } };

    // 4. Thông tin chung (Bỏ qua theo yêu cầu)
    let currRow = 9;

    // 5. Header bảng
    const tableHeaderRow = worksheet.getRow(currRow);
    const headers = ['STT', 'Mã LOT', 'Vị trí', 'Mã SP (SKU)', 'Sản phẩm', 'Ngày sản xuất', 'Ngày nhập kho', 'Số lượng', 'ĐVT', 'STT (LOT)', 'Ghi chú'];
    headers.forEach((h, i) => {
        const cell = tableHeaderRow.getCell(i + 1);
        cell.value = h;
        cell.font = { bold: true, color: { argb: 'FFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '000000' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = {
            top: { style: 'thin' },
            left: { style: 'thin' },
            bottom: { style: 'thin' },
            right: { style: 'thin' }
        };
    });
    currRow++;

    // 6. Đổ dữ liệu
    let totalQty = 0;
    data.items.forEach((item, index) => {
        const row = worksheet.getRow(currRow);
        row.getCell(1).value = index + 1;
        row.getCell(2).value = item.lot_code || '';
        row.getCell(3).value = item.position_code || '';
        row.getCell(4).value = item.sku || '';
        row.getCell(5).value = item.product_name;
        row.getCell(6).value = item.peeling_date || '';
        row.getCell(7).value = item.inbound_date || '';
        row.getCell(8).value = Number(item.quantity) || 0;
        row.getCell(9).value = item.unit || '';
        row.getCell(10).value = item.stt_lot || '';
        row.getCell(11).value = item.notes || '';

        totalQty += (Number(item.quantity) || 0);

        // Styling cells
        for (let i = 1; i <= 11; i++) {
            const cell = row.getCell(i);
            cell.border = {
                top: { style: 'thin' },
                left: { style: 'thin' },
                bottom: { style: 'thin' },
                right: { style: 'thin' }
            };
            if ([1, 2, 3, 4, 6, 7, 9, 10].includes(i)) {
                cell.alignment = { horizontal: 'center' };
            }
            if (i === 8) {
                cell.alignment = { horizontal: 'right' };
                const val = Number(cell.value) || 0;
                cell.numFmt = (Math.floor(val) === val) ? '#,##0' : '#,##0.###';
            }
        }
        currRow++;
    });

    // 7. Dòng tổng cộng
    const totalRow = worksheet.getRow(currRow);
    totalRow.getCell(1).value = 'TỔNG CỘNG';
    worksheet.mergeCells(currRow, 1, currRow, 7);
    totalRow.getCell(1).font = { bold: true };
    totalRow.getCell(1).alignment = { horizontal: 'center' };
    
    totalRow.getCell(8).value = totalQty;
    totalRow.getCell(8).font = { bold: true };
    totalRow.getCell(8).numFmt = (Math.floor(totalQty) === totalQty) ? '#,##0' : '#,##0.###';
    totalRow.getCell(8).alignment = { horizontal: 'right' };

    for (let i = 1; i <= 11; i++) {
        totalRow.getCell(i).border = {
            top: { style: 'thin' },
            left: { style: 'thin' },
            bottom: { style: 'thin' },
            right: { style: 'thin' }
        };
    }
    currRow += 2;

    // 8. Chữ ký
    const signDateRow = worksheet.getRow(currRow);
    signDateRow.getCell(9).value = `Ngày ${data.editableFields.day} tháng ${data.editableFields.month} năm ${data.editableFields.year}`;
    signDateRow.getCell(9).font = { italic: true };
    signDateRow.getCell(9).alignment = { horizontal: 'center' };
    worksheet.mergeCells(currRow, 9, currRow, 11);
    currRow++;

    const signTitleRow = worksheet.getRow(currRow);
    data.editableFields.signatures.forEach((sig, i) => {
        const colIdx = Math.floor(i * (11 / data.editableFields.signatures.length)) + 1;
        const cell = signTitleRow.getCell(colIdx);
        cell.value = sig.title;
        cell.font = { bold: true };
        cell.alignment = { horizontal: 'center' };
    });
    currRow++;

    const signNoteRow = worksheet.getRow(currRow);
    data.editableFields.signatures.forEach((sig, i) => {
        const colIdx = Math.floor(i * (11 / data.editableFields.signatures.length)) + 1;
        const cell = signNoteRow.getCell(colIdx);
        cell.value = '(Ký, họ tên)';
        cell.font = { italic: true, size: 9 };
        cell.alignment = { horizontal: 'center' };
    });
    currRow += 4;

    const signNameRow = worksheet.getRow(currRow);
    data.editableFields.signatures.forEach((sig, i) => {
        const colIdx = Math.floor(i * (11 / data.editableFields.signatures.length)) + 1;
        const cell = signNameRow.getCell(colIdx);
        cell.value = sig.name;
        cell.font = { bold: true };
        cell.alignment = { horizontal: 'center' };
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const fileName = `Lenh_Xuat_Kho_${data.order.code.replace(/\//g, '-')}.xlsx`;
    saveAs(new Blob([buffer]), fileName);
}

export interface ExportMarkedPositionsOptions {
    systemName: string;
    positions: any[];
    lotInfo: Record<string, any>;
    zones?: any[];
    title?: string;
    markedNotes?: Record<string, string>;
}

export async function exportMarkedPositionsToExcel({ systemName, positions, lotInfo, zones = [], title, markedNotes = {} }: ExportMarkedPositionsOptions) {
    // 1. Helper map zone hierarchy
    const zoneMap = new Map<string, any>();
    zones.forEach(z => zoneMap.set(z.id, z));

    // 2. Lọc bỏ các vị trí đã bị khóa
    const activePositions = positions.filter(p => !p.isLocked && !p.is_locked);
    if (activePositions.length === 0) return;

    // 3. Sắp xếp vị trí theo đúng thứ tự kho: Dãy -> Ô -> Tầng -> Hàng trên 02 -> Hàng dưới 01 -> Mặt A/B/C
    const sortedPositions = sortPositionsByBinAndLevel(activePositions, zoneMap);

    // 4. Gom nhóm theo Ô & Tầng (như Hình 2: DÃY 1 • Ô 11 • Tầng 2)
    interface ExportGroupItem {
        pos: any;
        info: DetailedPositionInfo;
        lot: any | null;
        markNote: string;
    }

    const groupsMap = new Map<string, {
        key: string;
        label: string;
        items: ExportGroupItem[];
    }>();

    sortedPositions.forEach(pos => {
        const lot = pos.lot_id ? lotInfo[pos.lot_id] : null;

        let markNote = markedNotes[pos.id] || '';
        if (!markNote && pos.realIds && Array.isArray(pos.realIds)) {
            const foundNotes = pos.realIds.map((id: string) => markedNotes[id]).filter(Boolean);
            if (foundNotes.length > 0) markNote = foundNotes.join('; ');
        }

        const info = parseDetailedPositionInfo(pos.code, pos.zone_id, zoneMap);
        const groupKey = info.groupBinTierKey;
        const groupLabel = info.groupBinTierLabel;

        if (!groupsMap.has(groupKey)) {
            groupsMap.set(groupKey, {
                key: groupKey,
                label: groupLabel,
                items: []
            });
        }

        groupsMap.get(groupKey)!.items.push({
            pos,
            info,
            lot,
            markNote
        });
    });

    const groups = Array.from(groupsMap.values());

    // 5. Khởi tạo Workbook & Worksheet
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Chanh Thu Warehouse';
    workbook.created = new Date();

    const worksheet = workbook.addWorksheet('Phiếu kiểm tra vị trí', {
        pageSetup: {
            paperSize: 9, // A4
            orientation: 'portrait',
            fitToPage: true,
            fitToWidth: 1,
            fitToHeight: 0,
            margins: {
                left: 0.4,
                right: 0.4,
                top: 0.5,
                bottom: 0.5,
                header: 0.2,
                footer: 0.2
            }
        }
    });

    // Cấu hình 5 cột tinh gọn
    worksheet.columns = [
        { key: 'stt', width: 6 },        // A: STT
        { key: 'code', width: 22 },       // B: Mã vị trí
        { key: 'lot', width: 26 },        // C: Hiện trạng (LOT / Hàng)
        { key: 'note', width: 38 },       // D: Ghi chú / Lý do đánh dấu
        { key: 'result', width: 28 }      // E: Kết quả kiểm tra thực tế
    ];

    // Viền chuẩn
    const thinBorder: Partial<ExcelJS.Borders> = {
        top: { style: 'thin', color: { argb: 'CBD5E1' } },
        left: { style: 'thin', color: { argb: 'CBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'CBD5E1' } },
        right: { style: 'thin', color: { argb: 'CBD5E1' } }
    };

    // 6. Tiêu đề chung đầu trang
    worksheet.mergeCells('A1:E1');
    const titleCell = worksheet.getCell('A1');
    titleCell.value = 'PHIẾU KIỂM TRA VỊ TRÍ ĐÁNH DẤU';
    titleCell.font = { bold: true, size: 15, color: { argb: '1E3A8A' } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    worksheet.getRow(1).height = 28;

    worksheet.mergeCells('A2:E2');
    const infoCell = worksheet.getCell('A2');
    infoCell.value = `Kho: ${systemName}   |   Ngày lập: ${new Date().toLocaleDateString('vi-VN')}   |   Tổng số: ${sortedPositions.length} vị trí (${groups.length} nhóm)`;
    infoCell.font = { italic: true, size: 10, color: { argb: '64748B' } };
    infoCell.alignment = { horizontal: 'center', vertical: 'middle' };
    worksheet.getRow(2).height = 18;

    let currentRow = 4;

    // 7. Đổ từng nhóm với tiêu đề vị trí lớn (Hình 2)
    groups.forEach((group) => {
        // Kiểm tra lý do chung của nhóm
        const groupNotes = Array.from(new Set(group.items.map(it => it.markNote).filter(Boolean)));
        const commonNote = groupNotes.length === 1 ? groupNotes[0] : null;

        // Tiêu đề vị trí lớn (Merged A -> E) - Phong cách như Hình 2
        worksheet.mergeCells(`A${currentRow}:E${currentRow}`);
        const groupHeaderCell = worksheet.getCell(`A${currentRow}`);
        const bannerText = `📍 ${group.label.toUpperCase()} (${group.items.length} VỊ TRÍ)${commonNote ? `   •   LÝ DO: ${commonNote}` : ''}`;
        groupHeaderCell.value = bannerText;
        groupHeaderCell.font = { bold: true, size: 11, color: { argb: '92400E' } }; // Amber 800
        groupHeaderCell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FEF3C7' } // Amber 100
        };
        groupHeaderCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
        groupHeaderCell.border = {
            top: { style: 'thin', color: { argb: 'F59E0B' } },
            left: { style: 'medium', color: { argb: 'D97706' } },
            bottom: { style: 'thin', color: { argb: 'F59E0B' } },
            right: { style: 'thin', color: { argb: 'F59E0B' } }
        };
        worksheet.getRow(currentRow).height = 25;
        currentRow++;

        // Tiêu đề các cột trong nhóm
        const subHeaderRow = worksheet.getRow(currentRow);
        const subHeaders = ['STT', 'MÃ VỊ TRÍ', 'HIỆN TRẠNG (LOT)', 'LÝ DO ĐÁNH DẤU', 'KẾT QUẢ KIỂM TRA THỰC TẾ (KÝ)'];
        subHeaders.forEach((h, i) => {
            const cell = subHeaderRow.getCell(i + 1);
            cell.value = h;
            cell.font = { bold: true, size: 9, color: { argb: '334155' } };
            cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: 'F1F5F9' } // Slate 100
            };
            cell.alignment = {
                horizontal: i === 0 || i === 1 || i === 4 ? 'center' : 'left',
                vertical: 'middle'
            };
            cell.border = thinBorder;
        });
        subHeaderRow.height = 20;
        currentRow++;

        // Dữ liệu các vị trí trong nhóm
        group.items.forEach((item, itemIdx) => {
            const dataRow = worksheet.getRow(currentRow);

            // A: STT
            const cellA = dataRow.getCell(1);
            cellA.value = itemIdx + 1;
            cellA.alignment = { horizontal: 'center', vertical: 'middle' };
            cellA.border = thinBorder;
            cellA.font = { size: 10, color: { argb: '475569' } };

            // B: Mã vị trí (In đậm)
            const cellB = dataRow.getCell(2);
            cellB.value = item.pos.code;
            cellB.alignment = { horizontal: 'center', vertical: 'middle' };
            cellB.border = thinBorder;
            cellB.font = { bold: true, size: 10, color: { argb: '0F172A' } };

            // C: Hiện trạng (LOT)
            const cellC = dataRow.getCell(3);
            if (item.lot) {
                const prodName = item.lot.product_name || (item.lot.items && item.lot.items[0]?.product_name) || '';
                cellC.value = `${item.lot.code}${prodName ? ` - ${prodName}` : ''}`;
                cellC.font = { size: 10, color: { argb: '1E293B' } };
            } else {
                cellC.value = '(Trống)';
                cellC.font = { italic: true, size: 10, color: { argb: '94A3B8' } };
            }
            cellC.alignment = { horizontal: 'left', vertical: 'middle' };
            cellC.border = thinBorder;

            // D: Ghi chú / Lý do đánh dấu
            const cellD = dataRow.getCell(4);
            cellD.value = item.markNote || '—';
            cellD.font = { size: 10, color: item.markNote ? { argb: '78350F' } : { argb: '94A3B8' } };
            cellD.alignment = { horizontal: 'left', vertical: 'middle' };
            cellD.border = thinBorder;

            // E: Kết quả kiểm tra (để trống với viền để nhân viên viết tay)
            const cellE = dataRow.getCell(5);
            cellE.value = '';
            cellE.alignment = { horizontal: 'center', vertical: 'middle' };
            cellE.border = thinBorder;

            dataRow.height = 22;
            currentRow++;
        });

        // Dòng cách giữa các nhóm
        worksheet.getRow(currentRow).height = 10;
        currentRow++;
    });

    // 8. Khối chữ ký ở chân phiếu
    currentRow += 1;
    const signTitleRow = worksheet.getRow(currentRow);
    signTitleRow.getCell(2).value = 'NGƯỜI LẬP PHIẾU';
    signTitleRow.getCell(2).font = { bold: true, size: 10 };
    signTitleRow.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' };

    worksheet.mergeCells(`D${currentRow}:E${currentRow}`);
    const signCheckerCell = worksheet.getCell(`D${currentRow}`);
    signCheckerCell.value = 'NHÂN VIÊN KIỂM TRA THỰC TẾ';
    signCheckerCell.font = { bold: true, size: 10 };
    signCheckerCell.alignment = { horizontal: 'center', vertical: 'middle' };
    signTitleRow.height = 20;

    currentRow++;
    const signSubRow = worksheet.getRow(currentRow);
    signSubRow.getCell(2).value = '(Ký và ghi rõ họ tên)';
    signSubRow.getCell(2).font = { italic: true, size: 9, color: { argb: '64748B' } };
    signSubRow.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' };

    worksheet.mergeCells(`D${currentRow}:E${currentRow}`);
    const signSubCheckerCell = worksheet.getCell(`D${currentRow}`);
    signSubCheckerCell.value = '(Ký và ghi rõ họ tên)';
    signSubCheckerCell.font = { italic: true, size: 9, color: { argb: '64748B' } };
    signSubCheckerCell.alignment = { horizontal: 'center', vertical: 'middle' };
    signSubRow.height = 16;

    // Khoảng trống ký tên
    currentRow += 3;
    worksheet.getRow(currentRow).height = 20;

    // 9. Xuất file
    const buffer = await workbook.xlsx.writeBuffer();
    const cleanSystemName = (systemName || 'KHO').replace(/[^a-zA-Z0-9\u00C0-\u1EF9]/g, '_');
    const fileName = `Phieu_Kiem_Tra_Vi_Tri_${cleanSystemName}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    saveAs(new Blob([buffer]), fileName);
}



