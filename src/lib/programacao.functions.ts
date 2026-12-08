/**
 * Programação de carregamento (gravada no Supabase) — substitui a planilha.
 * Uma linha por carga; pode estar ligada a um pedido do WK (só leitura) e a uma autorização.
 * Permissões pelo próprio Supabase (RLS): ver = Programação, Autorizações ou Pedidos;
 * gravar = editar a página Programação.
 */
import { createServerFn } from "@tanstack/react-start";
import { sbDoUsuario } from "./supabase-usuario.server";

export const SITUACOES = [
  "programado",
  "patio",
  "carregado",
  "nao_carregado",
  "reprogramado",
  "suspenso",
  "cancelado",
] as const;
export type Situacao = (typeof SITUACOES)[number];

export const VIAGENS = ["", "em_viagem", "no_cliente", "descarregado"] as const;
export type StatusViagem = (typeof VIAGENS)[number];

export type CategoriaCarga = "Granel" | "Gordura";

export interface Carga {
  id: string;
  categoria: CategoriaCarga;
  transportadoraConfirmada: boolean;
  dataCarregamento: string;
  chamarEm: string | null;
  produto: string;
  produtoCodigo: string;
  cliente: string;
  clienteCodigo: string;
  municipio: string;
  uf: string;
  toneladas: number;
  quantidade: number | null;
  unidade: string;
  pedidoId: string;
  pedidoNumero: string;
  pedidoItem: number | null;
  ordemId: string | null;
  ordemNumero: number | null;
  transportadora: string;
  transportadoraId: string;
  valorFrete: number | null;
  situacao: Situacao;
  statusViagem: StatusViagem;
  dataEntrega: string | null;
  nf: string;
  comentario: string;
  reprogramadaDe: string | null;
  vezesReprogramada: number;
  carregadoEm: string | null;
  carregadoPorEmail: string;
  criadoPorEmail: string;
  criadoEm: string;
  atualizadoEm: string;
}

export interface EventoCarga {
  evento: string;
  detalhe: string;
  porEmail: string;
  em: string;
}

function erroSb(e: { message?: string } | null): never {
  const m = e?.message ?? "erro desconhecido";
  if (/row-level security|permission denied/i.test(m))
    throw new Error(
      "Você não tem permissão para alterar a programação (peça acesso de edição em Programação de carregamento).",
    );
  if (/relation .* does not exist|Could not find the table/i.test(m))
    throw new Error(
      "As tabelas da programação ainda não existem no Supabase (rode a migração 20261130120000_programacao_carregamento.sql).",
    );
  throw new Error(`Supabase: ${m}`);
}

const SELECT =
  "id, categoria, transportadora_confirmada, data_carregamento, chamar_em, produto, produto_codigo, cliente, cliente_codigo, municipio, uf, " +
  "toneladas, quantidade, unidade, pedido_id, pedido_numero, pedido_item, ordem_id, transportadora, " +
  "transportadora_id, valor_frete, situacao, status_viagem, data_entrega, nf, comentario, reprogramada_de, " +
  "vezes_reprogramada, carregado_em, carregado_por_email, criado_por_email, created_at, updated_at, " +
  "ordens_transporte(numero)";

type Linha = Record<string, unknown> & { ordens_transporte?: { numero: number } | null };

const s = (v: unknown) => (v == null ? "" : String(v));
const num = (v: unknown) => (v == null || v === "" ? null : Number(v));

