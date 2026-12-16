// Páginas do Portal Comercial WK (leitura direta do WK Radar).
// As chaves têm o prefixo "wk_" porque a tabela page_permissions do Supabase é a mesma
// do portal atual: assim as liberações de um portal não se misturam com as do outro.
export const PAGE_KEYS = [
  "wk_notas",
  "wk_pedidos",
  "wk_pedidos_informados",
  "wk_faturamento",
  "wk_carteira",
  "wk_relatorios",
  "wk_ordens",
  "wk_programacao",
  "wk_lotes",
  "wk_cadencia",
] as const;

export type PageKey = (typeof PAGE_KEYS)[number];

export const PAGE_LABELS: Record<PageKey, string> = {
  wk_notas: "Notas Fiscais",
  wk_pedidos: "Pedidos",
  wk_pedidos_informados: "Pedidos informados",
  wk_faturamento: "Faturamento (WK)",
  wk_carteira: "Carteira (WK)",
  wk_relatorios: "Relatórios avançados",
  wk_ordens: "Ordem de carregamento",
  wk_programacao: "Programação de carregamento",
  wk_lotes: "Lotes e validade",
  wk_cadencia: "Cadência (pátio)",
};

export const PAGE_PATHS: Record<PageKey | "acessos", string> = {
  wk_notas: "/notas",
  wk_pedidos: "/pedidos",
  wk_pedidos_informados: "/pedidos-informados",
  wk_faturamento: "/faturamento",
  wk_carteira: "/carteira",
  wk_relatorios: "/relatorios-avancados",
  wk_ordens: "/ordens",
  wk_programacao: "/programacao",
  wk_lotes: "/lotes",
  wk_cadencia: "/cadencia",
  acessos: "/acessos",
};

export const PAGES: { key: PageKey | "acessos"; label: string }[] = [
  ...PAGE_KEYS.map((key) => ({ key, label: PAGE_LABELS[key] })),
  { key: "acessos", label: "Acessos" },
];
