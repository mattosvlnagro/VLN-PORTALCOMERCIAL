/**
 * Acesso direto ao WK Radar — SOMENTE LEITURA, só no servidor.
 * As credenciais vêm do .env (local) ou das variáveis de ambiente do servidor publicado.
 * Nunca escreva usuário, senha ou token no código nem em mensagens.
 *
 * Duas APIs do WK:
 *  - Radar.API (REST/JSON): POST /api/v1/token → GET /api/... com "Authorization: Bearer"
 *      WK_API_URL, WK_EMPRESA, WK_USUARIO, WK_SENHA, WK_ID_INTEGRADOR (opcional)
 *  - Serviços WCF (SOAP/XML): <WK_SOAP_URL>/Areas/<Serviço>/<Serviço>.svc, login no corpo
 *      WK_SOAP_URL (se vazio usa WK_API_URL), WK_BASE (se vazio usa WK_EMPRESA), WK_GUID (opcional)
 */

import { envServidor as env } from "./env.server";

/* ------------------------------- Radar.API (REST) ------------------------------- */

export interface WkRestConfig {
  url: string;
  empresa: string;
  nomeUsuario: string;
  senha: string;
  idIntegrador?: string | undefined;
}

export function wkRestConfig(): WkRestConfig | null {
  const url = env("WK_API_URL").replace(/\/+$/, "");
  const empresa = env("WK_EMPRESA");
  const nomeUsuario = env("WK_USUARIO");
  const senha = env("WK_SENHA");
  if (!url || !empresa || !nomeUsuario || !senha) return null;
  return { url, empresa, nomeUsuario, senha, idIntegrador: env("WK_ID_INTEGRADOR") || undefined };
}

// token reaproveitado enquanto o servidor estiver "quente"
let cache: { token: string; expira: number } | null = null;

