/**
 * Relatórios avançados: consultas SQL sobre uma CÓPIA LOCAL dos dados do WK.
 *
 * O WK é lido só pela Radar.API (GET, somente leitura). Os dados do período entram num banco
 * SQLite em memória, no navegador (sql.js); a consulta roda nessa cópia. Nada é enviado ao WK,
 * e só comandos SELECT / WITH são aceitos.
 */
import type { Database } from "sql.js";
import { mesesDoPeriodo } from "./periodo";

/* ------------------------------ tabelas e colunas ------------------------------ */

type Tipo = "TEXT" | "INTEGER" | "REAL";
export interface ColunaSql {
  nome: string;
  tipo: Tipo;
  descricao: string;
}
export interface TabelaSql {
  nome: string;
  descricao: string;
  colunas: ColunaSql[];
}

const c = (nome: string, tipo: Tipo, descricao: string): ColunaSql => ({ nome, tipo, descricao });

export const TABELAS: TabelaSql[] = [
  {
    nome: "notas",
    descricao: "Notas fiscais (entradas e saídas) e devoluções emitidas pelos clientes",
    colunas: [
      c("id", "TEXT", "Id da nota no WK"),
      c("nf", "INTEGER", "Número da NF"),
      c("serie", "TEXT", "Série"),
      c("data", "TEXT", "Emissão (aaaa-mm-dd)"),
      c("tipo", "TEXT", "Saída ou Entrada"),
      c("finalidade", "TEXT", "Normal, Devolução, Complementar..."),
      c("situacao", "TEXT", "Autorizada, Cancelada..."),
      c("cancelada", "INTEGER", "1 = cancelada, inutilizada ou denegada"),
      c("cliente_codigo", "TEXT", "Código do cliente/fornecedor"),
      c("cliente", "TEXT", "Nome do cliente/fornecedor"),
      c("cnpj", "TEXT", "CNPJ/CPF"),
      c("municipio", "TEXT", "Município"),
      c("uf", "TEXT", "UF"),
      c("cfop", "TEXT", "CFOP (ex.: 6.101)"),
      c("natureza", "TEXT", "Natureza da operação"),
      c("grupo", "TEXT", "produtivas, devolucoes, bonificacoes, remessas, outras"),
      c("tipo_devolucao", "TEXT", "Devolução de venda / de compra"),
      c("nf_origem", "TEXT", "NF de venda devolvida (devoluções)"),
      c("emitida_por", "TEXT", "Vila Nova ou Cliente"),
      c("data_entrada", "TEXT", "Lançamento da entrada (devolução de terceiro)"),
      c("representante", "TEXT", "Representante"),
      c("transportadora", "TEXT", "Transportadora"),
      c("motorista", "TEXT", "Motorista (informações adicionais)"),
      c("placas", "TEXT", "Placas do cavalo / carreta"),
      c("frete_por_conta", "TEXT", "CIF, FOB..."),
      c("pedidos", "TEXT", "Pedidos da nota"),
      c("categoria", "TEXT", "Granel / Gordura (espécie dos volumes)"),
      c("especie", "TEXT", "Espécie dos volumes"),
      c("peso_liquido", "REAL", "Peso líquido (kg)"),
      c("peso_bruto", "REAL", "Peso bruto (kg)"),
      c("valor_produtos", "REAL", "Valor dos produtos"),
      c("valor_frete", "REAL", "Valor do frete na nota"),
      c("valor_total", "REAL", "Valor total da NF"),
      c("historico", "TEXT", "Histórico"),
      c("chave", "TEXT", "Chave de acesso"),
    ],
  },
  {
    nome: "itens_nota",
    descricao: "Itens das notas fiscais (junte com notas por nota_id = notas.id)",
    colunas: [
      c("nota_id", "TEXT", "Id da nota (notas.id)"),
      c("item", "INTEGER", "Sequência do item"),
      c("produto_codigo", "TEXT", "Código do produto"),
      c("produto", "TEXT", "Descrição do produto"),
      c("unidade", "TEXT", "Unidade (TON, CX, BD...)"),
      c("cfop", "TEXT", "CFOP do item"),
      c("quantidade", "REAL", "Quantidade"),
      c("valor_total", "REAL", "Valor do item"),
      c("peso_liquido", "REAL", "Peso líquido do item (kg)"),
    ],
  },
  {
    nome: "vendas",
    descricao: "Itens de venda (CFOP 5.101-5.105, 5.116, 6.101, 6.102), regras do Faturamento",
    colunas: [
      c("nota_id", "TEXT", "Id da nota (notas.id)"),
      c("data", "TEXT", "Emissão"),
      c("nf", "INTEGER", "Número da NF"),
      c("cfop", "TEXT", "CFOP"),
      c("resumo", "TEXT", "Produto resumido (CPO, RBDPO, VN PALMA - 35B...)"),
      c("grupo", "TEXT", "Granel, Gordura ou Outros"),
      c("categoria", "TEXT", "Granel / Gordura (unidade de venda)"),
      c("produto_codigo", "TEXT", "Código do produto"),
      c("produto", "TEXT", "Descrição do produto"),
      c("unidade", "TEXT", "Unidade"),
      c("quantidade", "REAL", "Quantidade"),
      c("kg", "REAL", "Quantidade em kg"),
      c("cliente_codigo", "TEXT", "Código do cliente"),
      c("cliente", "TEXT", "Cliente"),
      c("cnpj", "TEXT", "CNPJ"),
      c("uf", "TEXT", "UF"),
      c("municipio", "TEXT", "Município"),
      c("representante", "TEXT", "Representante"),
      c("pedidos", "TEXT", "Pedidos"),
      c("valor", "REAL", "Valor do item"),
      c("transportadora", "TEXT", "Transportadora"),
      c("motorista", "TEXT", "Motorista"),
      c("placas", "TEXT", "Placas"),
    ],
  },
  {
    nome: "bonificacoes",
    descricao: "Itens das notas de bonificação (CFOP x.910 / x.911), mesmas colunas de vendas",
    colunas: [],
  },
  {
    nome: "pedidos",
    descricao: "Pedidos de venda (pela data de emissão)",
    colunas: [
      c("id", "TEXT", "Id do pedido no WK"),
      c("numero", "TEXT", "Número (ex.: 1126-000180)"),
      c("emissao", "TEXT", "Emissão"),
      c("entrega", "TEXT", "Entrega"),
      c("situacao", "TEXT", "Situação"),
      c("aberto", "INTEGER", "1 = ainda tem saldo a faturar"),
      c("cliente_codigo", "TEXT", "Id do cliente"),
      c("cliente", "TEXT", "Cliente"),
      c("cnpj", "TEXT", "CNPJ"),
      c("municipio", "TEXT", "Município"),
      c("uf", "TEXT", "UF"),
      c("representante", "TEXT", "Representante"),
      c("transportadora", "TEXT", "Transportadora"),
      c("frete_por_conta", "TEXT", "CIF, FOB..."),
      c("ordem_compra", "TEXT", "Ordem de compra"),
      c("categoria", "TEXT", "Granel, Gordura ou Misto"),
      c("produtos", "TEXT", "Produtos"),
      c("peso_liquido", "REAL", "Peso líquido (kg)"),
      c("valor_total", "REAL", "Valor do pedido"),
      c("valor_faturado", "REAL", "Valor faturado"),
      c("valor_pendente", "REAL", "Valor a faturar"),
      c("dias_atraso", "INTEGER", "Dias de atraso na entrega"),
      c("observacao", "TEXT", "Observação"),
    ],
  },
  {
    nome: "pedido_itens",
    descricao: "Itens dos pedidos (junte com pedidos por pedido_id = pedidos.id)",
    colunas: [
      c("pedido_id", "TEXT", "Id do pedido (pedidos.id)"),
      c("pedido_numero", "TEXT", "Número do pedido"),
      c("item", "INTEGER", "Item"),
      c("produto_codigo", "TEXT", "Código do produto"),
      c("produto", "TEXT", "Produto"),
      c("unidade", "TEXT", "Unidade"),
      c("categoria", "TEXT", "Granel / Gordura / Outros"),
      c("quantidade", "REAL", "Quantidade pedida"),
      c("faturada", "REAL", "Quantidade faturada"),
      c("pendente", "REAL", "Quantidade pendente"),
      c("valor_unitario", "REAL", "Valor unitário"),
      c("valor_total", "REAL", "Valor total"),
      c("valor_pendente", "REAL", "Valor a faturar"),
      c("situacao", "TEXT", "Situação do item"),
      c("entrega", "TEXT", "Entrega"),
      c("cancelado", "INTEGER", "1 = cancelado"),
    ],
  },
];
TABELAS.find((t) => t.nome === "bonificacoes")!.colunas = TABELAS.find(
  (t) => t.nome === "vendas",
)!.colunas;

