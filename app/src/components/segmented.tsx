"use client";

import { LiquidPill, LiquidStart } from "./liquid";

/** Pill group with a liquid ink thumb (design system: "Segmented control"). */
export function Segmented<T extends string>({ value, onChange, options, label, small }: { value: T; onChange: (v: T) => void; options: { id: T; label: React.ReactNode }[]; label: string; small?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className="relative inline-flex max-w-full flex-wrap rounded-[22px] bg-fill p-1">
      <LiquidPill active={value} />
      {options.map((o) => (
        <button
          key={o.id}
          data-liquid={value === o.id ? "on" : undefined}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`relative rounded-full font-medium ${small ? "h-9 px-2.5 text-[13px]" : "h-9 px-4 text-[14px]"}`}
        >
          {value === o.id && <LiquidStart />}
          <span className={`relative transition-colors ${value === o.id ? "text-on-ink" : "text-muted"}`}>{o.label}</span>
        </button>
      ))}
    </div>
  );
}
