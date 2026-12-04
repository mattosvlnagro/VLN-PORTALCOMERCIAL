/**
 * Notas do período (próprias + devoluções emitidas pelos clientes) com cache:
 * 5 minutos para o mês em aberto, 6 horas para meses já fechados.
 * Usado pelas páginas Notas Fiscais e Faturamento: o mesmo mês não é lido do WK duas vezes.
 */
import type { NotaLinha } from "./notas.server";
import { limitar, ttlServidor } from "./cache-ttl";

const cache = new Map<
  string,
  { ate: number; dados: NotaLinha[]; avisos: string[]; lidoEm: string }
>();
type Resultado = { notas: NotaLinha[]; avisos: string[]; lidoEm: string };
// a mesma leitura pedida ao mesmo tempo (ex.: partes do Faturamento) vai ao WK uma vez só
const emAndamento = new Map<string, Promise<Resultado>>();

export async function notasDoPeriodo(
  inicio: string,
  fim: string,
  atualizar = false,
): Promise<Resultado> {
  const chave = `${inicio}|${fim}`;
  const c = cache.get(chave);
  if (c && !atualizar && c.ate > Date.now())
    return { notas: c.dados, avisos: c.avisos, lidoEm: c.lidoEm };
  const andamento = emAndamento.get(chave);
  if (andamento) return andamento;
  const p = ler(inicio, fim).finally(() => emAndamento.delete(chave));
  emAndamento.set(chave, p);
  return p;
}

async function ler(inicio: string, fim: string): Promise<Resultado> {
  const chave = `${inicio}|${fim}`;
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
  console.info(`[notas WK] ${inicio}..${fim}: notas ${t1 - t0} ms, entradas ${Date.now() - t1} ms`);
  const lidoEm = new Date().toISOString();
  cache.set(chave, { ate: Date.now() + ttlServidor(fim), dados: notas, avisos, lidoEm });
  limitar(cache, 40);
  return { notas, avisos, lidoEm };
}
