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

/**
 * Ambiente SOAP (somente consulta): lê um pedido com itens, liberações e apontamentos usando o
 * login do próprio funcionário. A senha vem do navegador só nesta chamada e não é guardada.
 */
export const lerPedidoSoapWk = createServerFn({ method: "POST" })
  .inputValidator(
    (input: { usuario: string; senha: string; base?: string; guid?: string; codigo: string }) => ({
      usuario: String(input?.usuario ?? "").trim(),
      senha: String(input?.senha ?? ""),
      base: String(input?.base ?? "").trim(),
      guid: String(input?.guid ?? "").trim(),
      codigo: String(input?.codigo ?? "")
        .trim()
        .replace(/[^0-9A-Za-z-]/g, ""),
    }),
  )
  .handler(async ({ data }) => {
    await exigeAdmin();
    if (!data.usuario || !data.senha) throw new Error("Informe o usuário e a senha do WK.");
    if (!data.codigo) throw new Error("Informe o número do pedido.");
    const { wkSoapConsulta } = await import("./wk.server");
    const t0 = Date.now();
    // ordem alfabética dos campos (exigência do WCF)
    const filtro =
      "<c:BuscarApontamentos>true</c:BuscarApontamentos>" +
      "<c:BuscarDadosInfoPlus>true</c:BuscarDadosInfoPlus>" +
      "<c:BuscarItemPedido>true</c:BuscarItemPedido>" +
      "<c:BuscarLiberacoes>true</c:BuscarLiberacoes>" +
      "<c:BuscarParcelaPagamento>true</c:BuscarParcelaPagamento>" +
      "<c:BuscarRateioEmpresarial>true</c:BuscarRateioEmpresarial>" +
      `<c:CodigoPedido>${data.codigo}</c:CodigoPedido>`;
    const xml = await wkSoapConsulta("Comercial", "BuscarPedidos", filtro, {
      usuario: data.usuario,
      senha: data.senha,
      base: data.base,
      guid: data.guid,
    });
    return { ms: Date.now() - t0, tamanho: xml.length, xml: xml.slice(0, 400_000) };
  });

/**
 * Ambiente SOAP — GRAVAÇÃO (liberar, alterar quantidade, duplicar, cancelar) com o login do
 * funcionário. Só administrador; trava por pedido em WK_ESCRITA_PEDIDOS; `simular` não envia nada.
 */
export const gravarPedidoSoapWk = createServerFn({ method: "POST" })
  .inputValidator(
    (input: {
      usuario: string;
      senha: string;
      base?: string;
      guid?: string;
      codigo: string;
      simular: boolean;
      acao: import("./wk-escrita.server").AcaoPedido;
    }) => ({
      usuario: String(input?.usuario ?? "").trim(),
      senha: String(input?.senha ?? ""),
      base: String(input?.base ?? "").trim(),
      guid: String(input?.guid ?? "").trim(),
      codigo: String(input?.codigo ?? "")
        .trim()
        .replace(/[^0-9A-Za-z-]/g, ""),
      simular: input?.simular !== false,
      acao: input?.acao,
    }),
  )
  .handler(async ({ data }) => {
    await exigeAdmin();
    if (!data.usuario || !data.senha) throw new Error("Informe o usuário e a senha do WK.");
    if (!data.codigo) throw new Error("Informe o número do pedido.");
    const a = data.acao;
    if (!a || !["quantidade", "adicionar", "duplicar", "cancelar", "desfazer"].includes(a.tipo))
      throw new Error("Ação inválida.");
    if (a.tipo === "desfazer") {
      const okAttrs = /^(?:\s*xmlns:[\w.-]+="[^"<>&]*")+\s*$/.test(String(a.attrs ?? ""));
      if (!okAttrs || typeof a.anterior !== "string" || a.anterior.length > 3_000_000)
        throw new Error("Estado anterior inválido.");
    }
    const { gravarPedidoSoap } = await import("./wk-escrita.server");
    const cred = { usuario: data.usuario, senha: data.senha, base: data.base, guid: data.guid };
    if (data.simular) return gravarPedidoSoap(data.codigo, a, true, cred);

    const { registrarHistoricoWk } = await import("./wk-historico.server");
    const linha = {
      usuario_wk: data.usuario,
      pedido: data.codigo,
      acao: a.tipo === "adicionar" ? "liberar" : a.tipo,
      item: "item" in a ? a.item + 1 : null,
      quantidade: "quantidade" in a ? String(a.quantidade) : "",
      lote: "lote" in a ? String(a.lote) : "",
    };
    try {
      const r = await gravarPedidoSoap(data.codigo, a, false, cred);
      const falha = await registrarHistoricoWk({ ...linha, detalhe: r.resumo.join(" ") });
      return falha
        ? { ...r, resumo: [...r.resumo, `ATENÇÃO: não entrou no histórico (${falha}).`] }
        : r;
    } catch (e) {
      // registra também a tentativa com erro: o WK pode ter gravado antes de falhar
      await registrarHistoricoWk({
        ...linha,
        detalhe: `ERRO: ${e instanceof Error ? e.message : String(e)}`,
      });
      throw e;
    }
  });