export const EXEMPLOS: { titulo: string; sql: string }[] = [
  {
    titulo: "Faturamento por cliente",
    sql: `SELECT cliente, uf, grupo,
       COUNT(DISTINCT nf) AS nfs,
       ROUND(SUM(kg) / 1000, 2) AS toneladas,
       ROUND(SUM(valor), 2) AS valor
FROM vendas
GROUP BY cliente, uf, grupo
ORDER BY valor DESC`,
  },
  {
    titulo: "Toneladas por produto e mês",
    sql: `SELECT substr(data, 1, 7) AS mes, resumo,
       ROUND(SUM(kg) / 1000, 2) AS toneladas,
       ROUND(SUM(valor), 2) AS valor,
       ROUND(SUM(valor) / (SUM(kg) / 1000), 2) AS preco_medio_t
FROM vendas
GROUP BY mes, resumo
ORDER BY mes, toneladas DESC`,
  },
  {
    titulo: "Notas por CFOP",
    sql: `SELECT cfop, natureza, tipo,
       COUNT(*) AS notas,
       ROUND(SUM(valor_total), 2) AS valor
FROM notas
WHERE cancelada = 0
GROUP BY cfop, natureza, tipo
ORDER BY valor DESC`,
  },
  {
    titulo: "Produtos por dia (itens das notas)",
    sql: `SELECT n.data, i.produto, i.unidade,
       ROUND(SUM(i.quantidade), 2) AS quantidade,
       ROUND(SUM(i.valor_total), 2) AS valor
FROM itens_nota i
JOIN notas n ON n.id = i.nota_id
WHERE n.tipo = 'Saída' AND n.cancelada = 0
GROUP BY n.data, i.produto, i.unidade
ORDER BY n.data`,
  },
  {
    titulo: "Cargas por motorista",
    sql: `SELECT motorista, placas,
       COUNT(*) AS notas,
       ROUND(SUM(peso_liquido) / 1000, 2) AS toneladas
FROM notas
WHERE tipo = 'Saída' AND cancelada = 0 AND motorista <> ''
GROUP BY motorista, placas
ORDER BY notas DESC`,
  },
  {
    titulo: "Pedidos a faturar por representante",
    sql: `SELECT representante,
       COUNT(*) AS pedidos,
       ROUND(SUM(valor_pendente), 2) AS a_faturar
FROM pedidos
WHERE aberto = 1
GROUP BY representante
ORDER BY a_faturar DESC`,
  },
  {
    titulo: "Devoluções com a nota de venda",
    sql: `SELECT d.nf AS nf_devolucao, d.data, d.emitida_por, d.cliente,
       d.nf_origem AS nf_venda, d.valor_total AS valor_devolvido
FROM notas d
WHERE d.grupo = 'devolucoes' AND d.tipo_devolucao = 'Devolução de venda'
ORDER BY d.data`,
  },
];

