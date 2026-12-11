// IndexedDB cache cho Sơ đồ kho (/warehouses/map)
// Cô lập theo userId + systemType để đảm bảo an toàn đa phân hệ & đa tài khoản (Stale-While-Revalidate)

const DB_NAME = 'anywarehouse_map_cache_v1'
const STORE_NAME = 'snapshots'
const DB_VERSION = 1
const MAX_CACHE_AGE_MS = 1000 * 60 * 60 * 24 // 24 giờ

export interface WarehouseMapSnapshot {
    key: string
    updatedAt: number
    positions: any[]
    zones: any[]
    layouts: any[]
    lots: any[]
    productsById: Record<string, any>
    productionsById: Record<string, any>
    pendingExportItems: Array<{ position_id: string | null; lot_id: string | null }>
    boxLabelsByLotId?: Record<string, any[]>
}

function openMapCacheDB(): Promise<IDBDatabase | null> {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
        return Promise.resolve(null)
    }
    return new Promise((resolve) => {
        try {
            const req = window.indexedDB.open(DB_NAME, DB_VERSION)
            req.onupgradeneeded = () => {
                const db = req.result
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME, { keyPath: 'key' })
                }
            }
            req.onsuccess = () => resolve(req.result)
            req.onerror = () => resolve(null)
        } catch {
            resolve(null)
        }
    })
}

export function buildMapCacheKey(userId: string, systemType: string) {
    return `${userId}::${systemType}`
}

export async function readWarehouseMapCache(
    userId: string,
    systemType: string
): Promise<WarehouseMapSnapshot | null> {
    const db = await openMapCacheDB()
    if (!db) return null

    return new Promise((resolve) => {
        try {
            const tx = db.transaction(STORE_NAME, 'readonly')
            const store = tx.objectStore(STORE_NAME)
            const req = store.get(buildMapCacheKey(userId, systemType))
            req.onsuccess = () => {
                const result = req.result as WarehouseMapSnapshot | undefined
                db.close()
                if (!result || !result.updatedAt) {
                    resolve(null)
                    return
                }
                if (Date.now() - result.updatedAt > MAX_CACHE_AGE_MS) {
                    resolve(null)
                    return
                }
                resolve(result)
            }
            req.onerror = () => {
                db.close()
                resolve(null)
            }
        } catch {
            try { db.close() } catch { /* ignore */ }
            resolve(null)
        }
    })
}

export async function writeWarehouseMapCache(
    userId: string,
    systemType: string,
    payload: Omit<WarehouseMapSnapshot, 'key' | 'updatedAt'>
): Promise<void> {
    const db = await openMapCacheDB()
    if (!db) return

    return new Promise((resolve) => {
        try {
            const tx = db.transaction(STORE_NAME, 'readwrite')
            const store = tx.objectStore(STORE_NAME)
            const record: WarehouseMapSnapshot = {
                ...payload,
                key: buildMapCacheKey(userId, systemType),
                updatedAt: Date.now()
            }
            store.put(record)
            tx.oncomplete = () => {
                db.close()
                resolve()
            }
            tx.onerror = () => {
                db.close()
                resolve()
            }
        } catch {
            try { db.close() } catch { /* ignore */ }
            resolve()
        }
    })
}

export async function patchWarehouseMapBoxLabelsCache(
    userId: string,
    systemType: string,
    boxLabelsByLotId: Record<string, any[]>
): Promise<void> {
    const existing = await readWarehouseMapCache(userId, systemType)
    if (!existing) return
    await writeWarehouseMapCache(userId, systemType, {
        positions: existing.positions,
        zones: existing.zones,
        layouts: existing.layouts,
        lots: existing.lots,
        productsById: existing.productsById,
        productionsById: existing.productionsById,
        pendingExportItems: existing.pendingExportItems,
        boxLabelsByLotId
    })
}
