import { createFileRoute, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { SEM_LOGIN_CLIENTE } from "@/lib/modo";

// A raiz não tem página própria: quem está logado vai para o Faturamento, os demais para o login.
export const Route = createFileRoute("/")({
  ssr: false,
  beforeLoad: async () => {
    if (SEM_LOGIN_CLIENTE) throw redirect({ to: "/conexao-wk", replace: true });
    const { data } = await supabase.auth.getSession();
    throw redirect({ to: data.session ? "/faturamento" : "/auth", replace: true });
  },
});
