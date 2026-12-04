export interface AccountingPeriod {
    id: string
    company_id: string
    system_code: string
    name: string
    closing_date: string // YYYY-MM-DD (giờ Việt Nam)
    status: 'locked' | 'unlocked'
    note?: string | null
    snapshot_count: number
    locked_by?: string | null
    locked_by_name?: string | null
    locked_at: string
    unlocked_by?: string | null
    unlocked_by_name?: string | null
    unlocked_at?: string | null
    unlock_reason?: string | null
    created_at: string
    updated_at: string
}

export function normalizeAccountingSystemCode(systemType?: string | null): string {
    const raw = (systemType || '').trim()
    if (!raw || raw === 'FROZEN') return 'KHO_DONG_LANH'
    if (raw === 'DRY') return 'KHO_VAT_TU_BAO_BI'
    return raw
}

/**
 * Chuyển đổi ISO timestamp hoặc Date sang chuỗi ngày YYYY-MM-DD theo múi giờ Việt Nam (UTC+7).
 */
export function toVietnamDateString(input?: string | Date | null): string {
    if (!input) return ''
    if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
        return input.trim()
    }
    const d = typeof input === 'string' ? new Date(input) : input
    if (Number.isNaN(d.getTime())) return ''
    // Dịch sang UTC+7
    const vnMs = d.getTime() + 7 * 60 * 60 * 1000
    const vnDate = new Date(vnMs)
    const y = vnDate.getUTCFullYear()
    const m = String(vnDate.getUTCMonth() + 1).padStart(2, '0')
    const day = String(vnDate.getUTCDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
}

/**
 * Định dạng YYYY-MM-DD sang DD/MM/YYYY để hiển thị.
 */
export function formatDateVN(dateStr?: string | null): string {
    if (!dateStr) return ''
    const clean = toVietnamDateString(dateStr)
    if (!clean) return dateStr
    const [y, m, d] = clean.split('-')
    return `${d}/${m}/${y}`
}

/**
 * Kiểm tra xem một ngày phiếu (ISO hoặc YYYY-MM-DD) có nằm trong kỳ đã khóa sổ (<= lockDate) hay không.
 */
export function isDateInLockedPeriod(orderDate?: string | Date | null, lockDate?: string | null): boolean {
    if (!orderDate || !lockDate) return false
    const orderDay = toVietnamDateString(orderDate)
    const lockDay = toVietnamDateString(lockDate)
    if (!orderDay || !lockDay) return false
    return orderDay <= lockDay
}

/**
 * Chuẩn hóa thông báo lỗi từ DB Trigger khóa sổ để hiển thị thân thiện cho người dùng.
 */
export function formatPeriodLockError(errorMessage?: string | null): string | null {
    if (!errorMessage) return null
    const marker = 'ACCOUNTING_PERIOD_LOCKED:'
    const idx = errorMessage.indexOf(marker)
    if (idx === -1) return null
    return errorMessage.slice(idx + marker.length).trim()
}
