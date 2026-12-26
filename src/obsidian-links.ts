import { type App, parseFrontMatterAliases, prepareFuzzySearch, stripHeadingForLink, type TFile } from "obsidian";
import type { LinkVault } from "./links";

/** The vault as Obsidian's metadata cache sees it. Links follow the user's link format setting. */
export function obsidianLinks(app: App): LinkVault<TFile> {
  return {
    files: () => app.vault.getFiles(),
    path: (file) => file.path,
    mtime: (file) => file.stat.mtime,
    aliases: (file) => parseFrontMatterAliases(app.metadataCache.getFileCache(file)?.frontmatter) ?? [],
    headings: (file) => app.metadataCache.getFileCache(file)?.headings ?? [],
    resolve: (path, source) => (path ? app.metadataCache.getFirstLinkpathDest(path, source) : app.vault.getFileByPath(source)),
    linktext: (file, source) => app.metadataCache.fileToLinktext(file, source, true),
    headingText: (heading) => stripHeadingForLink(heading),
    search: (query) => prepareFuzzySearch(query),
  };
}
