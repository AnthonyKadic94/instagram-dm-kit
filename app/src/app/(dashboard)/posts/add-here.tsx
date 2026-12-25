"use client";

import { useState, useTransition } from "react";
import { addPostToAutomation } from "../actions";

/** Puts this post in an automation that is already live for the same word. */
export function AddHere({ id, name, media }: { id: string; name: string; media: string }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="btn-danger btn-sm w-full !whitespace-normal" disabled={busy} onClick={() => start(async () => setError(await addPostToAutomation(id, media).catch(() => "No connection. Check your internet.")))}>
        {busy ? <><span className="spinner" /> Adding…</> : `Add to “${name}”`}
      </button>
      {error && <p role="alert" className="text-red">That didn&apos;t work: {error}</p>}
    </>
  );
}
