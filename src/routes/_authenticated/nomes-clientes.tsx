import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AdminOnly } from "@/components/page-guard";
import { PageHeader, Painel } from "@/components/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  clientesSemNome,
  excluirClienteNome,
  listarClienteNomes,
  salvarClienteNome,
  type ClienteSemNome,
} from "@/lib/cliente-nomes.functions";

export const Route = createFileRoute("/_authenticated/nomes-clientes")({
  component: () => (
    <AdminOnly>
      <NomesClientes />
    </AdminOnly>
  ),
  head: () => ({ meta: [{ title: "Nomes de clientes — Portal Comercial WK" }] }),
});

const erroMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isoDia = (d: Date) => d.toISOString().slice(0, 10);

function NomesClientes() {
  const qc = useQueryClient();
  const hoje = new Date();
  const ini = new Date();
  ini.setDate(ini.getDate() - 60);
  const [inicio, setInicio] = useState(isoDia(ini));
  const [fim, setFim] = useState(isoDia(hoje));
  const [erro, setErro] = useState("");

  const cadastrados = useQuery({
    queryKey: ["cliente-nomes"],
    queryFn: () => listarClienteNomes(),
    retry: false,
  });
  const jaTem = new Set((cadastrados.data ?? []).map((c) => c.clienteId));

  const semNome = useMutation({
    mutationFn: (v: { inicio: string; fim: string }) => clientesSemNome({ data: v }),
    onError: (e) => setErro(erroMsg(e)),
  });

  const salvar = useMutation({
    mutationFn: (v: { clienteId: string; nome: string; cnpj?: string; observacao?: string }) =>
      salvarClienteNome({ data: v }),
    onSuccess: () => {
      setErro("");
      void qc.invalidateQueries({ queryKey: ["cliente-nomes"] });
      void qc.invalidateQueries({ queryKey: ["pedidos"] });
    },
    onError: (e) => setErro(erroMsg(e)),
  });

  const excluir = useMutation({
    mutationFn: (clienteId: string) => excluirClienteNome({ data: { clienteId } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["cliente-nomes"] });
      void qc.invalidateQueries({ queryKey: ["pedidos"] });
    },
    onError: (e) => setErro(erroMsg(e)),
  });

  return (
    <div className="space-y-3">
      <PageHeader
        title="Nomes de clientes"
        subtitle="Quando o WK não devolve o nome do cliente (aparece só o pedido), cadastre o nome aqui. Ele é usado como complemento em Pedidos e nas Ordens. Só o administrador edita."
      />

      {erro ? (
        <div className="rounded-xl border border-[#F2C7C3] bg-[#FBE4E2] px-4 py-3 text-sm text-[#B3261E]">
          {erro}
        </div>
      ) : null}

      <Painel
        title="Clientes sem nome nos pedidos"
        subtitle="Busque um período para listar os clientes que estão aparecendo sem nome e preencha."
      >
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <label className="text-xs text-muted-foreground">
            De
            <Input
              type="date"
              className="mt-0.5 h-9 w-40"
              value={inicio}
              onChange={(e) => setInicio(e.target.value)}
            />
          </label>
          <label className="text-xs text-muted-foreground">
            Até
            <Input
              type="date"
              className="mt-0.5 h-9 w-40"
              value={fim}
              onChange={(e) => setFim(e.target.value)}
            />
          </label>
          <Button
            onClick={() => {
              setErro("");
              semNome.mutate({ inicio, fim });
            }}
            disabled={semNome.isPending}
          >
            {semNome.isPending ? "Buscando…" : "Buscar clientes sem nome"}
          </Button>
        </div>

        {semNome.data ? (
          semNome.data.filter((c) => !jaTem.has(c.clienteId)).length ? (
            <div className="space-y-2">
              {semNome.data
                .filter((c) => !jaTem.has(c.clienteId))
                .map((c) => (
                  <LinhaSemNome
                    key={c.clienteId}
                    c={c}
                    salvando={salvar.isPending}
                    onSalvar={(nome) =>
                      salvar.mutate({ clienteId: c.clienteId, nome, cnpj: c.cnpj })
                    }
                  />
                ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Nenhum cliente sem nome nesse período (ou todos já foram cadastrados).
            </p>
          )
        ) : (
          <p className="text-sm text-muted-foreground">
            Escolha o período e clique em buscar. A consulta lê os pedidos do WK, pode levar alguns
            segundos.
          </p>
        )}
      </Painel>

      <Painel title="Adicionar manualmente" subtitle="Se você já sabe o código (Id) do cliente.">
        <FormManual
          salvando={salvar.isPending}
          onSalvar={(v) => salvar.mutate(v)}
          jaExiste={(id) => jaTem.has(id)}
        />
      </Painel>

      <Painel
        title={`Nomes cadastrados (${cadastrados.data?.length ?? 0})`}
        subtitle="Clique para editar o nome; use Remover para apagar."
      >
        {cadastrados.isLoading ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : cadastrados.data?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="py-1.5 pr-3">Código (Id)</th>
                  <th className="py-1.5 pr-3">Nome</th>
                  <th className="py-1.5 pr-3">CNPJ</th>
                  <th className="py-1.5 pr-3">Atualizado por</th>
                  <th className="py-1.5" />
                </tr>
              </thead>
              <tbody>
                {cadastrados.data.map((c) => (
                  <LinhaCadastrada
                    key={c.clienteId}
                    clienteId={c.clienteId}
                    nomeAtual={c.nome}
                    cnpj={c.cnpj}
                    por={c.atualizadoPorEmail}
                    salvando={salvar.isPending}
                    removendo={excluir.isPending}
                    onSalvar={(nome) =>
                      salvar.mutate({ clienteId: c.clienteId, nome, cnpj: c.cnpj })
                    }
                    onRemover={() => excluir.mutate(c.clienteId)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum nome cadastrado ainda.</p>
        )}
      </Painel>
    </div>
  );
}

function LinhaSemNome({
  c,
  salvando,
  onSalvar,
}: {
  c: ClienteSemNome;
  salvando: boolean;
  onSalvar: (nome: string) => void;
}) {
  const [nome, setNome] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
      <div className="min-w-0 text-xs">
        <div className="font-mono font-semibold">{c.clienteId}</div>
        <div className="text-muted-foreground">
          {c.cnpj ? `CNPJ ${c.cnpj} · ` : ""}pedido {c.pedidoExemplo} · {c.qtdPedidos} pedido(s)
        </div>
      </div>
      <Input
        className="h-9 min-w-[220px] flex-1"
        placeholder="Nome do cliente"
        value={nome}
        onChange={(e) => setNome(e.target.value)}
      />
      <Button size="sm" disabled={salvando || !nome.trim()} onClick={() => onSalvar(nome.trim())}>
        Salvar
      </Button>
    </div>
  );
}

function FormManual({
  salvando,
  onSalvar,
  jaExiste,
}: {
  salvando: boolean;
  onSalvar: (v: { clienteId: string; nome: string; cnpj?: string }) => void;
  jaExiste: (id: string) => boolean;
}) {
  const [clienteId, setClienteId] = useState("");
  const [nome, setNome] = useState("");
  const [cnpj, setCnpj] = useState("");
  const existe = clienteId.trim() && jaExiste(clienteId.trim());
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="text-xs text-muted-foreground">
        Código (Id) do cliente
        <Input
          className="mt-0.5 h-9 w-56 font-mono"
          value={clienteId}
          onChange={(e) => setClienteId(e.target.value)}
        />
      </label>
      <label className="text-xs text-muted-foreground">
        Nome
        <Input className="mt-0.5 h-9 w-64" value={nome} onChange={(e) => setNome(e.target.value)} />
      </label>
      <label className="text-xs text-muted-foreground">
        CNPJ (opcional)
        <Input className="mt-0.5 h-9 w-44" value={cnpj} onChange={(e) => setCnpj(e.target.value)} />
      </label>
      <Button
        disabled={salvando || !clienteId.trim() || !nome.trim()}
        onClick={() => {
          onSalvar({ clienteId: clienteId.trim(), nome: nome.trim(), cnpj: cnpj.trim() });
          setClienteId("");
          setNome("");
          setCnpj("");
        }}
      >
        {existe ? "Atualizar" : "Adicionar"}
      </Button>
      {existe ? (
        <span className="text-xs text-[#B88A00]">Esse código já tem um nome; será atualizado.</span>
      ) : null}
    </div>
  );
}

function LinhaCadastrada({
  clienteId,
  nomeAtual,
  cnpj,
  por,
  salvando,
  removendo,
  onSalvar,
  onRemover,
}: {
  clienteId: string;
  nomeAtual: string;
  cnpj: string;
  por: string;
  salvando: boolean;
  removendo: boolean;
  onSalvar: (nome: string) => void;
  onRemover: () => void;
}) {
  const [nome, setNome] = useState(nomeAtual);
  const mudou = nome.trim() !== nomeAtual && nome.trim().length > 0;
  return (
    <tr className="border-b last:border-0">
      <td className="py-1.5 pr-3 font-mono text-xs">{clienteId}</td>
      <td className="py-1.5 pr-3">
        <Input
          className="h-8 min-w-[200px]"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
        />
      </td>
      <td className="py-1.5 pr-3 text-xs text-muted-foreground">{cnpj || "—"}</td>
      <td className="py-1.5 pr-3 text-xs text-muted-foreground">{por || "—"}</td>
      <td className="py-1.5">
        <div className="flex justify-end gap-1">
          {mudou ? (
            <Button size="sm" disabled={salvando} onClick={() => onSalvar(nome.trim())}>
              Salvar
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            className="text-[#B3261E]"
            disabled={removendo}
            onClick={onRemover}
          >
            Remover
          </Button>
        </div>
      </td>
    </tr>
  );
}
