/**
 * Nomes de clientes inseridos manualmente (tabela cliente_nomes no Supabase).
 * Serve de fallback quando o WK não devolve o nome do cliente no pedido.
 * Leitura: qualquer usuário logado. Escrita: só administrador (RLS).
 */
import { createServerFn } from "@tanstack/react-start";
import { sbDoUsuario } from "./supabase-usuario.server";

export interface ClienteNome {
  clienteId: string;
  nome: string;
  cnpj: string;
  observacao: string;
  cep: string;
  municipio: string;
  uf: string;
  endereco: string;
  atualizadoPorEmail: string;
  atualizadoEm: string;
}

/** Cliente de pedido em aberto cujo município não é reconhecido: a carga não aparece no mapa. */
export interface ClienteForaDoMapa {
  clienteId: string;
  cliente: string;
  cnpj: string;
  municipio: string;
  uf: string;
  endereco: string;
  pedidoExemplo: string;
  qtdPedidos: number;
}

/** Cliente sem nome encontrado nos pedidos (para o admin preencher). */
export interface ClienteSemNome {
  clienteId: string;
  cnpj: string;
  pedidoExemplo: string;
  qtdPedidos: number;
}

function erroSb(e: { message?: string } | null): never {
  const m = e?.message ?? "erro desconhecido";
  if (/row-level security|permission denied/i.test(m))
    throw new Error("Só o administrador pode alterar os nomes de clientes.");
  if (/relation .* does not exist|Could not find the table/i.test(m))
    throw new Error("A tabela cliente_nomes ainda não existe no Supabase (rode a migração).");
  throw new Error(`Supabase: ${m}`);
}

const txt = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

const paraNome = (r: Record<string, unknown>): ClienteNome => ({
  clienteId: String(r["cliente_id"] ?? ""),
  nome: String(r["nome"] ?? ""),
  cnpj: String(r["cnpj"] ?? ""),
  observacao: String(r["observacao"] ?? ""),
  cep: String(r["cep"] ?? ""),
  municipio: String(r["municipio"] ?? ""),
  uf: String(r["uf"] ?? ""),
  endereco: String(r["endereco"] ?? ""),
  atualizadoPorEmail: String(r["atualizado_por_email"] ?? ""),
  atualizadoEm: String(r["updated_at"] ?? ""),
});

/** Todos os nomes manuais cadastrados. */
export const listarClienteNomes = createServerFn({ method: "GET" }).handler(async () => {
  const { sb } = await sbDoUsuario();
  type Resp = { data: unknown[] | null; error: { message?: string } | null };
  let res: Resp = await sb
    .from("cliente_nomes")
    .select(
      "cliente_id, nome, cnpj, observacao, cep, municipio, uf, endereco, atualizado_por_email, updated_at",
    )
    .order("nome");
  // colunas de local ainda não criadas: lista sem elas
  if (res.error)
    res = await sb
      .from("cliente_nomes")
      .select("cliente_id, nome, cnpj, observacao, atualizado_por_email, updated_at")
      .order("nome");
  if (res.error) erroSb(res.error);
  return (res.data ?? []).map((r) => paraNome(r as unknown as Record<string, unknown>));
});

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");

/** O município/UF existe na base de coordenadas do mapa? */
async function municipioNoMapa(municipio: string, uf: string): Promise<boolean> {
  const m = (await import("./municipios-coord.json")).default as Record<string, unknown>;
  return `${uf.toUpperCase()}|${norm(municipio)}` in m;
}

/** Insere ou atualiza o cliente manual (nome e, se vier, o local). Só admin, pela RLS. */
export const salvarClienteNome = createServerFn({ method: "POST" })
  .inputValidator(
    (i: {
      clienteId: string;
      nome: string;
      cnpj?: string;
      observacao?: string;
      cep?: string;
      municipio?: string;
      uf?: string;
      endereco?: string;
    }) => {
      const clienteId = txt(i?.clienteId, 60);
      const nome = txt(i?.nome, 200);
      if (!clienteId) throw new Error("Informe o código (Id) do cliente.");
      if (!nome) throw new Error("Informe o nome do cliente.");
      const uf = txt(i?.uf, 2).toUpperCase();
      if (uf && !/^[A-Z]{2}$/.test(uf)) throw new Error("UF inválida (use a sigla, ex.: GO).");
      const cepDig = String(i?.cep ?? "").replace(/\D/g, "");
      if (i?.cep !== undefined && cepDig && cepDig.length !== 8)
        throw new Error("CEP inválido (8 dígitos).");
      return {
        clienteId,
        nome,
        cnpj: txt(i?.cnpj, 20),
        observacao: txt(i?.observacao, 300),
        // undefined = não mexe no local salvo
        cep:
          i?.cep === undefined
            ? undefined
            : cepDig
              ? `${cepDig.slice(0, 5)}-${cepDig.slice(5)}`
              : "",
        municipio: i?.municipio === undefined ? undefined : txt(i.municipio, 80),
        uf: i?.uf === undefined ? undefined : uf,
        endereco: i?.endereco === undefined ? undefined : txt(i.endereco, 200),
      };
    },
  )
  .handler(async ({ data }) => {
    const { sb, email } = await sbDoUsuario();
    const temLocal =
      data.cep !== undefined ||
      data.municipio !== undefined ||
      data.uf !== undefined ||
      data.endereco !== undefined;
    const { error } = await sb.from("cliente_nomes").upsert(
      {
        cliente_id: data.clienteId,
        nome: data.nome,
        cnpj: data.cnpj || null,
        observacao: data.observacao || null,
        ...(data.cep !== undefined ? { cep: data.cep || null } : {}),
        ...(data.municipio !== undefined ? { municipio: data.municipio || null } : {}),
        ...(data.uf !== undefined ? { uf: data.uf || null } : {}),
        ...(data.endereco !== undefined ? { endereco: data.endereco || null } : {}),
        atualizado_por_email: email || null,
      },
      { onConflict: "cliente_id" },
    );
    if (error) {
      if (temLocal && /cep|municipio|uf|endereco/i.test(error.message ?? ""))
        throw new Error(
          "Faltam as colunas de local no Supabase (rode a migração 20261222120000_cliente_nomes_local.sql).",
        );
      erroSb(error);
    }
    // avisa se o município não será reconhecido pelo mapa (erro de digitação)
    let reconhecido: boolean | null = null;
    if (data.municipio && data.uf) reconhecido = await municipioNoMapa(data.municipio, data.uf);
    return { ok: true, reconhecido };
  });

