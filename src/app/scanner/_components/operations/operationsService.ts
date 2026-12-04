import { supabase } from '@/lib/supabaseClient'
import {
  addHiddenId,
  canBypassOperationApproval,
  reconcileHiddenIds,
  submitScannerApprovalRequest,
} from './approvalService'

export interface ShiftParticipant {
  user_id?: string | null
  user_name: string
  joined_at?: string
  last_active_at?: string
  source?: string
}

export interface InterimCloseConfirmation {
  user_id?: string | null
  user_name: string
  confirmed_at: string
  notes?: string | null
}

export interface PendingInterimClose {
  sub_shift_number: number
  from_time: string
  started_at: string
  started_by?: string | null
  started_by_name?: string | null
  confirmations: InterimCloseConfirmation[]
}

export interface InterimCloseStatus {
  shift_id: string
  next_sub_shift_number: number
  from_time: string
  current_batch_count: number
  per_user_counts: Record<string, number>
  participants: ShiftParticipant[]
  pending_interim_close: PendingInterimClose | null
  confirmed_users: InterimCloseConfirmation[]
  missing_users: ShiftParticipant[]
  total_participants: number
  confirmed_count: number
}

export interface ConfirmInterimCloseResult {
  status: 'waiting' | 'finalized'
  shift_id: string
  sub_shift_number: number
  sub_shift?: SubShiftRecord | null
  participants: ShiftParticipant[]
  confirmed_users: InterimCloseConfirmation[]
  missing_users: ShiftParticipant[]
  total_participants: number
  confirmed_count: number
  pending_interim_close?: PendingInterimClose | null
}

export interface DeliveryShift {
  id: string
  company_id?: string | null
  system_code: string
  status: 'open' | 'closed'
  opened_by?: string | null
  opened_by_name?: string | null
  opened_at?: string
  closed_by?: string | null
  closed_by_name?: string | null
  closed_at?: string | null
  notes?: string | null
  simple_plan_id?: string | null
  simple_plan_code?: string | null
  simple_plan_name?: string | null
  simple_plan_lot_code?: string | null
  summary_data?: {
    job_name?: string
    job_notes?: string
    template_id?: string | null
    pinned_products?: ShiftProductItem[]
    order_type_id?: string | null
    order_type_name?: string | null
    order_type_code?: string | null
    products_summary?: Record<
      string,
      {
        product_name: string
        unit: string
        in_qty: number
        out_qty: number
        count: number
      }
    >
    units_summary?: Record<string, { in_qty: number; out_qty: number; count: number }>
    total_records?: number
    reconciliations?: Record<string, ReconcileEntry>
    participants?: ShiftParticipant[]
    pending_interim_close?: PendingInterimClose | null
    is_offline?: boolean
    [key: string]: any
  } | null
}

export interface DeliveryJobTemplate {
  id: string
  company_id?: string | null
  system_code: string
  name: string
  description?: string | null
  notes?: string | null
  pinned_product_ids?: string[] | null
  default_products?: ShiftProductItem[] | null
  is_active?: boolean
}

export interface OrderTypeOption {
  id: string
  code?: string | null
  name: string
  scope?: string | null
  is_active?: boolean
}

export interface ShiftProductItem {
  id: string
  name: string
  sku: string
  unit: string
  units: string[]
  defaultUnit?: string
  aliases?: string | null
  internal_code?: string | null
  internal_name?: string | null
}

export interface JournalRecord {
  id: string
  delivery_code?: string
  company_id?: string | null
  system_code?: string
  item_name: string
  quantity_sent: number
  unit: string
  from_department: string
  to_department: string
  status: string
  notes?: string | null
  sent_by?: string | null
  sent_by_name?: string | null
  sent_at?: string
  result_item_name?: string | null
  result_quantity?: number | null
  result_unit?: string | null
  direction: 'in' | 'out'
  is_offline?: boolean
}

export interface SubShiftRecord {
  id: string
  shift_id: string
  company_id?: string | null
  system_code: string
  sub_shift_number: number
  from_time: string
  to_time: string
  closed_by?: string | null
  closed_by_name?: string | null
  notes?: string | null
  summary_data?: {
    total_records?: number
    products_summary?: Record<
      string,
      {
        product_name: string
        unit: string
        in_qty: number
        out_qty: number
        count: number
      }
    >
    units_summary?: Record<string, { in_qty: number; out_qty: number; count: number }>
    journal_ids?: string[]
    reconciliations?: Record<string, ReconcileEntry>
    [key: string]: any
  } | null
  created_at?: string
  is_offline?: boolean
}

export interface ReconcileEntry {
  startStr: string
  endStr: string
  calcType: 'diff' | 'inclusive'
  targetType: 'in' | 'out' | 'net'
  isManualTarget?: boolean
  note?: string
}

export interface AggregatedProductJobBreakdown {
  id: string
  name: string
  in_qty: number
  out_qty: number
  count: number
}

export interface AggregatedProductItem {
  product_name: string
  sku?: string
  aliases?: string
  internal_code?: string
  internal_name?: string
  unit: string
  in_qty: number
  out_qty: number
  count: number
  jobs: AggregatedProductJobBreakdown[]
}

export interface AggregatedUnitItem {
  unit: string
  in_qty: number
  out_qty: number
  count: number
}

const CACHE_KEYS = {
  OPEN_SHIFTS: 'solieu_cache_open_shifts',
  PAST_SHIFTS: 'solieu_cache_past_shifts',
  JOURNALS_PREFIX: 'solieu_cache_journals_',
  SUB_SHIFTS_PREFIX: 'solieu_cache_sub_shifts_',
  PRODUCTS: 'solieu_cache_products',
  JOB_TEMPLATES: 'solieu_cache_job_templates',
  ORDER_TYPES: 'solieu_cache_order_types',
  OFFLINE_QUEUE: 'solieu_offline_queue_v1',
  RECONCILE_PREFIX: 'op_reconcile_',
}

export function getActiveSystemCode(overrideCode?: string): string {
  if (overrideCode && overrideCode.trim()) {
    return overrideCode.replace(/__solieu$/, '')
  }
  try {
    const saved = localStorage.getItem('config_system_code')
    if (saved && saved.trim()) {
      return saved.replace(/__solieu$/, '')
    }
  } catch {}
  return 'KHO_DONG_LANH'
}

export function getShiftSystemCode(baseCode?: string): string {
  const clean = getActiveSystemCode(baseCode)
  return `${clean}__solieu`
}

function getStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function setStorageJson(key: string, val: any): void {
  try {
    localStorage.setItem(key, JSON.stringify(val))
  } catch (e) {
    console.warn('localStorage write warning:', key, e)
  }
}

export function normalizeViText(str?: string | null): string {
  if (!str) return ''
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s\-_/.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function formatUnitWeight(unitName: string, weightKg?: number | null): string {
  const cleanUnit = (unitName || 'Thùng').trim()
  const w = Number(weightKg)
  if (!w || isNaN(w) || w <= 0) return cleanUnit
  if (cleanUnit.toLowerCase() === 'kg' || cleanUnit.includes('(')) return cleanUnit
  const formattedW = Number.isInteger(w) ? String(w) : w.toFixed(1).replace(/\.0$/, '')
  return `${cleanUnit} (${formattedW}kg)`
}

export function pickDefaultProductUnit(units: string[], baseUnit?: string): string {
  if (!units || units.length === 0) return baseUnit || 'Thùng (20kg)'
  const box20 = units.find(u => u.toLowerCase().includes('thùng (20kg)') || u.toLowerCase().includes('thung (20kg)'))
  if (box20) return box20
  const anyBoxWithWeight = units.find(u => u.toLowerCase().startsWith('thùng (') || u.toLowerCase().startsWith('thung ('))
  if (anyBoxWithWeight) return anyBoxWithWeight
  const anyBox = units.find(u => u.toLowerCase().startsWith('thùng') || u.toLowerCase().startsWith('thung'))
  if (anyBox) return anyBox
  return units[0] || baseUnit || 'Thùng (20kg)'
}

export function parseDirectionFromRow(row: any): 'in' | 'out' {
  if (row?.direction === 'in' || row?.direction === 'out') return row.direction
  const st = String(row?.status || '').toLowerCase()
  const toDept = String(row?.to_department || '').toLowerCase()
  const notes = String(row?.notes || '')
  if (st === 'received_by_warehouse' || toDept === 'kho' || notes.includes('Nhập kho')) {
    return 'in'
  }
  return 'out'
}

export function extractLotCodeFromNotes(rawNotes?: string | null): string {
  if (!rawNotes) return ''
  const m = rawNotes.match(/\[LOT:\s*([^\]]+)\]/i)
  return m ? m[1].trim() : ''
}

export async function checkSystemHasUtilityModule(systemCode: string, moduleId: string): Promise<boolean> {
  const cleanSys = getActiveSystemCode(systemCode)
  const cacheKey = `scanner_sys_mod_${cleanSys}_${moduleId}`
  try {
    const { data, error } = await (supabase.from('systems') as any)
      .select('modules')
      .eq('code', cleanSys)
      .maybeSingle()
    if (!error && data) {
      const mods = data.modules || {}
      const utilityArr: string[] = Array.isArray(mods.utility_modules) ? mods.utility_modules : []
      const enabled = utilityArr.includes(moduleId)
      if (typeof window !== 'undefined') {
        try { localStorage.setItem(cacheKey, enabled ? '1' : '0') } catch {}
      }
      return enabled
    }
  } catch {
    // fallback cache
  }
  if (typeof window !== 'undefined') {
    try { return localStorage.getItem(cacheKey) === '1' } catch {}
  }
  return false
}

export function extractCleanUserNote(rawNotes?: string | null): string {
  if (!rawNotes) return ''
  const cleaned = rawNotes
    .replace(/\[CV_ID:[^\]]+\]/g, '')
    .replace(/\[PID:[^\]]+\]/g, '')
    .replace(/\[SKU:[^\]]+\]/g, '')
    .replace(/\[LOT:[^\]]*\]/gi, '')
    .replace(/\[CV:[^\]]+\]/g, '')
    .trim()
  const dashMatch = cleaned.match(/^(?:Nhập kho|Xuất kho)\s*(?:-\s*(.*))?$/i)
  if (dashMatch) {
    return (dashMatch[1] || '').trim()
  }
  return cleaned
}

export function extractSkuFromNotes(rawNotes?: string | null): string | null {
  if (!rawNotes) return null
  const m = rawNotes.match(/\[SKU:\s*([^\]]+)\]/i)
  return m ? m[1].trim() : null
}

