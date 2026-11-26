/**
 * Variáveis de ambiente do servidor.
 * O Vite só repassa as variáveis VITE_* do .env; as do WK (sem VITE_, para nunca irem ao navegador)
 * são lidas aqui direto do arquivo .env da pasta do projeto — e relidas sempre que o arquivo muda,
 * sem precisar reiniciar o "npm run dev". Em produção não há .env: valem as variáveis cadastradas
 * no servidor (Netlify).
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

let cache: { mtime: number; vars: Record<string, string> } | null = null;

function lerArquivoEnv(): Record<string, string> {
  const caminho = join(process.cwd(), ".env");
  try {
    const mtime = statSync(caminho).mtimeMs;
    if (cache && cache.mtime === mtime) return cache.vars;
    const vars: Record<string, string> = {};
    for (const linha of readFileSync(caminho, "utf8")
      .replace(/^\uFEFF/, "")
      .split(/\r?\n/)) {
      const m = linha.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m) continue;
      let v = m[2] ?? "";
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      vars[m[1]!] = v;
    }
    cache = { mtime, vars };
    return vars;
  } catch {
    return {}; // sem .env (ex.: produção)
  }
}

export function envServidor(k: string): string {
  // O arquivo .env (quando existe, na máquina local) vale primeiro: assim uma alteração salva
  // passa a valer na hora, mesmo que o servidor tenha guardado o valor antigo ao iniciar.
  const doArquivo = lerArquivoEnv();
  if (k in doArquivo) return (doArquivo[k] ?? "").trim();
  return (process.env[k] ?? "").trim();
}

/**
 * Diagnóstico do .env sem expor valores: quantas vezes cada chave aparece
 * (a última vale) e se há linhas que não estão no formato CHAVE=valor.
 */
export function diagnosticoEnv(): {
  arquivo: string;
  existe: boolean;
  repetidas: string[];
  linhasInvalidas: number[];
} {
  const caminho = join(process.cwd(), ".env");
  try {
    const linhas = readFileSync(caminho, "utf8").replace(/^﻿/, "").split(/\r?\n/);
    const vezes: Record<string, number> = {};
    const invalidas: number[] = [];
    linhas.forEach((l, i) => {
      const t = l.trim();
      if (!t || t.startsWith("#")) return;
      const m = t.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=/);
      if (!m) invalidas.push(i + 1);
      else vezes[m[1]!] = (vezes[m[1]!] ?? 0) + 1;
    });
    return {
      arquivo: caminho,
      existe: true,
      repetidas: Object.entries(vezes)
        .filter(([, n]) => n > 1)
        .map(([k, n]) => `${k} (${n}x)`),
      linhasInvalidas: invalidas,
    };
  } catch {
    return { arquivo: caminho, existe: false, repetidas: [], linhasInvalidas: [] };
  }
}
