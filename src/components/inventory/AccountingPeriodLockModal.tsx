'use client'

import React, { useEffect, useRef, useState } from 'react'
import {
    Lock,
    Unlock,
    ShieldAlert,
    History,
    Loader2,
    X,
    CheckCircle2,
    AlertTriangle,
    Calendar,
    FileSpreadsheet,
    Upload,
    Download,
    Table2,
} from 'lucide-react'
import ExcelJS from 'exceljs'
import { saveAs } from 'file-saver'
import { AccountingPeriod, formatDateVN } from '@/lib/accountingPeriodUtils'
import AccountingPeriodSnapshotsModal from './AccountingPeriodSnapshotsModal'

interface AccountingPeriodLockModalProps {
    isOpen: boolean
    onClose: () => void
    systemType: string
    onChanged?: () => void
}

interface ParsedExcelRow {
    rowIndex: number
    warehouseName: string
    sku: string
    productName: string
    unit: string
    categoryName: string
    tag: string
    quantity: number
    lotCode: string
}

interface ValidationResult {
    ok: boolean
    validCount: number
    totalQty: number
    previewItems: Array<{
        warehouseName: string
        sku: string
        productName: string
        categoryName: string | null
        tag?: string | null
        unit: string
        quantity: number
        lotCount: number
    }>
    errors: Array<{ rowIndex: number; sku: string; message: string }>
}

function getDefaultClosingDate(): string {
    const now = new Date()
    const lastDayPrevMonth = new Date(now.getFullYear(), now.getMonth(), 0)
    const y = lastDayPrevMonth.getFullYear()
    const m = String(lastDayPrevMonth.getMonth() + 1).padStart(2, '0')
    const d = String(lastDayPrevMonth.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
}

function formatDateTimeVN(iso?: string | null): string {
    if (!iso) return ''
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return d.toLocaleString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    })
}

function normHeader(val: any): string {
    return String(val || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
}

function parseExcelNumber(val: any): number {
    if (typeof val === 'number') return val
    if (val && typeof val === 'object' && 'result' in val) {
        return parseExcelNumber((val as any).result)
    }
    const raw = String(val ?? '').trim()
    if (!raw) return 0
    // Hỗ trợ định dạng VN (1.234,56) và chuẩn quốc tế (1,234.56 hoặc 1234.56)
    const hasComma = raw.includes(',')
    const hasDot = raw.includes('.')
    let normalized = raw.replace(/\s+/g, '')
    if (hasComma && hasDot) {
        if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
            normalized = normalized.replace(/\./g, '').replace(',', '.')
        } else {
            normalized = normalized.replace(/,/g, '')
        }
    } else if (hasComma) {
        const parts = normalized.split(',')
        if (parts.length === 2 && parts[1].length <= 4) {
            normalized = normalized.replace(',', '.')
        } else {
            normalized = normalized.replace(/,/g, '')
        }
    }
    const num = Number(normalized)
    return Number.isFinite(num) ? num : NaN
}

function getCellText(cellValue: any): string {
    if (cellValue === null || cellValue === undefined) return ''
    if (typeof cellValue === 'object') {
        if ('result' in cellValue && cellValue.result !== undefined) return String(cellValue.result).trim()
        if ('text' in cellValue && cellValue.text !== undefined) return String(cellValue.text).trim()
        if ('richText' in cellValue && Array.isArray(cellValue.richText)) {
            return cellValue.richText.map((r: any) => r.text || '').join('').trim()
        }
    }
    return String(cellValue).trim()
}

