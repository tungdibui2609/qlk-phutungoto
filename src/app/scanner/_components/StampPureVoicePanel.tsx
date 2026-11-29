'use client'

import React, { useState, useEffect, useRef } from 'react'
import {
  Mic,
  Square,
  X,
  Camera,
  Plus,
  Pin,
  CheckCircle2,
  Trash2,
  Lock,
  Scan,
} from 'lucide-react'
import type { BoxItem } from './types'
import { decodeStampBox } from '@/lib/stampDecoder'
import {
  suggestLine1Fixes,
  suggestLine2Fixes,
  diagnoseLine2Errors,
  searchStampCodesByAlias,
  type StampAliasEntry,
} from '@/lib/stampSmartSuggest'
import { getNextSTT } from '@/lib/numberUtils'
import { supabase } from '@/lib/supabaseClient'
import { scannerAlert } from './ScannerDialog'

interface StampPureVoicePanelProps {
  isDark: boolean
  activePalletStt: string
  targetQty: number
  defaultTargetQty: number
  autoCompleteOnFull: boolean
  currentBoxes: BoxItem[]
  stampDictMap: Record<string, Record<string, string>>
  onOpenSelectPallet: () => void
  onSwitchBackToCamera: () => void
  onSavePureBoxesAndAdvance: (params: {
    line1: string
    line2: string
    count: number
    weight: number
    batches?: Array<{ line1: string; line2: string; count: number }>
    proofPhotosBase64?: string[]
  }) => Promise<void>
  onCompletePalletManual: () => void
  onDeleteBox: (boxId: string) => void
  onNavigateToPallets: () => void
}

const DAILY_HISTORY_KEY = 'daily_stamp_history_v1'
const PIN_LINE1_KEY = 'stamp_pure_pin_line1_v1'

