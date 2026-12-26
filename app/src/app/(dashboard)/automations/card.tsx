import { Morph } from "@/components/morph";
import { LinkButton } from "@/components/nav";

/** Cards are about as wide as they are high; on a phone they fill the width. */
export const CARD_GRID = "grid gap-4 sm:grid-cols-[repeat(auto-fill,minmax(300px,340px))]";

const MAIN = "btn w-full !bg-white !py-3 !text-[17px] !font-semibold !text-on-accent shadow-[0_3px_14px_rgba(20,21,23,0.16)]";

const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 10_000 ? `${Math.round(n / 1000)}K` : n.toLocaleString("en"));

/** One automation in the list: title, covers, the word, four small numbers and the way to the results. */
export function AutomationCard({ id, title, corner, covers, symbol = "∞", about, word, stats, open, results, children }: {
  id: string;
  title: React.ReactNode;
  /** Top right: the switch, or "Dummy data". */
  corner: React.ReactNode;
  covers: (string | null | undefined)[];
  /** Instead of covers: every post, or no post at all. */
  symbol?: React.ReactNode;
  /** What the covers and word mean, for screen readers. */
  about: string;
  word: string;
  stats: { label: string; value: number }[];
  /** Where a tap on the covers goes. */
  open: string;
  /** Null = it has never run, so there is nothing to see yet: the big button opens it instead. */
  results: string | null;
  /** The small buttons at the bottom. */
  children: React.ReactNode;
}) {
  const more = covers.length - 3;
  return (
    <Morph name={`card-${id}`}>
    <li data-shared={id} className="card flex min-w-0 flex-col gap-4 p-5">
      <div className="flex min-h-8 items-start justify-between gap-3">
        {title}
        {corner}
      </div>
      <LinkButton href={open} aria-label={about} className="flex items-center gap-3.5 transition active:scale-[0.98]">
        <span className="flex shrink-0">
          {covers.length ? (
            covers.slice(0, 3).map((src, i) => (
              <span key={i} className={`relative h-[92px] w-[66px] overflow-hidden rounded-2xl bg-off ring-2 ring-edge ${i ? "-ml-7" : ""}`}>
                {src && <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />}
                {i === 2 && more > 0 && <span className="num absolute inset-0 grid place-items-center bg-black/50 text-[15px] font-semibold text-white">+{more}</span>}
              </span>
            ))
          ) : (
            <span className="grid h-[92px] w-[66px] place-items-center rounded-2xl bg-fill text-2xl">{symbol}</span>
          )}
        </span>
        <span className="line-clamp-2 min-w-0 rounded-2xl bg-fill px-3.5 py-2 text-[15px] font-medium leading-tight [overflow-wrap:anywhere]">{word}</span>
      </LinkButton>
      <dl className="grid grid-cols-4 gap-2">
        {stats.map((s) => (
          <div key={s.label} className="flex min-w-0 flex-col-reverse">
            <dt className="mt-1 text-[11px] leading-none text-muted">{s.label}</dt>
            <dd className="num text-[17px] font-semibold leading-none tracking-[-0.02em]">{short(s.value)}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-auto space-y-3">
        {results
          ? <LinkButton href={results} prefetch transitionTypes={["zoom"]} className={MAIN}>See results</LinkButton>
          : <LinkButton href={open} prefetch className={MAIN}>Edit</LinkButton>}
        <div className="flex items-center gap-2">{children}</div>
      </div>
    </li>
    </Morph>
  );
}
