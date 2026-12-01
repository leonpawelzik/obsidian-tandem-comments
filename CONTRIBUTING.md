# Contributing to Tandem Comments

Thanks for wanting to help. Bug reports, fixes and ideas are all welcome. This page explains what fits the plugin and how to get a change merged without wasted effort.

## What the plugin is

Tandem Comments does two things: quote-anchored comments and edit suggestions for Markdown notes, stored in a plain block that people and AI assistants can read. I want to keep it that small. Features that make commenting or suggesting better are a good fit. Features that turn comments into something else, such as tasks, workflows or new notes, usually are not, even when they are well built - but still open to suggestions.

## Before you start

- **Bugs:** open an issue with steps to reproduce (if you are able), your Obsidian version and platform, and whether it happens in Live Preview, Reading View or both. A fix can go straight to a pull request.
- **Features and larger changes:** open an issue first and describe the problem you want to solve. Wait for a reply before you write code, so we can agree on the approach and you don't build something that won't be merged.
- **Small things** like typos, docs or test gaps: a pull request is fine.

## Development

```bash
npm ci
npm run dev     # rebuilds main.js on change
npm test
npm run build   # type check and production build
```

To try a build, copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/tandem-comments/` and reload the plugin. Use a test vault, not your main one.

## Pull requests

- Keep a pull request to one change. Refactors that the change does not need belong in a separate one.
- `npm test` and `npm run build` must pass. Add tests for new logic.
- Try the change in Obsidian. In the description, say what you tested (Obsidian version, desktop or mobile, which views) and what you did not.
- Match the style of the surrounding code, including its comments.
- Don't bump the version. Releases are done separately.

## The comment block format

The `tandem-comments` block is a public format: older plugin versions, the exported AI skill and other tools read it. Changes to it need an issue first. New fields must be optional, and older versions must keep working with files that contain them.

## AI-assisted contributions

Using AI tools is fine. Please say so in the pull request, and review and test the result yourself as if you had written it. You should be able to explain every change.

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
