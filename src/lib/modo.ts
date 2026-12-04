/**
 * Modo sem login: DESLIGADO.
 * O portal sempre usa o login do Supabase, também no "npm run dev" local — assim o mesmo
 * usuário vale para todas as páginas (inclusive as Ordens, que gravam no Supabase).
 * A variável VITE_SEM_LOGIN do .env é ignorada.
 */
export const SEM_LOGIN_CLIENTE: boolean = false;

export function semLoginServidor(): boolean {
  return false;
}
