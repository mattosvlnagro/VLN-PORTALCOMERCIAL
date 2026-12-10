import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { iniciarCacheNavegador, staleTimePadrao } from "./lib/cache-navegador";

export const getRouter = () => {
  // dados lidos do WK ficam guardados: trocar de página e voltar não lê de novo
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // dados do WK: guardados até clicar em "Atualizar"; Supabase: 30 min / 12 h
        staleTime: (q) => staleTimePadrao(q.queryKey),
        gcTime: Infinity, // não descarta ao sair da página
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
