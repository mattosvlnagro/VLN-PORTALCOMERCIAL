/**
 * De-para dos cadastros do WK (somente administrador, só no "npm run dev" local).
 *
 * Enquanto as rotas de cadastro (cliente, representante, produto) não estão liberadas para o
 * usuário de sistema, o portal só recebe o Id interno do WK. Este gerador cruza:
 *   - notas fiscais de saída dos últimos meses (Radar.API: número da NF, Id do cliente,
 *     Id do representante e Id do produto de cada item)
 *   - com os relatórios em TXT da pasta Relatorios (Relatório de Vendas, Clientes e
 *     Pedidos Pendentes), que têm código, nome, CNPJ, UF e representante;
 *   - e os pedidos (Radar.API) com o TXT de pedidos pendentes (pelo número do pedido).
 * Grava src/lib/produtos-wk.json, clientes-wk.json e representantes-wk.json. Somente leitura no WK.
 */
import { createServerFn } from "@tanstack/react-start";

type ItemNf = [string, number, number]; // [Id produto, valor total, quantidade]
interface NfLeve {
  numero: number;
  idCliente: string;
  idsRep: string[];
  idTransp: string;
  itens: ItemNf[];
}
interface PedidoLeve {
  numero: string;
  idCliente: string;
  idsRep: string[];
  idCondicao: string;
}

async function notasDoPeriodo(inicio: string, fim: string): Promise<NfLeve[]> {
  const { wkGet, wkQuery } = await import("./wk.server");
  const { camel, meses } = await import("./notas.server");
  const out: NfLeve[] = [];
  for (const [a, b] of meses(inicio, fim)) {
    const r = await wkGet<Record<string, unknown>[]>(
      `/api/comercial/v1/nota-fiscal${wkQuery({
        DataEmissaoInicial: a,
        DataEmissaoFinal: b,
        Tipos: "Saida",
        Fields: [
          "Numero",
          "IdClienteFornecedor",
          "Representantes",
          "Vendedores",
          "Itens",
          "Transporte",
        ],
      })}`,
    );
    for (const raw of r.dados ?? []) {
      const n = camel<{
        numero?: number;
        idClienteFornecedor?: string;
        representantes?: { id?: string }[] | null;
        vendedores?: { id?: string }[] | null;
        transporte?: { idTransportadora?: string | null } | null;
        itens?: {
          produtoServico?: { id?: string };
          valorTotal?: number;
          quantidadeVenda?: number;
        }[];
      }>(raw);
      if (!n.numero) continue;
      out.push({
        numero: n.numero,
        idCliente: n.idClienteFornecedor ?? "",
        idTransp: n.transporte?.idTransportadora ?? "",
        idsRep: [...(n.representantes ?? []), ...(n.vendedores ?? [])]
          .map((x) => x.id ?? "")
          .filter(Boolean),
        itens: (n.itens ?? []).map((i) => [
          i.produtoServico?.id ?? "",
          i.valorTotal ?? 0,
          i.quantidadeVenda ?? 0,
        ]),
      });
    }
  }
  return out;
}

/** Notas de entrada e saída, só número, tipo e natureza (consulta leve). */
async function naturezasDasNotas(inicio: string, fim: string) {
  const { wkGet, wkQuery } = await import("./wk.server");
  const { camel, meses } = await import("./notas.server");
  const out: { numero: number; idNat: string }[] = [];
  for (const [a, b] of meses(inicio, fim)) {
    const r = await wkGet<Record<string, unknown>[]>(
      `/api/comercial/v1/nota-fiscal${wkQuery({
        DataEmissaoInicial: a,
        DataEmissaoFinal: b,
        Fields: ["Numero", "IdNaturezaOperacaoProduto", "IdNaturezaOperacaoServico"],
      })}`,
    );
    for (const raw of r.dados ?? []) {
      const n = camel<{
        numero?: number;
        idNaturezaOperacaoProduto?: string | null;
        idNaturezaOperacaoServico?: string | null;
      }>(raw);
      const idNat = n.idNaturezaOperacaoProduto || n.idNaturezaOperacaoServico || "";
      if (n.numero && idNat) out.push({ numero: n.numero, idNat });
    }
  }
  return out;
}

