# Changelog

[English](#english) · [Português do Brasil](#português-do-brasil)

## English

User-facing changes and fixes enter into **Unreleased**. When launching a version, it moves these entries to a section with the number and date of the release.

## Unreleased

## 0.7.7 — 2026-12-30

- Clicking a tab stack divider now leaves it in place. Right-click it and choose **Delete** to remove it. You can still drag it to reorder it.

## 0.7.6 — 2026-12-30

- Large Spaces skip layout for distant notes and text blocks. Ctrl + wheel zooms in reversible 5% steps.
- Copy a page title, a bookmark URL or Markdown from notes, text and outlines.
- Create Spaces or insert references inside synced blocks. New Spaces belong to the original parent.
- Fixed intermittent Windows CPU limit checks for the spelling parser. The app and MCP report the same portable build version.

- MCP activity uses the SFXMint Success 68 chime. Mute it per workspace in MCP settings without hiding the visual indicator.

## 0.7.5 — 2026-12-26

- Check spelling offline in Brazilian Portuguese, US English, Spanish, French and Russian. Enable languages and choose a primary dictionary in Settings.
- Pin, organize and reuse blocks, styles and sizes from the template library or MCP. Search results show readable text and support keyboard navigation. Tall tab stacks stay below the tab bar.

## 0.7.4 — 2026-12-23

- Navigate back and forward between Spaces, customize window controls and find shortcuts by name or key combination.
- Choose the softer Forja de Campo · Aurora theme. Tab stacks stay open when changing colors. A copied Space becomes a marked reference.
- Type `::` to insert emoji. Import icon packs and show icons in breadcrumbs and banners. Double-click a banner to replace its image, crop with pixel guides or hide its icon.
- Rename a workspace without moving it. MCP supports workspace names, Space icons and banner settings. Copied Codex configurations include the working directory.
- The silver icon ships with the app and Windows installer. Setup supports English, Brazilian Portuguese, Spanish, French, Simplified Chinese and Russian.

- English now covers the interface language setting, backup and MCP settings, canvas actions, cards, dialogs, database controls, and the static empty-canvas hint. Newly created board, database, synced group, and welcome defaults follow the selected language, and the malformed PNG export and audio recording translations were corrected.

- Text selection stays visible in decorated notes and editors even when the WebView does not paint CSS custom highlights.

- Experimental universal DMG for macOS and updated Linux Preview packages. The graph button remains accessible in small windows.

## Earlier development notes

- The README now offers Windows, Linux Preview AppImage and DEB downloads in both themes. The counter includes Linux packages.

- [Linux Preview](docs/linux-preview.md) adds x86-64 AppImage and DEB packages with the MCP server.

- The [English README](README.md) and its [Brazilian Portuguese translation](README.pt-BR.md) illustrate the canvas, tab stacks, databases, drawing and 3D graph with examples from the website demo.

- The README now links to the Windows download page and shows the latest version and total installer downloads.

- The README now documents how to build the macOS app and DMG installer, with notes on signing and universal builds.

- **Settings → About** links to the GitHub forms for feedback, bugs and feature requests.

- Appearance settings import and export themes as versioned JSON. Imported themes are applied as separate copies.
- Third-party plugins are called Anvil Mods. Existing workspaces receive the corrected declarative mod guide when they still have the original default copy.

- The active flap remains visible in narrow windows. The explicit navigation by the summary also reaches titles above the banner.

- The NSIS installation for Windows x64 includes the Anvil Space and the MCP server of the same version. The installation is per user.
- In an installation with a configured channel, **Settings → About** verifies signed updates. The app saves the workspace before starting the installation and requests that the client disconnects the MCP installed when it is in use.

- The MCP integration allows revoking only the writing or all the access of open connections, by workspace.
- Space Shortcuts may have their own icon in emoji or image, edited by MCP and canvas.
- The MCP creates blocks aligned below a reference with optional spacing, width and height. H3 titles without explicit height use the interface pattern to accommodate two lines.

- In Point mode, clicking on the graph bottom returns smoothly to the general view.

- Tasks and alarm or reminder blocks accept colored edges.

- The upper bar keeps the label **Status** fixed. The button explains the colors of pending changes, recording, error and backup transfer.
- The flaps inside a pile can be reordered by drag. The right button menu allows to close individual tabs, inside or outside the stack.

- The MCP counts the Spaces of a workspace without listing pages. The queries and batch editions have optional summarized answers.
- The MCP Integration configuration blocks reading and editing by workspace, including open connections, and the history distinguishes review conflicts and concurrent recordings.

This section also brings together historical changes whose built of origin has not yet been registered.

- Rectangle and Quota Block accept the same border control of notes and texts.
- Notes and texts share numbered lists, markers and task boxes. Removing an item updates the sequence numbering. A double click on an empty area inside the block opens the editor. The visual edition uses the same regression of the previous markers and the Text preserves scrolling and the blank lines between lists and paragraphs.
- Copy format keeps the model when changing the tab in the same workspace.

- Notes and texts use a compact formatting bar and share alignment and size controls. Text selection can use high contrast over colored backgrounds.
- Ctrl+double click on a Space block reuses the current guide when it is loose and unfixed. If the destination is already open, navigation activates its guide.

- The pencil is in the menu **Mais** and keeps the shortcut P. Ctrl+Enter in one task creates another blank below and opens the editing.
- Settings display the shortcuts by category. The workspace activity uses daily and monthly grid-based line graphs.

- New Topic Blocks use the Medium Size. The editor accepts images from the transfer area with Ctrl+V.
- The image selector of the canvas and the command / image brings together the gluing and dragging area, the search and the gallery.
- Esc clears the highlight of the canceled tool and returns to Select mode.

- Synchronized groups preserve the size of internal blocks and centralize the content with minimal margins.
- Databases have persistent guides for Table, Gallery and Kanban. Records can have a cover image and use the Topics editor. New topics remain in independent Markdown files and can be reused in other Spaces.
- Canvas pages are called Spaces. `Shift+roda` roll horizontally and new shortcuts open, close and alternate guides.

- The lateral panel displays 21 days in the heatmap. The panel shows a chart of shares per day and the annual history shows the activity per month.

- The selection by rectangle rolls the canvas when leaning on the edges and preserves the marked area from the initial point.

- **Copy** format applies the size, colors or both of a block to several others by the sidebar menu.

- **Image with a** frame has a customizable edge and an optional title in its own header. The magnification button appears when passing the mouse or focusing it on the keyboard.

- Apply a clipping adjusts the size of the image block to the selected area. **Image with frame** is available in the menu **Mais** and **Converter**, with an expanded view that respects the clipping.

- The app came to be called **Anvi Space**. The configurations display the icon and the version in the Workspace section and gain text search. Each category opens on its own page, and the mouse wheel changes category when arriving at the end or at the beginning of the page.
- The graph uses circular auras of uniform color. Passing over a page highlights its direct connections in the same color and expands the related points. Lines without connection gain intervals in the intersections. In dense graphs, the calculation of the connections runs in the background. The gear offers Standard Restoring.

- Attachment in long columns discards cards that can no longer block the insertion. The graph uses the shared structural reader of pages. The web-demo can load an experimental WebAssembly codec with round-trip tests and automatic return to JavaScript codec.

- Inactive flaps have their own background and contour. Hover and focus reinforce the marking, and the active tab uses the highlight color of the theme. The previous styles show this difference.

- Notes with numbered lists maintain the position of the text, the line break and scrolling when entering and leaving the visual edition.

- New records are written in a table line or in the base frame. The right click on properties, records, cells, topics and code opens actions of the element. The loops and free areas open the card menu.

- Adding properties opens a menu of types with icons next to the + button. The name, options and relationships are defined at the same point as the card.

- Bases and queries reuse the Topics selection loops, the point navigation with transition to the canvas and the three responsive sizes of the Code block. The chosen size pauses the automatic expansion until it is reactivated.

- References use structured metadata and public Embedding to enrich the previous. Sites that refuse access still allow to save a card with the address context. Edit and Update appear at the top when passing the mouse or selecting the card.
- The lines of descent appear with the Topic block selected or in editing. The collect and expand controls are to the right of the marker, out of the lines.
- Topics with lines of descent, numbering by level and background highlight. The options are in the marker menu and are saved in the document.
- The Code and Topic roll passes to the canvas with an additional touch on the wheel, or with a brief continuation on the touchpad, when reaching the limit.
- Point navigation in code blocks. In Code and Topics, insisting on rolling at the beginning or at the end passes the gesture to the canvas after a brief pause, with a highlight at the point of the end.
- Position and size of images, bookmarks and code in Topics are now adjusted directly on the loop menu, with immediate update.
- Controls of the addition of the table with equal thickness and leaned on the grid. Code block with searchable language selector and size and copy actions when interacting with the card.
- Gruvbox Dark with purple more violet to distinguish from pink and green less yellowish.
- Gruvbox Dark with darker canvases, panels and cards, softer highlights and cream text.
- Thinner table controls. The addition buttons appear in the hover or in the card selection, and each cell reveals the loops of the line and column itself.
- Style gallery in Appearance section, with previous canvases, Gruvbox Dark theme and creation of custom workspace palettes.
- New table card with cell editing in the canvas, loops to rearrange rows and columns, addition buttons and actions of color, duplication, cleaning and exclusion. Notes and texts also render Markdown tables. An isolated Markdown table can become an editable card.

- Ctrl+C in a selected image or banner sends PNG and bitmap to the native Windows transfer area. The Copy card menu keeps the copy of the object between pages.

- The lateral bar slides physically when opening and collecting. In reduced motion, the transition is shorter.

- The lateral panel opens and collects below the breadcrumb. The rounded loop uses neutral ash and whitening when expanding.

- Code blocks have Small, Medium and Large sizes. Images and banners have the action Copy image for the transfer area.
- The formatting bar offers Aa between Italic and Link to alternate the capitalization of the selected text.

- Import and share by code uses background processing, keeps large codes out of the text box and runs only the selected pages and their resources. The import groups the recordings in the recovery diary.
- ZIP export records directly on the chosen destination on the desktop. The PNG capture prepares the images using asynchronous coding.

- Recents show the last open page at the top. Favorites can be reordered by dragging and maintaining order by reopening the workspace.

- The opening strip and the lateral panel go from top to bottom of the window, over the breadcrumb bar, with lateral transition.
- Click on the body of the alarm card or reminder to edit. The card icon accepts emoji or image upload by selecting the pages.

- The lateral panel occupies all the height below the breadcrumb, with separate sections. Pages can be favorited by the tab or breadcrumb menu.
- Alert and reminder cards accept only date, only time, both or no scheduling.

- The left edge trace opens a floating panel with recent and favorite pages, activity heatmap, notifications and next alarms.
- The **Alarm or reminder** tool schedules a warning with date and time. Alarms play with the screen open. Notebooks are silent and the warnings are in the workspace history.

- The PNG export allows choosing the grid of the theme or transparent background and opening **Salvar as...** on the desktop. Infinite banners and dividers are cut to the limits of the exported page.

- Images, landmarks and code in ** Topics** have alignment and size controls on the loop. Code blocks use syntax enhancement by language.
- The bonding of a HEX accepts values with or without `#`. Synchronized groups use translucent background and accept palette colors and personalized colors.

- The three point menu of the cards offers **Cor custom**, with HEX, RGB and HSL input.
- The **Export** menu generates a canvas PNG or a portable page code. The code import creates a new page with its cards, subpages and resources.

- ** Topics** is the new name of the Document card. The upper and left loops stand out together, with gray contour and blue selection.
- **Code block** has language selectors in the canvas and code blocks inserted in ** Topics**. The text and language are saved in the workspace.

- In the **Documentation**, dragging through the loop can change the level of the branch. Paste text with several paragraphs generates topics and pressure Space in a loose stretch converts it into topic. The writing area replaces **+ Topic** and the selection range gained a discrete loop.

- The Document adjusts its three sizes to the window and can be selected by the upper or left range. Each topic has a handle to drag, move and exclude. Enter**/** in an empty topic to insert links, benchmarks, images or code.

- The **Document** gained larger fonts, visual formatting of the selected text with colors, bold, italic, links and H3, and three fixed sizes for the card.

- **Documentation** now opens in the canvas as a list of hierarchical topics. It grows until it finds occupied space and offers internal roll with position points and **Expand for reading**.

- **Ir at the beginning** leaves 8 px between the wallpaper and the spreadcrumbs bar, which uses a tone derived from the highlight color of the theme.
- Passing the mouse over a stack opens its list. Clicking on the label opens the last guide accessed from that pile, remembered between sessions.

- The **Summary** frames the title near the top to show the blocks below. **Go to the end** navigates with animation until the last block.

- **Generate synchronized reference** in the menu of a frame synchronizes the frame with its blocks and copies the reference to paste into other pages.

The tabs can be stacked by the context menu. Click on a stack to view the vertical list and switch between pages. The counter and the composition of the pile are restored by reopening the screen.

### Changed

- The tabs start at 160 px by default. When passing the mouse, cut titles slide to show the rest.
- The edges offer 12 samples of the theme and 12 spaces for colors recently used.
- Collect a HEX in the canvas to create a **color HEX** block with background in the informed color and text and automatic contrast edge. In the selection bar, **Borda** alternates the edge display.
- The tabs have fixed width adjustable in **Settings → Appearance**. The stacks show the icons of the pages. ** Fix guide** keeps the tab or its stack on the left and protects the guide from closing until unfixing it.
- The stack counter comes before the icon. In the vertical menu, each page has a clearer line, with emphasis on the active tab and focus.
- **Borda** in the selection bar and in the context menu of titles, texts, notes, Marks and Button-marks. Select a preset or a custom color for one or more blocks.
- The icon selector of the **Quote Block** open after **Emoji coffin** offers guides **Librarian** and **Upload**. Upload, choose a file, drag an image or paste it with `Ctrl+V`.
- When the expansion of a base or query runs into another object, the card displays a thick red contour and a warning attached to the upper left edge.
- **Image** opens a floating workspace gallery. Choosing an image of the collection reuses the original. **Send image** matters a new file.
- The **Button-mark** can be dragged by the area of the icon and title. The search tries the website's alternative favicons and saves SVG icons as PNG. The context menu offers **Updating an icon of the** website.
- Titles H1, H2 and H3 are vertically centralized in reading and editing.

- The title of a **Frame** can change its size and be aligned to the left, center or right by the selection bar.
- **Add property** and **Edit property** open floating windows. The arrow of a selection option also gives access to the editing of the property.
- The **+** button of the bases opens the highlighted type selector. Drag the partition into the header to adjust the width of each column.
- **Automated expansion** comes connected to bases and queries. The card grows to the right and down according to the content, to play another card and signals the conflict with red edge and warning at the top.
- Bases and queries allow editing cells and creating records in the card itself. Filters, ordering and registration details open in panels integrated to the canvas.
- Simple and multiple selection use colored tags. Type in the cell and press **Enter** to create an option. The selector palette and the column edition allow changing the color.

### Added

- **Quote Block** in the **Mais** menu and in the conversion of text blocks. Click on the icon to choose an emoji, reuse an image from the gallery, send a file or paste an image with `Ctrl+V`.
- In the graph, a circular gradient in the color of the page dissolves to the orbit of the most distant objects.
- **Button-mark** is the compact version of a Bookmark. Shows the saved favicon and the title, opens the link with a click and can return to the Bookmark with the complete preview.

- **Data base** and **Data consultation** in the **Mais** menu of the canvas. Create properties, open and edit records, switch between table and board, and save filters and orders by visualization.
- Reusable properties allow a query to gather records of various bases. Relationship properties open the linked records and show the references received. Abstracts can list values, count records or calculate sum and average. Blocks save their data in Markdown in the workspace.

- **Suaveize** curves alternates between smooth curves and segments with quinas in the moldable lines, maintaining the editing points.
- The rectangle allows opaque, semi-transparent or transparent filling. In transparent mode, the edge has 3 px.
- The **Seta** tool opens a lateral menu with straight arrow, straight line and moldable line. The tip can be turned on or off, and the points of the line can be added, dragged and removed.
- **Backlinks** shows the cards and documents that cite the current page with `[[ ]]`. Click on a mention to open the source card or highlight the link in the document.
- The search (`Ctrl+K`) combines type and scope filters. It is possible to search the entire workspace, on the current page or also on its subpages. Results in cards open the block containing the line found.
- The screen imports JPEG XL (`.jxl`) files as images, which can also become banners. The original is in the workspace and the display version is generated locally. Animated JPEG XL is displayed as a static image.
- When selecting text in the canvas, the selection bar expands with animation and shows bold, italic, font and background palettes and alignment of the selected paragraphs. Take a `Ctrl+V` address after linking the stretch. `Ctrl+K` open the link field against the bar.
- The menu **Mais** won **Retângulo** and **Divisor**. Drag any edge or corner of the rectangle to resize it. Its filling is opaque by default and can be deactivated in the selection bar with **Transparent**. The divider alternates between the width of the view and the block, adjustable by the two nozzles.

- Typing `[[` in editable text suggests pages. The list filters by name or path and can be used with keyboard or mouse.
- The exportation of a page in a ZIP includes the media and the files that it refers to.
- Object operations store a local diary to retrieve interrupted changes when opening the workspace.

- Banks have a four-arrow loop in the upper right corner. Drag the loop or click it and drag the image to choose the frame. The adjustment is saved on the board.

- The **Bookmark** card carries the image, title and description of a link when available. The previous one remains in the workspace and opens without internet. **Update** replaces the content saved by the newly loaded version.

- **Undo synchronization** transforms a reference into editable local cards and preserves the shared content in the other references.
- Boards with titles or banners won a **Summary** on the right. When passing the mouse, it shows the titles in the order of the canvas and offers **Ir at the beginning** to return to the banner.
- Select blocks with `Shift` and use **Group blocks** to move them together. **Ungrouping** blocks again allows moving each block alone.
- **Create synchronized group** brings together blocks that can be reused with **Copy reference** and glued to other boards. Groups have a translucent background and show ** Edit blocks** when passing the mouse or selecting. The edition takes place in the current guide. **Apply** publishes the draft in all references and **Cancel** discards the changes.
- The selection bar gained left, center and right alignment buttons in Text and Title cards.
- The right button menu won **Travar** and **Detravar**. The padlock maintains the position and size of the card by dragging groups or fitting cards.
- Images and banners have a visual clipping editor. The selection is saved in the card and can be remade or restored from the original file.
- The **Title** card is just below **Text** in the sidebar and offers the levels H1, H2 and H3.
- The **Converter** menu alternates between Text, Title, Note and Task in the same card. Images can also become banners and return to the original format.
- Banks keep the image in the place where it was placed and fill the visible sides with degradable colors of the image.
- Boards open in tabs and each workspace restores its tabs and the active tab when reopening the app.
- Page cards use a continuous edge by default. Each new card receives a color drawn among the eight presets. The **Borda** button allows choosing a preset, a personalized color and the style of the line.
- Dragging cards close to each other fits edges and centers with alignment guides. Duplicate a task inserts the copy below and moves the sequence to open space.
- Holding `Ctrl` when starting a drag shows the previous copy. When releasing, the screen creates the copy in the indicated position and keeps the original in place.
- Cards and folders can be moved between boards by dragging, by the **Mover menu to paste...** or by clipping and paste. Copy and duplicate also works with links, documents and folder icons.
- `[[Nome da pasta]]` creates a link clickable in notes, citations, texts, tasks and documents. If there are equal names, Tela prioritizes the daughter pastes and offers a choice when necessary.
- The Workspace menu opens the **Objects of the workspace** screen, with search and access to active cards. The **Lixeira** tab allows restoring objects and folders or definitely exclude them after confirmation.
- The **Graph of the workspace** adapts the SiYuan Redstone Graph View to the screen. The Rust core assembles the relationships and calculates the offline layout. Circles represent folders, losangos represent objects and a double click opens the point in the canvas.
- Dragging a card takes together the cards that touch the edges below or to the right. Holding `Alt` before pulling allows moving the card without the sequence.
- Drop a card in the guide between two cards of the same column moves the cards from below to open space.
- The **+** button opens or creates tabboards. Each board can have an emoji or a local image as an icon of the tab.
- The selector offers the catalog Unicode of emojis by category, with search in Portuguese and recent. Change the icon by the tab or by the folder card updates the two.

### Changed

- The drag of the canvas groups events of the mouse by frame. The grid and band of the banners move by transformations, reducing the work of rendering pages with static or animated images.

- Click directly on the text of a card to edit in the cursor position. The edition preserves the source and the breakdown of the text and allows rolling long blocks.
- The selection bar expands keeping the edge close to the anchored card. Color selectors open in **HEX** and offer buttons for **RGB** and **HSL**.

- The waste picker receives pages, documents, images, banners, filled bookmarks and synchronized group references. Notes, texts, tasks and other common blocks can be recovered with **Undo** or `Ctrl+Z`.
- **Objects of workspace** and **Lixeira** occupy the entire window. The gear opens**** configurations in whole screen with a menu of categories on the left.

- The edition shows the formatting directly in the text. **Settings → Editor → Show source Markdown** enables editing the original syntax. Hexadecimal codes in the text appear with the corresponding color.

- The shortcut **Link** left the menu **Mais**. **Bookmark** is still available in the sidebar, and existing Link cards continue to work.

- The infinite sides of the banner preserve the colors next to the image, highlight tones of the same region and darken softly to the black according to the distance in the canvas.

- The interface presents the old boards as **Pages**. The provisional name is selected when creating a page card.
- New images, icons and previous benchmarks are stored by content in the workspace collection. Large images can display a light previous while the original carries.

- Switching tab reuses the cards and media already displayed on the recently visited boards. The readings of the path of the paste happen in parallel, and save the session ceases to hold the next click.

- Banners carry binary images on the desktop app, reuse recent files and use a small sample for degradants. GIFs and animated WebP are still excited.

- The orbits of the graph were slower. The names of the folders maintain their position and are above the loans, including during the drag of an object.
- In the graph, the objects orbit the paste in the same color as it. The lines connect pastes, and the circle grows according to the amount of objects and connected folders.
- The summary animates navigation to titles and banners. **To the beginning** shows the top-centered banner. The roll upwards at that time while the banner exists.
- The selector H1, H2 and H3 left the title card and passed to the selection bar, along with the colors and actions of the card.
- The text of marked tasks is green, including in the selection boxes within editing notes.
- The tabs are next to Workspace in the top bar. The path of the board is centered on the line below, with horizontal rolling for long paths.
- The active tab has a rounded highlight in the header.
- The upper bar became darker and won the graph button between Workspace and the tabs.
- The graph now animates the points and their connections when opening and reorganizing. The layout preserves space between nodes, and labels occupy only free positions. The animation can be adjusted in the graph regardless of the system.
- Circles and diamond can be dragged. Neighbors give way to space, connections accompany and nodes accommodate when releasing. The animation of the graph is activated by default.
- In the notes, number followed by point and space, `-` followed by space and `[]` saw list markers and selection boxes during typing. Enter continues the next item and closes the list in an empty item.

### Fixed

- Heavy animated banners and images use a light static prior when dragging, rolling, zooming or browsing the summary. The framing is preserved and reproduction returns when the movement ends. Wheel events are grouped by frame.

- Dragging the canvas with the right button keeps free navigation of the **Colar menu here**. The menu continues in the short right click.

- Update a mark keeps URL, title and previous consistent when undoing other editions. Previous versions without reference are removed from the collection.

- The names of the graph are anchored above the circles when navigating or dragging points. The summary animates the jumps to titles and banners even with reduced movement.
- The open tabs and the active tab are saved in the workspace folder and reappear when restarting the screen. The old session is imported when available.
- At the beginning, the canvas opens at 100%, with the highest banner at the top or with the region that contains the most centralized cards.
- The zoom uses the browser layout scale to keep the text of the cards clearer when approaching and moving away the canvas.
- Dragging the bottom of the board with the right button moves the canvas without needing Space. The left button selects and moves cards and allows to select by rectangle.

### Development

- The README registers how to run and recharge the screen on Windows.
- The interface tests use the same installation of Playwright on Windows and Linux. The color test uses the capture of the repository as a reference.
- The IC flow includes Rust tests, Markdown format and browser.

## 0.7.3 — 2026-12-19

- Right-clicking empty areas, controls or tab dividers no longer opens the browser menu. Anvil menus remain available.
- Insert and drag dividers in tab stacks. Long labels wrap, and individual tabs remember their theme colors.
- Create a reference to an existing Space from the Space tool. References follow the destination title and icon and show an arrow in the border color.
- Frames now support independent custom fill and border colors. The desktop icon is larger.

## 0.7.2 — 2026-12-13

- Added Forja de Campo, an official dark theme with moss-green surfaces and lilac accents from the website palettes.

## 0.7.1 — 2026-12-12

- Third-party plugins are now called Anvil Mods. The default workspace guide explains declarative manifests.
- Theme palettes can be exported to JSON and imported as independent copies.
- Settings → About links to GitHub for feedback, bug reports and feature requests.
- The Windows updater now uses the public source repository. Existing 0.7.0 installations can migrate through the original update channel.
- Updated Rust dependencies to address RustSec advisories and remove yanked versions.

## 0.7.0 — 2026-12-11

- First stable Windows x64 release. The per-user NSIS installer includes Anvil Space and its MCP server.
- Check for signed updates in **Settings → About**. The updater saves the workspace and requires MCP clients to disconnect before installation.

## 0.7.0-test.28 — 2026-12-11

- In Points, Spaces are organized by real connections. The panorama omits lines that would cross without sharing a Space. When highlighting a point, the graph shows its direct links.
- The graph gathers search, visualization, zoom, subtitling, export and adjustments in the left lateral panel. It opens when passing the mouse and can be fixed.
- References identify YouTube channels and videos, X posts and Reddit posts or comments. The previous combines the available public metadata, tries alternative image sources and preserves manually edited titles.
- The trash allows selecting several items or all the filter results and excluding the batch with a confirmation. Automatic deletion can be turned off or use 7, 21 or 30 days per workspace.
- Rename a Space preserves the editions of content that MCP recorded while the form was open. If the title also changed, the form warns of the conflict.

## 0.7.0-test.27 — 2026-12-11

- Rename or move a Space to the dump uses the same lock of the recordings by the MCP. A concurrent edition does not recreate the old paste.
- Spaces with more than 64 MiB of Markdown receive an error before replacing the last saved version.
- Local and cloud backups detect transactions initiated during capture, including when they are already finished at the end.
- The definitive exclusion of the dump runs in the background, without keeping the state mutex of the application occupied.

## 0.7.0-test.26 — 2026-12-11

- The backup restoration verifies if the ZIP contains `workspace.md` and `board.md` before creating the extraction folder. An incomplete package receives a specific error.
- The Rust pilot used BeautifulRust in the review of persistence and backup and rust-analyzer-mcp in definition queries and references between Tauri and the core.

## 0.7.0-test.25 — 2026-12-10

- Locate a banner in the collection positions it at the top of Space and respects scrolling limit.
- The trash uses the Active categories and filters and opens archived images. The previous ones show dimensions in pixels, file size and format.
- Click on the title of the audio block to rename it. The name of the original file is preserved.
- Shift+trastar moves only the block under the cursor. Shift+click continues to alternate the selection.

## 0.7.0-test.24 — 2026-12-10

- A compatible and unlocked block can be converted directly into a block synchronized by the right button menu. The MCP also accepts a single block in this operation.

## 0.7.0-test.23 — 2026-12-10

- URLs attached to the canvas are saved as benchmarks, including offline. The previous carries in the background, is available locally and preserves the personalized title.
- The MCP saves markers immediately and allows to define the manual title. The search for the previous one is based on the desktop app.

## 0.7.0-test.22 — 2026-12-10

- The disket of the tool bar opens **Salvar format**. Save blocks or groups as persistent models of workspace and click or drag to insert a copy.

## 0.7.0-test.21 — 2026-12-10

- The discovery and the list of MCP tools include the mandatory fields of the review 2026-07-28. Codex recognizes the Anvil Space server again.

## 0.7.0-test.20 — 2026-12-10

- The stack list remains open when reordering its tabs. In the bar, drag loose flaps and moving piles through the sides to reorder. Drop a loose tab in the center of a pile to add it.
- **Objects of the workspace** groups Spaces, blocks, images and audios, with miniatures and media opening in the window itself.
- Add audio from a file or record with a selected microphone. The block reproduces the file and saves an editable description. The MCP reads audio with `read_audio` and updates the description with `update_card`.

## 0.7.0-test.19 — 2026-12-09

- Workspace settings display folder size, number of files, folders and Spaces, and space used by media and trash.
- The workspace's side panel opens up over the breadcrumb, below the tab bar.
- **Copy format → Dropper** displays the HEX under the cursor in the Windows canvas and allows applying the chosen color.
- The stock menu of a stacked tab keeps the stack visible.
- The roll of the Settings to the limit and expects a new gesture to change category.

## 0.7.0-test.18 — 2026-12-09

- **Idiomes and spelling** won a switch to pause the correction in all editors without removing dictionaries. The option is remembered when reopening the app.

## 0.7.0-test.16 — 2026-12-07

- The MCP accepts whole and decimal coordinates in the positioning tools. Validation returns the expected field and the reason for a rejection of arguments.
- The historical MCP records rejections of arguments, time on the server and call number within the session.

## 0.7.0-test.15 — 2026-12-07

- The theme **Forja Anvil** brings the sea blue and the orange from the site to the app. The v6 tag appears in the Windows icon and in the configurations.

- Close the active tab turns to the last tab that is still open, including between different stacks.

- Tag blocks accept several tags and mentions with editing, removing and autocomplete by input. An indicator appears when the block hides part of the markings.

- The band of connected blocks covers the entire lower edge and gained 2 px of thickness.

## 0.7.0-test.14 — 2026-12-07

- The search shows together the grouped blocks and the blocks connected by contact.
- **Connect** blocks is on the selection menu and requires the edges to form a continuous sequence. The lower range uses the standard color of the theme text.
- **Tags and stars** brings together the two types of block in a single button of the sidebar.

## 0.7.0-test.13 — 2026-12-07

- The sidebar gained blocks of **Stars** (0 to 5) and **Tag or mention**, with workspace suggestions when typing.
- The search filters tags, mentions and evaluations by the prefixes `#`, `@` and `★`. The **Context link** tool makes the results show the texts and markings of the connected blocks.
- The current **Page** filter brings Space closer in an animated way and returns to the previous view smoothly. Clicking at a point also brings Space closer.

## 0.7.0-test.12 — 2026-12-06

- The **Export** menu allows you to copy the capture in PNG or WebP and save Space as WebP, with grid or transparency.

- Corrected a false conflict after loading or updating Benchmarks and after other operations that maintain the history of the page. The rescue uses the same disk revision that the canvas displays and now shows the cause of the failure when the recording is blocked.

- The orbital mode was removed. **Points** continues as a standard and gained a wider distribution, lateral labels and traced references. **3D Universe** is the new name of the three-dimensional view.
- Graphs reduce simultaneous rectals, reuse text metrics and limit work to the visible area when possible. The MCP panel makes fewer queries at rest and the history reduces readings and retention scans during batches of operations.

## 0.7.0-test.11 — 2026-12-06

- Correct the animations of the 3D Space graph in Windows. ** Activated** applies the choice of the app, the camera releases interrupted gestures and **Animate creation** reveals ourselves with the deactivated rotation.

## 0.7.0-test.10 — 2026-12-06

- The 3D Spatial graph approaches large Spaces by clicking, starts to rotate after a second with the mouse standing in the background and offers **Animate creation**, which reveals the objects by the date they were created.

## 0.7.0-test.9 — 2026-12-06

- The 3D Spatial graph gains variation of height and distance, nested groups around each father Space and smooth zoom through the wheel and buttons.

## 0.7.0-test.8 — 2026-12-06

- In **Espacial 3D**, click on a Space or one of its blocks brings the group closer to an animation. The graph occupies a more horizontal inclined disc, with neutral rings and depth contrast.

## 0.7.0-test.7 — 2026-12-06

- The **Espacial 3D** graph receives the correct coordinates from the desktop, keeps the nodes distributed and groups the design of the points to reduce the cost of animation on high resolution screens.

## 0.7.0-test.6 — 2026-12-06

- The graph won the **Espacial 3D** mode, with groups of Spaces calculated in Rust, blocks in depth, rotation, search and capture PNG.
- The build brings together the spatial graph and the MCP tools of version 0.7.0-test.5.

## 0.7.0-test.5 — 2026-12-06

- The MCP assembles batch schemes in the canvas with arrows, lines, fit, distribution, groups and format copy between Spaces.
- The MCP tools create and edit the native types of block, including code with language, topics, tables, bases with records and queries, and images of the collection.

## 0.7.0-test.4 — 2026-12-06

- The MCP creates native landmarks by URL and saves the previous when it is available.

## 0.7.0-test.3 — 2026-12-06

- The MCP panel shows recent activities at the top and identifies the target, the recorded fields and the reading results when available.
- The portable publication for Windows updates the MCP server pointed out by a fixed path executable.

## 0.7.0-test.2 — 2026-12-06

- The MCP can create and edit Spaces with open canvases. The lateral panel gained a chronological view of MCP operations, with an indicator during the activity.
- The MCP search accepts scope and limit and returns IDs of the found blocks. Spaces reading offers a compact response with types, geometry and colors.
- Corrected the renaming of Spaces. The lateral panel shows the title of the current Space and allows to change it by the pencil icon.
- The side panel allows to create a workspace in another folder, open an existing one and switch between registered workspaces.
- Guides with banners keep the degradants stable during the drag of the canvas and update the strip as the visible area approaches the margin.
- The Rust layout of the graph reduces the work of separating points and reuses the spatial index of the orbital simulation.

## 0.7.0-test.1 — 2026-12-04

- **Backup and restore** in multiple-destination configurations, executions registration, synchronized folders and authenticated and encrypted send to Cloudflare R2.
- **MCP** integration in separate STADIO executable to explore Spaces and their blocks and documents, edit with authorization and review, export and import.

## 0.5.7 — 2026-12-02

- The distribution executable uses the name **Anvil Space.exe** in a proper folder of the version.
- In the **Points** graph, the nodes gain space to avoid overlap and the connections leave an opening when going through other points.

## 0.5.5 — 2026-11-28

- **Points** also offers Distance, Grouping and Repulsion. By dragging, the connected nodes accompany the movement with elastic delay and shift other points when bumping into them.

## 0.5.4 — 2026-11-28

- The new anvil icon appears in Windows and Settings, with the centralized brand and the title in Bricolage Grotesque ExtraBold.
- The brand appears as **Anvil Space**. The old standard pastes are still recognized.
- In the **Points** graph, pages with more content and connections have larger nodes. The selection is animated. Dragging a node approaches connected neighbors and, when releasing, the group returns smoothly to the circular layout.

## 0.5.3 — 2026-11-28

- The **Graph of workspace** opens in **Points**, with pages and connections distributed in a circle. The visualization button alternates with the **Orbital** mode, which displays animated objects and auras. **Save graph as PNG** captures the visible area in the current mode.

## 0.5.2 — 2026-11-28

- **Local extensions** use `plugin.json` manifests with internal models of clock and tag. The app stops executing JavaScript of the workspaces. The legacy clock continues to render, and the data of the other legacy blocks are preserved.
- **Opening workspaces** requires the native selector for new folders and maintains access to the standard folder and the recent registered by the application.

- **Idiomes and orthography** adds six interface languages and configures independent Hunspell dictionaries. Notes, texts, titles and topics have offline correction, suggestions on the right click and a personal dictionary by workspace. The packages are downloaded on demand from a catalog signed with Ed25519 and are only installed after checking the SHA-256 of the ZIP. Public services depend on the configuration of the URL and the public key in the build.

## 0.1.0

- Screen base with infinite canvas, nested boards, cards and documents in Markdown, local search and loaded plugins when recharging the app.

---

## Português do Brasil

# Histórico de atualizações

As mudanças visíveis e as correções entram em **Em desenvolvimento**. Ao lançar uma versão, mova essas entradas para uma seção com o número e a data do lançamento.

## Em desenvolvimento

## 0.7.7 — 2026-12-30

- Clicar em um separador da pilha de abas agora mantém a divisória no lugar. Para removê-la, clique com o botão direito e escolha **Excluir**. O arraste continua disponível.

## 0.7.6 — 2026-12-30

- Spaces grandes pulam o cálculo de layout de notas e textos distantes. Ctrl + roda ajusta o zoom em passos reversíveis de 5%.
- Copie o título da página, o link de um bookmark ou o conteúdo de notas, textos e tópicos em Markdown.
- Crie Spaces ou insira referências em blocos sincronizados. Novos Spaces ficam sob o Space de origem.
- Correção da verificação intermitente do limite de CPU do corretor no Windows. O app e o MCP informam a mesma versão portátil.

- A atividade do MCP usa o som SFXMint Success 68. É possível silenciá-lo por workspace nas configurações do MCP e manter o aviso visual.

## 0.7.5 — 2026-12-26

- Confira a ortografia offline em português do Brasil, inglês dos EUA, espanhol, francês e russo. Ative os idiomas e escolha o dicionário principal nas configurações.
- Fixe, organize e reutilize blocos, estilos e tamanhos pela biblioteca de modelos ou pelo MCP. A busca mostra texto legível e aceita navegação por teclado. Pilhas altas ficam abaixo da barra de abas.

## 0.7.4 — 2026-12-23

- Volte e avance entre Spaces, personalize os controles da janela e procure atalhos por nome ou combinação de teclas.
- Experimente os tons suaves de Forja de Campo · Aurora. A pilha permanece aberta ao mudar cores. Um Space copiado vira uma referência marcada com ↗.
- Digite `::` para inserir emojis. Importe pacotes de ícones e mostre os ícones na navegação e nos banners. Clique duas vezes no banner para trocar a imagem, recortar com réguas em pixels ou ocultar o ícone.
- Renomeie o workspace sem mover a pasta. O MCP permite alterar nomes de workspace, ícones e banners. A configuração copiada para o Codex inclui o diretório de trabalho.
- O app e o instalador do Windows usam o ícone Prata. O instalador oferece inglês, português brasileiro, espanhol, francês, chinês simplificado e russo.

- O inglês agora cobre a opção de idioma da interface, as configurações de backup e MCP, ações do canvas, cards, diálogos, controles de base de dados e a dica estática do canvas vazio. Novos boards, bases de dados, grupos sincronizados e conteúdo de boas-vindas seguem o idioma selecionado, e as traduções corrompidas de exportação PNG e gravação de áudio foram corrigidas.

- A seleção de texto permanece visível em notas e editores decorados mesmo quando a WebView não pinta destaques CSS personalizados.

- DMG universal experimental para macOS e pacotes atualizados do Linux Preview. O botão do grafo permanece acessível em janelas estreitas.

## Notas anteriores de desenvolvimento

- O README traz botões para Windows, AppImage e DEB do Linux Preview nos dois temas. O contador inclui os pacotes Linux.

- A [prévia para Linux](docs/linux-preview.md#português-do-brasil) inclui pacotes AppImage e DEB para x86-64 com o servidor MCP.

- O [README em inglês](README.md) e a [versão em português](README.pt-BR.md) apresentam o canvas, as abas empilhadas, as bases de dados, o desenho e o grafo 3D com exemplos da demonstração do site.

- O README agora traz o link para a página de download do Windows, a versão atual e o total de downloads de instaladores.

- O README agora documenta como gerar o app do macOS e o instalador DMG, com observações sobre assinatura e builds universais.

- **Configurações → Sobre** abre os formulários de feedback, erros e sugestões do GitHub.

- As configurações de aparência importam e exportam temas em JSON versionado. Temas importados são aplicados como cópias independentes.
- Plugins de terceiros passam a se chamar Anvil Mods. Workspaces existentes recebem o guia declarativo corrigido quando ainda têm a cópia padrão antiga.

- A aba ativa permanece visível em janelas estreitas. A navegação explícita pelo sumário também alcança títulos acima do banner.

- O instalador NSIS para Windows x64 inclui o Anvil Space e o servidor MCP da mesma versão. A instalação é por usuário.
- Em uma instalação com canal configurado, **Configurações → Sobre** verifica atualizações assinadas. O app salva o workspace antes de iniciar a instalação e pede que o cliente desconecte o MCP instalado quando ele estiver em uso.

- A integração MCP permite revogar apenas a escrita ou todo o acesso de conexões abertas, por workspace.
- Atalhos de Space podem ter ícone próprio em emoji ou imagem, editável pelo MCP e pelo canvas.
- O MCP cria blocos alinhados abaixo de uma referência com espaçamento, largura e altura opcional. Títulos H3 sem altura explícita usam o padrão da interface para acomodar duas linhas.

- No modo Pontos, clicar no fundo do grafo retorna suavemente à visão geral.

- Tarefas e blocos de alarme ou lembrete aceitam bordas coloridas.

- A barra superior mantém o rótulo **Status** fixo. O botão explica as cores de alterações pendentes, gravação, erro e transferência de backup.
- As abas dentro de uma pilha podem ser reordenadas por arrasto. O menu do botão direito permite fechar abas individuais, dentro ou fora da pilha.

- O MCP conta os Spaces de um workspace sem listar páginas. As consultas e edições em lote têm respostas resumidas opcionais.
- A configuração Integração MCP bloqueia leitura e edição por workspace, inclusive em conexões abertas, e o histórico distingue conflitos de revisão e gravações concorrentes.

Esta seção também reúne alterações históricas cuja build de origem ainda não foi registrada.

- Retângulo e Quote Block aceitam o mesmo controle de borda das notas e textos.
- Notas e textos compartilham listas numeradas, marcadores e caixas de tarefa. Remover um item atualiza a numeração da sequência. Um duplo clique em uma área vazia dentro do bloco abre o editor. A edição visual usa o mesmo recuo dos marcadores da prévia e o Texto preserva a rolagem e as linhas em branco entre listas e parágrafos.
- Copiar formato mantém o modelo ao trocar de aba no mesmo workspace.

- Notas e textos usam uma barra de formatação compacta e compartilham controles de alinhamento e tamanho. A seleção de texto pode usar alto contraste sobre fundos coloridos.
- Ctrl+duplo clique em um bloco Space reutiliza a guia atual quando ela está solta e desafixada. Se o destino já estiver aberto, a navegação ativa a guia dele.

- O lápis fica no menu **Mais** e mantém o atalho P. Ctrl+Enter em uma tarefa cria outra em branco abaixo e abre a edição.
- Configurações exibem os atalhos por categoria. A atividade do workspace usa gráficos de linha diários e mensais com grade.

- Novos blocos Tópicos usam o tamanho Médio. O editor aceita imagens da área de transferência com Ctrl+V.
- O seletor de imagens do canvas e do comando /imagem reúne a área de colagem e arraste, a busca e a galeria.
- Esc limpa o destaque da ferramenta cancelada e volta ao modo Selecionar.

- Grupos sincronizados preservam o tamanho dos blocos internos e centralizam o conteúdo com margens mínimas.
- Databases têm guias persistentes para Tabela, Galeria e Kanban. Registros podem ter uma imagem de capa e usam o editor Tópicos. Novos tópicos ficam em arquivos Markdown independentes e podem ser reutilizados em outros Spaces.
- Páginas de canvas passam a se chamar Spaces. `Shift+roda` rola na horizontal e novos atalhos abrem, fecham e alternam guias.

- O painel lateral exibe 21 dias no heatmap. O painel mostra um gráfico de ações por dia e o histórico anual mostra a atividade por mês.

- A seleção por retângulo rola o canvas ao encostar nas bordas e preserva a área marcada desde o ponto inicial.

- **Copiar formato** aplica o tamanho, as cores ou ambos de um bloco a vários outros pelo menu da barra lateral.

- **Imagem com moldura** tem borda personalizável e título opcional em um cabeçalho próprio. O botão de ampliar aparece ao passar o mouse ou ao focá-lo pelo teclado.

- Aplicar um recorte ajusta o tamanho do bloco de imagem à área selecionada. **Imagem com moldura** está disponível no menu **Mais** e em **Converter**, com uma visualização ampliada que respeita o recorte.

- O app passou a se chamar **Anvi Space**. As configurações exibem o ícone e a versão na seção Workspace e ganharam busca por texto. Cada categoria abre em uma página própria, e a roda do mouse troca de categoria ao chegar ao fim ou ao início da página.
- O grafo usa auras circulares de cor uniforme. Passar sobre uma página destaca suas conexões diretas na mesma cor e amplia os pontos relacionados. Linhas sem ligação ganham intervalos nas interseções. Em grafos densos, o cálculo das conexões roda em segundo plano. A engrenagem oferece Restaurar padrão.

- O encaixe em colunas longas descarta cards que já não podem bloquear a inserção. O grafo usa o leitor estrutural compartilhado de páginas. A web-demo pode carregar um codec WebAssembly experimental com testes de ida e volta e retorno automático ao codec JavaScript.

- Abas inativas têm fundo e contorno próprios. Hover e foco reforçam a marcação, e a aba ativa usa a cor de destaque do tema. As prévias de estilos mostram essa diferença.

- Notas com listas numeradas mantêm a posição do texto, a quebra de linha e a rolagem ao entrar e sair da edição visual.

- Novos registros são escritos em uma linha da tabela ou no quadro da base. O clique direito em propriedades, registros, células, tópicos e código abre ações do elemento. As alças e áreas livres abrem o menu do card.

- Adicionar propriedades abre um menu de tipos com ícones junto ao botão +. O nome, as opções e as relações são definidos no mesmo ponto do card.

- Bases e consultas reutilizam as alças de seleção dos Tópicos, a navegação por pontos com transição para o canvas e os três tamanhos responsivos do bloco de Código. O tamanho escolhido pausa a expansão automática até ela ser reativada.

- Bookmarks usam metadados estruturados e oEmbed público para enriquecer a prévia. Sites que recusam acesso ainda permitem salvar um card com o contexto do endereço. Editar e Atualizar aparecem no topo ao passar o mouse ou selecionar o card.
- As linhas de descendência aparecem com o bloco Tópicos selecionado ou em edição. Os controles de recolher e expandir ficam à direita do marcador, fora das linhas.
- Tópicos com linhas de descendência, numeração por nível e destaque de fundo. As opções ficam no menu do marcador e são salvas no documento.
- A rolagem de Código e Tópicos passa ao canvas com um toque adicional na roda, ou com uma breve continuação no touchpad, ao chegar ao limite.
- Navegação por pontos nos blocos de código. Em Código e Tópicos, insistir na rolagem no início ou no fim passa o gesto ao canvas após uma breve pausa, com um destaque no ponto da extremidade.
- Posição e tamanho de imagens, bookmarks e código nos Tópicos agora são ajustados diretamente no menu da alça, com atualização imediata.
- Controles de adição da tabela com espessura igual e encostados na grade. Bloco de código com seletor de linguagem pesquisável e ações de tamanho e cópia ao interagir com o card.
- Gruvbox Dark com roxo mais violeta para se distinguir do rosa e verde menos amarelado.
- Gruvbox Dark com canvas, painéis e cards mais escuros, destaques mais suaves e texto creme.
- Controles de tabela mais finos. Os botões de adição aparecem no hover ou na seleção do card, e cada célula revela as alças da própria linha e coluna.
- Galeria de estilos na seção Aparência, com prévias do canvas, tema Gruvbox Dark e criação de paletas personalizadas por workspace.
- Novo card de tabela com edição de células no canvas, alças para reordenar linhas e colunas, botões de adição e ações de cor, duplicação, limpeza e exclusão. Notas e textos também renderizam tabelas Markdown. Uma tabela Markdown isolada pode virar um card editável.

- Ctrl+C em uma imagem ou banner selecionado envia PNG e bitmap à área de transferência nativa do Windows. O menu Copiar card mantém a cópia do objeto entre páginas.

- A barra lateral desliza fisicamente ao abrir e recolher. Em movimento reduzido, a transição é mais breve.

- O painel lateral abre e recolhe abaixo do breadcrumb. A alça arredondada usa cinza neutro e clareia ao expandir.

- Blocos de código têm tamanhos Pequeno, Médio e Grande. Imagens e banners têm a ação Copiar imagem para a área de transferência.
- A barra de formatação oferece Aa entre Itálico e Link para alternar a capitalização do texto selecionado.

- Importar e compartilhar por código usa processamento em segundo plano, mantém códigos grandes fora da caixa de texto e percorre só as páginas selecionadas e seus recursos. A importação agrupa as gravações no diário de recuperação.
- A exportação ZIP grava direto no destino escolhido no desktop. A captura PNG prepara as imagens usando codificação assíncrona.

- Recentes mostra a última página aberta no topo. Favoritas pode ser reordenada por arraste e mantém a ordem ao reabrir o workspace.

- A faixa de abertura e o painel lateral vão de cima a baixo da janela, sobre o breadcrumb, com transição lateral.
- Clique no corpo do card de alarme ou lembrete para editar. O ícone do card aceita emoji ou upload de imagem pelo seletor das páginas.

- O painel lateral ocupa toda a altura abaixo do breadcrumb, com seções separadas. Páginas podem ser favoritadas pelo menu da aba ou do breadcrumb.
- Cards de alarme e lembrete aceitam só data, só hora, ambas ou nenhum agendamento.

- O traço na borda esquerda abre um painel flutuante com páginas recentes e favoritas, heatmap de atividade, notificações e próximos alarmes.
- A ferramenta **Alarme ou lembrete** agenda um aviso com data e hora. Alarmes tocam com o Tela aberto. Lembretes são silenciosos e os avisos ficam no histórico do workspace.

- A exportação PNG permite escolher a grade do tema ou fundo transparente e abrir **Salvar como…** no desktop. Banners e divisores infinitos são recortados aos limites da página exportada.

- Imagens, bookmarks e código em **Tópicos** têm controles de alinhamento e tamanho na alça. Blocos de código usam realce de sintaxe por linguagem.
- A colagem de um HEX aceita valores com ou sem `#`. Grupos sincronizados usam fundo translúcido e aceitam cores da paleta e cores personalizadas.

- O menu de três pontos dos cards oferece **Cor personalizada**, com entrada HEX, RGB e HSL.
- O menu **Exportar** gera um PNG do canvas ou um código portátil de página. A importação pelo código cria uma nova página com seus cards, subpáginas e recursos.

- **Tópicos** é o novo nome do card Documento. As alças superior e esquerda se destacam juntas, com contorno cinza e seleção azul.
- **Bloco de código** tem seletor de linguagem no canvas e nos blocos de código inseridos em **Tópicos**. O texto e a linguagem são salvos no workspace.

- No **Documento**, arrastar pela alça pode mudar o nível do ramo. Colar texto com vários parágrafos gera tópicos e pressionar Espaço em um trecho solto o converte em tópico. A área de escrita substitui **+ Tópico** e a faixa de seleção ganhou uma alça discreta.

- O Documento ajusta seus três tamanhos à janela e pode ser selecionado pela faixa superior ou esquerda. Cada tópico tem uma alça para arrastar, mover e excluir. Digite **/** em um tópico vazio para inserir links, bookmarks, imagens ou código.

- O **Documento** ganhou fontes maiores, formatação visual do texto selecionado com cores, negrito, itálico, links e H3, e três tamanhos fixos para o card.

- **Documento** agora abre no canvas como uma lista de tópicos hierárquicos. Cresce até encontrar espaço ocupado e oferece rolagem interna com pontos de posição e **Expandir para leitura**.

- **Ir ao início** deixa 8 px entre o wallpaper e a barra de breadcrumbs, que usa um tom derivado da cor de destaque do tema.
- Passar o mouse sobre uma pilha abre sua lista. Clicar no rótulo abre a última guia acessada daquela pilha, lembrada entre sessões.

- O **Sumário** enquadra o título perto do topo para mostrar os blocos abaixo. **Ir ao fim** navega com animação até o último bloco.

- **Gerar referência sincronizada** no menu de um quadro sincroniza o quadro com seus blocos e copia a referência para colar em outras páginas.

As abas podem ser empilhadas pelo menu de contexto. Clique numa pilha para ver a lista vertical e alternar entre as páginas. O contador e a composição da pilha são restaurados ao reabrir o Tela.

### Alterado

- As abas começam em 160 px por padrão. Ao passar o mouse, títulos cortados deslizam para mostrar o restante.
- As bordas oferecem 12 amostras do tema e 12 espaços para cores usadas recentemente.
- Cole um HEX no canvas para criar um bloco **Cor HEX** com fundo na cor informada e texto e borda de contraste automático. Na barra de seleção, **Borda** alterna a exibição da borda.
- As abas têm largura fixa ajustável em **Configurações → Aparência**. As pilhas mostram os ícones das páginas. **Fixar guia** mantém a aba ou sua pilha à esquerda e protege a guia contra fechamento até desafixá-la.
- O contador da pilha vem antes do ícone. No menu vertical, cada página tem uma linha mais clara, com destaque para a aba ativa e para o foco.
- **Borda** na barra de seleção e no menu de contexto de títulos, textos, notas, Bookmarks e Button-marks. Escolha um preset ou uma cor personalizada para um ou mais blocos.
- O seletor de ícone do **Quote Block** abre em **Emojis** e oferece as guias **Biblioteca** e **Upload**. No Upload, escolha um arquivo, arraste uma imagem ou cole com `Ctrl+V`.
- Quando a expansão de uma base ou consulta esbarra em outro objeto, o card exibe um contorno vermelho espesso e um aviso encaixado na borda superior esquerda.
- **Imagem** abre uma galeria flutuante do workspace. Escolher uma imagem do acervo reaproveita o original. **Enviar imagem** importa um novo arquivo.
- O **Button-mark** pode ser arrastado pela área do ícone e do título. A busca tenta os favicons alternativos do site e salva ícones SVG como PNG. O menu de contexto oferece **Atualizar ícone do site**.
- Títulos H1, H2 e H3 ficam centralizados verticalmente na leitura e na edição.

- O título de um **Quadro** pode mudar de tamanho e ser alinhado à esquerda, ao centro ou à direita pela barra de seleção.
- **Adicionar propriedade** e **Editar propriedade** abrem janelas flutuantes. A seta de uma opção de seleção também dá acesso à edição da propriedade.
- O botão **+** das bases abre o seletor de tipo em destaque. Arraste a divisória no cabeçalho para ajustar a largura de cada coluna.
- **Expansão automática** vem ligada para bases e consultas. O card cresce para a direita e para baixo conforme o conteúdo, para ao tocar outro card e sinaliza o conflito com borda vermelha e aviso no topo.
- Bases e consultas permitem editar células e criar registros no próprio card. Filtros, ordenação e detalhes do registro abrem em painéis integrados ao canvas.
- Seleção simples e múltipla usam etiquetas coloridas. Digite na célula e pressione **Enter** para criar uma opção. A paleta do seletor e a edição da coluna permitem mudar a cor.

### Adicionado

- **Quote Block** no menu **Mais** e na conversão de blocos de texto. Clique no ícone para escolher um emoji, reutilizar uma imagem da galeria, enviar um arquivo ou colar uma imagem com `Ctrl+V`.
- No grafo, um degradê circular na cor da página se dissolve até a órbita dos objetos mais distantes.
- **Button-mark** é a versão compacta de um Bookmark. Mostra o favicon salvo e o título, abre o link com um clique e pode voltar ao Bookmark com a prévia completa.

- **Base de dados** e **Consulta de dados** no menu **Mais** do canvas. Crie propriedades, abra e edite registros, alterne entre tabela e quadro, e salve filtros e ordenações por visualização.
- Propriedades reutilizáveis permitem que uma consulta reúna registros de várias bases. Propriedades de relação abrem os registros vinculados e mostram as referências recebidas. Resumos podem listar valores, contar registros ou calcular soma e média. Os blocos salvam seus dados em Markdown no workspace.

- **Suavizar curvas** alterna entre curvas suaves e segmentos com quinas nas linhas moldáveis, mantendo os pontos de edição.
- O retângulo permite preenchimento opaco, semitransparente ou transparente. No modo transparente, a borda tem 3 px.
- A ferramenta **Seta** abre um menu lateral com seta reta, linha reta e linha moldável. A ponta pode ser ligada ou desligada, e os pontos da linha podem ser adicionados, arrastados e removidos.
- **Backlinks** mostra os cards e documentos que citam a página atual com `[[ ]]`. Clique numa menção para abrir o card de origem ou destacar o link no documento.
- A busca (`Ctrl+K`) combina filtros de tipo e de escopo. É possível buscar em todo o workspace, na página atual ou também nas suas subpáginas. Resultados em cards abrem o bloco que contém a linha encontrada.
- O Tela importa arquivos JPEG XL (`.jxl`) como imagens, que também podem virar banners. O original fica no workspace e a versão de exibição é gerada localmente. JPEG XL animado é exibido como imagem estática.
- Ao selecionar texto no canvas, a barra de seleção se expande com animação e mostra negrito, itálico, paletas de fonte e fundo e alinhamento dos parágrafos selecionados. Cole um endereço com `Ctrl+V` para vincular o trecho. `Ctrl+K` abre o campo de link na barra.
- O menu **Mais** ganhou **Retângulo** e **Divisor**. Arraste qualquer borda ou canto do retângulo para redimensioná-lo. Seu preenchimento é opaco por padrão e pode ser desativado na barra de seleção com **Transparente**. O divisor alterna entre a largura da vista e a do bloco, ajustável pelas duas pontas.

- Digitar `[[` em texto editável sugere páginas. A lista filtra por nome ou caminho e pode ser usada com teclado ou mouse.
- A exportação de página em ZIP inclui as mídias e os arquivos que ela referencia.
- Operações de objetos guardam um diário local para recuperar alterações interrompidas ao abrir o workspace.

- Banners têm uma alça de quatro setas no canto superior direito. Arraste a alça ou clique nela e arraste a imagem para escolher o enquadramento. O ajuste é salvo no board.

- O card **Bookmark** carrega a imagem, o título e a descrição de um link quando disponíveis. A prévia permanece no workspace e abre sem internet. **Atualizar** substitui o conteúdo salvo pela versão recém-carregada.

- **Desfazer sincronização** transforma uma referência em cards locais editáveis e preserva o conteúdo compartilhado nas outras referências.
- Boards com títulos ou banners ganharam um **Sumário** à direita. Ao passar o mouse, ele mostra os títulos na ordem do canvas e oferece **Ir ao início** para voltar ao banner.
- Selecione blocos com `Shift` e use **Agrupar blocos** para movê-los juntos. **Desagrupar blocos** volta a permitir mover cada bloco sozinho.
- **Criar grupo sincronizado** reúne blocos que podem ser reutilizados com **Copiar referência** e colados em outros boards. Grupos têm fundo translúcido e mostram **Editar blocos** ao passar o mouse ou selecionar. A edição acontece na guia atual. **Aplicar** publica o rascunho em todas as referências e **Cancelar** descarta as mudanças.
- A barra de seleção ganhou botões de alinhamento à esquerda, ao centro e à direita nos cards de Texto e Título.
- O menu do botão direito ganhou **Travar** e **Destravar**. O cadeado mantém a posição e o tamanho do card ao arrastar grupos ou encaixar cards.
- Imagens e banners têm um editor visual de recorte. A seleção é salva no card e pode ser refeita ou restaurada a partir do arquivo original.
- O card **Título** fica logo abaixo de **Texto** na barra lateral e oferece os níveis H1, H2 e H3.
- O menu **Converter** alterna entre Texto, Título, Nota e Tarefa no mesmo card. Imagens também podem virar banners e voltar ao formato original.
- Banners mantêm a imagem no lugar em que foi colocada e preenchem as laterais visíveis com degradês das cores da imagem.
- Boards abrem em abas e cada workspace restaura suas abas e a aba ativa ao reabrir o app.
- Cards de página usam borda contínua por padrão. Cada novo card recebe uma cor sorteada entre os oito presets. O botão **Borda** permite escolher um preset, uma cor personalizada e o estilo da linha.
- Arrastar cards perto uns dos outros encaixa bordas e centros com guias de alinhamento. Duplicar uma tarefa insere a cópia logo abaixo e desloca a sequência para abrir espaço.
- Segurar `Ctrl` ao começar um arraste mostra a prévia da cópia. Ao soltar, o Tela cria a cópia na posição indicada e mantém o original no lugar.
- Cards e pastas podem ser movidos entre boards por arraste, pelo menu **Mover para pasta…** ou por recortar e colar. Copiar e duplicar também funciona com links, documentos e ícones de pasta.
- `[[Nome da pasta]]` cria um link clicável em notas, citações, textos, tarefas e documentos. Se houver nomes iguais, o Tela prioriza as pastas filhas e oferece uma escolha quando necessário.
- O menu Workspace abre a tela **Objetos do workspace**, com busca e acesso aos cards ativos. A aba **Lixeira** permite restaurar objetos e pastas ou excluí-los definitivamente após confirmação.
- O **Grafo do workspace** adapta o Redstone Graph View do SiYuan ao Tela. O núcleo Rust monta as relações e calcula o layout offline. Círculos representam pastas, losangos representam objetos e um duplo clique abre o ponto no canvas.
- Arrastar um card leva junto os cards que encostam pelas bordas abaixo ou à direita. Segurar `Alt` antes de puxar permite mover o card sem a sequência.
- Soltar um card na guia entre dois cards da mesma coluna move os cards de baixo para abrir espaço.
- O botão **+** abre ou cria boards em abas. Cada board pode ter um emoji ou uma imagem local como ícone da aba.
- O seletor oferece o catálogo Unicode de emojis por categoria, com busca em português e recentes. Alterar o ícone pela aba ou pelo card de pasta atualiza os dois.

### Alterado

- O arraste do canvas agrupa eventos do mouse por quadro. A grade e as faixas dos banners se deslocam por transformações, reduzindo o trabalho de renderização em páginas com imagens estáticas ou animadas.

- Clique diretamente no texto de um card para editar na posição do cursor. A edição preserva a fonte e a quebra do texto e permite rolar blocos longos.
- A barra de seleção se expande mantendo a borda próxima do card ancorada. Os seletores de cor abrem em **HEX** e oferecem botões para **RGB** e **HSL**.

- A Lixeira recebe páginas, documentos, imagens, banners, bookmarks preenchidos e referências de grupos sincronizados. Notas, textos, tarefas e outros blocos comuns podem ser recuperados com **Desfazer** ou `Ctrl+Z`.
- **Objetos do workspace** e **Lixeira** ocupam a janela inteira. A engrenagem abre **Configurações** em tela inteira com um menu de categorias à esquerda.

- A edição mostra a formatação diretamente no texto. **Configurações → Editor → Mostrar fonte Markdown** habilita a edição da sintaxe original. Códigos hexadecimais no texto aparecem com a cor correspondente.

- O atalho **Link** saiu do menu **Mais**. **Bookmark** segue disponível na barra lateral, e cards de Link existentes continuam funcionando.

- As laterais infinitas do banner preservam as cores junto à imagem, realçam tons da mesma região e escurecem suavemente até o preto conforme a distância no canvas.

- A interface apresenta os antigos boards como **Páginas**. O nome provisório fica selecionado ao criar um card de página.
- Novas imagens, ícones e prévias de bookmarks são guardados por conteúdo no acervo do workspace. Imagens grandes podem exibir uma prévia leve enquanto o original carrega.

- Trocar de aba reaproveita os cards e mídias já exibidos nos boards visitados recentemente. As leituras do caminho da pasta acontecem em paralelo, e salvar a sessão deixa de segurar o próximo clique.

- Banners carregam imagens em binário no app desktop, reaproveitam arquivos recentes e usam uma amostra pequena para os degradês. GIFs e WebP animados continuam animados.

- As órbitas do grafo ficaram um pouco mais lentas. Os nomes das pastas mantêm sua posição e ficam acima dos losangos, inclusive durante o arraste de um objeto.
- No grafo, os objetos orbitam a pasta na mesma cor dela. As linhas conectam pastas, e o círculo cresce conforme a quantidade de objetos e de pastas conectadas.
- O sumário anima a navegação até títulos e banners. **Ir ao início** mostra o banner centralizado no topo. A rolagem para cima para nessa altura enquanto o banner existe.
- O seletor H1, H2 e H3 saiu do card Título e passou para a barra de seleção, junto das cores e das ações do card.
- O texto de tarefas marcadas fica verde, inclusive nas caixas de seleção dentro de notas em edição.
- As abas ficam ao lado do Workspace na barra superior. O caminho do board fica centralizado na linha abaixo, com rolagem horizontal para caminhos longos.
- A aba ativa tem um destaque arredondado no cabeçalho.
- A barra superior ficou mais escura e ganhou o botão do grafo entre Workspace e as abas.
- O grafo agora anima os pontos e suas conexões ao abrir e se reorganizar. O layout preserva espaço entre os nós, e os rótulos ocupam apenas posições livres. A animação pode ser ajustada no grafo independentemente do sistema.
- Círculos e losangos podem ser arrastados. Os vizinhos cedem espaço, as conexões acompanham e os nós se acomodam ao soltar. A animação do grafo vem ativada por padrão.
- Nas notas, número seguido de ponto e espaço, `-` seguido de espaço e `[]` viram marcadores de lista e caixas de seleção durante a digitação. Enter continua o item seguinte e encerra a lista num item vazio.

### Corrigido

- Banners e imagens animadas pesadas usam uma prévia estática leve ao arrastar, rolar, dar zoom ou navegar pelo sumário. O enquadramento é preservado e a reprodução volta quando o movimento termina. Eventos da roda são agrupados por quadro.

- Arrastar o canvas com o botão direito mantém a navegação livre do menu **Colar aqui**. O menu continua no clique direito curto.

- Atualizar um bookmark mantém URL, título e prévia coerentes ao desfazer outras edições. As versões anteriores sem referência são removidas do acervo.

- Os nomes do grafo ficam ancorados acima dos círculos ao navegar ou arrastar pontos. O sumário anima os saltos para títulos e banners mesmo com movimento reduzido.
- As abas abertas e a aba ativa são salvas na pasta do workspace e reaparecem ao reiniciar o Tela. A sessão antiga é importada quando estiver disponível.
- Ao iniciar, o canvas abre em 100%, com o banner mais alto no topo ou com a região que contém mais cards centralizada.
- O zoom usa a escala de layout do navegador para manter o texto dos cards mais nítido ao aproximar e afastar o canvas.
- Arrastar o fundo do board com o botão direito move o canvas sem precisar de Espaço. O botão esquerdo seleciona e move cards e permite selecionar por retângulo.

### Desenvolvimento

- O README registra como rodar e recarregar o Tela no Windows.
- Os testes de interface usam a mesma instalação do Playwright no Windows e no Linux. O teste de cores usa a captura do repositório como referência.
- O fluxo de CI inclui os testes de Rust, formato Markdown e navegador.

## 0.7.3 — 2026-12-19

- O clique direito em áreas vazias, controles e separadores de abas deixa de abrir o menu do navegador. Os menus do Anvil continuam disponíveis.
- Insira e arraste separadores nas pilhas. Nomes longos quebram linha e cada aba lembra a cor escolhida na paleta do tema.
- Crie uma referência a um Space existente pela ferramenta Space. O atalho acompanha o título e o ícone de destino e exibe uma seta na cor da borda.
- Quadros aceitam cores independentes para fundo e borda. O ícone do aplicativo ficou maior.

## 0.7.2 — 2026-12-13

- Adicionado Forja de Campo, tema escuro oficial com superfícies verde-musgo e acentos lilás das paletas do site.

## 0.7.1 — 2026-12-12

- Plugins de terceiros passam a se chamar Anvil Mods. O guia padrão explica os manifestos declarativos.
- Paletas de temas podem ser exportadas em JSON e importadas como cópias independentes.
- Configurações → Sobre abre o GitHub para feedback, relatos de erros e sugestões.
- O atualizador do Windows passa a usar o repositório público de código. Instalações da v0.7.0 podem migrar pelo canal original.
- Dependências Rust foram atualizadas para corrigir alertas do RustSec e remover versões retiradas.

## 0.7.0 — 2026-12-11

- Primeira versão estável para Windows x64. O instalador NSIS por usuário inclui o Anvil Space e o servidor MCP.
- Confira atualizações assinadas em **Configurações → Sobre**. O atualizador salva o workspace e exige que os clientes MCP se desconectem antes da instalação.

## 0.7.0-test.28 — 2026-12-11

- Em Pontos, os Spaces são organizados por conexões reais. O panorama omite linhas que se cruzariam sem compartilhar um Space. Ao destacar um ponto, o grafo mostra as ligações diretas dele.
- O grafo reúne busca, visualização, zoom, legenda, exportação e ajustes no painel lateral esquerdo. Ele abre ao passar o mouse e pode ficar fixado.
- Bookmarks identificam canais e vídeos do YouTube, posts do X e posts ou comentários do Reddit. A prévia combina os metadados públicos disponíveis, tenta fontes alternativas de imagem e preserva títulos editados manualmente.
- A Lixeira permite selecionar vários itens ou todos os resultados do filtro e excluir o lote com uma confirmação. A exclusão automática pode ficar desligada ou usar 7, 21 ou 30 dias por workspace.
- Renomear um Space preserva as edições de conteúdo que o MCP gravou enquanto o formulário estava aberto. Se o título também mudou, o formulário avisa do conflito.

## 0.7.0-test.27 — 2026-12-11

- Renomear ou mover um Space para a lixeira usa a mesma trava das gravações pelo MCP. Uma edição concorrente não recria a pasta antiga.
- Spaces com mais de 64 MiB de Markdown recebem um erro antes de substituir a última versão salva.
- Backups locais e em nuvem detectam transações iniciadas durante a captura, inclusive quando já terminaram ao final.
- A exclusão definitiva da lixeira roda em segundo plano, sem manter o mutex de estado do aplicativo ocupado.

## 0.7.0-test.26 — 2026-12-11

- A restauração de backup verifica se o ZIP contém `workspace.md` e `board.md` antes de criar a pasta de extração. Um pacote incompleto recebe um erro específico.
- O piloto Rust usou BeautifulRust na revisão de persistência e backup e rust-analyzer-mcp em consultas de definição e referências entre o Tauri e o núcleo.

## 0.7.0-test.25 — 2026-12-10

- Localizar um banner no acervo o posiciona no topo do Space e respeita o limite de rolagem.
- A Lixeira usa as categorias e filtros de Ativos e abre imagens arquivadas. As prévias mostram dimensões em pixels, tamanho do arquivo e formato.
- Clique no título do bloco de áudio para renomeá-lo. O nome do arquivo original é preservado.
- Shift+arrastar move só o bloco sob o cursor. Shift+clique continua alternando a seleção.

## 0.7.0-test.24 — 2026-12-10

- Um bloco compatível e destravado pode ser convertido diretamente em bloco sincronizado pelo menu do botão direito. O MCP também aceita um único bloco nessa operação.

## 0.7.0-test.23 — 2026-12-10

- URLs coladas no canvas são salvas como bookmarks, inclusive offline. A prévia carrega em segundo plano, fica disponível localmente e preserva o título personalizado.
- O MCP salva bookmarks imediatamente e permite definir o título manual. A busca da prévia fica com o app desktop.

## 0.7.0-test.22 — 2026-12-10

- O disquete da barra de ferramentas abre **Salvar formato**. Guarde blocos ou grupos como modelos persistentes do workspace e clique ou arraste para inserir uma cópia.

## 0.7.0-test.21 — 2026-12-10

- A descoberta e a lista de ferramentas MCP incluem os campos obrigatórios da revisão 2026-07-28. O Codex volta a reconhecer o servidor do Anvil Space.

## 0.7.0-test.20 — 2026-12-10

- A lista de uma pilha permanece aberta ao reordenar suas abas. Na barra, arraste abas soltas e pilhas móveis pelas laterais para reordenar. Solte uma aba solta no centro de uma pilha para adicioná-la.
- **Objetos do workspace** agrupa Spaces, blocos, imagens e áudios, com miniaturas e abertura de mídia na própria janela.
- Adicione áudio de um arquivo ou grave com um microfone selecionado. O bloco reproduz o arquivo e salva uma descrição editável. O MCP lê o áudio com `read_audio` e atualiza a descrição com `update_card`.

## 0.7.0-test.19 — 2026-12-09

- Configurações de Workspace exibem tamanho da pasta, quantidade de arquivos, pastas e Spaces, e espaço usado por mídias e lixeira.
- O painel lateral do workspace se abre por cima do breadcrumb, abaixo da barra de abas.
- **Copiar formato → Conta-gotas** exibe o HEX sob o cursor no canvas do Windows e permite aplicar a cor escolhida.
- O menu de ações de uma aba empilhada mantém a pilha visível.
- A rolagem das Configurações para no limite e espera um novo gesto para trocar de categoria.

## 0.7.0-test.18 — 2026-12-09

- **Idiomas e ortografia** ganhou um interruptor para pausar a correção em todos os editores sem remover dicionários. A opção é lembrada ao reabrir o app.

## 0.7.0-test.16 — 2026-12-07

- O MCP aceita coordenadas inteiras e decimais nas ferramentas de posicionamento. A validação devolve o campo esperado e o motivo de uma rejeição de argumentos.
- O histórico MCP registra rejeições de argumentos, tempo no servidor e número da chamada dentro da sessão.

## 0.7.0-test.15 — 2026-12-07

- O tema **Forja Anvil** traz o azul-marinho e o laranja do site para o app. A marca v6 aparece no ícone do Windows e nas configurações.

- Fechar a aba ativa volta à última aba visualizada que continua aberta, inclusive entre pilhas diferentes.

- Blocos de tag aceitam várias tags e menções com edição, remoção e autocompletar por entrada. Um indicador aparece quando o bloco esconde parte das marcações.

- A faixa de blocos conectados cobre toda a borda inferior e ganhou 2 px de espessura.

## 0.7.0-test.14 — 2026-12-07

- A busca mostra em conjunto os blocos agrupados e os blocos conectados por contato.
- **Conectar blocos** fica no menu da seleção e exige que as bordas formem uma sequência contínua. A faixa inferior usa a cor padrão do texto do tema.
- **Tags e estrelas** reúne os dois tipos de bloco em um único botão da barra lateral.

## 0.7.0-test.13 — 2026-12-07

- A barra lateral ganhou blocos de **Estrelas** (0 a 5) e **Tag ou menção**, com sugestões do workspace ao digitar.
- A busca filtra tags, menções e avaliações pelos prefixos `#`, `@` e `★`. A ferramenta **Ligação de contexto** faz com que os resultados mostrem os textos e marcações dos blocos conectados.
- O filtro **Página atual** aproxima o Space de forma animada e retorna à visão anterior suavemente. Clicar num ponto também aproxima o Space.

## 0.7.0-test.12 — 2026-12-06

- O menu **Exportar** permite copiar a captura em PNG ou WebP e salvar o Space como WebP, com grade ou transparência.

- Corrigido um conflito falso após carregar ou atualizar Bookmarks e após outras operações que mantêm o histórico da página. O salvamento usa a mesma revisão de disco que o canvas exibe e agora mostra a causa da falha quando a gravação é bloqueada.

- Removido o modo orbital. **Pontos** continua como padrão e ganhou uma distribuição mais ampla, rótulos laterais e referências tracejadas. **Universo 3D** é o novo nome da vista tridimensional.
- Os grafos reduzem recálculos simultâneos, reutilizam métricas de texto e limitam o trabalho à área visível quando possível. O painel MCP faz menos consultas em repouso e o histórico reduz leituras e varreduras de retenção durante lotes de operações.

## 0.7.0-test.11 — 2026-12-06

- Corrigidas as animações do grafo Espacial 3D no Windows. **Ativada** aplica a escolha do app, a câmera libera gestos interrompidos e **Animar criação** revela nós mesmo com a rotação desativada.

## 0.7.0-test.10 — 2026-12-06

- O grafo Espacial 3D aproxima Spaces grandes ao clicar, começa a girar após um segundo com o mouse parado no fundo e oferece **Animar criação**, que revela os objetos pela data em que foram criados.

## 0.7.0-test.9 — 2026-12-06

- O grafo Espacial 3D ganha variação de altura e distância, grupos aninhados em torno de cada Space pai e zoom suave pela roda e pelos botões.

## 0.7.0-test.8 — 2026-12-06

- Em **Espacial 3D**, clicar num Space ou em um dos seus blocos aproxima o grupo com uma animação. O grafo ocupa um disco inclinado mais horizontal, com anéis neutros e contraste por profundidade.

## 0.7.0-test.7 — 2026-12-06

- O grafo **Espacial 3D** recebe as coordenadas corretas do desktop, mantém os nós distribuídos e agrupa o desenho dos pontos para reduzir o custo da animação em telas de alta resolução.

## 0.7.0-test.6 — 2026-12-06

- O grafo ganhou o modo **Espacial 3D**, com grupos de Spaces calculados em Rust, blocos em profundidade, rotação, busca e captura PNG.
- A build reúne o grafo espacial e as ferramentas MCP da versão 0.7.0-test.5.

## 0.7.0-test.5 — 2026-12-06

- O MCP monta esquemas em lotes no canvas com setas, linhas, encaixe, distribuição, grupos e cópia de formato entre Spaces.
- As ferramentas MCP criam e editam os tipos nativos de bloco, incluindo código com linguagem, tópicos, tabelas, bases com registros e consultas, e imagens do acervo.

## 0.7.0-test.4 — 2026-12-06

- O MCP cria Bookmarks nativos por URL e salva a prévia quando ela está disponível.

## 0.7.0-test.3 — 2026-12-06

- O painel MCP mostra atividades recentes no topo e identifica o alvo, os campos gravados e os resultados de leitura quando disponíveis.
- A publicação portátil para Windows atualiza o servidor MCP apontado por um executável de caminho fixo.

## 0.7.0-test.2 — 2026-12-06

- O MCP pode criar e editar Spaces com o canvas aberto. O painel lateral ganhou uma visualização cronológica das operações MCP, com um indicador durante a atividade.
- A busca MCP aceita escopo e limite e retorna IDs dos blocos encontrados. A leitura de Spaces oferece uma resposta compacta com tipos, geometria e cores.
- Corrigida a renomeação de Spaces. O painel lateral mostra o título do Space atual e permite alterá-lo pelo ícone de lápis.
- O painel lateral permite criar um workspace em outra pasta, abrir um existente e alternar entre os workspaces registrados.
- Guias com banners mantêm os degradês estáveis durante o arrasto do canvas e atualizam a faixa conforme a área visível se aproxima da margem.
- O layout Rust do grafo reduz o trabalho de separar pontos e reutiliza o índice espacial da simulação orbital.

## 0.7.0-test.1 — 2026-12-04

- **Backup e restauração** nas configurações com múltiplos destinos, registro de execuções, pastas sincronizadas e envio autenticado e criptografado para Cloudflare R2.
- **Integração MCP** em executável STDIO separado para explorar Spaces e seus blocos e documentos, editar com autorização e revisão, exportar e importar.

## 0.5.7 — 2026-12-02

- O executável de distribuição usa o nome **Anvil Space.exe** em uma pasta própria da versão.
- No grafo **Pontos**, os nós ganham espaço para evitar sobreposição e as conexões deixam uma abertura ao passar por outros pontos.

## 0.5.5 — 2026-11-28

- **Pontos** também oferece Distância, Agrupamento e Repulsão. Ao arrastar, os nós conectados acompanham o movimento com atraso elástico e deslocam outros pontos ao esbarrar neles.

## 0.5.4 — 2026-11-28

- O novo ícone de bigorna aparece no Windows e nas Configurações, com a marca centralizada e o título em Bricolage Grotesque ExtraBold.
- A marca aparece como **Anvil Space**. As pastas padrão antigas continuam reconhecidas.
- No grafo **Pontos**, páginas com mais conteúdo e conexões têm nós maiores. A seleção é animada. Arrastar um nó aproxima vizinhos conectados e, ao soltar, o grupo volta suavemente ao layout circular.

## 0.5.3 — 2026-11-28

- O **Grafo do workspace** abre em **Pontos**, com páginas e conexões distribuídas em um círculo. O botão de visualização alterna com o modo **Orbital**, que exibe objetos e auras animadas. **Salvar grafo como PNG** captura a área visível no modo atual.

## 0.5.2 — 2026-11-28

- **Extensões locais** usam manifestos `plugin.json` com modelos internos de relógio e etiqueta. O app deixa de executar JavaScript dos workspaces. O relógio legado continua renderizando, e os dados dos demais blocos legados são preservados.
- **Abertura de workspaces** exige o seletor nativo para novas pastas e mantém acesso à pasta padrão e aos recentes registrados pelo aplicativo.

- **Idiomas e ortografia** adiciona seis idiomas de interface e configura dicionários Hunspell independentes. Notas, textos, títulos e tópicos têm correção offline, sugestões no clique direito e um dicionário pessoal por workspace. Os pacotes são baixados sob demanda a partir de um catálogo assinado com Ed25519 e só são instalados após conferir o SHA-256 do ZIP. Downloads públicos dependem da configuração da URL e da chave pública na build.

## 0.1.0

- Base do Tela com canvas infinito, boards aninhados, cards e documentos em Markdown, busca local e plugins carregados ao recarregar o app.
