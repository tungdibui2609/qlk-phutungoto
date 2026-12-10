import React, { useState } from 'react'
import { ChevronDown, ChevronRight, Layers, Check, X, Edit2, Plus, Save, Copy, CopyPlus, Package, Trash2, Flag, Cloud, ClipboardCopy, ClipboardPaste } from 'lucide-react'
import Protected from '@/components/auth/Protected'
import { LocalZone, LocalPosition } from './types'
import { QuickAddForm } from './QuickAddForm'

interface ZoneNodeProps {
    zone: LocalZone
    depth?: number
    positions: LocalPosition[]
    childrenZones: LocalZone[]
    expandedNodes: Set<string>
    toggleExpand: (id: string) => void
    ui: any
    handlers: any
    renderZoneNode: (zone: LocalZone, depth: number) => React.ReactNode
}

export function ZoneNode({ zone, depth = 0, positions, childrenZones, expandedNodes, toggleExpand, ui, handlers, renderZoneNode }: ZoneNodeProps) {
    const totalTreePositions = handlers.countPositionsInTree ? handlers.countPositionsInTree(zone.id) : 0
    const hasChildren = childrenZones.length > 0 || positions.length > 0 || totalTreePositions > 0
    const isExpanded = expandedNodes.has(zone.id)
    const isEditing = ui.editingZone === zone.id
    const isSavingTemplate = ui.savingTemplate === zone.id
    const childCount = childrenZones.length
    const posCount = positions.length

    const [editingOrder, setEditingOrder] = useState(false)
    const [orderInput, setOrderInput] = useState('')

    function startEditOrder() {
        setOrderInput(String(zone.display_order ?? 0))
        setEditingOrder(true)
    }

    function commitOrder() {
        const n = parseInt(orderInput)
        if (!isNaN(n)) handlers.handleSetDisplayOrder(zone.id, n)
        setEditingOrder(false)
    }

    // Visual diffs
    const isNew = zone._status === 'new'
    const isModified = zone._status === 'modified'

    return (
        <div className="select-none">
            <div
                className={`flex items-center gap-2 py-2 px-3 rounded-lg group border-l-2 transition-colors
                    ${isNew ? 'bg-green-50 border-green-500 hover:bg-green-100' :
                        isModified ? 'bg-yellow-50 border-yellow-500 hover:bg-yellow-100' :
                            'border-transparent hover:bg-gray-50 dark:hover:bg-gray-700/50'}`}
                style={{ paddingLeft: `${depth * 20 + 12}px` }}
            >
                <button
                    onClick={() => toggleExpand(zone.id)}
                    className={`w-5 h-5 flex items-center justify-center text-gray-400 ${!hasChildren && 'invisible'}`}
                >
                    {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                </button>

                <Layers size={16} className={isNew ? "text-green-500" : isModified ? "text-yellow-600" : "text-orange-500"} />

                {isSavingTemplate ? (
                    <div className="flex items-center gap-2 flex-1">
                        <span className="text-xs text-gray-500">Tên mẫu:</span>
                        <input
                            type="text"
                            value={ui.templateName}
                            onChange={(e: any) => ui.setTemplateName(e.target.value)}
                            className="flex-1 px-2 py-0.5 border rounded text-xs"
                            placeholder="VD: Khu 7 dãy x 5 tầng"
                            autoFocus
                        />
                        <button onClick={() => { handlers.handleSaveAsTemplate(zone.id, ui.templateName); ui.setSavingTemplate(null); ui.setTemplateName('') }} className="p-1 text-green-600 hover:bg-green-50 rounded">
                            <Check size={14} />
                        </button>
                        <button onClick={() => { ui.setSavingTemplate(null); ui.setTemplateName('') }} className="p-1 text-gray-400 hover:bg-gray-100 rounded">
                            <X size={14} />
                        </button>
                    </div>
                ) : isEditing ? (
                    <div className="flex items-center gap-2 flex-1">
                        <input
                            type="text"
                            value={ui.editCode}
                            onChange={(e: any) => ui.setEditCode(e.target.value)}
                            className="w-24 px-2 py-0.5 border rounded text-xs font-mono uppercase"
                            placeholder="Mã"
                        />
                        <input
                            type="text"
                            value={ui.editName}
                            onChange={(e: any) => ui.setEditName(e.target.value)}
                            className="flex-1 px-2 py-0.5 border rounded text-xs"
                            placeholder="Tên"
                        />
                        <button onClick={() => { handlers.handleRename(zone.id, ui.editCode, ui.editName); ui.setEditingZone(null) }} className="p-1 text-green-600 hover:bg-green-50 rounded">
                            <Check size={14} />
                        </button>
                        <button onClick={() => ui.setEditingZone(null)} className="p-1 text-gray-400 hover:bg-gray-100 rounded">
                            <X size={14} />
                        </button>
                    </div>
                ) : (
                    <>
                        <div className="flex-1 min-w-0 flex items-center gap-2">
                            {/* Display order badge */}
                            {editingOrder ? (
                                <input
                                    autoFocus
                                    type="number"
                                    value={orderInput}
                                    onChange={e => setOrderInput(e.target.value)}
                                    onBlur={commitOrder}
                                    onKeyDown={e => { if (e.key === 'Enter') commitOrder(); if (e.key === 'Escape') setEditingOrder(false) }}
                                    className="w-14 px-1.5 py-0.5 text-xs text-center border border-blue-400 rounded-full font-mono bg-white focus:outline-none focus:ring-1 focus:ring-blue-400"
                                    onClick={e => e.stopPropagation()}
                                />
                            ) : (
                                <button
                                    onClick={e => { e.stopPropagation(); startEditOrder() }}
                                    title="Click để đặt thứ tự hiển thị"
                                    className="min-w-[24px] px-1.5 py-0.5 text-[10px] font-mono rounded-full border transition-colors bg-gray-100 border-gray-200 text-gray-500 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-600 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-400"
                                >
                                    #{zone.display_order ?? 0}
                                </button>
                            )}
                            <span className="font-mono text-xs text-gray-500 dark:text-gray-400">{zone.code}</span>
                            <span className="text-sm text-gray-900 dark:text-white font-medium">{zone.name}</span>
                            <span className="text-xs text-gray-400">(L{zone.level})</span>
                            {childCount > 0 && <span className="text-xs text-blue-500">• {childCount} zone con</span>}
                            {posCount > 0 ? (
                                <span className="text-xs text-green-600 font-medium">• {posCount} vị trí</span>
                            ) : totalTreePositions > 0 ? (
                                <span className="text-xs text-emerald-600 font-medium">• {totalTreePositions} vị trí</span>
                            ) : null}
                            {zone.is_hall && <span className="text-[10px] bg-indigo-100 text-indigo-700 px-1 rounded flex items-center gap-0.5"><Flag size={10} /> Sảnh</span>}
                            {zone.is_virtual && <span className="text-[10px] bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded flex items-center gap-0.5" title="Kho ảo / Kho tạm: loại khỏi thống kê vị trí và mặc định ẩn khi In / Xuất sơ đồ"><Cloud size={10} /> Kho ảo</span>}
                            {isNew && <span className="text-[10px] bg-green-100 text-green-700 px-1 rounded">Mới</span>}
                            {isModified && <span className="text-[10px] bg-yellow-100 text-yellow-700 px-1 rounded">Sửa</span>}
                        </div>

                        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                            <Protected permission="warehouse.manage">
                                <button
                                    onClick={() => { ui.setEditingZone(zone.id); ui.setEditCode(zone.code); ui.setEditName(zone.name) }}
                                    className="p-1.5 text-gray-400 hover:text-yellow-600 hover:bg-yellow-50 rounded"
                                    title="Đổi tên"
                                >
                                    <Edit2 size={14} />
                                </button>
                                <button
                                    onClick={() => { ui.setAddingUnder(zone.id); ui.setQuickAddCode(''); ui.setQuickAddName(''); ui.setQuickAddCount(1); ui.setSelectedTemplateId('') }}
                                    className="p-1.5 text-gray-400 hover:text-green-600 hover:bg-green-50 rounded"
                                    title="Thêm zone con"
                                >
                                    <Plus size={14} />
                                </button>
                                <button
                                    onClick={() => handlers.handleToggleHall(zone.id, !zone.is_hall)}
                                    className={`p-1.5 rounded transition-colors ${zone.is_hall ? 'text-indigo-600 bg-indigo-50 hover:bg-indigo-100' : 'text-gray-400 hover:text-indigo-600 hover:bg-indigo-50'}`}
                                    title={zone.is_hall ? "Hủy đánh dấu Sảnh" : "Đánh dấu là Sảnh"}
                                >
                                    <Flag size={14} />
                                </button>
                                <button
                                    onClick={() => handlers.handleToggleVirtual(zone.id, !zone.is_virtual)}
                                    className={`p-1.5 rounded transition-colors ${zone.is_virtual ? 'text-purple-600 bg-purple-50 hover:bg-purple-100' : 'text-gray-400 hover:text-purple-600 hover:bg-purple-50'}`}
                                    title={zone.is_virtual ? "Hủy đánh dấu Kho ảo (Kho tạm)" : "Đánh dấu là Kho ảo / Kho tạm (loại khỏi thống kê vị trí & mặc định ẩn khi In/Xuất sơ đồ)"}
                                >
                                    <Cloud size={14} />
                                </button>
                                {hasChildren && (
                                    <button
                                        onClick={() => { ui.setSavingTemplate(zone.id); ui.setTemplateName('') }}
                                        className="p-1.5 text-gray-400 hover:text-purple-600 hover:bg-purple-50 rounded"
                                        title="Lưu làm mẫu"
                                    >
                                        <Save size={14} />
                                    </button>
                                )}
                                <button
                                    onClick={() => handlers.handleDuplicate(zone)}
                                    className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded"
                                    title="Nhân bản (1 bản)"
                                >
                                    <Copy size={14} />
                                </button>
                                <button
                                    onClick={() => ui.setBulkCloningZone(zone)}
                                    className="p-1.5 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded"
                                    title="Nhân bản hàng loạt (tăng số thứ tự)"
                                >
                                    <CopyPlus size={14} />
                                </button>
                                <button
                                    onClick={() => { ui.setAddingPositionsTo(zone.id) }}
                                    className="p-1.5 text-gray-400 hover:text-orange-600 hover:bg-orange-50 rounded"
                                    title="Tạo vị trí hàng loạt"
                                >
                                    <Package size={14} />
                                </button>
                                {totalTreePositions > 0 && (
                                    <button
                                        onClick={() => handlers.handleCopyPositions(zone)}
                                        className={`p-1.5 rounded transition-colors ${
                                            ui.copiedSourceZone?.id === zone.id
                                                ? 'text-emerald-700 bg-emerald-100 dark:bg-emerald-900/60 ring-1 ring-emerald-400'
                                                : 'text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                                        }`}
                                        title={`Sao chép ${totalTreePositions} vị trí của zone này & zone con`}
                                    >
                                        <ClipboardCopy size={14} />
                                    </button>
                                )}
                                {ui.copiedSourceZone && ui.copiedSourceZone.id !== zone.id && (
                                    <button
                                        onClick={() => handlers.handleOpenPasteModal(zone)}
                                        className="p-1.5 rounded text-orange-600 bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/50 dark:text-orange-400 border border-orange-200 dark:border-orange-800 transition-colors"
                                        title={`Dán vị trí từ [${ui.copiedSourceZone.name}] vào zone này`}
                                    >
                                        <ClipboardPaste size={14} />
                                    </button>
                                )}
                                <button
                                    onClick={() => handlers.handleDelete(zone.id)}
                                    className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded"
                                    title="Xóa"
                                >
                                    <Trash2 size={14} />
                                </button>
                            </Protected>
                        </div>
                    </>
                )}
            </div>

            <QuickAddForm parentId={zone.id} depth={depth + 1} ui={ui} templates={handlers.templates} onAdd={handlers.handleQuickAdd} />

            {hasChildren && isExpanded && (
                <div>
                    {childrenZones.map(child => renderZoneNode(child, depth + 1))}
                    {/* Render Positions */}
                    {positions.filter(p => p._status !== 'deleted').map(pos => {
                        const isEditingPos = ui.editingPosition?.id === pos.id

                        return (
                            <div
                                key={pos.id}
                                className="flex items-center gap-2 py-1 px-3 hover:bg-gray-50 dark:hover:bg-gray-700/50 group/pos border-l-2 border-transparent"
                                style={{ paddingLeft: `${(depth + 1) * 20 + 12}px` }}
                            >
                                <div className="w-5" /> {/* Placeholder for expand arrow */}
                                <Package size={14} className="text-blue-400" />

                                {isEditingPos ? (
                                    <div className="flex items-center gap-1 flex-1">
                                        <input
                                            autoFocus
                                            type="text"
                                            value={ui.editingPosition.code}
                                            onChange={(e) => ui.setEditingPosition({ ...ui.editingPosition, code: e.target.value.toUpperCase() })}
                                            className="w-full px-1 py-0.5 text-xs font-mono border rounded uppercase"
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') { handlers.handleRenamePosition(zone.id, pos.id, ui.editingPosition.code); ui.setEditingPosition(null) }
                                                if (e.key === 'Escape') ui.setEditingPosition(null)
                                            }}
                                        />
                                        <button onClick={() => { handlers.handleRenamePosition(zone.id, pos.id, ui.editingPosition.code); ui.setEditingPosition(null) }} className="p-0.5 text-green-600"><Check size={14} /></button>
                                        <button onClick={() => ui.setEditingPosition(null)} className="p-0.5 text-red-500"><X size={14} /></button>
                                    </div>
                                ) : (
                                    <>
                                        <span className="font-mono text-xs text-gray-700 dark:text-gray-300 select-all">{pos.code}</span>

                                        <div className="flex-1" />

                                        <div className="flex items-center gap-1 opacity-0 group-hover/pos:opacity-100 transition-opacity">
                                            <button
                                                onClick={() => ui.setEditingPosition({ id: pos.id, code: pos.code })}
                                                className="p-1 text-gray-300 hover:text-blue-500"
                                                title="Sửa tên"
                                            >
                                                <Edit2 size={12} />
                                            </button>
                                            <button
                                                onClick={() => handlers.handleDeletePosition(pos.id, zone.id)}
                                                className="p-1 text-gray-300 hover:text-red-500"
                                                title="Xóa vị trí"
                                            >
                                                <Trash2 size={12} />
                                            </button>
                                        </div>
                                    </>
                                )}
                            </div>
                        )
                    })}
                </div>
            )}
        </div>
    )
}
