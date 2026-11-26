// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  // Destino da publicação:
  //  - padrão: Netlify (gera dist/ + função do servidor em .netlify/)
  //  - Cloudflare Workers: rode com NITRO_PRESET=cloudflare-module (ver npm run build:cloudflare)
  nitro: {
    preset: process.env["NITRO_PRESET"] || "netlify",
    // Usado só no build do Cloudflare: nome do Worker (vira carteira-faturamento-vilanova.<sua-conta>.workers.dev)
    // (a opção "wrangler" existe no nitro, mas ainda não está nos tipos dele)
    cloudflare: { wrangler: { name: "portal-comercial-wk" } } as { nodeCompat?: boolean },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
