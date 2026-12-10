/**
 * Regras de paletização (gorduras), editadas no portal.
 * Gravado só no Supabase (tabela regras_paletizacao) — nada vai para o WK.
 */
import { createServerFn } from "@tanstack/react-start";
import { REGRAS_PADRAO, type RegraPallet } from "./paletizacao";

const txt = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

const semTabela = (m: string) => /relation .* does not exist|Could not find the table/i.test(m);

function erroSb(e: { message?: string } | null): never {
  const m = e?.message ?? "erro desconhecido";
  if (/row-level security|permission denied/i.test(m))
    throw new Error(
      "Você não tem permissão para alterar as regras de paletização (peça acesso de edição em Pedidos).",
    );
  if (semTabela(m))
    throw new Error(
      "A tabela regras_paletizacao ainda não existe no Supabase (rode a migração 20261210120000_regras_paletizacao.sql).",
    );
  if (/duplicate key|unique/i.test(m)) throw new Error("Já existe uma regra para este produto.");
  throw new Error(`Supabase: ${m}`);
}

/** Regras cadastradas; sem a tabela, devolve as regras padrão (só leitura). */
export const listarRegrasPallet = createServerFn({ method: "GET" }).handler(async () => {
  const { sbDoUsuario } = await import("./supabase-usuario.server");
  const { sb } = await sbDoUsuario();
  const { data, error } = await sb.from("regras_paletizacao").select("*").order("produto");
  if (error) {
    if (semTabela(error.message ?? "")) return { regras: REGRAS_PADRAO, origem: "padrao" as const };
    erroSb(error);
  }
  const regras: RegraPallet[] = (data ?? []).map((x) => ({
    id: Number(x.id),
    produtoCodigo: String(x.produto_codigo ?? ""),
    produto: String(x.produto ?? ""),
    categoria: String(x.categoria ?? ""),
    qtdPallet: Number(x.qtd_pallet) || 0,
    kg: x.kg == null ? null : Number(x.kg),
    tipo: String(x.tipo ?? ""),
  }));
  return { regras, origem: "supabase" as const };
});

/** Inclui (sem id) ou altera (com id) uma regra. */
export const salvarRegraPallet = createServerFn({ method: "POST" })
  .inputValidator((i: Partial<RegraPallet>) => {
    const produto = txt(i?.produto, 200).toUpperCase();
    if (!produto) throw new Error("Informe o produto.");
    const qtdPallet = Math.round(Number(i?.qtdPallet));
    if (!(qtdPallet > 0)) throw new Error("Informe a quantidade por pallet (maior que zero).");
    const kg = i?.kg == null || String(i.kg) === "" ? null : Number(i.kg);
    if (kg != null && !(kg >= 0)) throw new Error("Peso (kg) inválido.");
    const id = i?.id == null ? null : Number(i.id);
    return {
      id: id && id > 0 ? id : null,
      produto,
      produtoCodigo: txt(i?.produtoCodigo, 20),
      categoria: txt(i?.categoria, 40).toUpperCase(),
      qtdPallet,
      kg,
      tipo: txt(i?.tipo, 10).toUpperCase(),
    };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb, email } = await sbDoUsuario();
    const linha = {
      produto: data.produto,
      produto_codigo: data.produtoCodigo || null,
      categoria: data.categoria || null,
      qtd_pallet: data.qtdPallet,
      kg: data.kg,
      tipo: data.tipo || null,
      atualizado_por_email: email || null,
    };
    const { error } = data.id
      ? await sb.from("regras_paletizacao").update(linha).eq("id", data.id)
      : await sb.from("regras_paletizacao").insert(linha);
    if (error) erroSb(error);
    return { ok: true };
  });

export const excluirRegraPallet = createServerFn({ method: "POST" })
  .inputValidator((i: { id: number }) => {
    const id = Number(i?.id);
    if (!(id > 0)) throw new Error("Regra não informada.");
    return { id };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb } = await sbDoUsuario();
    const { error } = await sb.from("regras_paletizacao").delete().eq("id", data.id);
    if (error) erroSb(error);
    return { ok: true };
  });
