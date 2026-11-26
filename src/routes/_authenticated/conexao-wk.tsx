import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AdminOnly } from "@/components/page-guard";
import { Kpi, KpiGrid, PageHeader, Painel } from "@/components/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  consultaRestWk,
  consultaSoapWk,
  descobrirBaseWk,
  operacoesSoapWk,
  rotasWk,
  statusWk,
} from "@/lib/wk.functions";
import { statusSupabase } from "@/lib/supabase-teste.functions";
import { gerarMapaProdutos } from "@/lib/mapa-produtos.functions";

export const Route = createFileRoute("/_authenticated/conexao-wk")({
  component: () => (
    <AdminOnly>
      <ConexaoWk />
    </AdminOnly>
  ),
  head: () => ({ meta: [{ title: "Conexão WK — Portal Comercial WK" }] }),
});

const erroMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function ConexaoWk() {
  const [caminho, setCaminho] = useState(
    "/api/comercial/v1/nota-fiscal?NumeroInicial=1&NumeroFinal=1",
  );
  const status = useQuery({ queryKey: ["status-wk"], queryFn: () => statusWk(), retry: false });
  const v = status.data?.variaveis;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Conexão WK"
        subtitle="Teste da leitura direta da API do WK (somente consulta; nada é gravado no ERP)"
        right={
          <Button
            variant="outline"
            onClick={() => void status.refetch()}
            disabled={status.isFetching}
          >
            {status.isFetching ? "Testando…" : "Testar de novo"}
          </Button>
        }
      />

      <KpiGrid>
        <Kpi
          label="Login Radar.API"
          value={status.isLoading ? "…" : status.data?.rest.ok ? "OK" : "Falhou"}
          tone={status.data?.rest.ok ? "bom" : status.data ? "alerta" : "default"}
          hint={
            status.data?.rest.ok
              ? `${status.data.rest.ms} ms`
              : (status.data?.rest.erro ?? erroMsg(status.error ?? ""))
          }
        />
        <Kpi label="Servidor WK" value={status.data?.host ?? "—"} hint="domínio configurado" />
      </KpiGrid>

      {status.data ? (
        <Painel
          title="Radar.API usada pelo portal"
          subtitle="Valor de WK_API_URL lido agora do .env"
        >
          <div className="space-y-1 text-sm">
            <div>
              Endereço: <span className="font-mono">{status.data.apiUrl || "—"}</span>
            </div>
            <div className="text-xs text-muted-foreground">
              Arquivo: <span className="font-mono">{status.data.envDiag.arquivo}</span>
              {status.data.envDiag.existe ? "" : " (não encontrado)"}
            </div>
            {status.data.envDiag.repetidas.length ? (
              <div className="text-xs text-[#B3261E]">
                Chaves repetidas no .env (vale a última): {status.data.envDiag.repetidas.join(", ")}
              </div>
            ) : null}
            {status.data.envDiag.linhasInvalidas.length ? (
              <div className="text-xs text-[#B3261E]">
                Linhas fora do formato CHAVE=valor: {status.data.envDiag.linhasInvalidas.join(", ")}
              </div>
            ) : null}
          </div>
        </Painel>
      ) : null}

      <Painel
        title="Login enviado ao SOAP do WK"
        subtitle="Exatamente o que o portal manda no login (a senha nunca é mostrada)"
      >
        {status.data ? (
          <div className="grid gap-1 text-sm sm:grid-cols-2">
            <div>
              Endereço: <span className="font-mono">{status.data.soap.endereco || "—"}</span>
            </div>
            <div>
              Base: <span className="font-mono">{status.data.soap.base || "—"}</span>{" "}
              <span className="text-xs text-muted-foreground">
                (vem do {status.data.soap.baseVemDe})
              </span>
            </div>
            <div>
              Usuário: <span className="font-mono">{status.data.soap.usuario || "—"}</span>
            </div>
            <div>
              Senha:{" "}
              {status.data.soap.senhaCaracteres
                ? `preenchida (${status.data.soap.senhaCaracteres} caracteres)`
                : "vazia"}
            </div>
          </div>
        ) : null}
      </Painel>

      <Painel
        title="Variáveis do .env"
        subtitle="Mostra só se cada uma está preenchida, nunca o valor"
      >
        <div className="flex flex-wrap gap-2">
          {v
            ? Object.entries(v).map(([k, ok]) => (
                <Badge key={k} variant={ok ? "default" : "outline"}>
                  {k}: {ok ? "definida" : "vazia"}
                </Badge>
              ))
            : null}
        </div>
      </Painel>

      <MapaProdutos />
      <TesteSupabase />
      <DescobrirBase />
      <Rotas onEscolher={setCaminho} />
      <ConsultaRest caminho={caminho} setCaminho={setCaminho} />
      <ConsultaSoap />
    </div>
  );
}

