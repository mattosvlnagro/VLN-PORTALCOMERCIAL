/**
 * Lê a planilha "CONTROLE DE MOVIMENTAÇÕES CARGA E DESCARGA" (.xlsb / .xlsx) no navegador
 * e converte cada linha para a Cadência (histórico).
 *
 * Colunas (a partir da linha 6): PLACA, MOTORISTA, TRANSPORTADORA, CAP. VEÍCULO, EMPRESA,
 * MOVIMENTO, PRODUTO, DESTINO, OPERAÇÃO, CHECK-IN (DATA, HORA), 1ª PESAGEM (DATA, HORA, PESO),
 * 2ª PESAGEM (DATA, HORA, PESO), PESO LÍQ., OCUPAÇÃO, ENTREGA NF (DATA, HORA), STATUS.
 */
import type { LinhaPlanilha } from "./cadencia.functions";
import type { StatusCadencia } from "./cadencia.functions";
import { PLACA_OK, formatarPlaca } from "./cadencia-ui";

const pad = (n: number) => String(n).padStart(2, "0");
const texto = (v: unknown) => (v == null ? "" : String(v).replace(/\s+/g, " ").trim());
const numero = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

/** Data da planilha: número de série do Excel ou texto com erro de digitação ("08/082023"). */
function dia(v: unknown): { a: number; m: number; d: number } | null {
  if (typeof v === "number") {
    if (v < 43000 || v > 60000) return null; // fora de 2017–2064: valor errado
    const dt = new Date(Math.round((v - 25569) * 86400000));
    return { a: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
  }
  const dig = texto(v).replace(/\D/g, "");
  if (dig.length < 7) return null;
  const d = Number(dig.slice(0, 2));
  const m = Number(dig.slice(2, 4));
  const a = 2000 + Number(dig.slice(-2));
  if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12)) return null;
  return { a, m, d };
}
/** Hora: fração do dia (0,7576) ou texto "09;52" / "03.43". */
function minutos(v: unknown): number {
  if (typeof v === "number") return Math.round((v % 1) * 1440);
  const m = texto(v).match(/(\d{1,2})\D+(\d{2})/);
  return m ? Math.min(1439, Number(m[1]) * 60 + Number(m[2])) : 0;
}
/** Data + hora de Belém (UTC-3) em ISO. */
function quando(d: unknown, h: unknown): string | null {
  const x = dia(d);
  if (!x) return null;
  const min = minutos(h);
  return `${x.a}-${pad(x.m)}-${pad(x.d)}T${pad(Math.floor(min / 60))}:${pad(min % 60)}:00-03:00`;
}

const OPERACAO: Record<string, string> = {
  TRANSFERENCIA: "TRANSFERÊNCIA",
  TRANFERENCIA: "TRANSFERÊNCIA",
  DEVOLUCAO: "DEVOLUÇÃO",
};

export interface ResultadoLeitura {
  linhas: LinhaPlanilha[];
  avisos: string[];
  de: string | null;
  ate: string | null;
}

