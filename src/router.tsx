import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { iniciarCacheNavegador, staleTimePadrao } from "./lib/cache-navegador";

export const getRouter = () => {
  // dados lidos do WK ficam guardados: trocar de página e voltar não lê de novo
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // período fechado: 12 h sem ler de novo; mês em aberto: 30 min ("Atualizar" força)
        staleTime: (q) => staleTimePadrao(q.queryKey),
        gcTime: 12 * 60 * 60 * 1000, // guarda por 12 h mesmo fora da página
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
    },
  });

  // dados já lidos ficam também no navegador (IndexedDB): F5 não lê o WK de novo
  iniciarCacheNavegador(queryClient);

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
