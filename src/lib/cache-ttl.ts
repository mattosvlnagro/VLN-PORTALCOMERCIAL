/**
 * Tempo de cache conforme a idade do período: o que já fechou quase não muda no WK.
 *  - período que terminou há mais de 3 dias: 6 horas (servidor) / 12 horas (navegador)
 *  - período recente ou em aberto: 5 minutos (servidor) / 30 minutos (navegador)
 */
const DIA = 86_400_000;

export function periodoFechado(fim: string | undefined | null): boolean {
  if (!fim || !/^\d{4}-\d{2}-\d{2}$/.test(fim)) return false;
  return Date.parse(`${fim}T23:59:59`) < Date.now() - 3 * DIA;
}

/** Cache do servidor (memória da função). */
export const ttlServidor = (fim: string) => (periodoFechado(fim) ? 6 * 60 : 5) * 60 * 1000;

/** Cache do navegador (React Query). */
export const ttlNavegador = (fim: string | undefined | null) =>
  (periodoFechado(fim) ? 12 * 60 : 30) * 60 * 1000;

/** Mapa com limite de itens (descarta os mais antigos). */
export function limitar<K, V>(m: Map<K, V>, max: number) {
  while (m.size > max) m.delete(m.keys().next().value as K);
}
