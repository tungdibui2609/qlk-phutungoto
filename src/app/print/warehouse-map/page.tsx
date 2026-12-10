'use client'

import React, { useEffect, useState, useMemo } from 'react'
import { useSearchParams, useRouter, usePathname } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import { Loader2, Printer, Download, Search, Check, ChevronDown, ChevronRight, MapPin, X, Settings as SettingsIcon, Layout, Monitor, Layers, Maximize2, Plus, Trash2, RefreshCw, Filter, LayoutGrid, Bookmark, Cloud } from 'lucide-react'
import { toJpeg } from 'html-to-image'
import { useCaptureReceipt } from '@/hooks/useCaptureReceipt'
import { usePrintCompanyInfo, CompanyInfo } from '@/hooks/usePrintCompanyInfo'
import { PrintHeader } from '@/components/print/PrintHeader'
import { EditableText } from '@/components/print/PrintHelpers'
import FlexibleZoneGrid from '@/components/warehouse/FlexibleZoneGrid'
import { Database } from '@/lib/database.types'
import { groupWarehouseData, parsePositionCodeFallback, sortPositionsByBinPriority, extractSubPosition, comparePositionsByBinAndLevel, formatShortPositionCode } from '@/lib/warehouseUtils'
import { exportWarehouseToExcel, exportWarehouseGridToExcel, exportWarehouseLobbyDetailToExcel, ExportWarehouseLobbyData, exportMarkedPositionsToExcel } from '@/lib/warehouseExcelExport'
import { advancedMatchSearch } from '@/lib/searchUtils'
import { FileSpreadsheet } from 'lucide-react'
import { useUnitConversion } from '@/hooks/useUnitConversion'
import { extractProductCategories } from '@/lib/productCategory'
import { canonicalizeUnit } from '@/lib/unitConversion'
import { buildVirtualZoneDetector } from '@/lib/warehouseFillRate'

type Position = Database['public']['Tables']['positions']['Row']
type Zone = Database['public']['Tables']['zones']['Row']
type ZoneLayout = Database['public']['Tables']['zone_layouts']['Row']

interface PositionWithZone extends Position {
    zone_id?: string | null
}