function DescobrirBase() {
  const m = useMutation({ mutationFn: () => descobrirBaseWk() });
  return (
    <Painel
      title="Endereço da Radar.API"
      subtitle="Testa em quais caminhos do servidor a rota de login existe — não envia usuário nem senha"
      right={
        <Button variant="outline" onClick={() => m.mutate()} disabled={m.isPending}>
          {m.isPending ? "Testando…" : "Descobrir endereço"}
        </Button>
      }
    >
      {m.error ? <p className="text-sm text-[#B3261E]">{erroMsg(m.error)}</p> : null}
      {m.data ? (
        <div className="space-y-1 text-xs">
          {m.data.map((t) => {
            const existe = t.status === 400 || t.status === 415 || t.status === 401;
            return (
              <div key={t.base} className="flex justify-between gap-3 border-b py-1">
                <span className="font-mono">{t.base}</span>
                <span className={existe ? "font-semibold text-[#1F6B35]" : "text-muted-foreground"}>
                  {String(t.status)}
                  {existe ? " — a API está aqui" : ""}
                </span>
              </div>
            );
          })}
          <p className="pt-1 text-muted-foreground">
            Use no WK_API_URL o endereço marcado em verde (sem /api no final).
          </p>
        </div>
      ) : null}
    </Painel>
  );
}

