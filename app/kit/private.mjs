// Where this computer keeps what must not travel: keys and safety copies. Desktop and Documents are often copied to iCloud or
// OneDrive, so these live in a hidden folder in the user's home folder, and the app's folder only points to them.
import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const HOME = () => process.env.KIT_HOME || join(homedir(), ".instagram-dm-kit");
const win = process.platform === "win32";

/** @param {string} root the app's folder */
export function privateDir(root) {
  const env = join(root, ".env.local");
  const known = existsSync(env) && lstatSync(env).isSymbolicLink() ? dirname(realpathSync(env)) : "";
  const dir = known.startsWith(HOME()) || (known && existsSync(HOME()) && known.startsWith(realpathSync(HOME()))) ? known : join(HOME(), createHash("sha256").update(realpathSync(root)).digest("hex").slice(0, 12));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/** Moves .env.local out of the app's folder and leaves a pointer to it. Returns true when it moved something. @param {string} root */
export function hideEnv(root) {
  const env = join(root, ".env.local");
  if (win || !existsSync(env) || lstatSync(env).isSymbolicLink()) return false;
  const to = join(privateDir(root), ".env.local");
  const text = readFileSync(env);
  if (existsSync(to) && !readFileSync(to).equals(text)) writeFileSync(`${to}.before`, readFileSync(to), { mode: 0o600 }); // never lose an older one
  writeFileSync(to, text, { mode: 0o600 });
  chmodSync(to, 0o600);
  if (!readFileSync(to).equals(text)) throw new Error("The settings couldn't be moved to a safe place.");
  rmSync(env);
  symlinkSync(to, env);
  return true;
}
