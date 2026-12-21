/** Regras do cadastro de motoristas (usadas no navegador e no servidor). */

export const soDigitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");

/** CPF válido (11 dígitos e dígitos verificadores corretos). */
export function cpfValido(v: unknown): boolean {
  const c = soDigitos(v);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

/** 000.000.000-00 enquanto digita. */
export function formatarCpf(v: unknown): string {
  const c = soDigitos(v).slice(0, 11);
  return c
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1-$2");
}

/** Nome completo: pelo menos duas palavras. */
export const nomeCompleto = (v: unknown) =>
  String(v ?? "")
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 0).length >= 2;
