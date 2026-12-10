import React, { useMemo, useState, useEffect } from 'react'
import { Package, ChevronRight, ChevronDown, Check, Columns, MousePointer2, Copy, Trash2, ArrowRight, Settings, BarChart3, Grid3X3, Layout, Warehouse, Eye, Info, Maximize2, X } from 'lucide-react'
import { Database } from '@/lib/database.types'
import { InView } from 'react-intersection-observer'
import { GroupedZoneDetailModal } from './GroupedZoneDetailModal'
import { getProductColorStyle } from '@/lib/warehouseUtils'

type Position = Database['public']['Tables']['positions']['Row']
type Zone = Database['public']['Tables']['zones']['Row']
type ZoneLayout = Database['public']['Tables']['zone_layouts']['Row']

interface PositionWithZone extends Position {
    zone_id?: string | null
}

import { FloorSuggestion } from '@/lib/warehouseArrangement'

interface WarehouseStatusMapProps {
    zones: Zone[]
    positions: PositionWithZone[]
    layouts: Record<string, any>
    occupiedIds: Set<string>
    collapsedZones: Set<string>
    isDesignMode?: boolean
    isCompactMode?: boolean
    onToggleCollapse: (zoneId: string) => void
    onUpdateCollapsedWarehouses?: (setter: (prev: Set<string>) => Set<string>) => void
    onConfigureZone?: (zone: Zone) => void
    onViewDetails?: (lotId: string) => void
    lotInfo?: Record<string, {
        code: string,
        items: Array<{ 
            product_name: string, 
            sku: string, 
            unit: string, 
            quantity: number, 
            product_color?: string | null, 
            tags?: string[],
            internal_code?: string,
            internal_name?: string
        }>,
        inbound_date?: string,
        created_at?: string,
        tags?: string[]
    }>
    displayInternalInfo?: boolean
    suggestions?: FloorSuggestion[]
    onMoveLot?: (lotId: string, fromPosId: string, toPosId: string, lotCode: string, targetPosCode: string) => Promise<boolean>
}

interface StatusCellProps {
    pos: PositionWithZone
    cellHeight: number
    cellWidth: number
    isOccupied: boolean
    lotDetail: any
    displayInternalInfo?: boolean
    onViewDetails?: (lotId: string) => void
}

function getLotProductName(lotDetail: any, displayInternalInfo = true): string {
    const items = lotDetail?.items
    if (!Array.isArray(items) || items.length === 0) return ''
    const names = Array.from(
        new Set(
            items
                .map((it: any) =>
                    displayInternalInfo
                        ? (it?.internal_name || it?.product_name)
                        : (it?.product_name || it?.internal_name)
                )
                .filter(Boolean)
        )
    )
    return names.join(', ')
}

const MemoizedStatusCell = React.memo(function StatusCell({
    pos,
    cellHeight,
    cellWidth,
    isOccupied,
    lotDetail,
    displayInternalInfo = true,
    onViewDetails
}: StatusCellProps) {
    // Heatmap style colors
    let bgClass = 'bg-slate-50 dark:bg-slate-800'
    let borderClass = 'border-slate-100 dark:border-slate-700'
    let iconColor = 'text-slate-300'

    let customBgStyle = {}
    let dotStyle = {}

    if (isOccupied) {
        const pColor = lotDetail?.items?.find((item: any) => item.product_color)?.product_color;
        
        if (pColor) {
            const styleObj = getProductColorStyle(pColor, '20');
            customBgStyle = styleObj;
            dotStyle = getProductColorStyle(pColor);
            
            // Safely calculate border color from background color if possible
            const bgColor = (styleObj as any).backgroundColor || '';
            if (bgColor.startsWith('#') && bgColor.length >= 7) {
                (customBgStyle as any).borderColor = `${bgColor.substring(0, 7)}80`;
            } else {
                (customBgStyle as any).borderColor = 'rgba(0,0,0,0.1)';
            }
            
            bgClass = ''
            borderClass = ''
            iconColor = ''
        } else {
            // Default Dark Brown
            bgClass = 'bg-stone-50 dark:bg-stone-900/30'
            borderClass = 'border-stone-400 dark:border-stone-600'
            iconColor = 'text-stone-600'
            dotStyle = { backgroundColor: '#5c4033' } // Dark brown
        }
    }

    return (
        <InView triggerOnce={false} rootMargin="200px 0px">
            {({ inView, ref }: any) => (
                <div
                    ref={ref}
                    style={{
                        height: cellHeight > 0 ? `${cellHeight}px` : '42px',
                        ...customBgStyle
                    }}
                    className={`
                        relative border text-center transition-all p-1 group
                        flex flex-col items-center justify-center
                        ${bgClass} ${borderClass}
                        hover:scale-105 hover:z-10 hover:shadow-lg ${lotDetail ? 'cursor-pointer' : 'cursor-default'}
                    `}
                    onClick={(e) => {
                        if (lotDetail && onViewDetails) {
                            e.stopPropagation()
                            onViewDetails(pos.lot_id!)
                        }
                    }}
                    title={(() => {
                        if (!isOccupied || !lotDetail) return pos.code
                        const prodName = getLotProductName(lotDetail, displayInternalInfo)
                        return prodName ? `${pos.code} • ${prodName}` : pos.code
                    })()}
                >
                    {inView && (
                        <>
                            <span className={`text-[8px] font-bold leading-none ${isOccupied ? 'text-slate-900 dark:text-white' : 'text-slate-400'} ${cellWidth === 0 ? 'whitespace-nowrap px-0.5' : ''}`}>
                                {pos.code.split('-').pop()}
                            </span>

                            {isOccupied ? (
                                <div className="mt-0.5 flex items-center justify-center">
                                    <div className="w-1.5 h-1.5 rounded-full" style={dotStyle}></div>
                                </div>
                            ) : (
                                <div className="mt-0.5 w-1.5 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700"></div>
                            )}
                        </>
                    )}
                </div>
            )}
        </InView>
    )
}, (prev, next) => {
    return prev.pos.id === next.pos.id &&
        prev.pos.lot_id === next.pos.lot_id &&
        prev.isOccupied === next.isOccupied &&
        prev.cellHeight === next.cellHeight &&
        prev.displayInternalInfo === next.displayInternalInfo &&
        prev.cellWidth === next.cellWidth &&
        prev.lotDetail === next.lotDetail
})

