/**
 * Mapa das cargas ainda pendentes de entrega (saldo a faturar dos pedidos do WK).
 * Um ponto por cliente/município e linha (Granel · Gordura), tamanho pela tonelagem.
 * Coordenadas: sede do município (IBGE) — o WK não informa latitude/longitude.
 * Leaflet é carregado só no navegador.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as LMap, LayerGroup, CircleMarker } from "leaflet";
import type { PedidoLinha } from "@/lib/pedidos.server";
import { kgDoItem, resumido } from "@/lib/produto-resumo";
import { Check, MapPin, Truck, X } from "lucide-react";
import type { AlvoChamado, Chamado } from "@/lib/chamados.functions";

export type LinhaMapa = "Granel" | "Gordura" | "Ambos";

const COR: Record<"Granel" | "Gordura", string> = { Granel: "#E74D0F", Gordura: "#1D4ED8" };

interface ItemPonto {
  produto: string;
  unidade: string;
  pendente: number;
  toneladas: number;
}
interface PedidoPonto {
  id: string;
  numero: string;
  entrega: string | null;
  diasAtraso: number | null;
  itens: ItemPonto[];
  toneladas: number;
  remessaDe: string; // pedido de outro cliente entregue aqui (remessa)
  situacao: string;
  chamado: Chamado | null; // veículo já chamado para esta carga
}
export interface Ponto {
  chave: string;
  categoria: "Granel" | "Gordura";
  cliente: string;
  municipio: string;
  uf: string;
  lat: number;
  lng: number;
  pedidos: PedidoPonto[];
  toneladas: number;
  atrasado: boolean;
  chamado: boolean; // todos os pedidos do ponto com veículo chamado
}

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");

const nf = (v: number, d = 1) => v.toLocaleString("pt-BR", { maximumFractionDigits: d });
const dataBr = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");
const dataHora = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
};
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** Agrupa o saldo pendente dos pedidos em pontos do mapa. */
function montarPontos(
  pedidos: PedidoLinha[],
  coords: Record<string, [number, number]>,
  chamados: Record<string, Chamado>,
): { pontos: Ponto[]; semLocal: string[] } {
  const m = new Map<string, Ponto>();
  const semLocal = new Set<string>();
  for (const p of pedidos) {
    if (!p.aberto || p.situacao === "Cancelado") continue;
    for (const cat of ["Granel", "Gordura"] as const) {
      const itens = p.itens.filter((i) => !i.cancelado && i.pendente > 0 && i.categoria === cat);
      if (!itens.length) continue;
      const c = coords[`${p.uf.toUpperCase()}|${norm(p.municipio)}`];
      if (!c) {
        semLocal.add(`${p.cliente} (${p.municipio || "?"}/${p.uf || "?"})`);
        continue;
      }
      const chave = `${cat}|${p.clienteId || p.cliente}|${p.uf}|${norm(p.municipio)}`;
      let pt = m.get(chave);
      if (!pt) {
        pt = {
          chave,
          categoria: cat,
          cliente: p.cliente,
          municipio: p.municipio,
          uf: p.uf,
          lat: c[0],
          lng: c[1],
          pedidos: [],
          toneladas: 0,
          atrasado: false,
          chamado: false,
        };
        m.set(chave, pt);
      }
      const its: ItemPonto[] = itens.map((i) => ({
        produto:
          resumido(i.produtoCodigo, i.produto) === "OUTROS"
            ? i.produto
            : resumido(i.produtoCodigo, i.produto),
        unidade: i.unidade,
        pendente: i.pendente,
        toneladas:
          kgDoItem(i.produtoCodigo, i.produto, i.unidade, i.pendente, i.pendente * 1e6) / 1000,
      }));
      const t = its.reduce((s, i) => s + i.toneladas, 0);
      pt.pedidos.push({
        id: p.id,
        numero: p.numero || p.codigo,
        entrega: p.entrega,
        diasAtraso: p.diasAtraso,
        itens: its,
        toneladas: t,
        remessaDe: (p as PedidoLinha & { remessaDe?: string }).remessaDe ?? "",
        situacao: p.situacao || "—",
        chamado: chamados[`${p.id}|${cat}`] ?? null,
      });
      pt.toneladas += t;
      if (p.diasAtraso !== null) pt.atrasado = true;
    }
  }
  // clientes diferentes na mesma cidade: espalha um pouco em volta da sede do município
  const porLugar = new Map<string, Ponto[]>();
  for (const pt of m.values()) {
    const k = `${pt.lat},${pt.lng}`;
    porLugar.set(k, [...(porLugar.get(k) ?? []), pt]);
  }
  for (const grupo of porLugar.values()) {
    if (grupo.length < 2) continue;
    grupo.forEach((pt, i) => {
      const ang = (2 * Math.PI * i) / grupo.length;
      const r = 0.06 + 0.01 * grupo.length;
      pt.lat += r * Math.sin(ang);
      pt.lng += r * Math.cos(ang);
    });
  }
  return {
    pontos: [...m.values()].sort((a, b) => b.toneladas - a.toneladas),
    semLocal: [...semLocal].sort(),
  };
}