async function token(c: WkRestConfig): Promise<string> {
  if (cache && cache.expira > Date.now() + 30_000) return cache.token;
  const r = await fetch(`${c.url}/api/v1/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      empresa: c.empresa,
      nomeUsuario: c.nomeUsuario,
      senha: c.senha,
      ...(c.idIntegrador ? { idIntegrador: c.idIntegrador } : {}),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`WK: login recusado (HTTP ${r.status}).`);
  const j = (await r.json()) as { token?: string; expiresIn?: number };
  if (!j.token) throw new Error("WK: token não retornado.");
  cache = { token: j.token, expira: Date.now() + Math.max(1, j.expiresIn ?? 10) * 60_000 };
  return j.token;
}

/** Testa o login da Radar.API (não devolve o token). */
export async function wkRestLogin(): Promise<{ ok: boolean; erro?: string; ms: number }> {
  const t0 = Date.now();
  const c = wkRestConfig();
  if (!c)
    return {
      ok: false,
      erro: "Variáveis WK_API_URL / WK_EMPRESA / WK_USUARIO / WK_SENHA não definidas.",
      ms: 0,
    };
  try {
    cache = null;
    await token(c);
    return { ok: true, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : String(e), ms: Date.now() - t0 };
  }
}

// A Radar.API aceita no máximo 4 requisições por segundo: as chamadas passam por esta fila.
let proximaLiberada = 0;
async function aguardaVez() {
  const agora = Date.now();
  const espera = Math.max(0, proximaLiberada - agora);
  proximaLiberada = Math.max(agora, proximaLiberada) + 300;
  if (espera) await new Promise((r) => setTimeout(r, espera));
}

/** Monta a query string; listas viram chaves repetidas (Ids=a&Ids=b). */
export function wkQuery(
  p: Record<string, string | number | (string | number)[] | undefined | null>,
) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) v.forEach((x) => q.append(k, String(x)));
    else q.append(k, String(v));
  }
  const t = q.toString();
  return t ? `?${t}` : "";
}

/** GET de consulta na Radar.API. `caminho` precisa começar com /api/. */
export async function wkGet<T = unknown>(
  caminho: string,
): Promise<{ status: number; dados: T | null }> {
  const c = wkRestConfig();
  if (!c) throw new Error("Integração com o WK não configurada (.env).");
  if (!/^\/api\/[\w\-/.]*(\?.*)?$/.test(caminho))
    throw new Error("Caminho inválido (use /api/...).");
  for (let tentativa = 0; ; tentativa++) {
    const tk = await token(c);
    await aguardaVez();
    const r = await fetch(`${c.url}${caminho}`, {
      headers: { Authorization: `Bearer ${tk}`, Accept: "application/json" },
      signal: AbortSignal.timeout(120_000),
    });
    if (r.status === 429 && tentativa < 6) {
      await new Promise((ok) => setTimeout(ok, 1000 * (tentativa + 1)));
      continue;
    }
    if (r.status === 401 && tentativa < 1) {
      cache = null; // token vencido: pede outro e tenta de novo
      continue;
    }
    if (r.status === 403)
      throw new Error(
        `WK: o usuário de sistema não tem permissão na rota ${caminho.split("?")[0]} (403). Libere a rota no cadastro do usuário de sistema no WK.`,
      );
    if (r.status === 404) return { status: 404, dados: null };
    if (!r.ok) {
      const txt = (await r.text().catch(() => "")).slice(0, 400);
      throw new Error(`WK: erro HTTP ${r.status}${txt ? ` — ${txt}` : ""}.`);
    }
    return { status: r.status, dados: (await r.json()) as T };
  }
}

/* ------------------------------ Serviços WCF (SOAP) ------------------------------ */

const soapBase = () => {
  const u = (env("WK_SOAP_URL") || env("WK_API_URL"))
    .replace(/\/+$/, "")
    .replace(/\/Areas\/.*$/i, "");
  // Sem WK_SOAP_URL, o endereço da Radar.API não serve (dá 404): usa o mesmo servidor + /RadarWebWebServices.
  if (u && !/\/RadarWebWebServices$/i.test(u)) {
    try {
      return `${new URL(u).origin}/RadarWebWebServices`;
    } catch {
      return u;
    }
  }
  return u;
};
const svcUrl = (svc: string) => `${soapBase()}/Areas/${svc}/${svc}.svc`;

// só operações de consulta
const CONSULTA = /^(Buscar|Ler|Listar|Obter|Consultar|Pesquisar|Retornar)[A-Z]/;
const PROIBIDO =
  /(Gravar|Salvar|Incluir|Inserir|Alterar|Excluir|Cancelar|Atualizar|Enviar|Baixar|Estornar|Liberar|Aprovar|Gerar|Importar|Processar)/;

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Lista as operações de consulta de um serviço (lê o WSDL; não precisa de login). */
export async function wkSoapOperacoes(svc: string): Promise<string[]> {
  const nome = svc.replace(/[^A-Za-z]/g, "");
  if (!soapBase()) throw new Error("WK_SOAP_URL / WK_API_URL não definida.");
  const r = await fetch(`${svcUrl(nome)}?singleWsdl`, { signal: AbortSignal.timeout(40_000) });
  const t = r.ok ? await r.text() : "";
  if (!t.includes("definitions"))
    throw new Error(`Serviço ${nome} não encontrado (HTTP ${r.status}).`);
  return [...new Set([...t.matchAll(/<wsdl:operation name="(\w+)"/g)].map((m) => m[1]!))]
    .filter((op) => CONSULTA.test(op) && !PROIBIDO.test(op))
    .sort();
}

/** Chama uma operação de CONSULTA. `filtro` = XML interno do filtro (prefixo c: = namespace da área). */
export interface CredencialSoap {
  usuario: string;
  senha: string;
  base?: string;
  guid?: string;
}

/**
 * Chama uma operação de CONSULTA. Sem `cred`, usa o usuário do .env; com `cred`, usa o
 * login do próprio funcionário (a senha só existe nesta chamada: não é guardada nem registrada).
 */
export async function wkSoapConsulta(
  svc: string,
  op: string,
  filtro = "",
  cred?: CredencialSoap,
): Promise<string> {
  const nome = svc.replace(/[^A-Za-z]/g, "");
  const oper = op.replace(/[^A-Za-z]/g, "");
  if (!CONSULTA.test(oper) || PROIBIDO.test(oper))
    throw new Error(`Operação bloqueada (somente consulta): ${oper}`);
  // o SOAP não aceita usuário "Sistema" da Radar.API: pode ter usuário próprio
  const usuario = cred ? cred.usuario : env("WK_SOAP_USUARIO") || env("WK_USUARIO");
  const senha = cred ? cred.senha : env("WK_SOAP_SENHA") || env("WK_SENHA");
  if (!soapBase() || !usuario || !senha)
    throw new Error("Integração SOAP do WK não configurada (.env).");
  const nsE = "http://schemas.datacontract.org/2004/07/WCF.Server.Areas.Empresarial";
  const nsC = `http://schemas.datacontract.org/2004/07/WCF.Server.Areas.${nome}`;
  const login = `<tem:login xmlns:e="${nsE}"><e:Base>${esc(cred?.base || env("WK_BASE") || env("WK_EMPRESA"))}</e:Base><e:Guid>${esc(cred?.guid || env("WK_GUID"))}</e:Guid><e:Senha>${esc(senha)}</e:Senha><e:Usuario>${esc(usuario)}</e:Usuario></tem:login>`;
  const corpo = `${login}${filtro ? `<tem:filtro xmlns:c="${nsC}">${filtro}</tem:filtro>` : ""}`;
  const r = await fetch(svcUrl(nome), {
    method: "POST", // SOAP sempre usa POST; só operações de consulta passam pelo bloqueio acima
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      SOAPAction: `"http://tempuri.org/I${nome}/${oper}"`,
    },
    body: `<?xml version="1.0" encoding="utf-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tem="http://tempuri.org/"><soapenv:Body><tem:${oper}>${corpo}</tem:${oper}></soapenv:Body></soapenv:Envelope>`,
    signal: AbortSignal.timeout(100_000),
  });
  const x = await r.text();
  if (!r.ok) {
    // falha SOAP: mostra a mensagem do WK (Mensagem do detalhe ou texto da resposta), nunca o corpo enviado
    const limpo = x.replace(/ xmlns(:\w+)?="[^"]*"/g, "").replace(/<(\/?)\w+:/g, "<$1");
    const mensagem = [...limpo.matchAll(/<Mensagem>([\s\S]*?)<\/Mensagem>/g)]
      .map((m) => m[1]?.trim())
      .filter(Boolean)
      .join(" | ");
    const texto =
      mensagem ||
      limpo
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    throw new Error(`WK SOAP: HTTP ${r.status} — ${texto.slice(0, 1500)}`);
  }
  // tira namespaces para ficar legível
  return x
    .replace(/ xmlns(:\w+)?="[^"]*"/g, "")
    .replace(/<(\/?)\w+:/g, "<$1")
    .replace(/ i:nil="true"/g, "");
}

