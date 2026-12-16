/**
 * Guarda no navegador (IndexedDB) os dados já lidos do WK, por usuário.
 * Assim um F5 ou abrir o portal de novo não lê o WK outra vez enquanto o dado está válido.
 * Ao sair (logout) a cópia é apagada.
 */
import { dehydrate, hydrate, type QueryClient } from "@tanstack/react-query";
import { periodoFechado } from "./cache-ttl";

const BANCO = "portal-wk-cache";
const LOJA = "consultas";
const VERSAO = 1; // mude para descartar caches antigos depois de mudanças nos dados
// dados do WK ficam guardados até o usuário clicar em "Atualizar" (limite de segurança: 30 dias)
const MAX_IDADE = 30 * 24 * 60 * 60 * 1000;

/** Só os dados do WK (não guarda acessos nem status). */
const GUARDAR = new Set([
  "notas-wk",
  "faturamento-wk",
  "pedidos-wk",
  "produtos-notas",
  "nf-devolvidas",
  "notas-do-pedido",
  "detalhe-wk",
  "lotes-wk",
]);

function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, erro) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(LOJA);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => erro(r.error);
  });
}
async function ler<T>(chave: string): Promise<T | undefined> {
  const db = await abrir();
  return new Promise((ok, erro) => {
    const r = db.transaction(LOJA, "readonly").objectStore(LOJA).get(chave);
    r.onsuccess = () => ok(r.result as T | undefined);
    r.onerror = () => erro(r.error);
  });
}
async function gravar(chave: string, valor: unknown): Promise<void> {
  const db = await abrir();
  return new Promise((ok, erro) => {
    const t = db.transaction(LOJA, "readwrite");
    t.objectStore(LOJA).put(valor, chave);
    t.oncomplete = () => ok();
    t.onerror = () => erro(t.error);
  });
}

/** Apaga a cópia local (logout ou troca de usuário). */
export async function limparCacheNavegador(): Promise<void> {
  try {
    const db = await abrir();
    await new Promise<void>((ok) => {
      const t = db.transaction(LOJA, "readwrite");
      t.objectStore(LOJA).clear();
      t.oncomplete = () => ok();
      t.onerror = () => ok();
    });
  } catch {
    /* sem IndexedDB: nada a apagar */
  }
}

interface Guardado {
  versao: number;
  usuario: string;
  salvoEm: number;
  estado: ReturnType<typeof dehydrate>;
}

let pararAnterior: (() => void) | null = null;

/**
 * Restaura o cache do usuário e passa a salvar as mudanças (no máximo a cada 3 s).
 * Chame de novo quando o usuário mudar.
 */
export async function ligarCacheNavegador(qc: QueryClient, usuario: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  pararAnterior?.();
  pararAnterior = null;
  try {
    const g = await ler<Guardado>("estado");
    if (g && g.versao === VERSAO && g.usuario === usuario && Date.now() - g.salvoEm < MAX_IDADE)
      hydrate(qc, g.estado);
    else if (g) await limparCacheNavegador();
  } catch {
    /* cache corrompido ou bloqueado: segue sem ele */
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  const salvar = () => {
    timer = null;
    const estado = dehydrate(qc, {
      shouldDehydrateQuery: (q) =>
        q.state.status === "success" &&
        GUARDAR.has(String(q.queryKey[0])) &&
        Date.now() - q.state.dataUpdatedAt < MAX_IDADE,
    });
    void gravar("estado", {
      versao: VERSAO,
      usuario,
      salvoEm: Date.now(),
      estado,
    } satisfies Guardado).catch(() => {
      /* sem espaço ou bloqueado: ignora */
    });
  };
  const cancelar = qc.getQueryCache().subscribe((e) => {
    if (e.type !== "updated" && e.type !== "removed") return;
    if (!GUARDAR.has(String(e.query.queryKey[0]))) return;
    if (!timer) timer = setTimeout(salvar, 3000);
  });
  pararAnterior = () => {
    cancelar();
    if (timer) clearTimeout(timer);
  };
}

/** Consultas ao WK: guardadas até clicar em "Atualizar" (não releem sozinhas). */
export const ehDadoWk = (queryKey: readonly unknown[]) => GUARDAR.has(String(queryKey[0]));

/**
 * staleTime padrão:
 *  - dados do WK: não vencem (só relê ao clicar em "Atualizar" ou trocar o período);
 *  - demais (Supabase): período fechado 12 h, em aberto 30 min.
 */
export function staleTimePadrao(queryKey: readonly unknown[]): number {
  if (ehDadoWk(queryKey)) return Infinity;
  const fim = typeof queryKey[2] === "string" ? queryKey[2] : null;
  return (periodoFechado(fim) ? 12 * 60 : 30) * 60 * 1000;
}

/* ------------------------------ início e espera ------------------------------ */

let restauracao: Promise<void> = Promise.resolve();

/** Usuário logado, lido da sessão do Supabase guardada no navegador (sem esperar a rede). */
function usuarioLocal(): string {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? "";
      if (k.startsWith("sb-") && k.endsWith("-auth-token")) {
        const id = (JSON.parse(localStorage.getItem(k) ?? "{}") as { user?: { id?: string } }).user
          ?.id;
        if (id) return id;
      }
    }
  } catch {
    /* sem acesso ao localStorage */
  }
  return "local";
}

/** Chamado uma vez ao abrir o portal (só no navegador). */
export function iniciarCacheNavegador(qc: QueryClient) {
  if (typeof window === "undefined") return;
  restauracao = ligarCacheNavegador(qc, usuarioLocal()).catch(() => undefined);
}

/** Troca de usuário (login de outra pessoa): descarta os dados do anterior. */
export function trocarUsuarioCache(qc: QueryClient, usuario: string | null) {
  qc.clear();
  restauracao = limparCacheNavegador()
    .then(() => (usuario ? ligarCacheNavegador(qc, usuario) : undefined))
    .catch(() => undefined);
}

/**
 * Antes de ler o WK: espera a cópia do navegador ser restaurada e, se o dado
 * dessa consulta ainda estiver válido, usa ele em vez de ler de novo.
 */
export async function doCacheOu<T>(
  qc: QueryClient,
  queryKey: readonly unknown[],
  ler: () => Promise<T>,
  forcar = false,
): Promise<T> {
  await restauracao;
  if (!forcar) {
    const s = qc.getQueryState<T>(queryKey);
    if (s?.data !== undefined && Date.now() - s.dataUpdatedAt < staleTimePadrao(queryKey))
      return s.data;
  }
  return ler();
}

/** Igual a doCacheOu, mas só devolve o dado guardado (ou undefined para ler do WK). */
export async function jaNoCache<T>(
  qc: QueryClient,
  queryKey: readonly unknown[],
  forcar = false,
): Promise<T | undefined> {
  await restauracao;
  if (forcar) return undefined;
  const s = qc.getQueryState<T>(queryKey);
  return s?.data !== undefined && Date.now() - s.dataUpdatedAt < staleTimePadrao(queryKey)
    ? s.data
    : undefined;
}
