/**
 * Funções do servidor que leem o WK direto (somente consulta).
 * O navegador nunca recebe credenciais do WK: tudo passa por aqui.
 */
import { createServerFn } from "@tanstack/react-start";

// Modo sem login (só no npm run dev com SEM_LOGIN=1) libera; senão exige administrador logado.
async function exigeAdmin() {
  const { garanteAcessoWk } = await import("./wk-acesso.server");
  await garanteAcessoWk();
}

/** Situação da conexão: o que está configurado e se o login do WK funciona. */
export const statusWk = createServerFn({ method: "GET" }).handler(async () => {
  await exigeAdmin();
  const { wkRestConfig, wkRestLogin } = await import("./wk.server");
  const { envServidor, diagnosticoEnv } = await import("./env.server");
  const env = (k: string) => Boolean(envServidor(k));
  const c = wkRestConfig();
  return {
    variaveis: {
      WK_API_URL: env("WK_API_URL"),
      WK_EMPRESA: env("WK_EMPRESA"),
      WK_USUARIO: env("WK_USUARIO"),
      WK_SENHA: env("WK_SENHA"),
      WK_ID_INTEGRADOR: env("WK_ID_INTEGRADOR"),
      WK_SOAP_URL: env("WK_SOAP_URL"),
      WK_SOAP_USUARIO: env("WK_SOAP_USUARIO"),
      WK_SOAP_SENHA: env("WK_SOAP_SENHA"),
      WK_BASE: env("WK_BASE"),
      WK_GUID: env("WK_GUID"),
    },
    // só o domínio, para conferir se é o endereço certo (sem caminho nem credenciais)
    host: c ? new URL(c.url).host : null,
    // endereço completo da API (não é segredo) e problemas no .env
    apiUrl: c ? c.url : "",
    envDiag: diagnosticoEnv(),
    // valores enviados no login do SOAP (não são segredo; a senha nunca é devolvida)
    soap: {
      endereco: (envServidor("WK_SOAP_URL") || envServidor("WK_API_URL")).replace(/\/+$/, ""),
      base: envServidor("WK_BASE") || envServidor("WK_EMPRESA"),
      baseVemDe: envServidor("WK_BASE") ? "WK_BASE" : "WK_EMPRESA",
      usuario: envServidor("WK_SOAP_USUARIO") || envServidor("WK_USUARIO"),
      senhaCaracteres: (envServidor("WK_SOAP_SENHA") || envServidor("WK_SENHA")).length,
    },
    rest: await wkRestLogin(),
  };
});

/** GET de consulta na Radar.API (para descobrir rotas e formatos na integração). */
export const consultaRestWk = createServerFn({ method: "POST" })
  .inputValidator((input: { caminho: string }) => ({
    caminho: String(input?.caminho ?? "").trim(),
  }))
  .handler(async ({ data }) => {
    await exigeAdmin();
    const { wkGet } = await import("./wk.server");
    const t0 = Date.now();
    const r = await wkGet(data.caminho);
    const texto = JSON.stringify(r.dados, null, 2) ?? "null";
    return {
      status: r.status,
      ms: Date.now() - t0,
      tamanho: texto.length,
      json: texto.slice(0, 60_000),
    };
  });

/** Operações de consulta de um serviço SOAP do WK (ex.: Comercial, Fiscal, Estoque). */
export const operacoesSoapWk = createServerFn({ method: "POST" })
  .inputValidator((input: { svc: string }) => ({ svc: String(input?.svc ?? "") }))
  .handler(async ({ data }) => {
    await exigeAdmin();
    const { wkSoapOperacoes } = await import("./wk.server");
    return { ops: await wkSoapOperacoes(data.svc) };
  });

/** Chama uma operação de CONSULTA do SOAP do WK e devolve o XML (até 60 mil caracteres). */
export const consultaSoapWk = createServerFn({ method: "POST" })
  .inputValidator((input: { svc: string; op: string; filtro?: string }) => ({
    svc: String(input?.svc ?? ""),
    op: String(input?.op ?? ""),
    filtro: String(input?.filtro ?? ""),
  }))
  .handler(async ({ data }) => {
    await exigeAdmin();
    const { wkSoapConsulta } = await import("./wk.server");
    const t0 = Date.now();
    const xml = await wkSoapConsulta(data.svc, data.op, data.filtro);
    return { ms: Date.now() - t0, tamanho: xml.length, xml: xml.slice(0, 60_000) };
  });

/** Rotas GET da Radar.API, lidas da documentação Swagger (quando o WK publica). */
export const rotasWk = createServerFn({ method: "GET" }).handler(async () => {
  await exigeAdmin();
  const { wkRotas } = await import("./wk.server");
  return wkRotas();
});

/** Testa em quais endereços a rota de login da Radar.API existe (sem enviar credenciais). */
export const descobrirBaseWk = createServerFn({ method: "GET" }).handler(async () => {
  await exigeAdmin();
  const { wkDescobrirBase } = await import("./wk.server");
  return wkDescobrirBase();
});
