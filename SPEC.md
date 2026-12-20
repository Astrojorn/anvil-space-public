# Anvil Space — Specification

[English](#english) · [Português do Brasil](#português-do-brasil)

## English

> A lightweight, open-source, local-first infinite canvas. It uses Rust and the system WebView.
> Boards, folders, documents, and logs are saved in readable Markdown (`.md`) files.
> Anvil Mods are third-party plugins that add declarative clock or label blocks.

Working name: **Tela**. Specification version 0.1. File format: `tela: 1`.

---

## 1. Goals and non-goals

**Goals**

1. A small, fast desktop app with a Rust shell (Tauri 2) and native ES modules in the frontend.
2. Local data and offline operation. The app requires no account or server and collects no telemetry.
3. Markdown (`.md`) files for boards, folders, documents, settings, and logs. Edit them by hand, track them in Git, or open them in an editor such as Obsidian or VS Code.
4. Add declarative clock and label blocks with Anvil Mods in `plugins/`. Reload and check their status in Settings.
5. Open-source code under the MIT license.
6. Visual design and layout based on the reference in section 6.

**Outside the v0.x scope**: real-time collaboration, built-in sync, a mobile app, and a plugin marketplace. Folder sync can be managed with Git, Syncthing, or Dropbox.

> VisualOS inspired the local-first canvas and nested boards. Anvil Space implements that idea independently with its own code, assets, names, and icons.

---

## 2. Architecture

```
┌──────────────────────────── Tauri 2 (Rust) ────────────────────────────┐
│  src-tauri/       comandos finos: validam e delegam                     │
│  crates/tela-core biblioteca de arquivos: sandbox, escrita atômica,     │
│                   lixeira, busca em .md  (sem dependência de Tauri)     │
└───────────────┬─────────────────────────────────────────────────────────┘
                │ invoke()  (fs_*, ws_open, config_*)
┌───────────────▼──────────────── ui/  (HTML + CSS + ES modules) ─────────┐
│  core/format.js    parse/serialize do formato .md   (puro, testado)      │
│  core/workspace.js estado, boards, histórico, autosave, logs, assets     │
│  core/registry.js  tipos de card · ferramentas · comandos                │
│  core/plugins.js   carrega manifestos declarativos de Anvil Mods                 │
│  canvas.js         viewport, seleção, arrastar, desenho, setas           │
│  cards/builtin.js  note · text · title · todo · board · doc · image ·     │
│                    banner · frame · link · bookmark · draw              │
│  ui.js · dialogs.js  barra superior, ferramentas, busca, configurações   │
└──────────────────────────────────────────────────────────────────────────┘
```

Key decisions:

| Decision | Reason |
|---|---|
| Rust only for disk, sandbox and search | Maintains small binary; product logic stays in JS and updates without recompiling |
| Front-end **without build** (ES native modules) | `Ctrl+R` already loads new code; no Node/npm to run |
| Built-ins registered by the app | The app also registers card types for supported Anvil Mod templates |
| Declarative local extensions in JSON | The manifest configures block models implemented in the interface of the app |
| Navigator mode (virtual disk in `localStorage`) | Development and automated tests without compiling the Rust |

---

## 3. Disk Layout

In the interface, the boards are called **Pages**. The internal names `board.md`, `type=board` and the existing API of the plugins remain compatible with already created pages.

```
Tela/                         ← workspace (pasta escolhida; padrão: Documentos/Tela)
├─ workspace.md               ← nome e configurações (frontmatter)
├─ board.md                   ← board raiz ("Meu canvas")
├─ tarefas/                   ← cada board filho é uma PASTA
│  ├─ board.md                ← … com seu board.md
│  ├─ assets/foto.png         ← mídia legada deste board
│  ├─ docs/ideias.md          ← documentos .md avulsos do board
│  └─ sub-board/board.md      ← boards aninhados em qualquer profundidade
├─ logs/2026-11-22.md         ← um log .md por dia
├─ plugins/<id>/plugin.json
├─ .trash/                    ← objetos excluídos, arquivos arquivados e pastas recuperáveis
└─ .tela/
   ├─ media/<prefixo>/<sha256>.<ext>  ← acervo durável de originais e bookmarks
   ├─ activity.json                  ← recentes, favoritos, contagem por dia e notificações
   ├─ cache/posters/                 ← prévias de imagens regeneráveis
   └─ transactions/                  ← diário e cópias de recuperação de operações em andamento
```

Configuration** of the app** (not workspace) — last workspace and recent — is in `config.md` in the system configuration directory (`~/.config/dev.tela.app/` on Linux), also in Markdown.

The order of the tabs and the active tab are saved in `.tela-session.json` at the root of each workspace. When there are piles, the optional `stacks` field keeps the grouped paths. The `recent` field records the access order and allows restoring the representative guide of each stack. Pass the mouse or use the arrow down to open the stack list. Clicking on the label opens the last guide accessed. Drag the tabs inside the list to rearrange them with the open stack. In the main bar, drag a tab or a stack without fixed guides to the side of the destination to change the order. Drop a loose tab in the center of a pile to add it to the end of the list. The context menu allows closing a tab, either inside a stack or in the main bar. Fixed guides need to be unfixed before closing. The optional `pinned` field keeps the paths of the fixed guides. The `tabWidth` width is a workspace preference and starts at 160 px. If the file does not exist yet, the screen imports the old session of the WebView `localStorage` when available. The positions and the zoom used when alternating between boards continue in the storage of WebView.

New images, icons and miniatures of landmarks use `media:<sha256>.<ext>`. Similar files from the same media can be shared between pages, including after moving or copying cards. The `assets/...` paths of pre-existing pages remain readable and can be exported with the page. The option **Export page with media (.zip)** brings together the selected page, its daughter pages, documents, synchronized referenced groups and media accessed by this set. References to external pages of the package continue to point to the original destination.

**Export page as PNG** offers transparent background or the grid of the theme. On the desktop app, **Salvar como...** opens the system window to choose name and folder. The image covers only the area of cards and arrows, with a margin of 36 units of the canvas. Infinite banners and dividers extend to the cut of this area. The resolution is reduced when necessary to respect 8,192 pixels per side and 24 million pixels in total. **Share page by code** uses a worker to generate the compressed code of the page, its subpages and the included files. Codes larger than 256 KiB are available to copy or download without appearing in the text box. The desktop ZIP is recorded directly in the chosen file. **Import page by code** creates a copy within the current page, remaps identifiers and internal links and reuses identical media already in the collection.

**Backup and restoration** records multiple local destinations or synchronized by a provider and accepts encrypted sending to R2 by signed URL. The `.tela/media/` collection is part of the durable data. The `.tela/cache/` cache is regenerable. The restoration publishes a new folder after validating and extracting the package.

**MCP** uses a separate STADIO executable and authorizes a workspace per process. Writing is opt-in and can occur with open workspace. The desktop and MCP coordinate text recordings by the workspace lock. Refer to the [backup guide and MCP](docs/backup-mcp.md) for formats, limits and customers.

---

## 4. Format of `.md` files

### 4.1 `board.md`

````markdown
---
tela: 1
kind: board
id: b_x1y2z3w4
title: tarefas
iconEmoji: 📌
created: 2026-11-22T03:40:00-03:00
---

# tarefas

Texto livre opcional aqui é preservado (campo `intro`).

::: card id=c_a1 type=text x=240 y=144 w=264 h=72
tasks
:::

::: card id=c_b2 type=todo x=240 y=216 w=264 h=96 checked=true color=green
criar meu app pkms // zettelkasten
:::

::: card id=a_9 type=arrow from=c_a1 to=c_b2
:::
````

Rules:

- **Frontmatter** simple (`chave: valor`); unknown keys are **preserved** when saving.
- Each card is a `::: card <atributos>` block ... `:::`. The content among the fences is the **body** (Markdown for notes).
- Attributes: `id type x y w h` are core; **any other** becomes card `props` (e.g.: `color`, `checked`, `ref`, `src`, `url`, `size`). Values with spaces use JSON (`title="olá mundo"`) quotation marks.
- If the body contains lines starting with `:::`, the fence uses **plus two-points** (`::::`) — the parser always closes with the same fence that opened.
- **The order of the blocks is the order of stacking** (the last is above). Frames (`frame`) always stay at the bottom.
- Archive edited by hand is tolerated: without `id` (genera one), without quotation marks, CRLF, block without closing.
- Text outside the `intro` block and after the last card is discarded when saving — documented, not silent.

The `tela-format` crite concentrates the reading of the fences and the assembly of the document. The graph uses this reader in Rust. In the interface, `format.js` preserves the interpretation of values, unknown properties and line positions used in the search. The demo can test the same core compiled for WebAssembly. The disk format continues in version 1.

### 4.2 Types of card embedded

| `type` | Body | Props | Interaction |
|---|---|---|---|
| `note` | Markdown | `size`, `color`, `align` | Formatting excerpts, lists, clickable task boxes and Markdown structures |
| `text` | Markdown in compact presentation | `size` (s/m/l/xl), `color`, `align` (`left`, `center` by default, `right`) | Formatting excerpts, lists, clickable task boxes and tables |
| `title` | text | `level` (`h1`, `h2` by default, `h3`), `color`, `align` (`left` by standard, `center`, `right`) | 2 clicks edited |
| `todo` | description | `checked`, `color` | brand/unscheduled box |
| `board` | title | `ref` = child folder name, or `target` and `targetId` = existing Space. `followTitle: true` displays the destination title. `borderColor` = optional hexadecimal color, `borderStyle` = `solid` (standard), `double`, `dashed` or `dotted` | 2 clicks open or activate the tab of the board |
| `doc` (Topical) | title | `ref` = `docs/x.md` | editor of hierarchical topics in canvas, with internal roll |
| `code` | source code | `language` : language | monospaced editor and visualization with syntax enhancement, available in **Mais** |
| `image` | — | `src` : media reference or legacy path `assets/x.png`, `assetName` and optional `crop` | insert by the collection, import or edit the clipping |
| `image-frame` | — | same references and cut of `image`, `imageTitle` and `borderColor` optional | header when there is title and top button in the hover to enlarge |
| `banner` | — | `src` = `assets/x.png`, `imageHeight` = image height before conversion, `crop` and optional `bannerPosition` | extends the bottom to the sides of the view, with a height of up to 320 px in the canvas |
| `synced` | group name | `syncId` : identifier of the group content | shows the synchronized blocks and offers** Edit blocks** |
| `table` | JSON versioned with cell lines, columns and text | — | edition in the canvas, loops to reorder, color menu per line or column and buttons + |
| `database` | title Markdown and JSON block versioned with properties, records and visualization | — | table or table editable. The base is identified by card ID |
| `database-query` | title Markdown and JSON block versioned with the origin of the query and the visualization parameters | — | shows the records of a base or base with a common property, with edition made at the origin |
| `frame` | title | `color`, `size` (s/m/l/xl), `align` (left/center/right) | Drag the board takes the cards inside it. The selection bar adjusts the title |
| `rectangle` | — | `color`, `fill`, `borderColor` | drag to draw and adjust the edges or corners. The filling can be opaque, semitransparent or transparent |
| `divider` | — | `color`, `infinite` | the button alternates between the extension throughout the view and the width of the block, adjustable by the two nozzles |
| `link` | title | `url` | existing card or created when pasting a URL. Two clicks open in the default browser |
| `bookmark` | exhibition title | `url` elbow, `bookmarkTitle`, `bookmarkPending`, `preview`, `previewRevision` | Saves the offline link and loads the previous in the background |
| `button-mark` | title of previous | `url` elbow, `preview`, `previewRevision`, `siteIcon`, `bookmarkWidth`, `bookmarkHeight` | Compact Bookmark conversion. Opens the link and allows to return to the original dimensions and previous |
| `quote` | editable citation | `quoteEmoji` or `quoteImage` (collection reference), `size`, `align` | customizable icon by emoji, gallery, file or collage and conversion between types of text with preservation of the body |
| `hex-color` | hexadecimal color with `#` | `hexBorder=false` hides the edge | text and border use the same black or white of greater contrast. **Borda**, in the selection bar, alternates the edge |
| `draw` | `x,y x,y …` points (related to the card) | `sw` (thickness), `color` | pen tool |
| `arrow` | — | `from`, `to` (ids), `color` | arrow tool: dragging from one card to another |

For common images and frame, applying a clipping preserves the position of the block and resizes its box. The option to restore the original recovers the size prior to the first cut, registered in `cropBaseSize`.

The gallery of the tool **Imagem** brings together the local collection and the images referenced in legacy archives of the pages. Insertions reuse the media reference in the workspace. When the source is a legacy file from another page, its bytes enter the shared collection and the insertion starts to use this reference.

The folder after a `board` and file after `doc` are created ** after name confirmed** after file name = slu after title created after title change after title change while not folder).

Titles, texts, notes, tasks, alarms, reminders, landmarks, button-marks, frames, citations and rectangles can store the optional property `borderColor` in hexadecimal. This color is independent of `color`, which continues to represent the filling. The absence of `borderColor` maintains the standard boundary of the block.

#### Databases

The body of both card types uses a Markdown header followed by a `json` block with `version: 1`. On the basis, `properties` defines the columns by stable ID, and `records` keeps the ID, title, notes and values indexed by the property ID. `view` keeps the card preferences, such as visible columns, filters, sorting and grouping.

A reused property maintains its ID, so that queries identify the property on various bases. Each base keeps its values and can edit the name or options of the column locally. Relationships keep the ID of the destination base in the definition and the IDs of the records linked to the value. The app calculates the references received and the abstracts in the reading. Moving the basis between pages maintains its ID and its relationships. Archive the base removes it from the queries until it is restored.

Selection options continue to be stored in `options` as text. The optional map `optionColors` associates the name of the option with the color of the screen palette. Ancient bases receive colors in the order of options when displaying the table. Create a tag in the cell saves the option and its use in the record in the same update.

Each base or query can have saved guides from **Table**, **Galleria** or **Kanban**. Filters, order and widths belong to the visualization. Kanban group by a selection property or checkbox. The Gallery shows the optional cover of the record.

Each new record refers to an independent topic in `topics/<id>.md`. Records with old notes are migrated when opened. The Selector of the Topics block creates a new file or inserts a reference to an existing topic. Old documents in the `docs/` directory remain readable. The name Spaces is used in the interface for the canvases, which continue in `board.md`.

`view.columnWidths` stores the widths of the columns by identifier. Each base or query has its own adjustment. Card grew after the top left corner after adjusting the visible content or finding an obstacle. `databaseAutoExpand=false` turns off this behavior. The resulting size is saved in the card dimensions. The Small, Medium and Large presets adapt to the window area and pause the automatic expansion when applying a size. Activate the expansion at the top of the card to grow again with the data. The table and the board show point navigation when there is internal vertical rolling. By continuing rolling on one end, the gesture passes to the canvas.