/** Texto "40 CX · 12 BD" das quantidades pendentes por unidade. */
function porUnidade(itens: ItemPonto[]) {
  const u = new Map<string, number>();
  for (const i of itens) u.set(i.unidade || "?", (u.get(i.unidade || "?") ?? 0) + i.pendente);
  return [...u].map(([k, v]) => `${nf(v, 2)} ${k}`).join(" · ");
}

function popupHtml(pt: Ponto, podeMarcar: boolean) {
  const linhas = pt.pedidos
    .map((p) => {
      const itens = p.itens
        .map(
          (i) =>
            `<tr><td style="padding:1px 8px 1px 0">${esc(i.produto)}</td><td style="text-align:right;white-space:nowrap">${nf(i.pendente, 2)} ${esc(i.unidade)}</td><td style="text-align:right;color:#64748b;white-space:nowrap;padding-left:8px">${nf(i.toneladas, 2)} t</td></tr>`,
        )
        .join("");
      const atraso =
        p.diasAtraso !== null
          ? ` <span style="color:#B3261E;font-weight:600">· ${p.diasAtraso} d de atraso</span>`
          : "";
      return `<div style="margin-top:8px"><div style="font-weight:600">Pedido ${esc(p.numero)} <span style="font-weight:400;color:#64748b">· entrega ${dataBr(p.entrega)}</span>${atraso}</div>${p.remessaDe ? `<div style="font-size:11px;color:#B45309;font-weight:600">Remessa de ${esc(p.remessaDe)}</div>` : ""}<div style="font-size:11px;color:#64748b">${esc(p.situacao)}${p.chamado ? ` · <b style="color:#15803D">veículo chamado em ${dataHora(p.chamado.em)}</b>` : ""}</div><table style="width:100%;font-size:12px">${itens}</table></div>`;
    })
    .join("");
  return `<div style="min-width:260px;max-width:360px;font-family:inherit">
    <div style="display:flex;align-items:center;gap:6px"><span style="width:10px;height:10px;border-radius:50%;background:${COR[pt.categoria]}"></span><span style="font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#64748b">${pt.categoria}</span></div>
    <div style="font-size:14px;font-weight:700;margin-top:2px">${esc(pt.cliente)}</div>
    <div style="color:#64748b">${esc(pt.municipio)}/${esc(pt.uf)} · <b style="color:#0f172a">${nf(pt.toneladas)} t</b> a entregar</div>
    <div style="max-height:260px;overflow:auto">${linhas}</div>
    ${
      podeMarcar
        ? `<button type="button" data-chamado="${pt.chamado ? "0" : "1"}" style="margin-top:10px;width:100%;display:flex;align-items:center;justify-content:center;gap:6px;padding:6px 10px;border-radius:6px;font-size:12px;font-weight:600;cursor:pointer;${
            pt.chamado
              ? "border:1px solid #CBD5E1;background:#fff;color:#334155"
              : "border:1px solid #15803D;background:#15803D;color:#fff"
          }">${pt.chamado ? "Desmarcar veículo chamado" : "Marcar veículo chamado (tira do mapa)"}</button>`
        : ""
    }
  </div>`;
}

export function MapaCargas({
  pedidos,
  linhaInicial,
  onFechar,
  chamados,
  podeMarcar,
  onMarcar,
}: {
  pedidos: PedidoLinha[];
  linhaInicial: LinhaMapa;
  onFechar: () => void;
  chamados: Record<string, Chamado>;
  podeMarcar: boolean;
  onMarcar: (alvos: AlvoChamado[], marcar: boolean) => Promise<void>;
}) {
  const [linha, setLinha] = useState<LinhaMapa>(linhaInicial);
  const [coords, setCoords] = useState<Record<string, [number, number]> | null>(null);
  const tela = true; // abre sempre em tela cheia
  const [sel, setSel] = useState<string | null>(null);
  const [pronto, setPronto] = useState(false);
  // filtro de situação do pedido (vazio = todas) e cargas com veículo já chamado
  const [situacoes, setSituacoes] = useState<Set<string>>(new Set());
  const [verChamados, setVerChamados] = useState(false);
  const [marcando, setMarcando] = useState("");
  const [erroMarcar, setErroMarcar] = useState("");
  const ajustarVista = useRef(true);
  const caixa = useRef<HTMLDivElement>(null);
  const mapa = useRef<LMap | null>(null);
  const camada = useRef<LayerGroup | null>(null);
  const marcadores = useRef(new Map<string, CircleMarker>());
  const leaflet = useRef<typeof import("leaflet") | null>(null);

  useEffect(() => setLinha(linhaInicial), [linhaInicial]);

  // coordenadas dos municípios (carregadas só quando o mapa aparece)
  useEffect(() => {
    let vivo = true;
    import("@/lib/municipios-coord.json").then((m) => {
      if (vivo) setCoords((m.default ?? m) as unknown as Record<string, [number, number]>);
    });
    return () => {
      vivo = false;
    };
  }, []);

  const { pontos: todosPontos, semLocal } = useMemo(
    () => (coords ? montarPontos(pedidos, coords, chamados) : { pontos: [], semLocal: [] }),
    [pedidos, coords, chamados],
  );
  // situações presentes (na linha escolhida), com quantos pedidos cada
  const opcoesSituacao = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const pt of todosPontos)
      if (linha === "Ambos" || pt.categoria === linha)
        for (const p of pt.pedidos) m.set(p.situacao, (m.get(p.situacao) ?? new Set()).add(p.id));
    return [...m].map(([s, ids]) => ({ s, n: ids.size })).sort((a, b) => b.n - a.n);
  }, [todosPontos, linha]);
  const qtdChamados = useMemo(
    () =>
      todosPontos
        .filter((pt) => linha === "Ambos" || pt.categoria === linha)
        .reduce((n, pt) => n + pt.pedidos.filter((p) => p.chamado).length, 0),
    [todosPontos, linha],
  );
  /** Aplica situação e veículo chamado pedido a pedido e refaz o total de cada ponto. */
  const pontos = useMemo(
    () =>
      todosPontos
        .map((pt): Ponto | null => {
          const ps = pt.pedidos.filter(
            (p) => (!situacoes.size || situacoes.has(p.situacao)) && (verChamados || !p.chamado),
          );
          if (!ps.length) return null;
          return {
            ...pt,
            pedidos: ps,
            toneladas: ps.reduce((s, p) => s + p.toneladas, 0),
            atrasado: ps.some((p) => p.diasAtraso !== null && !p.chamado),
            chamado: ps.every((p) => p.chamado),
          };
        })
        .filter((p): p is Ponto => p !== null),
    [todosPontos, situacoes, verChamados],
  );
  const visiveis = useMemo(
    () => pontos.filter((p) => linha === "Ambos" || p.categoria === linha),
    [pontos, linha],
  );
  // reenquadra o mapa só quando muda a linha ou a situação (marcar um ponto não mexe na vista)
  useEffect(() => {
    ajustarVista.current = true;
  }, [linha, situacoes]);

  async function marcar(pt: Ponto, valor: boolean) {
    setMarcando(pt.chave);
    setErroMarcar("");
    try {
      await onMarcar(
        pt.pedidos
          .filter((p) => Boolean(p.chamado) !== valor)
          .map((p) => ({
            pedidoId: p.id,
            categoria: pt.categoria,
            pedidoNumero: p.numero,
            cliente: pt.cliente,
          })),
        valor,
      );
    } catch (e) {
      setErroMarcar(e instanceof Error ? e.message : String(e));
    } finally {
      setMarcando("");
    }
  }
  const marcarRef = useRef(marcar);
  marcarRef.current = marcar;
  const resumo = useMemo(() => {
    const r = { Granel: { t: 0, c: 0 }, Gordura: { t: 0, c: 0, un: [] as ItemPonto[] } };
    for (const p of pontos) {
      r[p.categoria].t += p.toneladas;
      r[p.categoria].c += 1;
      if (p.categoria === "Gordura") r.Gordura.un.push(...p.pedidos.flatMap((x) => x.itens));
    }
    return r;
  }, [pontos]);

  // cria o mapa uma vez
  useEffect(() => {
    let vivo = true;
    (async () => {
      const L = (await import("leaflet")).default ?? (await import("leaflet"));
      await import("leaflet/dist/leaflet.css");
      if (!vivo || !caixa.current || mapa.current) return;
      leaflet.current = L as unknown as typeof import("leaflet");
      const m = L.map(caixa.current, {
        zoomControl: true,
        scrollWheelZoom: true,
        preferCanvas: true,
      }).setView([-10, -50], 4);
      // base cinza clara (Esri, sem chave) + nomes de cidades por cima
      const esri = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
      L.tileLayer(`${esri}/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, {
        attribution: "Mapa &copy; Esri, HERE, Garmin, &copy; OpenStreetMap",
        maxZoom: 16,
      }).addTo(m);
      L.tileLayer(`${esri}/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, {
        maxZoom: 16,
      }).addTo(m);
      camada.current = L.layerGroup().addTo(m);
      mapa.current = m;
      setTimeout(() => m.invalidateSize(), 50);
      setPronto(true);
    })();
    return () => {
      vivo = false;
      mapa.current?.remove();
      mapa.current = null;
    };
  }, []);

  // desenha os pontos
  useEffect(() => {
    const L = leaflet.current;
    const m = mapa.current;
    const g = camada.current;
    if (!L || !m || !g) return;
    g.clearLayers();
    marcadores.current.clear();
    const max = Math.max(1, ...visiveis.map((p) => p.toneladas));
    for (const pt of [...visiveis].sort((a, b) => b.toneladas - a.toneladas)) {
      const r = 7 + 23 * Math.sqrt(pt.toneladas / max);
      const mk = L.circleMarker([pt.lat, pt.lng], {
        radius: r,
        color: pt.chamado ? "#15803D" : pt.atrasado ? "#B3261E" : "#ffffff",
        weight: pt.atrasado || pt.chamado ? 3 : 2,
        dashArray: pt.chamado ? "4 3" : undefined,
        fillColor: pt.chamado ? "#9CA3AF" : COR[pt.categoria],
        fillOpacity: pt.chamado ? 0.55 : 0.78,
      })
        .bindTooltip(
          `<b>${esc(pt.cliente)}</b><br>${esc(pt.municipio)}/${esc(pt.uf)} · ${nf(pt.toneladas)} t`,
          {
            direction: "top",
          },
        )
        .bindPopup(popupHtml(pt, podeMarcar), { maxWidth: 380 });
      mk.on("click", () => setSel(pt.chave));
      // botão "veículo chamado" dentro do card do ponto
      mk.on("popupopen", (ev) => {
        const bt = ev.popup.getElement()?.querySelector<HTMLButtonElement>("button[data-chamado]");
        if (!bt) return;
        bt.onclick = () => {
          bt.disabled = true;
          bt.textContent = "Salvando…";
          void marcarRef.current(pt, bt.dataset["chamado"] === "1").then(() => mk.closePopup());
        };
      });
      g.addLayer(mk);
      marcadores.current.set(pt.chave, mk);
    }
    if (visiveis.length && ajustarVista.current) {
      ajustarVista.current = false;
      const b = L.latLngBounds([...visiveis.map((p) => [p.lat, p.lng] as [number, number])]);
      m.fitBounds(b, { paddingTopLeft: [40, 40], paddingBottomRight: [40, 90], maxZoom: 7 });
    }
  }, [visiveis, pronto, podeMarcar]);

  // Esc fecha; a página de trás não rola enquanto o mapa está aberto
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onFechar();
    window.addEventListener("keydown", k);
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", k);
      document.body.style.overflow = antes;
    };
  }, [onFechar]);

  function focar(pt: Ponto) {
    setSel(pt.chave);
    mapa.current?.flyTo([pt.lat, pt.lng], 8, { duration: 0.6 });
    setTimeout(() => marcadores.current.get(pt.chave)?.openPopup(), 650);
  }

  const totalVis = visiveis.reduce((s, p) => s + p.toneladas, 0);

  return (
    <div
      className={
        tela
          ? "fixed inset-0 z-[1000] flex flex-col gap-3 bg-background p-4"
          : "flex flex-col gap-3"
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-2">
          <div className="text-base font-semibold">Entregas pendentes no mapa</div>
          <div className="text-xs text-muted-foreground">
            Saldo dos pedidos em aberto, por cliente · segue os filtros da página
          </div>
        </div>
        <div className="inline-flex rounded-full border bg-card p-1">
          {(["Granel", "Gordura", "Ambos"] as LinhaMapa[]).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLinha(l)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-sm transition ${
                linha === l
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {l !== "Ambos" ? (
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: COR[l] }} />
              ) : null}
              {l === "Ambos" ? "Granel + Gordura" : l}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <span>
            <b style={{ color: COR.Granel }}>{nf(resumo.Granel.t)} t</b>{" "}
            <span className="text-muted-foreground">granel · {resumo.Granel.c} pontos</span>
          </span>
          <span>
            <b style={{ color: COR.Gordura }}>{nf(resumo.Gordura.t)} t</b>{" "}
            <span className="text-muted-foreground">
              gordura · {resumo.Gordura.c} pontos
              {resumo.Gordura.un.length ? ` · ${porUnidade(resumo.Gordura.un)}` : ""}
            </span>
          </span>
        </div>
        <button
          type="button"
          onClick={onFechar}
          className="ml-auto inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
          title="Fechar (Esc)"
        >
          <X className="h-4 w-4" />
          Fechar mapa
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-sm">
        <span className="mr-1 text-xs text-muted-foreground">Situação do pedido:</span>
        <button
          type="button"
          onClick={() => setSituacoes(new Set())}
          className={`rounded-full border px-2.5 py-0.5 text-xs ${
            !situacoes.size ? "border-foreground bg-foreground text-background" : "hover:bg-muted"
          }`}
        >
          Todas
        </button>
        {opcoesSituacao.map(({ s: sit, n }) => (
          <button
            key={sit}
            type="button"
            onClick={() =>
              setSituacoes((atual) => {
                const novo = new Set(atual);
                if (novo.has(sit)) novo.delete(sit);
                else novo.add(sit);
                return novo;
              })
            }
            className={`rounded-full border px-2.5 py-0.5 text-xs ${
              situacoes.has(sit)
                ? "border-foreground bg-foreground text-background"
                : "hover:bg-muted"
            }`}
          >
            {sit} <span className="opacity-70">({n})</span>
          </button>
        ))}
        <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs hover:bg-muted">
          <input
            type="checkbox"
            checked={verChamados}
            onChange={(e) => setVerChamados(e.target.checked)}
          />
          <Truck className="h-3.5 w-3.5" />
          Mostrar veículos já chamados ({qtdChamados})
        </label>
      </div>
      {erroMarcar ? (
        <div className="rounded-md border border-[#F2C7C3] bg-[#FBE4E2] px-3 py-1.5 text-xs text-[#B3261E]">
          {erroMarcar}
        </div>
      ) : null}

      <div className={`grid gap-3 lg:grid-cols-[1fr_340px] ${tela ? "min-h-0 flex-1" : ""}`}>
        <div className="relative overflow-hidden rounded-xl border">
          <div
            ref={caixa}
            className={tela ? "h-full min-h-[500px] w-full" : "h-[70vh] min-h-[560px] w-full"}
            style={{ background: "#e8eef3" }}
          />
          {!coords ? (
            <div className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
              Carregando mapa…
            </div>
          ) : null}
          <div className="pointer-events-none absolute bottom-3 left-3 z-[400] rounded-lg border bg-card/95 px-3 py-2 text-xs shadow-sm">
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-full" style={{ background: COR.Granel }} /> Granel
              <span
                className="ml-2 h-3 w-3 rounded-full"
                style={{ background: COR.Gordura }}
              />{" "}
              Gordura
            </div>
            <div className="mt-1 text-muted-foreground">
              Tamanho = toneladas a entregar · borda vermelha = pedido atrasado
              {verChamados ? " · cinza tracejado = veículo já chamado" : ""}
            </div>
          </div>
        </div>

        <div
          className={`flex flex-col overflow-hidden rounded-xl border bg-card ${
            tela ? "min-h-0" : "max-h-[70vh] min-h-[560px]"
          }`}
        >
          <div className="border-b px-3 py-2 text-sm">
            <b>{visiveis.length}</b> pontos · <b>{nf(totalVis)} t</b> a entregar
          </div>
          <div className="flex-1 overflow-auto">
            {visiveis.length === 0 ? (
              <div className="p-4 text-sm text-muted-foreground">
                {coords ? "Nenhuma carga pendente no filtro." : "Carregando…"}
              </div>
            ) : (
              visiveis.map((pt) => {
                const itens = pt.pedidos.flatMap((p) => p.itens);
                const prods = new Map<string, ItemPonto[]>();
                for (const i of itens) prods.set(i.produto, [...(prods.get(i.produto) ?? []), i]);
                return (
                  <div
                    key={pt.chave}
                    role="button"
                    tabIndex={0}
                    onClick={() => focar(pt)}
                    onKeyDown={(e) => e.key === "Enter" && focar(pt)}
                    className={`block w-full cursor-pointer border-b px-3 py-2 text-left text-sm hover:bg-muted/60 ${
                      sel === pt.chave ? "bg-muted" : ""
                    } ${pt.chamado ? "opacity-70" : ""}`}
                  >
                    <div className="flex items-start gap-2">
                      <span
                        className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ background: COR[pt.categoria] }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate font-medium">{pt.cliente}</span>
                          <span className="shrink-0 font-semibold tabular-nums">
                            {nf(pt.toneladas)} t
                          </span>
                        </div>
                        <div className="flex items-center gap-1 text-xs text-muted-foreground">
                          <MapPin className="h-3 w-3" />
                          {pt.municipio}/{pt.uf} · {pt.pedidos.length} pedido
                          {pt.pedidos.length > 1 ? "s" : ""}
                          {pt.atrasado ? (
                            <span className="ml-1 font-medium text-[#B3261E]">· atrasado</span>
                          ) : null}
                        </div>
                        {pt.pedidos.some((x) => x.remessaDe) ? (
                          <div className="text-xs font-medium text-[#B45309]">
                            Remessa de{" "}
                            {[...new Set(pt.pedidos.map((x) => x.remessaDe).filter(Boolean))].join(
                              ", ",
                            )}
                          </div>
                        ) : null}
                        <div className="mt-1 space-y-0.5 text-xs">
                          {[...prods].map(([nome, is]) => (
                            <div key={nome} className="flex justify-between gap-2">
                              <span className="truncate">{nome}</span>
                              <span className="shrink-0 tabular-nums text-muted-foreground">
                                {porUnidade(is)}
                              </span>
                            </div>
                          ))}
                        </div>
                        <div className="mt-1.5 flex items-center gap-2">
                          {pt.chamado ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D]">
                              <Check className="h-3.5 w-3.5" />
                              Veículo chamado
                              {pt.pedidos[0]?.chamado?.em
                                ? ` · ${dataHora(pt.pedidos[0].chamado.em)}`
                                : ""}
                            </span>
                          ) : null}
                          {podeMarcar ? (
                            <button
                              type="button"
                              disabled={marcando === pt.chave}
                              onClick={(e) => {
                                e.stopPropagation();
                                void marcar(pt, !pt.chamado);
                              }}
                              className={`ml-auto inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs disabled:opacity-50 ${
                                pt.chamado
                                  ? "hover:bg-muted"
                                  : "border-[#15803D] text-[#15803D] hover:bg-[#15803D]/10"
                              }`}
                              title={
                                pt.chamado
                                  ? "Volta a mostrar esta carga no mapa"
                                  : "Marca que o veículo já foi chamado e tira a carga do mapa"
                              }
                            >
                              <Truck className="h-3.5 w-3.5" />
                              {marcando === pt.chave
                                ? "Salvando…"
                                : pt.chamado
                                  ? "Desmarcar"
                                  : "Veículo chamado"}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          {semLocal.length ? (
            <div
              className="border-t px-3 py-2 text-xs text-muted-foreground"
              title={semLocal.join("\n")}
            >
              {semLocal.length} cliente(s) sem município reconhecido ficaram fora do mapa.
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
