import { createFileRoute } from "@tanstack/react-router";
import { PageGuard } from "@/components/page-guard";
import { PageHeader, Painel, Vazio } from "@/components/painel";

export const Route = createFileRoute("/_authenticated/faturamento")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Faturamento — Portal Comercial WK" }] }),
});

// Esta página vai ler direto da API do WK (sem o Supabase no meio).
// A rota e os campos serão definidos na reunião de integração (pauta técnica, item 3).
function Pagina() {
  return (
    <PageGuard page="wk_faturamento">
      <div className="space-y-4">
        <PageHeader title="Faturamento" subtitle="Dados lidos direto do WK Radar" />
        <Painel
          title="Faturamento por nota fiscal"
          subtitle="Data, cliente, CNPJ, UF, produto, categoria, kg, valor, operação, representante, transportadora, frete, comissão, pedido e NF de devolução"
        >
          <Vazio>Aguardando a definição da rota da API do WK (pauta técnica, item 3).</Vazio>
        </Painel>
      </div>
    </PageGuard>
  );
}
