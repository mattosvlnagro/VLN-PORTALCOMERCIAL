/**
 * De-para "Id interno do WK → cadastro" (produto, cliente e representante).
 * Gerado cruzando as notas e pedidos da Radar.API com os relatórios em TXT,
 * enquanto as rotas de cadastro não estão liberadas para o usuário de sistema.
 * Para atualizar: página Conexão WK → "Atualizar de-para" (só no npm run dev).
 */
import produtos from "./produtos-wk.json";
import clientes from "./clientes-wk.json";
import representantes from "./representantes-wk.json";
import transportadoras from "./transportadoras-wk.json";
import condicoes from "./condicoes-wk.json";
import enderecos from "./enderecos-wk.json";
import naturezas from "./naturezas-wk.json";

export interface ProdutoWk {
  codigo: string;
  descricao: string;
  unidade: string;
}
export interface ClienteWk {
  codigo: string;
  nome: string;
  cnpj: string;
  uf: string;
}

const P = produtos as Record<string, ProdutoWk>;
const C = clientes as Record<string, ClienteWk>;
const R = representantes as Record<string, string>;
const T = transportadoras as Record<string, string>;
const CP = condicoes as Record<string, string>;

export const produtoWk = (id?: string | null): ProdutoWk | undefined => (id ? P[id] : undefined);
export const clienteWk = (id?: string | null): ClienteWk | undefined => (id ? C[id] : undefined);
export const representanteWk = (id?: string | null): string => (id ? (R[id] ?? "") : "");
export const transportadoraWk = (id?: string | null): string => (id ? (T[id] ?? "") : "");
export const condicaoWk = (id?: string | null): string => (id ? (CP[id] ?? "") : "");

export interface EnderecoWk {
  endereco: string;
  numero: string;
  bairro: string;
  cep: string;
  municipio: string;
  uf: string;
  telefone: string;
}
const E = enderecos as Record<string, EnderecoWk>;
/** Endereço do cadastro (relatório de clientes em TXT), pelo código do cliente. */
export const enderecoWk = (codigo?: string | null): EnderecoWk | undefined =>
  codigo ? E[codigo] : undefined;
/** "Rua X, 10 – Bairro – Cidade/UF – CEP 00000-000" */
export function enderecoTexto(e?: EnderecoWk): string {
  if (!e) return "";
  const rua = [e.endereco, e.numero].filter(Boolean).join(", ");
  const cidade = [e.municipio, e.uf].filter(Boolean).join("/");
  return [rua, e.bairro, cidade, e.cep ? `CEP ${e.cep}` : ""].filter(Boolean).join(" – ");
}

const N = naturezas as Record<string, { cfop: string; nome: string }>;
/** CFOP e nome da natureza de operação, pelo Id do WK. */
export const naturezaWk = (id?: string | null) => (id ? N[id] : undefined);