export default function AccountingPeriodLockModal({
    isOpen,
    onClose,
    systemType,
    onChanged,
}: AccountingPeriodLockModalProps) {
    const [loading, setLoading] = useState(false)
    const [periods, setPeriods] = useState<AccountingPeriod[]>([])
    const [activePeriod, setActivePeriod] = useState<AccountingPeriod | null>(null)
    const [canManage, setCanManage] = useState(false)
    const [migrationMissing, setMigrationMissing] = useState(false)

    // Form khóa sổ mới
    const [lockMode, setLockMode] = useState<'auto' | 'manual_excel'>('auto')
    const [closingDate, setClosingDate] = useState<string>(getDefaultClosingDate())
    const [periodName, setPeriodName] = useState<string>('')
    const [note, setNote] = useState<string>('')
    const [submitting, setSubmitting] = useState(false)
    const [errorMsg, setErrorMsg] = useState<string | null>(null)
    const [successMsg, setSuccessMsg] = useState<string | null>(null)
    const [pendingWarning, setPendingWarning] = useState<{
        pendingInbound: number
        pendingOutbound: number
        message: string
    } | null>(null)

    // State nạp Excel
    const fileInputRef = useRef<HTMLInputElement | null>(null)
    const [exportingExcel, setExportingExcel] = useState(false)
    const [validatingExcel, setValidatingExcel] = useState(false)
    const [excelFileName, setExcelFileName] = useState<string>('')
    const [parsedRows, setParsedRows] = useState<ParsedExcelRow[]>([])
    const [validationResult, setValidationResult] = useState<ValidationResult | null>(null)

    // Form mở khóa
    const [unlockTarget, setUnlockTarget] = useState<AccountingPeriod | null>(null)
    const [unlockReason, setUnlockReason] = useState<string>('')
    const [unlocking, setUnlocking] = useState(false)

    // Form khóa lại kỳ đã mở khóa
    const [relockTarget, setRelockTarget] = useState<AccountingPeriod | null>(null)
    const [relocking, setRelocking] = useState(false)
    const [relockPendingWarning, setRelockPendingWarning] = useState<{
        pendingInbound: number
        pendingOutbound: number
        message: string
    } | null>(null)

    // Modal xem/sửa dữ liệu snapshot của 1 kỳ trong lịch sử
    const [inspectPeriodId, setInspectPeriodId] = useState<string | null>(null)

    const fetchPeriods = async () => {
        setLoading(true)
        setErrorMsg(null)
        try {
            const res = await fetch(`/api/inventory/periods?systemType=${encodeURIComponent(systemType)}`)
            const data = await res.json()
            if (data.ok) {
                setPeriods(data.periods || [])
                setActivePeriod(data.activePeriod || null)
                setCanManage(Boolean(data.canManage))
                setMigrationMissing(Boolean(data.migrationMissing))
            } else {
                setErrorMsg(data.error || 'Không thể tải danh sách kỳ khóa sổ')
            }
        } catch (err: any) {
            setErrorMsg(err?.message || 'Lỗi kết nối máy chủ')
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        if (isOpen) {
            fetchPeriods()
            setPendingWarning(null)
            setUnlockTarget(null)
            setUnlockReason('')
            setRelockTarget(null)
            setRelockPendingWarning(null)
            setSuccessMsg(null)
        }
    }, [isOpen, systemType])

    if (!isOpen) return null

    // Xuất file Excel mẫu (có sẵn tồn tại ngày khóa hoặc mẫu trống)
    const handleExportExcelTemplate = async (includeCurrentStock: boolean) => {
        setExportingExcel(true)
        setErrorMsg(null)
        try {
            const wb = new ExcelJS.Workbook()
            const ws = wb.addWorksheet('TonDauKyChuan')

            ws.columns = [
                { header: 'Kho', key: 'warehouse', width: 20 },
                { header: 'Mã SP', key: 'sku', width: 22 },
                { header: 'Tên sản phẩm (tham khảo)', key: 'productName', width: 42 },
                { header: 'Danh mục', key: 'category', width: 22 },
                { header: 'Mã phụ (Tag)', key: 'tag', width: 20 },
                { header: 'ĐVT', key: 'unit', width: 16 },
                { header: 'Số lượng tồn chuẩn', key: 'quantity', width: 20 },
                { header: 'Tồn LOT (tham khảo)', key: 'lotBalance', width: 20 },
                { header: 'Số Lô (tùy chọn)', key: 'lotCode', width: 20 },
            ]

            // Style header
            const headerRow = ws.getRow(1)
            headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } }
            headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEA580C' } }
            headerRow.alignment = { vertical: 'middle', horizontal: 'center' }
            headerRow.height = 24

            if (includeCurrentStock) {
                const params = new URLSearchParams()
                params.set('systemType', systemType)
                params.set('warehouse', 'Tất cả')
                if (closingDate) params.set('dateTo', closingDate)

                const res = await fetch(`/api/inventory?${params.toString()}`)
                const data = await res.json()
                const items = Array.isArray(data.items) ? data.items : []

                items.forEach((it: any) => {
                    const bal = Number(it.balance || 0)
                    const lotBal = Number(it.lotBalance || 0)
                    if (Math.abs(bal) < 0.0001 && Math.abs(lotBal) < 0.0001) return
                    ws.addRow({
                        warehouse: it.warehouse || '',
                        sku: it.productCode || '',
                        productName: it.productName || '',
                        category: it.categoryName || '',
                        tag: it.tag || '',
                        unit: it.unit || '',
                        quantity: bal,
                        lotBalance: lotBal,
                        lotCode: '',
                    })
                })
            } else {
                ws.addRow({
                    warehouse: "CN Cư M'gar",
                    sku: 'HH1010101.02.004',
                    productName: 'Ví dụ (có thể xóa dòng này)',
                    category: 'HÀNG HÓA KÝ GỬI',
                    tag: 'TRUNG HÙNG',
                    unit: 'Kg',
                    quantity: 46080.6,
                    lotBalance: '',
                    lotCode: '',
                })
            }

            // Định dạng số theo từng ô: số nguyên dùng '#,##0' (tránh dấu chấm thừa như "194."), số thập phân dùng '#,##0.####'
            ws.eachRow((row, rowNumber) => {
                if (rowNumber === 1) return
                ;(['quantity', 'lotBalance'] as const).forEach((colKey) => {
                    const cell = row.getCell(colKey)
                    if (typeof cell.value === 'number') {
                        cell.numFmt = Number.isInteger(cell.value) ? '#,##0' : '#,##0.####'
                    }
                })
            })

            const buffer = await wb.xlsx.writeBuffer()
            const blob = new Blob([buffer], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            })
            const suffix = includeCurrentStock && closingDate ? `_${closingDate}` : '_mau'
            saveAs(blob, `Ton_Dau_Ky_Chuan${suffix}.xlsx`)
        } catch (err: any) {
            setErrorMsg(err?.message || 'Lỗi tạo file Excel mẫu')
        } finally {
            setExportingExcel(false)
        }
    }

    // Đọc & kiểm tra file Excel người dùng tải lên
    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (!file) return
        setValidatingExcel(true)
        setErrorMsg(null)
        setSuccessMsg(null)
        setValidationResult(null)
        setParsedRows([])
        setExcelFileName(file.name)

        try {
            const arrayBuffer = await file.arrayBuffer()
            const wb = new ExcelJS.Workbook()
            await wb.xlsx.load(arrayBuffer)
            const ws = wb.worksheets[0]
            if (!ws) {
                setErrorMsg('File Excel không có sheet dữ liệu nào.')
                return
            }

            // 1. Quét toàn bộ sheet để tìm:
            //    - Dòng "Kho: ..." (nếu là file Báo cáo tổng hợp tồn kho)
            //    - Dòng tiêu đề bảng (có thể ở dòng 1 hoặc dòng 8-10)
            let detectedWarehouse = ''
            let headerRowIndex = -1
            let colWarehouse = -1
            let colSku = -1
            let colProductName = -1
            let colCategory = -1
            let colTag = -1
            let colUnit = -1
            let colQty = -1
            let colLot = -1

            const maxScanRow = Math.min(ws.rowCount || 20, 25)
            for (let r = 1; r <= maxScanRow; r++) {
                const row = ws.getRow(r)
                let tmpWh = -1
                let tmpSku = -1
                let tmpProdName = -1
                let tmpCat = -1
                let tmpTag = -1
                let tmpUnit = -1
                let tmpQty = -1
                let tmpLot = -1

                row.eachCell((cell, colNumber) => {
                    const text = getCellText(cell.value)
                    if (!text) return

                    // Nhận diện dòng "Kho: CN Cư M'gar" ở phần header báo cáo
                    if (!detectedWarehouse && /^kho\s*:/i.test(text)) {
                        const whVal = text.replace(/^kho\s*:/i, '').trim()
                        if (whVal) detectedWarehouse = whVal
                    }

                    const h = normHeader(text)
                    if (!h) return
                    if (tmpWh === -1 && (h === 'kho' || h.includes('chinhanh') || h.includes('warehouse'))) {
                        tmpWh = colNumber
                    } else if (tmpSku === -1 && (h.includes('masp') || h.includes('sku') || h === 'ma' || h.includes('mahang'))) {
                        tmpSku = colNumber
                    } else if (tmpProdName === -1 && (h.includes('tensanpham') || h.includes('tensp') || h.includes('tenhang') || h === 'productname')) {
                        tmpProdName = colNumber
                    } else if (tmpCat === -1 && (h.includes('danhmuc') || h.includes('category'))) {
                        tmpCat = colNumber
                    } else if (tmpTag === -1 && (h.includes('maphu') || h === 'tag' || h.includes('tag') || h === 'subcode')) {
                        tmpTag = colNumber
                    } else if (tmpUnit === -1 && (h === 'dvt' || h.includes('donvi') || h === 'unit')) {
                        tmpUnit = colNumber
                    } else if (tmpQty === -1 && (h.includes('soluongtonchuan') || h.includes('tonchuan') || h.includes('tondau') || h.includes('toncuoi') || h === 'soluong' || h === 'sl' || h === 'quantity')) {
                        tmpQty = colNumber
                    } else if (tmpLot === -1 && (h.includes('solo') || h.includes('malo') || h === 'lot' || h === 'lotcode')) {
                        tmpLot = colNumber
                    }
                })

                if (tmpSku !== -1 && tmpQty !== -1) {
                    headerRowIndex = r
                    colWarehouse = tmpWh
                    colSku = tmpSku
                    colProductName = tmpProdName
                    colCategory = tmpCat
                    colTag = tmpTag
                    colUnit = tmpUnit
                    colQty = tmpQty
                    colLot = tmpLot
                    break
                }
            }

            if (headerRowIndex === -1 || colSku === -1 || colQty === -1) {
                setErrorMsg('Không tìm thấy dòng tiêu đề có cột "Mã SP" và "Số lượng" trong file Excel. Vui lòng kiểm tra lại file.')
                return
            }

            const rows: ParsedExcelRow[] = []
            let currentGroupCategory = ''

            ws.eachRow((row, rowNumber) => {
                if (rowNumber <= headerRowIndex) return

                // Kiểm tra xem dòng này có phải dòng tiêu đề nhóm "DANH MỤC: ..." hoặc dòng tổng không
                const firstCellText = getCellText(row.getCell(1).value)
                const skuCellText = getCellText(row.getCell(colSku).value)

                if (/^danh\s*mục\s*:/i.test(firstCellText) || /^danh\s*muc\s*:/i.test(normHeader(firstCellText) ? firstCellText : '')) {
                    currentGroupCategory = firstCellText.replace(/^danh\s*m[uụ]c\s*:/i, '').trim()
                    return
                }
                if (/^danh\s*mục\s*:/i.test(skuCellText)) {
                    currentGroupCategory = skuCellText.replace(/^danh\s*m[uụ]c\s*:/i, '').trim()
                    return
                }
                // Nếu dòng cập nhật "Kho: ..." nằm giữa file
                if (/^kho\s*:/i.test(firstCellText) && !skuCellText) {
                    const whVal = firstCellText.replace(/^kho\s*:/i, '').trim()
                    if (whVal) detectedWarehouse = whVal
                    return
                }

                // Bỏ qua các dòng Tổng cộng / ghi chú cuối bảng
                const normFirst = normHeader(firstCellText)
                const normSku = normHeader(skuCellText)
                if (
                    normFirst.startsWith('tongcong') ||
                    normFirst === 'tong' ||
                    normSku.startsWith('tongcong') ||
                    normSku === 'tong' ||
                    normFirst.startsWith('nguoilap') ||
                    normFirst.startsWith('thukho')
                ) {
                    return
                }

                const rawQtyVal = row.getCell(colQty).value
                const qtyText = getCellText(rawQtyVal)
                if (!skuCellText && !qtyText) return // Dòng trống hoàn toàn
                if (!skuCellText) return // Dòng phụ không có mã SP

                const qty = parseExcelNumber(rawQtyVal)
                const rowWh = colWarehouse !== -1 ? getCellText(row.getCell(colWarehouse).value) : ''
                const rowCat = colCategory !== -1 ? getCellText(row.getCell(colCategory).value) : ''

                rows.push({
                    rowIndex: rowNumber,
                    warehouseName: rowWh || detectedWarehouse,
                    sku: skuCellText,
                    productName: colProductName !== -1 ? getCellText(row.getCell(colProductName).value) : '',
                    categoryName: rowCat || currentGroupCategory,
                    tag: colTag !== -1 ? getCellText(row.getCell(colTag).value).toUpperCase() : '',
                    unit: colUnit !== -1 ? getCellText(row.getCell(colUnit).value) : '',
                    quantity: qty,
                    lotCode: colLot !== -1 ? getCellText(row.getCell(colLot).value) : '',
                })
            })

            if (rows.length === 0) {
                setErrorMsg('File Excel không có dòng dữ liệu nào.')
                return
            }

            setParsedRows(rows)

            // Gửi lên server đối chiếu SKU / Danh mục / ĐVT (không ghi DB)
            const res = await fetch('/api/inventory/periods', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    systemType,
                    closingDate,
                    mode: 'manual_excel',
                    validateOnly: true,
                    manualRows: rows,
                }),
            })
            const data = await res.json()
            if (res.status >= 400 && !data.errors) {
                setErrorMsg(data.error || 'Lỗi kiểm tra file Excel')
                return
            }
            setValidationResult({
                ok: Boolean(data.ok),
                validCount: data.validCount || 0,
                totalQty: data.totalQty || 0,
                previewItems: data.previewItems || [],
                errors: data.errors || [],
            })
        } catch (err: any) {
            setErrorMsg(err?.message || 'Không thể đọc file Excel. Vui lòng kiểm tra định dạng .xlsx')
        } finally {
            setValidatingExcel(false)
            if (fileInputRef.current) fileInputRef.current.value = ''
        }
    }

    const handleLockPeriod = async (forceConfirm = false) => {
        if (!closingDate) {
            setErrorMsg('Vui lòng chọn ngày khóa sổ.')
            return
        }
        if (lockMode === 'manual_excel') {
            if (!validationResult || !validationResult.ok || parsedRows.length === 0) {
                setErrorMsg('Vui lòng nạp file Excel hợp lệ (không có dòng lỗi) trước khi khóa sổ.')
                return
            }
        }
        setSubmitting(true)
        setErrorMsg(null)
        setSuccessMsg(null)
        try {
            const res = await fetch('/api/inventory/periods', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    systemType,
                    closingDate,
                    mode: lockMode,
                    manualRows: lockMode === 'manual_excel' ? parsedRows : undefined,
                    name: periodName.trim() || `Chốt sổ đến ${formatDateVN(closingDate)}`,
                    note: note.trim() || null,
                    forceConfirm,
                }),
            })
            const data = await res.json()
            if (res.status === 409 && data.requireConfirm) {
                setPendingWarning({
                    pendingInbound: data.pendingInbound || 0,
                    pendingOutbound: data.pendingOutbound || 0,
                    message: data.error,
                })
                return
            }
            if (!data.ok) {
                setErrorMsg(data.error || 'Không thể khóa sổ')
                return
            }
            setPendingWarning(null)
            setPeriodName('')
            setNote('')
            setParsedRows([])
            setValidationResult(null)
            setExcelFileName('')
            setSuccessMsg(
                lockMode === 'manual_excel'
                    ? `Đã khóa sổ đến hết ngày ${formatDateVN(closingDate)} và nạp ${data.snapshotCount || 0} dòng tồn đầu kỳ chuẩn từ Excel.`
                    : `Đã khóa sổ thành công đến hết ngày ${formatDateVN(closingDate)} và chụp ${data.snapshotCount || 0} dòng tồn đầu kỳ mới.`
            )
            await fetchPeriods()
            onChanged?.()
        } catch (err: any) {
            setErrorMsg(err?.message || 'Lỗi hệ thống khi khóa sổ')
        } finally {
            setSubmitting(false)
        }
    }

    const handleUnlockPeriod = async () => {
        if (!unlockTarget) return
        if (unlockReason.trim().length < 5) {
            setErrorMsg('Vui lòng nhập lý do mở khóa sổ (ít nhất 5 ký tự).')
            return
        }
        setUnlocking(true)
        setErrorMsg(null)
        setSuccessMsg(null)
        try {
            const res = await fetch('/api/inventory/periods', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    periodId: unlockTarget.id,
                    unlockReason: unlockReason.trim(),
                }),
            })
            const data = await res.json()
            if (!data.ok) {
                setErrorMsg(data.error || 'Không thể mở khóa sổ')
                return
            }
            setSuccessMsg(`Đã mở khóa kỳ "${unlockTarget.name}" (${formatDateVN(unlockTarget.closing_date)}).`)
            setUnlockTarget(null)
            setUnlockReason('')
            await fetchPeriods()
            onChanged?.()
        } catch (err: any) {
            setErrorMsg(err?.message || 'Lỗi hệ thống khi mở khóa sổ')
        } finally {
            setUnlocking(false)
        }
    }

    const handleRelockPeriod = async (forceConfirm = false) => {
        if (!relockTarget) return
        setRelocking(true)
        setErrorMsg(null)
        setSuccessMsg(null)
        try {
            const res = await fetch('/api/inventory/periods', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'relock',
                    periodId: relockTarget.id,
                    forceConfirm,
                }),
            })
            const data = await res.json()
            if (res.status === 409 && data.requireConfirm) {
                setRelockPendingWarning({
                    pendingInbound: data.pendingInbound || 0,
                    pendingOutbound: data.pendingOutbound || 0,
                    message: data.error,
                })
                return
            }
            if (!data.ok) {
                setErrorMsg(data.error || 'Không thể khóa lại kỳ sổ này')
                return
            }
            setSuccessMsg(`Đã chốt khóa lại kỳ "${relockTarget.name}" (≤ ${formatDateVN(relockTarget.closing_date)}) với ${relockTarget.snapshot_count} dòng tồn đầu kỳ.`)
            setRelockTarget(null)
            setRelockPendingWarning(null)
            await fetchPeriods()
            onChanged?.()
        } catch (err: any) {
            setErrorMsg(err?.message || 'Lỗi hệ thống khi khóa lại sổ')
        } finally {
            setRelocking(false)
        }
    }

    const canSubmitLock =
        Boolean(closingDate) &&
        !submitting &&
        (lockMode === 'auto' || (Boolean(validationResult?.ok) && parsedRows.length > 0))

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
            <div className="bg-white dark:bg-stone-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-stone-800 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-800/40">
                    <div className="flex items-center gap-3">
                        <div className="p-2 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">
                            <Lock className="w-5 h-5" />
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                                Khóa sổ &amp; Chốt tồn đầu kỳ kế toán
                            </h3>
                            <p className="text-xs text-stone-500 dark:text-stone-400">
                                Chặn tuyệt đối thêm/sửa/xóa phiếu thuộc kỳ đã khóa (áp dụng cho cả Admin) và chốt tồn đầu kỳ mới
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Body */}
                <div className="p-6 overflow-y-auto space-y-5 flex-1">
                    {migrationMissing && (
                        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5">
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>
                                Bảng <code>accounting_periods</code> chưa được khởi tạo trên CSDL. Vui lòng áp dụng migration SQL mới nhất trước khi sử dụng.
                            </span>
                        </div>
                    )}

                    {errorMsg && (
                        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5">
                            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{errorMsg}</span>
                        </div>
                    )}

                    {successMsg && (
                        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2.5">
                            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{successMsg}</span>
                        </div>
                    )}

                    {/* Trạng thái khóa hiện tại */}
                    <div className={`p-4 rounded-xl border ${
                        activePeriod
                            ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800'
                            : 'bg-stone-50 dark:bg-stone-800/40 border-stone-200 dark:border-stone-700'
                    }`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                                {activePeriod ? (
                                    <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                                ) : (
                                    <Unlock className="w-4 h-4 text-stone-400" />
                                )}
                                <span className="text-sm font-bold text-stone-800 dark:text-stone-100">
                                    {activePeriod
                                        ? `Đang khóa sổ đến hết ngày ${formatDateVN(activePeriod.closing_date)}`
                                        : 'Phân hệ này hiện chưa khóa sổ kỳ nào'}
                                </span>
                            </div>
                            {activePeriod && (
                                <span className="text-xs px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 font-semibold">
                                    {activePeriod.snapshot_count} dòng tồn đầu kỳ
                                </span>
                            )}
                        </div>
                        {activePeriod && (
                            <p className="text-xs text-stone-600 dark:text-stone-400 mt-1.5">
                                Kỳ: <strong>{activePeriod.name}</strong> • Khóa bởi <strong>{activePeriod.locked_by_name || 'Admin'}</strong> lúc {formatDateTimeVN(activePeriod.locked_at)}.
                                Mọi phiếu có ngày ≤ <strong>{formatDateVN(activePeriod.closing_date)}</strong> đang bị khóa cứng ở cả giao diện và CSDL.
                            </p>
                        )}
                    </div>

                    {/* Form Khóa sổ mới (chỉ Admin) */}
                    {canManage && !migrationMissing && (
                        <div className="p-4 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900/60 space-y-4">
                            <h4 className="text-sm font-bold text-stone-800 dark:text-stone-100 flex items-center gap-2">
                                <Calendar className="w-4 h-4 text-orange-500" />
                                Khóa sổ &amp; Chốt tồn đầu kỳ mới
                            </h4>

                            {/* Chọn chế độ chốt tồn */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setLockMode('auto')
                                        setErrorMsg(null)
                                    }}
                                    className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                                        lockMode === 'auto'
                                            ? 'border-orange-500 bg-orange-50/70 dark:bg-orange-950/30 ring-1 ring-orange-500'
                                            : 'border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800/50'
                                    }`}
                                >
                                    <div className="text-xs font-bold text-stone-900 dark:text-stone-100 flex items-center gap-1.5">
                                        <Lock className="w-3.5 h-3.5 text-orange-600" />
                                        Tự động chụp từ sổ sách
                                    </div>
                                    <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                                        Chụp nguyên tồn cuối sổ sách tại ngày khóa làm tồn đầu kỳ mới (khi sổ đã khớp).
                                    </p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        setLockMode('manual_excel')
                                        setErrorMsg(null)
                                    }}
                                    className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                                        lockMode === 'manual_excel'
                                            ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 ring-1 ring-emerald-500'
                                            : 'border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800/50'
                                    }`}
                                >
                                    <div className="text-xs font-bold text-stone-900 dark:text-stone-100 flex items-center gap-1.5">
                                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                                        Nạp số tồn chuẩn từ Excel
                                    </div>
                                    <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                                        Xuất file Excel để chỉnh lại số tồn chuẩn ngày chốt, rồi upload lại làm tồn đầu kỳ mới.
                                    </p>
                                </button>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                                        Khóa sổ đến hết ngày <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="date"
                                        value={closingDate}
                                        onChange={(e) => {
                                            setClosingDate(e.target.value)
                                            setPendingWarning(null)
                                        }}
                                        className="w-full px-3 py-2 text-sm border border-stone-300 dark:border-stone-700 rounded-lg bg-stone-50 dark:bg-stone-800 focus:outline-none focus:ring-2 focus:ring-orange-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                                        Tên kỳ khóa sổ
                                    </label>
                                    <input
                                        type="text"
                                        value={periodName}
                                        onChange={(e) => setPeriodName(e.target.value)}
                                        placeholder={closingDate ? `Chốt sổ đến ${formatDateVN(closingDate)}` : 'VD: Chốt sổ tháng 11/2026'}
                                        className="w-full px-3 py-2 text-sm border border-stone-300 dark:border-stone-700 rounded-lg bg-stone-50 dark:bg-stone-800 focus:outline-none focus:ring-2 focus:ring-orange-500"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                                    Ghi chú (tùy chọn)
                                </label>
                                <input
                                    type="text"
                                    value={note}
                                    onChange={(e) => setNote(e.target.value)}
                                    placeholder="VD: Chốt số tồn chuẩn cuối tháng 11/2026 khớp kiểm kê thực tế"
                                    className="w-full px-3 py-2 text-sm border border-stone-300 dark:border-stone-700 rounded-lg bg-stone-50 dark:bg-stone-800 focus:outline-none focus:ring-2 focus:ring-orange-500"
                                />
                            </div>

                            {/* Khu vực Xuất / Nạp Excel khi chọn chế độ manual_excel */}
                            {lockMode === 'manual_excel' && (
                                <div className="p-3.5 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                                            Bước 1: Tải file Excel về chỉnh sửa số tồn chuẩn → Bước 2: Upload file lên để kiểm tra &amp; khóa sổ
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                        <button
                                            type="button"
                                            disabled={exportingExcel}
                                            onClick={() => handleExportExcelTemplate(true)}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-stone-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700 transition-colors cursor-pointer disabled:opacity-50"
                                        >
                                            {exportingExcel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                                            <span>Tải Excel từ tồn ngày {closingDate ? formatDateVN(closingDate) : 'chốt'}</span>
                                        </button>

                                        <button
                                            type="button"
                                            disabled={exportingExcel}
                                            onClick={() => handleExportExcelTemplate(false)}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border border-stone-300 dark:border-stone-700 transition-colors cursor-pointer disabled:opacity-50"
                                        >
                                            <FileSpreadsheet className="w-3.5 h-3.5" />
                                            <span>Tải mẫu trống</span>
                                        </button>

                                        <input
                                            ref={fileInputRef}
                                            type="file"
                                            accept=".xlsx,.xls"
                                            onChange={handleFileUpload}
                                            className="hidden"
                                        />
                                        <button
                                            type="button"
                                            disabled={validatingExcel}
                                            onClick={() => fileInputRef.current?.click()}
                                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
                                        >
                                            {validatingExcel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                                            <span>{excelFileName ? 'Chọn lại file Excel' : 'Upload file Excel (.xlsx)'}</span>
                                        </button>
                                    </div>

                                    {excelFileName && (
                                        <div className="text-xs text-stone-600 dark:text-stone-400">
                                            File đã chọn: <strong className="text-stone-900 dark:text-stone-100">{excelFileName}</strong> ({parsedRows.length} dòng đọc được)
                                        </div>
                                    )}

                                    {validationResult && (
                                        <div className="space-y-2.5">
                                            {validationResult.errors.length > 0 ? (
                                                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 space-y-1">
                                                    <div className="font-bold">
                                                        Phát hiện {validationResult.errors.length} dòng lỗi cần sửa trước khi nạp:
                                                    </div>
                                                    <ul className="list-disc pl-4 max-h-32 overflow-y-auto space-y-0.5">
                                                        {validationResult.errors.slice(0, 30).map((err, i) => (
                                                            <li key={i}>
                                                                Dòng {err.rowIndex}{err.sku ? ` (${err.sku})` : ''}: {err.message}
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </div>
                                            ) : (
                                                <div className="p-2.5 rounded-lg bg-emerald-100/70 dark:bg-emerald-900/40 text-xs text-emerald-800 dark:text-emerald-200 font-semibold flex items-center gap-2">
                                                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                                                    <span>
                                                        Hợp lệ 100%: {validationResult.validCount} dòng tồn đầu kỳ chuẩn (Tổng SL: {validationResult.totalQty.toLocaleString('vi-VN')}).
                                                    </span>
                                                </div>
                                            )}

                                            {validationResult.previewItems.length > 0 && (
                                                <div className="max-h-48 overflow-y-auto border border-stone-200 dark:border-stone-700 rounded-lg bg-white dark:bg-stone-900">
                                                    <table className="w-full text-[11px] text-left">
                                                        <thead className="bg-stone-50 dark:bg-stone-800 text-stone-500 sticky top-0">
                                                            <tr>
                                                                <th className="px-2.5 py-1.5">Kho</th>
                                                                <th className="px-2.5 py-1.5">Mã SP</th>
                                                                <th className="px-2.5 py-1.5">Tên sản phẩm</th>
                                                                <th className="px-2.5 py-1.5">Danh mục</th>
                                                                <th className="px-2.5 py-1.5">Mã phụ</th>
                                                                <th className="px-2.5 py-1.5 text-right">SL Chuẩn</th>
                                                                <th className="px-2.5 py-1.5 text-center">ĐVT</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                                                            {validationResult.previewItems.map((it, idx) => (
                                                                <tr key={idx}>
                                                                    <td className="px-2.5 py-1 text-stone-600 dark:text-stone-400">{it.warehouseName}</td>
                                                                    <td className="px-2.5 py-1 font-mono text-stone-700 dark:text-stone-300">{it.sku}</td>
                                                                    <td className="px-2.5 py-1 text-stone-900 dark:text-stone-100 truncate max-w-[200px]">{it.productName}</td>
                                                                    <td className="px-2.5 py-1 text-stone-500">{it.categoryName || '—'}</td>
                                                                    <td className="px-2.5 py-1">
                                                                        {it.tag ? (
                                                                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-mono text-[10px] font-semibold">
                                                                                {it.tag}
                                                                            </span>
                                                                        ) : (
                                                                            <span className="text-stone-400">—</span>
                                                                        )}
                                                                    </td>
                                                                    <td className="px-2.5 py-1 text-right font-bold tabular-nums">{it.quantity.toLocaleString('vi-VN')}</td>
                                                                    <td className="px-2.5 py-1 text-center text-stone-500">{it.unit}</td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {pendingWarning && (
                                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 space-y-2.5">
                                    <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200">
                                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                                        <div>
                                            <div className="font-bold">Cảnh báo còn phiếu chưa duyệt (Pending)</div>
                                            <p className="mt-0.5">{pendingWarning.message}</p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 justify-end">
                                        <button
                                            type="button"
                                            onClick={() => setPendingWarning(null)}
                                            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                                        >
                                            Hủy để đi duyệt trước
                                        </button>
                                        <button
                                            type="button"
                                            disabled={submitting}
                                            onClick={() => handleLockPeriod(true)}
                                            className="px-3 py-1.5 text-xs font-bold rounded-lg bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50 cursor-pointer"
                                        >
                                            Vẫn khóa sổ (bỏ qua phiếu Pending)
                                        </button>
                                    </div>
                                </div>
                            )}

                            <div className="flex justify-end pt-1">
                                <button
                                    type="button"
                                    disabled={!canSubmitLock}
                                    onClick={() => handleLockPeriod(false)}
                                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold text-white shadow-xs disabled:opacity-50 transition-colors cursor-pointer ${
                                        lockMode === 'manual_excel'
                                            ? 'bg-emerald-600 hover:bg-emerald-700'
                                            : 'bg-orange-600 hover:bg-orange-700'
                                    }`}
                                >
                                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                                    <span>
                                        {lockMode === 'manual_excel'
                                            ? 'Khóa sổ & Nạp tồn đầu kỳ từ Excel'
                                            : 'Khóa sổ & Chụp tồn đầu kỳ'}
                                    </span>
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Xác nhận mở khóa sổ */}
                    {unlockTarget && (
                        <div className="p-4 rounded-xl border-2 border-red-300 dark:border-red-800 bg-red-50/60 dark:bg-red-950/20 space-y-3">
                            <div className="flex items-center gap-2 text-sm font-bold text-red-700 dark:text-red-300">
                                <Unlock className="w-4 h-4" />
                                <span>Mở khóa sổ kỳ: {unlockTarget.name} ({formatDateVN(unlockTarget.closing_date)})</span>
                            </div>
                            <p className="text-xs text-stone-600 dark:text-stone-400">
                                Khi mở khóa, các phiếu thuộc kỳ này sẽ được phép chỉnh sửa trở lại và tồn kho sẽ tự động tính lại theo dữ liệu thực tế cho đến khi bạn khóa sổ lại.
                            </p>
                            <div>
                                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                                    Lý do mở khóa sổ <span className="text-red-500">*</span>
                                </label>
                                <input
                                    type="text"
                                    value={unlockReason}
                                    onChange={(e) => setUnlockReason(e.target.value)}
                                    placeholder="Nhập lý do chi tiết (ít nhất 5 ký tự) để lưu lịch sử kiểm toán..."
                                    className="w-full px-3 py-2 text-sm border border-red-300 dark:border-red-700 rounded-lg bg-white dark:bg-stone-900 focus:outline-none focus:ring-2 focus:ring-red-500"
                                />
                            </div>
                            <div className="flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setUnlockTarget(null)
                                        setUnlockReason('')
                                    }}
                                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                                >
                                    Hủy
                                </button>
                                <button
                                    type="button"
                                    disabled={unlocking || unlockReason.trim().length < 5}
                                    onClick={handleUnlockPeriod}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-red-600 hover:bg-red-700 text-white disabled:opacity-50 cursor-pointer"
                                >
                                    {unlocking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Unlock className="w-3.5 h-3.5" />}
                                    <span>Xác nhận mở khóa sổ</span>
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Xác nhận khóa lại kỳ đã mở khóa */}
                    {relockTarget && (
                        <div className="p-4 rounded-xl border-2 border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/20 space-y-3">
                            <div className="flex items-center gap-2 text-sm font-bold text-amber-800 dark:text-amber-300">
                                <Lock className="w-4 h-4" />
                                <span>Chốt khóa lại kỳ: {relockTarget.name} (≤ {formatDateVN(relockTarget.closing_date)})</span>
                            </div>
                            <p className="text-xs text-stone-600 dark:text-stone-400">
                                Hệ thống sẽ kích hoạt khóa lại chính kỳ này và giữ nguyên <strong>{relockTarget.snapshot_count} dòng tồn đầu kỳ</strong> đã lưu (không tạo kỳ trùng mới). Mọi phiếu có ngày ≤ <strong>{formatDateVN(relockTarget.closing_date)}</strong> sẽ bị khóa cứng trở lại.
                            </p>
                            {relockPendingWarning && (
                                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                    <div>
                                        <div className="font-bold">Cảnh báo còn phiếu chưa duyệt (Pending)</div>
                                        <p className="mt-0.5">{relockPendingWarning.message}</p>
                                    </div>
                                </div>
                            )}
                            <div className="flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setRelockTarget(null)
                                        setRelockPendingWarning(null)
                                    }}
                                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                                >
                                    Hủy
                                </button>
                                {relockPendingWarning ? (
                                    <button
                                        type="button"
                                        disabled={relocking}
                                        onClick={() => handleRelockPeriod(true)}
                                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50 cursor-pointer"
                                    >
                                        {relocking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                                        <span>Vẫn khóa lại (bỏ qua phiếu Pending)</span>
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        disabled={relocking}
                                        onClick={() => handleRelockPeriod(false)}
                                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-orange-600 hover:bg-orange-700 text-white disabled:opacity-50 cursor-pointer"
                                    >
                                        {relocking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                                        <span>Xác nhận chốt khóa lại</span>
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Lịch sử khóa sổ */}
                    <div className="space-y-2.5">
                        <h4 className="text-sm font-bold text-stone-800 dark:text-stone-100 flex items-center gap-2">
                            <History className="w-4 h-4 text-stone-500" />
                            Lịch sử các kỳ khóa sổ ({periods.length})
                        </h4>

                        {loading ? (
                            <div className="py-6 text-center text-stone-500 text-xs flex items-center justify-center gap-2">
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Đang tải lịch sử...</span>
                            </div>
                        ) : periods.length === 0 ? (
                            <div className="py-6 text-center text-xs text-stone-500 bg-stone-50 dark:bg-stone-800/30 rounded-xl border border-dashed border-stone-300 dark:border-stone-700">
                                Chưa có kỳ khóa sổ nào trong phân hệ này.
                            </div>
                        ) : (
                            <div className="divide-y divide-stone-200 dark:divide-stone-800 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
                                {periods.map((p) => {
                                    const isLatestLocked = activePeriod?.id === p.id
                                    return (
                                        <div
                                            key={p.id}
                                            onClick={() => setInspectPeriodId(p.id)}
                                            className="p-3.5 bg-white dark:bg-stone-900 hover:bg-stone-50/80 dark:hover:bg-stone-800/40 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                                        >
                                            <div className="space-y-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="font-bold text-sm text-stone-900 dark:text-stone-100 hover:text-orange-600 transition-colors">{p.name}</span>
                                                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
                                                        ≤ {formatDateVN(p.closing_date)}
                                                    </span>
                                                    {p.status === 'locked' ? (
                                                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                                                            <Lock className="w-3 h-3" /> Đang khóa
                                                        </span>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400">
                                                            <Unlock className="w-3 h-3" /> Đã mở khóa
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-xs text-stone-500 dark:text-stone-400">
                                                    Khóa bởi <strong>{p.locked_by_name || 'Admin'}</strong> lúc {formatDateTimeVN(p.locked_at)} • {p.snapshot_count} dòng tồn đầu kỳ
                                                    {p.note ? ` • ${p.note}` : ''}
                                                </div>
                                                {p.status === 'unlocked' && (
                                                    <div className="text-xs text-rose-600 dark:text-rose-400">
                                                        Mở khóa bởi <strong>{p.unlocked_by_name || 'Admin'}</strong> lúc {formatDateTimeVN(p.unlocked_at)} — Lý do: {p.unlock_reason}
                                                    </div>
                                                )}
                                            </div>

                                            <div className="flex items-center gap-2 shrink-0" onClick={e => e.stopPropagation()}>
                                                <button
                                                    type="button"
                                                    onClick={() => setInspectPeriodId(p.id)}
                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:border-orange-400 hover:text-orange-600 transition-colors cursor-pointer"
                                                >
                                                    <Table2 className="w-3.5 h-3.5" />
                                                    <span>{canManage ? 'Xem / Sửa' : 'Xem dữ liệu'}</span>
                                                </button>

                                                {canManage && isLatestLocked && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setUnlockTarget(p)
                                                            setUnlockReason('')
                                                            setRelockTarget(null)
                                                            setRelockPendingWarning(null)
                                                            setErrorMsg(null)
                                                        }}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                                                    >
                                                        <Unlock className="w-3.5 h-3.5" />
                                                        <span>Mở khóa sổ</span>
                                                    </button>
                                                )}

                                                {canManage && p.status === 'unlocked' && (!activePeriod || p.closing_date > activePeriod.closing_date) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setRelockTarget(p)
                                                            setRelockPendingWarning(null)
                                                            setUnlockTarget(null)
                                                            setUnlockReason('')
                                                            setErrorMsg(null)
                                                        }}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-orange-600 hover:bg-orange-700 text-white shadow-2xs transition-colors cursor-pointer"
                                                    >
                                                        <Lock className="w-3.5 h-3.5" />
                                                        <span>Khóa lại</span>
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            <AccountingPeriodSnapshotsModal
                isOpen={Boolean(inspectPeriodId)}
                periodId={inspectPeriodId}
                onClose={() => setInspectPeriodId(null)}
                onSaved={() => {
                    fetchPeriods()
                    onChanged?.()
                }}
            />
        </div>
    )
}
