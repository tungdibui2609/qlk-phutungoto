'use client'

import React, { useState, useEffect, useMemo, useRef } from 'react'
import { matchSearch, calculateSearchScore } from '@/lib/searchUtils'
import { useScannerTheme } from '../ScannerThemeContext'
import {
  X,
  Check,
  Plus,
  Trash2,
  Camera,
  Image as ImageIcon,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Briefcase,
  Package,
  Layers,
  Eye,
  RotateCcw,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Scale,
  Moon,
  Clock,
  Edit2,
  MessageSquare,
  ArrowDownCircle,
  ArrowUpCircle,
  Search,
  WifiOff,
  Users,
  RefreshCw,
} from 'lucide-react'
import {
  DeliveryShift,
  DeliveryJobTemplate,
  OrderTypeOption,
  ShiftProductItem,
  JournalRecord,
  SubShiftRecord,
  ReconcileEntry,
  InterimCloseStatus,
  ConfirmInterimCloseResult,
  extractCleanUserNote,
  extractLotCodeFromNotes,
  aggregateShiftsProducts,
  aggregateShiftsUnits,
  getShiftJournals,
  syncOperationsOfflineQueue,
  getInterimCloseStatus,
  confirmInterimClose,
  cancelMyInterimClose,
  getSubShifts,
  reopenDeliveryShift,
  deleteDeliveryShift,
  normalizeViText,
} from './operationsService'
import type { QuickSnapItem } from './quickSnapStore'
import {
  PickedOperationPhoto,
  OperationImageRecord,
  capturePhotoWithCamera,
  pickPhotosFromLibrary,
  uploadOperationImages,
  getShiftOperationImages,
  deleteOperationImage,
  getOperationImageDisplayUrl,
} from './operationImagesService'

function formatDateTime(isoString?: string | null): string {
  if (!isoString) return '-'
  try {
    const d = new Date(isoString)
    if (isNaN(d.getTime())) return isoString
    const time = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false })
    const date = d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
    return `${time} ${date}`
  } catch {
    return isoString
  }
}

export function isOvernightShift(s?: DeliveryShift | null): boolean {
  if (!s?.opened_at || !s?.closed_at) return false
  try {
    return new Date(s.opened_at).toDateString() !== new Date(s.closed_at).toDateString()
  } catch {
    return false
  }
}

