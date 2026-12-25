import { personVars, type Person } from "./variables";
import { BUTTON_TEXT_MAX, PLAIN_TEXT_MAX, textSize } from "./types";

/** Files, links and ready-made messages the owner can send. No secrets here: also used in the browser. */
export type LibraryFile = { path: string; name: string; size: number; mime: string };
export type LibraryItem = {
  id: string;
  title: string;
  kind: "file" | "link" | "text";
  text: string;
  button_label: string;
  /** Files only: a button that opens it, or the file itself in the chat. */
  send_as: "button" | "file";
  url?: string;
  file?: LibraryFile;
  updated_at: string;
};
/** With the address people open. It never changes, also when the file or link behind it does. */
export type LibraryEntry = LibraryItem & { href: string | null };
export type LibraryInput = Omit<LibraryItem, "id" | "updated_at" | "file"> & { id?: string; file?: Pick<LibraryFile, "path" | "name"> };

const MB = 1024 * 1024;
export const FILE_MAX = 25 * MB;
/** The type comes from the extension, never from the browser. No web pages or SVG: those can run code. */
export const FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav",
  zip: "application/zip", csv: "text/csv", txt: "text/plain",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export const mimeOf = (name: string): string | undefined => FILE_TYPES[name.split(".").pop()?.toLowerCase() || ""];

export function fileProblem(name: string, size: number): string | null {
  if (!mimeOf(name)) return "This file type isn't supported. Use a PDF, picture, video, audio, zip, Word, Excel or PowerPoint file.";
  if (!size) return "This file is empty.";
  if (size > FILE_MAX) return `This file is ${fileSize(size)}. The maximum is 25 MB.`;
  return null;
}

export const fileSize = (n: number) => (n >= MB ? `${+(n / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** What Instagram calls this file when it is sent as a file in the chat; null when it doesn't accept it. */
export function attachmentType(f?: Pick<LibraryFile, "mime" | "size"> | null): "file" | "image" | "video" | "audio" | null {
  if (!f) return null;
  if (f.mime === "application/pdf") return "file";
  if (f.mime === "image/png" || f.mime === "image/jpeg") return f.size <= 8 * MB ? "image" : null;
  if (f.mime.startsWith("video/")) return "video";
  if (f.mime === "audio/mp4" || f.mime === "audio/wav") return "audio";
  return null;
}

export const hasButton = (i: Pick<LibraryItem, "kind" | "send_as">) => i.kind === "link" || (i.kind === "file" && i.send_as === "button");

/** Why this text can't be sent with this item, or null. */
export function textProblem(i: Pick<LibraryItem, "kind" | "send_as">, text: string): string | null {
  const button = hasButton(i);
  if (!text.trim()) return i.kind === "file" && !button ? null : "Write the message.";
  const max = button ? BUTTON_TEXT_MAX : PLAIN_TEXT_MAX;
  const over = textSize(text, button) - max;
  return over > 0 ? `The message is ${over} character${over === 1 ? "" : "s"} too long (maximum ${max}).` : null;
}

export function itemProblem(i: LibraryInput): string | null {
  if (!i.title.trim()) return "Give it a name.";
  if (i.title.length > 60) return "The name can be 60 characters at most.";
  if (i.kind === "file" && !i.file) return "Choose a file.";
  if (i.kind === "link" && !/^https?:\/\/[^\s/]+\.\S+$/i.test(i.url || "")) return "Add a full link, like https://example.com.";
  if (hasButton(i) && !i.button_label.trim()) return "Write the text on the button.";
  if (i.button_label.length > 20) return "The button text can be 20 characters at most.";
  return textProblem(i, i.text);
}

/** Puts the person's name in. */
export function personal(text: string, who: Person) {
  const values = personVars(who);
  return text.replace(/\{(first_name|last_name|name|username)\}/gi, (_, k: string) => values[k.toLowerCase()]);
}

export const describe = (i: LibraryItem) =>
  i.kind === "file" ? `${i.file?.name.split(".").pop()?.toUpperCase()} · ${fileSize(i.file?.size || 0)}` : i.kind === "link" ? (i.url || "").replace(/^https?:\/\/(www\.)?/i, "") : i.text;
