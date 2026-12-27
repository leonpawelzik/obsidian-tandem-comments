import { describe, expect, it, vi } from "vitest";

const { MarkdownView } = vi.hoisted(() => ({
  /** Holds typed text back until save(), like Obsidian's autosave does. */
  MarkdownView: class {
    constructor(public file: { path: string }, public text: string, private disk: Map<string, string>) {}
    save() { this.disk.set(this.file.path, this.text); return Promise.resolve(); }
  },
}));
vi.mock("obsidian", () => {
  class Base {}
  return {
    MarkdownView, Plugin: class { constructor(public app: unknown) {} },
    AbstractInputSuggest: Base, Component: Base, ItemView: Base, MarkdownRenderChild: Base, Menu: Base, Modal: Base,
    Notice: Base, PluginSettingTab: Base, Setting: Base, TFile: Base, TFolder: Base, WorkspaceLeaf: Base,
  };
});
import CommentsPlugin from "../src/main";
import { CommentSidebar } from "../src/sidebar";
import { addComment, makeAnchor, parseDocument, serializeDocument } from "../src/store";
import type { CommentMap, ParsedDoc } from "../src/types";

const TS = "2026-12-26T10:00:00Z";
const OLD = "Old text.\n";
const NEW = "Brand new text.\n";

function commented(prose: string): string {
  const comments: CommentMap = {};
  addComment(comments, "old", makeAnchor(prose, 0, 3), "Leon", TS, "Old comment");
  return serializeDocument({ prose, comments }, true);
}

function setup(open: { path: string; text: string }[]) {
  const disk = new Map([["Note.md", commented(OLD)], ["Other.md", OLD]]);
  const files = { note: { path: "Note.md" }, other: { path: "Other.md" } };
  const views = open.map(({ path, text }) => new MarkdownView(path === "Note.md" ? files.note : files.other, text, disk));
  const plugin = new CommentsPlugin({
    vault: {
      read: (file: { path: string }) => Promise.resolve(disk.get(file.path)),
      modify: (file: { path: string }, text: string) => { disk.set(file.path, text); return Promise.resolve(); },
    },
    workspace: { getLeavesOfType: () => views.map((view) => ({ view })) },
  } as never, {} as never);
  const comment = (doc: ParsedDoc) => addComment(doc.comments, "new", makeAnchor(doc.prose, 0, 5), "Leon", TS, "New comment");
  return { disk, plugin, file: files.note, add: () => plugin.updateDoc(files.note as never, comment) };
}

describe("reply drafts during a save", () => {
  function replyHarness(text: string) {
    const { plugin, file, disk } = setup([{ path: "Note.md", text }]);
    Object.assign(plugin, { currentAuthor: () => "Leon" });
    const sidebar = new CommentSidebar({} as never, plugin);
    const render = vi.fn();
    Object.assign(sidebar, { render, hasPendingInput: () => false });
    const input = { value: "My reply", readOnly: false } as HTMLTextAreaElement;
    const send = () => sidebar["sendReply"](file as never, "old", input);
    return { input, send, disk, render, plugin };
  }

  it("keeps the reply if the thread disappeared in an unsaved edit", async () => {
    const h = replyHarness(NEW);
    await h.send();
    expect(h.disk.get("Note.md")).toBe(NEW);
    expect(h.input).toMatchObject({ value: "My reply", readOnly: false });
    expect(h.render).not.toHaveBeenCalled();
  });

  it("keeps the reply on write failure", async () => {
    const h = replyHarness(commented(OLD));
    vi.spyOn(h.plugin.app.vault, "modify").mockRejectedValue(new Error("disk full"));
    await h.send();
    expect(h.input).toMatchObject({ value: "My reply", readOnly: false });
    expect(h.render).not.toHaveBeenCalled();
  });

  it("clears the draft only after saving, and ignores repeated submits", async () => {
    const h = replyHarness(commented(OLD));
    const saving = h.send();
    expect(h.input).toMatchObject({ value: "My reply", readOnly: true });
    await Promise.all([saving, h.send()]);
    expect(h.input).toMatchObject({ value: "", readOnly: false });
    expect(h.render).toHaveBeenCalledOnce();
    expect(parseDocument(h.disk.get("Note.md")!).comments.old.thread.map(e => e.text)).toEqual(["Old comment", "My reply"]);
  });
});

describe("changing comments while the note has unsaved edits", () => {
  it("builds on the text in the editor, not on the older text on disk", async () => {
    const h = setup([{ path: "Note.md", text: NEW }]);
    expect(await h.add()).toBe(true);
    const doc = parseDocument(h.disk.get("Note.md")!);
    expect(doc.prose).toBe(NEW);
    expect(Object.keys(doc.comments)).toEqual(["new"]);
    expect(doc.comments.new.anchor.exact).toBe("Brand");
  });

  it("leaves unsaved edits in other notes alone", async () => {
    const h = setup([{ path: "Other.md", text: NEW }]);
    await h.add();
    expect(h.disk.get("Other.md")).toBe(OLD);
  });

  it("works for a note that is not open", async () => {
    const h = setup([]);
    await h.add();
    expect(Object.keys(parseDocument(h.disk.get("Note.md")!).comments)).toEqual(["old", "new"]);
  });
});
