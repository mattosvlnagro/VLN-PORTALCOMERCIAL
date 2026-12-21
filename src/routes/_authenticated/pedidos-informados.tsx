import { createFileRoute, redirect } from "@tanstack/react-router";

// Página removida: a informação de faturamento (valor e lotes) agora é
// preenchida dentro de cada Ordem de carregamento ("Informação para Faturamento").
export const Route = createFileRoute("/_authenticated/pedidos-informados")({
  beforeLoad: () => {
    throw redirect({ to: "/ordens" });
  },
});
