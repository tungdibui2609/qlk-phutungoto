'use client'

import React, { useState, useEffect, useRef } from 'react'
import { CheckCircle2, X, Copy, Save, RotateCcw, Scan, Fingerprint, Mic, Square } from 'lucide-react'
import type { PendingStampData } from './types'
import { decodeStampBox } from '@/lib/stampDecoder'
import { scannerAlert } from './ScannerDialog'
import { suggestLine1Fixes, suggestLine2Fixes, diagnoseLine2Errors } from '@/lib/stampSmartSuggest'
import { supabase } from '@/lib/supabaseClient'

interface StampModalsProps {
  activePalletStt: string
  pendingStamp: PendingStampData | null
  setPendingStamp: React.Dispatch<React.SetStateAction<PendingStampData | null>>
  stampWeight: string
  setStampWeight: React.Dispatch<React.SetStateAction<string>>
  stampCount: string
  setStampCount: React.Dispatch<React.SetStateAction<string>>
  stampDictMap: Record<string, Record<string, string>>
  handleSaveStampBox: () => Promise<void>
  isManualStampModal: boolean
  setIsManualStampModal: React.Dispatch<React.SetStateAction<boolean>>
  manualStampLine1: string
  setManualStampLine1: React.Dispatch<React.SetStateAction<string>>
  manualStampLine2: string
  setManualStampLine2: React.Dispatch<React.SetStateAction<string>>
  targetQty?: number
  currentBoxesCount?: number
}

