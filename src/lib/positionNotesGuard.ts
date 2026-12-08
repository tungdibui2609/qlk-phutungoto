import { supabase } from '@/lib/supabaseClient'

export interface NotedPositionMatch {
    positionId: string
    code?: string
    note: string
}

export function parsePositionNotesMap(raw: any): Record<string, string> {
    if (!raw) return {}
    try {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const result: Record<string, string> = {}
            Object.entries(parsed).forEach(([id, val]) => {
                if (typeof val === 'string') {
                    const trimmed = val.trim()
                    if (trimmed) result[id] = trimmed
                } else if (val && typeof val === 'object' && 'note' in val) {
                    const trimmed = String((val as any).note || '').trim()
                    if (trimmed) result[id] = trimmed
                }
            })
            return result
        }
    } catch (e) {
        console.error('Error parsing position notes map:', e)
    }
    return {}
}

/**
 * Lấy bản đồ ghi chú vị trí trống mới nhất của phân hệ kho hiện tại (cô lập theo systemCode).
 */
export async function fetchPositionNotesMap(systemCode?: string | null): Promise<Record<string, string>> {
    if (!systemCode) return {}

    try {
        const res = await fetch(`/api/warehouses/positions/note?systemCode=${encodeURIComponent(systemCode)}`, {
            cache: 'no-store'
        })
        if (res.ok) {
            const data = await res.json()
            if (data?.positionNotes && typeof data.positionNotes === 'object') {
                return parsePositionNotesMap(data.positionNotes)
            }
        }
    } catch (e) {
        console.warn('Could not fetch position notes from API, falling back to local cache:', e)
    }

    if (typeof window !== 'undefined') {
        try {
            return parsePositionNotesMap(localStorage.getItem(`warehouse_position_notes_${systemCode}`))
        } catch {
            // ignore storage errors
        }
    }

    return {}
}

export function findNotedPositions(
    positionIds: string[],
    notesMap: Record<string, string>,
    positionCodeById?: Record<string, string> | Map<string, string>
): NotedPositionMatch[] {
    const uniqueIds = Array.from(new Set(positionIds.filter(Boolean)))
    const matches: NotedPositionMatch[] = []

    for (const id of uniqueIds) {
        const note = (notesMap[id] || '').trim()
        if (!note) continue
        const code = positionCodeById instanceof Map
            ? positionCodeById.get(id)
            : positionCodeById?.[id]
        matches.push({ positionId: id, code, note })
    }

    return matches
}

export function formatNotedPositionsConfirmMessage(
    matches: NotedPositionMatch[],
    actionLabel = 'gán LOT vào'
): string {
    if (matches.length === 1) {
        const item = matches[0]
        const label = item.code ? `Vị trí ${item.code}` : 'Vị trí này'
        return `${label} đang có ghi chú trên sơ đồ kho:\n"${item.note}"\n\nBạn có chắc chắn vẫn muốn ${actionLabel} vị trí này không?\n(Nếu tiếp tục, ghi chú cũ sẽ tự động được xóa)`
    }

    const preview = matches.slice(0, 6)
    const lines = preview.map(item => `• ${item.code || item.positionId}: "${item.note}"`)
    if (matches.length > preview.length) {
        lines.push(`... và ${matches.length - preview.length} vị trí có ghi chú khác.`)
    }

    return `Có ${matches.length} vị trí đang có ghi chú trên sơ đồ kho:\n${lines.join('\n')}\n\nBạn có chắc chắn vẫn muốn ${actionLabel} các vị trí này không?\n(Nếu tiếp tục, ghi chú cũ của các vị trí này sẽ tự động được xóa)`
}

/**
 * Xóa ghi chú của các vị trí đã xác nhận gán hàng trên server + local cache
 * và phát sự kiện để Sơ đồ kho cập nhật lại ngay trong cùng tab.
 */