// ── OFFLINE QUEUE ─────────────────────────────────────────────
export interface OfflineAction {
  id: string
  type:
    | 'OPEN_SHIFT'
    | 'CLOSE_SHIFT'
    | 'CREATE_SUB_SHIFT'
    | 'CREATE_JOURNAL'
    | 'UPDATE_JOURNAL'
    | 'DELETE_JOURNAL'
    | 'UPDATE_PINNED_PRODUCTS'
    | 'SAVE_RECONCILE'
  payload: any
  createdAt: string
  lastError?: string
}

function getOfflineQueue(): OfflineAction[] {
  return getStorageJson<OfflineAction[]>(CACHE_KEYS.OFFLINE_QUEUE, [])
}

function saveOfflineQueue(queue: OfflineAction[]): void {
  setStorageJson(CACHE_KEYS.OFFLINE_QUEUE, queue)
}

function enqueueOfflineAction(type: OfflineAction['type'], payload: any): void {
  const q = getOfflineQueue()
  q.push({
    id: `off_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type,
    payload,
    createdAt: new Date().toISOString(),
  })
  saveOfflineQueue(q)
}

export async function getOfflineQueueCount(): Promise<number> {
  return getOfflineQueue().length
}

export function getOfflineQueueItems(): OfflineAction[] {
  return getOfflineQueue()
}

export function removeOfflineQueueItem(id: string): void {
  const q = getOfflineQueue().filter(item => item.id !== id)
  saveOfflineQueue(q)
}

export function clearOfflineQueue(): void {
  saveOfflineQueue([])
}

function isPermanentSyncError(err: any): boolean {
  const code = String(err?.code || '')
  const msg = String(err?.message || '').toLowerCase()
  // 22P02: sai định dạng UUID (ví dụ shift_id = local_...), 23503: khóa ngoại không tồn tại (ca đã bị xóa trên Web)
  if (code === '22P02' || code === '23503') return true
  if (msg.includes('invalid input syntax for type uuid')) return true
  if (msg.includes('violates foreign key constraint')) return true
  return false
}

function mergePinnedProducts(serverPinned: any, localPinned: any): any[] | undefined {
  const sArr = Array.isArray(serverPinned) ? serverPinned : []
  const lArr = Array.isArray(localPinned) ? localPinned : []
  if (!Array.isArray(serverPinned) && !Array.isArray(localPinned)) return undefined

  const seen = new Set<string>()
  const merged: any[] = []
  const getKey = (item: any) =>
    item?.id ? `id:${item.id}` : `sku:${item?.sku || ''}::name:${item?.name || ''}`

  for (const item of [...sArr, ...lArr]) {
    if (!item) continue
    const key = getKey(item)
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(item)
  }
  return merged
}

function isReconcileMapObject(val: any): val is Record<string, ReconcileEntry> {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val))
}

function mergeReconcileMaps(serverRecs: any, localRecs: any): Record<string, ReconcileEntry> | undefined {
  const sObj = isReconcileMapObject(serverRecs) ? serverRecs : null
  const lObj = isReconcileMapObject(localRecs) ? localRecs : null
  if (!sObj && !lObj) return undefined
  return { ...(sObj || {}), ...(lObj || {}) }
}

async function fetchAndMergeShiftSummary(
  realShiftId: string,
  localSummary: any,
  recomputeTotals: boolean
): Promise<{ mergedSummary: Record<string, any>; serverStatus?: string }> {
  const { data: serverShift } = await (supabase.from('delivery_shifts') as any)
    .select('id, status, system_code, summary_data')
    .eq('id', realShiftId)
    .maybeSingle()

  const serverSummary = serverShift?.summary_data || {}
  const mergedPinned = mergePinnedProducts(serverSummary.pinned_products, localSummary?.pinned_products)
  const mergedRecs = mergeReconcileMaps(serverSummary.reconciliations, localSummary?.reconciliations)

  const mergedSummary: Record<string, any> = {
    ...serverSummary,
    ...(localSummary || {}),
  }
  if (mergedPinned !== undefined) mergedSummary.pinned_products = mergedPinned
  if (mergedRecs !== undefined) mergedSummary.reconciliations = mergedRecs

  if (recomputeTotals) {
    const shiftSys = serverShift?.system_code
    const baseSys = shiftSys?.endsWith('__solieu') ? shiftSys.slice(0, -8) : shiftSys
    let q = (supabase.from('delivery_journal') as any)
      .select('id, item_name, unit, quantity_sent, to_department')
      .ilike('notes', `%[CV_ID: ${realShiftId}]%`)
    if (shiftSys) {
      q =
        baseSys && baseSys !== shiftSys
          ? q.in('system_code', [shiftSys, baseSys])
          : q.eq('system_code', shiftSys)
    }
    const { data: journalRows, error: jErr } = await q
    if (!jErr && Array.isArray(journalRows)) {
      const mapped = journalRows.map((r: any) => ({
        ...r,
        direction: r.to_department === 'Kho' ? 'in' : 'out',
      })) as JournalRecord[]
      const { productsSummary, unitsSummary } = computeSummariesFromJournals(mapped)
      mergedSummary.products_summary = productsSummary
      mergedSummary.units_summary = unitsSummary
      mergedSummary.total_records = mapped.length
    }
  }

  return { mergedSummary, serverStatus: serverShift?.status }
}

let inFlightWebOpsSyncPromise: Promise<{
  syncedCount: number
  remainingCount: number
  syncedImagesCount?: number
}> | null = null

export async function syncOperationsOfflineQueue(): Promise<{
  syncedCount: number
  remainingCount: number
  syncedImagesCount?: number
}> {
  if (inFlightWebOpsSyncPromise) {
    return inFlightWebOpsSyncPromise
  }

  inFlightWebOpsSyncPromise = _runSyncOperationsOfflineQueue()
  try {
    return await inFlightWebOpsSyncPromise
  } finally {
    inFlightWebOpsSyncPromise = null
  }
}

async function _runSyncOperationsOfflineQueue(): Promise<{
  syncedCount: number
  remainingCount: number
  syncedImagesCount?: number
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { syncedCount: 0, remainingCount: getOfflineQueue().length, syncedImagesCount: 0 }
  }

  const queue = getOfflineQueue()
  if (queue.length === 0) {
    let syncedImgs = 0
    try {
      const { syncOfflineOperationImages } = await import('./operationImagesService')
      syncedImgs = await syncOfflineOperationImages()
    } catch {}
    return { syncedCount: 0, remainingCount: 0, syncedImagesCount: syncedImgs }
  }

  const shiftIdMap: Record<string, string> = {}
  const remaining: OfflineAction[] = []
  let syncedCount = 0
  const touchedShiftIds = new Set<string>()
  const closedInSync = new Set<string>()

  for (const action of queue) {
    try {
      const p = action.payload || {}
      if (p.shiftId && shiftIdMap[p.shiftId]) {
        p.shiftId = shiftIdMap[p.shiftId]
      }

      if (action.type === 'OPEN_SHIFT') {
        const { tempId, insertData } = p
        const { data, error } = await (supabase.from('delivery_shifts') as any)
          .insert([insertData])
          .select('*')
          .single()
        if (error) throw error
        if (tempId && data?.id) {
          shiftIdMap[tempId] = data.id
        }
        syncedCount++
      } else if (action.type === 'CREATE_JOURNAL') {
        const { insertRow, shiftId, localId } = p
        const realShiftId = shiftIdMap[shiftId] || shiftId
        const updatedNotes = String(insertRow.notes || '').replace(
          /\[CV_ID:\s*[^\]]+\]/,
          `[CV_ID: ${realShiftId}]`
        )
        const { data: insertedRows, error } = await (supabase.from('delivery_journal') as any)
          .upsert([{ ...insertRow, notes: updatedNotes }], {
            onConflict: 'id',
            ignoreDuplicates: true,
          })
          .select('*')
        if (error) throw error
        const insertedRow = Array.isArray(insertedRows) ? insertedRows[0] : insertedRows
        // Xóa bản ghi tạm local_j_... khỏi cache của ca để tuyệt đối không bị nhân đôi
        const shiftKeysToClean = Array.from(new Set([shiftId, realShiftId].filter(Boolean)))
        for (const sKey of shiftKeysToClean) {
          const cKey = `${CACHE_KEYS.JOURNALS_PREFIX}${sKey}`
          const cachedList = getStorageJson<JournalRecord[]>(cKey, [])
          if (cachedList.length > 0) {
            const filtered = cachedList.filter(j => {
              if (localId && j.id === localId) return false
              if (
                (j.id.startsWith('local_') || j.is_offline) &&
                j.item_name === insertRow.item_name &&
                Number(j.quantity_sent) === Number(insertRow.quantity_sent) &&
                j.sent_at === insertRow.sent_at
              ) {
                return false
              }
              return true
            })
            if (insertedRow && sKey === realShiftId && !filtered.some(x => x.id === insertedRow.id)) {
              filtered.unshift({ ...insertedRow, direction: parseDirectionFromRow(insertedRow) })
            }
            setStorageJson(cKey, filtered)
          }
        }
        if (realShiftId) touchedShiftIds.add(String(realShiftId))
        syncedCount++
      } else if (action.type === 'UPDATE_JOURNAL') {
        const { journalId, updateFields, shiftId } = p
        if (!String(journalId).startsWith('local_')) {
          const { error } = await (supabase.from('delivery_journal') as any)
            .update(updateFields)
            .eq('id', journalId)
          if (error) throw error
        }
        const realShiftId = shiftId ? shiftIdMap[shiftId] || shiftId : null
        if (realShiftId) touchedShiftIds.add(String(realShiftId))
        syncedCount++
      } else if (action.type === 'DELETE_JOURNAL') {
        const { journalId, shiftId } = p
        if (!String(journalId).startsWith('local_')) {
          const { error } = await (supabase.from('delivery_journal') as any)
            .delete()
            .eq('id', journalId)
          if (error) throw error
        }
        const realShiftId = shiftId ? shiftIdMap[shiftId] || shiftId : null
        if (realShiftId) touchedShiftIds.add(String(realShiftId))
        syncedCount++
      } else if (action.type === 'CREATE_SUB_SHIFT') {
        const { insertData } = p
        const realShiftId = shiftIdMap[insertData.shift_id] || insertData.shift_id
        if (String(realShiftId || '').startsWith('local_')) {
          const hasMatchingOpen = queue.some(
            q => q.type === 'OPEN_SHIFT' && q.payload?.tempId === realShiftId
          )
          if (!hasMatchingOpen) {
            // Ca mở offline gốc không còn tồn tại trong queue -> bỏ qua để tránh kẹt vĩnh viễn
            continue
          }
          throw new Error('Đang chờ đồng bộ công việc mở ngoại tuyến trước')
        }
        let nextSubNum = Number(insertData.sub_shift_number) || 1
        const { data: latestSub } = await (supabase.from('delivery_sub_shifts') as any)
          .select('sub_shift_number')
          .eq('shift_id', realShiftId)
          .order('sub_shift_number', { ascending: false })
          .limit(1)
        const maxExisting = Number(latestSub?.[0]?.sub_shift_number) || 0
        if (maxExisting >= nextSubNum) {
          nextSubNum = maxExisting + 1
        }
        const { error } = await (supabase.from('delivery_sub_shifts') as any).insert([
          { ...insertData, shift_id: realShiftId, sub_shift_number: nextSubNum },
        ])
        if (error) throw error
        syncedCount++
      } else if (action.type === 'CLOSE_SHIFT') {
        const { shiftId, updateData } = p
        const realShiftId = shiftIdMap[shiftId] || shiftId
        if (String(realShiftId || '').startsWith('local_')) {
          const hasMatchingOpen = queue.some(
            q => q.type === 'OPEN_SHIFT' && q.payload?.tempId === realShiftId
          )
          if (!hasMatchingOpen) {
            continue
          }
          throw new Error('Đang chờ đồng bộ công việc mở ngoại tuyến trước')
        }
        const { mergedSummary } = await fetchAndMergeShiftSummary(
          realShiftId,
          updateData?.summary_data,
          true
        )
        const { error } = await (supabase.from('delivery_shifts') as any)
          .update({ ...updateData, summary_data: mergedSummary })
          .eq('id', realShiftId)
        if (error) throw error
        closedInSync.add(String(realShiftId))
        syncedCount++
      } else if (action.type === 'UPDATE_PINNED_PRODUCTS' || action.type === 'SAVE_RECONCILE') {
        const { shiftId, summaryData } = p
        const realShiftId = shiftIdMap[shiftId] || shiftId
        if (!String(realShiftId).startsWith('local_')) {
          const { mergedSummary } = await fetchAndMergeShiftSummary(realShiftId, summaryData, false)
          const { error } = await (supabase.from('delivery_shifts') as any)
            .update({ summary_data: mergedSummary })
            .eq('id', realShiftId)
          if (error) throw error
        }
        syncedCount++
      }
    } catch (e: any) {
      if (isPermanentSyncError(e)) {
        console.warn('Dropping permanent failed offline action:', action.type, e?.code, e?.message)
        continue
      }
      const errText = e?.message || e?.error_description || String(e || 'Lỗi không xác định')
      console.warn('Sync offline action failed, keeping in queue:', action.type, errText)
      remaining.push({ ...action, lastError: errText })
    }
  }

  for (const sId of Array.from(touchedShiftIds)) {
    if (closedInSync.has(sId) || sId.startsWith('local_')) continue
    try {
      const { mergedSummary, serverStatus } = await fetchAndMergeShiftSummary(sId, null, true)
      if (serverStatus === 'closed') {
        await (supabase.from('delivery_shifts') as any)
          .update({ summary_data: mergedSummary })
          .eq('id', sId)
      }
    } catch (e) {
      console.warn('Refresh closed shift summary after offline sync failed:', sId, e)
    }
  }

  saveOfflineQueue(remaining)

  // Đồng bộ ảnh chụp offline kèm bản đồ đổi ID ca tạm -> ID thật
  let syncedImagesCount = 0
  try {
    const { syncOfflineOperationImages } = await import('./operationImagesService')
    syncedImagesCount = await syncOfflineOperationImages(shiftIdMap)
  } catch {}

  return { syncedCount, remainingCount: remaining.length, syncedImagesCount }
}

// ── SHIFTS CRUD ───────────────────────────────────────────────
async function attachSimplePlanNames(shifts: DeliveryShift[]): Promise<DeliveryShift[]> {
  const planIds = Array.from(
    new Set(shifts.map(s => s.simple_plan_id).filter((id): id is string => Boolean(id)))
  )
  if (planIds.length === 0) return shifts
  try {
    const { data, error } = await (supabase.from('simple_production_plans') as any)
      .select('id, code, name, production_lot_code')
      .in('id', planIds)
    if (error || !Array.isArray(data)) return shifts
    const map: Record<string, { code?: string | null; name?: string | null; lotCode?: string | null }> = {}
    for (const p of data) {
      if (p?.id && (p?.code || p?.name || p?.production_lot_code)) {
        map[p.id] = {
          code: p.code || null,
          name: p.name || null,
          lotCode: p.production_lot_code || null,
        }
      }
    }
    return shifts.map(s =>
      s.simple_plan_id && map[s.simple_plan_id]
        ? {
            ...s,
            simple_plan_code: map[s.simple_plan_id].code || null,
            simple_plan_name: map[s.simple_plan_id].name || null,
            simple_plan_lot_code: map[s.simple_plan_id].lotCode || null,
          }
        : s
    )
  } catch {
    return shifts
  }
}

export async function getOpenShifts(systemCode?: string): Promise<DeliveryShift[]> {
  const sys = getShiftSystemCode(systemCode)
  try {
    const { data, error } = await (supabase.from('delivery_shifts') as any)
      .select('*')
      .eq('system_code', sys)
      .eq('status', 'open')
      .order('opened_at', { ascending: false })

    if (error) throw error
    const hidden = await reconcileHiddenIds('shifts', 'delivery_shifts')
    const remoteList = await attachSimplePlanNames(
      ((data || []) as DeliveryShift[]).filter(s => !hidden.has(s.id))
    )

    const cached = getStorageJson<DeliveryShift[]>(CACHE_KEYS.OPEN_SHIFTS, [])
    const localOnly = cached.filter(
      s =>
        !hidden.has(s.id) &&
        (s.id.startsWith('local_') || s.summary_data?.is_offline) &&
        !remoteList.some(r => r.id === s.id)
    )
    const merged = [...localOnly, ...remoteList]
    setStorageJson(CACHE_KEYS.OPEN_SHIFTS, merged)
    return merged
  } catch {
    const hidden = await reconcileHiddenIds('shifts', 'delivery_shifts')
    return getStorageJson<DeliveryShift[]>(CACHE_KEYS.OPEN_SHIFTS, []).filter(s => !hidden.has(s.id))
  }
}

export async function getPastShifts(limit = 50, systemCode?: string): Promise<DeliveryShift[]> {
  const sys = getShiftSystemCode(systemCode)
  try {
    const { data, error } = await (supabase.from('delivery_shifts') as any)
      .select('*')
      .eq('system_code', sys)
      .eq('status', 'closed')
      .order('closed_at', { ascending: false })
      .limit(limit)

    if (error) throw error
    const hidden = await reconcileHiddenIds('shifts', 'delivery_shifts')
    const list = await attachSimplePlanNames(
      ((data || []) as DeliveryShift[]).filter(s => !hidden.has(s.id))
    )
    setStorageJson(CACHE_KEYS.PAST_SHIFTS, list)
    return list
  } catch {
    const hidden = await reconcileHiddenIds('shifts', 'delivery_shifts')
    return getStorageJson<DeliveryShift[]>(CACHE_KEYS.PAST_SHIFTS, []).filter(s => !hidden.has(s.id))
  }
}

export async function getJobTemplates(systemCode?: string): Promise<DeliveryJobTemplate[]> {
  const cleanSys = getActiveSystemCode(systemCode)
  try {
    const { data, error } = await (supabase.from('delivery_job_templates') as any)
      .select('*')
      .eq('system_code', cleanSys)
      .order('name', { ascending: true })

    if (error) throw error
    const list = (data || []) as DeliveryJobTemplate[]
    setStorageJson(CACHE_KEYS.JOB_TEMPLATES, list)
    return list
  } catch {
    return getStorageJson<DeliveryJobTemplate[]>(CACHE_KEYS.JOB_TEMPLATES, [])
  }
}

export async function getOrderTypesForSystem(systemCode?: string): Promise<OrderTypeOption[]> {
  const cleanSys = getActiveSystemCode(systemCode)
  try {
    const { data, error } = await (supabase.from('order_types') as any)
      .select('id, code, name, scope, is_active')
      .eq('system_code', cleanSys)
      .eq('is_active', true)
      .order('name', { ascending: true })

    if (error) throw error
    let list = (data || []) as OrderTypeOption[]
    if (list.length === 0) {
      const { data: fallbackData } = await (supabase.from('order_types') as any)
        .select('id, code, name, scope, is_active')
        .eq('is_active', true)
        .order('name', { ascending: true })
        .limit(50)
      list = (fallbackData || []) as OrderTypeOption[]
    }
    setStorageJson(CACHE_KEYS.ORDER_TYPES, list)
    return list
  } catch {
    return getStorageJson<OrderTypeOption[]>(CACHE_KEYS.ORDER_TYPES, [])
  }
}

export async function getWarehouseProducts(systemCode?: string): Promise<ShiftProductItem[]> {
  const cleanSys = getActiveSystemCode(systemCode)
  try {
    const [prodRes, unitsRes, puRes] = await Promise.all([
      (supabase.from('products') as any)
        .select('id, name, sku, unit, weight_kg, aliases, internal_code, internal_name, system_type, system_code')
        .or(`system_type.eq.${cleanSys},system_code.eq.${cleanSys}`)
        .order('name', { ascending: true }),
      (supabase.from('units') as any).select('id, name').limit(1000),
      (supabase.from('product_units') as any).select('product_id, unit_id, conversion_rate').limit(5000),
    ])

    let rawProducts = prodRes.data || []
    if (rawProducts.length === 0) {
      const fallbackProd = await (supabase.from('products') as any)
        .select('id, name, sku, unit, weight_kg, aliases, internal_code, internal_name')
        .order('name', { ascending: true })
        .limit(800)
      rawProducts = fallbackProd.data || []
    }

    const unitsMap = new Map<string, { name: string }>()
    ;(unitsRes.data || []).forEach((u: any) => {
      unitsMap.set(u.id, { name: u.name })
    })

    const prodUnitsList = puRes.data || []

    const list: ShiftProductItem[] = rawProducts.map((p: any) => {
      const baseUnit = (p.unit || '').trim()
      let baseWeight = Number(p.weight_kg) || 0
      const normBase = baseUnit.toLowerCase()
      if (baseWeight <= 0 && ['kg', 'kilogram'].includes(normBase)) {
        baseWeight = 1
      }

      const availableUnitsSet = new Set<string>()
      const formattedBaseUnit = baseUnit ? formatUnitWeight(baseUnit, baseWeight) : 'Kg'
      if (baseUnit) availableUnitsSet.add(formattedBaseUnit)

      const pUnitsOfProduct = prodUnitsList.filter((pu: any) => pu.product_id === p.id)
      pUnitsOfProduct.forEach((pu: any) => {
        const uInfo = unitsMap.get(pu.unit_id)
        if (!uInfo) return
        const normU = uInfo.name.trim().toLowerCase()
        if (normU === normBase) return
        const weight = (Number(pu.conversion_rate) || 1) * (baseWeight || 1)
        availableUnitsSet.add(formatUnitWeight(uInfo.name, weight))
      })

      const rawList = Array.from(availableUnitsSet)
      const sortedUnits = rawList.sort((a, b) => {
        const aIs = a.toLowerCase().includes('thùng') || a.toLowerCase().startsWith('thung')
        const bIs = b.toLowerCase().includes('thùng') || b.toLowerCase().startsWith('thung')
        if (aIs && !bIs) return -1
        if (!aIs && bIs) return 1
        return 0
      })

      const defUnit = sortedUnits.length > 0 ? pickDefaultProductUnit(sortedUnits, formattedBaseUnit) : formattedBaseUnit
      const finalUnits = sortedUnits.length > 0 ? [defUnit, ...sortedUnits.filter(u => u !== defUnit)] : [defUnit]

      return {
        id: p.id,
        name: p.name || 'Sản phẩm',
        sku: p.sku || '',
        unit: defUnit,
        units: finalUnits,
        defaultUnit: defUnit,
        aliases: p.aliases || null,
        internal_code: p.internal_code || null,
        internal_name: p.internal_name || null,
      }
    })

    if (list.length > 0) {
      setStorageJson(CACHE_KEYS.PRODUCTS, list)
    }
    return list
  } catch {
    return getStorageJson<ShiftProductItem[]>(CACHE_KEYS.PRODUCTS, [])
  }
}

export async function openDeliveryShift(params: {
  user: any
  jobName: string
  notes?: string
  templateId?: string | null
  initialProducts?: ShiftProductItem[]
  orderTypeId?: string | null
  orderTypeName?: string | null
  orderTypeCode?: string | null
  systemCode?: string
}): Promise<DeliveryShift> {
  const sys = getShiftSystemCode(params.systemCode)
  const now = new Date().toISOString()
  const summaryData = {
    job_name: params.jobName.trim(),
    job_notes: params.notes?.trim() || '',
    template_id: params.templateId || null,
    pinned_products: params.initialProducts || [],
    order_type_id: params.orderTypeId || null,
    order_type_name: params.orderTypeName || null,
    order_type_code: params.orderTypeCode || null,
  }

  const insertData = {
    system_code: sys,
    company_id: params.user?.company_id || null,
    status: 'open' as const,
    opened_by: params.user?.id || null,
    opened_by_name: params.user?.full_name || params.user?.email || 'Nhân viên',
    opened_at: now,
    notes: params.jobName.trim(),
    summary_data: summaryData,
  }

  try {
    const { data, error } = await (supabase.from('delivery_shifts') as any)
      .insert([insertData])
      .select('*')
      .single()

    if (error) throw error
    const created = data as DeliveryShift
    const cached = getStorageJson<DeliveryShift[]>(CACHE_KEYS.OPEN_SHIFTS, [])
    setStorageJson(CACHE_KEYS.OPEN_SHIFTS, [created, ...cached.filter(s => s.id !== created.id)])
    return created
  } catch {
    const tempId = `local_shift_${Date.now()}`
    const offlineShift: DeliveryShift = {
      id: tempId,
      ...insertData,
      summary_data: { ...summaryData, is_offline: true },
    }
    enqueueOfflineAction('OPEN_SHIFT', { tempId, insertData })
    const cached = getStorageJson<DeliveryShift[]>(CACHE_KEYS.OPEN_SHIFTS, [])
    setStorageJson(CACHE_KEYS.OPEN_SHIFTS, [offlineShift, ...cached])
    return offlineShift
  }
}

export async function updateShiftPinnedProducts(
  shiftId: string,
  pinnedProducts: ShiftProductItem[],
  currentSummaryData?: any
): Promise<void> {
  const localSummary = {
    ...(currentSummaryData || {}),
    pinned_products: pinnedProducts,
  }

  const cached = getStorageJson<DeliveryShift[]>(CACHE_KEYS.OPEN_SHIFTS, [])
  const updatedCache = cached.map(s => (s.id === shiftId ? { ...s, summary_data: localSummary } : s))
  setStorageJson(CACHE_KEYS.OPEN_SHIFTS, updatedCache)

  if (shiftId.startsWith('local_')) {
    enqueueOfflineAction('UPDATE_PINNED_PRODUCTS', { shiftId, summaryData: localSummary })
    return
  }

  try {
    // Lấy summary_data mới nhất từ server để gộp, tránh ghi đè thao tác song song của đồng nghiệp
    const { data: serverShift } = await (supabase.from('delivery_shifts') as any)
      .select('summary_data')
      .eq('id', shiftId)
      .maybeSingle()
    const mergedSummary = {
      ...(currentSummaryData || {}),
      ...(serverShift?.summary_data || {}),
      pinned_products: pinnedProducts,
    }
    const { error } = await (supabase.from('delivery_shifts') as any)
      .update({ summary_data: mergedSummary })
      .eq('id', shiftId)
    if (error) throw error
    setStorageJson(
      CACHE_KEYS.OPEN_SHIFTS,
      getStorageJson<DeliveryShift[]>(CACHE_KEYS.OPEN_SHIFTS, []).map(s =>
        s.id === shiftId ? { ...s, summary_data: mergedSummary } : s
      )
    )
  } catch {
    enqueueOfflineAction('UPDATE_PINNED_PRODUCTS', { shiftId, summaryData: localSummary })
  }
}

function computeSummariesFromJournals(journals: JournalRecord[]) {
  const productsSummary: Record<
    string,
    { product_name: string; unit: string; lot_code?: string; in_qty: number; out_qty: number; count: number }
  > = {}
  const unitsSummary: Record<string, { in_qty: number; out_qty: number; count: number }> = {}

  for (const j of journals) {
    const pName = (j.item_name || 'Sản phẩm').trim()
    const uName = (j.unit || 'Thùng').trim()
    const lotCode = extractLotCodeFromNotes(j.notes)
    const key = lotCode ? `${pName}___${uName}___LOT_${lotCode}` : `${pName}___${uName}`
    const qty = Number(j.quantity_sent) || 0

    if (!productsSummary[key]) {
      productsSummary[key] = { product_name: pName, unit: uName, lot_code: lotCode || undefined, in_qty: 0, out_qty: 0, count: 0 }
    }
    if (j.direction === 'in') {
      productsSummary[key].in_qty = Number((productsSummary[key].in_qty + qty).toFixed(2))
    } else {
      productsSummary[key].out_qty = Number((productsSummary[key].out_qty + qty).toFixed(2))
    }
    productsSummary[key].count += 1

    if (!unitsSummary[uName]) {
      unitsSummary[uName] = { in_qty: 0, out_qty: 0, count: 0 }
    }
    if (j.direction === 'in') {
      unitsSummary[uName].in_qty = Number((unitsSummary[uName].in_qty + qty).toFixed(2))
    } else {
      unitsSummary[uName].out_qty = Number((unitsSummary[uName].out_qty + qty).toFixed(2))
    }
    unitsSummary[uName].count += 1
  }

  return { productsSummary, unitsSummary }
}

export async function closeDeliveryShift(params: {
  shift: DeliveryShift
  user: any
  notes?: string
  journals: JournalRecord[]
  orderTypeId?: string | null
  orderTypeName?: string | null
  orderTypeCode?: string | null
}): Promise<void> {
  const { shift, user, notes, journals } = params
  const { productsSummary, unitsSummary } = computeSummariesFromJournals(journals)
  const reconciliations = await getShiftReconciliations(shift.id, shift)
  const now = new Date().toISOString()

  const nextSummary = {
    ...(shift.summary_data || {}),
    close_notes: notes?.trim() || '',
    order_type_id: params.orderTypeId ?? shift.summary_data?.order_type_id ?? null,
    order_type_name: params.orderTypeName ?? shift.summary_data?.order_type_name ?? null,
    order_type_code: params.orderTypeCode ?? shift.summary_data?.order_type_code ?? null,
    products_summary: productsSummary,
    units_summary: unitsSummary,
    total_records: journals.length,
    reconciliations,
  }

  const updateData = {
    status: 'closed' as const,
    closed_by: user?.id || null,
    closed_by_name: user?.full_name || user?.email || 'Nhân viên',
    closed_at: now,
    summary_data: nextSummary,
  }

  // Update caches
  const openCached = getStorageJson<DeliveryShift[]>(CACHE_KEYS.OPEN_SHIFTS, [])
  setStorageJson(
    CACHE_KEYS.OPEN_SHIFTS,
    openCached.filter(s => s.id !== shift.id)
  )
  const pastCached = getStorageJson<DeliveryShift[]>(CACHE_KEYS.PAST_SHIFTS, [])
  const closedShift: DeliveryShift = { ...shift, ...updateData }
  setStorageJson(CACHE_KEYS.PAST_SHIFTS, [closedShift, ...pastCached.filter(s => s.id !== shift.id)])

  if (shift.id.startsWith('local_')) {
    enqueueOfflineAction('CLOSE_SHIFT', { shiftId: shift.id, updateData })
    return
  }

  try {
    const { error } = await (supabase.from('delivery_shifts') as any)
      .update(updateData)
      .eq('id', shift.id)
    if (error) throw error
  } catch {
    enqueueOfflineAction('CLOSE_SHIFT', { shiftId: shift.id, updateData })
  }
}

export async function reopenDeliveryShift(
  shift: DeliveryShift,
  meta?: { reason?: string | null; user?: any }
): Promise<void> {
  // Chống gửi trùng nếu công việc này đang có yêu cầu mở lại chờ duyệt
  const { data: existingPending } = await (supabase.from('operation_approval_requests') as any)
    .select('id')
    .eq('target_table', 'delivery_shifts')
    .eq('target_id', shift.id)
    .eq('action_type', 'reopen_shift')
    .eq('status', 'pending')
    .limit(1)
  if (Array.isArray(existingPending) && existingPending.length > 0) {
    throw new Error('Công việc này đã có yêu cầu Mở lại đang chờ quản lý duyệt.')
  }

  let uid = meta?.user?.id || null
  let reqName = meta?.user?.full_name || meta?.user?.email || 'Nhân viên Scanner'
  if (!uid) {
    const { data: authData } = await supabase.auth.getUser()
    uid = authData?.user?.id || null
    if (uid) {
      const { data: prof } = await (supabase.from('user_profiles') as any)
        .select('full_name')
        .eq('id', uid)
        .maybeSingle()
      if (prof?.full_name) reqName = prof.full_name
    }
  }

  const shiftName = shift.summary_data?.job_name || shift.notes || 'Công việc'
  await submitScannerApprovalRequest({
    systemCode: shift.system_code || getShiftSystemCode(),
    companyId: shift.company_id || null,
    actionType: 'reopen_shift',
    targetTable: 'delivery_shifts',
    targetId: shift.id,
    shiftId: shift.id,
    shiftName,
    targetLabel: shiftName,
    beforeData: shift,
    afterData: { status: 'open' },
    reason: meta?.reason || 'Yêu cầu mở lại công việc đã hoàn thành để chỉnh sửa / bổ sung',
    requestedBy: uid,
    requestedByName: reqName,
    sourceDevice: 'scanner',
  })
}

export async function deleteDeliveryShift(
  shiftId: string,
  meta?: {
    shiftName?: string
    systemCode?: string
    companyId?: string | null
    user?: any
  }
): Promise<void> {
  if (!String(shiftId).startsWith('local_')) {
    const { data: serverShift } = await (supabase.from('delivery_shifts') as any)
      .select('id, system_code, company_id, notes, summary_data, status, opened_at')
      .eq('id', shiftId)
      .maybeSingle()

    const sysCode = meta?.systemCode || serverShift?.system_code || getShiftSystemCode()
    const shiftName =
      meta?.shiftName || serverShift?.summary_data?.job_name || serverShift?.notes || 'Công việc'

    const bypass = await canBypassOperationApproval('delete_shift', sysCode, meta?.user?.id)
    if (bypass) {
      await (supabase.from('delivery_journal') as any).delete().ilike('notes', `%[CV_ID: ${shiftId}]%`)
      await (supabase.from('delivery_sub_shifts') as any).delete().eq('shift_id', shiftId)
      await (supabase.from('operation_images') as any).delete().eq('shift_id', shiftId)
      const { error } = await (supabase.from('delivery_shifts') as any).delete().eq('id', shiftId)
      if (error) throw error
    } else {
      await submitScannerApprovalRequest({
        systemCode: sysCode,
        companyId: meta?.companyId ?? serverShift?.company_id ?? null,
        actionType: 'delete_shift',
        targetTable: 'delivery_shifts',
        targetId: shiftId,
        shiftId,
        shiftName,
        targetLabel: shiftName,
        beforeData: serverShift || { id: shiftId, job_name: shiftName },
        requestedBy: meta?.user?.id || null,
        requestedByName: meta?.user?.full_name || meta?.user?.email || 'Nhân viên Scanner',
        sourceDevice: 'scanner',
      })
      addHiddenId('shifts', shiftId)
    }
  } else {
    const queue = getOfflineQueue()
    const cleaned = queue.filter(q => {
      const p = q.payload || {}
      return (
        p.tempId !== shiftId &&
        p.shiftId !== shiftId &&
        p.insertData?.shift_id !== shiftId
      )
    })
    saveOfflineQueue(cleaned)
  }

  const openCached = getStorageJson<DeliveryShift[]>(CACHE_KEYS.OPEN_SHIFTS, [])
  setStorageJson(
    CACHE_KEYS.OPEN_SHIFTS,
    openCached.filter(s => s.id !== shiftId)
  )
  const pastCached = getStorageJson<DeliveryShift[]>(CACHE_KEYS.PAST_SHIFTS, [])
  setStorageJson(
    CACHE_KEYS.PAST_SHIFTS,
    pastCached.filter(s => s.id !== shiftId)
  )
}

// ── SUB-SHIFTS (CHỐT CA TẠM) ──────────────────────────────────
export async function getSubShifts(shiftId: string): Promise<SubShiftRecord[]> {
  const cacheKey = `${CACHE_KEYS.SUB_SHIFTS_PREFIX}${shiftId}`
  if (shiftId.startsWith('local_')) {
    return getStorageJson<SubShiftRecord[]>(cacheKey, [])
  }
  try {
    const { data, error } = await (supabase.from('delivery_sub_shifts') as any)
      .select('*')
      .eq('shift_id', shiftId)
      .order('sub_shift_number', { ascending: true })
    if (error) throw error
    const list = (data || []) as SubShiftRecord[]
    setStorageJson(cacheKey, list)
    return list
  } catch {
    return getStorageJson<SubShiftRecord[]>(cacheKey, [])
  }
}

export async function registerShiftParticipant(shiftId: string, user: any): Promise<void> {
  if (!shiftId || shiftId.startsWith('local_')) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  try {
    await (supabase as any).rpc('register_shift_participant', {
      p_shift_id: shiftId,
      p_user_id: user?.id || null,
      p_user_name: user?.full_name || user?.email || 'Nhân viên',
    })
  } catch {
    // Bỏ qua im lặng nếu đang mất mạng trong kho
  }
}

export async function getInterimCloseStatus(shiftId: string): Promise<InterimCloseStatus> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('OFFLINE_REQUIRED')
  }
  if (!shiftId || shiftId.startsWith('local_')) {
    throw new Error('OFFLINE_SHIFT_UNSYNCED')
  }
  const { data, error } = await (supabase as any).rpc('get_interim_close_status', {
    p_shift_id: shiftId,
  })
  if (error) {
    const msg = String(error?.message || '')
    if (msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('fetch')) {
      throw new Error('OFFLINE_REQUIRED')
    }
    throw error
  }
  return data as InterimCloseStatus
}

export async function confirmInterimClose(params: {
  shift: DeliveryShift
  user: any
  notes?: string
  forceFinalize?: boolean
  keepWaiting?: boolean
}): Promise<ConfirmInterimCloseResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('OFFLINE_REQUIRED')
  }

  // 1. Bắt buộc đồng bộ toàn bộ hàng đợi offline của máy này lên server trước khi chốt tạm
  const syncRes = await syncOperationsOfflineQueue()
  if (syncRes.remainingCount > 0) {
    throw new Error('OFFLINE_SYNC_INCOMPLETE')
  }

  if (params.shift.id.startsWith('local_')) {
    throw new Error('OFFLINE_SHIFT_UNSYNCED')
  }

  // 2. Gọi RPC chốt ca tạm đa người dùng (atomic trên PostgreSQL)
  const { data, error } = await (supabase as any).rpc('confirm_interim_close', {
    p_shift_id: params.shift.id,
    p_user_id: params.user?.id || null,
    p_user_name: params.user?.full_name || params.user?.email || 'Nhân viên',
    p_notes: params.notes?.trim() || null,
    p_force_finalize: Boolean(params.forceFinalize),
    p_keep_waiting: Boolean(params.keepWaiting),
  })

  if (error) {
    const msg = String(error?.message || '')
    if (msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('fetch')) {
      throw new Error('OFFLINE_REQUIRED')
    }
    throw error
  }

  const res = data as ConfirmInterimCloseResult
  if (res.status === 'finalized' && res.sub_shift) {
    const cacheKey = `${CACHE_KEYS.SUB_SHIFTS_PREFIX}${params.shift.id}`
    const existing = getStorageJson<SubShiftRecord[]>(cacheKey, [])
    setStorageJson(cacheKey, [...existing.filter(s => s.id !== res.sub_shift!.id), res.sub_shift])
  }
  return res
}

export async function cancelMyInterimClose(shiftId: string, user: any): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('OFFLINE_REQUIRED')
  }
  const { error } = await (supabase as any).rpc('cancel_my_interim_close', {
    p_shift_id: shiftId,
    p_user_id: user?.id || null,
  })
  if (error) throw error
}

export async function createSubShift(params: {
  shift: DeliveryShift
  user: any
  notes?: string
  currentJournals: JournalRecord[]
  existingSubShiftsCount: number
  fromTime: string
}): Promise<SubShiftRecord> {
  const { shift, user, notes, currentJournals, existingSubShiftsCount, fromTime } = params
  const now = new Date().toISOString()
  const { productsSummary, unitsSummary } = computeSummariesFromJournals(currentJournals)
  const reconciliations = await getShiftReconciliations(shift.id, shift)

  const insertData = {
    shift_id: shift.id,
    system_code: shift.system_code,
    company_id: shift.company_id || user?.company_id || null,
    sub_shift_number: existingSubShiftsCount + 1,
    from_time: fromTime,
    to_time: now,
    closed_by: user?.id || null,
    closed_by_name: user?.full_name || user?.email || 'Nhân viên',
    notes: notes?.trim() || null,
    summary_data: {
      total_records: currentJournals.length,
      products_summary: productsSummary,
      units_summary: unitsSummary,
      journal_ids: currentJournals.map(j => j.id),
      reconciliations,
    },
  }

  const cacheKey = `${CACHE_KEYS.SUB_SHIFTS_PREFIX}${shift.id}`
  const existing = getStorageJson<SubShiftRecord[]>(cacheKey, [])

  if (shift.id.startsWith('local_')) {
    const localRec: SubShiftRecord = {
      id: `local_sub_${Date.now()}`,
      ...insertData,
      created_at: now,
      is_offline: true,
    }
    setStorageJson(cacheKey, [...existing, localRec])
    enqueueOfflineAction('CREATE_SUB_SHIFT', { insertData })
    return localRec
  }

  try {
    const { data, error } = await (supabase.from('delivery_sub_shifts') as any)
      .insert([insertData])
      .select('*')
      .single()
    if (error) throw error
    const rec = data as SubShiftRecord
    setStorageJson(cacheKey, [...existing, rec])
    return rec
  } catch {
    const localRec: SubShiftRecord = {
      id: `local_sub_${Date.now()}`,
      ...insertData,
      created_at: now,
      is_offline: true,
    }
    setStorageJson(cacheKey, [...existing, localRec])
    enqueueOfflineAction('CREATE_SUB_SHIFT', { insertData })
    return localRec
  }
}

// ── JOURNALS CRUD ─────────────────────────────────────────────
export async function getShiftJournals(
  shift: DeliveryShift,
  systemCode?: string
): Promise<JournalRecord[]> {
  const cacheKey = `${CACHE_KEYS.JOURNALS_PREFIX}${shift.id}`
  const baseSys = getActiveSystemCode(systemCode || shift.system_code)
  const shiftSys = getShiftSystemCode(baseSys)

  if (shift.id.startsWith('local_')) {
    return getStorageJson<JournalRecord[]>(cacheKey, [])
  }

  try {
    let { data, error } = await (supabase.from('delivery_journal') as any)
      .select('*')
      .or(`system_code.eq.${shiftSys},system_code.eq.${baseSys}`)
      .ilike('notes', `%[CV_ID: ${shift.id}]%`)
      .order('sent_at', { ascending: false })

    if (error) throw error

    // Fallback cho ca tạo từ Web /so-lieu cũ chưa gắn tag [CV_ID: ...]
    if ((!data || data.length === 0) && shift.opened_at) {
      let fbQuery = (supabase.from('delivery_journal') as any)
        .select('*')
        .or(`system_code.eq.${shiftSys},system_code.eq.${baseSys}`)
        .gte('sent_at', shift.opened_at)
        .order('sent_at', { ascending: false })
      if (shift.closed_at) {
        fbQuery = fbQuery.lte('sent_at', shift.closed_at)
      }
      const fbRes = await fbQuery
      if (!fbRes.error && Array.isArray(fbRes.data)) {
        data = fbRes.data.filter((r: any) => {
          const m = String(r.notes || '').match(/\[CV_ID:\s*([^\]]+)\]/)
          return !m || m[1].trim() === shift.id
        })
      }
    }
    const hidden = await reconcileHiddenIds('journals', 'delivery_journal')
    const remoteRows: JournalRecord[] = (data || [])
      .filter((r: any) => !hidden.has(r.id))
      .map((r: any) => ({
        ...r,
        direction: parseDirectionFromRow(r),
      }))

    // Chỉ giữ lại các bản ghi local thực sự CÒN đang nằm trong offlineQueue (tránh nhân đôi sau khi đã sync lên server)
    const pendingQueue = getOfflineQueue()
    const pendingJournalActions = pendingQueue.filter(
      a => a.type === 'CREATE_JOURNAL' && a.payload?.shiftId === shift.id
    )
    const pendingLocalIds = new Set(
      pendingJournalActions.map(a => a.payload?.localId).filter(Boolean)
    )
    const pendingSignatures = new Set(
      pendingJournalActions
        .map(a => a.payload?.insertRow)
        .filter(Boolean)
        .map((r: any) => `${r.item_name}__${Number(r.quantity_sent)}__${r.sent_at}`)
    )

    const cached = getStorageJson<JournalRecord[]>(cacheKey, [])
    const localOnly = cached.filter(j => {
      if (hidden.has(j.id)) return false
      if (!(j.id.startsWith('local_') || j.is_offline)) return false
      if (remoteRows.some(r => r.id === j.id)) return false
      // Nếu bản ghi đã đồng bộ lên server rồi (khớp item + qty + sent_at) -> loại bỏ bản tạm
      const alreadyOnServer = remoteRows.some(
        r =>
          r.item_name === j.item_name &&
          Number(r.quantity_sent) === Number(j.quantity_sent) &&
          r.sent_at &&
          j.sent_at &&
          Math.abs(new Date(r.sent_at).getTime() - new Date(j.sent_at).getTime()) < 5000
      )
      if (alreadyOnServer) return false
      // Chỉ giữ nếu thực sự vẫn đang chờ trong offlineQueue
      const sig = `${j.item_name}__${Number(j.quantity_sent)}__${j.sent_at}`
      return pendingLocalIds.has(j.id) || pendingSignatures.has(sig)
    })
    const merged = [...localOnly, ...remoteRows]
    setStorageJson(cacheKey, merged)
    return merged
  } catch {
    const hidden = await reconcileHiddenIds('journals', 'delivery_journal')
    return getStorageJson<JournalRecord[]>(cacheKey, []).filter(j => !hidden.has(j.id))
  }
}

export async function getMultiShiftsJournals(
  shifts: DeliveryShift[],
  systemCode?: string
): Promise<JournalRecord[]> {
  if (!shifts || shifts.length === 0) return []
  const cleanSys = getActiveSystemCode(systemCode || shifts[0]?.system_code)

  // Tìm khoảng thời gian min opened_at -> max closed_at để truy vấn nhanh
  const shiftIds = new Set(shifts.map(s => s.id))
  try {
    const openedTimes = shifts
      .map(s => (s.opened_at ? new Date(s.opened_at).getTime() : 0))
      .filter(Boolean)
    const minOpened =
      openedTimes.length > 0
        ? new Date(Math.min(...openedTimes) - 3600 * 1000).toISOString()
        : undefined

    let query = (supabase.from('delivery_journal') as any)
      .select('*')
      .eq('system_code', cleanSys)
      .order('sent_at', { ascending: false })
      .limit(2000)

    if (minOpened) {
      query = query.gte('sent_at', minOpened)
    }

    const { data, error } = await query
    if (error) throw error

    const hidden = await reconcileHiddenIds('journals', 'delivery_journal')
    const matched: JournalRecord[] = []
    for (const r of data || []) {
      if (hidden.has(r.id)) continue
      const m = String(r.notes || '').match(/\[CV_ID:\s*([^\]]+)\]/i)
      const cvId = m ? m[1].trim() : null
      if (cvId && shiftIds.has(cvId)) {
        matched.push({
          ...r,
          direction: parseDirectionFromRow(r),
        })
      }
    }
    return matched
  } catch {
    const fallback: JournalRecord[] = []
    for (const s of shifts) {
      const list = getStorageJson<JournalRecord[]>(`${CACHE_KEYS.JOURNALS_PREFIX}${s.id}`, [])
      fallback.push(...list)
    }
    return fallback
  }
}

export async function createShiftJournalEntry(params: {
  shift: DeliveryShift
  user: any
  productId?: string
  productSku?: string
  itemName: string
  quantity: number
  unit: string
  direction: 'in' | 'out'
  notes?: string
  lotCode?: string
  sentAt?: string
  systemCode?: string
}): Promise<JournalRecord> {
  const { shift, user, productId, productSku, itemName, quantity, unit, direction, notes, lotCode } = params
  const cleanSys = getActiveSystemCode(params.systemCode || shift.system_code)
  const shiftSys = getShiftSystemCode(cleanSys)
  const now = params.sentAt || new Date().toISOString()
  const jobName = shift.summary_data?.job_name || shift.notes || 'Công việc'
  const dirLabel = direction === 'in' ? 'Nhập kho' : 'Xuất kho'
  const userNotePart = notes?.trim() ? ` - ${notes.trim()}` : ''
  const cleanLot = lotCode?.trim() || ''
  const fullNotes = `[CV_ID: ${shift.id}]${productId ? ` [PID: ${productId}]` : ''}${productSku ? ` [SKU: ${productSku}]` : ''}${cleanLot ? ` [LOT: ${cleanLot}]` : ''} [CV: ${jobName}] ${dirLabel}${userNotePart}`

  const clientJournalId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
          const r = (Math.random() * 16) | 0
          return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
        })

  const deliveryCode = `GN-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`
  const insertRow = {
    id: clientJournalId,
    delivery_code: deliveryCode,
    company_id: shift.company_id || user?.company_id || null,
    system_code: shiftSys,
    item_name: itemName.trim(),
    quantity_sent: Number(quantity),
    unit: unit.trim(),
    from_department: direction === 'in' ? 'Sản xuất' : 'Kho',
    to_department: direction === 'in' ? 'Kho' : 'Sản xuất',
    status: direction === 'in' ? 'received_by_warehouse' : 'received_by_production',
    notes: fullNotes,
    sent_by: user?.id || null,
    sent_by_name: user?.full_name || user?.email || 'Nhân viên',
    sent_at: now,
    received_by_warehouse: direction === 'in' ? (user?.id || null) : null,
    received_by_warehouse_name: direction === 'in' ? (user?.full_name || user?.email || 'Nhân viên') : null,
    received_by_warehouse_at: direction === 'in' ? now : null,
    received_by_production: direction !== 'in' ? (user?.id || null) : null,
    received_by_production_name: direction !== 'in' ? (user?.full_name || user?.email || 'Nhân viên') : null,
    received_by_production_at: direction !== 'in' ? now : null,
    result_item_name: itemName.trim(),
    result_quantity: Number(quantity),
    result_unit: unit.trim(),
  }

  const cacheKey = `${CACHE_KEYS.JOURNALS_PREFIX}${shift.id}`
  const existing = getStorageJson<JournalRecord[]>(cacheKey, [])

  if (shift.id.startsWith('local_')) {
    const localRec: JournalRecord = {
      ...insertRow,
      id: `local_j_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      direction,
      is_offline: true,
    }
    setStorageJson(cacheKey, [localRec, ...existing])
    enqueueOfflineAction('CREATE_JOURNAL', { shiftId: shift.id, localId: localRec.id, insertRow })
    return localRec
  }

  try {
    const { data, error } = await (supabase.from('delivery_journal') as any)
      .insert([insertRow])
      .select('*')
      .single()
    if (error) throw error
    const created: JournalRecord = { ...data, direction }
    setStorageJson(cacheKey, [created, ...existing.filter(x => x.id !== created.id)])
    return created
  } catch {
    const localRec: JournalRecord = {
      ...insertRow,
      id: `local_j_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      direction,
      is_offline: true,
    }
    setStorageJson(cacheKey, [localRec, ...existing])
    enqueueOfflineAction('CREATE_JOURNAL', { shiftId: shift.id, localId: localRec.id, insertRow })
    return localRec
  }
}

export async function updateShiftJournalEntry(params: {
  journalId: string
  itemName?: string
  productId?: string
  productSku?: string
  lotCode?: string
  sentAt?: string
  quantity: number
  unit: string
  direction: 'in' | 'out'
  userNote?: string
  existingNotes?: string | null
  shiftId?: string | null
  shiftName?: string | null
  systemCode?: string
  companyId?: string | null
  beforeData?: any
  user?: any
}): Promise<{ bypassed: boolean }> {
  const { journalId, itemName, productId, productSku, lotCode, sentAt, quantity, unit, direction, userNote, existingNotes } = params
  // Preserve [CV_ID:...] [CV:...], cập nhật [PID:...] [SKU:...] [LOT:...] nếu đổi
  const raw = existingNotes || ''
  const cvIdMatch = raw.match(/\[CV_ID:[^\]]+\]/i)
  const cvMatch = raw.match(/\[CV:[^\]]+\]/i)
  const oldPidMatch = raw.match(/\[PID:[^\]]+\]/i)
  const oldSkuMatch = raw.match(/\[SKU:[^\]]*\]/i)
  const oldLotMatch = raw.match(/\[LOT:[^\]]*\]/i)

  const tags: string[] = []
  if (cvIdMatch) tags.push(cvIdMatch[0])
  else if (params.shiftId) tags.push(`[CV_ID: ${params.shiftId}]`)
  if (productId) tags.push(`[PID: ${productId}]`)
  else if (oldPidMatch) tags.push(oldPidMatch[0])
  if (productSku !== undefined) {
    if (productSku) tags.push(`[SKU: ${productSku}]`)
  } else if (oldSkuMatch) {
    tags.push(oldSkuMatch[0])
  }
  if (lotCode !== undefined) {
    if (lotCode.trim()) tags.push(`[LOT: ${lotCode.trim()}]`)
  } else if (oldLotMatch) {
    tags.push(oldLotMatch[0])
  }
  if (cvMatch) tags.push(cvMatch[0])

  const dirLabel = direction === 'in' ? 'Nhập kho' : 'Xuất kho'
  const cleanNote = userNote?.trim() ? ` - ${userNote.trim()}` : ''
  const updatedNotes = `${tags.join(' ')} ${dirLabel}${cleanNote}`.trim()

  const updateFields: Record<string, any> = {
    quantity_sent: Number(quantity),
    result_quantity: Number(quantity),
    unit: unit.trim(),
    result_unit: unit.trim(),
    from_department: direction === 'in' ? 'Sản xuất' : 'Kho',
    to_department: direction === 'in' ? 'Kho' : 'Sản xuất',
    status: direction === 'in' ? 'received_by_warehouse' : 'received_by_production',
    notes: updatedNotes,
  }
  if (itemName && itemName.trim()) {
    updateFields.item_name = itemName.trim()
    updateFields.result_item_name = itemName.trim()
  }
  if (sentAt) {
    updateFields.sent_at = sentAt
    updateFields.received_by_warehouse_at = direction === 'in' ? sentAt : null
    updateFields.received_by_production_at = direction !== 'in' ? sentAt : null
  }

  if (journalId.startsWith('local_')) {
    enqueueOfflineAction('UPDATE_JOURNAL', { journalId, updateFields })
    return { bypassed: true }
  }

  const sysCode = params.systemCode || getActiveSystemCode()
  const bypass = await canBypassOperationApproval('update_journal', sysCode, params.user?.id)
  if (bypass) {
    const { error } = await (supabase.from('delivery_journal') as any)
      .update(updateFields)
      .eq('id', journalId)
    if (error) throw error
    return { bypassed: true }
  }

  await submitScannerApprovalRequest({
    systemCode: sysCode,
    companyId: params.companyId ?? null,
    actionType: 'update_journal',
    targetTable: 'delivery_journal',
    targetId: journalId,
    shiftId: params.shiftId || null,
    shiftName: params.shiftName || null,
    targetLabel: updateFields.item_name || params.beforeData?.item_name || 'Dòng số liệu',
    beforeData: params.beforeData || null,
    afterData: updateFields,
    requestedBy: params.user?.id || null,
    requestedByName: params.user?.full_name || params.user?.email || 'Nhân viên Scanner',
    sourceDevice: 'scanner',
  })
  return { bypassed: false }
}

/** Đồng bộ lại summary_data (products_summary, total_records, journal_ids) cho danh sách lần chốt tạm. */
export async function syncScannerSubShiftsSummaries(params: {
  subShifts: SubShiftRecord[]
  journals: JournalRecord[]
  systemCode?: string
  jobName?: string
}): Promise<void> {
  const { subShifts, journals, jobName } = params
  if (!subShifts || subShifts.length === 0) return
  const cleanSys = getActiveSystemCode(params.systemCode)
  const shiftSys = getShiftSystemCode(cleanSys)
  const sysCodes = Array.from(new Set([shiftSys, cleanSys]))
  const toMs = (s?: string | null) => {
    if (!s) return 0
    const t = new Date(s).getTime()
    return isNaN(t) ? 0 : t
  }

  try {
    await Promise.all(
      subShifts.map(async (ss, idx) => {
        const ssFrom = toMs(ss.from_time)
        const ssTo = toMs(ss.to_time)
        const prevTo = idx > 0 ? toMs(subShifts[idx - 1]?.to_time) : ssFrom
        const lines = journals.filter(j => {
          const jTime = toMs(j.sent_at)
          return idx === 0 ? jTime >= ssFrom && jTime <= ssTo : jTime > prevTo && jTime <= ssTo
        })
        const products_summary: Record<
          string,
          { product_name: string; unit: string; lot_code?: string; in_qty: number; out_qty: number; in_count: number; out_count: number }
        > = {}
        lines.forEach(l => {
          const pName = l.item_name || 'Hàng hóa'
          const u = l.unit || 'Thùng'
          const lotCode = extractLotCodeFromNotes(l.notes)
          const key = lotCode ? `${pName}_${u}_LOT_${lotCode}` : `${pName}_${u}`
          if (!products_summary[key]) {
            products_summary[key] = { product_name: pName, unit: u, lot_code: lotCode || undefined, in_qty: 0, out_qty: 0, in_count: 0, out_count: 0 }
          }
          const q = Number(l.quantity_sent) || 0
          if (l.direction === 'in' || l.to_department === 'Kho') {
            products_summary[key].in_qty += q
            products_summary[key].in_count += 1
          } else {
            products_summary[key].out_qty += q
            products_summary[key].out_count += 1
          }
        })
        const nextSummary = {
          ...(ss.summary_data || {}),
          job_name: ss.summary_data?.job_name || jobName || '',
          total_records: lines.length,
          products_summary,
          journal_ids: lines.map(l => l.id),
        }
        await (supabase.from('delivery_sub_shifts') as any)
          .update({ summary_data: nextSummary })
          .eq('id', ss.id)
          .in('system_code', sysCodes)
      })
    )
  } catch (err) {
    console.warn('syncScannerSubShiftsSummaries error:', err)
  }
}

/** Chỉnh mốc ngày giờ (from_time -> to_time) & ghi chú của 1 lần chốt ca tạm, tùy chọn tự dời ngày toàn bộ dòng bên trong. */
export async function updateScannerSubShiftTiming(params: {
  subShift: SubShiftRecord
  subShifts: SubShiftRecord[]
  allJournals: JournalRecord[]
  fromIso: string
  toIso: string
  notes: string | null
  shiftLinesWithSubShift: boolean
  systemCode?: string
  jobName?: string
}): Promise<{ movedCount: number }> {
  const { subShift, subShifts, allJournals, fromIso, toIso, notes, shiftLinesWithSubShift, jobName } = params
  const cleanSys = getActiveSystemCode(params.systemCode || subShift.system_code)
  const shiftSys = getShiftSystemCode(cleanSys)
  const sysCodes = Array.from(new Set([shiftSys, cleanSys]))
  const toMs = (s?: string | null) => {
    if (!s) return 0
    const t = new Date(s).getTime()
    return isNaN(t) ? 0 : t
  }

  const subIdx = subShifts.findIndex(s => s.id === subShift.id)
  let nextJournals = allJournals
  let movedCount = 0

  if (shiftLinesWithSubShift && subIdx >= 0) {
    const oldFromMs = toMs(subShift.from_time)
    const oldToMs = toMs(subShift.to_time)
    const prevToMs = subIdx > 0 ? toMs(subShifts[subIdx - 1]?.to_time) : oldFromMs
    const subIds = new Set(subShift.summary_data?.journal_ids || [])
    const hasExplicitIds = subIds.size > 0
    const currentLines = allJournals.filter(l => {
      if (hasExplicitIds) return subIds.has(l.id)
      const jTime = toMs(l.sent_at)
      return subIdx === 0 ? jTime >= oldFromMs && jTime <= oldToMs : jTime > prevToMs && jTime <= oldToMs
    })

    if (currentLines.length > 0) {
      const newFromMs = toMs(fromIso)
      const newToMs = toMs(toIso)
      const deltaMs = newFromMs - oldFromMs
      const lowerBoundMs =
        subIdx === 0
          ? newFromMs
          : prevToMs < newToMs
            ? Math.max(newFromMs, prevToMs + 1000)
            : newFromMs

      const updatedSentAtMap = new Map<string, string>()
      await Promise.all(
        currentLines.map(async line => {
          let targetMs = toMs(line.sent_at) + deltaMs
          if (targetMs < lowerBoundMs) targetMs = lowerBoundMs
          if (targetMs > newToMs) targetMs = newToMs
          const targetIso = new Date(targetMs).toISOString()
          const isIn = line.direction === 'in' || line.to_department === 'Kho'
          const { error: lineErr } = await (supabase.from('delivery_journal') as any)
            .update({
              sent_at: targetIso,
              received_by_warehouse_at: isIn ? targetIso : null,
              received_by_production_at: !isIn ? targetIso : null,
            })
            .eq('id', line.id)
            .in('system_code', sysCodes)
          if (lineErr) throw lineErr
          updatedSentAtMap.set(line.id, targetIso)
        })
      )
      movedCount = updatedSentAtMap.size
      nextJournals = allJournals.map(j => {
        const newSent = updatedSentAtMap.get(j.id)
        return newSent ? { ...j, sent_at: newSent } : j
      })
    }
  }

  const { error } = await (supabase.from('delivery_sub_shifts') as any)
    .update({
      from_time: fromIso,
      to_time: toIso,
      notes,
    })
    .eq('id', subShift.id)
    .in('system_code', sysCodes)
  if (error) throw error

  const updatedSubShifts = subShifts.map(ss =>
    ss.id === subShift.id ? { ...ss, from_time: fromIso, to_time: toIso, notes } : ss
  )
  await syncScannerSubShiftsSummaries({
    subShifts: updatedSubShifts,
    journals: nextJournals,
    systemCode: cleanSys,
    jobName,
  })
  return { movedCount }
}

export async function deleteShiftJournalEntry(
  journalId: string,
  meta?: {
    shiftId?: string | null
    shiftName?: string | null
    systemCode?: string
    companyId?: string | null
    beforeData?: any
    user?: any
  }
): Promise<void> {
  if (journalId.startsWith('local_')) {
    enqueueOfflineAction('DELETE_JOURNAL', { journalId })
    return
  }

  const sysCode = meta?.systemCode || getActiveSystemCode()
  const bypass = await canBypassOperationApproval('delete_journal', sysCode, meta?.user?.id)
  if (bypass) {
    const { error } = await (supabase.from('delivery_journal') as any)
      .delete()
      .eq('id', journalId)
    if (error) throw error
    return
  }

  await submitScannerApprovalRequest({
    systemCode: sysCode,
    companyId: meta?.companyId ?? null,
    actionType: 'delete_journal',
    targetTable: 'delivery_journal',
    targetId: journalId,
    shiftId: meta?.shiftId || null,
    shiftName: meta?.shiftName || null,
    targetLabel: meta?.beforeData?.item_name || 'Dòng số liệu',
    beforeData: meta?.beforeData || null,
    requestedBy: meta?.user?.id || null,
    requestedByName: meta?.user?.full_name || meta?.user?.email || 'Nhân viên Scanner',
    sourceDevice: 'scanner',
  })
  addHiddenId('journals', journalId)
}

// ── RECONCILIATIONS (THAM CHIẾU SỐ ĐẦU - SỐ ĐUÔI / ĐẾM TỒN) ──
export async function getShiftReconciliations(
  shiftId: string,
  shiftObj?: DeliveryShift | null
): Promise<Record<string, ReconcileEntry>> {
  const localKey = `${CACHE_KEYS.RECONCILE_PREFIX}${shiftId}`
  const fromSummary = shiftObj?.summary_data?.reconciliations
  if (isReconcileMapObject(fromSummary)) {
    setStorageJson(localKey, fromSummary)
    return fromSummary
  }
  const localData = getStorageJson<Record<string, ReconcileEntry> | null>(localKey, null)
  if (isReconcileMapObject(localData)) {
    return localData
  }
  return {}
}

export async function saveShiftReconciliations(
  shiftId: string,
  reconciliations: Record<string, ReconcileEntry>,
  currentSummaryData?: any
): Promise<Record<string, any>> {
  const localKey = `${CACHE_KEYS.RECONCILE_PREFIX}${shiftId}`
  setStorageJson(localKey, reconciliations)

  const localSummary = {
    ...(currentSummaryData || {}),
    reconciliations,
  }

  if (shiftId.startsWith('local_')) {
    enqueueOfflineAction('SAVE_RECONCILE', { shiftId, summaryData: localSummary })
    return localSummary
  }

  try {
    // Gộp với summary_data mới nhất trên server để không ghi đè sản phẩm ghim / chốt tạm / tham chiếu của đồng nghiệp
    const { data: serverShift } = await (supabase.from('delivery_shifts') as any)
      .select('summary_data')
      .eq('id', shiftId)
      .maybeSingle()
    const freshSummary = serverShift?.summary_data || currentSummaryData || {}
    const serverReconcile = isReconcileMapObject(freshSummary?.reconciliations)
      ? freshSummary.reconciliations
      : {}
    const mergedReconcile = { ...serverReconcile, ...reconciliations }
    const mergedSummary = {
      ...freshSummary,
      reconciliations: mergedReconcile,
    }
    const { error } = await (supabase.from('delivery_shifts') as any)
      .update({ summary_data: mergedSummary })
      .eq('id', shiftId)
    if (error) throw error
    setStorageJson(localKey, mergedReconcile)
    return mergedSummary
  } catch {
    enqueueOfflineAction('SAVE_RECONCILE', { shiftId, summaryData: localSummary })
    return localSummary
  }
}

export async function clearShiftReconciliations(
  shiftId: string,
  currentSummaryData?: any
): Promise<void> {
  const localKey = `${CACHE_KEYS.RECONCILE_PREFIX}${shiftId}`
  setStorageJson(localKey, {})
  const localSummary = {
    ...(currentSummaryData || {}),
    reconciliations: {},
  }
  if (shiftId.startsWith('local_')) {
    enqueueOfflineAction('SAVE_RECONCILE', { shiftId, summaryData: localSummary })
    return
  }
  try {
    const { data: serverShift } = await (supabase.from('delivery_shifts') as any)
      .select('summary_data')
      .eq('id', shiftId)
      .maybeSingle()
    const mergedSummary = {
      ...(currentSummaryData || {}),
      ...(serverShift?.summary_data || {}),
      reconciliations: {},
    }
    await (supabase.from('delivery_shifts') as any)
      .update({ summary_data: mergedSummary })
      .eq('id', shiftId)
  } catch {
    enqueueOfflineAction('SAVE_RECONCILE', { shiftId, summaryData: localSummary })
  }
}

// ── AGGREGATION HELPERS (CHO BÁO CÁO NGÀY / SP / TÙY CHỌN) ───
export function aggregateShiftsProducts(
  shifts: DeliveryShift[],
  journals: JournalRecord[],
  allProducts?: ShiftProductItem[]
): AggregatedProductItem[] {
  const shiftMap = new Map<string, DeliveryShift>()
  shifts.forEach(s => shiftMap.set(s.id, s))

  const prodMetaByName = new Map<string, ShiftProductItem>()
  const prodMetaBySku = new Map<string, ShiftProductItem>()
  ;(allProducts || []).forEach(p => {
    if (p.name) prodMetaByName.set(normalizeViText(p.name), p)
    if (p.sku) prodMetaBySku.set(normalizeViText(p.sku), p)
  })

  const map = new Map<
    string,
    {
      product_name: string
      sku?: string
      aliases?: string
      internal_code?: string
      internal_name?: string
      unit: string
      in_qty: number
      out_qty: number
      count: number
      jobsMap: Map<string, AggregatedProductJobBreakdown>
    }
  >()

  const shiftsWithJournals = new Set<string>()

  for (const j of journals) {
    const m = String(j.notes || '').match(/\[CV_ID:\s*([^\]]+)\]/i)
    const cvId = m ? m[1].trim() : 'unknown'
    if (cvId !== 'unknown' && !shiftMap.has(cvId)) continue
    shiftsWithJournals.add(cvId)

    const shiftObj = shiftMap.get(cvId)
    const jobName = shiftObj?.summary_data?.job_name || shiftObj?.notes || 'Công việc'
    const pName = (j.item_name || 'Sản phẩm').trim()
    const uName = (j.unit || 'Thùng').trim()
    const key = `${pName}___${uName}`
    const qty = Number(j.quantity_sent) || 0

    const skuFromNote = extractSkuFromNotes(j.notes)
    const meta =
      (skuFromNote ? prodMetaBySku.get(normalizeViText(skuFromNote)) : undefined) ||
      prodMetaByName.get(normalizeViText(pName))

    let entry = map.get(key)
    if (!entry) {
      entry = {
        product_name: pName,
        sku: skuFromNote || meta?.sku || undefined,
        aliases: meta?.aliases || undefined,
        internal_code: meta?.internal_code || undefined,
        internal_name: meta?.internal_name || undefined,
        unit: uName,
        in_qty: 0,
        out_qty: 0,
        count: 0,
        jobsMap: new Map(),
      }
      map.set(key, entry)
    }

    if (j.direction === 'in') {
      entry.in_qty = Number((entry.in_qty + qty).toFixed(2))
    } else {
      entry.out_qty = Number((entry.out_qty + qty).toFixed(2))
    }
    entry.count += 1

    let jobEntry = entry.jobsMap.get(cvId)
    if (!jobEntry) {
      jobEntry = { id: cvId, name: jobName, in_qty: 0, out_qty: 0, count: 0 }
      entry.jobsMap.set(cvId, jobEntry)
    }
    if (j.direction === 'in') {
      jobEntry.in_qty = Number((jobEntry.in_qty + qty).toFixed(2))
    } else {
      jobEntry.out_qty = Number((jobEntry.out_qty + qty).toFixed(2))
    }
    jobEntry.count += 1
  }

  // Fallback từ summary_data.products_summary nếu ca không có dòng journal chi tiết trả về
  for (const s of shifts) {
    if (shiftsWithJournals.has(s.id)) continue
    const ps = s.summary_data?.products_summary
    if (!ps) continue
    const jobName = s.summary_data?.job_name || s.notes || 'Công việc'

    for (const item of Object.values(ps)) {
      const pName = (item.product_name || 'Sản phẩm').trim()
      const uName = (item.unit || 'Thùng').trim()
      const key = `${pName}___${uName}`
      const meta = prodMetaByName.get(normalizeViText(pName))

      let entry = map.get(key)
      if (!entry) {
        entry = {
          product_name: pName,
          sku: meta?.sku || undefined,
          aliases: meta?.aliases || undefined,
          internal_code: meta?.internal_code || undefined,
          internal_name: meta?.internal_name || undefined,
          unit: uName,
          in_qty: 0,
          out_qty: 0,
          count: 0,
          jobsMap: new Map(),
        }
        map.set(key, entry)
      }

      const inQ = Number(item.in_qty) || 0
      const outQ = Number(item.out_qty) || 0
      const cnt = Number(item.count) || 1
      entry.in_qty = Number((entry.in_qty + inQ).toFixed(2))
      entry.out_qty = Number((entry.out_qty + outQ).toFixed(2))
      entry.count += cnt

      entry.jobsMap.set(s.id, {
        id: s.id,
        name: jobName,
        in_qty: inQ,
        out_qty: outQ,
        count: cnt,
      })
    }
  }

  return Array.from(map.values())
    .map(e => ({
      product_name: e.product_name,
      sku: e.sku,
      aliases: e.aliases,
      internal_code: e.internal_code,
      internal_name: e.internal_name,
      unit: e.unit,
      in_qty: e.in_qty,
      out_qty: e.out_qty,
      count: e.count,
      jobs: Array.from(e.jobsMap.values()),
    }))
    .sort((a, b) => a.product_name.localeCompare(b.product_name, 'vi'))
}

export function aggregateShiftsUnits(prodRows: AggregatedProductItem[]): AggregatedUnitItem[] {
  const uMap = new Map<string, AggregatedUnitItem>()
  for (const r of prodRows) {
    const u = r.unit || 'Thùng'
    let cur = uMap.get(u)
    if (!cur) {
      cur = { unit: u, in_qty: 0, out_qty: 0, count: 0 }
      uMap.set(u, cur)
    }
    cur.in_qty = Number((cur.in_qty + r.in_qty).toFixed(2))
    cur.out_qty = Number((cur.out_qty + r.out_qty).toFixed(2))
    cur.count += r.count
  }
  return Array.from(uMap.values())
}

export async function syncOperationsDataOffline(systemCode?: string): Promise<{
  success: boolean
  message: string
}> {
  try {
    const syncRes = await syncOperationsOfflineQueue()
    const [openList, pastList, prods, tpls, orderTypes] = await Promise.all([
      getOpenShifts(systemCode),
      getPastShifts(50, systemCode),
      getWarehouseProducts(systemCode),
      getJobTemplates(systemCode),
      getOrderTypesForSystem(systemCode),
    ])

    // Tải trước journals & subShifts của tất cả ca đang mở
    await Promise.all(
      openList.map(s => Promise.all([getShiftJournals(s, systemCode), getSubShifts(s.id)]))
    )

    return {
      success: true,
      message: `Đã tải ${prods.length} sản phẩm, ${openList.length} CV đang mở, ${pastList.length} CV đã chốt, ${tpls.length} mẫu CV, ${orderTypes.length} loại phiếu${syncRes.syncedCount > 0 ? ` (Đã đồng bộ ${syncRes.syncedCount} thao tác chờ)` : ''}!`,
    }
  } catch (e: any) {
    return {
      success: false,
      message: e?.message || 'Không thể tải dữ liệu số liệu ngoại tuyến',
    }
  }
}
