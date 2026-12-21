/** Regras do Ambiente SOAP (usadas no navegador e no servidor). */

/** Só gordura (caixa, balde, unidade ou código 0103…) tem lote para liberar; granel (TON/KG) não. */
export function ehGordura(codigoItem: string, unidade: string): boolean {
  const toks = unidade
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  if (toks.some((t) => ["TON", "T", "KG"].includes(t))) return false;
  if (toks.some((t) => ["UN", "UND", "UNI", "UNID", "BD", "CX"].includes(t))) return true;
  return codigoItem.trim().startsWith("0103");
}

/** "1.234,50" ou "1234.5" → número (NaN se não for número). */
export function numeroWk(v: string): number {
  const s = v.trim();
  if (!s) return NaN;
  return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
}
