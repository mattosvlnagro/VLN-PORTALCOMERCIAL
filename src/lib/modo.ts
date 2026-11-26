/**
 * Modo sem login (temporário, enquanto o login com o Supabase não é configurado).
 *
 * Só vale no "npm run dev" (máquina local) E com SEM_LOGIN=1 no .env.
 * Em qualquer build publicado (npm run build) ele fica desligado e o login volta a ser exigido,
 * mesmo que a variável esteja definida — assim os dados do WK nunca ficam abertos na internet.
 */
export const SEM_LOGIN_CLIENTE: boolean =
  import.meta.env.DEV && import.meta.env["VITE_SEM_LOGIN"] === "1";

export function semLoginServidor(): boolean {
  return (
    import.meta.env.DEV &&
    ((typeof process !== "undefined" && process.env["SEM_LOGIN"] === "1") ||
      import.meta.env["VITE_SEM_LOGIN"] === "1")
  );
}