export async function lerPlanilhaCadencia(arquivo: File): Promise<ResultadoLeitura> {
  const XLSX = await import("xlsx");
  // sheetRows: a planilha tem formatação em milhares de linhas vazias; lê só o necessário
  const wb = XLSX.read(await arquivo.arrayBuffer(), { type: "array", sheetRows: 50000 });
  const aba = wb.Sheets[wb.SheetNames[0]!];
  if (!aba) throw new Error("A planilha não tem abas.");
  const grade = XLSX.utils.sheet_to_json<unknown[]>(aba, {
    header: 1,
    raw: true,
    defval: null,
    blankrows: true, // mantém a numeração das linhas do Excel
  });
  // linha do cabeçalho: a que começa com "PLACA"
  const ini = grade.findIndex((r) => texto(r?.[0]).toUpperCase() === "PLACA");
  if (ini < 0) throw new Error('Não achei o cabeçalho "PLACA" na primeira aba.');

  const linhas: LinhaPlanilha[] = [];
  const avisos: string[] = [];
  let ultimoCheckin: string | null = null;
  const vistos = new Map<string, number>();
  for (let i = ini + 1; i < grade.length; i++) {
    const r = grade[i] ?? [];
    const c = (k: number) => r[k];
    if (![0, 1, 2, 5, 6, 7].some((k) => texto(c(k)))) continue; // linha vazia
    const nLinha = i + 1;
    const placaBruta = texto(c(0)).toUpperCase();
    // só corrige o formato quando tem exatamente 7 letras/números (senão importa como está)
    const placaFmt =
      placaBruta.replace(/[^A-Z0-9]/g, "").length === 7 ? formatarPlaca(placaBruta) : "";
    const placa = PLACA_OK.test(placaFmt) ? placaFmt : placaBruta.slice(0, 12) || "SEM PLACA";
    if (placa !== placaFmt)
      avisos.push(
        `Linha ${nLinha}: placa "${placaBruta || "(vazia)"}" fora do padrão — importada como "${placa}".`,
      );

    let checkin = quando(c(9), c(10));
    if (!checkin) {
      checkin = quando(c(11), c(12)) ?? ultimoCheckin;
      avisos.push(
        `Linha ${nLinha}: data do check-in inválida ("${texto(c(9))}"), usei ${checkin ? checkin.slice(0, 10) : "—"}.`,
      );
    }
    if (!checkin) continue;
    if (Date.parse(checkin) > Date.now() + 86_400_000)
      avisos.push(
        `Linha ${nLinha}: check-in no futuro (${checkin.slice(0, 10)}) — confira a data.`,
      );
    ultimoCheckin = checkin;

    const movBruto = texto(c(5)).toUpperCase();
    const movimento = movBruto.includes("DESCAR") ? "DESCARREGAR" : "CARREGAR";
    const movNormal = /^(CARREGAR|DESCARREGAR)$/.test(movBruto);
    const op = texto(c(8)).toUpperCase();
    const pes1 = quando(c(11), c(12));
    const pes2 = quando(c(14), c(15));
    const nf = quando(c(19), c(20));
    const stBruto = texto(c(21)).toUpperCase();
    let status: StatusCadencia = "FINALIZADO";
    if (stBruto === "PATIO" || stBruto === "PÁTIO") status = "PATIO";
    else if (stBruto === "EMBARQUE") status = "EMBARQUE";
    else if (stBruto === "AGUARDANDO PEDIDO") status = pes2 ? "AGUARDANDO_PEDIDO" : "CHECKIN";
    else if (stBruto === "CANCELADO") status = "CANCELADO";

    // chave: mesma placa + check-in + movimento (repetida na planilha: numera)
    const base = `${placa}|${checkin.slice(0, 16)}|${movimento}`;
    const rep = (vistos.get(base) ?? 0) + 1;
    vistos.set(base, rep);

    linhas.push({
      chave: rep > 1 ? `${base}|${rep}` : base,
      placa,
      motorista: texto(c(1)).toUpperCase(),
      transportadora: texto(c(2)).toUpperCase(),
      capacidade: numero(c(3)),
      empresa: texto(c(4)).toUpperCase().replace(/^-$/, "") || "VNA",
      movimento,
      produto: texto(c(6)).toUpperCase(),
      destino: texto(c(7)).toUpperCase(),
      operacao: OPERACAO[op] ?? op,
      checkin,
      embarqueEm: pes1,
      aguardandoPedidoEm: movimento === "CARREGAR" ? pes2 : null,
      saida: status === "FINALIZADO" ? (nf ?? pes2 ?? pes1) : null,
      pesoEntrada: numero(c(13)),
      pesoSaida: numero(c(16)),
      pesoLiquido: numero(c(17)),
      status,
      observacao: movNormal || !movBruto ? "" : `Movimento na planilha: ${movBruto}`,
    });
  }
  const datas = linhas.map((l) => l.checkin).sort();
  return { linhas, avisos, de: datas[0] ?? null, ate: datas[datas.length - 1] ?? null };
}
