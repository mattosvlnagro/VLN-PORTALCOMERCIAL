/** Grava uma linha no histórico do WK. Devolve o erro em texto (não interrompe a gravação). */
import { sbDoUsuario } from "./supabase-usuario.server";

export async function registrarHistoricoWk(linha: {
  usuario_wk: string;
  pedido: string;
  acao: string;
  item: number | null;
  quantidade: string;
  lote: string;
  detalhe: string;
}): Promise<string | null> {
  try {
    const { sb, email } = await sbDoUsuario();
    const { error } = await sb
      .from("wk_historico")
      .insert({ ...linha, detalhe: linha.detalhe.slice(0, 2000), usuario_email: email });
    return error ? error.message : null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
