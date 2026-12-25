import { ViewTransition } from "react";
import { LinkButton } from "./nav";

/** The same thing on two pages (same name): on the way from one to the other it moves and grows instead of jumping. */
export function Morph({ name, children }: { name: string; children: React.ReactNode }) {
  return <ViewTransition name={name} share={{ "swipe-left": "none", "swipe-right": "none", default: name.startsWith("title-") ? "morph-title" : "morph" }} default="none">{children}</ViewTransition>;
}

/** "‹ Automations" above a results page. The card shrinks back into its place in the list (components/cards-in.tsx scrolls to it). Came from a reel: back to that reel. */
export function BackToAutomations({ reel }: { reel?: string }) {
  return (
    <LinkButton href={reel ? `/posts#reel-${reel}` : "/automations"} prefetch scroll={!!reel} transitionTypes={["zoom"]} className="card inline-flex h-10 items-center gap-1 !rounded-full pl-2.5 pr-4 text-[15px] font-medium transition active:scale-95">
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 18l-6-6 6-6" /></svg>
      {reel ? "Posts & Reels" : "Automations"}
    </LinkButton>
  );
}
