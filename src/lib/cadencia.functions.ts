/**
 * Cadência: veículos de carga e descarga no pátio (substitui a planilha de controle).
 * Gravado só no Supabase (cadencia_veiculos / cadencia_historico) — nada vai para o WK.
 * Um veículo pode ter várias Ordens de carregamento (ordens_transporte.veiculo_id).
 * Permissões pelo próprio Supabase (RLS): ver = página Cadência, gravar = editar a Cadência.
 * A página pública (sem login) só lê, pelo servidor, com um link (token) criado pelo administrador.
 */
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Ordem } from "./ordens.functions";
import type { RegraPallet } from "./paletizacao";
import { PLACA_OK, formatarPlaca } from "./cadencia-ui";
import { cpfValido, nomeCompleto, soDigitos } from "./motorista";

/** CHECKIN (chegou) → PATIO (tem ordem) → EMBARQUE (carregando) → AGUARDANDO_PEDIDO → AGUARDANDO_LAUDO (só carga) → FINALIZADO */
export const STATUS_CADENCIA = [
  "CHECKIN",
  "PATIO",
  "EMBARQUE",
  "AGUARDANDO_PEDIDO",
  "AGUARDANDO_LAUDO",
  "FINALIZADO",
  "CANCELADO",
] as const;
export type StatusCadencia = (typeof STATUS_CADENCIA)[number];
export type Movimento = "CARREGAR" | "DESCARREGAR";

export interface VeiculoCadencia {
  id: string;
  /** placa do cavalo */
  placa: string;
  placaCarreta: string;
  placaCentral: string;
  motorista: string;
  /** motorista cadastrado (vazio nos registros antigos, que têm só o nome digitado) */
  motoristaId: string;
  transportadora: string;
  capacidade: number | null;
  /** descarga: quantidade recebida, informada à mão (toneladas) */
  quantidadeDescarga: number | null;
  empresa: string;
  movimento: Movimento;
  produto: string;
  destino: string;
  operacao: string;
  pedido: string;
  checkin: string;
  status: StatusCadencia;
  statusEm: string;
  patioEm: string | null;
  embarqueEm: string | null;
  aguardandoPedidoEm: string | null;
  aguardandoLaudoEm: string | null;
  saida: string | null;
  canceladoEm: string | null;
  /** pesos da balança (t): 1ª pesagem, 2ª pesagem e líquido */
  pesoEntrada: number | null;
  pesoSaida: number | null;
  pesoLiquido: number | null;
  observacao: string;
  /** sinalização no card: lavagem ou manutenção (sem mudar o status) */
  sinalizacao: "" | "LAVAGEM" | "MANUTENCAO";
  sinalizacaoObs: string;
  /** saiu daqui para carregar em outro local (ETO, ETL, MEJER) */
  redirecionadoPara: string;
  atualizadoPor: string;
  atualizadoEm: string;
}

export interface HistoricoCadencia {
  status: StatusCadencia;
  em: string;
  por: string;
}

const txt = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const UUID = /^[0-9a-f-]{36}$/i;
const semTabela = (m: string) => /relation .* does not exist|Could not find the table/i.test(m);

function erroSb(e: { message?: string } | null): never {
  const m = e?.message ?? "erro desconhecido";
  if (/row-level security|permission denied/i.test(m))
    throw new Error("Você não tem permissão para alterar a Cadência (peça acesso de edição).");
  if (semTabela(m) || /veiculo_id/.test(m))
    throw new Error(
      "As tabelas da Cadência ainda não existem no Supabase (rode as migrações 20261215120000_cadencia.sql e 20261215150000_cadencia_ordens.sql).",
    );
  throw new Error(`Supabase: ${m}`);
}

