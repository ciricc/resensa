import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "../utils";

export interface ComboboxOption {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
}

interface ComboboxProps {
  options: ComboboxOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  className?: string;
  id?: string;
  disabled?: boolean;
  allowCustom?: boolean;
  /** "field" = bordered input-like trigger, "ghost" = borderless nav/panel row. */
  variant?: "field" | "ghost";
  leading?: ReactNode;
  ariaLabel?: string;
}

export function Combobox({
  options,
  value,
  onChange,
  placeholder = "",
  searchPlaceholder = "",
  emptyText = "",
  className,
  id,
  disabled = false,
  allowCustom = false,
  variant = "field",
  leading,
  ariaLabel,
}: ComboboxProps) {
  const { t } = useTranslation();
  const placeholderText = placeholder || t("common.select");
  const searchText = searchPlaceholder || t("common.search");
  const emptyTextValue = emptyText || t("common.nothing");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selected =
    options.find((o) => o.value === value) ??
    (value ? { value, label: value } : undefined);

  const filtered = useMemo(() => {
    const raw = query.trim();
    const q = raw.toLowerCase();
    const matched = !q
      ? options
      : options.filter(
          (o) =>
            o.label.toLowerCase().includes(q) || (o.sublabel ?? "").toLowerCase().includes(q)
        );
    if (allowCustom && raw && !options.some((o) => o.value.toLowerCase() === q)) {
      return [{ value: raw, label: raw, sublabel: t("common.custom") }, ...matched];
    }
    return matched;
  }, [options, query, allowCustom]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    const idx = options.findIndex((o) => o.value === value);
    setHighlight(idx >= 0 ? idx : 0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
    // Only reset the search when the popover opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    setHighlight(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${highlight}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [highlight, open]);

  const choose = (opt: ComboboxOption) => {
    onChange(opt.value);
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => Math.min(Math.max(filtered.length - 1, 0), h + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(0, h - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const opt = filtered[highlight];
      if (opt) choose(opt);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        id={id}
        type="button"
        aria-expanded={open}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          variant === "ghost"
            ? "flex h-11 w-full items-center justify-between gap-2 rounded-lg bg-transparent px-3 text-left text-base text-muted-foreground outline-none transition-colors hover:bg-secondary/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-zinc-600 disabled:pointer-events-none disabled:opacity-50"
            : "flex h-11 w-full items-center justify-between gap-2 rounded-lg border border-border bg-secondary px-3.5 text-left text-base text-foreground outline-none transition-colors hover:border-zinc-600 focus-visible:border-zinc-500 disabled:pointer-events-none disabled:opacity-50",
          open && (variant === "ghost" ? "bg-secondary text-foreground" : "border-zinc-500")
        )}
      >
        {selected ? (
          <span className="flex min-w-0 items-center gap-2">
            {leading}
            <span className="truncate">{selected.label}</span>
            {selected.badge && (
              <span className="shrink-0 rounded-full border border-border bg-card px-1.5 py-px text-[11px] font-semibold uppercase tracking-wide text-zinc-300">
                {selected.badge}
              </span>
            )}
          </span>
        ) : (
          <span className="truncate text-muted-foreground">{placeholderText}</span>
        )}
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180"
          )}
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-1.5 overflow-hidden rounded-lg border border-border bg-card shadow-2xl">
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={searchText}
              className="w-full bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div ref={listRef} className="max-h-64 overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <div className="px-2.5 py-3 text-sm text-muted-foreground">{emptyTextValue}</div>
            ) : (
              filtered.map((opt, i) => (
                <button
                  key={opt.value || "__empty"}
                  type="button"
                  data-index={i}
                  onMouseEnter={() => setHighlight(i)}
                  onClick={() => choose(opt)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-base outline-none transition-colors focus-visible:bg-secondary",
                    i === highlight ? "bg-secondary text-foreground" : "text-zinc-300"
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{opt.label}</span>
                    {opt.sublabel && (
                      <span className="block truncate text-sm text-muted-foreground">
                        {opt.sublabel}
                      </span>
                    )}
                  </span>
                  {opt.badge && (
                    <span className="shrink-0 rounded-full border border-border bg-card px-1.5 py-px text-[11px] font-semibold uppercase tracking-wide text-zinc-300">
                      {opt.badge}
                    </span>
                  )}
                  {opt.value === value && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-foreground" />
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
