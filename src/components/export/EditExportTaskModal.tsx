'use client'

import React, { useState, useEffect } from 'react'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter
} from "@/components/ui/Dialog"
import { Loader2, Save } from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { useToast } from '@/components/ui/ToastProvider'
import { useSystem } from '@/contexts/SystemContext'
import { logActivity } from '@/lib/audit'
import { fetchSimplePlans, SimpleProductionPlan } from '@/lib/simpleProductionPlanService'

interface EditExportTaskModalProps {
    isOpen: boolean
    onClose: () => void
    task: {
        id: string
        code: string
        created_at: string
        notes?: string | null
        simple_plan_id?: string | null
    }
    onSuccess: () => void
}

export function EditExportTaskModal({
    isOpen,
    onClose,
    task,
    onSuccess
}: EditExportTaskModalProps) {
    const { showToast } = useToast()
    const { currentSystem, hasModule } = useSystem()
    const hasSimplePlanModule = hasModule('simple_production_plan')

    const [loading, setLoading] = useState(false)
    const [code, setCode] = useState('')
    const [createdAt, setCreatedAt] = useState('')
    const [notes, setNotes] = useState('')
    const [simplePlanId, setSimplePlanId] = useState('')
    const [simplePlans, setSimplePlans] = useState<SimpleProductionPlan[]>([])

    // Initialize inputs when task or modal changes
    useEffect(() => {
        if (isOpen && task) {
            setCode(task.code || '')
            setNotes(task.notes || '')
            setSimplePlanId(task.simple_plan_id || '')
            if (task.created_at) {
                const date = new Date(task.created_at)
                const offset = date.getTimezoneOffset() * 60000
                setCreatedAt(new Date(date.getTime() - offset).toISOString().slice(0, 16))
            } else {
                setCreatedAt('')
            }
            if (hasSimplePlanModule && currentSystem?.code) {
                fetchSimplePlans(currentSystem.code)
                    .then(list =>
                        setSimplePlans(
                            list.filter(
                                p =>
                                    (p.status !== 'COMPLETED' && p.status !== 'CANCELLED') ||
                                    p.id === task.simple_plan_id
                            )
                        )
                    )
                    .catch(() => setSimplePlans([]))
            }
        }
    }, [isOpen, task, hasSimplePlanModule, currentSystem?.code])

    async function handleSave() {
        if (!code.trim()) {
            showToast('Vui lòng nhập tên lệnh xuất', 'error')
            return
        }

        try {
            setLoading(true)

            // Update Task
            const updatePayload: Record<string, any> = {
                code: code.trim(),
                notes: notes.trim(),
                created_at: createdAt ? new Date(createdAt).toISOString() : new Date().toISOString(),
                updated_at: new Date().toISOString()
            }
            if (hasSimplePlanModule) {
                updatePayload.simple_plan_id = simplePlanId || null
            }

            const { error: updateError } = await (supabase
                .from('export_tasks') as any)
                .update(updatePayload)
                .eq('id', task.id)

            if (updateError) throw updateError

            // Log activity
            await logActivity({
                supabase,
                tableName: 'export_tasks',
                recordId: task.id,
                action: 'UPDATE',
                oldData: {
                    code: task.code,
                    notes: task.notes,
                    created_at: task.created_at
                },
                newData: {
                    code: code.trim(),
                    notes: notes.trim(),
                    created_at: createdAt ? new Date(createdAt).toISOString() : null
                },
                systemCode: currentSystem?.code || null
            })

            showToast('Cập nhật lệnh xuất thành công', 'success')
            onSuccess()
            onClose()

        } catch (error: any) {
            console.error(error)
            showToast('Lỗi cập nhật lệnh: ' + error.message, 'error')
        } finally {
            setLoading(false)
        }
    }

    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>Sửa Thông Tin Lệnh Xuất</DialogTitle>
                </DialogHeader>

                <div className="space-y-4 py-4">
                    <div className="space-y-2">
                        <label className="text-sm font-medium leading-none dark:text-stone-300">
                            Tên lệnh xuất
                        </label>
                        <input
                            className="flex h-10 w-full rounded-md border border-stone-200 bg-transparent px-3 py-2 text-sm ring-offset-white placeholder:text-stone-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:border-stone-800 dark:bg-stone-950 dark:placeholder:text-stone-400 dark:text-stone-100"
                            value={code}
                            onChange={e => setCode(e.target.value)}
                            placeholder="Nhập tên lệnh xuất..."
                        />
                    </div>
                    <div className="space-y-2">
                        <label className="text-sm font-medium leading-none dark:text-stone-300">
                            Ngày giờ lệnh xuất
                        </label>
                        <input
                            type="datetime-local"
                            className="flex h-10 w-full rounded-md border border-stone-200 bg-transparent px-3 py-2 text-sm ring-offset-white placeholder:text-stone-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:border-stone-800 dark:bg-stone-950 dark:placeholder:text-stone-400 dark:text-stone-100"
                            value={createdAt}
                            onChange={e => setCreatedAt(e.target.value)}
                        />
                    </div>
                    {hasSimplePlanModule && (
                        <div className="space-y-2">
                            <label className="text-sm font-medium leading-none text-orange-700 dark:text-orange-300">
                                Liên kết Kế hoạch Sản xuất (tùy chọn)
                            </label>
                            <select
                                className="flex h-10 w-full rounded-md border border-orange-200 bg-orange-50/40 px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 dark:border-orange-900/60 dark:bg-stone-950 dark:text-stone-100"
                                value={simplePlanId}
                                onChange={e => setSimplePlanId(e.target.value)}
                            >
                                <option value="">-- Không liên kết --</option>
                                {simplePlans.map(p => (
                                    <option key={p.id} value={p.id}>
                                        {p.name} ({p.items?.length || 0} SP)
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}
                    <div className="space-y-2">
                        <label className="text-sm font-medium leading-none dark:text-stone-300">
                            Ghi chú
                        </label>
                        <textarea
                            className="flex min-h-[80px] w-full rounded-md border border-stone-200 bg-transparent px-3 py-2 text-sm ring-offset-white placeholder:text-stone-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:border-stone-800 dark:bg-stone-950 dark:placeholder:text-stone-400 dark:text-stone-100"
                            value={notes}
                            onChange={e => setNotes(e.target.value)}
                            placeholder="Ghi chú cho lệnh xuất..."
                            rows={3}
                        />
                    </div>
                </div>

                <DialogFooter className="gap-2 sm:gap-0">
                    <button
                        onClick={onClose}
                        className="inline-flex items-center justify-center rounded-md text-sm font-medium border border-stone-200 bg-white hover:bg-stone-100 h-10 px-4 py-2 dark:border-stone-800 dark:bg-stone-950 dark:hover:bg-stone-800 dark:text-stone-100"
                    >
                        Hủy bỏ
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={loading}
                        className="inline-flex items-center justify-center rounded-md text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 h-10 px-4 py-2 disabled:opacity-50"
                    >
                        {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                        Lưu thay đổi
                    </button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