export default function WarehouseStatusMap({
    zones,
    positions,
    layouts,
    occupiedIds,
    collapsedZones,
    isDesignMode = false,
    isCompactMode = false,
    onToggleCollapse,
    onUpdateCollapsedWarehouses,
    onConfigureZone,
    onViewDetails,
    lotInfo = {},
    displayInternalInfo = false,
    suggestions = [],
    onMoveLot
}: WarehouseStatusMapProps) {
    const [viewingZone, setViewingZone] = React.useState<{ zone: Zone, allPositions: PositionWithZone[] } | null>(null)
    const [fullscreenCompactWarehouse, setFullscreenCompactWarehouse] = useState<string | null>(null)
    const [fullscreenZoneId, setFullscreenZoneId] = useState<string | null>(null)
    const [collapsedWarehouses, setCollapsedWarehouses] = useState<Set<string>>(() => {
        const rootNames = new Set<string>()
        zones.filter(z => !z.parent_id).forEach(z => rootNames.add(z.name))
        return rootNames
    })

    useEffect(() => {
        if (!fullscreenCompactWarehouse && !fullscreenZoneId) return
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !viewingZone) {
                setFullscreenCompactWarehouse(null)
                setFullscreenZoneId(null)
            }
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [fullscreenCompactWarehouse, fullscreenZoneId, viewingZone])

    const suggestionsByLevel = useMemo(() => {
        const map = new Map<string, FloorSuggestion>()
        suggestions.forEach(s => map.set(s.levelId, s))
        return map
    }, [suggestions])

    // Build zone tree (copied structure logic from FlexibleZoneGrid)
    const zoneTree = useMemo(() => {
        const map = new Map<string, Zone & { children: Zone[], positions: PositionWithZone[] }>()
        zones.forEach(z => map.set(z.id, { ...z, children: [], positions: [] }))
        positions.forEach(p => {
            if (p.zone_id && map.has(p.zone_id)) {
                const parentZone = map.get(p.zone_id)!
                if (!parentZone.positions.some(existing => existing.id === p.id)) {
                    parentZone.positions.push(p)
                }
            }
        })
        zones.forEach(z => {
            if (z.parent_id && map.has(z.parent_id)) {
                const parentZone = map.get(z.parent_id)!
                if (!parentZone.children.some(existing => existing.id === z.id)) {
                    parentZone.children.push(map.get(z.id)!)
                }
            }
        })
        map.forEach(node => {
            node.children.sort((a, b) => {
                const oa = a.display_order ?? 0
                const ob = b.display_order ?? 0
                if (oa !== ob) return oa - ob
                return (a.code || '').localeCompare(b.code || '', undefined, { numeric: true })
            })
            node.positions.sort((a, b) => {
                return (a.code || '').localeCompare(b.code || '', undefined, { numeric: true })
            })
        })

        const rootsMap = new Map()
        zones
            .filter(z => !z.parent_id || !map.has(z.parent_id))
            .forEach(z => rootsMap.set(z.id, map.get(z.id)!))

        return Array.from(rootsMap.values())
            .sort((a, b) => {
                const oa = a.display_order ?? 0
                const ob = b.display_order ?? 0
                if (oa !== ob) return oa - ob
                return (a.code || '').localeCompare(b.code || '', undefined, { numeric: true })
            })
    }, [zones, positions])

    const zoneMap = useMemo(() => {
        const map = new Map<string, Zone>()
        zones.forEach(z => map.set(z.id, z))
        return map
    }, [zones])

    const isHallZone = React.useCallback((z: Zone | any): boolean => {
        if (!z) return false
        if ((z as any).is_hall) return true
        const nameUpper = (z.name || '').trim().toUpperCase()
        return (
            nameUpper.startsWith('SẢNH') ||
            nameUpper.startsWith('SÀNH') ||
            nameUpper.startsWith('SANH') ||
            nameUpper.includes('SẢNH') ||
            nameUpper.includes('SÀNH')
        )
    }, [])

    const isZoneOrAncestorHall = React.useCallback((zoneId: string | null | undefined, breadcrumb: string[] = []): boolean => {
        for (const b of breadcrumb) {
            const bUpper = (b || '').trim().toUpperCase()
            if (
                bUpper.startsWith('SẢNH') ||
                bUpper.startsWith('SÀNH') ||
                bUpper.startsWith('SANH') ||
                bUpper.includes('SẢNH') ||
                bUpper.includes('SÀNH')
            ) return true
        }

        let currId = zoneId
        const seen = new Set<string>()
        while (currId && !seen.has(currId)) {
            seen.add(currId)
            const z = zoneMap.get(currId)
            if (!z) break
            if (isHallZone(z)) return true
            currId = z.parent_id
        }
        return false
    }, [zoneMap, isHallZone])

    const getAllDescendantIds = React.useCallback((zone: Zone & { children: Zone[] }): string[] => {
        let ids: string[] = []
        zone.children.forEach(child => {
            ids.push(child.id)
            ids = ids.concat(getAllDescendantIds(child as any))
        })
        return ids
    }, [])

    function renderZone(
        zone: Zone & { children: Zone[], positions: PositionWithZone[] },
        depth: number = 0,
        breadcrumb: string[] = []
    ): React.ReactNode {
        const layout = layouts[zone.id]
        const isCollapsed = collapsedZones.has(zone.id)
        const hasChildren = zone.children.length > 0
        const hasPositions = zone.positions.length > 0
        const positionColumns = layout?.position_columns ?? 10
        const cellWidth = layout?.cell_width ?? 0
        const cellHeight = layout?.cell_height ?? 0
        const childLayout = layout?.child_layout ?? 'vertical'
        const childColumns = layout?.child_columns ?? 0
        const childWidth = layout?.child_width ?? 0
        const collapsible = layout?.collapsible ?? true
        let displayType = layout?.display_type ?? 'auto'

        // Force Root Zones (Warehouses) to ALWAYS show, overriding user's 'hidden' layout settings
        // because we want Warehouses to wrap their children in the Map view now.
        if (depth === 0 && displayType === 'hidden') {
            displayType = 'auto' // fallback to normal header wrapper
        }

        const currentBreadcrumb = [...breadcrumb, zone.name]

        // Handle hidden/ghost logic for design mode
        if (displayType === 'hidden') {
            if (!isDesignMode) {
                return (
                    <div key={zone.id} className="contents">
                        {hasPositions && (
                            <div className="grid mb-4" style={{
                                gridTemplateColumns: cellWidth > 0
                                    ? `repeat(${positionColumns}, ${cellWidth}px)`
                                    : `repeat(${positionColumns}, minmax(0, 1fr))`,
                                gap: `${layout?.layout_gap ?? 16}px`
                            }}>
                                {zone.positions.map(pos => renderStatusCell(pos, cellHeight, layout))}
                            </div>
                        )}
                        {zone.children.map(child => renderZone(child as any, depth, currentBreadcrumb))}
                    </div>
                )
            }
            // In Design Mode, show a subtle ghost container
            return (
                <div key={zone.id} className="border-2 border-dashed border-slate-200 dark:border-slate-800 p-2 bg-slate-50/10 mb-4">
                    <div className="flex items-center justify-between mb-2 px-2">
                        <span className="text-[10px] font-bold text-slate-400 uppercase">ẨN • {zone.name}</span>
                        <button onClick={() => onConfigureZone?.(zone)} className="p-1 bg-slate-200 dark:bg-slate-800 rounded-sm text-slate-500 hover:text-indigo-500 transition-colors">
                            <Settings size={12} />
                        </button>
                    </div>
                    {hasPositions && (
                        <div className="grid mb-2" style={{
                            gridTemplateColumns: cellWidth > 0
                                ? `repeat(${positionColumns}, ${cellWidth}px)`
                                : `repeat(${positionColumns}, minmax(0, 1fr))`,
                            gap: `${layout?.layout_gap ?? 4}px`
                        }}>
                            {zone.positions.map(pos => renderStatusCell(pos, cellHeight, layout))}
                        </div>
                    )}
                    {zone.children.map(child => renderZone(child as any, depth + 1, currentBreadcrumb))}
                </div>
            )
        }

        const effectiveDisplayType = displayType === 'auto'
            ? (hasPositions && !hasChildren ? 'grid' : 'header')
            : displayType

        const totalPos = countAllPositions(zone)

        if (effectiveDisplayType === 'grouped') {
            return renderGroupedZone(zone, depth, currentBreadcrumb)
        }

        return (
            <div key={zone.id} className={`group mb-4 ${depth === 0 ? 'bg-white dark:bg-slate-900 shadow-sm border border-slate-100 dark:border-slate-800' : ''} overflow-hidden`}>
                {/* Status Header */}
                {(effectiveDisplayType !== 'hidden') && (
                    <div
                        className={`flex items-center justify-between px-4 py-3 transition-colors ${effectiveDisplayType === 'grid' || effectiveDisplayType === 'section'
                            ? 'bg-slate-50/50 dark:bg-slate-800/30'
                            : ''
                            }`}
                        onClick={() => collapsible && onToggleCollapse(zone.id)}
                    >
                        <div className="flex items-center gap-3">
                            <div className={`w-1.5 h-6 rounded-full ${depth === 0 ? 'bg-indigo-500' : 'bg-slate-300 dark:bg-slate-700'}`}></div>
                            <div>
                                <div className="flex items-center gap-2">
                                    <h3 className={`font-bold tracking-tight ${depth === 0 ? 'text-slate-800 dark:text-white' : 'text-slate-600 dark:text-slate-300 text-sm'}`}>
                                        {effectiveDisplayType === 'grid' || effectiveDisplayType === 'section' ? currentBreadcrumb.join(' / ') : zone.name}
                                    </h3>
                                    {depth > 0 && (
                                        isZoneOrAncestorHall(zone.id, currentBreadcrumb) ? (
                                            <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/50 shrink-0">
                                                SẢNH
                                            </span>
                                        ) : (
                                            <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-200 dark:border-slate-700 shrink-0">
                                                LÔ KỆ
                                            </span>
                                        )
                                    )}
                                </div>
                                <div className="flex items-center gap-2 mt-0.5">
                                    <span className="text-[10px] items-center flex gap-1 font-bold text-slate-400 bg-slate-100 dark:bg-slate-800/50 px-1.5 py-0.5 rounded">
                                        <BarChart3 size={10} /> {totalPos} VỊ TRÍ
                                    </span>
                                </div>
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            {/* Nút xem Toàn cảnh kho */}
                            {depth === 0 && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation()
                                        setFullscreenZoneId(zone.id)
                                    }}
                                    className="flex items-center gap-1 px-2.5 py-1 text-[10px] sm:text-xs font-bold rounded-md bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-xs"
                                    title="Mở cửa sổ toàn cảnh kho này"
                                >
                                    <Maximize2 size={12} />
                                    <span>Toàn cảnh</span>
                                </button>
                            )}

                            {/* Nút bấm Gập/Mở cục bộ */}
                            {depth === 0 && onUpdateCollapsedWarehouses && (
                                <div className="flex items-center gap-1 mr-2 bg-indigo-50/50 dark:bg-indigo-900/20 p-0.5 rounded-md border border-indigo-100 dark:border-indigo-800/50">
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            const descendantIds = getAllDescendantIds(zone as any)
                                            onUpdateCollapsedWarehouses(prev => {
                                                const next = new Set(prev)
                                                next.delete(zone.id)
                                                descendantIds.forEach(id => next.add(id))
                                                return next
                                            })
                                        }}
                                        className="px-2 py-1 text-[10px] sm:text-xs rounded bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors border border-indigo-100 dark:border-indigo-800"
                                        title="Bung Dãy/Sảnh (Giấu Vị trí)"
                                    >
                                        Mở Dãy
                                    </button>
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            const descendantIds = getAllDescendantIds(zone as any)
                                            onUpdateCollapsedWarehouses(prev => {
                                                const next = new Set(prev)
                                                next.delete(zone.id)
                                                descendantIds.forEach(id => next.delete(id))
                                                return next
                                            })
                                        }}
                                        className="px-2 py-1 text-[10px] sm:text-xs rounded bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors border border-indigo-100 dark:border-indigo-800"
                                        title="Mở bung toàn bộ lưới Vị trí"
                                    >
                                        Mở Hết
                                    </button>
                                    <div className="w-px h-3 bg-slate-200 dark:bg-slate-700 mx-0.5"></div>
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            onUpdateCollapsedWarehouses(prev => {
                                                const next = new Set(prev)
                                                next.add(zone.id)
                                                return next
                                            })
                                        }}
                                        className="px-2 py-1 text-[10px] sm:text-xs rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                                        title="Gập gọn Kho này lại"
                                    >
                                        Thu Gọn
                                    </button>
                                </div>
                            )}

                            {isDesignMode && (
                                <button
                                    onClick={(e) => { e.stopPropagation(); onConfigureZone?.(zone); }}
                                    className="p-1.5 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-sm hover:bg-indigo-100 transition-all border border-indigo-100 dark:border-indigo-800"
                                >
                                    <Settings size={14} />
                                </button>
                            )}
                            {collapsible && (hasChildren || hasPositions) && (
                                <div className={`p-1 rounded-full transition-transform ${isCollapsed ? '' : 'rotate-90'}`}>
                                    <ChevronRight size={16} className="text-slate-300" />
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* Status Content */}
                {!isCollapsed && (
                    <div className={`${depth === 0 ? 'p-4' : 'pl-4 pt-1 pb-2'}`}>
                        {hasPositions && (
                            <div
                                className="grid mb-4"
                                style={{
                                    gridTemplateColumns: cellWidth > 0
                                        ? `repeat(${positionColumns}, ${cellWidth}px)`
                                        : `repeat(${positionColumns}, minmax(0, 1fr))`,
                                    gap: `${layout?.layout_gap ?? 4}px`
                                }}
                            >
                                {zone.positions.map(pos => renderStatusCell(pos, cellHeight, layout))}
                            </div>
                        )}
                        {hasChildren && (
                            <div
                                className={
                                    childLayout === 'horizontal'
                                        ? 'flex flex-wrap custom-scrollbar'
                                        : childLayout === 'grid'
                                            ? `grid`
                                            : 'flex flex-col'
                                }
                                style={{
                                    gap: `${layout?.layout_gap ?? 16}px`,
                                    ...(childLayout === 'grid' && childColumns > 0
                                        ? { gridTemplateColumns: `repeat(${childColumns}, minmax(0, 1fr))` }
                                        : childLayout === 'grid'
                                            ? { gridTemplateColumns: `repeat(auto-fill, minmax(280px, 1fr))` }
                                            : {})
                                }}
                            >
                                {zone.children.map(child => (
                                    <div
                                        key={child.id}
                                        className={childLayout === 'horizontal' ? 'flex-shrink-0' : ''}
                                        style={
                                            childLayout === 'horizontal'
                                                ? {
                                                    width: childWidth > 0 ? `${childWidth}px` : 'auto',
                                                    flexBasis: childWidth > 0 ? `${childWidth}px` : 'auto',
                                                    flexGrow: childWidth > 0 ? 0 : 1,
                                                }
                                                : undefined
                                        }
                                    >
                                        {renderZone(child as any, depth + 1, currentBreadcrumb)}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>
        )
    }

    function renderGroupedZone(
        zone: Zone & { children: Zone[], positions: PositionWithZone[] },
        depth: number,
        breadcrumb: string[]
    ): React.ReactNode {
        const allPositions = getAllPositions(zone)
        // Removed early return allowing empty grouped zones to render
        // if (allPositions.length === 0) return null

        const occupiedCount = allPositions.filter(p => occupiedIds.has(p.id)).length
        const totalCount = allPositions.length

        const isCollapsed = collapsedZones.has(zone.id)
        const layout = layouts[zone.id]
        const collapsible = layout?.collapsible ?? true
        const cellWidth = layout?.cell_width ?? 0
        const cellHeight = layout?.cell_height ?? 0
        const containerHeight = layout?.container_height ?? 0

        // Use zone code as title if available, otherwise use last part of name
        // If use_full_title is enabled, use full name
        const compactTitle = layout?.use_full_title ? zone.name : (zone.code || zone.name)

        return (
            <div
                key={zone.id}
                className={`mb-3 pt-0.5 px-3 pb-3 bg-slate-50/50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 shadow-sm transition-all group overflow-hidden`}
                style={{
                    width: cellWidth > 0 ? `${cellWidth}px` : '100%',
                    height: containerHeight > 0 ? `${containerHeight}px` : 'auto',
                }}
            >
                {/* Header Info */}
                <div
                    className={`flex items-center justify-between mb-2 ${totalCount > 0 ? 'cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700/50' : ''} select-none -mx-1 px-1 transition-colors`}
                    onClick={() => {
                        if (totalCount > 0) setViewingZone({ zone, allPositions })
                    }}
                >
                    <div className="flex items-center gap-2">
                        <span className="text-[11px] font-black text-slate-800 dark:text-slate-200 uppercase tracking-tight">
                            {compactTitle}
                        </span>
                        {isZoneOrAncestorHall(zone.id, breadcrumb) || isHallZone(zone) ? (
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/50 shrink-0">
                                SẢNH
                            </span>
                        ) : (
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-200 dark:border-slate-700 shrink-0">
                                LÔ KỆ
                            </span>
                        )}
                        {isDesignMode && (
                            <button
                                onClick={(e) => { e.stopPropagation(); onConfigureZone?.(zone); }}
                                className="p-1 opacity-0 group-hover:opacity-100 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 hover:scale-110 transition-all border border-indigo-100 dark:border-indigo-800"
                            >
                                <Settings size={12} />
                            </button>
                        )}
                    </div>

                    <div className="flex items-center gap-3">
                        <span className="text-[10px] font-mono font-bold text-slate-500 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 px-1.5 py-0.5 shadow-sm">
                            {occupiedCount}/{totalCount}
                        </span>
                    </div>
                </div>

                {/* Status Fragments */}
                {!isCollapsed && (
                    <div
                        className="flex"
                        style={{
                            height: cellHeight > 0 ? `${cellHeight}px` : '6px',
                            gap: `${Math.max(1, (layout?.layout_gap ?? 16) / 8)}px`
                        }}
                    >
                        {allPositions.map(pos => {
                            const isOccupied = occupiedIds.has(pos.id)
                            const lotDetail = pos.lot_id ? lotInfo[pos.lot_id] : null

                            let segmentColor = 'bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600'
                            let customDynamicColor = {}
                            if (isOccupied) {
                                const pColor = lotDetail?.items?.find((item: any) => item.product_color)?.product_color;
                                if (pColor) {
                                    segmentColor = '';
                                    customDynamicColor = getProductColorStyle(pColor);
                                } else {
                                    segmentColor = '';
                                    customDynamicColor = { backgroundColor: '#5c4033' }; // Dark brown
                                }
                            }

                            return (
                                <div
                                    key={pos.id}
                                    style={customDynamicColor}
                                    className={`flex-1 h-full relative group/seg ${segmentColor} transition-colors hover:brightness-110 ${lotDetail ? 'cursor-pointer' : 'cursor-default'}`}
                                    onClick={(e) => {
                                        if (lotDetail && onViewDetails) {
                                            e.stopPropagation()
                                            onViewDetails(pos.lot_id!)
                                        }
                                    }}
                                >
                                </div>
                            )
                        })}
                    </div>
                )}
            </div>
        )
    }

    function getAllPositions(zone: any): PositionWithZone[] {
        let result = [...zone.positions]
        zone.children.forEach((c: any) => {
            result = [...result, ...getAllPositions(c)]
        })
        return result
    }

    function renderStatusCell(pos: PositionWithZone, cellHeight: number, layout: any): React.ReactNode {
        const isOccupied = occupiedIds.has(pos.id)
        const lotDetail = pos.lot_id ? lotInfo[pos.lot_id] : null

        return (
            <MemoizedStatusCell
                key={pos.id}
                pos={pos}
                cellHeight={cellHeight}
                cellWidth={layout?.cell_width ?? 0}
                isOccupied={isOccupied}
                lotDetail={lotDetail}
                displayInternalInfo={displayInternalInfo}
                onViewDetails={onViewDetails}
            />
        )
    }

    function countAllPositions(zone: any): number {
        let count = zone.positions.length
        zone.children.forEach((c: any) => count += countAllPositions(c))
        return count
    }

    if (zoneTree.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-24 text-slate-300">
                <Layout size={64} strokeWidth={1} className="mb-4 opacity-20" />
                <p className="text-lg font-medium">Chưa có dữ liệu sơ đồ kho</p>
                <p className="text-sm opacity-60 mt-1">Vui lòng thiết lập Zone và Vị trí trước.</p>
            </div>
        )
    }

    // Compact mode: group by parent zones (Dãy/Sảnh), children shown horizontally
    // Collect groups: { parentZone, breadcrumb, children: [{ zone, positions }] }
    interface CompactGroup {
        parent: Zone & { children: any[], positions: PositionWithZone[] }
        breadcrumb: string[]
        leafChildren: Array<{ zone: any, positions: PositionWithZone[] }>
    }

    function collectCompactGroups(node: any, breadcrumb: string[] = []): CompactGroup[] {
        const childrenWithPositions = node.children.filter((c: any) => countAllPositions(c) > 0)

        if (childrenWithPositions.length === 0) {
            // No children with positions - check if this node has direct positions
            if (node.positions.length > 0) {
                return [{ parent: node, breadcrumb, leafChildren: [{ zone: node, positions: node.positions }] }]
            }
            return []
        }

        // Check if children's grandchildren have THEIR OWN children with positions
        // If yes → need to recurse deeper (we're too high in the tree)
        // If no → THIS node is the group parent, children become columns
        const childrenHaveDeepDescendants = childrenWithPositions.some((c: any) =>
            c.children.some((gc: any) =>
                gc.children.length > 0 && gc.children.some((ggc: any) => countAllPositions(ggc) > 0)
            )
        )

        const currentBreadcrumb = [...breadcrumb, node.name]

        if (childrenHaveDeepDescendants) {
            // Recurse: we're too high (e.g. at Kho level, need to go to Dãy level)
            const groups: CompactGroup[] = []
            for (const child of node.children) {
                // When recursing, pass the name of this node as part of breadcrumb
                groups.push(...collectCompactGroups(child, currentBreadcrumb))
            }
            return groups
        }

        // This node is the group parent (Dãy/Sảnh), children (Ô) become columns
        return [{
            parent: node,
            breadcrumb, // The breadcrumb up to THIS node
            leafChildren: childrenWithPositions.map((c: any) => ({
                zone: c,
                positions: getAllPositions(c)
            }))
        }]
    }

    if (isCompactMode) {
        // Collect grouped structure from all roots
        let allGroups: CompactGroup[] = []
        for (const root of zoneTree) {
            allGroups = [...allGroups, ...collectCompactGroups(root)]
        }

        // Group the groups by Warehouse (the first element of breadcrumb, or parent.name if breadcrumb empty)
        const groupsByWarehouse = new Map<string, CompactGroup[]>()
        allGroups.forEach(g => {
            const whName = g.breadcrumb.length > 0 ? g.breadcrumb[0] : g.parent.name
            if (!groupsByWarehouse.has(whName)) groupsByWarehouse.set(whName, [])
            groupsByWarehouse.get(whName)!.push(g)
        })

        const toggleWarehouse = (whName: string) => {
            const next = new Set(collapsedWarehouses)
            if (next.has(whName)) next.delete(whName)
            else next.add(whName)
            setCollapsedWarehouses(next)
        }

        const computeWarehouseStats = (groups: CompactGroup[]) => {
            let whTotalPos = 0
            let whOccupied = 0
            let whOfficialTotal = 0
            let whOfficialOccupied = 0
            let whHallTotal = 0
            let whHallOccupied = 0

            groups.forEach(group => {
                const gTotal = group.leafChildren.reduce((sum, c) => sum + c.positions.length, 0)
                const gOcc = group.leafChildren.reduce((sum, c) => sum + c.positions.filter(p => occupiedIds.has(p.id)).length, 0)
                const isGroupHall = isHallZone(group.parent) || isZoneOrAncestorHall(group.parent.id, group.breadcrumb)

                whTotalPos += gTotal
                whOccupied += gOcc
                if (isGroupHall) {
                    whHallTotal += gTotal
                    whHallOccupied += gOcc
                } else {
                    whOfficialTotal += gTotal
                    whOfficialOccupied += gOcc
                }
            })

            return { whTotalPos, whOccupied, whOfficialTotal, whOfficialOccupied, whHallTotal, whHallOccupied }
        }

        const renderCompactGroups = (groups: CompactGroup[], containerClassName = 'space-y-3 pl-2 border-l-2 border-slate-100 dark:border-slate-800 ml-5') => (
            <div className={containerClassName}>
                {groups.map(group => {
                    const groupTotalPos = group.leafChildren.reduce((sum, c) => sum + c.positions.length, 0)
                    const groupOccupied = group.leafChildren.reduce((sum, c) => sum + c.positions.filter(p => occupiedIds.has(p.id)).length, 0)
                    const groupPercent = groupTotalPos > 0 ? (groupOccupied / groupTotalPos) * 100 : 0

                    const isHall = isHallZone(group.parent) || isZoneOrAncestorHall(group.parent.id, group.breadcrumb)

                    const relativePath = group.breadcrumb.length > 1
                        ? group.breadcrumb.slice(1).join(' / ')
                        : ''

                    const displayTitle = relativePath
                        ? `${relativePath} / ${group.parent.name}`
                        : group.parent.name

                    return (
                        <div key={group.parent.id} className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-sm overflow-hidden rounded-md">
                            {/* Group Header (Dãy/Sảnh) */}
                            <div className="flex items-center justify-between px-3 py-1.5 bg-slate-50 dark:bg-slate-800/30 border-b border-slate-100 dark:border-slate-800">
                                <div className="flex items-center gap-2 min-w-0">
                                    <div className={`w-1 h-3 rounded-full shrink-0 ${isHall ? 'bg-amber-400' : 'bg-indigo-500'}`}></div>
                                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-tight truncate">
                                        {displayTitle}
                                    </span>
                                    {isHall ? (
                                        <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/50 shrink-0">
                                            SẢNH
                                        </span>
                                    ) : (
                                        <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-200 dark:border-slate-700 shrink-0">
                                            LÔ KỆ
                                        </span>
                                    )}
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-[9px] font-mono font-bold text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.5 border border-slate-100 dark:border-slate-700 rounded-sm">
                                        {groupOccupied}/{groupTotalPos}
                                    </span>
                                    <span className="text-[9px] font-bold" style={{ color: groupPercent > 80 ? '#ef4444' : groupPercent > 50 ? '#f59e0b' : '#22c55e' }}>
                                        {groupPercent.toFixed(0)}%
                                    </span>
                                </div>
                            </div>

                            {/* Children as columns - each Ô is a column, layout depends on is_hall */}
                            <div className="flex items-start w-full overflow-hidden">
                                {group.leafChildren.map(({ zone: childZone, positions: childPositions }) => {
                                    const childTotal = childPositions.length

                                    return (
                                        <div
                                            key={childZone.id}
                                            className="flex-1 min-w-0 border-r last:border-r-0 border-slate-100 dark:border-slate-800 hover:bg-slate-50/50 dark:hover:bg-slate-800/20 transition-colors cursor-pointer"
                                            onClick={() => {
                                                if (childTotal > 0) setViewingZone({ zone: childZone, allPositions: childPositions })
                                            }}
                                        >
                                            {/* Column Header - zone name */}
                                            <div className="text-center px-0.5 py-1 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40">
                                                <span className="text-[7px] font-bold text-slate-500 dark:text-slate-400 uppercase leading-none block truncate" title={childZone.name}>
                                                    {childZone.id.startsWith('v-bin-')
                                                        ? (childZone.code || childZone.name)
                                                        : (childZone.code || childZone.name).replace(/^Ô\s+/i, '')}
                                                </span>
                                            </div>

                                            {/* Positions: levels as rows, units as dots */}
                                            {isHall ? (
                                                /* Sảnh: horizontal bar filling full width */
                                                <div className="flex h-[12px] gap-[2px] mx-1 my-1.5 justify-center">
                                                    {childPositions.map(pos => {
                                                        const isOccupied = occupiedIds.has(pos.id)
                                                        const lotDetail = pos.lot_id ? lotInfo[pos.lot_id] : null
                                                        let dotColor = {}

                                                        if (isOccupied) {
                                                            const pColor = lotDetail?.items?.find((item: any) => item.product_color)?.product_color
                                                            dotColor = getProductColorStyle(pColor)
                                                        }

                                                        return (
                                                            <div
                                                                key={pos.id}
                                                                className={`flex-1 max-w-[12px] h-full rounded-[1px] ${isOccupied ? '' : 'bg-slate-200 dark:bg-slate-700'}`}
                                                                style={dotColor}
                                                                title={(() => {
                                                                    if (!isOccupied || !lotDetail) return pos.code
                                                                    const prodName = getLotProductName(lotDetail, displayInternalInfo)
                                                                    return prodName ? `${pos.code} • ${prodName}` : pos.code
                                                                })()}
                                                            />
                                                        )
                                                    })}
                                                </div>
                                            ) : (
                                                /* Dãy (Reality mode): Each level is a row */
                                                <div className="flex flex-col-reverse gap-[2px] py-1 px-[2px]">
                                                    {(() => {
                                                        const posByLevel = new Map<string, typeof childPositions>()
                                                        childPositions.forEach(p => {
                                                            const zid = p.zone_id || 'unknown'
                                                            if (!posByLevel.has(zid)) posByLevel.set(zid, [])
                                                            posByLevel.get(zid)!.push(p)
                                                        })

                                                        const levelIds = Array.from(posByLevel.keys()).sort((a, b) => {
                                                            const za = zones.find(z => z.id === a)
                                                            const zb = zones.find(z => z.id === b)
                                                            if (!za || !zb) return 0
                                                            return (za.display_order ?? 0) - (zb.display_order ?? 0)
                                                        })

                                                        return levelIds.map(lvlId => (
                                                            <div key={lvlId} className="flex gap-[2px] w-full px-[1px]">
                                                                {posByLevel.get(lvlId)!.sort((a, b) => (a.code || '').localeCompare(b.code || '', undefined, { numeric: true })).map(pos => {
                                                                    const isOccupied = occupiedIds.has(pos.id)
                                                                    const lotDetail = pos.lot_id ? lotInfo[pos.lot_id] : null
                                                                    const lvlSuggestion = suggestionsByLevel.get(lvlId)
                                                                    const canSuggestThisEmptyPos = !isOccupied && lvlSuggestion && lvlSuggestion.candidateLots.length > 0
                                                                    let dotColor = {}

                                                                    if (isOccupied) {
                                                                        const pColor = lotDetail?.items?.find((item: any) => item.product_color)?.product_color
                                                                        dotColor = getProductColorStyle(pColor)
                                                                    }

                                                                    const prodName = isOccupied && lotDetail ? getLotProductName(lotDetail, displayInternalInfo) : ''
                                                                    const slotTitle = isOccupied && lotDetail
                                                                        ? (prodName ? `${pos.code} • ${prodName}` : pos.code)
                                                                        : canSuggestThisEmptyPos
                                                                            ? `${pos.code} (Trống) • 💡 Gợi ý đưa vào: ${lvlSuggestion.dominantProduct.internalName || lvlSuggestion.dominantProduct.productName} (${lvlSuggestion.candidateLots.length} lô cùng loại)`
                                                                            : pos.code

                                                                    return (
                                                                        <div
                                                                            key={pos.id}
                                                                            className={`flex-1 min-w-[6px] max-w-[12px] h-[12px] rounded-[1px] transition-all ${
                                                                                isOccupied
                                                                                    ? ''
                                                                                    : canSuggestThisEmptyPos
                                                                                        ? 'border border-amber-400 dark:border-amber-500 bg-amber-50 dark:bg-amber-950/50 animate-pulse'
                                                                                        : 'bg-slate-200 dark:bg-slate-700'
                                                                            }`}
                                                                            style={dotColor}
                                                                            title={slotTitle}
                                                                        />
                                                                    )
                                                                })}
                                                            </div>
                                                        ))
                                                    })()}
                                                </div>
                                            )}
                                        </div>
                                    )
                                })}
                            </div>
                        </div>
                    )
                })}
            </div>
        )

        const fullscreenGroups = fullscreenCompactWarehouse ? groupsByWarehouse.get(fullscreenCompactWarehouse) || null : null
        const fullscreenStats = fullscreenGroups ? computeWarehouseStats(fullscreenGroups) : null

        return (
            <div className="animate-in fade-in duration-500 space-y-4 pb-10">
                {Array.from(groupsByWarehouse.entries()).map(([whName, groups]) => {
                    const isCollapsed = collapsedWarehouses.has(whName)
                    const { whTotalPos, whOccupied, whOfficialTotal, whOfficialOccupied, whHallTotal, whHallOccupied } = computeWarehouseStats(groups)

                    return (
                        <div key={whName} className="space-y-3">
                            {/* Warehouse Header Wrapper */}
                            <div
                                className="flex flex-col sm:flex-row sm:items-center justify-between px-4 py-2.5 bg-slate-100/90 dark:bg-slate-800/90 backdrop-blur-sm border border-slate-200 dark:border-slate-700 rounded-xl cursor-pointer hover:bg-slate-200/80 dark:hover:bg-slate-750 transition-colors group gap-2"
                                onClick={() => toggleWarehouse(whName)}
                            >
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <div className="flex items-center gap-2">
                                        <div className="p-1.5 bg-indigo-600 rounded-lg text-white shadow-xs">
                                            <Warehouse className="w-4 h-4" />
                                        </div>
                                        <span className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-wide">
                                            {whName}
                                        </span>
                                    </div>

                                    {/* Stats breakdown */}
                                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                                        <span>
                                            <strong className="text-slate-700 dark:text-slate-200 font-semibold">Tổng:</strong> {whTotalPos} ô / <span className="font-bold text-emerald-600 dark:text-emerald-400">{whOccupied} có hàng</span>
                                        </span>
                                        {whHallTotal > 0 && (
                                            <>
                                                <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">•</span>
                                                <span className="flex items-center gap-1">
                                                    <span>Lô kệ:</span>
                                                    <strong className="text-slate-700 dark:text-slate-200 font-semibold">{whOfficialTotal} ô</strong>
                                                    <span className="opacity-50">/</span>
                                                    <span className="font-bold text-emerald-600 dark:text-emerald-400">{whOfficialOccupied} có hàng</span>
                                                </span>
                                                <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">•</span>
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-300/40 font-medium">
                                                    <span className="font-bold text-amber-600 dark:text-amber-400">Sảnh:</span>
                                                    <strong className="font-semibold">{whHallTotal} ô</strong>
                                                    <span className="opacity-50">/</span>
                                                    <span className="font-bold">{whHallOccupied} có hàng</span>
                                                </span>
                                            </>
                                        )}
                                    </div>
                                </div>

                                <div className="flex items-center gap-2.5 self-end sm:self-auto">
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            setFullscreenCompactWarehouse(whName)
                                        }}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shadow-xs transition-colors"
                                        title={`Mở cửa sổ toàn cảnh ${whName}`}
                                    >
                                        <Maximize2 size={12} />
                                        <span>Toàn cảnh</span>
                                    </button>
                                    <span className="text-[10px] font-bold text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300 transition-colors">
                                        {groups.length} khu vực
                                    </span>
                                    {isCollapsed ? <ChevronRight className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                                </div>
                            </div>

                            {!isCollapsed && renderCompactGroups(groups)}
                        </div>
                    )
                })}

                {/* Modal Toàn Cảnh Kho (Compact Mode) */}
                {fullscreenCompactWarehouse && fullscreenGroups && fullscreenStats && (
                    <div className="fixed inset-0 z-[80] flex items-center justify-center p-2 sm:p-3 animate-in fade-in duration-150">
                        <div
                            className="absolute inset-0 bg-slate-900/70 backdrop-blur-xs"
                            onClick={() => setFullscreenCompactWarehouse(null)}
                        />
                        <div className="relative bg-white dark:bg-slate-900 rounded-xl shadow-2xl w-full h-full max-w-[98vw] max-h-[96vh] flex flex-col overflow-hidden border border-slate-200 dark:border-slate-700">
                            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <div className="flex items-center gap-2">
                                        <div className="p-1.5 bg-indigo-600 rounded-lg text-white">
                                            <Warehouse className="w-4 h-4" />
                                        </div>
                                        <h2 className="text-sm sm:text-base font-black text-slate-800 dark:text-white uppercase tracking-wide">
                                            {fullscreenCompactWarehouse}
                                        </h2>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                                        <span>
                                            <strong className="text-slate-700 dark:text-slate-200 font-semibold">Tổng:</strong> {fullscreenStats.whTotalPos} ô / <span className="font-bold text-emerald-600 dark:text-emerald-400">{fullscreenStats.whOccupied} có hàng</span> ({fullscreenStats.whTotalPos > 0 ? ((fullscreenStats.whOccupied / fullscreenStats.whTotalPos) * 100).toFixed(1) : '0.0'}%)
                                        </span>
                                        {fullscreenStats.whHallTotal > 0 && (
                                            <>
                                                <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">•</span>
                                                <span>
                                                    Lô kệ: <strong className="text-slate-700 dark:text-slate-200">{fullscreenStats.whOfficialTotal}</strong> / <span className="font-bold text-emerald-600 dark:text-emerald-400">{fullscreenStats.whOfficialOccupied}</span>
                                                </span>
                                                <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">•</span>
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-300/40 font-medium">
                                                    Sảnh: <strong>{fullscreenStats.whHallTotal}</strong> / <span className="font-bold">{fullscreenStats.whHallOccupied}</span>
                                                </span>
                                            </>
                                        )}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setFullscreenCompactWarehouse(null)}
                                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-200/80 hover:bg-slate-300/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors"
                                    title="Đóng toàn cảnh (Esc)"
                                >
                                    <X size={14} />
                                    <span>Đóng</span>
                                </button>
                            </div>
                            <div className="flex-1 overflow-auto p-3 bg-slate-50/50 dark:bg-slate-950/40 custom-scrollbar">
                                {renderCompactGroups(fullscreenGroups, 'space-y-2.5')}
                            </div>
                        </div>
                    </div>
                )}

                {viewingZone && (
                    <GroupedZoneDetailModal
                        zone={viewingZone.zone}
                        allPositions={viewingZone.allPositions}
                        zones={zones}
                        occupiedIds={occupiedIds}
                        lotInfo={lotInfo}
                        displayInternalInfo={displayInternalInfo}
                        suggestions={suggestions}
                        onMoveLot={onMoveLot}
                        onClose={() => setViewingZone(null)}
                    />
                )}
            </div>
        )
    }

    const fullscreenZone = fullscreenZoneId ? zoneTree.find(z => z.id === fullscreenZoneId) || null : null
    const countOccupiedPositions = (z: Zone & { children: Zone[], positions: PositionWithZone[] }): number => {
        let count = z.positions.filter(p => occupiedIds.has(p.id)).length
        z.children.forEach(c => count += countOccupiedPositions(c as any))
        return count
    }

    return (
        <div className="space-y-4 animate-in fade-in duration-500">
            {zoneTree.map(zone => renderZone(zone))}

            {/* Modal Toàn Cảnh Kho (Detailed Mode) */}
            {fullscreenZone && (() => {
                const fsTotal = countAllPositions(fullscreenZone)
                const fsOccupied = countOccupiedPositions(fullscreenZone)
                const fsLayout = layouts[fullscreenZone.id]
                const fsPositionColumns = fsLayout?.position_columns ?? 4
                const fsCellWidth = fsLayout?.cell_width ?? 0
                const fsCellHeight = fsLayout?.cell_height ?? 0
                const fsChildLayout = fsLayout?.child_layout || 'vertical'
                const fsChildColumns = fsLayout?.child_columns ?? 0
                const fsChildWidth = fsLayout?.child_width ?? 0

                return (
                    <div className="fixed inset-0 z-[80] flex items-center justify-center p-2 sm:p-3 animate-in fade-in duration-150">
                        <div
                            className="absolute inset-0 bg-slate-900/70 backdrop-blur-xs"
                            onClick={() => setFullscreenZoneId(null)}
                        />
                        <div className="relative bg-white dark:bg-slate-900 rounded-xl shadow-2xl w-full h-full max-w-[98vw] max-h-[96vh] flex flex-col overflow-hidden border border-slate-200 dark:border-slate-700">
                            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
                                <div className="flex flex-wrap items-center gap-3">
                                    <div className="flex items-center gap-2">
                                        <div className="p-1.5 bg-indigo-600 rounded-lg text-white">
                                            <Warehouse className="w-4 h-4" />
                                        </div>
                                        <h2 className="text-sm sm:text-base font-black text-slate-800 dark:text-white uppercase tracking-wide">
                                            {fullscreenZone.name}
                                        </h2>
                                    </div>
                                    <span className="text-xs text-slate-500 dark:text-slate-400">
                                        <strong className="text-slate-700 dark:text-slate-200">{fsTotal}</strong> vị trí •{' '}
                                        <span className="font-bold text-emerald-600 dark:text-emerald-400">{fsOccupied} đã đầy</span> •{' '}
                                        <span>{fsTotal - fsOccupied} trống</span> ({fsTotal > 0 ? ((fsOccupied / fsTotal) * 100).toFixed(1) : '0.0'}%)
                                    </span>
                                </div>
                                <div className="flex items-center gap-2">
                                    {onUpdateCollapsedWarehouses && (
                                        <div className="flex items-center gap-1 bg-indigo-50/70 dark:bg-indigo-900/20 p-0.5 rounded-md border border-indigo-100 dark:border-indigo-800/50">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const descendantIds = getAllDescendantIds(fullscreenZone as any)
                                                    onUpdateCollapsedWarehouses(prev => {
                                                        const next = new Set(prev)
                                                        next.delete(fullscreenZone.id)
                                                        descendantIds.forEach(id => next.add(id))
                                                        return next
                                                    })
                                                }}
                                                className="px-2 py-1 text-[11px] font-semibold rounded bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100"
                                            >
                                                Mở Dãy
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const descendantIds = getAllDescendantIds(fullscreenZone as any)
                                                    onUpdateCollapsedWarehouses(prev => {
                                                        const next = new Set(prev)
                                                        next.delete(fullscreenZone.id)
                                                        descendantIds.forEach(id => next.delete(id))
                                                        return next
                                                    })
                                                }}
                                                className="px-2 py-1 text-[11px] font-semibold rounded bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100"
                                            >
                                                Mở Hết
                                            </button>
                                        </div>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setFullscreenZoneId(null)}
                                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-200/80 hover:bg-slate-300/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors"
                                        title="Đóng toàn cảnh (Esc)"
                                    >
                                        <X size={14} />
                                        <span>Đóng</span>
                                    </button>
                                </div>
                            </div>
                            <div className="flex-1 overflow-auto p-3 bg-slate-50/40 dark:bg-slate-950/40 custom-scrollbar">
                                {fullscreenZone.positions.length > 0 && (
                                    <div
                                        className="grid mb-4"
                                        style={{
                                            gridTemplateColumns: fsCellWidth > 0
                                                ? `repeat(${fsPositionColumns}, ${fsCellWidth}px)`
                                                : `repeat(${fsPositionColumns}, minmax(0, 1fr))`,
                                            gap: `${fsLayout?.layout_gap ?? 4}px`
                                        }}
                                    >
                                        {fullscreenZone.positions.map((pos: PositionWithZone) => renderStatusCell(pos, fsCellHeight, fsLayout))}
                                    </div>
                                )}
                                {fullscreenZone.children.length > 0 && (
                                    <div
                                        className={
                                            fsChildLayout === 'horizontal'
                                                ? 'flex flex-wrap custom-scrollbar'
                                                : fsChildLayout === 'grid'
                                                    ? 'grid'
                                                    : 'flex flex-col'
                                        }
                                        style={{
                                            gap: `${fsLayout?.layout_gap ?? 16}px`,
                                            ...(fsChildLayout === 'grid' && fsChildColumns > 0
                                                ? { gridTemplateColumns: `repeat(${fsChildColumns}, minmax(0, 1fr))` }
                                                : fsChildLayout === 'grid'
                                                    ? { gridTemplateColumns: `repeat(auto-fill, minmax(280px, 1fr))` }
                                                    : {})
                                        }}
                                    >
                                        {fullscreenZone.children.map((child: Zone) => (
                                            <div
                                                key={child.id}
                                                className={fsChildLayout === 'horizontal' ? 'flex-shrink-0' : ''}
                                                style={
                                                    fsChildLayout === 'horizontal'
                                                        ? {
                                                            width: fsChildWidth > 0 ? `${fsChildWidth}px` : 'auto',
                                                            flexBasis: fsChildWidth > 0 ? `${fsChildWidth}px` : 'auto',
                                                            flexGrow: fsChildWidth > 0 ? 0 : 1,
                                                        }
                                                        : undefined
                                                }
                                            >
                                                {renderZone(child as any, 1, [fullscreenZone.name])}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )
            })()}

            {viewingZone && (
                <GroupedZoneDetailModal
                    zone={viewingZone.zone}
                    allPositions={viewingZone.allPositions}
                    zones={zones}
                    occupiedIds={occupiedIds}
                    lotInfo={lotInfo}
                    displayInternalInfo={displayInternalInfo}
                    suggestions={suggestions}
                    onMoveLot={onMoveLot}
                    onClose={() => setViewingZone(null)}
                />
            )}
        </div>
    )
}