function paraCarga(r: Linha): Carga {
  return {
    id: s(r["id"]),
    categoria: r["categoria"] === "Gordura" ? "Gordura" : "Granel",
    transportadoraConfirmada: Boolean(r["transportadora_confirmada"]),
    dataCarregamento: s(r["data_carregamento"]),
    chamarEm: (r["chamar_em"] as string) ?? null,
    produto: s(r["produto"]),
    produtoCodigo: s(r["produto_codigo"]),
    cliente: s(r["cliente"]),
    clienteCodigo: s(r["cliente_codigo"]),
    municipio: s(r["municipio"]),
    uf: s(r["uf"]),
    toneladas: Number(r["toneladas"] ?? 0),
    quantidade: num(r["quantidade"]),
    unidade: s(r["unidade"]),
    pedidoId: s(r["pedido_id"]),
    pedidoNumero: s(r["pedido_numero"]),
    pedidoItem: num(r["pedido_item"]),
    ordemId: (r["ordem_id"] as string) ?? null,
    ordemNumero: r.ordens_transporte?.numero ?? null,
    transportadora: s(r["transportadora"]),
    transportadoraId: s(r["transportadora_id"]),
    valorFrete: num(r["valor_frete"]),
    situacao: (r["situacao"] as Situacao) ?? "programado",
    statusViagem: (r["status_viagem"] as StatusViagem) ?? "",
    dataEntrega: (r["data_entrega"] as string) ?? null,
    nf: s(r["nf"]),
    comentario: s(r["comentario"]),
    reprogramadaDe: (r["reprogramada_de"] as string) ?? null,
    vezesReprogramada: Number(r["vezes_reprogramada"] ?? 0),
    carregadoEm: (r["carregado_em"] as string) ?? null,
    carregadoPorEmail: s(r["carregado_por_email"]),
    criadoPorEmail: s(r["criado_por_email"]),
    criadoEm: s(r["created_at"]),
    atualizadoEm: s(r["updated_at"]),
  };
}

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const data = (v: unknown) => (DATA.test(String(v ?? "")) ? String(v) : null);
const txt = (v: unknown, max = 300) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const ID = /^[0-9a-f-]{36}$/i;

async function registrar(
  sb: Awaited<ReturnType<typeof sbDoUsuario>>["sb"],
  email: string,
  cargaIds: string[],
  evento: string,
  detalhe = "",
) {
  if (!cargaIds.length) return;
  await sb.from("programacao_eventos").insert(
    cargaIds.map((id) => ({
      carga_id: id,
      evento,
      detalhe: detalhe || null,
      por_email: email || null,
    })),
  );
}

/* ------------------------------ leitura ------------------------------ */

export const listarProgramacao = createServerFn({ method: "POST" })
  .inputValidator((i: { inicio: string; fim: string }) => {
    const inicio = data(i?.inicio);
    const fim = data(i?.fim);
    if (!inicio || !fim) throw new Error("Período inválido.");
    return { inicio, fim };
  })
  .handler(async ({ data: p }) => {
    const { sb } = await sbDoUsuario();
    const { data: rows, error } = await sb
      .from("programacao_cargas")
      .select(SELECT)
      .gte("data_carregamento", p.inicio)
      .lte("data_carregamento", p.fim)
      .order("data_carregamento", { ascending: true })
      .order("created_at", { ascending: true })
      .limit(3000);
    if (error) erroSb(error);
    return (rows as unknown as Linha[]).map(paraCarga);
  });

/** Cargas ligadas a pedidos (para mostrar em Pedidos): "pedidoId" → cargas não canceladas. */
export const programacaoDosPedidos = createServerFn({ method: "POST" })
  .inputValidator((i: { ids: string[] }) => ({
    ids: (Array.isArray(i?.ids) ? i.ids : [])
      .map((x) => txt(x, 40))
      .filter(Boolean)
      .slice(0, 500),
  }))
  .handler(async ({ data: p }) => {
    if (!p.ids.length) return [] as Carga[];
    const { sb } = await sbDoUsuario();
    const { data: rows, error } = await sb
      .from("programacao_cargas")
      .select(SELECT)
      .in("pedido_id", p.ids)
      .neq("situacao", "cancelado");
    if (error) erroSb(error);
    return (rows as unknown as Linha[]).map(paraCarga);
  });

export const eventosCarga = createServerFn({ method: "POST" })
  .inputValidator((i: { id: string }) => {
    if (!ID.test(String(i?.id ?? ""))) throw new Error("Carga inválida.");
    return { id: i.id };
  })
  .handler(async ({ data: p }) => {
    const { sb } = await sbDoUsuario();
    const { data: rows, error } = await sb
      .from("programacao_eventos")
      .select("evento, detalhe, por_email, em")
      .eq("carga_id", p.id)
      .order("em", { ascending: false })
      .limit(200);
    if (error) erroSb(error);
    return (rows ?? []).map((r): EventoCarga => ({
      evento: s(r.evento),
      detalhe: s(r.detalhe),
      porEmail: s(r.por_email),
      em: s(r.em),
    }));
  });

/* ------------------------------ gravação ------------------------------ */

