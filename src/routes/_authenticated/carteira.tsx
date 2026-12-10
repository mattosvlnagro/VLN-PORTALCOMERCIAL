import { Link, createFileRoute } from "@tanstack/react-router";
import { ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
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
          <Vazio>
            <span className="max-w-md text-center">
              Esta visão ainda está em construção. Enquanto isso, os pedidos com saldo a faturar
              estão em <b>Pedidos → Em aberto</b>.
            </span>
            <Button asChild size="sm" className="mt-1 gap-1.5">
              <Link to="/pedidos">
                <ClipboardList className="h-4 w-4" />
                Abrir Pedidos
              </Link>
            </Button>
          </Vazio>
        </Painel>
      </div>
    </PageGuard>
  );
}
