import { Database } from '@/lib/database.types'
import { format, parseISO } from 'date-fns'
import { vi } from 'date-fns/locale'

export type PendingAssignment = {
    id: string
    position_id: string
    lot_stt: number
    production_date: string
    system_code: string
    created_at: string
    status: string
    position?: {
        code: string
        id: string
    }
    lot?: {
        id: string
        code: string
        product_names: string[]
        product_skus: string[]
        tags?: string[]
        total_quantity: number
        total_weight_kg: number
        quantity_display: string
        production_code: string | null
        production_lot_code: string | null
        production_order_code: string | null
    }
    assignment_type?: 'new' | 'move'
    old_position_code?: string
}

export type Lot = Database['public']['Tables']['lots']['Row'] & {
    product_names?: string[]
    product_skus?: string[]
    tags?: string[]
    positions?: { id?: string; code: string }[]
    lot_tags?: { tag: string; lot_item_id?: string | null }[]
}

export interface HallZoneInfo {
    hallId: string
    hallName: string
}

export type MovementKind =
    | 'same_position'
    | 'new_to_rack'
    | 'new_to_hall'
    | 'hall_to_rack'
    | 'hall_to_hall'
    | 'rack_to_rack'
    | 'rack_to_hall'

export interface AssignmentMovementInfo {
    kind: MovementKind
    label: string
    shortLabel: string
    sourceType: 'none' | 'hall' | 'rack' | 'mixed'
    targetType: 'hall' | 'rack'
    targetHallName: string | null
    sourceHallNames: string[]
    sourcePosCodes: string[]
    sourceRackCodes: string[]
    sourceHallCodes: string[]
    isNormalFlow: boolean
    isWarningRackToHall: boolean
    isRackToRack: boolean
}

export function resolvePositionHallInfo(
    posId: string | null | undefined,
    posCode: string | null | undefined,
    hallByPosId: Record<string, HallZoneInfo>,
    hallByPosCode: Record<string, HallZoneInfo>
): HallZoneInfo | null {
    if (posId && hallByPosId[posId]) {
        return hallByPosId[posId]
    }
    if (posCode) {
        const cleanCode = posCode.trim().toUpperCase()
        if (cleanCode && hallByPosCode[cleanCode]) {
            return hallByPosCode[cleanCode]
        }
    }
    return null
}

