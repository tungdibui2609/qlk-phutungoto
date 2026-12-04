'use client'

import { useEffect, useState } from 'react'
import { AccountingPeriod } from '@/lib/accountingPeriodUtils'

export function useAccountingLockDate(systemType?: string | null, enabled = true) {
    const [activePeriod, setActivePeriod] = useState<AccountingPeriod | null>(null)
    const [activeLockDate, setActiveLockDate] = useState<string | null>(null)

    useEffect(() => {
        if (!enabled || !systemType) {
            setActivePeriod(null)
            setActiveLockDate(null)
            return
        }
        let cancelled = false
        async function load() {
            try {
                const res = await fetch(`/api/inventory/periods?systemType=${encodeURIComponent(systemType!)}`)
                const data = await res.json()
                if (!cancelled && data.ok) {
                    setActivePeriod(data.activePeriod || null)
                    setActiveLockDate(data.activeLockDate || null)
                }
            } catch {
                // Bỏ qua lỗi mạng nhẹ
            }
        }
        load()
        return () => {
            cancelled = true
        }
    }, [systemType, enabled])

    return { activePeriod, activeLockDate }
}
