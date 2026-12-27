import { describe, expect, it } from "vitest";
import { findLinkQuery, insertLink, LinkIndex, linkSource, type LinkVault } from "../src/links";

describe("findLinkQuery", () => {
  it("starts right after [[, also inside a word or an embed", () => {
    expect(findLinkQuery("[[", 2)).toEqual({ start: 0, path: "", heading: null });
    expect(findLinkQuery("see [[My no", 11)).toEqual({ start: 4, path: "My no", heading: null });
    expect(findLinkQuery("a[[b", 4)).toEqual({ start: 1, path: "b", heading: null });
    expect(findLinkQuery("![[pic", 6)).toEqual({ start: 1, path: "pic", heading: null });
  });

  it("splits off the heading", () => {
    expect(findLinkQuery("[[Note#In tro", 13)).toEqual({ start: 0, path: "Note", heading: "In tro" });
    expect(findLinkQuery("[[#", 3)).toEqual({ start: 0, path: "", heading: "" });
    expect(findLinkQuery("[[Note#One#Tw", 13)).toEqual({ start: 0, path: "Note", parents: ["One"], heading: "Tw" });
  });

  it("uses the innermost open link and only the text before the caret", () => {
    expect(findLinkQuery("[[One]] and [[Tw", 16)).toEqual({ start: 12, path: "Tw", heading: null });
    expect(findLinkQuery("[[One two", 5)).toEqual({ start: 0, path: "One", heading: null });
  });

  it.each(["[", "[[One]]", "[[One]", "[[One|label", "[[One\ntwo", "[[Note#^block", "[[^", "plain"])("offers nothing for %j", (text) => {
    expect(findLinkQuery(text, text.length)).toBeNull();
  });
});

describe("insertLink", () => {
  it("replaces the typed part, closes the link and puts the caret behind it", () => {
    expect(insertLink("see [[My no", 4, 11, "My note")).toEqual({ text: "see [[My note]]", caret: 15 });
  });

  it("keeps the text after the caret", () => {
    expect(insertLink("see [[My rest", 4, 8, "My note")).toEqual({ text: "see [[My note]] rest", caret: 15 });
  });

  it("reuses existing closing brackets and replaces the rest of that link", () => {
    expect(insertLink("[[My]] end", 0, 4, "My note")).toEqual({ text: "[[My note]] end", caret: 11 });
    expect(insertLink("[[My old]] end", 0, 4, "My note")).toEqual({ text: "[[My note]] end", caret: 11 });
  });

  it("does not swallow a later link or line", () => {
    expect(insertLink("[[My and [[Other]]", 0, 4, "My note").text).toBe("[[My note]] and [[Other]]");
    expect(insertLink("[[My\nnext]]", 0, 4, "My note").text).toBe("[[My note]]\nnext]]");
  });

  it("keeps the existing subpath and label when changing the note or heading", () => {
    const text = "[[Guide#Intro|read this]] end";
    expect(insertLink(text, 0, 7, "Manual|Docs").text).toBe("[[Manual#Intro|read this]] end");
    expect(insertLink(text, 0, 13, "Guide#Setup").text).toBe("[[Guide#Setup|read this]] end");
    expect(insertLink("[[Guide#^id]]", 0, 7, "Manual|Docs").text).toBe("[[Manual#^id|Docs]]");
  });
});

interface Note { path: string; mtime?: number; aliases?: string[]; headings?: { heading: string; level: number }[] }

/** Subsequence search that prefers early matches, standing in for Obsidian's fuzzy search. */
function search(query: string) {
  const q = query.toLowerCase();
  return (text: string) => {
    const at = text.toLowerCase().indexOf(q);
    return at === -1 ? null : { score: -at };
  };
}