function Rotas({ onEscolher }: { onEscolher: (c: string) => void }) {
  const m = useMutation({ mutationFn: () => rotasWk() });
  const [busca, setBusca] = useState("");
  const lista = (m.data?.rotas ?? []).filter((r) =>
    `${r.caminho} ${r.resumo}`.toLowerCase().includes(busca.toLowerCase()),
  );
  return (
    <Painel
      title="Rotas disponíveis no WK"
      subtitle="Lidas da documentação (Swagger) da Radar.API, quando o WK publica — só consultas (GET)"
      right={
        <Button variant="outline" onClick={() => m.mutate()} disabled={m.isPending}>
          {m.isPending ? "Lendo…" : "Listar rotas"}
        </Button>
      }
    >
      {m.error ? <p className="text-sm text-[#B3261E]">{erroMsg(m.error)}</p> : null}
      {m.data && !m.data.origem ? (
        <p className="text-sm text-muted-foreground">
          O WK não publica a documentação Swagger neste endereço. Use a consulta abaixo com as rotas
          informadas pela WK.
        </p>
      ) : null}
      {m.data?.origem ? (
        <>
          <Input
            className="mb-2"
            placeholder="Filtrar (ex.: nota-fiscal, pedido, devolucao)"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <p className="mb-1 text-xs text-muted-foreground">
            {lista.length} de {m.data.rotas.length} rotas · clique para usar na consulta
          </p>
          <div className="max-h-72 overflow-auto rounded-lg border">
            {lista.map((r) => (
              <button
                key={r.caminho}
                type="button"
                onClick={() => onEscolher(r.caminho)}
                className="block w-full border-b px-3 py-1.5 text-left text-xs hover:bg-muted"
              >
                <span className="font-mono">{r.caminho}</span>
                {r.resumo ? <span className="ml-2 text-muted-foreground">{r.resumo}</span> : null}
                {r.parametros.length ? (
                  <span className="block text-[11px] text-muted-foreground">
                    parâmetros: {r.parametros.join(", ")}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </Painel>
  );
}

function ConsultaRest({
  caminho,
  setCaminho,
}: {
  caminho: string;
  setCaminho: (c: string) => void;
}) {
  const m = useMutation({ mutationFn: () => consultaRestWk({ data: { caminho } }) });
  return (
    <Painel
      title="Consulta REST (Radar.API)"
      subtitle="GET em uma rota /api/... para ver o formato da resposta"
    >
      <div className="flex flex-wrap gap-2">
        <Input
          className="min-w-[320px] flex-1 font-mono text-xs"
          value={caminho}
          onChange={(e) => setCaminho(e.target.value)}
        />
        <Button onClick={() => m.mutate()} disabled={m.isPending || !caminho.startsWith("/api/")}>
          {m.isPending ? "Consultando…" : "Consultar"}
        </Button>
      </div>
      {m.error ? <p className="mt-2 text-sm text-[#B3261E]">{erroMsg(m.error)}</p> : null}
      {m.data ? (
        <>
          <p className="mt-2 text-xs text-muted-foreground">
            HTTP {m.data.status} · {m.data.ms} ms · {m.data.tamanho.toLocaleString("pt-BR")}{" "}
            caracteres
          </p>
          <pre className="mt-2 max-h-[420px] overflow-auto rounded-lg bg-muted p-3 text-xs">
            {m.data.json}
          </pre>
        </>
      ) : null}
    </Painel>
  );
}

function ConsultaSoap() {
  const [svc, setSvc] = useState("Comercial");
  const [op, setOp] = useState("");
  const [filtro, setFiltro] = useState("");
  const ops = useMutation({ mutationFn: () => operacoesSoapWk({ data: { svc } }) });
  const chamada = useMutation({ mutationFn: () => consultaSoapWk({ data: { svc, op, filtro } }) });
  return (
    <Painel
      title="Consulta SOAP (serviços WCF)"
      subtitle="Somente operações Buscar/Ler/Listar/Obter/Consultar"
    >
      <div className="flex flex-wrap gap-2">
        <Input
          className="w-44"
          value={svc}
          onChange={(e) => setSvc(e.target.value)}
          placeholder="Serviço (ex.: Comercial)"
        />
        <Button variant="outline" onClick={() => ops.mutate()} disabled={ops.isPending || !svc}>
          {ops.isPending ? "Lendo…" : "Listar operações"}
        </Button>
        <Input
          className="min-w-[220px] flex-1"
          value={op}
          onChange={(e) => setOp(e.target.value)}
          placeholder="Operação (ex.: BuscarPedidos)"
        />
        <Button onClick={() => chamada.mutate()} disabled={chamada.isPending || !op}>
          {chamada.isPending ? "Consultando…" : "Chamar"}
        </Button>
      </div>
      <Textarea
        className="mt-2 font-mono text-xs"
        rows={3}
        value={filtro}
        onChange={(e) => setFiltro(e.target.value)}
        placeholder="Filtro em XML (opcional), ex.: <c:DataInicial>2026-11-01</c:DataInicial>"
      />
      {ops.error ? <p className="mt-2 text-sm text-[#B3261E]">{erroMsg(ops.error)}</p> : null}
      {ops.data ? (
        <div className="mt-2 flex max-h-40 flex-wrap gap-1 overflow-auto">
          {ops.data.ops.map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => setOp(o)}
              className="rounded-full border px-2 py-0.5 text-xs hover:bg-muted"
            >
              {o}
            </button>
          ))}
        </div>
      ) : null}
      {chamada.error ? (
        <p className="mt-2 text-sm text-[#B3261E]">{erroMsg(chamada.error)}</p>
      ) : null}
      {chamada.data ? (
        <>
          <p className="mt-2 text-xs text-muted-foreground">
            {chamada.data.ms} ms · {chamada.data.tamanho.toLocaleString("pt-BR")} caracteres
          </p>
          <pre className="mt-2 max-h-[420px] overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs">
            {chamada.data.xml}
          </pre>
        </>
      ) : null}
    </Painel>
  );
}

function TesteSupabase() {
  const m = useMutation({ mutationFn: () => statusSupabase() });
  return (
    <Painel
      title="Conexão com o Supabase"
      subtitle="Lê o .env e testa login e banco — só leitura, nunca mostra as chaves"
      right={
        <Button variant="outline" onClick={() => m.mutate()} disabled={m.isPending}>
          {m.isPending ? "Testando…" : "Testar Supabase"}
        </Button>
      }
    >
      {m.error ? <p className="text-sm text-[#B3261E]">{erroMsg(m.error)}</p> : null}
      {m.data ? (
        <div className="space-y-1 text-xs" data-teste="supabase">
          <div>
            Projeto: <span className="font-mono">{m.data.host}</span>{" "}
            <span className="text-muted-foreground">({m.data.urlVemDe})</span>
          </div>
          <div>
            Chave pública: {m.data.chaves.publica} · service_role: {m.data.chaves.servico}
          </div>
          {m.data.testes.map((t) => (
            <div key={t.nome} className="flex justify-between gap-3 border-b py-1">
              <span>{t.nome}</span>
              <span className={t.ok ? "font-semibold text-[#1F6B35]" : "text-[#B3261E]"}>
                {String(t.status)} · {t.detalhe} {t.ms ? `(${t.ms} ms)` : ""}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </Painel>
  );
}

function MapaProdutos() {
  const [pasta, setPasta] = useState("C:\\Users\\mattos.dias\\Pictures\\Relatorios");
  const m = useMutation({
    mutationFn: () => {
      const fim = new Date();
      const inicio = new Date(fim.getFullYear() - 1, fim.getMonth(), 1);
      const iso = (d: Date) => d.toISOString().slice(0, 10);
      return gerarMapaProdutos({ data: { pasta, inicio: iso(inicio), fim: iso(fim) } });
    },
  });
  return (
    <Painel
      title="De-para de produtos, clientes e representantes"
      subtitle="Enquanto a rota de produtos do WK não é liberada: cruza as notas dos últimos 12 meses com o Relatório de Vendas (TXT). Só no npm run dev; leva ~10 min."
      right={
        <Button variant="outline" onClick={() => m.mutate()} disabled={m.isPending || !pasta}>
          {m.isPending ? "Gerando…" : "Atualizar de-para"}
        </Button>
      }
    >
      <Input
        className="font-mono text-xs"
        value={pasta}
        onChange={(e) => setPasta(e.target.value)}
      />
      {m.error ? <p className="mt-2 text-sm text-[#B3261E]">{erroMsg(m.error)}</p> : null}
      {m.data ? (
        <p className="mt-2 text-sm">
          {m.data.produtos} produtos, {m.data.clientes} clientes e {m.data.representantes}{" "}
          representantes no de-para ({m.data.nfsApi} notas e {m.data.pedidosApi} pedidos do WK).
        </p>
      ) : null}
    </Painel>
  );
}