type Linha = Record<string, unknown>;
const ts = (v: unknown) => (v ? String(v) : null);
const paraVeiculo = (r: Linha): VeiculoCadencia => ({
  id: String(r["id"]),
  placa: String(r["placa"] ?? ""),
  placaCarreta: String(r["placa_carreta"] ?? ""),
  placaCentral: String(r["placa_central"] ?? ""),
  motorista: String(r["motorista"] ?? ""),
  motoristaId: String(r["motorista_id"] ?? ""),
  transportadora: String(r["transportadora"] ?? ""),
  capacidade: r["capacidade"] == null ? null : Number(r["capacidade"]),
  quantidadeDescarga: r["quantidade_descarga"] == null ? null : Number(r["quantidade_descarga"]),
  empresa: String(r["empresa"] ?? ""),
  movimento: r["movimento"] === "DESCARREGAR" ? "DESCARREGAR" : "CARREGAR",
  produto: String(r["produto"] ?? ""),
  destino: String(r["destino"] ?? ""),
  operacao: String(r["operacao"] ?? ""),
  pedido: String(r["pedido"] ?? ""),
  checkin: String(r["checkin"] ?? ""),
  status: (STATUS_CADENCIA as readonly string[]).includes(String(r["status"]))
    ? (r["status"] as StatusCadencia)
    : "CHECKIN",
  statusEm: String(r["status_em"] ?? r["checkin"] ?? ""),
  patioEm: ts(r["patio_em"]),
  embarqueEm: ts(r["embarque_em"]),
  aguardandoPedidoEm: ts(r["aguardando_pedido_em"]),
  aguardandoLaudoEm: ts(r["aguardando_laudo_em"]),
  saida: ts(r["saida"]),
  canceladoEm: ts(r["cancelado_em"]),
  pesoEntrada: r["peso_entrada"] == null ? null : Number(r["peso_entrada"]),
  pesoSaida: r["peso_saida"] == null ? null : Number(r["peso_saida"]),
  pesoLiquido: r["peso_liquido"] == null ? null : Number(r["peso_liquido"]),
  observacao: String(r["observacao"] ?? ""),
  sinalizacao:
    r["sinalizacao"] === "LAVAGEM" || r["sinalizacao"] === "MANUTENCAO" ? r["sinalizacao"] : "",
  sinalizacaoObs: String(r["sinalizacao_obs"] ?? ""),
  redirecionadoPara: String(r["redirecionado_para"] ?? ""),
  atualizadoPor: String(r["atualizado_por_email"] ?? r["criado_por_email"] ?? ""),
  atualizadoEm: String(r["updated_at"] ?? ""),
});

/** Lê tudo em páginas de 1000 (limite do Supabase por consulta), até `max` linhas. */
async function paginado<T>(
  consulta: (
    de: number,
    ate: number,
  ) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>,
  max: number,
): Promise<T[]> {
  const out: T[] = [];
  for (let de = 0; de < max; de += 1000) {
    const { data, error } = await consulta(de, Math.min(de + 999, max - 1));
    if (error) erroSb(error);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** Veículos em andamento + encerrados desde `desde`, e as ordens ligadas a eles. */
async function lerCadencia(sb: SupabaseClient, desde: string) {
  const [a, e] = await Promise.all([
    paginado<Linha>(
      (de, ate) =>
        sb
          .from("cadencia_veiculos")
          .select("*")
          .not("status", "in", "(FINALIZADO,CANCELADO)")
          .order("checkin")
          .range(de, ate),
      5000,
    ),
    paginado<Linha>(
      (de, ate) =>
        sb
          .from("cadencia_veiculos")
          .select("*")
          .in("status", ["FINALIZADO", "CANCELADO"])
          .gte("checkin", `${desde}T00:00:00-03:00`)
          .order("checkin", { ascending: false })
          .range(de, ate),
      6000,
    ),
  ]);
  const veiculos = [...a, ...e].map((r) => paraVeiculo(r));
  const ids = new Set(veiculos.map((v) => v.id));

  // ordens ligadas a veículos (só as dos veículos lidos)
  const { SELECT_ORDEM, paraOrdem } = await import("./ordens.functions");
  const ordens: Record<string, Ordem[]> = {};
  const linhasOrdem = await paginado<Parameters<typeof paraOrdem>[0]>(
    (de, ate) =>
      sb
        .from("ordens_transporte")
        .select(SELECT_ORDEM)
        .not("veiculo_id", "is", null)
        .order("numero")
        .range(de, ate) as unknown as PromiseLike<{
        data: Parameters<typeof paraOrdem>[0][] | null;
        error: { message?: string } | null;
      }>,
    5000,
  );
  for (const r of linhasOrdem) {
    const o = paraOrdem(r);
    if (o.veiculoId && ids.has(o.veiculoId)) (ordens[o.veiculoId] ??= []).push(o);
  }
  return { veiculos, ordens, lidoEm: new Date().toISOString() };
}

export const listarCadencia = createServerFn({ method: "POST" })
  .inputValidator((i: { desde: string }) => {
    const desde = String(i?.desde ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde)) throw new Error("Data inválida.");
    return { desde };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb } = await sbDoUsuario();
    return lerCadencia(sb, data.desde);
  });

/** Histórico de status de um veículo. */
export const historicoCadencia = createServerFn({ method: "POST" })
  .inputValidator((i: { id: string }) => {
    const id = String(i?.id ?? "");
    if (!UUID.test(id)) throw new Error("Veículo inválido.");
    return { id };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb } = await sbDoUsuario();
    const { data: h, error } = await sb
      .from("cadencia_historico")
      .select("status, em, por_email")
      .eq("veiculo_id", data.id)
      .order("em");
    if (error) erroSb(error);
    return (h ?? []).map((r): HistoricoCadencia => ({
      status: r.status as StatusCadencia,
      em: String(r.em),
      por: String(r.por_email ?? ""),
    }));
  });