export interface CargaForm {
  id?: string;
  categoria?: CategoriaCarga;
  transportadoraConfirmada?: boolean;
  dataCarregamento: string;
  chamarEm?: string | null;
  produto: string;
  produtoCodigo?: string;
  cliente: string;
  clienteCodigo?: string;
  municipio?: string;
  uf?: string;
  toneladas: number;
  quantidade?: number | null;
  unidade?: string;
  pedidoId?: string;
  pedidoNumero?: string;
  pedidoItem?: number | null;
  ordemId?: string | null;
  transportadora?: string;
  transportadoraId?: string;
  valorFrete?: number | null;
  statusViagem?: StatusViagem;
  dataEntrega?: string | null;
  nf?: string;
  comentario?: string;
  /** cria N cargas iguais (ex.: 3 carretas no mesmo dia) */
  repetir?: number;
  /** nova programação com várias datas para o mesmo cliente/produto (uma carga por data × repetir) */
  datas?: { data: string; toneladas?: number | null; quantidade?: number | null }[];
  /** data de emissão da NF = data em que carregou */
  dataNf?: string | null;
}

function validar(i: CargaForm) {
  const dataCarregamento = data(i?.dataCarregamento);
  if (!dataCarregamento) throw new Error("Informe a data de carregamento.");
  const produto = txt(i?.produto, 200);
  if (!produto) throw new Error("Informe o produto.");
  const cliente = txt(i?.cliente, 200);
  if (!cliente) throw new Error("Informe o cliente.");
  const toneladas = Math.round(Number(i?.toneladas) * 1000) / 1000;
  if (!(toneladas >= 0) || toneladas > 200) throw new Error("Toneladas inválidas.");
  const quantidade =
    i?.quantidade == null || i.quantidade === ("" as unknown) ? null : Number(i.quantidade);
  const frete =
    i?.valorFrete == null || i.valorFrete === ("" as unknown) ? null : Number(i.valorFrete);
  const viagem = VIAGENS.includes(i?.statusViagem as StatusViagem) ? i.statusViagem! : "";
  const datas = (Array.isArray(i?.datas) ? i.datas : [])
    .map((d) => {
      const t =
        d?.toneladas == null || d.toneladas === ("" as unknown) ? toneladas : Number(d.toneladas);
      const q =
        d?.quantidade == null || d.quantidade === ("" as unknown) ? null : Number(d.quantidade);
      return {
        data: data(d?.data),
        toneladas:
          Number.isFinite(t) && t >= 0 && t <= 200 ? Math.round(t * 1000) / 1000 : toneladas,
        quantidade: q != null && Number.isFinite(q) ? q : null,
      };
    })
    .filter((d): d is { data: string; toneladas: number; quantidade: number | null } =>
      Boolean(d.data),
    )
    .slice(0, 62);
  return {
    datas,
    id: ID.test(String(i?.id ?? "")) ? String(i.id) : undefined,
    repetir: Math.min(20, Math.max(1, Math.trunc(Number(i?.repetir) || 1))),
    dataNf: txt(i?.nf, 60) ? data(i?.dataNf) : null,
    linha: {
      categoria: i?.categoria === "Gordura" ? "Gordura" : "Granel",
      transportadora_confirmada: Boolean(i?.transportadoraConfirmada),
      data_carregamento: dataCarregamento,
      chamar_em: data(i?.chamarEm),
      produto,
      produto_codigo: txt(i?.produtoCodigo, 40) || null,
      cliente,
      cliente_codigo: txt(i?.clienteCodigo, 40) || null,
      municipio: txt(i?.municipio, 120) || null,
      uf: txt(i?.uf, 4) || null,
      toneladas,
      quantidade: quantidade != null && Number.isFinite(quantidade) ? quantidade : null,
      unidade: txt(i?.unidade, 10) || null,
      pedido_id: txt(i?.pedidoId, 40) || null,
      pedido_numero: txt(i?.pedidoNumero, 40) || null,
      pedido_item: i?.pedidoItem ? Math.trunc(Number(i.pedidoItem)) : null,
      ordem_id: ID.test(String(i?.ordemId ?? "")) ? String(i.ordemId) : null,
      transportadora: txt(i?.transportadora, 200) || null,
      transportadora_id: txt(i?.transportadoraId, 40) || null,
      valor_frete: frete != null && Number.isFinite(frete) ? Math.round(frete * 100) / 100 : null,
      status_viagem: viagem,
      data_entrega: data(i?.dataEntrega),
      nf: txt(i?.nf, 60) || null,
      comentario: txt(i?.comentario, 1000) || null,
    },
  };
}

const br = (d: string | null | undefined) => (d ? d.split("-").reverse().join("/") : "—");

