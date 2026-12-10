'use client'

import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabaseClient'

export interface CompanyInfo {
    name: string
    short_name: string | null
    address: string | null
    phone: string | null
    email: string | null
    tax_code: string | null
    logo_url: string | null
}

interface UsePrintCompanyInfoOptions {
    /** Auth token from URL params (for screenshot service) */
    token?: string | null
    /** company_id from the order being printed (takes priority) */
    orderCompanyId?: string | null
    /** Initial company info passed via URL params (for screenshot service) */
    initialCompanyInfo?: CompanyInfo | null
    /** 
     * If true, fetches company info from user profile if orderCompanyId is missing.
     * Useful for reports (Inventory) that are not tied to a specific order.
     * Default: true 
     */
    fallbackToProfile?: boolean
}

// In-memory cache for company info to prevent multiple calls on same page
const companyInfoCache = new Map<string, CompanyInfo>()
const companyLogoCache = new Map<string, string | null>()

export function invalidateCompanyInfoCache() {
    companyInfoCache.clear()
    companyLogoCache.clear()
}

export function usePrintCompanyInfo(options: UsePrintCompanyInfoOptions = {}) {
    const {
        token,
        orderCompanyId,
        initialCompanyInfo,
        fallbackToProfile = true
    } = options

    const cacheKey = orderCompanyId || 'default'
    const cachedInfo = companyInfoCache.get(cacheKey) || initialCompanyInfo || null
    const cachedLogo = companyLogoCache.get(cacheKey) || initialCompanyInfo?.logo_url || null

    const [companyInfo, setCompanyInfo] = useState<CompanyInfo | null>(cachedInfo)
    const [logoSrc, setLogoSrc] = useState<string | null>(cachedLogo)
    const [loading, setLoading] = useState(!cachedInfo)
    const [loadedKey, setLoadedKey] = useState<string | null>(cachedInfo ? cacheKey : null)

    useEffect(() => {
        let cancelled = false

        const existingCached = companyInfoCache.get(cacheKey) || initialCompanyInfo || null
        const existingLogo = companyLogoCache.get(cacheKey) || initialCompanyInfo?.logo_url || null

        if (existingCached) {
            setCompanyInfo(existingCached)
            setLogoSrc(existingLogo)
            setLoadedKey(cacheKey)
            setLoading(false)
            return
        }

        const runFetch = async () => {
            await fetchCompanyInfo(() => cancelled)
        }

        runFetch()

        // Subscribe to auth changes to retry fetching if session is restored late
        const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
            if (!cancelled && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION')) {
                fetchCompanyInfo(() => cancelled)
            }
        })

        return () => {
            cancelled = true
            subscription.unsubscribe()
        }
    }, [cacheKey, initialCompanyInfo])

    async function fetchCompanyInfo(isCancelled: () => boolean = () => false) {
        if (!isCancelled()) setLoading(true)
        try {
            let companyData: any = null

            // Priority 1: Use company_id from the order
            if (orderCompanyId) {
                const { data } = await supabase
                    .from('company_settings')
                    .select('*')
                    .eq('id', orderCompanyId)
                    .maybeSingle()
                companyData = data
            }

            // Priority 2: Get company_id from user's profile
            if (!companyData && fallbackToProfile) {
                // Determine source: passed token or current session
                if (token) {
                    await supabase.auth.setSession({ access_token: token, refresh_token: '' })
                }

                const { data: { user } } = await supabase.auth.getUser()

                if (user) {
                    const { data: profileData, error: profileError } = await supabase
                        .from('user_profiles')
                        .select('company_id')
                        .eq('id', user.id)
                        .maybeSingle()

                    if (profileError) {
                        // Use warn instead of error to avoid blocking Next.js dev overlay
                        console.warn('Warning fetching user profile:', profileError)
                    }

                    if (!profileData) {
                        console.warn('No profile data found for current user.')
                    }

                    if ((profileData as any)?.company_id) {
                        const { data } = await supabase
                            .from('company_settings')
                            .select('*')
                            .eq('id', (profileData as any).company_id)
                            .maybeSingle()
                        companyData = data
                    }
                }
            }

            if (isCancelled()) return

            if (companyData) {
                companyInfoCache.set(cacheKey, companyData as CompanyInfo)
                setCompanyInfo(companyData as CompanyInfo)

                // Handle secure logo loading
                if (companyData.logo_url) {
                    const url = companyData.logo_url
                    if (token && url.includes('supabase')) {
                        try {
                            const res = await fetch(url, {
                                headers: { Authorization: `Bearer ${token}` }
                            })
                            if (isCancelled()) return
                            if (res.ok) {
                                const blob = await res.blob()
                                const objUrl = URL.createObjectURL(blob)
                                companyLogoCache.set(cacheKey, objUrl)
                                setLogoSrc(objUrl)
                            } else {
                                companyLogoCache.set(cacheKey, url)
                                setLogoSrc(url)
                            }
                        } catch (e) {
                            if (isCancelled()) return
                            companyLogoCache.set(cacheKey, url)
                            setLogoSrc(url)
                        }
                    } else {
                        companyLogoCache.set(cacheKey, url)
                        setLogoSrc(url)
                    }
                }
            } else if (initialCompanyInfo?.logo_url) {
                // Fallback to params info if fetch fails or no data
                setLogoSrc(initialCompanyInfo.logo_url)
            }
        } catch (error) {
            console.error('Error fetching company info:', error)
            // Keep existing companyInfo if valid (don't overwrite with null on error if not necessary)
        } finally {
            if (!isCancelled()) {
                setLoadedKey(cacheKey)
                setLoading(false)
            }
        }
    }

    const isPendingForKey = Boolean(orderCompanyId) && loadedKey !== cacheKey && !cachedInfo

    return {
        companyInfo: companyInfo || cachedInfo,
        logoSrc: logoSrc || cachedLogo,
        loading: loading || isPendingForKey,
        refetch: () => fetchCompanyInfo()
    }
}
