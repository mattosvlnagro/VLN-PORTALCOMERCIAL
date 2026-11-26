import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { getMyAccess, type AccessInfo } from "@/lib/access.functions";
import { PAGE_KEYS, type PageKey } from "@/lib/pages";
import { SEM_LOGIN_CLIENTE } from "@/lib/modo";

// Modo sem login (só local): acesso de administrador a tudo.
const ACESSO_LOCAL: AccessInfo = {
  isAdmin: true,
  isCarrier: false,
  pages: [...PAGE_KEYS, "acessos"],
  editPages: [...PAGE_KEYS],
  perfil: "Administrador (modo local)",
  userId: "local",
};

export function useAccess(): {
  access: AccessInfo | undefined;
  isLoading: boolean;
} {
  const { data, isLoading } = useQuery({
    queryKey: ["my-access"],
    queryFn: () => getMyAccess(),
    enabled: !SEM_LOGIN_CLIENTE,
  });
  if (SEM_LOGIN_CLIENTE) return { access: ACESSO_LOCAL, isLoading: false };
  return { access: data, isLoading };
}

export function PageGuard({ page, children }: { page: PageKey | "acessos"; children: ReactNode }) {
  const { access, isLoading } = useAccess();
  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-sm text-muted-foreground">
        Carregando…
      </div>
    );
  }
  if (!access?.pages.includes(page)) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center px-4">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold">Acesso não liberado</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Solicite ao administrador a liberação desta página.
          </p>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

export function AdminOnly({ children }: { children: ReactNode }) {
  const { access, isLoading } = useAccess();
  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-sm text-muted-foreground">
        Carregando…
      </div>
    );
  }
  if (!access?.isAdmin) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center px-4">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold">Área do administrador</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Somente administradores podem acessar esta página.
          </p>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}