export const salvarCarga = createServerFn({ method: "POST" })
  .inputValidator((i: CargaForm) => validar(i))
  .handler(async ({ data: p }) => {
    const { sb, email } = await sbDoUsuario();
    // com NF: carregou na data da NF
    const carregou = p.dataNf
      ? {
          situacao: "carregado",
          carregado_em: `${p.dataNf}T12:00:00-03:00`,
          carregado_por_email: email || null,
        }
      : {};
    if (!p.id) {
      // várias datas de uma vez (mesmo cliente e produto); sem lista, só a data do formulário
      const datas = p.datas.length
        ? p.datas
        : [
            {
              data: p.linha.data_carregamento,
              toneladas: p.linha.toneladas,
              quantidade: p.linha.quantidade,
            },
          ];
      const linhas = datas.flatMap((d) =>
        Array.from({ length: p.repetir }, () => ({
          ...p.linha,
          data_carregamento: d.data,
          toneladas: d.toneladas,
          quantidade: p.datas.length ? (d.quantidade ?? p.linha.quantidade) : p.linha.quantidade,
          ...carregou,
          criado_por_email: email || null,
        })),
      );
      if (linhas.length > 200) throw new Error("No máximo 200 cargas por vez.");
      const { data: rows, error } = await sb.from("programacao_cargas").insert(linhas).select("id");
      if (error || !rows) erroSb(error);
      await registrar(
        sb,
        email,
        rows.map((r) => r.id as string),
        "Programada",
        `Carregamento em ${[...new Set(datas.map((d) => br(d.data)))].join(", ")} · ${p.linha.cliente}`,
      );
      return { ids: rows.map((r) => r.id as string) };
    }
    const { data: antes, error: e0 } = await sb
      .from("programacao_cargas")
      .select("data_carregamento, situacao, vezes_reprogramada")
      .eq("id", p.id)
      .single();
    if (e0 || !antes) erroSb(e0);
    // mudar a data aqui é só correção de digitação (não marca como reprogramada);
    // para reprogramar de verdade use a ação "Reprogramar"
    const mudouData = antes.data_carregamento !== p.linha.data_carregamento;
    const { data: r, error } = await sb
      .from("programacao_cargas")
      .update({ ...p.linha, ...carregou })
      .eq("id", p.id)
      .select("id");
    if (error) erroSb(error);
    if (!r?.length) throw new Error("Carga não encontrada ou sem permissão para alterar.");
    await registrar(
      sb,
      email,
      [p.id],
      mudouData ? "Data corrigida" : "Alterada",
      mudouData
        ? `${br(antes.data_carregamento as string)} → ${br(p.linha.data_carregamento)}`
        : "",
    );
    return { ids: [p.id] };
  });

const NOMES: Record<Situacao, string> = {
  programado: "Programado",
  patio: "No pátio",
  carregado: "Carregado",
  nao_carregado: "Não carregado",
  reprogramado: "Reprogramado",
  suspenso: "Suspenso pelo cliente",
  cancelado: "Cancelado",
};
const VIAGEM_NOME: Record<StatusViagem, string> = {
  "": "—",
  em_viagem: "Em viagem",
  no_cliente: "No cliente",
  descarregado: "Descarregado",
};

/** Muda a situação de uma ou mais cargas. "reprogramado" exige a nova data. */
export const alterarSituacao = createServerFn({ method: "POST" })
  .inputValidator(
    (i: { ids: string[]; situacao: Situacao; novaData?: string; motivo?: string }) => {
      const ids = (Array.isArray(i?.ids) ? i.ids : [])
        .filter((x) => ID.test(String(x)))
        .slice(0, 200);
      if (!ids.length) throw new Error("Nenhuma carga selecionada.");
      if (!SITUACOES.includes(i?.situacao)) throw new Error("Situação inválida.");
      const novaData = data(i?.novaData);
      if (i.situacao === "reprogramado" && !novaData) throw new Error("Informe a nova data.");
      return { ids, situacao: i.situacao, novaData, motivo: txt(i?.motivo, 300) };
    },
  )
  .handler(async ({ data: p }) => {
    const { sb, email } = await sbDoUsuario();
    if (p.situacao === "reprogramado") {
      const { data: atuais, error: e0 } = await sb
        .from("programacao_cargas")
        .select("id, data_carregamento, vezes_reprogramada")
        .in("id", p.ids);
      if (e0) erroSb(e0);
      for (const a of atuais ?? []) {
        const { error } = await sb
          .from("programacao_cargas")
          .update({
            situacao: "reprogramado",
            data_carregamento: p.novaData,
            reprogramada_de: a.data_carregamento,
            vezes_reprogramada: Number(a.vezes_reprogramada ?? 0) + 1,
            carregado_em: null,
          })
          .eq("id", a.id);
        if (error) erroSb(error);
        await registrar(
          sb,
          email,
          [a.id as string],
          "Reprogramada",
          `${br(a.data_carregamento as string)} → ${br(p.novaData)}${p.motivo ? ` · ${p.motivo}` : ""}`,
        );
      }
      return { ok: true };
    }
    const upd: Record<string, unknown> = { situacao: p.situacao };
    if (p.situacao === "carregado") {
      upd["carregado_em"] = new Date().toISOString();
      upd["carregado_por_email"] = email || null;
    } else {
      upd["carregado_em"] = null;
      upd["carregado_por_email"] = null;
    }
    const { data: r, error } = await sb
      .from("programacao_cargas")
      .update(upd)
      .in("id", p.ids)
      .select("id");
    if (error) erroSb(error);
    if (!r?.length) throw new Error("Cargas não encontradas ou sem permissão para alterar.");
    await registrar(
      sb,
      email,
      r.map((x) => x.id as string),
      NOMES[p.situacao],
      p.motivo,
    );
    return { ok: true };
  });