export function StampModals({
  activePalletStt,
  pendingStamp,
  setPendingStamp,
  stampWeight,
  setStampWeight,
  stampCount,
  setStampCount,
  stampDictMap,
  handleSaveStampBox,
  isManualStampModal,
  setIsManualStampModal,
  manualStampLine1,
  setManualStampLine1,
  manualStampLine2,
  setManualStampLine2,
  targetQty = 30,
  currentBoxesCount = 0,
}: StampModalsProps) {
  const remainingBoxes = Math.max(1, targetQty - currentBoxesCount)
  const countNum = parseInt(stampCount, 10) || 1

  const DAILY_HISTORY_KEY = 'daily_stamp_history_v1'
  const getTodayKey = () => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  const [dailyHistory, setDailyHistory] = useState<
    Array<{ line1: string; line2: string; productTitle: string; traceSummary: string; updatedAt: string }>
  >([])
  const [recentCorpus, setRecentCorpus] = useState<{
    line1List: Array<{ line1: string; productTitle?: string }>
    line2List: string[]
  }>({ line1List: [], line2List: [] })
  const [activeVoiceField, setActiveVoiceField] = useState<'line1' | 'line2' | null>(null)
  const recognitionRef = useRef<any>(null)

  useEffect(() => {
    if (!isManualStampModal) {
      try {
        recognitionRef.current?.stop?.()
      } catch {}
      setActiveVoiceField(null)
      return
    }
    try {
      const raw = localStorage.getItem(DAILY_HISTORY_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed?.date === getTodayKey() && Array.isArray(parsed.items)) {
          setDailyHistory(parsed.items.slice(0, 10))
        } else {
          setDailyHistory([])
        }
      }
      const cachedCorpus = localStorage.getItem('stamp_corpus_cache_v1')
      if (cachedCorpus) {
        const p = JSON.parse(cachedCorpus)
        if (Array.isArray(p?.line1List) && Array.isArray(p?.line2List)) {
          setRecentCorpus(p)
        }
      }
    } catch {}

    // Nạp thêm dữ liệu lịch sử dấu đóng từ Supabase (cache offline để lần sau dùng tức thì)
    void (async () => {
      try {
        const { data } = await supabase
          .from('box_labels')
          .select('metadata')
          .not('metadata->stamp_line2', 'is', null)
          .order('created_at', { ascending: false })
          .limit(200)
        if (Array.isArray(data) && data.length > 0) {
          const l1Map = new Map<string, { line1: string; productTitle?: string }>()
          const l2Set = new Set<string>()
          data.forEach((row: any) => {
            const m = row?.metadata || {}
            const l1 = String(m.stamp_line1 || '').trim()
            const l2 = String(m.stamp_line2 || '').replace(/[^0-9]/g, '')
            if (l1 && !l1Map.has(l1)) {
              l1Map.set(l1, { line1: l1, productTitle: m.product_name || m.productTitle || undefined })
            }
            if (l2.length === 16) l2Set.add(l2)
          })
          const nextCorpus = {
            line1List: Array.from(l1Map.values()),
            line2List: Array.from(l2Set),
          }
          setRecentCorpus(nextCorpus)
          try {
            localStorage.setItem('stamp_corpus_cache_v1', JSON.stringify(nextCorpus))
          } catch {}
        }
      } catch {}
    })()
  }, [isManualStampModal])

  const recordDailyHistory = (line1: string, line2: string, productTitle: string, traceSummary: string) => {
    const l1 = line1.trim()
    const l2 = line2.trim()
    if (!l1 && !l2) return
    const today = getTodayKey()
    setDailyHistory(prev => {
      const next = [
        { line1: l1, line2: l2, productTitle, traceSummary, updatedAt: new Date().toISOString() },
        ...prev.filter(i => !(i.line1 === l1 && i.line2 === l2)),
      ].slice(0, 10)
      try {
        localStorage.setItem(DAILY_HISTORY_KEY, JSON.stringify({ date: today, items: next }))
      } catch {}
      return next
    })
  }

  const toggleWebVoice = (field: 'line1' | 'line2') => {
    if (activeVoiceField === field) {
      try {
        recognitionRef.current?.stop?.()
      } catch {}
      setActiveVoiceField(null)
      return
    }
    try {
      recognitionRef.current?.stop?.()
    } catch {}

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SpeechRec) {
      scannerAlert({
        title: 'Trình duyệt không hỗ trợ Mic trực tiếp',
        message: 'Vui lòng dùng Chrome/Edge hoặc bấm biểu tượng Micro trên bàn phím điện thoại.',
        variant: 'warning',
      })
      return
    }
    const rec = new SpeechRec()
    rec.lang = 'vi-VN'
    rec.interimResults = true
    rec.continuous = false
    rec.onresult = (ev: any) => {
      let transcript = ''
      for (let i = 0; i < ev.results.length; i++) {
        transcript += ev.results[i][0]?.transcript || ''
      }
      const cleaned = sanitizeVoiceDigits(transcript, field === 'line1')
      if (field === 'line1') setManualStampLine1(cleaned)
      else setManualStampLine2(cleaned)
    }
    rec.onerror = () => setActiveVoiceField(null)
    rec.onend = () => setActiveVoiceField(null)
    recognitionRef.current = rec
    setActiveVoiceField(field)
    rec.start()
  }

  const sanitizeVoiceDigits = (raw: string, allowDash: boolean): string => {
    if (!raw) return ''
    let s = raw.toLowerCase()
    const replacements: Array<[RegExp, string]> = [
      [/\b(gạch\s*ngang|gạch|trừ)\b/g, ''],
      [/\b(không|ko|linh)\b/g, '0'],
      [/\b(một|mốt)\b/g, '1'],
      [/\b(hai)\b/g, '2'],
      [/\b(ba)\b/g, '3'],
      [/\b(bốn|tư)\b/g, '4'],
      [/\b(năm|lăm)\b/g, '5'],
      [/\b(sáu)\b/g, '6'],
      [/\b(bảy|bẩy)\b/g, '7'],
      [/\b(tám)\b/g, '8'],
      [/\b(chín)\b/g, '9'],
    ]
    for (const [re, val] of replacements) {
      s = s.replace(re, val)
    }
    const digits = s.replace(/[^0-9]/g, '')
    if (allowDash && digits.length > 12) {
      return `${digits.slice(0, 12)}-${digits.slice(12)}`
    }
    return digits
  }

  return (
    <>
      {/* ── MODAL 1: XÁC NHẬN KẾT QUẢ ĐỌC CON DẤU ─────────────────── */}
      {pendingStamp && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-[#111827] border border-amber-500/40 rounded-2xl p-4 space-y-3 shadow-2xl max-h-[92vh] overflow-y-auto overscroll-contain">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={18} className="text-emerald-400" />
                <h3 className="text-xs font-black text-emerald-400 uppercase tracking-wider">
                  ĐÃ ĐỌC ĐƯỢC CON DẤU
                </h3>
              </div>
              <button
                onClick={() => setPendingStamp(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            {/* Inputs Dòng 1 & Dòng 2 */}
            <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2.5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-extrabold text-amber-300 uppercase tracking-wide">
                    DÒNG 1 (MÃ SẢN PHẨM):
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">
                    {pendingStamp.stamp_line1.length} ký tự
                  </span>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="text"
                    value={pendingStamp.stamp_line1}
                    onChange={e => {
                      const val = sanitizeVoiceDigits(e.target.value, true)
                      const dec = decodeStampBox(
                        {
                          metadata: {
                            scan_type: 'stamp',
                            stamp_line1: val,
                            stamp_line2: pendingStamp.stamp_line2,
                          },
                        },
                        stampDictMap
                      )
                      setPendingStamp({ ...pendingStamp, stamp_line1: val, decoded: dec })
                    }}
                    placeholder="Chưa phát hiện dòng 1"
                    className="w-full px-3 py-2 pr-8 rounded-lg bg-[#1e293b] border border-slate-600 font-mono text-sm font-black text-amber-400 focus:outline-hidden focus:border-amber-400"
                  />
                  {pendingStamp.stamp_line1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const dec = decodeStampBox(
                          {
                            metadata: {
                              scan_type: 'stamp',
                              stamp_line1: '',
                              stamp_line2: pendingStamp.stamp_line2,
                            },
                          },
                          stampDictMap
                        )
                        setPendingStamp({ ...pendingStamp, stamp_line1: '', decoded: dec })
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-extrabold text-emerald-300 uppercase tracking-wide">
                    DÒNG 2 (DÃY SỐ PHỤ / NGUỒN GỐC):
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">
                    {pendingStamp.stamp_line2.length} ký tự
                  </span>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="text"
                    value={pendingStamp.stamp_line2}
                    onChange={e => {
                      const val = sanitizeVoiceDigits(e.target.value, false)
                      const dec = decodeStampBox(
                        {
                          metadata: {
                            scan_type: 'stamp',
                            stamp_line1: pendingStamp.stamp_line1,
                            stamp_line2: val,
                          },
                        },
                        stampDictMap
                      )
                      setPendingStamp({ ...pendingStamp, stamp_line2: val, decoded: dec })
                    }}
                    placeholder="Chưa phát hiện dòng 2"
                    className="w-full px-3 py-2 pr-8 rounded-lg bg-[#1e293b] border border-slate-600 font-mono text-sm font-black text-emerald-400 focus:outline-hidden focus:border-emerald-400"
                  />
                  {pendingStamp.stamp_line2 && (
                    <button
                      type="button"
                      onClick={() => {
                        const dec = decodeStampBox(
                          {
                            metadata: {
                              scan_type: 'stamp',
                              stamp_line1: pendingStamp.stamp_line1,
                              stamp_line2: '',
                            },
                          },
                          stampDictMap
                        )
                        setPendingStamp({ ...pendingStamp, stamp_line2: '', decoded: dec })
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Realtime Stamp Decoding Details (Match Android #1e1b4b card) */}
            {(() => {
              const dec =
                pendingStamp.decoded ||
                decodeStampBox(
                  {
                    metadata: {
                      scan_type: 'stamp',
                      stamp_line1: pendingStamp.stamp_line1,
                      stamp_line2: pendingStamp.stamp_line2,
                    },
                  },
                  stampDictMap
                )

              return (
                <div className="p-3 rounded-xl bg-[#1e1b4b]/90 border border-indigo-500/50 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold text-indigo-300 uppercase tracking-wider">
                      🔍 GIẢI MÃ TỨC THÌ (OFFLINE):
                    </span>
                    {dec.isSpecial12 && (
                      <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-900/90 text-emerald-300 border border-emerald-400/60">
                        ⭐ NGOẠI LỆ 12 SỐ
                      </span>
                    )}
                  </div>

                  {dec.productTitle ? (
                    <p className="text-xs font-black text-white leading-snug">
                      {dec.productTitle}
                      {dec.spec && !dec.isSpecial12 ? ` • ${dec.spec}` : ''}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-400 italic">
                      Dòng 1 chưa đủ 12 ký tự để nhận diện sản phẩm
                    </p>
                  )}

                  {(() => {
                    const digitsL2 = pendingStamp.stamp_line2.replace(/[^0-9]/g, '')
                    if (digitsL2.length > 0 && digitsL2.length < 16) {
                      return (
                        <p className="text-[11px] text-amber-300/90 italic pt-1 border-t border-indigo-500/30">
                          Dòng 2 mới nhận diện {digitsL2.length}/16 số — vui lòng kiểm tra hoặc nhập bổ sung để giải mã nguồn gốc
                        </p>
                      )
                    }
                    const traceParts = [
                      dec.factoryName,
                      dec.packagingDateStr ? `ĐG: ${dec.packagingDateStr}` : '',
                      dec.rawMaterialDateStr ? `Nhập NL: ${dec.rawMaterialDateStr}` : '',
                      dec.supplierName ? `NCC: ${dec.supplierName}` : '',
                      dec.provinceName ? `Vùng: ${dec.provinceName}` : '',
                    ].filter(Boolean)

                    if (traceParts.length === 0) {
                      return (
                        <p className="text-[11px] text-slate-400 italic pt-1 border-t border-indigo-500/30">
                          Chưa đủ 16 số dòng 2 để giải mã nguồn gốc
                        </p>
                      )
                    }

                    return (
                      <p className="text-[11px] text-slate-200 leading-relaxed pt-1 border-t border-indigo-500/30">
                        {traceParts.join(' • ')}
                      </p>
                    )
                  })()}
                </div>
              )
            })()}

            {/* Khối lượng thùng */}
            <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-200">Khối lượng thùng (Kg):</label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={stampWeight}
                  onChange={e => setStampWeight(e.target.value)}
                  className="w-24 px-3 py-1.5 rounded-lg bg-[#1e293b] border border-slate-600 text-sm font-black text-white font-mono text-center"
                />
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {['10', '15', '18', '20', '25'].map(w => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setStampWeight(w)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${stampWeight === w
                        ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
                      }`}
                  >
                    {w} Kg
                  </button>
                ))}
              </div>
            </div>

            {/* Số lượng thùng tạo (Nhân bản nhanh) */}
            <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-200">Số lượng thùng tạo:</label>
                {countNum > 1 && (
                  <span className="text-[11px] font-bold text-amber-400 bg-amber-500/15 px-2 py-0.5 rounded border border-amber-500/30">
                    Nhân bản {countNum} thùng
                  </span>
                )}
              </div>

              <input
                type="number"
                inputMode="numeric"
                value={stampCount}
                onChange={e => setStampCount(e.target.value)}
                placeholder="1"
                className={`w-full px-3 py-2 rounded-lg bg-[#1e293b] border font-mono text-base font-black ${countNum > 1
                    ? 'border-amber-400 text-amber-400'
                    : 'border-slate-700 text-white'
                  }`}
              />

              {/* Quick Chips Row matching StampScannerScreen.tsx */}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => setStampCount('1')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${stampCount === '1'
                      ? 'bg-amber-900/70 border-amber-400 text-amber-300'
                      : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
                    }`}
                >
                  1 thùng
                </button>
                {remainingBoxes > 1 && (
                  <button
                    type="button"
                    onClick={() => setStampCount(String(remainingBoxes))}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${stampCount === String(remainingBoxes)
                        ? 'bg-amber-900/70 border-amber-400 text-amber-300'
                        : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                      }`}
                  >
                    Điền đủ ({remainingBoxes})
                  </button>
                )}
                {['5', '10', '20'].map(c => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setStampCount(c)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${stampCount === c
                        ? 'bg-amber-900/70 border-amber-400 text-amber-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
                      }`}
                  >
                    +{c}
                  </button>
                ))}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingStamp(null)}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold hover:bg-slate-700 transition flex items-center justify-center gap-1.5"
              >
                <RotateCcw size={14} className="text-slate-400" />
                <span>Quét Lại</span>
              </button>
              <button
                type="button"
                onClick={handleSaveStampBox}
                className="flex-[1.5] py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-black hover:bg-emerald-500 transition shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-1.5 active:scale-[0.98]"
              >
                {countNum > 1 ? <Copy size={15} /> : <Save size={15} />}
                <span>
                  {countNum > 1
                    ? `Nhân Bản (${countNum} Thùng)`
                    : `Lưu Vào Pallet ${activePalletStt}`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 2: NHẬP SỐ TAY CON DẤU (CÓ LIVE PREVIEW GIẢI MÃ) ─── */}
      {isManualStampModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-[#111827] border border-slate-800 rounded-2xl p-4 space-y-3 shadow-2xl max-h-[92vh] overflow-y-auto overscroll-contain">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <Fingerprint size={18} className="text-amber-400" />
                <h3 className="text-xs font-black text-white uppercase tracking-wider">
                  Nhập Dãy Số Con Dấu Thủ Công
                </h3>
              </div>
              <button
                onClick={() => setIsManualStampModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            {dailyHistory.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">
                  🕒 Gợi ý trong ngày ({dailyHistory.length}/10) — bấm để điền nhanh:
                </div>
                <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto scrollbar-none pr-0.5">
                  {dailyHistory.map((h, idx) => {
                    const isSelected =
                      sanitizeVoiceDigits(manualStampLine1, true) === h.line1 &&
                      sanitizeVoiceDigits(manualStampLine2, false) === h.line2
                    return (
                      <div
                        key={`${h.line1}-${h.line2}-${idx}`}
                        onClick={() => {
                          setManualStampLine1(h.line1)
                          setManualStampLine2(h.line2)
                        }}
                        className={`min-w-0 px-2 py-1.5 rounded-xl bg-slate-900 border cursor-pointer transition space-y-0.5 ${
                          isSelected
                            ? 'border-amber-400 bg-amber-500/10'
                            : 'border-slate-700 hover:border-amber-400'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[10px] font-black text-amber-300 truncate">{h.line1 || '---'}</span>
                          {h.line1 && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation()
                                setManualStampLine1(h.line1)
                              }}
                              className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[8px] font-black shrink-0"
                            >
                              Chỉ D1
                            </button>
                          )}
                        </div>
                        {h.line2 && (
                          <div className="font-mono text-[9.5px] font-bold text-emerald-300 truncate">{h.line2}</div>
                        )}
                        {(h.traceSummary || h.productTitle) && (
                          <div className="text-[9px] text-slate-400 truncate">
                            {[h.traceSummary, h.productTitle].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-bold text-amber-300">
                    DÒNG 1 (Bấm Mic để đọc 1 lèo, tự chèn -):
                  </label>
                  <span className={`text-[10px] font-mono font-bold ${sanitizeVoiceDigits(manualStampLine1, true).replace(/[^0-9]/g, '').length >= 12 ? 'text-emerald-400' : 'text-slate-500'}`}>
                    {sanitizeVoiceDigits(manualStampLine1, true).replace(/[^0-9]/g, '').length} số
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    inputMode="text"
                    value={manualStampLine1}
                    onChange={e => setManualStampLine1(e.target.value)}
                    onBlur={() => setManualStampLine1(sanitizeVoiceDigits(manualStampLine1, true))}
                    placeholder="Đọc 1 lèo 13 số Dòng 1"
                    className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 font-mono text-sm font-bold text-amber-300 focus:outline-hidden focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={() => toggleWebVoice('line1')}
                    className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition ${
                      activeVoiceField === 'line1'
                        ? 'bg-red-600 text-white animate-pulse'
                        : 'bg-sky-600 hover:bg-sky-500 text-white'
                    }`}
                    title="Bấm để nói Dòng 1"
                  >
                    {activeVoiceField === 'line1' ? <Square size={15} /> : <Mic size={16} />}
                  </button>
                </div>
                {activeVoiceField === 'line1' && (
                  <p className="text-[10px] font-bold text-red-400 mt-1">🎙️ Đang nghe Dòng 1...</p>
                )}
                {(() => {
                  const l1Suggestions = suggestLine1Fixes(manualStampLine1, stampDictMap, [
                    ...dailyHistory.map(h => ({ line1: h.line1, productTitle: h.productTitle })),
                    ...recentCorpus.line1List,
                  ])
                  if (l1Suggestions.length === 0) return null
                  return (
                    <div className="mt-1.5 p-2 rounded-xl bg-rose-950/30 border border-rose-500/40 space-y-1">
                      <div className="text-[10px] font-bold text-rose-300">
                        ✨ Gợi ý sửa thiếu/sai số Dòng 1 (bấm để điền):
                      </div>
                      <div className="space-y-1">
                        {l1Suggestions.map(sug => (
                          <button
                            key={sug.value}
                            type="button"
                            onClick={() => setManualStampLine1(sug.value)}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700 hover:border-rose-400 transition flex items-center justify-between gap-2"
                          >
                            <span className="font-mono text-xs font-black tracking-wide">
                              {sug.segments.map((seg, sIdx) => (
                                <span
                                  key={sIdx}
                                  className={
                                    seg.highlight
                                      ? 'text-red-400 bg-red-500/25 px-0.5 rounded font-black underline decoration-red-400'
                                      : 'text-amber-300'
                                  }
                                >
                                  {seg.text}
                                </span>
                              ))}
                            </span>
                            <span className="text-[10px] text-slate-400 truncate max-w-[140px]">{sug.summary}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                })()}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-bold text-emerald-300">
                    DÒNG 2 (16 số · Bấm Mic để đọc):
                  </label>
                  <span className={`text-[10px] font-mono font-bold ${sanitizeVoiceDigits(manualStampLine2, false).length === 16 ? 'text-emerald-400' : 'text-slate-500'}`}>
                    {sanitizeVoiceDigits(manualStampLine2, false).length}/16 số
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    inputMode="text"
                    value={manualStampLine2}
                    onChange={e => setManualStampLine2(e.target.value)}
                    onBlur={() => setManualStampLine2(sanitizeVoiceDigits(manualStampLine2, false))}
                    placeholder="Đọc 1 lèo 16 số Dòng 2"
                    className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 font-mono text-sm font-bold text-emerald-300 focus:outline-hidden focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    onClick={() => toggleWebVoice('line2')}
                    className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition ${
                      activeVoiceField === 'line2'
                        ? 'bg-red-600 text-white animate-pulse'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    }`}
                    title="Bấm để nói Dòng 2"
                  >
                    {activeVoiceField === 'line2' ? <Square size={15} /> : <Mic size={16} />}
                  </button>
                </div>
                {activeVoiceField === 'line2' && (
                  <p className="text-[10px] font-bold text-red-400 mt-1">🎙️ Đang nghe Dòng 2...</p>
                )}
                {(() => {
                  const l2Suggestions = suggestLine2Fixes(manualStampLine2, stampDictMap, [
                    ...dailyHistory.map(h => h.line2),
                    ...recentCorpus.line2List,
                  ])
                  const l2Errs =
                    sanitizeVoiceDigits(manualStampLine2, false).length >= 13
                      ? diagnoseLine2Errors(manualStampLine2, stampDictMap)
                      : []
                  if (l2Suggestions.length === 0 && l2Errs.length === 0) return null
                  return (
                    <div className="mt-1.5 p-2 rounded-xl bg-rose-950/30 border border-rose-500/40 space-y-1">
                      {l2Errs.map((errMsg, eIdx) => (
                        <div key={eIdx} className="text-[10.5px] font-extrabold text-red-400">
                          ⚠️ {errMsg}
                        </div>
                      ))}
                      {l2Suggestions.length > 0 && (
                        <div className="text-[10px] font-bold text-rose-300">
                          ✨ Gợi ý đủ 16 số (chữ đỏ là số thiếu/khác — bấm để điền):
                        </div>
                      )}
                      <div className="space-y-1">
                        {l2Suggestions.map(sug => (
                          <button
                            key={sug.value}
                            type="button"
                            onClick={() => setManualStampLine2(sug.value)}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700 hover:border-rose-400 transition flex flex-col gap-0.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-xs font-black tracking-wide">
                                {sug.segments.map((seg, sIdx) => (
                                  <span
                                    key={sIdx}
                                    className={
                                      seg.highlight
                                        ? 'text-red-400 bg-red-500/25 px-0.5 rounded font-black underline decoration-red-400'
                                        : 'text-emerald-300'
                                    }
                                  >
                                    {seg.text}
                                  </span>
                                ))}
                              </span>
                              <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 shrink-0">
                                {sug.source === 'history' ? 'Lịch sử' : 'Quy tắc'}
                              </span>
                            </div>
                            <span className="text-[10px] text-slate-400">{sug.summary}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                })()}
              </div>
            </div>

            {/* Live Preview Giải Mã trong Modal Thủ Công (Giống StampScannerScreen.tsx) */}
            {(manualStampLine1.trim() || manualStampLine2.trim()) &&
              (() => {
                const dec = decodeStampBox(
                  {
                    metadata: {
                      scan_type: 'stamp',
                      stamp_line1: sanitizeVoiceDigits(manualStampLine1, true),
                      stamp_line2: sanitizeVoiceDigits(manualStampLine2, false),
                    },
                  },
                  stampDictMap
                )

                return (
                  <div className="p-3 rounded-xl bg-[#1e1b4b]/90 border border-indigo-500/50 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-extrabold text-indigo-300 flex items-center gap-1">
                        <Scan size={11} />
                        XEM TRƯỚC GIẢI MÃ:
                      </span>
                      {dec.isSpecial12 && (
                        <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-900 text-emerald-300 border border-emerald-400/50">
                          ⭐ NGOẠI LỆ 12 SỐ
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-bold text-white leading-snug">
                      {dec.productTitle || 'Đang chờ đủ ký tự Dòng 1...'}
                    </p>
                    <div className="grid grid-cols-2 gap-1 text-[10px] text-slate-300 pt-1 border-t border-indigo-500/30">
                      <div>
                        Nhà máy: <strong className="text-white">{dec.factoryName || '---'}</strong>
                      </div>
                      <div>
                        Vùng NL: <strong className="text-white">{dec.provinceName || '---'}</strong>
                      </div>
                      <div>
                        Nhập NL:{' '}
                        <strong className="text-amber-300 font-mono">
                          {dec.rawMaterialDateStr || '---'}
                        </strong>
                      </div>
                      <div>
                        Đóng gói:{' '}
                        <strong className="text-white font-mono">
                          {dec.packagingDateStr || '---'}
                        </strong>
                      </div>
                    </div>
                  </div>
                )
              })()}

            {/* Khối lượng & Số thùng nhân bản ngay trong modal nhập tay */}
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800">
              <div>
                <label className="text-[10px] font-bold text-slate-400 block mb-1">
                  Khối lượng (Kg):
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={stampWeight}
                  onChange={e => setStampWeight(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-mono font-bold"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-400 block mb-1">
                  Số thùng tạo (Nhân bản):
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  value={stampCount}
                  onChange={e => setStampCount(e.target.value)}
                  className={`w-full px-3 py-1.5 rounded-lg bg-slate-900 border text-xs font-mono font-bold ${countNum > 1
                      ? 'border-amber-400 text-amber-400'
                      : 'border-slate-700 text-white'
                    }`}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setStampCount('1')}
                className={`px-2 py-1 rounded-md text-[10px] font-bold border ${stampCount === '1'
                    ? 'bg-amber-900/70 border-amber-400 text-amber-300'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                  }`}
              >
                1 thùng
              </button>
              {remainingBoxes > 1 && (
                <button
                  type="button"
                  onClick={() => setStampCount(String(remainingBoxes))}
                  className={`px-2 py-1 rounded-md text-[10px] font-bold border ${stampCount === String(remainingBoxes)
                      ? 'bg-amber-900/70 border-amber-400 text-amber-300'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                    }`}
                >
                  Điền đủ ({remainingBoxes})
                </button>
              )}
              {['5', '10', '20', '30'].map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setStampCount(c)}
                  className={`px-2 py-1 rounded-md text-[10px] font-bold border ${stampCount === c
                      ? 'bg-amber-900/70 border-amber-400 text-amber-300'
                      : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                >
                  +{c}
                </button>
              ))}
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsManualStampModal(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold hover:bg-slate-700 transition"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={async () => {
                  const cleanL1 = sanitizeVoiceDigits(manualStampLine1, true)
                  const cleanL2 = sanitizeVoiceDigits(manualStampLine2, false)
                  if (!cleanL1 && !cleanL2) {
                    await scannerAlert({
                      title: 'Thiếu dữ liệu con dấu',
                      message: 'Vui lòng nhập ít nhất 1 dòng số đóng dấu.',
                      variant: 'warning',
                    })
                    return
                  }
                  const dec = decodeStampBox(
                    {
                      metadata: {
                        scan_type: 'stamp',
                        stamp_line1: cleanL1,
                        stamp_line2: cleanL2,
                      },
                    },
                    stampDictMap
                  )
                  recordDailyHistory(
                    cleanL1,
                    cleanL2,
                    dec.productTitle || '',
                    dec.packagingDateStr ? `ĐG ${dec.packagingDateStr}` : (dec.factoryName || '')
                  )
                  setPendingStamp({
                    stamp_line1: cleanL1,
                    stamp_line2: cleanL2,
                    decoded: dec,
                  })
                  setIsManualStampModal(false)
                }}
                className="flex-[1.5] py-2.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-black hover:bg-amber-400 transition shadow-lg shadow-amber-500/25"
              >
                Giải Mã & Xác Nhận
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