/** Consulta o CEP (ViaCEP) e devolve município, UF e endereço para preencher o cadastro. */
export const consultarCep = createServerFn({ method: "POST" })
  .inputValidator((i: { cep: string }) => {
    const c = String(i?.cep ?? "").replace(/\D/g, "");
    if (c.length !== 8) throw new Error("CEP inválido (8 dígitos).");
    return { cep: c };
  })
  .handler(async ({ data }) => {
    let r: Response;
    try {
      r = await fetch(`https://viacep.com.br/ws/${data.cep}/json/`, {
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new Error("Não consegui consultar o CEP agora. Preencha o município à mão.");
    }
    if (!r.ok) throw new Error("Consulta de CEP indisponível. Preencha o município à mão.");
    const j = (await r.json()) as Record<string, unknown>;
    if (j["erro"]) throw new Error("CEP não encontrado.");
    return {
      municipio: String(j["localidade"] ?? ""),
      uf: String(j["uf"] ?? "").toUpperCase(),
      endereco: [j["logradouro"], j["bairro"]].filter(Boolean).join(" – "),
    };
  });

/** Remove o nome manual de um cliente (só admin, pela RLS). */
export const excluirClienteNome = createServerFn({ method: "POST" })
  .inputValidator((i: { clienteId: string }) => {
    const clienteId = txt(i?.clienteId, 60);
    if (!clienteId) throw new Error("Cliente inválido.");
    return { clienteId };
  })
  .handler(async ({ data }) => {
    const { sb } = await sbDoUsuario();
    const { error } = await sb.from("cliente_nomes").delete().eq("cliente_id", data.clienteId);
    if (error) erroSb(error);
    return { ok: true };
  });

/** Clientes que aparecem nos pedidos do período SEM nome (para preencher manualmente). */
export const clientesSemNome = createServerFn({ method: "POST" })
  .inputValidator((i: { inicio: string; fim: string }) => {
    const d = /^\d{4}-\d{2}-\d{2}$/;
    const inicio = txt(i?.inicio, 10);
    const fim = txt(i?.fim, 10);
    if (!d.test(inicio) || !d.test(fim)) throw new Error("Período inválido.");
    return { inicio, fim };
  })
  .handler(async ({ data }): Promise<ClienteSemNome[]> => {
    const { buscarPedidos } = await import("./pedidos.server");
    const { pedidos } = await buscarPedidos(data.inicio, data.fim);
    const mapa = new Map<string, ClienteSemNome>();
    for (const p of pedidos) {
      if (p.clienteId && !p.cliente.trim()) {
        const atual = mapa.get(p.clienteId);
        if (atual) atual.qtdPedidos += 1;
        else
          mapa.set(p.clienteId, {
            clienteId: p.clienteId,
            cnpj: p.cnpj ?? "",
            pedidoExemplo: p.numero ?? "",
            qtdPedidos: 1,
          });
      }
    }
    return [...mapa.values()].sort((a, b) => b.qtdPedidos - a.qtdPedidos);
  });

/**
 * Clientes de pedidos EM ABERTO (com saldo a faturar) cujo município/UF não é reconhecido pelo
 * mapa de pedidos: é onde o admin preenche nome, CEP e município para a carga aparecer no mapa.
 */
export const clientesForaDoMapa = createServerFn({ method: "POST" })
  .inputValidator((i: { inicio: string; fim: string }) => {
    const d = /^\d{4}-\d{2}-\d{2}$/;
    const inicio = txt(i?.inicio, 10);
    const fim = txt(i?.fim, 10);
    if (!d.test(inicio) || !d.test(fim)) throw new Error("Período inválido.");
    return { inicio, fim };
  })
  .handler(async ({ data }): Promise<ClienteForaDoMapa[]> => {
    const { buscarPedidos } = await import("./pedidos.server");
    const coords = (await import("./municipios-coord.json")).default as Record<string, unknown>;
    const { pedidos } = await buscarPedidos(data.inicio, data.fim);
    const mapa = new Map<string, ClienteForaDoMapa>();
    for (const p of pedidos) {
      if (!p.aberto || p.situacao === "Cancelado" || !p.clienteId) continue;
      if (!p.itens.some((i) => !i.cancelado && i.pendente > 0 && i.categoria !== "Outros"))
        continue;
      if (`${p.uf.toUpperCase()}|${norm(p.municipio)}` in coords) continue;
      const atual = mapa.get(p.clienteId);
      if (atual) atual.qtdPedidos += 1;
      else
        mapa.set(p.clienteId, {
          clienteId: p.clienteId,
          cliente: p.cliente,
          cnpj: p.cnpj ?? "",
          municipio: p.municipio,
          uf: p.uf,
          endereco: p.endereco,
          pedidoExemplo: p.numero ?? "",
          qtdPedidos: 1,
        });
    }
    return [...mapa.values()].sort((a, b) => b.qtdPedidos - a.qtdPedidos);
  });
