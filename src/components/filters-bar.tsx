import { useMemo, useState, type ReactNode } from "react";
import { Check, ChevronsUpDown, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
export interface FilterOption {
  value: string;
  label: string;
}

export interface FilterDef {
  key: string;
  label: string;
  type: "text" | "date" | "select" | "combo";
  /** Opções do tipo "select". */
  options?: string[];
  /** Opções do tipo "combo" (lista pesquisável). */
  items?: FilterOption[];
  /** Permite escolher vários valores (tipo "combo"). */
  multiple?: boolean;
  placeholder?: string;
}

/** Campos mais largos (nomes longos). */
const WIDE_KEYS = new Set(["cliente", "produto", "representante"]);

export function FiltersBar({
  defs,
  values,
  onChange,
  onSearch,
  onClear,
}: {
  defs: FilterDef[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  onSearch: () => void;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      {defs.map((d) => (
        <div key={d.key} className={d.type === "combo" && WIDE_KEYS.has(d.key) ? "w-56" : "w-40"}>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">{d.label}</label>
          {d.type === "select" ? (
            <Select
              value={values[d.key] || "all"}
              onValueChange={(v) => onChange(d.key, v === "all" ? "" : v)}
            >
              <SelectTrigger className="h-8 w-full bg-card">
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {(d.options ?? []).map((o) => (
                  <SelectItem key={o} value={o}>
                    {o}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : d.type === "combo" && d.multiple ? (
            <MultiComboFilter
              items={d.items ?? []}
              value={values[d.key] ?? ""}
              onChange={(v) => onChange(d.key, v)}
              placeholder={d.placeholder ?? "Todos"}
            />
          ) : d.type === "combo" ? (
            <ComboFilter
              items={d.items ?? []}
              value={values[d.key] ?? ""}
              onChange={(v) => onChange(d.key, v)}
              placeholder={d.placeholder ?? "Todos"}
            />
          ) : (
            <Input
              type={d.type}
              placeholder={d.placeholder ?? "Digite…"}
              value={values[d.key] ?? ""}
              onChange={(e) => onChange(d.key, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onSearch();
              }}
              className="h-8 bg-card"
            />
          )}
        </div>
      ))}
      <Button size="sm" onClick={onSearch}>
        Filtrar
      </Button>
      <Button size="sm" variant="outline" onClick={onClear}>
        Limpar
      </Button>
    </div>
  );
}

const MAX_VISIBLE = 100;

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * Lista pesquisável com os valores existentes no banco. Também aceita
 * buscar pelo texto digitado (busca parcial), como o filtro antigo.
 */
function ComboFilter({
  items,
  value,
  onChange,
  placeholder,
}: {
  items: FilterOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const selectedLabel = useMemo(
    () => items.find((i) => i.value === value)?.label ?? value,
    [items, value],
  );

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return items;
    return items.filter((i) => normalize(i.label).includes(q));
  }, [items, query]);

  const typed = query.trim();
  const exact = items.some(
    (i) => normalize(i.value) === normalize(typed) || normalize(i.label) === normalize(typed),
  );

  function pick(v: string) {
    onChange(v);
    setOpen(false);
    setQuery("");
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          className="flex h-8 w-full items-center justify-between gap-1 rounded-md border border-input bg-card px-2.5 text-left text-sm shadow-xs outline-none transition-colors hover:border-ring/60 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          title={selectedLabel || undefined}
        >
          <span className={`truncate ${value ? "" : "text-muted-foreground"}`}>
            {value ? selectedLabel : placeholder}
          </span>
          {value ? (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Limpar filtro"
              className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onChange("");
              }}
            >
              <X className="h-3.5 w-3.5" />
            </span>
          ) : (
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                const first = filtered[0];
                if (typed && !exact) pick(typed);
                else if (first) pick(first.value);
              }
            }}
            placeholder="Pesquisar…"
            className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="max-h-72 overflow-y-auto p-1">
          <OptionRow label="Todos" selected={!value} onSelect={() => pick("")} muted />
          {typed && !exact ? (
            <OptionRow
              label={`Contém “${typed}”`}
              selected={false}
              onSelect={() => pick(typed)}
              muted
            />
          ) : null}
          {filtered.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-muted-foreground">
              {items.length === 0 ? "Nenhum valor no banco ainda." : "Nada encontrado."}
            </p>
          ) : (
            filtered
              .slice(0, MAX_VISIBLE)
              .map((i) => (
                <OptionRow
                  key={i.value}
                  label={i.label}
                  selected={i.value === value}
                  onSelect={() => pick(i.value)}
                />
              ))
          )}
          {filtered.length > MAX_VISIBLE ? (
            <p className="px-3 py-2 text-center text-[11px] text-muted-foreground">
              Mostrando {MAX_VISIBLE} de {filtered.length}. Digite para refinar.
            </p>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Valor de filtro com vários itens, separados por "|":
 * "=CÓDIGO" para itens escolhidos da lista e texto livre para "Contém …".
 */
function parseMulti(value: string): string[] {
  return value
    .split("|")
    .map((t) => t.trim())
    .filter(Boolean);
}

/** Lista pesquisável com seleção de vários itens (caixas de marcação). */
function MultiComboFilter({
  items,
  value,
  onChange,
  placeholder,
}: {
  items: FilterOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const tokens = useMemo(() => parseMulti(value), [value]);
  const selectedCodes = useMemo(
    () => new Set(tokens.filter((t) => t.startsWith("=")).map((t) => t.slice(1))),
    [tokens],
  );
  const labelFor = (t: string) =>
    t.startsWith("=")
      ? (items.find((i) => i.value === t.slice(1))?.label ?? t.slice(1))
      : `Contém “${t}”`;

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return items;
    return items.filter((i) => normalize(i.label).includes(q));
  }, [items, query]);

  const typed = query.trim();
  const setTokens = (next: string[]) => onChange([...new Set(next)].join("|"));
  const toggle = (code: string) =>
    setTokens(
      selectedCodes.has(code) ? tokens.filter((t) => t !== `=${code}`) : [...tokens, `=${code}`],
    );
  const remove = (t: string) => setTokens(tokens.filter((x) => x !== t));

  const summary =
    tokens.length === 0
      ? placeholder
      : tokens.length === 1
        ? labelFor(tokens[0]!)
        : `${tokens.length} selecionados`;

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          className="flex h-8 w-full items-center justify-between gap-1 rounded-md border border-input bg-card px-2.5 text-left text-sm shadow-xs outline-none transition-colors hover:border-ring/60 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          title={tokens.map(labelFor).join("\n") || undefined}
        >
          <span className={`truncate ${tokens.length ? "" : "text-muted-foreground"}`}>
            {summary}
          </span>
          {tokens.length ? (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Limpar filtro"
              className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onChange("");
              }}
            >
              <X className="h-3.5 w-3.5" />
            </span>
          ) : (
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 p-0">
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && typed) {
                e.preventDefault();
                setTokens([...tokens, typed]);
                setQuery("");
              }
            }}
            placeholder="Pesquisar e marcar vários…"
            className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>

        {tokens.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 border-b p-2">
            {tokens.map((t) => (
              <span
                key={t}
                className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground"
              >
                <span className="truncate">{labelFor(t)}</span>
                <button
                  type="button"
                  aria-label="Remover"
                  className="rounded-full p-0.5 hover:bg-black/10"
                  onClick={() => remove(t)}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <div className="max-h-72 overflow-y-auto p-1">
          {typed ? (
            <OptionRow
              label={`Adicionar “contém ${typed}”`}
              selected={false}
              onSelect={() => {
                setTokens([...tokens, typed]);
                setQuery("");
              }}
              muted
            />
          ) : null}
          {filtered.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-muted-foreground">
              {items.length === 0 ? "Nenhum valor no banco ainda." : "Nada encontrado."}
            </p>
          ) : (
            filtered
              .slice(0, MAX_VISIBLE)
              .map((i) => (
                <OptionRow
                  key={i.value}
                  label={i.label}
                  selected={selectedCodes.has(i.value)}
                  onSelect={() => toggle(i.value)}
                  checkbox
                />
              ))
          )}
          {filtered.length > MAX_VISIBLE ? (
            <p className="px-3 py-2 text-center text-[11px] text-muted-foreground">
              Mostrando {MAX_VISIBLE} de {filtered.length}. Digite para refinar.
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2 border-t p-2">
          <button
            type="button"
            className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
            disabled={tokens.length === 0}
            onClick={() => onChange("")}
          >
            Limpar seleção
          </button>
          <Button size="sm" onClick={() => setOpen(false)}>
            Pronto{tokens.length ? ` (${tokens.length})` : ""}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function OptionRow({
  label,
  selected,
  onSelect,
  muted,
  checkbox,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
  muted?: boolean;
  checkbox?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground ${muted ? "text-muted-foreground" : ""} ${selected ? "bg-accent/60 font-medium" : ""}`}
    >
      {checkbox ? (
        <span
          aria-hidden="true"
          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${selected ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card"}`}
        >
          {selected ? <Check className="h-3 w-3" /> : null}
        </span>
      ) : (
        <Check
          className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${selected ? "opacity-100" : "opacity-0"}`}
        />
      )}
      <span className="break-words">{label}</span>
    </button>
  );
}

export function StatCard({
  label,
  value,
  hint,
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border bg-card p-4 shadow-[0_10px_28px_rgba(10,24,14,0.06)]">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className="mt-1 text-2xl font-bold tabular-nums text-secondary-foreground">{value}</div>
      {hint ? <div className="mt-1 text-xs text-muted-foreground">{hint}</div> : null}
      {children}
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
      {message}
    </div>
  );
}