/* ------------------------- rotas da Radar.API (Swagger) ------------------------- */

export interface RotaWk {
  caminho: string;
  resumo: string;
  parametros: string[];
}

/** Lê a documentação Swagger/OpenAPI da Radar.API (se publicada) e lista as rotas GET. */
export async function wkRotas(): Promise<{ origem: string | null; rotas: RotaWk[] }> {
  const c = wkRestConfig();
  if (!c) throw new Error("Integração com o WK não configurada (.env).");
  const candidatos = [
    "/swagger/v1/swagger.json",
    "/swagger/docs/v1",
    "/swagger/swagger.json",
    "/swagger.json",
    "/api/swagger.json",
  ];
  let tk = "";
  try {
    tk = await token(c);
  } catch {
    /* algumas instalações publicam o swagger sem login */
  }
  for (const p of candidatos) {
    try {
      const r = await fetch(`${c.url}${p}`, {
        headers: tk ? { Authorization: `Bearer ${tk}`, Accept: "application/json" } : {},
        signal: AbortSignal.timeout(30_000),
      });
      if (!r.ok) continue;
      const j = (await r.json()) as {
        paths?: Record<
          string,
          Record<
            string,
            { summary?: string; description?: string; parameters?: { name?: string }[] }
          >
        >;
      };
      if (!j?.paths) continue;
      const rotas: RotaWk[] = [];
      for (const [caminho, ops] of Object.entries(j.paths)) {
        const g = ops["get"];
        if (!g) continue; // só consultas
        rotas.push({
          caminho,
          resumo: g.summary ?? g.description ?? "",
          parametros: (g.parameters ?? []).map((x) => x.name ?? "").filter(Boolean),
        });
      }
      rotas.sort((a, b) => a.caminho.localeCompare(b.caminho));
      return { origem: p, rotas };
    } catch {
      /* tenta o próximo */
    }
  }
  return { origem: null, rotas: [] };
}

/* --------------------- descobrir o endereço base da Radar.API --------------------- */

/**
 * Testa, SEM enviar credenciais, em quais caminhos do servidor configurado a rota de login
 * /api/v1/token existe. Rota existente responde 400/415 (corpo vazio inválido); inexistente, 404.
 */
