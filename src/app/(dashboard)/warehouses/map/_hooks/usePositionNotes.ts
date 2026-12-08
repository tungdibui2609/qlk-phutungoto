import { useState, useEffect, useCallback, useMemo } from 'react'
import { useToast } from '@/components/ui/ToastProvider'

interface UsePositionNotesProps {
    systemType: string | null
    initialModules?: any
}

function parsePositionNotesMap(raw: any): Record<string, string> {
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
        console.error('Error parsing position notes:', e)
    }
    return {}
}

export function usePositionNotes({ systemType, initialModules }: UsePositionNotesProps) {
    const { showToast } = useToast()
    const storageKey = useMemo(() => {
        return `warehouse_position_notes_${systemType || 'default'}`
    }, [systemType])

    const [positionNotes, setPositionNotes] = useState<Record<string, string>>(() => {
        if (initialModules?.position_notes) {
            return parsePositionNotesMap(initialModules.position_notes)
        }
        if (typeof window === 'undefined') return {}
        return parsePositionNotesMap(localStorage.getItem(`warehouse_position_notes_${systemType || 'default'}`))
    })

    const saveNotesState = useCallback((newMap: Record<string, string>) => {
        setPositionNotes(newMap)
        if (typeof window !== 'undefined') {
            try {
                localStorage.setItem(storageKey, JSON.stringify(newMap))
            } catch (e) {
                console.error('Error saving position notes to localStorage:', e)
            }
        }
    }, [storageKey])

    const syncFromBackend = useCallback(async () => {
        if (!systemType) return
        try {
            const res = await fetch(`/api/warehouses/positions/note?systemCode=${encodeURIComponent(systemType)}`)
            if (res.ok) {
                const data = await res.json()
                if (data.positionNotes && typeof data.positionNotes === 'object') {
                    saveNotesState(parsePositionNotesMap(data.positionNotes))
                }
            }
        } catch (e) {
            console.warn('Could not sync position notes from API, using local cache:', e)
        }
    }, [systemType, saveNotesState])

    useEffect(() => {
        if (typeof window === 'undefined') return
        const loaded = parsePositionNotesMap(localStorage.getItem(storageKey))
        setPositionNotes(loaded)
        syncFromBackend()
    }, [storageKey, syncFromBackend])

    useEffect(() => {
        const handleStorage = (event: StorageEvent) => {
            if (event.key === storageKey) {
                setPositionNotes(parsePositionNotesMap(event.newValue))
            }
        }
        const handleNotesUpdated = (event: Event) => {
            const detail = (event as CustomEvent<{ systemCode?: string; removedIds?: string[] }>)?.detail
            if (!detail || detail.systemCode !== systemType || !Array.isArray(detail.removedIds) || detail.removedIds.length === 0) {
                return
            }
            setPositionNotes(prev => {
                const next = { ...prev }
                let changed = false
                detail.removedIds!.forEach(id => {
                    if (id in next) {
                        delete next[id]
                        changed = true
                    }
                })
                return changed ? next : prev
            })
        }
        window.addEventListener('storage', handleStorage)
        window.addEventListener('warehouse-position-notes-updated', handleNotesUpdated)
        return () => {
            window.removeEventListener('storage', handleStorage)
            window.removeEventListener('warehouse-position-notes-updated', handleNotesUpdated)
        }
    }, [storageKey, systemType])

    const callBackendApi = useCallback((action: 'set' | 'remove' | 'clear', positionIds?: string[], note?: string) => {
        if (!systemType) return
        fetch('/api/warehouses/positions/note', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                systemCode: systemType,
                positionIds,
                action,
                note
            })
        }).catch(e => console.error('Error syncing position notes with server:', e))
    }, [systemType])

    const getPositionNote = useCallback((id: string): string => {
        return positionNotes[id] || ''
    }, [positionNotes])

    const hasPositionNote = useCallback((idOrIds: string | string[]): boolean => {
        if (Array.isArray(idOrIds)) {
            return idOrIds.some(id => !!positionNotes[id])
        }
        return !!positionNotes[idOrIds]
    }, [positionNotes])

    const setPositionNote = useCallback((idOrIds: string | string[], note: string) => {
        const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds]
        if (!ids.length) return

        const trimmed = note.trim()
        const next = { ...positionNotes }

        if (trimmed) {
            ids.forEach(id => {
                next[id] = trimmed
            })
            saveNotesState(next)
            callBackendApi('set', ids, trimmed)
            showToast(`Đã lưu ghi chú cho ${ids.length} vị trí trống`, 'success')
        } else {
            ids.forEach(id => {
                delete next[id]
            })
            saveNotesState(next)
            callBackendApi('remove', ids)
            showToast(`Đã xóa ghi chú của ${ids.length} vị trí`, 'info')
        }
    }, [positionNotes, saveNotesState, callBackendApi, showToast])

    const removePositionNote = useCallback((idOrIds: string | string[]) => {
        const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds]
        if (!ids.length) return

        const next = { ...positionNotes }
        ids.forEach(id => {
            delete next[id]
        })
        saveNotesState(next)
        callBackendApi('remove', ids)
        showToast(`Đã xóa ghi chú của ${ids.length} vị trí`, 'info')
    }, [positionNotes, saveNotesState, callBackendApi, showToast])

    return {
        positionNotes,
        getPositionNote,
        hasPositionNote,
        setPositionNote,
        removePositionNote,
        refreshPositionNotes: syncFromBackend
    }
}
