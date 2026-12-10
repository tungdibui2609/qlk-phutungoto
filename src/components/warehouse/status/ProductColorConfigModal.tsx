import React, { useState, useEffect, useMemo } from 'react'
import { X, Search, Check, Save, Palette, AlertCircle, Trash2, Sparkles, Shuffle } from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { useSystem } from '@/contexts/SystemContext'
import { useToast } from '@/components/ui/ToastProvider'
import { getProductColorStyle } from '@/lib/warehouseUtils'

interface Product {
    id: string;
    name: string;
    sku: string;
    color: string | null;
    internal_code?: string | null;
    internal_name?: string | null;
    aliases?: string | null;
    sort_order?: number | null;
}

interface ProductColorConfigModalProps {
    onClose: () => void;
    onSaved: () => void;
    displayInternalInfo?: boolean;
}

const PREDEFINED_COLORS = [
    // Row 1
    '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#10b981', '#14b8a6',
    // Row 2
    '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#ec4899',
    // Row 3
    '#f43f5e', '#64748b', '#78716c', '#475569', '#334155', '#1e293b', '#000000', '#ffffff',
    // Row 4 (Expanded)
    '#991b1b', '#9a3412', '#92400e', '#854d0e', '#3f6212', '#166534', '#065f46', '#115e59',
    // Row 5 (Expanded)
    '#155e75', '#075985', '#1e40af', '#3730a3', '#5b21b6', '#6b21a8', '#86198f', '#9d174d'
];

// Danh sách màu đơn sắp xếp xen kẽ tương phản cao (bỏ trắng tinh khó nhìn trên nền sáng)
const AUTO_SINGLE_COLORS = [
    '#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16',
    '#f97316', '#6366f1', '#14b8a6', '#f43f5e', '#eab308', '#0ea5e9', '#a855f7', '#10b981',
    '#d946ef', '#64748b', '#991b1b', '#1e40af', '#166534', '#92400e', '#5b21b6', '#155e75',
    '#9d174d', '#3f6212', '#9a3412', '#3730a3', '#115e59', '#86198f', '#854d0e', '#075985',
    '#065f46', '#6b21a8', '#475569', '#78716c', '#334155', '#1e293b', '#000000'
];

// Tập màu sắc rõ nét dùng để ghép đa màu (2-3 màu) khi số mặt hàng vượt quá số màu đơn
const MULTI_COLOR_BASE = [
    '#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16',
    '#f97316', '#6366f1', '#14b8a6', '#f43f5e', '#eab308', '#0ea5e9', '#a855f7', '#10b981',
    '#d946ef', '#991b1b', '#1e40af', '#166534', '#92400e', '#5b21b6', '#155e75', '#9d174d',
    '#1e293b', '#64748b'
];

function hexToRgb(hex: string): [number, number, number] {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return [128, 128, 128];
    return [
        parseInt(clean.substring(0, 2), 16),
        parseInt(clean.substring(2, 4), 16),
        parseInt(clean.substring(4, 6), 16),
    ];
}

function colorDistance(hex1: string, hex2: string): number {
    const [r1, g1, b1] = hexToRgb(hex1);
    const [r2, g2, b2] = hexToRgb(hex2);
    const rMean = (r1 + r2) / 2;
    const dr = r1 - r2;
    const dg = g1 - g2;
    const db = b1 - b2;
    return Math.sqrt(
        (2 + rMean / 256) * dr * dr +
        4 * dg * dg +
        (2 + (255 - rMean) / 256) * db * db
    );
}

function normalizeColorKey(colorStr: string | null | undefined): string {
    if (!colorStr) return '';
    return colorStr
        .split(',')
        .map(c => c.trim().toLowerCase())
        .filter(Boolean)
        .join(',');
}

function getUnorderedColorKey(colorStr: string | null | undefined): string {
    if (!colorStr) return '';
    return colorStr
        .split(',')
        .map(c => c.trim().toLowerCase())
        .filter(Boolean)
        .sort()
        .join(',');
}

