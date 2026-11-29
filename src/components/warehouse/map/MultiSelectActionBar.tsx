'use client'
import { useMemo, useState, useRef, useEffect } from 'react'
import { FileOutput, ArrowDownToLine, ArrowRightLeft, PackageMinus, X, Tag, Trash2, ChevronDown, Printer, Zap, MapPinOff, MapPin, Layers, Copy, Bookmark, FileSpreadsheet, Briefcase, Wrench, Lock, Unlock, Calendar, PackageOpen, Scale, StickyNote } from 'lucide-react'
import { Database } from '@/lib/database.types'
import { canonicalizeUnit } from '@/lib/unitConversion'

type Position = Database['public']['Tables']['positions']['Row']

interface MultiSelectActionBarProps {
    selectedPositionIds: Set<string>
    positions: Position[]
    lotInfo: Record<string, {
        code: string,
        items: Array<{ product_name: string, sku: string, unit: string, quantity: number, tags?: string[] }>,
        inbound_date?: string,
        created_at?: string,
        packaging_date?: string,
        peeling_date?: string,
        tags?: string[]
    }>
    onClear: () => void
    onTag: (lotIds: string[]) => void
    onDeleteTags: (lotIds: string[]) => void
    onDeleteLot: (lotIds: string[]) => void
    onUnassignPosition?: (positionIds: string[]) => void
    onBulkExport: () => void
    onBulkPrint: (lotIds: string[]) => void
    onExportOrder: (positionIds: string[], lotIds: string[]) => void
    onOpenSelectHall?: () => void
    onOpenMove?: () => void
    onOpenAutoAssignWarehouse?: () => void
    onCloneLot?: (lotId: string) => void
    onBulkChangeProduct?: (lotIds: string[]) => void
    onBulkChangeUnit?: (lotIds: string[]) => void
    onToggleMark?: (posIds: string[]) => void
    onOpenMarkModal?: (posIds: string[]) => void
    onUnmarkPositions?: (posIds: string[]) => void
    isMarked?: (posId: string) => boolean
    onOpenPositionNoteModal?: (posIds: string[]) => void
    onToggleLock?: (posIds: string[]) => void
    isLocked?: (posId: string) => boolean
    onOpenLooseModal?: (posIds: string[]) => void
    onExportExcel?: (selectedPositions: Position[]) => void
    onBulkEditDates?: (lotIds: string[]) => void
    onBulkAssignPosition?: (lotIds: string[]) => void
}

