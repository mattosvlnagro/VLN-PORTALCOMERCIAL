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
