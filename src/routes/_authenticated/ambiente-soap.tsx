import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AdminOnly } from "@/components/page-guard";
import { PageHeader, Painel } from "@/components/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { lerPedidoSoapWk, gravarPedidoSoapWk, lotesDisponiveisSoapWk } from "@/lib/wk.functions";
import { listarHistoricoWk } from "@/lib/wk-historico.functions";
import { ehGordura, numeroWk } from "@/lib/soap-regras";
import { listarPedidosWk } from "@/lib/pedidos.functions";

export const Route = createFileRoute("/_authenticated/ambiente-soap")({
  component: () => (
    <AdminOnly>
      <AmbienteSoap />
    </AdminOnly>
  ),
  head: () => ({ meta: [{ title: "Ambiente PROD — Portal Comercial WK" }] }),
  errorComponent: ({ error }) => (
    <div className="p-4 text-sm text-[#B3261E]">
      Erro na tela Ambiente PROD: {error instanceof Error ? error.message : String(error)}
    </div>
  ),
});

/** próxima leitura da lista de pedidos ignora o cache do servidor */
let forcarLista = false;

/** Login da sessão: fica só na memória do navegador (módulo), sobrevive à troca de página, some ao recarregar. */
let loginSessao: Login | null = null;

const BASE_PADRAO = "VILA_NOVA_AGROINDUST";

const erroMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Login do funcionário no WK: fica só na memória desta página (nunca em disco, cookie ou banco). */
interface Login {
  usuario: string;
  senha: string;
  base: string;
  guid: string;
}

type Acao = import("@/lib/wk-escrita.server").AcaoPedido;
interface Pendente {
  titulo: string;
  acao: Acao;
  /** pedido alvo (padrão: o aberto) */
  codigo?: string;
  /** desfazer: não pede para digitar o pedido */
  desfazer?: boolean;
}

/** O que o botão Desfazer faz com a última gravação. */
interface Desfazer {
  titulo: string;
  /** pedido onde o desfazer atua */
  codigo: string;
  acao: Acao;
  /** pedido que estava aberto quando gravou (o botão só aparece nele) */
  origem: string;
}

type No = string | No[] | { [k: string]: No };

/** XML (já sem namespaces) → objeto; filhos repetidos viram lista. */
function xmlParaObj(el: Element): No {
  const filhos = [...el.children];
  if (!filhos.length) return (el.textContent ?? "").trim();
  const o: Record<string, No> = {};
  for (const f of filhos) {
    const v = xmlParaObj(f);
    const atual = o[f.tagName];
    if (atual === undefined) o[f.tagName] = v;
    else if (Array.isArray(atual)) atual.push(v);
    else o[f.tagName] = [atual, v];
  }
  return o;
}

const lista = (v: No | undefined): No[] =>
  v === undefined || v === "" ? [] : Array.isArray(v) ? v : [v];
const obj = (v: No | undefined): Record<string, No> =>
  v && typeof v === "object" && !Array.isArray(v) ? v : {};
const txt = (v: No | undefined): string => (typeof v === "string" ? v : "");

/** Os itens vêm como ItensPedido > ItemPedido (um ou vários). */
function itensDe(p: Record<string, No>): Record<string, No>[] {
  return lista(obj(p["ItensPedido"])["ItemPedido"]).map(obj);
}

function AmbienteSoap() {
  const [login, setLoginEstado] = useState<Login | null>(loginSessao);
  const setLogin = (l: Login | null) => {
    loginSessao = l;
    setLoginEstado(l);
  };
  return (
    <div className="space-y-3">
      <PageHeader
        title="Ambiente PROD"
        right={
          login ? (
            <div className="flex items-center gap-2 text-sm">
              <Badge variant="outline">Conectado como {login.usuario}</Badge>
              <Button variant="outline" onClick={() => setLogin(null)}>
                Sair
              </Button>
            </div>
          ) : null
        }
      />
      {login ? <Consulta login={login} /> : <Entrar onEntrar={setLogin} />}
    </div>
  );
}

