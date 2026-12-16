/**
 * Funções do servidor da página Lotes (somente leitura no WK).
 */
import { createServerFn } from "@tanstack/react-start";
import type { MovLote } from "./lotes.server";

const DATA = /^\d{4}-\d{2}-\d{2}$/;

// mesmo mês pedido de novo em poucos minutos não vai ao WK outra vez
const cache = new Map<
  string,
  { ate: number; movimentos: MovLote[]; avisos: string[]; lidoEm: string }
>();

export const movimentosLotesWk = createServerFn({ method: "POST" })
  .inputValidator((input: { inicio: string; fim: string; atualizar?: boolean }) => {
    const inicio = String(input?.inicio ?? "");
    const fim = String(input?.fim ?? "");
    if (!DATA.test(inicio) || !DATA.test(fim)) throw new Error("Informe as datas inicial e final.");
    if (inicio > fim) throw new Error("A data inicial é maior que a final.");
    if ((Date.parse(fim) - Date.parse(inicio)) / 86_400_000 > 31)
      throw new Error("Consulte um mês por vez.");
    return { inicio, fim, atualizar: Boolean(input?.atualizar) };
  })
  .handler(async ({ data }) => {
    const { garanteAcessoWk } = await import("./wk-acesso.server");
    await garanteAcessoWk("wk_lotes");
    const chave = `${data.inicio}|${data.fim}`;
    const c = cache.get(chave);
    if (c && !data.atualizar && c.ate > Date.now())
      return { movimentos: c.movimentos, avisos: c.avisos, lidoEm: c.lidoEm };
    const { movimentosComLote } = await import("./lotes.server");
    const { movimentos, avisos } = await movimentosComLote(data.inicio, data.fim);
    const lidoEm = new Date().toISOString();
    const { limitar, ttlServidor } = await import("./cache-ttl");
    cache.set(chave, { ate: Date.now() + ttlServidor(data.fim), movimentos, avisos, lidoEm });
    limitar(cache, 40);
    return { movimentos, avisos, lidoEm };
  });