A `source` query with a base ID or `property` with the ID of a common property. Its visualization preferences are independent, and the editing of a record is recorded in the `board.md` of the source base. Property queries display the columns present in all corresponding bases. In a partial export of the workspace, references remain available when the source bases are part of the package.

### 4.3 `docs/*.md`

The **Audio** block, in **Mais**, imports a file or records the microphone chosen in the **Gravar** guide. The file is in the collection by content and the card stores `src`, `assetName`, `bytes` and the description in its body Markdown. Click on the name to rename the block. Title stands after `audioTitle` after file names after `assetName`. The limit is 24 MiB per file. The player loads the media by clicking on **Play** and pause when leaving Space. MCP returns audio with `read_audio` to customers compatible with audio content and records the description with `update_card`, using the current Space review.

The ** Topics** card edits topics on the page and maintains the internal type `doc`. Enter creates another topic, Tab and Shift+Tab change the level and control next to the loop folds the branch. Click on the writing area to start another topic, paste multiple paragraphs to create separate topics or press Space when editing a loose stretch to convert it. The card grows vertically to the next obstacle or window limit. The internal roll uses points proportional to the content size. **Expand for reading** opens the same editor in a larger area of the current guide. Nested lists and existing Markdown excerpts are read from the same file. Select text in a topic opens the font formatting, background, bold, italic, link and H3 title. **Size** applies the Small, Medium and Large profiles with references of 520 × 384, 790 × 920 and 1080 × 1160 in a 2K window. The window's useful area adjusts the dimensions, respecting the other cards. The upper and left loops stand out together and select the Topic block. The topic loop opens actions to edit, move and exclude the branch, or it can be dragged to reorder and change the hierarchy. Dropping on the text nests the branch, and releasing on the left margin of a subtopic allows to bring it to the parent's level. In an empty topic, enter **/** to insert a link, bookmark, image of the collection or upload, or code block. These contents continue in Markdown and local media follow in the workspace collection. The lines of descent appear when the block is selected or in editing. They connect each topic to the parent and highlight the path of the ancestors when passing the mouse or focusing. The control of collecting and expanding is to the right of the marker. In the loop, ** Usar number** alternates the marker and numbers the numbered topics of the same father. **Destach topic** applies a background and saves the state in a Markdown `<!-- tela:highlight -->` comment. In the image loop, bookmarks and code, **Position and size** adjusts alignment and width. The code block selector applies language enhancement and saves its identifier on the Markdown fence.


```markdown
---
tela: 1
kind: doc
title: Ideias
---

# Qualquer Markdown
```

### 4.4 `workspace.md`

```markdown
---
tela: 1
kind: workspace
name: Meu espaço de trabalho
grid: 24
snap: true
snapCards: true
showGrid: true
theme: dark
customThemes: "[]"
scrollZoom: false
---
```

In **Settings → Appearance**, each style shows a previous canvas with the name below. **New style** uses active style as a basis. The editor accepts HEX and allows customizing the colors of canvas, panels, cards, text, highlight and block palette. The previous one changes during editing. When saving, the screen stores the active style in `theme` and the personalized definitions in `customThemes`. The custom catalog is a JSON array with the fields `id`, `name`, `base` and `palette`.

### 4.5 `logs/AAAA-MM-DD.md`

```markdown
---
tela: 1
kind: log
date: 2026-11-22
---

# Log 2026-11-22

- 03:40:12 `info` workspace aberto: /home/astro/Tela
- 03:41:02 `info` board criado: tarefas
- 03:50:44 `error` plugin quebrado falhou: boom
```

Registered: workspace opening, creation of boards/docs, loaded plugins/failures, rescue faults and untreated JS errors. Batch recording (400 ms) with `append` — never rewrites the file.

---

## 5. Rust Layer (`tela-core`)

All paths are **relative** to workspace. Guarantees (covered by tests):

- It rejects `..`, absolute paths, unit prefixes (`C:`), NUL and **symlinks that point out**.
- **Atomic writing**: records in `.<nome>.tela-tmp`, `fsync`, `rename`.
- **Lixeira**: `trash` moves legacy files to `.trash/<epoch>-<nome>`. Eligible objects and their resources are archived after `.trash/objetos_*/`. `purge_trash` removes an immediate entry after confirmation against the interface. The workspace root is out of these operations.
- `rename` does not overlap. `list` hides hidden files, folders first.
- `search`: substring without differentiating capitals in all `.md` (hidden / trash, files > 2 MiB).

Tauri commands: `default_workspace`, `ws_open`, `fs_read_text`, `fs_write_text`, `write_tab_session`, `fs_append_text`, `fs_read_b64`, `fs_read_image`, `fs_write_b64`, `fs_list`, `fs_stat`, `fs_mkdir`, `fs_trash`, `fs_purge_trash`, `fs_rename`, `fs_search`, `bookmark_fetch`, `workspace_graph`, `config_read`, `choose_workspace` and `remember_workspace`. The folder selector runs in the native code. The official plugin `opener` opens links.

### Languages and spelling

In ** Settings → Languages and spelling**, the language of the interface can be Portuguese from Brazil, American English, Spanish, French, Simplified Chinese or Russian. The choice belongs to the profile of the application. The texts of the interface that are still outside the catalog exhibit Portuguese. Archives and titles created by users maintain their original language.

The orthographic correction of the desktop version uses Spellbook and local Hunspell dictionaries. The **Orthographic Correction** switch pauses the marking and suggestions immediately. The preference is saved in the local profile of the application and the active dictionaries are preserved. The packages are in `dicionarios/<id>/` within the app configuration. A `dicionarios/` folder next to the executable has priority. For manual installation, copy the `<id>.aff` and `<id>.dic` pair to the identifier folder. The `pt-BR` pair is the initial preference when `spell_active` is still absent in `config.md`. Active languages are independent of the interface language. Any active dictionary can accept the word and the main language provides the first suggestions.

The checker highlights words in notes, texts, titles and topics with CSS Custom Highlight, in lots after about 300 ms of pause. It ignores `[[ ]]` links, code excerpts, URLs, e-mails, HEX, digits, words of a letter and capital acronyms. The right click on the word offers up to five suggestions, **Add to the dictionary** and **Ignorate in this session**. The personal dictionary is atomically recorded in `dicionario-pessoal.md` at the root of the workspace, with Markdown `- palavra` items. The loading runs in the background and updates the marking when concluding. In the browser, the broker is turned off.

**Updating a catalog** searches for JSON when requested. **Low** and **Update** check SHA-256 before extracting. The ZIP should contain the Hunspell pair and `LICENSE` in the root or in the identifier paste. The app records `pacote.json` from the catalog metadata and changes the version only after validating the extracted package. The interface displays size, license, state and progress. Installation, removal and failures remain in the workspace logs.

The catalog is a JSON envelope with `payload` and `signature` in Base64. The app verifies the Ed25519 signature of the exact bytes of the catalog before accepting the metadata. The compilation receives `ANVI_SPELL_CATALOG_URL` and `ANVI_SPELL_CATALOG_ED25519_PUBLIC_KEY`. Catalog and packages require HTTPS direct. Without the URL or the public key, offline mode remains available.

The Tauri commands are `spell_status`, `spell_check_words`, `spell_suggest`, `spell_add_personal`, `spell_catalog`, `spell_installed`, `spell_install`, `spell_remove` and `spell_set_active`. Load events, availability and progress are emitted as `spell-loading`, `spell-ready` and `spell-progress`.

### Bookmark previews

Collect an HTTP(S) URL isolated from the canvas or select **Bookmark**, enter the address and click **Salvvar**. The card opens the original URL in the browser even without a previous file. The desktop app consults metadata in the background. The previous and miniature are in the local collection. The legacy files in `assets/` remain readable. In ** Edit link and title**, report a title to keep it in updates or empty the field to return to the automatic title.

**Update** consults the address again and replaces the previous one completely. If the site removes the image or the description, these elements also disappear from the previous one. If the query fails, the card keeps the saved version. A copy can be updated separately. The editing history preserves the current preview by undoing other actions. Shared files are only removed when the last durable and historical references cease to exist. **Workspace → Clear media without references** checks the collection, including files abandoned by interrupted imports.

The CSP of the desktop window restricts scripts and workers to the origin of the application and allows the compilation of WebAssembly. The Rust bridge authorizes the default folder, recent workspaces and folders chosen in the native selector.

---

## 6. Interface and visual identity

Calibrated by the reference print (sampled PNG cores — pixel to pixel at `tests/visual.py`).

| Element | Dark | Variable |
|---|---|---|
| Canvas bottom | `#1f2128` | `--bg` |
| Upper bar / tools / menus | `#222229` | `--panel` |
| Panel partitioning | `#1c1e25` | `--panel-edge` |
| Card | `#3b3e43` (`#484b50` edge) | `--card` |
| Text / highlight / mute | `#eceae4` · `#e7e5e0` · `#9c998f` | `--text` `--text-strong` `--muted` |
| Active tool | `#ececea` background, `#232428` icon | `--sel-bg` `--sel-fg` |
| Zoom bar | `#232428`, `#3a3b41` edge | `--zoom-bg` `--zoom-border` |
| "Salvo" indicator | `#4db36b` | `--ok` |
| Grid points | `#8b8c90` ash at ~55% | `--dot` |

Clear (`#f4f3f0`...) and automatic (follow the system) theme in `Configurações → Aparência`.

**Areas of the screen**

```
┌──────────────────────────────────────────────────────────────────────┐
│ [Workspace ▾] │ [Meu canvas] [tarefas ×]        ● Salvo ↶ ↷ 🔍 ⤴ ⚙    │  barra superior 44 px
├──────────────────────────────────────────────────────────────────────┤
│                          Meu canvas › tarefas                       │  caminho centralizado 36 px
├──┬───────────────────────────────────────────────────────────────────┤
│▣ │  · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·  │
│▤ │  · · ┌──────────────┐ · · · · · · · · · · · · · · · · · · · · ·  │
│T │  · · │    tasks     │ · · · · · · · · · · · · · · · · · · · · ·  │  canvas com grade
│▭ │  · · ├──────────────┤ · · · · · · · · · · · · · · · · · · · · ·  │  de pontos (24 px)
│▨ │  · · │ ☐ tarefa     │ · · · · · · · · · · · · · · · · · · · · ·  │
│… │  · · └──────────────┘ · · · · · · · · · · · · ┌─────────────┐   │
│  │                                                 │ −  100%  + ⛶│   │  zoom bar
└──┴─────────────────────────────────────────────────┴─────────────┴───┘
 barra de ferramentas flutuante (esquerda, centralizada na vertical)
```

The toolbar starts with **Select**, then offers **Note**, **Text**, **Title**, **Space**, **Image**, **Bookmark**, **Topics**, **Frame**, **Task**, **Draw**, **Arrow**, and **More**.

The button **Seta** opens a side menu using **Rect arrow**, **Rect line** and **Mollable line**. Drag to create a line in the canvas or between two cards. For a moldable line, click to mark the start and each point. Use `Enter` or double click to complete. With the selected line, drag the points, double click on the layout to insert another or use `Delete` with a curve point in focus to remove it. The selection bar controls the tip and shape of the tracing. Deactivate **Slow curves** to connect the same points with straight and quinous segments. The optional attribute `smooth=false` saves this choice. Free lines are `line` cards with coordinates related to their rectangle. Connectors between cards continue as `arrow`, with the curve points relative to the card of origin.

Select a card and use **Converter** to switch between Text, Title, Note and Task. The conversion maintains the content, position, arrows and card history. In an image, the same control allows to create a banner or return to the original format. Each side of the banner begins with the colors of the visible edge, shows the most saturated colors on the same side and progressively darkens until black. The position of degradês follows the image in the canvas. The black belt continues by the width of the view when the image leaves the screen.

The **bar of selection** is the floating bar that brings together colors and actions of the selected card. In the titles, it offers H1, H2 and H3. In the Text and Title cards, it also allows aligning the content to the left, to the center or to the right.

The **Outline** button appears at the right of a board with at least one title or banner. Pass the mouse or click to see the titles from top to bottom, from left to right in case of tie. The retreat indicates the levels H1, H2 and H3. Each entry frames the title in the upper part and gives space to the blocks of the section below. **Go to the beginning** positions the highest 8 px banner below the Breadcrumbs bar, centered horizontally. Without banner, leads to the first title. **Go to the end** animates to the last block in the vertical order of the canvas, from left to right in case of tie. The roll and drag of the canvas up have the board banner as a limit. Converting the last banner into image restores infinite motion. Titles and banners within synchronized groups also appear in the summary.

### Workspace panel and alarms

The rounded gray loop at the left edge opens the floating panel below the breadcrumb bar. The panel expands and collects laterally, and the loop clears while it is open. The sections have independent surfaces. The menu of a tab or a breadcrumb allows you to favorite your page. It brings together recent pages, favorite pages, activity of the last seven days with calendar per year, notifications and next warnings. The activity counts the openings of confirmed pages and editions. Contents and recent use the ID of the page. Recents go from the youngest to the oldest opening. In Favoritas, drag the lines or use the arrows in the loop to change the saved order.

A click on the alarm body opens the editor, and the icon uses the same emojis selector and page images. The card stores the choice in `alarmEmoji` or `alarmImage`. The internal card `alarm` saves the title in the body and the properties `alarmAt` (date UTC ISO 8601) and `alarmMode` (`alarm` or `reminder`). Time and date can be activated separately. Only the date is scheduled for the beginning of the local day. Only the time schedules once in the next occurrence. `alarmDay` and `alarmClock` record the fields used, and `alarmSchedule: none` registers the choice to leave both off. Previous cards with `alarmAt` continue with date and time. The scheduler follows the open workspace pages. It records each combination of card ID and schedule once. Recent alarms trigger sound on Windows and reminders are silent. Yields while the app was closed enter as notifications in the next opening, without depending on a service in the background.

### Text, code and image actions

- The formatting bar offers **Aa** between Italic and Link. Small selections became capitals. Capital or mixed selections became tiny, preserving the formatting and destination of the links.
- The code block has **Size** next to the language. The three presets adapt to the window and respect neighboring objects.
- **Copy** image in the selection bar and in the actions of the card copies the image or banner as PNG for the transfer area. The copy uses the clipping applied to the card. In Windows, Ctrl+C with a single image or selected banner uses the same flow. Copy card in the context menu keeps the copy of the object to other pages.

### Block groups

Select at least two blocks with `Shift` and open the right button menu or **More actions**. **Grouping** blocks gives members the same `groupId`, allowing to select and move them as a unit. **Ungroup blocks** removes the bond. A duplication creates an independent group.

