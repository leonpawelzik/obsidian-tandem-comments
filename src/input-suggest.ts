export interface InputSuggestion {
  title: string;
  /** Second line, such as the folder of a note. */
  detail?: string;
  /** Puts the suggestion into the text and returns where the caret goes. */
  apply: (text: string, caret: number) => { text: string; caret: number };
}

/** Something that can be completed while typing, such as "@name" or "[[link]]". */
export interface SuggestSource {
  /** Null when the caret is not at something this source completes. The path is the commented note. */
  suggest: (text: string, caret: number, path: string) => InputSuggestion[] | null;
  /** Called once the source is no longer needed, to drop anything it cached. */
  reset?: () => void;
}

/** The list goes under the input, above it if it only fits there, else shortened to the larger side. */
export function placeList(
  input: { top: number; bottom: number },
  height: number,
  view: { top: number; bottom: number }
): { top: number; maxHeight: number | null } {
  // The keyboard can cover the entire input before the sidebar scrolls it into view.
  const bottom = Math.max(view.top, input.bottom);
  const top = Math.min(view.bottom, input.top);
  const below = Math.max(0, view.bottom - bottom);
  const above = Math.max(0, top - view.top);
  if (height <= below) return { top: bottom, maxHeight: null };
  if (height <= above) return { top: top - height, maxHeight: null };
  return above > below ? { top: view.top, maxHeight: above } : { top: bottom, maxHeight: below };
}

/** Suggestion list for comment textareas, built on Obsidian's suggestion classes. */
export class InputSuggest {
  private input: HTMLTextAreaElement | null = null;
  private containerEl: HTMLElement | null = null;
  private items: InputSuggestion[] = [];
  private selected = 0;
  private pressing = false;
  private stopFollowing: (() => void) | null = null;

  /** The first source that recognizes the text at the caret provides the list. */
  constructor(private sources: SuggestSource[]) {}

