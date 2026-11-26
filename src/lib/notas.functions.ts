/**
 * Funções do servidor da página Notas Fiscais (somente leitura no WK).
 */
import { createServerFn } from "@tanstack/react-start";
import type { NotaLinha } from "./notas.server";

const DATA = /^\d{4}-\d{2}-\d{2}$/;

// mesmo período pedido de novo em poucos minutos não vai ao WK outra vez
const cache = new Map<
  string,
  { ate: number; dados: NotaLinha[]; avisos: string[]; lidoEm: string }
>();
const CINCO_MIN = 5 * 60 * 1000;

export const listarNotasWk = createServerFn({ method: "POST" })
  .inputValidator((input: { inicio: string; fim: string; atualizar?: boolean }) => {
    const inicio = String(input?.inicio ?? "");
    const fim = String(input?.fim ?? "");
    if (!DATA.test(inicio) || !DATA.test(fim)) throw new Error("Informe as datas inicial e final.");
    if (inicio > fim) throw new Error("A data inicial é maior que a final.");
    const dias = (Date.parse(fim) - Date.parse(inicio)) / 86_400_000;
    if (dias > 366) throw new Error("Escolha um período de até 12 meses.");
    return { inicio, fim, atualizar: Boolean(input?.atualizar) };
  })
  .handler(async ({ data }) => {
    const { garanteAcessoWk } = await import("./wk-acesso.server");
    await garanteAcessoWk("wk_notas");
    const chave = `${data.inicio}|${data.fim}`;
    const c = cache.get(chave);
    if (c && !data.atualizar && c.ate > Date.now())
      return { notas: c.dados, avisos: c.avisos, lidoEm: c.lidoEm };
    const { buscarNotas } = await import("./notas.server");
    const { notas, avisos } = await buscarNotas(data.inicio, data.fim);
    const lidoEm = new Date().toISOString();
    cache.set(chave, { ate: Date.now() + CINCO_MIN, dados: notas, avisos, lidoEm });
    return { notas, avisos, lidoEm };
  });