// Tạo danh sách các cặp 2 màu có độ tương phản cao
const AUTO_PAIR_COLORS: string[] = (() => {
    const pairs: string[] = [];
    for (let i = 0; i < MULTI_COLOR_BASE.length; i++) {
        for (let j = i + 1; j < MULTI_COLOR_BASE.length; j++) {
            if (colorDistance(MULTI_COLOR_BASE[i], MULTI_COLOR_BASE[j]) >= 180) {
                pairs.push(`${MULTI_COLOR_BASE[i]},${MULTI_COLOR_BASE[j]}`);
            }
        }
    }
    return pairs;
})();

function hslToHex(h: number, s: number, l: number): string {
    const sat = s / 100;
    const light = l / 100;
    const a = sat * Math.min(light, 1 - light);
    const f = (n: number) => {
        const k = (n + h / 30) % 12;
        const color = light - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
        return Math.round(255 * color).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
}

function pickUniqueColor(
    usedExact: Set<string>,
    usedUnordered: Set<string>,
    excludeExact: string | null = null,
    randomize = true
): string {
    const isAllowed = (candidate: string, checkUnordered: boolean) => {
        const exact = normalizeColorKey(candidate);
        if (!exact || exact === excludeExact || usedExact.has(exact)) return false;
        if (checkUnordered) {
            const unordered = getUnorderedColorKey(candidate);
            if (usedUnordered.has(unordered)) return false;
        }
        return true;
    };

    const pickFrom = (candidates: string[]) => {
        if (candidates.length === 0) return null;
        if (!randomize) return candidates[0];
        return candidates[Math.floor(Math.random() * candidates.length)];
    };

    // Tầng 1: Ưu tiên 1 màu đơn chưa dùng
    const availableSingles = AUTO_SINGLE_COLORS.filter(c => isAllowed(c, true));
    const singlePick = pickFrom(availableSingles);
    if (singlePick) return singlePick;

    // Tầng 2: 2 màu tương phản chưa dùng (khác cả cặp đảo ngược)
    const availablePairs = AUTO_PAIR_COLORS.filter(c => isAllowed(c, true));
    const pairPick = pickFrom(availablePairs);
    if (pairPick) return pairPick;

    // Tầng 2b: 2 màu đảo ngược thứ tự nếu vẫn cần thêm
    const reversedPairs = AUTO_PAIR_COLORS
        .map(p => {
            const [c1, c2] = p.split(',');
            return `${c2},${c1}`;
        })
        .filter(c => isAllowed(c, false));
    const reversedPick = pickFrom(reversedPairs);
    if (reversedPick) return reversedPick;

    // Tầng 3: 3 màu tương phản
    const baseLen = MULTI_COLOR_BASE.length;
    const startOffset = randomize ? Math.floor(Math.random() * baseLen) : 0;
    for (let oi = 0; oi < baseLen; oi++) {
        const i = (oi + startOffset) % baseLen;
        for (let j = i + 1; j < baseLen; j++) {
            if (colorDistance(MULTI_COLOR_BASE[i], MULTI_COLOR_BASE[j]) < 160) continue;
            for (let k = j + 1; k < baseLen; k++) {
                if (
                    colorDistance(MULTI_COLOR_BASE[i], MULTI_COLOR_BASE[k]) < 160 ||
                    colorDistance(MULTI_COLOR_BASE[j], MULTI_COLOR_BASE[k]) < 160
                ) continue;
                const triple = `${MULTI_COLOR_BASE[i]},${MULTI_COLOR_BASE[j]},${MULTI_COLOR_BASE[k]}`;
                if (isAllowed(triple, true)) return triple;
            }
        }
    }

    // Tầng 4 (Fallback tuyệt đối): Sinh màu HSL theo góc vàng đảm bảo không trùng
    for (let step = 0; step < 5000; step++) {
        const hue = (step * 137.508 + (randomize ? Math.random() * 360 : 0)) % 360;
        const sat = 65 + (step % 3) * 10;
        const light = 42 + (step % 4) * 7;
        const hex = hslToHex(hue, sat, light);
        if (isAllowed(hex, false)) return hex;
    }

    return '#3b82f6';
}

function isLight(color: string) {
    if (!color || color === 'transparent') return true;
    const hex = color.startsWith('#') ? color.replace('#', '') : 'ffffff';
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    const brightness = ((r * 299) + (g * 587) + (b * 114)) / 1000;
    return brightness >= 128;
}

export function ProductColorConfigModal({ onClose, onSaved, displayInternalInfo = false }: ProductColorConfigModalProps) {
    const { systemType } = useSystem()
    const { showToast } = useToast()

    const [products, setProducts] = useState<Product[]>([])
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [searchTerm, setSearchTerm] = useState('')

    // Track active selection mode per product: 'primary' | 'secondary' | 'tertiary'
    const [activeMode, setActiveMode] = useState<Record<string, 'primary' | 'secondary' | 'tertiary'>>({})

    // Track modifications
    const [modifications, setModifications] = useState<Record<string, string | null>>({})
    const [orderModifications, setOrderModifications] = useState<Record<string, number | null>>({})
    useEffect(() => {
        if (systemType) {
            fetchProducts()
        }
    }, [systemType])

    async function fetchProducts() {
        setLoading(true)
        try {
            // Attempt with sort_order & aliases
            const { data, error } = await supabase
                .from('products')
                .select('id, name, sku, color, internal_code, internal_name, aliases, sort_order')
                .eq('system_type', systemType)
                .order('sort_order', { ascending: true, nullsFirst: false })
                .order('name')

            if (error) {
                // If column doesn't exist, retry without optional columns
                if (error.code === '42703') { // undefined_column
                    const { data: fallbackData, error: fallbackError } = await supabase
                        .from('products')
                        .select('id, name, sku, color, internal_code, internal_name')
                        .eq('system_type', systemType)
                        .order('name')
                    
                    if (fallbackError) throw fallbackError;
                    setProducts(fallbackData || []);
                } else {
                    throw error;
                }
            } else {
                setProducts(data || []);
            }
            setModifications({});
            setOrderModifications({});
        } catch (error: any) {
            console.error('Error fetching products:', error);
            showToast('Lỗi tải danh sách sản phẩm: ' + error.message, 'error');
        } finally {
            setLoading(false)
        }
    }

    const filteredProducts = useMemo(() => {
        if (!searchTerm) return products;

        const normalize = (str: string) => {
            if (!str) return '';
            return str.toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/đ/g, 'd');
        };

        const term = normalize(searchTerm).trim();
        if (!term) return products;

        const scoredProducts = products.map(p => {
            const normalizedName = normalize(p.name);
            const normalizedSku = p.sku ? normalize(p.sku) : '';
            const normalizedInternalName = p.internal_name ? normalize(p.internal_name) : '';
            const normalizedInternalCode = p.internal_code ? normalize(p.internal_code) : '';
            const normalizedAliases = p.aliases ? normalize(p.aliases) : '';

            let score = 0;

            // Exact match
            if (
                normalizedSku === term ||
                normalizedName === term ||
                normalizedInternalCode === term ||
                normalizedInternalName === term ||
                normalizedAliases === term
            ) {
                score = 100;
            }
            // Starts with match
            else if (
                normalizedAliases.startsWith(term) ||
                normalizedSku.startsWith(term) ||
                normalizedName.startsWith(term) ||
                normalizedInternalCode.startsWith(term) ||
                normalizedInternalName.startsWith(term)
            ) {
                score = 50;
            }
            // Contains match
            else if (
                normalizedAliases.includes(term) ||
                normalizedName.includes(term) ||
                normalizedSku.includes(term) ||
                normalizedInternalName.includes(term) ||
                normalizedInternalCode.includes(term)
            ) {
                score = 10;
            }

            return { product: p, score };
        });

        // Filter out non-matches, sort by score descending, then map back to product
        return scoredProducts
            .filter(item => item.score > 0)
            .sort((a, b) => b.score - a.score)
            .map(item => item.product);
    }, [products, searchTerm]);

    // Đếm các màu đang bị trùng giữa các mặt hàng trong phân hệ hiện tại
    const duplicateColorKeys = useMemo(() => {
        const counts = new Map<string, number>();
        for (const p of products) {
            const colorStr = modifications[p.id] !== undefined ? modifications[p.id] : p.color;
            const key = normalizeColorKey(colorStr);
            if (!key) continue;
            counts.set(key, (counts.get(key) || 0) + 1);
        }
        const dupes = new Set<string>();
        counts.forEach((count, key) => {
            if (count > 1) dupes.add(key);
        });
        return dupes;
    }, [products, modifications]);

    // Tự động cài màu không trùng cho tất cả hàng hóa
    const handleAutoAssignAll = () => {
        if (products.length === 0) return;

        const usedExact = new Set<string>();
        const usedUnordered = new Set<string>();
        const nextMods: Record<string, string | null> = { ...modifications };

        // Xáo trộn nhẹ danh sách màu đơn & cặp màu mỗi lần bấm để tạo bộ màu mới mẻ, không trùng
        const shuffledSingles = [...AUTO_SINGLE_COLORS].sort(() => Math.random() - 0.5);
        const shuffledPairs = [...AUTO_PAIR_COLORS].sort(() => Math.random() - 0.5);
        let singleIdx = 0;
        let pairIdx = 0;

        for (const p of products) {
            let assigned: string | null = null;

            while (singleIdx < shuffledSingles.length) {
                const candidate = shuffledSingles[singleIdx++];
                const exact = normalizeColorKey(candidate);
                if (!usedExact.has(exact)) {
                    assigned = candidate;
                    break;
                }
            }

            if (!assigned) {
                while (pairIdx < shuffledPairs.length) {
                    const candidate = shuffledPairs[pairIdx++];
                    const exact = normalizeColorKey(candidate);
                    const unordered = getUnorderedColorKey(candidate);
                    if (!usedExact.has(exact) && !usedUnordered.has(unordered)) {
                        assigned = candidate;
                        break;
                    }
                }
            }

            if (!assigned) {
                assigned = pickUniqueColor(usedExact, usedUnordered, null, true);
            }

            usedExact.add(normalizeColorKey(assigned));
            usedUnordered.add(getUnorderedColorKey(assigned));
            nextMods[p.id] = assigned;
        }

        setModifications(nextMods);
        showToast(`Đã tự cài màu không trùng cho ${products.length} mặt hàng. Nhấn "Lưu Cấu Hình" để áp dụng.`, 'success');
    };

    // Đổi màu 1 dòng hàng hóa sao cho không trùng với bất kỳ mặt hàng nào khác
    const handleChangeSingleColor = (productId: string) => {
        setModifications(prev => {
            const usedExact = new Set<string>();
            const usedUnordered = new Set<string>();

            for (const p of products) {
                if (p.id === productId) continue;
                const val = prev[p.id] !== undefined ? prev[p.id] : p.color;
                const exact = normalizeColorKey(val);
                const unordered = getUnorderedColorKey(val);
                if (exact) usedExact.add(exact);
                if (unordered) usedUnordered.add(unordered);
            }

            const currentVal = prev[productId] !== undefined
                ? prev[productId]
                : products.find(p => p.id === productId)?.color || null;
            const currentExact = normalizeColorKey(currentVal);

            const nextColor = pickUniqueColor(usedExact, usedUnordered, currentExact, true);
            return {
                ...prev,
                [productId]: nextColor
            };
        });
    };

    const handleColorChange = (productId: string, color: string | null) => {
        setModifications(prev => {
            const currentVal = prev[productId] !== undefined ? prev[productId] : products.find(p => p.id === productId)?.color || null;
            // Ensure we have an array of up to 3 elements
            const colors = [null, null, null] as (string | null)[];
            if (currentVal) {
                const parts = currentVal.split(',');
                if (parts[0]) colors[0] = parts[0];
                if (parts[1]) colors[1] = parts[1];
                if (parts[2]) colors[2] = parts[2];
            }
            
            const mode = activeMode[productId] || 'primary';
            
            if (mode === 'primary') {
                colors[0] = color;
            } else if (mode === 'secondary') {
                colors[1] = color;
            } else {
                colors[2] = color;
            }

            // Cleanup: filter out nulls and join with commas
            const finalColor = colors.filter(Boolean).join(',') || null;

            return {
                ...prev,
                [productId]: finalColor
            };
        });
    };

    const handleSave = async () => {
        const idsToUpdate = Array.from(new Set([...Object.keys(modifications), ...Object.keys(orderModifications)]));
        if (idsToUpdate.length === 0) {
            onClose();
            return;
        }

        setSaving(true);
        try {
            // Chia batch 20 request/lượt để lưu ổn định kể cả khi tự cài màu hàng trăm mặt hàng
            const BATCH_SIZE = 20;
            for (let i = 0; i < idsToUpdate.length; i += BATCH_SIZE) {
                const batch = idsToUpdate.slice(i, i + BATCH_SIZE);
                const results = await Promise.all(
                    batch.map(id => {
                        const updateData: any = {};
                        if (modifications[id] !== undefined) updateData.color = modifications[id];
                        if (orderModifications[id] !== undefined) updateData.sort_order = orderModifications[id];
                        return (supabase.from('products') as any).update(updateData).eq('id', id);
                    })
                );
                const failed = results.find((r: any) => r?.error);
                if (failed?.error) throw failed.error;
            }

            showToast('Đã lưu cấu hình màu sắc sản phẩm thành công', 'success');
            onSaved();
            onClose();
        } catch (error: any) {
            console.error('Error saving product colors:', error);
            showToast('Lỗi khi lưu cấu hình: ' + error.message, 'error');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-200">
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={onClose}></div>

            <div className="relative bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-5xl flex flex-col h-[85vh] overflow-hidden border border-slate-200 dark:border-slate-800 animate-in zoom-in-95">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex-shrink-0">
                    <div className="flex items-center gap-3">
                        <div className="p-2.5 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-xl">
                            <Palette size={24} />
                        </div>
                        <div>
                            <h2 className="text-xl font-bold text-slate-800 dark:text-white">
                                Cài đặt Màu sắc Mặt hàng (Hỗ trợ Đa màu)
                            </h2>
                            <p className="text-sm text-slate-500 mt-0.5">
                                Chọn tối đa 3 màu cho mỗi sản phẩm để phân loại chuyên sâu
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors"
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* Toolbar */}
                <div className="px-6 py-4 bg-slate-50/50 dark:bg-slate-800/20 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
                    <div className="relative flex-1 min-w-[220px] max-w-md">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                        <input
                            type="text"
                            placeholder="Tìm kiếm mặt hàng theo mã, tên hoặc tên tắt..."
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            className="w-full pl-10 pr-4 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-shadow"
                        />
                    </div>
                    <div className="flex items-center flex-wrap gap-3">
                        {duplicateColorKeys.size > 0 && (
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 px-2.5 py-1.5 rounded-lg">
                                <AlertCircle size={14} />
                                Có {duplicateColorKeys.size} màu đang bị trùng
                            </div>
                        )}
                        {Object.keys(modifications).length + Object.keys(orderModifications).length > 0 && (
                            <div className="flex items-center gap-1.5 text-sm font-medium text-amber-600 dark:text-amber-400">
                                <AlertCircle size={16} />
                                Đã thay đổi {Array.from(new Set([...Object.keys(modifications), ...Object.keys(orderModifications)])).length} sản phẩm
                            </div>
                        )}
                        <button
                            type="button"
                            onClick={handleAutoAssignAll}
                            disabled={loading || saving || products.length === 0}
                            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-900/40 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
                            title="Tự động cài màu sắc không trùng lặp cho toàn bộ hàng hóa"
                        >
                            <Sparkles size={15} />
                            Tự cài màu tất cả
                        </button>
                    </div>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50 dark:bg-slate-900 custom-scrollbar relative">
                    {loading ? (
                        <div className="absolute inset-0 flex flex-col items-center justify-center space-y-4">
                            <div className="w-8 h-8 border-4 border-indigo-500/20 border-t-indigo-600 rounded-full animate-spin"></div>
                            <p className="text-slate-500 font-medium text-sm">Đang tải danh sách sản phẩm...</p>
                        </div>
                    ) : filteredProducts.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full text-slate-400">
                            <Search size={48} className="opacity-20 mb-4" />
                            <p>Không tìm thấy mặt hàng nào phù hợp.</p>
                        </div>
                    ) : (
                        <div className="flex flex-col border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm bg-white dark:bg-slate-900">
                            {filteredProducts.map(product => {
                                 const currentColorStr = modifications[product.id] !== undefined
                                    ? modifications[product.id]
                                    : product.color;
                                
                                const currentSortOrder = orderModifications[product.id] !== undefined
                                    ? orderModifications[product.id]
                                    : product.sort_order;
                                
                                const colors = currentColorStr ? currentColorStr.split(',') : [];
                                const c1 = colors[0] || null;
                                const c2 = colors[1] || null;
                                const c3 = colors[2] || null;
                                
                                const mode = activeMode[product.id] || 'primary';
                                const activeColor = mode === 'primary' ? c1 : (mode === 'secondary' ? c2 : c3);
                                const colorKey = normalizeColorKey(currentColorStr);
                                const isDuplicate = Boolean(colorKey) && duplicateColorKeys.has(colorKey);

                                return (
                                    <div key={product.id} className="bg-white dark:bg-slate-800 border-b border-slate-100 dark:border-slate-800 p-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/80 flex flex-col items-start gap-4 group">
                                        <div className="w-full flex flex-col lg:flex-row items-start lg:items-center gap-4 lg:gap-6">
                                            {/* Left Side: Product Info */}
                                            <div className="flex-shrink-0 w-full lg:w-[28%] flex items-start gap-4">
                                                <div
                                                    className="w-14 h-14 rounded-2xl flex-shrink-0 border-2 border-slate-100 dark:border-slate-700 shadow-sm relative flex items-center justify-center overflow-hidden bg-slate-50 dark:bg-slate-900 mt-1"
                                                    style={getProductColorStyle(currentColorStr)}
                                                >
                                                    {!currentColorStr && (
                                                        <div className="absolute w-full h-full flex items-center justify-center">
                                                            <div className="w-full h-0 border-t border-slate-300 dark:border-slate-600 transform -rotate-45"></div>
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="min-w-0 flex-1 flex flex-col pt-0.5">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <h3 className="font-black text-slate-900 dark:text-white text-[13px] leading-tight group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors font-mono uppercase tracking-tight">
                                                            {displayInternalInfo && product.internal_code ? product.internal_code : product.sku || 'N/A'}
                                                        </h3>
                                                        {isDuplicate && (
                                                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                                                                Trùng màu
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-[11px] font-bold text-slate-500 mt-1 line-clamp-2 uppercase tracking-wide">
                                                        {displayInternalInfo && product.internal_name ? product.internal_name : product.name}
                                                    </p>
                                                </div>
                                            </div>

                                            {/* STT Input */}
                                            <div className="flex flex-col gap-1 flex-shrink-0">
                                                <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest pl-1">STT</label>
                                                <input
                                                    type="number"
                                                    value={currentSortOrder ?? ''}
                                                    onChange={(e) => {
                                                        const val = e.target.value === '' ? null : parseInt(e.target.value);
                                                        setOrderModifications(prev => ({ ...prev, [product.id]: val }));
                                                    }}
                                                    placeholder="--"
                                                    className="w-14 px-2 py-1.5 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 rounded-lg text-[11px] font-black text-center focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                                                />
                                            </div>

                                            {/* Mode Selector & Quick Change Button */}
                                            <div className="flex flex-col gap-2 flex-shrink-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <div className="flex bg-slate-100 dark:bg-slate-900 p-1 rounded-lg border border-slate-200 dark:border-slate-800">
                                                        <button
                                                            type="button"
                                                            onClick={() => setActiveMode(prev => ({ ...prev, [product.id]: 'primary' }))}
                                                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[9px] font-black transition-all ${mode === 'primary' ? 'bg-white dark:bg-slate-800 shadow-sm text-indigo-600' : 'text-slate-400 hover:text-slate-600'}`}
                                                        >
                                                            <div className="w-2.5 h-2.5 rounded-full border border-black/10" style={{ backgroundColor: c1 || 'transparent' }}></div>
                                                            CHÍNH
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setActiveMode(prev => ({ ...prev, [product.id]: 'secondary' }))}
                                                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[9px] font-black transition-all ${mode === 'secondary' ? 'bg-white dark:bg-slate-800 shadow-sm text-amber-600' : 'text-slate-400 hover:text-slate-600'}`}
                                                        >
                                                            <div className="w-2.5 h-2.5 rounded-full border border-black/10" style={{ backgroundColor: c2 || 'transparent' }}></div>
                                                            PHỤ 1
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setActiveMode(prev => ({ ...prev, [product.id]: 'tertiary' }))}
                                                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[9px] font-black transition-all ${mode === 'tertiary' ? 'bg-white dark:bg-slate-800 shadow-sm text-emerald-600' : 'text-slate-400 hover:text-slate-600'}`}
                                                        >
                                                            <div className="w-2.5 h-2.5 rounded-full border border-black/10" style={{ backgroundColor: c3 || 'transparent' }}></div>
                                                            PHỤ 2
                                                        </button>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleChangeSingleColor(product.id)}
                                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors shadow-sm ${
                                                            isDuplicate
                                                                ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-900/30 dark:hover:bg-rose-900/50 dark:text-rose-300 dark:border-rose-700'
                                                                : 'bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border-slate-200 hover:border-indigo-300 dark:bg-slate-900 dark:hover:bg-indigo-900/30 dark:text-slate-200 dark:border-slate-700'
                                                        }`}
                                                        title="Đổi sang màu khác không trùng với mặt hàng nào"
                                                    >
                                                        <Shuffle size={13} />
                                                        Đổi màu
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Right Side: Color Selection */}
                                            <div className="flex-1 w-full flex items-center flex-wrap gap-x-1.5 gap-y-2 lg:justify-end">
                                                {PREDEFINED_COLORS.map(c => (
                                                    <button
                                                        type="button"
                                                        key={c}
                                                        onClick={() => handleColorChange(product.id, c)}
                                                        className={`w-6 h-6 rounded-md transition-all border flex items-center justify-center shadow-sm hover:scale-110 ${activeColor === c ? 'ring-2 ring-indigo-500 ring-offset-2 z-10 scale-110 border-white' : 'border-black/5 dark:border-white/5 opacity-80 hover:opacity-100'}`}
                                                        style={{ backgroundColor: c }}
                                                        title={c}
                                                    >
                                                        {activeColor === c && <Check size={12} color={isLight(c) ? '#000' : '#fff'} strokeWidth={4} />}
                                                    </button>
                                                ))}

                                                <div className="w-px h-6 bg-slate-200 dark:bg-slate-700 mx-1 hidden sm:block"></div>

                                                <div className="flex items-center gap-2">
                                                    <div className="relative flex items-center overflow-hidden border border-slate-200 dark:border-slate-700 rounded shadow-sm bg-white dark:bg-slate-900 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors">
                                                        <input
                                                            type="color"
                                                            value={activeColor || '#ffffff'}
                                                            onChange={(e) => handleColorChange(product.id, e.target.value)}
                                                            className="w-6 h-6 p-0 border-0 cursor-pointer bg-transparent"
                                                            title="Màu tùy chọn"
                                                        />
                                                    </div>

                                                    {(c1 || c2 || c3) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleColorChange(product.id, null)}
                                                            className="p-1.5 text-slate-400 hover:text-red-500 transition-colors"
                                                            title="Xóa màu đang chọn"
                                                        >
                                                            <Trash2 size={16} />
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 flex justify-end gap-3 flex-shrink-0">
                    <button
                        onClick={onClose}
                        disabled={saving}
                        className="px-5 py-2.5 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                    >
                        Hủy bỏ
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={saving || (Object.keys(modifications).length === 0 && Object.keys(orderModifications).length === 0)}
                        className="px-6 py-2.5 rounded-lg text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-600/20 transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {saving ? (
                            <>
                                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                                Đang lưu...
                            </>
                        ) : (
                            <>
                                <Save size={16} />
                                Lưu Cấu Hình
                            </>
                        )}
                    </button>
                </div>
            </div>
        </div>
    )
}