function Entrar({ onEntrar }: { onEntrar: (l: Login) => void }) {
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [base, setBase] = useState(BASE_PADRAO);
  const [guid, setGuid] = useState("");
  const [avancado, setAvancado] = useState(false);
  return (
    <Painel
      title="Entrar no WK"
      subtitle="Use o seu usuário e a sua senha do WK. A senha fica só na memória desta página: não é salva, nem registrada, e some ao sair ou recarregar."
    >
      <form
        className="grid max-w-md gap-2"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          if (usuario.trim() && senha) onEntrar({ usuario: usuario.trim(), senha, base, guid });
        }}
      >
        <label className="text-xs text-muted-foreground">
          Usuário do WK
          <Input value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="off" />
        </label>
        <label className="text-xs text-muted-foreground">
          Senha do WK
          <Input
            type="password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            autoComplete="new-password"
          />
        </label>
        <button
          type="button"
          className="w-fit text-xs text-muted-foreground underline"
          onClick={() => setAvancado((a) => !a)}
        >
          {avancado ? "Ocultar opções avançadas" : "Opções avançadas (base e GUID)"}
        </button>
        {avancado ? (
          <>
            <label className="text-xs text-muted-foreground">
              Base (empresa)
              <Input value={base} onChange={(e) => setBase(e.target.value)} autoComplete="off" />
            </label>
            <label className="text-xs text-muted-foreground">
              GUID (vazio = o do servidor)
              <Input value={guid} onChange={(e) => setGuid(e.target.value)} autoComplete="off" />
            </label>
          </>
        ) : null}
        <div>
          <Button type="submit" disabled={!usuario.trim() || !senha}>
            Entrar
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          O login só é conferido pelo WK na primeira consulta. Se a senha estiver errada, o WK
          responde com erro e você volta a esta tela.
        </p>
      </form>
    </Painel>
  );
}

