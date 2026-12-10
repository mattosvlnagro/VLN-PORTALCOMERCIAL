/** Quebra um período (yyyy-mm-dd) em meses: cada mês vira uma chamada curta ao servidor. */
export function mesesDoPeriodo(inicio: string, fim: string): [string, string][] {
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const out: [string, string][] = [];
  let a = new Date(`${inicio}T00:00:00Z`);
  const f = new Date(`${fim}T00:00:00Z`);
  while (a <= f) {
    const ultimo = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 0));
    const b = ultimo < f ? ultimo : f;
    out.push([iso(a), iso(b)]);
    a = new Date(b.getTime() + 86_400_000);
  }
  return out;
}

/**
 * Roda `fn` para cada item com no máximo `concorrencia` chamadas ao mesmo tempo
 * (ex.: 2 meses lidos do WK em paralelo, sem sobrecarregar o servidor).
 * `onAndamento(feitos, total)` é chamado a cada item concluído. Mantém a ordem dos resultados.
 */
export async function emParalelo<T, R>(
  itens: T[],
  fn: (item: T, i: number) => Promise<R>,
  concorrencia = 2,
  onAndamento?: (feitos: number, total: number) => void,
): Promise<R[]> {
  const out = new Array<R>(itens.length);
  let proximo = 0;
  let feitos = 0;
  onAndamento?.(0, itens.length);
  const trabalhador = async () => {
    while (proximo < itens.length) {
      const i = proximo++;
      out[i] = await fn(itens[i]!, i);
      feitos++;
      onAndamento?.(feitos, itens.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concorrencia, itens.length) }, trabalhador));
  return out;
}
