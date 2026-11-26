import { createFileRoute } from "@tanstack/react-router";
import { PageGuard } from "@/components/page-guard";
import { PageHeader, Painel, Vazio } from "@/components/painel";

export const Route = createFileRoute("/_authenticated/carteira")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Carteira — Portal Comercial WK" }] }),
});

// Esta página vai ler direto da API do WK (sem o Supabase no meio).
// A rota e os campos serão definidos na reunião de integração (pauta técnica, item 3).
function Pagina() {
  return (
    <PageGuard page="wk_carteira">
      <div className="space-y-4">
        <PageHeader title="Carteira" subtitle="Dados lidos direto do WK Radar" />
        <Painel
          title="Pedidos em aberto"
          subtitle="Pedido, cliente, produto, unidade, quantidade solicitada, faturada, saldo a faturar, situação e datas"
        >
          <Vazio>Aguardando a definição da rota da API do WK (pauta técnica, item 3).</Vazio>
        </Painel>
      </div>
    </PageGuard>
  );
}
