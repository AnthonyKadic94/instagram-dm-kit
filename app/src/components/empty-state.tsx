/** Empty screen that says what to do next. Put a button or link in children. */
export function EmptyState({ icon, title, text, children }: { icon: string; title: string; text: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-5 py-12 text-center">
      <span aria-hidden className="mb-3 text-3xl">{icon}</span>
      <p className="text-[17px] font-semibold">{title}</p>
      <p className="mt-1 text-[15px] text-muted">{text}</p>
      {children && <div className="mt-5 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}
