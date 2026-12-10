/**
 * Janela de detalhe de uma nota fiscal ou de um pedido (dados lidos do WK ao abrir).
 */
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Selo, brl2, dataBR, n0, n2 } from "@/components/painel";
import { arquivoNfWk, detalheWk } from "@/lib/detalhes.functions";
import { Button } from "@/components/ui/button";

/**
 * Botões do DANFE (PDF) e do XML da NF-e, gerados pelo próprio WK.
 * "Abrir" mostra o PDF numa nova aba; "Baixar" salva o arquivo.
 */
export function ArquivosNf({ id, compacto }: { id: string; compacto?: boolean }) {
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState("");
  if (!/^\d+$/.test(id)) return null; // devolução emitida pelo cliente: o WK não tem o DANFE
  async function pegar(formato: "pdf" | "xml", abrir: boolean) {
    setErro("");
    // abre a aba antes de esperar o WK (o navegador bloqueia abas abertas depois)
    const aba = abrir ? window.open("", "_blank") : null;
    if (aba) aba.document.write("<p style='font-family:sans-serif'>Gerando o DANFE no WK…</p>");
    setOcupado(formato + (abrir ? "-abrir" : ""));
    try {
      const r = await arquivoNfWk({ data: { id, formato } });
      const bytes = Uint8Array.from(atob(r.base64), (ch) => ch.charCodeAt(0));
      const url = URL.createObjectURL(
        new Blob([bytes], { type: formato === "pdf" ? "application/pdf" : "application/xml" }),
      );
      if (aba) aba.location.href = url;
      else {
        const a = document.createElement("a");
        a.href = url;
        a.download = r.nome;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      aba?.close();
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(null);
    }
  }
  const tam = compacto ? ("sm" as const) : ("default" as const);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size={tam} onClick={() => void pegar("pdf", true)} disabled={Boolean(ocupado)}>
        {ocupado === "pdf-abrir" ? "Gerando…" : "Abrir DANFE (PDF)"}
      </Button>
      <Button
        size={tam}
        variant="outline"
        onClick={() => void pegar("pdf", false)}
        disabled={Boolean(ocupado)}
      >
        {ocupado === "pdf" ? "Baixando…" : "Baixar PDF"}
      </Button>
      <Button
        size={tam}
        variant="outline"
        onClick={() => void pegar("xml", false)}
        disabled={Boolean(ocupado)}
      >
        {ocupado === "xml" ? "Baixando…" : "Baixar XML"}
      </Button>
      {erro ? <span className="text-xs text-[#B3261E]">{erro}</span> : null}
    </div>
  );
}

/** Link curto "PDF" que abre o DANFE da nota (usado nas tabelas). */
export function ArquivoNfLink({ id }: { id: string }) {
  const [ocupado, setOcupado] = useState(false);
  if (!/^\d+$/.test(id)) return null;
  return (
    <button
      type="button"
      className="font-medium text-[#1F6B35] hover:underline disabled:opacity-50"
      disabled={ocupado}
      onClick={async (ev) => {
        ev.stopPropagation(); // não abre o detalhe da linha
        const aba = window.open("", "_blank");
        aba?.document.write("<p style='font-family:sans-serif'>Gerando o DANFE no WK…</p>");
        setOcupado(true);
        try {
          const r = await arquivoNfWk({ data: { id, formato: "pdf" } });
          const bytes = Uint8Array.from(atob(r.base64), (ch) => ch.charCodeAt(0));
          const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
          if (aba) aba.location.href = url;
          else {
            // navegador bloqueou a nova aba: baixa o arquivo
            const link = document.createElement("a");
            link.href = url;
            link.download = r.nome;
            link.click();
          }
          setTimeout(() => URL.revokeObjectURL(url), 60_000);
        } catch (e) {
          aba?.close();
          alertaErro(e);
        } finally {
          setOcupado(false);
        }
      }}
    >
      {ocupado ? "Gerando…" : "PDF"}
    </button>
  );
}

function alertaErro(e: unknown) {
  void import("sonner").then(({ toast }) =>
    toast.error(e instanceof Error ? e.message : String(e)),
  );
}

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border p-3">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {titulo}
      </h3>
      {children}
    </section>
  );
}

function Campo({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="text-sm">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="font-medium">{children || "—"}</div>
    </div>
  );
}