function Consulta({ login }: { login: Login }) {
  const [codigo, setCodigo] = useState("");
  const m = useMutation({
    mutationFn: (c: string) => lerPedidoSoapWk({ data: { ...login, codigo: c } }),
  });

  let pedidos: Record<string, No>[] = [];
  let erroXml = "";
  if (m.data) {
    try {
      const doc = new DOMParser().parseFromString(m.data.xml, "text/xml");
      if (doc.querySelector("parsererror")) erroXml = "Resposta do WK não é um XML válido.";
      else pedidos = [...doc.getElementsByTagName("Pedido")].map((e) => obj(xmlParaObj(e)));
    } catch (e) {
      erroXml = erroMsg(e);
    }
  }

  const consultar = (c: string) => {
    setCodigo(c);
    m.mutate(c);
  };
  const qc = useQueryClient();
  const atualizarTudo = () => {
    forcarLista = true;
    void qc.invalidateQueries({ queryKey: ["ambiente-soap-pedidos"] });
    void qc.invalidateQueries({ queryKey: ["soap-lotes"] });
    if (codigo.trim()) m.mutate(codigo.trim());
  };
  const [pend, setPend] = useState<Pendente | null>(null);
  const [feito, setFeito] = useState<string[] | null>(null);
  const [confirma, setConfirma] = useState("");
  const codigoAtual = pedidos[0] ? txt(pedidos[0]["Codigo"]) : "";
  const [ultimo, setUltimo] = useState<Desfazer | null>(null);
  const gr = useMutation({
    onSettled: (_r, _e, v) => {
      if (!v.simular) void qc.invalidateQueries({ queryKey: ["wk-historico"] });
    },
    mutationFn: (v: { simular: boolean; acao: Acao; codigo: string }) =>
      gravarPedidoSoapWk({
        data: { ...login, codigo: v.codigo, simular: v.simular, acao: v.acao },
      }),
    onSuccess: (r, v) => {
      if (v.simular) return;
      setFeito(r.resumo);
      const titulo = pend?.titulo ?? "última gravação";
      setPend(null);
      setConfirma("");
      const t = v.acao.tipo;
      if ((t === "quantidade" || t === "adicionar") && r.anterior) {
        setUltimo({
          titulo,
          codigo: v.codigo,
          origem: v.codigo,
          acao: { tipo: "desfazer", anterior: r.anterior.corpo, attrs: r.anterior.attrs },
        });
      } else if (t === "duplicar" && r.codigoNovo) {
        setUltimo({
          titulo: `duplicar pedido (novo ${r.codigoNovo})`,
          codigo: r.codigoNovo,
          origem: v.codigo,
          acao: { tipo: "cancelar" },
        });
      } else setUltimo(null);
      if (t !== "duplicar" && t !== "cancelar" && v.codigo === codigoAtual) m.mutate(codigoAtual);
    },
  });
  const pedir = (titulo: string, acao: Acao, extra?: { codigo?: string; desfazer?: boolean }) => {
    setFeito(null);
    setConfirma("");
    const alvo = extra?.codigo ?? codigoAtual;
    setPend({ titulo, acao, codigo: alvo, ...(extra?.desfazer ? { desfazer: true } : {}) });
    gr.mutate({ simular: true, acao, codigo: alvo });
  };
  const desfazerUltimo = () => {
    if (ultimo)
      pedir(`desfazer: ${ultimo.titulo}`, ultimo.acao, { codigo: ultimo.codigo, desfazer: true });
  };
  return (
    <>
      <ListaPedidos onEscolher={consultar} />
      <Painel title="Pedido">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (codigo.trim()) m.mutate(codigo.trim());
          }}
        >
          <Input
            className="w-52"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            placeholder="0000-000000"
          />
          <Button type="submit" disabled={m.isPending || !codigo.trim()}>
            {m.isPending ? "Consultando…" : "Consultar"}
          </Button>
          <Button type="button" variant="outline" onClick={atualizarTudo} disabled={m.isPending}>
            Atualizar dados
          </Button>
          {m.data ? (
            <span className="text-xs text-muted-foreground">
              {m.data.ms} ms · {m.data.tamanho.toLocaleString("pt-BR")} caracteres
            </span>
          ) : null}
        </form>
        {m.error ? <p className="mt-2 text-sm text-[#B3261E]">{erroMsg(m.error)}</p> : null}
        {erroXml ? <p className="mt-2 text-sm text-[#B3261E]">{erroXml}</p> : null}
        {m.data && !pedidos.length && !erroXml ? (
          <p className="mt-2 text-sm text-muted-foreground">Nenhum pedido encontrado.</p>
        ) : null}
      </Painel>

      {feito ? (
        <Janela>
          <Painel
            title="Gravado no WK"
            subtitle="Resultado da última gravação"
            right={
              <>
                {ultimo ? (
                  <Button variant="outline" onClick={desfazerUltimo}>
                    Desfazer
                  </Button>
                ) : null}
                <Button variant="outline" onClick={() => setFeito(null)}>
                  Fechar
                </Button>
              </>
            }
          >
            <ul className="list-disc pl-5 text-sm">
              {feito.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </Painel>
        </Janela>
      ) : null}

      {pend ? (
        <Janela>
          <Painel
            title={`Confirmar: ${pend.titulo}`}
            subtitle={`Pedido ${codigoAtual} — nada foi enviado ainda`}
          >
            {gr.isPending && gr.variables?.simular ? <p className="text-sm">Preparando…</p> : null}
            {gr.error ? <p className="text-sm text-[#B3261E]">{erroMsg(gr.error)}</p> : null}
            {gr.data?.simulado ? (
              <ul className="list-disc pl-5 text-sm">
                {gr.data.resumo.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              {pend.acao.tipo === "cancelar" && !pend.desfazer ? (
                <>
                  <span>Cancelar não tem volta. Digite o número do pedido:</span>
                  <Input
                    className="w-44"
                    value={confirma}
                    onChange={(e) => setConfirma(e.target.value)}
                    placeholder={pend.codigo ?? codigoAtual}
                  />
                </>
              ) : null}
              <Button
                variant={pend.acao.tipo === "cancelar" ? "destructive" : "default"}
                disabled={
                  gr.isPending ||
                  !gr.data?.simulado ||
                  (pend.acao.tipo === "cancelar" &&
                    !pend.desfazer &&
                    confirma.trim() !== (pend.codigo ?? codigoAtual))
                }
                onClick={() =>
                  gr.mutate({ simular: false, acao: pend.acao, codigo: pend.codigo ?? codigoAtual })
                }
              >
                {gr.isPending && gr.variables?.simular === false
                  ? "Gravando…"
                  : pend.desfazer
                    ? "Confirmar desfazer"
                    : pend.acao.tipo === "adicionar"
                      ? "Confirmar liberação"
                      : pend.acao.tipo === "quantidade"
                        ? "Confirmar alteração"
                        : pend.acao.tipo === "duplicar"
                          ? "Confirmar duplicação"
                          : "Confirmar cancelamento"}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setPend(null);
                  gr.reset();
                }}
              >
                Cancelar
              </Button>
            </div>
          </Painel>
        </Janela>
      ) : null}

      {pedidos.map((p, i) => (
        <PedidoCompleto
          key={i}
          p={p}
          pedir={pedir}
          login={login}
          ultimo={ultimo && ultimo.origem === codigoAtual ? ultimo : null}
          desfazerUltimo={desfazerUltimo}
        />
      ))}
    </>
  );
}

