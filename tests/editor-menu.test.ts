import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => {
  class Base {}
  class Plugin {
    manifest = { id: "tandem-comments", name: "Tandem Comments" };
    constructor(public app: unknown) {}
    loadData() { return Promise.resolve(null); }
    saveData() { return Promise.resolve(); }
    registerEvent() {} registerView() {} registerHoverLinkSource() {} registerEditorExtension() {}
    registerMarkdownPostProcessor() {} registerMarkdownCodeBlockProcessor() {} addSettingTab() {} addCommand() {} register() {}
  }
  return {
    Plugin, AbstractInputSuggest: Base, Component: Base, ItemView: Base, MarkdownRenderChild: Base, MarkdownView: Base,
    Menu: Base, Modal: Base, Notice: Base, PluginSettingTab: Base, Setting: Base, TFile: Base, TFolder: Base,
    WorkspaceLeaf: Base, Keymap: {}, MarkdownRenderer: {}, Platform: {}, editorInfoField: {}, editorLivePreviewField: {},
    normalizePath: (path: string) => path, setIcon: () => {}, setTooltip: () => {},
  };
});
import CommentsPlugin from "../src/main";
import { resolveAnchor } from "../src/store";
import type { Anchor } from "../src/types";

/** Editor whose positions are plain offsets. */
function editor(text: string, from: number, to: number) {
  return {
    getValue: () => text,
    somethingSelected: () => from !== to,
    getCursor: (side: "from" | "to") => (side === "from" ? from : to),
    posToOffset: (pos: number) => pos,
  };
}

const NOTE = "Status: Draft\n\n| Item | State |\n| ---- | ----- |\n| One  | Draft |\n";
const IN_CELL = NOTE.lastIndexOf("Draft");

describe("editor context menu", () => {
  const drafts: Record<string, Anchor> = {};
  let openMenu: (...args: unknown[]) => void;

  /** Opens the menu the way Obsidian does and returns its items by title. */
  function menuItems(...args: unknown[]): Record<string, () => void> {
    const items: Record<string, () => void> = {};
    const menu = {
      addItem(build: (item: unknown) => void) {
        let title = "";
        const item = {
          setTitle(value: string) { title = value; return item; },
          setIcon() { return item; },
          onClick(run: () => void) { items[title] = run; return item; },
        };
        build(item);
      },
    };
    openMenu(menu, ...args);
    return items;
  }

  beforeEach(async () => {
    for (const key of Object.keys(drafts)) delete drafts[key];
    const app = {
      vault: { on: () => ({}) },
      workspace: {
        on: (name: string, run: typeof openMenu) => { if (name === "editor-menu") openMenu = run; return {}; },
        getActiveFile: () => ({ path: "Note.md", extension: "md" }),
      },
    };
    const plugin = new CommentsPlugin(app as never, {} as never);
    Object.assign(plugin, {
      applyHighlightAppearance: () => {},
      applyReadingViewPreference: () => {},
      migrateLegacyAuthorName: () => {},
      openSidebar: () => Promise.resolve({
        startDraft: (_file: unknown, anchor: Anchor) => { drafts["Add comment"] = anchor; },
        startSuggestionDraft: (_file: unknown, anchor: Anchor) => { drafts["Suggest edit"] = anchor; },
      }),
    });
    await plugin.onload();
  });

  // Obsidian edits a table cell in its own small editor and hands that one to the menu (issue #57).
  it.each(["Add comment", "Suggest edit"])("%s in a table cell attaches to the cell, not to earlier matching text", async (title) => {
    const cell = editor("Draft", 0, 5);
    const note = editor(NOTE, IN_CELL, IN_CELL + 5);
    menuItems(cell, { editor: note })[title]();
    await Promise.resolve();
    expect(drafts[title]).toMatchObject({ exact: "Draft", pos: IN_CELL });
    expect(resolveAnchor(NOTE, drafts[title])).toEqual({ kind: "resolved", start: IN_CELL, end: IN_CELL + 5 });
  });

  it("uses the editor of the menu when Obsidian names no other", async () => {
    menuItems(editor(NOTE, 0, 6), {})["Add comment"]();
    await Promise.resolve();
    expect(drafts["Add comment"]).toMatchObject({ exact: "Status", pos: 0 });
  });

  it("offers nothing without a selection", () => {
    const note = editor(NOTE, 3, 3);
    expect(Object.keys(menuItems(note, { editor: note }))).toEqual([]);
  });
});
