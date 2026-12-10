'use client'

import React, { useEffect, useState } from 'react'
import { X, Factory, Wand2, Save, Loader2 } from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { useSystem } from '@/contexts/SystemContext'
import { useUser } from '@/contexts/UserContext'
import { useToast } from '@/components/ui/ToastProvider'
import { Combobox, ComboboxOption } from '@/components/ui/Combobox'

export interface QuickCreatedProduction {
    id: string
    code: string
    name: string
    status: string
    leader_name?: string | null
}

interface QuickProductionModalProps {
    isOpen: boolean
    onClose: () => void
    onCreated?: (production: QuickCreatedProduction) => void
}

const getTodayDateString = () => {
    const d = new Date()
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
}

const buildDatePrefix = (dateStr?: string) => {
    const base = dateStr ? new Date(dateStr) : new Date()
    const d = isNaN(base.getTime()) ? new Date() : base
    const day = String(d.getDate()).padStart(2, '0')
    const month = String(d.getMonth() + 1).padStart(2, '0')
    return `LSX-${day}${month}-`
}

export const QuickProductionModal: React.FC<QuickProductionModalProps> = ({
    isOpen,
    onClose,
    onCreated
}) => {
    const { systemType, currentSystem } = useSystem()
    const { profile } = useUser()
    const { showToast } = useToast()

    const [code, setCode] = useState('')
    const [name, setName] = useState('')
    const [leaderName, setLeaderName] = useState('')
    const [memberOptions, setMemberOptions] = useState<ComboboxOption[]>([])
    const [fetchingMembers, setFetchingMembers] = useState(false)
    const [customerId, setCustomerId] = useState('')
    const [startDate, setStartDate] = useState('')
    const [endDate, setEndDate] = useState('')
    const [description, setDescription] = useState('')
    const [customers, setCustomers] = useState<Array<{ id: string; name: string }>>([])
    const [saving, setSaving] = useState(false)
    const [generatingCode, setGeneratingCode] = useState(false)

    const generateSequentialCode = async (dateStr?: string) => {
        const prefix = buildDatePrefix(dateStr)
        if (!profile?.company_id) {
            setCode(`${prefix}01`)
            return
        }
        setGeneratingCode(true)
        try {
            const { data } = await (supabase.from('productions') as any)
                .select('code')
                .eq('company_id', profile.company_id)
                .ilike('code', `${prefix}%`)

            let maxSeq = 0
            ;(data || []).forEach((row: any) => {
                const rawCode = String(row?.code || '').toUpperCase()
                if (!rawCode.startsWith(prefix)) return
                const suffix = rawCode.slice(prefix.length)
                const num = parseInt(suffix, 10)
                if (!isNaN(num) && num > maxSeq) maxSeq = num
            })
            setCode(`${prefix}${String(maxSeq + 1).padStart(2, '0')}`)
        } catch {
            setCode(`${prefix}01`)
        } finally {
            setGeneratingCode(false)
        }
    }

    useEffect(() => {
        if (!isOpen) return
        const today = getTodayDateString()
        setName('')
        setLeaderName('')
        setCustomerId('')
        setStartDate(today)
        setEndDate('')
        setDescription('')
        generateSequentialCode(today)

        if (systemType) {
            ;(supabase.from('customers') as any)
                .select('id, name')
                .eq('system_code', systemType)
                .order('name', { ascending: true })
                .then(({ data }: any) => {
                    setCustomers(data || [])
                })

            setFetchingMembers(true)
            Promise.all([
                (supabase.from('construction_members') as any)
                    .select('id, full_name')
                    .eq('system_code', systemType)
                    .eq('is_active', true)
                    .order('full_name', { ascending: true }),
                (supabase.from('construction_teams') as any)
                    .select('id, name')
                    .eq('system_code', systemType)
                    .order('name', { ascending: true })
            ])
                .then(([membersRes, teamsRes]) => {
                    const opts: ComboboxOption[] = []
                    ;(membersRes?.data || []).forEach((m: any) => {
                        opts.push({ value: m.full_name, label: `[Thành viên] ${m.full_name}`, type: 'member', id: m.id })
                    })
                    ;(teamsRes?.data || []).forEach((t: any) => {
                        opts.push({ value: t.name, label: `[Đội] ${t.name}`, type: 'team', id: t.id })
                    })
                    setMemberOptions(opts)
                })
                .finally(() => setFetchingMembers(false))
        }
    }, [isOpen, systemType, profile?.company_id])

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!profile?.company_id) {
            showToast('Không xác định được thông tin công ty', 'error')
            return
        }
        const trimmedCode = code.trim().toUpperCase()
        const trimmedName = name.trim()
        if (!trimmedCode || !trimmedName) {
            showToast('Vui lòng nhập Mã và Nội dung lệnh sản xuất', 'warning')
            return
        }

        setSaving(true)
        try {
            const payload = {
                code: trimmedCode,
                name: trimmedName,
                description: description.trim() || null,
                status: 'IN_PROGRESS',
                start_date: startDate ? new Date(startDate).toISOString() : null,
                end_date: endDate ? new Date(endDate).toISOString() : null,
                company_id: profile.company_id,
                customer_id: customerId || null,
                leader_name: leaderName.trim() || null,
                target_system_code: systemType || null,
                production_type: 'NEW',
                updated_at: new Date().toISOString()
            }

            const { data, error } = await (supabase.from('productions') as any)
                .insert([payload])
                .select('id, code, name, status, leader_name')
                .single()

            if (error) {
                if (error.code === '23505') {
                    throw new Error(`Mã lệnh sản xuất "${trimmedCode}" đã tồn tại`)
                }
                throw error
            }

            showToast(`Đã tạo nhanh lệnh sản xuất ${data.code}`, 'success')
            onCreated?.(data)
            onClose()
        } catch (err: any) {
            showToast(err?.message || 'Lỗi khi tạo lệnh sản xuất', 'error')
        } finally {
            setSaving(false)
        }
    }

    if (!isOpen) return null

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
            <div className="bg-white dark:bg-zinc-900 rounded-2xl max-w-xl w-full max-h-[90vh] shadow-2xl border border-stone-200 dark:border-zinc-800 flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
                {/* Header */}
                <div className="px-5 py-3 border-b border-stone-100 dark:border-zinc-800 flex items-center justify-between bg-blue-50/50 dark:bg-blue-950/20 shrink-0">
                    <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-xl bg-blue-600 text-white shadow-md shadow-blue-500/20">
                            <Factory size={16} />
                        </div>
                        <div>
                            <h3 className="font-black text-stone-900 dark:text-white text-sm leading-tight">
                                Tạo lệnh sản xuất nhanh
                            </h3>
                            <p className="text-[11px] text-stone-500 dark:text-stone-400">
                                {currentSystem?.name || systemType} • Không cần chọn sản phẩm trước
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 hover:bg-stone-200/70 dark:hover:bg-zinc-800 rounded-full transition-colors"
                    >
                        <X size={18} className="text-stone-400" />
                    </button>
                </div>

                {/* Form */}
                <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 space-y-3">
                    {/* Row 1: Code + Leader */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-stone-600 dark:text-stone-300 flex items-center justify-between">
                                <span>Mã lệnh SX <span className="text-red-500">*</span></span>
                                <button
                                    type="button"
                                    disabled={generatingCode}
                                    onClick={() => generateSequentialCode(startDate)}
                                    className="text-[11px] font-bold text-blue-600 hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                    <Wand2 size={11} /> {generatingCode ? 'Đang tạo...' : 'Tạo mã mới'}
                                </button>
                            </label>
                            <input
                                type="text"
                                required
                                value={code}
                                onChange={e => setCode(e.target.value.toUpperCase())}
                                className="w-full h-9 px-3 rounded-xl bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 font-mono font-bold text-xs outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                                placeholder="VD: LSX-0912-01"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-bold text-stone-600 dark:text-stone-300">
                                Tổ trưởng / Thành viên
                            </label>
                            <Combobox
                                options={memberOptions}
                                value={leaderName}
                                onChange={val => setLeaderName(val || '')}
                                placeholder="Chọn hoặc nhập tên..."
                                isLoading={fetchingMembers}
                                allowCustom={true}
                                className="w-full h-9"
                            />
                        </div>
                    </div>

                    {/* Row 2: Name */}
                    <div className="space-y-1">
                        <label className="text-xs font-bold text-stone-600 dark:text-stone-300">
                            Tên / Nội dung sản xuất <span className="text-red-500">*</span>
                        </label>
                        <input
                            type="text"
                            required
                            autoFocus
                            value={name}
                            onChange={e => setName(e.target.value)}
                            className="w-full h-9 px-3 rounded-xl bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 font-semibold text-xs outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                            placeholder="VD: Đóng gói đơn hàng ngày 10/12..."
                        />
                    </div>

                    {/* Row 3: Customer + Dates */}
                    <div className={`grid grid-cols-1 ${customers.length > 0 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3`}>
                        {customers.length > 0 && (
                            <div className="space-y-1">
                                <label className="text-xs font-bold text-stone-600 dark:text-stone-300">
                                    Khách hàng / Đối tác
                                </label>
                                <select
                                    value={customerId}
                                    onChange={e => setCustomerId(e.target.value)}
                                    className="w-full h-9 px-2.5 rounded-xl bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs font-medium outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                                >
                                    <option value="">-- Không chọn --</option>
                                    {customers.map(c => (
                                        <option key={c.id} value={c.id}>{c.name}</option>
                                    ))}
                                </select>
                            </div>
                        )}
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-stone-600 dark:text-stone-300">Ngày bắt đầu</label>
                            <input
                                type="date"
                                value={startDate}
                                onChange={e => setStartDate(e.target.value)}
                                className="w-full h-9 px-2.5 rounded-xl bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs font-medium outline-none focus:border-blue-500"
                            />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-stone-600 dark:text-stone-300">Ngày kết thúc</label>
                            <input
                                type="date"
                                value={endDate}
                                onChange={e => setEndDate(e.target.value)}
                                className="w-full h-9 px-2.5 rounded-xl bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs font-medium outline-none focus:border-blue-500"
                            />
                        </div>
                    </div>

                    {/* Row 4: Notes */}
                    <div className="space-y-1">
                        <label className="text-xs font-bold text-stone-600 dark:text-stone-300">
                            Ghi chú <span className="font-normal text-stone-400">(không bắt buộc)</span>
                        </label>
                        <input
                            type="text"
                            value={description}
                            onChange={e => setDescription(e.target.value)}
                            className="w-full h-9 px-3 rounded-xl bg-stone-50 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-xs font-medium outline-none focus:border-blue-500"
                            placeholder="Ghi chú thêm về lệnh sản xuất..."
                        />
                    </div>

                    {/* Footer */}
                    <div className="pt-2 border-t border-stone-100 dark:border-zinc-800 flex items-center justify-end gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl text-xs font-bold text-stone-500 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                        >
                            Hủy
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-500/20 disabled:opacity-50 transition-all active:scale-95"
                        >
                            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                            {saving ? 'Đang tạo...' : 'Tạo lệnh sản xuất'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}
