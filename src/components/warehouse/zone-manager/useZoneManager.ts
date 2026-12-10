import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { useToast } from '@/components/ui/ToastProvider'
import { useSystem } from '@/contexts/SystemContext'
import { LocalZone, LocalPosition, ZoneTemplate, DBZone, TemplateNode } from './types'
import { countPositionsInTree, getRelativeSubzoneMap, transformPositionCode } from './positionCloneUtils'

export function useZoneManager() {
    const { showToast, showConfirm } = useToast()
    const { systemType } = useSystem()

    const [zones, setZones] = useState<LocalZone[]>([])
    const [originalZones, setOriginalZones] = useState<DBZone[]>([])
    const [loading, setLoading] = useState(true)
    const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set())
    const [isSaving, setIsSaving] = useState(false)
    const [templates, setTemplates] = useState<ZoneTemplate[]>([])
    const [positionsMap, setPositionsMap] = useState<Record<string, LocalPosition[]>>({})

    // UI State
    const [addingUnder, setAddingUnder] = useState<string | null>(null)
    const [quickAddCode, setQuickAddCode] = useState('')
    const [quickAddName, setQuickAddName] = useState('')
    const [quickAddCount, setQuickAddCount] = useState(1)
    const [selectedTemplateId, setSelectedTemplateId] = useState<string>('')

    const [editingZone, setEditingZone] = useState<string | null>(null)
    const [editCode, setEditCode] = useState('')
    const [editName, setEditName] = useState('')

    const [savingTemplate, setSavingTemplate] = useState<string | null>(null)
    const [templateName, setTemplateName] = useState('')

    const [addingPositionsTo, setAddingPositionsTo] = useState<string | null>(null)
    const [editingPosition, setEditingPosition] = useState<{ id: string, code: string } | null>(null)
    const [bulkCloningZone, setBulkCloningZone] = useState<LocalZone | null>(null)
    const [copiedSourceZone, setCopiedSourceZone] = useState<LocalZone | null>(null)
    const [pastingTargetZone, setPastingTargetZone] = useState<LocalZone | null>(null)


    // Computed dirty state
    const hasChanges = zones.some(z => z._status && z._status !== 'existing') ||
        Object.values(positionsMap).some(list => list.some(p => p._status && p._status !== 'existing'))

    useEffect(() => {
        if (systemType) {
            fetchZones()
            loadTemplates()
        }
    }, [systemType])

    async function loadTemplates() {
        const { data, error } = await supabase
            .from('zone_templates')
            .select('*')
            .order('created_at', { ascending: false })

        if (!error && data) {
            setTemplates((data as any[]).map(t => ({
                id: t.id,
                name: t.name,
                structure: t.structure as TemplateNode,
                createdAt: t.created_at
            })))
        }
    }

    async function fetchZones(preserveExpanded = false) {
        setLoading(true)

        async function fetchAllZones() {
            let all: any[] = []
            let from = 0
            const limit = 1000
            while (true) {
                const { data, error } = await supabase
                    .from('zones')
                    .select('*')
                    .eq('system_type', systemType)
                    .order('level', { ascending: true })
                    .order('code', { ascending: true })
                    .order('id', { ascending: true })
                    .range(from, from + limit - 1)

                if (error) throw error
                if (!data || data.length === 0) break

                all = [...all, ...data]
                if (data.length < limit) break
                from += limit
            }
            return all
        }

        async function fetchAllZP() {
            let all: any[] = []
            let from = 0
            const limit = 1000
            while (true) {
                const { data, error, count } = await supabase
                    .from('zone_positions')
                    .select('zone_id, positions!inner(*)', { count: 'exact' })
                    .eq('positions.system_type', systemType)
                    .order('zone_id', { ascending: true })
                    // IMPORTANT: position_id cannot be safely ordered with inner join if it's not unique enough, but ascending order on zone_id is usually enough for pagination here
                    .range(from, from + limit - 1)

                if (error) throw error
                if (!data || data.length === 0) break

                all = [...all, ...data]
                if (data.length < limit) break
                from += limit
            }
            return all
        }

        try {
            const data = await fetchAllZones()
            const loadedZones = (data as any[] || []).map(z => ({ ...z, _status: 'existing' } as LocalZone))
            setZones(loadedZones)
            setOriginalZones(data || [])

            const zpData = await fetchAllZP()
            const map: Record<string, LocalPosition[]> = {}
            zpData.forEach((item: any) => {
                if (item.positions && item.zone_id) {
                    if (!map[item.zone_id]) map[item.zone_id] = []
                    map[item.zone_id].push({ ...item.positions, _status: 'existing' })
                }
            })
            Object.keys(map).forEach(key => {
                map[key].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
            })
            setPositionsMap(map)

            if (!preserveExpanded) {
                const rootIds = loadedZones.filter(z => z.level === 0).map(z => z.id)
                setExpandedNodes(new Set(rootIds))
            }
        } catch (error) {
            console.error('Error fetching warehouse data:', error)
        }
        setLoading(false)
    }

    // --- ACTIONS ---

    function generateId() {
        return crypto.randomUUID()
    }

    function toggleExpand(id: string) {
        setExpandedNodes(prev => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }

    function handleQuickAdd(parentId: string | null, code: string, name: string, count: number, templateId?: string) {
        if (!code.trim() || !name.trim()) {
            showToast('Vui lòng nhập mã và tên!', 'warning')
            return
        }

        if (templateId) {
            applyTemplateLocal(parentId, templateId, code, name)
            return
        }

        let level = 0
        if (parentId) {
            const parent = zones.find(z => z.id === parentId)
            if (parent) level = (parent.level || 0) + 1
        }

        const newZones: LocalZone[] = []
        for (let i = 0; i < count; i++) {
            const suffix = count > 1 ? (i + 1).toString() : ''
            newZones.push({
                id: generateId(),
                code: (code.toUpperCase() + suffix).trim(),
                name: name + (count > 1 ? ` ${i + 1}` : ''),
                parent_id: parentId,
                level,
                created_at: new Date().toISOString(),
                _status: 'new',
                system_type: systemType,
                company_id: null,
                is_hall: false,
                is_virtual: false,
                display_order: 0
            })
        }

        setZones(prev => [...prev, ...newZones])
        if (parentId) setExpandedNodes(prev => new Set(prev).add(parentId))
    }

    function applyTemplateLocal(parentId: string | null, templateId: string, baseCode: string, baseName: string) {
        const template = templates.find(t => t.id === templateId)
        if (!template) return

        let parentLevel = -1
        if (parentId) {
            const parent = zones.find(z => z.id === parentId)
            if (parent) parentLevel = parent.level || 0
        }

        const newLocalZones: LocalZone[] = []

        function createFromTemplate(node: TemplateNode, pId: string | null, level: number) {
            const zoneId = generateId()
            newLocalZones.push({
                id: zoneId,
                code: node.code,
                name: node.name,
                parent_id: pId,
                level,
                created_at: new Date().toISOString(),
                _status: 'new',
                system_type: systemType,
                company_id: null,
                is_hall: false,
                is_virtual: false,
                display_order: 0
            })

            for (const child of node.children) {
                createFromTemplate(child, zoneId, level + 1)
            }
        }

        // Root
        const rootId = generateId()
        newLocalZones.push({
            id: rootId,
            code: baseCode.toUpperCase(),
            name: baseName,
            parent_id: parentId,
            level: parentLevel + 1,
            created_at: new Date().toISOString(),
            _status: 'new',
            system_type: systemType,
            company_id: null,
            is_hall: false,
            is_virtual: false,
            display_order: 0
        })

        // Children
        for (const child of template.structure.children) {
            createFromTemplate(child, rootId, parentLevel + 2)
        }

        setZones(prev => [...prev, ...newLocalZones])
        if (parentId) setExpandedNodes(prev => new Set(prev).add(parentId))
    }

    function handleRename(zoneId: string, code: string, name: string) {
        if (!code.trim() || !name.trim()) return

        setZones(prev => prev.map(z => {
            if (z.id === zoneId) {
                const newStatus = z._status === 'new' ? 'new' : 'modified'
                return { ...z, code: code.toUpperCase().trim(), name: name.trim(), _status: newStatus }
            }
            return z
        }))
    }

    function handleSetDisplayOrder(zoneId: string, order: number) {
        setZones(prev => prev.map(z => {
            if (z.id === zoneId) {
                const newStatus = z._status === 'new' ? 'new' : 'modified'
                return { ...z, display_order: order, _status: newStatus }
            }
            return z
        }))
    }

    function handleToggleHall(zoneId: string, isHall: boolean) {
        setZones(prev => prev.map(z => {
            if (z.id === zoneId) {
                const newStatus = z._status === 'new' ? 'new' : 'modified'
                return { ...z, is_hall: isHall, _status: newStatus }
            }
            return z
        }))
    }

    function handleToggleVirtual(zoneId: string, isVirtual: boolean) {
        setZones(prev => prev.map(z => {
            if (z.id === zoneId) {
                const newStatus = z._status === 'new' ? 'new' : 'modified'
                return { ...z, is_virtual: isVirtual, _status: newStatus }
            }
            return z
        }))
    }

    function handleDuplicate(zone: LocalZone) {
        const newZones: LocalZone[] = []
        function duplicateRecursive(originalZone: LocalZone, newParentId: string | null) {
            const newId = generateId()
            const isRoot = originalZone.id === zone.id

            newZones.push({
                ...originalZone,
                id: newId,
                parent_id: newParentId,
                code: isRoot ? originalZone.code + '_COPY' : originalZone.code,
                name: isRoot ? originalZone.name + ' (copy)' : originalZone.name,
                created_at: new Date().toISOString(),
                _status: 'new',
                is_hall: originalZone.is_hall,
                is_virtual: originalZone.is_virtual ?? false
            })

            const children = zones.filter(z => z.parent_id === originalZone.id && z._status !== 'deleted')
            for (const child of children) {
                duplicateRecursive(child, newId)
            }
        }
        duplicateRecursive(zone, zone.parent_id)
        setZones(prev => [...prev, ...newZones])
    }

    function handleBulkClone(zone: LocalZone, fromN: number, toN: number, padLength: number) {
        // Parse the prefix from the zone code/name (e.g. "B01" → prefix "B")
        const codeMatch = zone.code.match(/^(.*?)(\d+)$/)
        const nameMatch = zone.name.match(/^(.*?)(\d+)$/)
        const codePrefix = codeMatch ? codeMatch[1] : zone.code + '_'
        const namePrefix = nameMatch ? nameMatch[1] : zone.name + ' '

        const allNewZones: LocalZone[] = []

        for (let i = fromN; i <= toN; i++) {
            const numStr = String(i).padStart(padLength, '0')
            const newCode = codePrefix + numStr
            const newName = namePrefix + numStr

            function cloneRecursive(originalZone: LocalZone, newParentId: string | null, isRoot: boolean) {
                const newId = generateId()
                allNewZones.push({
                    ...originalZone,
                    id: newId,
                    parent_id: newParentId,
                    code: isRoot ? newCode.toUpperCase() : originalZone.code,
                    name: isRoot ? newName : originalZone.name,
                    created_at: new Date().toISOString(),
                    _status: 'new',
                })
                const children = zones.filter(z => z.parent_id === originalZone.id && z._status !== 'deleted')
                for (const child of children) {
                    cloneRecursive(child, newId, false)
                }
            }

            cloneRecursive(zone, zone.parent_id, true)
        }

        setZones(prev => [...prev, ...allNewZones])
        setBulkCloningZone(null)
        showToast(`Đã tạo ${toN - fromN + 1} zone! Nhớ nhấn Lưu thay đổi.`, 'success')
    }

    function handleDelete(id: string) {
        const idsToDelete = new Set<string>()
        function collectIds(zoneId: string) {
            idsToDelete.add(zoneId)
            const children = zones.filter(z => z.parent_id === zoneId && z._status !== 'deleted')
            for (const child of children) {
                collectIds(child.id)
            }
        }
        collectIds(id)

        setZones(prev => prev.map(z => {
            if (idsToDelete.has(z.id)) {
                return { ...z, _status: 'deleted' }
            }
            return z
        }))
    }

    function handleDeletePosition(posId: string, zoneId: string) {
        setPositionsMap(prev => {
            const list = prev[zoneId] || []
            const updatedList = list.map(p => {
                if (p.id === posId) {
                    if (p._status === 'new') return null
                    return { ...p, _status: 'deleted' as const }
                }
                return p
            }).filter(Boolean) as LocalPosition[]

            return { ...prev, [zoneId]: updatedList }
        })
    }

    function handleRenamePosition(zoneId: string, posId: string, newCode: string) {
        if (!newCode.trim()) return
        setPositionsMap(prev => {
            const list = [...(prev[zoneId] || [])]
            const idx = list.findIndex(p => p.id === posId)
            if (idx !== -1) {
                const original = list[idx]
                const newStatus = original._status === 'new' ? 'new' : 'modified'
                list[idx] = { ...original, code: newCode.trim().toUpperCase(), _status: newStatus }
                list.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
                return { ...prev, [zoneId]: list }
            }
            return prev
        })
    }

    // --- COPY / PASTE POSITIONS ---
    function handleCopyPositions(zone: LocalZone) {
        const count = countPositionsInTree(zone.id, zones, positionsMap)
        if (count === 0) {
            showToast(`Zone "${zone.name}" và các zone con chưa có vị trí nào để sao chép!`, 'warning')
            return
        }
        setCopiedSourceZone(zone)
        showToast(`Đã sao chép ${count} vị trí từ "${zone.name}". Chọn zone đích và bấm "Dán vị trí".`, 'success')
    }

    function handleClearCopiedPositions() {
        setCopiedSourceZone(null)
    }

    function handleOpenPasteModal(targetZone: LocalZone) {
        if (!copiedSourceZone) {
            showToast('Vui lòng sao chép vị trí từ zone nguồn trước!', 'warning')
            return
        }
        if (copiedSourceZone.id === targetZone.id) {
            showToast('Zone đích không thể trùng với zone nguồn!', 'warning')
            return
        }
        setPastingTargetZone(targetZone)
    }

    function handleClosePasteModal() {
        setPastingTargetZone(null)
    }

    function handleConfirmPastePositions(
        sourceZone: LocalZone,
        targetZone: LocalZone,
        searchPrefix: string,
        replacePrefix: string
    ) {
        const sourceRelative = getRelativeSubzoneMap(sourceZone.id, zones)
        const targetRelative = getRelativeSubzoneMap(targetZone.id, zones)

        const updates: Record<string, LocalPosition[]> = {}
        const affectedZoneIds = new Set<string>()
        let totalCloned = 0

        sourceRelative.allSubzones.forEach(sZone => {
            const sPositions = (positionsMap[sZone.id] || []).filter(p => p._status !== 'deleted')
            if (sPositions.length === 0) return

            let sCodePath = ''
            let sNamePath = ''
            if (sZone.id !== sourceZone.id) {
                const chain: string[] = []
                const nameChain: string[] = []
                let curr: LocalZone | undefined = sZone
                while (curr && curr.id !== sourceZone.id) {
                    if (curr.code) chain.unshift(curr.code.trim().toUpperCase())
                    if (curr.name) nameChain.unshift(curr.name.trim().toUpperCase())
                    curr = curr.parent_id ? zones.find(z => z.id === curr?.parent_id) : undefined
                }
                sCodePath = chain.join('/')
                sNamePath = nameChain.join('/')
            }

            let tZone: LocalZone | undefined = undefined
            if (sZone.id === sourceZone.id) {
                tZone = zones.find(z => z.id === targetZone.id)
            } else {
                tZone = targetRelative.byPath.get(sCodePath) || targetRelative.byNamePath.get(sNamePath)
            }

            if (!tZone) return

            affectedZoneIds.add(tZone.id)
            const clonedList: LocalPosition[] = sPositions.map(p => {
                const newCode = transformPositionCode(p.code, searchPrefix, replacePrefix)
                return {
                    id: generateId(),
                    code: newCode.toUpperCase(),
                    display_order: p.display_order,
                    batch_name: `Dán từ ${sourceZone.name}`,
                    created_at: new Date().toISOString(),
                    status: 'active',
                    lot_id: null,
                    _status: 'new',
                    system_type: systemType,
                    company_id: null
                } as unknown as LocalPosition
            })

            updates[tZone.id] = clonedList
            totalCloned += clonedList.length
        })

        if (totalCloned === 0) {
            showToast('Không tìm thấy vị trí nào để sao chép!', 'warning')
            return
        }

        setPositionsMap(prev => {
            const next = { ...prev }
            Object.entries(updates).forEach(([zId, posList]) => {
                const currentList = next[zId] || []
                const existingCodes = new Set(currentList.map(p => p.code))
                const filteredNew = posList.filter(p => !existingCodes.has(p.code))
                next[zId] = [...currentList, ...filteredNew].sort((a, b) =>
                    a.code.localeCompare(b.code, undefined, { numeric: true })
                )
            })
            return next
        })

        // Auto-expand target zone and affected zones
        setExpandedNodes(prev => {
            const next = new Set(prev)
            next.add(targetZone.id)
            affectedZoneIds.forEach(id => {
                let curr: LocalZone | undefined = zones.find(z => z.id === id)
                while (curr) {
                    next.add(curr.id)
                    curr = curr.parent_id ? zones.find(z => z.id === curr?.parent_id) : undefined
                }
            })
            return next
        })

        showToast(`Đã dán thành công ${totalCloned} vị trí vào ${targetZone.name}! Nhớ bấm "Lưu Thay Đổi".`, 'success')
    }

    // --- TEMPLATES ---
    function buildTemplateFromZone(zoneId: string): TemplateNode {
        const zone = zones.find(z => z.id === zoneId)!
        const children = zones.filter(z => z.parent_id === zoneId && z._status !== 'deleted')
        return {
            code: zone.code,
            name: zone.name,
            children: children.map(c => buildTemplateFromZone(c.id))
        }
    }

    async function handleSaveAsTemplate(zoneId: string, name: string) {
        if (!name.trim()) return showToast('Vui lòng nhập tên mẫu!', 'warning')
        const structure = buildTemplateFromZone(zoneId)
        const { error } = await (supabase.from('zone_templates') as any).insert([{ name: name.trim(), structure }])
        if (error) {
            showToast('Lỗi: ' + error.message, 'error')
        } else {
            await loadTemplates()
            showToast(`Đã lưu mẫu "${name}" thành công!`, 'success')
        }
    }

    async function deleteTemplate(templateId: string) {
        if (!await showConfirm('Xóa mẫu này?')) return
        await supabase.from('zone_templates').delete().eq('id', templateId)
        await loadTemplates()
    }

    async function handleDeleteAllZones() {
        if (!await showConfirm('CẢNH BÁO: XÓA SẠCH toàn bộ cấu trúc kho?')) return
        if (!await showConfirm('Xác nhận lần 2: Dữ liệu sẽ mất vĩnh viễn?')) return

        setIsSaving(true)
        try {
            // First, find if any position is occupied before blowing everything up
            const { data: occupied } = await supabase
                .from('positions')
                .select('id, lots!positions_lot_id_fkey!inner(id)')
                .eq('system_type', systemType)
                .limit(1)

            if (occupied && occupied.length > 0) {
                showToast('Lỗi: Cấu trúc hiện tại đang có hàng hóa. Không thể xóa sạch!', 'error')
                setIsSaving(false)
                return
            }

            // Safe chunked deletion
            // Since we can't easily chunk "not eq 000" we just get all IDs then delete in chunks
            const { data: zpData } = await (supabase.from('zone_positions') as any).select('position_id')
            if (zpData && zpData.length > 0) {
                const ids = zpData.map((d: any) => d.position_id)
                for (let i = 0; i < ids.length; i += 100) {
                    await (supabase.from('zone_positions') as any).delete().in('position_id', ids.slice(i, i + 100))
                }
            }

            const { data: pData } = await (supabase.from('positions') as any).select('id')
            if (pData && pData.length > 0) {
                const ids = pData.map((d: any) => d.id)
                for (let i = 0; i < ids.length; i += 100) {
                    await (supabase.from('positions') as any).delete().in('id', ids.slice(i, i + 100))
                }
            }

            const { data: zData } = await (supabase.from('zones') as any).select('id')
            if (zData && zData.length > 0) {
                const ids = zData.map((d: any) => d.id)
                for (let i = 0; i < ids.length; i += 100) {
                    await (supabase.from('zones') as any).delete().in('id', ids.slice(i, i + 100))
                }
            }

            showToast('Đã xóa sạch dữ liệu cấu trúc!', 'success')
            await fetchZones(true)
        } catch (err: any) {
            console.error('Delete all failed:', err)
            showToast('Lỗi: ' + err.message, 'error')
        } finally {
            setIsSaving(false)
        }
    }

    async function handleSaveChanges() {
        if (!await showConfirm('Lưu tất cả thay đổi?')) return
        setIsSaving(true)

        try {
            // --- VALIDATION: Check for occupied positions before deleting ---
            let allPos: LocalPosition[] = []
            Object.values(positionsMap).forEach(list => allPos.push(...list))

            // --- LOCAL VALIDATION: Check for duplicate Position Codes BEFORE saving ---
            const seenCodes = new Set<string>()
            const duplicateCodes = new Set<string>()
            for (const p of allPos) {
                if (p._status === 'deleted') continue;
                if (seenCodes.has(p.code)) {
                    duplicateCodes.add(p.code)
                }
                seenCodes.add(p.code)
            }
            if (duplicateCodes.size > 0) {
                setIsSaving(false)
                showToast(`Lỗi: Có vị trí bị trùng mã: ${Array.from(duplicateCodes).slice(0, 3).join(', ')}${duplicateCodes.size > 3 ? '...' : ''}. Mã vị trí phải là DUY NHẤT. Vui lòng sửa lại!`, 'error')
                return
            }

            const zonesToDelete = zones.filter(z => z._status === 'deleted' && originalZones.some(oz => oz.id === z.id))
            const zoneIdsToDelete = zonesToDelete.map(z => z.id)
            const pIdsDelExplicit = allPos.filter(p => p._status === 'deleted' && p.id).map(p => p.id)

            // Gather all positions that MIGHT be deleted (explicit OR via parent zone deletion)
            let allPotentialPosIds = new Set<string>(pIdsDelExplicit)
            if (zoneIdsToDelete.length > 0) {
                for (let i = 0; i < zoneIdsToDelete.length; i += 100) {
                    const chunk = zoneIdsToDelete.slice(i, i + 100)
                    const { data: zpData } = await (supabase.from('zone_positions') as any).select('position_id').in('zone_id', chunk)
                    if (zpData) (zpData as any[]).forEach(item => allPotentialPosIds.add(item.position_id))
                }
            }

            if (allPotentialPosIds.size > 0) {
                console.log(`Checking occupancy for ${allPotentialPosIds.size} positions before deletion...`)
                const idArr = Array.from(allPotentialPosIds)
                let occupiedList: any[] = []
                for (let i = 0; i < idArr.length; i += 100) {
                    const chunk = idArr.slice(i, i + 100)
                    const { data: occupied, error: occErr } = await supabase
                        .from('positions')
                        .select('code, lot_id, lots!positions_lot_id_fkey!inner(id)')
                        .eq('system_type', systemType)
                        .in('id', chunk)

                    if (occErr) throw occErr
                    if (occupied) occupiedList.push(...occupied)
                }

                if (occupiedList.length > 0) {
                    const codes = occupiedList.map(o => o.code).join(', ')
                    setIsSaving(false)
                    showToast(`Không thể xóa vì vị trí đang có hàng: ${codes}. Vui lòng chuyển hàng đi trước khi xóa.`, 'error')
                    return
                }
            }

            // --- EXECUTION ---
            // Delete Zones (Deepest first)
            zonesToDelete.sort((a, b) => (b.level ?? 0) - (a.level ?? 0))

            if (zoneIdsToDelete.length > 0) {
                // Find associated positions again to be safe
                let posIdsToDelete: string[] = []
                for (let i = 0; i < zoneIdsToDelete.length; i += 100) {
                    const chunk = zoneIdsToDelete.slice(i, i + 100)
                    const { data: zpData } = await (supabase.from('zone_positions') as any).select('position_id').in('zone_id', chunk)
                    if (zpData) posIdsToDelete.push(...zpData.map((item: any) => item.position_id))
                }

                for (let i = 0; i < zoneIdsToDelete.length; i += 100) {
                    const chunk = zoneIdsToDelete.slice(i, i + 100)
                    await (supabase.from('zone_positions') as any).delete().in('zone_id', chunk)
                }

                if (posIdsToDelete.length > 0) {
                    for (let i = 0; i < posIdsToDelete.length; i += 50) { // Smaller chunk for positions
                        const chunk = posIdsToDelete.slice(i, i + 50)
                        const { error: pDelErr } = await supabase.from('positions').delete().in('id', chunk)
                        if (pDelErr) throw pDelErr
                    }
                }

                for (let i = 0; i < zoneIdsToDelete.length; i += 50) {
                    const chunk = zoneIdsToDelete.slice(i, i + 50)
                    const { error } = await supabase.from('zones').delete().in('id', chunk)
                    if (error) throw error
                }
            }

            // Update Zones
            for (const z of zones.filter(z => z._status === 'modified')) {
                const { error } = await (supabase.from('zones') as any).update({ code: z.code, name: z.name, is_hall: z.is_hall, is_virtual: z.is_virtual ?? false, display_order: z.display_order ?? 0 }).eq('id', z.id)
                if (error) throw error
            }

            // Insert Zones
            const newZones = zones.filter(z => z._status === 'new')
            if (newZones.length > 0) {
                newZones.sort((a, b) => (a.level ?? 0) - (b.level ?? 0))
                const cleanZones = newZones.map(z => ({
                    id: z.id, code: z.code, name: z.name, parent_id: z.parent_id, level: z.level, system_type: systemType, is_hall: z.is_hall, is_virtual: z.is_virtual ?? false, display_order: z.display_order ?? 0
                }))
                // Chunk zone inserts just in case there are > 1000 zones
                for (let i = 0; i < cleanZones.length; i += 500) {
                    const chunk = cleanZones.slice(i, i + 500)
                    const { error } = await (supabase.from('zones') as any).insert(chunk)
                    if (error) throw error
                }
            }

            // --- POSITIONS ---
            // Delete Positions (Must delete links FIRST)
            const pIdsDel = pIdsDelExplicit
            if (pIdsDel.length > 0) {
                for (let i = 0; i < pIdsDel.length; i += 100) {
                    const chunk = pIdsDel.slice(i, i + 100)
                    // Delete links first
                    const { error: zpDelErr } = await (supabase.from('zone_positions') as any).delete().in('position_id', chunk)
                    if (zpDelErr) throw zpDelErr

                    // Then delete positions
                    const { error: pDelErr } = await (supabase.from('positions') as any).delete().in('id', chunk)
                    if (pDelErr) throw pDelErr
                }
            }

            // Update Positions (Individual updates because Supabase doesn't support batch update with where by ID easily in some versions)
            for (const p of allPos.filter(p => p._status === 'modified')) {
                const { error: pUpdErr } = await (supabase.from('positions') as any).update({ code: p.code }).eq('id', p.id)
                if (pUpdErr) throw pUpdErr
            }

            // Insert Positions in Batches (Chunked to bypass server limits)
            const unsavedPos = allPos.filter(p => p._status === 'new')
            let posIdMap = new Map<string, string>() // code -> database_id

            if (unsavedPos.length > 0) {
                const CHUNK_SIZE = 500
                console.log(`Saving ${unsavedPos.length} positions in chunks of ${CHUNK_SIZE}...`)

                for (let i = 0; i < unsavedPos.length; i += CHUNK_SIZE) {
                    const chunk = unsavedPos.slice(i, i + CHUNK_SIZE)
                    const posPayloads = chunk.map(p => ({
                        code: p.code,
                        display_order: p.display_order,
                        batch_name: p.batch_name,
                        system_type: systemType
                    }))

                    const { data: upsertedData, error: pInsErr } = await (supabase.from('positions') as any)
                        .upsert(posPayloads, { onConflict: 'code' })
                        .select('id, code')

                    if (pInsErr) {
                        console.error('Position Upsert Chunk Error:', pInsErr)
                        throw new Error(`Lỗi lưu Vị trí (nhóm ${i / CHUNK_SIZE + 1}): ${pInsErr.message}`)
                    }

                    (upsertedData as any[]).forEach(row => {
                        posIdMap.set(row.code, row.id)
                    })
                }

                // Clean old links for ALL affected positions
                const allRealIds = Array.from(posIdMap.values())
                if (allRealIds.length > 0) {
                    console.log(`Cleaning old links for ${allRealIds.length} positions...`)
                    // Chunk deletion if too many (100 to avoid URI too long)
                    for (let i = 0; i < allRealIds.length; i += 100) {
                        const chunkIds = allRealIds.slice(i, i + 100)
                        const { error: ldErr } = await (supabase.from('zone_positions') as any)
                            .delete()
                            .in('position_id', chunkIds)
                        if (ldErr) throw new Error(`Lỗi làm sạch liên kết cũ: ${ldErr.message}`)
                    }
                }
            }

            // Insert Links in Batches (Chunked)
            const newLinks: any[] = []
            for (const [zoneId, localPositions] of Object.entries(positionsMap)) {
                // Find positions that are either specifically marked 'new' or their IDs weren't loaded correctly (defensive)
                const unsavedForZone = localPositions.filter(p => p._status === 'new' || posIdMap.has(p.code))
                unsavedForZone.forEach(p => {
                    const realId = posIdMap.get(p.code)
                    if (realId) {
                        // Check to avoid duplicates in newLinks array
                        if (!newLinks.some(link => link.zone_id === zoneId && link.position_id === realId)) {
                            newLinks.push({ zone_id: zoneId, position_id: realId })
                        }
                    }
                })
            }

            if (newLinks.length > 0) {
                const CHUNK_SIZE = 500
                console.log(`Inserting ${newLinks.length} links in chunks of ${CHUNK_SIZE}...`)
                for (let i = 0; i < newLinks.length; i += CHUNK_SIZE) {
                    const chunkLinks = newLinks.slice(i, i + CHUNK_SIZE)
                    const { error: lInsErr } = await (supabase.from('zone_positions') as any)
                        .insert(chunkLinks)

                    if (lInsErr) {
                        console.error('Link Insert Chunk Error:', lInsErr)
                        throw new Error(`Lỗi lưu Liên kết (nhóm ${i / CHUNK_SIZE + 1}): ${lInsErr.message}`)
                    }
                }
            }

            showToast('Đã lưu thành công!', 'success')
            await fetchZones(true)
        } catch (err: any) {
            console.error('Save failed:', err)
            showToast('Lỗi khi lưu: ' + err.message, 'error')
        } finally {
            setIsSaving(false)
        }
    }

    async function handleDiscardChanges() {
        if (!await showConfirm('Hủy bỏ mọi thay đổi chưa lưu?')) return
        fetchZones(true)
    }

    // Helpers
    function findLeafZones(parentZoneId: string): LocalZone[] {
        const children = zones.filter(z => z.parent_id === parentZoneId && z._status !== 'deleted')
        if (children.length === 0) {
            const zone = zones.find(z => z.id === parentZoneId)
            return zone ? [zone] : []
        }
        return children.flatMap(child => findLeafZones(child.id))
    }

    function buildDefaultPrefix(zoneId: string): string {
        const parts: string[] = []
        let current = zones.find(z => z.id === zoneId)
        while (current) {
            if (current.code) parts.unshift(current.code)
            current = zones.find(z => z.id === current?.parent_id)
        }
        return parts.join('.') + '.V'
    }

    return {

        // State
        zones,
        loading,
        expandedNodes,
        isSaving,
        templates,
        positionsMap,
        hasChanges,

        // UI State
        ui: {
            addingUnder, setAddingUnder,
            quickAddCode, setQuickAddCode,
            quickAddName, setQuickAddName,
            quickAddCount, setQuickAddCount,
            selectedTemplateId, setSelectedTemplateId,
            editingZone, setEditingZone,
            editCode, setEditCode,
            editName, setEditName,
            savingTemplate, setSavingTemplate,
            templateName, setTemplateName,
            addingPositionsTo, setAddingPositionsTo,
            editingPosition, setEditingPosition,
            bulkCloningZone, setBulkCloningZone,
            copiedSourceZone, setCopiedSourceZone,
            pastingTargetZone, setPastingTargetZone
        },

        // Actions
        toggleExpand,
        handleQuickAdd,
        handleRename,
        handleToggleHall,
        handleToggleVirtual,
        handleDuplicate,
        handleBulkClone,
        handleDelete,
        handleDeleteAllZones,
        handleSaveAsTemplate,
        deleteTemplate,
        handleSaveChanges,
        handleDiscardChanges,
        handleSetDisplayOrder,

        // Positions
        setPositionsMap,
        buildDefaultPrefix,
        findLeafZones,
        handleDeletePosition,
        handleRenamePosition,
        generateId,
        handleCopyPositions,
        handleClearCopiedPositions,
        handleOpenPasteModal,
        handleClosePasteModal,
        handleConfirmPastePositions,
        countPositionsInTree: (zoneId: string) => countPositionsInTree(zoneId, zones, positionsMap),

        // Helpers
        buildTree: (parentId: string | null) => zones
            .filter(z => z.parent_id === parentId && z._status !== 'deleted')
            .sort((a, b) => {
                const oa = a.display_order ?? 0
                const ob = b.display_order ?? 0
                if (oa !== ob) return oa - ob
                return (a.code || '').localeCompare(b.code || '')
            }),
        countChildren: (zoneId: string) => {
            const countR = (zId: string): number => {
                const children = zones.filter(z => z.parent_id === zId && z._status !== 'deleted')
                return children.length + children.reduce((sum, c) => sum + countR(c.id), 0)
            }
            return countR(zoneId)
        },
    }
}