// ── 1. OPERATION NUMBER PAD MODAL ─────────────────────────────
export function OperationNumberPadModal({
  visible,
  product,
  unit,
  availableUnits = [],
  systemCode,
  jobName,
  userName,
  onClose,
  onConfirm,
}: {
  visible: boolean
  product: ShiftProductItem | null
  unit: string
  availableUnits?: string[]
  systemCode?: string
  jobName?: string | null
  userName?: string | null
  onClose: () => void
  onConfirm: (data: {
    direction: 'in' | 'out'
    quantity: number
    unit: string
    notes: string
    photos?: PickedOperationPhoto[]
  }) => Promise<void>
}) {
  const { isDark } = useScannerTheme()
  const [valueStr, setValueStr] = useState<string>('')
  const [selectedUnit, setSelectedUnit] = useState<string>(unit || '')
  const [notes, setNotes] = useState<string>('')
  const [showNotes, setShowNotes] = useState(false)
  const [photos, setPhotos] = useState<PickedOperationPhoto[]>([])
  const [submittingDir, setSubmittingDir] = useState<'in' | 'out' | null>(null)

  const unitsList = useMemo(() => {
    const raw =
      availableUnits.length > 0
        ? availableUnits
        : product?.units && product.units.length > 0
          ? product.units
          : [unit, product?.defaultUnit, product?.unit].filter((u): u is string => Boolean(u && u.trim()))
    const unique = Array.from(new Set(raw.map(u => u.trim()).filter(Boolean)))
    return unique.sort((a, b) => {
      const aBox = a.toLowerCase().includes('thùng') ? 0 : 1
      const bBox = b.toLowerCase().includes('thùng') ? 0 : 1
      return aBox - bBox
    })
  }, [availableUnits, product, unit])

  const productId = product?.id || null
  const initUnitRef = useRef({ unit, unitsList, product })
  initUnitRef.current = { unit, unitsList, product }

  // Chỉ reset khi MỞ modal hoặc ĐỔI sản phẩm, không reset khi parent re-render (chụp ảnh / chọn thư viện / realtime)
  useEffect(() => {
    if (!visible || !productId) return
    const { unit: u, unitsList: uList, product: p } = initUnitRef.current
    setValueStr('')
    setSelectedUnit(u || uList[0] || p?.defaultUnit || p?.unit || '')
    setNotes('')
    setShowNotes(false)
    setPhotos([])
    setSubmittingDir(null)
  }, [visible, productId])

  const parsedQty = useMemo(() => {
    const n = parseFloat(valueStr)
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0
  }, [valueStr])

  if (!visible || !product) return null

  const handleKey = (key: string) => {
    if (key === 'BS') {
      setValueStr(prev => prev.slice(0, -1))
      return
    }
    if (key === '.') {
      setValueStr(prev => {
        if (prev.includes('.')) return prev
        return prev ? prev + '.' : '0.'
      })
      return
    }
    setValueStr(prev => {
      if (prev === '0') return key
      if (prev.includes('.')) {
        const dec = prev.split('.')[1] || ''
        if (dec.length >= 2) return prev
      }
      if (prev.length >= 9) return prev
      return prev + key
    })
  }

  const handleQuickAdd = (delta: number) => {
    setValueStr(prev => {
      const cur = parseFloat(prev || '0') || 0
      const next = Math.round((cur + delta) * 100) / 100
      return String(next)
    })
  }

  const wmMeta = {
    systemCode,
    jobName,
    itemName: product.name,
    quantity: parsedQty > 0 ? parsedQty : null,
    unit: selectedUnit,
    direction: 'in' as const,
    userName,
  }

  const handleCamera = async () => {
    const p = await capturePhotoWithCamera(wmMeta)
    if (p) setPhotos(prev => [...prev, p])
  }

  const handleLibrary = async () => {
    const picked = await pickPhotosFromLibrary(6, wmMeta)
    if (picked.length > 0) setPhotos(prev => [...prev, ...picked])
  }

  const handleSubmit = async (dir: 'in' | 'out') => {
    if (parsedQty <= 0 || submittingDir !== null) return
    setSubmittingDir(dir)
    try {
      await onConfirm({
        direction: dir,
        quantity: parsedQty,
        unit: selectedUnit,
        notes: notes.trim(),
        photos: photos.length > 0 ? photos : undefined,
      })
      onClose()
    } finally {
      setSubmittingDir(null)
    }
  }

  const keypadRows = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['.', '0', 'BS'],
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:p-4">
      <div
        className={`w-full max-w-md border-t sm:border rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[92vh] shadow-2xl ${
          isDark
            ? 'bg-[#0f172a] border-slate-700'
            : 'bg-white border-slate-200'
        }`}
      >
        {/* Header */}
        <div
          className={`flex items-start justify-between px-4 py-3 border-b gap-2 ${
            isDark
              ? 'bg-[#1e293b] border-slate-700'
              : 'bg-slate-50/90 border-slate-200'
          }`}
        >
          <div className="min-w-0 flex-1">
            <div
              className={`text-sm font-extrabold line-clamp-2 leading-snug ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              {product.name}
            </div>
            <div className="flex items-center flex-wrap gap-1.5 mt-1">
              {product.sku && (
                <span className={`text-[11px] font-bold ${isDark ? 'text-indigo-400' : 'text-indigo-600'}`}>
                  SKU: {product.sku}
                </span>
              )}
              {product.aliases && (
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                    isDark
                      ? 'bg-amber-500/20 border-amber-500/30 text-amber-300'
                      : 'bg-amber-50 border-amber-200 text-amber-700'
                  }`}
                >
                  {product.aliases}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition ${
              isDark
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                : 'bg-slate-200/80 hover:bg-slate-200 text-slate-600'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 overflow-y-auto overscroll-contain space-y-2.5">
          {/* Chọn ĐVT (Đơn vị tính thực tế của sản phẩm) */}
          <div className="flex items-center gap-2">
            <span className={`text-[11px] font-extrabold shrink-0 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              ĐVT:
            </span>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar flex-1">
              {unitsList.map(u => {
                const active = selectedUnit === u
                return (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setSelectedUnit(u)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap border transition ${
                      active
                        ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm'
                        : isDark
                        ? 'bg-[#1e293b] border-slate-700 text-slate-300 hover:border-slate-500'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {u}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Màn hình hiển thị số lượng */}
          <div
            className={`rounded-2xl px-4 py-2.5 border-2 flex items-center justify-between gap-2 ${
              isDark
                ? 'bg-[#1e293b] border-indigo-500/60'
                : 'bg-indigo-50/70 border-indigo-200'
            }`}
          >
            <span className={`text-xs font-bold shrink-0 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Số lượng:
            </span>
            <div className="flex items-baseline gap-1.5 min-w-0 justify-end">
              <span
                className={`text-3xl font-black tracking-tight truncate ${
                  !valueStr
                    ? isDark ? 'text-slate-500' : 'text-slate-400'
                    : isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                {valueStr || '0'}
              </span>
              {selectedUnit && (
                <span className={`text-xs font-extrabold shrink-0 ${isDark ? 'text-indigo-300' : 'text-indigo-600'}`}>
                  {selectedUnit}
                </span>
              )}
            </div>
          </div>

          {/* Hàng cộng nhanh + nút ghi chú */}
          <div className="flex items-center gap-1.5">
            {[1, 5, 10, 20, 50].map(delta => (
              <button
                key={delta}
                type="button"
                onClick={() => handleQuickAdd(delta)}
                className={`flex-1 py-2 rounded-xl active:scale-95 border font-extrabold text-xs transition ${
                  isDark
                    ? 'bg-[#1e293b] hover:bg-slate-800 border-slate-700 text-indigo-300'
                    : 'bg-indigo-50/60 hover:bg-indigo-100 border-indigo-200/80 text-indigo-700'
                }`}
              >
                +{delta}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowNotes(prev => !prev)}
              title="Ghi chú"
              className={`px-3 py-2 rounded-xl border flex items-center justify-center transition relative ${
                showNotes || notes.trim()
                  ? isDark
                    ? 'bg-indigo-600/20 border-indigo-400 text-indigo-300'
                    : 'bg-indigo-100 border-indigo-400 text-indigo-700'
                  : isDark
                  ? 'bg-[#1e293b] border-slate-700 text-slate-400 hover:text-slate-200'
                  : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              {notes.trim() && (
                <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-400" />
              )}
            </button>
          </div>

          {/* Ô ghi chú thu gọn */}
          {showNotes && (
            <input
              type="text"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Nhập ghi chú đợt nhập/xuất..."
              autoFocus
              className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none ${
                isDark
                  ? 'bg-[#1e293b] border-indigo-500/50 text-white placeholder-slate-500 focus:border-indigo-400'
                  : 'bg-white border-indigo-300 text-slate-900 placeholder-slate-400 focus:border-indigo-500'
              }`}
            />
          )}

          {/* Chụp ảnh / Thư viện */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCamera}
                className={`flex-1 py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-[0.98] ${
                  isDark
                    ? 'bg-sky-900/30 hover:bg-sky-900/40 border-sky-500/40 text-sky-300'
                    : 'bg-sky-50 hover:bg-sky-100 border-sky-200 text-sky-700'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Chụp ảnh</span>
              </button>
              <button
                type="button"
                onClick={handleLibrary}
                className={`flex-1 py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-[0.98] ${
                  isDark
                    ? 'bg-indigo-900/30 hover:bg-indigo-900/40 border-indigo-500/40 text-indigo-300'
                    : 'bg-indigo-50 hover:bg-indigo-100 border-indigo-200 text-indigo-700'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>Thư viện ({photos.length})</span>
              </button>
            </div>

            {photos.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto py-1">
                {photos.map((p, idx) => (
                  <div key={idx} className={`relative w-12 h-12 rounded-lg overflow-hidden border shrink-0 ${isDark ? 'border-slate-600' : 'border-slate-200'}`}>
                    <img src={p.dataUrl} alt="proof" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setPhotos(prev => prev.filter((_, i) => i !== idx))}
                      className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/80 text-white flex items-center justify-center"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Bàn phím số 3x4 */}
          <div className={`grid grid-cols-3 gap-2 p-2 rounded-2xl ${isDark ? 'bg-slate-900/60' : 'bg-slate-100/90 border border-slate-200/70'}`}>
            {keypadRows.flat().map(k => (
              <button
                key={k}
                type="button"
                onClick={() => handleKey(k)}
                className={`h-12 rounded-xl font-extrabold text-lg flex items-center justify-center active:scale-95 transition ${
                  k === 'BS'
                    ? isDark
                      ? 'bg-rose-950/60 text-rose-300 border border-rose-800/60 hover:bg-rose-950'
                      : 'bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 shadow-2xs'
                    : isDark
                    ? 'bg-[#1e293b] text-white border border-slate-700 hover:bg-slate-800'
                    : 'bg-white text-slate-900 border border-slate-200/90 hover:bg-slate-50 shadow-2xs'
                }`}
              >
                {k === 'BS' ? '⌫' : k}
              </button>
            ))}
          </div>

          {/* 2 nút hành động lớn ở đáy: NHẬP KHO (+) / XUẤT KHO (-) */}
          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <button
              type="button"
              disabled={parsedQty <= 0 || submittingDir !== null}
              onClick={() => handleSubmit('in')}
              className={`py-3 rounded-xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition ${
                parsedQty <= 0 || submittingDir !== null
                  ? isDark
                    ? 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                    : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                  : 'bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white shadow-md shadow-emerald-600/25'
              }`}
            >
              {submittingDir === 'in' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowDownCircle className="w-4 h-4" />
              )}
              <span>NHẬP KHO (+)</span>
            </button>

            <button
              type="button"
              disabled={parsedQty <= 0 || submittingDir !== null}
              onClick={() => handleSubmit('out')}
              className={`py-3 rounded-xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition ${
                parsedQty <= 0 || submittingDir !== null
                  ? isDark
                    ? 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                    : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                  : 'bg-rose-600 hover:bg-rose-500 active:scale-[0.98] text-white shadow-md shadow-rose-600/25'
              }`}
            >
              {submittingDir === 'out' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowUpCircle className="w-4 h-4" />
              )}
              <span>XUẤT KHO (-)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── 2. OPEN JOB MODAL ─────────────────────────────────────────
export function OpenJobModal({
  visible,
  templates,
  orderTypes = [],
  onClose,
  onConfirm,
}: {
  visible: boolean
  templates: DeliveryJobTemplate[]
  orderTypes?: OrderTypeOption[]
  onClose: () => void
  onConfirm: (data: {
    jobName: string
    notes: string
    templateId: string | null
    defaultProducts: ShiftProductItem[]
    orderTypeId?: string | null
    orderTypeName?: string | null
    orderTypeCode?: string | null
  }) => Promise<void>
}) {
  const [jobName, setJobName] = useState('')
  const [notes, setNotes] = useState('')
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null)
  const [selectedOrderTypeId, setSelectedOrderTypeId] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!visible) return
    setJobName('')
    setNotes('')
    setSelectedTemplateId(null)
    setSelectedOrderTypeId(null)
    setSubmitting(false)
  }, [visible])

  if (!visible) return null

  const handleSelectTemplate = (tpl: DeliveryJobTemplate) => {
    setSelectedTemplateId(tpl.id)
    setJobName(tpl.name)
    const tplNote = tpl.notes || tpl.description
    if (tplNote && !notes) setNotes(tplNote)
  }

  const handleSubmit = async () => {
    if (!jobName.trim() || submitting) return
    setSubmitting(true)
    try {
      const tpl = templates.find(t => t.id === selectedTemplateId)
      const ot = orderTypes.find(o => o.id === selectedOrderTypeId)
      await onConfirm({
        jobName: jobName.trim(),
        notes: notes.trim(),
        templateId: selectedTemplateId,
        defaultProducts: Array.isArray(tpl?.default_products) ? tpl!.default_products! : [],
        orderTypeId: ot?.id || null,
        orderTypeName: ot?.name || null,
        orderTypeCode: ot?.code || null,
      })
      onClose()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-md bg-[#0f172a] border border-slate-700 rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-4 py-3 bg-[#1e293b] border-b border-slate-700">
          <div className="flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-indigo-400" />
            <span className="text-sm font-extrabold text-white">Tạo Công Việc Mới</span>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto overscroll-contain space-y-3">
          {templates.length > 0 && (
            <div>
              <div className="text-[11px] font-bold text-slate-400 uppercase mb-1.5">
                Chọn nhanh từ Mẫu Công Việc:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {templates.map(tpl => {
                  const active = selectedTemplateId === tpl.id
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleSelectTemplate(tpl)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition ${
                        active
                          ? 'bg-indigo-600 border-indigo-400 text-white'
                          : 'bg-[#1e293b] border-slate-700 text-slate-300'
                      }`}
                    >
                      {tpl.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
              Tên công việc / Ca làm việc *
            </label>
            <input
              type="text"
              value={jobName}
              onChange={e => setJobName(e.target.value)}
              placeholder="VD: Xuất cont 40ft đi Cảng Cát Lái..."
              className="w-full px-3 py-2.5 rounded-xl bg-[#1e293b] border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {orderTypes.length > 0 && (
            <div>
              <div className="text-[11px] font-bold text-slate-400 uppercase mb-1.5">
                Loại phiếu kế toán (Tùy chọn):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {orderTypes.map(ot => {
                  const active = selectedOrderTypeId === ot.id
                  return (
                    <button
                      key={ot.id}
                      type="button"
                      onClick={() => setSelectedOrderTypeId(active ? null : ot.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition ${
                        active
                          ? 'bg-emerald-600 border-emerald-400 text-white'
                          : 'bg-[#1e293b] border-slate-700 text-slate-300'
                      }`}
                    >
                      {ot.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
              Ghi chú công việc
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Ghi chú biển số xe, số niêm chì, tổ bốc xếp..."
              className="w-full px-3 py-2 rounded-xl bg-[#1e293b] border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={!jobName.trim() || submitting}
              onClick={handleSubmit}
              className="flex-2 py-2.5 px-4 rounded-xl bg-indigo-600 disabled:bg-slate-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Bắt Đầu Công Việc</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── 3. CLOSE JOB MODAL ────────────────────────────────────────
export function CloseJobModal({
  visible,
  shift,
  journals,
  orderTypes = [],
  onClose,
  onConfirm,
}: {
  visible: boolean
  shift: DeliveryShift | null
  journals: JournalRecord[]
  orderTypes?: OrderTypeOption[]
  onClose: () => void
  onConfirm: (data: {
    notes: string
    orderTypeId?: string | null
    orderTypeName?: string | null
    orderTypeCode?: string | null
  }) => Promise<void>
}) {
  const [notes, setNotes] = useState('')
  const [selectedOrderTypeId, setSelectedOrderTypeId] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!visible || !shift) return
    setNotes('')
    setSelectedOrderTypeId(shift.summary_data?.order_type_id || null)
    setSubmitting(false)
  }, [visible, shift])

  if (!visible || !shift) return null

  const totalIn = journals
    .filter(j => j.direction === 'in')
    .reduce((acc, j) => acc + (Number(j.quantity_sent) || 0), 0)
  const totalOut = journals
    .filter(j => j.direction === 'out')
    .reduce((acc, j) => acc + (Number(j.quantity_sent) || 0), 0)

  const handleSubmit = async () => {
    if (submitting) return
    setSubmitting(true)
    try {
      const ot = orderTypes.find(o => o.id === selectedOrderTypeId)
      await onConfirm({
        notes: notes.trim(),
        orderTypeId: ot?.id ?? shift.summary_data?.order_type_id ?? null,
        orderTypeName: ot?.name ?? shift.summary_data?.order_type_name ?? null,
        orderTypeCode: ot?.code ?? shift.summary_data?.order_type_code ?? null,
      })
      onClose()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-md bg-[#0f172a] border border-slate-700 rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-4 py-3 bg-[#1e293b] border-b border-slate-700">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-rose-400" />
            <span className="text-sm font-extrabold text-white">Hoàn Thành &amp; Đóng Công Việc</span>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto overscroll-contain space-y-3">
          <div className="p-3 rounded-xl bg-[#1e293b] border border-slate-700 space-y-1">
            <div className="text-xs font-extrabold text-white">
              {shift.summary_data?.job_name || shift.notes || 'Công việc'}
            </div>
            <div className="text-[11px] text-slate-400">
              Tổng số đợt ghi nhận: <b className="text-white">{journals.length} đợt</b> • Nhập:{' '}
              <b className="text-emerald-400">+{Number(totalIn.toFixed(2))}</b> • Xuất:{' '}
              <b className="text-rose-400">-{Number(totalOut.toFixed(2))}</b>
            </div>
          </div>

          {orderTypes.length > 0 && (
            <div>
              <div className="text-[11px] font-bold text-slate-400 uppercase mb-1.5">
                Loại phiếu kế toán:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {orderTypes.map(ot => {
                  const active = selectedOrderTypeId === ot.id
                  return (
                    <button
                      key={ot.id}
                      type="button"
                      onClick={() => setSelectedOrderTypeId(active ? null : ot.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition ${
                        active
                          ? 'bg-emerald-600 border-emerald-400 text-white'
                          : 'bg-[#1e293b] border-slate-700 text-slate-300'
                      }`}
                    >
                      {ot.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
              Ghi chú chốt công việc (Tùy chọn)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Nhập ghi chú tổng kết ca / bàn giao..."
              className="w-full px-3 py-2 rounded-xl bg-[#1e293b] border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-500"
            />
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
            >
              Quay lại
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              className="flex-2 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Xác Nhận Hoàn Thành</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── 4. INTERIM CLOSE MODAL (CHỐT CA TẠM ĐA NGƯỜI DÙNG - BẮT BUỘC CÓ MẠNG) ──
export function InterimCloseModal({
  visible,
  shift,
  user,
  currentJournals,
  subShiftNumber,
  onClose,
  onCompleted,
  onSyncedReload,
}: {
  visible: boolean
  shift: DeliveryShift | null
  user: any
  currentJournals: JournalRecord[]
  subShiftNumber: number
  onClose: () => void
  onCompleted: (result: ConfirmInterimCloseResult) => Promise<void>
  onSyncedReload?: () => Promise<void>
}) {
  const [notes, setNotes] = useState('')
  const [loadingStatus, setLoadingStatus] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [offlineError, setOfflineError] = useState<string | null>(null)
  const [status, setStatus] = useState<InterimCloseStatus | null>(null)
  const [keepWaiting, setKeepWaiting] = useState(false)
  const [confirmForceMode, setConfirmForceMode] = useState(false)

  const currentUserId = user?.id ? String(user.id) : ''
  const currentUserName = (user?.full_name || user?.email || '').trim().toLowerCase()

  const loadStatusOnline = async () => {
    if (!shift) return
    setLoadingStatus(true)
    setOfflineError(null)
    setConfirmForceMode(false)
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('OFFLINE_REQUIRED')
      }
      // Đồng bộ toàn bộ hàng đợi offline của máy này lên server trước
      const syncRes = await syncOperationsOfflineQueue()
      if (syncRes.remainingCount > 0) {
        throw new Error('OFFLINE_SYNC_INCOMPLETE')
      }
      const st = await getInterimCloseStatus(shift.id)
      setStatus(st)
      if (onSyncedReload) {
        await onSyncedReload()
      }
    } catch (err: any) {
      const msg = String(err?.message || err || '')
      if (msg === 'OFFLINE_REQUIRED') {
        setOfflineError(
          'Chốt ca tạm BẮT BUỘC phải có kết nối mạng để đồng bộ số liệu và kiểm tra người làm chung. Vui lòng bật Wifi / 4G rồi bấm "Kiểm tra lại".'
        )
      } else if (msg === 'OFFLINE_SYNC_INCOMPLETE') {
        setOfflineError(
          'Còn số liệu ngoại tuyến chưa đẩy lên được máy chủ do mất mạng. Vui lòng ra khu vực có sóng ổn định rồi thử lại.'
        )
      } else if (msg === 'OFFLINE_SHIFT_UNSYNCED') {
        setOfflineError(
          'Công việc này được mở lúc mất mạng và chưa đồng bộ lên máy chủ. Vui lòng bật mạng để đồng bộ trước khi chốt tạm.'
        )
      } else {
        setOfflineError(`Không thể kết nối máy chủ: ${msg}`)
      }
      setStatus(null)
    } finally {
      setLoadingStatus(false)
    }
  }

  useEffect(() => {
    if (!visible || !shift) return
    setNotes('')
    setSubmitting(false)
    setKeepWaiting(false)
    setConfirmForceMode(false)
    void loadStatusOnline()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, shift?.id])

  if (!visible || !shift) return null

  const effectiveSubNumber = status?.next_sub_shift_number ?? subShiftNumber
  const effectiveBatchCount = status?.current_batch_count ?? currentJournals.length
  const participants = status?.participants || []
  const confirmedUsers = status?.confirmed_users || []
  const missingUsers = status?.missing_users || []

  const isUserConfirmed = (uid?: string | null, uname?: string | null) => {
    const cleanUid = uid ? String(uid) : ''
    const cleanName = (uname || '').trim().toLowerCase()
    return confirmedUsers.some(c => {
      if (cleanUid && c.user_id) return String(c.user_id) === cleanUid
      return cleanName && (c.user_name || '').trim().toLowerCase() === cleanName
    })
  }

  const iHaveConfirmed = isUserConfirmed(currentUserId, currentUserName)
  const otherMissingNames = missingUsers
    .filter(m => {
      if (currentUserId && m.user_id) return String(m.user_id) !== currentUserId
      return (m.user_name || '').trim().toLowerCase() !== currentUserName
    })
    .map(m => m.user_name)

  const handleConfirmAction = async (forceFinalize = false) => {
    if (submitting || loadingStatus) return
    setSubmitting(true)
    setOfflineError(null)
    try {
      const result = await confirmInterimClose({
        shift,
        user,
        notes: notes.trim(),
        forceFinalize,
        keepWaiting: !forceFinalize && keepWaiting,
      })
      await onCompleted(result)
      if (result.status === 'finalized') {
        onClose()
      } else {
        // Giữ modal mở hoặc tải lại trạng thái để người dùng thấy rõ "Bạn đã chốt - đang đợi ai"
        const st = await getInterimCloseStatus(shift.id)
        setStatus(st)
        setConfirmForceMode(false)
      }
    } catch (err: any) {
      const msg = String(err?.message || err || '')
      if (msg === 'OFFLINE_REQUIRED' || msg === 'OFFLINE_SYNC_INCOMPLETE') {
        setOfflineError(
          'Mất kết nối mạng trong lúc chốt ca tạm! Vui lòng mở Wifi / 4G và bấm Thử lại.'
        )
      } else {
        setOfflineError(`Lỗi chốt ca tạm: ${msg}`)
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleCancelMyConfirm = async () => {
    if (submitting) return
    setSubmitting(true)
    try {
      await cancelMyInterimClose(shift.id, user)
      await loadStatusOnline()
    } catch (err: any) {
      setOfflineError(`Không thể rút xác nhận: ${err?.message || err}`)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-md max-h-[88dvh] bg-[#0f172a] border border-slate-700 rounded-2xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 bg-[#1e293b] border-b border-slate-700">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-400" />
            <span className="text-sm font-extrabold text-white">
              Chốt Ca Tạm (Đợt #{effectiveSubNumber})
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void loadStatusOnline()}
              disabled={loadingStatus}
              title="Tải lại trạng thái từ máy chủ"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/60"
            >
              <RefreshCw className={`w-4 h-4 ${loadingStatus ? 'animate-spin text-amber-400' : ''}`} />
            </button>
            <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          {loadingStatus && !status && (
            <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700 flex items-center gap-3 text-xs text-slate-200">
              <Loader2 className="w-4 h-4 animate-spin text-amber-400 shrink-0" />
              <span>Đang kiểm tra mạng, đồng bộ số liệu của bạn và tải số liệu mọi người...</span>
            </div>
          )}

          {offlineError && (
            <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 space-y-2">
              <div className="flex items-start gap-2 text-xs text-rose-200 font-semibold">
                <WifiOff className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{offlineError}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadStatusOnline()}
                disabled={loadingStatus}
                className="w-full py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
                <span>Kiểm Tra Lại Mạng & Đồng Bộ</span>
              </button>
            </div>
          )}

          {status && !offlineError && (
            <>
              {/* Tổng quan số người & số lượt nhập/xuất */}
              <div className="p-3 rounded-xl bg-slate-800/80 border border-slate-700 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-extrabold text-amber-300">
                    <Users className="w-4 h-4" />
                    Người tham gia công việc: {status.total_participants} người
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 text-[11px] font-bold">
                    Đã chốt {status.confirmed_count}/{status.total_participants}
                  </span>
                </div>
                <div className="text-[11px] text-slate-300">
                  Tổng số liệu đợt #{effectiveSubNumber} (đã gộp từ mọi người):{' '}
                  <b className="text-white">{effectiveBatchCount} lượt nhập/xuất</b>
                </div>

                {/* Danh sách chi tiết từng người */}
                <div className="space-y-1.5 pt-1">
                  {participants.map((p, idx) => {
                    const done = isUserConfirmed(p.user_id, p.user_name)
                    const isMe =
                      (currentUserId && p.user_id && String(p.user_id) === currentUserId) ||
                      (currentUserName && (p.user_name || '').trim().toLowerCase() === currentUserName)
                    const uKey = p.user_id || (p.user_name || '').trim().toLowerCase()
                    const uCount = status.per_user_counts?.[uKey] || 0
                    return (
                      <div
                        key={`${p.user_id || p.user_name}_${idx}`}
                        className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between text-xs ${
                          done
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                            : 'bg-slate-900/70 border-slate-700 text-slate-200'
                        }`}
                      >
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span className="font-bold truncate">
                            {p.user_name}
                            {isMe ? ' (Bạn)' : ''}
                          </span>
                          <span className="text-[10px] text-slate-400 shrink-0">
                            • {uCount} lượt
                          </span>
                        </div>
                        <span
                          className={`text-[11px] font-extrabold shrink-0 ${
                            done ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {done ? '✅ Đã chốt' : '⏳ Chưa chốt'}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Thông báo trạng thái chờ nếu mình đã chốt */}
              {iHaveConfirmed ? (
                <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 space-y-1.5 text-xs">
                  <div className="font-extrabold text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Bạn đã xác nhận chốt ca tạm Đợt #{effectiveSubNumber}!</span>
                  </div>
                  {missingUsers.length > 0 ? (
                    <div className="text-amber-200">
                      ⏳ Đang chờ{' '}
                      <b>{missingUsers.map(m => m.user_name).join(', ')}</b> mở mạng và bấm Chốt ca tạm để hoàn tất đợt này.
                    </div>
                  ) : (
                    <div className="text-amber-200">
                      ⏳ Đang giữ trạng thái chờ đồng nghiệp khác mở mạng vào chốt cùng đợt #{effectiveSubNumber}.
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {otherMissingNames.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
                      Sau khi bạn bấm chốt, hệ thống sẽ ghi nhận phần của bạn và chờ:{' '}
                      <b>{otherMissingNames.join(', ')}</b> chốt tiếp.
                    </div>
                  )}

                  {status.total_participants <= 1 && (
                    <label className="flex items-start gap-2 p-2.5 rounded-xl bg-slate-800/70 border border-slate-700 cursor-pointer text-xs text-slate-200">
                      <input
                        type="checkbox"
                        checked={keepWaiting}
                        onChange={e => setKeepWaiting(e.target.checked)}
                        className="mt-0.5 accent-amber-500"
                      />
                      <span>
                        <b>Đợi thêm đồng nghiệp trong kho</b> (nếu có người làm chung nhưng máy họ chưa bật mạng để đồng bộ)
                      </span>
                    </label>
                  )}

                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
                      Ghi chú đợt chốt tạm (Người bàn giao / Ca nhận...)
                    </label>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={e => setNotes(e.target.value)}
                      placeholder="VD: Chốt giao ca sáng cho ca chiều..."
                      className="w-full px-3 py-2 rounded-xl bg-[#1e293b] border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </>
              )}

              {/* Các nút hành động */}
              {iHaveConfirmed ? (
                <div className="space-y-2 pt-1">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCancelMyConfirm()}
                      disabled={submitting}
                      className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
                    >
                      Rút xác nhận
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
                    >
                      Đóng (Tiếp tục đợi)
                    </button>
                  </div>

                  {!confirmForceMode ? (
                    <button
                      type="button"
                      onClick={() => setConfirmForceMode(true)}
                      className="w-full py-2 rounded-xl border border-amber-500/40 text-amber-300 hover:bg-amber-500/10 text-[11px] font-bold"
                    >
                      Chốt hoàn tất ngay (không đợi người chưa chốt)
                    </button>
                  ) : (
                    <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 space-y-2">
                      <div className="text-[11px] text-amber-200">
                        Xác nhận hoàn tất Đợt #{effectiveSubNumber} ngay bây giờ với toàn bộ số liệu đã có trên máy chủ?
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmForceMode(false)}
                          className="flex-1 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold"
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleConfirmAction(true)}
                          className="flex-1 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-extrabold flex items-center justify-center gap-1"
                        >
                          {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Xác nhận chốt luôn</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={submitting || loadingStatus}
                    onClick={() => void handleConfirmAction(false)}
                    className="flex-2 py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:bg-slate-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {otherMissingNames.length > 0 || keepWaiting
                        ? `Xác Nhận Chốt (${status.confirmed_count + 1}/${Math.max(status.total_participants, 1)})`
                        : `Hoàn Tất Chốt Đợt #${effectiveSubNumber}`}
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function formatDateTimeLocalSec(iso?: string | Date | null): string {
  const d = iso ? new Date(iso) : new Date()
  if (isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function toMsSafe(s?: string | null): number {
  if (!s) return 0
  const t = new Date(s).getTime()
  return isNaN(t) ? 0 : t
}

export function computeScannerTargetTimeForSubShift(
  subShifts: SubShiftRecord[],
  targetId: string | 'current'
): string {
  if (!subShifts || subShifts.length === 0 || targetId === 'current') {
    const latest = subShifts && subShifts.length > 0 ? subShifts[subShifts.length - 1] : null
    const nowMs = Date.now()
    if (latest?.to_time) {
      const latestMs = toMsSafe(latest.to_time)
      if (latestMs > 0 && nowMs <= latestMs) {
        return formatDateTimeLocalSec(new Date(latestMs + 60_000))
      }
    }
    return formatDateTimeLocalSec(new Date(nowMs))
  }
  const idx = subShifts.findIndex(s => s.id === targetId)
  if (idx < 0) return formatDateTimeLocalSec(new Date())
  const ss = subShifts[idx]
  const lowerMs = toMsSafe(idx > 0 ? subShifts[idx - 1]?.to_time : ss.from_time)
  const upperMs = toMsSafe(ss.to_time)
  if (!upperMs) return formatDateTimeLocalSec(new Date())
  if (!lowerMs || upperMs <= lowerMs) return formatDateTimeLocalSec(new Date(upperMs))
  const chosen = upperMs - lowerMs >= 2000 ? upperMs - 1000 : upperMs
  return formatDateTimeLocalSec(new Date(chosen))
}

function resolveScannerSubShiftForTime(
  subShifts: SubShiftRecord[],
  localStr: string
): { kind: 'none' | 'current' | 'sub' | 'before_first'; subShift?: SubShiftRecord } {
  if (!subShifts || subShifts.length === 0) return { kind: 'none' }
  if (!localStr) return { kind: 'current' }
  const ms = new Date(localStr).getTime()
  if (isNaN(ms)) return { kind: 'current' }
  for (let i = 0; i < subShifts.length; i++) {
    const ss = subShifts[i]
    const toMs = toMsSafe(ss.to_time)
    const inRange =
      i === 0
        ? ms >= toMsSafe(ss.from_time) && ms <= toMs
        : ms > toMsSafe(subShifts[i - 1]?.to_time) && ms <= toMs
    if (inRange) return { kind: 'sub', subShift: ss }
  }
  const latest = subShifts[subShifts.length - 1]
  if (ms > toMsSafe(latest.to_time)) return { kind: 'current' }
  return { kind: 'before_first', subShift: subShifts[0] }
}

// ── 5. EDIT / ADD JOURNAL MODAL ───────────────────────────────
export function EditJournalModal({
  visible,
  mode = 'edit',
  journal,
  initialSubShiftId,
  initialLotCode,
  enableLotTracking = false,
  suggestedLotCodes = [],
  subShifts = [],
  pinnedProducts = [],
  allProducts = [],
  availableUnits = [],
  onClose,
  onSave,
}: {
  visible: boolean
  mode?: 'edit' | 'add'
  journal: JournalRecord | null
  initialSubShiftId?: string | 'current' | null
  initialLotCode?: string
  enableLotTracking?: boolean
  suggestedLotCodes?: string[]
  subShifts?: SubShiftRecord[]
  pinnedProducts?: ShiftProductItem[]
  allProducts?: ShiftProductItem[]
  availableUnits?: string[]
  onClose: () => void
  onSave: (data: {
    mode: 'edit' | 'add'
    journalId?: string
    itemName: string
    productId?: string
    productSku?: string
    lotCode?: string
    sentAt: string
    quantity: number
    unit: string
    direction: 'in' | 'out'
    userNote: string
  }) => Promise<void>
}) {
  const [itemName, setItemName] = useState('')
  const [selectedProd, setSelectedProd] = useState<ShiftProductItem | null>(null)
  const [productSearch, setProductSearch] = useState('')
  const [showPicker, setShowPicker] = useState(false)
  const [sentAtLocal, setSentAtLocal] = useState('')
  const [direction, setDirection] = useState<'in' | 'out'>('in')
  const [qtyStr, setQtyStr] = useState('')
  const [unit, setUnit] = useState('Thùng (20kg)')
  const [lotCode, setLotCode] = useState('')
  const [userNote, setUserNote] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!visible) return
    setSaving(false)
    setProductSearch('')
    if (mode === 'add') {
      setItemName('')
      setSelectedProd(null)
      setShowPicker(true)
      setDirection('in')
      setQtyStr('1')
      setUnit('Thùng (20kg)')
      setLotCode(initialLotCode || '')
      setUserNote('')
      setSentAtLocal(computeScannerTargetTimeForSubShift(subShifts, initialSubShiftId || 'current'))
      return
    }
    if (!journal) return
    const matched =
      pinnedProducts.find(p => p.name === journal.item_name) ||
      allProducts.find(p => p.name === journal.item_name) ||
      null
    setItemName(journal.item_name || '')
    setSelectedProd(matched)
    setShowPicker(false)
    setDirection(journal.direction || (journal.to_department === 'Kho' ? 'in' : 'out'))
    setQtyStr(String(journal.quantity_sent || ''))
    setUnit(journal.unit || 'Thùng (20kg)')
    setLotCode(extractLotCodeFromNotes(journal.notes))
    setUserNote(extractCleanUserNote(journal.notes))
    setSentAtLocal(formatDateTimeLocalSec(journal.sent_at))
  }, [visible, mode, journal?.id, initialSubShiftId, initialLotCode])

  const searchSuggestions = useMemo(() => {
    const q = productSearch.trim()
    if (!q) {
      const seen = new Set<string>()
      const list: Array<ShiftProductItem & { _isPinned?: boolean }> = []
      for (const p of pinnedProducts) {
        if (!seen.has(p.name)) {
          seen.add(p.name)
          list.push({ ...p, _isPinned: true })
        }
      }
      for (const p of allProducts) {
        if (list.length >= 12) break
        if (!seen.has(p.name)) {
          seen.add(p.name)
          list.push({ ...p, _isPinned: false })
        }
      }
      return list
    }
    const poolMap = new Map<string, ShiftProductItem & { _isPinned?: boolean }>()
    for (const p of allProducts) poolMap.set(p.id || p.name, { ...p, _isPinned: false })
    for (const p of pinnedProducts) poolMap.set(p.id || p.name, { ...p, _isPinned: true })
    return Array.from(poolMap.values())
      .filter(p => matchSearch(p, q))
      .sort((a, b) => {
        const diff = calculateSearchScore(b, q) - calculateSearchScore(a, q)
        if (diff !== 0) return diff
        return (b._isPinned ? 1 : 0) - (a._isPinned ? 1 : 0)
      })
      .slice(0, 15)
  }, [productSearch, pinnedProducts, allProducts])

  if (!visible || (mode === 'edit' && !journal)) return null

  const prodUnits = selectedProd?.units?.length ? selectedProd.units : (selectedProd?.unit ? [selectedProd.unit] : [])
  const unitsList = Array.from(
    new Set([unit, ...prodUnits, ...(availableUnits || [])].filter(Boolean))
  )

  const resolvedBatch = resolveScannerSubShiftForTime(subShifts, sentAtLocal)
  const selectedBatchVal =
    resolvedBatch.kind === 'sub' && resolvedBatch.subShift
      ? resolvedBatch.subShift.id
      : resolvedBatch.kind === 'current'
        ? 'current'
        : 'custom'

  const handleSelectProduct = (p: ShiftProductItem) => {
    setSelectedProd(p)
    setItemName(p.name)
    const pUnits = p.units || []
    const thung = pUnits.find(u => u.toLowerCase().includes('thùng') || u.toLowerCase().startsWith('thung'))
    const preferred = thung || p.defaultUnit || p.unit || pUnits[0]
    if (preferred) setUnit(preferred)
    setProductSearch('')
    setShowPicker(false)
  }

  const handleSubmit = async () => {
    const cleanName = itemName.trim()
    const q = parseFloat(qtyStr)
    if (!cleanName || !q || q <= 0 || saving) return
    const parsedDate = sentAtLocal ? new Date(sentAtLocal) : new Date()
    if (isNaN(parsedDate.getTime())) return
    setSaving(true)
    try {
      await onSave({
        mode,
        journalId: journal?.id,
        itemName: cleanName,
        productId: selectedProd?.id,
        productSku: selectedProd?.sku || undefined,
        lotCode: lotCode.trim(),
        sentAt: parsedDate.toISOString(),
        quantity: q,
        unit,
        direction,
        userNote,
      })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  const isAdd = mode === 'add'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3">
      <div className="w-full max-w-md max-h-[88dvh] bg-[#0f172a] border border-slate-700 rounded-2xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 bg-[#1e293b] border-b border-slate-700 shrink-0">
          <div className="min-w-0 pr-2">
            <div className="text-sm font-extrabold text-white truncate">
              {isAdd ? 'Thêm Sản Phẩm Vào Đợt' : 'Chỉnh Sửa Dòng Số Liệu'}
            </div>
            {!isAdd && journal?.delivery_code && (
              <div className="text-[10px] text-slate-400 truncate">{journal.delivery_code}</div>
            )}
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto no-scrollbar flex-1">
          {/* 1. Sản phẩm + Autocomplete theo tên viết tắt (aliases) */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[11px] font-bold text-slate-400 uppercase">
                Sản phẩm
              </label>
              {itemName && !showPicker && (
                <button
                  type="button"
                  onClick={() => setShowPicker(true)}
                  className="text-[11px] font-bold text-indigo-400 hover:underline"
                >
                  Đổi sản phẩm
                </button>
              )}
            </div>

            {itemName && !showPicker ? (
              <div className="p-2.5 rounded-xl bg-[#1e293b] border border-slate-700 text-xs font-bold text-white break-words">
                <div>{itemName}</div>
                {(selectedProd?.aliases || selectedProd?.sku) && (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400 font-medium">
                    {selectedProd?.aliases && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold">
                        {selectedProd.aliases}
                      </span>
                    )}
                    {selectedProd?.sku && <span>SKU: {selectedProd.sku}</span>}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={e => setProductSearch(e.target.value)}
                    placeholder="Gõ tên viết tắt, mã SKU hoặc tên sản phẩm..."
                    className="w-full pl-8 pr-8 py-2 rounded-xl bg-[#1e293b] border border-indigo-500/70 text-xs text-white placeholder-slate-400"
                  />
                  {(productSearch || itemName) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (productSearch) setProductSearch('')
                        else setShowPicker(false)
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="max-h-40 overflow-y-auto no-scrollbar rounded-xl border border-slate-700 bg-[#0b1220] divide-y divide-slate-800">
                  {searchSuggestions.length === 0 ? (
                    <div className="p-2.5 text-center text-[11px] text-slate-400">
                      Không tìm thấy sản phẩm khớp từ khóa.
                    </div>
                  ) : (
                    searchSuggestions.map(p => (
                      <button
                        key={p.id || p.name}
                        type="button"
                        onClick={() => handleSelectProduct(p)}
                        className="w-full text-left px-3 py-2 hover:bg-indigo-500/15 transition flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1 flex-wrap">
                            {p.aliases && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9.5px] font-bold">
                                {p.aliases}
                              </span>
                            )}
                            {p._isPinned && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold">
                                Đã ghim
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-bold text-slate-100 leading-snug mt-0.5 break-words">
                            {p.name}
                          </div>
                          {p.sku && <div className="text-[10px] text-slate-400">SKU: {p.sku}</div>}
                        </div>
                        {itemName === p.name && <Check className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-1" />}
                      </button>
                    ))
                  )}
                  {productSearch.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProd({
                          id: `custom_${Date.now()}`,
                          name: productSearch.trim(),
                          sku: 'TỰ DO',
                          unit,
                          units: [unit],
                        })
                        setItemName(productSearch.trim())
                        setProductSearch('')
                        setShowPicker(false)
                      }}
                      className="w-full text-left px-3 py-2 text-[11px] font-bold text-indigo-400 hover:bg-indigo-500/15 flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>Dùng tên tự do &quot;{productSearch.trim()}&quot;</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 2. Thuộc đợt chốt ca & Ngày giờ ghi nhận */}
          <div className="p-2.5 rounded-xl bg-[#1e293b]/70 border border-slate-700/80 space-y-2">
            {subShifts.length > 0 && (
              <div>
                <label className="text-[10.5px] font-bold text-amber-300 uppercase mb-1 flex items-center gap-1">
                  <Layers className="w-3 h-3" />
                  <span>Thuộc đợt chốt ca</span>
                </label>
                <select
                  value={selectedBatchVal}
                  onChange={e => {
                    const v = e.target.value
                    if (v !== 'custom') {
                      setSentAtLocal(computeScannerTargetTimeForSubShift(subShifts, v))
                    }
                  }}
                  className="w-full px-2.5 py-2 rounded-xl bg-[#0f172a] border border-slate-700 text-xs font-bold text-white"
                >
                  <option value="current">Đang nhập: Đợt #{subShifts.length + 1}</option>
                  {[...subShifts].reverse().map(ss => (
                    <option key={ss.id} value={ss.id}>
                      Lần chốt ca tạm #{ss.sub_shift_number} ({formatDateTime(ss.from_time)} → {formatDateTime(ss.to_time)})
                    </option>
                  ))}
                  {selectedBatchVal === 'custom' && (
                    <option value="custom">Thời gian tùy chỉnh (trước Đợt #1)</option>
                  )}
                </select>
              </div>
            )}

            <div>
              <label className="text-[10.5px] font-bold text-slate-300 uppercase mb-1 flex items-center gap-1">
                <Calendar className="w-3 h-3 text-indigo-400" />
                <span>Ngày giờ ghi nhận</span>
              </label>
              <input
                type="datetime-local"
                step="1"
                value={sentAtLocal}
                onChange={e => setSentAtLocal(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl bg-[#0f172a] border border-slate-700 text-xs font-bold text-white"
              />
              {subShifts.length > 0 && (
                <div className="mt-1 text-[10px] text-slate-400">
                  {resolvedBatch.kind === 'sub' && resolvedBatch.subShift ? (
                    <>Sẽ nằm trong <strong className="text-amber-300">Lần chốt ca tạm #{resolvedBatch.subShift.sub_shift_number}</strong></>
                  ) : resolvedBatch.kind === 'current' ? (
                    <>Sẽ nằm trong <strong className="text-emerald-400">Đợt đang nhập (#{subShifts.length + 1})</strong></>
                  ) : (
                    <span className="text-amber-400">Lưu ý: Sớm hơn mốc bắt đầu của Lần chốt ca tạm #1.</span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 3. Phân loại Nhập / Xuất */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDirection('in')}
              className={`py-2 rounded-xl text-xs font-extrabold border ${
                direction === 'in'
                  ? 'bg-emerald-600 border-emerald-400 text-white'
                  : 'bg-[#1e293b] border-slate-700 text-slate-400'
              }`}
            >
              ↓ NHẬP (+)
            </button>
            <button
              type="button"
              onClick={() => setDirection('out')}
              className={`py-2 rounded-xl text-xs font-extrabold border ${
                direction === 'out'
                  ? 'bg-rose-600 border-rose-400 text-white'
                  : 'bg-[#1e293b] border-slate-700 text-slate-400'
              }`}
            >
              ↑ XUẤT (-)
            </button>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
              Số lượng
            </label>
            <input
              type="number"
              step="any"
              value={qtyStr}
              onChange={e => setQtyStr(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#1e293b] border border-slate-700 text-base font-extrabold text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
              Đơn vị tính
            </label>
            <div className="flex flex-wrap gap-1.5">
              {unitsList.map(u => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setUnit(u)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                    unit === u
                      ? 'bg-indigo-600 border-indigo-400 text-white'
                      : 'bg-[#1e293b] border-slate-700 text-slate-300'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>

          {(enableLotTracking || Boolean(lotCode)) && (
            <div>
              <label className="block text-[11px] font-bold text-violet-300 uppercase mb-1">
                Số lô sản xuất
              </label>
              <input
                type="text"
                value={lotCode}
                onChange={e => setLotCode(e.target.value)}
                placeholder="Nhập số lô (ví dụ: L015DD260-TN)..."
                className="w-full px-3 py-2 rounded-xl bg-[#1e293b] border border-violet-500/50 font-mono text-xs font-bold text-white"
              />
              {suggestedLotCodes.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {suggestedLotCodes.slice(0, 8).map(c => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setLotCode(c)}
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border ${
                        lotCode.trim() === c
                          ? 'bg-violet-600 border-violet-400 text-white'
                          : 'bg-violet-500/15 border-violet-500/40 text-violet-300'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
              Ghi chú
            </label>
            <input
              type="text"
              value={userNote}
              onChange={e => setUserNote(e.target.value)}
              placeholder="Ghi chú..."
              className="w-full px-3 py-2 rounded-xl bg-[#1e293b] border border-slate-700 text-xs text-white"
            />
          </div>
        </div>

        <div className="flex gap-2 p-3 bg-[#1e293b]/70 border-t border-slate-700 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={saving || !itemName.trim()}
            onClick={handleSubmit}
            className={`flex-2 py-2.5 px-4 rounded-xl text-white text-xs font-extrabold disabled:opacity-50 ${
              isAdd ? 'bg-emerald-600' : 'bg-indigo-600'
            }`}
          >
            {saving ? 'Đang lưu...' : isAdd ? 'Thêm Vào Đợt' : 'Lưu Thay Đổi'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── 5b. EDIT SUB-SHIFT MODAL (CHỈNH NGÀY ĐỢT CHỐT TẠM) ───────
export function EditSubShiftModal({
  visible,
  subShift,
  subShifts,
  allJournals,
  onClose,
  onSave,
}: {
  visible: boolean
  subShift: SubShiftRecord | null
  subShifts: SubShiftRecord[]
  allJournals: JournalRecord[]
  onClose: () => void
  onSave: (data: {
    fromIso: string
    toIso: string
    notes: string | null
    shiftLinesWithSubShift: boolean
  }) => Promise<void>
}) {
  const [fromLocal, setFromLocal] = useState('')
  const [toLocal, setToLocal] = useState('')
  const [notes, setNotes] = useState('')
  const [shiftLines, setShiftLines] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!visible || !subShift) return
    setFromLocal(formatDateTimeLocalSec(subShift.from_time))
    setToLocal(formatDateTimeLocalSec(subShift.to_time))
    setNotes(subShift.notes || '')
    setShiftLines(true)
    setSaving(false)
  }, [visible, subShift?.id])

  const subIdx = useMemo(
    () => (subShift ? subShifts.findIndex(s => s.id === subShift.id) : -1),
    [subShift, subShifts]
  )

  const currentLines = useMemo(() => {
    if (!subShift || subIdx < 0) return []
    const subIds = new Set(subShift.summary_data?.journal_ids || [])
    const hasIds = subIds.size > 0
    const fromMs = toMsSafe(subShift.from_time)
    const toMs = toMsSafe(subShift.to_time)
    const prevTo = subIdx > 0 ? toMsSafe(subShifts[subIdx - 1]?.to_time) : fromMs
    return allJournals.filter(j => {
      if (hasIds) return subIds.has(j.id)
      const jt = toMsSafe(j.sent_at)
      return subIdx === 0 ? jt >= fromMs && jt <= toMs : jt > prevTo && jt <= toMs
    })
  }, [subShift, subIdx, subShifts, allJournals])

  if (!visible || !subShift) return null

  const datePart = fromLocal.includes('T') ? fromLocal.split('T')[0] : ''
  const handleQuickDate = (d: string) => {
    if (!d) return
    if (fromLocal.includes('T')) setFromLocal(`${d}T${fromLocal.split('T')[1]}`)
    if (toLocal.includes('T')) setToLocal(`${d}T${toLocal.split('T')[1]}`)
  }

  const fromMs = fromLocal ? new Date(fromLocal).getTime() : NaN
  const toMs = toLocal ? new Date(toLocal).getTime() : NaN
  const invalid = isNaN(fromMs) || isNaN(toMs) || toMs < fromMs
  const prevSub = subIdx > 0 ? subShifts[subIdx - 1] : null
  const beforePrev = !invalid && subIdx > 0 && toMs <= toMsSafe(prevSub?.to_time)

  const handleSubmit = async () => {
    if (invalid || saving) return
    setSaving(true)
    try {
      await onSave({
        fromIso: new Date(fromMs).toISOString(),
        toIso: new Date(toMs).toISOString(),
        notes: notes.trim() || null,
        shiftLinesWithSubShift: shiftLines,
      })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3">
      <div className="w-full max-w-md max-h-[88dvh] bg-[#0f172a] border border-slate-700 rounded-2xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 bg-[#1e293b] border-b border-slate-700 shrink-0">
          <div>
            <div className="text-sm font-extrabold text-amber-300">
              Chỉnh Ngày Đợt #{subShift.sub_shift_number}
            </div>
            <div className="text-[10.5px] text-slate-400">
              Hiện có {currentLines.length} dòng trong đợt này
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto no-scrollbar flex-1">
          <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30">
            <label className="text-[10.5px] font-bold text-indigo-300 uppercase mb-1 flex items-center gap-1">
              <Calendar className="w-3 h-3" />
              <span>Đổi nhanh ngày của đợt (giữ nguyên giờ)</span>
            </label>
            <input
              type="date"
              value={datePart}
              onChange={e => handleQuickDate(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl bg-[#0f172a] border border-indigo-500/40 text-xs font-bold text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
              Từ ngày giờ
            </label>
            <input
              type="datetime-local"
              step="1"
              value={fromLocal}
              onChange={e => setFromLocal(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl bg-[#1e293b] border border-slate-700 text-xs font-bold text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
              Đến ngày giờ (mốc chốt đợt)
            </label>
            <input
              type="datetime-local"
              step="1"
              value={toLocal}
              onChange={e => setToLocal(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl bg-[#1e293b] border border-slate-700 text-xs font-bold text-white"
            />
          </div>

          {currentLines.length > 0 && (
            <label className="flex items-start gap-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 cursor-pointer">
              <input
                type="checkbox"
                checked={shiftLines}
                onChange={e => setShiftLines(e.target.checked)}
                className="mt-0.5 rounded"
              />
              <div className="text-[11px] leading-snug text-slate-200">
                <div className="font-bold text-emerald-300">
                  Dời ngày giờ cho cả {currentLines.length} dòng bên trong đợt
                </div>
                <div className="text-slate-400 text-[10px] mt-0.5">
                  Giữ nguyên toàn bộ sản phẩm thuộc đợt #{subShift.sub_shift_number}, không bị nhảy sang đợt khác.
                </div>
              </div>
            </label>
          )}

          {invalid && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-[11px] font-bold text-rose-300">
              Mốc &quot;Đến ngày giờ&quot; phải lớn hơn hoặc bằng &quot;Từ ngày giờ&quot;.
            </div>
          )}
          {beforePrev && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-[11px] font-bold text-rose-300 flex items-start gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                Mốc chốt đợt #{subShift.sub_shift_number} đang sớm hơn đợt #{prevSub?.sub_shift_number}. Nên chỉnh lùi từ Đợt #1 trước!
              </span>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
              Ghi chú đợt chốt tạm
            </label>
            <input
              type="text"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Ghi chú lần chốt ca tạm..."
              className="w-full px-3 py-2 rounded-xl bg-[#1e293b] border border-slate-700 text-xs text-white"
            />
          </div>
        </div>

        <div className="flex gap-2 p-3 bg-[#1e293b]/70 border-t border-slate-700 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={saving || invalid}
            onClick={handleSubmit}
            className="flex-2 py-2.5 px-4 rounded-xl bg-amber-600 text-white text-xs font-extrabold disabled:opacity-50"
          >
            {saving ? 'Đang lưu...' : 'Lưu Mốc Đợt'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── 6. PRODUCT HISTORY MODAL ──────────────────────────────────
export function ProductHistoryModal({
  visible,
  product,
  journals,
  images = [],
  onClose,
  onEditJournal,
  onDeleteJournal,
}: {
  visible: boolean
  product: ShiftProductItem | null
  journals: JournalRecord[]
  images?: OperationImageRecord[]
  onClose: () => void
  onEditJournal: (j: JournalRecord) => void
  onDeleteJournal: (j: JournalRecord) => void
}) {
  const { isDark } = useScannerTheme()
  const [previewImg, setPreviewImg] = useState<OperationImageRecord | null>(null)

  if (!visible || !product) return null

  const prodJournals = journals.filter(
    j => (j.item_name || '').trim().toLowerCase() === (product.name || '').trim().toLowerCase()
  )

  const pSku = (product.sku || '').trim().toLowerCase()
  const pName = (product.name || '').trim().toLowerCase()
  const prodImages = images.filter(img => {
    const iSku = (img.item_sku || '').trim().toLowerCase()
    const iName = (img.item_name || '').trim().toLowerCase()
    if (pSku && iSku && pSku === iSku) return true
    if (pName && iName && pName === iName) return true
    return false
  })

  const getImagesForJournal = (j: JournalRecord): OperationImageRecord[] => {
    if (!prodImages.length) return []
    const exact = prodImages.filter(img => img.journal_id && img.journal_id === j.id)
    if (exact.length > 0) return exact
    const recTs = j.sent_at ? new Date(j.sent_at).getTime() : 0
    return prodImages.filter(img => {
      if (img.journal_id) return false
      if (img.direction && img.direction !== j.direction) return false
      if (img.quantity != null && Number(img.quantity) !== Number(j.quantity_sent)) return false
      if (recTs > 0 && img.captured_at) {
        const imgTs = new Date(img.captured_at).getTime()
        if (Math.abs(imgTs - recTs) > 3 * 60 * 1000) return false
      }
      return true
    })
  }

  const totalIn = prodJournals
    .filter(j => j.direction === 'in')
    .reduce((acc, j) => acc + (Number(j.quantity_sent) || 0), 0)
  const totalOut = prodJournals
    .filter(j => j.direction === 'out')
    .reduce((acc, j) => acc + (Number(j.quantity_sent) || 0), 0)

  return (
    <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${isDark ? 'bg-black/75' : 'bg-slate-900/50 backdrop-blur-[2px]'}`}>
      <div
        className={`w-full max-w-md border rounded-2xl overflow-hidden flex flex-col max-h-[85vh] shadow-2xl ${
          isDark ? 'bg-[#0f172a] border-slate-700' : 'bg-white border-slate-200'
        }`}
      >
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isDark ? 'bg-[#1e293b] border-slate-700' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="min-w-0 flex-1 pr-2">
            <div className={`text-sm font-extrabold truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
              {product.name}
            </div>
            <div className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {prodJournals.length} đợt • Nhập:{' '}
              <b className={isDark ? 'text-emerald-400' : 'text-emerald-600'}>+{Number(totalIn.toFixed(2))}</b> • Xuất:{' '}
              <b className={isDark ? 'text-rose-400' : 'text-rose-600'}>-{Number(totalOut.toFixed(2))}</b>
              {prodImages.length > 0 && (
                <>
                  {' '}• <b className={isDark ? 'text-sky-400' : 'text-sky-600'}>📷 {prodImages.length} ảnh</b>
                </>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className={`p-1.5 rounded-full transition ${
              isDark ? 'text-slate-400 hover:text-white bg-slate-800' : 'text-slate-500 hover:text-slate-900 bg-slate-200/80'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 overflow-y-auto overscroll-contain space-y-2">
          {prodJournals.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 italic">
              Chưa có lịch sử nhập/xuất cho sản phẩm này trong ca.
            </div>
          ) : (
            prodJournals.map(j => {
              const isIn = j.direction === 'in'
              const cleanNote = extractCleanUserNote(j.notes)
              const rowImgs = getImagesForJournal(j)
              return (
                <div
                  key={j.id}
                  className={`p-2.5 rounded-xl border space-y-2 ${
                    isDark ? 'bg-[#1e293b] border-slate-700' : 'bg-slate-50/80 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-extrabold ${
                            isIn
                              ? isDark
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : 'bg-emerald-100 text-emerald-700'
                              : isDark
                              ? 'bg-rose-500/20 text-rose-400'
                              : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {isIn ? '+' : '-'}
                          {j.quantity_sent} {j.unit}
                        </span>
                        <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {formatDateTime(j.sent_at)} • {j.sent_by_name || 'NV'}
                        </span>
                      </div>
                      {cleanNote && (
                        <div className={`text-[11px] mt-1 italic ${isDark ? 'text-amber-300' : 'text-amber-700'}`}>
                          📝 {cleanNote}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditJournal(j)}
                        className={`p-1.5 rounded-lg transition ${
                          isDark ? 'bg-slate-800 text-slate-300' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteJournal(j)}
                        className={`p-1.5 rounded-lg transition ${
                          isDark ? 'bg-rose-950/50 text-rose-400' : 'bg-rose-50 border border-rose-200 text-rose-600 hover:bg-rose-100'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {rowImgs.length > 0 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
                      {rowImgs.map(img => (
                        <button
                          key={img.id}
                          type="button"
                          onClick={() => setPreviewImg(img)}
                          className={`w-12 h-12 rounded-lg overflow-hidden border shrink-0 transition hover:opacity-90 ${
                            isDark ? 'border-slate-600 bg-slate-900' : 'border-slate-300 bg-white'
                          }`}
                        >
                          <img
                            src={img.public_url || img.local_data_url || ''}
                            alt="ảnh đợt"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>

      {previewImg && (
        <div
          className="fixed inset-0 z-[60] bg-black/90 flex flex-col items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImg(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewImg.public_url || previewImg.local_data_url || ''}
            alt="preview"
            className="max-w-full max-h-[80vh] object-contain rounded-xl"
            onClick={e => e.stopPropagation()}
          />
          <div className="text-xs text-slate-300 mt-3 text-center">
            {previewImg.direction === 'in' ? 'NHẬP' : previewImg.direction === 'out' ? 'XUẤT' : ''}
            {previewImg.quantity != null ? ` • ${previewImg.quantity} ${previewImg.unit || ''}` : ''}
            {previewImg.captured_at ? ` • ${formatDateTime(previewImg.captured_at)}` : ''}
          </div>
        </div>
      )}
    </div>
  )
}

// ── 7. CALENDAR PICKER MODAL ──────────────────────────────────
export function CalendarPickerModal({
  visible,
  onClose,
  selectedDates,
  onConfirm,
  availableDateKeys = [],
  title = 'Chọn ngày xem báo cáo',
  isMultiSelect = true,
}: {
  visible: boolean
  onClose: () => void
  selectedDates: string[]
  onConfirm: (dates: string[]) => void
  availableDateKeys?: string[]
  title?: string
  isMultiSelect?: boolean
}) {
  const today = new Date()
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`

  const [currentYear, setCurrentYear] = useState(today.getFullYear())
  const [currentMonth, setCurrentMonth] = useState(today.getMonth() + 1)
  const [tempSelected, setTempSelected] = useState<string[]>([])

  useEffect(() => {
    if (!visible) return
    setTempSelected([...selectedDates])
    if (selectedDates.length > 0) {
      const parts = selectedDates[0].split('-')
      if (parts.length === 3) {
        setCurrentYear(Number(parts[0]))
        setCurrentMonth(Number(parts[1]))
      }
    }
  }, [visible, selectedDates])

  const calendarDays = useMemo(() => {
    const daysInMonth = new Date(currentYear, currentMonth, 0).getDate()
    const firstDayIndex = new Date(currentYear, currentMonth - 1, 1).getDay()
    const startOffset = (firstDayIndex + 6) % 7
    const days: ({
      dateKey: string
      dayNum: number
      hasData: boolean
      isToday: boolean
    } | null)[] = []

    for (let i = 0; i < startOffset; i++) days.push(null)
    for (let d = 1; d <= daysInMonth; d++) {
      const dateKey = `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      days.push({
        dateKey,
        dayNum: d,
        hasData: availableDateKeys.includes(dateKey),
        isToday: dateKey === todayKey,
      })
    }
    return days
  }, [currentYear, currentMonth, availableDateKeys, todayKey])

  if (!visible) return null

  const toggleDate = (dateKey: string) => {
    if (isMultiSelect) {
      setTempSelected(prev =>
        prev.includes(dateKey) ? prev.filter(d => d !== dateKey) : [...prev, dateKey]
      )
    } else {
      setTempSelected([dateKey])
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-sm bg-[#0f172a] border border-slate-700 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/20 flex items-center justify-center">
              <Calendar className="w-4 h-4 text-indigo-400" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-white">{title}</div>
              <div className="text-[11px] font-semibold text-indigo-400">
                {isMultiSelect ? `Đang chọn: ${tempSelected.length} ngày` : 'Chạm vào ngày để chọn'}
              </div>
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center justify-between bg-[#1e293b] rounded-xl p-1">
          <button
            type="button"
            onClick={() => {
              if (currentMonth === 1) {
                setCurrentMonth(12)
                setCurrentYear(y => y - 1)
              } else setCurrentMonth(m => m - 1)
            }}
            className="w-8 h-8 rounded-lg bg-[#0f172a] flex items-center justify-center text-slate-300"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-extrabold text-white">
            Tháng {String(currentMonth).padStart(2, '0')} / {currentYear}
          </span>
          <button
            type="button"
            onClick={() => {
              if (currentMonth === 12) {
                setCurrentMonth(1)
                setCurrentYear(y => y + 1)
              } else setCurrentMonth(m => m + 1)
            }}
            className="w-8 h-8 rounded-lg bg-[#0f172a] flex items-center justify-center text-slate-300"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-7 text-center text-[11px] font-bold text-slate-500">
          {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d, i) => (
            <div key={d} className={i >= 5 ? 'text-rose-400' : ''}>
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {calendarDays.map((item, idx) => {
            if (!item) return <div key={`e-${idx}`} className="h-9" />
            const isSelected = tempSelected.includes(item.dateKey)
            return (
              <button
                key={item.dateKey}
                type="button"
                onClick={() => toggleDate(item.dateKey)}
                className={`h-9 rounded-lg flex flex-col items-center justify-center relative text-xs font-bold transition ${
                  isSelected
                    ? 'bg-indigo-600 text-white font-extrabold'
                    : item.isToday
                      ? 'border border-sky-400 text-sky-400'
                      : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <span>{item.dayNum}</span>
                {item.hasData && (
                  <span
                    className={`w-1 h-1 rounded-full absolute bottom-1 ${
                      isSelected ? 'bg-white' : 'bg-emerald-400'
                    }`}
                  />
                )}
              </button>
            )
          })}
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-[10px] text-slate-400">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> Có dữ liệu
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded border border-sky-400" /> Hôm nay
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setCurrentYear(today.getFullYear())
              setCurrentMonth(today.getMonth() + 1)
              if (!tempSelected.includes(todayKey)) {
                setTempSelected(isMultiSelect ? [...tempSelected, todayKey] : [todayKey])
              }
            }}
            className="px-2 py-1 rounded bg-[#1e293b] border border-slate-700 text-sky-400 font-bold"
          >
            Về hôm nay
          </button>
        </div>

        <div className="flex gap-2 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={() => setTempSelected([])}
            className="px-3 py-2 rounded-xl border border-slate-700 text-xs font-bold text-slate-400"
          >
            Xóa chọn
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm(tempSelected)
              onClose()
            }}
            className="flex-1 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold flex items-center justify-center gap-1"
          >
            <Check className="w-4 h-4" />
            <span>{isMultiSelect ? `Áp dụng (${tempSelected.length} ngày)` : 'Xác nhận'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

// ── 8. AGGREGATED REPORT MODAL ────────────────────────────────
export function AggregatedReportModal({
  visible,
  title,
  shifts,
  journals,
  allProducts,
  loading = false,
  onClose,
  onOpenShiftDetail,
}: {
  visible: boolean
  title: string
  shifts: DeliveryShift[]
  journals: JournalRecord[]
  allProducts?: ShiftProductItem[]
  loading?: boolean
  onClose: () => void
  onOpenShiftDetail?: (shift: DeliveryShift) => void
}) {
  const [expandProducts, setExpandProducts] = useState(true)
  const [expandUnits, setExpandUnits] = useState(true)
  const [expandShifts, setExpandShifts] = useState(true)

  const prodRows = useMemo(
    () => aggregateShiftsProducts(shifts, journals, allProducts),
    [shifts, journals, allProducts]
  )
  const unitRows = useMemo(() => aggregateShiftsUnits(prodRows), [prodRows])

  if (!visible) return null

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0f172a]">
      <div className="flex items-center justify-between px-4 py-3 bg-[#1e293b] border-b border-slate-700">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-extrabold text-white truncate">{title}</div>
          <div className="text-[11px] text-slate-400">
            Tổng số: <b className="text-indigo-400">{shifts.length} công việc</b> • Phát sinh:{' '}
            <b className="text-emerald-400">{prodRows.length} mặt hàng</b>
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-300"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {loading ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-400">
          <Loader2 className="w-7 h-7 animate-spin text-indigo-400" />
          <span className="text-xs">Đang tổng hợp số liệu báo cáo...</span>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto overscroll-contain p-3 space-y-3 pb-16">
          {/* 1. Chi tiết theo Mặt Hàng */}
          <div className="bg-[#1e293b] border border-slate-700 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setExpandProducts(p => !p)}
              className="w-full px-3.5 py-3 flex items-center justify-between"
            >
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-sky-400" />
                <span className="text-xs font-extrabold text-white">1. Chi tiết theo Mặt Hàng</span>
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 text-[10px] font-extrabold">
                  {prodRows.length} SP
                </span>
              </div>
              {expandProducts ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {expandProducts && (
              <div className="border-t border-slate-700 p-2">
                {prodRows.length === 0 ? (
                  <div className="py-4 text-center text-xs text-slate-500 italic">
                    Chưa có phát sinh sản phẩm nào.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-700/60">
                    {prodRows.map((r, idx) => (
                      <div
                        key={`${r.product_name}___${r.unit}`}
                        className="py-2 px-1 flex items-start gap-2 text-xs"
                      >
                        <span className="w-6 text-center text-slate-500 font-bold">{idx + 1}</span>
                        <div className="flex-1 min-w-0">
                          <div className="font-bold text-white">{r.product_name}</div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="px-1.5 py-0.5 rounded bg-indigo-500/25 text-indigo-300 text-[10px] font-extrabold">
                              {r.unit}
                            </span>
                            {r.aliases && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                                {r.aliases}
                              </span>
                            )}
                          </div>
                          {r.jobs?.length > 0 && (
                            <div className="mt-1 space-y-0.5">
                              {r.jobs.map(j => (
                                <div key={j.id} className="text-[10px] text-slate-400 truncate">
                                  • {j.name}{' '}
                                  {r.jobs.length > 1
                                    ? `(${j.in_qty > 0 ? `+${j.in_qty}` : '0'}${j.out_qty > 0 ? ` / -${j.out_qty}` : ''})`
                                    : ''}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="w-16 text-right font-extrabold text-emerald-400">
                          {r.in_qty > 0 ? `+${r.in_qty}` : '0'}
                        </div>
                        <div className="w-16 text-right font-extrabold text-rose-400">
                          {r.out_qty > 0 ? `-${r.out_qty}` : '0'}
                        </div>
                        <div className="w-9 text-right text-slate-400 text-[11px]">{r.count}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. Tổng hợp theo Đơn Vị Tính */}
          <div className="bg-[#1e293b] border border-slate-700 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setExpandUnits(p => !p)}
              className="w-full px-3.5 py-3 flex items-center justify-between"
            >
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-indigo-400" />
                <span className="text-xs font-extrabold text-white">
                  2. Tổng hợp theo Đơn Vị Tính
                </span>
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 text-[10px] font-extrabold">
                  {unitRows.length} ĐVT
                </span>
              </div>
              {expandUnits ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {expandUnits && (
              <div className="border-t border-slate-700 p-2 divide-y divide-slate-700/60">
                {unitRows.map(u => (
                  <div key={u.unit} className="py-2 px-2 flex items-center text-xs">
                    <span className="flex-1 font-bold text-white">{u.unit}</span>
                    <span className="w-20 text-right font-extrabold text-emerald-400">
                      +{u.in_qty}
                    </span>
                    <span className="w-20 text-right font-extrabold text-rose-400">
                      -{u.out_qty}
                    </span>
                    <span className="w-12 text-right text-slate-400">{u.count} đợt</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. Danh sách các Công Việc */}
          <div className="bg-[#1e293b] border border-slate-700 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setExpandShifts(p => !p)}
              className="w-full px-3.5 py-3 flex items-center justify-between"
            >
              <div className="flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-amber-400" />
                <span className="text-xs font-extrabold text-white">
                  3. Danh sách các Công Việc
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-extrabold">
                  {shifts.length} CV
                </span>
              </div>
              {expandShifts ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {expandShifts && (
              <div className="border-t border-slate-700 p-2 space-y-2">
                {shifts.map((s, idx) => {
                  const name = s.summary_data?.job_name || s.notes || `Công việc #${idx + 1}`
                  const prodCount = Object.keys(s.summary_data?.products_summary || {}).length
                  const recCount = s.summary_data?.total_records || 0
                  return (
                    <div
                      key={s.id}
                      className="p-2.5 rounded-xl bg-[#0f172a] border border-slate-700 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">{name}</div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Chốt bởi: {s.closed_by_name || 'NV'} • {prodCount} SP • {recCount} đợt
                        </div>
                      </div>
                      {onOpenShiftDetail && (
                        <button
                          type="button"
                          onClick={() => onOpenShiftDetail(s)}
                          className="px-2.5 py-1.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-[11px] font-bold flex items-center gap-1 shrink-0"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Chi tiết</span>
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ── 9. PAST SHIFT DETAIL MODAL ────────────────────────────────
export function PastShiftDetailModal({
  visible,
  shift,
  onClose,
  onReopened,
  onDeleted,
  onOpenAlbum,
}: {
  visible: boolean
  shift: DeliveryShift | null
  onClose: () => void
  onReopened: (shift: DeliveryShift) => void
  onDeleted: (shiftId: string) => void
  onOpenAlbum?: (shift: DeliveryShift) => void
}) {
  const [journals, setJournals] = useState<JournalRecord[]>([])
  const [subShifts, setSubShifts] = useState<SubShiftRecord[]>([])
  const [shiftImages, setShiftImages] = useState<OperationImageRecord[]>([])
  const [previewContext, setPreviewContext] = useState<{
    images: OperationImageRecord[]
    index: number
    title?: string
    showDirectionFilter?: boolean
    directionFilter?: 'all' | 'in' | 'out'
  } | null>(null)
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<'summary' | 'history'>('summary')
  const [processing, setProcessing] = useState(false)
  const [expandedSubShifts, setExpandedSubShifts] = useState<Set<string>>(new Set())

  const toggleSubShiftExpand = (id: string) => {
    setExpandedSubShifts(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const effectiveSubShifts = useMemo(() => {
    if (!shift || !subShifts || subShifts.length === 0) return []
    const sortedSubs = [...subShifts].sort((a, b) => a.sub_shift_number - b.sub_shift_number)
    const sortedJournals = [...journals].sort((a, b) => (a.sent_at || '').localeCompare(b.sent_at || ''))
    const result: Array<SubShiftRecord & { _subLines: JournalRecord[]; is_auto_final?: boolean }> = sortedSubs.map((ss, idx) => {
      const prevToTime = idx > 0 ? sortedSubs[idx - 1].to_time : ss.from_time
      const subLines = sortedJournals.filter(l => {
        const sentAt = l.sent_at || ''
        return idx === 0
          ? sentAt >= ss.from_time && sentAt <= ss.to_time
          : sentAt > prevToTime && sentAt <= ss.to_time
      })
      return { ...ss, _subLines: subLines, is_auto_final: false }
    })

    const lastSS = sortedSubs[sortedSubs.length - 1]
    const remainingLines = sortedJournals.filter(l => (l.sent_at || '') > lastSS.to_time)
    if (remainingLines.length > 0) {
      const lastLine = remainingLines[remainingLines.length - 1]
      const fallbackTime = lastLine.sent_at || shift.closed_at || lastSS.to_time
      result.push({
        id: `auto_final_${shift.id}`,
        company_id: shift.company_id || '',
        system_code: shift.system_code,
        shift_id: shift.id,
        sub_shift_number: sortedSubs.length + 1,
        from_time: lastSS.to_time,
        to_time: shift.closed_at || fallbackTime,
        closed_by_name: shift.closed_by_name || lastLine.sent_by_name || 'Nhân viên',
        notes:
          shift.status === 'closed'
            ? 'Đợt cuối ca (tự động tính khi bấm Hoàn thành CV)'
            : 'Đợt đang nhập (chưa bấm Chốt tạm)',
        summary_data: {
          total_records: remainingLines.length,
        },
        created_at: fallbackTime,
        _subLines: remainingLines,
        is_auto_final: true,
      })
    }
    return result
  }, [shift, subShifts, journals])

  useEffect(() => {
    if (!visible || !shift) return
    setLoading(true)
    Promise.all([
      getShiftJournals(shift),
      getSubShifts(shift.id),
      getShiftOperationImages(shift.id).catch(() => [] as OperationImageRecord[]),
    ])
      .then(([jList, sList, imgList]) => {
        setJournals(jList)
        setSubShifts(sList)
        setShiftImages(imgList)
      })
      .finally(() => setLoading(false))
  }, [visible, shift])

  const prodSummary = useMemo(() => {
    if (shift && journals.length > 0) {
      return aggregateShiftsProducts([shift], journals)
    }
    return Object.values(shift?.summary_data?.products_summary || {}).map((p: any) => ({
      product_name: p.product_name,
      unit: p.unit,
      in_qty: p.in_qty ?? p.received ?? 0,
      out_qty: p.out_qty ?? p.sent ?? 0,
      count: p.count ?? 0,
    }))
  }, [journals, shift])

  const unitSummary = useMemo(() => {
    if (shift && journals.length > 0) {
      const rows = aggregateShiftsProducts([shift], journals)
      return aggregateShiftsUnits(rows).map(u => [u.unit, u] as const)
    }
    return Object.entries(shift?.summary_data?.units_summary || {}).map(([uName, uVal]: [string, any]) => [
      uName,
      {
        unit: uName,
        in_qty: uVal?.in_qty ?? uVal?.received ?? 0,
        out_qty: uVal?.out_qty ?? uVal?.sent ?? 0,
        count: uVal?.count ?? 0,
      },
    ] as const)
  }, [journals, shift])

  const getSubShiftProductImages = (
    productName: string,
    subLines: JournalRecord[],
    fromTime: string,
    toTime: string
  ) => {
    const target = (productName || '').trim().toLowerCase()
    if (!target) return []
    const matchingSubIds = new Set(
      (subLines || [])
        .filter(l => (l.item_name || '').trim().toLowerCase() === target)
        .map(l => l.id)
    )
    return shiftImages.filter(img => {
      if (img.journal_id && subLines.length > 0) {
        return matchingSubIds.has(img.journal_id)
      }
      const imgItem = (img.item_name || '').trim().toLowerCase()
      if (imgItem !== target) return false
      const cap = img.captured_at || ''
      return (!fromTime || cap >= fromTime) && (!toTime || cap <= toTime)
    })
  }

  if (!visible || !shift) return null

  const handleReopen = async () => {
    const reason = window.prompt(
      'Công việc đã hoàn thành cần quản lý duyệt để mở lại.\nNhập lý do mở lại (tùy chọn):',
      'Bổ sung / chỉnh sửa số liệu'
    )
    if (reason === null) return
    setProcessing(true)
    try {
      await reopenDeliveryShift(shift, { reason: reason.trim() || null })
      alert('Đã gửi yêu cầu Mở lại công việc! Sau khi quản lý duyệt tại mục Duyệt thao tác, công việc sẽ chuyển về tab Đang làm.')
      onClose()
    } catch (e: any) {
      alert(e?.message || 'Không thể gửi yêu cầu mở lại công việc')
    } finally {
      setProcessing(false)
    }
  }

  const handleDelete = async () => {
    if (!window.confirm('CẢNH BÁO: Xóa vĩnh viễn công việc này và toàn bộ lịch sử nhập xuất?'))
      return
    setProcessing(true)
    try {
      await deleteDeliveryShift(shift.id)
      onDeleted(shift.id)
      onClose()
    } catch (e: any) {
      alert('Lỗi xóa công việc: ' + (e?.message || e))
    } finally {
      setProcessing(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0f172a]">
      <div className="flex items-center justify-between px-4 py-3 bg-[#1e293b] border-b border-slate-700">
        <div className="min-w-0 flex-1 pr-2">
          <div className="text-sm font-extrabold text-white truncate">
            {shift.summary_data?.job_name || shift.notes || 'Chi tiết công việc'}
          </div>
          <div className="text-[11px] text-slate-400">
            Mở: {formatDateTime(shift.opened_at)} → Đóng: {formatDateTime(shift.closed_at)}
          </div>
        </div>
        {onOpenAlbum && (
          <button
            type="button"
            onClick={() => onOpenAlbum(shift)}
            className="px-2.5 py-1.5 mr-2 rounded-lg bg-sky-500/20 border border-sky-500/40 text-sky-300 text-xs font-bold flex items-center gap-1"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Ảnh</span>
          </button>
        )}
        <button
          onClick={onClose}
          className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-300"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-2 gap-2 p-3 bg-[#0f172a] border-b border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('summary')}
          className={`py-2 rounded-xl text-xs font-extrabold border ${
            activeTab === 'summary'
              ? 'bg-indigo-600 border-indigo-400 text-white'
              : 'bg-[#1e293b] border-slate-700 text-slate-400'
          }`}
        >
          Báo cáo tổng hợp
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`py-2 rounded-xl text-xs font-extrabold border ${
            activeTab === 'history'
              ? 'bg-indigo-600 border-indigo-400 text-white'
              : 'bg-[#1e293b] border-slate-700 text-slate-400'
          }`}
        >
          Lịch sử ({journals.length})
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain p-3 space-y-3">
        {loading ? (
          <div className="py-12 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
          </div>
        ) : activeTab === 'summary' ? (
          <>
            <div className="bg-[#1e293b] border border-slate-700 rounded-xl p-3 space-y-2">
              <div className="text-xs font-extrabold text-sky-400">
                1. Tổng hợp theo Mặt Hàng ({prodSummary.length})
              </div>
              {prodSummary.length === 0 ? (
                <div className="text-xs text-slate-500 italic">Không có dữ liệu mặt hàng.</div>
              ) : (
                <div className="divide-y divide-slate-700/60">
                  {prodSummary.map((p, idx) => {
                    const targetName = (p.product_name || '').trim().toLowerCase()
                    const matchingJournalIds = new Set(
                      journals
                        .filter(j => (j.item_name || '').trim().toLowerCase() === targetName)
                        .map(j => j.id)
                    )
                    const prodImages = shiftImages.filter(img => {
                      const imgItem = (img.item_name || '').trim().toLowerCase()
                      return imgItem === targetName || (img.journal_id && matchingJournalIds.has(img.journal_id))
                    })
                    return (
                    <div
                      key={`${p.product_name}_${p.unit}_${idx}`}
                      className="py-2 flex items-center justify-between text-xs gap-1.5"
                    >
                      <div className="flex-1 min-w-0 pr-1">
                        <div className="font-bold text-white">{p.product_name}</div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-[10px] text-indigo-300">{p.unit}</span>
                          {prodImages.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewContext({
                                  images: prodImages,
                                  index: 0,
                                  title: p.product_name,
                                  showDirectionFilter: true,
                                  directionFilter: 'all',
                                })
                              }
                              className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-300 text-[10px] font-bold flex items-center gap-1"
                            >
                              <Camera className="w-2.5 h-2.5" />
                              <span>{prodImages.length} ảnh</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="w-14 text-right font-extrabold text-emerald-400">
                        +{p.in_qty}
                      </div>
                      <div className="w-14 text-right font-extrabold text-rose-400">
                        -{p.out_qty}
                      </div>
                      <div className="w-10 text-right text-slate-400 text-[11px]">{p.count} đợt</div>
                    </div>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="bg-[#1e293b] border border-slate-700 rounded-xl p-3 space-y-2">
              <div className="text-xs font-extrabold text-indigo-400">
                2. Tổng hợp theo Đơn Vị Tính ({unitSummary.length})
              </div>
              {unitSummary.map(([uName, uVal]) => (
                <div
                  key={uName}
                  className="py-1.5 flex items-center justify-between text-xs border-b border-slate-700/50 last:border-0"
                >
                  <span className="font-bold text-white">{uName}</span>
                  <div className="flex items-center gap-4">
                    <span className="font-extrabold text-emerald-400">+{uVal.in_qty}</span>
                    <span className="font-extrabold text-rose-400">-{uVal.out_qty}</span>
                    <span className="text-slate-400 text-[11px]">{uVal.count} đợt</span>
                  </div>
                </div>
              ))}
            </div>

            {effectiveSubShifts.length > 0 && (
              <div className="bg-[#1e293b] border border-slate-700 rounded-xl p-3 space-y-2">
                <div className="text-xs font-extrabold text-amber-400">
                  3. Các lần chốt ca tạm ({effectiveSubShifts.length})
                </div>
                {effectiveSubShifts.map(sub => {
                  const isExpanded = expandedSubShifts.has(sub.id)
                  const subProds =
                    sub._subLines.length > 0 && shift
                      ? aggregateShiftsProducts([shift], sub._subLines)
                      : Object.values(sub.summary_data?.products_summary || {}).map((p: any) => ({
                          product_name: p.product_name,
                          unit: p.unit,
                          in_qty: p.in_qty ?? p.received ?? 0,
                          out_qty: p.out_qty ?? p.sent ?? 0,
                          count: p.count ?? (p.in_count || 0) + (p.out_count || 0),
                        }))
                  const totalIn = subProds.reduce((s, p) => s + (Number(p.in_qty) || 0), 0)
                  const totalOut = subProds.reduce((s, p) => s + (Number(p.out_qty) || 0), 0)
                  const totalCount =
                    sub._subLines.length > 0
                      ? sub._subLines.length
                      : sub.summary_data?.total_records ?? subProds.reduce((s, p) => s + (p.count || 0), 0)

                  return (
                    <div
                      key={sub.id}
                      className="rounded-lg bg-[#0f172a] border border-slate-700 text-xs overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSubShiftExpand(sub.id)}
                        className="w-full p-2.5 text-left hover:bg-slate-800/40 transition flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-amber-300 flex items-center gap-1.5 flex-wrap">
                            <span>Lần chốt tạm #{sub.sub_shift_number}</span>
                            {sub.is_auto_final && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-[10px] font-bold">
                                {shift?.status === 'closed' ? 'Đợt cuối ca' : 'Đợt đang nhập'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {formatDateTime(sub.from_time)} → {formatDateTime(sub.to_time)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="px-2 py-1 rounded bg-slate-800 border border-slate-700 text-[11px] font-bold whitespace-nowrap">
                            <span className="text-emerald-400">+{totalIn}</span>
                            <span className="mx-1 text-slate-600">|</span>
                            <span className="text-rose-400">-{totalOut}</span>
                            <span className="mx-1 text-slate-600">|</span>
                            <span className="text-slate-300">{totalCount} đợt</span>
                          </div>
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4 text-slate-400" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="px-2.5 pb-2.5 pt-1 border-t border-slate-800 space-y-2">
                          <div className="text-[10px] font-extrabold uppercase text-slate-400">
                            Hàng hóa giao nhận trong đợt #{sub.sub_shift_number}
                          </div>
                          {subProds.length === 0 ? (
                            <div className="text-[11px] text-slate-500 italic">
                              Không có phát sinh sản phẩm trong đợt này.
                            </div>
                          ) : (
                            <div className="divide-y divide-slate-800/80 bg-[#1e293b]/50 rounded-lg px-2">
                              {subProds.map((p, pIdx) => {
                                const subProdImages = getSubShiftProductImages(
                                  p.product_name,
                                  sub._subLines,
                                  sub.from_time,
                                  sub.to_time
                                )
                                return (
                                <div
                                  key={`${p.product_name}_${p.unit}_${pIdx}`}
                                  className="py-1.5 flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="font-bold text-white truncate">{p.product_name}</div>
                                    <div className="flex items-center gap-2 mt-0.5">
                                      <span className="text-[10px] text-indigo-300">{p.unit}</span>
                                      {subProdImages.length > 0 && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setPreviewContext({
                                              images: subProdImages,
                                              index: 0,
                                              title: `${p.product_name} (Đợt #${sub.sub_shift_number})`,
                                              showDirectionFilter: true,
                                              directionFilter: 'all',
                                            })
                                          }
                                          className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-300 text-[10px] font-bold flex items-center gap-1"
                                        >
                                          <Camera className="w-2.5 h-2.5" />
                                          <span>{subProdImages.length} ảnh</span>
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  <div className="w-12 text-right font-extrabold text-emerald-400">
                                    +{p.in_qty}
                                  </div>
                                  <div className="w-12 text-right font-extrabold text-rose-400">
                                    -{p.out_qty}
                                  </div>
                                  <div className="w-10 text-right text-slate-400 text-[10px]">
                                    {p.count} đợt
                                  </div>
                                </div>
                                )
                              })}
                            </div>
                          )}
                          <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                            <span>Người bàn giao: <strong className="text-slate-200">{sub.closed_by_name || 'NV'}</strong></span>
                            {sub.notes && (
                              <span className="italic text-slate-400 truncate max-w-[55%]">
                                &ldquo;{sub.notes}&rdquo;
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </>
        ) : (
          <div className="space-y-2">
            {journals.map(j => {
              const isIn = j.direction === 'in'
              const cleanNote = extractCleanUserNote(j.notes)
              const rowImages = shiftImages.filter(img => img.journal_id === j.id)
              return (
                <div
                  key={j.id}
                  className="p-2.5 rounded-xl bg-[#1e293b] border border-slate-700 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-white">{j.item_name}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {formatDateTime(j.sent_at)} • {j.sent_by_name || 'NV'}
                      </div>
                      {cleanNote && (
                        <div className="text-[11px] text-amber-300 mt-0.5 italic">📝 {cleanNote}</div>
                      )}
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-extrabold shrink-0 ${
                        isIn
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : 'bg-rose-500/20 text-rose-400'
                      }`}
                    >
                      {isIn ? '+' : '-'}
                      {j.quantity_sent} {j.unit}
                    </span>
                  </div>
                  {rowImages.length > 0 && (
                    <div className="flex items-center gap-2 overflow-x-auto pt-1 pb-0.5">
                      {rowImages.map((img, imgIdx) => (
                        <button
                          key={img.id}
                          type="button"
                          onClick={() =>
                            setPreviewContext({
                              images: rowImages,
                              index: imgIdx,
                              title: j.item_name,
                            })
                          }
                          className="relative w-14 h-14 rounded-lg overflow-hidden border border-slate-600 shrink-0 bg-slate-900"
                        >
                          <img
                            src={getOperationImageDisplayUrl(img)}
                            alt={img.item_name || 'Ảnh đợt'}
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="p-3 bg-[#1e293b] border-t border-slate-700 flex items-center gap-2">
        <button
          type="button"
          disabled={processing}
          onClick={handleReopen}
          className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Mở Lại Công Việc</span>
        </button>
        <button
          type="button"
          disabled={processing}
          onClick={handleDelete}
          className="w-11 h-10 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-400 flex items-center justify-center"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {previewContext && (() => {
        const { images: rawList, index: rawIdx, title, showDirectionFilter, directionFilter = 'all' } = previewContext
        const inCount = rawList.filter(x => x.direction === 'in').length
        const outCount = rawList.filter(x => x.direction === 'out').length
        const navList =
          directionFilter === 'in'
            ? rawList.filter(x => x.direction === 'in')
            : directionFilter === 'out'
              ? rawList.filter(x => x.direction === 'out')
              : rawList
        const curIdx = Math.min(rawIdx, Math.max(0, navList.length - 1))
        const curImg = navList[curIdx]
        const hasPrev = curIdx > 0
        const hasNext = curIdx < navList.length - 1
        return (
        <div
          className="fixed inset-0 z-[70] bg-black/95 flex flex-col items-center justify-center p-4"
          onClick={() => setPreviewContext(null)}
        >
          <div className="absolute top-4 left-4 flex items-center gap-2 flex-wrap pr-14" onClick={e => e.stopPropagation()}>
            <span className="px-3 py-1 rounded-full bg-white/15 text-white text-xs font-extrabold">
              {navList.length > 0 ? `${curIdx + 1} / ${navList.length}` : '0 / 0'}
            </span>
            {curImg?.direction === 'in' && (
              <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold">
                NHẬP
              </span>
            )}
            {curImg?.direction === 'out' && (
              <span className="px-2.5 py-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold">
                XUẤT
              </span>
            )}
            {title && (
              <span className="px-2.5 py-1 rounded-full bg-white/10 text-slate-200 text-[11px] font-bold truncate max-w-[200px]">
                {title}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setPreviewContext(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-slate-800 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          {showDirectionFilter && (
            <div
              className="mb-3 mt-10 flex items-center gap-1.5 bg-slate-900/90 p-1 rounded-full border border-slate-700"
              onClick={e => e.stopPropagation()}
            >
              {[
                { key: 'all', label: `Tất cả (${rawList.length})` },
                { key: 'in', label: `Nhập (${inCount})` },
                { key: 'out', label: `Xuất (${outCount})` },
              ].map(tab => {
                const active = directionFilter === tab.key
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() =>
                      setPreviewContext(prev =>
                        prev ? { ...prev, directionFilter: tab.key as any, index: 0 } : null
                      )
                    }
                    className={`px-3 py-1 rounded-full text-xs font-extrabold transition ${
                      active
                        ? tab.key === 'in'
                          ? 'bg-emerald-600 text-white'
                          : tab.key === 'out'
                            ? 'bg-rose-600 text-white'
                            : 'bg-sky-600 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>
          )}
          {hasPrev && (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation()
                setPreviewContext(prev => (prev ? { ...prev, index: Math.max(0, curIdx - 1) } : null))
              }}
              className="absolute left-2 sm:left-5 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-black/65 border border-white/25 text-white flex items-center justify-center active:scale-95"
              title="Ảnh trước"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}
          {curImg ? (
            <img
              src={getOperationImageDisplayUrl(curImg)}
              alt={curImg.item_name || 'Ảnh chi tiết'}
              className="max-w-full max-h-[78vh] rounded-xl object-contain"
              onClick={e => e.stopPropagation()}
            />
          ) : (
            <div
              className="px-6 py-10 rounded-xl bg-slate-900/90 border border-slate-700 text-slate-300 text-xs font-bold"
              onClick={e => e.stopPropagation()}
            >
              Không có ảnh {directionFilter === 'in' ? 'Nhập' : 'Xuất'} nào cho sản phẩm này.
            </div>
          )}
          {hasNext && (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation()
                setPreviewContext(prev => (prev ? { ...prev, index: curIdx + 1 } : null))
              }}
              className="absolute right-2 sm:right-5 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-black/65 border border-white/25 text-white flex items-center justify-center active:scale-95"
              title="Ảnh tiếp theo"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}
          {curImg && (
            <div className="mt-3 text-center text-xs text-slate-300">
              {curImg.item_name} • {curImg.captured_by_name || 'Nhân viên'}
            </div>
          )}
        </div>
        )
      })()}
    </div>
  )
}

// Helper chuẩn hóa nhãn đơn vị giống App Android
function standardizeReconcileUnitLabel(u?: string | null): string {
  if (!u) return 'Thùng (20kg)'
  const norm = u.trim().toLowerCase()
  if (norm === 'thùng' || norm === 'thung') return 'Thùng (20kg)'
  return u.trim() || 'Thùng (20kg)'
}

// ── 10. RECONCILE TAB VIEW (THAM CHIẾU SỐ ĐẦU – SỐ ĐUÔI — CHUẨN APP ANDROID) ──
export function ReconcileTabView({
  allJournals,
  pinnedProducts,
  reconcileMap,
  setReconcileMap,
  reconcileImagesMap,
  savingReconcile,
  expandedReconcileKeys,
  setExpandedReconcileKeys,
  onSaveReconcile,
  shift,
  user,
  onImagesChanged,
}: {
  allJournals: JournalRecord[]
  pinnedProducts: ShiftProductItem[]
  reconcileMap: Record<string, ReconcileEntry>
  setReconcileMap: React.Dispatch<React.SetStateAction<Record<string, ReconcileEntry>>>
  reconcileImagesMap: Record<string, { start: OperationImageRecord[]; end: OperationImageRecord[] }>
  savingReconcile: boolean
  expandedReconcileKeys: Record<string, boolean>
  setExpandedReconcileKeys: React.Dispatch<React.SetStateAction<Record<string, boolean>>>
  onSaveReconcile: () => void | Promise<void>
  shift?: DeliveryShift | null
  user?: any
  onImagesChanged?: () => void
}) {
  const { isDark } = useScannerTheme()
  const [uploadingKey, setUploadingKey] = useState<string | null>(null)
  const [photoMenuTarget, setPhotoMenuTarget] = useState<{
    reconcileKey: string
    phase: 'start' | 'end'
    itemName: string
    unit: string
  } | null>(null)
  const [previewImg, setPreviewImg] = useState<OperationImageRecord | null>(null)

  const rows = useMemo(() => {
    const prodMap: Record<string, { name: string; unit: string; inQty: number; outQty: number }> = {}

    // 1. Tổng hợp từ tất cả nhật ký trong ca
    for (const j of allJournals) {
      const name = (j.item_name || '').trim()
      if (!name) continue
      const u = standardizeReconcileUnitLabel(j.unit || 'Thùng (20kg)')
      const k = `${name}___${u}`
      if (!prodMap[k]) prodMap[k] = { name, unit: u, inQty: 0, outQty: 0 }
      const qty = Number(j.quantity_sent || 0)
      const isImport = j.to_department === 'Kho' || j.direction === 'in'
      if (isImport) prodMap[k].inQty = Math.round((prodMap[k].inQty + qty) * 1000) / 1000
      else prodMap[k].outQty = Math.round((prodMap[k].outQty + qty) * 1000) / 1000
    }

    // 2. Bổ sung toàn bộ sản phẩm đã ghim (kể cả chưa phát sinh nhập/xuất)
    const existingNames = new Set(Object.values(prodMap).map(r => r.name.trim().toLowerCase()))
    for (const p of pinnedProducts) {
      const name = (p.name || '').trim()
      if (!name || existingNames.has(name.toLowerCase())) continue
      const u = standardizeReconcileUnitLabel(p.defaultUnit || p.unit || 'Thùng (20kg)')
      const k = `${name}___${u}`
      if (!prodMap[k]) {
        prodMap[k] = { name, unit: u, inQty: 0, outQty: 0 }
        existingNames.add(name.toLowerCase())
      }
    }

    // 3. Bổ sung các sản phẩm đã có dữ liệu tham chiếu hoặc đã có ảnh tham chiếu
    const extraKeys = new Set<string>([
      ...Object.keys(reconcileMap || {}),
      ...Object.keys(reconcileImagesMap || {}),
    ])
    for (const k of extraKeys) {
      if (k !== '__TOTAL__' && !prodMap[k] && k.includes('___')) {
        const [name, unit] = k.split('___')
        if (name) {
          prodMap[k] = { name, unit: unit || 'Thùng (20kg)', inQty: 0, outQty: 0 }
        }
      }
    }

    const prodRows = Object.values(prodMap)
    const totalIn = Math.round(prodRows.reduce((s, r) => s + r.inQty, 0) * 1000) / 1000
    const totalOut = Math.round(prodRows.reduce((s, r) => s + r.outQty, 0) * 1000) / 1000

    const list: { name: string; unit: string; inQty: number; outQty: number; isTotal?: boolean }[] = [
      {
        name: 'Tổng tất cả sản phẩm (Tham chiếu tổng)',
        unit: 'Tổng cả việc',
        inQty: totalIn,
        outQty: totalOut,
        isTotal: true,
      },
      ...prodRows,
    ]
    return list
  }, [allJournals, pinnedProducts, reconcileMap, reconcileImagesMap])

  const updateEntry = (
    k: string,
    defaultTarget: 'in' | 'out' | 'net',
    patch: Partial<ReconcileEntry>
  ) => {
    setReconcileMap(prev => {
      const cur = prev[k] || {
        startStr: '',
        endStr: '',
        calcType: 'diff' as const,
        targetType: defaultTarget,
        note: '',
      }
      return { ...prev, [k]: { ...cur, ...patch } }
    })
  }

  const handleUploadRefPhoto = async (
    reconcileKey: string,
    phase: 'start' | 'end',
    itemName: string,
    unit: string,
    fromCamera: boolean
  ) => {
    if (!shift) return
    setPhotoMenuTarget(null)
    setUploadingKey(`${reconcileKey}:${phase}`)
    try {
      const refWmMeta = {
        systemCode: shift.system_code,
        jobName: shift.summary_data?.job_name || shift.notes || 'Công việc',
        itemName:
          reconcileKey === '__TOTAL__'
            ? `Tham chiếu tổng (${phase === 'start' ? 'ĐẦU' : 'CUỐI'})`
            : `${itemName} (${phase === 'start' ? 'ĐẦU' : 'CUỐI'})`,
        unit: reconcileKey === '__TOTAL__' ? 'Tổng cả việc' : unit,
        userName: user?.full_name || user?.email || null,
      }
      const picked = fromCamera
        ? await capturePhotoWithCamera(refWmMeta).then(p => (p ? [p] : []))
        : await pickPhotosFromLibrary(6, refWmMeta)
      if (picked.length === 0) return
      await uploadOperationImages({
        images: picked,
        systemCode: shift.system_code,
        companyId: shift.company_id || user?.company_id || null,
        shiftId: shift.id,
        scope: 'shift',
        jobName: shift.summary_data?.job_name || shift.notes || '',
        itemName: reconcileKey === '__TOTAL__' ? 'Tham chiếu tổng' : itemName,
        unit,
        notes: `[THAM_CHIEU:${reconcileKey}:${phase}]`,
        user,
      })
      onImagesChanged?.()
    } finally {
      setUploadingKey(null)
    }
  }

  return (
    <div className="p-3 space-y-2.5 overflow-x-hidden">
      {/* Header: Tiêu đề + Mô tả + Nút Lưu màu cam (giống 100% App Android) */}
      <div className="flex items-center justify-between gap-2.5 py-0.5">
        <div className="flex-1 min-w-0">
          <div
            className={`text-[14px] font-extrabold leading-tight ${
              isDark ? 'text-slate-100' : 'text-slate-900'
            }`}
          >
            Tham chiếu Số đầu – Số đuôi
          </div>
          <div
            className={`text-[11px] mt-0.5 leading-snug ${
              isDark ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            Dữ liệu tham chiếu độc lập, không cộng vào số liệu nhập xuất.
          </div>
        </div>
        <button
          type="button"
          disabled={savingReconcile}
          onClick={() => void onSaveReconcile()}
          className="shrink-0 bg-amber-600 hover:bg-amber-700 active:scale-95 disabled:opacity-60 text-white text-xs font-extrabold px-3.5 py-2 rounded-[10px] transition"
        >
          {savingReconcile ? 'Đang lưu...' : 'Lưu'}
        </button>
      </div>

      {/* Danh sách các thẻ Accordion: Tổng cả việc + từng sản phẩm */}
      <div className="space-y-2.5">
        {rows.map(row => {
          const k = row.isTotal ? '__TOTAL__' : `${row.name}___${row.unit}`
          const defaultTarget: 'in' | 'out' | 'net' =
            row.inQty > 0 && row.outQty > 0
              ? 'net'
              : row.outQty > 0 && row.inQty === 0
                ? 'out'
                : 'in'
          const rawEntry = reconcileMap[k]
          const entry: ReconcileEntry = rawEntry
            ? {
                ...rawEntry,
                targetType: rawEntry.isManualTarget ? rawEntry.targetType : defaultTarget,
              }
            : {
                startStr: '',
                endStr: '',
                calcType: 'diff',
                targetType: defaultTarget,
                note: '',
              }

          const s = parseFloat((entry.startStr || '').replace(',', '.'))
          const e = parseFloat((entry.endStr || '').replace(',', '.'))
          const hasNums =
            (entry.startStr || '').trim() !== '' &&
            (entry.endStr || '').trim() !== '' &&
            !Number.isNaN(s) &&
            !Number.isNaN(e)
          const rawDiff = hasNums ? Math.abs(e - s) : 0
          const calcQty = hasNums
            ? Math.round((entry.calcType === 'inclusive' ? rawDiff + 1 : rawDiff) * 1000) / 1000
            : 0
          const sysQty =
            entry.targetType === 'in'
              ? row.inQty
              : entry.targetType === 'out'
                ? row.outQty
                : Math.abs(row.inQty - row.outQty)
          const delta = hasNums ? Math.round((calcQty - sysQty) * 1000) / 1000 : 0
          const isMatched = hasNums && delta === 0
          const isExpanded = !!expandedReconcileKeys[k]
          const startImgs = reconcileImagesMap[k]?.start || []
          const endImgs = reconcileImagesMap[k]?.end || []
          const hasAnyStr =
            (entry.startStr || '').trim() !== '' || (entry.endStr || '').trim() !== ''
          const hasAnyImg = startImgs.length > 0 || endImgs.length > 0

          return (
            <div
              key={k}
              className={`rounded-[14px] border p-3 transition ${
                row.isTotal
                  ? isDark
                    ? 'border-indigo-500 bg-indigo-500/10'
                    : 'border-indigo-500 bg-[#eef2ff]'
                  : isDark
                    ? 'border-slate-700/80 bg-slate-900/70'
                    : 'border-slate-200 bg-white'
              }`}
            >
              {/* Header bấm mở rộng / thu gọn */}
              <button
                type="button"
                onClick={() =>
                  setExpandedReconcileKeys(prev => ({ ...prev, [k]: !prev[k] }))
                }
                className="w-full flex items-center justify-between gap-2 text-left"
              >
                <div className="flex-1 min-w-0">
                  <div
                    className={`text-[13px] font-extrabold leading-snug break-words ${
                      isDark ? 'text-slate-100' : 'text-slate-900'
                    }`}
                  >
                    {row.isTotal ? '🌐 ' : ''}
                    {row.name}{' '}
                    {!row.isTotal && (
                      <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
                        ({row.unit})
                      </span>
                    )}
                  </div>
                  <div
                    className={`text-[11px] mt-0.5 leading-relaxed flex flex-wrap items-center gap-x-1 ${
                      isDark ? 'text-slate-400' : 'text-slate-500'
                    }`}
                  >
                    <span>
                      HT Nhập:{' '}
                      <b className={isDark ? 'text-emerald-400' : 'text-emerald-600'}>
                        +{row.inQty}
                      </b>
                    </span>
                    <span>•</span>
                    <span>
                      Xuất:{' '}
                      <b className={isDark ? 'text-rose-400' : 'text-rose-600'}>
                        -{row.outQty}
                      </b>
                    </span>
                    {hasAnyStr && (
                      <>
                        <span>•</span>
                        <span
                          className={`font-bold ${
                            isDark ? 'text-amber-300' : 'text-amber-700'
                          }`}
                        >
                          Đầu: {entry.startStr || '—'} / Đuôi: {entry.endStr || '—'}
                        </span>
                      </>
                    )}
                    {hasAnyImg && (
                      <>
                        <span>•</span>
                        <span
                          className={`font-bold ${
                            isDark ? 'text-indigo-300' : 'text-indigo-700'
                          }`}
                        >
                          📷 Đầu: {startImgs.length} / Cuối: {endImgs.length}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {hasNums && (
                    <span
                      className={`px-2 py-1 rounded-full text-[11px] font-extrabold whitespace-nowrap ${
                        isMatched
                          ? isDark
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-emerald-100 text-emerald-700'
                          : isDark
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {isMatched
                        ? `✓ Khớp (${calcQty})`
                        : `⚠ Lệch ${delta > 0 ? `+${delta}` : delta}`}
                    </span>
                  )}
                  {isExpanded ? (
                    <ChevronUp
                      className={`w-4 h-4 shrink-0 ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    />
                  ) : (
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    />
                  )}
                </div>
              </button>

              {/* Nội dung chi tiết khi mở rộng */}
              {isExpanded && (
                <div
                  className={`mt-2.5 pt-2.5 border-t space-y-2 ${
                    isDark ? 'border-slate-700/70' : 'border-slate-200/80'
                  }`}
                >
                  {row.isTotal && (
                    <div
                      className={`text-[10px] ${
                        isDark ? 'text-indigo-300' : 'text-indigo-700'
                      }`}
                    >
                      VD: Đầu ca 3 pallet không, cuối ca 10 → 7 để so với tổng cả việc.
                    </div>
                  )}

                  {/* 3 chip đối tượng so sánh */}
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { key: 'in' as const, label: `So Nhập (+${row.inQty})` },
                      { key: 'out' as const, label: `So Xuất (-${row.outQty})` },
                      {
                        key: 'net' as const,
                        label: `Cân đối (${Math.round(Math.abs(row.inQty - row.outQty) * 1000) / 1000})`,
                      },
                    ].map(opt => {
                      const active = entry.targetType === opt.key
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() =>
                            updateEntry(k, defaultTarget, {
                              targetType: opt.key,
                              isManualTarget: true,
                            })
                          }
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                            active
                              ? isDark
                                ? 'border-sky-400 bg-sky-400/15 text-sky-300'
                                : 'border-sky-600 bg-sky-100 text-sky-700'
                              : isDark
                                ? 'border-slate-700 bg-slate-800/80 text-slate-300'
                                : 'border-slate-200 bg-slate-50 text-slate-600'
                          }`}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>

                  {/* 2 ô nhập Số đầu / Số đuôi */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="min-w-0">
                      <label
                        className={`block text-[11px] font-bold mb-1 ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        Số đầu
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="VD: 6"
                        value={entry.startStr}
                        onChange={ev =>
                          updateEntry(k, defaultTarget, { startStr: ev.target.value })
                        }
                        className={`w-full px-2.5 py-2 rounded-[10px] border text-[15px] font-extrabold outline-none focus:ring-2 focus:ring-indigo-500/40 ${
                          isDark
                            ? 'bg-slate-950/70 border-slate-700 text-white placeholder:text-slate-500'
                            : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
                        }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <label
                        className={`block text-[11px] font-bold mb-1 ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        Số đuôi
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="VD: 12"
                        value={entry.endStr}
                        onChange={ev =>
                          updateEntry(k, defaultTarget, { endStr: ev.target.value })
                        }
                        className={`w-full px-2.5 py-2 rounded-[10px] border text-[15px] font-extrabold outline-none focus:ring-2 focus:ring-indigo-500/40 ${
                          isDark
                            ? 'bg-slate-950/70 border-slate-700 text-white placeholder:text-slate-500'
                            : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
                        }`}
                      />
                    </div>
                  </div>

                  {/* 2 chip chọn công thức Đếm Tồn / Đếm STT */}
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateEntry(k, defaultTarget, { calcType: 'diff' })}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                        entry.calcType === 'diff'
                          ? isDark
                            ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                            : 'border-amber-600 bg-amber-50 text-amber-700'
                          : isDark
                            ? 'border-slate-700 bg-slate-800/80 text-slate-300'
                            : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      Đếm Tồn (Đuôi - Đầu)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateEntry(k, defaultTarget, { calcType: 'inclusive' })
                      }
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                        entry.calcType === 'inclusive'
                          ? isDark
                            ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                            : 'border-amber-600 bg-amber-50 text-amber-700'
                          : isDark
                            ? 'border-slate-700 bg-slate-800/80 text-slate-300'
                            : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      Đếm STT (Đuôi - Đầu + 1)
                    </button>
                  </div>
                  <div
                    className={`text-[10px] italic ${
                      isDark ? 'text-slate-400' : 'text-slate-500'
                    }`}
                  >
                    {entry.calcType === 'diff'
                      ? '💡 VD: Đầu ca có 6, cuối ca đếm được 12 → Phát sinh 6.'
                      : '💡 VD: Làm từ số 6 đến số 12 (tính cả 2 đầu) → Tổng 7.'}
                  </div>

                  {/* Ảnh tham chiếu ĐẦU / CUỐI */}
                  {shift && (
                    <div className="pt-1 space-y-1.5">
                      {(
                        [
                          {
                            phase: 'start' as const,
                            label: 'Ảnh tham chiếu ĐẦU',
                            btnClass: isDark
                              ? 'border-sky-400 text-sky-300 bg-slate-900/90'
                              : 'border-sky-600 text-sky-700 bg-white',
                            thumbBorder: isDark ? 'border-sky-400' : 'border-sky-600',
                          },
                          {
                            phase: 'end' as const,
                            label: 'Ảnh tham chiếu CUỐI',
                            btnClass: isDark
                              ? 'border-amber-400 text-amber-300 bg-slate-900/90'
                              : 'border-amber-600 text-amber-700 bg-white',
                            thumbBorder: isDark ? 'border-amber-400' : 'border-amber-600',
                          },
                        ] as const
                      ).map(cfg => {
                        const imgs = cfg.phase === 'start' ? startImgs : endImgs
                        const isUp = uploadingKey === `${k}:${cfg.phase}`
                        return (
                          <div
                            key={cfg.phase}
                            className={`p-2 rounded-[10px] border space-y-1.5 ${
                              isDark
                                ? 'bg-slate-950/60 border-slate-700/80'
                                : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-[11px] font-bold ${
                                  isDark ? 'text-slate-300' : 'text-slate-600'
                                }`}
                              >
                                📷 {cfg.label} ({imgs.length})
                              </span>
                              <button
                                type="button"
                                disabled={isUp}
                                onClick={() =>
                                  setPhotoMenuTarget({
                                    reconcileKey: k,
                                    phase: cfg.phase,
                                    itemName: row.name,
                                    unit: row.unit,
                                  })
                                }
                                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition disabled:opacity-50 ${cfg.btnClass}`}
                              >
                                {isUp ? 'Đang tải...' : '+ Thêm'}
                              </button>
                            </div>
                            {imgs.length > 0 && (
                              <div className="flex gap-2 overflow-x-auto no-scrollbar pt-0.5">
                                {imgs.map(img => (
                                  <div
                                    key={img.id}
                                    className={`relative w-[52px] h-[52px] rounded-lg overflow-hidden border shrink-0 ${cfg.thumbBorder}`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => setPreviewImg(img)}
                                      className="w-full h-full block"
                                    >
                                      <img
                                        src={getOperationImageDisplayUrl(img)}
                                        alt={cfg.label}
                                        className="w-full h-full object-cover"
                                      />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={async ev => {
                                        ev.stopPropagation()
                                        await deleteOperationImage(img)
                                        onImagesChanged?.()
                                      }}
                                      className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/75 text-rose-300 flex items-center justify-center"
                                    >
                                      <X className="w-2.5 h-2.5" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Action sheet chọn nguồn ảnh (Chụp ảnh mới / Chọn từ thư viện) */}
      {photoMenuTarget && (
        <div
          className="fixed inset-0 z-[120] bg-black/60 flex items-end sm:items-center justify-center p-3"
          onClick={() => setPhotoMenuTarget(null)}
        >
          <div
            className={`w-full max-w-sm rounded-2xl border p-4 space-y-2.5 shadow-2xl ${
              isDark
                ? 'bg-[#1e293b] border-slate-700 text-slate-100'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
            onClick={e => e.stopPropagation()}
          >
            <div className="text-sm font-extrabold">
              Ảnh tham chiếu {photoMenuTarget.phase === 'start' ? 'ĐẦU' : 'CUỐI'}
            </div>
            <div className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Chọn nguồn ảnh:
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  void handleUploadRefPhoto(
                    photoMenuTarget.reconcileKey,
                    photoMenuTarget.phase,
                    photoMenuTarget.itemName,
                    photoMenuTarget.unit,
                    true
                  )
                }
                className="py-2.5 px-3 rounded-xl bg-sky-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                <Camera className="w-4 h-4" />
                <span>Chụp ảnh mới</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleUploadRefPhoto(
                    photoMenuTarget.reconcileKey,
                    photoMenuTarget.phase,
                    photoMenuTarget.itemName,
                    photoMenuTarget.unit,
                    false
                  )
                }
                className="py-2.5 px-3 rounded-xl bg-indigo-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                <ImageIcon className="w-4 h-4" />
                <span>Chọn từ thư viện</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => setPhotoMenuTarget(null)}
              className={`w-full py-2 rounded-xl text-xs font-bold border ${
                isDark
                  ? 'border-slate-700 text-slate-300'
                  : 'border-slate-200 text-slate-600'
              }`}
            >
              Hủy
            </button>
          </div>
        </div>
      )}

      {/* Modal xem phóng to ảnh tham chiếu */}
      {previewImg && (
        <div
          className="fixed inset-0 z-[130] bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <div
            className="relative max-w-lg w-full flex flex-col items-center gap-3"
            onClick={e => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewImg(null)}
              className="self-end w-9 h-9 rounded-full bg-white/15 text-white flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={getOperationImageDisplayUrl(previewImg)}
              alt="Xem ảnh tham chiếu"
              className="max-h-[75vh] w-auto rounded-xl object-contain border border-white/20"
            />
          </div>
        </div>
      )}
    </div>
  )
}

// ── 10. QUICK SNAP QUEUE MODAL (HÀNG CHỜ ẢNH CHỤP NHANH) ─────────────────────────
export function QuickSnapQueueModal({
  visible,
  snaps,
  openShifts,
  allProducts,
  recentProducts,
  onClose,
  onCaptureMore,
  onDeleteSnap,
  onChangeSnapShift,
  onSaveToShiftAlbum,
  onAssignSnap,
}: {
  visible: boolean
  snaps: QuickSnapItem[]
  openShifts: DeliveryShift[]
  allProducts: ShiftProductItem[]
  recentProducts: ShiftProductItem[]
  onClose: () => void
  onCaptureMore: () => void
  onDeleteSnap: (id: string) => Promise<void>
  onChangeSnapShift: (snapId: string, shift: DeliveryShift) => Promise<void>
  onSaveToShiftAlbum: (snap: QuickSnapItem) => void
  onAssignSnap: (
    snap: QuickSnapItem,
    payload: {
      product: ShiftProductItem
      direction: 'in' | 'out'
      quantity: number
      unit: string
      notes: string
    }
  ) => void
}) {
  const { isDark } = useScannerTheme()
  const [selectedId, setSelectedId] = useState<string>('')
  const [query, setQuery] = useState<string>('')
  const [selectedProduct, setSelectedProduct] = useState<ShiftProductItem | null>(null)
  const [selectedUnit, setSelectedUnit] = useState<string>('')
  const [qtyStr, setQtyStr] = useState<string>('')
  const [notes, setNotes] = useState<string>('')
  const [recentlyAssignedIds, setRecentlyAssignedIds] = useState<string[]>([])
  const [isSearchFocused, setIsSearchFocused] = useState(false)
  const [viewportHeight, setViewportHeight] = useState<number | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!visible || typeof window === 'undefined') return
    const vv = window.visualViewport
    if (!vv) return
    const update = () => setViewportHeight(vv.height)
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [visible])

  useEffect(() => {
    if (!visible) return
    if (snaps.length > 0 && !snaps.some(s => s.id === selectedId)) {
      setSelectedId(snaps[0].id)
    }
  }, [visible, snaps, selectedId])

  useEffect(() => {
    if (!visible) {
      setQuery('')
      setSelectedProduct(null)
      setSelectedUnit('')
      setQtyStr('')
      setNotes('')
      setIsSearchFocused(false)
    }
  }, [visible])

  const activeSnap = useMemo(
    () => snaps.find(s => s.id === selectedId) || snaps[0] || null,
    [snaps, selectedId]
  )

  const unitOptions = useMemo(() => {
    if (!selectedProduct) return []
    const raw =
      selectedProduct.units && selectedProduct.units.length > 0
        ? selectedProduct.units
        : [selectedProduct.defaultUnit, selectedProduct.unit].filter((u): u is string =>
            Boolean(u && u.trim())
          )
    return Array.from(new Set(raw.map(u => u.trim()).filter(Boolean))).sort((a, b) => {
      const aBox = a.toLowerCase().includes('thùng') ? 0 : 1
      const bBox = b.toLowerCase().includes('thùng') ? 0 : 1
      return aBox - bBox
    })
  }, [selectedProduct])

  useEffect(() => {
    if (!selectedProduct) {
      setSelectedUnit('')
      return
    }
    setSelectedUnit(unitOptions[0] || selectedProduct.defaultUnit || selectedProduct.unit || '')
  }, [selectedProduct, unitOptions])

  const activeShift = useMemo(
    () => (activeSnap ? openShifts.find(s => s.id === activeSnap.shiftId) || null : null),
    [openShifts, activeSnap]
  )

  const shiftPinnedProducts = useMemo(() => {
    const rawPinned: ShiftProductItem[] = Array.isArray(activeShift?.summary_data?.pinned_products)
      ? activeShift!.summary_data!.pinned_products!
      : []
    if (rawPinned.length === 0) return []
    const byId = new Map(allProducts.map(p => [p.id, p]))
    const bySku = new Map(
      allProducts.filter(p => p.sku).map(p => [String(p.sku).trim().toLowerCase(), p])
    )
    return rawPinned.map(p => {
      const fresh =
        byId.get(p.id) || (p.sku ? bySku.get(String(p.sku).trim().toLowerCase()) : undefined)
      return fresh ? { ...p, ...fresh } : p
    })
  }, [activeShift, allProducts])

  const quickPickProducts = useMemo(() => {
    const base = shiftPinnedProducts.length > 0 ? shiftPinnedProducts : recentProducts
    const byId = new Map<string, ShiftProductItem>()
    allProducts.forEach(p => byId.set(p.id, p))
    base.forEach(p => byId.set(p.id, p))

    const recentInOrder: ShiftProductItem[] = []
    const seen = new Set<string>()
    for (const id of recentlyAssignedIds) {
      const p = byId.get(id)
      if (p && !seen.has(p.id)) {
        seen.add(p.id)
        recentInOrder.push(p)
      }
    }
    for (const p of base) {
      if (!seen.has(p.id)) {
        seen.add(p.id)
        recentInOrder.push(p)
      }
    }
    return recentInOrder.slice(0, 12)
  }, [shiftPinnedProducts, recentProducts, allProducts, recentlyAssignedIds])

  useEffect(() => {
    setSelectedProduct(null)
    setQuery('')
  }, [activeSnap?.id, activeSnap?.shiftId])

  const suggestions = useMemo(() => {
    const q = normalizeViText(query.trim())
    if (!q) return []
    const tokens = q.split(/\s+/).filter(Boolean)
    const rankList = (list: ShiftProductItem[]) =>
      list
        .map(p => {
          const aliasNorm = normalizeViText(p.aliases)
          const skuNorm = normalizeViText(p.sku)
          const nameNorm = normalizeViText(p.name)
          const combined = `${aliasNorm} ${skuNorm} ${nameNorm}`
          if (!tokens.every(t => combined.includes(t))) return { p, score: 0 }
          let score = 10
          if (aliasNorm === q) score += 100
          else if (aliasNorm.includes(q)) score += 60
          if (skuNorm === q) score += 90
          else if (skuNorm.includes(q)) score += 50
          if (nameNorm.includes(q)) score += 30
          return { p, score }
        })
        .filter(x => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 8)
        .map(x => x.p)

    if (shiftPinnedProducts.length > 0) {
      const inShift = rankList(shiftPinnedProducts)
      if (inShift.length > 0) return inShift
    }
    return rankList(allProducts)
  }, [query, shiftPinnedProducts, allProducts])

  if (!visible) return null

  const parsedQty = parseFloat(qtyStr)
  const validQty = Number.isFinite(parsedQty) && parsedQty > 0 ? Math.round(parsedQty * 100) / 100 : 0

  const handleAssign = (direction: 'in' | 'out') => {
    if (!activeSnap || !selectedProduct || validQty <= 0) return
    const assignedId = selectedProduct.id
    onAssignSnap(activeSnap, {
      product: selectedProduct,
      direction,
      quantity: validQty,
      unit: selectedUnit,
      notes: notes.trim(),
    })
    setRecentlyAssignedIds(prev => [assignedId, ...prev.filter(id => id !== assignedId)])
    setSelectedProduct(null)
    setQtyStr('')
    setNotes('')
    setQuery('')
  }

  const isTypingSearch = isSearchFocused || query.trim().length > 0

  return (
    <div className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 ${isDark ? 'bg-black/80' : 'bg-slate-900/55 backdrop-blur-[2px]'}`}>
      <div
        className={`w-full max-w-md border-t sm:border rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[92dvh] shadow-2xl ${
          isDark ? 'bg-[#0f172a] border-slate-700' : 'bg-white border-slate-200'
        }`}
        style={viewportHeight ? { maxHeight: `${Math.round(viewportHeight * 0.94)}px` } : undefined}
      >
        {/* Header */}
        <div className={`flex items-center justify-between px-4 py-3 border-b ${isDark ? 'bg-[#1e293b] border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
          <div>
            <div className={`text-sm font-extrabold flex items-center gap-2 ${isDark ? 'text-white' : 'text-slate-900'}`}>
              <span>Ảnh Chụp Nhanh Chờ Gán</span>
              <span className={`px-2 py-0.5 rounded-full text-xs font-black ${isDark ? 'bg-amber-500/20 text-amber-300' : 'bg-amber-100 text-amber-800 border border-amber-200'}`}>
                {snaps.length}
              </span>
            </div>
            <div className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Chụp trước lúc bận — gán SP &amp; số lượng khi giãn nhịp
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void onCaptureMore()}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-extrabold flex items-center gap-1 transition ${
                isDark
                  ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                  : 'bg-sky-50 border-sky-200 text-sky-700 hover:bg-sky-100'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Chụp thêm</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
                isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-200/80 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {snaps.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <div className={`text-xs font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Không còn ảnh nào trong hàng chờ.
            </div>
            <button
              type="button"
              onClick={() => void onCaptureMore()}
              className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <Camera className="w-4 h-4" />
              <span>Chụp Nhanh Ngay</span>
            </button>
          </div>
        ) : (
          <>
          <div className="p-3 overflow-y-auto overflow-x-hidden overscroll-contain space-y-3 flex-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            {/* Dải thumbnail các ảnh chờ (ẩn khi đang gõ tìm kiếm để không bị bàn phím che) */}
            {!isTypingSearch && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                {snaps.map((s, idx) => {
                  const isSel = activeSnap?.id === s.id
                  const t = new Date(s.capturedAt).toLocaleTimeString('vi-VN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: false,
                  })
                  return (
                    <div
                      key={s.id}
                      onClick={() => setSelectedId(s.id)}
                      className={`relative shrink-0 w-20 rounded-xl overflow-hidden border-2 cursor-pointer transition ${
                        isSel
                          ? 'border-amber-500 ring-2 ring-amber-400/30'
                          : isDark
                          ? 'border-slate-700 opacity-75'
                          : 'border-slate-200 opacity-85'
                      }`}
                    >
                      <img
                        src={s.photo.dataUrl}
                        alt={`snap-${idx}`}
                        className="w-20 h-16 object-cover"
                      />
                      <div className={`text-[10px] font-bold text-center py-0.5 ${isDark ? 'bg-[#1e293b] text-slate-300' : 'bg-slate-50 text-slate-700'}`}>
                        {t}
                      </div>
                      <div className={`text-[9px] font-extrabold text-center px-1 pb-0.5 truncate ${isDark ? 'bg-[#0f172a] text-indigo-300' : 'bg-white text-indigo-600'}`}>
                        {s.jobName || 'Công việc'}
                      </div>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation()
                          void onDeleteSnap(s.id)
                        }}
                        title="Xóa ảnh này"
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-rose-300 flex items-center justify-center"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}

            {/* Công việc của ảnh đang chọn + Đổi CV + Lưu thẳng Album */}
            {!isTypingSearch && activeSnap && (
              <div className="space-y-1.5">
                <div className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${isDark ? 'bg-[#1e293b] border-indigo-500/40' : 'bg-indigo-50/70 border-indigo-200'}`}>
                  <div className="min-w-0 flex-1">
                    <div className={`text-[10px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>THUỘC CÔNG VIỆC:</div>
                    <div className={`text-xs font-extrabold truncate ${isDark ? 'text-indigo-200' : 'text-indigo-900'}`}>
                      {activeSnap.jobName || 'Công việc'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSaveToShiftAlbum(activeSnap)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-extrabold flex items-center gap-1 shrink-0 transition ${
                      isDark
                        ? 'bg-sky-500/20 hover:bg-sky-500/30 border-sky-400/40 text-sky-300'
                        : 'bg-sky-50 hover:bg-sky-100 border-sky-200 text-sky-700'
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Lưu thẳng Album</span>
                  </button>
                </div>

                {openShifts.length > 1 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                    <span className={`text-[10px] font-bold shrink-0 ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>Đổi CV:</span>
                    {openShifts.map(sh => {
                      const isCur = sh.id === activeSnap.shiftId
                      const shName = sh.summary_data?.job_name || sh.notes || 'Công việc'
                      return (
                        <button
                          key={sh.id}
                          type="button"
                          onClick={() => void onChangeSnapShift(activeSnap.id, sh)}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap border transition ${
                            isCur
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : isDark
                              ? 'bg-[#1e293b] border-slate-700 text-slate-300'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          {shName}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Xem lớn ảnh đang chọn (ẩn khi đang gõ tìm kiếm, thu gọn khi đã chọn SP) */}
            {!isTypingSearch && activeSnap && (
              <div
                className={`rounded-xl overflow-hidden border flex items-center justify-center transition-all ${
                  isDark ? 'border-slate-700 bg-black/50' : 'border-slate-200 bg-slate-100'
                } ${selectedProduct ? 'max-h-28' : 'max-h-44'}`}
              >
                <img
                  src={activeSnap.photo.dataUrl}
                  alt="preview"
                  className={`${selectedProduct ? 'max-h-28' : 'max-h-44'} w-auto object-contain`}
                />
              </div>
            )}

            {/* Chọn nhanh SP theo Công việc của ảnh */}
            {!isTypingSearch && quickPickProducts.length > 0 && (
              <div className="space-y-1">
                <div className={`text-[11px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  {shiftPinnedProducts.length > 0
                    ? `Sản phẩm của công việc (${shiftPinnedProducts.length}):`
                    : 'Chọn nhanh sản phẩm vừa làm:'}
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                  {quickPickProducts.map(rp => {
                    const active = selectedProduct?.id === rp.id
                    return (
                      <button
                        key={rp.id}
                        type="button"
                        onClick={() => {
                          setSelectedProduct(rp)
                          setIsSearchFocused(false)
                          searchInputRef.current?.blur()
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap border transition ${
                          active
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : isDark
                            ? 'bg-[#1e293b] border-slate-700 text-slate-300'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {rp.aliases ? `${rp.aliases} • ` : ''}
                        {rp.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Tìm SP với Autocomplete (hiển thị gợi ý ngay phía trên ô gõ để không bị bàn phím che) */}
            <div className="relative space-y-1">
              {suggestions.length > 0 && (
                <div
                  className={`rounded-xl border max-h-56 overflow-y-auto divide-y [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] ${
                    isDark
                      ? 'bg-[#1e293b] border-indigo-500/40 divide-slate-700/60'
                      : 'bg-white border-indigo-200 divide-slate-100 shadow-sm'
                  }`}
                >
                  {suggestions.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => {
                        setSelectedProduct(p)
                        setQuery('')
                        setIsSearchFocused(false)
                        searchInputRef.current?.blur()
                      }}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition ${
                        isDark ? 'hover:bg-slate-800' : 'hover:bg-indigo-50/50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className={`text-xs font-bold break-words leading-snug ${isDark ? 'text-white' : 'text-slate-900'}`}>
                          {p.name}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          {p.aliases && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                                isDark ? 'bg-amber-500/20 text-amber-300' : 'bg-amber-50 text-amber-700 border border-amber-200'
                              }`}
                            >
                              {p.aliases}
                            </span>
                          )}
                          {p.sku && (
                            <span className={`text-[10px] font-bold ${isDark ? 'text-indigo-400' : 'text-indigo-600'}`}>
                              {p.sku}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className={`text-[10px] font-extrabold shrink-0 ${isDark ? 'text-slate-400' : 'text-indigo-600'}`}>
                        Chọn
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div
                className={`flex items-center gap-2 px-3 py-2 rounded-xl border focus-within:border-indigo-500 ${
                  isDark ? 'bg-[#1e293b] border-slate-700' : 'bg-white border-slate-300'
                }`}
              >
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onFocus={() => setIsSearchFocused(true)}
                  onBlur={() => setTimeout(() => setIsSearchFocused(false), 120)}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Gõ tên viết tắt (alias), SKU, tên SP..."
                  className={`w-full bg-transparent text-xs focus:outline-none ${
                    isDark ? 'text-white placeholder-slate-500' : 'text-slate-900 placeholder-slate-400'
                  }`}
                />
                {query && (
                  <button
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => setQuery('')}
                    className={`transition ${isDark ? 'text-slate-400 hover:text-white' : 'text-slate-400 hover:text-slate-700'}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* SP đang chọn + ĐVT + Số lượng */}
            {selectedProduct && (
              <div className={`rounded-xl p-3 border space-y-2.5 ${isDark ? 'bg-[#1e293b] border-indigo-500/40' : 'bg-slate-50 border-indigo-200'}`}>
                <div className={`text-xs font-extrabold ${isDark ? 'text-white' : 'text-slate-900'}`}>{selectedProduct.name}</div>

                {unitOptions.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                    <span className={`text-[11px] font-bold shrink-0 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>ĐVT:</span>
                    {unitOptions.map(u => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setSelectedUnit(u)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap border transition ${
                          selectedUnit === u
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : isDark
                            ? 'bg-[#0f172a] border-slate-700 text-slate-300'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    inputMode="decimal"
                    value={qtyStr}
                    onChange={e => setQtyStr(e.target.value)}
                    placeholder="Nhập số lượng..."
                    className={`min-w-0 flex-1 px-3 py-2 rounded-xl border text-sm font-black focus:outline-none focus:border-indigo-500 ${
                      isDark
                        ? 'bg-[#0f172a] border-slate-700 text-white placeholder-slate-500'
                        : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
                    }`}
                  />
                  {[1, 5, 10, 20].map(d => (
                    <button
                      key={d}
                      type="button"
                      onClick={() =>
                        setQtyStr(prev => {
                          const c = parseFloat(prev || '0') || 0
                          return String(Math.round((c + d) * 100) / 100)
                        })
                      }
                      className={`shrink-0 px-2 py-2 rounded-lg border text-xs font-extrabold transition ${
                        isDark
                          ? 'bg-[#0f172a] border-slate-700 text-indigo-300'
                          : 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100'
                      }`}
                    >
                      +{d}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="Ghi chú (tùy chọn)..."
                  className={`w-full px-3 py-1.5 rounded-xl border text-xs focus:outline-none ${
                    isDark
                      ? 'bg-[#0f172a] border-slate-700 text-white placeholder-slate-500'
                      : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
                  }`}
                />
              </div>
            )}
          </div>
          {selectedProduct && (
            <div className={`grid grid-cols-2 gap-2 px-3 py-2.5 border-t shrink-0 ${isDark ? 'bg-[#0f172a] border-slate-800' : 'bg-white border-slate-200'}`}>
              <button
                type="button"
                disabled={validQty <= 0}
                onClick={() => handleAssign('in')}
                className={`py-2.5 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 transition ${
                  validQty <= 0
                    ? isDark
                      ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm'
                }`}
              >
                <ArrowDownCircle className="w-4 h-4" />
                <span>NHẬP KHO (+)</span>
              </button>
              <button
                type="button"
                disabled={validQty <= 0}
                onClick={() => handleAssign('out')}
                className={`py-2.5 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 transition ${
                  validQty <= 0
                    ? isDark
                      ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                    : 'bg-rose-600 hover:bg-rose-500 text-white shadow-sm'
                }`}
              >
                <ArrowUpCircle className="w-4 h-4" />
                <span>XUẤT KHO (-)</span>
              </button>
            </div>
          )}
        </>
        )}
      </div>
    </div>
  )
}