/**
 * Ambiente SOAP — lotes com saldo de um produto (Estoque.BuscarSaldos, somente consulta),
 * para escolher o lote ao liberar. Usa o login do funcionário.
 */
export const lotesDisponiveisSoapWk = createServerFn({ method: "POST" })
  .inputValidator(
    (input: {
      usuario: string;
      senha: string;
      base?: string;
      guid?: string;
      codigoItem: string;
    }) => ({
      usuario: String(input?.usuario ?? "").trim(),
      senha: String(input?.senha ?? ""),
      base: String(input?.base ?? "").trim(),
      guid: String(input?.guid ?? "").trim(),
      codigoItem: String(input?.codigoItem ?? "")
        .trim()
        .replace(/[^0-9A-Za-z._-]/g, ""),
    }),
  )
  .handler(async ({ data }) => {
    await exigeAdmin();
    if (!data.usuario || !data.senha) throw new Error("Informe o usuário e a senha do WK.");
    if (!data.codigoItem) throw new Error("Item sem código de produto.");
    const { wkSoapConsulta } = await import("./wk.server");
    const nsE = "http://schemas.datacontract.org/2004/07/WCF.Server.Areas.Empresarial";
    const prod = `<c:DefinicaoProdutos xmlns:e="${nsE}"><e:DefinicaoProduto><e:Codigo>${data.codigoItem}</e:Codigo></e:DefinicaoProduto></c:DefinicaoProdutos><c:EstoqueProprio>true</c:EstoqueProprio>`;
    const cred = { usuario: data.usuario, senha: data.senha, base: data.base, guid: data.guid };
    // o WK devolve saldo por lote conforme o filtro: tenta do mais simples ao mais completo
    // até aparecer algum saldo com lote (ordem alfabética dos campos, exigência do WCF)
    const tentativas = [
      `${prod}<c:TipoProducao>TODOS</c:TipoProducao>`,
      `${prod}<c:Lotes><c:FiltroLote/></c:Lotes><c:TipoProducao>TODOS</c:TipoProducao>`,
      `${prod}<c:ListarProdutosSubordinados>true</c:ListarProdutosSubordinados><c:Lotes><c:FiltroLote/></c:Lotes><c:TipoProducao>TODOS</c:TipoProducao>`,
    ];
    let xml = "";
    const erros: string[] = [];
    for (const f of tentativas) {
      try {
        xml = await wkSoapConsulta("Estoque", "BuscarSaldos", f, cred);
      } catch (e) {
        erros.push(e instanceof Error ? e.message : String(e));
        continue;
      }
      if (/<Lote>\s*<[^/]/.test(xml) || /<NumeroLote>[^<]+<\/NumeroLote>/.test(xml)) break;
    }
    if (!xml) throw new Error(erros.join(" | ") || "O WK não respondeu.");
    xml = `${erros.length ? `<!-- tentativas com erro: ${erros.join(" | ").replace(/--/g, "-")} -->` : ""}${xml}`;
    return { xml: xml.slice(0, 400_000) };
  });
