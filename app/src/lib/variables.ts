/** Variables you can put in a text, like {first_name}. Used by the engine, the emails, the library and the editor. */

export type Person = { name?: string | null; username?: string | null };

/** What the person's variables become. Without a name (right after a comment Instagram only gives the username) we use the username. */
export function personVars(who: Person): Record<string, string> {
  const words = (who.name || "").trim().split(/\s+/).filter(Boolean);
  return {
    first_name: words[0] || who.username || "there",
    last_name: words.slice(1).join(" "),
    name: words.join(" ") || who.username || "",
    username: who.username ? `@${who.username}` : "",
  };
}

/** Fills in the variables. Capitals don't matter, so {First_name} works too. An unknown one becomes empty. */
export function fill(template: string, vars: Record<string, string | null | undefined>) {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => vars[k.toLowerCase()] ?? "");
}

const KNOWN = ["first_name", "last_name", "name", "username", "email", "resource_title", "resource_url"];

/** Things between { } that aren't a variable, such as a typing mistake: they would be left out of the message. */
export const unknownVars = (text: string) => [...new Set([...text.matchAll(/\{([^{}\n]{1,40})\}/g)].filter((m) => !KNOWN.includes(m[1].toLowerCase())).map((m) => m[0]))];