async function pedidosDoPeriodo(inicio: string, fim: string): Promise<PedidoLeve[]> {
  const { wkGet, wkQuery } = await import("./wk.server");
  const { camel, meses } = await import("./notas.server");
  const out: PedidoLeve[] = [];
  for (const [a, b] of meses(inicio, fim)) {
    const r = await wkGet<Record<string, unknown>[]>(
      `/api/comercial/v1/pedido${wkQuery({
        DataPedidoInicial: a,
        DataPedidoFinal: b,
        Fields: ["Numero", "IdCliente", "Representantes", "Vendedores", "Faturamento"],
      })}`,
    );
    for (const raw of r.dados ?? []) {
      const p = camel<{
        numero?: string;
        idCliente?: string;
        representantes?: { id?: string }[] | null;
        vendedores?: { id?: string }[] | null;
        faturamento?: { idCondicaoPagamento?: string | null } | null;
      }>(raw);
      if (!p.numero) continue;
      out.push({
        numero: p.numero,
        idCliente: p.idCliente ?? "",
        idCondicao: p.faturamento?.idCondicaoPagamento ?? "",
        idsRep: [...(p.representantes ?? []), ...(p.vendedores ?? [])]
          .map((x) => x.id ?? "")
          .filter(Boolean),
      });
    }
  }
  return out;
}

/* ------------------------------ leitura dos TXT ------------------------------ */

function lerTxt(caminho: string, readFileSync: (p: string) => Buffer): Record<string, string>[] {
  let buf: Buffer;
  try {
    buf = readFileSync(caminho);
  } catch {
    return [];
  }
  const linhas = new TextDecoder("latin1").decode(buf).split(/\r?\n/);
  const campos = (l: string) => {
    const out: string[] = [];
    let cur = "";
    let q = false;
    for (const ch of l) {
      if (ch === '"') q = !q;
      else if (ch === ";" && !q) {
        out.push(cur);
        cur = "";
      } else cur += ch;
    }
    out.push(cur);
    return out.map((x) => x.trim());
  };
  const cab = campos(linhas[0] ?? "");
  return linhas
    .slice(1)
    .filter((l) => l.trim())
    .map((l) => {
      const c = campos(l);
      return Object.fromEntries(cab.map((k, i) => [k, c[i] ?? ""]));
    });
}

const num = (s?: string) => Number((s ?? "0").replace(/\./g, "").replace(",", ".")) || 0;
const soDigitos = (s?: string) => (s ?? "").replace(/\D/g, "");

/** Contador de votos: chave → valor mais frequente. */
class Votos<T> {
  private m = new Map<string, Map<string, { v: T; n: number }>>();
  add(chave: string, v: T) {
    if (!chave) return;
    const k = JSON.stringify(v);
    const mm = this.m.get(chave) ?? new Map<string, { v: T; n: number }>();
    const atual = mm.get(k) ?? { v, n: 0 };
    atual.n++;
    mm.set(k, atual);
    this.m.set(chave, mm);
  }
  resultado(): Record<string, T> {
    const out: Record<string, T> = {};
    for (const [chave, mm] of [...this.m].sort((a, b) => a[0].localeCompare(b[0]))) {
      const melhor = [...mm.values()].sort((a, b) => b.n - a.n)[0];
      if (melhor) out[chave] = melhor.v;
    }
    return out;
  }
}

