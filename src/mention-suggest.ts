import {
  filterMentions,
  findMentionQuery,
  insertMention,
  type MentionName,
  type MentionQuery,
} from "./mentions";

/** @-mention list for comment textareas, built on Obsidian's suggestion classes. */
export class MentionSuggest {
  private input: HTMLTextAreaElement | null = null;
  private containerEl: HTMLElement | null = null;
  private query: MentionQuery | null = null;
  private items: MentionName[] = [];
  private selected = 0;
  private pressing = false;

  constructor(private names: () => MentionName[]) {}

  attach(input: HTMLTextAreaElement): void {
    const update = (): void => this.update(input);
    input.addEventListener("input", update);
    input.addEventListener("click", update);
    input.addEventListener("keyup", (e) => {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) update();
    });
    input.addEventListener("blur", () => {
      // Wait a tick so a tap on the list can pick an item before blur closes the list.
      window.setTimeout(() => {
        if (!this.pressing && this.input === input && input.ownerDocument.activeElement !== input) {
          this.close();
        }
      }, 0);
    });
  }

  /** Call this first in the textarea's keydown handler. It returns true when the list used the key. */
  handleKey(e: KeyboardEvent): boolean {
    if (!this.containerEl || e.target !== this.input || e.isComposing) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const step = e.key === "ArrowDown" ? 1 : -1;
      this.select((this.selected + step + this.items.length) % this.items.length);
    } else if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) {
      this.choose(this.selected);
    } else if (e.key === "Escape") {
      this.close();
    } else {
      return false;
    }
    e.preventDefault();
    e.stopPropagation();
    return true;
  }

  close(): void {
    this.containerEl?.remove();
    this.containerEl = null;
    this.input = null;
    this.query = null;
    this.pressing = false;
  }

  closeIfDetached(): void {
    if (this.input && !this.input.isConnected) this.close();
  }

  private update(input: HTMLTextAreaElement): void {
    const caret = input.selectionStart;
    const query = caret === input.selectionEnd ? findMentionQuery(input.value, caret) : null;
    const items = query ? filterMentions(this.names(), query.query) : [];
    if (!query || !items.length) {
      if (this.input === input) this.close();
      return;
    }
    if (this.input !== input) this.close();
    this.input = input;
    this.query = query;
    this.items = items;
    this.selected = 0;
    this.render();
  }

  private render(): void {
    const input = this.input;
    if (!input) return;
    const doc = input.ownerDocument;
    this.containerEl?.remove();
    const container = doc.body.createDiv({ cls: "suggestion-container tc-mention-suggest" });
    const list = container.createDiv({ cls: "suggestion", attr: { role: "listbox" } });
    this.items.forEach((item, index) => {
      const el = list.createDiv({ cls: "suggestion-item", attr: { role: "option" } });
      el.createDiv({ text: item.label, cls: "suggestion-content" });
      if (item.label !== item.name) el.createDiv({ text: `@${item.name}`, cls: "suggestion-note" });
      // Cancel both pointerdown and mousedown so the textarea keeps focus on touch devices too.
      const hold = (e: Event): void => {
        e.preventDefault();
        this.pressing = true;
      };
      el.addEventListener("pointerdown", hold);
      el.addEventListener("mousedown", hold);
      el.addEventListener("mousemove", () => this.select(index));
      el.addEventListener("click", (e) => {
        e.preventDefault();
        this.pressing = false;
        this.choose(index);
      });
    });
    this.containerEl = container;
    this.select(this.selected);
    this.position(input, container);
  }

  private position(input: HTMLTextAreaElement, container: HTMLElement): void {
    const rect = input.getBoundingClientRect();
    const win = input.ownerDocument.defaultView ?? window;
    container.style.left = `${rect.left}px`;
    container.style.minWidth = `${Math.min(rect.width, 240)}px`;
    const below = rect.bottom + container.offsetHeight <= win.innerHeight;
    container.style.top = below ? `${rect.bottom}px` : `${Math.max(0, rect.top - container.offsetHeight)}px`;
  }

  private select(index: number): void {
    this.selected = Math.max(0, index);
    const els = this.containerEl?.querySelectorAll(".suggestion-item") ?? [];
    els.forEach((el, i) => el.toggleClass("is-selected", i === this.selected));
    els[this.selected]?.scrollIntoView({ block: "nearest" });
  }

  private choose(index: number): void {
    const input = this.input;
    const query = this.query;
    const item = this.items[index];
    this.close();
    if (!input || !query || !item) return;
    const result = insertMention(input.value, query.start, input.selectionStart, item.name);
    input.value = result.text;
    input.focus();
    input.setSelectionRange(result.caret, result.caret);
  }
}
