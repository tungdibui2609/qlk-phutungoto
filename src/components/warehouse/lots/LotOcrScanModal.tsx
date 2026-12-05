// @ts-nocheck
'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { useToast } from '@/components/ui/ToastProvider'
import { 
    Smartphone, 
    X, 
    RefreshCw, 
    Trash2, 
    Box, 
    Layers, 
    Search, 
    CheckCircle2, 
    AlertCircle, 
    Calendar, 
    Scale, 
    Tag, 
    Stamp, 
    FileText, 
    LayoutGrid, 
    Table as TableIcon,
    Link2,
    Clock,
    MapPin,
    Users,
    Copy,
    Check,
    ExternalLink,
    Eye,
    Maximize2,
    ChevronDown,
    ChevronUp,
    Factory,
    Truck,
    Info,
    Sparkles,
    ShieldCheck,
    Edit3,
    Loader2,
    CheckSquare,
    Square
} from 'lucide-react'
import { decodeSTT } from '@/lib/numberUtils'
import { syncDatesFromBoxesToLot } from '@/lib/lotDateSync'
import { parseDateToISO, validateAndFormatDate } from '@/lib/dateUtils'

// Color theme system matching stamp rules
const COLOR_THEMES: Record<string, { label: string; hexPreview: string; bgClass: string; textClass: string; borderClass: string }> = {
    purple: { label: 'Tím', hexPreview: '#8b5cf6', bgClass: 'bg-purple-100 dark:bg-purple-950/70', textClass: 'text-purple-700 dark:text-purple-300', borderClass: 'border-purple-200 dark:border-purple-800' },
    blue: { label: 'Xanh dương', hexPreview: '#2563eb', bgClass: 'bg-blue-100 dark:bg-blue-950/70', textClass: 'text-blue-700 dark:text-blue-300', borderClass: 'border-blue-200 dark:border-blue-800' },
    emerald: { label: 'Xanh lá', hexPreview: '#059669', bgClass: 'bg-emerald-100 dark:bg-emerald-950/70', textClass: 'text-emerald-700 dark:text-emerald-300', borderClass: 'border-emerald-200 dark:border-emerald-800' },
    amber: { label: 'Vàng cam', hexPreview: '#d97706', bgClass: 'bg-amber-100 dark:bg-amber-950/70', textClass: 'text-amber-700 dark:text-amber-300', borderClass: 'border-amber-200 dark:border-amber-800' },
    cyan: { label: 'Xanh cyan', hexPreview: '#0891b2', bgClass: 'bg-cyan-100 dark:bg-cyan-950/70', textClass: 'text-cyan-700 dark:text-cyan-300', borderClass: 'border-cyan-200 dark:border-cyan-800' },
    fuchsia: { label: 'Hồng tím', hexPreview: '#c026d3', bgClass: 'bg-fuchsia-100 dark:bg-fuchsia-950/70', textClass: 'text-fuchsia-700 dark:text-fuchsia-300', borderClass: 'border-fuchsia-200 dark:border-fuchsia-800' },
    rose: { label: 'Đỏ hồng', hexPreview: '#e11d48', bgClass: 'bg-rose-100 dark:bg-rose-950/70', textClass: 'text-rose-700 dark:text-rose-300', borderClass: 'border-rose-200 dark:border-rose-800' }
}

const DEFAULT_LINE1_CONFIG = {
    title: 'Dòng 1: Phân cấp & Quy cách',
    total_length: 14,
    has_delimiter: true,
    delimiter_char: '-',
    fields: [
        { key: 'fruit_type', name: 'Chủng loại', shortName: 'Chủng loại', start: 0, length: 1, type: 'dictionary', dictCategory: 'fruit_type', color: 'purple' },
        { key: 'freeze_style', name: 'Hình thức cấp đông', shortName: 'Hình thức', start: 1, length: 2, type: 'dictionary', dictCategory: 'freeze_style', color: 'blue' },
        { key: 'variety', name: 'Giống trái cây', shortName: 'Giống', start: 3, length: 2, type: 'dictionary', dictCategory: 'variety', color: 'emerald' },
        { key: 'product_grade', name: 'Phân loại phẩm cấp', shortName: 'Phẩm cấp', start: 5, length: 2, type: 'dictionary', dictCategory: 'product_grade', color: 'amber' },
        { key: 'package_spec', name: 'Quy cách đóng gói', shortName: 'Quy cách', start: 7, length: 2, type: 'dictionary', dictCategory: 'package_spec', color: 'cyan' },
        { key: 'freeze_method', name: 'Phương pháp cấp đông', shortName: 'Phương pháp', start: 9, length: 3, type: 'dictionary', dictCategory: 'freeze_method', color: 'fuchsia' },
        { key: 'customer_quality', name: 'Chất lượng theo KH', shortName: 'Chất lượng', start: 13, length: 1, type: 'dictionary', dictCategory: 'customer_quality', color: 'rose', afterDelimiter: true }
    ]
}

const DEFAULT_LINE2_CONFIG = {
    title: 'Dòng 2: Truy xuất & Nguồn gốc',
    total_length: 16,
    has_delimiter: false,
    delimiter_char: '-',
    fields: [
        { key: 'factory', name: 'Nhà máy chế biến', shortName: 'Nhà máy', start: 0, length: 1, type: 'dictionary', dictCategory: 'factory', color: 'rose' },
        { key: 'pkg_date', name: 'Ngày đóng gói', shortName: 'Đóng gói', start: 1, length: 4, type: 'date_ddmm', format: 'DD/MM', color: 'amber' },
        { key: 'inbound_date', name: 'Ngày nhập nguyên liệu', shortName: 'Nhập NL', start: 5, length: 6, type: 'date_ddmmyy', format: 'DD/MM/20YY', color: 'purple' },
        { key: 'supplier', name: 'Nhà cung cấp', shortName: 'Nhà CC', start: 11, length: 3, type: 'supplier', dictCategory: 'supplier', color: 'cyan' },
        { key: 'province', name: 'Vùng nguyên liệu (Tỉnh)', shortName: 'Vùng NL', start: 14, length: 2, type: 'dictionary', dictCategory: 'province', color: 'emerald' }
    ]
}

const DEFAULT_DICT: Record<string, Record<string, string>> = {
    fruit_type: { 
        '1': 'TP cấp đông sầu riêng', 
        '2': 'TP cấp đông mít',
        '3': 'TP cấp đông dưa hấu',
        '4': 'TP cấp đông nhãn'
    },
    freeze_style: { 
        '01': 'Cấp đông nguyên trái', 
        '02': 'Cấp đông múi' 
    },
    variety: { 
        '01': 'Monthong (Dona)', 
        '02': 'Ri-6', 
        '03': 'Musang King', 
        '04': 'Black Thorn',
        '05': 'Chín Hóa'
    },
    product_grade: { 
        '01': 'Loại VIP', 
        '02': 'Loại A', 
        '03': 'Loại B', 
        '04': 'Loại C' 
    },
    package_spec: { 
        '01': '1 Túi/ thùng', 
        '02': '2 Túi/ thùng', 
        '04': '4 Túi/ thùng',
        '08': '8 Túi/ thùng'
    },
    freeze_method: { 
        '001': 'Hầm đông', 
        '002': 'Nitơ', 
        '003': 'IQF',
        '040': 'Hầm đông (040)'
    },
    customer_quality: { 
        '0': 'Không phân chia', 
        '1': 'Tiêu chuẩn khách hàng 1', 
        '2': 'Tiêu chuẩn khách hàng 2' 
    },
    factory: { 
        '1': 'Nhà máy Bến Tre', 
        '2': 'Nhà máy Đắk Lắk',
        '3': 'Phước An, Đắk Lắk'
    },
    supplier: {
        '001': 'HTX Nông Nghiệp Krông Pắc',
        '047': 'Nông hộ liên kết 047',
        '716': 'Vùng trồng 716'
    },
    province: { 
        '66': 'Đắk Lắk', 
        '71': 'Bến Tre', 
        '67': 'Đắk Nông', 
        '68': 'Lâm Đồng', 
        '64': 'Gia Lai', 
        '62': 'Kon Tum', 
        '77': 'Bà Rịa - Vũng Tàu', 
        '79': 'Hồ Chí Minh', 
        '80': 'Long An', 
        '82': 'Tiền Giang', 
        '84': 'Trà Vinh', 
        '86': 'Vĩnh Long', 
        '87': 'Đồng Tháp', 
        '89': 'An Giang', 
        '91': 'Kiên Giang', 
        '92': 'Cần Thơ', 
        '93': 'Hậu Giang', 
        '94': 'Sóc Trăng', 
        '95': 'Bạc Liêu', 
        '96': 'Cà Mau',
        '09': 'Tỉnh mã 09'
    },
    special_12: {
        '101010202002': 'TP cấp đông sầu riêng trái ri 6 loại A - Nito',
        '101010202004': 'TP cấp đông sầu riêng trái ri 6 loại A - Hàng đóng thùng tạm',
        '101010402004': 'TP cấp đông sầu riêng trái Musaking loại A - Nito - Hàng đóng thùng tạm',
        '101010403004': 'TP cấp đông sầu riêng trái Musaking loại B - Nito - Hàng đóng thùng tạm',
        '102010201001': 'TP cấp đông sầu riêng múi monthong A (1 túi) - Hầm đông',
        '102010201002': 'TP cấp đông sầu riêng múi monthong A (1 túi) - Nito',
        '102010201004': 'TP cấp đông sầu riêng múi monthong A (1 túi) - múi to (>750gram) - Hầm đông',
        '102010201005': 'TP cấp đông sầu riêng múi monthong A (1 túi) - múi nhỏ (< 60 gram) - Hầm đông',
        '102010204001': 'TP cấp đông sầu riêng múi monthong A (4 túi) - Hầm đông',
        '102010301001': 'TP cấp đông sầu riêng múi monthong B (1 túi) - Hầm đông',
        '102010301002': 'TP cấp đông sầu riêng múi monthong B (1 túi) - Nito',
        '102010301004': 'TP cấp đông sầu riêng múi monthong B (1 túi) - múi to (>750gram) - Hầm đông',
        '102010301005': 'TP cấp đông sầu riêng múi monthong B (1 túi) - múi nhỏ (< 60 gram) - Hầm đông',
        '102010304001': 'TP cấp đông sầu riêng múi monthong B (4 túi) - Hầm đông',
        '102010401001': 'TP cấp đông sầu riêng múi monthong C - Hàng không hạt - Hầm đông',
        '102010402001': 'TP cấp đông sầu riêng múi monthong C - Hàng có hạt - Hầm đông',
        '102020201001': 'TP cấp đông sầu riêng múi ri 6 A (1 túi) - Hầm đông',
        '102020204001': 'TP cấp đông sầu riêng múi ri 6 A (4 túi) - Hầm đông',
        '102020301001': 'TP cấp đông sầu riêng múi ri 6 B (1 túi) - Hầm đông',
        '102020304001': 'TP cấp đông sầu riêng múi ri 6 B (4 túi) - Hầm đông',
        '102020401001': 'TP cấp đông sầu riêng múi ri 6 C - Hàng có hạt - Hầm đông',
        '102020402001': 'TP cấp đông sầu riêng múi ri 6 C - Hàng tách hạt - Hầm đông',
        '102020701000': 'TP cấp đông sầu riêng múi ri 6 khay (có hạt)',
        '202010100000': 'TP cấp đông múi mít đỏ loại A',
        '202010200000': 'TP cấp đông múi mít đỏ loại B',
        '202010300000': 'TP cấp đông múi mít đỏ loại C',
        '202010400000': 'TP cấp đông múi mít đỏ loại D',
        '201090200102': 'TP cấp đông xoài Keaw cắt má loại A (Thùng 10 Kg)',
        '201090200302': 'TP cấp đông xoài Keaw cắt má loại B (Thùng 10 Kg)',
        '201090200402': 'TP cấp đông xoài Keaw cắt má loại C (Thùng 10 Kg)',
        '201090200702': 'TP cấp đông xoài Keaw vụn (Thùng 10 Kg)',
        '201090300200': 'TP cấp đông xoài Keaw cắt dice 20x20mm',
        '301010400000': 'TP cấp đông thanh long đỏ 6x6mm',
        '301020200000': 'TP cấp đông thanh long trắng 15x15mm',
        '901010050000': 'TP cấp đông dứa queen (1/2 trái)',
        '901030050000': 'TP cấp đông dứa cayenne (1/2 trái)'
    }
}

interface DecodedSegment {
    key: string
    name: string
    shortName: string
    code: string
    value: string
    theme: { label: string; hexPreview: string; bgClass: string; textClass: string; borderClass: string }
}

export interface DecodedBoxInfo {
    isStamp: boolean
    stampLine1: string
    stampLine2: string
    isL1Incomplete?: boolean
    isL2Incomplete?: boolean
    l1DigitsLen?: number
    l2DigitsLen?: number
    isSpecial12?: boolean
    special12Code?: string
    special12Name?: string
    l1Segments: DecodedSegment[]
    l2Segments: DecodedSegment[]
    productTitle: string
    fruitType: string
    freezeStyle: string
    variety: string
    productGrade: string
    packageSpec: string
    freezeMethod: string
    customerQuality: string
    factory: string
    packagingDate: string
    inboundDate: string
    supplier: string
    region: string
    traceabilitySummary: string
    // Labels data
    sku: string
    spec: string
    shiftGroup: string
    productionDate: string
    finishedLot: string
    semiFinishedLot: string
}

/**
 * Giải mã chi tiết một thùng hàng
 */
