import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export interface AccessInfo {
  isAdmin: boolean;
  isCarrier: boolean;
  carrierName?: string | null;
  pages: string[];
  editPages: string[];
  perfil: string | null;
  userId: string;
}

export const getMyAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { getPageAccess } = await import("./access.server");
    const a = await getPageAccess(context.supabase, context.userId);
    return { ...a, userId: context.userId };
  });

