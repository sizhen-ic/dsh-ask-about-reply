# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] — 2026-11-28

### Changed

- The panel is now a **movable, resizable window**: drag its title bar to move it,
  drag the bottom-right grip to resize it. Position and size are clamped to the
  viewport and remembered per browser.
- Answers are rendered by the application's own `MarkdownText` component, so
  headings, lists, tables, fenced code (with the copy/wrap toolbar) and LaTeX
  `$…$` / `$$…$$` look exactly like a real assistant message. A built-in Markdown
  subset takes over automatically if that module is unavailable or throws.
- Context is no longer capped at the last ten messages: the Host quotes the whole
  conversation up to the reply under discussion (40 000 characters by default,
  oldest messages dropped first) and marks that reply inside the transcript.
- The system prompt now states the branch explicitly, so the model treats the
  quoted history and the earlier turns of the same window as its own context.

### Added

- `GET /dsh-ask-about-reply/health` diagnostics (configured model, service
  availability, last client boot stages, client-graph membership).
- The opening line of the reply under discussion is persisted with the thread, so
  reopening a window restores its quote.
- Bilingual locale metadata (`locale/en.json`, `locale/zh.json`).

## [1.0.0] — 2026-11-28

### Added

- A question-mark button in the assistant action strip of every finished reply.
- A side panel that asks an independent one-shot model call, streamed as NDJSON,
  without appending anything to the session log.
- Per-reply question history stored in the browser.
- `POST /dsh-ask-about-reply/ask` Host route with session-context assembly and a
  stop button for cancellation.

[1.1.0]: https://github.com/sizhen-ic/dsh-ask-about-reply/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/sizhen-ic/dsh-ask-about-reply/releases/tag/v1.0.0
