// Páginas do Portal Comercial WK (leitura direta do WK Radar).
// As chaves têm o prefixo "wk_" porque a tabela page_permissions do Supabase é a mesma
// do portal atual: assim as liberações de um portal não se misturam com as do outro.
export const PAGE_KEYS = ["wk_notas", "wk_pedidos", "wk_faturamento", "wk_carteira"] as const;

export type PageKey = (typeof PAGE_KEYS)[number];

export const PAGE_LABELS: Record<PageKey, string> = {
  wk_notas: "Notas Fiscais",
  wk_pedidos: "Pedidos",
  wk_faturamento: "Faturamento (WK)",
  wk_carteira: "Carteira (WK)",
};

export const PAGE_PATHS: Record<PageKey | "acessos", string> = {
  wk_notas: "/notas",
  wk_pedidos: "/pedidos",
  wk_faturamento: "/faturamento",
  wk_carteira: "/carteira",
  acessos: "/acessos",
};

export const PAGES: { key: PageKey | "acessos"; label: string }[] = [
  ...PAGE_KEYS.map((key) => ({ key, label: PAGE_LABELS[key] })),
  { key: "acessos", label: "Acessos" },
];