export async function wkDescobrirBase(): Promise<{ base: string; status: number | string }[]> {
  const bruto = env("WK_API_URL").replace(/\/+$/, "");
  if (!bruto) throw new Error("WK_API_URL não definida no .env.");
  const u = new URL(bruto);
  const origem = u.origin;
  const caminhoAtual = u.pathname.replace(/\/+$/, "");
  const prefixos = [
    caminhoAtual,
    "",
    "/RadarAPI",
    "/radarapi",
    "/Radar.API",
    "/RadarApi",
    "/api.radar",
    "/WKRadarAPI",
    "/radar",
  ];
  const portas = [origem, `${u.protocol}//${u.hostname}:8090`, `${u.protocol}//${u.hostname}:8443`];
  const testes = [...new Set(portas.flatMap((o) => prefixos.map((p) => `${o}${p}`)))];
  const out: { base: string; status: number | string }[] = [];
  for (const base of testes) {
    try {
      const r = await fetch(`${base}/api/v1/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(8_000),
      });
      out.push({ base, status: r.status });
    } catch (e) {
      out.push({ base, status: e instanceof Error ? e.name : "erro" });
    }
  }
  return out;
}

/* ------------------- Escrita no WK (SOAP) — só para o Ambiente SOAP ------------------- */

/** Operações de gravação liberadas, e só com o login do funcionário. */
const ESCRITA_OK = new Set(["GravarPedido", "CancelarPedido"]);

/**
 * Envia uma operação de GRAVAÇÃO (GravarPedido/CancelarPedido) com o login do funcionário.
 * `corpo` = XML dos parâmetros depois do login. Devolve a resposta bruta (com namespaces).
 */
export async function wkSoapGravacao(
  op: string,
  corpo: string,
  cred: CredencialSoap,
): Promise<string> {
  if (!ESCRITA_OK.has(op)) throw new Error(`Operação de gravação não permitida: ${op}`);
  if (!soapBase() || !cred.usuario || !cred.senha) throw new Error("Informe o login do WK.");
  const nsE = "http://schemas.datacontract.org/2004/07/WCF.Server.Areas.Empresarial";
  const login = `<tem:login xmlns:e="${nsE}"><e:Base>${esc(cred.base || env("WK_BASE") || env("WK_EMPRESA"))}</e:Base><e:Guid>${esc(cred.guid || env("WK_GUID"))}</e:Guid><e:Senha>${esc(cred.senha)}</e:Senha><e:Usuario>${esc(cred.usuario)}</e:Usuario></tem:login>`;
  const r = await fetch(svcUrl("Comercial"), {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      SOAPAction: `"http://tempuri.org/IComercial/${op}"`,
    },
    body: `<?xml version="1.0" encoding="utf-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tem="http://tempuri.org/"><soapenv:Body><tem:${op}>${login}${corpo}</tem:${op}></soapenv:Body></soapenv:Envelope>`,
    signal: AbortSignal.timeout(100_000),
  });
  const x = await r.text();
  if (!r.ok) {
    const limpo = x.replace(/ xmlns(:\w+)?="[^"]*"/g, "").replace(/<(\/?)\w+:/g, "<$1");
    const mensagem = [...limpo.matchAll(/<Mensagem>([\s\S]*?)<\/Mensagem>/g)]
      .map((m) => m[1]?.trim())
      .filter(Boolean)
      .join(" | ");
    const texto =
      mensagem ||
      limpo
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    throw new Error(`WK SOAP: HTTP ${r.status} — ${texto.slice(0, 1500)}`);
  }
  return x;
}

/** Lê um pedido completo SEM tirar os namespaces (necessário para devolvê-lo ao GravarPedido). */
export async function wkSoapPedidoBruto(codigo: string, cred: CredencialSoap): Promise<string> {
  if (!soapBase() || !cred.usuario || !cred.senha) throw new Error("Informe o login do WK.");
  const nsE = "http://schemas.datacontract.org/2004/07/WCF.Server.Areas.Empresarial";
  const nsC = "http://schemas.datacontract.org/2004/07/WCF.Server.Areas.Comercial";
  const login = `<tem:login xmlns:e="${nsE}"><e:Base>${esc(cred.base || env("WK_BASE") || env("WK_EMPRESA"))}</e:Base><e:Guid>${esc(cred.guid || env("WK_GUID"))}</e:Guid><e:Senha>${esc(cred.senha)}</e:Senha><e:Usuario>${esc(cred.usuario)}</e:Usuario></tem:login>`;
  const filtro = `<tem:filtro xmlns:c="${nsC}"><c:BuscarApontamentos>true</c:BuscarApontamentos><c:BuscarDadosInfoPlus>true</c:BuscarDadosInfoPlus><c:BuscarItemPedido>true</c:BuscarItemPedido><c:BuscarLiberacoes>true</c:BuscarLiberacoes><c:BuscarParcelaPagamento>true</c:BuscarParcelaPagamento><c:BuscarRateioEmpresarial>true</c:BuscarRateioEmpresarial><c:CodigoPedido>${esc(codigo)}</c:CodigoPedido></tem:filtro>`;
  const r = await fetch(svcUrl("Comercial"), {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      SOAPAction: `"http://tempuri.org/IComercial/BuscarPedidos"`,
    },
    body: `<?xml version="1.0" encoding="utf-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tem="http://tempuri.org/"><soapenv:Body><tem:BuscarPedidos>${login}${filtro}</tem:BuscarPedidos></soapenv:Body></soapenv:Envelope>`,
    signal: AbortSignal.timeout(100_000),
  });
  const x = await r.text();
  if (!r.ok)
    throw new Error(
      `WK SOAP: HTTP ${r.status} — ${x
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .slice(0, 800)}`,
    );
  return x;
}
