export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      lots: {
        Row: {
          id: string
          code: string
          notes: string | null
          status: string | null
          product_id: string | null
          supplier_id: string | null
          inbound_date: string | null
          batch_code: string | null
          quantity: number | null
          created_at: string
          peeling_date: string | null
          daily_seq: number | null
          system_code: string | null
          production_code: string | null
          is_locked: boolean | null
          metadata: any
        }
        Insert: {
          id?: string
          code: string
          notes?: string | null
          status?: string | null
          product_id?: string | null
          supplier_id?: string | null
          inbound_date?: string | null
          batch_code?: string | null
          quantity?: number | null
          created_at?: string
          peeling_date?: string | null
          daily_seq?: number | null
          system_code?: string | null
          production_code?: string | null
          is_locked?: boolean | null
          metadata?: any
        }
        Update: {
          id?: string
          code?: string
          notes?: string | null
          status?: string | null
          product_id?: string | null
          supplier_id?: string | null
          inbound_date?: string | null
          batch_code?: string | null
          quantity?: number | null
          created_at?: string
          peeling_date?: string | null
          daily_seq?: number | null
          system_code?: string | null
          production_code?: string | null
          is_locked?: boolean | null
          metadata?: any
        }
      }
      positions: {
        Row: {
          id: string
          code: string
          display_order: number | null
          created_at: string | null
          batch_name: string | null
          lot_id: string | null
          system_type: string | null
          company_id: string | null
        }
        Insert: {
          id?: string
          code: string
          display_order?: number | null
          created_at?: string | null
          batch_name?: string | null
          lot_id?: string | null
          system_type?: string | null
          company_id?: string | null
        }
        Update: {
          id?: string
          code?: string
          display_order?: number | null
          created_at?: string | null
          batch_name?: string | null
          lot_id?: string | null
          system_type?: string | null
          company_id?: string | null
        }
      }
      zones: {
        Row: {
          id: string
          code: string
          name: string
          parent_id: string | null
          level: number | null
          created_at: string | null
          system_type: string | null
          display_order: number | null
          is_hall: boolean | null
          is_virtual: boolean | null
          company_id: string | null
        }
        Insert: {
          id?: string
          code: string
          name: string
          parent_id?: string | null
          level?: number | null
          created_at?: string | null
          system_type?: string | null
          display_order?: number | null
          is_hall?: boolean | null
          is_virtual?: boolean | null
          company_id?: string | null
        }
        Update: {
          id?: string
          code?: string
          name?: string
          parent_id?: string | null
          level?: number | null
          created_at?: string | null
          system_type?: string | null
          display_order?: number | null
          is_hall?: boolean | null
          is_virtual?: boolean | null
          company_id?: string | null
        }
      }
      zone_positions: {
        Row: {
          id: string
          position_id: string
          zone_id: string
          created_at: string | null
        }
        Insert: {
          id?: string
          position_id: string
          zone_id: string
          created_at?: string | null
        }
        Update: {
          id?: string
          position_id?: string
          zone_id?: string
          created_at?: string | null
        }
      }
      zone_layouts: {
        Row: {
          id: string
          zone_id: string
          position_columns: number | null
          cell_width: number | null
          cell_height: number | null
          child_layout: string | null
          child_columns: number | null
          child_width: number | null
          collapsible: boolean | null
          display_type: string | null
          alternating_rows: boolean | null
          header_color: string | null
          header_text_color: string | null
          layout_gap: number | null
          container_height: number | null
          use_full_title: boolean | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          zone_id: string
          position_columns?: number | null
          cell_width?: number | null
          cell_height?: number | null
          child_layout?: string | null
          child_columns?: number | null
          child_width?: number | null
          collapsible?: boolean | null
          display_type?: string | null
          alternating_rows?: boolean | null
          header_color?: string | null
          header_text_color?: string | null
          layout_gap?: number | null
          container_height?: number | null
          use_full_title?: boolean | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          zone_id?: string
          position_columns?: number | null
          cell_width?: number | null
          cell_height?: number | null
          child_layout?: string | null
          child_columns?: number | null
          child_width?: number | null
          collapsible?: boolean | null
          display_type?: string | null
          alternating_rows?: boolean | null
          header_color?: string | null
          header_text_color?: string | null
          layout_gap?: number | null
          container_height?: number | null
          use_full_title?: boolean | null
          created_at?: string | null
          updated_at?: string | null
        }
      }
      pending_assignments: {
        Row: {
          id: string
          position_id: string | null
          lot_stt: number | null
          production_date: string | null
          system_code: string | null
          status: string | null
          created_at: string
          created_by: string | null
        }
        Insert: {
          id?: string
          position_id?: string | null
          lot_stt?: number | null
          production_date?: string | null
          system_code?: string | null
          status?: string | null
          created_at?: string
          created_by?: string | null
        }
        Update: {
          id?: string
          position_id?: string | null
          lot_stt?: number | null
          production_date?: string | null
          system_code?: string | null
          status?: string | null
          created_at?: string
          created_by?: string | null
        }
      }
      lot_items: {
        Row: {
          id: string
          created_at: string
          lot_id: string
          product_id: string
          quantity: number
          unit: string | null
          category_id?: string | null
        }
        Insert: {
          id?: string
          created_at?: string
          lot_id: string
          product_id: string
          quantity?: number
          unit?: string | null
          category_id?: string | null
        }
        Update: {
          id?: string
          created_at?: string
          lot_id?: string
          product_id?: string
          quantity?: number
          unit?: string | null
          category_id?: string | null
        }
      }
      products: {
        Row: {
          id: string
          sku: string
          name: string
          category_id: string | null
          unit: string | null
          image_url: string | null
          manufacturer?: string | null
          description?: string | null
          cost_price?: number | null
          sale_price?: number | null
          retail_price?: number | null
          wholesale_price?: number | null
          packaging_specification?: string | null
          part_number?: string | null
          internal_code?: string | null
          internal_name?: string | null
          aliases?: string | null
          created_at: string | null
          system_code: string | null
          quantity_per_pallet: number | null
          pallet_unit: string | null
          boxes_per_container?: number | null
          company_id?: string | null
        }
        Insert: {
          id?: string
          sku: string
          name: string
          category_id?: string | null
          unit?: string | null
          image_url?: string | null
          manufacturer?: string | null
          description?: string | null
          cost_price?: number | null
          sale_price?: number | null
          retail_price?: number | null
          wholesale_price?: number | null
          packaging_specification?: string | null
          part_number?: string | null
          internal_code?: string | null
          internal_name?: string | null
          aliases?: string | null
          created_at?: string | null
          system_code?: string | null
          quantity_per_pallet?: number | null
          pallet_unit?: string | null
          boxes_per_container?: number | null
          company_id?: string | null
        }
        Update: {
          id?: string
          sku?: string
          name?: string
          category_id?: string | null
          unit?: string | null
          image_url?: string | null
          manufacturer?: string | null
          description?: string | null
          cost_price?: number | null
          sale_price?: number | null
          retail_price?: number | null
          wholesale_price?: number | null
          packaging_specification?: string | null
          part_number?: string | null
          internal_code?: string | null
          internal_name?: string | null
          aliases?: string | null
          created_at?: string | null
          system_code?: string | null
          quantity_per_pallet?: number | null
          pallet_unit?: string | null
          boxes_per_container?: number | null
          company_id?: string | null
        }
      }
      categories: {
        Row: { id: string; name: string; code?: string | null; description?: string | null; system_type?: string | null; company_id?: string | null; created_at?: string | null }
        Insert: { id?: string; name: string; code?: string | null; description?: string | null; system_type?: string | null; company_id?: string | null; created_at?: string | null }
        Update: { id?: string; name?: string; code?: string | null; description?: string | null; system_type?: string | null; company_id?: string | null; created_at?: string | null }
      }
      vehicles: {
        Row: { id: string; name: string; model?: string | null; brand?: string | null; system_type?: string | null; created_at?: string | null }
        Insert: { id?: string; name: string; model?: string | null; brand?: string | null; system_type?: string | null; created_at?: string | null }
        Update: { id?: string; name?: string; model?: string | null; brand?: string | null; system_type?: string | null; created_at?: string | null }
      }
      product_category_rel: {
        Row: { id?: string; product_id: string; category_id: string; is_primary?: boolean | null; system_type?: string | null; company_id?: string | null; created_at?: string | null }
        Insert: { id?: string; product_id: string; category_id: string; is_primary?: boolean | null; system_type?: string | null; company_id?: string | null; created_at?: string | null }
        Update: { id?: string; product_id?: string; category_id?: string; is_primary?: boolean | null; system_type?: string | null; company_id?: string | null; created_at?: string | null }
      }
      product_units: {
        Row: { id: string; product_id: string; unit_id: string; conversion_rate: number; ref_unit_id?: string | null; company_id?: string | null; created_at?: string | null }
        Insert: { id?: string; product_id: string; unit_id: string; conversion_rate: number; ref_unit_id?: string | null; company_id?: string | null; created_at?: string | null }
        Update: { id?: string; product_id?: string; unit_id?: string; conversion_rate?: number; ref_unit_id?: string | null; company_id?: string | null; created_at?: string | null }
      }
      product_media: {
        Row: { id: string; product_id: string; url: string; type: string; sort_order?: number | null; created_at?: string | null }
        Insert: { id?: string; product_id: string; url: string; type: string; sort_order?: number | null; created_at?: string | null }
        Update: { id?: string; product_id?: string; url?: string; type?: string; sort_order?: number | null; created_at?: string | null }
      }
      // Add other tables as needed to satisfy imports
      units: {
        Row: { id: string; name: string; code: string | null; is_active: boolean | null; system_code: string | null; created_at: string | null }
        Insert: { id?: string; name: string; code?: string | null; is_active?: boolean | null; system_code?: string | null; created_at?: string | null }
        Update: { id?: string; name?: string; code?: string | null; is_active?: boolean | null; system_code?: string | null; created_at?: string | null }
      }
      suppliers: {
        Row: { id: string; name: string; address: string | null; phone: string | null; email: string | null; system_code: string | null; created_at: string | null }
        Insert: { id?: string; name: string; address?: string | null; phone?: string | null; email?: string | null; system_code?: string | null; created_at?: string | null }
        Update: { id?: string; name?: string; address?: string | null; phone?: string | null; email?: string | null; system_code?: string | null; created_at?: string | null }
      }
      inbound_orders: {
        Row: { id: string; code: string; status: string | null; supplier_id: string | null; supplier_address: string | null; supplier_phone: string | null; warehouse_name: string | null; description: string | null; order_type_id: string | null; images: string[] | null; metadata: any; system_code: string | null; system_type: string | null; type: string | null; created_at: string; updated_at: string | null; created_by_name: string | null; company_id: string | null }
        Insert: { id?: string; code: string; status?: string | null; supplier_id?: string | null; supplier_address?: string | null; supplier_phone?: string | null; warehouse_name?: string | null; description?: string | null; order_type_id?: string | null; images?: string[] | null; metadata?: any; system_code?: string | null; system_type?: string | null; type?: string | null; created_at?: string; updated_at?: string | null; created_by_name?: string | null; company_id?: string | null }
        Update: { id?: string; code?: string; status?: string | null; supplier_id?: string | null; supplier_address?: string | null; supplier_phone?: string | null; warehouse_name?: string | null; description?: string | null; order_type_id?: string | null; images?: string[] | null; metadata?: any; system_code?: string | null; system_type?: string | null; type?: string | null; created_at?: string; updated_at?: string | null; created_by_name?: string | null; company_id?: string | null }
      }
      user_profiles: {
        Row: { id: string; email: string | null; username: string | null; full_name: string; role_id: string | null; company_id: string | null; is_active?: boolean | null; department?: string | null; employee_code?: string | null; avatar_url?: string | null; last_login?: string | null; account_level?: number | null; created_at?: string | null; updated_at?: string | null }
        Insert: { id?: string; email?: string | null; username?: string | null; full_name?: string; role_id?: string | null; company_id?: string | null; is_active?: boolean | null; department?: string | null; employee_code?: string | null; avatar_url?: string | null; last_login?: string | null; account_level?: number | null; created_at?: string | null; updated_at?: string | null }
        Update: { id?: string; email?: string | null; username?: string | null; full_name?: string; role_id?: string | null; company_id?: string | null; is_active?: boolean | null; department?: string | null; employee_code?: string | null; avatar_url?: string | null; last_login?: string | null; account_level?: number | null; created_at?: string | null; updated_at?: string | null }
      }
      companies: { Row: { id: string; code: string; name: string } }
      branches: { Row: { id: string; code: string; name: string; system_type: string } }
      audit_logs: {
        Row: { id: string; created_at: string; action: string; table_name: string; record_id: string; changed_by?: string | null; old_data?: any; new_data?: any; system_code?: string | null }
        Insert: { id?: string; created_at?: string; action: string; table_name: string; record_id: string; changed_by?: string | null; old_data?: any; new_data?: any; system_code?: string | null }
        Update: { id?: string; created_at?: string; action?: string; table_name?: string; record_id?: string; changed_by?: string | null; old_data?: any; new_data?: any; system_code?: string | null }
      }
      operational_notes: {
        Row: { id: string; content: string; user_id: string; parent_id?: string | null; images?: string[]; system_code?: string | null; created_at?: string; updated_at?: string }
        Insert: { id?: string; content: string; user_id: string; parent_id?: string | null; images?: string[]; system_code?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; content?: string; user_id?: string; parent_id?: string | null; images?: string[]; system_code?: string | null; created_at?: string; updated_at?: string }
      }
      lot_tags: {
        Row: {
          id: string
          lot_id: string
          tag: string
          added_at: string
          added_by: string | null
          lot_item_id: string | null
        }
        Insert: {
          id?: string
          lot_id: string
          tag: string
          added_at?: string
          added_by?: string | null
          lot_item_id?: string | null
        }
        Update: {
          id?: string
          lot_id?: string
          tag?: string
          added_at?: string
          added_by?: string | null
          lot_item_id?: string | null
        }
      }
      master_tags: {
        Row: {
          name: string
          created_at: string
          created_by: string | null
        }
        Insert: {
          name: string
          created_at?: string
          created_by?: string | null
        }
        Update: {
          name?: string
          created_at?: string
          created_by?: string | null
        }
      },
      dashboard_chart_settings: {
        Row: {
          id: string
          system_code: string
          category_ids: Json
          pinned_ids: Json
          top_n: number
          updated_at: string
        }
        Insert: {
          id: string
          system_code: string
          category_ids?: Json
          pinned_ids?: Json
          top_n?: number
          updated_at?: string
        }
        Update: {
          id?: string
          system_code?: string
          category_ids?: Json
          pinned_ids?: Json
          top_n?: number
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in string]: {
        Row: Record<string, unknown>
      }
    }
    Functions: {
      [_ in string]: {
        Args: Record<string, unknown>
        Returns: unknown
      }
    }
    Enums: {
      [_ in string]: string
    }
    CompositeTypes: {
      [_ in string]: unknown
    }
  }
}