function decodeBoxItem(box: any, dictMap: Record<string, Record<string, string>>, activeFormat: any): DecodedBoxInfo {
    const meta = box.metadata || {}
    const isStamp = meta.scan_type === 'stamp' || !!meta.stamp_line1 || (box.code || '').startsWith('STAMP-')

    const l1Config = activeFormat?.line1_config || DEFAULT_LINE1_CONFIG
    const l2Config = activeFormat?.line2_config || DEFAULT_LINE2_CONFIG

    let stampLine1 = meta.stamp_line1 || ''
    let stampLine2 = meta.stamp_line2 || box.semi_finished_lot_code || box.finished_lot_code || ''

    if (!stampLine1 && (box.code || '').startsWith('STAMP-')) {
        const parts = box.code.split('-')
        if (parts.length >= 3) {
            stampLine1 = parts[1] || ''
            stampLine2 = parts[2] || ''
        }
    }

    // Giải mã Dòng 1
    const cleanL1 = (stampLine1 || '').trim().replace(/\s+/g, '')
    const digitsOnlyL1 = cleanL1.replace(/[^0-9]/g, '')
    
    // Kiểm tra trường hợp ngoại lệ ưu tiên (12 ký tự đầu tiên)
    let isSpecial12 = false
    let special12Code = ''
    let special12Name = ''
    if (digitsOnlyL1.length >= 12) {
        const c12 = digitsOnlyL1.substring(0, 12)
        const matchName = dictMap['special_12']?.[c12] || DEFAULT_DICT['special_12']?.[c12]
        if (matchName) {
            isSpecial12 = true
            special12Code = c12
            special12Name = matchName
        }
    }

    const l1Segments: DecodedSegment[] = []

    const fieldsL1 = l1Config.fields || []
    for (const field of fieldsL1) {
        let code = ''
        if (field.afterDelimiter && cleanL1.includes('-')) {
            const parts = cleanL1.split('-')
            code = parts[parts.length - 1] || ''
        } else if (field.afterDelimiter && digitsOnlyL1.length >= 13) {
            code = digitsOnlyL1.substring(13, 14)
        } else if (cleanL1.length >= field.start + field.length) {
            code = cleanL1.substring(field.start, field.start + field.length)
        } else if (digitsOnlyL1.length >= field.start + field.length) {
            code = digitsOnlyL1.substring(field.start, field.start + field.length)
        }

        let value = code ? `Mã ${code}` : '---'
        if (code) {
            if (field.type === 'dictionary' && field.dictCategory) {
                value = dictMap[field.dictCategory]?.[code] || DEFAULT_DICT[field.dictCategory]?.[code] || `Mã ${code}`
            } else if (field.type === 'raw') {
                value = code
            }
        }

        const theme = COLOR_THEMES[field.color] || COLOR_THEMES.purple
        l1Segments.push({
            key: field.key,
            name: field.name,
            shortName: field.shortName || field.name,
            code: code || '?',
            value,
            theme
        })
    }

    // Giải mã Dòng 2
    const cleanL2 = (stampLine2 || '').trim().replace(/[^0-9]/g, '')
    const l2Segments: DecodedSegment[] = []
    const fieldsL2 = l2Config.fields || []

    for (const field of fieldsL2) {
        let code = ''
        if (cleanL2.length >= field.start + field.length) {
            code = cleanL2.substring(field.start, field.start + field.length)
        }

        let value = code ? `Mã ${code}` : '---'
        if (code) {
            if (field.type === 'dictionary' && field.dictCategory) {
                value = dictMap[field.dictCategory]?.[code] || DEFAULT_DICT[field.dictCategory]?.[code] || `Mã ${code}`
            } else if (field.type === 'supplier') {
                const supp = dictMap['supplier']?.[code] || DEFAULT_DICT['supplier']?.[code]
                value = supp ? `${code} (${supp})` : `Mã NCC ${code}`
            } else if (field.type === 'date_ddmm' && code.length === 4) {
                value = `${code.substring(0, 2)}/${code.substring(2, 4)}`
            } else if (field.type === 'date_ddmmyy' && code.length === 6) {
                value = `${code.substring(0, 2)}/${code.substring(2, 4)}/20${code.substring(4, 6)}`
            } else if (field.type === 'raw') {
                value = code
            }
        }

        const theme = COLOR_THEMES[field.color] || COLOR_THEMES.blue
        l2Segments.push({
            key: field.key,
            name: field.name,
            shortName: field.shortName || field.name,
            code: code || '?',
            value,
            theme
        })
    }

    // Trích xuất các trường tóm tắt tiện dụng
    let fruitType = l1Segments.find(s => s.key === 'fruit_type')?.value || ''
    let freezeStyle = l1Segments.find(s => s.key === 'freeze_style')?.value || ''
    let variety = l1Segments.find(s => s.key === 'variety')?.value || ''
    let productGrade = l1Segments.find(s => s.key === 'product_grade')?.value || ''
    let packageSpec = l1Segments.find(s => s.key === 'package_spec')?.value || meta.spec || '---'
    let freezeMethod = l1Segments.find(s => s.key === 'freeze_method')?.value || '---'
    let customerQuality = l1Segments.find(s => s.key === 'customer_quality')?.value || '---'

    // Chuẩn hóa chính xác cho ngoại lệ 12 số trọn gói (tránh nhầm ký tự 8-9 thành quy cách túi/thùng)
    if (isSpecial12 && special12Name) {
        // Ví dụ: "TP cấp đông sầu riêng múi monthong C - Hàng có hạt - Hầm đông"
        const nameParts = special12Name.split(' - ').map((s: string) => s.trim())
        if (nameParts.length >= 3) {
            packageSpec = nameParts[1] // "Hàng có hạt"
            freezeMethod = nameParts[2] // "Hầm đông"
        } else if (nameParts.length === 2) {
            packageSpec = nameParts[1]
        } else {
            packageSpec = 'Ngoại lệ trọn gói'
        }
    }

    const factory = l2Segments.find(s => s.key === 'factory')?.value || meta.shift_group || '---'
    
    // 1. Ngày đóng gói (DD/MM từ Dòng 2 hoặc metadata)
    const packagingDate = l2Segments.find(s => s.key === 'pkg_date')?.value || meta.packaging_date || '---'

    // 2. Ngày nhập nguyên liệu (DD/MM/YYYY từ Dòng 2 quy chuẩn hoặc metadata)
    const inboundDate = l2Segments.find(s => s.key === 'inbound_date')?.value || meta.production_date || meta.raw_material_date || meta.inbound_date || '---'

    // 3. Ngày sản xuất (đặc biệt đối với quét tem nhãn OCR)
    const productionDate = meta.production_date || meta.peeling_date || (!isStamp ? inboundDate : '---')

    const supplier = l2Segments.find(s => s.key === 'supplier')?.value || '---'
    const region = l2Segments.find(s => s.key === 'province')?.value || meta.region || '---'

    const isL1Incomplete = isStamp && digitsOnlyL1.length < 12
    const isL2Incomplete = isStamp && cleanL2.length < 16

    // Tiêu đề sản phẩm: Nếu là con dấu mực mà Dòng 1 thiếu số (< 12 chữ số) -> TUYỆT ĐỐI không tự suy luận ghép tên sản phẩm
    let productTitle = ''
    if (isL1Incomplete) {
        productTitle = `Chưa xác định (Thiếu số Dòng 1: ${digitsOnlyL1.length}/12)`
    } else {
        productTitle = meta.product_name || box.products?.name || ''
        if (!productTitle && isStamp) {
            if (isSpecial12 && special12Name) {
                productTitle = special12Name
            } else {
                const parts = [fruitType, variety, freezeStyle, productGrade].filter(p => p && !p.startsWith('Mã ?') && !p.startsWith('---'))
                productTitle = parts.join(' • ')
            }
        }
        if (!productTitle) productTitle = 'Sản phẩm tiêu chuẩn'
    }

    const traceParts = [
        factory !== '---' ? factory : '',
        packagingDate !== '---' ? `ĐG: ${packagingDate}` : '',
        inboundDate !== '---' ? `Nhập NL: ${inboundDate}` : '',
        productionDate !== '---' && !isStamp ? `SX: ${productionDate}` : '',
        supplier !== '---' ? `NCC: ${supplier}` : '',
        region !== '---' ? `Vùng: ${region}` : ''
    ].filter(Boolean)
    const traceabilitySummary = traceParts.length > 0 ? traceParts.join(' • ') : '---'

    return {
        isStamp,
        stampLine1,
        stampLine2,
        isL1Incomplete,
        isL2Incomplete,
        l1DigitsLen: digitsOnlyL1.length,
        l2DigitsLen: cleanL2.length,
        isSpecial12,
        special12Code,
        special12Name,
        l1Segments,
        l2Segments,
        productTitle,
        fruitType,
        freezeStyle,
        variety,
        productGrade,
        packageSpec,
        freezeMethod,
        customerQuality,
        factory,
        packagingDate,
        inboundDate,
        productionDate,
        supplier,
        region,
        traceabilitySummary,
        sku: meta.sku || box.products?.sku || '---',
        spec: meta.spec || packageSpec || '---',
        shiftGroup: meta.shift_group || factory || '---',
        finishedLot: box.finished_lot_code || meta.lot_code || '---',
        semiFinishedLot: box.semi_finished_lot_code || meta.lot_code || '---'
    }
}

/**
 * Chuẩn hóa chuỗi ngày (DD/MM, DD/MM/YYYY, YYYY-MM-DD) sang ISO YYYY-MM-DD an toàn cho DB
 */
function normalizeDateForMeta(dateStr?: string | null): string | null {
    if (!dateStr || typeof dateStr !== 'string') return null
    const trimmed = dateStr.trim()
    if (!trimmed) return null
    const iso = parseDateToISO(trimmed)
    if (iso) return iso
    const dmMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})$/)
    if (dmMatch) {
        const [, dStr, mStr] = dmMatch
        const currentYear = new Date().getFullYear()
        return validateAndFormatDate(currentYear, parseInt(mStr, 10), parseInt(dStr, 10))
    }
    return null
}

/**
 * Giải mã lại toàn bộ metadata của thùng dấu mực dựa trên dictMap (DB + mặc định) và activeFormat
 */
function applyStampDecodeWithDict(
    meta: Record<string, any>,
    dictMap: Record<string, Record<string, string>>,
    activeFormat: any
): Record<string, any> {
    const next: Record<string, any> = { ...meta, scan_type: 'stamp' }
    const l2Config = activeFormat?.line2_config || DEFAULT_LINE2_CONFIG

    // 1. Giải mã Dòng 1
    const cleanL1 = String(next.stamp_line1 || '').trim()
    const l1Digits = cleanL1.replace(/\D/g, '')

    if (l1Digits.length >= 12) {
        delete next.stamp_l1_incomplete
        const spec12 = l1Digits.substring(0, 12)
        const matchName = dictMap['special_12']?.[spec12] || DEFAULT_DICT['special_12']?.[spec12]
        next.sku = spec12
        if (matchName) {
            next.product_name = matchName
            next.special_12_code = spec12
            next.special_12_name = matchName
            const nameParts = matchName.split(' - ').map((s: string) => s.trim())
            if (nameParts.length >= 2) {
                next.spec = nameParts.slice(1).join(' - ')
            }
        } else {
            delete next.special_12_code
            delete next.special_12_name
            const fruitCode = l1Digits.substring(0, 1)
            const styleCode = l1Digits.substring(1, 3)
            const varCode = l1Digits.substring(3, 5)
            const gradeCode = l1Digits.substring(5, 7)
            const specCode = l1Digits.substring(7, 9)
            const methodCode = l1Digits.substring(9, 12)

            const lookup = (cat: string, code: string) => dictMap[cat]?.[code] || DEFAULT_DICT[cat]?.[code] || ''
            const fruitName = lookup('fruit_type', fruitCode)
            const styleName = lookup('freeze_style', styleCode)
            const varName = lookup('variety', varCode)
            const gradeName = lookup('product_grade', gradeCode)
            const specName = lookup('package_spec', specCode)
            const methodName = lookup('freeze_method', methodCode)

            const title = [fruitName, styleName, varName, gradeName].filter(Boolean).join(' ')
            if (title) next.product_name = title
            if (specName || methodName) next.spec = [specName, methodName].filter(Boolean).join(' - ')
        }
    } else {
        // Thiếu số Dòng 1 (< 12 số): không tự kết luận tên sản phẩm hay SKU
        next.stamp_l1_incomplete = true
        delete next.product_name
        delete next.sku
        delete next.special_12_code
        delete next.special_12_name
    }

    // 2. Giải mã Dòng 2
    const l2Digits = String(next.stamp_line2 || '').replace(/\D/g, '')
    const lookupL2 = (cat: string, code: string) => dictMap[cat]?.[code] || DEFAULT_DICT[cat]?.[code] || ''

    if (l2Digits.length >= 1) {
        const fField = (l2Config.fields || []).find((f: any) => f.key === 'factory')
        const fCode = fField ? l2Digits.substring(fField.start, fField.start + fField.length) : l2Digits.substring(0, 1)
        const fName = lookupL2('factory', fCode) || `Nhà máy ${fCode}`
        next.shift_group = fName
        next.production_place = fName
        next.factory = fName
    }
    if (l2Digits.length >= 5) {
        const dd = l2Digits.substring(1, 3)
        const mm = l2Digits.substring(3, 5)
        const pkg = normalizeDateForMeta(`${dd}/${mm}`)
        if (pkg) next.packaging_date = pkg
    }
    if (l2Digits.length >= 11) {
        const dd = l2Digits.substring(5, 7)
        const mm = l2Digits.substring(7, 9)
        const yy = l2Digits.substring(9, 11)
        let raw = normalizeDateForMeta(`${dd}/${mm}/20${yy}`)
        if (!raw && l2Digits.length >= 12) {
            const altDd = l2Digits.substring(6, 8)
            const altMm = l2Digits.substring(8, 10)
            const altYy = l2Digits.substring(10, 12)
            raw = normalizeDateForMeta(`${altDd}/${altMm}/20${altYy}`)
        }
        if (raw) next.raw_material_date = raw
    }
    if (l2Digits.length >= 14) {
        const sCode = l2Digits.substring(11, 14)
        next.supplier = sCode
        next.supplier_code = sCode
    }
    if (l2Digits.length >= 16) {
        delete next.stamp_l2_incomplete
        const pCode = l2Digits.substring(14, 16)
        const pName = lookupL2('province', pCode) || `Tỉnh mã ${pCode}`
        next.region = pName
        next.province = pName
        next.province_code = pCode
        next.material_zone = pName
        next.material_zones = [pName]
    } else {
        next.stamp_l2_incomplete = true
        delete next.region
        delete next.province
        delete next.province_code
        delete next.material_zone
        delete next.material_zones
    }

    return next
}

interface LotOcrScanModalProps {
    lotId: string
    lotCode: string
    dailySeq?: number | string | null
    lotName?: string
    onClose: () => void
}

