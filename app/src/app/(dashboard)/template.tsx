"use client";

import { ViewTransition } from "react";
import { usePathname } from "next/navigation";
import { CardsIn } from "@/components/cards-in";

/**
 * Re-mounts on every page change. Menu links say which way to swipe (see swipe() in nav.tsx):
 * the old page moves a little and fades out, then the new one fades in. Any other link gives a short fade.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  // Next only re-mounts this when the first part of the address changes; within Automations every page counts.
  const path = usePathname();
  return (
    <ViewTransition
      key={path.startsWith("/automations") ? path : "page"}
      enter={{ "swipe-left": "swipe-left", "swipe-right": "swipe-right", zoom: "page-zoom", default: "page-fade" }}
      exit={{ "swipe-left": "swipe-left", "swipe-right": "swipe-right", zoom: "page-zoom", default: "none" }}
      default="none"
    >
      <CardsIn>{children}</CardsIn>
    </ViewTransition>
  );
}
