# Obsidian Companion Plugin & Theme

This directory contains the official companion Obsidian plugin (**ChatGPT Companion & Tree Rail**, ID: `apple-tree-rail`) and optional centered minimalist theme (**ChatGPT**) for `chat-intelligent-ui-exporter`.

## Why use the Companion Plugin?

1. **Zero-Iframe Shared-Runtime Cards (`chatgpt-card` / `ui-card`)**:
   - Instead of embedding ~230 KB of runtime code inside every Prism `viz raw` block (which bloats a 28-card chat to ~6.5 MB and causes white-screen lag when scrolling), the browser extension emits compact ~3 KB JSON blocks (`chatgpt-card`).
   - This plugin loads `dil-render.js` **once** in memory and mounts interactive cards directly in Shadow DOM in `< 2 ms` — **no `<iframe>` overhead, zero scroll flash, and automatic light/dark theme sync**.
2. **Native ChatGPT Conversation View**:
   - Non-destructively renders exported conversations (`ChatGPT-Raw/` or `tags: [chatgpt]`) with right-aligned user chat bubbles, side-by-side textbook photo thumbnails + zoomable lightbox, compact header pill bar, and `Q1 / Q2` question summaries in the right Outline pane.
3. **Precision SVG File Tree Rail & Spring Orb**:
   - Optional CAD-aligned SVG tree connectors, Gaussian wave ticks, and a draggable spring-physics active file indicator (all 3 features can be toggled independently in **Settings → ChatGPT Companion & Tree Rail**).

---

## Installation

### Option 1: One-Click Install from the Browser Extension (Recommended)
1. Open ChatGPT, click the extension's **Settings** → **Obsidian**.
2. Make sure your **Vault root directory** is selected under *Notes folder*.
3. Click **Companion Obsidian plugin → Install to Vault…**.
4. Reload or restart Obsidian (the plugin is automatically added to `.obsidian/community-plugins.json`).

### Option 2: Manual Copy
- **Plugin**: Copy the `apple-tree-rail/` folder into `<Your-Vault>/.obsidian/plugins/apple-tree-rail/`, then enable **ChatGPT Companion & Tree Rail** under *Settings → Community plugins*.
- **Theme (Optional)**: Copy `themes/ChatGPT/` into `<Your-Vault>/.obsidian/themes/ChatGPT/`, then select **ChatGPT** under *Settings → Appearance → Themes*.