/** Status da viagem (em viagem / no cliente / descarregado) e, opcionalmente, a NF. */
export const alterarViagem = createServerFn({ method: "POST" })
  .inputValidator((i: { ids: string[]; statusViagem: StatusViagem; dataEntrega?: string }) => {
    const ids = (Array.isArray(i?.ids) ? i.ids : [])
      .filter((x) => ID.test(String(x)))
      .slice(0, 200);
    if (!ids.length) throw new Error("Nenhuma carga selecionada.");
    if (!VIAGENS.includes(i?.statusViagem)) throw new Error("Status inválido.");
    return { ids, statusViagem: i.statusViagem, dataEntrega: data(i?.dataEntrega) };
  })
  .handler(async ({ data: p }) => {
    const { sb, email } = await sbDoUsuario();
    const upd: Record<string, unknown> = { status_viagem: p.statusViagem };
    if (p.dataEntrega) upd["data_entrega"] = p.dataEntrega;
    const { data: r, error } = await sb
      .from("programacao_cargas")
      .update(upd)
      .in("id", p.ids)
      .select("id");
    if (error) erroSb(error);
    await registrar(
      sb,
      email,
      (r ?? []).map((x) => x.id as string),
      `Viagem: ${VIAGEM_NOME[p.statusViagem]}`,
      p.dataEntrega ? `Entrega ${br(p.dataEntrega)}` : "",
    );
    return { ok: true };
  });

/** Exclui de vez (para linhas lançadas por engano). Para desistência use "cancelado". */
export const excluirCarga = createServerFn({ method: "POST" })
  .inputValidator((i: { id: string }) => {
    if (!ID.test(String(i?.id ?? ""))) throw new Error("Carga inválida.");
    return { id: i.id };
  })
  .handler(async ({ data: p }) => {
    const { sb } = await sbDoUsuario();
    const { data: r, error } = await sb
      .from("programacao_cargas")
      .delete()
      .eq("id", p.id)
      .select("id");
    if (error) erroSb(error);
    if (!r?.length) throw new Error("Carga não encontrada ou sem permissão para excluir.");
    return { ok: true };
  });

/** Marca (ou desmarca) a transportadora como confirmada. */
export const confirmarTransportadora = createServerFn({ method: "POST" })
  .inputValidator((i: { ids: string[]; confirmada: boolean }) => {
    const ids = (Array.isArray(i?.ids) ? i.ids : [])
      .filter((x) => ID.test(String(x)))
      .slice(0, 200);
    if (!ids.length) throw new Error("Nenhuma carga selecionada.");
    return { ids, confirmada: Boolean(i?.confirmada) };
  })
  .handler(async ({ data: p }) => {
    const { sb, email } = await sbDoUsuario();
    const { data: r, error } = await sb
      .from("programacao_cargas")
      .update({ transportadora_confirmada: p.confirmada })
      .in("id", p.ids)
      .select("id");
    if (error) erroSb(error);
    await registrar(
      sb,
      email,
      (r ?? []).map((x) => x.id as string),
      p.confirmada ? "Transportadora confirmada" : "Transportadora a confirmar",
    );
    return { ok: true };
  });
