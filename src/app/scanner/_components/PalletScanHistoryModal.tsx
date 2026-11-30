'use client'

import React, { useEffect, useMemo, useState, useCallback } from 'react'
import {
  Clock,
  X,
  RefreshCw,
  Loader2,
  CheckCircle2,
  User,
  Inbox,
  BarChart3,
  List,
  Users,
  Package,
  Smartphone,
  Calendar,
} from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { CalendarPickerModal } from './operations/OperationsModals'

export interface WebPalletScanHistoryItem {
  pallet_stt: string
  box_count: number
  total_weight: number
  product_name: string
  pallet_tag: string | null
  lot_id: string | null
  lot_code: string | null
  created_by: string | null
  created_by_name: string
  device_platform: string | null
  created_at: string
}

interface PalletScanHistoryModalProps {
  visible: boolean
  isDark: boolean
  systemCode: string
  currentUserId?: string | null
  currentUserName?: string | null
  onClose: () => void
}

function toLocalDateKey(isoStr: string): string {
  const d = new Date(isoStr)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function formatShortDateLabel(dates: string[]): string {
  if (dates.length === 0) return 'Chọn ngày'
  if (dates.length === 1) {
    const parts = dates[0].split('-')
    return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dates[0]
  }
  return `${dates.length} ngày`
}

export function PalletScanHistoryModal({
  visible,
  isDark,
  systemCode,
  currentUserId,
  currentUserName,
  onClose,
}: PalletScanHistoryModalProps) {
  const [daysFilter, setDaysFilter] = useState<1 | 3 | 7 | 0>(1)
  const [selectedDates, setSelectedDates] = useState<string[]>([])
  const [isCalendarOpen, setIsCalendarOpen] = useState(false)
  const [availableDateKeys, setAvailableDateKeys] = useState<string[]>([])
  const [creatorFilter, setCreatorFilter] = useState<string>('ALL')
  const [showStats, setShowStats] = useState(false)
  const [items, setItems] = useState<WebPalletScanHistoryItem[]>([])
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const loadHistory = useCallback(
    async (days: 1 | 3 | 7 | 0) => {
      setLoading(true)
      setErrorMsg(null)
      try {
        const { data, error } = await (supabase as any).rpc('get_pallet_scan_history', {
          p_system_code: systemCode || 'KHO_DONG_LANH',
          p_days: days,
          p_limit: days === 0 ? 500 : 150,
        })
        if (error) throw error
        const mapped: WebPalletScanHistoryItem[] = (Array.isArray(data) ? data : []).map((row: any) => ({
          pallet_stt: String(row.pallet_stt || ''),
          box_count: Number(row.box_count) || 0,
          total_weight: Number(row.total_weight) || 0,
          product_name: String(row.product_name || ''),
          pallet_tag: row.pallet_tag ? String(row.pallet_tag) : null,
          lot_id: row.lot_id ? String(row.lot_id) : null,
          lot_code: row.lot_code ? String(row.lot_code) : null,
          created_by: row.created_by ? String(row.created_by) : null,
          created_by_name: String(row.created_by_name || 'Không rõ'),
          device_platform: row.device_platform ? String(row.device_platform) : null,
          created_at: String(row.created_at || new Date().toISOString()),
        }))
        setItems(mapped)
        setAvailableDateKeys(prev => {
          const next = new Set(prev)
          mapped.forEach(it => {
            const dk = toLocalDateKey(it.created_at)
            if (dk) next.add(dk)
          })
          return Array.from(next)
        })
      } catch (err: any) {
        setErrorMsg(err?.message || 'Không thể tải lịch sử Pallet')
      } finally {
        setLoading(false)
      }
    },
    [systemCode]
  )

  const handleOpenCalendar = useCallback(async () => {
    setIsCalendarOpen(true)
    try {
      const { data, error } = await (supabase as any).rpc('get_pallet_scan_history', {
        p_system_code: systemCode || 'KHO_DONG_LANH',
        p_days: 0,
        p_limit: 500,
      })
      if (!error && Array.isArray(data)) {
        const dateSet = new Set<string>()
        data.forEach((row: any) => {
          const dk = toLocalDateKey(String(row.created_at || ''))
          if (dk) dateSet.add(dk)
        })
        setAvailableDateKeys(Array.from(dateSet))
      }
    } catch {
      // ignore
    }
  }, [systemCode])

  useEffect(() => {
    if (visible) {
      loadHistory(selectedDates.length > 0 ? 0 : daysFilter)
    }
  }, [visible, daysFilter, selectedDates.length, loadHistory])

  const dateFilteredItems = useMemo(() => {
    if (selectedDates.length === 0) return items
    const allowed = new Set(selectedDates)
    return items.filter(it => allowed.has(toLocalDateKey(it.created_at)))
  }, [items, selectedDates])

  const creatorOptions = useMemo(() => {
    const names = new Set<string>()
    dateFilteredItems.forEach(it => {
      if (it.created_by_name && it.created_by_name !== 'Không rõ') {
        names.add(it.created_by_name)
      }
    })
    return Array.from(names)
  }, [dateFilteredItems])

  const filteredItems = useMemo(() => {
    if (creatorFilter === 'ALL') return dateFilteredItems
    if (creatorFilter === 'ME') {
      return dateFilteredItems.filter(
        it =>
          (currentUserId && it.created_by === currentUserId) ||
          (currentUserName && it.created_by_name === currentUserName)
      )
    }
    return dateFilteredItems.filter(it => it.created_by_name === creatorFilter)
  }, [dateFilteredItems, creatorFilter, currentUserId, currentUserName])

  const stats = useMemo(() => {
    const totalPallets = filteredItems.length
    let approvedPallets = 0
    let pendingPallets = 0
    let totalBoxes = 0
    let totalWeight = 0

    const byProductMap = new Map<string, { name: string; pallets: number; boxes: number; weight: number }>()
    const byCreatorMap = new Map<
      string,
      { name: string; userId: string | null; pallets: number; approved: number; pending: number; boxes: number; weight: number }
    >()
    const byDeviceMap = new Map<string, { name: string; pallets: number; boxes: number; weight: number }>()

    for (const item of filteredItems) {
      const isApp = !!item.lot_id
      if (isApp) approvedPallets++
      else pendingPallets++

      const bCount = Number(item.box_count) || 0
      const wVal = Number(item.total_weight) || 0
      totalBoxes += bCount
      totalWeight += wVal

      const prodName = (item.product_name || 'Chưa rõ sản phẩm').trim()
      const prevProd = byProductMap.get(prodName) || { name: prodName, pallets: 0, boxes: 0, weight: 0 }
      prevProd.pallets += 1
      prevProd.boxes += bCount
      prevProd.weight += wVal
      byProductMap.set(prodName, prevProd)

      const creatorName = (item.created_by_name || 'Không rõ').trim()
      const prevCreator = byCreatorMap.get(creatorName) || {
        name: creatorName,
        userId: item.created_by || null,
        pallets: 0,
        approved: 0,
        pending: 0,
        boxes: 0,
        weight: 0,
      }
      prevCreator.pallets += 1
      if (isApp) prevCreator.approved += 1
      else prevCreator.pending += 1
      prevCreator.boxes += bCount
      prevCreator.weight += wVal
      byCreatorMap.set(creatorName, prevCreator)

      const devName = (item.device_platform || 'Khác / Chưa rõ').trim()
      const prevDev = byDeviceMap.get(devName) || { name: devName, pallets: 0, boxes: 0, weight: 0 }
      prevDev.pallets += 1
      prevDev.boxes += bCount
      prevDev.weight += wVal
      byDeviceMap.set(devName, prevDev)
    }

    return {
      totalPallets,
      approvedPallets,
      pendingPallets,
      totalBoxes,
      totalWeight,
      byProduct: Array.from(byProductMap.values()).sort((a, b) => b.pallets - a.pallets || b.boxes - a.boxes),
      byCreator: Array.from(byCreatorMap.values()).sort((a, b) => b.pallets - a.pallets || b.boxes - a.boxes),
      byDevice: Array.from(byDeviceMap.values()).sort((a, b) => b.pallets - a.pallets),
    }
  }, [filteredItems])

  if (!visible) return null

  return (
    <>
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-2 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-2xl h-[calc(100dvh-1.5rem)] max-h-[92vh] flex flex-col rounded-2xl border p-3.5 shadow-2xl ${
          isDark
            ? 'bg-[#0f172a] border-slate-700 text-white'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            {showStats ? <BarChart3 size={18} className="text-sky-400 shrink-0" /> : <Clock size={18} className="text-sky-400 shrink-0" />}
            <h3 className="text-sm font-black truncate">
              {showStats ? 'Thống Kê Tạo Pallet' : 'Lịch Sử Tạo Pallet'}
            </h3>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowStats(v => !v)}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                showStats
                  ? 'bg-sky-600 border-sky-400 text-white'
                  : isDark
                    ? 'bg-slate-800 border-slate-700 text-sky-400 hover:bg-slate-700'
                    : 'bg-sky-50 border-sky-200 text-sky-700 hover:bg-sky-100'
              }`}
              title={showStats ? 'Xem danh sách Pallet' : 'Xem thống kê chi tiết'}
            >
              {showStats ? <List size={14} /> : <BarChart3 size={14} />}
              <span>{showStats ? 'Danh sách' : 'Thống kê'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Bộ lọc thời gian + Lịch chọn ngày */}
        <div className="flex items-center gap-1.5 mb-2">
          {([
            { label: 'Hôm nay', days: 1 as const },
            { label: '3 ngày', days: 3 as const },
            { label: '7 ngày', days: 7 as const },
            { label: 'Tất cả', days: 0 as const },
          ]).map(opt => {
            const active = selectedDates.length === 0 && daysFilter === opt.days
            return (
              <button
                key={opt.days}
                type="button"
                disabled={loading}
                onClick={() => {
                  setSelectedDates([])
                  setDaysFilter(opt.days)
                }}
                className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                  active
                    ? 'bg-sky-600 border-sky-400 text-white'
                    : isDark
                      ? 'bg-slate-800/80 border-slate-700 text-slate-300'
                      : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
              >
                {opt.label}
              </button>
            )
          })}
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleOpenCalendar()}
            className={`shrink-0 flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${
              selectedDates.length > 0
                ? 'bg-sky-600 border-sky-400 text-white'
                : isDark
                  ? 'bg-slate-800/80 border-slate-700 text-sky-400'
                  : 'bg-sky-50 border-sky-200 text-sky-700'
            }`}
          >
            <Calendar size={13} />
            <span>{formatShortDateLabel(selectedDates)}</span>
          </button>
        </div>

        {/* Bộ lọc nhân viên */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 mb-1">
          <button
            type="button"
            onClick={() => setCreatorFilter('ALL')}
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 transition ${
              creatorFilter === 'ALL'
                ? 'bg-indigo-600 border-indigo-400 text-white'
                : isDark
                  ? 'bg-slate-800/80 border-slate-700 text-slate-300'
                  : 'bg-slate-100 border-slate-200 text-slate-600'
            }`}
          >
            Tất cả NV ({dateFilteredItems.length})
          </button>

          <button
            type="button"
            onClick={() => setCreatorFilter('ME')}
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 transition ${
              creatorFilter === 'ME'
                ? 'bg-emerald-600 border-emerald-400 text-white'
                : isDark
                  ? 'bg-slate-800/80 border-slate-700 text-slate-300'
                  : 'bg-slate-100 border-slate-200 text-slate-600'
            }`}
          >
            Của tôi
          </button>

          {creatorOptions.map(name => {
            const active = creatorFilter === name
            return (
              <button
                key={name}
                type="button"
                onClick={() => setCreatorFilter(name)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 transition ${
                  active
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : isDark
                      ? 'bg-slate-800/80 border-slate-700 text-slate-300'
                      : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
              >
                {name}
              </button>
            )
          })}
        </div>

        {/* Sub-header */}
        <div className="flex items-center justify-between text-xs mb-2 gap-2 flex-wrap">
          <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
            Hiển thị <strong className={isDark ? 'text-white' : 'text-slate-900'}>{filteredItems.length}</strong> Pallet
            {' · '}
            <strong className="text-sky-400">{stats.totalBoxes.toLocaleString('vi-VN')} thùng</strong>
            {' · '}
            <strong className="text-emerald-400">{stats.totalWeight.toLocaleString('vi-VN')} Kg</strong>
          </span>
          <button
            type="button"
            onClick={() => loadHistory(selectedDates.length > 0 ? 0 : daysFilter)}
            disabled={loading}
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800/80 text-sky-400 text-[11px] font-bold"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            <span>Làm mới</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-2.5 pr-0.5">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-400">
              <Loader2 size={22} className="animate-spin text-sky-400 mb-2" />
              <span className="text-xs">Đang tải lịch sử Pallet...</span>
            </div>
          ) : errorMsg ? (
            <div className="py-8 text-center text-xs text-rose-400">{errorMsg}</div>
          ) : filteredItems.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-400 text-center">
              <Inbox size={32} className="mb-2 opacity-60" />
              <span className="text-xs">
                {selectedDates.length > 0
                  ? 'Không có Pallet nào trong ngày đã chọn.'
                  : daysFilter === 1
                    ? 'Hôm nay chưa có Pallet nào được gửi lên.'
                    : 'Không tìm thấy Pallet nào phù hợp bộ lọc.'}
              </span>
            </div>
          ) : showStats ? (
            /* ── THỐNG KÊ ĐẦY ĐỦ ── */
            <div className="space-y-3">
              {/* 4 ô KPI */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="text-[10px] font-bold uppercase text-slate-400">Tổng Pallet</div>
                  <div className="text-xl font-black mt-0.5">{stats.totalPallets}</div>
                  <div className="text-[10px] mt-0.5">
                    <span className="text-emerald-400 font-bold">{stats.approvedPallets} duyệt</span>
                    {' · '}
                    <span className="text-amber-400 font-bold">{stats.pendingPallets} chờ</span>
                  </div>
                </div>

                <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="text-[10px] font-bold uppercase text-slate-400">Tổng Thùng / Kg</div>
                  <div className="text-lg font-black text-sky-400 mt-0.5">
                    {stats.totalBoxes.toLocaleString('vi-VN')} <span className="text-[11px] text-slate-400">th</span>
                  </div>
                  <div className="text-[11px] font-extrabold text-emerald-400">
                    {stats.totalWeight.toLocaleString('vi-VN')} Kg
                  </div>
                </div>

                <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="text-[10px] font-bold uppercase text-slate-400">Loại sản phẩm</div>
                  <div className="text-xl font-black text-amber-400 mt-0.5">{stats.byProduct.length}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">Mặt hàng khác nhau</div>
                </div>

                <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="text-[10px] font-bold uppercase text-slate-400">Nhân viên tạo</div>
                  <div className="text-xl font-black text-indigo-400 mt-0.5">{stats.byCreator.length}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">Người đã gửi Pallet</div>
                </div>
              </div>

              {/* Ai tạo bao nhiêu */}
              <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex items-center gap-1.5 text-xs font-extrabold mb-2">
                  <Users size={14} className="text-indigo-400" />
                  <span>Ai tạo bao nhiêu ({stats.byCreator.length} NV)</span>
                </div>
                <div className="divide-y divide-slate-800/70">
                  {stats.byCreator.map(c => {
                    const pct = Math.round((c.pallets / Math.max(1, stats.totalPallets)) * 100)
                    const isMine =
                      (currentUserId && c.userId === currentUserId) ||
                      (currentUserName && c.name === currentUserName)
                    return (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => {
                          setCreatorFilter(c.name)
                          setShowStats(false)
                        }}
                        className="w-full text-left py-2 hover:bg-slate-800/30 rounded px-1 transition"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <User size={13} className={isMine ? 'text-emerald-400' : 'text-sky-400'} />
                            <span className="text-xs font-bold truncate">{c.name}</span>
                            {isMine && (
                              <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold">
                                Tôi
                              </span>
                            )}
                          </div>
                          <span className="text-xs font-black text-sky-400 shrink-0">
                            {c.pallets} Pallet ({pct}%)
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden mb-1">
                          <div
                            className={`h-full rounded-full ${isMine ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>
                            {c.boxes.toLocaleString('vi-VN')} thùng · {c.weight.toLocaleString('vi-VN')} Kg
                          </span>
                          <span>
                            <span className="text-emerald-400">{c.approved} duyệt</span> /{' '}
                            <span className="text-amber-400">{c.pending} chờ</span>
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Theo sản phẩm */}
              <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex items-center gap-1.5 text-xs font-extrabold mb-2">
                  <Package size={14} className="text-amber-400" />
                  <span>Theo sản phẩm ({stats.byProduct.length} loại)</span>
                </div>
                <div className="divide-y divide-slate-800/70">
                  {stats.byProduct.map(p => {
                    const pct = Math.round((p.pallets / Math.max(1, stats.totalPallets)) * 100)
                    return (
                      <div key={p.name} className="py-2">
                        <div className="flex items-start justify-between gap-2 mb-1">
                          <span className="text-xs font-bold flex-1">{p.name}</span>
                          <span className="text-xs font-black text-amber-400 shrink-0">
                            {p.pallets} PL ({pct}%)
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden mb-1">
                          <div className="h-full bg-amber-500 rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {p.boxes.toLocaleString('vi-VN')} thùng · {p.weight.toLocaleString('vi-VN')} Kg
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Theo nguồn / thiết bị */}
              {stats.byDevice.length > 0 && (
                <div className={`p-3 rounded-xl border ${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="flex items-center gap-1.5 text-xs font-extrabold mb-2">
                    <Smartphone size={14} className="text-sky-400" />
                    <span>Theo nguồn / thiết bị</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {stats.byDevice.map(d => (
                      <div
                        key={d.name}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] ${isDark ? 'bg-slate-800' : 'bg-white border border-slate-200'}`}
                      >
                        <div className="font-extrabold">{d.name}</div>
                        <div className="text-[10px] text-slate-400">
                          {d.pallets} PL · {d.boxes} thùng
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* ── DANH SÁCH PALLET ── */
            filteredItems.map(item => {
              const isApproved = !!item.lot_id
              const isMine =
                (currentUserId && item.created_by === currentUserId) ||
                (currentUserName && item.created_by_name === currentUserName)
              return (
                <div
                  key={`${item.pallet_stt}-${item.created_at}`}
                  className={`p-2.5 rounded-xl border ${
                    isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-black text-xs">STT: {item.pallet_stt}</span>
                        <span className="text-[11px] text-slate-400 font-semibold">
                          {item.box_count} thùng • {item.total_weight} Kg
                        </span>
                      </div>

                      {item.pallet_tag && (
                        <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-orange-500/20 border border-orange-500/40 text-orange-300 text-[10px] font-bold">
                          {item.pallet_tag}
                        </span>
                      )}

                      {item.product_name && (
                        <p className={`text-[11px] mt-1 line-clamp-2 ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                          {item.product_name}
                        </p>
                      )}

                      <div className="flex items-center flex-wrap gap-1.5 mt-1.5 text-[10px]">
                        <span
                          className={`inline-flex items-center gap-1 font-bold ${
                            isMine ? 'text-emerald-400' : 'text-sky-400'
                          }`}
                        >
                          <User size={11} />
                          {item.created_by_name}
                        </span>
                        {isMine && (
                          <span className="px-1 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[9px]">
                            Tôi
                          </span>
                        )}
                        {item.device_platform && (
                          <span className="px-1 py-0.2 rounded bg-slate-800 text-slate-400 font-semibold text-[9px]">
                            {item.device_platform}
                          </span>
                        )}
                        <span className="text-slate-500">
                          •{' '}
                          {new Date(item.created_at).toLocaleTimeString('vi-VN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          {new Date(item.created_at).toLocaleDateString('vi-VN')}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {isApproved ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-bold">
                          <CheckCircle2 size={11} />
                          Đã duyệt
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-bold">
                          <Clock size={11} />
                          Chờ duyệt
                        </span>
                      )}
                      {item.lot_code && (
                        <span className="font-mono text-[9px] text-slate-500 font-bold">{item.lot_code}</span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end mt-2.5 pt-2 border-t border-slate-800/60">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>

      <CalendarPickerModal
        visible={isCalendarOpen}
        onClose={() => setIsCalendarOpen(false)}
        selectedDates={selectedDates}
        availableDateKeys={availableDateKeys}
        title="Chọn ngày xem Lịch Sử Tạo Pallet"
        isMultiSelect={true}
        onConfirm={dates => {
          setIsCalendarOpen(false)
          setSelectedDates(dates)
          if (dates.length > 0) {
            setDaysFilter(0)
          }
        }}
      />
    </>
  )
}
