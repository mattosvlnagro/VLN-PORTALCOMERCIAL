export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      attachments: {
        Row: {
          created_at: string
          entity_key: string
          entity_type: string
          file_name: string
          id: string
          storage_path: string
          uploaded_by: string | null
        }
        Insert: {
          created_at?: string
          entity_key: string
          entity_type: string
          file_name: string
          id?: string
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          entity_key?: string
          entity_type?: string
          file_name?: string
          id?: string
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: []
      }
      balances: {
        Row: {
          cod_cliente: string | null
          cod_produto: string | null
          created_at: string
          data_entrega: string | null
          id: string
          import_id: string | null
          nome_cliente: string | null
          nome_produto: string | null
          nr_pedido: string
          quant_saldo: number | null
          situacao: string | null
          updated_at: string
          vlr_saldo: number | null
        }
        Insert: {
          cod_cliente?: string | null
          cod_produto?: string | null
          created_at?: string
          data_entrega?: string | null
          id?: string
          import_id?: string | null
          nome_cliente?: string | null
          nome_produto?: string | null
          nr_pedido: string
          quant_saldo?: number | null
          situacao?: string | null
          updated_at?: string
          vlr_saldo?: number | null
        }
        Update: {
          cod_cliente?: string | null
          cod_produto?: string | null
          created_at?: string
          data_entrega?: string | null
          id?: string
          import_id?: string | null
          nome_cliente?: string | null
          nome_produto?: string | null
          nr_pedido?: string
          quant_saldo?: number | null
          situacao?: string | null
          updated_at?: string
          vlr_saldo?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "balances_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "imports"
            referencedColumns: ["id"]
          },
        ]
      }
      imports: {
        Row: {
          created_at: string
          file_name: string | null
          id: string
          imported_by: string | null
          inserted_count: number
          report_type: string
          row_count: number
          unmatched_count: number
          updated_count: number
        }
        Insert: {
          created_at?: string
          file_name?: string | null
          id?: string
          imported_by?: string | null
          inserted_count?: number
          report_type: string
          row_count?: number
          unmatched_count?: number
          updated_count?: number
        }
        Update: {
          created_at?: string
          file_name?: string | null
          id?: string
          imported_by?: string | null
          inserted_count?: number
          report_type?: string
          row_count?: number
          unmatched_count?: number
          updated_count?: number
        }
        Relationships: []
      }
      invoices: {
        Row: {
          cod_cliente: string | null
          created_at: string
          id: string
          import_id: string | null
          nf: string
          nf_data_emissao: string | null
          nome_cliente: string | null
          nr_pedido: string | null
          situacao: string | null
          updated_at: string
          valor: number | null
        }
        Insert: {
          cod_cliente?: string | null
          created_at?: string
          id?: string
          import_id?: string | null
          nf: string
          nf_data_emissao?: string | null
          nome_cliente?: string | null
          nr_pedido?: string | null
          situacao?: string | null
          updated_at?: string
          valor?: number | null
        }
        Update: {
          cod_cliente?: string | null
          created_at?: string
          id?: string
          import_id?: string | null
          nf?: string
          nf_data_emissao?: string | null
          nome_cliente?: string | null
          nr_pedido?: string | null
          situacao?: string | null
          updated_at?: string
          valor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "invoices_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "imports"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          cancelado_por: string | null
          cod_cliente: string | null
          cod_produto: string | null
          cond_pagto: string | null
          created_at: string
          data_emissao: string | null
          data_entrega: string | null
          id: string
          import_id: string | null
          item_key: string
          municipio: string | null
          nf: string | null
          nf_data_emissao: string | null
          nome_cliente: string | null
          nome_produto: string | null
          nr_pedido: string
          quant_solicitada: number | null
          representante: string | null
          situacao: string | null
          uf: string | null
          un_med: string | null
          updated_at: string
          vlr_total: number | null
          vlr_unitario: number | null
        }
        Insert: {
          cancelado_por?: string | null
          cod_cliente?: string | null
          cod_produto?: string | null
          cond_pagto?: string | null
          created_at?: string
          data_emissao?: string | null
          data_entrega?: string | null
          id?: string
          import_id?: string | null
          item_key: string
          municipio?: string | null
          nf?: string | null
          nf_data_emissao?: string | null
          nome_cliente?: string | null
          nome_produto?: string | null
          nr_pedido: string
          quant_solicitada?: number | null
          representante?: string | null
          situacao?: string | null
          uf?: string | null
          un_med?: string | null
          updated_at?: string
          vlr_total?: number | null
          vlr_unitario?: number | null
        }
        Update: {
          cancelado_por?: string | null
          cod_cliente?: string | null
          cod_produto?: string | null
          cond_pagto?: string | null
          created_at?: string
          data_emissao?: string | null
          data_entrega?: string | null
          id?: string
          import_id?: string | null
          item_key?: string
          municipio?: string | null
          nf?: string | null
          nf_data_emissao?: string | null
          nome_cliente?: string | null
          nome_produto?: string | null
          nr_pedido?: string
          quant_solicitada?: number | null
          representante?: string | null
          situacao?: string | null
          uf?: string | null
          un_med?: string | null
          updated_at?: string
          vlr_total?: number | null
          vlr_unitario?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "order_items_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "imports"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items_unmatched: {
        Row: {
          cancelado_por: string | null
          cod_cliente: string | null
          cond_pagto: string | null
          created_at: string
          data_emissao: string | null
          data_entrega: string | null
          id: string
          import_id: string | null
          item_key: string
          municipio: string | null
          nf: string | null
          nf_data_emissao: string | null
          nome_cliente: string | null
          nome_produto: string | null
          nr_pedido: string
          quant_solicitada: number | null
          representante: string | null
          situacao: string | null
          uf: string | null
          un_med: string | null
          updated_at: string
          vlr_total: number | null
          vlr_unitario: number | null
        }
        Insert: {
          cancelado_por?: string | null
          cod_cliente?: string | null
          cond_pagto?: string | null
          created_at?: string
          data_emissao?: string | null
          data_entrega?: string | null
          id?: string
          import_id?: string | null
          item_key: string
          municipio?: string | null
          nf?: string | null
          nf_data_emissao?: string | null
          nome_cliente?: string | null
          nome_produto?: string | null
          nr_pedido: string
          quant_solicitada?: number | null
          representante?: string | null
          situacao?: string | null
          uf?: string | null
          un_med?: string | null
          updated_at?: string
          vlr_total?: number | null
          vlr_unitario?: number | null
        }
        Update: {
          cancelado_por?: string | null
          cod_cliente?: string | null
          cond_pagto?: string | null
          created_at?: string
          data_emissao?: string | null
          data_entrega?: string | null
          id?: string
          import_id?: string | null
          item_key?: string
          municipio?: string | null
          nf?: string | null
          nf_data_emissao?: string | null
          nome_cliente?: string | null
          nome_produto?: string | null
          nr_pedido?: string
          quant_solicitada?: number | null
          representante?: string | null
          situacao?: string | null
          uf?: string | null
          un_med?: string | null
          updated_at?: string
          vlr_total?: number | null
          vlr_unitario?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "order_items_unmatched_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "imports"
            referencedColumns: ["id"]
          },
        ]
      }
      page_permissions: {
        Row: {
          allowed: boolean
          created_at: string
          id: string
          page_key: string
          user_id: string
        }
        Insert: {
          allowed?: boolean
          created_at?: string
          id?: string
          page_key: string
          user_id: string
        }
        Update: {
          allowed?: boolean
          created_at?: string
          id?: string
          page_key?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          email: string | null
          id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      returns: {
        Row: {
          cfop: string | null
          nf_origem: string | null
          tipo_devolucao: string | null
          cod_cliente: string | null
          cod_produto: string | null
          created_at: string
          data: string | null
          data_key: string
          id: string
          import_id: string | null
          motivo: string | null
          nf: string | null
          nome_cliente: string | null
          nome_produto: string | null
          nr_pedido: string | null
          quant: number | null
          tipo: string
          updated_at: string
          valor: number | null
        }
        Insert: {
          cfop?: string | null
          nf_origem?: string | null
          tipo_devolucao?: string | null
          cod_cliente?: string | null
          cod_produto?: string | null
          created_at?: string
          data?: string | null
          data_key: string
          id?: string
          import_id?: string | null
          motivo?: string | null
          nf?: string | null
          nome_cliente?: string | null
          nome_produto?: string | null
          nr_pedido?: string | null
          quant?: number | null
          tipo?: string
          updated_at?: string
          valor?: number | null
        }
        Update: {
          cfop?: string | null
          nf_origem?: string | null
          tipo_devolucao?: string | null
          cod_cliente?: string | null
          cod_produto?: string | null
          created_at?: string
          data?: string | null
          data_key?: string
          id?: string
          import_id?: string | null
          motivo?: string | null
          nf?: string | null
          nome_cliente?: string | null
          nome_produto?: string | null
          nr_pedido?: string | null
          quant?: number | null
          tipo?: string
          updated_at?: string
          valor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "returns_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "imports"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const