export type DadosVeiculo = Pick<
  VeiculoCadencia,
  | "placa"
  | "placaCarreta"
  | "placaCentral"
  | "motorista"
  | "motoristaId"
  | "transportadora"
  | "capacidade"
  | "quantidadeDescarga"
  | "empresa"
  | "movimento"
  | "produto"
  | "destino"
  | "operacao"
  | "pedido"
  | "checkin"
  | "status"
  | "observacao"
> & { id?: string | null };

/** Inclui (sem id) ou altera (com id) um veículo. */
export const salvarVeiculoCadencia = createServerFn({ method: "POST" })
  .inputValidator((i: DadosVeiculo) => {
    const placa = formatarPlaca(i?.placa);
    if (!PLACA_OK.test(placa))
      throw new Error("Placa do cavalo inválida (use AAA-0000 ou AAA-0A00).");
    const placaCarreta = formatarPlaca(i?.placaCarreta);
    const placaCentral = formatarPlaca(i?.placaCentral);
    for (const [nome, v] of [
      ["carreta", placaCarreta],
      ["central", placaCentral],
    ] as const)
      if (v && !PLACA_OK.test(v))
        throw new Error(`Placa da ${nome} inválida (use AAA-0000 ou AAA-0A00).`);
    const cap = i?.capacidade == null || String(i.capacidade) === "" ? null : Number(i.capacidade);
    if (cap != null && !(cap >= 0 && cap < 1000)) throw new Error("Capacidade inválida.");
    const checkin = String(i?.checkin ?? "");
    if (!checkin || Number.isNaN(Date.parse(checkin)))
      throw new Error("Informe a data e a hora do check-in.");
    const status = (STATUS_CADENCIA as readonly string[]).includes(String(i?.status))
      ? (i.status as StatusCadencia)
      : "CHECKIN";
    const id = i?.id && UUID.test(String(i.id)) ? String(i.id) : null;
    const motoristaId =
      i?.motoristaId && UUID.test(String(i.motoristaId)) ? String(i.motoristaId) : "";
    const movimento = (i?.movimento === "DESCARREGAR" ? "DESCARREGAR" : "CARREGAR") as Movimento;
    // carga: motorista cadastrado é obrigatório no check-in novo (descarga não precisa de cadastro)
    if (movimento === "CARREGAR" && !id && !motoristaId)
      throw new Error("Selecione um motorista cadastrado (ou cadastre um novo) para o check-in.");
    if (movimento === "DESCARREGAR" && !txt(i?.produto, 60))
      throw new Error("Informe o produto da descarga.");
    const qd =
      i?.quantidadeDescarga == null || String(i.quantidadeDescarga) === ""
        ? null
        : Number(i.quantidadeDescarga);
    if (movimento === "DESCARREGAR" && !(qd != null && qd > 0 && qd < 1000))
      throw new Error("Informe a quantidade da descarga (em toneladas, maior que zero).");
    return {
      id,
      motoristaId,
      placa,
      placaCarreta,
      placaCentral,
      motorista: txt(i?.motorista, 120).toUpperCase(),
      transportadora: txt(i?.transportadora, 160).toUpperCase(),
      capacidade: cap,
      quantidadeDescarga: movimento === "DESCARREGAR" ? qd : null,
      empresa: txt(i?.empresa, 20).toUpperCase() || "VNA",
      movimento,
      produto: txt(i?.produto, 60).toUpperCase(),
      destino: txt(i?.destino, 160).toUpperCase(),
      operacao: txt(i?.operacao, 40).toUpperCase(),
      pedido: txt(i?.pedido, 60),
      checkin: new Date(checkin).toISOString(),
      status,
      observacao: txt(i?.observacao, 500),
    };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb, email } = await sbDoUsuario();
    // motorista escolhido: grava o nome do cadastro (e o vínculo)
    let motoristaNome = data.motorista;
    if (data.motoristaId) {
      const { data: m, error: em } = await sb
        .from("cadencia_motoristas")
        .select("nome, ativo")
        .eq("id", data.motoristaId)
        .maybeSingle();
      if (em) erroSb(em);
      if (!m) throw new Error("Motorista não encontrado no cadastro.");
      if (m.ativo === false) {
        // bloqueado: só segue permitido em veículo que já era dele (edição de um registro antigo)
        let mesmo = false;
        if (data.id) {
          const { data: atual } = await sb
            .from("cadencia_veiculos")
            .select("motorista_id")
            .eq("id", data.id)
            .maybeSingle();
          mesmo = String(atual?.motorista_id ?? "") === data.motoristaId;
        }
        if (!mesmo) throw new Error("Este motorista está bloqueado no cadastro.");
      }
      motoristaNome = String(m.nome).toUpperCase();
    }
    const linha = {
      ...(data.motoristaId
        ? { motorista_id: data.motoristaId }
        : data.movimento === "DESCARREGAR"
          ? { motorista_id: null }
          : {}),
      placa: data.placa,
      placa_carreta: data.placaCarreta || null,
      placa_central: data.placaCentral || null,
      motorista: motoristaNome || null,
      transportadora: data.transportadora || null,
      capacidade: data.capacidade,
      quantidade_descarga: data.quantidadeDescarga,
      empresa: data.empresa,
      movimento: data.movimento,
      produto: data.produto || null,
      destino: data.destino || null,
      operacao: data.operacao || null,
      pedido: data.pedido || null,
      checkin: data.checkin,
      status: data.status,
      observacao: data.observacao || null,
      atualizado_por_email: email || null,
    };
    const r = data.id
      ? await sb.from("cadencia_veiculos").update(linha).eq("id", data.id).select("id").single()
      : await sb
          .from("cadencia_veiculos")
          .insert({ ...linha, criado_por_email: email || null })
          .select("id")
          .single();
    if (r.error) erroSb(r.error);
    const idVeiculo = String(r.data?.id ?? data.id ?? "");
    if (data.status === "FINALIZADO" && idVeiculo) await finalizarOrdensDoVeiculo(sb, idVeiculo);
    // trocou placa/motorista: as ordens abertas ligadas ao veículo acompanham
    if (data.id && idVeiculo) await propagarVeiculoParaOrdens(sb, idVeiculo);
    return { id: idVeiculo };
  });