/* ------------------------------ validação ------------------------------ */

const PROIBIDAS =
  /\b(insert|update|delete|drop|create|alter|attach|detach|pragma|vacuum|reindex|truncate|grant|revoke|exec|execute|merge|call|load_extension)\b/i;

/** Só aceita uma consulta SELECT / WITH (nada que altere dados). */
export function validarSql(sql: string): string {
  const semComentarios = sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .trim();
  // ignora o conteúdo dos textos entre aspas na verificação
  const semTextos = semComentarios
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '""');
  const corpo = semTextos.replace(/;\s*$/, "");
  if (!corpo) throw new Error("Escreva uma consulta.");
  if (corpo.includes(";")) throw new Error("Use uma consulta por vez (sem ';' no meio).");
  if (!/^(select|with)\b/i.test(corpo))
    throw new Error("Somente consultas: comece com SELECT ou WITH.");
  const p = PROIBIDAS.exec(corpo);
  if (p) throw new Error(`Comando não permitido: ${p[1]!.toUpperCase()}. Aqui só se consulta.`);
  return semComentarios.replace(/;\s*$/, "");
}

/** Tabelas citadas na consulta (só essas são lidas do WK). */
export function tabelasDaConsulta(sql: string): string[] {
  const s = sql.toLowerCase();
  return TABELAS.map((t) => t.nome).filter((n) => new RegExp(`\\b${n}\\b`).test(s));
}

/* ------------------------------ leitura do WK ------------------------------ */

type Linha = Record<string, string | number | null>;
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function semanas(inicio: string, fim: string): [string, string][] {
  const out: [string, string][] = [];
  let d = new Date(`${inicio}T12:00:00`);
  while (iso(d) <= fim) {
    const f = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 6, 12);
    out.push([iso(d), iso(f) < fim ? iso(f) : fim]);
    d = new Date(f.getFullYear(), f.getMonth(), f.getDate() + 1, 12);
  }
  return out;
}

