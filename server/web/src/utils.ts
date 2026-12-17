import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const btnBase =
  "inline-flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-4 text-base font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-zinc-600 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none";

export const btnSecondary = cn(
  btnBase,
  "border-border bg-secondary text-foreground hover:border-zinc-600"
);

export const btnPrimary = cn(
  btnBase,
  "border-primary bg-primary font-semibold text-primary-foreground hover:opacity-90 disabled:border-transparent disabled:bg-transparent disabled:font-medium disabled:text-muted-foreground/60 disabled:opacity-100"
);

export const btnDanger = cn(
  btnBase,
  "border-border bg-secondary text-red-400 hover:border-red-900/60 hover:bg-red-950/30 hover:text-red-300 disabled:border-border disabled:bg-transparent disabled:text-muted-foreground disabled:opacity-40"
);

export const inputCls =
  "h-11 w-full rounded-lg border border-border bg-secondary px-3.5 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground hover:border-zinc-600 focus:border-zinc-500";

export const labelCls = "block text-base font-medium text-muted-foreground";