export default function MultiSelectActionBar({
    selectedPositionIds,
    positions,
    lotInfo,
    onClear,
    onTag,
    onDeleteTags,
    onDeleteLot,
    onUnassignPosition,
    onBulkExport,
    onBulkPrint,
    onExportOrder,
    onOpenSelectHall,
    onOpenMove,
    onOpenAutoAssignWarehouse,
    onCloneLot,
    onBulkChangeProduct,
    onBulkChangeUnit,
    onToggleMark,
    onOpenMarkModal,
    onUnmarkPositions,
    isMarked,
    onOpenPositionNoteModal,
    onToggleLock,
    isLocked,
    onOpenLooseModal,
    onExportExcel,
    onBulkEditDates,
    onBulkAssignPosition
}: MultiSelectActionBarProps) {
    const [isOperationMenuOpen, setIsOperationMenuOpen] = useState(false)
    const [isUtilityMenuOpen, setIsUtilityMenuOpen] = useState(false)
    const [isTagMenuOpen, setIsTagMenuOpen] = useState(false)
    const [isLocationMenuOpen, setIsLocationMenuOpen] = useState(false)

    const [operationMenuPos, setOperationMenuPos] = useState({ top: 0, left: 0 })
    const [utilityMenuPos, setUtilityMenuPos] = useState({ top: 0, left: 0 })
    const [tagMenuPos, setTagMenuPos] = useState({ top: 0, left: 0 })
    const [locationMenuPos, setLocationMenuPos] = useState({ top: 0, left: 0 })

    const operationMenuRef = useRef<HTMLDivElement>(null)
    const operationButtonRef = useRef<HTMLButtonElement>(null)

    const utilityMenuRef = useRef<HTMLDivElement>(null)
    const utilityButtonRef = useRef<HTMLButtonElement>(null)

    const tagMenuRef = useRef<HTMLDivElement>(null)
    const tagButtonRef = useRef<HTMLButtonElement>(null)

    const locationMenuRef = useRef<HTMLDivElement>(null)
    const locationButtonRef = useRef<HTMLButtonElement>(null)

    // Close menus when clicking outside
    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (operationMenuRef.current && !operationMenuRef.current.contains(event.target as Node)) {
                setIsOperationMenuOpen(false)
            }
            if (utilityMenuRef.current && !utilityMenuRef.current.contains(event.target as Node)) {
                setIsUtilityMenuOpen(false)
            }
            if (tagMenuRef.current && !tagMenuRef.current.contains(event.target as Node)) {
                setIsTagMenuOpen(false)
            }
            if (locationMenuRef.current && !locationMenuRef.current.contains(event.target as Node)) {
                setIsLocationMenuOpen(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    const clampMenuLeft = (left: number, estimatedWidth: number) => {
        if (typeof window === 'undefined') return left
        const maxLeft = Math.max(12, window.innerWidth - estimatedWidth - 12)
        return Math.max(12, Math.min(left, maxLeft))
    }

    const handleToggleOperationMenu = () => {
        if (!isOperationMenuOpen && operationButtonRef.current) {
            const rect = operationButtonRef.current.getBoundingClientRect()
            setOperationMenuPos({ top: rect.top - 8, left: clampMenuLeft(rect.left, 240) })
        }
        setIsOperationMenuOpen(!isOperationMenuOpen)
        setIsUtilityMenuOpen(false)
        setIsTagMenuOpen(false)
        setIsLocationMenuOpen(false)
    }

    const handleToggleUtilityMenu = () => {
        if (!isUtilityMenuOpen && utilityButtonRef.current) {
            const rect = utilityButtonRef.current.getBoundingClientRect()
            setUtilityMenuPos({ top: rect.top - 8, left: clampMenuLeft(rect.left, 240) })
        }
        setIsUtilityMenuOpen(!isUtilityMenuOpen)
        setIsOperationMenuOpen(false)
        setIsTagMenuOpen(false)
        setIsLocationMenuOpen(false)
    }

    const handleToggleTagMenu = () => {
        if (!isTagMenuOpen && tagButtonRef.current) {
            const rect = tagButtonRef.current.getBoundingClientRect()
            setTagMenuPos({ top: rect.top - 8, left: clampMenuLeft(rect.left, 240) })
        }
        setIsTagMenuOpen(!isTagMenuOpen)
        setIsOperationMenuOpen(false)
        setIsUtilityMenuOpen(false)
        setIsLocationMenuOpen(false)
    }

    const handleToggleLocationMenu = () => {
        if (!isLocationMenuOpen && locationButtonRef.current) {
            const rect = locationButtonRef.current.getBoundingClientRect()
            const menuWidth = typeof window !== 'undefined' && window.innerWidth >= 640 ? 450 : 260
            setLocationMenuPos({ top: rect.top - 8, left: clampMenuLeft(rect.left - 80, menuWidth) })
        }
        setIsLocationMenuOpen(!isLocationMenuOpen)
        setIsOperationMenuOpen(false)
        setIsUtilityMenuOpen(false)
        setIsTagMenuOpen(false)
    }


    // Get selected positions data
    const selectedPositions = useMemo(() => {
        return positions.filter(p => {
            if (selectedPositionIds.has(p.id)) return true
            const realIds = (p as any).realIds
            return realIds && Array.isArray(realIds) && realIds.some((id: string) => selectedPositionIds.has(id))
        })
    }, [positions, selectedPositionIds])

    // Get unique LOT IDs from selected positions
    const selectedLotIds = useMemo(() => {
        const lotIds = new Set<string>()
        selectedPositions.forEach(p => {
            if (p.lot_id) lotIds.add(p.lot_id)
        })
        return lotIds
    }, [selectedPositions])

    const selectedEmptyPositionIds = useMemo(() => {
        return selectedPositions.filter(p => !p.lot_id).map(p => p.id)
    }, [selectedPositions])

    const allSelectedMarked = useMemo(() => {
        if (!isMarked || selectedPositionIds.size === 0) return false
        return Array.from(selectedPositionIds).every(id => isMarked(id))
    }, [selectedPositionIds, isMarked])

    const allSelectedLocked = useMemo(() => {
        if (!isLocked || selectedPositionIds.size === 0) return false
        return Array.from(selectedPositionIds).every(id => isLocked(id))
    }, [selectedPositionIds, isLocked])

    // Aggregate selected items for display
    const aggregatedItems = useMemo(() => {
        // Nhóm theo mã SKU + tên hàng + đơn vị đã chuẩn hóa,
        // tránh tách dòng chỉ vì khác hoa/thường hay khoảng trắng ("Thùng (20 Kg)" vs "Thùng (20kg)")
        const normKey = (s: string) => canonicalizeUnit(s)
        const groups: Record<string, {
            sku: string,
            productName: string,
            unit: string,
            totalQuantity: number,
            positionCount: number,
            lotCodes: Set<string>,
            lotId: string
        }> = {}

        selectedPositions.forEach((pos: Position) => {
            const lot = pos.lot_id ? lotInfo[pos.lot_id] : null
            if (!lot || !lot.items) return

            lot.items.forEach(item => {
                const sku = item.sku || ''
                const productName = item.product_name || lot.code
                const unit = item.unit || ''
                const qty = item.quantity || 0

                const key = `${normKey(sku)}|${normKey(productName)}|${normKey(unit)}`

                if (!groups[key]) {
                    groups[key] = {
                        sku,
                        productName,
                        unit,
                        totalQuantity: 0,
                        positionCount: 0,
                        lotCodes: new Set(),
                        lotId: pos.lot_id!
                    }
                }

                groups[key].totalQuantity = Number((groups[key].totalQuantity + qty).toFixed(3))
                groups[key].lotCodes.add(lot.code)
            })

            const uniqueKeysInLot = new Set(lot.items.map(i => `${normKey(i.sku || '')}|${normKey(i.product_name || lot.code)}|${normKey(i.unit || '')}`))
            uniqueKeysInLot.forEach(key => {
                if (groups[key]) groups[key].positionCount += 1
            })
        })

        return Object.values(groups)
    }, [selectedPositions, lotInfo])

    // Calculate higher level summary (Total by Unit)
    const totalByUnit = useMemo(() => {
        const units: Record<string, { display: string, qty: number }> = {}
        aggregatedItems.forEach(item => {
            const key = canonicalizeUnit(item.unit)
            const existing = units[key]
            units[key] = {
                display: existing?.display || item.unit,
                qty: Number(((existing?.qty || 0) + item.totalQuantity).toFixed(3))
            }
        })
        return units
    }, [aggregatedItems])

    if (selectedPositionIds.size === 0) return null

    return (
        <div className="fixed bottom-0 left-0 right-0 z-50 animate-in slide-in-from-bottom-5">
            <div className="mx-auto w-fit min-w-[320px] max-w-[98vw] px-2 sm:px-4 pb-3">
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                    
                    {/* Action buttons and Selection Info */}
                    <div className="flex items-center gap-2 p-2 border-b border-gray-100 dark:border-gray-700/80">
                        
                        {/* Selection count badge */}
                        <div className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-xl shadow-sm shrink-0">
                            <Layers size={15} />
                            <span className="text-xs font-bold whitespace-nowrap">
                                Đã chọn {selectedPositionIds.size}
                            </span>
                        </div>

                        {/* Action buttons scrollable container */}
                        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
                            
                            {/* SUB MENU: NGHIỆP VỤ (Gồm: Lệnh xuất kho, Xuất khỏi kho) */}
                            <div className="relative shrink-0">
                                <button
                                    ref={operationButtonRef}
                                    onClick={handleToggleOperationMenu}
                                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl transition-all active:scale-95 whitespace-nowrap shadow-sm cursor-pointer ${isOperationMenuOpen
                                        ? 'bg-blue-600 text-white ring-2 ring-blue-300 dark:ring-blue-800'
                                        : 'bg-blue-50/80 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800/80 hover:bg-blue-100 dark:hover:bg-blue-900/60'
                                        }`}
                                    title="Các nghiệp vụ xuất kho"
                                >
                                    <Briefcase size={15} className={isOperationMenuOpen ? 'text-white' : 'text-blue-600 dark:text-blue-400'} />
                                    <span>Nghiệp vụ</span>
                                    <ChevronDown size={13} className={`transition-transform duration-200 ${isOperationMenuOpen ? 'rotate-180' : ''}`} />
                                </button>

                                {isOperationMenuOpen && (
                                    <div
                                        ref={operationMenuRef}
                                        className="fixed min-w-[220px] bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-700 p-1.5 animate-in fade-in zoom-in-95 duration-150 z-[100] overflow-y-auto"
                                        style={{
                                            top: operationMenuPos.top,
                                            left: operationMenuPos.left,
                                            transform: 'translateY(-100%)',
                                            maxHeight: Math.max(180, operationMenuPos.top - 12)
                                        }}
                                    >
                                        <div className="px-2.5 py-1.5 text-[10px] font-extrabold text-blue-500 uppercase tracking-wider select-none border-b border-gray-100 dark:border-gray-700/60 mb-1">
                                            Nghiệp vụ xuất kho
                                        </div>

                                        <button
                                            onClick={() => {
                                                onExportOrder(Array.from(selectedPositionIds), Array.from(selectedLotIds))
                                                setIsOperationMenuOpen(false)
                                            }}
                                            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-blue-50 dark:hover:bg-blue-900/40 rounded-xl transition-colors text-left group cursor-pointer"
                                        >
                                            <FileOutput size={16} className="text-blue-600 dark:text-blue-400 group-hover:scale-110 transition-transform shrink-0" />
                                            <div className="flex flex-col min-w-0">
                                                <span className="font-bold text-blue-700 dark:text-blue-300">Lệnh xuất kho</span>
                                                <span className="text-[10px] text-gray-400 font-normal">Tạo phiếu / lệnh xuất kho</span>
                                            </div>
                                        </button>

                                        <button
                                            onClick={() => {
                                                onBulkExport()
                                                setIsOperationMenuOpen(false)
                                            }}
                                            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-rose-50 dark:hover:bg-rose-900/30 rounded-xl transition-colors text-left group cursor-pointer"
                                        >
                                            <PackageMinus size={16} className="text-rose-600 dark:text-rose-400 group-hover:scale-110 transition-transform shrink-0" />
                                            <div className="flex flex-col min-w-0">
                                                <span className="font-bold text-rose-600 dark:text-rose-400">Xuất khỏi kho</span>
                                                <span className="text-[10px] text-gray-400 font-normal">Xuất trực tiếp toàn bộ khỏi kho</span>
                                            </div>
                                        </button>
                                    </div>
                                )}
                            </div>

                            {/* Nút: Nhân bản LOT */}
                            <button
                                onClick={() => {
                                    if (selectedLotIds.size > 0 && onCloneLot) {
                                        const firstLotId = Array.from(selectedLotIds)[0]
                                        onCloneLot(firstLotId)
                                    }
                                }}
                                disabled={selectedLotIds.size === 0}
                                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-purple-700 dark:text-purple-300 bg-purple-50/80 dark:bg-purple-950/50 border border-purple-200/80 dark:border-purple-800/80 hover:bg-purple-100 dark:hover:bg-purple-900/60 rounded-xl transition-all active:scale-95 disabled:opacity-50 whitespace-nowrap shrink-0 shadow-sm cursor-pointer"
                                title="Nhân bản LOT đã chọn"
                            >
                                <Copy size={15} className="text-purple-600 dark:text-purple-400" />
                                <span>Nhân bản LOT</span>
                            </button>

                            {/* SUB MENU: VỊ TRÍ & SẢNH (Gồm: Di chuyển, Hạ sảnh, Gán sảnh tự động, Đánh dấu, Khóa vị trí, Gỡ vị trí) */}
                            <div className="relative shrink-0">
                                <button
                                    ref={locationButtonRef}
                                    onClick={handleToggleLocationMenu}
                                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl transition-all active:scale-95 whitespace-nowrap shadow-sm cursor-pointer ${isLocationMenuOpen
                                        ? 'bg-indigo-600 text-white ring-2 ring-indigo-300 dark:ring-indigo-800'
                                        : 'bg-indigo-50/80 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/80 hover:bg-indigo-100 dark:hover:bg-indigo-900/60'
                                        }`}
                                >
                                    <MapPin size={15} className={isLocationMenuOpen ? 'text-white' : 'text-indigo-600 dark:text-indigo-400'} />
                                    <span>Vị trí & Sảnh</span>
                                    <ChevronDown size={13} className={`transition-transform duration-200 ${isLocationMenuOpen ? 'rotate-180' : ''}`} />
                                </button>

                                {isLocationMenuOpen && (
                                    <div
                                        ref={locationMenuRef}
                                        className="fixed w-[260px] sm:w-[450px] max-w-[calc(100vw-24px)] bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-700 p-2 animate-in fade-in zoom-in-95 duration-150 z-[100] overflow-y-auto"
                                        style={{
                                            top: locationMenuPos.top,
                                            left: locationMenuPos.left,
                                            transform: 'translateY(-100%)',
                                            maxHeight: Math.max(180, locationMenuPos.top - 12)
                                        }}
                                    >
                                        <div className="px-2 py-1 text-[10px] font-extrabold text-indigo-500 uppercase tracking-wider select-none border-b border-gray-100 dark:border-gray-700/60 mb-1.5">
                                            Thao tác vị trí & sảnh
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                                            {/* Cột 1: Chuyển vị trí & Sảnh */}
                                            <div className="space-y-0.5">
                                                <button
                                                    onClick={() => {
                                                        if (onOpenMove) onOpenMove()
                                                        setIsLocationMenuOpen(false)
                                                    }}
                                                    className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-indigo-50 dark:hover:bg-indigo-900/40 rounded-xl transition-colors text-left group cursor-pointer"
                                                >
                                                    <ArrowRightLeft size={15} className="text-indigo-500 group-hover:scale-110 transition-transform shrink-0" />
                                                    <div className="flex flex-col min-w-0">
                                                        <span className="font-bold">Di chuyển</span>
                                                        <span className="text-[10px] text-gray-400 font-normal truncate">Đổi vị trí lưu kho</span>
                                                    </div>
                                                </button>

                                                {onBulkAssignPosition && (
                                                    <button
                                                        onClick={() => {
                                                            onBulkAssignPosition(Array.from(selectedLotIds))
                                                            setIsLocationMenuOpen(false)
                                                        }}
                                                        disabled={selectedLotIds.size === 0}
                                                        className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-violet-50 dark:hover:bg-violet-900/40 rounded-xl transition-colors text-left disabled:opacity-50 group cursor-pointer"
                                                    >
                                                        <Layers size={15} className="text-violet-600 dark:text-violet-400 group-hover:scale-110 transition-transform shrink-0" />
                                                        <div className="flex flex-col min-w-0">
                                                            <span className="font-bold text-violet-700 dark:text-violet-300">Vị trí hàng loạt</span>
                                                            <span className="text-[10px] text-gray-400 font-normal truncate">Nhập danh sách vị trí mới</span>
                                                        </div>
                                                    </button>
                                                )}

                                                <button
                                                    onClick={() => {
                                                        if (onOpenSelectHall) onOpenSelectHall()
                                                        setIsLocationMenuOpen(false)
                                                    }}
                                                    className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-orange-50 dark:hover:bg-orange-900/40 rounded-xl transition-colors text-left group cursor-pointer"
                                                >
                                                    <ArrowDownToLine size={15} className="text-orange-500 group-hover:scale-110 transition-transform shrink-0" />
                                                    <div className="flex flex-col min-w-0">
                                                        <span className="font-bold text-orange-600 dark:text-orange-400">Hạ sảnh</span>
                                                        <span className="text-[10px] text-gray-400 font-normal truncate">Chuyển LOT ra sảnh chờ xuất</span>
                                                    </div>
                                                </button>

                                                <button
                                                    onClick={() => {
                                                        if (onOpenAutoAssignWarehouse) onOpenAutoAssignWarehouse()
                                                        setIsLocationMenuOpen(false)
                                                    }}
                                                    className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-amber-900/40 rounded-xl transition-colors text-left group cursor-pointer"
                                                >
                                                    <Zap size={15} className="text-amber-500 group-hover:scale-110 transition-transform shrink-0" />
                                                    <div className="flex flex-col min-w-0">
                                                        <span className="font-bold text-amber-600 dark:text-amber-400">Gán sảnh tự động</span>
                                                        <span className="text-[10px] text-gray-400 font-normal truncate">Tự động sắp xếp vị trí sảnh</span>
                                                    </div>
                                                </button>
                                            </div>

                                            {/* Cột 2: Đánh dấu, Khóa, Hàng lẻ & Gỡ vị trí */}
                                            <div className="space-y-0.5 sm:border-l sm:border-gray-100 sm:dark:border-gray-700/70 sm:pl-1.5 border-t sm:border-t-0 border-gray-100 dark:border-gray-700/70 pt-1 sm:pt-0">
                                                {/* Ghi chú vị trí trống */}
                                                {onOpenPositionNoteModal && (
                                                    <button
                                                        onClick={() => {
                                                            onOpenPositionNoteModal(Array.from(selectedPositionIds))
                                                            setIsLocationMenuOpen(false)
                                                        }}
                                                        disabled={selectedEmptyPositionIds.length === 0}
                                                        className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-sky-50 dark:hover:bg-sky-900/40 rounded-xl transition-colors text-left disabled:opacity-45 disabled:cursor-not-allowed group cursor-pointer"
                                                        title={selectedEmptyPositionIds.length === 0 ? 'Chỉ áp dụng cho vị trí trống (không có hàng)' : `Ghi chú cho ${selectedEmptyPositionIds.length} vị trí trống`}
                                                    >
                                                        <StickyNote size={15} className="text-sky-600 dark:text-sky-400 group-hover:scale-110 transition-transform shrink-0" />
                                                        <div className="flex flex-col min-w-0">
                                                            <span className="font-bold text-sky-700 dark:text-sky-300 truncate">
                                                                Ghi chú vị trí ({selectedEmptyPositionIds.length} trống)
                                                            </span>
                                                            <span className="text-[10px] text-gray-400 font-normal truncate">
                                                                Chỉ áp dụng ô không có hàng
                                                            </span>
                                                        </div>
                                                    </button>
                                                )}

                                                {/* Đánh dấu kiểm tra */}
                                                {(onToggleMark || onOpenMarkModal) && (
                                                    <>
                                                        {allSelectedMarked ? (
                                                            <>
                                                                {onOpenMarkModal && (
                                                                    <button
                                                                        onClick={() => {
                                                                            onOpenMarkModal(Array.from(selectedPositionIds))
                                                                            setIsLocationMenuOpen(false)
                                                                        }}
                                                                        className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-amber-900/40 rounded-xl transition-colors text-left group cursor-pointer"
                                                                    >
                                                                        <Bookmark size={15} className="text-amber-500 group-hover:scale-110 transition-transform shrink-0" />
                                                                        <div className="flex flex-col min-w-0">
                                                                            <span className="font-bold text-amber-600 dark:text-amber-400 truncate">
                                                                                Sửa ghi chú ({selectedPositionIds.size} ô)
                                                                            </span>
                                                                            <span className="text-[10px] text-gray-400 font-normal truncate">
                                                                                Cập nhật lý do đánh dấu
                                                                            </span>
                                                                        </div>
                                                                    </button>
                                                                )}
                                                                <button
                                                                    onClick={() => {
                                                                        if (onUnmarkPositions) {
                                                                            onUnmarkPositions(Array.from(selectedPositionIds))
                                                                        } else if (onToggleMark) {
                                                                            onToggleMark(Array.from(selectedPositionIds))
                                                                        }
                                                                        setIsLocationMenuOpen(false)
                                                                    }}
                                                                    className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors text-left group cursor-pointer"
                                                                >
                                                                    <Bookmark size={15} className="fill-rose-500 text-rose-500 group-hover:scale-110 transition-transform shrink-0" />
                                                                    <div className="flex flex-col min-w-0">
                                                                        <span className="font-bold truncate">
                                                                            Bỏ đánh dấu ({selectedPositionIds.size} ô)
                                                                        </span>
                                                                        <span className="text-[10px] text-gray-400 font-normal truncate">
                                                                            Hủy đánh dấu các vị trí
                                                                        </span>
                                                                    </div>
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <button
                                                                onClick={() => {
                                                                    if (onOpenMarkModal) {
                                                                        onOpenMarkModal(Array.from(selectedPositionIds))
                                                                    } else if (onToggleMark) {
                                                                        onToggleMark(Array.from(selectedPositionIds))
                                                                    }
                                                                    setIsLocationMenuOpen(false)
                                                                }}
                                                                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-amber-900/40 rounded-xl transition-colors text-left group cursor-pointer"
                                                            >
                                                                <Bookmark size={15} className="text-amber-500 group-hover:scale-110 transition-transform shrink-0" />
                                                                <div className="flex flex-col min-w-0">
                                                                    <span className="truncate">
                                                                        Đánh dấu ({selectedPositionIds.size} ô)
                                                                    </span>
                                                                    <span className="text-[10px] text-gray-400 font-normal truncate">
                                                                        Đánh dấu kiểm tra & lý do
                                                                    </span>
                                                                </div>
                                                            </button>
                                                        )}
                                                    </>
                                                )}

                                                {/* Khóa / Mở khóa vị trí */}
                                                {onToggleLock && (
                                                    <button
                                                        onClick={() => {
                                                            onToggleLock(Array.from(selectedPositionIds))
                                                            setIsLocationMenuOpen(false)
                                                        }}
                                                        className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-rose-50 dark:hover:bg-rose-900/40 rounded-xl transition-colors text-left group cursor-pointer"
                                                    >
                                                        {allSelectedLocked ? (
                                                            <Unlock size={15} className="text-rose-600 dark:text-rose-400 group-hover:scale-110 transition-transform shrink-0" />
                                                        ) : (
                                                            <Lock size={15} className="text-slate-600 dark:text-slate-300 group-hover:scale-110 transition-transform shrink-0" />
                                                        )}
                                                        <div className="flex flex-col min-w-0">
                                                            <span className={`font-bold truncate ${allSelectedLocked ? 'text-rose-600 dark:text-rose-400' : ''}`}>
                                                                {allSelectedLocked ? `Mở khóa vị trí (${selectedPositionIds.size})` : `Khóa vị trí (${selectedPositionIds.size})`}
                                                            </span>
                                                            <span className="text-[10px] text-gray-400 font-normal truncate">
                                                                {allSelectedLocked ? "Mở khóa vị trí đã chọn" : "Ngăn gán hàng, xuất kho"}
                                                            </span>
                                                        </div>
                                                    </button>
                                                )}

                                                {/* Thiết lập Ô Hàng Lẻ */}
                                                {onOpenLooseModal && (
                                                    <button
                                                        onClick={() => {
                                                            onOpenLooseModal(Array.from(selectedPositionIds))
                                                            setIsLocationMenuOpen(false)
                                                        }}
                                                        className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-amber-900/40 rounded-xl transition-colors text-left group cursor-pointer"
                                                    >
                                                        <PackageOpen size={15} className="text-amber-500 group-hover:scale-110 transition-transform shrink-0" />
                                                        <div className="flex flex-col min-w-0">
                                                            <span className="font-bold text-amber-700 dark:text-amber-300 truncate">
                                                                Ô Hàng Lẻ ({selectedPositionIds.size} ô)
                                                            </span>
                                                            <span className="text-[10px] text-gray-400 font-normal truncate">
                                                                Chủng loại & tính tồn
                                                            </span>
                                                        </div>
                                                    </button>
                                                )}

                                                <button
                                                    onClick={() => {
                                                        if (onUnassignPosition) onUnassignPosition(Array.from(selectedPositionIds))
                                                        setIsLocationMenuOpen(false)
                                                    }}
                                                    disabled={selectedLotIds.size === 0}
                                                    className="w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700/60 rounded-xl transition-colors text-left disabled:opacity-50 group cursor-pointer"
                                                >
                                                    <MapPinOff size={15} className="text-gray-400 group-hover:scale-110 transition-transform shrink-0" />
                                                    <div className="flex flex-col min-w-0">
                                                        <span className="font-bold">Gỡ vị trí</span>
                                                        <span className="text-[10px] text-gray-400 font-normal truncate">Đưa LOT về chưa gán</span>
                                                    </div>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* SUB MENU: TIỆN ÍCH (Gồm: In mã QR, Xuất Excel) */}
                            <div className="relative shrink-0">
                                <button
                                    ref={utilityButtonRef}
                                    onClick={handleToggleUtilityMenu}
                                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl transition-all active:scale-95 whitespace-nowrap shadow-sm cursor-pointer ${isUtilityMenuOpen
                                        ? 'bg-emerald-600 text-white ring-2 ring-emerald-300 dark:ring-emerald-800'
                                        : 'bg-emerald-50/80 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/80 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                                        }`}
                                    title="Tiện ích in ấn & xuất file"
                                >
                                    <Wrench size={15} className={isUtilityMenuOpen ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'} />
                                    <span>Tiện ích</span>
                                    <ChevronDown size={13} className={`transition-transform duration-200 ${isUtilityMenuOpen ? 'rotate-180' : ''}`} />
                                </button>

                                {isUtilityMenuOpen && (
                                    <div
                                        ref={utilityMenuRef}
                                        className="fixed min-w-[210px] bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-700 p-1.5 animate-in fade-in zoom-in-95 duration-150 z-[100] overflow-y-auto"
                                        style={{
                                            top: utilityMenuPos.top,
                                            left: utilityMenuPos.left,
                                            transform: 'translateY(-100%)',
                                            maxHeight: Math.max(180, utilityMenuPos.top - 12)
                                        }}
                                    >
                                        <div className="px-2.5 py-1.5 text-[10px] font-extrabold text-emerald-500 uppercase tracking-wider select-none border-b border-gray-100 dark:border-gray-700/60 mb-1">
                                            Tiện ích & In ấn
                                        </div>

                                        <button
                                            onClick={() => {
                                                onBulkPrint(Array.from(selectedLotIds))
                                                setIsUtilityMenuOpen(false)
                                            }}
                                            disabled={selectedLotIds.size === 0}
                                            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-emerald-50 dark:hover:bg-emerald-900/40 rounded-xl transition-colors text-left disabled:opacity-50 group cursor-pointer"
                                        >
                                            <Printer size={16} className="text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform shrink-0" />
                                            <div className="flex flex-col min-w-0">
                                                <span className="font-bold">In mã QR</span>
                                                <span className="text-[10px] text-gray-400 font-normal">In tem / nhãn QR hàng loạt</span>
                                            </div>
                                        </button>

                                        {onBulkEditDates && (
                                            <button
                                                onClick={() => {
                                                    onBulkEditDates(Array.from(selectedLotIds))
                                                    setIsUtilityMenuOpen(false)
                                                }}
                                                disabled={selectedLotIds.size === 0}
                                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-blue-50 dark:hover:bg-blue-900/40 rounded-xl transition-colors text-left disabled:opacity-50 group cursor-pointer"
                                            >
                                                <Calendar size={16} className="text-blue-600 dark:text-blue-400 group-hover:scale-110 transition-transform shrink-0" />
                                                <div className="flex flex-col min-w-0">
                                                    <span className="font-bold">Đổi ngày</span>
                                                    <span className="text-[10px] text-gray-400 font-normal">Đổi ngày tháng cho các LOT đã chọn</span>
                                                </div>
                                            </button>
                                        )}

                                        {onExportExcel && (
                                            <button
                                                onClick={() => {
                                                    onExportExcel(selectedPositions)
                                                    setIsUtilityMenuOpen(false)
                                                }}
                                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-emerald-50 dark:hover:bg-emerald-900/40 rounded-xl transition-colors text-left group cursor-pointer"
                                            >
                                                <FileSpreadsheet size={16} className="text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform shrink-0" />
                                                <div className="flex flex-col min-w-0">
                                                    <span className="font-bold">Xuất Excel</span>
                                                    <span className="text-[10px] text-gray-400 font-normal">Xuất các vị trí đã chọn ra Excel</span>
                                                </div>
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>


                            {/* SUB MENU: QUẢN LÝ MÃ (Gồm: Đổi mã hàng loạt, Gán mã phụ, Xóa mã phụ) */}
                            <div className="relative shrink-0">
                                <button
                                    ref={tagButtonRef}
                                    onClick={handleToggleTagMenu}
                                    disabled={selectedLotIds.size === 0}
                                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl transition-all active:scale-95 disabled:opacity-50 whitespace-nowrap shadow-sm ${isTagMenuOpen
                                        ? 'bg-teal-600 text-white ring-2 ring-teal-300 dark:ring-teal-800'
                                        : 'bg-teal-50/80 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800/80 hover:bg-teal-100 dark:hover:bg-teal-900/60'
                                        }`}
                                >
                                    <Tag size={15} className={isTagMenuOpen ? 'text-white' : 'text-teal-600 dark:text-teal-400'} />
                                    <span>Quản lý mã</span>
                                    <ChevronDown size={13} className={`transition-transform duration-200 ${isTagMenuOpen ? 'rotate-180' : ''}`} />
                                </button>

                                {isTagMenuOpen && (
                                    <div
                                        ref={tagMenuRef}
                                        className="fixed min-w-[210px] bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-700 p-1.5 animate-in fade-in zoom-in-95 duration-150 z-[100] overflow-y-auto"
                                        style={{
                                            top: tagMenuPos.top,
                                            left: tagMenuPos.left,
                                            transform: 'translateY(-100%)',
                                            maxHeight: Math.max(180, tagMenuPos.top - 12)
                                        }}
                                    >
                                        <div className="px-2.5 py-1.5 text-[10px] font-extrabold text-teal-500 uppercase tracking-wider select-none border-b border-gray-100 dark:border-gray-700/60 mb-1">
                                            Quản lý mã & Tag
                                        </div>

                                        {onBulkChangeProduct && (
                                            <button
                                                onClick={() => {
                                                    onBulkChangeProduct(Array.from(selectedLotIds))
                                                    setIsTagMenuOpen(false)
                                                }}
                                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-teal-50 dark:hover:bg-teal-900/40 rounded-xl transition-colors text-left group"
                                            >
                                                <Layers size={16} className="text-teal-600 dark:text-teal-400 group-hover:scale-110 transition-transform shrink-0" />
                                                <div className="flex flex-col min-w-0">
                                                    <span className="font-bold">Đổi mã hàng loạt</span>
                                                    <span className="text-[10px] text-gray-400 font-normal">Đổi mã sản phẩm cho nhiều LOT</span>
                                                </div>
                                            </button>
                                        )}

                                        {onBulkChangeUnit && (
                                            <button
                                                onClick={() => {
                                                    onBulkChangeUnit(Array.from(selectedLotIds))
                                                    setIsTagMenuOpen(false)
                                                }}
                                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-amber-900/40 rounded-xl transition-colors text-left group"
                                            >
                                                <Scale size={16} className="text-amber-600 dark:text-amber-400 group-hover:scale-110 transition-transform shrink-0" />
                                                <div className="flex flex-col min-w-0">
                                                    <span className="font-bold">Đổi đơn vị tính</span>
                                                    <span className="text-[10px] text-gray-400 font-normal">Đổi đơn vị nhiều LOT, giữ nguyên số lượng</span>
                                                </div>
                                            </button>
                                        )}

                                        <div className="h-px bg-gray-100 dark:bg-gray-700 my-1" />

                                        <button
                                            onClick={() => {
                                                onTag(Array.from(selectedLotIds))
                                                setIsTagMenuOpen(false)
                                            }}
                                            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-teal-50 dark:hover:bg-teal-900/40 rounded-xl transition-colors text-left group"
                                        >
                                            <Tag size={16} className="text-teal-500 group-hover:scale-110 transition-transform shrink-0" />
                                            <div className="flex flex-col min-w-0">
                                                <span className="font-bold">Gán mã phụ</span>
                                                <span className="text-[10px] text-gray-400 font-normal">Gán tag & mã phụ cho LOT</span>
                                            </div>
                                        </button>

                                        <button
                                            onClick={() => {
                                                onDeleteTags(Array.from(selectedLotIds))
                                                setIsTagMenuOpen(false)
                                            }}
                                            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/30 rounded-xl transition-colors text-left group"
                                        >
                                            <Trash2 size={16} className="text-rose-500 group-hover:scale-110 transition-transform shrink-0" />
                                            <div className="flex flex-col min-w-0">
                                                <span className="font-bold">Xóa mã phụ</span>
                                                <span className="text-[10px] text-gray-400 font-normal">Xóa toàn bộ mã phụ đã gán</span>
                                            </div>
                                        </button>
                                    </div>
                                )}
                            </div>


                            {/* Nút 6: Xóa LOT */}
                            <button
                                onClick={() => {
                                    if (selectedLotIds.size > 0) onDeleteLot(Array.from(selectedLotIds))
                                }}
                                disabled={selectedLotIds.size === 0}
                                className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/40 rounded-xl transition-all active:scale-95 disabled:opacity-50 whitespace-nowrap shrink-0"
                                title="Xóa LOT đã chọn"
                            >
                                <Trash2 size={15} className="text-rose-500" />
                                <span>Xóa LOT</span>
                            </button>

                        </div>

                        {/* Close button */}
                        <div className="w-px h-6 bg-gray-200 dark:bg-gray-700 mx-1 shrink-0" />
                        <button
                            onClick={onClear}
                            className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition-colors shrink-0"
                            title="Bỏ chọn tất cả"
                        >
                            <X size={18} />
                        </button>
                    </div>

                    {/* Selected items summary list */}
                    <div className="px-4 py-2 bg-gray-50/80 dark:bg-gray-900/50 max-h-40 overflow-y-auto">
                        {/* Summary Header */}
                        <div className="flex items-center gap-2 mb-2 pb-2 border-b border-gray-200/60 dark:border-gray-800">
                            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Tổng hợp số lượng:</span>
                            <div className="flex flex-wrap gap-3">
                                {Object.entries(totalByUnit).map(([unitKey, { display, qty }]) => (
                                    <div key={unitKey} className="flex items-center gap-1.5">
                                        <span className="text-sm font-black text-blue-600 dark:text-blue-400 tabular-nums">
                                            {qty}
                                        </span>
                                        <span className="text-[10px] font-bold text-gray-500 uppercase">
                                            {display}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="grid grid-cols-[minmax(180px,auto)_110px_90px_minmax(120px,1fr)] gap-y-1">
                            {aggregatedItems.map((item, idx) => {
                                const codesArray = Array.from(item.lotCodes)

                                return (
                                    <div key={`${item.lotId}-${idx}`} className="contents group">
                                        {/* Column 1: SKU & Product Name */}
                                        <div className="flex items-center gap-1.5 min-w-0 py-1.5 pl-3 bg-white dark:bg-gray-800 rounded-l-lg border-y border-l border-gray-200 dark:border-gray-700 group-hover:border-blue-300 dark:group-hover:border-blue-700 transition-colors">
                                            {item.sku && (
                                                <span className="shrink-0 px-1 py-0.5 bg-gray-100 dark:bg-gray-700 text-[10px] text-gray-500 dark:text-gray-400 rounded font-mono font-bold">
                                                    {item.sku.slice(0, 2)}
                                                </span>
                                            )}
                                            <span className="font-bold text-gray-900 dark:text-white truncate text-xs" title={item.productName}>
                                                {item.productName}
                                            </span>
                                        </div>

                                        {/* Column 2: Quantity */}
                                        <div className="flex items-center justify-end py-1.5 bg-white dark:bg-gray-800 border-y border-gray-200 dark:border-gray-700 group-hover:border-blue-300 dark:group-hover:border-blue-700 transition-colors">
                                            <span className="text-blue-600 dark:text-blue-400 font-bold whitespace-nowrap text-xs">
                                                {item.totalQuantity} {item.unit}
                                            </span>
                                        </div>

                                        {/* Column 3: Position Count */}
                                        <div className="flex items-center justify-end py-1.5 bg-white dark:bg-gray-800 border-y border-gray-200 dark:border-gray-700 group-hover:border-blue-300 dark:group-hover:border-blue-700 transition-colors">
                                            <span className="text-gray-400 whitespace-nowrap text-xs">
                                                ({item.positionCount} vị trí)
                                            </span>
                                        </div>

                                        {/* Column 4: Lot Code */}
                                        <div className="flex items-center justify-end py-1.5 pr-3 bg-white dark:bg-gray-800 rounded-r-lg border-y border-r border-gray-200 dark:border-gray-700 group-hover:border-blue-300 dark:group-hover:border-blue-700 transition-colors">
                                            <div className="flex items-center gap-1 min-w-0">
                                                {codesArray.length === 1 ? (
                                                    <span className="text-gray-400 font-mono truncate text-[11px]">
                                                        {codesArray[0]}
                                                    </span>
                                                ) : (
                                                    <span className="text-gray-400 italic truncate text-[11px]">
                                                        {codesArray.length} lô
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}