**Create synchronized block** accepts an unlocked compatible card. For a selection of several cards, **Create synchronized group** performs the same operation. The app stores the selected native cards, the internal connections and their resources in `.sync_<id>/board.md` and resource folders from the same directory. **Copy reference** and `Ctrl+V` insert another view of the same content in a workspace board. Each instance has its own position and size. The blocks maintain their original dimensions, centralized in the internal area. The resizing respects the minimum margins.

**Generate synchronized reference** in the menu of a frame synchronizes the frame and the blocks contained in it and copies the reference. ** Edit** blocks appears when passing the mouse or selecting the reference and opens a draft in the current guide. **Apply** records the shared content and updates the references. **Cancel** discards the draft.

**Undo synchronization**, in the reference menu, replaces that instance by local cards in the same region of the board. The resources are copied and the connections of the canvas are restored. Any other references remained synchronized together again after `Ctrl+Z` returned displaying reference.

Right click and use **Travar** to keep a card in place, including group drags, frames and matching sequences. Locked cards are also protected from resizing and transferring. The padlock saves `locked=true` in the card and **Destravar** releases the movement.

Use **Collect image...** or give two clicks on an image or banner. Drag to select the visible part and use the corners to adjust. The card holds `crop` as four normalized edges between 0 and 1 in the left, top, right and base order. **Restore original** displays the entire image again when applied. The `assets/` file remains intact.

To move the image inside a banner, drag the handle of four arrows in the upper right corner. Click on the handle and drag along the banner either using the keyboard arrows after the focus handle. `bannerPosition` holds two values after 0-1 for horizontal and vertical movement inside after the crop. Existing banners open centralized. The framing is saved by releasing and can be undone.

The desktop app reads the files of the banners in binary, outside the thread that meets commands. The tabs share a cache of recent images with size limit. Degradês follow the framework using a reduced sample, while WebView displays the original file with the animation of GIF or WebP.

### Shortcuts

| Key | Action |
|---|---|
| `V` `N` `T` `B` `I` `D` `F` `C` `P` `A` | tools |
| `Esc` | back to select / clean selection |
| Double click on empty | new note |
| `Del` / `Backspace` | delete the selection and file the eligible objects in the dump |
| `Ctrl+Z` · `Ctrl+Shift+Z` / `Ctrl+Y` | Undoing! |
| `Ctrl+D` · `Ctrl+A` | double? |
| `Ctrl+X` · `Ctrl+C` · `Ctrl+V` | cut! |
| `Ctrl` + dragging a card | create a copy in the indicated position when releasing |
| `Ctrl+K` / `Ctrl+F` | global search. With selected text in an editor, `Ctrl+K` opens the link field |
| `Ctrl+,` | configurations |
| `Ctrl+T` / `Ctrl+W` | open Spaces selector / close current tab |
| `Ctrl+Shift+Tab` / `Ctrl+Tab` or `Ctrl+Page Up` / `Ctrl+Page Down` | anterior tab / next tab |
| `Shift`+rod | horizontal roll |
| `Shift`+clique/`Shift`+scramming | switch selection / move only the block under the cursor |
| `Enter` / `F2` | edit selected card |
| `Ctrl+Enter` in a task | create and edit another blank task below |
| Setas / `Shift`+arrows | move selection (middle grid / two grids) |
| Right button + drag bottom, `Espaço` + drag, middle button | move the canvas |
| Left button + drag the bottom | Rectangle selection |
| `Ctrl`+roda · `Ctrl+=` `Ctrl+-` `Ctrl+0` `Ctrl+1` | Zoom?? |
| `Alt` when dragging | ignores the grid and the fit between cards. If pressed before the drag, only the explicit selection moves |
| `Ctrl+R` / `F5` | **reload app and plugins** |
| Paste image/text/URL | creates image / note / link |
| Release image files | creates image cards |

The canvas offers rectangle selection and grid fitting. During the selection by rectangle, approaching the pointer of an edge moves the canvas continuously. The initial corner remains fixed in the space of the page and the blocks outside the visible area remain selected if they are within the rectangle. The selection bar brings together colors, size, alignment and actions such as bringing forward, duplicate and erase. Use **Borda** in Notes, Texts, Titles, Labels, Button-marks, Framed Images, Rectangles and Quota Blocks to choose samples of the theme, recent colors or a personalized color. Transparent rectangles maintain the edge of 3 px. In ** Copy format**, choose size, colors or both, click on the model after applying against other blocks after doing things after doing things along the same work space. `Esc` close after tool. On Windows, **Conta-drops** displays the visible color under the HEX cursor. Click to select it and click on the blocks to apply the filling color. **Save** format, in the disket of the tool bar, save blocks or groups in `.tela/scratchpad/`. Each model preserves the content, colors, dimensions and disposition. Connections between selected blocks are recreated in the copy. A click inserts the model in the center of view and the drag defines the insertion point. Breadcrumb opens nested boards and allows renaming the current board with a double click. By focusing on the window, the screen rereads the board if another program changed it.

**Note**(`N`) and **Text**(`T`) share publisher. Click on the text to position the cursor or give two clicks on the block content area. Enter number, point and space at the beginning of the line to create a numbered list, `-` and space to create markers, or `[]` to create a task box. `Enter` continues the list. In an empty item, the sequence ends. By erasing a numbered item, the sequence is renumbered from the initial number. The task boxes are clickable and the completed text is green and scratched.

Select a stretch to change the color of the text and background, apply bold or italic, switch capitals and tiny, insert a link or adjust the alignment of the lines. Paste a URL over the selection creates a link. Typing `[[` suggests links to Spaces. The selection bar controls the size, alignment, color and edge of the block. Both accept Markdown tables and save the content in Markdown. ** Show source Markdown**, in **Settings → Editor**, reveals syntax during editing. Note also renders titles, citations, dividers and Markdown code blocks. The text has a compact presentation and is centralized by standard.

When selecting text in an editing block, the **bar of selection** expands with animation and reveals bold, italic, presets and personalized font and background colors. The left, center and right alignment controls apply to the paragraphs that the selection touches. In the documents, the controls are next to the editor. Collect an address with `Ctrl+V` to link the stretch or use `Ctrl+K` to edit a link in the bar. `Alt+F10` focuses on keyboard formatting. The changes are saved in the body of the block in Markdown.

A click on editable text positions the cursor in the clicked section. Click on a card-free area to select it. The bar keeps its edge close to the card during the expansion. When opening a color selector, the field begins in **HEX**, with buttons for the **RGB** and **HSL** modes.

The editor shows styles and links directly in the text. To edit original syntax, activate **Show source Mark down** in **Set values → Publisher**. This preference is saved in the workspace. Complete hexadecimal codes, such as `#3fb5aa`, use the corresponding color in the text.

The tab bar is at the top, next to Workspace. The active flap has a rounded highlight. The **+** button opens the workspace board selector and allows creating a child board in the current board. Breadcrumb occupies the line below, centralized in relation to the window. Long paths can be rolled horizontally and open with the current visible board. Open an already listed board activates the existing tab. Close a tab keeps the board on disk. At the beginning, the screen restores the available tabs and the last active tab of the workspace.

The first board displayed when starting opens at 100%. With banner, the screen horizontally centralizes the highest banner and places it below the blankcrumb. Without banner, it centralizes the region that shows more cards in 100%. **Adjust to the** screen remains available to frame the entire board manually.

Upon returning to a recent tab, the screen reuses the native cards already assembled and applies the changes in the reread board of the disk. The cache maintains up to three inactive boards, with a total limit that gives more weight to images. Close a tab releases the stored elements. The recording of the session continues atomic and follows in a queue separated from the activation of the tabs. A session that has not yet reached the disk is recovered by the local storage of the window.

Click on the tab or folder card icon to open the same selector. The **Emojis** tab offers the complete Unicode 18.0 catalog, organized by category, with search and recent. The **Image** tab allows importing a local file.

The `board.md` of the board referenced guard `iconEmoji` or `iconImage`. The tab and the paste cards that point to this board display the same icon. Imported images are converted into PNG miniatures and recorded in `assets/` from the board itself.

Page cards have a continuous border by pattern. In the creation, the card receives a color drawn between the eight presets and keeps the choice in `board.md`. Use **Borda** in the selection bar to choose a preset, define a personalized color or change style.

### Workspace organization

Use the card menu, **Mover for folder...**, drag it into a folder or clipping and paste it into the destination board. When moving a folder, the screen takes its board tree and adjusts the paths of the open tabs. The destination needs to stay out of the moved tree. Linkes, documents and folder icons can also be copied. A folder copy is a shortcut with `target` and `targetId`, which identifies the folder even when it changes its path. Resources of images and documents accompany cards in transfers between boards.

`[[Nome da pasta]]` opens the folder by title or path, such as `[[Projetos/2026]]`. For simple names, the daughters of the current board have priority. If there are several results left, the Screen asks you to choose the destination. The syntax works in notes, Markdown citations, documents, texts and tasks.

**Workspace → Objects of workspace** opens an entire screen, with the **Actives** and **Lixeira** tabs, search and location in the canvas. The two tabs gather categories of Spaces, blocks, images and audios. Assets include separate media from the collection. The miniatures open the previous one, with pixel dimensions, original size and format for images. Locating a banner positions the image respecting the top of Space. In the dump, the actions of a archived set apply to the entire entry. Pages, documents, images, banners, benchmarks with address or previous and references of synchronized groups can go to the Wasteland. Notes, texts, tasks, arrows, forms and shortcuts of the page are recovered by the history of the canvas with **Undo** or `Ctrl+Z`, including when the exclusion also files files or pages.

The waste stores snapshots in `.trash/objetos_*/entry.md` with the necessary resources. **Restore** uses the original board when available and the root when it has already left the workspace. The definitive exclusion requires confirmation and acts on the chosen entry.

The gear opens**** Settings in whole screen, with navigation to the left between Workspace, Canvas, Appearance, Editor, Plugs and Shortcuts. When reaching the top or the end of the content, scrolling to this category. Make a brief pause and roll again in the same direction to move on to the neighboring category. The lateral menu changes category immediately. **Settings → Workspace** measures the logical size of the folder and shows files, folders, Spaces, media and trash. The reading runs on demand in Rust, omits redirections and warns if the total is partial. The floating panel of the workspace can cover the breadcrumb bar, below the tab bar.

The **Export** menu can save Space in PNG or WebP and copy the same capture to the transfer area. The four options allow choosing grid or transparent background. The image measures the content of Space and clips the extensions of banners and dividers. By copying WebP on Windows, the app publishes WebP and a bitmap with transparency for collage in other applications.

### Stars, tags and context links

In the sidebar, **Tags and **stars gather the two types of block. **Stars** creates an evaluation block. Click from 1 to 5 and use the counter to return to zero. **Tag or mention** accepts several markings in the same block, initiated with `#` or `@`. Select a workspace suggestion or press Enter to add a mark. The three points in the lower right corner open the editor when some marking is hidden.

Use **Seta → Context connection** and drag from one block to another. The search displays the blocks connected in the same result. Existing arrows between markings and other blocks also offer context. Use `#livros`, `@Henry David Thoreau` or `★4` to search directly. In the search, the option **Marcation** filters by type.

The search also brings together the blocks of a common or synchronized group. Select blocks that touch the edges and open the selection menu to use **Conect** blocks. The lower range indicates the contact and follows the standard color of the theme text. As long as there is a space between the blocks, the track and the contact relationship leave the scene. **Unconnecting** blocks removes the connection of the selected blocks.

### Workspace graph

The icon during the **Work space graph** lies between Workspace and the tabs. A click alternates between the graph and the current canvas, preserving the position, the zoom and the selection of the board. **Points** is the standard mode. The app remembers the chosen mode between **Points** and **3D Universe**. Old mode preferences and **Restore standard** open in Points.

**Points** distributes Spaces over a wide area, with proportional circles to the amount of blocks, text and connections. The map occupies the space available in the window. Lateral labels fit the visible density, fine lines indicate hierarchy and traced lines indicate references. Selecting a point generates a visual pulse. When dragging, the connected neighbors follow with delay and push close points. When released, the points return to the layout. **Distance**, **Group** and **Repulsion** adjust the distribution. In dense graphs, the zoom and highlight add local connections.

**3D Universe** distributes the branches of workspace on an inclined disk with variation of height and distance. Each Space organizes its blocks and children Spaces around itself. Click on a point to bring the whole group closer and click on the background to return to the previous frame. Two clicks open the Space or locate the selected block. The palette of the map differentiates the points by the group and by the depth, with brightness in the focus. Rust calculates the positions of Spaces and blocks. The WebView draws the map with perspective, highlights the connections of the point in focus and limits the amount of elements in the general view of dense maps. Drag to rotate, use the wheel or buttons to approach and move away with animation and drag with the right button to move. The wheel zoom keeps the point under the cursor and respects the reduced movement. The automatic rotation begins after a second with the mouse standing at the bottom. The movement and focus of the keyboard pause it. **Animal creation** reveals Spaces and blocks on recorded dates and keeps the map rotating while the button is active. Legacy blocks without their own date use the Space date when available. Inputs without date appear at the end. **System** follows the Windows motion preference. ** Activated** applies the choice of the app. The chronological revelation only begins with the button and works even when the rotation is deactivated.