export const gerarMapaProdutos = createServerFn({ method: "POST" })
  .inputValidator(
    (input: { pasta: string; inicio: string; fim: string; somenteNaturezas?: boolean }) => ({
      somenteNaturezas: Boolean(input?.somenteNaturezas),
      pasta: String(input?.pasta ?? ""),
      inicio: String(input?.inicio ?? "").slice(0, 10),
      fim: String(input?.fim ?? "").slice(0, 10),
    }),
  )
  .handler(async ({ data }) => {
    if (!import.meta.env.DEV) throw new Error("Disponível só no ambiente local.");
    const { garanteAcessoWk } = await import("./wk-acesso.server");
    await garanteAcessoWk();
    const { readFileSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");

    const vendas = lerTxt(join(data.pasta, "Relatório de Vendas - Weleson Luz.TXT"), readFileSync);
    if (!vendas.length) throw new Error("Relatório de Vendas não encontrado na pasta informada.");
    const cadastro = lerTxt(join(data.pasta, "ExpAuto_Clientes_1.txt"), readFileSync);
    const notasBi = lerTxt(
      join(data.pasta, "ExpAuto_Notas_Fiscais_F_NotasFiscais_BI_Teste_1.txt"),
      readFileSync,
    );
    const devolucoes = lerTxt(join(data.pasta, "Relatorio de Devolucao.txt"), readFileSync);
    const pendentes = lerTxt(
      join(data.pasta, "ExpAuto_Pedidos_Relacao_Pedidos_Pendentes_por_Cliente_Ary_txt_2.txt"),
      readFileSync,
    );

    const grava = (arq: string, o: unknown) =>
      writeFileSync(
        join(process.cwd(), "src", "lib", arq),
        JSON.stringify(o, null, 1) + "\n",
        "utf8",
      );

    const geraNaturezas = async () => {
      // naturezas de operação (Id do WK → CFOP e nome), pelo número da NF nos TXT
      const cfopPorNf = new Map<number, { cfop: string; nome: string }>();
      for (const r of notasBi) {
        const nf = Number(soDigitos(r["Nº NF"]));
        const cfop = (r["CFOP"] || r["CFOP Item"] || "").trim();
        if (nf && cfop && !cfopPorNf.has(nf)) cfopPorNf.set(nf, { cfop, nome: "" });
      }
      for (const r of vendas) {
        const nf = Number(soDigitos(r["Nr.Nota Fiscal"]));
        const cfop = (r["CFOP Item"] ?? "").trim();
        if (nf && cfop) cfopPorNf.set(nf, { cfop, nome: (r["Nome Nat. Op. Item"] ?? "").trim() });
      }
      for (const r of devolucoes) {
        const nf = Number(soDigitos(r["Nº NF"]));
        const cfop = (r["CFOP"] ?? "").trim();
        if (nf && cfop && !cfopPorNf.has(nf)) cfopPorNf.set(nf, { cfop, nome: "" });
      }
      const vNat = new Votos<string>();
      const nomeNat = new Map<string, string>();
      for (const n of await naturezasDasNotas(data.inicio, data.fim)) {
        const c = cfopPorNf.get(n.numero);
        if (!c) continue;
        vNat.add(n.idNat, c.cfop);
        if (c.nome && !nomeNat.has(`${n.idNat}|${c.cfop}`))
          nomeNat.set(`${n.idNat}|${c.cfop}`, c.nome);
      }
      const naturezas = Object.fromEntries(
        Object.entries(vNat.resultado()).map(([id, cfop]) => [
          id,
          { cfop, nome: nomeNat.get(`${id}|${cfop}`) ?? "" },
        ]),
      );
      grava("naturezas-wk.json", naturezas);
      return naturezas;
    };
    if (data.somenteNaturezas) {
      const naturezas = await geraNaturezas();
      return { naturezas: Object.keys(naturezas).length };
    }

    const nfsApi = await notasDoPeriodo(data.inicio, data.fim);
    const pedidosApi = await pedidosDoPeriodo(data.inicio, data.fim);

    // cadastro de clientes do TXT, pelo código
    const porCodigo = new Map(
      cadastro.map((c) => [
        c["Cód."] ?? "",
        { nome: c["Nome Cliente"] ?? "", cnpj: c["CNPJ/CPF"] ?? "", uf: c["UF"] ?? "" },
      ]),
    );

    // linhas do relatório de vendas por número da NF
    type Row = Record<string, string>;
    const porNf = new Map<number, Row[]>();
    for (const r of vendas) {
      const nf = Number(soDigitos(r["Nr.Nota Fiscal"]));
      if (nf) porNf.set(nf, [...(porNf.get(nf) ?? []), r]);
    }

    type Cli = { codigo: string; nome: string; cnpj: string; uf: string };
    const vProd = new Votos<{ codigo: string; descricao: string; unidade: string }>();
    const vCli = new Votos<Cli>();
    const vRep = new Votos<string>();
    const vTransp = new Votos<string>();
    const vCond = new Votos<string>();
    const cliDe = (codigo: string, nome: string, uf: string): Cli => {
      const c = porCodigo.get(codigo);
      return { codigo, nome: c?.nome || nome, cnpj: c?.cnpj ?? "", uf: c?.uf || uf };
    };

    for (const nf of nfsApi) {
      const t = porNf.get(nf.numero);
      if (!t?.length) continue;
      const r0 = t[0]!;
      vCli.add(
        nf.idCliente,
        cliDe(r0["Código Cliente"] ?? "", r0["Nome Cliente"] ?? "", r0["Cliente - UF"] ?? ""),
      );
      const rep = (r0["Nome Representante"] || r0["Nome Repres Comis"] || "").trim();
      if (rep && nf.idsRep.length === 1) vRep.add(nf.idsRep[0]!, rep);
      const transp = (r0["Transportadora"] ?? "").trim();
      if (transp && nf.idTransp) vTransp.add(nf.idTransp, transp);
      // produtos: casa item da API com a linha do TXT pelo valor (e quantidade)
      const livres = [...t];
      const codigosNf = new Set(t.map((x) => x["Código Prod/Serv"]));
      for (const [pid, vt, q] of nf.itens) {
        if (!pid) continue;
        let m: Row | undefined;
        if (nf.itens.length === 1 && codigosNf.size === 1) m = t[0];
        else
          m =
            livres.find(
              (x) =>
                Math.abs(num(x["Vlr Total"]) - vt) < 0.05 &&
                Math.abs(num(x["Quantidade"]) - q) < 0.001,
            ) ?? livres.find((x) => Math.abs(num(x["Vlr Total"]) - vt) < 0.05);
        if (!m) continue;
        livres.splice(livres.indexOf(m), 1);
        vProd.add(pid, {
          codigo: m["Código Prod/Serv"] ?? "",
          descricao: m["Nome Prod/Serv"] ?? "",
          unidade: m["Unidade Medida"] ?? "",
        });
      }
    }

    // pedidos pendentes (TXT) pelo número do pedido: cobre clientes que ainda não têm nota
    const pendPorNumero = new Map(pendentes.map((p) => [p["Num. Pedido"] ?? "", p]));
    for (const p of pedidosApi) {
      const t = pendPorNumero.get(p.numero);
      if (!t) continue;
      vCli.add(
        p.idCliente,
        cliDe(t["Código Cliente"] ?? "", t["Nome Cliente"] ?? "", t["UF Entrega"] ?? ""),
      );
      const rep = (t["Nome Representante"] ?? "").trim();
      if (rep && p.idsRep.length === 1) vRep.add(p.idsRep[0]!, rep);
      const cond = (t["CFRT - Condição de Pagamento"] ?? "").trim();
      if (cond && !/^nenhum$/i.test(cond) && p.idCondicao) vCond.add(p.idCondicao, cond);
    }

    const produtos = vProd.resultado();
    const clientes = vCli.resultado();
    const representantes = vRep.resultado();

    // endereços do cadastro de clientes (TXT), pelo código
    const enderecos = Object.fromEntries(
      cadastro
        .filter((c) => c["Cód."])
        .map((c) => [
          c["Cód."]!,
          {
            endereco: c["Endereço"] ?? "",
            numero: c["Nr."] ?? "",
            bairro: c["Bairro"] ?? "",
            cep: c["CEP"] ?? "",
            municipio: c["Município"] ?? "",
            uf: c["UF"] ?? "",
            telefone: [c["DDD"], c["Telefone"]].filter(Boolean).join(" "),
          },
        ]),
    );
    if (Object.keys(enderecos).length) grava("enderecos-wk.json", enderecos);
    grava("clientes-wk.json", clientes);
    grava("representantes-wk.json", representantes);
    const transportadoras = vTransp.resultado();
    const condicoes = vCond.resultado();
    grava("transportadoras-wk.json", transportadoras);
    grava("condicoes-wk.json", condicoes);

    const naturezas = await geraNaturezas();
    grava("produtos-wk.json", produtos); // por último (recarrega a página)

    return {
      nfsApi: nfsApi.length,
      pedidosApi: pedidosApi.length,
      nfsTxt: porNf.size,
      produtos: Object.keys(produtos).length,
      clientes: Object.keys(clientes).length,
      representantes: Object.keys(representantes).length,
      transportadoras: Object.keys(transportadoras).length,
      condicoes: Object.keys(condicoes).length,
      naturezas: Object.keys(naturezas).length,
    };
  });