export function classifyAssignmentMovement(params: {
    currentPositions: { id?: string; code: string }[]
    targetPosId?: string | null
    targetPosCode?: string | null
    hallByPosId: Record<string, HallZoneInfo>
    hallByPosCode: Record<string, HallZoneInfo>
}): AssignmentMovementInfo {
    const { currentPositions, targetPosId, targetPosCode, hallByPosId, hallByPosCode } = params
    const targetHall = resolvePositionHallInfo(targetPosId, targetPosCode, hallByPosId, hallByPosCode)
    const targetType: 'hall' | 'rack' = targetHall ? 'hall' : 'rack'
    const cleanTargetCode = (targetPosCode || '').trim().toUpperCase()

    const validSources = (currentPositions || []).filter(p => p && (p.id || p.code))
    const sourcePosCodes = Array.from(new Set(validSources.map(p => p.code).filter(Boolean)))
    const sourceRackCodes: string[] = []
    const sourceHallCodes: string[] = []
    const sourceHallNameSet = new Set<string>()

    validSources.forEach(p => {
        const hInfo = resolvePositionHallInfo(p.id, p.code, hallByPosId, hallByPosCode)
        if (hInfo) {
            if (p.code && !sourceHallCodes.includes(p.code)) sourceHallCodes.push(p.code)
            if (hInfo.hallName) sourceHallNameSet.add(hInfo.hallName)
        } else {
            if (p.code && !sourceRackCodes.includes(p.code)) sourceRackCodes.push(p.code)
        }
    })

    const sourceHallNames = Array.from(sourceHallNameSet)

    // 1. Chưa có vị trí nào trước đó
    if (validSources.length === 0) {
        if (targetType === 'hall') {
            return {
                kind: 'new_to_hall',
                label: `Gán mới vào Sảnh${targetHall?.hallName ? ` (${targetHall.hallName})` : ''}`,
                shortLabel: 'Gán mới → Sảnh',
                sourceType: 'none',
                targetType,
                targetHallName: targetHall?.hallName || null,
                sourceHallNames,
                sourcePosCodes,
                sourceRackCodes,
                sourceHallCodes,
                isNormalFlow: true,
                isWarningRackToHall: false,
                isRackToRack: false,
            }
        }
        return {
            kind: 'new_to_rack',
            label: 'Gán mới lên Kệ',
            shortLabel: 'Gán mới → Kệ',
            sourceType: 'none',
            targetType,
            targetHallName: null,
            sourceHallNames,
            sourcePosCodes,
            sourceRackCodes,
            sourceHallCodes,
            isNormalFlow: true,
            isWarningRackToHall: false,
            isRackToRack: false,
        }
    }

    // 2. Kiểm tra nếu lô đã nằm đúng ở chính vị trí đích này
    const isAllAtSameTarget = validSources.every(p => {
        if (targetPosId && p.id && p.id === targetPosId) return true
        if (cleanTargetCode && cleanTargetCode !== '---' && p.code?.trim().toUpperCase() === cleanTargetCode) return true
        return false
    })

    const sourceType: 'hall' | 'rack' | 'mixed' =
        sourceRackCodes.length > 0 && sourceHallCodes.length > 0
            ? 'mixed'
            : sourceRackCodes.length > 0
            ? 'rack'
            : 'hall'

    if (isAllAtSameTarget) {
        return {
            kind: 'same_position',
            label: targetType === 'hall' ? 'Đã ở vị trí Sảnh này' : 'Đã ở vị trí Kệ này',
            shortLabel: targetType === 'hall' ? 'Đã ở Sảnh này' : 'Đã ở Kệ này',
            sourceType,
            targetType,
            targetHallName: targetHall?.hallName || null,
            sourceHallNames,
            sourcePosCodes,
            sourceRackCodes,
            sourceHallCodes,
            isNormalFlow: true,
            isWarningRackToHall: false,
            isRackToRack: false,
        }
    }

    // 3. Lô đang có vị trí TRÊN KỆ
    if (sourceRackCodes.length > 0) {
        if (targetType === 'hall') {
            return {
                kind: 'rack_to_hall',
                label: `Cảnh báo: Đang trên Kệ chuyển lên Sảnh${targetHall?.hallName ? ` (${targetHall.hallName})` : ''}`,
                shortLabel: 'Trên Kệ → Lên Sảnh',
                sourceType,
                targetType,
                targetHallName: targetHall?.hallName || null,
                sourceHallNames,
                sourcePosCodes,
                sourceRackCodes,
                sourceHallCodes,
                isNormalFlow: false,
                isWarningRackToHall: true,
                isRackToRack: false,
            }
        }
        return {
            kind: 'rack_to_rack',
            label: 'Chuyển vị trí từ Kệ sang Kệ khác',
            shortLabel: 'Chuyển Kệ → Kệ',
            sourceType,
            targetType,
            targetHallName: null,
            sourceHallNames,
            sourcePosCodes,
            sourceRackCodes,
            sourceHallCodes,
            isNormalFlow: false,
            isWarningRackToHall: false,
            isRackToRack: true,
        }
    }

    // 4. Lô đang ở ZONE SẢNH
    if (targetType === 'rack') {
        return {
            kind: 'hall_to_rack',
            label: 'Chuyển từ Sảnh lên Kệ (Bình thường)',
            shortLabel: 'Từ Sảnh → Lên Kệ',
            sourceType: 'hall',
            targetType: 'rack',
            targetHallName: null,
            sourceHallNames,
            sourcePosCodes,
            sourceRackCodes,
            sourceHallCodes,
            isNormalFlow: true,
            isWarningRackToHall: false,
            isRackToRack: false,
        }
    }

    return {
        kind: 'hall_to_hall',
        label: 'Đổi vị trí trong khu vực Sảnh',
        shortLabel: 'Sảnh → Sảnh',
        sourceType: 'hall',
        targetType: 'hall',
        targetHallName: targetHall?.hallName || null,
        sourceHallNames,
        sourcePosCodes,
        sourceRackCodes,
        sourceHallCodes,
        isNormalFlow: false,
        isWarningRackToHall: false,
        isRackToRack: false,
    }
}

export function extractLotTags(l: any): string[] {
    const tags: string[] = []
    if (Array.isArray(l?.lot_tags) && l.lot_tags.length > 0) {
        l.lot_tags.forEach((t: any) => {
            const val = typeof t === 'string' ? t.trim() : t?.tag?.trim()
            if (val && !tags.includes(val)) tags.push(val)
        })
    }
    const metaTag = (l?.metadata as any)?.pallet_tag || (l?.metadata as any)?.tag
    if (metaTag && typeof metaTag === 'string' && !tags.includes(metaTag.trim())) {
        tags.push(metaTag.trim())
    }
    return tags
}

export function safeFormatDate(dateVal: string | null | undefined, fmt: string = 'dd/MM/yyyy', fallback: string = '---'): string {
    if (!dateVal) return fallback
    try {
        const d = new Date(dateVal)
        if (isNaN(d.getTime())) return fallback
        return format(d, fmt)
    } catch {
        return fallback
    }
}

export function getLotDateStr(l: any): string {
    if (l?.inbound_date) return l.inbound_date.split('T')[0]
    if (l?.created_at) {
        try {
            return format(new Date(l.created_at), 'yyyy-MM-dd')
        } catch {
            return l.created_at.split('T')[0]
        }
    }
    return ''
}