export default function WarehouseMapPrintPage() {
    const searchParams = useSearchParams()
    const router = useRouter()
    const pathname = usePathname()

    // --- Search Params ---
    const systemType = searchParams.get('systemType') || ''
    const selectedZoneId = searchParams.get('zoneId') || ''
    const categoryIdParam = searchParams.get('categoryId') || ''
    const searchTerm = searchParams.get('search') || ''
    const token = searchParams.get('token')
    const isSnapshot = searchParams.get('snapshot') === '1'
    const displayInternalCode = searchParams.get('internalCode') === 'true'
    const orientationParam = searchParams.get('orientation') as 'portrait' | 'landscape' | null
    const onlyMarkedParam = searchParams.get('onlyMarked') === 'true'

    // --- State: UI & Controls ---
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [showTable, setShowTable] = useState(false)
    const [occupancyFilter, setOccupancyFilter] = useState<'all' | 'occupied' | 'empty'>('all')
    const [selectedCategoryId, setSelectedCategoryId] = useState<string>(categoryIdParam)
    const [categories, setCategories] = useState<any[]>([])
    const [orientation, setOrientation] = useState<'portrait' | 'landscape'>(orientationParam || 'landscape')
    const [isSettingsOpen, setIsSettingsOpen] = useState(false)
    const [isExcelMenuOpen, setIsExcelMenuOpen] = useState(false)
    const [isZonePickerOpen, setIsZonePickerOpen] = useState(false)
    const [includeVirtualZones, setIncludeVirtualZones] = useState(false)
    const [zoneSearchTerm, setZoneSearchTerm] = useState('')
    const [expandedZoneIds, setExpandedZoneIds] = useState<Set<string>>(new Set())
    const [isGrouped, setIsGrouped] = useState(true)
    const [isEmptyMap, setIsEmptyMap] = useState(false)
    const [onlyShowChecked, setOnlyShowChecked] = useState(false)
    const [onlyMarked, setOnlyMarked] = useState(onlyMarkedParam)
    const [markedPositionIds, setMarkedPositionIds] = useState<Set<string>>(new Set())
    const [markedNotes, setMarkedNotes] = useState<Record<string, string>>({})
    const [positionNotes, setPositionNotes] = useState<Record<string, string>>({})
    const [lockedPositionIds, setLockedPositionIds] = useState<Set<string>>(new Set())
    const [localSearchTerm, setLocalSearchTerm] = useState(searchTerm)

    // Load marked position IDs from localStorage
    useEffect(() => {
        if (typeof window === 'undefined' || !systemType) return
        try {
            const storageKey = `warehouse_marked_positions_${systemType}`
            const raw = localStorage.getItem(storageKey)
            if (raw) {
                const parsed = JSON.parse(raw)
                if (Array.isArray(parsed)) {
                    setMarkedPositionIds(new Set(parsed))
                    setMarkedNotes({})
                } else if (parsed && typeof parsed === 'object') {
                    if (Array.isArray(parsed.ids)) {
                        setMarkedPositionIds(new Set(parsed.ids))
                        setMarkedNotes(parsed.notes || {})
                    } else {
                        const ids = new Set<string>()
                        const notes: Record<string, string> = {}
                        Object.entries(parsed).forEach(([id, val]) => {
                            ids.add(id)
                            if (typeof val === 'string') notes[id] = val
                            else if (val && typeof val === 'object' && 'note' in val) notes[id] = (val as any).note || ''
                        })
                        setMarkedPositionIds(ids)
                        setMarkedNotes(notes)
                    }
                }
            }
        } catch (err) {
            console.error('Error loading marked positions in print page:', err)
        }

        try {
            const lockKey = `warehouse_locked_positions_${systemType}`
            const rawLock = localStorage.getItem(lockKey)
            if (rawLock) {
                const parsedLock = JSON.parse(rawLock)
                if (Array.isArray(parsedLock)) {
                    setLockedPositionIds(new Set(parsedLock))
                }
            }
        } catch (err) {
            console.error('Error loading locked positions in print page:', err)
        }

        try {
            const noteKey = `warehouse_position_notes_${systemType}`
            const rawNotes = localStorage.getItem(noteKey)
            if (rawNotes) {
                const parsedNotes = JSON.parse(rawNotes)
                if (parsedNotes && typeof parsedNotes === 'object' && !Array.isArray(parsedNotes)) {
                    setPositionNotes(parsedNotes)
                }
            }
        } catch (err) {
            console.error('Error loading position notes in print page:', err)
        }

        // Sync latest position notes from backend API
        fetch(`/api/warehouses/positions/note?systemCode=${encodeURIComponent(systemType)}`)
            .then(res => res.ok ? res.json() : null)
            .then(data => {
                if (data?.positionNotes && typeof data.positionNotes === 'object') {
                    setPositionNotes(data.positionNotes)
                }
            })
            .catch(err => console.warn('Could not sync position notes in print page:', err))
    }, [systemType])

    useEffect(() => {
        if (onlyMarkedParam) {
            setOnlyMarked(true)
            setEditReportTitle('SƠ ĐỒ VỊ TRÍ ĐÁNH DẤU KIỂM TRA')
        }
    }, [onlyMarkedParam])

    useEffect(() => {
        if (!systemType) return
        supabase.from('categories')
            .select('id, name')
            .eq('system_type', systemType)
            .order('name')
            .then(({ data }) => {
                if (data) setCategories(data)
            })
    }, [systemType])

    useEffect(() => {
        setSelectedCategoryId(categoryIdParam)
    }, [categoryIdParam])

    useEffect(() => {
        setLocalSearchTerm(searchTerm)
    }, [searchTerm])

    // --- State: Data ---
    const [positions, setPositions] = useState<PositionWithZone[]>([])
    const [zones, setZones] = useState<Zone[]>([])
    const [layouts, setLayouts] = useState<Record<string, ZoneLayout>>({})
    const [lotInfo, setLotInfo] = useState<Record<string, any>>({})
    const [occupiedIds, setOccupiedIds] = useState<Set<string>>(new Set())
    const [mergedZones, setMergedZones] = useState<Set<string>>(new Set())
    const [checkedZoneIds, setCheckedZoneIds] = useState<Set<string>>(new Set())
    const [pageBreakZoneIds, setPageBreakZoneIds] = useState<Set<string>>(new Set())
    
    // Editable titles (Moved from previous implementation)
    const [editReportTitle, setEditReportTitle] = useState('SƠ ĐỒ BỐ TRÍ KHO')
    const [signTitle1, setSignTitle1] = useState('Người Lập Biểu')
    const [signTitle2, setSignTitle2] = useState('Thủ Kho')
    const [signTitle3, setSignTitle3] = useState('Giám Đốc')
    const [signPerson1, setSignPerson1] = useState('')
    const [signPerson2, setSignPerson2] = useState('')
    const [signPerson3, setSignPerson3] = useState('')

    // --- State: Hierarchical Filters ---
    interface FilterRow {
        id: string;
        warehouseId: string | null;
        rowId: string | null;
        binId: string | null;
        levelId: string | null;
    }
    const [filterRows, setFilterRows] = useState<FilterRow[]>([{ id: Date.now().toString(), warehouseId: null, rowId: null, binId: null, levelId: null }])

    // --- State: Printing/Capture ---
    const [isDownloading, setIsDownloading] = useState(false)
    const { isCapturing, handleCapture, downloadTimer } = useCaptureReceipt({
        fileNamePrefix: `so-do-kho-${new Date().toISOString().split('T')[0]}`
    })
    const isSnapshotMode = isSnapshot || isCapturing

    // --- Hooks: Shared/External ---
    const { getBaseAmount: toBaseAmount, getBaseToKgRate } = useUnitConversion()
    
    // Process company info
    const cmpName = searchParams.get('cmp_name')
    const cmpAddress = searchParams.get('cmp_address')
    const cmpPhone = searchParams.get('cmp_phone')
    const cmpEmail = searchParams.get('cmp_email')
    const cmpLogo = searchParams.get('cmp_logo')
    const cmpShort = searchParams.get('cmp_short')

    const initialCompanyInfo = cmpName ? {
        name: cmpName, address: cmpAddress, phone: cmpPhone, email: cmpEmail, logo_url: cmpLogo, short_name: cmpShort, tax_code: null
    } : null

    const { companyInfo, logoSrc } = usePrintCompanyInfo({
        token,
        initialCompanyInfo,
        fallbackToProfile: !initialCompanyInfo
    })

    // --- Memo: Structural Data ---
    const isVirtualZoneId = useMemo(() => buildVirtualZoneDetector(zones), [zones])
    const hasVirtualZones = useMemo(() => zones.some(z => Boolean(z.is_virtual)), [zones])

    const effectiveZones = useMemo(() => {
        if (includeVirtualZones || !hasVirtualZones) return zones
        if (selectedZoneId && isVirtualZoneId(selectedZoneId)) return zones
        return zones.filter(z => !isVirtualZoneId(z.id))
    }, [zones, includeVirtualZones, hasVirtualZones, selectedZoneId, isVirtualZoneId])

    const effectivePositions = useMemo(() => {
        if (includeVirtualZones || !hasVirtualZones) return positions
        if (selectedZoneId && isVirtualZoneId(selectedZoneId)) return positions
        return positions.filter(p => !isVirtualZoneId(p.zone_id))
    }, [positions, includeVirtualZones, hasVirtualZones, selectedZoneId, isVirtualZoneId])

    const groupedData = useMemo(() => {
        if (!isGrouped) return { zones: effectiveZones, positions: effectivePositions }
        return groupWarehouseData(effectiveZones, effectivePositions)
    }, [isGrouped, effectiveZones, effectivePositions])

    const displayZones = groupedData.zones
    const displayPositions = groupedData.positions

    const descendantIdSet = useMemo(() => {
        if (!selectedZoneId) return null
        const parentToChildren = new Map<string, string[]>()
        displayZones.forEach(z => {
            if (z.parent_id) {
                const children = parentToChildren.get(z.parent_id) || []
                children.push(z.id)
                parentToChildren.set(z.parent_id, children)
            }
        })

        const ids = new Set<string>()
        const collect = (id: string) => {
            ids.add(id)
            const children = parentToChildren.get(id) || []
            children.forEach(collect)
        }
        collect(selectedZoneId)
        return ids
    }, [displayZones, selectedZoneId])

    const filteredPositions = useMemo(() => {
        let result = displayPositions

        if (lockedPositionIds.size > 0) {
            result = result.filter(p => !lockedPositionIds.has(p.id))
        }

        if (descendantIdSet) {
            result = result.filter(p => p.zone_id && descendantIdSet.has(p.zone_id))
        }

        if (occupancyFilter === 'occupied') {
            result = result.filter(p => occupiedIds.has(p.id))
        } else if (occupancyFilter === 'empty') {
            result = result.filter(p => !occupiedIds.has(p.id))
        }

        // --- Hierarchical Filtering (Multi-row Support) ---
        if (displayInternalCode) {
            const hasActiveFilters = filterRows.some(r => r.warehouseId || r.rowId || r.binId || r.levelId)
            
            if (hasActiveFilters) {
                const descendantCache = new Map<string, Set<string>>()
                const getDescendants = (pid: string) => {
                    if (descendantCache.has(pid)) return descendantCache.get(pid)!
                    const descendants = new Set<string>()
                    const collect = (id: string) => {
                        displayZones.forEach(z => {
                            if (z.parent_id === id) {
                                descendants.add(z.id)
                                collect(z.id)
                            }
                        })
                    }
                    collect(pid)
                    descendantCache.set(pid, descendants)
                    return descendants
                }

                result = result.filter(p => {
                    return filterRows.some(row => {
                        if (row.levelId) return p.zone_id === row.levelId
                        if (row.binId) {
                            const levelIds = displayZones.filter(z => z.parent_id === row.binId).map(z => z.id)
                            return p.zone_id === row.binId || (p.zone_id && levelIds.includes(p.zone_id))
                        }
                        if (row.rowId) {
                            const descendants = getDescendants(row.rowId)
                            return p.zone_id && descendants.has(p.zone_id)
                        }
                        if (row.warehouseId) {
                            const descendants = getDescendants(row.warehouseId)
                            return p.zone_id && descendants.has(p.zone_id)
                        }
                        return false
                    })
                })
            }
        }

        // --- Manual Zone Selection Filter ---
        if (onlyShowChecked && checkedZoneIds.size > 0) {
            const descendantCache = new Map<string, Set<string>>()
            const getDescendants = (pid: string) => {
                if (descendantCache.has(pid)) return descendantCache.get(pid)!
                const descendants = new Set<string>()
                const collect = (id: string) => {
                    displayZones.forEach(z => {
                        if (z.parent_id === id) {
                            descendants.add(z.id)
                            collect(z.id)
                        }
                    })
                }
                collect(pid)
                descendantCache.set(pid, descendants)
                return descendants
            }

            // A position is visible if it matches any checked zone or its descendants
            result = result.filter(p => {
                return Array.from(checkedZoneIds).some(checkedId => {
                    const descendants = getDescendants(checkedId)
                    return p.zone_id === checkedId || (p.zone_id && descendants.has(p.zone_id))
                })
            })
        }

        if (searchTerm) {
            const trimmed = searchTerm.trim()
            if (trimmed) {
                let finalSearchTerm = trimmed
                if (!trimmed.includes(';') && !trimmed.includes(',') && !trimmed.includes('&')) {
                    const words = trimmed.split(/\s+/)
                    const isAllCodes = words.every(w => /^[A-Z0-9\-_]{4,}$/i.test(w))
                    if (isAllCodes && words.length > 1) {
                        finalSearchTerm = words.join(';')
                    }
                }

                result = result.filter(p => {
                    const pLot = lotInfo[p.id] || (p.lot_id ? lotInfo[p.lot_id] : null)
                    const searchableVals: string[] = [p.code]

                    if (pLot) {
                        if (pLot.code) searchableVals.push(pLot.code)
                        if (pLot.batch_code) searchableVals.push(pLot.batch_code)
                        if (pLot.supplier_name) searchableVals.push(pLot.supplier_name)
                        if (pLot.qc_name) searchableVals.push(pLot.qc_name)
                        if (pLot.notes) searchableVals.push(pLot.notes)
                        if (pLot.tags && Array.isArray(pLot.tags)) {
                            pLot.tags.forEach((t: string) => searchableVals.push(t))
                        }

                        if (pLot.items && Array.isArray(pLot.items)) {
                            pLot.items.forEach((item: any) => {
                                if (item.product_name) searchableVals.push(item.product_name)
                                if (item.internal_name) searchableVals.push(item.internal_name)
                                if (item.sku) searchableVals.push(item.sku)
                                if (item.internal_code) searchableVals.push(item.internal_code)
                                if (item.aliases) searchableVals.push(item.aliases)
                                if (item.categoryNames && Array.isArray(item.categoryNames)) {
                                    item.categoryNames.forEach((cn: string) => searchableVals.push(cn))
                                }
                                if (item.tags && Array.isArray(item.tags)) {
                                    item.tags.forEach((t: string) => searchableVals.push(t))
                                }
                            })
                        }
                    }

                    return advancedMatchSearch(searchableVals, finalSearchTerm)
                })
            }
        }

        // --- Category Filter ---
        if (selectedCategoryId && selectedCategoryId !== 'all') {
            result = result.filter(p => {
                const pLot = lotInfo[p.id] || (p.lot_id ? lotInfo[p.lot_id] : {})
                if (!pLot || !pLot.items) return false
                return pLot.items.some((item: any) =>
                    item.primary_category_id === selectedCategoryId ||
                    (item.category_ids && item.category_ids.includes(selectedCategoryId))
                )
            })
        }

        // --- Hierarchical Sorting for Table View ---
        const zoneOrderMap = new Map<string, number>()
        const parentToChildren = new Map<string, any[]>()
        displayZones.forEach(z => {
            if (z.parent_id) {
                const list = parentToChildren.get(z.parent_id) || []
                list.push(z)
                parentToChildren.set(z.parent_id, list)
            }
        })

        let orderIdx = 0
        const visited = new Set<string>()
        const walk = (z: any) => {
            if (visited.has(z.id)) return
            visited.add(z.id)
            zoneOrderMap.set(z.id, orderIdx++)
            const children = (parentToChildren.get(z.id) || [])
                .sort((a, b) => {
                    const nameA = (a.code || a.name || '').toUpperCase()
                    const nameB = (b.code || b.name || '').toUpperCase()
                    const numA = parseInt(nameA.match(/\d+/)?.[0] || '0', 10)
                    const numB = parseInt(nameB.match(/\d+/)?.[0] || '0', 10)
                    if (numA !== numB) return numA - numB
                    const isSanhA = nameA.includes('SẢNH') || nameA.includes('SÀNH')
                    const isSanhB = nameB.includes('SẢNH') || nameB.includes('SÀNH')
                    if (isSanhA !== isSanhB) return isSanhA ? 1 : -1
                    return nameA.localeCompare(nameB, undefined, { numeric: true })
                })
            children.forEach(walk)
        }

        const zoneIdSet = new Set(displayZones.map(z => z.id))
        const roots = displayZones.filter(z => !z.parent_id || !zoneIdSet.has(z.parent_id))
            .sort((a, b) => {
                const nameA = (a.code || a.name || '').toUpperCase()
                const nameB = (b.code || b.name || '').toUpperCase()
                const numA = parseInt(nameA.match(/\d+/)?.[0] || '0', 10)
                const numB = parseInt(nameB.match(/\d+/)?.[0] || '0', 10)
                if (numA !== numB) return numA - numB
                const isSanhA = nameA.includes('SẢNH') || nameA.includes('SÀNH')
                const isSanhB = nameB.includes('SẢNH') || nameB.includes('SÀNH')
                if (isSanhA !== isSanhB) return isSanhA ? 1 : -1
                return nameA.localeCompare(nameB, undefined, { numeric: true })
            })
        roots.forEach(walk)

        // --- Marked Positions Filter ---
        if (onlyMarked) {
            result = result.filter(p => markedPositionIds.has(p.id))
        }

        // --- Locked Positions Filter (Loại bỏ vị trí đã bị khóa khỏi in ấn & xuất Excel) ---
        if (lockedPositionIds && lockedPositionIds.size > 0) {
            result = result.filter(p => !lockedPositionIds.has(p.id) && (!p.code || !lockedPositionIds.has(p.code)))
        }

        return [...result].sort((a, b) => {
            if (onlyMarked) {
                return comparePositionsByBinAndLevel(a, b)
            }
            const zoneIdxA = a.zone_id ? (zoneOrderMap.get(a.zone_id) ?? 99999) : 99999
            const zoneIdxB = b.zone_id ? (zoneOrderMap.get(b.zone_id) ?? 99999) : 99999
            if (zoneIdxA !== zoneIdxB) return zoneIdxA - zoneIdxB
            return comparePositionsByBinAndLevel(a, b)
        })
    }, [displayPositions, descendantIdSet, occupancyFilter, selectedCategoryId, searchTerm, occupiedIds, lotInfo, displayZones, onlyShowChecked, checkedZoneIds, displayInternalCode, filterRows, onlyMarked, markedPositionIds, lockedPositionIds])

    const filteredZones = useMemo(() => {
        let result = displayZones
        if (descendantIdSet) {
            result = result.filter(z => descendantIdSet.has(z.id))
        }

        // --- Marked Positions Filter (Preserve Ancestor Zones) ---
        if (onlyMarked) {
            const activeZoneIds = new Set<string>()
            filteredPositions.forEach(p => {
                if (p.zone_id) activeZoneIds.add(p.zone_id)
            })
            const ancestorZoneIds = new Set<string>()
            activeZoneIds.forEach(zid => {
                let curr: Zone | undefined = displayZones.find(z => z.id === zid)
                while (curr) {
                    ancestorZoneIds.add(curr.id)
                    const pId: string | null | undefined = curr.parent_id
                    curr = pId ? displayZones.find(z => z.id === pId) : undefined
                }
            })
            result = result.filter(z => ancestorZoneIds.has(z.id))
        }

        // --- Hierarchical Filtering for Zones (Multi-row Support) ---
        if (displayInternalCode) {
            const hasActiveFilters = filterRows.some(r => r.warehouseId || r.rowId || r.binId || r.levelId)
            
            if (hasActiveFilters) {
                const combinedZones = new Set<string>()
                filterRows.forEach(row => {
                    const targetId = row.levelId || row.binId || row.rowId || row.warehouseId
                    if (!targetId) return

                    let curr: any = displayZones.find(z => z.id === targetId)
                    while (curr) {
                        combinedZones.add(curr.id)
                        curr = displayZones.find(z => z.id === curr.parent_id)
                    }

                    const collect = (pid: string) => {
                        displayZones.forEach(z => {
                            if (z.parent_id === pid) {
                                combinedZones.add(z.id)
                                collect(z.id)
                            }
                        })
                    }
                    collect(targetId)
                })

                if (combinedZones.size > 0) {
                    result = result.filter(z => combinedZones.has(z.id))
                }
            }
        }

        // --- Manual Zone Selection Filter ---
        if (onlyShowChecked && checkedZoneIds.size > 0) {
            const visibleZones = new Set<string>()
            const descendantCache = new Map<string, Set<string>>()
            const getDescendants = (pid: string) => {
                if (descendantCache.has(pid)) return descendantCache.get(pid)!
                const descendants = new Set<string>()
                const collect = (id: string) => {
                    displayZones.forEach(z => {
                        if (z.parent_id === id) {
                            descendants.add(z.id)
                            collect(z.id)
                        }
                    })
                }
                collect(pid)
                descendantCache.set(pid, descendants)
                return descendants
            }

            Array.from(checkedZoneIds).forEach(checkedId => {
                visibleZones.add(checkedId)
                const descendants = getDescendants(checkedId)
                descendants.forEach(id => visibleZones.add(id))

                let curr = displayZones.find(z => z.id === checkedId)
                while (curr && curr.parent_id) {
                    const pId: string = curr.parent_id
                    visibleZones.add(pId)
                    curr = displayZones.find(z => z.id === pId)
                }
            })
            result = result.filter(z => visibleZones.has(z.id))
        }

        return result
    }, [displayZones, descendantIdSet, displayInternalCode, filterRows, onlyShowChecked, checkedZoneIds, onlyMarked, filteredPositions])

    // --- Handlers: Data Fetching ---
    async function fetchData() {
        if (!systemType) {
            setError("Thiếu tham số hệ thống (systemType)")
            setLoading(false)
            return
        }
        setLoading(true)
        setError(null)

        try {
            if (token) {
                await supabase.auth.setSession({ access_token: token, refresh_token: '' })
            }

            const fetchAll = async (table: string, filter?: (query: any) => any, select = '*', limit = 5000) => {
                let allRecs: any[] = []
                let from = 0
                while (true) {
                    let query = supabase.from(table as any).select(select).range(from, from + limit - 1)
                    if (filter) query = filter(query)
                    const { data, error } = await query
                    if (error) throw error
                    if (!data || data.length === 0) break
                    allRecs = [...allRecs, ...data]
                    if (data.length < limit) break
                    from += limit
                }
                if (['positions', 'zones', 'zone_layouts', 'lots'].includes(table)) {
                    const uniqueMap = new Map()
                    for (const item of allRecs) if (item.id) uniqueMap.set(item.id, item)
                    return Array.from(uniqueMap.values())
                } else if (table === 'zone_positions') {
                    const uniqueMap = new Map()
                    for (const item of allRecs) uniqueMap.set(`${item.zone_id}-${item.position_id}`, item)
                    return Array.from(uniqueMap.values())
                }
                return allRecs
            }

            const [posData, zoneData, zpData, layoutData, lotsData] = await Promise.all([
                fetchAll('positions', q => q.eq('system_type', systemType).order('code').order('id')),
                fetchAll('zones', q => q.eq('system_type', systemType).order('level').order('display_order').order('code').order('id')),
                fetchAll(
                    'zone_positions',
                    q => q.eq('positions.system_type', systemType).order('zone_id', { ascending: true }).order('position_id', { ascending: true }),
                    'zone_id, position_id, positions!inner(system_type)'
                ),
                fetchAll('zone_layouts', q => q.order('id')),
                fetchAll(
                    'lots',
                    q => q
                        .eq('system_code', systemType)
                        .not('status', 'in', '("exported","Archived","archived","Đã xuất hết cho công trình")')
                        .order('id'),
                    'id, code, status, quantity, batch_code, notes, inbound_date, created_at, daily_seq, peeling_date, packaging_date, raw_material_date, is_locked, system_code, production_code, product_id, suppliers(name), qc_info(name), products(id, name, unit, sku, internal_code, internal_name, aliases, weight_kg, category_id, categories(id, name), product_category_rel(category_id, is_primary, categories(id, name))), lot_items(id, product_id, quantity, unit, category_id, products(id, name, unit, sku, internal_code, internal_name, aliases, weight_kg, category_id, categories(id, name), product_category_rel(category_id, is_primary, categories(id, name)))), lot_tags(tag, lot_item_id)'
                )
            ])

            const zpLookup: Record<string, string> = {}
            zpData.forEach((zp: any) => { if (zp.position_id && zp.zone_id) zpLookup[zp.position_id] = zp.zone_id })

            const posWithZone: PositionWithZone[] = (posData as any[]).map(pos => ({ ...pos, zone_id: zpLookup[pos.id] || null }))
            const layoutsMap: Record<string, ZoneLayout> = {}
            layoutData.forEach((l: any) => { if (l.zone_id) layoutsMap[l.zone_id] = l })

            const lotInfoMap: Record<string, any> = {}
            const occupied = new Set<string>();

            (lotsData as any[]).forEach((l: any) => {
                const lotItems = l.lot_items || []
                const allTags = l.lot_tags || []
                let items: any[] = []
                let accumulatedTags: string[] = []

                if (lotItems.length > 0) {
                    items = lotItems.map((item: any) => {
                        const itemTags = allTags
                            .filter((t: any) => t.lot_item_id === item.id)
                            .map((t: any) => t.tag.replace(/@/g, item.products?.sku || ''))
                            .filter((t: string) => !t.startsWith('MERGED_FROM:') && !t.startsWith('MERGED_DATA:'))
                        accumulatedTags.push(...itemTags)
                        const catInfo = extractProductCategories(item.products, item.category_id)

                        return {
                            id: item.id,
                            product_id: item.product_id,
                            product_name: item.products?.name,
                            sku: item.products?.sku,
                            internal_code: item.products?.internal_code,
                            internal_name: item.products?.internal_name,
                            aliases: item.products?.aliases || '',
                            unit: item.unit || item.products?.unit,
                            base_unit: item.products?.unit,
                            quantity: item.quantity,
                            tags: itemTags,
                            categoryNames: catInfo.categoryNames,
                            category_ids: catInfo.categoryIds,
                            primary_category_id: catInfo.primary_category_id,
                            primary_category_name: catInfo.primary_category_name
                        }
                    })
                } else if (l.products) {
                    const itemTags = allTags
                        .map((t: any) => t.tag.replace(/@/g, l.products?.sku || ''))
                        .filter((t: string) => !t.startsWith('MERGED_FROM:') && !t.startsWith('MERGED_DATA:'))
                    accumulatedTags.push(...itemTags)
                    const catInfo = extractProductCategories(l.products)

                    items = [{
                        product_id: l.product_id,
                        product_name: l.products.name,
                        sku: l.products.sku,
                        internal_code: l.products.internal_code,
                        internal_name: l.products.internal_name,
                        aliases: l.products.aliases || '',
                        unit: l.products.unit,
                        base_unit: l.products.unit,
                        quantity: l.quantity,
                        tags: itemTags,
                        categoryNames: catInfo.categoryNames,
                        category_ids: catInfo.categoryIds,
                        primary_category_id: catInfo.primary_category_id,
                        primary_category_name: catInfo.primary_category_name
                    }]
                }
                lotInfoMap[l.id] = { ...l, items, tags: accumulatedTags, qc_name: l.qc_info?.name, supplier_name: l.suppliers?.name }
            })

            posWithZone.forEach(pos => {
                if (pos.lot_id && lotInfoMap[pos.lot_id]) {
                    const totalQty = lotInfoMap[pos.lot_id].items.reduce((sum: number, i: any) => sum + (i.quantity || 0), 0)
                    if (totalQty > 0) occupied.add(pos.id)
                }
            })

            setPositions(posWithZone)
            setZones(zoneData)
            setLayouts(layoutsMap)
            setLotInfo(lotInfoMap)
            setOccupiedIds(occupied)
        } catch (e: any) {
            console.error(e)
            setError(e.message || String(e))
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        fetchData()
    }, [systemType])

    // --- Sync URL params with local state ---
    useEffect(() => {
        if (displayInternalCode) {
            setIsEmptyMap(true)
            setSignTitle3('Sản Xuất')
        }
    }, [displayInternalCode])


    // --- Handlers: Printing & Export ---
    const handlePrint = () => window.print()
    const handleDownload = () => handleCapture(orientation === 'landscape', `so-do-kho-${new Date().toISOString().split('T')[0]}.jpg`)

    const handleOrientationChange = (o: 'portrait' | 'landscape') => {
        setOrientation(o)
        const params = new URLSearchParams(searchParams.toString())
        params.set('orientation', o)
        router.replace(`${pathname}?${params.toString()}`)
    }

    const handleZoneChange = (zoneId: string) => {
        const params = new URLSearchParams(searchParams.toString())
        if (zoneId) params.set('zoneId', zoneId)
        else params.delete('zoneId')
        router.push(`${pathname}?${params.toString()}`)
    }

    const handleTogglePageBreak = (zoneId: string) => {
        setPageBreakZoneIds(prev => {
            const next = new Set(prev)
            if (next.has(zoneId)) next.delete(zoneId)
            else next.add(zoneId)
            return next
        })
    }

    const handleToggleMergeZone = (zoneId: string) => {
        setMergedZones(prev => {
            const next = new Set(prev)
            if (next.has(zoneId)) next.delete(zoneId)
            else next.add(zoneId)
            return next
        })
    }

    const handleToggleCheckedZone = (zoneId: string, isChecked: boolean) => {
        setCheckedZoneIds(prev => {
            const next = new Set(prev)
            const toggleRecursive = (id: string, checked: boolean) => {
                if (checked) next.add(id)
                else next.delete(id)
                displayZones.filter(z => z.parent_id === id).forEach(z => toggleRecursive(z.id, checked))
            }
            toggleRecursive(zoneId, isChecked)
            return next
        })
    }

    // --- Handlers: Hierarchical Filters ---
    const addFilterRow = () => setFilterRows(prev => [...prev, { id: Date.now().toString(), warehouseId: null, rowId: null, binId: null, levelId: null }])
    const removeFilterRow = (id: string) => setFilterRows(prev => prev.length > 1 ? prev.filter(r => r.id !== id) : prev)
    const updateFilterRow = (id: string, updates: Partial<FilterRow>) => setFilterRows(prev => prev.map(r => r.id === id ? { ...r, ...updates } : r))

    // --- Handlers: Excel Exports ---
    const getZonePath = (zoneId: string, zoneMap: Record<string, Zone>) => {
        const path: Zone[] = []
        let currentId = zoneId
        while (currentId) {
            const z = zoneMap[currentId]
            if (!z) break
            path.unshift(z)
            currentId = z.parent_id || ''
        }
        return path
    }

    const handleExportExcelTable = async () => {
        const zoneMap = Object.fromEntries(zones.map(z => [z.id, z]))
        const excelPositions = filteredPositions.flatMap(p => {
            const lot = p.lot_id ? lotInfo[p.lot_id] : null
            const path = p.zone_id ? getZonePath(p.zone_id, zoneMap) : []
            const parsed = parsePositionCodeFallback(p.code)
            const warehouse = path[0]?.name || parsed?.warehouse || '-'
            const row = path[1]?.name || parsed?.row || '-'
            const bin = path[2]?.name || parsed?.bin || '-'
            const level = path[3]?.name || (path.length > 4 ? path[path.length - 1].name : (parsed?.level || '-'))
            const subPosition = extractSubPosition(p.code) || parsed?.subPosition || ''

            if (!lot) {
                const mapNote = !occupiedIds.has(p.id) ? (positionNotes[p.id] || '').trim() : ''
                return [{ code: p.code, warehouse, row, bin, level, subPosition, notes: mapNote, isMapPositionNote: Boolean(mapNote), inboundDate: null }]
            }
            return lot.items.map((item: any) => ({
                code: p.code, warehouse, row, bin, level, subPosition,
                inboundDate: lot.inbound_date || null,
                lotCode: lot.code, productName: displayInternalCode && item.internal_name ? item.internal_name : item.product_name,
                sku: item.sku || '',
                unit: item.unit, quantity: item.quantity,
                kgQuantity: getBaseToKgRate(item.product_id, item.base_unit) !== null ? toBaseAmount(item.product_id, item.unit, item.quantity, item.base_unit) * getBaseToKgRate(item.product_id, item.base_unit)! : null,
                tags: [item.tags?.join(', '), lot.batch_code ? `Lô: ${lot.batch_code}` : null].filter(Boolean).join(' | ') || '-',
                notes: lot.notes || ''
            }))
        })
        await exportWarehouseToExcel({ systemName: systemType || 'KHO', zoneName: displayZones.find(z => z.id === selectedZoneId)?.name, searchTerm: searchTerm, positions: excelPositions })
    }

    const handleExportExcelGrid = async (splitHalf = false) => {
        const grids: any[] = []
        const containerRegex = /D[ÃãYy]|S[ẢảÀà]nh|K[Ệệ]|KHU|S[Àà]NH|CH[Ũũ]|PH[Òò]NG/i;
        const potentialRoots = filteredZones.filter(z => containerRegex.test(z.name) || z.name.toUpperCase().includes('DÃY'));
        const roots = potentialRoots.length > 0 ? potentialRoots.filter(z => !potentialRoots.find(pz => pz.id === z.parent_id)) : filteredZones.filter(z => !z.parent_id || !filteredZones.find(pz => pz.id === z.parent_id));

        const getTopParentName = (zone: any): string => {
            let current = zone; let depth = 0;
            while (current.parent_id && depth < 10) {
                const parent = filteredZones.find(pz => pz.id === current.parent_id);
                if (!parent) break; current = parent; depth++;
            }
            return current.name;
        }

        const collectEmptyNotes = (posList: PositionWithZone[], includeLevel = false) => {
            const grouped = new Map<string, string[]>()
            const sorted = sortPositionsByBinPriority(posList)
            sorted.forEach(p => {
                if (p.lot_id || occupiedIds.has(p.id)) return
                const note = (positionNotes[p.id] || '').trim()
                if (!note) return
                const shortCode = formatShortPositionCode(p.code, includeLevel)
                const list = grouped.get(note) || []
                if (!list.includes(shortCode)) list.push(shortCode)
                grouped.set(note, list)
            })
            return Array.from(grouped.entries()).map(([note, codes]) => ({
                positions: codes.join('; '),
                note
            }))
        }

        roots.forEach(root => {
            const parentName = getTopParentName(root);
            const bins = filteredZones.filter(z => z.parent_id === root.id)
            if (bins.length === 0) {
                const items: any[] = []
                const sanhPositions: PositionWithZone[] = []
                const collect = (zoneId: string) => {
                    filteredPositions.filter(p => p.zone_id === zoneId).forEach(p => {
                        sanhPositions.push(p)
                        const lot = p.lot_id ? lotInfo[p.lot_id] : null
                        if (lot?.items) lot.items.forEach((it: any) => items.push({ productName: displayInternalCode && it.internal_name ? it.internal_name : it.product_name, sku: displayInternalCode && it.internal_code ? it.internal_code : it.sku, unit: it.unit, quantity: it.quantity, lotCode: lot.code, lotCodes: lot.code ? [lot.code] : [], batchCode: lot.batch_code, lotTags: it.tags }))
                    })
                    filteredZones.filter(z => z.parent_id === zoneId).forEach(child => collect(child.id))
                }
                collect(root.id)
                const notes = collectEmptyNotes(sanhPositions, false)
                if (items.length > 0 || notes.length > 0 || /S[ẢảÀà]nh/i.test(root.name)) grids.push({ name: root.name, parentName, bins: [], levels: [], cells: [{ binIndex: 0, levelIndex: 0, items, notes }] })
                return
            }
            bins.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
            const binNames = bins.map(b => b.name)
            const levelNamesSet = new Set<string>()
            bins.forEach(bin => {
                const subZones = filteredZones.filter(z => z.parent_id === bin.id)
                if (subZones.length > 0) subZones.forEach(lvl => levelNamesSet.add(lvl.name))
                else if (filteredPositions.some(p => p.zone_id === bin.id)) levelNamesSet.add('DỮ LIỆU')
            })
            const sortedLevels = Array.from(levelNamesSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
            const cells: any[] = []
            bins.forEach((bin, binIdx) => {
                if (mergedZones.has(bin.id) && sortedLevels.length > 0) {
                    const aggregated = new Map<string, any>()
                    const mergedPosList: PositionWithZone[] = []
                    const collect = (zoneId: string) => {
                        filteredPositions.filter(p => p.zone_id === zoneId).forEach(p => {
                            mergedPosList.push(p)
                            const lot = p.lot_id ? lotInfo[p.lot_id] : null
                            if (lot?.items) lot.items.forEach((it: any) => { 
                                const key = `${canonicalizeUnit(it.sku || it.product_id)}_${canonicalizeUnit(it.unit)}`;
                                const existing = aggregated.get(key); 
                                if (existing) {
                                    existing.quantity += (Number(it.quantity) || 0);
                                    if (lot.code && !existing.lotCodes.includes(lot.code)) {
                                        existing.lotCodes.push(lot.code);
                                    }
                                } else {
                                    aggregated.set(key, { 
                                        productName: displayInternalCode && it.internal_name ? it.internal_name : it.product_name, 
                                        sku: displayInternalCode && it.internal_code ? it.internal_code : it.sku, 
                                        unit: it.unit, 
                                        quantity: Number(it.quantity) || 0,
                                        lotCode: lot.code,
                                        lotCodes: lot.code ? [lot.code] : []
                                    });
                                }
                            })
                        })
                        filteredZones.filter(z => z.parent_id === zoneId).forEach(child => collect(child.id))
                    }
                    collect(bin.id)
                    const notes = collectEmptyNotes(mergedPosList, sortedLevels.length > 1)
                    cells.push({ binIndex: binIdx, levelIndex: 0, items: Array.from(aggregated.values()), notes, isMerged: true, rowSpan: sortedLevels.length })
                } else {
                    sortedLevels.forEach((lvlName, lvlIdx) => {
                        const levelZone = filteredZones.find(z => z.parent_id === bin.id && z.name === lvlName)
                        const aggregated = new Map<string, any>()
                        const targetZoneId = levelZone ? levelZone.id : (lvlName === 'DỮ LIỆU' ? bin.id : null)
                        const cellPositions = targetZoneId ? filteredPositions.filter(p => p.zone_id === targetZoneId) : []
                        cellPositions.forEach(p => { 
                            const lot = p.lot_id ? lotInfo[p.lot_id] : null; 
                            if (lot?.items) lot.items.forEach((it: any) => { 
                                const key = `${canonicalizeUnit(it.sku || it.product_id)}_${canonicalizeUnit(it.unit)}`;
                                const existing = aggregated.get(key); 
                                if (existing) {
                                    existing.quantity += (Number(it.quantity) || 0);
                                    if (lot.code && !existing.lotCodes.includes(lot.code)) {
                                        existing.lotCodes.push(lot.code);
                                    }
                                } else {
                                    aggregated.set(key, { 
                                        productName: displayInternalCode && it.internal_name ? it.internal_name : it.product_name, 
                                        sku: displayInternalCode && it.internal_code ? it.internal_code : it.sku, 
                                        unit: it.unit, 
                                        quantity: Number(it.quantity) || 0,
                                        lotCode: lot.code,
                                        lotCodes: lot.code ? [lot.code] : []
                                    });
                                }
                            }) 
                        })
                        const notes = collectEmptyNotes(cellPositions, false)
                        cells.push({ binIndex: binIdx, levelIndex: lvlIdx, items: Array.from(aggregated.values()), notes })
                    })
                }
            })
            grids.push({ name: root.name, parentName, bins: binNames, levels: sortedLevels, cells })
        })
        if (grids.length > 0) await exportWarehouseGridToExcel({ systemName: systemType || 'KHO', zoneName: displayZones.find(z => z.id === selectedZoneId)?.name, searchTerm, splitHalf, grids })
    }

    const handleExportExcelLobbyDetail = async () => {
        const sanhRegex = /S[ẢảÀà]nh|S[Àà]NH|Lobby/i;
        const lobbies = filteredZones.filter(z => sanhRegex.test(z.name));
        if (lobbies.length === 0) return alert("Không tìm thấy sảnh nào trong khu vực hiện tại.")
        const lobbyData = lobbies.map(lobby => {
            const layout = layouts[lobby.id]; const columns = layout?.position_columns || 8;
            const sortedPos = sortPositionsByBinPriority(filteredPositions.filter(p => p.zone_id === lobby.id));
            const excelPositions = sortedPos.map((p, idx) => ({
                x: idx % columns, y: Math.floor(idx / columns), code: p.code,
                note: (!p.lot_id && !occupiedIds.has(p.id)) ? (positionNotes[p.id] || '') : '',
                items: (p.lot_id ? lotInfo[p.lot_id] : null)?.items?.map((it: any) => ({ productName: displayInternalCode && it.internal_name ? it.internal_name : it.product_name, sku: displayInternalCode && it.internal_code ? it.internal_code : it.sku, unit: it.unit, quantity: it.quantity, lotCode: (p.lot_id ? lotInfo[p.lot_id] : null).code, batchCode: (p.lot_id ? lotInfo[p.lot_id] : null).batch_code, lotTags: it.tags })) || []
            }));
            return { name: lobby.name, parentName: filteredZones.find(z => z.id === lobby.parent_id)?.name, columns, positions: excelPositions };
        });
        await exportWarehouseLobbyDetailToExcel({ systemName: systemType || 'KHO', lobbies: lobbyData });
    }

    const handleExportExcelMarked = async () => {
        const targetPositions = positions.filter(p => markedPositionIds.has(p.id) && !lockedPositionIds.has(p.id) && (!p.code || !lockedPositionIds.has(p.code)))
        if (targetPositions.length === 0) return alert("Không tìm thấy vị trí đánh dấu nào để xuất Excel.")
        await exportMarkedPositionsToExcel({
            systemName: systemType || 'KHO',
            positions: targetPositions,
            lotInfo,
            zones,
            markedNotes
        })
    }

    if (loading) return <div className="flex h-screen items-center justify-center"><Loader2 className="animate-spin mr-2" /> Đang tải dữ liệu...</div>
    if (error) return <div className="flex h-screen items-center justify-center text-red-600 font-bold">Lỗi: {error}</div>

    return (
        <>
            {/* Top Sticky Header Bar (Screen Only) */}
            <header className={`sticky top-0 z-50 print:hidden bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-sm ${isSnapshotMode ? 'hidden' : ''}`}>
                <div className="max-w-[1700px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
                    {/* Left: Context + Settings + Marked Toggle */}
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="hidden md:flex items-center gap-2 pr-3 border-r border-slate-200 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                                <Printer size={16} />
                            </div>
                            <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-800 truncate leading-tight">
                                    {displayZones.find(z => z.id === selectedZoneId)?.name || 'Toàn bộ sơ đồ kho'}
                                </div>
                                <div className="text-[11px] text-slate-500 truncate leading-tight">
                                    {systemType} • {orientation === 'landscape' ? 'Khổ ngang' : 'Khổ dọc'}
                                </div>
                            </div>
                        </div>

                        {/* Unified Settings Dropdown */}
                        <div className="relative">
                            <button
                                onClick={() => {
                                    setIsSettingsOpen(!isSettingsOpen)
                                    setIsExcelMenuOpen(false)
                                }}
                                className={`h-9 px-3.5 rounded-lg border text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer ${
                                    isSettingsOpen
                                        ? 'bg-indigo-50 border-indigo-300 text-indigo-700 ring-2 ring-indigo-100'
                                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                                }`}
                            >
                                <SettingsIcon size={15} className={`transition-transform duration-200 ${isSettingsOpen ? 'rotate-90 text-indigo-600' : 'text-slate-500'}`} />
                                <span>Cấu hình in</span>
                                <ChevronDown size={14} className={`text-slate-400 transition-transform duration-200 ${isSettingsOpen ? 'rotate-180' : ''}`} />
                            </button>

                            {isSettingsOpen && (
                                <div className="absolute top-full left-0 mt-2 w-80 bg-white rounded-xl shadow-2xl border border-slate-200 overflow-y-auto max-h-[82vh] custom-scrollbar flex flex-col p-4 gap-5 animate-in fade-in slide-in-from-top-2 duration-150 z-50">
                            {/* 0. Product Search */}
                            <div className="flex flex-col gap-2">
                                <label className="text-[11px] font-bold uppercase text-gray-400 flex items-center gap-2"><Search size={12} /> Tìm kiếm Sản phẩm / Vị trí</label>
                                <div className="flex gap-2">
                                    <input 
                                        type="text" 
                                        value={localSearchTerm}
                                        onChange={(e) => setLocalSearchTerm(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                const params = new URLSearchParams(searchParams.toString());
                                                if (localSearchTerm) params.set('search', localSearchTerm);
                                                else params.delete('search');
                                                router.replace(`${pathname}?${params.toString()}`);
                                            }
                                        }}
                                        placeholder="Tên, mã SP, mã vị trí (ngăn cách bằng ; hoặc ,)" 
                                        className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-xs outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all"
                                    />
                                    <button 
                                        onClick={() => {
                                            const params = new URLSearchParams(searchParams.toString());
                                            if (localSearchTerm) params.set('search', localSearchTerm);
                                            else params.delete('search');
                                            router.replace(`${pathname}?${params.toString()}`);
                                        }}
                                        className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-bold hover:bg-indigo-700 transition-colors cursor-pointer"
                                    >Lọc</button>
                                </div>
                            </div>

                            {/* 1. Zone Selection */}
                            <div className="flex flex-col gap-2">
                                <label className="text-[11px] font-bold uppercase text-gray-400 flex items-center gap-2">
                                    <MapPin size={12} /> Khu vực in
                                </label>
                                <div className="relative">
                                    <button
                                        onClick={(e) => { e.stopPropagation(); setIsZonePickerOpen(!isZonePickerOpen); }}
                                        className="w-full flex items-center justify-between px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg hover:bg-gray-100 transition-colors text-sm text-gray-700 cursor-pointer"
                                    >
                                        <span className="truncate flex-1 text-left">{displayZones.find(z => z.id === selectedZoneId)?.name || 'Tất cả Zone'}</span>
                                    </button>

                                    {isZonePickerOpen && (
                                        <div className="absolute left-full ml-2 top-0 w-80 bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col max-h-[400px] z-[60]">
                                            <div className="p-2 border-b bg-gray-50/50">
                                                <div className="relative">
                                                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" size={12} />
                                                    <input type="text" placeholder="Tìm zone..." value={zoneSearchTerm} onChange={(e) => setZoneSearchTerm(e.target.value)} className="w-full pl-8 pr-2 py-1.5 bg-white border border-gray-200 rounded text-xs outline-none" autoFocus />
                                                </div>
                                            </div>
                                            <div className="overflow-y-auto p-1 custom-scrollbar">
                                                {(() => {
                                                    const baseZones = selectedZoneId && !zoneSearchTerm ? displayZones.filter(z => z.id === selectedZoneId) : displayZones.filter(z => !z.parent_id);
                                                    const toggleExpand = (e: React.MouseEvent, id: string) => { e.stopPropagation(); setExpandedZoneIds(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; }) }
                                                    const childrenMap = new Map<string, Zone[]>()
                                                    displayZones.forEach(z => { if (z.parent_id) { const list = childrenMap.get(z.parent_id) || []; list.push(z); childrenMap.set(z.parent_id, list) } })

                                                    const renderTree = (z: Zone, depth: number): React.ReactNode[] => {
                                                        const subZones = childrenMap.get(z.id) || []; const hasChildren = subZones.length > 0; const isExpanded = expandedZoneIds.has(z.id) || zoneSearchTerm;
                                                        const matchesSearch = !zoneSearchTerm || z.name.toLowerCase().includes(zoneSearchTerm.toLowerCase())
                                                        let descendantMatch = false
                                                        if (zoneSearchTerm && !matchesSearch && hasChildren) {
                                                            const checkDescendants = (nodeId: string): boolean => {
                                                                const children = childrenMap.get(nodeId) || []
                                                                for (const child of children) { if (child.name.toLowerCase().includes(zoneSearchTerm.toLowerCase())) return true; if (checkDescendants(child.id)) return true }
                                                                return false
                                                            }
                                                            descendantMatch = checkDescendants(z.id)
                                                        }
                                                        if (!matchesSearch && !descendantMatch) return []
                                                        return [<div key={z.id}>
                                                            <button onClick={() => { handleZoneChange(z.id); setIsZonePickerOpen(false); setZoneSearchTerm('') }} className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded text-xs hover:bg-blue-50 group ${selectedZoneId === z.id ? 'bg-blue-50 text-blue-700 font-bold' : 'text-gray-700'}`}>
                                                                <div className="shrink-0" style={{ width: depth * 12 }} />
                                                                {hasChildren ? <div onClick={(e) => toggleExpand(e, z.id)} className="p-0.5 hover:bg-gray-200 rounded text-gray-400">{isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</div> : <div className="w-[18px]" />}
                                                                <span className="truncate flex-1 text-left">{z.name}</span>
                                                                {selectedZoneId === z.id && <Check size={12} />}
                                                            </button>
                                                            {isExpanded && subZones.flatMap(c => renderTree(c, depth + 1))}
                                                        </div>]
                                                    }
                                                    return baseZones.flatMap(root => renderTree(root, 0))
                                                })()}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* 1.5 Category Selection */}
                            {categories && categories.length > 0 && (
                                <div className="flex flex-col gap-2">
                                    <label className="text-[11px] font-bold uppercase text-gray-400 flex items-center gap-2">
                                        <LayoutGrid size={12} /> Danh mục chính
                                    </label>
                                    <select
                                        value={selectedCategoryId || 'all'}
                                        onChange={(e) => {
                                            const catId = e.target.value
                                            const newCatId = catId === 'all' ? '' : catId
                                            setSelectedCategoryId(newCatId)
                                            const params = new URLSearchParams(searchParams.toString())
                                            if (newCatId) params.set('categoryId', newCatId)
                                            else params.delete('categoryId')
                                            router.replace(`${pathname}?${params.toString()}`)
                                        }}
                                        className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-xs font-medium text-gray-700 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                                    >
                                        <option value="all">Tất cả danh mục</option>
                                        {categories.map((cat: any) => (
                                            <option key={cat.id} value={cat.id}>{cat.name}</option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            {/* 2. Occupancy Filter */}
                            <div className="flex flex-col gap-2">
                                <label className="text-[11px] font-bold uppercase text-gray-400 flex items-center gap-2"><Layers size={12} /> Lọc trạng thái</label>
                                <div className="grid grid-cols-3 gap-1 bg-gray-100 p-1 rounded-lg">
                                    {(['all', 'occupied', 'empty'] as const).map(f => (
                                        <button key={f} onClick={() => setOccupancyFilter(f)} className={`py-1.5 text-[11px] font-medium rounded-md transition-all cursor-pointer ${occupancyFilter === f ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
                                            {f === 'all' ? 'Tất cả' : f === 'occupied' ? 'Có hàng' : 'Trống'}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* 3. Orientation & View Type */}
                            <div className="grid grid-cols-2 gap-4">
                                <div className="flex flex-col gap-2">
                                    <label className="text-[11px] font-bold uppercase text-gray-400 flex items-center gap-2"><Monitor size={12} /> Khổ giấy</label>
                                    <div className="flex bg-gray-100 p-1 rounded-lg">
                                        <button onClick={() => handleOrientationChange('portrait')} className={`flex-1 py-1.5 text-[11px] font-medium rounded-md cursor-pointer ${orientation === 'portrait' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500'}`}>Dọc</button>
                                        <button onClick={() => handleOrientationChange('landscape')} className={`flex-1 py-1.5 text-[11px] font-medium rounded-md cursor-pointer ${orientation === 'landscape' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500'}`}>Ngang</button>
                                    </div>
                                </div>
                                <div className="flex flex-col gap-2">
                                    <label className="text-[11px] font-bold uppercase text-gray-400 flex items-center gap-2"><Layout size={12} /> Hiển thị</label>
                                    <div className="flex bg-gray-100 p-1 rounded-lg">
                                        <button onClick={() => setShowTable(false)} className={`flex-1 py-1.5 text-[11px] font-medium rounded-md cursor-pointer ${!showTable ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500'}`}>Sơ đồ</button>
                                        <button onClick={() => setShowTable(true)} className={`flex-1 py-1.5 text-[11px] font-medium rounded-md cursor-pointer ${showTable ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500'}`}>Bảng</button>
                                    </div>
                                    {!showTable && (
                                        <label className="flex items-center gap-3 cursor-pointer group mt-1">
                                            <div className="relative inline-flex items-center">
                                                <input type="checkbox" className="sr-only peer" checked={isEmptyMap} onChange={(e) => setIsEmptyMap(e.target.checked)} />
                                                <div className="w-8 h-4 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-blue-600"></div>
                                            </div>
                                            <span className="text-[11px] font-medium text-gray-700 group-hover:text-blue-600 transition-colors">In sơ đồ trống (ô nhỏ)</span>
                                        </label>
                                    )}
                                    {isEmptyMap && (
                                        <div className="space-y-2 mt-2 pt-2 border-t border-gray-100">
                                            <label className="flex items-center gap-3 cursor-pointer group">
                                                <div className="relative inline-flex items-center">
                                                    <input type="checkbox" className="sr-only peer" checked={onlyShowChecked} onChange={(e) => setOnlyShowChecked(e.target.checked)} />
                                                    <div className="w-8 h-4 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-purple-600"></div>
                                                </div>
                                                <span className="text-[11px] font-bold text-purple-700 group-hover:text-purple-800 transition-colors flex items-center gap-1.5">Chỉ hiện vùng đã chọn ({checkedZoneIds.size})</span>
                                            </label>
                                            {checkedZoneIds.size > 0 && (
                                                <button onClick={() => { setCheckedZoneIds(new Set()); setOnlyShowChecked(false); }} className="text-[10px] text-red-500 hover:text-red-700 font-medium underline flex items-center gap-1 ml-11"><X size={10} /> Bỏ chọn tất cả</button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* 4. Grouping Toggle */}
                            <div className="flex flex-col gap-2">
                                <label className="text-[11px] font-bold uppercase text-gray-400 flex items-center gap-2"><Layers size={12} /> Chế độ gom ô</label>
                                <button onClick={() => setIsGrouped(!isGrouped)} className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border transition-all cursor-pointer ${isGrouped ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-gray-50 border-gray-200 text-gray-600'}`}>
                                    <span className="text-xs font-semibold">{isGrouped ? 'Đang bật Gom ô' : 'Đang tắt Gom ô'}</span>
                                    <div className={`w-8 h-4 rounded-full relative transition-colors ${isGrouped ? 'bg-indigo-600' : 'bg-gray-300'}`}><div className={`absolute top-0.5 w-3 h-3 bg-white rounded-full transition-transform ${isGrouped ? 'left-4.5' : 'left-0.5'}`} /></div>
                                </button>
                                <p className="text-[10px] text-gray-400 italic">Gộp các ô có chung hậu tố số (A01, B01 {'->'} Ô 01) để thu gọn sơ đồ.</p>
                            </div>

                            {/* 5. Gộp Tầng Toggle */}
                            {isGrouped && (
                                <div className="flex flex-col gap-2">
                                    <label className="text-[11px] font-bold uppercase text-gray-400 flex items-center gap-2"><Maximize2 size={12} /> Chế độ gộp tầng</label>
                                    <button onClick={() => {
                                        const { zones: displayZones } = groupWarehouseData(zones, positions)
                                        const mergeableZoneIds = displayZones.filter(z => { const nameUpper = z.name.toUpperCase(); const isSanh = nameUpper.startsWith('SẢNH') || nameUpper.startsWith('SÀNH') || nameUpper.startsWith('SANH'); return z.id.startsWith('v-lvl-') || z.id.startsWith('v-bin-') || z.name.startsWith('Ô ') || z.name.toUpperCase().startsWith('TẦNG ') || isSanh }).map(z => z.id)
                                        const allMerged = mergeableZoneIds.length > 0 && mergeableZoneIds.every(id => mergedZones.has(id))
                                        if (allMerged) setMergedZones(new Set()); else setMergedZones(prev => { const next = new Set(prev); mergeableZoneIds.forEach(id => next.add(id)); return next })
                                    }} className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border transition-all cursor-pointer ${mergedZones.size > 0 ? 'bg-purple-50 border-purple-200 text-purple-700' : 'bg-gray-50 border-gray-200 text-gray-600'}`}>
                                        <span className="text-xs font-semibold">{mergedZones.size > 0 ? 'Đang bật Gộp tầng' : 'Đang tắt Gộp tầng'}</span>
                                        <div className={`w-8 h-4 rounded-full relative transition-colors ${mergedZones.size > 0 ? 'bg-purple-600' : 'bg-gray-300'}`}><div className={`absolute top-0.5 w-3 h-3 bg-white rounded-full transition-transform ${mergedZones.size > 0 ? 'left-4.5' : 'left-0.5'}`} /></div>
                                    </button>
                                </div>
                            )}
                                </div>
                            )}
                        </div>

                        {hasVirtualZones && (
                            <button
                                onClick={() => setIncludeVirtualZones(prev => !prev)}
                                className={`h-9 px-3 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer border ${
                                    includeVirtualZones
                                        ? 'bg-purple-600 text-white border-purple-600 shadow-sm hover:bg-purple-700'
                                        : 'bg-purple-50/80 text-purple-800 border-purple-200 hover:bg-purple-100'
                                }`}
                                title={includeVirtualZones ? "Đang bao gồm Kho ảo trong bản in & Excel (bấm để ẩn lại)" : "Đang ẩn Kho ảo khỏi bản in & Excel (bấm để hiện thêm)"}
                            >
                                <Cloud size={14} />
                                <span>{includeVirtualZones ? 'Đang hiện kho ảo' : 'Đã ẩn kho ảo'}</span>
                            </button>
                        )}

                        {markedPositionIds.size > 0 && (
                            <button
                                onClick={() => {
                                    const next = !onlyMarked
                                    setOnlyMarked(next)
                                    if (next) {
                                        setEditReportTitle('SƠ ĐỒ VỊ TRÍ ĐÁNH DẤU KIỂM TRA')
                                    } else {
                                        setEditReportTitle('SƠ ĐỒ BỐ TRÍ KHO')
                                    }
                                }}
                                className={`h-9 px-3 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer border ${
                                    onlyMarked
                                        ? 'bg-amber-500 text-white border-amber-500 shadow-sm hover:bg-amber-600'
                                        : 'bg-amber-50/80 text-amber-800 border-amber-200 hover:bg-amber-100'
                                }`}
                                title={onlyMarked ? "Hiện toàn bộ sơ đồ" : "Chỉ in các vị trí đã đánh dấu"}
                            >
                                <Bookmark size={14} className={onlyMarked ? "fill-white" : "fill-amber-500 text-amber-600"} />
                                <span>{onlyMarked ? `Đang lọc (${markedPositionIds.size})` : `Đánh dấu (${markedPositionIds.size})`}</span>
                            </button>
                        )}
                    </div>

                    {/* Right: Export Excel Dropdown + Download Image + Primary Print */}
                    <div className="flex items-center gap-2 shrink-0">
                        {/* Excel Export Dropdown */}
                        <div className="relative">
                            <button
                                onClick={() => {
                                    setIsExcelMenuOpen(!isExcelMenuOpen)
                                    setIsSettingsOpen(false)
                                    setIsZonePickerOpen(false)
                                }}
                                disabled={isCapturing}
                                className={`h-9 px-3.5 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer border ${
                                    isExcelMenuOpen
                                        ? 'bg-emerald-700 text-white border-emerald-700 ring-2 ring-emerald-100'
                                        : 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700 shadow-sm'
                                }`}
                            >
                                <FileSpreadsheet size={15} />
                                <span>Xuất Excel</span>
                                <ChevronDown size={14} className={`transition-transform duration-200 ${isExcelMenuOpen ? 'rotate-180' : ''}`} />
                            </button>

                            {isExcelMenuOpen && (
                                <div className="absolute top-full right-0 mt-2 w-72 bg-white rounded-xl shadow-2xl border border-slate-200 py-1.5 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
                                    <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                        Chọn định dạng Excel
                                    </div>

                                    <button
                                        onClick={() => { setIsExcelMenuOpen(false); handleExportExcelGrid(true) }}
                                        className="w-full px-3 py-2.5 text-left hover:bg-teal-50/80 flex items-start gap-2.5 transition-colors cursor-pointer group"
                                    >
                                        <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-600 group-hover:bg-teal-100 flex items-center justify-center shrink-0 mt-0.5">
                                            <Maximize2 size={15} />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-xs font-bold text-slate-800">Excel Lưới ½ A3</span>
                                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-teal-100 text-teal-700">Dễ đọc</span>
                                            </div>
                                            <div className="text-[11px] text-slate-500 leading-snug mt-0.5">Mỗi dãy 1 sheet (Ô 1-7 trên, 8-14 dưới) & sheet Sảnh riêng</div>
                                        </div>
                                    </button>

                                    <button
                                        onClick={() => { setIsExcelMenuOpen(false); handleExportExcelGrid(false) }}
                                        className="w-full px-3 py-2 text-left hover:bg-emerald-50/80 flex items-start gap-2.5 transition-colors cursor-pointer group"
                                    >
                                        <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 group-hover:bg-emerald-100 flex items-center justify-center shrink-0 mt-0.5">
                                            <Layout size={15} />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="text-xs font-bold text-slate-800">Excel Lưới (1 trang A3)</div>
                                            <div className="text-[11px] text-slate-500 leading-snug mt-0.5">Toàn bộ sơ đồ dạng lưới chuẩn</div>
                                        </div>
                                    </button>

                                    <button
                                        onClick={() => { setIsExcelMenuOpen(false); handleExportExcelTable() }}
                                        className="w-full px-3 py-2 text-left hover:bg-indigo-50/80 flex items-start gap-2.5 transition-colors cursor-pointer group"
                                    >
                                        <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 group-hover:bg-indigo-100 flex items-center justify-center shrink-0 mt-0.5">
                                            <FileSpreadsheet size={15} />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="text-xs font-bold text-slate-800">Excel Dạng Bảng</div>
                                            <div className="text-[11px] text-slate-500 leading-snug mt-0.5">Danh sách vị trí chi tiết & báo cáo tổng hợp</div>
                                        </div>
                                    </button>

                                    <button
                                        onClick={() => { setIsExcelMenuOpen(false); handleExportExcelLobbyDetail() }}
                                        className="w-full px-3 py-2 text-left hover:bg-amber-50/80 flex items-start gap-2.5 transition-colors cursor-pointer group"
                                    >
                                        <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 group-hover:bg-amber-100 flex items-center justify-center shrink-0 mt-0.5">
                                            <Monitor size={15} />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="text-xs font-bold text-slate-800">Excel Chi tiết Sảnh</div>
                                            <div className="text-[11px] text-slate-500 leading-snug mt-0.5">Sơ đồ tọa độ từng vị trí trong sảnh</div>
                                        </div>
                                    </button>

                                    {hasVirtualZones && (
                            <button
                                onClick={() => setIncludeVirtualZones(prev => !prev)}
                                className={`h-9 px-3 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer border ${
                                    includeVirtualZones
                                        ? 'bg-purple-600 text-white border-purple-600 shadow-sm hover:bg-purple-700'
                                        : 'bg-purple-50/80 text-purple-800 border-purple-200 hover:bg-purple-100'
                                }`}
                                title={includeVirtualZones ? "Đang bao gồm Kho ảo trong bản in & Excel (bấm để ẩn lại)" : "Đang ẩn Kho ảo khỏi bản in & Excel (bấm để hiện thêm)"}
                            >
                                <Cloud size={14} />
                                <span>{includeVirtualZones ? 'Đang hiện kho ảo' : 'Đã ẩn kho ảo'}</span>
                            </button>
                        )}

                        {markedPositionIds.size > 0 && (
                                        <>
                                            <div className="my-1 border-t border-slate-100" />
                                            <button
                                                onClick={() => { setIsExcelMenuOpen(false); handleExportExcelMarked() }}
                                                className="w-full px-3 py-2 text-left hover:bg-amber-50/80 flex items-start gap-2.5 transition-colors cursor-pointer group"
                                            >
                                                <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
                                                    <Bookmark size={15} />
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-xs font-bold text-amber-800">Excel Vị trí Đánh dấu ({markedPositionIds.size})</div>
                                                    <div className="text-[11px] text-slate-500 leading-snug mt-0.5">Chỉ xuất các ô đang đánh dấu kiểm tra</div>
                                                </div>
                                            </button>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>

                        <button
                            onClick={handleDownload}
                            disabled={isCapturing}
                            className="h-9 px-3.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 hover:border-slate-300 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer"
                            title="Tải ảnh phiếu dạng JPG"
                        >
                            {isCapturing ? <Loader2 className="animate-spin text-slate-500" size={15} /> : <Download size={15} className="text-slate-500" />}
                            <span>Tải ảnh</span>
                        </button>

                        <button
                            onClick={handlePrint}
                            disabled={isCapturing}
                            className="h-9 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer shadow-sm"
                        >
                            <Printer size={15} />
                            <span>In sơ đồ</span>
                        </button>
                    </div>
                </div>
            </header>

            {/* Backdrop for Dropdowns */}
            {(isSettingsOpen || isExcelMenuOpen) && (
                <div
                    className="fixed inset-0 z-40 cursor-default"
                    onClick={() => {
                        setIsSettingsOpen(false)
                        setIsZonePickerOpen(false)
                        setIsExcelMenuOpen(false)
                    }}
                />
            )}

            {/* Main Wrapper for better screen presentation */}
            <div className={`min-h-screen print:min-h-0 bg-slate-100/70 print:bg-white py-5 print:py-0 ${isCapturing ? '!p-0 !bg-white' : ''}`}>
                <div
                    id="print-ready"
                    data-ready="true"
                    className={`
                        bg-white mx-auto text-black p-4 print:p-2 text-[13px] transition-all duration-500
                        ${isCapturing ? 'shadow-none !p-4' : 'shadow-2xl rounded-xl ring-1 ring-black/5'}
                        ${orientation === 'landscape'
                            ? (isCapturing ? '!min-w-max' : 'w-[98%] max-w-[1700px]')
                            : (isCapturing ? '!min-w-max' : 'w-[95%] max-w-[1300px]')
                        }
                    `}
                    style={undefined}
                >
                     {/* Print & Capture Styles moved/consolidated */}
                    {isCapturing && (
                        <style dangerouslySetInnerHTML={{
                            __html: `
                    #print-ready {
                        min-width: max-content !important;
                        width: max-content !important;
                        margin: 0 !important;
                        padding: 60px 80px !important; /* Increased symmetrical padding */
                        display: flex !important;
                        flex-direction: column !important;
                        align-items: stretch !important;
                        box-sizing: border-box !important;
                        background: white !important;
                    }
                    /* Ensure parents don't clip at all */
                    .min-h-screen, body, html { 
                        overflow: visible !important;
                        width: auto !important;
                    }
                `}} />
                    )}

                    <div className="mb-1 print:mb-0">
                        <PrintHeader companyInfo={companyInfo} logoSrc={logoSrc} size="compact" />
                    </div>

                    {/* Hierarchical Filters for Empty Map (Screen Only) */}
                    {displayInternalCode && (
                        <div className="print:hidden mb-6 bg-blue-50/50 p-4 rounded-xl border border-blue-100 shadow-sm flex flex-col gap-3">
                            <div className="flex items-center justify-between mb-1">
                                <label className="text-xs font-bold uppercase text-blue-600 flex items-center gap-2">
                                    <Filter size={14} /> Bộ lọc vị trí in ({filterRows.length})
                                </label>
                                <button 
                                    onClick={addFilterRow}
                                    className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 transition-all shadow-sm cursor-pointer"
                                >
                                    <Plus size={14} /> Thêm vùng in
                                </button>
                            </div>

                            <div className="flex flex-col gap-3 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                                {filterRows.map((row, index) => (
                                    <div key={row.id} className="relative flex flex-wrap gap-3 items-end bg-white p-3 rounded-lg border border-blue-100 shadow-sm animate-in fade-in slide-in-from-left-2 duration-200">
                                        <div className="absolute -left-2 -top-2 w-5 h-5 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center text-[10px] font-bold border border-blue-200">
                                            {index + 1}
                                        </div>

                                        <div className="flex-1 min-w-[140px]">
                                            <label className="block text-[10px] font-bold uppercase text-gray-400 mb-1">Kho</label>
                                            <select 
                                                className="w-full bg-gray-50 border border-gray-200 rounded-md px-2 py-1.5 text-xs outline-none focus:ring-2 focus:ring-blue-500 transition-all cursor-pointer"
                                                value={row.warehouseId || ''}
                                                onChange={(e) => updateFilterRow(row.id, { 
                                                    warehouseId: e.target.value || null,
                                                    rowId: null,
                                                    binId: null,
                                                    levelId: null
                                                })}
                                            >
                                                <option value="">Tất cả Kho</option>
                                                {displayZones.filter(z => !z.parent_id).map(z => (
                                                    <option key={z.id} value={z.id}>{z.name}</option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className="flex-1 min-w-[140px]">
                                            <label className="block text-[10px] font-bold uppercase text-gray-400 mb-1">Dãy / Khu vực</label>
                                            <select 
                                                className="w-full bg-gray-50 border border-gray-200 rounded-md px-2 py-1.5 text-xs outline-none focus:ring-2 focus:ring-blue-500 transition-all cursor-pointer disabled:opacity-50"
                                                value={row.rowId || ''}
                                                onChange={(e) => updateFilterRow(row.id, { 
                                                    rowId: e.target.value || null,
                                                    binId: null,
                                                    levelId: null
                                                })}
                                                disabled={!row.warehouseId}
                                            >
                                                <option value="">Tất cả Dãy</option>
                                                {displayZones.filter(z => z.parent_id === row.warehouseId).map(z => (
                                                    <option key={z.id} value={z.id}>{z.name}</option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className="flex-1 min-w-[140px]">
                                            <label className="block text-[10px] font-bold uppercase text-gray-400 mb-1">Ô (Ô gộp)</label>
                                            <select 
                                                className="w-full bg-gray-50 border border-gray-200 rounded-md px-2 py-1.5 text-xs outline-none focus:ring-2 focus:ring-blue-500 transition-all cursor-pointer disabled:opacity-50"
                                                value={row.binId || ''}
                                                onChange={(e) => updateFilterRow(row.id, { 
                                                    binId: e.target.value || null,
                                                    levelId: null
                                                })}
                                                disabled={!row.rowId}
                                            >
                                                <option value="">Tất cả Ô</option>
                                                {displayZones.filter(z => z.parent_id === row.rowId).map(z => (
                                                    <option key={z.id} value={z.id}>{z.name}</option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className="flex-1 min-w-[140px]">
                                            <label className="block text-[10px] font-bold uppercase text-gray-400 mb-1">Tầng</label>
                                            <select 
                                                className="w-full bg-gray-50 border border-gray-200 rounded-md px-2 py-1.5 text-xs outline-none focus:ring-2 focus:ring-blue-500 transition-all cursor-pointer disabled:opacity-50"
                                                value={row.levelId || ''}
                                                onChange={(e) => updateFilterRow(row.id, { levelId: e.target.value || null })}
                                                disabled={!row.binId}
                                            >
                                                <option value="">Tất cả Tầng</option>
                                                {displayZones.filter(z => z.parent_id === row.binId).map(z => (
                                                    <option key={z.id} value={z.id}>{z.name}</option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className="flex items-center gap-1">
                                            <button 
                                                onClick={() => removeFilterRow(row.id)}
                                                className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer disabled:opacity-30 disabled:hover:bg-transparent"
                                                disabled={filterRows.length === 1}
                                                title="Xóa bộ lọc này"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                            <button 
                                                onClick={() => updateFilterRow(row.id, { warehouseId: null, rowId: null, binId: null, levelId: null })}
                                                className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                                                title="Đặt lại bộ lọc này"
                                            >
                                                <RefreshCw size={14} />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                            
                            {filterRows.length > 1 && (
                                <div className="flex justify-end pt-2 border-t border-blue-100">
                                    <button 
                                        onClick={() => setFilterRows([{ id: Date.now().toString(), warehouseId: null, rowId: null, binId: null, levelId: null }])}
                                        className="text-[11px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
                                    >
                                        <X size={12} /> Xóa tất cả bộ lọc
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    <div className="text-center mb-1 print:mb-0">
                        <EditableText
                            value={editReportTitle}
                            onChange={setEditReportTitle}
                            className="text-2xl font-bold uppercase text-center w-full"
                            style={{ fontFamily: "'Times New Roman', Times, serif" }}
                            isSnapshot={isSnapshotMode}
                        />
                        <p className="italic mt-1">Ngày in: {new Date().toLocaleDateString('vi-VN')}</p>
                        {selectedZoneId && (
                            <p className="font-medium mt-1">Vùng kho: {displayZones.find(z => z.id === selectedZoneId)?.name}</p>
                        )}
                        {selectedCategoryId && selectedCategoryId !== 'all' && (
                            <p className="font-medium mt-1">Danh mục chính: {categories.find(c => c.id === selectedCategoryId)?.name || selectedCategoryId}</p>
                        )}
                        {searchTerm && (
                            <p className="text-sm mt-1">Lọc theo: "{searchTerm}"</p>
                        )}
                        {onlyMarked && (
                            <p className="font-semibold text-amber-700 mt-1 flex items-center justify-center gap-1">
                                <Bookmark size={14} className="fill-amber-500" />
                                Danh sách {filteredPositions.length} vị trí được đánh dấu kiểm tra
                            </p>
                        )}
                    </div>

                    {/* The Map Grid OR Data Table View */}
                    <div className="mb-8 print:mb-0">
                        {!showTable ? (
                            <div className="mt-4 print:mt-0">
                                <FlexibleZoneGrid
                                    zones={filteredZones}
                                    positions={filteredPositions}
                                    layouts={layouts}
                                    occupiedIds={occupiedIds}
                                    lotInfo={lotInfo}
                                    selectedCategoryId={selectedCategoryId}
                                    collapsedZones={new Set()} // Expand all for printing
                                    selectedPositionIds={new Set()}
                                    onToggleCollapse={() => { }}
                                    onPositionSelect={() => { }}
                                    pageBreakIds={pageBreakZoneIds}
                                    onTogglePageBreak={handleTogglePageBreak}
                                    displayInternalCode={displayInternalCode}
                                    isDesignMode={false}
                                    onPrintZone={() => { }}
                                    isGrouped={isGrouped}
                                    mergedZones={mergedZones}
                                    onToggleMergeZone={handleToggleMergeZone}
                                    isCapturing={isCapturing}
                                    isPrintPage={true}
                                    isEmptyMode={isEmptyMap}
                                    checkedZoneIds={checkedZoneIds}
                                    onToggleCheckedZone={handleToggleCheckedZone}
                                    markedPositionIds={markedPositionIds}
                                    markedNotes={markedNotes}
                                    positionNotes={positionNotes}
                                    lockedPositionIds={lockedPositionIds}
                                />
                            </div>
                        ) : (
                            <div className="overflow-hidden border border-gray-300 rounded-lg">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className="bg-gray-50 text-[11px] font-bold uppercase tracking-wider border-b border-gray-300">
                                            <th className="px-3 py-2 border-r border-gray-300 w-[12%]">Vị trí</th>
                                            <th className="px-3 py-2 border-r border-gray-300 w-[15%]">Số lô (Lot)</th>
                                            <th className="px-3 py-2 border-r border-gray-300">Sản phẩm</th>
                                            <th className="px-3 py-2 border-r border-gray-300 w-[15%]">Mã sản phẩm</th>
                                            <th className="px-3 py-2 border-r border-gray-300 w-[8%] text-center">ĐVT</th>
                                            <th className="px-3 py-2 border-r border-gray-300 w-[8%] text-right">S.Lượng</th>
                                            <th className="px-3 py-2">Mã phụ / Tags</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-200">
                                        {filteredPositions
                                            .map((p, pIdx) => {
                                                const lot = p.lot_id ? lotInfo[p.lot_id] : null

                                                // Case 1: Occupied position
                                                if (lot) {
                                                    return lot.items.map((item: any, iIdx: number) => (
                                                        <tr key={`${p.id}-${iIdx}`} className="text-[12px] hover:bg-gray-50/50 transition-colors break-inside-avoid">
                                                            {iIdx === 0 ? (
                                                                <>
                                                                    <td className="px-3 py-2 border-r border-gray-300 font-bold bg-gray-50/30" rowSpan={lot.items.length}>
                                                                        {p.code}
                                                                    </td>
                                                                    <td className="px-3 py-2 border-r border-gray-300 font-bold text-indigo-700 bg-indigo-50/10" rowSpan={lot.items.length}>
                                                                        {lot.code}
                                                                    </td>
                                                                </>
                                                            ) : null}
                                                            <td className="px-3 py-2 border-r border-gray-300 font-medium">
                                                                {displayInternalCode && item.internal_name ? item.internal_name : item.product_name}
                                                            </td>
                                                            <td className="px-3 py-2 border-r border-gray-300 font-mono text-[11px]">
                                                                {displayInternalCode && item.internal_code ? item.internal_code : item.sku}
                                                            </td>
                                                            <td className="px-3 py-2 border-r border-gray-300 text-center">
                                                                {item.unit}
                                                            </td>
                                                            <td className="px-3 py-2 border-r border-gray-300 text-right font-bold text-blue-700">
                                                                {item.quantity?.toLocaleString('vi-VN')}
                                                            </td>
                                                            <td className="px-3 py-2 italic text-gray-600 text-[11px]">
                                                                {(() => {
                                                                    const markNote = markedNotes[p.id]
                                                                    const tagsList = [
                                                                        markNote ? `Đánh dấu: ${markNote}` : (markedPositionIds.has(p.id) ? 'Đã đánh dấu kiểm tra' : null),
                                                                        item.tags?.join(', '),
                                                                        lot.batch_code ? `Lô: ${lot.batch_code}` : null
                                                                    ].filter(Boolean)
                                                                    return tagsList.length > 0 ? tagsList.join(' | ') : '-'
                                                                })()}
                                                            </td>
                                                        </tr>
                                                    ))
                                                }

                                                // Case 2: Empty position
                                                const markNote = markedNotes[p.id]
                                                const posNote = !occupiedIds.has(p.id) ? (positionNotes[p.id] || '').trim() : ''
                                                return (
                                                    <tr key={p.id} className={`text-[12px] transition-colors ${posNote ? 'bg-red-100/90 hover:bg-red-100 text-red-700' : 'hover:bg-gray-50/50 italic text-gray-400 bg-gray-50/5'}`}>
                                                        <td className={`px-3 py-2 border-r border-gray-300 font-bold not-italic ${posNote ? 'text-red-700' : 'text-gray-600'}`}>
                                                            {p.code}
                                                        </td>
                                                        <td className="px-3 py-2 border-r border-gray-300" colSpan={6}>
                                                            <span className="italic">(Vị trí trống)</span>
                                                            {posNote && (
                                                                <span className="not-italic font-bold text-red-700 ml-1.5">
                                                                    — Ghi chú: {posNote}
                                                                </span>
                                                            )}
                                                            {markNote ? ` - [Đánh dấu: ${markNote}]` : (markedPositionIds.has(p.id) ? ' - [Đã đánh dấu kiểm tra]' : '')}
                                                        </td>
                                                    </tr>
                                                )
                                            })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    {/* Footer Signatures */}
                    <div id="print-signatures" className="flex justify-between mt-12 print:mt-6 print:break-inside-avoid print:block">
                        {[
                            { title: signTitle1, setTitle: setSignTitle1, person: signPerson1, setPerson: setSignPerson1 },
                            { title: signTitle2, setTitle: setSignTitle2, person: signPerson2, setPerson: setSignPerson2 },
                            { title: signTitle3, setTitle: setSignTitle3, person: signPerson3, setPerson: setSignPerson3, extra: '(Ký, họ tên, đóng dấu)' }
                        ].map((s, i) => (
                            <div key={i} className="text-center w-1/3 print:w-[33%] print:inline-block print:align-top">
                                <EditableText value={s.title} onChange={s.setTitle} className="font-bold text-center w-full mb-1" isSnapshot={isSnapshotMode} />
                                <p className="italic text-xs">{s.extra || '(Ký, họ tên)'}</p>
                                <div className="h-24 print:h-16"></div>
                                <EditableText value={s.person} onChange={s.setPerson} className="font-bold text-center w-full" placeholder="Nhập tên..." isSnapshot={isSnapshotMode} />
                            </div>
                        ))}
                    </div>

                    <style dangerouslySetInnerHTML={{
                        __html: `
                        @media print {
                            @page { 
                                size: A4 ${orientation}; 
                                margin: 10mm !important; 
                            }
                            
                            html, body {
                                margin: 0 !important;
                                padding: 0 !important;
                                background: white !important;
                                -webkit-print-color-adjust: exact !important;
                                print-color-adjust: exact !important;
                            }

                            #print-ready {
                                width: 100% !important;
                                min-width: 100% !important;
                                max-width: none !important;
                                margin: 0 !important;
                                padding: 0 !important;
                                display: block !important;
                                box-shadow: none !important;
                                border: none !important;
                                border-radius: 0 !important;
                                outline: none !important;
                                overflow: visible !important;
                                position: relative !important;
                            }

                            /* Fix nested elements that might cause paging issues */
                            .min-h-screen { min-height: 0 !important; height: auto !important; overflow: visible !important; }
                            
                            /* Maintain stretching behavior */
                            #print-ready div, #print-ready section { 
                                max-height: none !important;
                            }

                            .print-hidden, .hide-on-real-print { display: none !important; }
                            
                            /* Force visibility of complex elements */
                            * { print-color-adjust: exact !important; -webkit-print-color-adjust: exact !important; }
                        }

                        .print-break-before-page {
                            break-before: page;
                            page-break-before: always;
                        }
                    `}} />
                </div>
            </div>
        </>
    )
}
