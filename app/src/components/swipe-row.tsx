"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { foldAway } from "@/lib/fold";
import { DeleteContactPopup } from "./delete-contact";
import { LinkButton, spring } from "./nav";

const OPEN = 168; // room for the two actions

// One open row at a time.
let closeOther: (() => void) | null = null;
function opened(close: () => void) {
  if (closeOther !== close) closeOther?.();
  closeOther = close;
}
function closed(close: () => void) {
  if (closeOther === close) closeOther = null;
}

/** Contact row: swipe left for "Details" and "Delete". The actions stretch in behind the row; a deleted row folds away. */
export function SwipeRow({ id, name, children }: { id: string; name: string; children: React.ReactNode }) {
  const row = useRef<HTMLLIElement>(null);
  const x = useMotionValue(0);
  const width = useTransform(x, (v) => Math.max(0, -v));
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const moved = useRef(false);
  const router = useRouter();

  const [close] = useState(() => function self() {
    setOpen(false);
    animate(x, 0, spring);
    closed(self);
  });
  const slide = (to: boolean) => {
    if (!to) return close();
    setOpen(true);
    animate(x, -OPEN, spring);
    opened(close);
  };

  return (
    <li ref={row} className="relative overflow-hidden border-t border-line first:border-t-0">
      <motion.div
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: -OPEN, right: 0 }}
        dragElastic={{ left: 0.12, right: 0 }}
        dragMomentum={false}
        style={{ x, touchAction: "pan-y" }}
        onPointerDownCapture={() => { moved.current = false; }}
        onDragStart={() => { moved.current = true; }}
        onDragEnd={(_, i) => slide(i.velocity.x < -250 || (i.velocity.x < 250 && x.get() < -OPEN / 2))}
        onClickCapture={(e) => {
          if (!moved.current && !open) return; // a normal tap opens the row's link
          e.preventDefault();
          e.stopPropagation();
          if (!moved.current) slide(false);
          moved.current = false;
        }}
      >
        <div onDragStartCapture={(e) => e.preventDefault()}>{children}</div>
      </motion.div>
      <motion.div style={{ width }} inert={!open} className="absolute inset-y-0 right-0 flex overflow-hidden text-[14px] font-semibold">
        <LinkButton href={`/contacts/${id}`} className="flex min-w-0 flex-1 items-center justify-center gap-1.5 overflow-hidden whitespace-nowrap bg-blue text-white">Details</LinkButton>
        <button type="button" className="min-w-0 flex-1 overflow-hidden whitespace-nowrap bg-red text-white" onClick={() => setAsking(true)}>Delete</button>
      </motion.div>
      <DeleteContactPopup
        id={id}
        name={name}
        open={asking}
        onClose={() => setAsking(false)}
        onDeleted={() => { slide(false); void foldAway(row.current).then(() => router.refresh()); }}
      />
    </li>
  );
}