export function DetalheWk({
  tipo,
  id,
  titulo,
  subtitulo,
  resumo,
  itens,
  onFechar,
}: {
  tipo: "nota" | "pedido";
  id: string | null;
  titulo: string;
  subtitulo?: string;
  /** campos já conhecidos pela tabela (cliente, datas, situação...) */
  resumo?: ReactNode;
  /** itens já carregados pela tela (pedido); se vazio, usa os itens lidos do WK */
  itens?: ReactNode;
  onFechar: () => void;
}) {
  const q = useQuery({
    queryKey: ["detalhe-wk", tipo, id],
    queryFn: () => detalheWk({ data: { tipo, id: id ?? "" } }),
    enabled: Boolean(id),
    retry: false,
    // dado do WK: guardado até "Atualizar" (staleTime padrão)
  });
  const d = q.data;
  const hoje = new Date().toISOString().slice(0, 10);

  return (
    <Dialog open={Boolean(id)} onOpenChange={(aberto) => (!aberto ? onFechar() : null)}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          {subtitulo ? <DialogDescription>{subtitulo}</DialogDescription> : null}
        </DialogHeader>

        {tipo === "nota" && id ? <ArquivosNf id={id} /> : null}

        {resumo ? <Bloco titulo="Resumo">{resumo}</Bloco> : null}

        {q.isLoading ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Lendo o WK…</p>
        ) : q.error ? (
          <p className="text-sm text-[#B3261E]">
            {q.error instanceof Error ? q.error.message : String(q.error)}
          </p>
        ) : d ? (
          <div className="grid gap-3">
            <div className="grid gap-3 md:grid-cols-2">
              <Bloco
                titulo={tipo === "pedido" ? "Condição de pagamento e vencimentos" : "Vencimentos"}
              >
                <div className="mb-2 grid grid-cols-2 gap-2">
                  <Campo label="Condição de pagamento">{d.pagamento.condicao}</Campo>
                  <Campo label="Total a pagar">{brl2(d.pagamento.totalAPagar)}</Campo>
                </div>
                {d.pagamento.parcelas.length ? (
                  <table className="w-full text-xs">
                    <thead className="text-left text-muted-foreground">
                      <tr>
                        <th className="py-1">Parcela</th>
                        <th className="py-1">Vencimento</th>
                        <th className="py-1 text-right">Prazo</th>
                        <th className="py-1 text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.pagamento.parcelas.map((p) => (
                        <tr key={p.numero} className="border-t">
                          <td className="py-1">{p.numero}</td>
                          <td className="py-1">
                            {dataBR(p.vencimento)}{" "}
                            {p.vencimento && p.vencimento < hoje ? (
                              <Selo tom="aviso">vencida</Selo>
                            ) : null}
                          </td>
                          <td className="py-1 text-right">
                            {p.dias === null ? "—" : `${p.dias} d`}
                          </td>
                          <td className="py-1 text-right tabular-nums">{brl2(p.valor)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="text-xs text-muted-foreground">Sem parcelas informadas no WK.</p>
                )}
              </Bloco>

              <Bloco titulo="Transporte">
                {d.localEntrega ? (
                  <div className="mb-2 rounded-lg bg-[#FDF0DD] p-2 text-xs text-[#8A5300]">
                    <b>Local de entrega diferente do cadastro:</b> {d.localEntrega}
                  </div>
                ) : null}
                <div className="grid grid-cols-2 gap-2">
                  <Campo label="Transportadora">{d.transporte.transportadora}</Campo>
                  <Campo label="Frete por conta">{d.transporte.fretePorConta}</Campo>
                  <Campo label="Via">{d.transporte.via}</Campo>
                  <Campo label="Placas">{d.transporte.placas}</Campo>
                  <Campo label="Volumes">{d.transporte.volumes}</Campo>
                  <Campo label="Peso líquido / bruto (kg)">
                    {d.transporte.pesoLiquido || d.transporte.pesoBruto
                      ? `${n0(d.transporte.pesoLiquido)} / ${n0(d.transporte.pesoBruto)}`
                      : ""}
                  </Campo>
                  {d.transporte.rastreio ? (
                    <Campo label="Rastreio">{d.transporte.rastreio}</Campo>
                  ) : null}
                </div>
              </Bloco>
            </div>

            <Bloco titulo="Observações">
              {d.observacoes.length ? (
                <div className="space-y-2">
                  {d.observacoes.map((o, i) => (
                    <div key={i} className="text-sm">
                      <div className="text-[11px] text-muted-foreground">{o.tipo}</div>
                      <div className="whitespace-pre-wrap">{o.texto}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Sem observações.</p>
              )}
            </Bloco>

            <Bloco titulo="Itens">
              {itens ?? (
                <table className="w-full text-xs">
                  <thead className="text-left text-muted-foreground">
                    <tr>
                      <th className="py-1">Produto</th>
                      <th className="py-1">Un.</th>
                      <th className="py-1 text-right">Qtd</th>
                      <th className="py-1 text-right">Vlr unit.</th>
                      <th className="py-1 text-right">Vlr total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.itens.map((i, k) => (
                      <tr key={k} className="border-t">
                        <td className="py-1">
                          {i.produto}
                          {i.codigo ? (
                            <span className="ml-1 text-muted-foreground">({i.codigo})</span>
                          ) : null}
                        </td>
                        <td className="py-1">{i.unidade || "—"}</td>
                        <td className="py-1 text-right tabular-nums">{n2(i.quantidade)}</td>
                        <td className="py-1 text-right tabular-nums">{brl2(i.valorUnitario)}</td>
                        <td className="py-1 text-right tabular-nums">{brl2(i.valorTotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Bloco>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export { Campo as CampoDetalhe };