function index(notes: Note[]) {
  let reads = 0;
  const vault: LinkVault<Note> = {
    files: () => { reads++; return notes; },
    path: (note) => note.path,
    mtime: (note) => note.mtime ?? 0,
    aliases: (note) => note.aliases ?? [],
    headings: (note) => note.headings ?? [],
    resolve: (path, source) => notes.find((n) => n.path === (path ? path + ".md" : source)) ?? null,
    linktext: (note) => note.path.replace(/\.md$/, "").split("/").pop()!,
    headingText: (heading) => heading.replace(/[#|^]/g, " ").trim(),
    search,
  };
  return { links: new LinkIndex(vault), reads: () => reads };
}
const ask = (links: LinkIndex<Note>, text: string, source = "Source.md") => links.suggest(findLinkQuery(text, text.length)!, source);

describe("link suggestions", () => {
  const notes: Note[] = [
    { path: "Archive/Plan.md", mtime: 1 },
    { path: "Plan B.md", mtime: 3, aliases: ["Fallback"] },
    { path: "Planning/Notes.md", mtime: 9 },
    { path: "img/chart.png", mtime: 5 },
    { path: "Source.md", mtime: 2, headings: [{ heading: "Own part", level: 2 }] },
    { path: "Guide.md", headings: [{ heading: "Intro", level: 1 }, { heading: "Set #up | go", level: 2 }] },
  ];

  it("start with the most recently changed files", () => {
    expect(ask(index(notes).links, "[[").slice(0, 3).map((s) => s.title)).toEqual(["Notes", "chart.png", "Plan B"]);
  });

  it("rank a match in the name before one in the folder", () => {
    const found = ask(index(notes).links, "[[plan");
    expect(found.map((s) => s.title)).toEqual(["Plan B", "Plan", "Notes"]);
    expect(found[1].detail).toBe("Archive/");
  });

  it("offer aliases and keep them as the link's label", () => {
    const [alias] = ask(index(notes).links, "[[fall");
    expect(alias).toMatchObject({ title: "Fallback", detail: "Plan B" });
    expect(alias.link()).toBe("Plan B|Fallback");
  });

  it("offer headings of the named note, or of the commented note", () => {
    const { links } = index(notes);
    const headings = ask(links, "[[Guide#");
    expect(headings.map((s) => [s.title, s.detail])).toEqual([["Intro", "H1"], ["Set #up | go", "H2"]]);
    expect(headings[0].link()).toBe("Guide#Intro");
    expect(headings[1].link()).toBe("Guide#Set  up   go");
    expect(ask(links, "[[Guide#set").map((s) => s.title)).toEqual(["Set #up | go"]);
    expect(ask(links, "[[#")[0].link()).toBe("#Own part");
  });

  it("are empty when nothing matches", () => {
    const { links } = index(notes);
    expect(ask(links, "[[zzz")).toEqual([]);
    expect(ask(links, "[[Missing#")).toEqual([]);
  });

  it("distinguishes repeated subheadings and respects an explicit parent", () => {
    const { links } = index([{ path: "Guide.md", headings: [
      { heading: "Start", level: 1 }, { heading: "Detail", level: 2 },
      { heading: "Next", level: 1 }, { heading: "Detail", level: 3 },
    ] }]);
    const both = ask(links, "[[Guide#De");
    expect(both.map((item) => item.link())).toEqual(["Guide#Start#Detail", "Guide#Next#Detail"]);
    expect(both[1].detail).toContain("Next");
    expect(ask(links, "[[Guide#Next#De").map((item) => item.link())).toEqual(["Guide#Next#Detail"]);
    expect(ask(links, "[[Guide#Other#De")).toEqual([]);
  });

  it("list the vault once per open list, and again after it closed", () => {
    const { links, reads } = index(notes);
    ask(links, "[["); ask(links, "[[p"); ask(links, "[[pl");
    expect(reads()).toBe(1);
    links.reset();
    ask(links, "[[");
    expect(reads()).toBe(2);
  });

  it("stay limited in a large vault", () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ path: `Note ${i}.md` }));
    expect(ask(index(many).links, "[[note")).toHaveLength(50);
  });
});

describe("link source", () => {
  const vault: LinkVault<Note> = {
    files: () => [{ path: "Folder/My note.md" }], path: (n) => n.path, mtime: () => 0, aliases: () => [], headings: () => [],
    resolve: () => null, linktext: () => "My note", headingText: (h) => h, search,
  };

  it("writes the chosen link into the comment", () => {
    const [first] = linkSource(vault).suggest("see [[my", 8, "Source.md")!;
    expect(first).toMatchObject({ title: "My note", detail: "Folder/" });
    expect(first.apply("see [[my", 8)).toEqual({ text: "see [[My note]]", caret: 15 });
  });

  it("stays responsible for an open link without matches, so an @ in it opens no mention list", () => {
    expect(linkSource(vault).suggest("[[zzz @a", 8, "Source.md")).toEqual([]);
    expect(linkSource(vault).suggest("hi @a", 5, "Source.md")).toBeNull();
  });
});