  attach(input: HTMLTextAreaElement, path: string): void {
    const update = (): void => this.update(input, path);
    input.addEventListener("input", update);
    input.addEventListener("click", update);
    input.addEventListener("keyup", (e) => {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) update();
    });
    input.addEventListener("blur", () => {
      // Wait a tick so a tap on the list can pick an item before blur closes the list.
      window.setTimeout(() => {
        if (this.pressing || input.ownerDocument.activeElement === input) return;
        if (!this.input || this.input === input) this.close();
      }, 0);
    });
  }

  /** Call this first in the textarea's keydown handler. It returns true when the list used the key. */
  handleKey(e: KeyboardEvent): boolean {
    if (!this.containerEl || e.target !== this.input || e.isComposing) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const step = e.key === "ArrowDown" ? 1 : -1;
      this.select((this.selected + step + this.items.length) % this.items.length);
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      // Cmd/Ctrl+Enter submits the comment, so the list steps aside instead of taking the key.
      this.close();
      return false;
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
    this.resetSources();
    this.items = [];
    this.stopFollowing?.();
    this.stopFollowing = null;
    this.containerEl?.remove();
    this.containerEl = null;
    this.input = null;
    this.pressing = false;
  }

  closeIfDetached(): void {
    if (this.input && !this.input.isConnected) this.close();
  }

  private resetSources(except?: SuggestSource): void {
    for (const source of this.sources) if (source !== except) source.reset?.();
  }

  private update(input: HTMLTextAreaElement, path: string): void {
    if (this.input && this.input !== input) this.close();
    const caret = input.selectionStart;
    let items: InputSuggestion[] | null = null;
    let active: SuggestSource | undefined;
    if (caret === input.selectionEnd) {
      for (const source of this.sources) {
        items = source.suggest(input.value, caret, path);
        if (items) {
          active = source;
          break;
        }
      }
    }
    this.resetSources(active);
    if (!items?.length) {
      if (this.input === input) this.close();
      return;
    }
    this.input = input;
    this.items = items;
    this.selected = 0;
    this.render();
  }

  private render(): void {
    const input = this.input;
    if (!input) return;
    const doc = input.ownerDocument;
    this.containerEl?.remove();
    const container = doc.body.createDiv({ cls: "suggestion-container tc-input-suggest" });
    const list = container.createDiv({ cls: "suggestion", attr: { role: "listbox" } });
    this.items.forEach((item, index) => {
      const el = list.createDiv({ cls: "suggestion-item", attr: { role: "option" } });
      el.createDiv({ text: item.title, cls: "suggestion-content" });
      if (item.detail) el.createDiv({ text: item.detail, cls: "suggestion-note" });
      // Cancel both pointerdown and mousedown so the textarea keeps focus on touch devices too.
      const hold = (e: Event): void => {
        e.preventDefault();
        this.pressing = true;
        // A press that ends anywhere else never clicks the item, so release it there too.
        const release = (): void => {
          doc.removeEventListener("pointerup", release, true);
          doc.removeEventListener("pointercancel", release, true);
          doc.removeEventListener("mouseup", release, true);
          this.pressing = false;
        };
        doc.addEventListener("pointerup", release, true);
        doc.addEventListener("pointercancel", release, true);
        doc.addEventListener("mouseup", release, true);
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
    this.follow(input, container);
  }

  /** Keeps the list on its textarea while the sidebar scrolls, the window resizes or the keyboard moves. */
  private follow(input: HTMLTextAreaElement, container: HTMLElement): void {
    this.stopFollowing?.();
    const doc = input.ownerDocument;
    const win = doc.defaultView ?? window;
    const reposition = (e: Event): void => {
      // The list scrolling its own items does not move the textarea.
      if (e.target instanceof Node && container.contains(e.target)) return;
      const rect = input.getBoundingClientRect();
      const pane = input.closest(".tc-sidebar")?.getBoundingClientRect();
      // Scrolled out of the sidebar: a list floating over other panes would point at nothing.
      if (pane && (rect.bottom <= pane.top || rect.top >= pane.bottom)) this.close();
      else this.position(input, container);
    };
    // Scroll events do not bubble, so listen in the capture phase.
    doc.addEventListener("scroll", reposition, true);
    win.addEventListener("resize", reposition);
    // The on-screen keyboard fires no resize. Obsidian reports its height as a style on <html>.
    const keyboard = new MutationObserver(() => this.position(input, container));
    keyboard.observe(doc.documentElement, { attributes: true, attributeFilter: ["style"] });
    this.stopFollowing = () => {
      keyboard.disconnect();
      doc.removeEventListener("scroll", reposition, true);
      win.removeEventListener("resize", reposition);
    };
  }

  private position(input: HTMLTextAreaElement, container: HTMLElement): void {
    const doc = input.ownerDocument;
    const win = doc.defaultView ?? window;
    const rect = input.getBoundingClientRect();
    // On mobile the keyboard lies over the page, so the window height alone includes covered space.
    const keyboard = parseFloat(win.getComputedStyle(doc.documentElement).getPropertyValue("--keyboard-height")) || 0;
    const view = {
      top: Math.max(0, input.closest(".tc-sidebar")?.getBoundingClientRect().top ?? 0),
      bottom: win.innerHeight - keyboard,
    };
    container.style.left = `${rect.left}px`;
    container.style.minWidth = `${Math.min(rect.width, 240)}px`;
    container.style.removeProperty("max-height");
    const place = placeList(rect, container.offsetHeight, view);
    container.style.top = `${place.top}px`;
    if (place.maxHeight !== null) container.style.maxHeight = `${place.maxHeight}px`;
  }

  private select(index: number): void {
    this.selected = Math.max(0, index);
    const els = this.containerEl?.querySelectorAll(".suggestion-item") ?? [];
    els.forEach((el, i) => el.toggleClass("is-selected", i === this.selected));
    els[this.selected]?.scrollIntoView({ block: "nearest" });
  }

  private choose(index: number): void {
    const input = this.input;
    const item = this.items[index];
    this.close();
    if (!input || !item) return;
    const result = item.apply(input.value, input.selectionStart);
    input.value = result.text;
    input.focus();
    input.setSelectionRange(result.caret, result.caret);
  }
}
