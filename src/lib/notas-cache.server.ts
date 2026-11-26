/**
 * Notas do período (próprias + devoluções emitidas pelos clientes) com cache de 5 minutos.
 * Usado pelas páginas Notas Fiscais e Faturamento: o mesmo mês não é lido do WK duas vezes.
 */
import type { NotaLinha } from "./notas.server";

const cache = new Map<
  string,
  { ate: number; dados: NotaLinha[]; avisos: string[]; lidoEm: string }
>();
const CINCO_MIN = 5 * 60 * 1000;

export async function notasDoPeriodo(
  inicio: string,
  fim: string,
  atualizar = false,
): Promise<{ notas: NotaLinha[]; avisos: string[]; lidoEm: string }> {
  const chave = `${inicio}|${fim}`;
  const c = cache.get(chave);
  if (c && !atualizar && c.ate > Date.now())
    return { notas: c.dados, avisos: c.avisos, lidoEm: c.lidoEm };
  const { buscarNotas, buscarDevolucoesTerceiros } = await import("./notas.server");
  const t0 = Date.now();
  const { notas: proprias, avisos } = await buscarNotas(inicio, fim);
  const t1 = Date.now();
  // devoluções emitidas pelos clientes (lançamentos de entrada) entram na aba Devoluções
  let terceiros: NotaLinha[] = [];
  try {
    terceiros = await buscarDevolucoesTerceiros(inicio, fim);
  } catch (e) {
    avisos.push(
      `/api/compras/v1/registro-entrada (${e instanceof Error ? e.message.slice(0, 80) : "erro"})`,
    );
  }
  const notas = [...proprias, ...terceiros];
  console.info(
    `[notas WK] ${inicio}..${fim}: notas ${t1 - t0} ms, entradas ${Date.now() - t1} ms`,
  );
  const lidoEm = new Date().toISOString();
  cache.set(chave, { ate: Date.now() + CINCO_MIN, dados: notas, avisos, lidoEm });
  return { notas, avisos, lidoEm };
}
