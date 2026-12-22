/**
 * Histórico do que foi gravado no WK pela aplicação (tabela wk_historico).
 * O WK não preenche "Liberado por" quando a gravação vem pela API: o registro fica aqui.
 */
import { createServerFn } from "@tanstack/react-start";
import { sbDoUsuario } from "./supabase-usuario.server";

export interface RegistroWk {
  id: number;
  criadoEm: string;
  usuarioWk: string;
  usuarioEmail: string;
  acao: string;
  detalhe: string;
}

export const listarHistoricoWk = createServerFn({ method: "POST" })
  .inputValidator((input: { pedido: string }) => ({
    pedido: String(input?.pedido ?? "")
      .trim()
      .slice(0, 30),
  }))
  .handler(async ({ data }): Promise<RegistroWk[]> => {
    const { sb } = await sbDoUsuario();
    const { data: linhas, error } = await sb
      .from("wk_historico")
      .select("id, criado_em, usuario_wk, usuario_email, acao, detalhe")
      .eq("pedido", data.pedido)
      .order("criado_em", { ascending: false })
      .limit(100);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (linhas ?? []).map((r) => ({
      id: Number(r["id"]),
      criadoEm: String(r["criado_em"]),
      usuarioWk: String(r["usuario_wk"] ?? ""),
      usuarioEmail: String(r["usuario_email"] ?? ""),
      acao: String(r["acao"] ?? ""),
      detalhe: String(r["detalhe"] ?? ""),
    }));
  });