async function lerTabela(
  nome: string,
  inicio: string,
  fim: string,
  progresso: (t: string) => void,
): Promise<Record<string, Linha[]>> {
  const meses = mesesDoPeriodo(inicio, fim);
  if (nome === "notas") {
    const { listarNotasWk } = await import("./notas.functions");
    const rows: Linha[] = [];
    for (const [i, [a, b]] of meses.entries()) {
      progresso(`notas: mês ${i + 1} de ${meses.length}`);
      const r = await listarNotasWk({ data: { inicio: a, fim: b } });
      for (const n of r.notas)
        rows.push({
          id: n.id,
          nf: n.nf,
          serie: n.serie,
          data: n.data,
          tipo: n.tipo,
          finalidade: n.finalidade,
          situacao: n.situacao,
          cancelada: n.cancelada ? 1 : 0,
          cliente_codigo: n.clienteCodigo,
          cliente: n.cliente,
          cnpj: n.cnpj,
          municipio: n.municipio,
          uf: n.uf,
          cfop: n.cfop,
          natureza: n.natureza,
          grupo: n.grupo,
          tipo_devolucao: n.tipoDevolucao,
          nf_origem: n.nfOrigem,
          emitida_por: n.emitidaPor,
          data_entrada: n.dataEntrada,
          representante: n.representante,
          transportadora: n.transportadora,
          motorista: n.motorista,
          placas: n.placas,
          frete_por_conta: n.fretePorConta,
          pedidos: n.pedidos,
          categoria: n.categoria,
          especie: n.especie,
          peso_liquido: n.pesoLiquido,
          peso_bruto: n.pesoBruto,
          valor_produtos: n.valorProdutos,
          valor_frete: n.valorFrete,
          valor_total: n.valorTotal,
          historico: n.historico,
          chave: n.chave,
        });
    }
    return { notas: rows };
  }
  if (nome === "itens_nota") {
    const { itensNotasWk } = await import("./notas.functions");
    const partes = semanas(inicio, fim);
    const rows: Linha[] = [];
    for (const [i, [a, b]] of partes.entries()) {
      progresso(`itens das notas: parte ${i + 1} de ${partes.length}`);
      for (const x of await itensNotasWk({ data: { inicio: a, fim: b } }))
        rows.push({
          nota_id: x.notaId,
          item: x.item,
          produto_codigo: x.codigo,
          produto: x.produto,
          unidade: x.unidade,
          cfop: x.cfop,
          quantidade: x.quantidade,
          valor_total: x.valorTotal,
          peso_liquido: x.pesoLiquido,
        });
    }
    return { itens_nota: rows };
  }
  if (nome === "vendas" || nome === "bonificacoes") {
    const { faturamentoMesWk } = await import("./faturamento.functions");
    const vendas: Linha[] = [];
    const bonif: Linha[] = [];
    const conv = (v: import("./faturamento.functions").VendaLinha): Linha => ({
      nota_id: v.notaId,
      data: v.data,
      nf: v.nf,
      cfop: v.cfop,
      resumo: v.resumo,
      grupo: v.grupo,
      categoria: v.categoria,
      produto_codigo: v.codigo,
      produto: v.produto,
      unidade: v.unidade,
      quantidade: v.quantidade,
      kg: v.kg,
      cliente_codigo: v.clienteCodigo,
      cliente: v.cliente,
      cnpj: v.cnpj,
      uf: v.uf,
      municipio: v.municipio,
      representante: v.representante,
      pedidos: v.pedidos,
      valor: v.valor,
      transportadora: v.transportadora,
      motorista: v.motorista,
      placas: v.placas,
    });
    const tarefas = meses.flatMap((m) => semanas(m[0], m[1]).map((p) => ({ m, p })));
    for (const [i, { m, p }] of tarefas.entries()) {
      progresso(`vendas: parte ${i + 1} de ${tarefas.length}`);
      const r = await faturamentoMesWk({ data: { inicio: m[0], fim: m[1], parte: p } });
      r.vendas.forEach((v) => vendas.push(conv(v)));
      r.bonificacoes.forEach((v) => bonif.push(conv(v)));
    }
    return { vendas, bonificacoes: bonif };
  }
  if (nome === "pedidos" || nome === "pedido_itens") {
    const { listarPedidosWk } = await import("./pedidos.functions");
    const pedidos: Linha[] = [];
    const itens: Linha[] = [];
    for (const [i, [a, b]] of meses.entries()) {
      progresso(`pedidos: mês ${i + 1} de ${meses.length}`);
      const r = await listarPedidosWk({ data: { inicio: a, fim: b } });
      for (const p of r.pedidos) {
        pedidos.push({
          id: p.id,
          numero: p.numero,
          emissao: p.emissao,
          entrega: p.entrega,
          situacao: p.situacao,
          aberto: p.aberto ? 1 : 0,
          cliente_codigo: p.clienteId,
          cliente: p.cliente,
          cnpj: p.cnpj,
          municipio: p.municipio,
          uf: p.uf,
          representante: p.representante,
          transportadora: p.transportadora,
          frete_por_conta: p.fretePorConta,
          ordem_compra: p.ordemCompra,
          categoria: p.categoria,
          produtos: p.produtos,
          peso_liquido: p.pesoLiquido,
          valor_total: p.valorTotal,
          valor_faturado: p.valorFaturado,
          valor_pendente: p.valorPendente,
          dias_atraso: p.diasAtraso,
          observacao: p.observacao,
        });
        for (const it of p.itens)
          itens.push({
            pedido_id: p.id,
            pedido_numero: p.numero,
            item: it.item,
            produto_codigo: it.produtoCodigo,
            produto: it.produto,
            unidade: it.unidade,
            categoria: it.categoria,
            quantidade: it.quantidade,
            faturada: it.faturada,
            pendente: it.pendente,
            valor_unitario: it.valorUnitario,
            valor_total: it.valorTotal,
            valor_pendente: it.valorPendente,
            situacao: it.situacao,
            entrega: it.entrega,
            cancelado: it.cancelado ? 1 : 0,
          });
      }
    }
    return { pedidos, pedido_itens: itens };
  }
  return {};
}

