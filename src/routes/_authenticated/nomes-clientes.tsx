import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AdminOnly } from "@/components/page-guard";
import { PageHeader, Painel } from "@/components/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  clientesForaDoMapa,
  clientesSemNome,
  consultarCep,
  excluirClienteNome,
  listarClienteNomes,
  salvarClienteNome,
  type ClienteForaDoMapa,
  type ClienteNome,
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
  const [edicao, setEdicao] = useState<ClienteNome | null>(null);
  const jaTem = new Set((cadastrados.data ?? []).map((c) => c.clienteId));

  const semNome = useMutation({
    mutationFn: (v: { inicio: string; fim: string }) => clientesSemNome({ data: v }),
    onError: (e) => setErro(erroMsg(e)),
  });

  const foraMapa = useMutation({
    mutationFn: (v: { inicio: string; fim: string }) => clientesForaDoMapa({ data: v }),
    onError: (e) => setErro(erroMsg(e)),
  });

  const salvar = useMutation({
    mutationFn: (v: {
      clienteId: string;
      nome: string;
      cnpj?: string;
      observacao?: string;
      cep?: string;
      municipio?: string;
      uf?: string;
      endereco?: string;
    }) => salvarClienteNome({ data: v }),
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
        title="Clientes fora do mapa de pedidos"
        subtitle="Pedidos em aberto cujo município o mapa não reconhece. Informe o nome, o CEP e o município para a carga aparecer no mapa."
      >
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Button
            onClick={() => {
              setErro("");
              foraMapa.mutate({ inicio, fim });
            }}
            disabled={foraMapa.isPending}
          >
            {foraMapa.isPending ? "Consultando…" : "Buscar clientes fora do mapa"}
          </Button>
          <span className="text-xs text-muted-foreground">
            Usa o período abaixo (De/Até). A consulta lê os pedidos do WK e pode levar alguns
            segundos.
          </span>
        </div>
        {foraMapa.data ? (
          foraMapa.data.length ? (
            <div className="space-y-2">
              {foraMapa.data.map((c) => (
                <LinhaForaMapa key={c.clienteId} c={c} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Todos os clientes com pedido em aberto nesse período aparecem no mapa.
            </p>
          )
        ) : (
          <p className="text-sm text-muted-foreground">
            Clique em buscar para listar os clientes que ficaram de fora do mapa.
          </p>
        )}
      </Painel>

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

      <Painel
        title="Adicionar ou editar cliente (nome e endereço)"
        subtitle="Informe o código (Id) do cliente. Para completar o endereço de um já cadastrado, use Editar na lista abaixo."
      >
        <FormManual
          key={edicao?.clienteId ?? "novo"}
          inicial={edicao}
          salvando={salvar.isPending}
          onSalvar={(v) => {
            salvar.mutate(v);
            setEdicao(null);
          }}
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
                  <th className="py-1.5 pr-3">Município / CEP</th>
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
                    local={[c.municipio && c.uf ? `${c.municipio}/${c.uf}` : c.municipio, c.cep]
                      .filter(Boolean)
                      .join(" · ")}
                    por={c.atualizadoPorEmail}
                    salvando={salvar.isPending}
                    removendo={excluir.isPending}
                    onSalvar={(nome) =>
                      salvar.mutate({ clienteId: c.clienteId, nome, cnpj: c.cnpj })
                    }
                    onEditar={() => {
                      setEdicao(c);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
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
  inicial,
  salvando,
  onSalvar,
  jaExiste,
}: {
  inicial: ClienteNome | null;
  salvando: boolean;
  onSalvar: (v: {
    clienteId: string;
    nome: string;
    cnpj?: string;
    cep?: string;
    municipio?: string;
    uf?: string;
    endereco?: string;
  }) => void;
  jaExiste: (id: string) => boolean;
}) {
  const [clienteId, setClienteId] = useState(inicial?.clienteId ?? "");
  const [nome, setNome] = useState(inicial?.nome ?? "");
  const [cnpj, setCnpj] = useState(inicial?.cnpj ?? "");
  const [cep, setCep] = useState(inicial?.cep ?? "");
  const [municipio, setMunicipio] = useState(inicial?.municipio ?? "");
  const [uf, setUf] = useState(inicial?.uf ?? "");
  const [endereco, setEndereco] = useState(inicial?.endereco ?? "");
  const [msgCep, setMsgCep] = useState("");
  const buscarCep = useMutation({
    mutationFn: () => consultarCep({ data: { cep } }),
    onSuccess: (r) => {
      setMunicipio(r.municipio);
      setUf(r.uf);
      if (!endereco && r.endereco) setEndereco(r.endereco);
      setMsgCep("");
    },
    onError: (e) => setMsgCep(erroMsg(e)),
  });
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
      <label className="text-xs text-muted-foreground">
        CEP (opcional)
        <Input className="mt-0.5 h-9 w-32" value={cep} onChange={(e) => setCep(e.target.value)} />
      </label>
      <label className="text-xs text-muted-foreground">
        Município (opcional)
        <Input
          className="mt-0.5 h-9 w-48"
          value={municipio}
          onChange={(e) => setMunicipio(e.target.value)}
        />
      </label>
      <label className="text-xs text-muted-foreground">
        UF
        <select
          className="mt-0.5 h-9 rounded-md border border-input bg-background px-2 text-sm"
          value={uf}
          onChange={(e) => setUf(e.target.value)}
        >
          <option value="">—</option>
          {UFS.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </label>
      <Button
        type="button"
        variant="outline"
        className="h-9"
        disabled={buscarCep.isPending || cep.replace(/\D/g, "").length !== 8}
        onClick={() => buscarCep.mutate()}
        title="Preenche município, UF e endereço pelo CEP"
      >
        {buscarCep.isPending ? "…" : "Buscar CEP"}
      </Button>
      <label className="w-full text-xs text-muted-foreground">
        Endereço (rua, número, bairro)
        <Input
          className="mt-0.5 h-9"
          value={endereco}
          onChange={(e) => setEndereco(e.target.value)}
        />
      </label>
      {msgCep ? <span className="w-full text-xs text-[#B3261E]">{msgCep}</span> : null}
      <Button
        disabled={salvando || !clienteId.trim() || !nome.trim()}
        onClick={() => {
          onSalvar({
            clienteId: clienteId.trim(),
            nome: nome.trim(),
            cnpj: cnpj.trim(),
            ...(municipio.trim() || cep.trim() || uf || endereco.trim()
              ? { cep: cep.trim(), municipio: municipio.trim(), uf, endereco: endereco.trim() }
              : {}),
          });
          setCep("");
          setMunicipio("");
          setUf("");
          setEndereco("");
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
  local,
  por,
  salvando,
  removendo,
  onSalvar,
  onEditar,
  onRemover,
}: {
  clienteId: string;
  nomeAtual: string;
  cnpj: string;
  local: string;
  por: string;
  salvando: boolean;
  removendo: boolean;
  onSalvar: (nome: string) => void;
  onEditar: () => void;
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
      <td className="py-1.5 pr-3 text-xs text-muted-foreground">{local || "—"}</td>
      <td className="py-1.5 pr-3 text-xs text-muted-foreground">{por || "—"}</td>
      <td className="py-1.5">
        <div className="flex justify-end gap-1">
          {mudou ? (
            <Button size="sm" disabled={salvando} onClick={() => onSalvar(nome.trim())}>
              Salvar
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={onEditar}>
            Editar endereço
          </Button>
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

const UFS =
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

/** Cliente fora do mapa: nome, CEP, município/UF e endereço (o CEP preenche o resto, se der). */
function LinhaForaMapa({ c }: { c: ClienteForaDoMapa }) {
  const qc = useQueryClient();
  const [nome, setNome] = useState(c.cliente);
  const [cep, setCep] = useState("");
  const [municipio, setMunicipio] = useState(c.municipio);
  const [uf, setUf] = useState(c.uf);
  const [endereco, setEndereco] = useState("");
  const [msg, setMsg] = useState<{ tom: "ok" | "aviso" | "erro"; t: string } | null>(null);

  const buscarCep = useMutation({
    mutationFn: () => consultarCep({ data: { cep } }),
    onSuccess: (r) => {
      setMunicipio(r.municipio);
      setUf(r.uf);
      if (!endereco && r.endereco) setEndereco(r.endereco);
      setMsg(null);
    },
    onError: (e) => setMsg({ tom: "erro", t: erroMsg(e) }),
  });
  const salvar = useMutation({
    mutationFn: () =>
      salvarClienteNome({
        data: { clienteId: c.clienteId, nome, cnpj: c.cnpj, cep, municipio, uf, endereco },
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["cliente-nomes"] });
      void qc.invalidateQueries({ queryKey: ["pedidos"] });
      setMsg(
        r.reconhecido === false
          ? {
              tom: "aviso",
              t: "Salvo, mas o mapa não reconhece esse município/UF. Confira a grafia.",
            }
          : { tom: "ok", t: "Salvo. A carga passa a aparecer no mapa." },
      );
    },
    onError: (e) => setMsg({ tom: "erro", t: erroMsg(e) }),
  });

  const campo = "h-9";
  return (
    <div className="space-y-2 rounded-lg border p-2">
      <div className="text-xs">
        <span className="font-mono font-semibold">{c.clienteId}</span>
        <span className="text-muted-foreground">
          {c.cnpj ? ` · CNPJ ${c.cnpj}` : ""} · pedido {c.pedidoExemplo} · {c.qtdPedidos} pedido(s)
          · no WK: {c.municipio || "sem município"}
          {c.uf ? `/${c.uf}` : ""}
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-6">
        <Input
          className={campo + " sm:col-span-3"}
          placeholder="Nome do cliente"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
        />
        <div className="flex gap-1 sm:col-span-3">
          <Input
            className={campo}
            placeholder="CEP"
            inputMode="numeric"
            value={cep}
            onChange={(e) => setCep(e.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            className={campo + " shrink-0"}
            disabled={buscarCep.isPending || cep.replace(/\D/g, "").length !== 8}
            onClick={() => buscarCep.mutate()}
            title="Preenche município, UF e endereço pelo CEP"
          >
            {buscarCep.isPending ? "…" : "Buscar CEP"}
          </Button>
        </div>
        <Input
          className={campo + " sm:col-span-3"}
          placeholder="Município"
          value={municipio}
          onChange={(e) => setMunicipio(e.target.value)}
        />
        <select
          className={campo + " rounded-md border border-input bg-background px-2 text-sm"}
          value={uf}
          onChange={(e) => setUf(e.target.value)}
        >
          <option value="">UF</option>
          {UFS.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
        <Input
          className={campo + " sm:col-span-2"}
          placeholder="Endereço (opcional)"
          value={endereco}
          onChange={(e) => setEndereco(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={salvar.isPending || !nome.trim() || !municipio.trim() || !uf}
          onClick={() => salvar.mutate()}
        >
          {salvar.isPending ? "Salvando…" : "Salvar"}
        </Button>
        {msg ? (
          <span
            className={
              "text-xs " +
              (msg.tom === "ok"
                ? "text-[#1F6B35]"
                : msg.tom === "aviso"
                  ? "text-[#8A5300]"
                  : "text-[#B3261E]")
            }
          >
            {msg.t}
          </span>
        ) : null}
      </div>
    </div>
  );
}