export async function removePositionNotesByIds(
    systemCode: string | null | undefined,
    positionIds: string[]
): Promise<void> {
    const uniqueIds = Array.from(new Set(positionIds.filter(Boolean)))
    if (!systemCode || uniqueIds.length === 0) return

    // Cập nhật localStorage trước để đồng bộ nhanh
    if (typeof window !== 'undefined') {
        const storageKey = `warehouse_position_notes_${systemCode}`
        try {
            const current = parsePositionNotesMap(localStorage.getItem(storageKey))
            let changed = false
            uniqueIds.forEach(id => {
                if (id in current) {
                    delete current[id]
                    changed = true
                }
            })
            if (changed) {
                localStorage.setItem(storageKey, JSON.stringify(current))
            }
            window.dispatchEvent(
                new CustomEvent('warehouse-position-notes-updated', {
                    detail: { systemCode, removedIds: uniqueIds }
                })
            )
        } catch {
            // ignore storage errors
        }
    }

    try {
        await fetch('/api/warehouses/positions/note', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                systemCode,
                positionIds: uniqueIds,
                action: 'remove'
            })
        })
    } catch (e) {
        console.error('Error removing position notes after confirm:', e)
    }
}

interface ConfirmNotedPositionsOptions {
    systemCode?: string | null
    positionIds: string[]
    positionCodeById?: Record<string, string> | Map<string, string>
    fallbackNotesMap?: Record<string, string>
    showConfirm?: (message: string) => Promise<boolean>
    actionLabel?: string
    /** Mặc định true: xóa luôn ghi chú của các vị trí đó khi nhân viên xác nhận tiếp tục */
    clearOnConfirm?: boolean
}

/**
 * Kiểm tra xem các vị trí đích có đang được ghi chú trên sơ đồ kho hay không.
 * Nếu có, hiện hộp thoại cảnh báo kèm nội dung ghi chú để nhân viên xác nhận trước khi gán.
 * Khi nhân viên xác nhận tiếp tục, tự động xóa ghi chú cũ của các vị trí đó.
 * Trả về true nếu không có ghi chú hoặc nhân viên đồng ý tiếp tục; trả về false nếu hủy.
 */
export async function confirmNotedPositionsBeforeAssign({
    systemCode,
    positionIds,
    positionCodeById,
    fallbackNotesMap,
    showConfirm,
    actionLabel = 'gán LOT vào',
    clearOnConfirm = true
}: ConfirmNotedPositionsOptions): Promise<boolean> {
    const uniqueIds = Array.from(new Set(positionIds.filter(Boolean)))
    if (uniqueIds.length === 0) return true

    let notesMap = systemCode ? await fetchPositionNotesMap(systemCode) : {}
    if (Object.keys(notesMap).length === 0 && fallbackNotesMap) {
        notesMap = fallbackNotesMap
    }

    const matches = findNotedPositions(uniqueIds, notesMap, positionCodeById)
    if (matches.length === 0) return true

    // Bổ sung mã vị trí nếu caller chưa truyền sẵn positionCodeById
    const missingCodeIds = matches.filter(m => !m.code).map(m => m.positionId)
    if (missingCodeIds.length > 0) {
        try {
            const { data } = await supabase
                .from('positions')
                .select('id, code')
                .in('id', missingCodeIds)
            if (data) {
                const fetchedMap = new Map<string, string>()
                data.forEach((row: any) => {
                    if (row?.id && row?.code) fetchedMap.set(row.id, row.code)
                })
                matches.forEach(m => {
                    if (!m.code && fetchedMap.has(m.positionId)) {
                        m.code = fetchedMap.get(m.positionId)
                    }
                })
            }
        } catch {
            // fallback to positionId if lookup fails
        }
    }

    const message = formatNotedPositionsConfirmMessage(matches, actionLabel)

    let confirmed = true
    if (showConfirm) {
        confirmed = await showConfirm(message)
    } else if (typeof window !== 'undefined') {
        confirmed = window.confirm(message)
    }

    if (confirmed && clearOnConfirm && systemCode) {
        await removePositionNotesByIds(
            systemCode,
            matches.map(m => m.positionId)
        )
    }

    return confirmed
}
