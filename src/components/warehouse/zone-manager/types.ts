import { Database } from '@/lib/database.types'

export type DBZone = Database['public']['Tables']['zones']['Row']
export type DBPosition = Database['public']['Tables']['positions']['Row']

export interface LocalZone extends DBZone {
    _status?: 'new' | 'modified' | 'deleted' | 'existing'
    display_order: number | null
    is_hall: boolean | null
    is_virtual: boolean | null
    company_id: string | null
}

export interface LocalPosition extends DBPosition {
    _status?: 'new' | 'modified' | 'deleted' | 'existing'
}

export interface ZoneTemplate {
    id: string
    name: string
    structure: TemplateNode
    createdAt: string
}

export interface TemplateNode {
    code: string
    name: string
    children: TemplateNode[]
}
