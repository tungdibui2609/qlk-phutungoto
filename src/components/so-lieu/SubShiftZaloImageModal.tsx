'use client'

import React, { useMemo, useRef, useState } from 'react'
import { toBlob, toPng } from 'html-to-image'
import { saveAs } from 'file-saver'
import {
    Check,
    Clock,
    Copy,
    Download,
    FileSpreadsheet,
    FileText,
    Image as ImageIcon,
    Layers,
    Loader2,
    User,
    X,
} from 'lucide-react'
import { DeliveryJournalRecord } from './types'
import { formatCompactRange, formatDateTime, getShiftLocalDateString } from './utils'
import {
    exportAllSubShiftsToExcel,
    exportSubShiftToExcel,
    extractSubShiftProducts,
    SubShiftProductSummaryRow,
} from './excelExport'

export interface SubShiftZaloModalProps {
    isOpen: boolean
    onClose: () => void
    systemName: string
    jobName: string
    /** Nếu truyền 1 phần tử: xuất riêng đợt đó. Nếu truyền nhiều phần tử: xuất tổng hợp tất cả các đợt chốt ca tạm. */
    subShifts: any[]
    isClosedShift?: boolean
    summarizeLines: (lines: DeliveryJournalRecord[], shift?: any) => any[]
}

const sanitizeFileName = (name: string) =>
    (name || 'Bao_cao')
        .replace(/[\\/:*?"<>|]/g, '_')
        .replace(/\s+/g, '_')
        .slice(0, 70)

export default function SubShiftZaloImageModal({
    isOpen,
    onClose,
    systemName,
    jobName,
    subShifts,
    isClosedShift = true,
    summarizeLines,
}: SubShiftZaloModalProps) {
    const cardRef = useRef<HTMLDivElement>(null)
    const [exporting, setExporting] = useState(false)
    const [copiedImg, setCopiedImg] = useState(false)
    const [copiedText, setCopiedText] = useState(false)
    const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

    const preparedSubShifts = useMemo(() => {
        return (subShifts || []).map(ss => {
            const subLines: DeliveryJournalRecord[] = ss._subLines || []
            const products: SubShiftProductSummaryRow[] = extractSubShiftProducts(ss, summarizeLines)
            const totalIn = products.reduce((s, p) => s + p.in_qty, 0)
            const totalOut = products.reduce((s, p) => s + p.out_qty, 0)
            const totalCount =
                subLines.length > 0
                    ? subLines.length
                    : (ss.summary_data?.total_records ?? products.reduce((s, p) => s + p.count, 0))
            const isOngoing = Boolean(ss.is_auto_final && !isClosedShift)
            const rangeText = formatCompactRange(ss.from_time, ss.to_time, isOngoing)
            const title = ss.is_auto_final
                ? isClosedShift
                    ? `Lần chốt ca tạm #${ss.sub_shift_number} (Đợt cuối ca)`
                    : `Đợt #${ss.sub_shift_number} (Đang nhập)`
                : `Lần chốt ca tạm #${ss.sub_shift_number}`

            const unitMap: Record<string, { unit: string; in_qty: number; out_qty: number }> = {}
            products.forEach(p => {
                const u = p.unit || 'ĐVT'
                if (!unitMap[u]) unitMap[u] = { unit: u, in_qty: 0, out_qty: 0 }
                unitMap[u].in_qty += p.in_qty
                unitMap[u].out_qty += p.out_qty
            })

            return {
                raw: ss,
                subNum: ss.sub_shift_number ?? 1,
                title,
                rangeText,
                products,
                totalIn,
                totalOut,
                totalCount,
                units: Object.values(unitMap),
                closedByName: ss.closed_by_name || 'Nhân viên',
                notes: ss.notes || '',
            }
        })
    }, [subShifts, isClosedShift, summarizeLines])

    if (!isOpen || preparedSubShifts.length === 0) return null

    const isSingle = preparedSubShifts.length === 1
    const firstSub = preparedSubShifts[0]
    const lastSub = preparedSubShifts[preparedSubShifts.length - 1]
    const grandIn = preparedSubShifts.reduce((s, x) => s + x.totalIn, 0)
    const grandOut = preparedSubShifts.reduce((s, x) => s + x.totalOut, 0)
    const grandCount = preparedSubShifts.reduce((s, x) => s + x.totalCount, 0)

    const dayStr =
        getShiftLocalDateString(lastSub?.raw?.to_time || lastSub?.raw?.from_time) ||
        getShiftLocalDateString(new Date().toISOString())
    const filePrefix = isSingle
        ? `Chot-ca-tam_Dot-${firstSub.subNum}_${sanitizeFileName(jobName)}_${dayStr}`
        : `Chot-ca-tam_Tat-ca_${sanitizeFileName(jobName)}_${dayStr}`

    const flashStatus = (type: 'success' | 'error', text: string) => {
        setStatusMessage({ type, text })
        setTimeout(() => {
            setStatusMessage(prev => (prev?.text === text ? null : prev))
        }, 3500)
    }

    const handleDownloadPng = async () => {
        if (!cardRef.current) return
        setExporting(true)
        try {
            const dataUrl = await toPng(cardRef.current, {
                pixelRatio: 2.5,
                backgroundColor: '#ffffff',
                cacheBust: true,
            })
            saveAs(dataUrl, `${filePrefix}.png`)
            flashStatus('success', 'Đã tải ảnh PNG sắc nét! Bạn có thể gửi trực tiếp vào Zalo.')
        } catch (err) {
            console.error('Export sub-shift PNG error:', err)
            flashStatus('error', 'Không thể tạo ảnh, vui lòng thử lại.')
        } finally {
            setExporting(false)
        }
    }

    const handleCopyImageToClipboard = async () => {
        if (!cardRef.current) return
        setExporting(true)
        try {
            const blob = await toBlob(cardRef.current, {
                pixelRatio: 2.5,
                backgroundColor: '#ffffff',
                cacheBust: true,
            })
            if (blob && navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined') {
                await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
                setCopiedImg(true)
                flashStatus('success', 'Đã copy ảnh vào bộ nhớ tạm! Mở Zalo và nhấn Ctrl+V để gửi ngay.')
                setTimeout(() => setCopiedImg(false), 3000)
            } else {
                await handleDownloadPng()
            }
        } catch (err) {
            console.error('Copy sub-shift image error:', err)
            await handleDownloadPng()
        } finally {
            setExporting(false)
        }
    }

    const handleCopyZaloText = async () => {
        const lines: string[] = []
        lines.push(`📋 BÁO CÁO CHỐT CA TẠM (ĐỔI CA)`)
        if (systemName) lines.push(`🏭 Kho: ${systemName}`)
        lines.push(`📌 Công việc: ${jobName}`)
        lines.push('')

        preparedSubShifts.forEach(item => {
            lines.push(`🔸 ${item.title}`)
            lines.push(`🕒 ${item.rangeText}`)
            lines.push(`📊 Tổng: Nhập +${item.totalIn} | Xuất -${item.totalOut} | ${item.totalCount} đợt`)
            if (item.products.length === 0) {
                lines.push(`   (Không có phát sinh hàng hóa)`)
            } else {
                item.products.forEach((p, idx) => {
                    const parts: string[] = []
                    if (p.in_qty > 0) parts.push(`Nhập +${p.in_qty}`)
                    if (p.out_qty > 0) parts.push(`Xuất -${p.out_qty}`)
                    if (parts.length === 0) parts.push(`+0 / -0`)
                    lines.push(`   ${idx + 1}. ${p.product_name} (${p.unit || 'ĐVT'}): ${parts.join(', ')} [${p.count} đợt]`)
                })
            }
            lines.push(`👤 Bàn giao: ${item.closedByName}${item.notes ? ` • Ghi chú: "${item.notes}"` : ''}`)
            lines.push('')
        })

        try {
            await navigator.clipboard.writeText(lines.join('\n').trim())
            setCopiedText(true)
            flashStatus('success', 'Đã sao chép nội dung văn bản Zalo!')
            setTimeout(() => setCopiedText(false), 3000)
        } catch {
            flashStatus('error', 'Trình duyệt không cho phép sao chép tự động.')
        }
    }

    const handleExportExcel = async () => {
        setExporting(true)
        try {
            if (isSingle) {
                await exportSubShiftToExcel({
                    systemName,
                    jobName,
                    subShift: firstSub.raw,
                    isClosedShift,
                    summarizeLines,
                })
            } else {
                await exportAllSubShiftsToExcel({
                    systemName,
                    jobName,
                    subShifts,
                    isClosedShift,
                    summarizeLines,
                })
            }
            flashStatus('success', 'Đã xuất file Excel báo cáo chốt ca tạm!')
        } finally {
            setExporting(false)
        }
    }

    const exportedAtText = formatDateTime(new Date().toISOString())

    return (
        <div
            className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-zinc-900 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl border border-stone-200 dark:border-zinc-800 overflow-hidden"
                onClick={e => e.stopPropagation()}
            >
                {/* Header modal */}
                <div className="px-4 sm:px-5 py-3 border-b border-stone-200 dark:border-zinc-800 flex items-center justify-between gap-2 bg-stone-50/80 dark:bg-zinc-950 shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                            <ImageIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                            <h3 className="font-bold text-sm sm:text-base text-stone-900 dark:text-white truncate">
                                Xuất Báo Cáo Chốt Ca Tạm (Ảnh Zalo &amp; Excel)
                            </h3>
                            <p className="text-[11px] text-stone-500 truncate">
                                {isSingle ? firstSub.title : `${preparedSubShifts.length} lần chốt ca tạm`} • {jobName}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/70 dark:hover:bg-zinc-800 transition shrink-0"
                        aria-label="Đóng"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Thanh hành động */}
                <div className="px-4 sm:px-5 py-2.5 border-b border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-wrap items-center gap-2 shrink-0">
                    <button
                        type="button"
                        disabled={exporting}
                        onClick={handleCopyImageToClipboard}
                        title="Sao chép ảnh PNG vào bộ nhớ tạm, mở Zalo nhấn Ctrl+V để dán"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white shadow-xs transition disabled:opacity-60 cursor-pointer"
                    >
                        {exporting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : copiedImg ? (
                            <Check className="w-3.5 h-3.5" />
                        ) : (
                            <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedImg ? 'Đã copy! Dán Ctrl+V vào Zalo' : 'Copy ảnh gửi Zalo'}</span>
                    </button>

                    <button
                        type="button"
                        disabled={exporting}
                        onClick={handleDownloadPng}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition disabled:opacity-60 cursor-pointer"
                    >
                        <Download className="w-3.5 h-3.5" />
                        <span>Tải ảnh PNG</span>
                    </button>

                    <button
                        type="button"
                        disabled={exporting}
                        onClick={handleExportExcel}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition disabled:opacity-60 cursor-pointer"
                    >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>Xuất Excel</span>
                    </button>

                    <button
                        type="button"
                        disabled={exporting}
                        onClick={handleCopyZaloText}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-stone-100 hover:bg-stone-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-stone-700 dark:text-stone-200 border border-stone-200 dark:border-zinc-700 transition disabled:opacity-60 cursor-pointer"
                    >
                        {copiedText ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <FileText className="w-3.5 h-3.5" />}
                        <span>{copiedText ? 'Đã copy chữ!' : 'Copy chữ Zalo'}</span>
                    </button>
                </div>

                {statusMessage && (
                    <div
                        className={`px-4 sm:px-5 py-2 text-xs font-semibold shrink-0 ${
                            statusMessage.type === 'success'
                                ? 'bg-emerald-50 text-emerald-700 border-b border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border-b border-rose-200'
                        }`}
                    >
                        {statusMessage.text}
                    </div>
                )}

                {/* Vùng xem trước ảnh chụp (luôn sáng để ảnh Zalo sắc nét) */}
                <div className="flex-1 overflow-auto bg-stone-100 dark:bg-zinc-950 p-3 sm:p-5">
                    <div className="mx-auto w-fit">
                        <div
                            ref={cardRef}
                            className="w-[720px] bg-white text-stone-900 rounded-2xl border border-stone-200 shadow-sm overflow-hidden"
                            style={{ fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}
                        >
                            {/* Banner đầu phiếu */}
                            <div
                                className="px-6 py-5 text-white"
                                style={{
                                    background: 'linear-gradient(135deg, #d97706 0%, #b45309 100%)',
                                }}
                            >
                                <div className="flex items-start justify-between gap-4">
                                    <div className="space-y-1 min-w-0">
                                        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider bg-white/20 px-2.5 py-0.5 rounded-full">
                                            <Layers className="w-3.5 h-3.5" />
                                            <span>Báo cáo chốt ca tạm (đổi ca)</span>
                                        </div>
                                        <h2 className="text-xl font-extrabold leading-tight">
                                            {isSingle
                                                ? firstSub.title
                                                : `Tổng hợp ${preparedSubShifts.length} lần chốt ca tạm`}
                                        </h2>
                                        <div className="text-sm font-semibold text-amber-50">
                                            Công việc: {jobName}
                                        </div>
                                    </div>
                                    {systemName && (
                                        <div className="text-right shrink-0 bg-white/15 border border-white/25 rounded-xl px-3 py-1.5">
                                            <div className="text-[10px] uppercase tracking-wider text-amber-100 font-semibold">
                                                Phân hệ kho
                                            </div>
                                            <div className="text-xs font-extrabold text-white">{systemName}</div>
                                        </div>
                                    )}
                                </div>

                                {isSingle && (
                                    <div className="mt-3 pt-2.5 border-t border-white/20 flex items-center justify-between text-xs text-amber-50">
                                        <span className="inline-flex items-center gap-1.5 font-medium">
                                            <Clock className="w-3.5 h-3.5" />
                                            <span>{firstSub.rangeText}</span>
                                        </span>
                                        <span className="inline-flex items-center gap-1.5 font-semibold">
                                            <User className="w-3.5 h-3.5" />
                                            <span>Bàn giao: {firstSub.closedByName}</span>
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* KPI tổng quan */}
                            <div className="px-6 pt-4 pb-3 bg-amber-50/40 border-b border-stone-200">
                                <div className="grid grid-cols-3 gap-3">
                                    <div className="bg-white rounded-xl border border-emerald-200 px-3.5 py-2.5">
                                        <div className="text-[11px] font-bold text-stone-500 uppercase">Tổng Nhập (+)</div>
                                        <div className="text-xl font-black text-emerald-600 mt-0.5">+{grandIn}</div>
                                    </div>
                                    <div className="bg-white rounded-xl border border-rose-200 px-3.5 py-2.5">
                                        <div className="text-[11px] font-bold text-stone-500 uppercase">Tổng Xuất (-)</div>
                                        <div className="text-xl font-black text-rose-600 mt-0.5">-{grandOut}</div>
                                    </div>
                                    <div className="bg-white rounded-xl border border-stone-200 px-3.5 py-2.5">
                                        <div className="text-[11px] font-bold text-stone-500 uppercase">Số đợt giao nhận</div>
                                        <div className="text-xl font-black text-stone-800 mt-0.5">{grandCount} đợt</div>
                                    </div>
                                </div>

                                {isSingle && firstSub.units.length > 0 && (
                                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                        <span className="text-[11px] font-bold text-stone-500 mr-1">Theo ĐVT:</span>
                                        {firstSub.units.map((u, idx) => (
                                            <span
                                                key={idx}
                                                className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-white border border-stone-200 rounded-lg px-2.5 py-0.5 text-stone-700"
                                            >
                                                <span>{u.unit}:</span>
                                                <span className="text-emerald-600">+{u.in_qty}</span>
                                                <span className="text-stone-300">/</span>
                                                <span className="text-rose-600">-{u.out_qty}</span>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Nội dung từng đợt chốt ca tạm */}
                            <div className="px-6 py-4 space-y-4">
                                {preparedSubShifts.map(item => (
                                    <div
                                        key={item.raw.id || item.subNum}
                                        className="rounded-xl border border-stone-200 overflow-hidden"
                                    >
                                        {!isSingle && (
                                            <div className="px-4 py-2.5 bg-amber-50/70 border-b border-stone-200 flex items-center justify-between gap-2">
                                                <div>
                                                    <div className="text-sm font-extrabold text-amber-800">{item.title}</div>
                                                    <div className="text-[11px] text-stone-500 flex items-center gap-2 mt-0.5">
                                                        <span>🕒 {item.rangeText}</span>
                                                        <span>•</span>
                                                        <span>👤 {item.closedByName}</span>
                                                    </div>
                                                </div>
                                                <div className="text-xs font-bold bg-white border border-stone-200 rounded-lg px-2.5 py-1 whitespace-nowrap">
                                                    <span className="text-emerald-600">+{item.totalIn}</span>
                                                    <span className="mx-1.5 text-stone-300">|</span>
                                                    <span className="text-rose-600">-{item.totalOut}</span>
                                                    <span className="mx-1.5 text-stone-300">|</span>
                                                    <span className="text-stone-700">{item.totalCount} đợt</span>
                                                </div>
                                            </div>
                                        )}

                                        {isSingle && (
                                            <div className="px-4 py-2 bg-stone-50 border-b border-stone-200 text-[11px] font-extrabold text-stone-500 uppercase tracking-wide">
                                                Hàng hóa giao nhận trong đợt #{item.subNum}
                                            </div>
                                        )}

                                        {item.products.length === 0 ? (
                                            <div className="px-4 py-4 text-xs text-stone-400 italic text-center">
                                                Không có phát sinh hàng hóa trong đợt này.
                                            </div>
                                        ) : (
                                            <table className="w-full text-left border-collapse text-xs">
                                                <thead>
                                                    <tr className="bg-stone-50/80 border-b border-stone-200 text-stone-500">
                                                        <th className="py-2 pl-3.5 pr-2 font-bold w-9 text-center">#</th>
                                                        <th className="py-2 pr-3 font-bold">Sản phẩm</th>
                                                        <th className="py-2 px-2 font-bold whitespace-nowrap">ĐVT</th>
                                                        <th className="py-2 px-2 font-bold text-right text-emerald-700 whitespace-nowrap">
                                                            Nhập (+)
                                                        </th>
                                                        <th className="py-2 px-2 font-bold text-right text-rose-700 whitespace-nowrap">
                                                            Xuất (-)
                                                        </th>
                                                        <th className="py-2 pl-2 pr-3.5 font-bold text-right whitespace-nowrap">
                                                            Số đợt
                                                        </th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {item.products.map((p, pIdx) => (
                                                        <tr
                                                            key={pIdx}
                                                            className={`border-b border-stone-100 ${
                                                                pIdx % 2 === 1 ? 'bg-stone-50/40' : 'bg-white'
                                                            }`}
                                                        >
                                                            <td className="py-2.5 pl-3.5 pr-2 text-center font-semibold text-stone-400 align-top">
                                                                {pIdx + 1}
                                                            </td>
                                                            <td className="py-2.5 pr-3 font-bold text-stone-800 leading-snug align-top">
                                                                {p.product_name}
                                                                {p.lot_code && !p.product_name.includes(`[Lô:`) && (
                                                                    <span className="ml-1.5 inline-flex px-1.5 py-0.5 rounded bg-violet-50 border border-violet-200 font-mono text-[10px] font-bold text-violet-700 align-middle">
                                                                        Lô: {p.lot_code}
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td className="py-2.5 px-2 text-stone-600 whitespace-nowrap align-top">
                                                                {p.unit || '-'}
                                                            </td>
                                                            <td
                                                                className={`py-2.5 px-2 text-right font-extrabold whitespace-nowrap align-top ${
                                                                    p.in_qty > 0 ? 'text-emerald-600' : 'text-stone-400'
                                                                }`}
                                                            >
                                                                +{p.in_qty}
                                                            </td>
                                                            <td
                                                                className={`py-2.5 px-2 text-right font-extrabold whitespace-nowrap align-top ${
                                                                    p.out_qty > 0 ? 'text-rose-600' : 'text-stone-400'
                                                                }`}
                                                            >
                                                                -{p.out_qty}
                                                            </td>
                                                            <td className="py-2.5 pl-2 pr-3.5 text-right text-stone-500 font-medium whitespace-nowrap align-top">
                                                                {p.count || 0} đợt
                                                            </td>
                                                        </tr>
                                                    ))}
                                                    <tr className="bg-amber-50/60 border-t border-stone-200 font-extrabold">
                                                        <td colSpan={3} className="py-2.5 pl-3.5 pr-3 text-stone-800 uppercase text-[11px]">
                                                            Tổng cộng đợt #{item.subNum}
                                                        </td>
                                                        <td className="py-2.5 px-2 text-right text-emerald-700 whitespace-nowrap">
                                                            +{item.totalIn}
                                                        </td>
                                                        <td className="py-2.5 px-2 text-right text-rose-700 whitespace-nowrap">
                                                            -{item.totalOut}
                                                        </td>
                                                        <td className="py-2.5 pl-2 pr-3.5 text-right text-stone-700 whitespace-nowrap">
                                                            {item.totalCount} đợt
                                                        </td>
                                                    </tr>
                                                </tbody>
                                            </table>
                                        )}

                                        {item.notes && (
                                            <div className="px-4 py-2 bg-stone-50 border-t border-stone-100 text-[11px] text-stone-600 italic">
                                                💬 Ghi chú: &ldquo;{item.notes}&rdquo;
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>

                            {/* Footer */}
                            <div className="px-6 py-3 bg-stone-50 border-t border-stone-200 flex items-center justify-between text-[11px] text-stone-500">
                                <span>
                                    {isSingle
                                        ? `Người bàn giao: ${firstSub.closedByName}`
                                        : `Tổng: Nhập +${grandIn} | Xuất -${grandOut} | ${grandCount} đợt`}
                                </span>
                                <span>Xuất phiếu lúc: {exportedAtText}</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}
