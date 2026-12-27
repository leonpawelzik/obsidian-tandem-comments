import type { SuggestSource } from "./input-suggest";

/** Longest list shown at once. Typing narrows it, so a large vault stays cheap to render. */
const MAX_SUGGESTIONS = 50;

/** A match in the folder only counts less than one in the name. */
const FOLDER_PENALTY = 1;

export interface LinkQuery {
  /** Offset of the opening "[[". */
  start: number;
  path: string;
  /** Text after the last "#", or null while the note itself is being typed. */
  heading: string | null;
  /** Headings already specified before the one being completed. */
  parents?: string[];
}

/** Finds the unclosed "[[query" that ends at the caret. Labels and block links get no suggestions. */
export function findLinkQuery(text: string, caret: number): LinkQuery | null {
  const match = /\[\[([^[\]\n|^]*)$/.exec(text.slice(0, caret));
  if (!match) return null;
  const [path, ...headings] = match[1].split("#");
  const heading = headings.pop() ?? null;
  return { start: caret - match[0].length, path, heading, ...(headings.length ? { parents: headings } : {}) };
}

/** Replaces the link that opens at start and puts the caret behind its closing brackets. */
export function insertLink(text: string, start: number, caret: number, link: string): { text: string; caret: number } {
  const rest = text.slice(caret);
  // Only replace the part being completed. Keep later headings and a hand-written label.
  const closed = /^([^[\]\n]*)\]\]/.exec(rest);
  const tail = closed?.[1] ?? "";
  const target = link.split("|", 1)[0];
  const label = /\|.*$/.exec(tail)?.[0] ?? link.slice(target.length);
  const section = /#[^|]*/.exec(tail.split("|", 1)[0])?.[0] ?? "";
  const before = `${text.slice(0, start)}[[${target}${section}${label}]]`;
  return { text: before + rest.slice(closed?.[0].length ?? 0), caret: before.length };
}

export interface LinkSuggestion {
  title: string;
  detail: string;
  /** Text between the brackets. Computed on demand, because only the chosen one needs it. */
  link: () => string;
}

/** What the suggestions need from Obsidian. */
export interface LinkVault<File> {
  files: () => File[];
  path: (file: File) => string;
  mtime: (file: File) => number;
  aliases: (file: File) => string[];
  headings: (file: File) => { heading: string; level: number }[];
  /** The file a link path points to. An empty path means the source note itself. */
  resolve: (path: string, source: string) => File | null;
  linktext: (file: File, source: string) => string;
  headingText: (heading: string) => string;
  search: (query: string) => (text: string) => { score: number } | null;
}

interface Candidate<File> {
  file: File;
  title: string;
  detail: string;
  path: string;
  alias: boolean;
}

export class LinkIndex<File> {
  private candidates: Candidate<File>[] | null = null;

  constructor(private vault: LinkVault<File>) {}

  /** Forgets the vault listing, so the next list sees new and renamed files. */
  reset(): void {
    this.candidates = null;
  }

  suggest(query: LinkQuery, source: string): LinkSuggestion[] {
    return query.heading === null
      ? this.suggestFiles(query.path.trim(), source)
      : this.suggestHeadings(query.path.trim(), query.heading.trim(), source, query.parents);
  }

  private suggestFiles(query: string, source: string): LinkSuggestion[] {
    this.candidates ??= this.listCandidates();
    let found = this.candidates;
    if (query) {
      const search = this.vault.search(query);
      found = rank(found, (c) => {
        const name = search(c.title);
        if (name || c.alias) return name?.score ?? null;
        const path = search(c.path);
        return path && path.score - FOLDER_PENALTY;
      });
    }
    return found.slice(0, MAX_SUGGESTIONS).map((c) => ({
      title: c.title,
      detail: c.detail,
      link: () => this.vault.linktext(c.file, source) + (c.alias ? `|${c.title}` : ""),
    }));
  }

  private suggestHeadings(path: string, query: string, source: string, parents: string[] = []): LinkSuggestion[] {
    const file = this.vault.resolve(path, source);
    if (!file) return [];
    // Collect ancestors in document order, before fuzzy ranking changes that order.
    const stack: { name: string; level: number }[] = [];
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    let headings = this.vault.headings(file).map((h) => {
      while (stack.length && stack[stack.length - 1].level >= h.level) stack.pop();
      const name = this.vault.headingText(h.heading);
      const key = name.toLowerCase();
      if (seen.has(key)) duplicates.add(key);
      seen.add(key);
      const ancestors = stack.map((a) => a.name);
      stack.push({ name, level: h.level });
      return { ...h, name, key, ancestors };
    });
    if (parents.length) {
      headings = headings.filter(({ ancestors }) => {
        let next = 0;
        for (const ancestor of ancestors) {
          if (ancestor.toLowerCase() === parents[next]?.trim().toLowerCase()) next++;
        }
        return next === parents.length;
      });
    }
    if (query) {
      const search = this.vault.search(query);
      headings = rank(headings, (h) => search(h.heading)?.score ?? null);
    }
    return headings.slice(0, MAX_SUGGESTIONS).map((h) => {
      const prefix = parents.length || duplicates.has(h.key) ? h.ancestors : [];
      return {
        title: h.heading,
        detail: [`H${h.level}`, ...prefix].join(" › "),
        link: () => [path ? this.vault.linktext(file, source) : "", ...prefix, h.name].join("#"),
      };
    });
  }

  /** Every file and alias, most recently changed first. */
  private listCandidates(): Candidate<File>[] {
    const files = [...this.vault.files()].sort((a, b) => this.vault.mtime(b) - this.vault.mtime(a));
    return files.flatMap((file) => {
      const path = this.vault.path(file).replace(/\.md$/, "");
      const nameAt = path.lastIndexOf("/") + 1;
      return [
        { file, title: path.slice(nameAt), detail: path.slice(0, nameAt), path, alias: false },
        ...this.vault.aliases(file).map((title) => ({ file, title, detail: path, path, alias: true })),
      ];
    });
  }
}

/** Completes "[[note]]", "[[note#heading]]" and aliases. */
export function linkSource<File>(vault: LinkVault<File>): SuggestSource {
  const index = new LinkIndex(vault);
  return {
    suggest: (text, caret, path) => {
      const query = findLinkQuery(text, caret);
      return query && index.suggest(query, path).map(({ title, detail, link }) => ({
        title,
        detail,
        apply: (current, at) => insertLink(current, query.start, at, link()),
      }));
    },
    reset: () => index.reset(),
  };
}

/** Drops items without a score and sorts the rest, best first. Equal scores keep their order. */
function rank<T>(items: T[], scoreOf: (item: T) => number | null): T[] {
  const scored: { item: T; score: number }[] = [];
  for (const item of items) {
    const score = scoreOf(item);
    if (score !== null) scored.push({ item, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((s) => s.item);
}
