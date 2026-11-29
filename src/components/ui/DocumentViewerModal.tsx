'use client'

import { useEffect, useState } from 'react'
import { X, ZoomIn, Download, ChevronLeft, ChevronRight } from 'lucide-react'

export interface DocumentViewerItem {
    url: string
    title?: string
    thumbUrl?: string
}

interface DocumentViewerModalProps {
    isOpen: boolean
    onClose: () => void
    url: string
    title?: string
    items?: DocumentViewerItem[]
    initialIndex?: number
}

export default function DocumentViewerModal({
    isOpen,
    onClose,
    url,
    title,
    items,
    initialIndex = 0,
}: DocumentViewerModalProps) {
    const list: DocumentViewerItem[] =
        Array.isArray(items) && items.length > 0
            ? items
            : url
                ? [{ url, title }]
                : []

    const [currentIdx, setCurrentIdx] = useState(initialIndex)
    const [touchStartX, setTouchStartX] = useState<number | null>(null)

    useEffect(() => {
        if (!isOpen) return
        const clamped = Math.max(0, Math.min(Math.max(0, list.length - 1), initialIndex))
        setCurrentIdx(clamped)
    }, [isOpen, initialIndex, list.length])

    const hasMultiple = list.length > 1
    const activeItem = list[currentIdx] || { url, title }
    const activeUrl = activeItem?.url || url
    const activeTitle = activeItem?.title || title || 'Xem tài liệu'

    const goPrev = () => setCurrentIdx(i => Math.max(0, i - 1))
    const goNext = () => setCurrentIdx(i => Math.min(list.length - 1, i + 1))

    useEffect(() => {
        if (!isOpen) return
        const handleKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose()
            else if (e.key === 'ArrowLeft' && hasMultiple) goPrev()
            else if (e.key === 'ArrowRight' && hasMultiple) goNext()
        }
        window.addEventListener('keydown', handleKey)
        return () => window.removeEventListener('keydown', handleKey)
    }, [isOpen, hasMultiple, list.length, onClose])

    if (!isOpen) return null

    const isDirectImage =
        activeUrl &&
        /\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i.test(activeUrl) &&
        !activeUrl.includes('drive.google.com')

    return (
        <div
            className="fixed inset-0 z-[200] flex items-center justify-center bg-black/90 backdrop-blur-sm animate-in fade-in duration-200 p-4"
            onClick={onClose}
        >
            <div
                className="relative w-full h-full max-w-6xl max-h-[92vh] flex flex-col bg-zinc-900 rounded-[24px] overflow-hidden shadow-2xl animate-in zoom-in-95 duration-300"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="absolute top-0 left-0 right-0 p-4 flex items-center justify-between bg-gradient-to-b from-black/85 to-transparent z-20 shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2.5 rounded-2xl bg-white/10 backdrop-blur-md shrink-0">
                            <ZoomIn className="text-white w-5 h-5" />
                        </div>
                        <h2 className="text-white font-black uppercase tracking-widest text-sm drop-shadow-md truncate">
                            {activeTitle}
                            {hasMultiple ? ` (${currentIdx + 1}/${list.length})` : ''}
                        </h2>
                    </div>
                    
                    <div className="flex items-center gap-2 shrink-0">
                        <a 
                            href={activeUrl} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white backdrop-blur-md transition-colors"
                            title="Mở tab mới / Tải xuống"
                        >
                            <Download className="w-5 h-5" />
                        </a>
                        <button 
                            onClick={onClose} 
                            className="p-2.5 rounded-full bg-red-500/80 hover:bg-red-600 text-white backdrop-blur-md transition-colors shadow-lg cursor-pointer"
                            title="Đóng (ESC)"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                </div>

                {/* Content + Prev/Next Buttons */}
                <div
                    className="relative flex-1 w-full h-full bg-black flex items-center justify-center overflow-hidden p-2 pt-20 pb-4"
                    onTouchStart={e => setTouchStartX(e.touches?.[0]?.clientX ?? null)}
                    onTouchEnd={e => {
                        if (touchStartX === null || !hasMultiple) return
                        const endX = e.changedTouches?.[0]?.clientX ?? touchStartX
                        const diff = endX - touchStartX
                        if (diff > 45) goPrev()
                        else if (diff < -45) goNext()
                        setTouchStartX(null)
                    }}
                >
                    {hasMultiple && currentIdx > 0 && (
                        <button
                            type="button"
                            onClick={goPrev}
                            className="absolute left-4 top-1/2 -translate-y-1/2 z-20 w-12 h-12 rounded-full bg-zinc-900/80 hover:bg-zinc-800 border border-white/25 text-white flex items-center justify-center shadow-xl transition cursor-pointer"
                            title="Ảnh trước (←)"
                        >
                            <ChevronLeft className="w-7 h-7" />
                        </button>
                    )}

                    {activeUrl ? (
                        isDirectImage ? (
                            <img
                                src={activeUrl}
                                alt={activeTitle}
                                referrerPolicy="no-referrer"
                                className="max-w-full max-h-full object-contain rounded-xl shadow-inner select-none"
                            />
                        ) : (
                            <iframe 
                                key={activeUrl}
                                src={activeUrl.includes('drive.google.com') ? activeUrl.replace('/view', '/preview') : activeUrl} 
                                className="w-full h-full rounded-xl bg-white/5 border-none shadow-inner"
                                title={activeTitle}
                                allowFullScreen
                            />
                        )
                    ) : (
                        <div className="text-stone-500 font-bold uppercase tracking-widest text-xs">
                            Không tải được tài liệu
                        </div>
                    )}

                    {hasMultiple && currentIdx < list.length - 1 && (
                        <button
                            type="button"
                            onClick={goNext}
                            className="absolute right-4 top-1/2 -translate-y-1/2 z-20 w-12 h-12 rounded-full bg-zinc-900/80 hover:bg-zinc-800 border border-white/25 text-white flex items-center justify-center shadow-xl transition cursor-pointer"
                            title="Ảnh tiếp theo (→)"
                        >
                            <ChevronRight className="w-7 h-7" />
                        </button>
                    )}
                </div>

                {/* Bottom Thumbnail Strip khi có nhiều ảnh */}
                {hasMultiple && (
                    <div className="shrink-0 bg-zinc-950/95 border-t border-zinc-800 px-4 py-2.5 flex items-center justify-center gap-2 overflow-x-auto">
                        {list.map((it, idx) => (
                            <button
                                key={`${it.url}-${idx}`}
                                type="button"
                                onClick={() => setCurrentIdx(idx)}
                                className={`relative w-14 h-14 rounded-xl overflow-hidden border-2 shrink-0 transition cursor-pointer ${
                                    idx === currentIdx
                                        ? 'border-emerald-400 scale-105 opacity-100'
                                        : 'border-zinc-700 opacity-55 hover:opacity-90'
                                }`}
                                title={it.title || `Ảnh ${idx + 1}`}
                            >
                                <img
                                    src={it.thumbUrl || it.url}
                                    alt={it.title || ''}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover bg-zinc-900"
                                />
                                <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/75 text-[9px] font-black text-white">
                                    {idx + 1}
                                </span>
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    )
}
