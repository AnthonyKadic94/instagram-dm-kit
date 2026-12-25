"use client";

import { ButtonText } from "./button-text";
import { Eye, RevealArea } from "./private";
import { useRef, useState } from "react";
import { saveLibraryItem, startUpload } from "@/app/(dashboard)/automations/library/actions";
import { attachmentType, FILE_TYPES, fileProblem, fileSize, hasButton, itemProblem, mimeOf, type LibraryEntry, type LibraryInput } from "@/lib/library-items";
import { textLimit, textSize } from "@/lib/types";
import { Segmented } from "./segmented";

/** Straight from the browser to the storage, with progress. */
function put(url: string, file: File, mime: string, onProgress: (part: number) => void) {
  return new Promise<void>((done, fail) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("Content-Type", mime);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => (x.status < 300 ? done() : fail(new Error("The upload failed. Try again.")));
    x.onerror = () => fail(new Error("The upload stopped. Check your internet and try again."));
    x.send(file);
  });
}

const DEFAULT_TEXT = "Hey {first_name}! Here you go 👇";

/** Adds or changes a file, link or ready-made message. linksOnly = only things that can sit behind a button. */
export function LibraryForm({ item, linksOnly, onSaved, onCancel }: { item?: LibraryEntry; linksOnly?: boolean; onSaved: (i: LibraryEntry) => void; onCancel: () => void }) {
  const [f, setF] = useState<LibraryInput>(() => (item ? { id: item.id, title: item.title, kind: item.kind, text: item.text, button_label: item.button_label, send_as: item.send_as, url: item.url } : { title: "", kind: "file", text: DEFAULT_TEXT, button_label: "Open it", send_as: "button", url: "" }));
  const [picked, setPicked] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const uploaded = useRef<{ file: File; path: string } | null>(null); // so a second try doesn't upload again
  const field = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<LibraryInput>) => { setError(null); setF((p) => ({ ...p, ...patch })); };

  const file = picked ? { name: picked.name, size: picked.size, mime: mimeOf(picked.name) || "" } : item?.kind === "file" ? item.file : undefined;
  const asFile = attachmentType(file);
  const shown = { ...f, send_as: asFile ? f.send_as : ("button" as const) };
  const button = hasButton(shown);
  const used = textSize(f.text, button);
  const busy = progress !== null;

  function choose(next: File | undefined) {
    if (!next) return;
    const problem = fileProblem(next.name, next.size);
    if (problem) return setError(problem);
    setPicked(next);
    set(f.title.trim() ? {} : { title: next.name.replace(/\.\w+$/, "").replace(/[_-]+/g, " ").slice(0, 60) });
  }

  async function save() {
    const url = f.url?.trim() || "";
    const input: LibraryInput = { ...shown, url: url && !/^https?:\/\//i.test(url) ? `https://${url}` : url };
    if (f.kind === "file" && file) input.file = { path: item?.file?.path || "new", name: file.name };
    const problem = itemProblem(input);
    if (problem) return setError(problem);
    setError(null);
    setProgress(0);
    try {
      if (f.kind === "file" && picked) {
        if (uploaded.current?.file !== picked) {
          const r = await startUpload(picked.name, picked.size);
          if (!r.ok) throw new Error(r.error);
          await put(r.data.url, picked, r.data.mime, setProgress);
          uploaded.current = { file: picked, path: r.data.path };
        }
        input.file = { path: uploaded.current.path, name: picked.name };
      }
      setProgress(1);
      const r = await saveLibraryItem(input);
      if (!r.ok) throw new Error(r.error);
      onSaved(r.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Try again.");
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className="space-y-4">
      <Segmented small label="What is it?" value={f.kind} onChange={(kind) => set({ kind })} options={[{ id: "file", label: "File" }, { id: "link", label: "Link" }, ...(linksOnly ? [] : [{ id: "text" as const, label: "Only a message" }])]} />

      {f.kind === "file" && (
        <div>
          <input ref={field} type="file" className="hidden" aria-label="File" accept={Object.keys(FILE_TYPES).map((x) => `.${x}`).join(",")} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" disabled={busy} onClick={() => field.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!busy) choose(e.dataTransfer.files[0]); }} className="flex w-full items-center gap-3 rounded-2xl border-2 border-dashed border-line px-4 py-4 text-left transition active:scale-[0.99]">
            <span aria-hidden className="text-2xl">{file ? "📄" : "⬆️"}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium">{file ? file.name : "Choose a file"}</span>
              <span className="block text-[13px] text-muted">{file ? `${fileSize(file.size)} · tap to replace` : "PDF, picture, video, audio, zip or Office file, up to 25 MB"}</span>
            </span>
          </button>
        </div>
      )}
      {f.kind === "link" && (
        <RevealArea>
          <span className="label">Link</span>
          <div className="relative">
          <input aria-label="Link" className={`input ${f.url ? "private private-link" : ""}`} type="url" inputMode="url" placeholder="https://…" value={f.url} onChange={(e) => set({ url: e.target.value })} />
          {f.url && <Eye className="absolute right-1.5 top-1/2 !my-0 -translate-y-1/2" />}
          </div>
        </RevealArea>
      )}

      <label className="block">
        <span className="label">Name (only you see this)</span>
        <input className="input" maxLength={60} placeholder="Agent Skill guide" value={f.title} onChange={(e) => set({ title: e.target.value })} />
      </label>

      {f.kind === "file" && asFile && (
        <div>
          <div className="label">How do they get it in a chat?</div>
          <Segmented small label="How do they get it in a chat?" value={shown.send_as} onChange={(send_as) => set({ send_as })} options={[{ id: "button", label: "Button that opens it" }, { id: "file", label: "The file itself" }]} />
          {shown.send_as === "file" && <p className="mt-2 text-[13px] text-muted">Automations always use a button.</p>}
        </div>
      )}

      <label className="block">
        <span className="label flex justify-between gap-3">
          Message in a chat{f.kind === "file" && !button ? " (optional)" : ""}
          <span className={`num ${used > textLimit(button) ? "font-bold text-red" : ""}`}>{used} / {textLimit(button)}</span>
        </span>
        <textarea className="input" rows={3} value={f.text} onChange={(e) => set({ text: e.target.value })} />
        <span className="mt-1 block text-[13px] text-muted">{"{first_name}"} becomes their name. You can change the text before you send it.</span>
      </label>
      {f.kind !== "text" && button && (
        <ButtonText label="Text on the button" value={f.button_label} onChange={(button_label) => set({ button_label })} />
      )}

      {error && <p role="alert" className="rounded-2xl bg-red/10 px-4 py-3 text-[14px] text-red">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn-primary relative flex-1 overflow-hidden py-3" disabled={busy} onClick={save}>
          {busy && <span aria-hidden className="absolute inset-0 origin-left bg-on-ink/20 transition-transform" style={{ transform: `scaleX(${progress})` }} />}
          <span className="relative">{!busy ? "Save" : picked && progress < 1 ? `Uploading ${Math.round(progress * 100)}%` : "Saving…"}</span>
        </button>
        <button type="button" className="btn py-3" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