function getTodayKey() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function sanitizeVoiceStampDigitsWeb(raw: string, allowDash: boolean): string {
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

export function StampPureVoicePanel({
  isDark,
  activePalletStt,
  targetQty,
  defaultTargetQty,
  autoCompleteOnFull,
  currentBoxes,
  stampDictMap,
  onOpenSelectPallet,
  onSwitchBackToCamera,
  onSavePureBoxesAndAdvance,
  onCompletePalletManual,
  onDeleteBox,
  onNavigateToPallets,
}: StampPureVoicePanelProps) {
  const [line1, setLine1] = useState('')
  const [line2, setLine2] = useState('')
  const [extraLine1Rows, setExtraLine1Rows] = useState<Array<{ id: string; value: string; qty: string }>>([])
  const [extraLine2Rows, setExtraLine2Rows] = useState<Array<{ id: string; value: string; qty: string }>>([])
  const [focusedRowTarget, setFocusedRowTarget] = useState<{ group: 'line1' | 'line2'; extraId: string | null }>({
    group: 'line1',
    extraId: null,
  })
  const [activeSuggestInputKey, setActiveSuggestInputKey] = useState<string | null>(null)
  const [stampProductAliases, setStampProductAliases] = useState<StampAliasEntry[]>([])

  useEffect(() => {
    let mounted = true
    const CACHE_KEY = 'stamp_product_aliases_cache_v1'
    try {
      const cached = localStorage.getItem(CACHE_KEY)
      if (cached) {
        const parsed = JSON.parse(cached)
        if (Array.isArray(parsed) && parsed.length > 0) {
          setStampProductAliases(parsed)
        }
      }
    } catch {}

    ;(async () => {
      try {
        const { data, error } = await (supabase as any).rpc('get_stamp_product_aliases', {
          p_system_code: 'KHO_DONG_LANH',
        })
        if (!error && Array.isArray(data) && mounted && data.length > 0) {
          const mapped: StampAliasEntry[] = data.map((row: any) => ({
            code: String(row.code || '').trim(),
            rule_name: String(row.rule_name || '').trim(),
            product_sku: String(row.product_sku || '').trim(),
            aliases: String(row.aliases || '').trim(),
            internal_code: String(row.internal_code || '').trim(),
            internal_name: String(row.internal_name || '').trim(),
            product_name: String(row.product_name || '').trim(),
          }))
          setStampProductAliases(mapped)
          try {
            localStorage.setItem(CACHE_KEY, JSON.stringify(mapped))
          } catch {}
        }
      } catch {}
    })()

    return () => {
      mounted = false
    }
  }, [])
  const [proofPhotosBase64, setProofPhotosBase64] = useState<string[]>([])
  const [isBurstCameraOpen, setIsBurstCameraOpen] = useState(false)
  const [burstBlink, setBurstBlink] = useState(false)
  const [burstCamError, setBurstCamError] = useState<string | null>(null)
  const burstVideoRef = useRef<HTMLVideoElement | null>(null)
  const burstStreamRef = useRef<MediaStream | null>(null)
  const proofPhotoInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!isBurstCameraOpen) {
      if (burstStreamRef.current) {
        burstStreamRef.current.getTracks().forEach(t => t.stop())
        burstStreamRef.current = null
      }
      setBurstCamError(null)
      return
    }
    let cancelled = false
    const startCam = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setBurstCamError('Trình duyệt không hỗ trợ mở camera trực tiếp. Bấm nút chọn ảnh bên dưới.')
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 }, height: { ideal: 1200 } },
          audio: false,
        })
        if (cancelled) {
          stream.getTracks().forEach(t => t.stop())
          return
        }
        burstStreamRef.current = stream
        if (burstVideoRef.current) {
          burstVideoRef.current.srcObject = stream
          await burstVideoRef.current.play().catch(() => {})
        }
      } catch (err: any) {
        if (!cancelled) setBurstCamError(err?.message || 'Không mở được camera trực tiếp.')
      }
    }
    void startCam()
    return () => {
      cancelled = true
      if (burstStreamRef.current) {
        burstStreamRef.current.getTracks().forEach(t => t.stop())
        burstStreamRef.current = null
      }
    }
  }, [isBurstCameraOpen])

  const handleWebBurstSnap = () => {
    const video = burstVideoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) return
    const maxDim = 1280
    let w = video.videoWidth
    let h = video.videoHeight
    if (w > maxDim || h > maxDim) {
      const ratio = Math.min(maxDim / w, maxDim / h)
      w = Math.round(w * ratio)
      h = Math.round(h * ratio)
    }
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx?.drawImage(video, 0, 0, w, h)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72)
    setBurstBlink(true)
    setTimeout(() => setBurstBlink(false), 110)
    setProofPhotosBase64(prev => [...prev, dataUrl])
  }
  const [lastLine1, setLastLine1] = useState('')
  const [pinLine1, setPinLine1] = useState<boolean>(true)
  const [boxCount, setBoxCount] = useState<string>(String(targetQty || defaultTargetQty || 30))
  const [saving, setSaving] = useState(false)

  const [dailyHistory, setDailyHistory] = useState<
    Array<{ line1: string; line2: string; productTitle: string; traceSummary: string; updatedAt: string }>
  >([])
  const [recentCorpus, setRecentCorpus] = useState<{
    line1List: Array<{ line1: string; productTitle?: string }>
    line2List: string[]
  }>({ line1List: [], line2List: [] })

  const [activeVoiceField, setActiveVoiceField] = useState<string | null>(null)
  const recognitionRef = useRef<any>(null)

  useEffect(() => {
    const rem = Math.max(1, (targetQty || defaultTargetQty || 30) - currentBoxes.length)
    setBoxCount(String(rem))
  }, [activePalletStt, targetQty, defaultTargetQty, currentBoxes.length])

  useEffect(() => {
    try {
      const savedPin = localStorage.getItem(PIN_LINE1_KEY)
      if (savedPin !== null) setPinLine1(savedPin === 'true')

      let initialL1 = ''
      let initialL2 = ''
      const raw = localStorage.getItem(DAILY_HISTORY_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed?.date === getTodayKey() && Array.isArray(parsed.items)) {
          setDailyHistory(parsed.items.slice(0, 10))
          if (parsed.items[0]?.line1) {
            setLastLine1(parsed.items[0].line1)
            initialL1 = parsed.items[0].line1
          }
          if (parsed.items[0]?.line2) {
            initialL2 = parsed.items[0].line2
          }
        }
      }
      const cachedCorpus = localStorage.getItem('stamp_corpus_cache_v1')
      if (cachedCorpus) {
        const p = JSON.parse(cachedCorpus)
        if (Array.isArray(p?.line1List) && Array.isArray(p?.line2List)) {
          setRecentCorpus(p)
          if (!initialL1 && p.line1List[0]?.line1) initialL1 = p.line1List[0].line1
          if (!initialL2 && p.line2List[0]) initialL2 = p.line2List[0]
        }
      }
      if (initialL1) setLine1(prev => (prev ? prev : initialL1))
      if (initialL2) setLine2(prev => (prev ? prev : initialL2))
    } catch {}

    void (async () => {
      try {
        const { data, error } = await (supabase as any).rpc('get_distinct_stamp_corpus', {
          p_system_code: 'KHO_DONG_LANH',
        })
        if (!error && data && typeof data === 'object') {
          const l1List: Array<{ line1: string; productTitle?: string }> = Array.isArray(data.line1List)
            ? data.line1List.filter((x: any) => x?.line1)
            : []
          const l2List: string[] = Array.isArray(data.line2List)
            ? data.line2List.filter((x: any) => typeof x === 'string' && x.length === 16)
            : []
          if (l1List.length > 0 || l2List.length > 0) {
            const nextCorpus = { line1List: l1List, line2List: l2List }
            setRecentCorpus(nextCorpus)
            if (l1List[0]?.line1) setLine1(prev => (prev ? prev : l1List[0].line1))
            if (l2List[0]) setLine2(prev => (prev ? prev : l2List[0]))
            try {
              localStorage.setItem('stamp_corpus_cache_v1', JSON.stringify(nextCorpus))
            } catch {}
          }
        }
      } catch {}
    })()

    return () => {
      try {
        recognitionRef.current?.stop?.()
      } catch {}
    }
  }, [])

  const stopVoice = () => {
    try {
      recognitionRef.current?.stop?.()
    } catch {}
    setActiveVoiceField(null)
  }

  const toggleVoice = (field: string) => {
    setActiveSuggestInputKey(field)
    if (activeVoiceField === field) {
      stopVoice()
      return
    }
    stopVoice()

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SpeechRec) {
      scannerAlert({
        title: 'Trình duyệt không hỗ trợ Mic trực tiếp',
        message: 'Vui lòng dùng Chrome/Edge hoặc bấm biểu tượng Micro trên bàn phím điện thoại.',
        variant: 'warning',
      })
      return
    }
    const isL1 = field === 'line1' || field.startsWith('line1_extra:')
    const rec = new SpeechRec()
    rec.lang = 'vi-VN'
    rec.interimResults = true
    rec.continuous = false
    rec.onresult = (ev: any) => {
      let transcript = ''
      for (let i = 0; i < ev.results.length; i++) {
        transcript += ev.results[i][0]?.transcript || ''
      }
      const cleaned = sanitizeVoiceStampDigitsWeb(transcript, isL1)
      if (field === 'line1') setLine1(cleaned)
      else if (field === 'line2') setLine2(cleaned)
      else if (field.startsWith('line1_extra:')) {
        const rowId = field.slice('line1_extra:'.length)
        setExtraLine1Rows(prev => prev.map(r => (r.id === rowId ? { ...r, value: cleaned } : r)))
      } else if (field.startsWith('line2_extra:')) {
        const rowId = field.slice('line2_extra:'.length)
        setExtraLine2Rows(prev => prev.map(r => (r.id === rowId ? { ...r, value: cleaned } : r)))
      }
    }
    rec.onerror = () => setActiveVoiceField(null)
    rec.onend = () => setActiveVoiceField(null)
    recognitionRef.current = rec
    setActiveVoiceField(field)
    rec.start()
  }

  const handleAddExtraLine1Row = () => {
    const newId = `l1_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`
    setExtraLine1Rows(prev => [...prev, { id: newId, value: '', qty: '' }])
    setFocusedRowTarget({ group: 'line1', extraId: newId })
    setActiveSuggestInputKey(`line1_extra:${newId}`)
  }

  const handleAddExtraLine2Row = () => {
    const newId = `l2_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`
    setExtraLine2Rows(prev => [...prev, { id: newId, value: '', qty: '' }])
    setFocusedRowTarget({ group: 'line2', extraId: newId })
    setActiveSuggestInputKey(`line2_extra:${newId}`)
  }

  const handleApplyHistoryChip = (h: { line1: string; line2: string }, onlyL1 = false) => {
    if (onlyL1) {
      if (focusedRowTarget.group === 'line1' && focusedRowTarget.extraId) {
        const exists = extraLine1Rows.some(r => r.id === focusedRowTarget.extraId)
        if (exists) {
          setExtraLine1Rows(prev => prev.map(r => (r.id === focusedRowTarget.extraId ? { ...r, value: h.line1 } : r)))
          return
        }
      }
      const emptyL1 = extraLine1Rows.find(r => !r.value.trim())
      if (emptyL1) {
        setExtraLine1Rows(prev => prev.map(r => (r.id === emptyL1.id ? { ...r, value: h.line1 } : r)))
        return
      }
      setLine1(h.line1)
      return
    }

    if (focusedRowTarget.group === 'line1' && focusedRowTarget.extraId) {
      const exists = extraLine1Rows.some(r => r.id === focusedRowTarget.extraId)
      if (exists) {
        setExtraLine1Rows(prev => prev.map(r => (r.id === focusedRowTarget.extraId ? { ...r, value: h.line1 } : r)))
        if (!line2.trim() && h.line2) setLine2(h.line2)
        return
      }
    }
    if (focusedRowTarget.group === 'line2' && focusedRowTarget.extraId) {
      const exists = extraLine2Rows.some(r => r.id === focusedRowTarget.extraId)
      if (exists) {
        setExtraLine2Rows(prev => prev.map(r => (r.id === focusedRowTarget.extraId ? { ...r, value: h.line2 } : r)))
        if (!line1.trim() && h.line1) setLine1(h.line1)
        return
      }
    }
    const emptyL1 = extraLine1Rows.find(r => !r.value.trim())
    if (emptyL1) {
      setExtraLine1Rows(prev => prev.map(r => (r.id === emptyL1.id ? { ...r, value: h.line1 } : r)))
      if (!line2.trim() && h.line2) setLine2(h.line2)
      return
    }
    const emptyL2 = extraLine2Rows.find(r => !r.value.trim())
    if (emptyL2) {
      setExtraLine2Rows(prev => prev.map(r => (r.id === emptyL2.id ? { ...r, value: h.line2 } : r)))
      if (!line1.trim() && h.line1) setLine1(h.line1)
      return
    }
    setLine1(h.line1)
    setLine2(h.line2)
  }

  const handlePrimaryQtyManualEdit = (group: 'line1' | 'line2', rawText: string, totalTarget: number) => {
    const cleanNum = parseInt(rawText.replace(/[^0-9]/g, ''), 10)
    const pQty = isNaN(cleanNum) ? 0 : Math.min(totalTarget, Math.max(0, cleanNum))
    if (group === 'line1') {
      setExtraLine1Rows(prev => {
        if (prev.length === 0) return prev
        const othersExceptFirst = prev.slice(1).reduce((acc, r) => acc + (parseInt(r.qty, 10) || 0), 0)
        const remForFirstExtra = Math.max(0, totalTarget - pQty - othersExceptFirst)
        return prev.map((r, i) => (i === 0 ? { ...r, qty: String(remForFirstExtra) } : r))
      })
    } else {
      setExtraLine2Rows(prev => {
        if (prev.length === 0) return prev
        const othersExceptFirst = prev.slice(1).reduce((acc, r) => acc + (parseInt(r.qty, 10) || 0), 0)
        const remForFirstExtra = Math.max(0, totalTarget - pQty - othersExceptFirst)
        return prev.map((r, i) => (i === 0 ? { ...r, qty: String(remForFirstExtra) } : r))
      })
    }
  }

  const cleanL1 = sanitizeVoiceStampDigitsWeb(line1, true)
  const cleanL2 = sanitizeVoiceStampDigitsWeb(line2, false)
  const l1Digits = cleanL1.replace(/[^0-9]/g, '').length
  const l2Digits = cleanL2.length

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

  const l1Corpus = [
    ...dailyHistory.map(h => ({ line1: h.line1, productTitle: h.productTitle })),
    ...recentCorpus.line1List,
  ]
  const l2Corpus = [
    ...dailyHistory.map(h => h.line2),
    ...recentCorpus.line2List,
  ]
  const l1Sugs = suggestLine1Fixes(cleanL1, stampDictMap, l1Corpus)
  const l2Sugs = suggestLine2Fixes(cleanL2, stampDictMap, l2Corpus)
  const l2Errors = cleanL2.length >= 13 ? diagnoseLine2Errors(cleanL2, stampDictMap) : []

  const effectiveTarget = targetQty || defaultTargetQty || 30
  const countNum = Math.max(1, parseInt(boxCount, 10) || effectiveTarget)
  const sumExtraL1 = extraLine1Rows.reduce((acc, r) => acc + (parseInt(r.qty, 10) || 0), 0)
  const sumExtraL2 = extraLine2Rows.reduce((acc, r) => acc + (parseInt(r.qty, 10) || 0), 0)
  const l1PrimaryQty = Math.max(0, countNum - sumExtraL1)
  const l2PrimaryQty = Math.max(0, countNum - sumExtraL2)
  const hasMultiL1 = extraLine1Rows.length > 0
  const hasMultiL2 = extraLine2Rows.length > 0

  const willComplete = autoCompleteOnFull && currentBoxes.length + countNum >= effectiveTarget
  const nextSttPreview = activePalletStt ? getNextSTT(activePalletStt) : ''

  const aliasByCode12 = new Map<string, StampAliasEntry>()
  for (const a of stampProductAliases) {
    const d12 = (a.code || '').replace(/[^0-9]/g, '').slice(0, 12)
    if (d12.length === 12) aliasByCode12.set(d12, a)
  }

  const renderRecentLine1Dropdown = (inputKey: string, currentRaw: string, onPick: (val: string) => void) => {
    const trimmedRaw = (currentRaw || '').trim()
    const hasLetters = /[a-zA-ZÀ-ỹ]/.test(trimmedRaw)
    if (activeSuggestInputKey !== inputKey && activeVoiceField !== inputKey && !hasLetters) return null

    // CHẾ ĐỘ 1: Gõ tên viết tắt / tên SP (VD: "đô b", "dona c"...) -> Bắc cầu ra mã Dòng 1
    if (hasLetters) {
      const aliasMatches = searchStampCodesByAlias(trimmedRaw, stampProductAliases, stampDictMap, l1Corpus)
      return (
        <div
          className={`mt-1.5 p-2 rounded-xl border space-y-1.5 ${
            !isDark ? 'bg-emerald-50 border-emerald-300' : 'bg-[#0b1526] border-emerald-500/50'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className={`text-[10px] font-extrabold ${!isDark ? 'text-emerald-800' : 'text-emerald-300'}`}>
              🔍 Gợi ý theo tên viết tắt / SP ({aliasMatches.length} — chạm để điền mã):
            </span>
            <button
              type="button"
              onClick={() => setActiveSuggestInputKey(null)}
              className="text-[10px] font-bold text-slate-400 hover:text-slate-200 px-1"
            >
              Ẩn ✕
            </button>
          </div>
          {aliasMatches.length === 0 ? (
            <div className="text-[11px] text-slate-400 py-2 text-center">
              Không tìm thấy mã sản phẩm khớp với &ldquo;{trimmedRaw}&rdquo;
            </div>
          ) : (
            <div className="max-h-60 overflow-y-auto scrollbar-none space-y-1.5">
              {aliasMatches.map(m => (
                <button
                  key={m.line1}
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => {
                    onPick(m.line1)
                    setActiveSuggestInputKey(null)
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg border transition ${
                    !isDark
                      ? 'bg-white border-emerald-200 hover:border-emerald-500'
                      : 'bg-slate-800/90 border-slate-700 hover:border-emerald-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className={`font-mono text-xs font-black ${!isDark ? 'text-amber-800' : 'text-amber-300'}`}>
                      {m.line1}
                    </span>
                    {m.aliases && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                          !isDark ? 'bg-emerald-100 text-emerald-800' : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        🏷️ {m.aliases}
                      </span>
                    )}
                  </div>
                  {m.productTitle && (
                    <div className={`text-[11px] font-medium leading-snug mt-0.5 whitespace-normal ${!isDark ? 'text-slate-700' : 'text-slate-200'}`}>
                      {m.productTitle}
                    </div>
                  )}
                  {m.sku && <div className="text-[9.5px] text-slate-400 mt-0.5">SKU: {m.sku}</div>}
                </button>
              ))}
            </div>
          )}
        </div>
      )
    }

    // CHẾ ĐỘ 2: Đang trống hoặc đang nhập số -> 10 mẫu Dòng 1 gần nhất
    const cleanCur = sanitizeVoiceStampDigitsWeb(currentRaw, true)
    const curDigits = cleanCur.replace(/[^0-9]/g, '')
    const seen = new Set<string>()
    const items: Array<{ line1: string; productTitle: string; aliases?: string; tag?: string }> = []

    const pushItem = (rawCode: string, rawTitle?: string, tag?: string) => {
      if (items.length >= 10) return
      const norm = sanitizeVoiceStampDigitsWeb(rawCode, true)
      const digits = norm.replace(/[^0-9]/g, '')
      if (digits.length < 10 || seen.has(norm)) return
      if (norm === cleanCur) return
      if (curDigits.length > 0 && curDigits.length < 12 && !digits.includes(curDigits)) return
      seen.add(norm)
      const matchedAlias = aliasByCode12.get(digits.slice(0, 12))
      let title = (rawTitle || matchedAlias?.rule_name || matchedAlias?.product_name || '').trim()
      if (!title) {
        const d = decodeStampBox({ metadata: { scan_type: 'stamp', stamp_line1: norm, stamp_line2: '' } }, stampDictMap)
        title = d.productTitle || (d.isSpecial12 ? d.special12Name : '') || ''
      }
      items.push({ line1: norm, productTitle: title, aliases: matchedAlias?.aliases || undefined, tag })
    }

    for (const item of l1Corpus) {
      pushItem(item.line1, item.productTitle)
      if (items.length >= 10) break
    }
    if (items.length < 10 && stampDictMap['special_12']) {
      for (const [spCode, spName] of Object.entries(stampDictMap['special_12'])) {
        const cleanSp = spCode.replace(/[^0-9]/g, '')
        if (cleanSp.length >= 12) {
          pushItem(`${cleanSp.slice(0, 12)}-0`, spName, 'Quy tắc')
        }
        if (items.length >= 10) break
      }
    }

    if (items.length === 0) return null
    return (
      <div
        className={`mt-1.5 p-2 rounded-xl border space-y-1.5 ${
          !isDark ? 'bg-amber-50 border-amber-300' : 'bg-[#111827] border-amber-500/40'
        }`}
      >
        <div className="flex items-center justify-between">
          <span className={`text-[10px] font-extrabold ${!isDark ? 'text-amber-800' : 'text-amber-300'}`}>
            🕒 Dòng 1 gần nhất ({items.length}/10 — chạm để điền):
          </span>
          <button
            type="button"
            onClick={() => setActiveSuggestInputKey(null)}
            className="text-[10px] font-bold text-slate-400 hover:text-slate-200 px-1"
          >
            Ẩn ✕
          </button>
        </div>
        <div className="max-h-60 overflow-y-auto scrollbar-none space-y-1.5">
          {items.map(it => (
            <button
              key={it.line1}
              type="button"
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                onPick(it.line1)
                setActiveSuggestInputKey(null)
              }}
              className={`w-full text-left px-2.5 py-2 rounded-lg border transition ${
                !isDark
                  ? 'bg-white border-amber-200 hover:border-amber-400'
                  : 'bg-slate-800/90 border-slate-700 hover:border-amber-400'
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className={`font-mono text-xs font-black ${!isDark ? 'text-amber-800' : 'text-amber-300'}`}>
                  {it.line1}
                </span>
                <div className="flex items-center gap-1">
                  {it.aliases && (
                    <span
                      className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                        !isDark ? 'bg-emerald-100 text-emerald-800' : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {it.aliases}
                    </span>
                  )}
                  {it.tag && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-900 text-slate-400 shrink-0">
                      {it.tag}
                    </span>
                  )}
                </div>
              </div>
              {it.productTitle && (
                <div className={`text-[11px] font-medium leading-snug mt-0.5 whitespace-normal ${!isDark ? 'text-slate-700' : 'text-slate-200'}`}>
                  {it.productTitle}
                </div>
              )}
            </button>
          ))}
        </div>
      </div>
    )
  }

  const renderRecentLine2Dropdown = (inputKey: string, currentRaw: string, onPick: (val: string) => void) => {
    if (activeSuggestInputKey !== inputKey && activeVoiceField !== inputKey) return null
    const cleanCur = sanitizeVoiceStampDigitsWeb(currentRaw, false)
    const seen = new Set<string>()
    const items: string[] = []
    for (const rawL2 of l2Corpus) {
      const code = (rawL2 || '').replace(/[^0-9]/g, '')
      if (code.length !== 16 || seen.has(code)) continue
      if (code === cleanCur) continue
      if (cleanCur.length > 0 && cleanCur.length < 15 && !code.includes(cleanCur)) continue
      seen.add(code)
      items.push(code)
      if (items.length >= 10) break
    }
    if (items.length === 0) return null
    return (
      <div
        className={`mt-1.5 p-2 rounded-xl border space-y-1.5 ${
          !isDark ? 'bg-emerald-50 border-emerald-300' : 'bg-[#0b1726] border-emerald-500/40'
        }`}
      >
        <div className="flex items-center justify-between">
          <span className={`text-[10px] font-extrabold ${!isDark ? 'text-emerald-800' : 'text-emerald-300'}`}>
            🕒 Dòng 2 gần nhất ({items.length}/10 — chạm để điền):
          </span>
          <button
            type="button"
            onClick={() => setActiveSuggestInputKey(null)}
            className="text-[10px] font-bold text-slate-400 hover:text-slate-200 px-1"
          >
            Ẩn ✕
          </button>
        </div>
        <div className="max-h-60 overflow-y-auto scrollbar-none grid grid-cols-2 gap-1.5">
          {items.map(code => {
            const pDay = code.slice(1, 3)
            const pMonth = code.slice(3, 5)
            const rDay = code.slice(5, 7)
            const rMonth = code.slice(7, 9)
            const rYear = code.slice(9, 11)
            const provName = stampDictMap['province']?.[code.slice(14, 16)] || ''
            const shortInfo = `ĐG ${pDay}/${pMonth} · NL ${rDay}/${rMonth}/${rYear}${provName ? ` · ${provName}` : ''}`
            return (
              <button
                key={code}
                type="button"
                onClick={() => {
                  onPick(code)
                  setActiveSuggestInputKey(null)
                }}
                className={`text-left px-2 py-1.5 rounded-lg border transition min-w-0 ${
                  !isDark
                    ? 'bg-white border-emerald-200 hover:border-emerald-400'
                    : 'bg-slate-800/90 border-slate-700 hover:border-emerald-400'
                }`}
              >
                <div className={`font-mono text-[10.5px] font-black truncate ${!isDark ? 'text-emerald-800' : 'text-emerald-300'}`}>
                  {code}
                </div>
                <div className="text-[9.5px] text-slate-300 mt-0.5 leading-snug">{shortInfo}</div>
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  const handleSave = async () => {
    if (!activePalletStt || saving) return

    for (let i = 0; i < extraLine1Rows.length; i++) {
      const r = extraLine1Rows[i]
      const v = sanitizeVoiceStampDigitsWeb(r.value, true)
      const q = parseInt(r.qty, 10) || 0
      if (v && q <= 0) {
        await scannerAlert({
          title: 'Chưa nhập số lượng thùng',
          message: `Vui lòng nhập số lượng thùng (SL) cho Dòng 1 #${i + 2}.`,
          variant: 'warning',
        })
        return
      }
      if (!v && q > 0) {
        await scannerAlert({
          title: 'Chưa nhập mã số',
          message: `Vui lòng nhập mã số cho Dòng 1 #${i + 2} (đang điền ${q} thùng).`,
          variant: 'warning',
        })
        return
      }
    }

    for (let j = 0; j < extraLine2Rows.length; j++) {
      const r = extraLine2Rows[j]
      const v = sanitizeVoiceStampDigitsWeb(r.value, false)
      const q = parseInt(r.qty, 10) || 0
      if (v && q <= 0) {
        await scannerAlert({
          title: 'Chưa nhập số lượng thùng',
          message: `Vui lòng nhập số lượng thùng (SL) cho Dòng 2 #${j + 2}.`,
          variant: 'warning',
        })
        return
      }
      if (!v && q > 0) {
        await scannerAlert({
          title: 'Chưa nhập dãy số',
          message: `Vui lòng nhập dãy 16 số cho Dòng 2 #${j + 2} (đang điền ${q} thùng).`,
          variant: 'warning',
        })
        return
      }
    }

    const activeExtraL1 = extraLine1Rows
      .map(r => ({ value: sanitizeVoiceStampDigitsWeb(r.value, true), qty: parseInt(r.qty, 10) || 0 }))
      .filter(r => r.value && r.qty > 0)
    const activeExtraL2 = extraLine2Rows
      .map(r => ({ value: sanitizeVoiceStampDigitsWeb(r.value, false), qty: parseInt(r.qty, 10) || 0 }))
      .filter(r => r.value && r.qty > 0)

    if (activeExtraL1.length > 0 && l1PrimaryQty <= 0) {
      await scannerAlert({
        title: 'Vượt quá tổng số thùng',
        message: `Tổng số lượng các dòng thêm đang vượt quá ${countNum} thùng (Dòng 1 #1 còn 0 thùng).`,
        variant: 'warning',
      })
      return
    }
    if (activeExtraL2.length > 0 && l2PrimaryQty <= 0) {
      await scannerAlert({
        title: 'Vượt quá tổng số thùng',
        message: `Tổng số lượng các dòng thêm đang vượt quá ${countNum} thùng (Dòng 2 #1 còn 0 thùng).`,
        variant: 'warning',
      })
      return
    }

    const allL1 = [{ value: cleanL1, qty: activeExtraL1.length > 0 ? l1PrimaryQty : countNum }, ...activeExtraL1]
    const allL2 = [{ value: cleanL2, qty: activeExtraL2.length > 0 ? l2PrimaryQty : countNum }, ...activeExtraL2]

    if (!allL1[0].value && !allL2[0].value) {
      await scannerAlert({
        title: 'Thiếu mã số',
        message: 'Vui lòng đọc hoặc chọn ít nhất 1 dòng số đóng dấu.',
        variant: 'warning',
      })
      return
    }

    let batches: Array<{ line1: string; line2: string; count: number }> = []
    if (allL1.length === 1 && allL2.length === 1) {
      batches = [{ line1: allL1[0].value, line2: allL2[0].value, count: countNum }]
    } else if (allL1.length > 1 && allL2.length === 1) {
      batches = allL1.map(r => ({ line1: r.value, line2: allL2[0].value, count: r.qty }))
    } else if (allL1.length === 1 && allL2.length > 1) {
      batches = allL2.map(r => ({ line1: allL1[0].value, line2: r.value, count: r.qty }))
    } else {
      const maxLen = Math.max(allL1.length, allL2.length)
      for (let k = 0; k < maxLen; k++) {
        const r1 = allL1[k] || allL1[0]
        const r2 = allL2[k] || allL2[0]
        const c = (allL2[k]?.qty ?? allL1[k]?.qty) || 1
        batches.push({ line1: r1.value, line2: r2.value, count: c })
      }
    }

    stopVoice()
    setSaving(true)
    try {
      const totalSaveCount = batches.reduce((acc, b) => acc + b.count, 0)
      await onSavePureBoxesAndAdvance({
        line1: batches[0].line1,
        line2: batches[0].line2,
        count: totalSaveCount,
        weight: 20,
        batches,
        proofPhotosBase64,
      })

      const today = getTodayKey()
      for (const b of batches) {
        if (b.line1) setLastLine1(b.line1)
        const bDec = decodeStampBox(
          { metadata: { scan_type: 'stamp', stamp_line1: b.line1, stamp_line2: b.line2 } },
          stampDictMap
        )
        const traceSum = bDec.packagingDateStr ? `ĐG ${bDec.packagingDateStr}` : (bDec.factoryName || '')
        const prodTitle = bDec.productTitle || (bDec.isSpecial12 ? bDec.special12Name : '') || ''
        setDailyHistory(prev => {
          const next = [
            {
              line1: b.line1,
              line2: b.line2,
              productTitle: prodTitle,
              traceSummary: traceSum,
              updatedAt: new Date().toISOString(),
            },
            ...prev.filter(i => !(i.line1 === b.line1 && i.line2 === b.line2)),
          ].slice(0, 10)
          try {
            localStorage.setItem(DAILY_HISTORY_KEY, JSON.stringify({ date: today, items: next }))
          } catch {}
          return next
        })
      }

      setLine1(pinLine1 ? batches[0].line1 : '')
      setLine2(batches[0].line2 || '')
      setProofPhotosBase64([])
      setExtraLine1Rows([])
      setExtraLine2Rows([])
      setFocusedRowTarget({ group: 'line1', extraId: null })
      setActiveSuggestInputKey(null)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`flex-1 min-h-0 flex flex-col ${!isDark ? 'bg-slate-50 text-slate-800' : 'bg-[#090d16] text-white'}`}>
      {!activePalletStt ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
          <div
            className={`w-16 h-16 rounded-2xl flex items-center justify-center border ${
              !isDark ? 'bg-amber-100 border-amber-300 text-amber-600' : 'bg-amber-500/15 border-amber-500/40 text-amber-400'
            }`}
          >
            <Mic size={32} />
          </div>
          <div>
            <h3 className={`text-base font-black ${!isDark ? 'text-slate-900' : 'text-white'}`}>
              Chưa chọn Pallet để đọc mã số
            </h3>
            <p className={`text-xs mt-1 max-w-xs ${!isDark ? 'text-slate-500' : 'text-slate-400'}`}>
              Chọn hoặc nhập STT Pallet đầu tiên. Sau khi lưu đủ thùng, hệ thống sẽ tự nhảy sang STT + 1 liên tục.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSelectPallet}
            className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-black flex items-center gap-2 shadow-md shadow-emerald-600/30 active:scale-95 transition"
          >
            <Plus size={18} />
            <span>Chọn / Nhập STT Pallet Ngay</span>
          </button>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto scrollbar-none p-3 space-y-3 pb-6">
          {/* Khối nhập & Mic siêu tốc Dòng 1 + Dòng 2 (Hỗ trợ nhiều dòng tự bù trừ SL) */}
          <div
            className={`p-3 rounded-2xl border space-y-3 ${
              !isDark ? 'bg-white border-slate-200 shadow-xs' : 'bg-[#0f172a] border-slate-800'
            }`}
          >
            {/* DÒNG 1 */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                <label className={`text-[11px] font-black ${!isDark ? 'text-amber-700' : 'text-amber-300'}`}>
                  DÒNG 1 (MÃ SP){hasMultiL1 ? ` · ${extraLine1Rows.length + 1} DÒNG` : ':'}
                </label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={handleAddExtraLine1Row}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-black border flex items-center gap-1 transition ${
                      !isDark
                        ? 'bg-amber-50 border-amber-400 text-amber-800 hover:bg-amber-100'
                        : 'bg-amber-500/20 border-amber-500/50 text-amber-300 hover:bg-amber-500/30'
                    }`}
                  >
                    <Plus size={11} />
                    <span>Thêm dòng</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = !pinLine1
                      setPinLine1(next)
                      try {
                        localStorage.setItem(PIN_LINE1_KEY, next ? 'true' : 'false')
                      } catch {}
                    }}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold border flex items-center gap-1 transition ${
                      pinLine1
                        ? !isDark
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-700'
                          : 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                        : !isDark
                          ? 'bg-slate-100 border-slate-300 text-slate-500'
                          : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                    title="Giữ lại Dòng 1 sau khi sang Pallet mới"
                  >
                    <Pin size={10} />
                    <span>{pinLine1 ? 'Đã ghim SP' : 'Ghim SP'}</span>
                  </button>

                  {lastLine1 && lastLine1 !== cleanL1 && (
                    <button
                      type="button"
                      onClick={() => setLine1(lastLine1)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                        !isDark
                          ? 'bg-amber-50 border-amber-400 text-amber-800'
                          : 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                      }`}
                    >
                      ⚡ Lặp D1
                    </button>
                  )}

                  {!hasMultiL1 && (
                    <span
                      className={`text-[11px] font-mono font-black ${
                        l1Digits >= 12 ? 'text-emerald-500' : 'text-slate-400'
                      }`}
                    >
                      {l1Digits} số
                    </span>
                  )}
                </div>
              </div>

              {hasMultiL1 && (
                <div className="flex items-center gap-1.5 text-[10px] font-extrabold text-slate-400 mb-1">
                  <span className="flex-1">Hàng #1 (tự trừ từ {countNum} thùng)</span>
                  <span className="w-13 text-center text-amber-400 shrink-0">SL</span>
                  <span className="w-11 shrink-0" />
                </div>
              )}

              {/* DÒNG 1 - HÀNG #1 */}
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <input
                    type="text"
                    inputMode="text"
                    value={line1}
                    onClick={() => {
                      setFocusedRowTarget({ group: 'line1', extraId: null })
                      setActiveSuggestInputKey('line1')
                    }}
                    onFocus={() => {
                      setFocusedRowTarget({ group: 'line1', extraId: null })
                      setActiveSuggestInputKey('line1')
                    }}
                    onChange={e => setLine1(e.target.value)}
                    onBlur={() => {
                      if (!/[a-zA-ZÀ-ỹ]/.test(line1)) {
                        setLine1(sanitizeVoiceStampDigitsWeb(line1, true))
                      }
                    }}
                    placeholder="Nhập mã số hoặc tên viết tắt (VD: đô b)..."
                    className={`w-full h-11 px-3 pr-8 rounded-xl border font-mono text-sm font-black focus:outline-hidden ${
                      !isDark
                        ? 'bg-slate-50 border-slate-300 text-amber-800 focus:border-amber-500'
                        : 'bg-slate-950 border-slate-700 text-amber-300 focus:border-amber-400'
                    }`}
                  />
                  {line1 && (
                    <button
                      type="button"
                      onClick={() => setLine1('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>

                {hasMultiL1 && (
                  <input
                    type="number"
                    min={0}
                    value={l1PrimaryQty}
                    onChange={e => handlePrimaryQtyManualEdit('line1', e.target.value, countNum)}
                    title="Số lượng thùng Dòng 1 #1 (Tự động trừ khi nhập dòng dưới)"
                    className={`w-13 h-11 rounded-xl border-2 text-center font-mono text-base font-black shrink-0 ${
                      l1PrimaryQty > 0
                        ? !isDark
                          ? 'bg-amber-50 border-amber-500 text-amber-900'
                          : 'bg-amber-500/15 border-amber-400 text-amber-300'
                        : 'bg-rose-500/15 border-rose-500 text-rose-400'
                    }`}
                  />
                )}

                <button
                  type="button"
                  onClick={() => toggleVoice('line1')}
                  className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition shadow-sm ${
                    activeVoiceField === 'line1'
                      ? 'bg-red-600 text-white animate-pulse'
                      : 'bg-sky-600 hover:bg-sky-500 text-white'
                  }`}
                  title="Bấm để nói Dòng 1"
                >
                  {activeVoiceField === 'line1' ? <Square size={16} /> : <Mic size={18} />}
                </button>
              </div>

              {activeVoiceField === 'line1' && (
                <p className="text-[11px] font-bold text-red-500 mt-1">🎙️ Đang nghe Dòng 1...</p>
              )}
              {cleanL1 && cleanL1 !== line1 && (
                <p className={`text-[11px] font-bold mt-1 font-mono ${!isDark ? 'text-amber-700' : 'text-amber-300'}`}>
                  → Chuẩn hóa: {cleanL1}
                </p>
              )}
              {l1Sugs.length === 0 && renderRecentLine1Dropdown('line1', line1, setLine1)}

              {l1Sugs.length > 0 && (
                <div className="mt-2 p-2 rounded-xl bg-rose-500/10 border border-rose-500/40 space-y-1.5">
                  <div className={`text-[10px] font-extrabold ${!isDark ? 'text-rose-700' : 'text-rose-300'}`}>
                    ✨ Gợi ý sửa thiếu/sai số Dòng 1 (bấm để điền):
                  </div>
                  {l1Sugs.map(sug => (
                    <button
                      key={sug.value}
                      type="button"
                      onClick={() => setLine1(sug.value)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition flex items-center justify-between gap-2 ${
                        !isDark
                          ? 'bg-white border-rose-200 hover:border-rose-400'
                          : 'bg-slate-900 border-slate-700 hover:border-rose-400'
                      }`}
                    >
                      <span className="font-mono text-xs font-black tracking-wide">
                        {sug.segments.map((seg, sIdx) => (
                          <span
                            key={sIdx}
                            className={
                              seg.highlight
                                ? 'text-red-500 bg-red-500/20 px-0.5 rounded font-black underline'
                                : !isDark
                                  ? 'text-amber-800'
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
              )}

              {/* CÁC DÒNG 1 PHỤ (#2, #3...) */}
              {extraLine1Rows.map((row, rIdx) => {
                const voiceKey = `line1_extra:${row.id}`
                const rowClean = sanitizeVoiceStampDigitsWeb(row.value, true)
                const rowSugs = suggestLine1Fixes(rowClean, stampDictMap, l1Corpus)
                const rowDec = decodeStampBox(
                  { metadata: { scan_type: 'stamp', stamp_line1: rowClean, stamp_line2: cleanL2 } },
                  stampDictMap
                )

                return (
                  <div key={row.id} className="mt-2 space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-extrabold">
                      <span className={!isDark ? 'text-amber-700' : 'text-amber-300'}>Hàng #{rIdx + 2}</span>
                      <button
                        type="button"
                        onClick={() => setExtraLine1Rows(prev => prev.filter(x => x.id !== row.id))}
                        className="text-rose-400 hover:text-rose-300 flex items-center gap-0.5"
                      >
                        <X size={12} />
                        <span>Xóa dòng</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex-1 min-w-0">
                        <input
                          type="text"
                          inputMode="text"
                          value={row.value}
                          onFocus={() => {
                            setFocusedRowTarget({ group: 'line1', extraId: row.id })
                            setActiveSuggestInputKey(voiceKey)
                          }}
                          onChange={e =>
                            setExtraLine1Rows(prev =>
                              prev.map(x => (x.id === row.id ? { ...x, value: e.target.value } : x))
                            )
                          }
                          onBlur={() =>
                            setExtraLine1Rows(prev =>
                              prev.map(x =>
                                x.id === row.id && !/[a-zA-ZÀ-ỹ]/.test(x.value)
                                  ? { ...x, value: sanitizeVoiceStampDigitsWeb(x.value, true) }
                                  : x
                              )
                            )
                          }
                          placeholder={`Mã số hoặc tên viết tắt #${rIdx + 2}`}
                          className={`w-full h-11 px-3 pr-8 rounded-xl border font-mono text-sm font-black focus:outline-hidden ${
                            !isDark
                              ? 'bg-slate-50 border-slate-300 text-amber-800 focus:border-amber-500'
                              : 'bg-slate-950 border-slate-700 text-amber-300 focus:border-amber-400'
                          }`}
                        />
                        {row.value && (
                          <button
                            type="button"
                            onClick={() =>
                              setExtraLine1Rows(prev => prev.map(x => (x.id === row.id ? { ...x, value: '' } : x)))
                            }
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                          >
                            <X size={15} />
                          </button>
                        )}
                      </div>

                      <input
                        type="number"
                        min={0}
                        value={row.qty}
                        placeholder="SL"
                        onChange={e => {
                          const onlyDigits = e.target.value.replace(/[^0-9]/g, '')
                          setExtraLine1Rows(prev =>
                            prev.map(x => (x.id === row.id ? { ...x, qty: onlyDigits } : x))
                          )
                        }}
                        className={`w-13 h-11 rounded-xl border-2 text-center font-mono text-base font-black shrink-0 ${
                          parseInt(row.qty, 10) > 0
                            ? 'border-emerald-500 text-emerald-400 bg-slate-950'
                            : 'border-amber-500 text-amber-300 bg-slate-950'
                        }`}
                      />

                      <button
                        type="button"
                        onClick={() => toggleVoice(voiceKey)}
                        className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition ${
                          activeVoiceField === voiceKey
                            ? 'bg-red-600 text-white animate-pulse'
                            : 'bg-sky-600 hover:bg-sky-500 text-white'
                        }`}
                      >
                        {activeVoiceField === voiceKey ? <Square size={16} /> : <Mic size={18} />}
                      </button>
                    </div>

                    {rowDec.productTitle && (
                      <p className="text-[10px] text-slate-400 pl-7 truncate">↳ {rowDec.productTitle}</p>
                    )}
                    {rowSugs.length === 0 &&
                      renderRecentLine1Dropdown(voiceKey, row.value, val =>
                        setExtraLine1Rows(prev => prev.map(x => (x.id === row.id ? { ...x, value: val } : x)))
                      )}

                    {rowSugs.length > 0 && (
                      <div className="ml-7 p-2 rounded-xl bg-rose-500/10 border border-rose-500/40 space-y-1">
                        {rowSugs.map(sug => (
                          <button
                            key={sug.value}
                            type="button"
                            onClick={() =>
                              setExtraLine1Rows(prev =>
                                prev.map(x => (x.id === row.id ? { ...x, value: sug.value } : x))
                              )
                            }
                            className="w-full text-left px-2 py-1 rounded-lg border border-slate-700 bg-slate-900 font-mono text-xs font-black"
                          >
                            {sug.segments.map((seg, sIdx) => (
                              <span
                                key={sIdx}
                                className={
                                  seg.highlight
                                    ? 'text-red-500 bg-red-500/20 px-0.5 rounded font-black underline'
                                    : 'text-amber-300'
                                }
                              >
                                {seg.text}
                              </span>
                            ))}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            {/* DÒNG 2 */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                <label className={`text-[11px] font-black ${!isDark ? 'text-emerald-700' : 'text-emerald-300'}`}>
                  DÒNG 2 (16 SỐ · NGÀY & NGUỒN){hasMultiL2 ? ` · ${extraLine2Rows.length + 1} DÒNG` : ':'}
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleAddExtraLine2Row}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-black border flex items-center gap-1 transition ${
                      !isDark
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-800 hover:bg-emerald-100'
                        : 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/30'
                    }`}
                  >
                    <Plus size={11} />
                    <span>Thêm dòng</span>
                  </button>

                  {!hasMultiL2 && (
                    <span
                      className={`text-[11px] font-mono font-black ${
                        l2Digits === 16 ? 'text-emerald-500' : 'text-slate-400'
                      }`}
                    >
                      {l2Digits}/16 số
                    </span>
                  )}
                </div>
              </div>

              {hasMultiL2 && (
                <div className="flex items-center gap-1.5 text-[10px] font-extrabold text-slate-400 mb-1">
                  <span className="flex-1">Hàng #1 (tự trừ từ {countNum} thùng)</span>
                  <span className="w-13 text-center text-emerald-400 shrink-0">SL</span>
                  <span className="w-11 shrink-0" />
                </div>
              )}

              {/* DÒNG 2 - HÀNG #1 */}
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <input
                    type="text"
                    inputMode="text"
                    value={line2}
                    onClick={() => {
                      setFocusedRowTarget({ group: 'line2', extraId: null })
                      setActiveSuggestInputKey('line2')
                    }}
                    onFocus={() => {
                      setFocusedRowTarget({ group: 'line2', extraId: null })
                      setActiveSuggestInputKey('line2')
                    }}
                    onChange={e => setLine2(e.target.value)}
                    onBlur={() => setLine2(sanitizeVoiceStampDigitsWeb(line2, false))}
                    placeholder="Đọc 1 lèo 16 số Dòng 2"
                    className={`w-full h-11 px-3 pr-8 rounded-xl border font-mono text-sm font-black focus:outline-hidden ${
                      !isDark
                        ? 'bg-slate-50 border-slate-300 text-emerald-800 focus:border-emerald-500'
                        : 'bg-slate-950 border-slate-700 text-emerald-300 focus:border-emerald-400'
                    }`}
                  />
                  {line2 && (
                    <button
                      type="button"
                      onClick={() => setLine2('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>

                {hasMultiL2 && (
                  <input
                    type="number"
                    min={0}
                    value={l2PrimaryQty}
                    onChange={e => handlePrimaryQtyManualEdit('line2', e.target.value, countNum)}
                    title="Số lượng thùng Dòng 2 #1 (Tự động trừ khi nhập dòng dưới)"
                    className={`w-13 h-11 rounded-xl border-2 text-center font-mono text-base font-black shrink-0 ${
                      l2PrimaryQty > 0
                        ? !isDark
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                          : 'bg-emerald-500/15 border-emerald-400 text-emerald-300'
                        : 'bg-rose-500/15 border-rose-500 text-rose-400'
                    }`}
                  />
                )}

                <button
                  type="button"
                  onClick={() => toggleVoice('line2')}
                  className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition shadow-sm ${
                    activeVoiceField === 'line2'
                      ? 'bg-red-600 text-white animate-pulse'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                  title="Bấm để nói Dòng 2"
                >
                  {activeVoiceField === 'line2' ? <Square size={16} /> : <Mic size={18} />}
                </button>
              </div>

              {activeVoiceField === 'line2' && (
                <p className="text-[11px] font-bold text-red-500 mt-1">🎙️ Đang nghe Dòng 2...</p>
              )}
              {cleanL2 && cleanL2 !== line2 && (
                <p className={`text-[11px] font-bold mt-1 font-mono ${!isDark ? 'text-emerald-700' : 'text-emerald-300'}`}>
                  → Chuẩn hóa: {cleanL2}
                </p>
              )}
              {l2Sugs.length === 0 && renderRecentLine2Dropdown('line2', line2, setLine2)}
              {l2Errors.length > 0 && (
                <div className="mt-1 space-y-0.5">
                  {l2Errors.map((errMsg, eIdx) => (
                    <p key={eIdx} className="text-[11px] font-extrabold text-red-500">
                      ⚠️ {errMsg}
                    </p>
                  ))}
                </div>
              )}

              {l2Sugs.length > 0 && (
                <div className="mt-2 p-2 rounded-xl bg-rose-500/10 border border-rose-500/40 space-y-1.5">
                  <div className={`text-[10px] font-extrabold ${!isDark ? 'text-rose-700' : 'text-rose-300'}`}>
                    ✨ Gợi ý đủ 16 số (chữ đỏ là số thiếu/khác — bấm để điền):
                  </div>
                  {l2Sugs.map(sug => (
                    <button
                      key={sug.value}
                      type="button"
                      onClick={() => setLine2(sug.value)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition space-y-0.5 ${
                        !isDark
                          ? 'bg-white border-rose-200 hover:border-rose-400'
                          : 'bg-slate-900 border-slate-700 hover:border-rose-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-black tracking-wide">
                          {sug.segments.map((seg, sIdx) => (
                            <span
                              key={sIdx}
                              className={
                                seg.highlight
                                  ? 'text-red-500 bg-red-500/20 px-0.5 rounded font-black underline'
                                  : !isDark
                                    ? 'text-emerald-800'
                                    : 'text-emerald-300'
                              }
                            >
                              {seg.text}
                            </span>
                          ))}
                        </span>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                          {sug.source === 'history' ? 'Lịch sử' : 'Quy tắc'}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400">{sug.summary}</div>
                    </button>
                  ))}
                </div>
              )}

              {/* CÁC DÒNG 2 PHỤ (#2, #3...) */}
              {extraLine2Rows.map((row, rIdx) => {
                const voiceKey = `line2_extra:${row.id}`
                const rowClean = sanitizeVoiceStampDigitsWeb(row.value, false)
                const rowErrors = rowClean.length >= 13 ? diagnoseLine2Errors(rowClean, stampDictMap) : []
                const rowSugs = suggestLine2Fixes(rowClean, stampDictMap, l2Corpus)
                const rowDec = decodeStampBox(
                  { metadata: { scan_type: 'stamp', stamp_line1: cleanL1, stamp_line2: rowClean } },
                  stampDictMap
                )

                return (
                  <div key={row.id} className="mt-2 space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-extrabold">
                      <span className={!isDark ? 'text-emerald-700' : 'text-emerald-300'}>Hàng #{rIdx + 2}</span>
                      <button
                        type="button"
                        onClick={() => setExtraLine2Rows(prev => prev.filter(x => x.id !== row.id))}
                        className="text-rose-400 hover:text-rose-300 flex items-center gap-0.5"
                      >
                        <X size={12} />
                        <span>Xóa dòng</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex-1 min-w-0">
                        <input
                          type="text"
                          inputMode="text"
                          value={row.value}
                          onFocus={() => {
                            setFocusedRowTarget({ group: 'line2', extraId: row.id })
                            setActiveSuggestInputKey(voiceKey)
                          }}
                          onChange={e =>
                            setExtraLine2Rows(prev =>
                              prev.map(x => (x.id === row.id ? { ...x, value: e.target.value } : x))
                            )
                          }
                          onBlur={() =>
                            setExtraLine2Rows(prev =>
                              prev.map(x =>
                                x.id === row.id ? { ...x, value: sanitizeVoiceStampDigitsWeb(x.value, false) } : x
                              )
                            )
                          }
                          placeholder={`Nhập / nói 16 số #${rIdx + 2}`}
                          className={`w-full h-11 px-3 pr-8 rounded-xl border font-mono text-sm font-black focus:outline-hidden ${
                            !isDark
                              ? 'bg-slate-50 border-slate-300 text-emerald-800 focus:border-emerald-500'
                              : 'bg-slate-950 border-slate-700 text-emerald-300 focus:border-emerald-400'
                          }`}
                        />
                        {row.value && (
                          <button
                            type="button"
                            onClick={() =>
                              setExtraLine2Rows(prev => prev.map(x => (x.id === row.id ? { ...x, value: '' } : x)))
                            }
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                          >
                            <X size={15} />
                          </button>
                        )}
                      </div>

                      <input
                        type="number"
                        min={0}
                        value={row.qty}
                        placeholder="SL"
                        onChange={e => {
                          const onlyDigits = e.target.value.replace(/[^0-9]/g, '')
                          setExtraLine2Rows(prev =>
                            prev.map(x => (x.id === row.id ? { ...x, qty: onlyDigits } : x))
                          )
                        }}
                        className={`w-13 h-11 rounded-xl border-2 text-center font-mono text-base font-black shrink-0 ${
                          parseInt(row.qty, 10) > 0
                            ? 'border-emerald-500 text-emerald-400 bg-slate-950'
                            : 'border-amber-500 text-amber-300 bg-slate-950'
                        }`}
                      />

                      <button
                        type="button"
                        onClick={() => toggleVoice(voiceKey)}
                        className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition ${
                          activeVoiceField === voiceKey
                            ? 'bg-red-600 text-white animate-pulse'
                            : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        }`}
                      >
                        {activeVoiceField === voiceKey ? <Square size={16} /> : <Mic size={18} />}
                      </button>
                    </div>

                    {(rowDec.packagingDateStr || rowDec.rawMaterialDateStr) && (
                      <p className="text-[10px] text-slate-400 pl-7 truncate">
                        ↳ ĐG: {rowDec.packagingDateStr || '---'} · NL: {rowDec.rawMaterialDateStr || '---'} · {rowDec.provinceName || '---'}
                      </p>
                    )}
                    {rowSugs.length === 0 &&
                      renderRecentLine2Dropdown(voiceKey, row.value, val =>
                        setExtraLine2Rows(prev => prev.map(x => (x.id === row.id ? { ...x, value: val } : x)))
                      )}

                    {rowErrors.length > 0 && (
                      <div className="pl-7 space-y-0.5">
                        {rowErrors.map((errMsg, eIdx) => (
                          <p key={eIdx} className="text-[10.5px] font-extrabold text-red-500">
                            ⚠️ {errMsg}
                          </p>
                        ))}
                      </div>
                    )}

                    {rowSugs.length > 0 && (
                      <div className="ml-7 p-2 rounded-xl bg-rose-500/10 border border-rose-500/40 space-y-1">
                        {rowSugs.map(sug => (
                          <button
                            key={sug.value}
                            type="button"
                            onClick={() =>
                              setExtraLine2Rows(prev =>
                                prev.map(x => (x.id === row.id ? { ...x, value: sug.value } : x))
                              )
                            }
                            className="w-full text-left px-2 py-1 rounded-lg border border-slate-700 bg-slate-900 space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-xs font-black">
                                {sug.segments.map((seg, sIdx) => (
                                  <span
                                    key={sIdx}
                                    className={
                                      seg.highlight
                                        ? 'text-red-500 bg-red-500/20 px-0.5 rounded font-black underline'
                                        : 'text-emerald-300'
                                    }
                                  >
                                    {seg.text}
                                  </span>
                                ))}
                              </span>
                              <span className="text-[9px] text-slate-400">
                                {sug.source === 'history' ? 'Lịch sử' : 'Quy tắc'}
                              </span>
                            </div>
                            <div className="text-[9.5px] text-slate-400">{sug.summary}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* 3. Xem trước giải mã trực tiếp */}
          <div
            className={`p-3 rounded-2xl border space-y-1.5 ${
              !isDark ? 'bg-emerald-50 border-emerald-200' : 'bg-[#1e1b4b]/90 border-indigo-500/50'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className={`text-[10px] font-extrabold flex items-center gap-1 ${!isDark ? 'text-emerald-800' : 'text-indigo-300'}`}>
                <Scan size={12} />
                GIẢI MÃ TỨC THÌ (OFFLINE):
              </span>
              {dec.isSpecial12 && (
                <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-900 text-emerald-300 border border-emerald-400/50">
                  ⭐ NGOẠI LỆ 12 SỐ
                </span>
              )}
            </div>
            <p className={`text-xs font-black leading-snug ${!isDark ? 'text-slate-900' : 'text-white'}`}>
              {dec.productTitle || 'Đang chờ đọc mã sản phẩm (Dòng 1)...'}
            </p>
            <div className={`grid grid-cols-2 gap-1 text-[10.5px] pt-1 border-t ${!isDark ? 'border-emerald-200 text-slate-600' : 'border-indigo-500/30 text-slate-300'}`}>
              <div>Nhà máy: <strong className={!isDark ? 'text-slate-900' : 'text-white'}>{dec.factoryName || '---'}</strong></div>
              <div>Vùng NL: <strong className={!isDark ? 'text-slate-900' : 'text-white'}>{dec.provinceName || '---'}</strong></div>
              <div>Nhập NL: <strong className="text-amber-500 font-mono">{dec.rawMaterialDateStr || '---'}</strong></div>
              <div>Đóng gói: <strong className={!isDark ? 'text-slate-900 font-mono' : 'text-white font-mono'}>{dec.packagingDateStr || '---'}</strong></div>
            </div>
          </div>

          {/* 4. Thanh số lượng & Nút Lưu / Chốt siêu tốc */}
          <div
            className={`p-3 rounded-2xl border space-y-2.5 ${
              !isDark ? 'bg-white border-slate-200 shadow-xs' : 'bg-[#0f172a] border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex-1 min-w-0">
                <div className={`text-[11px] font-bold ${!isDark ? 'text-slate-700' : 'text-slate-300'}`}>
                  Số thùng tạo (cố định 20 Kg/thùng):
                </div>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {(() => {
                    const rem = Math.max(1, effectiveTarget - currentBoxes.length)
                    const chips = Array.from(new Set([String(rem), '1', '5', '10', '15', '20']))
                    return chips.map(c => {
                      const isSel = boxCount === c
                      const label = c === String(rem) && rem > 1 ? `Đủ (${rem})` : c === '1' ? '1 thùng' : `+${c}`
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setBoxCount(c)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                            isSel
                              ? !isDark
                                ? 'bg-amber-100 border-amber-500 text-amber-900'
                                : 'bg-amber-500/25 border-amber-400 text-amber-300'
                              : !isDark
                                ? 'bg-slate-100 border-slate-200 text-slate-600'
                                : 'bg-slate-900 border-slate-700 text-slate-400'
                          }`}
                        >
                          {label}
                        </button>
                      )
                    })
                  })()}
                </div>
              </div>

              <input
                type="number"
                min={1}
                value={boxCount}
                onChange={e => setBoxCount(e.target.value)}
                className={`w-16 h-11 rounded-xl border-2 border-amber-500 text-center font-mono text-lg font-black ${
                  !isDark ? 'bg-amber-50 text-amber-900' : 'bg-slate-950 text-amber-300'
                }`}
              />
            </div>

            <input
              ref={proofPhotoInputRef}
              type="file"
              accept="image/*"
              multiple
              capture="environment"
              className="hidden"
              onChange={e => {
                const files = Array.from(e.target.files || [])
                files.forEach(file => {
                  const reader = new FileReader()
                  reader.onload = () => {
                    const raw = String(reader.result || '')
                    if (!raw) return
                    const img = new window.Image()
                    img.onload = () => {
                      const maxDim = 1280
                      let w = img.width
                      let h = img.height
                      if (w > maxDim || h > maxDim) {
                        const ratio = Math.min(maxDim / w, maxDim / h)
                        w = Math.round(w * ratio)
                        h = Math.round(h * ratio)
                      }
                      const canvas = document.createElement('canvas')
                      canvas.width = w
                      canvas.height = h
                      const ctx = canvas.getContext('2d')
                      ctx?.drawImage(img, 0, 0, w, h)
                      setProofPhotosBase64(prev => [...prev, canvas.toDataURL('image/jpeg', 0.72)])
                    }
                    img.src = raw
                  }
                  reader.readAsDataURL(file)
                })
                e.target.value = ''
              }}
            />

            {proofPhotosBase64.length > 0 && (
              <div
                className={`p-2 rounded-xl border space-y-1.5 ${
                  !isDark ? 'bg-emerald-50 border-emerald-300' : 'bg-emerald-500/10 border-emerald-500/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[11px] font-black ${!isDark ? 'text-emerald-800' : 'text-emerald-300'}`}>
                    📷 Đã chụp {proofPhotosBase64.length} ảnh đối soát (đồng bộ tất cả vào LOT)
                  </span>
                  <button
                    type="button"
                    onClick={() => setProofPhotosBase64([])}
                    className="text-[10px] font-extrabold text-rose-400 hover:text-rose-300"
                  >
                    Xóa hết
                  </button>
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
                  {proofPhotosBase64.map((imgSrc, pIdx) => (
                    <div key={pIdx} className="relative shrink-0">
                      <img
                        src={imgSrc}
                        alt={`Ảnh đối soát ${pIdx + 1}`}
                        className="w-11 h-11 rounded-lg object-cover bg-slate-900 border border-emerald-500/50"
                      />
                      <button
                        type="button"
                        onClick={() => setProofPhotosBase64(prev => prev.filter((_, i) => i !== pIdx))}
                        className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center"
                      >
                        <X size={10} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setIsBurstCameraOpen(true)}
                    className="w-11 h-11 rounded-lg border border-dashed border-emerald-500 text-emerald-400 flex items-center justify-center shrink-0"
                    title="Chụp thêm"
                  >
                    <Plus size={16} />
                  </button>
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setIsBurstCameraOpen(true)}
                className={`relative w-12 h-12 rounded-xl border-2 flex items-center justify-center shrink-0 transition ${
                  proofPhotosBase64.length > 0
                    ? !isDark
                      ? 'bg-emerald-100 border-emerald-500 text-emerald-700'
                      : 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                    : !isDark
                      ? 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                      : 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                }`}
                title="Chụp nhanh liên tiếp ảnh đối soát đính kèm vào LOT (tuỳ chọn)"
              >
                <Camera size={20} />
                {proofPhotosBase64.length > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-black flex items-center justify-center">
                    {proofPhotosBase64.length}
                  </span>
                )}
              </button>

              {isBurstCameraOpen && (
                <div className="fixed inset-0 z-50 bg-black flex flex-col">
                  <div className="relative flex-1 overflow-hidden">
                    {burstCamError ? (
                      <div className="h-full flex flex-col items-center justify-center p-6 text-center space-y-3">
                        <Camera size={40} className="text-emerald-400" />
                        <p className="text-sm text-slate-200 max-w-xs">{burstCamError}</p>
                        <button
                          type="button"
                          onClick={() => proofPhotoInputRef.current?.click()}
                          className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-black"
                        >
                          Chọn ảnh từ máy / Mở Camera thiết bị
                        </button>
                      </div>
                    ) : (
                      <video ref={burstVideoRef} playsInline muted className="w-full h-full object-cover" />
                    )}
                    {burstBlink && <div className="absolute inset-0 bg-white/65 pointer-events-none" />}

                    <div className="absolute top-3 left-3 right-3 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setIsBurstCameraOpen(false)}
                        className="w-10 h-10 rounded-full bg-slate-900/80 text-white flex items-center justify-center"
                      >
                        <X size={20} />
                      </button>
                      <div className="px-3 py-1 rounded-full bg-slate-900/80 border border-emerald-500/50 text-xs font-black text-white">
                        CHỤP NHANH {activePalletStt}{proofPhotosBase64.length > 0 ? ` • ${proofPhotosBase64.length} ảnh` : ''}
                      </div>
                      <button
                        type="button"
                        onClick={() => proofPhotoInputRef.current?.click()}
                        className="px-2.5 py-1.5 rounded-full bg-slate-900/80 text-[10px] font-bold text-slate-200 border border-slate-700"
                      >
                        Thư viện
                      </button>
                    </div>
                  </div>

                  <div className="bg-slate-950/90 p-4 space-y-3">
                    {proofPhotosBase64.length > 0 && (
                      <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
                        {proofPhotosBase64.map((src, idx) => (
                          <div key={idx} className="relative shrink-0">
                            <img src={src} alt="" className="w-12 h-12 rounded-lg object-cover border border-emerald-500" />
                            <button
                              type="button"
                              onClick={() => setProofPhotosBase64(prev => prev.filter((_, i) => i !== idx))}
                              className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center"
                            >
                              <X size={10} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <div className="w-20 text-[11px] text-slate-300 font-bold leading-tight">
                        Bấm liên tiếp nhiều góc
                      </div>
                      <button
                        type="button"
                        onClick={burstCamError ? () => proofPhotoInputRef.current?.click() : handleWebBurstSnap}
                        className="w-16 h-16 rounded-full border-4 border-white flex items-center justify-center active:scale-95 transition"
                      >
                        <div className="w-12 h-12 rounded-full bg-white" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsBurstCameraOpen(false)}
                        className="min-w-[80px] h-11 px-3 rounded-xl bg-emerald-600 text-white text-xs font-black"
                      >
                        Xong ({proofPhotosBase64.length})
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {currentBoxes.length > 0 && (
                <button
                  type="button"
                  onClick={onCompletePalletManual}
                  className="px-3.5 py-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black flex items-center gap-1.5 shrink-0 transition"
                >
                  <Lock size={14} />
                  <span>Chốt lẻ ({currentBoxes.length})</span>
                </button>
              )}

              <button
                type="button"
                disabled={(!cleanL1 && !cleanL2) || saving}
                onClick={handleSave}
                className="flex-1 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-sm font-black shadow-md shadow-emerald-600/30 flex items-center justify-center gap-2 active:scale-[0.99] transition"
              >
                <CheckCircle2 size={18} className="shrink-0" />
                <span className="truncate">
                  {willComplete && nextSttPreview && nextSttPreview !== activePalletStt
                    ? `Lưu ${countNum} thùng & Sang ${nextSttPreview}`
                    : willComplete
                      ? `Lưu ${countNum} thùng & Chốt ${activePalletStt}`
                      : `Lưu +${countNum} thùng vào ${activePalletStt}`}
                </span>
              </button>
            </div>
          </div>

          {/* 5. Danh sách thùng đã lưu trong Pallet hiện tại */}
          {currentBoxes.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={`font-extrabold uppercase ${!isDark ? 'text-slate-600' : 'text-slate-400'}`}>
                  Đã lưu trong {activePalletStt} ({currentBoxes.length} thùng):
                </span>
                <button
                  type="button"
                  onClick={onNavigateToPallets}
                  className="font-bold text-emerald-500 hover:underline"
                >
                  Xem tất cả Pallet →
                </button>
              </div>
              {currentBoxes.slice(-6).reverse().map(b => (
                <div
                  key={b.id}
                  className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                    !isDark ? 'bg-white border-slate-200' : 'bg-[#111827] border-slate-800'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 text-[10px] font-black font-mono">
                        #{b.box_index}
                      </span>
                      <span className={`text-xs font-bold font-mono truncate ${!isDark ? 'text-slate-800' : 'text-slate-200'}`}>
                        {b.stamp_line1 || b.lot_code}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400 truncate mt-0.5">{b.product_name}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteBox(b.id)}
                    className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 shrink-0"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