const CAMPOS_CAB = [
  "Codigo",
  "CodigoProprio",
  "SituacaoPedido",
  "DataPedido",
  "DataEntrega",
  "CodigoFilial",
  "CodigoCliente",
  "NomeCliente",
  "CPF_CNPJ_Cliente",
  "CodigoTransportadora",
  "FretePorConta",
  "NumeroOrdemCompra",
  "CodigoOperacaoComercial",
  "CodigoFluxo",
  "Observacoes",
];

function PedidoCompleto({
  p,
  pedir,
  login,
  ultimo,
  desfazerUltimo,
}: {
  login: Login;
  p: Record<string, No>;
  pedir: (titulo: string, acao: Acao) => void;
  ultimo: Desfazer | null;
  desfazerUltimo: () => void;
}) {
  const itens = itensDe(p);
  const cond = obj(p["CondicaoPagamento"]);
  const [manter, setManter] = useState(false);
  return (
    <>
      <Painel title={`Pedido ${txt(p["Codigo"])}`} subtitle="Cabeçalho">
        <div className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {CAMPOS_CAB.map((k) => (
            <div key={k}>
              <span className="text-xs text-muted-foreground">{k}: </span>
              {txt(p[k]) || "—"}
            </div>
          ))}
          <div>
            <span className="text-xs text-muted-foreground">CondicaoPagamento: </span>
            {txt(cond["Nome"]) || "—"}
          </div>
        </div>
      </Painel>

      <Painel title={`Itens e lotes liberados (${itens.length})`}>
        <div className="space-y-3">
          {itens.map((it, n) => (
            <ItemEditor
              key={`${txt(p["Codigo"])}-${n}`}
              it={it}
              n={n}
              pedir={pedir}
              login={login}
            />
          ))}
        </div>
      </Painel>

      <Historico pedido={txt(p["Codigo"])} />

      <Painel title="Apontamentos do fluxo" subtitle="Etapas do pedido já apontadas no WK">
        <Apontamentos p={p} />
      </Painel>

      <Painel
        title="Ações no pedido"
        subtitle="Cada ação mostra o que será feito e só grava depois da sua confirmação"
      >
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={manter} onChange={(e) => setManter(e.target.checked)} />
            Copiar também as liberações
          </label>
          <Button
            variant="outline"
            onClick={() => pedir("duplicar pedido", { tipo: "duplicar", manterLiberacoes: manter })}
          >
            Duplicar pedido
          </Button>
          {ultimo ? (
            <Button variant="outline" onClick={desfazerUltimo}>
              Desfazer: {ultimo.titulo}
            </Button>
          ) : null}
          <Button
            variant="destructive"
            onClick={() => pedir("cancelar pedido", { tipo: "cancelar" })}
          >
            Cancelar pedido
          </Button>
        </div>
      </Painel>
    </>
  );
}

