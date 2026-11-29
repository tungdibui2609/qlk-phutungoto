import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getServerSupabaseUrl } from '@/lib/supabaseUrl'

const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

function getAdminClient() {
    return createClient(getServerSupabaseUrl(), serviceRoleKey)
}

function normalizeNotesMap(raw: any): Record<string, string> {
    const result: Record<string, string> = {}
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        Object.entries(raw).forEach(([id, val]) => {
            if (typeof val === 'string') {
                const trimmed = val.trim()
                if (trimmed) result[id] = trimmed
            } else if (val && typeof val === 'object' && 'note' in val) {
                const trimmed = String((val as any).note || '').trim()
                if (trimmed) result[id] = trimmed
            }
        })
    }
    return result
}

export async function GET(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url)
        const systemCode = searchParams.get('systemCode')
        if (!systemCode) {
            return NextResponse.json({ error: 'Missing systemCode' }, { status: 400 })
        }

        const supabase = getAdminClient()
        const { data: system, error } = await supabase
            .from('systems')
            .select('modules')
            .eq('code', systemCode)
            .single()

        if (error || !system) {
            return NextResponse.json({ positionNotes: {} })
        }

        const modules = (system.modules || {}) as Record<string, any>
        const positionNotes = normalizeNotesMap(modules.position_notes)

        return NextResponse.json({ positionNotes })
    } catch (e: any) {
        console.error('Error fetching position notes:', e)
        return NextResponse.json({ error: e?.message || 'Server error' }, { status: 500 })
    }
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json()
        const { systemCode, positionIds, action, note, notes } = body

        if (!systemCode) {
            return NextResponse.json({ error: 'Missing systemCode' }, { status: 400 })
        }

        const supabase = getAdminClient()
        const { data: system, error: fetchErr } = await supabase
            .from('systems')
            .select('id, modules')
            .eq('code', systemCode)
            .single()

        if (fetchErr || !system) {
            return NextResponse.json({ error: 'System not found' }, { status: 404 })
        }

        const modules = (system.modules || {}) as Record<string, any>
        let currentNotes = normalizeNotesMap(modules.position_notes)

        if (action === 'set') {
            const ids: string[] = Array.isArray(positionIds) ? positionIds : []
            ids.forEach(id => {
                const val = (notes && notes[id] !== undefined) ? String(notes[id]).trim() : String(note || '').trim()
                if (val) {
                    currentNotes[id] = val
                } else {
                    delete currentNotes[id]
                }
            })
        } else if (action === 'remove') {
            const ids: string[] = Array.isArray(positionIds) ? positionIds : []
            ids.forEach(id => {
                delete currentNotes[id]
            })
        } else if (action === 'clear') {
            currentNotes = {}
        }

        const updatedModules = {
            ...modules,
            position_notes: currentNotes
        }

        const { error: updateErr } = await supabase
            .from('systems')
            .update({ modules: updatedModules })
            .eq('id', system.id)

        if (updateErr) {
            console.error('Error updating system modules position_notes:', updateErr)
            return NextResponse.json({ error: updateErr.message }, { status: 500 })
        }

        return NextResponse.json({
            success: true,
            positionNotes: currentNotes
        })
    } catch (e: any) {
        console.error('Error modifying position notes:', e)
        return NextResponse.json({ error: e?.message || 'Server error' }, { status: 500 })
    }
}
