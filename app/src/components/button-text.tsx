import { BUTTON_LABEL_MAX } from "@/lib/types";

/** The text on a button, with a live count. Typing stops at Instagram's limit, and then the count turns red. */
export function ButtonText({ label, value, onChange, placeholder, className = "" }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  const full = value.length >= BUTTON_LABEL_MAX;
  return (
    <label className="block min-w-0">
      <span className="label flex justify-between gap-3">
        {label}
        <span className={`num shrink-0 ${full ? "font-bold text-red" : ""}`}>{value.length} / {BUTTON_LABEL_MAX}</span>
      </span>
      <input className={`input ${className}`} maxLength={BUTTON_LABEL_MAX} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