/** Quem liberou, desfez ou alterou o pedido pela aplicação. */
function Historico({ pedido }: { pedido: string }) {
  const q = useQuery({
    queryKey: ["wk-historico", pedido],
    enabled: !!pedido,
    retry: false,
    queryFn: () => listarHistoricoWk({ data: { pedido } }),
  });
  return (
    <Painel title="Histórico pela aplicação" subtitle="Quem gravou no WK por aqui, e quando">
      {q.error ? <p className="text-xs text-[#B3261E]">{erroMsg(q.error)}</p> : null}
      {q.data && !q.data.length ? (
        <p className="text-xs text-muted-foreground">Nada registrado para este pedido.</p>
      ) : null}
      {q.data?.length ? (
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-1">Data e hora</th>
              <th>Usuário WK</th>
              <th>Ação</th>
              <th>Detalhe</th>
            </tr>
          </thead>
          <tbody>
            {q.data.map((r) => (
              <tr key={r.id} className="border-b align-top">
                <td className="whitespace-nowrap py-1 pr-3">
                  {new Date(r.criadoEm).toLocaleString("pt-BR")}
                </td>
                <td className="pr-3" title={r.usuarioEmail}>
                  {r.usuarioWk}
                </td>
                <td className="pr-3">{r.acao}</td>
                <td>{r.detalhe}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </Painel>
  );
}

interface LoteDisp {
  lote: string;
  local: string;
  saldo: number;
  reservado: number;
  disponivel: number;
  validade: string;
}

/** Lotes com saldo do produto (Estoque.BuscarSaldos), só quando o item é gordura. */
function useLotes(login: Login, codigoItem: string, ativo: boolean) {
  return useQuery({
    queryKey: ["soap-lotes", codigoItem],
    enabled: ativo && !!codigoItem,
    retry: false,
    staleTime: 60_000,
    queryFn: async (): Promise<{ lotes: LoteDisp[]; resposta: string }> => {
      const r = await lotesDisponiveisSoapWk({ data: { ...login, codigoItem } });
      const doc = new DOMParser().parseFromString(r.xml, "text/xml");
      const saida: LoteDisp[] = [];
      for (const e of [...doc.getElementsByTagName("SaldoProduto")]) {
        const o = obj(xmlParaObj(e));
        const lote = txt(obj(o["Lote"])["NumeroLote"]);
        if (!lote || txt(o["LocalIndisponivel"]) === "true") continue;
        const saldo = numeroWk(txt(o["Quantidade"])) || 0;
        const reservado = numeroWk(txt(o["QuantidadeReserva"])) || 0;
        saida.push({
          lote,
          local: txt(o["Local"]),
          saldo,
          reservado,
          disponivel: saldo - reservado,
          validade: txt(obj(o["Lote"])["DataValidade"]).slice(0, 10),
        });
      }
      return {
        lotes: saida
          .filter((l) => l.saldo > 0)
          .sort((a, b) => a.validade.localeCompare(b.validade)),
        resposta: r.xml.slice(0, 1500),
      };
    },
  });
}

/**
 * Local (tanque) que o WK usa nas liberações de cada óleo (visto nos pedidos já liberados).
 * É preenchido sozinho: o usuário informa só a quantidade.
 */
const LOCAL_GRANEL: Record<string, string> = {
  "01020117": "31",
  "01020118": "32",
  "01021334": "33",
  "01022217": "35",
  "01030023": "33",
  "01040120": "37",
};

/** Granel não tem lote: o usuário informa só a quantidade a liberar. */
function LiberarGranel({
  codigoItem,
  libs,
  falta,
  aberto,
  alternar,
  liberar,
}: {
  codigoItem: string;
  libs: Record<string, No>[];
  falta: number;
  aberto: boolean;
  alternar: () => void;
  liberar: (local: string, quantidade: string) => void;
}) {
  const [qtd, setQtd] = useState("");
  const fmtQ = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
  const local =
    libs.map((l) => txt(l["LocalEstocagem"])).find(Boolean) ?? LOCAL_GRANEL[codigoItem] ?? "";
  const num = numeroWk(qtd);
  const invalida = !Number.isFinite(num) || num <= 0 || num > falta + 1e-9;
  const liberado = libs.reduce((t, l) => t + (numeroWk(txt(l["Quantidade"])) || 0), 0);
  if (falta <= 0)
    return <p className="mt-3 text-xs text-muted-foreground">Quantidade toda liberada.</p>;
  if (!local)
    return (
      <p className="mt-3 text-xs text-muted-foreground">
        Produto {codigoItem} ainda sem tanque cadastrado na aplicação: libere direto no WK.
      </p>
    );
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
      <Button variant={aberto ? "outline" : "default"} onClick={alternar}>
        {aberto ? "Fechar" : "Liberar granel"}
      </Button>
      {aberto ? (
        <>
          <span>
            Disponível: <strong>{fmtQ(falta)}</strong>
            {liberado > 0 ? ` (já liberado: ${fmtQ(liberado)})` : ""}
          </span>
          <span className="text-muted-foreground">Quantidade a liberar:</span>
          <Input
            className={`h-8 w-32 ${num > falta + 1e-9 ? "border-[#B3261E]" : ""}`}
            placeholder={`máx. ${fmtQ(falta)}`}
            value={qtd}
            onChange={(e) => setQtd(e.target.value)}
          />
          <Button disabled={invalida} onClick={() => liberar(local, qtd.trim())}>
            Liberar
          </Button>
        </>
      ) : null}
    </div>
  );
}

function ItemEditor({
  it,
  n,
  pedir,
  login,
}: {
  login: Login;
  it: Record<string, No>;
  n: number;
  pedir: (titulo: string, acao: Acao) => void;
}) {
  const libs = lista(obj(it["Liberacoes"])["LiberacaoItemPedido"]).map(obj);
  const loteDe = (l: Record<string, No>) => txt(obj(l["Lote"])["NumeroLote"]);
  const [qtd, setQtd] = useState(txt(it["Quantidade"]));
  const [qtds, setQtds] = useState<Record<string, string>>({});
  const nome = `item ${n + 1}`;
  const quantidade = numeroWk(txt(it["Quantidade"])) || 0;
  const faturada = numeroWk(txt(it["QuantidadeFaturada"])) || 0;
  const gordura = ehGordura(
    txt(it["CodigoItem"]),
    Object.values(obj(it["UnidadeMedida"]))
      .map((v) => (typeof v === "string" ? v : ""))
      .join(" "),
  );
  const [aberto, setAberto] = useState(false);
  const lotes = useLotes(login, txt(it["CodigoItem"]), gordura && aberto);
  const fmtQ = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
  const liberado = libs.reduce((t, l) => t + (numeroWk(txt(l["Quantidade"])) || 0), 0);
  // o liberado do WK já inclui o que foi faturado
  const falta = Math.max(0, Math.round((quantidade - Math.max(liberado, faturada)) * 1e4) / 1e4);
  const qtdAbaixo = faturada > 0 && (numeroWk(qtd) || 0) < faturada;
  const chave = (l: string, loc: string) => `${l}|${loc}`;
  const jaLiberado = (lote: string, local: string) =>
    libs
      .filter((l) => loteDe(l) === lote && (!local || txt(l["LocalEstocagem"]) === local))
      .reduce((t, l) => t + (numeroWk(txt(l["Quantidade"])) || 0), 0);
  return (
    <div className="rounded border p-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-semibold">
          {txt(it["NumeroItemPedido"])} · {txt(it["NomeProdutoServico"])}
        </span>
        <span>Código: {txt(it["CodigoItem"])}</span>
        <span>Pedido: {fmtQ(quantidade)}</span>
        <span>Faturado: {fmtQ(faturada)}</span>
        <span>Liberado: {fmtQ(liberado)}</span>
        <span>Preço: {txt(it["Preco"])}</span>
        {txt(it["ItemCancelado"]) === "true" ? <Badge variant="outline">Cancelado</Badge> : null}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Quantidade do item:</span>
        <Input className="w-32" value={qtd} onChange={(e) => setQtd(e.target.value)} />
        <Button
          variant="outline"
          disabled={!qtd.trim() || qtd.trim() === txt(it["Quantidade"]) || qtdAbaixo}
          onClick={() =>
            pedir(`alterar quantidade (${nome})`, { tipo: "quantidade", item: n, quantidade: qtd })
          }
        >
          Alterar quantidade
        </Button>
        {qtdAbaixo ? (
          <span className="text-xs text-[#B3261E]">
            Não pode ficar abaixo do faturado ({fmtQ(faturada)}).
          </span>
        ) : null}
      </div>

      {gordura ? (
        <>
          {liberado > faturada ? (
            <>
              <div className="mt-3 text-xs font-semibold">
                Liberado e ainda não faturado ({fmtQ(liberado - faturada)})
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-1">Lote</th>
                    <th>Quantidade liberada</th>
                  </tr>
                </thead>
                <tbody>
                  {libs.map((l, j) => (
                    <tr key={j} className="border-b">
                      <td className="py-1 font-mono">{loteDe(l) || "—"}</td>
                      <td>{txt(l["Quantidade"])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {faturada > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Já faturado: {fmtQ(faturada)} (as linhas acima somam o liberado total; o WK não
                  informa quanto de cada lote saiu em nota).
                </p>
              ) : null}
            </>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <Button variant={aberto ? "outline" : "default"} onClick={() => setAberto((v) => !v)}>
              {aberto ? "Fechar lotes" : "Liberar lote"}
            </Button>
            {aberto ? (
              <>
                <Button
                  variant="ghost"
                  onClick={() => void lotes.refetch()}
                  disabled={lotes.isFetching}
                >
                  {lotes.isFetching ? "Carregando…" : "Atualizar"}
                </Button>
                <span className="text-muted-foreground">
                  Falta liberar (estimado): {fmtQ(falta)}
                </span>
              </>
            ) : null}
          </div>
          {aberto && lotes.error ? (
            <p className="text-xs text-[#B3261E]">{erroMsg(lotes.error)}</p>
          ) : null}
          {aberto && lotes.data && !lotes.data.lotes.length ? (
            <div className="text-xs text-muted-foreground">
              Nenhum lote com saldo encontrado para o produto {txt(it["CodigoItem"])}.
              <details>
                <summary className="cursor-pointer">Ver resposta do WK</summary>
                <pre className="max-h-40 overflow-auto rounded bg-muted p-1">
                  {lotes.data.resposta}
                </pre>
              </details>
            </div>
          ) : null}
          {aberto && lotes.data?.lotes.length ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-1">Lote</th>
                  <th>Validade</th>
                  <th>Disponível</th>
                  <th>Já neste pedido</th>
                  <th>Quantidade a liberar</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lotes.data.lotes.map((d) => {
                  const k = chave(d.lote, d.local);
                  const ja = jaLiberado(d.lote, d.local);
                  const valor = qtds[k] ?? "";
                  const num = numeroWk(valor);
                  const invalida = !Number.isFinite(num) || num <= 0 || num > d.disponivel + 1e-9;
                  return (
                    <tr key={k} className="border-b">
                      <td className="py-1 font-mono">{d.lote}</td>
                      <td>{d.validade}</td>
                      <td className="font-semibold">{fmtQ(d.disponivel)}</td>
                      <td>{ja > 0 ? fmtQ(ja) : "—"}</td>
                      <td>
                        <Input
                          className={`h-8 w-28 ${num > d.disponivel + 1e-9 ? "border-[#B3261E]" : ""}`}
                          placeholder={`máx. ${fmtQ(d.disponivel)}`}
                          value={valor}
                          onChange={(e) => setQtds((a) => ({ ...a, [k]: e.target.value }))}
                        />
                      </td>
                      <td>
                        <Button
                          disabled={invalida}
                          onClick={() =>
                            pedir(`liberar ${valor} do lote ${d.lote} (${nome})`, {
                              tipo: "adicionar",
                              item: n,
                              lote: d.lote,
                              local: d.local,
                              quantidade: valor,
                            })
                          }
                        >
                          {ja > 0 ? "Liberar mais" : "Liberar"}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : null}
          {lotes.isLoading ? (
            <p className="text-xs text-muted-foreground">Carregando lotes…</p>
          ) : null}
        </>
      ) : (
        <LiberarGranel
          codigoItem={txt(it["CodigoItem"])}
          libs={libs}
          falta={falta}
          aberto={aberto}
          alternar={() => setAberto((v) => !v)}
          liberar={(local, valor) =>
            pedir(`liberar ${valor} de granel (${nome})`, {
              tipo: "adicionar",
              item: n,
              lote: "",
              local,
              quantidade: valor,
            })
          }
        />
      )}
    </div>
  );
}

function Apontamentos({ p }: { p: Record<string, No> }) {
  const ap = obj(p["Apontamento"]);
  const processos = lista(obj(ap["Processos"])["ApontamentoProcessoPedido"]).map(obj);
  if (!processos.length) return <p className="text-xs text-muted-foreground">Sem apontamentos.</p>;
  return (
    <div className="space-y-2 text-xs">
      {processos.map((pr, i) => (
        <div key={i} className="rounded border p-2">
          <div className="font-semibold">
            Processo {txt(pr["CodigoAcompanhamentoProcesso"])} · última situação:{" "}
            {txt(pr["CodigoUltimaSituacaoApontada"]) || "—"}
          </div>
          {lista(obj(pr["Situacoes"])["ApontamentoSituacaoPedido"])
            .map(obj)
            .map((s, j) => (
              <div key={j} className="flex flex-wrap gap-x-3 border-t py-0.5">
                <span>{txt(s["CodigoAcompanhamentoSituacao"])}</span>
                <span>{txt(s["Apontado"]) === "true" ? "apontada" : "pendente"}</span>
                {txt(s["ApontarFaturamento"]) === "true" ? (
                  <Badge variant="outline">libera faturamento</Badge>
                ) : null}
                <span>{txt(s["DataHoraApontamento"])}</span>
                <span>{txt(s["CodigoUsuarioApontamento"])}</span>
              </div>
            ))}
        </div>
      ))}
    </div>
  );
}

/** Janela sobre a tela: o aviso de confirmação/resultado nunca fica escondido fora da vista. */
function Janela({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-lg bg-background shadow-xl">
        {children}
      </div>
    </div>
  );
}

const hoje = () => new Date().toISOString().slice(0, 10);
const diasAtras = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

/** Lista de pedidos (leitura pela API do portal); clicar em um abre a consulta SOAP dele. */
function ListaPedidos({ onEscolher }: { onEscolher: (codigo: string) => void }) {
  const [inicio, setInicio] = useState(diasAtras(30));
  const [fim, setFim] = useState(hoje());
  const [busca, setBusca] = useState("");
  const [soAbertos, setSoAbertos] = useState(false);
  const q = useQuery({
    queryKey: ["ambiente-soap-pedidos", inicio, fim],
    queryFn: () => {
      const atualizar = forcarLista;
      forcarLista = false;
      return listarPedidosWk({ data: { inicio, fim, atualizar } });
    },
    retry: false,
  });
  const termo = busca.trim().toLowerCase();
  const linhas = (q.data?.pedidos ?? [])
    .filter((p) => !soAbertos || p.aberto)
    .filter((p) =>
      !termo ? true : `${p.numero} ${p.cliente} ${p.produtos}`.toLowerCase().includes(termo),
    )
    .slice(0, 300);
  return (
    <Painel title="Pedidos" subtitle="Clique em um pedido para consultar no WK pelo seu login">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <Input
          type="date"
          className="w-40"
          value={inicio}
          onChange={(e) => setInicio(e.target.value)}
        />
        <Input type="date" className="w-40" value={fim} onChange={(e) => setFim(e.target.value)} />
        <Input
          className="w-56"
          placeholder="Buscar pedido, cliente ou produto"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <label className="flex items-center gap-1 text-xs">
          <input
            type="checkbox"
            checked={soAbertos}
            onChange={(e) => setSoAbertos(e.target.checked)}
          />
          Só em aberto
        </label>
        {q.isFetching ? <span className="text-xs text-muted-foreground">Carregando…</span> : null}
      </div>
      {q.error ? <p className="text-sm text-[#B3261E]">{erroMsg(q.error)}</p> : null}
      <div className="max-h-[360px] overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-background">
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-1">Pedido</th>
              <th>Emissão</th>
              <th>Situação</th>
              <th>Cliente</th>
              <th>Produtos</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((p) => (
              <tr
                key={p.id}
                className="cursor-pointer border-b hover:bg-muted"
                onClick={() => onEscolher(p.numero)}
              >
                <td className="py-1 font-mono">{p.numero}</td>
                <td>{p.emissao ?? ""}</td>
                <td>{p.situacao}</td>
                <td>{p.cliente}</td>
                <td className="max-w-[320px] truncate">{p.produtos}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!q.isLoading && !linhas.length && !q.error ? (
          <p className="py-2 text-xs text-muted-foreground">Nenhum pedido no período.</p>
        ) : null}
      </div>
    </Painel>
  );
}
