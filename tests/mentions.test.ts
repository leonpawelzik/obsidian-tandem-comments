import { describe, expect, it } from "vitest";
import {
  filterMentions,
  findMentionQuery,
  ignoredMentionNames,
  insertMention,
  mentionSource,
  normalizeMentionNames,
  parseMentionNames,
} from "../src/mentions";

describe("mention names", () => {
  it("trims, drops empties and dedupes case-insensitively", () => {
    expect(parseMentionNames(" alex, ,sam,ALEX,  @robin ")).toEqual([
      { name: "alex", label: "alex" },
      { name: "sam", label: "sam" },
      { name: "robin", label: "robin" },
    ]);
  });

  it("reads optional display labels", () => {
    expect(parseMentionNames("sam|Sam Reviewer, alex|")).toEqual([
      { name: "sam", label: "Sam Reviewer" },
      { name: "alex", label: "alex" },
    ]);
  });

  it("drops names that contain spaces or are not text", () => {
    expect(parseMentionNames("two words, ok")).toEqual([{ name: "ok", label: "ok" }]);
    expect(parseMentionNames(42)).toEqual([]);
  });

  it("normalizes the stored list", () => {
    expect(normalizeMentionNames(" alex ,sam | Sam R,, Alex")).toBe("alex, sam|Sam R");
    expect(normalizeMentionNames("")).toBe("");
  });
});

describe("ignoredMentionNames", () => {
  it("lists each name with a space once, without the label", () => {
    expect(ignoredMentionNames("alex, two words, sam|Sam R, @two words, a b|Label")).toEqual(["two words", "a b"]);
  });

  it("is empty when every name is usable", () => {
    expect(ignoredMentionNames("alex, sam|Sam Reviewer, , @robin")).toEqual([]);
    expect(ignoredMentionNames("")).toEqual([]);
  });
});

describe("findMentionQuery", () => {
  it("detects @ at the start of text and after whitespace", () => {
    expect(findMentionQuery("@", 1)).toEqual({ start: 0, query: "" });
    expect(findMentionQuery("hi @al", 6)).toEqual({ start: 3, query: "al" });
    expect(findMentionQuery("line\n@al", 8)).toEqual({ start: 5, query: "al" });
  });

  it("uses only the text before the caret", () => {
    expect(findMentionQuery("hi @alex there", 6)).toEqual({ start: 3, query: "al" });
    expect(findMentionQuery("hi @alex there", 12)).toBeNull();
  });

  it("ignores email-like and closed tokens", () => {
    expect(findMentionQuery("a@b", 3)).toBeNull();
    expect(findMentionQuery("mail me@example.com", 19)).toBeNull();
    expect(findMentionQuery("@alex ", 6)).toBeNull();
    expect(findMentionQuery("@@", 2)).toBeNull();
  });
});

describe("filterMentions", () => {
  const names = parseMentionNames("robin, alex|Alex Reviewer, sasha, lex");

  it("lists everything for an empty query", () => {
    expect(filterMentions(names, "").map((m) => m.name)).toEqual(["robin", "alex", "sasha", "lex"]);
  });

  it("ranks prefix matches before substring matches", () => {
    expect(filterMentions(names, "LE").map((m) => m.name)).toEqual(["lex", "alex"]);
  });

  it("matches labels too", () => {
    expect(filterMentions(names, "rev").map((m) => m.name)).toEqual(["alex"]);
  });

  it("returns nothing when nothing matches", () => {
    expect(filterMentions(names, "zz")).toEqual([]);
  });
});

describe("insertMention", () => {
  it("replaces the query and adds one space", () => {
    expect(insertMention("hi @al", 3, 6, "alex")).toEqual({ text: "hi @alex ", caret: 9 });
  });

  it("does not double an existing space", () => {
    expect(insertMention("@al and more", 0, 3, "alex")).toEqual({ text: "@alex and more", caret: 6 });
  });

  it("replaces the rest of the word when the caret is mid-token", () => {
    expect(insertMention("hi @alxyz ok", 3, 6, "alex")).toEqual({ text: "hi @alex ok", caret: 9 });
  });

  it("works with an empty query before a newline", () => {
    expect(insertMention("@\nnext", 0, 1, "sam")).toEqual({ text: "@sam \nnext", caret: 5 });
  });
});

describe("mention source", () => {
  const source = mentionSource(() => parseMentionNames("sam|Sam R, alex"));

  it("offers matching names and writes the chosen one", () => {
    const items = source.suggest("hi @", 4, "Note.md")!;
    expect(items.map((i) => [i.title, i.detail])).toEqual([["Sam R", "@sam"], ["alex", undefined]]);
    expect(items[0].apply("hi @", 4)).toEqual({ text: "hi @sam ", caret: 8 });
  });

  it("is not responsible for text without an @", () => {
    expect(source.suggest("hi", 2, "Note.md")).toBeNull();
  });
});
