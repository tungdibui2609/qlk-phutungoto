'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X, Zap, Check } from 'lucide-react'
import { calculateSearchScore, matchSearch } from '@/lib/searchUtils'
import {
    SimpleProductOption,
    parseProductAliases,
} from '@/lib/simpleProductionPlanService'

interface SimpleProductAutocompleteProps {
    products: SimpleProductOption[]
    valueProductId: string | null
    valueProductName: string
    onSelect: (product: SimpleProductOption) => void
    onClear: () => void
    placeholder?: string
}

export function SimpleProductAutocomplete({
    products,
    valueProductId,
    valueProductName,
    onSelect,
    onClear,
    placeholder = 'Gõ tên viết tắt, mã SKU hoặc tên sản phẩm...',
}: SimpleProductAutocompleteProps) {
    const [query, setQuery] = useState(valueProductName || '')
    const [open, setOpen] = useState(false)
    const [highlightIdx, setHighlightIdx] = useState(0)
    const containerRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        setQuery(valueProductName || '')
    }, [valueProductName, valueProductId])

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setOpen(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    const selectedProduct = useMemo(
        () => (valueProductId ? products.find(p => p.id === valueProductId) || null : null),
        [products, valueProductId]
    )

    const suggestions = useMemo(() => {
        const term = query.trim()
        if (!term) {
            return products.slice(0, 15).map(p => {
                const aliasList = parseProductAliases(p.aliases)
                return {
                    product: p,
                    score: 1,
                    matchedAlias: aliasList[0],
                    allAliases: aliasList,
                }
            })
        }

        const matched: Array<{
            product: SimpleProductOption
            score: number
            matchedAlias?: string
            allAliases: string[]
        }> = []

        for (const p of products) {
            if (!matchSearch(p, term)) continue
            const score = calculateSearchScore(p, term)
            if (score <= 0) continue

            const aliasList = parseProductAliases(p.aliases)
            const matchedAlias = aliasList.find(a => matchSearch(a, term)) || aliasList[0]

            matched.push({ product: p, score, matchedAlias, allAliases: aliasList })
        }

        return matched.sort((a, b) => b.score - a.score).slice(0, 20)
    }, [products, query])

    useEffect(() => {
        setHighlightIdx(0)
    }, [query, open])

    const handlePick = (p: SimpleProductOption) => {
        onSelect(p)
        setQuery(p.name)
        setOpen(false)
    }

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
            setOpen(true)
            return
        }
        if (!open || suggestions.length === 0) return

        if (e.key === 'ArrowDown') {
            e.preventDefault()
            setHighlightIdx(prev => (prev + 1) % suggestions.length)
        } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setHighlightIdx(prev => (prev - 1 + suggestions.length) % suggestions.length)
        } else if (e.key === 'Enter') {
            e.preventDefault()
            const item = suggestions[highlightIdx]
            if (item) handlePick(item.product)
        } else if (e.key === 'Escape') {
            setOpen(false)
        }
    }

    const selectedAliases = useMemo(
        () => parseProductAliases(selectedProduct?.aliases),
        [selectedProduct]
    )

    return (
        <div ref={containerRef} className="relative w-full">
            <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 pointer-events-none" />
                <input
                    type="text"
                    value={query}
                    onFocus={() => setOpen(true)}
                    onKeyDown={handleKeyDown}
                    onChange={e => {
                        setQuery(e.target.value)
                        setOpen(true)
                        if (valueProductId) onClear()
                    }}
                    placeholder={placeholder}
                    className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                />
                {(query || valueProductId) && (
                    <button
                        type="button"
                        onClick={() => {
                            setQuery('')
                            onClear()
                            setOpen(true)
                        }}
                        className="absolute right-2 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200"
                        title="Xóa chọn"
                    >
                        <X className="w-3.5 h-3.5" />
                    </button>
                )}
            </div>

            {selectedProduct && (
                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {selectedProduct.sku && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-[10px] font-mono text-stone-600 dark:text-stone-300">
                            SKU: {selectedProduct.sku}
                        </span>
                    )}
                    {selectedAliases.length > 0 && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-900/30 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                            <Zap className="w-2.5 h-2.5" />
                            {selectedAliases[0]}
                        </span>
                    )}
                </div>
            )}

            {open && (
                <div className="absolute z-50 left-0 mt-1 w-full sm:min-w-[420px] max-h-64 overflow-y-auto rounded-xl border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-xl divide-y divide-stone-100 dark:divide-zinc-800">
                    {suggestions.length === 0 ? (
                        <div className="px-3 py-3 text-xs text-stone-500">
                            Không tìm thấy sản phẩm khớp &ldquo;{query}&rdquo;
                        </div>
                    ) : (
                        suggestions.map(({ product: p, matchedAlias }, idx) => {
                            const isSelected = p.id === valueProductId
                            const isHighlighted = idx === highlightIdx
                            return (
                                <button
                                    key={p.id}
                                    type="button"
                                    onMouseEnter={() => setHighlightIdx(idx)}
                                    onMouseDown={e => {
                                        e.preventDefault()
                                        handlePick(p)
                                    }}
                                    className={`w-full text-left px-3 py-2 transition-colors flex flex-col gap-0.5 ${
                                        isHighlighted
                                            ? 'bg-orange-50 dark:bg-orange-950/40'
                                            : 'hover:bg-stone-50 dark:hover:bg-zinc-800/60'
                                    }`}
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <span className="text-xs font-medium text-stone-900 dark:text-stone-100 leading-snug">
                                            {p.name}
                                        </span>
                                        <div className="flex items-center gap-1 shrink-0">
                                            {p.unit && (
                                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-stone-300">
                                                    {p.unit}
                                                </span>
                                            )}
                                            {isSelected && <Check className="w-3.5 h-3.5 text-orange-600" />}
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-stone-500">
                                        {matchedAlias && (
                                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 font-semibold">
                                                <Zap className="w-2.5 h-2.5" />
                                                {matchedAlias}
                                            </span>
                                        )}
                                        {p.sku && <span className="font-mono">SKU: {p.sku}</span>}
                                        {p.internal_code && (
                                            <span className="font-mono text-stone-400">NB: {p.internal_code}</span>
                                        )}
                                    </div>
                                </button>
                            )
                        })
                    )}
                </div>
            )}
        </div>
    )
}