export function LotOcrScanModal({ lotId, lotCode, dailySeq, lotName, onClose }: LotOcrScanModalProps) {
    const { showToast } = useToast()
    const [boxes, setBoxes] = useState<any[]>([])
    const [unlinkedMatchingBoxes, setUnlinkedMatchingBoxes] = useState<any[]>([])
    const [isLoading, setIsLoading] = useState(true)
    const [isUnlinking, setIsUnlinking] = useState<string | null>(null)
    const [isLinkingNow, setIsLinkingNow] = useState(false)
    const [searchQuery, setSearchQuery] = useState('')
    const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid')
    const [filterType, setFilterType] = useState<'all' | 'label' | 'stamp'>('all')
    const [isExpandedAll, setIsExpandedAll] = useState(true)
    const [selectedBoxForDetail, setSelectedBoxForDetail] = useState<any | null>(null)
    const [copiedBoxCode, setCopiedBoxCode] = useState<string | null>(null)
    const [showBannerStampDetails, setShowBannerStampDetails] = useState(false)
    const [showBannerTechnicalL1, setShowBannerTechnicalL1] = useState(false)
    const [showBoxTechnicalL1, setShowBoxTechnicalL1] = useState(false)

    // Chọn nhiều thùng & Sửa hàng loạt con dấu / thông tin thùng
    const [selectedBoxIds, setSelectedBoxIds] = useState<Set<string>>(new Set())
    const [isBulkEditOpen, setIsBulkEditOpen] = useState(false)
    const [bulkScope, setBulkScope] = useState<'all' | 'selected' | 'filtered'>('all')
    const [bulkStampLine1, setBulkStampLine1] = useState('')
    const [bulkStampLine2, setBulkStampLine2] = useState('')
    const [bulkLotCode, setBulkLotCode] = useState('')
    const [bulkWeight, setBulkWeight] = useState('')
    const [bulkSpec, setBulkSpec] = useState('')
    const [bulkShiftGroup, setBulkShiftGroup] = useState('')
    const [bulkProductionDate, setBulkProductionDate] = useState('')
    const [bulkPackagingDate, setBulkPackagingDate] = useState('')
    const [bulkRegenerateCode, setBulkRegenerateCode] = useState(true)
    const [bulkSyncToLot, setBulkSyncToLot] = useState(true)
    const [isSavingBulkEdit, setIsSavingBulkEdit] = useState(false)

    // Cấu hình con dấu & từ điển từ Supabase
    const [activeFormat, setActiveFormat] = useState<any>(null)
    const [dictMap, setDictMap] = useState<Record<string, Record<string, string>>>(DEFAULT_DICT)

    const sttDisplay = useMemo(() => {
        return decodeSTT(dailySeq) || ''
    }, [dailySeq])

    // Tải cấu hình khuôn dấu & từ điển
    useEffect(() => {
        async function loadStampConfig() {
            try {
                const { data: fmtData } = await supabase
                    .from('stamp_formats')
                    .select('*')
                    .eq('is_active', true)
                    .order('is_default', { ascending: false })
                    .limit(1)
                    .maybeSingle()

                if (fmtData) setActiveFormat(fmtData)

                const { data: dictData } = await supabase
                    .from('stamp_dictionaries')
                    .select('*')
                    .eq('is_active', true)

                if (dictData && dictData.length > 0) {
                    const mapped: Record<string, Record<string, string>> = { ...DEFAULT_DICT }
                    dictData.forEach((item: any) => {
                        if (!mapped[item.category]) mapped[item.category] = {}
                        mapped[item.category][item.code] = item.name
                    })
                    setDictMap(mapped)
                }
            } catch (err) {
                console.warn('Lỗi tải cấu hình con dấu:', err)
            }
        }
        loadStampConfig()
    }, [])

    // Lấy thông tin các thùng đã gắn vào lot này
    const fetchBoxData = useCallback(async () => {
        setIsLoading(true)
        try {
            // 1. Tải danh sách thùng đã gắn vào Lô (lot_id = lotId)
            const { data, error } = await supabase
                .from('box_labels')
                .select(`
                    id,
                    code,
                    lot_id,
                    quantity,
                    unit,
                    status,
                    semi_finished_lot_code,
                    finished_lot_code,
                    created_at,
                    metadata,
                    products (
                        id,
                        name,
                        sku,
                        internal_code,
                        internal_name
                    )
                `)
                .eq('lot_id', lotId)
                .order('created_at', { ascending: true })

            if (error) throw error

            const sorted = (data || []).sort((a: any, b: any) => {
                const idxA = a.metadata?.box_index !== undefined ? Number(a.metadata.box_index) : parseInt((a.code || '').split('-').pop() || '0', 10)
                const idxB = b.metadata?.box_index !== undefined ? Number(b.metadata.box_index) : parseInt((b.code || '').split('-').pop() || '0', 10)
                return idxA - idxB
            })
            setBoxes(sorted)

            // 2. Nếu Lô chưa có thùng nào và có STT, kiểm tra xem có thùng nào trên điện thoại đã đồng bộ lên với STT này nhưng chưa gán lot_id không
            if ((!data || data.length === 0) && sttDisplay) {
                const { data: pendingData, error: pendingErr } = await supabase
                    .from('box_labels')
                    .select(`
                        id,
                        code,
                        lot_id,
                        quantity,
                        unit,
                        status,
                        semi_finished_lot_code,
                        finished_lot_code,
                        created_at,
                        metadata,
                        products (
                            id,
                            name,
                            sku,
                            internal_code,
                            internal_name
                        )
                    `)
                    .is('lot_id', null)
                    .filter('metadata->>pallet_stt', 'eq', sttDisplay.toUpperCase())

                if (!pendingErr && pendingData && pendingData.length > 0) {
                    setUnlinkedMatchingBoxes(pendingData)
                } else {
                    setUnlinkedMatchingBoxes([])
                }
            } else {
                setUnlinkedMatchingBoxes([])
            }
        } catch (err: any) {
            console.error('Lỗi khi tải dữ liệu quét OCR:', err)
            showToast('Không thể tải dữ liệu quét: ' + err.message, 'error')
        } finally {
            setIsLoading(false)
        }
    }, [lotId, sttDisplay, showToast])

    useEffect(() => {
        if (lotId) {
            fetchBoxData()
        }
    }, [lotId, fetchBoxData])

    // Kết nối nhanh các thùng chưa liên kết có cùng STT vào Lô này
    const handleQuickLink = async () => {
        if (unlinkedMatchingBoxes.length === 0) return
        setIsLinkingNow(true)
        try {
            const ids = unlinkedMatchingBoxes.map(b => b.id)
            const { error } = await supabase
                .from('box_labels')
                .update({ lot_id: lotId, status: 'linked' })
                .in('id', ids)

            if (error) throw error

            // Đồng bộ ngày sản xuất và ngày nguyên liệu từ thùng vào Lô
            await syncDatesFromBoxesToLot(lotId, unlinkedMatchingBoxes)

            showToast(`Đã kết nối thành công ${ids.length} thùng vào Lô này theo STT ${sttDisplay}`, 'success')
            await fetchBoxData()
        } catch (err: any) {
            console.error('Lỗi kết nối thùng theo STT:', err)
            showToast('Không thể kết nối: ' + err.message, 'error')
        } finally {
            setIsLinkingNow(false)
        }
    }

    // Gỡ thùng ra khỏi Lô
    const handleUnlink = async (labelId: string, labelCode: string) => {
        const confirmed = window.confirm(`Bạn có chắc chắn muốn gỡ thùng "${labelCode}" ra khỏi Lô này không?`)
        if (!confirmed) return

        setIsUnlinking(labelId)
        try {
            const { error } = await supabase
                .from('box_labels')
                .update({ lot_id: null, status: 'unlinked' })
                .eq('id', labelId)

            if (error) throw error

            setBoxes(prev => prev.filter(item => item.id !== labelId))
            if (selectedBoxForDetail?.id === labelId) {
                setSelectedBoxForDetail(null)
            }
            showToast(`Đã gỡ liên kết thùng ${labelCode} thành công`, 'success')
        } catch (err: any) {
            console.error('Lỗi gỡ liên kết thùng:', err)
            showToast('Không thể gỡ liên kết: ' + err.message, 'error')
        } finally {
            setIsUnlinking(null)
        }
    }

    // Sao chép mã thùng
    const handleCopyBoxCode = (code: string) => {
        navigator.clipboard.writeText(code)
        setCopiedBoxCode(code)
        showToast(`Đã sao chép: ${code}`, 'success')
        setTimeout(() => setCopiedBoxCode(null), 2000)
    }

    // Helper trích xuất số thứ tự thùng
    const getBoxNumber = (box: any): string => {
        if (box.metadata?.box_index !== undefined && box.metadata?.box_index !== null) {
            return String(box.metadata.box_index).padStart(2, '0')
        }
        if (!box.code) return '---'
        const parts = box.code.trim().split('-')
        const last = parts[parts.length - 1]
        return !isNaN(Number(last)) ? String(parseInt(last, 10)).padStart(2, '0') : box.code
    }

    // Lọc danh sách thùng theo tìm kiếm và tab phân loại
    const enrichedBoxes = useMemo(() => {
        return boxes.map(b => ({
            box: b,
            decoded: decodeBoxItem(b, dictMap, activeFormat)
        }))
    }, [boxes, dictMap, activeFormat])

    const filteredBoxes = useMemo(() => {
        return enrichedBoxes.filter(({ box, decoded }) => {
            if (filterType === 'label' && decoded.isStamp) return false
            if (filterType === 'stamp' && !decoded.isStamp) return false

            if (!searchQuery.trim()) return true
            const q = searchQuery.toLowerCase().trim()
            const matchIndex = getBoxNumber(box).includes(q)
            const matchCode = (box.code || '').toLowerCase().includes(q)
            const matchTitle = (decoded.productTitle || '').toLowerCase().includes(q)
            const matchSku = (decoded.sku || '').toLowerCase().includes(q)
            const matchStamp1 = (decoded.stampLine1 || '').toLowerCase().includes(q)
            const matchStamp2 = (decoded.stampLine2 || '').toLowerCase().includes(q)
            const matchFactory = (decoded.factory || '').toLowerCase().includes(q)
            const matchRegion = (decoded.region || '').toLowerCase().includes(q)
            const matchSupplier = (decoded.supplier || '').toLowerCase().includes(q)
            const matchLot = (decoded.finishedLot || decoded.semiFinishedLot || '').toLowerCase().includes(q)
            const matchDate = (decoded.packagingDate || decoded.inboundDate || '').toLowerCase().includes(q)

            return matchIndex || matchCode || matchTitle || matchSku || matchStamp1 || matchStamp2 || matchFactory || matchRegion || matchSupplier || matchLot || matchDate
        })
    }, [enrichedBoxes, searchQuery, filterType])

    // Thống kê tổng hợp
    const stats = useMemo(() => {
        const total = boxes.length
        const totalWeight = boxes.reduce((sum, b) => sum + (parseFloat(b.quantity) || 0), 0)
        const unit = boxes[0]?.unit || 'Kg'
        const stampCount = enrichedBoxes.filter(e => e.decoded.isStamp).length
        const labelCount = total - stampCount
        const incompleteL1Count = enrichedBoxes.filter(e => e.decoded.isL1Incomplete).length
        const incompleteL2Count = enrichedBoxes.filter(e => e.decoded.isL2Incomplete).length

        // Lấy thông tin tiêu chuẩn từ thùng đầu tiên
        const firstDecoded = enrichedBoxes[0]?.decoded

        return {
            total,
            totalWeight,
            unit,
            stampCount,
            labelCount,
            incompleteL1Count,
            incompleteL2Count,
            firstDecoded,
            percentStandardPallet: Math.min(100, Math.round((total / 30) * 100))
        }
    }, [boxes, enrichedBoxes])

    // Chọn / Bỏ chọn từng thùng
    const toggleSelectBox = (boxId: string) => {
        setSelectedBoxIds(prev => {
            const next = new Set(prev)
            if (next.has(boxId)) next.delete(boxId)
            else next.add(boxId)
            return next
        })
    }

    const allFilteredSelected = useMemo(() => {
        if (filteredBoxes.length === 0) return false
        return filteredBoxes.every(({ box }) => selectedBoxIds.has(box.id))
    }, [filteredBoxes, selectedBoxIds])

    const toggleSelectAllFiltered = () => {
        if (allFilteredSelected) {
            setSelectedBoxIds(prev => {
                const next = new Set(prev)
                filteredBoxes.forEach(({ box }) => next.delete(box.id))
                return next
            })
        } else {
            setSelectedBoxIds(prev => {
                const next = new Set(prev)
                filteredBoxes.forEach(({ box }) => next.add(box.id))
                return next
            })
        }
    }

    // Danh sách thùng chịu tác động theo phạm vi đang chọn trong modal Sửa hàng loạt
    const bulkTargetBoxes = useMemo(() => {
        if (bulkScope === 'selected' && selectedBoxIds.size > 0) {
            return boxes.filter(b => selectedBoxIds.has(b.id))
        }
        if (bulkScope === 'filtered') {
            return filteredBoxes.map(item => item.box)
        }
        return boxes
    }, [boxes, filteredBoxes, bulkScope, selectedBoxIds])

    const bulkHasStampBoxes = useMemo(() => {
        return bulkTargetBoxes.some(b => {
            const m = b.metadata || {}
            return m.scan_type === 'stamp' || !!m.stamp_line1 || (b.code || '').startsWith('STAMP-')
        })
    }, [bulkTargetBoxes])

    const bulkHasLabelBoxes = useMemo(() => {
        return bulkTargetBoxes.some(b => {
            const m = b.metadata || {}
            return !(m.scan_type === 'stamp' || !!m.stamp_line1 || (b.code || '').startsWith('STAMP-'))
        })
    }, [bulkTargetBoxes])

    // Điền mẫu từ một thùng cụ thể vào form Sửa hàng loạt
    const fillBulkFormFromBox = useCallback((sampleBox: any, silent = false) => {
        if (!sampleBox) return
        const m = sampleBox.metadata || {}
        const isSampleStamp = m.scan_type === 'stamp' || !!m.stamp_line1 || (sampleBox.code || '').startsWith('STAMP-')
        const decodedSample = decodeBoxItem(sampleBox, dictMap, activeFormat)
        setBulkStampLine1(decodedSample.stampLine1 || m.stamp_line1 || '')
        setBulkStampLine2(decodedSample.stampLine2 || m.stamp_line2 || '')
        setBulkLotCode(isSampleStamp ? '' : (sampleBox.finished_lot_code || sampleBox.semi_finished_lot_code || ''))
        setBulkWeight(sampleBox.quantity !== undefined && sampleBox.quantity !== null ? String(sampleBox.quantity) : '')
        setBulkSpec(m.spec || '')
        setBulkShiftGroup(m.shift_group || '')
        setBulkProductionDate(m.production_date || '')
        setBulkPackagingDate(m.packaging_date || '')
        if (!silent) {
            showToast(`Đã lấy mẫu từ Thùng #${getBoxNumber(sampleBox)}`, 'info')
        }
    }, [dictMap, activeFormat, showToast])

    // Mở modal Sửa hàng loạt (có thể truyền singleBox để sửa nhanh 1 thùng)
    const handleOpenBulkEdit = (singleBox?: any) => {
        if (boxes.length === 0) return

        if (singleBox) {
            setSelectedBoxIds(new Set([singleBox.id]))
            setBulkScope('selected')
            fillBulkFormFromBox(singleBox, true)
        } else {
            const initialScope: 'all' | 'selected' | 'filtered' =
                selectedBoxIds.size > 0
                    ? 'selected'
                    : (filteredBoxes.length > 0 && filteredBoxes.length < boxes.length ? 'filtered' : 'all')
            setBulkScope(initialScope)

            const sampleBox =
                initialScope === 'selected'
                    ? boxes.find(b => selectedBoxIds.has(b.id)) || boxes[0]
                    : initialScope === 'filtered'
                        ? filteredBoxes[0]?.box || boxes[0]
                        : boxes[0]
            fillBulkFormFromBox(sampleBox, true)
        }

        setBulkRegenerateCode(true)
        setBulkSyncToLot(true)
        setIsBulkEditOpen(true)
    }

    // Xem trước giải mã trực tiếp khi nhập Dòng 1 / Dòng 2
    const liveStampPreview = useMemo(() => {
        const l1 = bulkStampLine1.trim()
        const l2 = bulkStampLine2.trim()
        if (!l1 && !l2) return null
        const previewBox = {
            code: 'STAMP-PREVIEW',
            metadata: {
                scan_type: 'stamp',
                stamp_line1: l1,
                stamp_line2: l2
            }
        }
        return decodeBoxItem(previewBox, dictMap, activeFormat)
    }, [bulkStampLine1, bulkStampLine2, dictMap, activeFormat])

    // Lưu sửa hàng loạt lên Supabase
    const handleSaveBulkEdit = async () => {
        if (bulkTargetBoxes.length === 0) {
            showToast('Không có thùng nào trong phạm vi để cập nhật', 'warning')
            return
        }

        const hasAnyInput =
            bulkStampLine1.trim() ||
            bulkStampLine2.trim() ||
            bulkLotCode.trim() ||
            bulkWeight.trim() ||
            bulkSpec.trim() ||
            bulkShiftGroup.trim() ||
            bulkProductionDate.trim() ||
            bulkPackagingDate.trim()

        if (!hasAnyInput) {
            showToast('Vui lòng nhập ít nhất một trường cần sửa', 'warning')
            return
        }

        const parsedWeight = bulkWeight.trim() ? parseFloat(bulkWeight) : null
        if (parsedWeight !== null && (isNaN(parsedWeight) || parsedWeight <= 0)) {
            showToast('Khối lượng mỗi thùng không hợp lệ', 'warning')
            return
        }

        setIsSavingBulkEdit(true)
        try {
            const usedCodes = new Set<string>(
                boxes
                    .filter(b => !bulkTargetBoxes.some(t => t.id === b.id))
                    .map(b => b.code)
                    .filter(Boolean)
            )
            const cleanStt = (sttDisplay || lotCode || 'PALLET').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
            const updatedBoxSnapshots: any[] = []

            const updates = bulkTargetBoxes.map((b, idx) => {
                const meta: Record<string, any> = { ...(b.metadata || {}) }
                const isBoxStamp =
                    meta.scan_type === 'stamp' ||
                    !!meta.stamp_line1 ||
                    (b.code || '').startsWith('STAMP-') ||
                    Boolean(bulkStampLine1.trim() || bulkStampLine2.trim())

                if (isBoxStamp) {
                    meta.scan_type = 'stamp'
                    if (bulkStampLine1.trim()) meta.stamp_line1 = bulkStampLine1.trim()
                    if (bulkStampLine2.trim()) meta.stamp_line2 = bulkStampLine2.trim()
                    const decodedMeta = applyStampDecodeWithDict(meta, dictMap, activeFormat)
                    Object.assign(meta, decodedMeta)
                } else {
                    if (bulkSpec.trim()) meta.spec = bulkSpec.trim()
                    if (bulkShiftGroup.trim()) meta.shift_group = bulkShiftGroup.trim()
                    if (bulkProductionDate.trim()) meta.production_date = bulkProductionDate.trim()
                    if (bulkPackagingDate.trim()) meta.packaging_date = bulkPackagingDate.trim()
                }

                let finalLot = b.finished_lot_code || b.semi_finished_lot_code || null
                if (isBoxStamp) {
                    if (bulkStampLine2.trim()) {
                        finalLot = bulkStampLine2.trim()
                    } else if (!finalLot && meta.stamp_line2) {
                        finalLot = String(meta.stamp_line2)
                    }
                } else if (bulkLotCode.trim()) {
                    finalLot = bulkLotCode.trim()
                }

                let finalCode = b.code
                if (bulkRegenerateCode) {
                    const boxNumRaw = b.metadata?.box_index !== undefined && b.metadata?.box_index !== null
                        ? Number(b.metadata.box_index)
                        : parseInt(getBoxNumber(b), 10)
                    const idxStr = String(!isNaN(boxNumRaw) && boxNumRaw > 0 ? boxNumRaw : idx + 1).padStart(3, '0')

                    let candidateCode = b.code
                    if (isBoxStamp) {
                        const cleanL1 = String(meta.stamp_line1 || '').replace(/[^a-zA-Z0-9]/g, '')
                        const cleanL2 = String(meta.stamp_line2 || '').replace(/[^a-zA-Z0-9]/g, '')
                        if (cleanL1 || cleanL2) {
                            candidateCode = `STAMP-${cleanL1}-${cleanL2}-${cleanStt}-${idxStr}`
                        }
                    } else {
                        const cleanLot = String(finalLot || 'LOT').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
                        const cleanSku = String(meta.sku || b.products?.sku || 'SKU').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
                        candidateCode = `BOX-${cleanLot}-${cleanSku}-${cleanStt}-${idxStr}`
                    }

                    // Tránh trùng mã barcode giữa các thùng trong cùng đợt cập nhật
                    let uniqueCode = candidateCode
                    let suffix = 2
                    while (usedCodes.has(uniqueCode)) {
                        uniqueCode = `${candidateCode}-${suffix}`
                        suffix++
                    }
                    usedCodes.add(uniqueCode)
                    finalCode = uniqueCode
                }

                const payload: Record<string, any> = {
                    metadata: meta,
                    code: finalCode,
                    semi_finished_lot_code: finalLot,
                    finished_lot_code: finalLot
                }
                if (parsedWeight !== null) {
                    payload.quantity = parsedWeight
                }

                updatedBoxSnapshots.push({
                    ...b,
                    ...payload
                })

                return { id: b.id, payload }
            })

            const chunkSize = 15
            for (let i = 0; i < updates.length; i += chunkSize) {
                const chunk = updates.slice(i, i + chunkSize)
                const results = await Promise.all(
                    chunk.map(item =>
                        (supabase.from('box_labels') as any)
                            .update(item.payload)
                            .eq('id', item.id)
                    )
                )
                const firstErr = results.find(r => r.error)?.error
                if (firstErr) throw firstErr
            }

            // Đồng bộ lại thông tin ngày tháng, vùng NL, nhà máy vào Lô
            if (bulkSyncToLot && lotId) {
                const allMergedBoxes = boxes.map(b => updatedBoxSnapshots.find(u => u.id === b.id) || b)
                await syncDatesFromBoxesToLot(lotId, allMergedBoxes)
            }

            showToast(`Đã cập nhật thành công ${updates.length} thùng!`, 'success')
            setIsBulkEditOpen(false)
            setSelectedBoxIds(new Set())
            setSelectedBoxForDetail(null)
            await fetchBoxData()
        } catch (err: any) {
            console.error('Lỗi sửa hàng loạt con dấu:', err)
            showToast('Không thể cập nhật hàng loạt: ' + (err?.message || 'Lỗi không xác định'), 'error')
        } finally {
            setIsSavingBulkEdit(false)
        }
    }

    return (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 z-50 animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-6xl w-full max-h-[94vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
                
                {/* 1. Header Modal */}
                <div className="flex items-center justify-between px-5 sm:px-6 py-4 bg-slate-50 dark:bg-slate-850/90 border-b border-slate-200/80 dark:border-slate-800 shrink-0">
                    <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-blue-600 flex items-center justify-center text-white shadow-lg shadow-indigo-500/25 shrink-0 ring-2 ring-indigo-500/20">
                            <Smartphone size={22} />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="font-black text-base sm:text-lg text-slate-900 dark:text-white tracking-tight">
                                    Thông Tin Quét OCR & Con Dấu Điện Thoại
                                </h3>
                                {sttDisplay && (
                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25 flex items-center gap-1 shadow-2xs">
                                        <Tag size={11} /> STT: {sttDisplay}
                                    </span>
                                )}
                                {boxes.length > 0 ? (
                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                                        <CheckCircle2 size={12} /> Đã kết nối ({boxes.length} thùng)
                                    </span>
                                ) : (
                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-500/10 text-slate-500 dark:text-slate-400 border border-slate-500/20 flex items-center gap-1">
                                        <AlertCircle size={12} /> Chưa có thùng kết nối
                                    </span>
                                )}
                            </div>
                            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono truncate">
                                <span>Mã Lô: <strong className="text-slate-800 dark:text-slate-200">{lotCode}</strong></span>
                                {lotName && (
                                    <span className="font-sans text-slate-600 dark:text-slate-400 truncate max-w-sm sm:max-w-md">
                                        • {lotName}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 ml-3">
                        <button
                            onClick={onClose}
                            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-xl hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            title="Đóng (ESC)"
                        >
                            <X size={20} />
                        </button>
                    </div>
                </div>

                {/* 2. Body Modal */}
                <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4">
                    
                    {/* Báo động phát hiện thùng chưa liên kết nhưng cùng STT */}
                    {unlinkedMatchingBoxes.length > 0 && boxes.length === 0 && (
                        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2 duration-200">
                            <div className="flex items-start gap-3">
                                <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 mt-0.5">
                                    <Link2 size={16} />
                                </div>
                                <div>
                                    <h4 className="text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-200">
                                        Phát hiện {unlinkedMatchingBoxes.length} thùng đã quét từ điện thoại với STT "{sttDisplay}"
                                    </h4>
                                    <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
                                        Các thùng này đã được đồng bộ lên hệ thống nhưng chưa được gán mã Lô. Bấm nút bên dưới để liên kết ngay vào Lô này.
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={handleQuickLink}
                                disabled={isLinkingNow}
                                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-md transition-all active:scale-95 disabled:opacity-50 flex items-center gap-1.5 shrink-0 cursor-pointer"
                            >
                                {isLinkingNow ? (
                                    <>
                                        <RefreshCw size={13} className="animate-spin" />
                                        Đang kết nối...
                                    </>
                                ) : (
                                    <>
                                        <CheckCircle2 size={14} />
                                        Kết nối {unlinkedMatchingBoxes.length} thùng ngay
                                    </>
                                )}
                            </button>
                        </div>
                    )}

                    {isLoading ? (
                        <div className="flex flex-col items-center justify-center py-24 space-y-3">
                            <RefreshCw className="text-indigo-500 animate-spin" size={36} />
                            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                Đang tải và giải mã dữ liệu quét OCR từ thiết bị di động...
                            </p>
                        </div>
                    ) : boxes.length > 0 ? (
                        <div className="space-y-4">

                            {/* CẢNH BÁO CON DẤU THIẾU SỐ */}
                            {(stats.incompleteL1Count > 0 || stats.incompleteL2Count > 0) && (
                                <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                                    <div className="flex items-start gap-2.5">
                                        <AlertCircle size={18} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                                        <div className="text-xs">
                                            <div className="font-black text-rose-800 dark:text-rose-200">
                                                Phát hiện con dấu bị thiếu số khi quét OCR
                                            </div>
                                            <p className="text-rose-700 dark:text-rose-300 mt-0.5">
                                                {stats.incompleteL1Count > 0 && (
                                                    <span><strong>{stats.incompleteL1Count} thùng</strong> thiếu số Dòng 1 (&lt; 12 số — đã tắt tự suy đoán tên SP). </span>
                                                )}
                                                {stats.incompleteL2Count > 0 && (
                                                    <span><strong>{stats.incompleteL2Count} thùng</strong> thiếu số Dòng 2 (&lt; 16 số — chưa xác định tỉnh/vùng).</span>
                                                )}
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleOpenBulkEdit()}
                                        className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 shadow-xs cursor-pointer"
                                    >
                                        <Edit3 size={13} />
                                        <span>Sửa hàng loạt ngay</span>
                                    </button>
                                </div>
                            )}
                            
                            {/* BANNER TỔNG HỢP GIẢI MÃ SẢN PHẨM & TRUY XUẤT CỦA LÔ */}
                            {stats.firstDecoded && (
                                <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-indigo-50/90 via-purple-50/70 to-blue-50/80 dark:from-indigo-950/40 dark:via-purple-950/30 dark:to-blue-950/30 border border-indigo-100/90 dark:border-indigo-900/50 space-y-3 shadow-xs">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-indigo-100 dark:border-indigo-900/40 pb-2.5">
                                        <div className="flex items-center gap-2">
                                            <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center text-xs shadow-xs">
                                                <Sparkles size={13} />
                                            </span>
                                            <div>
                                                <div className="text-[10px] font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5 flex-wrap">
                                                    <span>Thông Tin Thành Phẩm Chuẩn Hóa Theo Con Dấu / Tem</span>
                                                    {stats.firstDecoded.isSpecial12 && (
                                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                                            ⭐ Ngoại lệ ({stats.firstDecoded.special12Code})
                                                        </span>
                                                    )}
                                                </div>
                                                <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white mt-0.5">
                                                    {stats.firstDecoded.productTitle}
                                                </h4>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2 flex-wrap">
                                            <button
                                                type="button"
                                                onClick={() => handleOpenBulkEdit()}
                                                className="px-3 py-1 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold border border-amber-600/30 flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
                                                title="Sửa hàng loạt con dấu / thông tin thùng của pallet này"
                                            >
                                                <Edit3 size={12} />
                                                <span>Sửa hàng loạt{selectedBoxIds.size > 0 ? ` (${selectedBoxIds.size})` : ''}</span>
                                            </button>
                                            {stats.firstDecoded.isStamp && (
                                                <button
                                                    onClick={() => setShowBannerStampDetails(!showBannerStampDetails)}
                                                    className="px-3 py-1 rounded-xl bg-purple-100 hover:bg-purple-200 dark:bg-purple-950/60 dark:hover:bg-purple-900/60 text-purple-700 dark:text-purple-300 text-xs font-bold border border-purple-200 dark:border-purple-800 flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer"
                                                >
                                                    <Box size={12} />
                                                    <span>{showBannerStampDetails ? 'Thu gọn bảng giải mã' : 'Bảng giải mã 2 dòng của Lô'}</span>
                                                </button>
                                            )}
                                            {stats.firstDecoded.isStamp && (
                                                <a
                                                    href={`/tra-cuu-tem?l1=${encodeURIComponent(stats.firstDecoded.stampLine1)}&l2=${encodeURIComponent(stats.firstDecoded.stampLine2)}`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="px-3 py-1 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-indigo-600 dark:text-indigo-400 text-xs font-bold border border-indigo-200 dark:border-indigo-800 flex items-center gap-1.5 transition-all shadow-2xs"
                                                >
                                                    <ExternalLink size={12} />
                                                    <span>Mở Cổng Tra Cứu Tem</span>
                                                </a>
                                            )}
                                        </div>
                                    </div>

                                    {/* Bảng chi tiết 2 cột con dấu mở rộng trong Banner */}
                                    {showBannerStampDetails && stats.firstDecoded.isStamp && (
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-indigo-100 dark:border-indigo-900/40 animate-in fade-in duration-150">
                                            {/* Dòng 1 */}
                                            <div className="p-3.5 rounded-2xl bg-slate-900/90 text-white border border-indigo-900/50 space-y-2 text-xs shadow-md">
                                                <div className="font-bold text-amber-400 flex items-center justify-between text-[11px] uppercase tracking-wider border-b border-slate-700/60 pb-2">
                                                    <span className="flex items-center gap-1.5">
                                                        <Box size={14} className="text-amber-400" /> KẾT QUẢ GIẢI MÃ DÒNG 1:
                                                    </span>
                                                    {stats.firstDecoded.isSpecial12 ? (
                                                        <span className="text-[10px] font-bold text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800/80">
                                                            ⭐ Áp dụng quy cách ngoại lệ
                                                        </span>
                                                    ) : (
                                                        <span className="text-[10px] font-normal text-slate-400 lowercase">màu tương ứng với đoạn mã</span>
                                                    )}
                                                </div>

                                                {/* Ngoại lệ 12 số */}
                                                {stats.firstDecoded.isSpecial12 ? (
                                                    <div className="space-y-2.5">
                                                        <div className="p-3 rounded-xl bg-gradient-to-br from-emerald-950/90 to-slate-900 border border-emerald-500/60 text-emerald-100 shadow-sm space-y-2">
                                                            <div className="flex items-center justify-between gap-2">
                                                                <div className="flex items-center gap-1.5">
                                                                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400 text-emerald-300 font-mono text-[10px] font-black">
                                                                        12 SỐ ĐẦU
                                                                    </span>
                                                                    <span className="text-xs font-black text-emerald-400">
                                                                        ⭐ QUY CÁCH NGOẠI LỆ ƯU TIÊN
                                                                    </span>
                                                                </div>
                                                                <span className="font-mono text-xs font-bold text-emerald-300 bg-emerald-900/60 px-2 py-0.5 rounded border border-emerald-700/60">
                                                                    {stats.firstDecoded.special12Code}
                                                                </span>
                                                            </div>
                                                            <div>
                                                                <p className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                                                                    Tên sản phẩm &amp; Quy cách trọn gói:
                                                                </p>
                                                                <div className="text-sm font-black text-white mt-0.5 leading-snug">
                                                                    {stats.firstDecoded.special12Name}
                                                                </div>
                                                            </div>
                                                            <p className="text-[10.5px] text-emerald-300/90 leading-relaxed bg-emerald-950/60 p-2 rounded-lg border border-emerald-800/60 flex items-start gap-1.5">
                                                                <CheckCircle2 size={13} className="text-emerald-400 shrink-0 mt-0.5" />
                                                                <span>Dòng 1 khớp quy cách ngoại lệ trọn gói. Đã ẩn phân đoạn 14 số chuẩn để tránh sai lệch thông số.</span>
                                                            </p>
                                                        </div>

                                                        {/* Nút bấm xem phân tích kỹ thuật nếu cần debug */}
                                                        <div className="pt-0.5">
                                                            <button
                                                                type="button"
                                                                onClick={() => setShowBannerTechnicalL1(!showBannerTechnicalL1)}
                                                                className="text-[10px] font-semibold text-slate-400 hover:text-white flex items-center gap-1 transition-colors cursor-pointer"
                                                            >
                                                                <span>{showBannerTechnicalL1 ? '▲ Thu gọn phân tích 14 số' : '▼ Xem phân đoạn 14 số thô (Chỉ tham khảo)'}</span>
                                                            </button>
                                                            {showBannerTechnicalL1 && (
                                                                <div className="space-y-1 mt-1.5 p-2 rounded-lg bg-slate-950/60 border border-slate-800">
                                                                    {stats.firstDecoded.l1Segments.map((seg: any, idx: number) => (
                                                                        <div 
                                                                            key={idx}
                                                                            className="flex items-center gap-2 p-1.5 rounded-lg bg-slate-950/80 border border-slate-800/80 opacity-60 hover:opacity-100 transition-opacity"
                                                                        >
                                                                            <span className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] border shrink-0 ${seg.theme.bgClass} ${seg.theme.textClass} ${seg.theme.borderClass}`}>
                                                                                {seg.code}
                                                                            </span>
                                                                            <span className="text-slate-400 text-[11px] shrink-0 font-medium">{seg.name}:</span>
                                                                            <strong className={`text-[11px] font-bold truncate ml-auto ${seg.theme.textClass}`}>
                                                                                {seg.value}
                                                                            </strong>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <div className="space-y-1.5">
                                                        {stats.firstDecoded.l1Segments.map((seg: any, idx: number) => (
                                                            <div 
                                                                key={idx}
                                                                className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-950/80 border border-slate-800"
                                                            >
                                                                <span className={`px-2.5 py-0.5 rounded-lg font-mono font-black text-xs border shrink-0 ${seg.theme.bgClass} ${seg.theme.textClass} ${seg.theme.borderClass}`}>
                                                                    {seg.code}
                                                                </span>
                                                                <span className="text-slate-400 text-xs shrink-0 font-medium">{seg.name}:</span>
                                                                <strong className={`text-xs font-bold truncate ml-auto ${seg.theme.textClass}`}>
                                                                    {seg.value}
                                                                </strong>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Dòng 2 */}
                                            <div className="p-3.5 rounded-2xl bg-slate-900/90 text-white border border-indigo-900/50 space-y-2 text-xs shadow-md">
                                                <div className="font-bold text-emerald-400 flex items-center justify-between text-[11px] uppercase tracking-wider border-b border-slate-700/60 pb-2">
                                                    <span className="flex items-center gap-1.5">
                                                        <Factory size={14} className="text-emerald-400" /> KẾT QUẢ GIẢI MÃ DÒNG 2:
                                                    </span>
                                                    <span className="text-[10px] font-normal text-slate-400 lowercase">màu tương ứng với đoạn mã</span>
                                                </div>
                                                <div className="space-y-1.5">
                                                    {stats.firstDecoded.l2Segments.map((seg: any, idx: number) => (
                                                        <div 
                                                            key={idx}
                                                            className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-950/80 border border-slate-800"
                                                        >
                                                            <span className={`px-2.5 py-0.5 rounded-lg font-mono font-black text-xs border shrink-0 ${seg.theme.bgClass} ${seg.theme.textClass} ${seg.theme.borderClass}`}>
                                                                {seg.code}
                                                            </span>
                                                            <span className="text-slate-400 text-xs shrink-0 font-medium">{seg.name}:</span>
                                                            <strong className={`text-xs font-bold truncate ml-auto ${seg.theme.textClass}`}>
                                                                {seg.value}
                                                            </strong>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* Các thông số chuẩn hóa bóc tách */}
                                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                                        <div className="bg-white/80 dark:bg-slate-900/60 p-2.5 rounded-xl border border-indigo-100/60 dark:border-indigo-900/40">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase block">Chủng loại</span>
                                            <span className="font-bold text-purple-700 dark:text-purple-300 text-xs truncate block" title={stats.firstDecoded.fruitType}>
                                                {stats.firstDecoded.fruitType || 'TP Cấp đông'}
                                            </span>
                                        </div>
                                        <div className="bg-white/80 dark:bg-slate-900/60 p-2.5 rounded-xl border border-indigo-100/60 dark:border-indigo-900/40">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase block">Giống & Phẩm cấp</span>
                                            <span className="font-bold text-slate-800 dark:text-slate-200 text-xs truncate block" title={`${stats.firstDecoded.variety} • ${stats.firstDecoded.productGrade}`}>
                                                {stats.firstDecoded.variety || '---'} • {stats.firstDecoded.productGrade || '---'}
                                            </span>
                                        </div>
                                        <div className="bg-white/80 dark:bg-slate-900/60 p-2.5 rounded-xl border border-indigo-100/60 dark:border-indigo-900/40">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase block">Quy cách & Đông</span>
                                            <span className="font-bold text-slate-800 dark:text-slate-200 text-xs truncate block" title={`${stats.firstDecoded.packageSpec} • ${stats.firstDecoded.freezeMethod}`}>
                                                {stats.firstDecoded.packageSpec} • {stats.firstDecoded.freezeMethod}
                                            </span>
                                        </div>
                                        <div className="bg-white/80 dark:bg-slate-900/60 p-2.5 rounded-xl border border-indigo-100/60 dark:border-indigo-900/40">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase block">Nhà máy chế biến</span>
                                            <span className="font-bold text-slate-800 dark:text-slate-200 text-xs truncate block" title={stats.firstDecoded.factory}>
                                                {stats.firstDecoded.factory}
                                            </span>
                                        </div>
                                        <div className="bg-white/80 dark:bg-slate-900/60 p-2.5 rounded-xl border border-indigo-100/60 dark:border-indigo-900/40">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase block">Đóng gói & Nhập NL</span>
                                            <span className="font-bold text-slate-800 dark:text-slate-200 text-xs font-mono truncate block" title={`ĐG: ${stats.firstDecoded.packagingDate} • NL: ${stats.firstDecoded.inboundDate}`}>
                                                ĐG: {stats.firstDecoded.packagingDate} • NL: {stats.firstDecoded.inboundDate}
                                            </span>
                                        </div>
                                        <div className="bg-white/80 dark:bg-slate-900/60 p-2.5 rounded-xl border border-indigo-100/60 dark:border-indigo-900/40">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase block">Vùng & Nhà CC</span>
                                            <span className="font-bold text-slate-800 dark:text-slate-200 text-xs truncate block" title={`${stats.firstDecoded.region} • ${stats.firstDecoded.supplier}`}>
                                                {stats.firstDecoded.region} • {stats.firstDecoded.supplier}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* 4 Thẻ Thống Kê Tổng Quan */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                {/* Thẻ 1: Tổng số thùng & Tiến độ Pallet */}
                                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-indigo-50 to-blue-50/50 dark:from-indigo-950/20 dark:to-blue-950/10 border border-indigo-100 dark:border-indigo-900/40 flex flex-col justify-between">
                                    <div>
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center justify-between">
                                            <span className="flex items-center gap-1"><Box size={12} /> Tổng số thùng</span>
                                            <span className="font-mono text-[10px] font-black">{stats.percentStandardPallet}%</span>
                                        </div>
                                        <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                                            {stats.total} <span className="text-xs font-semibold text-slate-500">thùng</span>
                                        </div>
                                    </div>
                                    <div className="mt-2 space-y-1">
                                        <div className="w-full bg-slate-200 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                                            <div 
                                                className={`h-full rounded-full transition-all duration-500 ${stats.total >= 30 ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                                                style={{ width: `${stats.percentStandardPallet}%` }}
                                            />
                                        </div>
                                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                            {stats.total >= 30 ? '✅ Đủ chuẩn Pallet (30 thùng)' : `Đã xếp ${stats.total}/30 thùng`}
                                        </div>
                                    </div>
                                </div>

                                {/* Thẻ 2: Tổng trọng lượng */}
                                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-50/50 dark:from-emerald-950/20 dark:to-teal-950/10 border border-emerald-100 dark:border-emerald-900/40 flex flex-col justify-between">
                                    <div>
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                            <Scale size={12} /> Tổng trọng lượng
                                        </div>
                                        <div className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                                            {stats.totalWeight.toFixed(2)} <span className="text-xs font-semibold">{stats.unit}</span>
                                        </div>
                                    </div>
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-2">
                                        TB: {(stats.totalWeight / (stats.total || 1)).toFixed(2)} {stats.unit}/thùng
                                    </div>
                                </div>

                                {/* Thẻ 3: Phương thức quét */}
                                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-purple-50 to-pink-50/50 dark:from-purple-950/20 dark:to-pink-950/10 border border-purple-100 dark:border-purple-900/40 flex flex-col justify-between">
                                    <div>
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400 flex items-center gap-1">
                                            <Stamp size={12} /> Phương thức quét
                                        </div>
                                        <div className="text-sm font-black text-purple-700 dark:text-purple-300 mt-1.5 flex items-center gap-1.5">
                                            {stats.stampCount > 0 && stats.labelCount > 0 ? (
                                                'Hỗn hợp tem & dấu'
                                            ) : stats.stampCount > 0 ? (
                                                'Dấu Đóng Mực (Kraft)'
                                            ) : (
                                                'Quét Tem Nhãn (OCR)'
                                            )}
                                        </div>
                                    </div>
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-2 flex gap-2 font-mono">
                                        {stats.stampCount > 0 && <span>Dấu: <strong className="text-purple-600 dark:text-purple-400">{stats.stampCount}</strong></span>}
                                        {stats.labelCount > 0 && <span>Tem: <strong className="text-indigo-600 dark:text-indigo-400">{stats.labelCount}</strong></span>}
                                    </div>
                                </div>

                                {/* Thẻ 4: Truy xuất & Nguồn gốc */}
                                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-amber-50 to-orange-50/50 dark:from-amber-950/20 dark:to-orange-950/10 border border-amber-100 dark:border-amber-900/40 flex flex-col justify-between">
                                    <div>
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1">
                                            <Calendar size={12} /> Ngày đóng gói & Vùng
                                        </div>
                                        <div className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 mt-1.5 truncate">
                                            {stats.firstDecoded?.packagingDate !== '---' ? stats.firstDecoded?.packagingDate : 'Chưa nhận diện'}
                                        </div>
                                    </div>
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-2 truncate">
                                        Tổ: {stats.firstDecoded?.factory || '---'} • Vùng: {stats.firstDecoded?.region || '---'}
                                    </div>
                                </div>
                            </div>

                            {/* Thanh công cụ tìm kiếm, phân loại & hiển thị */}
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1">
                                <div className="flex items-center gap-2 flex-1 flex-wrap">
                                    <div className="relative flex-1 min-w-[200px] max-w-sm">
                                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                        <input
                                            type="text"
                                            value={searchQuery}
                                            onChange={(e) => setSearchQuery(e.target.value)}
                                            placeholder="Tìm mã thùng, STT #01, con dấu, tên SP, nhà máy..."
                                            className="w-full pl-8.5 pr-8 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-1 focus:ring-indigo-500 text-slate-800 dark:text-slate-200"
                                        />
                                        {searchQuery && (
                                            <button 
                                                onClick={() => setSearchQuery('')}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                            >
                                                <X size={12} />
                                            </button>
                                        )}
                                    </div>

                                    {/* Tabs loại tem */}
                                    <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700/60 text-xs shrink-0">
                                        <button
                                            onClick={() => setFilterType('all')}
                                            className={`px-2.5 py-1 rounded-lg font-bold transition-all ${
                                                filterType === 'all'
                                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                                                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                                            }`}
                                        >
                                            Tất cả ({boxes.length})
                                        </button>
                                        {stats.stampCount > 0 && (
                                            <button
                                                onClick={() => setFilterType('stamp')}
                                                className={`px-2.5 py-1 rounded-lg font-bold transition-all ${
                                                    filterType === 'stamp'
                                                        ? 'bg-white dark:bg-slate-700 text-purple-600 dark:text-purple-400 shadow-2xs'
                                                        : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                                                }`}
                                            >
                                                Dấu đóng ({stats.stampCount})
                                            </button>
                                        )}
                                        {stats.labelCount > 0 && (
                                            <button
                                                onClick={() => setFilterType('label')}
                                                className={`px-2.5 py-1 rounded-lg font-bold transition-all ${
                                                    filterType === 'label'
                                                        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                                                        : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                                                }`}
                                            >
                                                Tem OCR ({stats.labelCount})
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* Chế độ xem Grid / Table & Chọn nhiều & Sửa hàng loạt & Refresh */}
                                <div className="flex items-center gap-2 self-end sm:self-auto flex-wrap">
                                    {filteredBoxes.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={toggleSelectAllFiltered}
                                            className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                                                allFilteredSelected
                                                    ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                                                    : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                                            }`}
                                            title={allFilteredSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả thùng đang hiển thị'}
                                        >
                                            {allFilteredSelected ? <CheckSquare size={14} className="text-indigo-600 dark:text-indigo-400" /> : <Square size={14} />}
                                            <span>
                                                {selectedBoxIds.size > 0 ? `Đã chọn ${selectedBoxIds.size}/${boxes.length}` : 'Chọn tất cả'}
                                            </span>
                                        </button>
                                    )}

                                    <button
                                        type="button"
                                        onClick={() => handleOpenBulkEdit()}
                                        className="px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer"
                                        title="Sửa hàng loạt con dấu & thông tin thùng"
                                    >
                                        <Edit3 size={13} />
                                        <span>Sửa hàng loạt{selectedBoxIds.size > 0 ? ` (${selectedBoxIds.size})` : ''}</span>
                                    </button>

                                    <button
                                        onClick={() => setIsExpandedAll(!isExpandedAll)}
                                        className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 text-xs font-semibold hover:bg-slate-100 flex items-center gap-1 transition-all"
                                        title={isExpandedAll ? 'Thu gọn chi tiết' : 'Mở rộng toàn bộ chi tiết'}
                                    >
                                        {isExpandedAll ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                        <span className="hidden sm:inline">{isExpandedAll ? 'Thu gọn' : 'Hiện đủ thông tin'}</span>
                                    </button>

                                    <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700/60">
                                        <button
                                            onClick={() => setViewMode('grid')}
                                            className={`p-1.5 rounded-lg transition-all ${
                                                viewMode === 'grid'
                                                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                                                    : 'text-slate-400 hover:text-slate-600'
                                            }`}
                                            title="Xem dạng thẻ"
                                        >
                                            <LayoutGrid size={15} />
                                        </button>
                                        <button
                                            onClick={() => setViewMode('table')}
                                            className={`p-1.5 rounded-lg transition-all ${
                                                viewMode === 'table'
                                                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                                                    : 'text-slate-400 hover:text-slate-600'
                                            }`}
                                            title="Xem dạng bảng"
                                        >
                                            <TableIcon size={15} />
                                        </button>
                                    </div>

                                    <button
                                        onClick={fetchBoxData}
                                        className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all"
                                        title="Làm mới dữ liệu"
                                    >
                                        <RefreshCw size={15} />
                                    </button>
                                </div>
                            </div>

                            {/* DANH SÁCH THÙNG: DẠNG THẺ (GRID) HOẶC BẢNG (TABLE) */}
                            {filteredBoxes.length === 0 ? (
                                <div className="py-14 text-center text-slate-400 text-xs border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                                    Không có thùng nào khớp với bộ lọc hoặc từ khóa tìm kiếm "{searchQuery}".
                                </div>
                            ) : viewMode === 'grid' ? (
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                                    {filteredBoxes.map(({ box, decoded }, idx) => {
                                        const boxNum = getBoxNumber(box)
                                        const isBoxSelected = selectedBoxIds.has(box.id)

                                        return (
                                            <div 
                                                key={box.id || idx}
                                                className={`p-4 rounded-2xl bg-white dark:bg-slate-850 border shadow-2xs hover:shadow-lg transition-all flex flex-col justify-between relative group space-y-3 ${
                                                    isBoxSelected
                                                        ? 'border-indigo-500 ring-2 ring-indigo-500/20 bg-indigo-50/20 dark:bg-indigo-950/20'
                                                        : 'border-slate-200 dark:border-slate-800/90 hover:border-indigo-500/40'
                                                }`}
                                            >
                                                {/* Header Thẻ Thùng */}
                                                <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/80 pb-2.5">
                                                    <div className="flex items-center gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleSelectBox(box.id)}
                                                            className={`p-1 rounded-lg transition-colors cursor-pointer ${
                                                                isBoxSelected
                                                                    ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60'
                                                                    : 'text-slate-300 hover:text-indigo-500'
                                                            }`}
                                                            title={isBoxSelected ? 'Bỏ chọn thùng này' : 'Chọn thùng này để sửa hàng loạt'}
                                                        >
                                                            {isBoxSelected ? <CheckSquare size={16} /> : <Square size={16} />}
                                                        </button>
                                                        <span className="w-8 h-8 rounded-xl bg-slate-900 text-white dark:bg-slate-800 font-mono font-black text-xs flex items-center justify-center border border-slate-700 shadow-2xs">
                                                            #{boxNum}
                                                        </span>
                                                        {decoded.isStamp ? (
                                                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/30 flex items-center gap-1">
                                                                <Stamp size={11} /> Dấu Mực Đóng
                                                            </span>
                                                        ) : (
                                                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/30 flex items-center gap-1">
                                                                <Tag size={11} /> Tem OCR
                                                            </span>
                                                        )}
                                                    </div>

                                                    <div className="flex items-center gap-1">
                                                        <span className="font-mono font-black text-xs px-2 py-1 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 tabular-nums">
                                                            {box.quantity} {box.unit}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenBulkEdit(box)}
                                                            className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg transition-colors cursor-pointer"
                                                            title="Sửa con dấu / thông tin thùng này"
                                                        >
                                                            <Edit3 size={13} />
                                                        </button>
                                                        <button
                                                            onClick={() => setSelectedBoxForDetail({ box, decoded })}
                                                            className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-lg transition-colors cursor-pointer"
                                                            title="Xem chi tiết toàn bộ thùng này"
                                                        >
                                                            <Eye size={14} />
                                                        </button>
                                                        <button
                                                            onClick={() => handleUnlink(box.id, box.code)}
                                                            disabled={isUnlinking === box.id}
                                                            className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-colors cursor-pointer"
                                                            title="Gỡ thùng này ra khỏi Lô"
                                                        >
                                                            {isUnlinking === box.id ? (
                                                                <RefreshCw size={13} className="animate-spin text-red-500" />
                                                            ) : (
                                                                <Trash2 size={13} />
                                                            )}
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Tiêu Đề Sản Phẩm Đã Bóc Tách */}
                                                <div>
                                                    <div className="flex items-center justify-between gap-1.5">
                                                        <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                                            Sản phẩm giải mã
                                                        </div>
                                                        {(decoded.isL1Incomplete || decoded.isL2Incomplete) && (
                                                            <div className="flex items-center gap-1 flex-wrap">
                                                                {decoded.isL1Incomplete && (
                                                                    <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-[9px] font-black">
                                                                        Thiếu D1 ({decoded.l1DigitsLen}/12)
                                                                    </span>
                                                                )}
                                                                {decoded.isL2Incomplete && (
                                                                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[9px] font-black">
                                                                        Thiếu D2 ({decoded.l2DigitsLen}/16)
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                    <h5 className={`text-xs sm:text-sm font-black mt-0.5 line-clamp-2 ${decoded.isL1Incomplete ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>
                                                        {decoded.productTitle}
                                                    </h5>
                                                </div>

                                                {/* KHU VỰC CON DẤU MỰC: Phân tích chi tiết dãy số */}
                                                {decoded.isStamp && (
                                                    <div className="space-y-2 bg-slate-50 dark:bg-slate-900/60 p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800">
                                                        {/* Dòng 1 */}
                                                        <div>
                                                            <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                                                                {decoded.isSpecial12 ? (
                                                                    <div className="flex items-center gap-1">
                                                                        <span className="font-bold text-emerald-700 dark:text-emerald-400">Dòng 1:</span>
                                                                        <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                                                            12 số ngoại lệ
                                                                        </span>
                                                                    </div>
                                                                ) : (
                                                                    <span className="font-bold text-purple-700 dark:text-purple-300">Dòng 1 (14 số):</span>
                                                                )}
                                                                <span className="font-black text-slate-800 dark:text-slate-200 tracking-wider">{decoded.stampLine1 || '---'}</span>
                                                            </div>
                                                            <div className="flex flex-wrap gap-1 items-center">
                                                                {decoded.isSpecial12 ? (
                                                                    <>
                                                                        <span
                                                                            className="px-2 py-0.5 rounded text-[10px] font-mono font-black border bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/80 dark:text-emerald-200 dark:border-emerald-700 shadow-2xs"
                                                                            title={`12 số ngoại lệ: ${decoded.special12Name}`}
                                                                        >
                                                                            {decoded.special12Code}
                                                                        </span>
                                                                        {decoded.stampLine1 && decoded.stampLine1.length > 12 && (
                                                                            <span
                                                                                className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-950/80 dark:text-rose-200"
                                                                                title="Đuôi phụ sau 12 số"
                                                                            >
                                                                                {decoded.stampLine1.substring(12)}
                                                                            </span>
                                                                        )}
                                                                    </>
                                                                ) : (
                                                                    decoded.l1Segments.map((seg, sIdx) => (
                                                                        <span
                                                                            key={sIdx}
                                                                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${seg.theme.bgClass} ${seg.theme.textClass} ${seg.theme.borderClass}`}
                                                                            title={`${seg.name}: ${seg.value}`}
                                                                        >
                                                                            {seg.code}
                                                                        </span>
                                                                    ))
                                                                )}
                                                            </div>
                                                        </div>

                                                        {/* Dòng 2 */}
                                                        <div className="pt-1.5 border-t border-slate-200/60 dark:border-slate-800">
                                                            <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                                                                <span className="font-bold text-blue-700 dark:text-blue-300">Dòng 2 (16 số):</span>
                                                                <span className="font-black text-slate-800 dark:text-slate-200 tracking-wider">{decoded.stampLine2 || '---'}</span>
                                                            </div>
                                                            <div className="flex flex-wrap gap-1">
                                                                {decoded.l2Segments.map((seg, sIdx) => (
                                                                    <span
                                                                        key={sIdx}
                                                                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${seg.theme.bgClass} ${seg.theme.textClass} ${seg.theme.borderClass}`}
                                                                        title={`${seg.name}: ${seg.value}`}
                                                                    >
                                                                        {seg.code}
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* KHU VỰC THÔNG TIN BÓC TÁCH CHI TIẾT (Mở rộng hoặc thu gọn) */}
                                                {isExpandedAll && (
                                                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs">
                                                        {decoded.isStamp ? (
                                                            <div className="space-y-2.5">
                                                                {/* Kết quả Dòng 1 */}
                                                                <div className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/80 border border-indigo-100 dark:border-indigo-900/50 space-y-1.5 shadow-2xs">
                                                                    <div className="font-bold text-amber-600 dark:text-amber-400 flex items-center justify-between text-[10px] uppercase tracking-wider border-b border-slate-200/60 dark:border-slate-800 pb-1.5">
                                                                        <span className="flex items-center gap-1.5">
                                                                            <Box size={13} className="text-amber-500" /> KẾT QUẢ GIẢI MÃ DÒNG 1:
                                                                        </span>
                                                                        {decoded.isSpecial12 ? (
                                                                            <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/80 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                                                                                ⭐ Áp dụng ngoại lệ
                                                                            </span>
                                                                        ) : (
                                                                            <span className="text-[9px] font-normal text-slate-400 lowercase hidden sm:inline">màu tương ứng với đoạn mã</span>
                                                                        )}
                                                                    </div>

                                                                    {decoded.isSpecial12 ? (
                                                                        <div className="p-2.5 rounded-xl bg-emerald-500/10 dark:bg-emerald-950/40 border border-emerald-500/30 text-emerald-900 dark:text-emerald-200 space-y-1.5">
                                                                            <div className="flex items-center justify-between gap-1.5">
                                                                                <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                                                                    12 SỐ ĐẦU TRỌN GÓI
                                                                                </span>
                                                                                <span className="font-mono text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                                                                                    {decoded.special12Code}
                                                                                </span>
                                                                            </div>
                                                                            <div>
                                                                                <span className="text-[9px] font-bold text-slate-400 uppercase block">Quy cách sản phẩm:</span>
                                                                                <div className="text-xs font-black text-slate-900 dark:text-white leading-snug mt-0.5">
                                                                                    {decoded.special12Name}
                                                                                </div>
                                                                            </div>
                                                                            <p className="text-[10px] text-emerald-700 dark:text-emerald-300/90 leading-tight">
                                                                                ✓ Khớp quy cách ngoại lệ trọn gói. Đã ẩn phân đoạn 14 số chuẩn để không làm sai lệch thông số đóng gói.
                                                                            </p>
                                                                        </div>
                                                                    ) : (
                                                                        <div className="space-y-1">
                                                                            {decoded.l1Segments.map((seg, sIdx) => (
                                                                                <div 
                                                                                    key={sIdx}
                                                                                    className="flex items-center gap-2 p-1.5 rounded-lg bg-white dark:bg-slate-950/80 border border-slate-200/60 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                                                                                >
                                                                                    <span className={`px-2 py-0.5 rounded font-mono font-black text-[10px] border shrink-0 ${seg.theme.bgClass} ${seg.theme.textClass} ${seg.theme.borderClass}`}>
                                                                                        {seg.code}
                                                                                    </span>
                                                                                    <span className="text-slate-500 dark:text-slate-400 text-[10px] shrink-0 font-medium">{seg.name}:</span>
                                                                                    <strong className={`text-[11px] font-bold truncate ml-auto ${seg.theme.textClass}`}>
                                                                                        {seg.value}
                                                                                    </strong>
                                                                                </div>
                                                                            ))}
                                                                        </div>
                                                                    )}
                                                                </div>

                                                                {/* Kết quả Dòng 2 */}
                                                                <div className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/80 border border-indigo-100 dark:border-indigo-900/50 space-y-1.5 shadow-2xs">
                                                                    <div className="font-bold text-emerald-600 dark:text-emerald-400 flex items-center justify-between text-[10px] uppercase tracking-wider border-b border-slate-200/60 dark:border-slate-800 pb-1.5">
                                                                        <span className="flex items-center gap-1.5">
                                                                            <Factory size={13} className="text-emerald-500" /> KẾT QUẢ GIẢI MÃ DÒNG 2:
                                                                        </span>
                                                                        <span className="text-[9px] font-normal text-slate-400 lowercase hidden sm:inline">màu tương ứng với đoạn mã</span>
                                                                    </div>
                                                                    <div className="space-y-1">
                                                                        {decoded.l2Segments.map((seg, sIdx) => (
                                                                            <div 
                                                                                key={sIdx}
                                                                                className="flex items-center gap-2 p-1.5 rounded-lg bg-white dark:bg-slate-950/80 border border-slate-200/60 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                                                                            >
                                                                                <span className={`px-2 py-0.5 rounded font-mono font-black text-[10px] border shrink-0 ${seg.theme.bgClass} ${seg.theme.textClass} ${seg.theme.borderClass}`}>
                                                                                    {seg.code}
                                                                                </span>
                                                                                <span className="text-slate-500 dark:text-slate-400 text-[10px] shrink-0 font-medium">{seg.name}:</span>
                                                                                <strong className={`text-[11px] font-bold truncate ml-auto ${seg.theme.textClass}`}>
                                                                                    {seg.value}
                                                                                </strong>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            /* Tem OCR nhãn thông thường */
                                                            <div className="space-y-1.5 text-xs">
                                                                <div className="flex items-center justify-between text-[11px]">
                                                                    <span className="text-slate-400">Quy cách & Đông:</span>
                                                                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                                                                        {decoded.packageSpec} • {decoded.freezeMethod}
                                                                    </span>
                                                                </div>
                                                                <div className="flex items-center justify-between text-[11px]">
                                                                    <span className="text-slate-400">Nhà máy / Cơ sở:</span>
                                                                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                                                                        {decoded.factory}
                                                                    </span>
                                                                </div>
                                                                <div className="flex items-center justify-between text-[11px]">
                                                                    <span className="text-slate-400">Ngày đóng gói:</span>
                                                                    <span className="font-semibold text-slate-800 dark:text-slate-200 font-mono">
                                                                        {decoded.packagingDate}
                                                                    </span>
                                                                </div>
                                                                <div className="flex items-center justify-between text-[11px]">
                                                                    <span className="text-slate-400">Ngày nhập NL:</span>
                                                                    <span className="font-semibold text-slate-800 dark:text-slate-200 font-mono">
                                                                        {decoded.inboundDate}
                                                                    </span>
                                                                </div>
                                                                {decoded.productionDate !== '---' && (
                                                                    <div className="flex items-center justify-between text-[11px]">
                                                                        <span className="text-slate-400">Ngày sản xuất:</span>
                                                                        <span className="font-semibold text-slate-800 dark:text-slate-200 font-mono">
                                                                            {decoded.productionDate}
                                                                        </span>
                                                                    </div>
                                                                )}
                                                                <div className="flex items-center justify-between text-[11px]">
                                                                    <span className="text-slate-400">Vùng & Nhà CC:</span>
                                                                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[170px]" title={`${decoded.region} • ${decoded.supplier}`}>
                                                                        {decoded.region} • {decoded.supplier}
                                                                    </span>
                                                                </div>
                                                                <div className="flex items-center justify-between text-[11px]">
                                                                    <span className="text-slate-400">SKU / Lô BTP:</span>
                                                                    <span className="font-semibold text-slate-800 dark:text-slate-200 font-mono">
                                                                        {decoded.sku} • {decoded.semiFinishedLot}
                                                                    </span>
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                {/* Footer Thẻ */}
                                                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400 font-mono">
                                                    <button
                                                        onClick={() => handleCopyBoxCode(box.code)}
                                                        className="flex items-center gap-1 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer truncate max-w-[200px]"
                                                        title="Bấm để sao chép mã thùng đầy đủ"
                                                    >
                                                        {copiedBoxCode === box.code ? (
                                                            <Check size={11} className="text-emerald-500 shrink-0" />
                                                        ) : (
                                                            <Copy size={11} className="shrink-0" />
                                                        )}
                                                        <span className="truncate">{box.code}</span>
                                                    </button>
                                                    <span className="flex items-center gap-1 shrink-0">
                                                        <Clock size={11} />
                                                        {new Date(box.created_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                                                    </span>
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            ) : (
                                /* BẢNG DỮ LIỆU ĐẦY ĐỦ (TABLE VIEW) */
                                <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-900 shadow-xs">
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left border-collapse text-xs min-w-[900px]">
                                            <thead>
                                                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[10px] font-black text-slate-500 uppercase tracking-wider">
                                                    <th className="px-2.5 py-3 text-center w-9">
                                                        <button
                                                            type="button"
                                                            onClick={toggleSelectAllFiltered}
                                                            className="text-slate-400 hover:text-indigo-600 cursor-pointer inline-flex items-center justify-center"
                                                            title={allFilteredSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                                                        >
                                                            {allFilteredSelected ? <CheckSquare size={15} className="text-indigo-600" /> : <Square size={15} />}
                                                        </button>
                                                    </th>
                                                    <th className="px-3 py-3 text-center w-12">#</th>
                                                    <th className="px-3 py-3">Mã thùng</th>
                                                    <th className="px-3 py-3">Loại</th>
                                                    <th className="px-3 py-3">Sản phẩm giải mã</th>
                                                    <th className="px-3 py-3">Quy cách & Cấp đông</th>
                                                    <th className="px-3 py-3">Nhà máy & Vùng</th>
                                                    <th className="px-3 py-3">Ngày đóng gói</th>
                                                    <th className="px-3 py-3">Ngày nhập NL</th>
                                                    <th className="px-3 py-3">Ngày sản xuất</th>
                                                    <th className="px-3 py-3">Dãy số gốc</th>
                                                    <th className="px-3 py-3 text-right">Trọng lượng</th>
                                                    <th className="px-3 py-3 text-center">Thời gian</th>
                                                    <th className="px-3 py-3 text-center w-16">Thao tác</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                {filteredBoxes.map(({ box, decoded }, idx) => {
                                                    const boxNum = getBoxNumber(box)
                                                    const isBoxSelected = selectedBoxIds.has(box.id)

                                                    return (
                                                        <tr key={box.id || idx} className={`transition-colors ${isBoxSelected ? 'bg-indigo-50/60 dark:bg-indigo-950/30' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'}`}>
                                                            <td className="px-2.5 py-2.5 text-center">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => toggleSelectBox(box.id)}
                                                                    className="text-slate-400 hover:text-indigo-600 cursor-pointer inline-flex items-center justify-center"
                                                                    title={isBoxSelected ? 'Bỏ chọn' : 'Chọn thùng này'}
                                                                >
                                                                    {isBoxSelected ? <CheckSquare size={15} className="text-indigo-600" /> : <Square size={15} />}
                                                                </button>
                                                            </td>
                                                            <td className="px-3 py-2.5 text-center font-mono font-bold text-slate-700 dark:text-slate-300">
                                                                #{boxNum}
                                                            </td>
                                                            <td className="px-3 py-2.5 font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200">
                                                                <div className="flex items-center gap-1.5 max-w-[170px]">
                                                                    <span className="truncate" title={box.code}>{box.code}</span>
                                                                    <button
                                                                        onClick={() => handleCopyBoxCode(box.code)}
                                                                        className="p-1 text-slate-400 hover:text-indigo-600 transition-colors shrink-0"
                                                                        title="Sao chép mã thùng"
                                                                    >
                                                                        {copiedBoxCode === box.code ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
                                                                    </button>
                                                                </div>
                                                            </td>
                                                            <td className="px-3 py-2.5 whitespace-nowrap">
                                                                {decoded.isStamp ? (
                                                                    <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/25">
                                                                        Dấu đóng
                                                                    </span>
                                                                ) : (
                                                                    <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/25">
                                                                        Tem OCR
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td className="px-3 py-2.5 max-w-[220px]">
                                                                <div className="font-bold text-slate-900 dark:text-white truncate" title={decoded.productTitle}>
                                                                    {decoded.productTitle}
                                                                </div>
                                                                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                                                    {decoded.isSpecial12 ? (
                                                                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">⭐ Quy cách ngoại lệ ({decoded.special12Code})</span>
                                                                    ) : (
                                                                        [decoded.fruitType, decoded.variety, decoded.freezeStyle, decoded.productGrade].filter(p => p && p !== '---').join(' • ')
                                                                    )}
                                                                </div>
                                                            </td>
                                                            <td className="px-3 py-2.5 whitespace-nowrap text-[11px] text-slate-700 dark:text-slate-300">
                                                                <div>{decoded.isSpecial12 ? 'Quy cách trọn gói' : decoded.packageSpec}</div>
                                                                <div className="text-[10px] text-slate-400">{decoded.isSpecial12 ? 'Theo bảng ngoại lệ' : decoded.freezeMethod}</div>
                                                            </td>
                                                            <td className="px-3 py-2.5 whitespace-nowrap text-[11px] text-slate-700 dark:text-slate-300">
                                                                <div>{decoded.factory}</div>
                                                                <div className="text-[10px] text-slate-400">{decoded.region}</div>
                                                                {decoded.supplier !== '---' && (
                                                                    <div className="text-[10px] text-cyan-600 dark:text-cyan-400 font-medium truncate max-w-[150px]">
                                                                        NCC: {decoded.supplier}
                                                                    </div>
                                                                )}
                                                            </td>
                                                            <td className="px-3 py-2.5 whitespace-nowrap text-[11px] font-mono font-semibold text-slate-800 dark:text-slate-200">
                                                                {decoded.packagingDate}
                                                            </td>
                                                            <td className="px-3 py-2.5 whitespace-nowrap text-[11px] font-mono text-slate-600 dark:text-slate-400">
                                                                {decoded.inboundDate}
                                                            </td>
                                                            <td className="px-3 py-2.5 whitespace-nowrap text-[11px] font-mono text-slate-600 dark:text-slate-400">
                                                                {!decoded.isStamp && decoded.productionDate !== '---' ? decoded.productionDate : '---'}
                                                            </td>
                                                            <td className="px-3 py-2.5 font-mono text-[11px]">
                                                                {decoded.isStamp ? (
                                                                    <div className="space-y-0.5 leading-tight">
                                                                        <div className="text-purple-700 dark:text-purple-300">D1: <span className="font-bold">{decoded.stampLine1}</span></div>
                                                                        <div className="text-blue-700 dark:text-blue-300">D2: <span className="font-bold">{decoded.stampLine2}</span></div>
                                                                    </div>
                                                                ) : (
                                                                    <div className="text-[11px] text-slate-400">SKU: {decoded.sku}</div>
                                                                )}
                                                            </td>
                                                            <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                                                {box.quantity} {box.unit}
                                                            </td>
                                                            <td className="px-3 py-2.5 text-center text-[10px] text-slate-400 font-mono whitespace-nowrap">
                                                                {new Date(box.created_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                                                            </td>
                                                            <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                                                <div className="flex items-center justify-center gap-1">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleOpenBulkEdit(box)}
                                                                        className="p-1 text-slate-400 hover:text-amber-600 rounded-lg transition-colors cursor-pointer"
                                                                        title="Sửa con dấu / thông tin thùng"
                                                                    >
                                                                        <Edit3 size={13} />
                                                                    </button>
                                                                    <button
                                                                        onClick={() => setSelectedBoxForDetail({ box, decoded })}
                                                                        className="p-1 text-slate-400 hover:text-indigo-600 rounded-lg transition-colors"
                                                                        title="Xem chi tiết"
                                                                    >
                                                                        <Eye size={13} />
                                                                    </button>
                                                                    <button
                                                                        onClick={() => handleUnlink(box.id, box.code)}
                                                                        disabled={isUnlinking === box.id}
                                                                        className="p-1 text-slate-400 hover:text-red-500 rounded-lg transition-colors cursor-pointer"
                                                                        title="Gỡ thùng"
                                                                    >
                                                                        <Trash2 size={13} />
                                                                    </button>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        /* Trạng thái chưa có dữ liệu */
                        <div className="text-center py-16 px-4 space-y-4 max-w-md mx-auto">
                            <div className="w-16 h-16 rounded-3xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-500 flex items-center justify-center mx-auto shadow-inner">
                                <Smartphone size={32} />
                            </div>
                            <div className="space-y-1">
                                <h4 className="text-base font-bold text-slate-800 dark:text-slate-200">
                                    Chưa có dữ liệu quét OCR từ điện thoại
                                </h4>
                                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                                    Lô này có STT là <span className="font-bold text-amber-600 dark:text-amber-400">{sttDisplay || '(chưa đặt)'}</span>.
                                </p>
                            </div>

                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 text-left space-y-2 text-xs text-slate-600 dark:text-slate-400">
                                <div className="font-bold text-slate-800 dark:text-slate-200 text-[11px] uppercase tracking-wider">
                                    📌 Hướng dẫn thao tác kết nối:
                                </div>
                                <ol className="list-decimal list-inside space-y-1.5 leading-relaxed text-[11px]">
                                    <li>Mở ứng dụng <strong>Pallet Box Scanner</strong> trên điện thoại.</li>
                                    <li>Tại màn hình <strong>Quét Tem</strong> hoặc <strong>Dấu Đóng</strong>, nhập mã Pallet/STT là <strong className="text-amber-600 dark:text-amber-400 font-mono">{sttDisplay || 'STT của Lô này'}</strong>.</li>
                                    <li>Tiến hành quét các thùng hàng (chuẩn 30 thùng/pallet).</li>
                                    <li>Bấm <strong>Đồng bộ lên Web</strong>. Hệ thống sẽ tự động đối chiếu STT và kết nối toàn bộ dữ liệu quét vào đây!</li>
                                </ol>
                            </div>
                        </div>
                    )}
                </div>

                {/* 3. Footer Modal */}
                <div className="px-5 sm:px-6 py-3.5 bg-slate-50 dark:bg-slate-850/80 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between shrink-0">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <Smartphone size={13} className="text-indigo-500" />
                        <span>Đồng bộ tự động thời gian thực qua STT từ ứng dụng di động</span>
                    </div>
                    <button
                        onClick={onClose}
                        className="px-5 py-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl transition-all cursor-pointer"
                    >
                        Đóng
                    </button>
                </div>
            </div>

            {/* MODAL PHỤ: XEM CHI TIẾT TOÀN DIỆN MỘT THÙNG HÀNG */}
            {selectedBoxForDetail && (
                <div className="fixed inset-0 z-60 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-5 sm:p-6 space-y-4 animate-in zoom-in-95 duration-150">
                        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                            <div className="flex items-center gap-2.5">
                                <span className="w-9 h-9 rounded-xl bg-indigo-600 text-white font-mono font-black text-sm flex items-center justify-center shadow-md">
                                    #{getBoxNumber(selectedBoxForDetail.box)}
                                </span>
                                <div>
                                    <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                                        Chi Tiết Toàn Diện Thùng Hàng #{getBoxNumber(selectedBoxForDetail.box)}
                                    </h4>
                                    <p className="text-[11px] font-mono text-slate-400">
                                        Mã: {selectedBoxForDetail.box.code}
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={() => setSelectedBoxForDetail(null)}
                                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Tên sản phẩm */}
                        <div className="p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40">
                            <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                                Tên Thành Phẩm Giải Mã Đầy Đủ
                            </span>
                            <div className="text-sm sm:text-base font-black text-slate-900 dark:text-white mt-0.5">
                                {selectedBoxForDetail.decoded.productTitle}
                            </div>
                        </div>

                        {/* Con dấu trực quan: 2 Cột Giải Mã Khớp 100% Giao Diện Image 1 */}
                        {selectedBoxForDetail.decoded.isStamp ? (
                            <div className="space-y-3.5">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                                    {/* Cột 1: KẾT QUẢ GIẢI MÃ DÒNG 1 */}
                                    <div className="p-4 rounded-2xl bg-slate-900/90 text-white border border-indigo-900/50 space-y-2.5 text-xs shadow-md">
                                        <div className="font-bold text-amber-400 flex items-center justify-between text-[11px] uppercase tracking-wider border-b border-slate-700/60 pb-2">
                                            <span className="flex items-center gap-1.5">
                                                <Box size={14} className="text-amber-400" /> KẾT QUẢ GIẢI MÃ DÒNG 1:
                                            </span>
                                            {selectedBoxForDetail.decoded.isSpecial12 ? (
                                                <span className="text-[10px] font-bold text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800/80">
                                                    ⭐ Áp dụng quy cách ngoại lệ
                                                </span>
                                            ) : (
                                                <span className="text-[10px] font-normal text-slate-400 lowercase">màu tương ứng với đoạn mã</span>
                                            )}
                                        </div>

                                        {selectedBoxForDetail.decoded.isSpecial12 ? (
                                            <div className="space-y-2.5">
                                                <div className="p-3.5 rounded-xl bg-gradient-to-br from-emerald-950/90 to-slate-900 border border-emerald-500/60 text-emerald-100 shadow-sm space-y-2">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400 text-emerald-300 font-mono text-[10px] font-black">
                                                                12 SỐ ĐẦU
                                                            </span>
                                                            <span className="text-xs font-black text-emerald-400">
                                                                ⭐ QUY CÁCH NGOẠI LỆ ƯU TIÊN
                                                            </span>
                                                        </div>
                                                        <span className="font-mono text-xs font-bold text-emerald-300 bg-emerald-900/60 px-2 py-0.5 rounded border border-emerald-700/60">
                                                            {selectedBoxForDetail.decoded.special12Code}
                                                        </span>
                                                    </div>
                                                    <div>
                                                        <p className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                                                            Tên sản phẩm &amp; Quy cách trọn gói:
                                                        </p>
                                                        <div className="text-sm font-black text-white mt-0.5 leading-snug">
                                                            {selectedBoxForDetail.decoded.special12Name}
                                                        </div>
                                                    </div>
                                                    <p className="text-[10.5px] text-emerald-300/90 leading-relaxed bg-emerald-950/60 p-2 rounded-lg border border-emerald-800/60 flex items-start gap-1.5">
                                                        <CheckCircle2 size={13} className="text-emerald-400 shrink-0 mt-0.5" />
                                                        <span>Dòng 1 khớp quy cách ngoại lệ trọn gói. Đã ẩn phân đoạn 14 số chuẩn để tránh sai lệch thông số.</span>
                                                    </p>
                                                </div>

                                                {/* Nút bấm xem phân tích kỹ thuật nếu cần debug */}
                                                <div className="pt-0.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => setShowBoxTechnicalL1(!showBoxTechnicalL1)}
                                                        className="text-[10px] font-semibold text-slate-400 hover:text-white flex items-center gap-1 transition-colors cursor-pointer"
                                                    >
                                                        <span>{showBoxTechnicalL1 ? '▲ Thu gọn phân tích 14 số' : '▼ Xem phân đoạn 14 số thô (Chỉ tham khảo)'}</span>
                                                    </button>
                                                    {showBoxTechnicalL1 && (
                                                        <div className="space-y-1 mt-1.5 p-2 rounded-lg bg-slate-950/60 border border-slate-800">
                                                            {selectedBoxForDetail.decoded.l1Segments.map((seg: any, idx: number) => (
                                                                <div 
                                                                    key={idx}
                                                                    className="flex items-center gap-2 p-1.5 rounded-lg bg-slate-950/80 border border-slate-800/80 opacity-60 hover:opacity-100 transition-opacity"
                                                                >
                                                                    <span className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] border shrink-0 ${seg.theme.bgClass} ${seg.theme.textClass} ${seg.theme.borderClass}`}>
                                                                        {seg.code}
                                                                    </span>
                                                                    <span className="text-slate-400 text-[11px] shrink-0 font-medium">{seg.name}:</span>
                                                                    <strong className={`text-[11px] font-bold truncate ml-auto ${seg.theme.textClass}`}>
                                                                        {seg.value}
                                                                    </strong>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="space-y-1.5">
                                                {selectedBoxForDetail.decoded.l1Segments.map((seg: any, idx: number) => (
                                                    <div 
                                                        key={idx}
                                                        className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-950/80 border border-slate-800 hover:border-slate-700 transition-colors"
                                                    >
                                                        <span className={`px-2.5 py-0.5 rounded-lg font-mono font-black text-xs border shrink-0 ${seg.theme.bgClass} ${seg.theme.textClass} ${seg.theme.borderClass}`}>
                                                            {seg.code}
                                                        </span>
                                                        <span className="text-slate-400 text-xs shrink-0 font-medium">{seg.name}:</span>
                                                        <strong className={`text-xs font-bold truncate ml-auto ${seg.theme.textClass}`}>
                                                            {seg.value}
                                                        </strong>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    {/* Cột 2: KẾT QUẢ GIẢI MÃ DÒNG 2 */}
                                    <div className="p-4 rounded-2xl bg-slate-900/90 text-white border border-indigo-900/50 space-y-2.5 text-xs shadow-md">
                                        <div className="font-bold text-emerald-400 flex items-center justify-between text-[11px] uppercase tracking-wider border-b border-slate-700/60 pb-2">
                                            <span className="flex items-center gap-1.5">
                                                <Factory size={14} className="text-emerald-400" /> KẾT QUẢ GIẢI MÃ DÒNG 2:
                                            </span>
                                            <span className="text-[10px] font-normal text-slate-400 lowercase">màu tương ứng với đoạn mã</span>
                                        </div>
                                        <div className="space-y-1.5">
                                            {selectedBoxForDetail.decoded.l2Segments.map((seg: any, idx: number) => (
                                                <div 
                                                    key={idx}
                                                    className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-950/80 border border-slate-800 hover:border-slate-700 transition-colors"
                                                >
                                                    <span className={`px-2.5 py-0.5 rounded-lg font-mono font-black text-xs border shrink-0 ${seg.theme.bgClass} ${seg.theme.textClass} ${seg.theme.borderClass}`}>
                                                        {seg.code}
                                                    </span>
                                                    <span className="text-slate-400 text-xs shrink-0 font-medium">{seg.name}:</span>
                                                    <strong className={`text-xs font-bold truncate ml-auto ${seg.theme.textClass}`}>
                                                        {seg.value}
                                                    </strong>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>

                                {/* Thông số phụ trợ thùng hàng */}
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                        <span className="text-[10px] text-slate-400 font-bold block">Trọng lượng</span>
                                        <span className="font-bold text-slate-800 dark:text-slate-200">{selectedBoxForDetail.box.quantity} {selectedBoxForDetail.box.unit}</span>
                                    </div>
                                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                        <span className="text-[10px] text-slate-400 font-bold block">STT Pallet</span>
                                        <span className="font-bold text-amber-600 dark:text-amber-400 font-mono">{selectedBoxForDetail.box.metadata?.pallet_stt || sttDisplay || '---'}</span>
                                    </div>
                                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                        <span className="text-[10px] text-slate-400 font-bold block">Mã thùng gốc</span>
                                        <span className="font-bold text-slate-800 dark:text-slate-200 font-mono truncate block" title={selectedBoxForDetail.box.code}>{selectedBoxForDetail.box.code}</span>
                                    </div>
                                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                        <span className="text-[10px] text-slate-400 font-bold block">Thời gian quét máy</span>
                                        <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
                                            {new Date(selectedBoxForDetail.box.created_at).toLocaleString('vi-VN')}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            /* Toàn bộ danh mục trường dữ liệu Tem OCR */
                            <div className="grid grid-cols-2 gap-2 text-xs">
                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                    <span className="text-[10px] text-slate-400 font-bold block">Trọng lượng</span>
                                    <span className="font-bold text-slate-800 dark:text-slate-200">{selectedBoxForDetail.box.quantity} {selectedBoxForDetail.box.unit}</span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                    <span className="text-[10px] text-slate-400 font-bold block">STT Pallet</span>
                                    <span className="font-bold text-amber-600 dark:text-amber-400 font-mono">{selectedBoxForDetail.box.metadata?.pallet_stt || sttDisplay || '---'}</span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                    <span className="text-[10px] text-slate-400 font-bold block">Quy cách & Cấp đông</span>
                                    <span className="font-bold text-slate-800 dark:text-slate-200">{selectedBoxForDetail.decoded.packageSpec} • {selectedBoxForDetail.decoded.freezeMethod}</span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                    <span className="text-[10px] text-slate-400 font-bold block">Nhà máy / Cơ sở</span>
                                    <span className="font-bold text-slate-800 dark:text-slate-200">{selectedBoxForDetail.decoded.factory}</span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                    <span className="text-[10px] text-slate-400 font-bold block">Ngày đóng gói</span>
                                    <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">{selectedBoxForDetail.decoded.packagingDate}</span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                    <span className="text-[10px] text-slate-400 font-bold block">Ngày nhập nguyên liệu</span>
                                    <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">{selectedBoxForDetail.decoded.inboundDate}</span>
                                </div>
                                {selectedBoxForDetail.decoded.productionDate !== '---' && (
                                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                        <span className="text-[10px] text-slate-400 font-bold block">Ngày sản xuất (Tem OCR)</span>
                                        <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">{selectedBoxForDetail.decoded.productionDate}</span>
                                    </div>
                                )}
                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                    <span className="text-[10px] text-slate-400 font-bold block">Vùng nguyên liệu</span>
                                    <span className="font-bold text-slate-800 dark:text-slate-200">{selectedBoxForDetail.decoded.region}</span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                    <span className="text-[10px] text-slate-400 font-bold block">Nhà cung cấp</span>
                                    <span className="font-bold text-slate-800 dark:text-slate-200">{selectedBoxForDetail.decoded.supplier}</span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                                    <span className="text-[10px] text-slate-400 font-bold block">Thời gian quét máy</span>
                                    <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
                                        {new Date(selectedBoxForDetail.box.created_at).toLocaleString('vi-VN')}
                                    </span>
                                </div>
                            </div>
                        )}

                        {/* Nút hành động trong Modal chi tiết */}
                        <div className="pt-2 flex items-center justify-between gap-2 flex-wrap border-t border-slate-200 dark:border-slate-800">
                            <div className="flex items-center gap-2 flex-wrap">
                                <button
                                    type="button"
                                    onClick={() => handleOpenBulkEdit(selectedBoxForDetail.box)}
                                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-md cursor-pointer"
                                >
                                    <Edit3 size={13} />
                                    <span>Sửa thùng này</span>
                                </button>
                                {selectedBoxForDetail.decoded.isStamp && (
                                    <a
                                        href={`/tra-cuu-tem?l1=${encodeURIComponent(selectedBoxForDetail.decoded.stampLine1)}&l2=${encodeURIComponent(selectedBoxForDetail.decoded.stampLine2)}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-md"
                                    >
                                        <ExternalLink size={13} />
                                        <span>Tra cứu trên Cổng Truy Xuất Tem</span>
                                    </a>
                                )}
                            </div>
                            <button
                                onClick={() => handleCopyBoxCode(selectedBoxForDetail.box.code)}
                                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold flex items-center gap-1.5 transition-all ml-auto"
                            >
                                <Copy size={13} />
                                <span>Sao chép mã thùng</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL PHỤ: SỬA HÀNG LOẠT CON DẤU & THÔNG TIN THÙNG */}
            {isBulkEditOpen && (
                <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150">
                        {/* Header */}
                        <div className="flex items-center justify-between px-5 py-4 bg-slate-50 dark:bg-slate-850/90 border-b border-slate-200/80 dark:border-slate-800 shrink-0">
                            <div className="min-w-0">
                                <h4 className="font-black text-base text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                                    <span className="w-7 h-7 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                                        <Edit3 size={14} />
                                    </span>
                                    <span>Sửa Hàng Loạt Con Dấu Quét Pallet</span>
                                    {sttDisplay && (
                                        <span className="font-mono text-xs px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                                            STT: {sttDisplay}
                                        </span>
                                    )}
                                </h4>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    Đang áp dụng cho <strong className="text-amber-600 dark:text-amber-400">{bulkTargetBoxes.length} thùng</strong> • Mã Lô: <span className="font-mono font-bold">{lotCode}</span>
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsBulkEditOpen(false)}
                                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-xl hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Body */}
                        <div className="p-5 overflow-y-auto flex-1 space-y-4">
                            {/* Phạm vi áp dụng */}
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200/80 dark:border-slate-700/60 text-xs">
                                <span className="font-black text-slate-700 dark:text-slate-300">Phạm vi:</span>
                                <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800 dark:text-slate-200">
                                    <input
                                        type="radio"
                                        name="lotBulkScope"
                                        checked={bulkScope === 'all'}
                                        onChange={() => setBulkScope('all')}
                                        className="text-amber-600 focus:ring-amber-500 cursor-pointer"
                                    />
                                    <span>Toàn bộ Pallet ({boxes.length} thùng)</span>
                                </label>
                                {selectedBoxIds.size > 0 && (
                                    <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-indigo-700 dark:text-indigo-300">
                                        <input
                                            type="radio"
                                            name="lotBulkScope"
                                            checked={bulkScope === 'selected'}
                                            onChange={() => setBulkScope('selected')}
                                            className="text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                        />
                                        <span>Chỉ {selectedBoxIds.size} thùng đang chọn</span>
                                    </label>
                                )}
                                {filteredBoxes.length > 0 && filteredBoxes.length < boxes.length && (
                                    <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800 dark:text-slate-200">
                                        <input
                                            type="radio"
                                            name="lotBulkScope"
                                            checked={bulkScope === 'filtered'}
                                            onChange={() => setBulkScope('filtered')}
                                            className="text-amber-600 focus:ring-amber-500 cursor-pointer"
                                        />
                                        <span>Theo bộ lọc ({filteredBoxes.length} thùng)</span>
                                    </label>
                                )}
                            </div>

                            {/* Hướng dẫn & nút lấy mẫu */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200/80 dark:border-slate-700/60 text-xs">
                                <span className="text-slate-600 dark:text-slate-400">
                                    Nhập các trường cần sửa. Ô để trống sẽ giữ nguyên dữ liệu gốc của từng thùng.
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => fillBulkFormFromBox(bulkTargetBoxes[0] || boxes[0])}
                                        className="px-2.5 py-1 bg-white dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600 border border-slate-200 dark:border-slate-600 rounded-lg font-bold text-slate-700 dark:text-slate-200 cursor-pointer shadow-2xs"
                                    >
                                        Lấy mẫu Thùng #{getBoxNumber(bulkTargetBoxes[0] || boxes[0])}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setBulkStampLine1('')
                                            setBulkStampLine2('')
                                            setBulkLotCode('')
                                            setBulkWeight('')
                                            setBulkSpec('')
                                            setBulkShiftGroup('')
                                            setBulkProductionDate('')
                                            setBulkPackagingDate('')
                                        }}
                                        className="px-2.5 py-1 bg-white dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600 border border-slate-200 dark:border-slate-600 rounded-lg font-semibold text-slate-500 dark:text-slate-300 cursor-pointer"
                                    >
                                        Xóa trống
                                    </button>
                                </div>
                            </div>

                            {/* Nhóm 1: Đồng bộ Con Dấu Mực */}
                            {(bulkHasStampBoxes || stats.stampCount > 0 || !bulkHasLabelBoxes) && (
                                <div className="space-y-3 p-4 bg-amber-50/70 dark:bg-amber-950/25 rounded-2xl border border-amber-200/80 dark:border-amber-800/60">
                                    <div className="flex items-center justify-between">
                                        <span className="font-black text-xs text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                                            <Stamp size={14} /> ĐỒNG BỘ CON DẤU MỰC (2 DÒNG)
                                        </span>
                                        <span className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                                            Sửa số bị mờ / lệch OCR
                                        </span>
                                    </div>

                                    <div>
                                        <div className="flex items-center justify-between mb-1">
                                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                                Dòng 1 mới (Mã quy cách / SKU con dấu - 14 số):
                                            </label>
                                            <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400">
                                                {bulkStampLine1.replace(/\D/g, '').length} chữ số
                                            </span>
                                        </div>
                                        <input
                                            type="text"
                                            value={bulkStampLine1}
                                            onChange={e => setBulkStampLine1(e.target.value)}
                                            placeholder="VD: 102010301001-0 (Để trống nếu không đổi)"
                                            className="w-full px-3 py-2 font-mono bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                                        />
                                    </div>

                                    <div>
                                        <div className="flex items-center justify-between mb-1">
                                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                                Dòng 2 mới (Nhà máy, ĐG, Nhập NL, NCC, Tỉnh - 16 số):
                                            </label>
                                            <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400">
                                                {bulkStampLine2.replace(/\D/g, '').length}/16 chữ số
                                            </span>
                                        </div>
                                        <input
                                            type="text"
                                            value={bulkStampLine2}
                                            onChange={e => setBulkStampLine2(e.target.value)}
                                            placeholder="VD: 2150514052604766 (Để trống nếu không đổi)"
                                            className="w-full px-3 py-2 font-mono bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                                        />
                                    </div>

                                    {/* Xem trước giải mã trực tiếp */}
                                    {liveStampPreview && (
                                        <div className="p-3 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-indigo-200/80 dark:border-indigo-800/60 space-y-2 text-xs">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                                                    <Sparkles size={11} /> Xem trước kết quả giải mã
                                                </span>
                                                {liveStampPreview.isSpecial12 && (
                                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                                        ⭐ Ngoại lệ 12 số ({liveStampPreview.special12Code})
                                                    </span>
                                                )}
                                            </div>
                                            {bulkStampLine1.trim() && (
                                                <div className="font-black text-slate-900 dark:text-white text-xs sm:text-sm leading-snug">
                                                    {liveStampPreview.productTitle}
                                                </div>
                                            )}
                                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
                                                <div className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/70">
                                                    <span className="text-[9px] text-slate-400 uppercase block font-bold">Quy cách & Đông</span>
                                                    <span className="font-semibold text-slate-700 dark:text-slate-200 truncate block">
                                                        {liveStampPreview.packageSpec} • {liveStampPreview.freezeMethod}
                                                    </span>
                                                </div>
                                                <div className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/70">
                                                    <span className="text-[9px] text-slate-400 uppercase block font-bold">Nhà máy & ĐG</span>
                                                    <span className="font-semibold text-slate-700 dark:text-slate-200 truncate block">
                                                        {liveStampPreview.factory} • {liveStampPreview.packagingDate}
                                                    </span>
                                                </div>
                                                <div className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/70 col-span-2 sm:col-span-1">
                                                    <span className="text-[9px] text-slate-400 uppercase block font-bold">Nhập NL & Vùng</span>
                                                    <span className="font-semibold text-slate-700 dark:text-slate-200 truncate block">
                                                        {liveStampPreview.inboundDate} • {liveStampPreview.region}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Nhóm 2: Đồng bộ Tem Nhãn OCR (chỉ hiện nếu phạm vi có tem nhãn OCR) */}
                            {bulkHasLabelBoxes && (
                                <div className="space-y-3 p-4 bg-blue-50/70 dark:bg-blue-950/25 rounded-2xl border border-blue-200/80 dark:border-blue-800/60">
                                    <span className="font-black text-xs text-blue-800 dark:text-blue-300 block">
                                        ĐỒNG BỘ TEM NHÃN OCR
                                    </span>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                                                Quy cách mới:
                                            </label>
                                            <input
                                                type="text"
                                                value={bulkSpec}
                                                onChange={e => setBulkSpec(e.target.value)}
                                                placeholder="(Giữ nguyên nếu để trống)"
                                                className="w-full px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                                                Tổ / Ca mới:
                                            </label>
                                            <input
                                                type="text"
                                                value={bulkShiftGroup}
                                                onChange={e => setBulkShiftGroup(e.target.value)}
                                                placeholder="(Giữ nguyên nếu để trống)"
                                                className="w-full px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                                                Ngày sản xuất mới:
                                            </label>
                                            <input
                                                type="text"
                                                value={bulkProductionDate}
                                                onChange={e => setBulkProductionDate(e.target.value)}
                                                placeholder="DD/MM/YYYY"
                                                className="w-full px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                                                Ngày đóng gói mới:
                                            </label>
                                            <input
                                                type="text"
                                                value={bulkPackagingDate}
                                                onChange={e => setBulkPackagingDate(e.target.value)}
                                                placeholder="DD/MM/YYYY"
                                                className="w-full px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Nhóm 3: Khối lượng & Mã LOT (chỉ hiện Mã LOT cho thùng tem nhãn giấy, thùng dấu mực tự đồng bộ theo Dòng 2 từng thùng) */}
                            <div className={`grid grid-cols-1 ${bulkHasLabelBoxes ? 'sm:grid-cols-2' : ''} gap-3`}>
                                <div>
                                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400 block mb-1">
                                        Khối lượng mỗi thùng ({stats.unit}):
                                    </label>
                                    <input
                                        type="number"
                                        step="0.1"
                                        value={bulkWeight}
                                        onChange={e => setBulkWeight(e.target.value)}
                                        placeholder="(Giữ nguyên nếu để trống)"
                                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                    />
                                </div>
                                {bulkHasLabelBoxes && (
                                    <div>
                                        <label className="text-xs font-bold text-slate-600 dark:text-slate-400 block mb-1">
                                            Mã LOT (tem nhãn):
                                        </label>
                                        <input
                                            type="text"
                                            value={bulkLotCode}
                                            onChange={e => setBulkLotCode(e.target.value)}
                                            placeholder="(Giữ nguyên nếu để trống)"
                                            className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                        />
                                    </div>
                                )}
                            </div>

                            {/* Tùy chọn đồng bộ */}
                            <div className="space-y-2">
                                <label className="flex items-start gap-2.5 p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200/80 dark:border-slate-700/60 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={bulkRegenerateCode}
                                        onChange={e => setBulkRegenerateCode(e.target.checked)}
                                        className="w-4 h-4 mt-0.5 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                                    />
                                    <div className="text-xs">
                                        <span className="font-bold text-slate-800 dark:text-slate-200 block">
                                            Tự động tái tạo lại Mã Barcode thùng theo con dấu mới
                                        </span>
                                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                            Đồng bộ chuỗi STAMP-Dòng1-Dòng2-STT-STTThùng để mã thùng luôn khớp 100% với con dấu.
                                        </span>
                                    </div>
                                </label>

                                <label className="flex items-start gap-2.5 p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200/80 dark:border-slate-700/60 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={bulkSyncToLot}
                                        onChange={e => setBulkSyncToLot(e.target.checked)}
                                        className="w-4 h-4 mt-0.5 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                    />
                                    <div className="text-xs">
                                        <span className="font-bold text-slate-800 dark:text-slate-200 block">
                                            Đồng bộ Ngày đóng gói, Ngày nhập NL, Vùng NL & Nhà máy vào Lô hàng
                                        </span>
                                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                            Tự động cập nhật thông tin truy xuất từ con dấu mới vào thông tin Lô {lotCode}.
                                        </span>
                                    </div>
                                </label>
                            </div>
                        </div>

                        {/* Footer */}
                        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-850/90 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-end gap-2 shrink-0">
                            <button
                                type="button"
                                onClick={() => setIsBulkEditOpen(false)}
                                disabled={isSavingBulkEdit}
                                className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-xl cursor-pointer disabled:opacity-50"
                            >
                                Hủy
                            </button>
                            <button
                                type="button"
                                onClick={handleSaveBulkEdit}
                                disabled={isSavingBulkEdit || bulkTargetBoxes.length === 0}
                                className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl disabled:opacity-50 cursor-pointer shadow-sm"
                            >
                                {isSavingBulkEdit ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                                <span>Áp dụng cho {bulkTargetBoxes.length} thùng</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
