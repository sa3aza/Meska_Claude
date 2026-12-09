# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**Flowlane** is a Kanban project-management web app: vanilla HTML + CSS + JS (no framework), bundled with **Vite**. There are no tests and no linter. The only external runtime dependency is the Google Fonts link (Inter, Sora). The project folder is not a git repository; `Claude-Code-Playbook/` is a separate nested git clone (a `sanity-check` skill and design screenshots) and is unrelated to the app.

`kanban.html` is the original single-file version the app was split from. It is kept for reference only and is **not** used by the build, so make changes in `index.html` / `src/`.

## Commands

```bash
npm install          # once
npm run dev          # dev server with hot reload at http://localhost:5173
npm run build        # production bundle in dist/
npm run preview      # serve dist/ locally
```

`.claude/launch.json` defines `flowlane-dev` (port 5173) for the browser-pane preview. There is no automated test suite: verify changes by running the dev server and exercising the flow in the browser, watching the console for errors.

## Layout

- `index.html`: static markup (SVG `<symbol>` icon sprite referenced as `<use href="#i-name">`, sidebar, top bar, `#page-home` dashboard, `#page-board`, overlays `#taskOverlay` / `#archiveOverlay` / `#kbdOverlay`, `#menu`, `#toasts`). Loads `src/style.css` and `src/main.js` (`type="module"`).
- `src/style.css`: all styles; section 1 is the design tokens, with light/dark themes via `html[data-theme]`.
- `src/main.js`: all logic, in numbered banner sections (constants, storage, state, utilities, persistence+undo, toasts, filtering, rendering, menu, task modal, task/column actions, drag and drop, overlays, import/export, event wiring, shortcuts, init). It is an ES module, so it runs in strict mode and its top-level names are **not** globals on `window`; don't add inline `on*="..."` handlers in the HTML (wire events in JS instead).

## Architecture

Key design points that span the code:

- **Single global `state`** `{ activeBoardId, theme, me, boards:[{id,name,columns,tasks,activity}] }`, plus a separate transient `ui` object (page, search, filters, sort) that is never persisted. Tasks reference their column by `colId`; **column order = array order, and task order within a column = relative order in the flat `board().tasks` array** (see `moveTask`, which splices to place a task before a reference sibling).
- **Mutation pattern**: every change calls `pushUndo()` (JSON snapshot, max 30) *before* mutating, then `commit(activityText)`, which logs to the activity feed, debounces a save (250 ms), and calls `renderAll()`. Follow this for any new action. `undo()` replaces `state` wholesale from the snapshot.
- **Rendering is full re-render via `innerHTML` template strings** (`renderChrome`, `renderDashboard`, `renderBoard`); there is no virtual DOM. All user text must go through `esc()`. Activity text is stored as HTML (uses `<b>`), so escape values inserted into it.
- **Event delegation**: board interactions (click, contextmenu, dblclick, drag events, blur/keydown for inline renaming) are delegated from `#board`; they use `data-*` attributes (`data-col-add`, `data-title`, `data-col-title`, …) as hooks. Re-rendering destroys DOM nodes, so don't hold element references across a `commit()`.
- **Task modal edits a deep-copied `draft`**, not the live task; `saveTaskModal()` writes it back (or pushes it for new tasks).
- **Column "kind"**: `kindOf(col)` buckets columns into todo/progress/done by title regex (falling back to first/last position). The dashboard stats, `isDone()`, and overdue logic all depend on it, so renaming columns changes the stats.
- **Drag and drop** uses native HTML5 DnD with a shared `placeholder` element; the column header acts as the column drag handle (`draggable` is toggled on pointerdown/up). `cleanupDrag()` must run on drop/dragend.
- **Persistence** (`Store`): tries `window.storage` (the Claude artifact storage API), then `localStorage`, then an in-memory fallback, under key `flowlane:v1`. `normalise()` on load backfills missing task fields, so add defaults there when extending the task schema (and in `blankTask` / `seed`).
- **Dormant code**: `exportBoard()` / `importBoard()` exist but no UI calls them (header buttons were removed).
- Members and labels are hard-coded constants (`MEMBERS`, `LABELS`), not stored in state. "Current user" (`state.me`) is chosen from the sidebar and only affects who activity/comments are attributed to.
- Keyboard shortcuts (section 17): `/` search, `n` new task, `c` add column, `d` theme, `1`/`2` pages, `?` help, `Ctrl/Cmd+Z` undo, `Ctrl/Cmd+Enter` save modal.
- Responsive: below 860px the board switcher moves from the top bar into the page (`placeSwitcher`), and the sidebar becomes a slide-in drawer.
