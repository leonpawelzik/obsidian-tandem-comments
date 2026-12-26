import type { SuggestSource } from "./input-suggest";

/** Longest list shown at once. Typing narrows it, so a long name list stays cheap to render. */
const MAX_SUGGESTIONS = 50;

export interface MentionName {
  name: string;
  label: string;
}

export interface MentionQuery {
  start: number;
  query: string;
}

/**
 * Parses "name, other|Label" into unique names. Drops any name with a space,
 * because a typed mention ends at the first space.
 */
export function parseMentionNames(raw: unknown): MentionName[] {
  if (typeof raw !== "string") return [];
  const seen = new Set<string>();
  const names: MentionName[] = [];
  for (const entry of raw.split(",")) {
    const bar = entry.indexOf("|");
    const name = (bar === -1 ? entry : entry.slice(0, bar)).trim().replace(/^@/, "");
    const label = bar === -1 ? "" : entry.slice(bar + 1).trim();
    const key = name.toLocaleLowerCase();
    if (!name || /\s/.test(name) || seen.has(key)) continue;
    seen.add(key);
    names.push({ name, label: label || name });
  }
  return names;
}

/** Lists the names that parseMentionNames drops because they contain a space, for feedback in settings. */
export function ignoredMentionNames(raw: string): string[] {
  const ignored: string[] = [];
  for (const entry of raw.split(",")) {
    const bar = entry.indexOf("|");
    const name = (bar === -1 ? entry : entry.slice(0, bar)).trim().replace(/^@/, "");
    if (/\s/.test(name) && !ignored.includes(name)) ignored.push(name);
  }
  return ignored;
}

export function normalizeMentionNames(raw: unknown): string {
  return parseMentionNames(raw)
    .map((m) => (m.label === m.name ? m.name : `${m.name}|${m.label}`))
    .join(", ");
}

/** Finds the "@query" that ends at the caret. The @ must start a word, so an email address never matches. */
export function findMentionQuery(text: string, caret: number): MentionQuery | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([^\s@]*)$/.exec(before);
  if (!match) return null;
  return { start: caret - match[2].length - 1, query: match[2] };
}

export function filterMentions(names: MentionName[], query: string): MentionName[] {
  const q = query.toLocaleLowerCase();
  const fields = (m: MentionName) => [m.name.toLocaleLowerCase(), m.label.toLocaleLowerCase()];
  const prefix = names.filter((m) => fields(m).some((f) => f.startsWith(q)));
  const rest = names.filter((m) => !prefix.includes(m) && fields(m).some((f) => f.includes(q)));
  return [...prefix, ...rest];
}

/** Replaces the "@query" token at start with "@name " and puts the caret after the space. */
export function insertMention(
  text: string,
  start: number,
  caret: number,
  name: string
): { text: string; caret: number } {
  // With the caret inside a word, replace the rest of that word too.
  const tail = /^\S*/.exec(text.slice(caret))?.[0].length ?? 0;
  const after = text.slice(caret + tail);
  const mention = `@${name}`;
  const next = text.slice(0, start) + mention + (after.startsWith(" ") ? "" : " ") + after;
  return { text: next, caret: start + mention.length + 1 };
}

/** Completes "@name" from the names in the settings. */
export function mentionSource(names: () => MentionName[]): SuggestSource {
  return {
    suggest: (text, caret) => {
      const query = findMentionQuery(text, caret);
      if (!query) return null;
      return filterMentions(names(), query.query).slice(0, MAX_SUGGESTIONS).map(({ name, label }) => ({
        title: label,
        detail: label === name ? undefined : `@${name}`,
        apply: (current, at) => insertMention(current, query.start, at, name),
      }));
    },
  };
}