In both modes, the current **Page** filter approximates Space and its connections with a camera transition. Deactivating the filter restores the previous frame. The two modes offer search, keyboard navigation and PNG capture of the visible area. The `workspace_graph` desktop command reads the `board.md`, solves references and calculates the Rust positions outside the interface thread. Both views draw the result in Canvas. The graph works offline on the desktop app. [Redstone Graph View](https://github.com/Astrojorn/redstone-graph-view) · [Original MIT license](ui/data/LICENSE-REDSTONE-GRAPH.md)

When approaching cards during drag, the screen fits edges or aligns centers and shows alignment guides. The option **Fitting cards** can be changed in the settings of the canvas.

Dragging a card takes together the cards that touch down or to the right, preserving the relative positions. The sequence ends where there is space between the edges. The contact must cover at least half of the cross-sectional dimension of the minor card.

Duplicate a task puts the copy immediately below the original, with the same horizontal position. If the space is occupied, the sequence of cards below goes down until there is enough space. Undoing restores the sequence in an action.

When releasing a card in the guide between two cards of the same column, the Screen puts the card in the middle and pushes the sequence from below only what is necessary to open space.

---

## 7. Anvil Mods (reload to apply changes)

Anvil Mods are third-party plugins. Put a `plugins/<id>/plugin.json` manifest inside the workspace and reload with Ctrl+R. The folder ID starts with a lowercase letter or number and uses up to 48 lowercase letters, digits or hyphens. **Settings → Anvil Mods** shows each mod’s status.

```json
{
  "schema": 1,
  "name": "Etiqueta de prioridade",
  "description": "Insere um bloco identificado no canvas.",
  "enabled": true,
  "template": "label",
  "text": "Prioridade"
}
```

The `label` model shows simple text. Model `clock` displays time after date and dispenses field `text`. `enabled: false` removes tool and holds data from blocks. The manifest can include `version` and `description`. The app validates fields and sizes, then registers the tool in **Mais** and the `extension-<id>` type.

`plugin.js` files remain on the disk without execution, including old approvals. Legacy types without corresponding model appear as unavailable and the content remains saved. The old clock example has an integrated renderer to conserve the existing blocks. New behaviors are implemented in the reviewable code of the app.

---

## 8. Saving, history, and reliability

- Manager operations that change several files record the steps before executing them. When opening the workspace, the Screen reverts the steps of an interrupted operation and releases the temporary operations already completed.
- Typing `[[` suggests pages by name and path. The arrows navigate by the results, Enter or Tab inserts the link and Escape closes the box. Ambiguous titles are inserted with the path to distinguish the correct page.
- The navigation with the right button at the bottom of the canvas differentiates click and drag. **Colar here** opens by releasing a short click with content on the clipboard.
- The app can show posters of heavy images and banners while the original file loads. The poster cache is local and has a size limit. GIF and WebP keep the animation in the original.

- **Autosave** 350 ms after each change; also when hiding the window and before recharging. Indicator: *Salvo / Saving... / Error when saving* (failure keeps the "dirty" state and tries again in the next change).
- **Historical**: snapshot by confirmed action (not by dragged pixel), up to 200 levels per board session.
- **Delete** never loses data: removes the *card*; folders/files remain on the disk, and `Ctrl+Z` restores.
- ** External change**: by focusing on the window, if `board.md` has changed on the disk and there is no pending edition, the board is reread.
- Untreated errors (`error`, `unhandledrejection`) saw lines in `logs/`.

---

## 9. Tests

| Archive | What | How |
|---|---|---|
| `crates/tela-core` | sandbox, atomic writing, append, base64, dump, rename, search | `cargo test -p tela-core --locked` |
| `tests/format.test.mjs` | round-up of `.md`, fences, quotation marks, CRLF, hand edited files | `node tests/format.test.mjs` |
| `tests/layout.test.mjs` | card fitting and insertion of tasks in sequence | `node --test tests/layout.test.mjs` |
| `tests/e2e.py` | UI in Chromium: card editing, canvas movement, flap restoration, paste edges, fitting and insertion in sequence, undoing, arrows, drawing, documents, search, logs, plugins and theme | `python tests/e2e.py` |
| `tests/visual.py` | reproduces the reference screen and compares colors with `docs/screenshot.png` | `python tests/visual.py` |

It installs the navigator dependencies according to `docs/development.md` in the screen repository.

---

## 10. Backlog and roadmap

### Implemented

#### Workspaces and boards

- [x] desktop app in Tauri, with development execution on Windows and browser mode with local storage.
- [x] Offline workspaces in local folders, with folder selection, recent list and workspace configurations.
- [x] Boards nested in pastes, with clickable breadcrumb bar and title renaming.
- [x] Abas per board, with exchange for the mouse or keyboard and reuse of open tabs. The screen restores the order and the active tab of each workspace when reopening.
- [x] **+** button to open or create boards, rounded highlight in the active tab and icons of board in emoji or local image.
- [x] offline catalog of emojis by category, with search in Portuguese and recent. The icons of the tabs and paste cards can be changed by both places.
- [x] Page cards with continuous edge and initial color drawn between presets. Personalization is saved in `board.md`.

#### Canvas, editing and content

- [x] Infinite canvas with zoom, screen adjustment, configurable grid and position and zoom memorized by board.
- [x] Right button drags the bottom. Left button selects and moves cards or selects by rectangle at the bottom.
- [x] Multiple selection, movement, resizing, duplication in the same board, visual reordering and deletion with undoing.
- [x] Duplication when dragging with `Ctrl`, with previous and fitting in the release position, preserving the cards of origin.
- [x] Transfer and copy of cards between boards, movement of paste trees and navigateable paste shortcuts.
- [x] Active object screen and persistent dump with restoration and definitive exclusion.
- [x] Link by title or paste path with `[[ ]]`.
- [x] Backlinks of the current page with excerpts from mentions in cards and documents and navigation for the origin.
- [x] desktop Graph in Rust with folders, objects, Markdown connections, navigation and local mode.
- [x] Native card types include note, text, title, task, board, document, image, banner, frame, link and drawing, with arrows between cards.
- [x] Benchmarks store title, description and miniature in the workspace for offline use, with manual update.
- [x] Titles at levels H1, H2 and H3 and conversion between content cards.
- [x] Image conversion into a banner with degradants that fill the sides of the canvas.
- [x] Repositioning the banner image by the upper right corner and binary cache loading.
- [x] Side summary with navigation by titles and return to the banner.
- [x] Local groups and synchronized references between workspace boards.
- [x] Persistent paddock to protect card position and reversible visual clipping of images and banners.
- [x] Markdown notes with clickable boxes, green text for completed tasks, texts with configurable sizes and documents with editor and previous side by side.
- [x] Image import by file, drag or collage. Paste text creates a note and pastes a URL creates a link.
- [x] Frames that take the cards contained to be dragged, free drawing and arrows with configurable color.
- [x] Color palette, light and dark themes, option to follow the system theme and keyboard shortcuts.
- [x] Card table with cell editing, reordering by loops and colors per line or column. Notes and texts render Markdown tables with vertical bars and a separator line. **Convert → Table** transforms an isolated Markdown table into an editable card.
- [x] Canvas-edited databases with table and table views, reusable properties, relationships, abstracts and queries with filters that can gather records from various databases.
- [x] Floating bar with presets to format text excerpts and URL collage to create links.
- [x] Adjustable rectangle by edges and corners, with opaque, semi-transparent or transparent filling. In transparent mode, the edge is thicker. Divisor adjustable by the tips in finite mode.
- [x] Setas and straight or moldable lines, loose or linked to cards, with optional tip and editable curve points.

#### Snapping and sequences

- [x] Magnetic attachment by edges or centers, with guides during the drag and option to disable the fit in the configurations.
- [x] Duplicate a task puts the copy close to the original, just below, and moves the cards that occupy the space in the sequence.
- [x] Dragging a card takes along the descendents leaning down or to the right. A space between the edges interrupts the sequence. Holding `Alt` before dragging moves only the selection.
- [x] Drop a card in the guide between two cards of the same column fits the card in the middle and displaces the cards from below only as necessary. The whole insertion can be undone in an action.

#### Data, search and extensibility

- [x] Boards, documents, configurations and logs readable in Markdown. The images are stored in `assets/`.
- [x] Automatic saving with state indicator, history of undoing and redoing by board and rereading of external changes when turning the focus.
- [x] Access to files restricted to workspace, with atomic writing and trash. Removing a card from a folder or document keeps the content referenced on disk.
- [x] Global search for content in Markdown, with the opening of the board or document found.
- [x] Search filters for file type and page scope, with card selection that contains the line found.
- [x] Export of the current board as Markdown file and copy of Markdown to the transfer area.
- [x] Markdown daily logs for workspace operations, plugin loading and errors, with access to the log of the day by the app.
- [x] Declarative local extensions with reloading and activation in the manifest. Cards of unavailable types keep the data.

#### Development

- [x] Local Git with initial commit, README for Windows, changelog, development guide and instructions in `AGENTS.md`.
- [x] Rust core tests, Markdown format, fit, interface and colors. IC workflow configured for Windows and Linux.

### Planned

#### v0.2

- [ ] Fix or stop cards.
- [ ] Editable labels in the arrows.
- [ ] Export boards as image or SVG.
- [ ] Own sources.

#### v0.3

- [ ] Card draw.io with `.drawio` file and local editor for offline use.
- [ ] Monitoring files to update the board as soon as it is edited outside the app.

#### Distribution

- [ ] Validate the workflow in an execution in GitHub Actions.
- [ ] Generate and test the user in a clean installation.
- [ ] Generate `.msi`, `.dmg` and `.AppImage` in IC.
- [ ] Automatic updating of the binary by Tauri Updater.
- [ ] optional plugin catalog.

---

## 11. Acceptance criteria of v0.1

- [x] Opens without account/network; creates `workspace.md`, `board.md`, `logs/`, `plugins/`.
- [x] Pages, folders (boards) and logs persist as readable `.md`; reopening keeps everything.
- [x] The colors sampled in the canvas, in the cards and bars coincide with the reference of the visual test.
- [x] Reloading validates mod manifests, reports invalid entries, and preserves existing blocks.
- [x] Exclusion of cards with undoing and local operations with trash, atomic writing and restricted access to workspace.
- [x] Abas restored by workspace and paste edges persisted in `board.md`.
- [x] Task duplication and insertion by the guide open space in the sequence. Group drag requires contact between the edges.
- [x] MIT License.
- [x] Compile and execute the shell Tauri in development mode on Windows.
- [ ] Generate and validate the user in a clean installation.

---

## Português do Brasil

# Tela — Especificação

> Canvas infinito **local-first**, leve (Rust + webview do sistema), de código aberto.
> Tudo que o usuário cria — boards, pastas, documentos e logs — é salvo em arquivos **`.md`** legíveis.
> **Anvil Mods** são plugins de terceiros que adicionam blocos declarativos de relógio ou etiqueta.

Nome de trabalho: **Tela** (canvas em português). Versão deste documento: 0.1 · formato de arquivo: `tela: 1`.

---

## 1. Objetivos e não-objetivos

**Objetivos**

1. App desktop **pequeno e rápido**: shell em Rust (Tauri 2), sem Electron, sem bundler no front-end.
2. **Dados 100% locais**, sem conta, sem servidor, sem telemetria. Funciona offline.
3. **Tudo em `.md`**: páginas (boards), pastas, documentos, configurações e logs. Editável à mão, versionável no Git, abrível em qualquer editor (Obsidian, VS Code…).
4. Adicione blocos declarativos de relógio ou etiqueta com Anvil Mods em `plugins/`. Recarregue e confira seu estado nas configurações.
5. **Código aberto e livre** (MIT).
6. Visual e organização de tela fiéis à referência (seção 6).

**Não-objetivos (v0.x)**: colaboração em tempo real, sincronização própria (use Git/Syncthing/Dropbox na pasta), app mobile, marketplace de plugins.

> Inspiração: o app VisualOS (canvas local-first com boards em pastas). O Tela é uma implementação **independente**: nenhum código, asset, nome ou ícone de terceiros foi copiado — só a ideia de produto.

---

## 2. Arquitetura

```
┌──────────────────────────── Tauri 2 (Rust) ────────────────────────────┐
│  src-tauri/       comandos finos: validam e delegam                     │
│  crates/tela-core biblioteca de arquivos: sandbox, escrita atômica,     │
│                   lixeira, busca em .md  (sem dependência de Tauri)     │
└───────────────┬─────────────────────────────────────────────────────────┘
                │ invoke()  (fs_*, ws_open, config_*)
┌───────────────▼──────────────── ui/  (HTML + CSS + ES modules) ─────────┐
│  core/format.js    parse/serialize do formato .md   (puro, testado)      │
│  core/workspace.js estado, boards, histórico, autosave, logs, assets     │
│  core/registry.js  tipos de card · ferramentas · comandos                │
│  core/plugins.js   carrega manifestos declarativos de Anvil Mods                 │
│  canvas.js         viewport, seleção, arrastar, desenho, setas           │
│  cards/builtin.js  note · text · title · todo · board · doc · image ·     │
│                    banner · frame · link · bookmark · draw              │
│  ui.js · dialogs.js  barra superior, ferramentas, busca, configurações   │
└──────────────────────────────────────────────────────────────────────────┘
```

Decisões-chave:

| Decisão | Motivo |
|---|---|
| Rust só para disco, sandbox e busca | Mantém o binário pequeno; lógica de produto fica em JS e atualiza sem recompilar |
| Front-end **sem build** (ES modules nativos) | `Ctrl+R` já carrega código novo; sem Node/npm para rodar |
| Blocos nativos registrados pelo app | O app também registra tipos de bloco para os modelos de Anvil Mods disponíveis |
| Extensões locais declarativas em JSON | O manifesto configura modelos de bloco implementados na interface do app |
| Modo navegador (disco virtual em `localStorage`) | Desenvolvimento e testes automatizados sem compilar o Rust |

---

## 3. Layout em disco

Na interface, os boards são chamados de **Páginas**. Os nomes internos `board.md`, `type=board` e a API existente dos plugins permanecem compatíveis com páginas já criadas.

```
Tela/                         ← workspace (pasta escolhida; padrão: Documentos/Tela)
├─ workspace.md               ← nome e configurações (frontmatter)
├─ board.md                   ← board raiz ("Meu canvas")
├─ tarefas/                   ← cada board filho é uma PASTA
│  ├─ board.md                ← … com seu board.md
│  ├─ assets/foto.png         ← mídia legada deste board
│  ├─ docs/ideias.md          ← documentos .md avulsos do board
│  └─ sub-board/board.md      ← boards aninhados em qualquer profundidade
├─ logs/2026-11-22.md         ← um log .md por dia
├─ plugins/<id>/plugin.json
├─ .trash/                    ← objetos excluídos, arquivos arquivados e pastas recuperáveis
└─ .tela/
   ├─ media/<prefixo>/<sha256>.<ext>  ← acervo durável de originais e bookmarks
   ├─ activity.json                  ← recentes, favoritos, contagem por dia e notificações
   ├─ cache/posters/                 ← prévias de imagens regeneráveis
   └─ transactions/                  ← diário e cópias de recuperação de operações em andamento
```

Configuração **do app** (não do workspace) — último workspace e recentes — fica em `config.md` no diretório de configuração do sistema (`~/.config/dev.tela.app/` no Linux), também em Markdown.

A ordem das abas e a aba ativa são salvas em `.tela-session.json` na raiz de cada workspace. Quando há pilhas, o campo opcional `stacks` guarda os caminhos agrupados. O campo `recent` registra a ordem de acesso e permite restaurar a guia representativa de cada pilha. Passe o mouse ou use a seta para baixo para abrir a lista da pilha. Clicar no rótulo abre a última guia acessada. Arraste as abas dentro da lista para reordená-las com a pilha aberta. Na barra principal, arraste uma aba ou uma pilha sem guias fixadas para a lateral do destino para mudar a ordem. Solte uma aba solta no centro de uma pilha para adicioná-la ao fim da lista. O menu de contexto permite fechar uma aba, seja dentro de uma pilha ou na barra principal. Guias fixadas precisam ser desafixadas antes de fechar. O campo opcional `pinned` guarda os caminhos das guias fixadas. A largura `tabWidth` é uma preferência do workspace e começa em 160 px. Se o arquivo ainda não existir, o Tela importa a sessão antiga do `localStorage` da WebView quando estiver disponível. As posições e o zoom usados ao alternar entre boards continuam no armazenamento da WebView.

Imagens novas, ícones e miniaturas de bookmarks usam `media:<sha256>.<ext>`. Arquivos idênticos da mesma mídia podem ser compartilhados entre páginas, inclusive após mover ou copiar cards. Os caminhos `assets/...` das páginas pré-existentes continuam legíveis e podem ser exportados com a página. A opção **Exportar página com mídias (.zip)** reúne a página selecionada, suas páginas filhas, documentos, grupos sincronizados referenciados e mídias acessadas por esse conjunto. Referências para páginas externas ao pacote continuam apontando para o destino original.

**Exportar página como PNG** oferece fundo transparente ou a grade do tema. No app desktop, **Salvar como…** abre a janela do sistema para escolher nome e pasta. A imagem cobre somente a área dos cards e setas, com margem de 36 unidades do canvas. Banners e divisores infinitos se estendem até o recorte dessa área. A resolução é reduzida quando necessário para respeitar 8.192 pixels por lado e 24 milhões de pixels no total. **Compartilhar página por código** usa um worker para gerar o código comprimido da página, suas subpáginas e os arquivos incluídos. Códigos maiores que 256 KiB ficam disponíveis para copiar ou baixar sem aparecer na caixa de texto. O ZIP do desktop é gravado direto no arquivo escolhido. **Importar página por código** cria uma cópia dentro da página atual, remapeia identificadores e links internos e reutiliza mídias idênticas já no acervo.

**Backup e restauração** registra vários destinos locais ou sincronizados por um provedor e aceita envio criptografado para R2 por URL assinada. O acervo `.tela/media/` faz parte dos dados duráveis. O cache `.tela/cache/` é regenerável. A restauração publica uma pasta nova após validar e extrair o pacote.

O **MCP** usa um executável STDIO separado e autoriza um workspace por processo. A escrita é opt-in e pode ocorrer com o workspace aberto. O desktop e o MCP coordenam gravações de texto pelo lock do workspace. Consulte o [guia de backup e MCP](docs/backup-mcp.md) para os formatos, limites e clientes.

---

## 4. Formato dos arquivos `.md`

### 4.1 `board.md`

````markdown
---
tela: 1
kind: board
id: b_x1y2z3w4
title: tarefas
iconEmoji: 📌
created: 2026-11-22T03:40:00-03:00
---

# tarefas

Texto livre opcional aqui é preservado (campo `intro`).

::: card id=c_a1 type=text x=240 y=144 w=264 h=72
tasks
:::

::: card id=c_b2 type=todo x=240 y=216 w=264 h=96 checked=true color=green
criar meu app pkms // zettelkasten
:::

::: card id=a_9 type=arrow from=c_a1 to=c_b2
:::
````

Regras:

- **Frontmatter** simples (`chave: valor`); chaves desconhecidas são **preservadas** ao salvar.
- Cada card é um bloco `::: card <atributos>` … `:::`. O conteúdo entre as cercas é o **corpo** (Markdown para notas).
- Atributos: `id type x y w h` são do núcleo; **qualquer outro** vira `props` do card (ex.: `color`, `checked`, `ref`, `src`, `url`, `size`). Valores com espaços usam aspas JSON (`title="olá mundo"`).
- Se o corpo contiver linhas começando com `:::`, a cerca usa **mais dois-pontos** (`::::`) — o parser sempre fecha com a mesma cerca que abriu.
- **A ordem dos blocos é a ordem de empilhamento** (o último fica por cima). Quadros (`frame`) sempre ficam no fundo.
- Arquivo editado à mão é tolerado: sem `id` (gera um), sem aspas, CRLF, bloco sem fechamento.
- Texto fora do bloco `intro` e depois do último card é descartado ao salvar — documentado, não silencioso.

O crate `tela-format` concentra a leitura das cercas e a montagem do documento. O grafo usa esse leitor em Rust. Na interface, `format.js` preserva a interpretação dos valores, as propriedades desconhecidas e as posições de linha usadas na busca. A demo pode testar o mesmo núcleo compilado para WebAssembly. O formato em disco continua na versão 1.

### 4.2 Tipos de card embutidos

| `type` | Corpo | Props | Interação |
|---|---|---|---|
| `note` | Markdown | `size`, `color`, `align` | Formatação de trechos, listas, caixas de tarefa clicáveis e estruturas Markdown |
| `text` | Markdown em apresentação compacta | `size` (s/m/l/xl), `color`, `align` (`left`, `center` por padrão, `right`) | Formatação de trechos, listas, caixas de tarefa clicáveis e tabelas |
| `title` | texto | `level` (`h1`, `h2` por padrão, `h3`), `color`, `align` (`left` por padrão, `center`, `right`) | 2 cliques edita |
| `todo` | descrição | `checked`, `color` | caixa marca/desmarca |
| `board` | título | `ref` = nome da pasta filha, ou `target` e `targetId` = Space existente. `followTitle: true` exibe o título do destino. `borderColor` = cor hexadecimal opcional, `borderStyle` = `solid` (padrão), `double`, `dashed` ou `dotted` | 2 cliques abre ou ativa a aba do board |
| `doc` (Tópicos) | título | `ref` = `docs/x.md` | editor de tópicos hierárquicos no canvas, com rolagem interna |
| `code` | código-fonte | `language` = linguagem | editor monoespaçado e visualização com realce de sintaxe, disponível em **Mais** |
| `image` | — | `src` = referência de mídia ou caminho legado `assets/x.png`, `assetName` e `crop` opcionais | inserir pelo acervo, importar ou editar o recorte |
| `image-frame` | — | mesmas referências e recorte de `image`, `imageTitle` e `borderColor` opcionais | cabeçalho quando há título e botão superior no hover para ampliar |
| `banner` | — | `src` = `assets/x.png`, `imageHeight` = altura da imagem antes da conversão, `crop` e `bannerPosition` opcionais | estende o fundo para as laterais da vista, com altura de até 320 px no canvas |
| `synced` | nome do grupo | `syncId` = identificador do conteúdo do grupo | mostra os blocos sincronizados e oferece **Editar blocos** |
| `table` | JSON versionado com linhas, colunas e texto das células | — | edição no canvas, alças para reordenar, menu de cor por linha ou coluna e botões + |
| `database` | título Markdown e bloco JSON versionado com propriedades, registros e visualização | — | tabela ou quadro editável. A base é identificada pelo ID do card |
| `database-query` | título Markdown e bloco JSON versionado com a origem da consulta e os parâmetros de visualização | — | mostra os registros de uma base ou de bases com uma propriedade em comum, com edição feita na origem |
| `frame` | título | `color`, `size` (s/m/l/xl), `align` (left/center/right) | arrastar o quadro leva os cards dentro dele. A barra de seleção ajusta o título |
| `rectangle` | — | `color`, `fill`, `borderColor` | arrastar para desenhar e ajustar pelas bordas ou cantos. O preenchimento pode ser opaco, semitransparente ou transparente |
| `divider` | — | `color`, `infinite` | o botão alterna entre a extensão por toda a vista e a largura do bloco, ajustável pelas duas pontas |
| `link` | título | `url` | card existente ou criado ao colar um URL. Dois cliques abrem no navegador padrão |
| `bookmark` | título de exibição | `url`, `bookmarkTitle`, `bookmarkPending`, `preview`, `previewRevision` | Salva o link offline e carrega a prévia em segundo plano |
| `button-mark` | título da prévia | `url`, `preview`, `previewRevision`, `siteIcon`, `bookmarkWidth`, `bookmarkHeight` | conversão compacta do Bookmark. Abre o link e permite voltar às dimensões e à prévia originais |
| `quote` | citação editável | `quoteEmoji` ou `quoteImage` (referência ao acervo), `size`, `align` | ícone personalizável por emoji, galeria, arquivo ou colagem e conversão entre tipos de texto com preservação do corpo |
| `hex-color` | cor hexadecimal com `#` | `hexBorder=false` oculta a borda | texto e borda usam o mesmo preto ou branco de maior contraste. **Borda**, na barra de seleção, alterna a borda |
| `draw` | pontos `x,y x,y …` (relativos ao card) | `sw` (espessura), `color` | ferramenta caneta |
| `arrow` | — | `from`, `to` (ids), `color` | ferramenta seta: arrastar de um card a outro |

Para imagens comuns e com moldura, aplicar um recorte preserva a posição do bloco e redimensiona sua caixa. A opção de restaurar o original recupera o tamanho anterior ao primeiro recorte, registrado em `cropBaseSize`.

A galeria da ferramenta **Imagem** reúne o acervo local e as imagens referenciadas em arquivos legados das páginas. Inserções reutilizam a referência de mídia no workspace. Quando a origem é um arquivo legado de outra página, seus bytes entram no acervo compartilhado e a inserção passa a usar essa referência.

A pasta de um `board` e o arquivo de um `doc` só são criados **depois que o nome é confirmado** (nome do arquivo = slug do título na criação; renomear depois muda o título, não a pasta).

Títulos, textos, notas, tarefas, alarmes, lembretes, Bookmarks, Button-marks, imagens com moldura, citações e retângulos podem guardar a propriedade opcional `borderColor` em hexadecimal. Essa cor é independente de `color`, que continua representando o preenchimento. A ausência de `borderColor` mantém o contorno padrão do bloco.

#### Bases de dados

O corpo dos dois tipos de card usa um cabeçalho Markdown seguido de um bloco `json` com `version: 1`. Na base, `properties` define as colunas por ID estável, e `records` guarda o ID, o título, as notas e os valores indexados pelo ID da propriedade. `view` guarda as preferências do card, como colunas visíveis, filtros, ordenação e agrupamento.

Uma propriedade reutilizada mantém seu ID, para que consultas identifiquem a propriedade em várias bases. Cada base guarda seus valores e pode editar o nome ou as opções da coluna localmente. Relações guardam o ID da base de destino na definição e os IDs dos registros vinculados no valor. O app calcula as referências recebidas e os resumos na leitura. Mover a base entre páginas mantém seu ID e suas relações. Arquivar a base a retira das consultas até que seja restaurada.

As opções de seleção continuam armazenadas em `options` como texto. O mapa opcional `optionColors` associa o nome da opção à cor da paleta do Tela. Bases antigas recebem cores pela ordem das opções ao exibir a tabela. Criar uma etiqueta na célula grava a opção e seu uso no registro na mesma atualização.

Cada base ou consulta pode ter guias salvas de **Tabela**, **Galeria** ou **Kanban**. Filtros, ordem e larguras pertencem à visualização. O Kanban agrupa por uma propriedade de seleção ou checkbox. A Galeria mostra a capa opcional do registro.

Cada registro novo referencia um tópico independente em `topics/<id>.md`. Registros com notas antigas são migrados quando abertos. O seletor do bloco Tópicos cria um novo arquivo ou insere uma referência a um tópico existente. Documentos antigos no diretório `docs/` continuam legíveis. O nome Spaces é usado na interface para os canvases, que continuam em `board.md`.

`view.columnWidths` guarda as larguras das colunas por identificador. Cada base ou consulta tem seu próprio ajuste. O card cresce a partir do canto superior esquerdo até acomodar o conteúdo visível ou encontrar um obstáculo. `databaseAutoExpand=false` desliga esse comportamento. O tamanho resultante é salvo nas dimensões do card. Os presets Pequeno, Médio e Grande se adaptam à área da janela e pausam a expansão automática ao aplicar um tamanho. Ative a expansão no topo do card para voltar a crescer com os dados. A tabela e o quadro mostram navegação por pontos quando há rolagem vertical interna. Ao continuar rolando numa extremidade, o gesto passa para o canvas.

Uma consulta guarda `source` com o ID de uma base ou `property` com o ID de uma propriedade em comum. Suas preferências de visualização são independentes, e a edição de um registro é gravada no `board.md` da base de origem. Consultas por propriedade exibem as colunas presentes em todas as bases correspondentes. Em uma exportação parcial do workspace, referências continuam disponíveis quando as bases de origem fazem parte do pacote.

### 4.3 `docs/*.md`

O bloco **Áudio**, em **Mais**, importa um arquivo ou grava pelo microfone escolhido na guia **Gravar**. O arquivo fica no acervo por conteúdo e o card guarda `src`, `assetName`, `bytes` e a descrição em seu corpo Markdown. Clique no nome para renomear o bloco. O título fica em `audioTitle` e o nome do arquivo fica em `assetName`. O limite é 24 MiB por arquivo. O player carrega a mídia ao clicar em **Reproduzir** e pausa ao sair do Space. O MCP retorna o áudio com `read_audio` para clientes compatíveis com conteúdo de áudio e grava a descrição com `update_card`, usando a revisão atual do Space.

O card **Tópicos** edita tópicos na página e mantém o tipo interno `doc`. Enter cria outro tópico, Tab e Shift+Tab mudam o nível e o controle ao lado da alça dobra o ramo. Clique na área de escrita para começar outro tópico, cole vários parágrafos para criar tópicos separados ou pressione Espaço ao editar um trecho solto para convertê-lo. O card cresce na vertical até o próximo obstáculo ou o limite da janela. A rolagem interna usa pontos proporcionais ao tamanho do conteúdo. **Expandir para leitura** abre o mesmo editor em uma área maior da guia atual. Listas aninhadas e trechos Markdown existentes são lidos do mesmo arquivo. Selecionar texto em um tópico abre a formatação de fonte, fundo, negrito, itálico, link e título H3. **Tamanho** aplica os perfis Pequeno, Médio e Grande com referências de 520 × 384, 790 × 920 e 1080 × 1160 em uma janela 2K. A área útil da janela ajusta as dimensões, respeitando os outros cards. As alças superior e esquerda destacam-se juntas e selecionam o bloco Tópicos. A alça do tópico abre ações para editar, mover e excluir o ramo, ou pode ser arrastada para reordenar e mudar a hierarquia. Soltar sobre o texto aninha o ramo, e soltar na margem esquerda de um subtópico permite trazê-lo para o nível do pai. Em um tópico vazio, digite **/** para inserir um link, bookmark, imagem do acervo ou de upload, ou bloco de código. Esses conteúdos continuam no Markdown e as mídias locais seguem no acervo do workspace. As linhas de descendência aparecem quando o bloco está selecionado ou em edição. Elas conectam cada tópico ao pai e realçam o caminho dos ancestrais ao passar o mouse ou focar. O controle de recolher e expandir fica à direita do marcador. Na alça, **Usar número** alterna o marcador e numera os tópicos numerados de um mesmo pai. **Destacar tópico** aplica um fundo e salva o estado em um comentário Markdown `<!-- tela:highlight -->`. Na alça de imagens, bookmarks e código, **Posição e tamanho** ajusta o alinhamento e a largura. O seletor dos blocos de código aplica realce por linguagem e salva seu identificador na cerca Markdown.


```markdown
---
tela: 1
kind: doc
title: Ideias
---

# Qualquer Markdown
```

### 4.4 `workspace.md`

```markdown
---
tela: 1
kind: workspace
name: Meu espaço de trabalho
grid: 24
snap: true
snapCards: true
showGrid: true
theme: dark
customThemes: "[]"
scrollZoom: false
---
```

Em **Configurações → Aparência**, cada estilo mostra uma prévia do canvas com o nome abaixo. **Novo estilo** usa o estilo ativo como base. O editor aceita HEX e permite personalizar as cores do canvas, dos painéis, dos cards, do texto, do destaque e da paleta de blocos. A prévia muda durante a edição. Ao salvar, o Tela guarda o estilo ativo em `theme` e as definições personalizadas em `customThemes`. O catálogo personalizado é um array JSON com os campos `id`, `name`, `base` e `palette`.

### 4.5 `logs/AAAA-MM-DD.md`

```markdown
---
tela: 1
kind: log
date: 2026-11-22
---

# Log 2026-11-22

- 03:40:12 `info` workspace aberto: /home/astro/Tela
- 03:41:02 `info` board criado: tarefas
- 03:50:44 `error` plugin quebrado falhou: boom
```

Registrados: abertura de workspace, criação de boards/docs, plugins carregados/falhos, falhas de salvamento e erros JS não tratados. Gravação em lote (400 ms) com `append` — nunca reescreve o arquivo.

---

## 5. Camada Rust (`tela-core`)

Todos os caminhos são **relativos** ao workspace. Garantias (cobertas por testes):

- Rejeita `..`, caminhos absolutos, prefixos de unidade (`C:`), NUL e **symlinks que apontem para fora**.
- **Escrita atômica**: grava em `.<nome>.tela-tmp`, `fsync`, `rename`.
- **Lixeira**: `trash` move arquivos legados para `.trash/<epoch>-<nome>`. Os objetos elegíveis e seus recursos são arquivados em `.trash/objetos_*/`. `purge_trash` remove uma entrada imediata da lixeira após confirmação na interface. A raiz do workspace fica fora dessas operações.
- `rename` não sobrescreve. `list` esconde arquivos ocultos, pastas primeiro.
- `search`: substring sem diferenciar maiúsculas em todos os `.md` (ignora ocultos/lixeira, arquivos > 2 MiB).

Comandos Tauri: `default_workspace`, `ws_open`, `fs_read_text`, `fs_write_text`, `write_tab_session`, `fs_append_text`, `fs_read_b64`, `fs_read_image`, `fs_write_b64`, `fs_list`, `fs_stat`, `fs_mkdir`, `fs_trash`, `fs_purge_trash`, `fs_rename`, `fs_search`, `bookmark_fetch`, `workspace_graph`, `config_read`, `choose_workspace` e `remember_workspace`. O seletor de pastas roda no código nativo. O plugin oficial `opener` abre links.

### Idiomas e ortografia

Em **Configurações → Idiomas e ortografia**, o idioma da interface pode ser português do Brasil, inglês americano, espanhol, francês, chinês simplificado ou russo. A escolha pertence ao perfil do aplicativo. Os textos da interface que ainda estão fora do catálogo exibem português. Arquivos e títulos criados pelos usuários mantêm seu idioma original.

A correção ortográfica da versão desktop usa Spellbook e dicionários Hunspell locais. O interruptor **Correção ortográfica** pausa a marcação e as sugestões imediatamente. A preferência é salva no perfil local do aplicativo e os dicionários ativos são preservados. Os pacotes ficam em `dicionarios/<id>/` dentro da configuração do app. Uma pasta `dicionarios/` ao lado do executável tem prioridade. Para instalação manual, copie o par `<id>.aff` e `<id>.dic` para a pasta do identificador. O par `pt-BR` é a preferência inicial quando `spell_active` ainda está ausente em `config.md`. Os idiomas ativos são independentes do idioma da interface. Qualquer dicionário ativo pode aceitar a palavra e o idioma principal fornece as primeiras sugestões.

O verificador destaca palavras em notas, textos, títulos e tópicos com CSS Custom Highlight, em lotes após cerca de 300 ms de pausa. Ele ignora links `[[ ]]`, trechos de código, URLs, e-mails, HEX, palavras com dígitos, palavras de uma letra e siglas em maiúsculas. O clique direito na palavra oferece até cinco sugestões, **Adicionar ao dicionário** e **Ignorar nesta sessão**. O dicionário pessoal é gravado atomicamente em `dicionario-pessoal.md` na raiz do workspace, com itens Markdown `- palavra`. O carregamento roda em segundo plano e atualiza a marcação ao concluir. No navegador, o corretor fica desligado.

**Atualizar catálogo** busca o JSON quando solicitado. **Baixar** e **Atualizar** verificam SHA-256 antes de extrair. O ZIP deve conter o par Hunspell e `LICENSE` na raiz ou na pasta do identificador. O app grava `pacote.json` a partir dos metadados verificados do catálogo e troca a versão somente após validar o pacote extraído. A interface exibe tamanho, licença, estado e progresso. Instalação, remoção e falhas ficam nos logs do workspace.

O catálogo é um envelope JSON com `payload` e `signature` em Base64. O app verifica a assinatura Ed25519 dos bytes exatos do catálogo antes de aceitar os metadados. A compilação recebe `ANVI_SPELL_CATALOG_URL` e `ANVI_SPELL_CATALOG_ED25519_PUBLIC_KEY`. Catálogo e pacotes exigem HTTPS direto. Sem a URL ou a chave pública, o modo offline continua disponível.

Os comandos Tauri são `spell_status`, `spell_check_words`, `spell_suggest`, `spell_add_personal`, `spell_catalog`, `spell_installed`, `spell_install`, `spell_remove` e `spell_set_active`. Eventos de carregamento, disponibilidade e progresso são emitidos como `spell-loading`, `spell-ready` e `spell-progress`.

### Prévia de bookmarks

Cole uma URL HTTP(S) isolada no canvas ou selecione **Bookmark**, informe o endereço e clique em **Salvar**. O card abre a URL original no navegador mesmo sem arquivo de prévia. O app desktop consulta os metadados em segundo plano. A prévia e a miniatura ficam no acervo local. Os arquivos legados em `assets/` continuam legíveis. Em **Editar link e título**, informe um título para mantê-lo nas atualizações ou esvazie o campo para voltar ao título automático.

**Atualizar** consulta o endereço novamente e substitui a prévia por completo. Se o site retirar a imagem ou a descrição, esses elementos também somem da prévia. Se a consulta falhar, o card mantém a versão salva. Uma cópia pode ser atualizada separadamente. O histórico de edição conserva a prévia atual ao desfazer outras ações. Arquivos compartilhados só são removidos quando as últimas referências duráveis e de histórico deixam de existir. **Workspace → Limpar mídia sem referências** verifica o acervo, incluindo arquivos abandonados por importações interrompidas.

A CSP da janela desktop restringe scripts e workers à origem do aplicativo e permite a compilação de WebAssembly. A ponte Rust autoriza a pasta padrão, workspaces recentes e pastas escolhidas no seletor nativo.

---

## 6. Interface e identidade visual

Calibrada pelo print de referência (cores amostradas do PNG — conferidas pixel a pixel em `tests/visual.py`).

| Elemento | Dark | Variável |
|---|---|---|
| Fundo do canvas | `#1f2128` | `--bg` |
| Barra superior / ferramentas / menus | `#222229` | `--panel` |
| Divisória de painéis | `#1c1e25` | `--panel-edge` |
| Card | `#3b3e43` (borda `#484b50`) | `--card` |
| Texto / destaque / mudo | `#eceae4` · `#e7e5e0` · `#9c998f` | `--text` `--text-strong` `--muted` |
| Ferramenta ativa | fundo `#ececea`, ícone `#232428` | `--sel-bg` `--sel-fg` |
| Zoom bar | `#232428`, borda `#3a3b41` | `--zoom-bg` `--zoom-border` |
| Indicador "Salvo" | `#4db36b` | `--ok` |
| Pontos da grade | cinza `#8b8c90` a ~55% | `--dot` |

Tema claro (`#f4f3f0`…) e automático (segue o sistema) em `Configurações → Aparência`.

**Áreas da tela**

```
┌──────────────────────────────────────────────────────────────────────┐
│ [Workspace ▾] │ [Meu canvas] [tarefas ×]        ● Salvo ↶ ↷ 🔍 ⤴ ⚙    │  barra superior 44 px
├──────────────────────────────────────────────────────────────────────┤
│                          Meu canvas › tarefas                       │  caminho centralizado 36 px
├──┬───────────────────────────────────────────────────────────────────┤
│▣ │  · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·  │
│▤ │  · · ┌──────────────┐ · · · · · · · · · · · · · · · · · · · · ·  │
│T │  · · │    tasks     │ · · · · · · · · · · · · · · · · · · · · ·  │  canvas com grade
│▭ │  · · ├──────────────┤ · · · · · · · · · · · · · · · · · · · · ·  │  de pontos (24 px)
│▨ │  · · │ ☐ tarefa     │ · · · · · · · · · · · · · · · · · · · · ·  │
│… │  · · └──────────────┘ · · · · · · · · · · · · ┌─────────────┐   │
│  │                                                 │ −  100%  + ⛶│   │  zoom bar
└──┴─────────────────────────────────────────────────┴─────────────┴───┘
 barra de ferramentas flutuante (esquerda, centralizada na vertical)
```

Barra de ferramentas em ordem **Selecionar · Nota · Texto · Título · Página · Imagem · Bookmark · Tópicos · Quadro · Tarefa · Desenhar · Seta · ⋯**. O menu ⋯ reúne Retângulo, Divisor, Base de dados, Consulta de dados, Tabela e itens de plugins.

O botão **Seta** abre um menu lateral com **Seta reta**, **Linha reta** e **Linha moldável**. Arraste para criar uma reta no canvas ou entre dois cards. Para uma linha moldável, clique para marcar o início e cada ponto. Use `Enter` ou duplo clique para concluir. Com a linha selecionada, arraste os pontos, dê duplo clique no traçado para inserir outro ou use `Delete` com um ponto de curva em foco para removê-lo. A barra de seleção controla a ponta e a forma do traçado. Desative **Suavizar curvas** para ligar os mesmos pontos com segmentos retos e quinas. O atributo opcional `smooth=false` salva essa escolha. Linhas livres são cards `line` com coordenadas relativas ao seu retângulo. Conectores entre cards continuam como `arrow`, com os pontos de curva relativos ao card de origem.

Selecione um card e use **Converter** para alternar entre Texto, Título, Nota e Tarefa. A conversão mantém o conteúdo, a posição, as setas e o histórico do card. Em uma imagem, o mesmo controle permite criar um banner ou voltar ao formato original. Cada lateral do banner começa com as cores da borda visível, evidencia as cores mais saturadas do mesmo lado e escurece progressivamente até o preto. A posição dos degradês acompanha a imagem no canvas. A faixa preta continua pela largura da vista quando a imagem sai da tela.

A **barra de seleção** é a barra flutuante que reúne cores e ações do card selecionado. Nos títulos, ela oferece H1, H2 e H3. Nos cards de Texto e Título, ela também permite alinhar o conteúdo à esquerda, ao centro ou à direita.

O botão **Sumário**, à direita, aparece em boards que contêm pelo menos um Título ou Banner. Passe o mouse ou clique para ver os títulos de cima para baixo, da esquerda para a direita em caso de empate. O recuo indica os níveis H1, H2 e H3. Cada entrada enquadra o título na parte superior e dá espaço aos blocos da seção abaixo. **Ir ao início** posiciona o banner mais alto 8 px abaixo da barra de breadcrumbs, centralizado na horizontal. Sem banner, leva ao primeiro título. **Ir ao fim** anima até o último bloco na ordem vertical do canvas, da esquerda para a direita em caso de empate. A rolagem e o arraste do canvas para cima têm o banner do board como limite. Converter o último banner em imagem restaura o movimento infinito. Títulos e banners dentro de grupos sincronizados também aparecem no sumário.

### Painel do workspace e alarmes

A alça cinza arredondada na borda esquerda abre o painel flutuante abaixo do breadcrumb. O painel expande e recolhe lateralmente, e a alça clareia enquanto está aberto. As seções têm superfícies independentes. O menu de uma aba ou de um breadcrumb permite favoritar sua página. Ele reúne páginas recentes, favoritas, atividade dos últimos sete dias com calendário por ano, notificações e próximos avisos. A atividade conta aberturas de páginas e edições confirmadas. Favoritos e recentes usam o ID da página. Recentes vai da abertura mais nova para a mais antiga. Em Favoritas, arraste as linhas ou use as setas na alça para mudar a ordem salva.

Um clique no corpo do alarme abre o editor, e o ícone usa o mesmo seletor de emojis e imagens das páginas. O card armazena a escolha em `alarmEmoji` ou `alarmImage`. O card interno `alarm` salva o título no corpo e as propriedades `alarmAt` (data UTC ISO 8601) e `alarmMode` (`alarm` ou `reminder`). Data e hora podem ser ativadas separadamente. Só a data agenda para o início do dia local. Só a hora agenda uma vez na próxima ocorrência. Com ambas desligadas, o card fica sem agendamento. `alarmDay` e `alarmClock` registram os campos usados, e `alarmSchedule: none` registra a escolha de deixar ambos desligados. Cards anteriores com `alarmAt` continuam com data e hora. O agendador acompanha as páginas do workspace aberto. Ele registra cada combinação de ID do card e horário uma vez. Alarmes recentes disparam som no Windows e lembretes são silenciosos. Vencimentos enquanto o app estava fechado entram como notificações na próxima abertura, sem depender de um serviço em segundo plano.

### Ações de texto, código e imagem

- A barra de formatação oferece **Aa** entre Itálico e Link. Seleções minúsculas viram maiúsculas. Seleções maiúsculas ou mistas viram minúsculas, preservando a formatação e o destino dos links.
- O bloco de código tem **Tamanho** ao lado da linguagem. Os três presets se adaptam à janela e respeitam os objetos vizinhos.
- **Copiar imagem** na barra de seleção e nas ações do card copia a imagem ou banner como PNG para a área de transferência. A cópia usa o recorte aplicado ao card. No Windows, Ctrl+C com uma única imagem ou banner selecionado usa o mesmo fluxo. Copiar card no menu de contexto mantém a cópia do objeto para outras páginas.

### Grupos de blocos

Selecione pelo menos dois blocos com `Shift` e abra o menu do botão direito ou **Mais ações**. **Agrupar blocos** dá aos membros o mesmo `groupId`, permitindo selecioná-los e movê-los como unidade. **Desagrupar blocos** remove o vínculo. Uma duplicação cria um grupo independente.

**Criar bloco sincronizado** aceita um card compatível destravado. Para uma seleção de vários cards, **Criar grupo sincronizado** faz a mesma operação. O app guarda os cards nativos selecionados, as conexões internas e seus recursos em `.sync_<id>/board.md` e pastas de recursos do mesmo diretório. **Copiar referência** e `Ctrl+V` inserem outra visualização do mesmo conteúdo em um board do workspace. Cada instância tem posição e tamanho próprios. Os blocos mantêm suas dimensões originais, centralizados na área interna. O redimensionamento respeita as margens mínimas.

**Gerar referência sincronizada** no menu de um quadro sincroniza o quadro e os blocos contidos nele e copia a referência. **Editar blocos** aparece ao passar o mouse ou selecionar a referência e abre um rascunho na guia atual. **Aplicar** grava o conteúdo compartilhado e atualiza as referências. **Cancelar** descarta o rascunho.

**Desfazer sincronização**, no menu da referência, substitui aquela instância pelos cards locais na mesma região do board. Os recursos são copiados e as conexões do canvas são restauradas. As demais referências continuam sincronizadas entre si. `Ctrl+Z` volta a exibir a referência.

Clique com o botão direito e use **Travar** para manter um card no lugar, inclusive em arrastes de grupos, quadros e sequências com encaixe. Cards travados também ficam protegidos de redimensionamento e transferência. O cadeado salva `locked=true` no card e **Destravar** libera a movimentação.

Use **Recortar imagem…** ou dê dois cliques numa imagem ou banner. Arraste para selecionar a parte visível e use os cantos para ajustar. O card guarda `crop` como quatro bordas normalizadas entre 0 e 1 na ordem esquerda, topo, direita e base. **Restaurar original** volta a exibir a imagem inteira ao aplicar. O arquivo em `assets/` continua intacto.

Para mover a imagem dentro de um banner, arraste a alça de quatro setas no canto superior direito. Também é possível clicar na alça e arrastar sobre o banner, ou usar as setas do teclado com a alça em foco. `bannerPosition` guarda dois valores entre 0 e 1 para o deslocamento horizontal e vertical dentro da área disponível após o recorte. Banners existentes abrem centralizados. O enquadramento é salvo ao soltar e pode ser desfeito.

O app desktop lê os arquivos dos banners em binário, fora da thread que atende comandos. As abas compartilham um cache de imagens recentes com limite de tamanho. Os degradês acompanham o enquadramento usando uma amostra reduzida, enquanto o WebView exibe o arquivo original com a animação de GIF ou WebP.

### Atalhos

| Tecla | Ação |
|---|---|
| `V` `N` `T` `B` `I` `D` `F` `C` `P` `A` | ferramentas |
| `Esc` | voltar a selecionar / limpar seleção |
| Duplo clique no vazio | nova nota |
| `Del` / `Backspace` | apagar a seleção e arquivar na lixeira os objetos elegíveis |
| `Ctrl+Z` · `Ctrl+Shift+Z` / `Ctrl+Y` | desfazer · refazer (200 níveis) |
| `Ctrl+D` · `Ctrl+A` | duplicar · selecionar tudo |
| `Ctrl+X` · `Ctrl+C` · `Ctrl+V` | recortar · copiar · colar cards entre boards |
| `Ctrl` + arrastar um card | criar uma cópia na posição indicada ao soltar |
| `Ctrl+K` / `Ctrl+F` | busca global. Com texto selecionado num editor, `Ctrl+K` abre o campo de link |
| `Ctrl+,` | configurações |
| `Ctrl+T` / `Ctrl+W` | abrir seletor de Spaces / fechar aba atual |
| `Ctrl+Shift+Tab` / `Ctrl+Tab` ou `Ctrl+Page Up` / `Ctrl+Page Down` | aba anterior / próxima aba |
| `Shift`+roda | rolagem horizontal |
| `Shift`+clique / `Shift`+arrastar | alternar seleção / mover somente o bloco sob o cursor |
| `Enter` / `F2` | editar card selecionado |
| `Ctrl+Enter` em uma tarefa | criar e editar outra tarefa em branco abaixo |
| Setas / `Shift`+setas | mover seleção (meia grade / duas grades) |
| Botão direito + arrastar o fundo, `Espaço` + arrastar, botão do meio | mover o canvas |
| Botão esquerdo + arrastar o fundo | seleção por retângulo |
| `Ctrl`+roda · `Ctrl+=` `Ctrl+-` `Ctrl+0` `Ctrl+1` | zoom · 100% · ajustar à tela |
| `Alt` ao arrastar | ignora a grade e o encaixe entre cards. Se pressionado antes do arraste, move apenas a seleção explícita |
| `Ctrl+R` / `F5` | **recarregar app e plugins** |
| Colar imagem/texto/URL | cria imagem / nota / link |
| Soltar arquivos de imagem | cria cards de imagem |

O canvas oferece seleção por retângulo e encaixe à grade. Durante a seleção por retângulo, aproximar o ponteiro de uma borda move o canvas continuamente. O canto inicial permanece fixo no espaço da página e os blocos fora da área visível continuam selecionados se estiverem dentro do retângulo. A barra de seleção reúne cores, tamanho, alinhamento e ações como trazer à frente, duplicar e apagar. Use **Borda** em Notas, Textos, Títulos, Bookmarks, Button-marks, Imagens com moldura, Retângulos e Quote Blocks para escolher amostras do tema, cores recentes ou uma cor personalizada. Retângulos transparentes mantêm a borda de 3 px. Em **Copiar formato**, escolha tamanho, cores ou ambos, clique no modelo e aplique em outros blocos, também em outras abas do mesmo workspace. `Esc` encerra a ferramenta. No Windows, **Conta-gotas** exibe a cor visível sob o cursor em HEX. Clique para selecioná-la e clique nos blocos para aplicar a cor de preenchimento. **Salvar formato**, no disquete da barra de ferramentas, guarda blocos ou grupos em `.tela/scratchpad/`. Cada modelo preserva o conteúdo, as cores, as dimensões e a disposição. Conexões entre blocos selecionados são recriadas na cópia. Um clique insere o modelo no centro da vista e o arraste define o ponto de inserção. O breadcrumb abre os boards aninhados e permite renomear o board atual com um duplo clique. Ao focar a janela, o Tela relê o board se outro programa o alterou.

**Nota** (`N`) e **Texto** (`T`) compartilham o editor. Clique no texto para posicionar o cursor ou dê dois cliques na área de conteúdo do bloco. Digite número, ponto e espaço no início da linha para criar uma lista numerada, `-` e espaço para criar marcadores, ou `[]` para criar uma caixa de tarefa. `Enter` continua a lista. Em um item vazio, encerra a sequência. Ao apagar um item numerado, a sequência é renumerada a partir do número inicial. As caixas de tarefa são clicáveis e o texto concluído fica verde e riscado.

Selecione um trecho para alterar a cor da fonte e do fundo, aplicar negrito ou itálico, alternar maiúsculas e minúsculas, inserir um link ou ajustar o alinhamento das linhas. Colar uma URL sobre a seleção cria um link. Digitar `[[` sugere links para Spaces. A barra de seleção controla o tamanho, alinhamento, cor e borda do bloco. Ambos aceitam tabelas Markdown e salvam o conteúdo em Markdown. **Mostrar fonte Markdown**, em **Configurações → Editor**, revela a sintaxe durante a edição. A Nota também renderiza títulos, citações, divisores e blocos de código Markdown. O Texto tem apresentação compacta e vem centralizado por padrão.

Ao selecionar texto num bloco em edição, a **barra de seleção** se expande com animação e revela negrito, itálico, presets e cores personalizadas de fonte e fundo. Os controles de alinhamento à esquerda, ao centro e à direita aplicam-se aos parágrafos que a seleção toca. Nos documentos, os controles ficam junto do editor. Cole um endereço com `Ctrl+V` para vincular o trecho ou use `Ctrl+K` para editar um link na barra. `Alt+F10` leva o foco à formatação pelo teclado. As alterações são salvas no corpo do bloco em Markdown.

Um clique sobre texto editável posiciona o cursor no trecho clicado. Clique numa área livre do card para selecioná-lo. A barra mantém sua borda junto ao card durante a expansão. Ao abrir um seletor de cor, o campo começa em **HEX**, com botões para os modos **RGB** e **HSL**.

O editor mostra estilos e links diretamente no texto. Para editar a sintaxe original, ative **Mostrar fonte Markdown** em **Configurações → Editor**. Essa preferência é salva no workspace. Códigos hexadecimais completos, como `#3fb5aa`, usam a cor correspondente no texto.

A barra de abas fica na parte superior, ao lado do Workspace. A aba ativa tem um destaque arredondado. O botão **+** abre o seletor de boards do workspace e permite criar um board filho no board atual. O breadcrumb ocupa a linha abaixo, centralizado em relação à janela. Caminhos longos podem ser rolados na horizontal e abrem com o board atual visível. Abrir um board já listado ativa a aba existente. Fechar uma aba mantém o board em disco. Ao iniciar, o Tela restaura as abas disponíveis e a última aba ativa do workspace.

O primeiro board exibido ao iniciar abre em 100%. Com banner, o Tela centraliza horizontalmente o banner mais alto e o coloca abaixo do breadcrumb. Sem banner, centraliza a região que mostra mais cards em 100%. **Ajustar à tela** continua disponível para enquadrar todo o board manualmente.

Ao voltar a uma aba recente, o Tela reaproveita os cards nativos já montados e aplica as alterações do board relido do disco. O cache mantém até três boards inativos, com limite total que dá mais peso a imagens. Fechar uma aba libera os elementos guardados. A gravação da sessão continua atômica e segue em uma fila separada da ativação das abas. Uma sessão que ainda não chegou ao disco é recuperada pelo armazenamento local da janela.

Clique no ícone da aba ou do card de pasta para abrir o mesmo seletor. A aba **Emojis** oferece o catálogo Unicode 18.0 completo, organizado por categoria, com busca e recentes. A aba **Imagem** permite importar um arquivo local.

O `board.md` do board referenciado guarda `iconEmoji` ou `iconImage`. A aba e os cards de pasta que apontam para esse board exibem o mesmo ícone. Imagens importadas são convertidas em miniaturas PNG e gravadas em `assets/` do próprio board.

Cards de página têm borda contínua por padrão. Na criação, o card recebe uma cor sorteada entre os oito presets e guarda a escolha no `board.md`. Use **Borda** na barra de seleção para escolher um preset, definir uma cor personalizada ou trocar o estilo.

### Organização do workspace

Use o menu do card, **Mover para pasta…**, o arraste para dentro de uma pasta ou recorte e cole no board de destino. Ao mover uma pasta, o Tela leva sua árvore de boards e ajusta os caminhos das abas abertas. O destino precisa ficar fora da árvore movida. Links, documentos e ícones de pasta também podem ser copiados. Uma cópia de pasta é um atalho com `target` e `targetId`, que identifica a pasta mesmo quando ela muda de caminho. Recursos de imagens e documentos acompanham os cards em transferências entre boards.

`[[Nome da pasta]]` abre a pasta por título ou caminho, como `[[Projetos/2026]]`. Para nomes simples, as filhas do board atual têm prioridade. Se restarem vários resultados, o Tela pede que você escolha o destino. A sintaxe funciona em notas, citações Markdown, documentos, textos e tarefas.

**Workspace → Objetos do workspace** abre uma tela inteira, com as abas **Ativos** e **Lixeira**, busca e localização no canvas. As duas abas reúnem categorias de Spaces, blocos, imagens e áudios. Ativos inclui mídias avulsas do acervo. As miniaturas abrem a prévia, com dimensões em pixels, tamanho do original e formato para imagens. Localizar um banner posiciona a imagem respeitando o topo do Space. Na Lixeira, as ações de um conjunto arquivado aplicam-se à entrada inteira. Páginas, documentos, imagens, banners, bookmarks com endereço ou prévia e referências de grupos sincronizados podem ir para a Lixeira. Notas, textos, tarefas, setas, formas e atalhos de página são recuperados pelo histórico do canvas com **Desfazer** ou `Ctrl+Z`, inclusive quando a exclusão também arquiva arquivos ou páginas.

A Lixeira guarda snapshots em `.trash/objetos_*/entry.md` com os recursos necessários. **Restaurar** usa o board original quando disponível e a raiz quando ele já saiu do workspace. A exclusão definitiva exige confirmação e atua na entrada escolhida.

A engrenagem abre **Configurações** em tela inteira, com navegação à esquerda entre Workspace, Canvas, Aparência, Editor, Anvil Mods e Atalhos. Ao chegar ao topo ou ao fim do conteúdo, a rolagem para nessa categoria. Faça uma breve pausa e role novamente na mesma direção para passar à categoria vizinha. O menu lateral troca de categoria imediatamente. **Configurações → Workspace** mede o tamanho lógico da pasta e mostra arquivos, pastas, Spaces, mídias e lixeira. A leitura roda sob demanda em Rust, omite redirecionamentos e avisa se o total for parcial. O painel flutuante do workspace pode cobrir o breadcrumb, abaixo da barra de abas.

O menu **Exportar** pode salvar o Space em PNG ou WebP e copiar a mesma captura para a área de transferência. As quatro opções permitem escolher grade ou fundo transparente. A imagem mede o conteúdo do Space e recorta as extensões de banners e divisores. Ao copiar WebP no Windows, o app publica o WebP e um bitmap com transparência para colagem em outros aplicativos.

### Estrelas, tags e ligações de contexto

Na barra lateral, **Tags e estrelas** reúne os dois tipos de bloco. **Estrelas** cria um bloco de avaliação. Clique de 1 a 5 e use o contador para voltar a zero. **Tag ou menção** aceita várias marcações no mesmo bloco, iniciadas com `#` ou `@`. Escolha uma sugestão do workspace ou pressione Enter para adicionar uma marcação. Os três pontos no canto inferior direito abrem o editor quando alguma marcação fica oculta.

Use **Seta → Ligação de contexto** e arraste de um bloco até outro. A busca exibe os blocos conectados no mesmo resultado. Setas existentes entre marcações e outros blocos também oferecem contexto. Use `#livros`, `@Henry David Thoreau` ou `★4` para buscar diretamente. Na busca, a opção **Marcação** filtra por tipo.

A busca também reúne os blocos de um grupo comum ou sincronizado. Selecione blocos que se tocam pelas bordas e abra o menu da seleção para usar **Conectar blocos**. A faixa inferior indica o contato e segue a cor padrão do texto do tema. Enquanto houver um espaço entre os blocos, a faixa e a relação por contato saem de cena. **Desconectar blocos** remove a conexão dos blocos selecionados.

### Grafo do workspace

O ícone do **Grafo do workspace** fica entre Workspace e as abas. Um clique alterna entre o grafo e o canvas atual, preservando a posição, o zoom e a seleção do board. **Pontos** é o modo padrão. O app lembra o modo escolhido entre **Pontos** e **Universo 3D**. Preferências antigas de modo e **Restaurar padrão** abrem em Pontos.

**Pontos** distribui os Spaces sobre uma área ampla, com círculos proporcionais à quantidade de blocos, texto e conexões. O mapa ocupa o espaço disponível na janela. Rótulos laterais se ajustam à densidade visível, linhas finas indicam hierarquia e linhas tracejadas indicam referências. Selecionar um ponto gera um pulso visual. Ao arrastar, os vizinhos conectados acompanham com atraso e empurram pontos próximos. Ao soltar, os pontos retornam ao layout. **Distância**, **Agrupamento** e **Repulsão** ajustam a distribuição. Em grafos densos, o zoom e o destaque acrescentam conexões locais.

**Universo 3D** distribui os ramos do workspace num disco inclinado com variação de altura e distância. Cada Space organiza seus blocos e Spaces filhos em torno de si. Clique num ponto para aproximar o grupo inteiro e clique no fundo para voltar ao enquadramento anterior. Dois cliques abrem o Space ou localizam o bloco selecionado. A paleta do mapa diferencia os pontos pelo grupo e pela profundidade, com brilho no foco. O Rust calcula as posições dos Spaces e dos blocos. A WebView desenha o mapa com perspectiva, destaca as conexões do ponto em foco e limita a quantidade de elementos na visão geral de mapas densos. Arraste para girar, use a roda ou os botões para aproximar e afastar com animação e arraste com o botão direito para deslocar. O zoom pela roda mantém o ponto sob o cursor e respeita o movimento reduzido. A rotação automática começa após um segundo com o mouse parado no fundo. O movimento e o foco do teclado a pausam. **Animar criação** revela Spaces e blocos nas datas registradas e mantém o mapa girando enquanto o botão está ativo. Blocos legados sem data própria usam a data do Space quando disponível. Entradas sem data aparecem no fim. **Sistema** segue a preferência de movimento do Windows. **Ativada** aplica a escolha do app. A revelação cronológica só começa pelo botão e funciona mesmo quando a rotação está desativada.

Nos dois modos, o filtro **Página atual** aproxima o Space e suas conexões com uma transição de câmera. Desativar o filtro restaura o enquadramento anterior. Os dois modos oferecem busca, navegação por teclado e captura PNG da área visível. O comando desktop `workspace_graph` lê os `board.md`, resolve referências e calcula as posições em Rust fora da thread da interface. As duas vistas desenham o resultado em Canvas. O grafo funciona offline no app desktop. [Redstone Graph View](https://github.com/Astrojorn/redstone-graph-view) · [Licença MIT original](ui/data/LICENSE-REDSTONE-GRAPH.md)

Ao aproximar cards durante o arraste, o Tela encaixa bordas ou alinha centros e mostra guias de alinhamento. A opção **Encaixar cards** pode ser alterada nas configurações do canvas.

Arrastar um card leva junto os cards que encostam abaixo ou à direita, preservando as posições relativas. A sequência termina onde houver espaço entre as bordas. O contato deve cobrir pelo menos metade da dimensão transversal do card menor.

Duplicar uma tarefa coloca a cópia imediatamente abaixo do original, com a mesma posição horizontal. Se o espaço estiver ocupado, a sequência de cards abaixo desce até haver espaço suficiente. Desfazer restaura a sequência em uma ação.

Ao soltar um card na guia entre dois cards da mesma coluna, o Tela coloca o card no meio e empurra a sequência de baixo só o necessário para abrir espaço.

---

## 7. Anvil Mods (atualizar = recarregar)

Anvil Mods são plugins de terceiros. Instale um manifesto em `plugins/<id>/plugin.json` dentro do workspace e recarregue com Ctrl+R. O identificador da pasta começa com letra minúscula ou número e usa até 48 letras minúsculas, números ou hífens. **Configurações → Anvil Mods** mostra o estado de cada mod.

```json
{
  "schema": 1,
  "name": "Etiqueta de prioridade",
  "description": "Insere um bloco identificado no canvas.",
  "enabled": true,
  "template": "label",
  "text": "Prioridade"
}
```

O modelo `label` mostra texto simples. O modelo `clock` exibe hora e data e dispensa o campo `text`. `enabled: false` retira a ferramenta e mantém os dados dos blocos. O manifesto pode incluir `version` e `description`. O app valida campos e tamanhos, depois registra a ferramenta em **Mais** e o tipo `extension-<id>`.

Arquivos `plugin.js` permanecem no disco sem execução, inclusive com aprovações antigas. Tipos legados sem modelo correspondente aparecem como indisponíveis e o conteúdo permanece salvo. O exemplo antigo de relógio tem um renderizador integrado para conservar os blocos existentes. Comportamentos novos são implementados no código revisável do app.

---

## 8. Salvamento, histórico e robustez

- Operações do gerenciador que alteram vários arquivos registram as etapas antes de executá-las. Ao abrir o workspace, o Tela reverte as etapas de uma operação interrompida e libera os temporários de operações já concluídas.
- Digitar `[[` sugere páginas pelo nome e pelo caminho. As setas navegam pelos resultados, Enter ou Tab insere o link e Escape fecha a caixa. Títulos ambíguos são inseridos com o caminho para distinguir a página correta.
- A navegação com o botão direito no fundo do canvas diferencia clique e arraste. **Colar aqui** abre ao soltar um clique curto com conteúdo no clipboard.
- O app pode mostrar posters de imagens e banners pesados enquanto o arquivo original carrega. O cache de posters é local e tem limite de tamanho. GIF e WebP mantêm a animação no original.

- **Autosave** 350 ms após cada alteração; também ao ocultar a janela e antes de recarregar. Indicador: *Salvo / Salvando… / Erro ao salvar* (falha mantém o estado "sujo" e tenta de novo na próxima alteração).
- **Histórico**: snapshot por ação confirmada (não por pixel arrastado), até 200 níveis por sessão de board.
- **Apagar** nunca perde dados: remove o *card*; pastas/arquivos continuam no disco, e `Ctrl+Z` restaura.
- **Mudança externa**: ao focar a janela, se `board.md` mudou no disco e não há edição pendente, o board é relido.
- Erros não tratados (`error`, `unhandledrejection`) viram linhas em `logs/`.

---

## 9. Testes

| Arquivo | O quê | Como |
|---|---|---|
| `crates/tela-core` | sandbox, escrita atômica, append, base64, lixeira, rename, busca | `cargo test -p tela-core --locked` |
| `tests/format.test.mjs` | ida-e-volta do `.md`, cercas, aspas, CRLF, arquivos editados à mão | `node tests/format.test.mjs` |
| `tests/layout.test.mjs` | encaixe de cards e inserção de tarefas em sequência | `node --test tests/layout.test.mjs` |
| `tests/e2e.py` | UI no Chromium: edição de cards, movimento do canvas, restauração de abas, bordas de pastas, encaixe e inserção em sequência, desfazer, setas, desenho, documentos, busca, logs, plugins e tema | `python tests/e2e.py` |
| `tests/visual.py` | reproduz a tela de referência e compara cores com `docs/screenshot.png` | `python tests/visual.py` |

Instale as dependências de navegador conforme `docs/development.md` no repositório Tela.

---

## 10. Backlog e roadmap

### Implementado

#### Workspaces e boards

- [x] App desktop em Tauri, com execução de desenvolvimento no Windows e modo navegador com armazenamento local.
- [x] Workspaces offline em pastas locais, com seleção de pasta, lista de recentes e configurações por workspace.
- [x] Boards aninhados em pastas, com breadcrumb clicável e renomeação pelo título.
- [x] Abas por board, com troca pelo mouse ou teclado e reaproveitamento de abas abertas. O Tela restaura a ordem e a aba ativa de cada workspace ao reabrir.
- [x] Botão **+** para abrir ou criar boards, destaque arredondado na aba ativa e ícones de board em emoji ou imagem local.
- [x] Catálogo offline de emojis por categoria, com busca em português e recentes. Os ícones das abas e dos cards de pasta podem ser alterados pelos dois lugares.
- [x] Cards de página com borda contínua e cor inicial sorteada entre os presets. A personalização é salva no `board.md`.

#### Canvas, edição e conteúdo

- [x] Canvas infinito com zoom, ajuste à tela, grade configurável e posição e zoom memorizados por board.
- [x] Botão direito arrasta o fundo. Botão esquerdo seleciona e move cards ou faz seleção por retângulo no fundo.
- [x] Seleção múltipla, movimentação, redimensionamento, duplicação no mesmo board, reordenação visual e exclusão com desfazer.
- [x] Duplicação ao arrastar com `Ctrl`, com prévia e encaixe na posição de soltura, preservando os cards de origem.
- [x] Transferência e cópia de cards entre boards, movimentação de árvores de pastas e atalhos de pasta navegáveis.
- [x] Tela de objetos ativos e lixeira persistente com restauração e exclusão definitiva.
- [x] Links por título ou caminho de pasta com `[[ ]]`.
- [x] Backlinks da página atual com trechos das menções em cards e documentos e navegação para a origem.
- [x] Grafo desktop em Rust com pastas, objetos, conexões Markdown, navegação e modo local.
- [x] Tipos de card nativos incluem nota, texto, título, tarefa, board, documento, imagem, banner, quadro, link e desenho, com setas entre cards.
- [x] Bookmarks guardam título, descrição e miniatura no workspace para uso offline, com atualização manual.
- [x] Títulos nos níveis H1, H2 e H3 e conversão entre cards de conteúdo.
- [x] Conversão de imagem em banner com degradês que preenchem as laterais do canvas.
- [x] Reposicionamento da imagem do banner pelo canto superior direito e carregamento binário com cache.
- [x] Sumário lateral com navegação por títulos e retorno ao banner.
- [x] Grupos locais e referências sincronizadas entre boards do workspace.
- [x] Cadeado persistente para proteger a posição dos cards e recorte visual reversível de imagens e banners.
- [x] Notas em Markdown com caixas clicáveis, texto verde para tarefas concluídas, textos com tamanhos configuráveis e documentos com editor e prévia lado a lado.
- [x] Importação de imagens por arquivo, arraste ou colagem. Colar texto cria uma nota e colar uma URL cria um link.
- [x] Quadros que levam os cards contidos ao serem arrastados, desenho livre e setas com cor configurável.
- [x] Paleta de cores, temas claro e escuro, opção de seguir o tema do sistema e atalhos de teclado.
- [x] Card de tabela com edição de células, reordenação por alças e cores por linha ou coluna. Notas e textos renderizam tabelas Markdown com barras verticais e uma linha separadora. **Converter → Tabela** transforma uma tabela Markdown isolada em um card editável.
- [x] Bases de dados editáveis no canvas com visualizações de tabela e quadro, propriedades reutilizáveis, relações, resumos e consultas com filtros que podem reunir registros de várias bases.
- [x] Barra flutuante com presets para formatar trechos de texto e colagem de URL para criar links.
- [x] Retângulo ajustável pelas bordas e cantos, com preenchimento opaco, semitransparente ou transparente. No modo transparente, a borda é mais grossa. Divisor ajustável pelas pontas no modo finito.
- [x] Setas e linhas retas ou moldáveis, soltas ou ligadas a cards, com ponta opcional e pontos de curva editáveis.

#### Encaixe e sequências

- [x] Encaixe magnético por bordas ou centros, com guias durante o arraste e opção de desativar o encaixe nas configurações.
- [x] Duplicar uma tarefa coloca a cópia rente ao original, logo abaixo, e desloca os cards que ocupam o espaço na sequência.
- [x] Arrastar um card leva junto os descendentes encostados abaixo ou à direita. Um espaço entre as bordas interrompe a sequência. Segurar `Alt` antes de arrastar move só a seleção.
- [x] Soltar um card na guia entre dois cards da mesma coluna encaixa o card no meio e desloca os cards de baixo só o necessário. A inserção inteira pode ser desfeita em uma ação.

#### Dados, busca e extensibilidade

- [x] Boards, documentos, configurações e logs legíveis em Markdown. As imagens são armazenadas em `assets/`.
- [x] Salvamento automático com indicador de estado, histórico de desfazer e refazer por board e releitura de alterações externas ao voltar o foco.
- [x] Acesso a arquivos restrito ao workspace, com escrita atômica e lixeira. Remover um card de pasta ou documento mantém o conteúdo referenciado em disco.
- [x] Busca global por conteúdo em Markdown, com abertura do board ou documento encontrado.
- [x] Filtros de busca por tipo de arquivo e escopo de páginas, com seleção do card que contém a linha encontrada.
- [x] Exportação do board atual como arquivo Markdown e cópia do Markdown para a área de transferência.
- [x] Logs diários em Markdown para operações do workspace, carregamento de plugins e erros, com acesso ao log do dia pelo app.
- [x] Extensões locais declarativas com carregamento ao recarregar e ativação no manifesto. Cards de tipos indisponíveis mantêm os dados.

#### Desenvolvimento

- [x] Git local com commit inicial, README para Windows, changelog, guia de desenvolvimento e instruções em `AGENTS.md`.
- [x] Testes do núcleo Rust, formato Markdown, encaixe, interface e cores. Workflow de CI configurado para Windows e Linux.

### Pendências

#### v0.2

- [ ] Fixar ou travar cards.
- [ ] Rótulos editáveis nas setas.
- [ ] Exportar boards como imagem ou SVG.
- [ ] Fontes próprias.

#### v0.3

- [ ] Card draw.io com arquivo `.drawio` e editor local para uso offline.
- [ ] Monitoramento de arquivos para atualizar o board assim que for editado fora do app.

#### Distribuição

- [ ] Validar o workflow em uma execução no GitHub Actions.
- [ ] Gerar e testar o instalador em uma instalação limpa.
- [ ] Gerar instaladores `.msi`, `.dmg` e `.AppImage` em CI.
- [ ] Atualização automática do binário pelo Tauri Updater.
- [ ] Catálogo opcional de plugins.

---

## 11. Critérios de aceite da v0.1

- [x] Abre sem conta/rede; cria `workspace.md`, `board.md`, `logs/`, `plugins/`.
- [x] Páginas, pastas (boards) e logs persistem como `.md` legíveis; reabrir mantém tudo.
- [x] As cores amostradas no canvas, nos cards e nas barras coincidem com a referência do teste visual.
- [x] O recarregamento valida os manifestos dos mods, sinaliza entradas inválidas e preserva os blocos existentes.
- [x] Exclusão de cards com desfazer e operações locais com lixeira, escrita atômica e acesso restrito ao workspace.
- [x] Abas restauradas por workspace e bordas de pasta persistidas no `board.md`.
- [x] Duplicação de tarefas e inserção pela guia abrem espaço na sequência. Arrastar em grupo exige contato entre as bordas.
- [x] Licença MIT.
- [x] Compilar e executar o shell Tauri em modo de desenvolvimento no Windows.
- [ ] Gerar e validar o instalador em uma instalação limpa.
