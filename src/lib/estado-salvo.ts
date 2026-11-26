import { useCallback, useState, type Dispatch, type SetStateAction } from "react";

/**
 * Igual ao useState, mas guarda o valor na sessão do navegador (sessionStorage),
 * por página. Assim os filtros continuam lá ao trocar de página e voltar, e até
 * depois de um F5 — enquanto a aba do navegador estiver aberta.
 */
const PREFIXO = "estado:";

function chaveCompleta(nome: string) {
  const pagina = typeof window === "undefined" ? "" : window.location.pathname;
  return `${PREFIXO}${pagina}:${nome}`;
}

function ler<T>(chave: string, inicial: T | (() => T)): T {
  try {
    const bruto = window.sessionStorage.getItem(chave);
    if (bruto !== null) return JSON.parse(bruto) as T;
  } catch {
    /* sem storage disponível: usa o valor inicial */
  }
  return typeof inicial === "function" ? (inicial as () => T)() : inicial;
}

export function useEstadoSalvo<T>(
  nome: string,
  inicial: T | (() => T),
): [T, Dispatch<SetStateAction<T>>] {
  const [chave] = useState(() => chaveCompleta(nome));
  const [valor, setValor] = useState<T>(() => ler(chave, inicial));

  const set: Dispatch<SetStateAction<T>> = useCallback(
    (novo) => {
      setValor((atual) => {
        const v = typeof novo === "function" ? (novo as (a: T) => T)(atual) : novo;
        try {
          window.sessionStorage.setItem(chave, JSON.stringify(v));
        } catch {
          /* ignora: segue só em memória */
        }
        return v;
      });
    },
    [chave],
  );

  return [valor, set];
}