/**
 * Placas e motorista do veículo → ordens de carregamento ABERTAS ligadas a ele (as carregadas
 * ficam como foram). Não derruba o salvamento se o usuário não puder editar ordens.
 */
async function propagarVeiculoParaOrdens(
  sb: Awaited<ReturnType<(typeof import("./supabase-usuario.server"))["sbDoUsuario"]>>["sb"],
  veiculoId: string,
) {
  try {
    const { data: v } = await sb
      .from("cadencia_veiculos")
      .select("placa, placa_carreta, placa_central, motorista, motorista_id")
      .eq("id", veiculoId)
      .maybeSingle();
    if (!v) return;
    const { data: ordens } = await sb
      .from("ordens_transporte")
      .select("id, motorista_nome")
      .eq("veiculo_id", veiculoId)
      .eq("status", "aberta");
    if (!ordens?.length) return;
    const placa = (x: unknown) => (x ? String(x).toUpperCase().slice(0, 10) : null);
    const nome = v.motorista ? String(v.motorista).slice(0, 120) : null;
    let cpf: string | null = null;
    let cnh: string | null = null;
    if (v.motorista_id) {
      const { data: m } = await sb
        .from("cadencia_motoristas")
        .select("cpf, cnh")
        .eq("id", v.motorista_id)
        .maybeSingle();
      const c = String(m?.cpf ?? "");
      if (c.length === 11) cpf = `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;
      cnh = m?.cnh ? String(m.cnh) : null;
    }
    for (const o of ordens) {
      const mudouMotorista = nome != null && o.motorista_nome !== nome;
      await sb
        .from("ordens_transporte")
        .update({
          placa1: placa(v.placa),
          placa2: placa(v.placa_carreta),
          placa3: placa(v.placa_central),
          ...(nome != null ? { motorista_nome: nome } : {}),
          // cadastro conhecido: CPF/CNH dele; outro motorista sem cadastro: limpa os do anterior
          ...(cpf || cnh
            ? { motorista_cpf: cpf, motorista_cnh: cnh }
            : mudouMotorista
              ? {
                  motorista_cpf: null,
                  motorista_cnh: null,
                  motorista_rg: null,
                  motorista_fone: null,
                }
              : {}),
        })
        .eq("id", o.id);
    }
  } catch {
    /* sem permissão para editar ordens: elas continuam como estavam */
  }
}

/**
 * Veículo finalizado → as ordens de carregamento abertas dele passam para "carregada"
 * (saem da lista de abertas e liberam a reserva). Não derruba a mudança de status se falhar
 * (ex.: usuário sem permissão de edição em Ordem de carregamento).
 */
async function finalizarOrdensDoVeiculo(
  sb: Awaited<ReturnType<(typeof import("./supabase-usuario.server"))["sbDoUsuario"]>>["sb"],
  veiculoId: string,
) {
  try {
    await sb
      .from("ordens_transporte")
      .update({ status: "carregada" })
      .eq("veiculo_id", veiculoId)
      .eq("status", "aberta");
  } catch {
    /* sem permissão: a ordem continua aberta e pode ser finalizada à mão */
  }
}

/** Muda só o status (botões do quadro). */
export const mudarStatusCadencia = createServerFn({ method: "POST" })
  .inputValidator((i: { id: string; status: StatusCadencia }) => {
    const id = String(i?.id ?? "");
    if (!UUID.test(id)) throw new Error("Veículo inválido.");
    if (!(STATUS_CADENCIA as readonly string[]).includes(String(i?.status)))
      throw new Error("Status inválido.");
    return { id, status: i.status };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb, email } = await sbDoUsuario();
    const { data: r, error } = await sb
      .from("cadencia_veiculos")
      .update({ status: data.status, atualizado_por_email: email || null })
      .eq("id", data.id)
      .select("id");
    if (error) erroSb(error);
    if (!r?.length) throw new Error("Veículo não encontrado ou sem permissão para alterar.");
    if (data.status === "FINALIZADO") await finalizarOrdensDoVeiculo(sb, data.id);
    return { ok: true };
  });

/** Sinaliza o veículo no card (lavagem / manutenção com descrição) ou limpa a sinalização. */
export const sinalizarVeiculoCadencia = createServerFn({ method: "POST" })
  .inputValidator((i: { id: string; sinalizacao: "" | "LAVAGEM" | "MANUTENCAO"; obs?: string }) => {
    const id = String(i?.id ?? "");
    if (!UUID.test(id)) throw new Error("Veículo inválido.");
    const sinalizacao =
      i?.sinalizacao === "LAVAGEM" || i?.sinalizacao === "MANUTENCAO" ? i.sinalizacao : "";
    const obs = txt(i?.obs, 300);
    if (sinalizacao === "MANUTENCAO" && obs.length < 3) throw new Error("Descreva a manutenção.");
    return { id, sinalizacao, obs: sinalizacao === "MANUTENCAO" ? obs : "" };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb, email } = await sbDoUsuario();
    const { data: r, error } = await sb
      .from("cadencia_veiculos")
      .update({
        sinalizacao: data.sinalizacao || null,
        sinalizacao_obs: data.obs || null,
        atualizado_por_email: email || null,
      })
      .eq("id", data.id)
      .select("id");
    if (error) {
      if (/sinalizacao/i.test(error.message ?? ""))
        throw new Error(
          "Falta criar as colunas de sinalização no Supabase (rode o SQL da migração).",
        );
      erroSb(error);
    }
    if (!r?.length) throw new Error("Veículo não encontrado ou sem permissão para alterar.");
    return { ok: true };
  });

/** Manda o veículo carregar em outro local e encerra aqui (só administrador). */
export const redirecionarVeiculoCadencia = createServerFn({ method: "POST" })
  .inputValidator((i: { id: string; para: string }) => {
    const id = String(i?.id ?? "");
    if (!UUID.test(id)) throw new Error("Veículo inválido.");
    const para = String(i?.para ?? "");
    if (!["ETO", "ETL", "MEJER"].includes(para)) throw new Error("Local inválido.");
    return { id, para };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb, email } = await sbDoUsuario();
    const { data: eu } = await sb.auth.getUser();
    const { data: papeis } = await sb
      .from("user_roles")
      .select("role")
      .eq("user_id", eu.user?.id ?? "")
      .eq("role", "admin");
    if (!papeis?.length) throw new Error("Só o administrador pode redirecionar.");
    const { data: r, error } = await sb
      .from("cadencia_veiculos")
      .update({
        status: "FINALIZADO",
        redirecionado_para: data.para,
        atualizado_por_email: email || null,
      })
      .eq("id", data.id)
      .not("status", "in", "(FINALIZADO,CANCELADO)")
      .select("id");
    if (error) erroSb(error);
    if (!r?.length) throw new Error("Esse veículo já foi encerrado ou não existe mais.");
    await finalizarOrdensDoVeiculo(sb, data.id);
    return { ok: true };
  });

/** Exclui de vez (só administrador; os demais usam o status Cancelado). */
export const excluirVeiculoCadencia = createServerFn({ method: "POST" })
  .inputValidator((i: { id: string }) => {
    const id = String(i?.id ?? "");
    if (!UUID.test(id)) throw new Error("Veículo inválido.");
    return { id };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb } = await sbDoUsuario();
    const { data: r, error } = await sb
      .from("cadencia_veiculos")
      .delete()
      .eq("id", data.id)
      .select("id");
    if (error) erroSb(error);
    if (!r?.length) throw new Error("Só o administrador pode excluir (use o status Cancelado).");
    return { ok: true };
  });

/* ------------------------------ link público ------------------------------ */

/** Link público ativo (só administrador). */
export const linkPublicoCadencia = createServerFn({ method: "GET" }).handler(async () => {
  const { sbDoUsuario } = await import("./supabase-usuario.server");
  const { sb } = await sbDoUsuario();
  const { data, error } = await sb
    .from("cadencia_links")
    .select("token, created_at, criado_por_email")
    .eq("ativo", true)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) erroSb(error);
  const l = data?.[0];
  return l
    ? {
        token: String(l.token),
        criadoEm: String(l.created_at),
        por: String(l.criado_por_email ?? ""),
      }
    : null;
});

/** Cria um link novo (o anterior deixa de funcionar) ou só revoga (`revogar`). */
export const novoLinkPublicoCadencia = createServerFn({ method: "POST" })
  .inputValidator((i: { revogar?: boolean }) => ({ revogar: Boolean(i?.revogar) }))
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb, email } = await sbDoUsuario();
    const { error: e1 } = await sb
      .from("cadencia_links")
      .update({ ativo: false, revogado_em: new Date().toISOString() })
      .eq("ativo", true);
    if (e1) erroSb(e1);
    if (data.revogar) return { token: null };
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const token = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    const { error } = await sb
      .from("cadencia_links")
      .insert({ token, criado_por_email: email || null });
    if (error) erroSb(error);
    return { token };
  });

/** Página pública (sem login): valida o token e lê pelo servidor. Só leitura. */
export const cadenciaPublica = createServerFn({ method: "POST" })
  .inputValidator((i: { token: string }) => {
    const token = String(i?.token ?? "");
    if (!/^[0-9a-f]{32,128}$/.test(token)) throw new Error("Link inválido.");
    return { token };
  })
  .handler(async ({ data }) => {
    // lido por uma função do Supabase que só responde com um token ativo
    // (não precisa da chave de serviço no servidor)
    const { createClient } = await import("@supabase/supabase-js");
    const { PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } =
      await import("@/integrations/supabase/public-config");
    const url = import.meta.env["VITE_SUPABASE_URL"] || PUBLIC_SUPABASE_URL;
    const chave =
      import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    const sb = createClient(url, chave, {
      auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    });
    const { data: j, error } = await sb.rpc("cadencia_publica", { p_token: data.token });
    if (error) {
      if (/LINK_INATIVO/.test(error.message ?? ""))
        throw new Error("Este link não está mais ativo. Peça um novo ao administrador.");
      throw new Error("Não foi possível ler a cadência agora. Tente de novo em instantes.");
    }
    const d = (j ?? {}) as {
      veiculos?: Linha[];
      ordens?: unknown[];
      pesos?: { codigo: string; kg_por_unidade: number | string }[];
      regras?: Record<string, unknown>[];
    };
    const veiculos = (d.veiculos ?? []).map((r) => paraVeiculo(r));
    const ids = new Set(veiculos.map((v) => v.id));
    const { paraOrdem } = await import("./ordens.functions");
    const ordens: Record<string, Ordem[]> = {};
    for (const r of d.ordens ?? []) {
      const o = paraOrdem(r as Parameters<typeof paraOrdem>[0]);
      if (o.veiculoId && ids.has(o.veiculoId)) (ordens[o.veiculoId] ??= []).push(o);
    }
    const pesos: Record<string, number> = Object.fromEntries(
      (d.pesos ?? []).map((x) => [x.codigo, Number(x.kg_por_unidade)]),
    );
    const regras: RegraPallet[] = (d.regras ?? []).map((x) => ({
      id: Number(x["id"]),
      produtoCodigo: String(x["produto_codigo"] ?? ""),
      produto: String(x["produto"] ?? ""),
      categoria: String(x["categoria"] ?? ""),
      qtdPallet: Number(x["qtd_pallet"]) || 0,
      kg: x["kg"] == null ? null : Number(x["kg"]),
      tipo: String(x["tipo"] ?? ""),
    }));
    return { veiculos, ordens, lidoEm: new Date().toISOString(), pesos, regras };
  });

/* ------------------------- importação da planilha (histórico) ------------------------- */

/** Uma linha da planilha "CONTROLE DE OPERAÇÕES", já convertida no navegador. */
export interface LinhaPlanilha {
  chave: string;
  placa: string;
  motorista: string;
  transportadora: string;
  capacidade: number | null;
  empresa: string;
  movimento: Movimento;
  produto: string;
  destino: string;
  operacao: string;
  checkin: string;
  embarqueEm: string | null;
  aguardandoPedidoEm: string | null;
  saida: string | null;
  pesoEntrada: number | null;
  pesoSaida: number | null;
  pesoLiquido: number | null;
  status: StatusCadencia;
  observacao: string;
}

const dataOk = (v: unknown) =>
  typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null;
const numOk = (v: unknown) =>
  v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);

/**
 * Importa um lote (até 500 linhas) da planilha. Só administrador.
 * Linhas já importadas (mesma chave) são ignoradas; veículos em andamento que já estão
 * na Cadência com a mesma placa também (não duplica o que já foi lançado no portal).
 */
export const importarPlanilhaCadencia = createServerFn({ method: "POST" })
  .inputValidator((i: { linhas: LinhaPlanilha[] }) => {
    const linhas = (Array.isArray(i?.linhas) ? i.linhas : []).slice(0, 500).map((l) => {
      const status = (STATUS_CADENCIA as readonly string[]).includes(String(l?.status))
        ? (l.status as StatusCadencia)
        : "FINALIZADO";
      const checkin = dataOk(l?.checkin);
      if (!checkin) throw new Error(`Linha sem data de check-in (${txt(l?.chave, 60)}).`);
      return {
        chave: txt(l?.chave, 120),
        placa: txt(l?.placa, 12).toUpperCase() || "SEM PLACA",
        motorista: txt(l?.motorista, 120).toUpperCase(),
        transportadora: txt(l?.transportadora, 160).toUpperCase(),
        capacidade: numOk(l?.capacidade),
        empresa: txt(l?.empresa, 20).toUpperCase() || "VNA",
        movimento: (l?.movimento === "DESCARREGAR" ? "DESCARREGAR" : "CARREGAR") as Movimento,
        produto: txt(l?.produto, 60).toUpperCase(),
        destino: txt(l?.destino, 160).toUpperCase(),
        operacao: txt(l?.operacao, 40).toUpperCase(),
        checkin,
        embarqueEm: dataOk(l?.embarqueEm),
        aguardandoPedidoEm: dataOk(l?.aguardandoPedidoEm),
        saida: dataOk(l?.saida),
        pesoEntrada: numOk(l?.pesoEntrada),
        pesoSaida: numOk(l?.pesoSaida),
        pesoLiquido: numOk(l?.pesoLiquido),
        status,
        observacao: txt(l?.observacao, 500),
      };
    });
    if (!linhas.length) throw new Error("Nenhuma linha para importar.");
    return { linhas };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb, email } = await sbDoUsuario();
    const { data: eu } = await sb.auth.getUser();
    const { data: papeis } = await sb
      .from("user_roles")
      .select("role")
      .eq("user_id", eu.user?.id ?? "")
      .eq("role", "admin");
    if (!papeis?.length) throw new Error("Só o administrador pode importar a planilha.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sa = supabaseAdmin as unknown as SupabaseClient;

    // já importadas
    const { data: ja, error: e1 } = await sa
      .from("cadencia_veiculos")
      .select("chave_planilha")
      .in(
        "chave_planilha",
        data.linhas.map((l) => l.chave),
      );
    if (e1) erroSb(e1);
    const jaTem = new Set((ja ?? []).map((r: { chave_planilha: string }) => r.chave_planilha));
    // em andamento no portal (não duplica veículo já lançado à mão)
    const { data: ativos, error: e2 } = await sa
      .from("cadencia_veiculos")
      .select("placa")
      .not("status", "in", "(FINALIZADO,CANCELADO)");
    if (e2) erroSb(e2);
    const placasAtivas = new Set((ativos ?? []).map((r: { placa: string }) => r.placa));

    const novas = data.linhas.filter(
      (l) =>
        l.chave &&
        !jaTem.has(l.chave) &&
        !(l.status !== "FINALIZADO" && l.status !== "CANCELADO" && placasAtivas.has(l.placa)),
    );
    if (!novas.length) return { incluidas: 0, ignoradas: data.linhas.length };
    const quem = `planilha (importado por ${email || "administrador"})`;
    const ultimo = (l: (typeof novas)[number]) =>
      [l.saida, l.aguardandoPedidoEm, l.embarqueEm, l.checkin]
        .filter((x): x is string => Boolean(x))
        .sort()
        .pop()!;
    const { data: inc, error: e3 } = await sa
      .from("cadencia_veiculos")
      .insert(
        novas.map((l) => ({
          chave_planilha: l.chave,
          placa: l.placa,
          motorista: l.motorista || null,
          transportadora: l.transportadora || null,
          capacidade: l.capacidade,
          empresa: l.empresa,
          movimento: l.movimento,
          produto: l.produto || null,
          destino: l.destino || null,
          operacao: l.operacao || null,
          checkin: l.checkin,
          embarque_em: l.embarqueEm,
          aguardando_pedido_em: l.aguardandoPedidoEm,
          saida: l.status === "FINALIZADO" ? (l.saida ?? ultimo(l)) : null,
          peso_entrada: l.pesoEntrada,
          peso_saida: l.pesoSaida,
          peso_liquido: l.pesoLiquido,
          status: l.status,
          status_em: l.status === "FINALIZADO" ? (l.saida ?? ultimo(l)) : ultimo(l),
          observacao: l.observacao || null,
          criado_por_email: quem,
          atualizado_por_email: quem,
        })),
      )
      .select("id, chave_planilha");
    if (e3) erroSb(e3);
    // histórico: as etapas anteriores (a última o próprio gatilho já gravou)
    const porChave = new Map(novas.map((l) => [l.chave, l]));
    const hist: { veiculo_id: string; status: string; em: string; por_email: string }[] = [];
    for (const r of (inc ?? []) as { id: string; chave_planilha: string }[]) {
      const l = porChave.get(r.chave_planilha);
      if (!l) continue;
      const etapas: [StatusCadencia, string | null][] = [
        ["CHECKIN", l.checkin],
        ["EMBARQUE", l.embarqueEm],
        ["AGUARDANDO_PEDIDO", l.aguardandoPedidoEm],
      ];
      for (const [st, em] of etapas)
        if (em && st !== l.status) hist.push({ veiculo_id: r.id, status: st, em, por_email: quem });
    }
    for (let i = 0; i < hist.length; i += 1000) {
      const { error } = await sa.from("cadencia_historico").insert(hist.slice(i, i + 1000));
      if (error) erroSb(error);
    }
    return { incluidas: inc?.length ?? 0, ignoradas: data.linhas.length - (inc?.length ?? 0) };
  });

/* ------------------------------- motoristas ------------------------------- */

export interface Motorista {
  id: string;
  nome: string;
  cpf: string;
  cnh: string;
  ativo: boolean;
}

const paraMotorista = (r: Linha): Motorista => ({
  id: String(r["id"]),
  nome: String(r["nome"] ?? ""),
  cpf: String(r["cpf"] ?? ""),
  cnh: String(r["cnh"] ?? ""),
  ativo: r["ativo"] !== false,
});

/** Motoristas cadastrados (ativos e inativos). */
export const listarMotoristasCadencia = createServerFn({ method: "POST" }).handler(async () => {
  const { sbDoUsuario } = await import("./supabase-usuario.server");
  const { sb } = await sbDoUsuario();
  const linhas = await paginado<Linha>(
    (de, ate) => sb.from("cadencia_motoristas").select("*").order("nome").range(de, ate),
    5000,
  );
  return { motoristas: linhas.map(paraMotorista) };
});

/** Cadastra (sem id) ou altera (com id) um motorista: nome completo, CPF e nº da CNH. */
export const salvarMotoristaCadencia = createServerFn({ method: "POST" })
  .inputValidator(
    (i: { id?: string | null; nome: string; cpf: string; cnh: string; ativo?: boolean }) => {
      const nome = txt(i?.nome, 120).replace(/\s+/g, " ").toUpperCase();
      if (!nomeCompleto(nome)) throw new Error("Informe o nome completo do motorista.");
      const cpf = soDigitos(i?.cpf);
      if (!cpfValido(cpf)) throw new Error("CPF inválido.");
      const cnh = soDigitos(i?.cnh);
      if (cnh.length < 9 || cnh.length > 12)
        throw new Error("Número da carteira de habilitação (CNH) inválido.");
      const id = i?.id && UUID.test(String(i.id)) ? String(i.id) : null;
      return { id, nome, cpf, cnh, ativo: i?.ativo !== false };
    },
  )
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb, email } = await sbDoUsuario();
    const linha = {
      nome: data.nome,
      cpf: data.cpf,
      cnh: data.cnh,
      ativo: data.ativo,
      atualizado_por_email: email || null,
    };
    const r = data.id
      ? await sb.from("cadencia_motoristas").update(linha).eq("id", data.id).select("*").single()
      : await sb
          .from("cadencia_motoristas")
          .insert({ ...linha, criado_por_email: email || null })
          .select("*")
          .single();
    if (r.error) {
      if (/duplicate key|cadencia_motoristas_cpf/i.test(r.error.message ?? ""))
        throw new Error("Já existe um motorista cadastrado com este CPF.");
      if (/relation .* does not exist|Could not find the table/i.test(r.error.message ?? ""))
        throw new Error(
          "A tabela de motoristas ainda não existe no Supabase (rode a migração 20261221120000_cadencia_laudo_motoristas.sql).",
        );
      erroSb(r.error);
    }
    return { motorista: paraMotorista((r.data ?? {}) as Linha) };
  });