/* ------------------------------ banco local ------------------------------ */

let banco: { chave: string; db: Database; carregadas: Map<string, number> } | null = null;

async function abrirBanco(chave: string) {
  if (banco?.chave === chave) return banco;
  banco?.db.close();
  const [{ default: initSqlJs }, { default: wasmUrl }] = await Promise.all([
    import("sql.js"),
    import("sql.js/dist/sql-wasm-browser.wasm?url"),
  ]);
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  banco = { chave, db: new SQL.Database(), carregadas: new Map() };
  return banco;
}

function criarTabela(db: Database, t: TabelaSql, rows: Linha[]) {
  db.run(`DROP TABLE IF EXISTS ${t.nome}`);
  db.run(`CREATE TABLE ${t.nome} (${t.colunas.map((x) => `${x.nome} ${x.tipo}`).join(", ")})`);
  const st = db.prepare(`INSERT INTO ${t.nome} VALUES (${t.colunas.map(() => "?").join(", ")})`);
  db.run("BEGIN");
  for (const r of rows) st.run(t.colunas.map((x) => r[x.nome] ?? null));
  db.run("COMMIT");
  st.free();
}

export interface ResultadoSql {
  colunas: string[];
  linhas: (string | number | null)[][];
  ms: number;
  carregadas: Record<string, number>;
}

/** Lê do WK só as tabelas citadas (uma vez por período) e roda a consulta na cópia local. */
export async function executarSql(
  sql: string,
  inicio: string,
  fim: string,
  progresso: (t: string) => void,
  recarregar = false,
): Promise<ResultadoSql> {
  const consulta = validarSql(sql);
  const nomes = tabelasDaConsulta(consulta);
  if (!nomes.length)
    throw new Error(`Use pelo menos uma das tabelas: ${TABELAS.map((t) => t.nome).join(", ")}.`);
  const b = await abrirBanco(`${inicio}|${fim}`);
  if (recarregar) b.carregadas.clear();
  for (const nome of nomes) {
    if (b.carregadas.has(nome)) continue;
    const lidas = await lerTabela(nome, inicio, fim, progresso);
    for (const [tab, rows] of Object.entries(lidas)) {
      criarTabela(
        b.db,
        TABELAS.find((t) => t.nome === tab)!,
        rows,
      );
      b.carregadas.set(tab, rows.length);
    }
  }
  progresso("executando a consulta");
  const t0 = performance.now();
  const st = b.db.prepare(consulta);
  const colunas = st.getColumnNames();
  const linhas: (string | number | null)[][] = [];
  while (st.step()) linhas.push(st.get() as (string | number | null)[]);
  st.free();
  return {
    colunas,
    linhas,
    ms: Math.round(performance.now() - t0),
    carregadas: Object.fromEntries(b.carregadas),
  };
}
