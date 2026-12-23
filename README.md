<p align="center">
  <a href="https://anvilspace.app/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/readme/anvil-dark.png">
      <img src="docs/readme/anvil-light.png" width="392" alt="Anvil Space">
    </picture>
  </a>
</p>

<h3 align="center">An infinite canvas for your notes and ideas</h3>

<p align="center">Connect notes, images and tasks across nested boards. Your files stay on your computer in Markdown.</p>

<p align="center">
  <a href="https://anvilspace.app/download/"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/windows.svg">
    <img src="docs/readme/windows-light.svg" width="232" alt="Download for Windows · .exe · x64">
  </picture></a>
  <a href="https://github.com/Astrojorn/anvil-space-public/releases/download/linux-preview-0.7.4-1/Anvil-Space-0.7.4-Linux-Preview-x86_64.AppImage"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/appimage.svg">
    <img src="docs/readme/appimage-light.svg" width="232" alt="Download for Linux Preview · AppImage · x86-64">
  </picture></a>
  <a href="https://github.com/Astrojorn/anvil-space-public/releases/download/linux-preview-0.7.4-1/Anvil-Space-0.7.4-Linux-Preview-amd64.deb"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/deb.svg">
    <img src="docs/readme/deb-light.svg" width="232" alt="Download for Linux Preview · DEB · amd64">
  </picture></a>
</p>

[macOS Universal · experimental](https://github.com/Astrojorn/anvil-space-public/releases/tag/macos-experimental-0.7.4-1) — Intel and Apple Silicon. No Developer ID signature or notarization. Gatekeeper may prevent launch. Test with a copy of your workspace.
<p align="center">
  <a href="https://github.com/Astrojorn/anvil-space-public/releases"><img src="https://raw.githubusercontent.com/Astrojorn/anvil-space-public/readme-stats/badge.svg" width="244" alt="Latest stable version and total Windows and Linux downloads"></a>
</p>

<p align="center">
  <a href="README.pt-BR.md">Português do Brasil</a> · <a href="https://anvilspace.app/demo/">Try the demo</a> · <a href="https://anvilspace.app/recursos/">Explore all features</a> · <a href="https://github.com/Astrojorn/anvil-space-public/releases">All releases</a>
</p>

### A field atlas on an infinite canvas

Plan a trip with a map, a packing list and field notes side by side. Drag cards into place, draw connections and open a nested **Space** when a subject needs a board of its own.

![Field atlas with a mountain panorama, a checklist, journal entries and shortcuts to three Spaces](docs/readme/atlas-en.webp)

### Keep your place with stacked tabs

Group the atlas and journal in one tab. Select the number to see both Spaces, or click the stack name to return to the last one you visited. In the journal, fold a section of the outline to focus on the next outing.

![The open tab stack lists Atlas and Journal above an outline and three tasks](docs/readme/journal-en.webp)

### One database, three views

Enter the expedition tasks in a **table**, drag them across a **Kanban** board as you finish them, or browse their cover images in a **gallery**. Each view uses the same records. Filter by status to see what still needs packing.

![Kanban board with two tasks to do and the maps already gathered](docs/readme/database-en.webp)

### Draw the route on a photo

Trace the trail across a landscape and add a note about the next stretch. Use a frame to keep the photo, drawings and notes together when you move them around the canvas.

![A white route arrow crosses a valley above a note about the mountain trail](docs/readme/routes-en.webp)

### Follow connections in 3D

Switch to the **workspace graph** to see how the journal, routes and tasks connect to the atlas. Rotate the view and double-click an object to find it on the canvas. The desktop graph works offline.

![The 3D graph connects the atlas to the journal, routes, tasks, database and inbox](docs/readme/graph-en.webp)

### Your files and your workspace

Anvil Space saves notes as readable Markdown files on your computer. You can work offline without an account. Search across Spaces, customize the palette, or export your theme as JSON. You can also back up the workspace to a local folder or Cloudflare R2 and give an AI client read-only access through MCP.

[Back up your workspace or connect an MCP client](docs/backup-mcp.md) · [Anvil Mods](SPEC.md#7-anvil-mods-reload-to-apply-changes) · [View the desktop app](docs/screenshot.png)

[Download for Windows](https://github.com/Astrojorn/anvil-space-public/releases/latest) · [Linux Preview installation](docs/linux-preview.md) · [Send feedback](https://github.com/Astrojorn/anvil-space-public/issues/new/choose) · [Contribute](CONTRIBUTING.md)

<details>
<summary><strong>Development, Anvil Mods and tests</strong></summary>

Anvil Space is a desktop app built with Rust and Tauri 2.

- [Changelog](CHANGELOG.md)
- [App versioning](docs/development.md#app-versioning)
- [Specification](SPEC.md)
- [Backlog and roadmap](SPEC.md#10-backlog-and-roadmap)
- [Development and testing guide](docs/development.md)

## Run on Windows

Install [Rust](https://rustup.rs) with the MSVC toolchain, Microsoft C++ Build Tools with the **Desktop development with C++** workload, and the WebView2 runtime. [Tauri 2 prerequisites for Windows](https://v2.tauri.app/start/prerequisites/#windows)

Open a regular PowerShell window in the source directory containing `Cargo.toml` and `src-tauri/`. If you're in the parent directory, run `Set-Location .\tela`. Running Anvil Space as an administrator can interfere with shortcuts from other apps running with regular privileges. [Windows privilege isolation](https://learn.microsoft.com/en-us/windows/security/threat-protection/security-policy-settings/user-account-control-allow-uiaccess-applications-to-prompt-for-elevation-without-using-the-secure-desktop)

```powershell
cargo install tauri-cli --version '^2' --locked
cargo tauri dev
```

Install the CLI once. During development, press `Ctrl+R` in Anvil Space to reload the interface and plugins. If a Rust or Tauri configuration change hasn't taken effect, press `Ctrl+C` in PowerShell and run `cargo tauri dev` again.

On new installations, the default workspace is in `Documentos/Anvil Space` (the Windows Documents folder). The app remembers the previous workspace and recognizes the older default folders `Documentos/Anvi Space` and `Documentos/Tela`. To use a different location, choose **Workspace → Open folder…**. To pan, hold the right mouse button and drag the background.

Double-click a Space card to open its board in another tab. The app saves the tab session in the workspace and restores the last active tab at 100% zoom. It places the banner at the top when one exists or centers the densest group of cards. To customize a Space card's border, select the card and click **Border** in the floating toolbar.

Drag a card onto a Space card or choose **Move to folder…** from the card menu. Use `Ctrl+X`, `Ctrl+C`, and `Ctrl+V` to cut, copy, and paste between boards. Copying a Space card creates a shortcut to the same destination. Type `[[Nome da pasta]]`, replacing the example name with a Space name, to create a clickable link.

Open **Workspace objects** from the Workspace menu to find active cards. Use the **Trash** tab to restore items or permanently delete them.

Select a **Frame** and use the size and alignment commands in the selection toolbar to adjust its title. For a loaded Bookmark, choose **Convert → Button-mark** to show the site's icon and title. Use the same menu to switch back to a full preview.

Click **Image** in the sidebar or press **I** to open the image library. Choose a thumbnail to reuse an image, or select **Upload image** to import a file. The image card appears in the center of the visible canvas.

### Databases and queries on the canvas

Open **More** in the sidebar, select **Database**, and click the canvas. Use **Add property** in the table header to create a column and **New record** to add a row. Click a cell to edit it. Press **Enter** to save or **Esc** to cancel a text edit. The icon next to a record name opens its details within the card.

In a select cell, type a label and press **Enter** to create it. Use the arrow next to an option to change its color or open **Edit property**. Property creation and editing have floating controls. In **Configure view**, set filters, sorting, and visible columns or choose **Board** to organize records by a property.

Drag a divider in the table header to resize a column. **Auto-expand** is enabled by default in the card's upper-right corner. When the growing database meets another card, it stops and shows a conflict indicator. Expansion resumes once there is room.

To bring data from multiple databases together, choose **Reuse property** when adding a column and use that property as the source for a **Data query**. To link specific items, create a **Relation** column, select the destination database, and link the records. A **Rollup** column can show related values, counts, sums, or averages. The app stores the data in the workspace's Markdown files.

The **Workspace graph** button between the Workspace menu and the tabs switches between the graph and the canvas. Double-click a page node to open it. In the 3D view, double-click an object to locate it. The desktop view works offline and uses the Anvil Space Rust core. [Redstone Graph View](https://github.com/Astrojorn/redstone-graph-view)

Run `cargo tauri build --bundles nsis --ci -- --locked` to build the Windows x64 NSIS installer. It includes both the desktop app and the MCP server. The installer is generated in `target/release/bundle/nsis/`. See [Windows releases and updates](docs/development.md#windows-releases-and-updates) for signing instructions.

On Linux, install the platform dependencies and build Linux packages instead of NSIS. [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/)

## Build on macOS

Install the Xcode Command Line Tools (`xcode-select --install`) and [Rust](https://rustup.rs). [Tauri 2 prerequisites for macOS](https://v2.tauri.app/start/prerequisites/#macos)

Install the Tauri CLI once, then build the app and DMG installer:

```bash
cargo install tauri-cli --version '^2' --locked
cargo tauri build --bundles app,dmg -- --locked
```

Run `cargo tauri dev` during development. The build creates `target/release/bundle/macos/Anvil Space.app` and a DMG installer in `target/release/bundle/dmg/`. The app bundle includes both the desktop app and the MCP server.

### Universal build for Apple Silicon and Intel

The command above builds for the host architecture. Universal builds require the [Tauri fix for multiple executables](https://github.com/tauri-apps/tauri/pull/16470). CLI 2.13.1 does not include it. To test a pinned experimental CLI without replacing your installed CLI, run the following from the repository root

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
cargo install --locked --git https://github.com/tauri-apps/tauri \
  --rev 77f29fef14494f67ea9050cf93b0c18fd39f40e0 --root "$PWD/target/mac-cli" tauri-cli
"$PWD/target/mac-cli/bin/cargo-tauri" tauri build --ci --target universal-apple-darwin --bundles app,dmg -- --locked
bundle=target/universal-apple-darwin/release/bundle
bin="$bundle/macos/Anvil Space.app/Contents/MacOS"
lipo "$bin/Anvil Space" -verify_arch arm64 x86_64
lipo "$bin/anvil-space-mcp" -verify_arch arm64 x86_64
ls "$bundle"/dmg/*.dmg
```

Outputs are under `target/universal-apple-darwin/release/bundle/macos/Anvil Space.app` and `target/universal-apple-darwin/release/bundle/dmg/`. The lipo checks verify architecture slices. Test execution on each type of Mac separately. After copying the app to Applications, enable MCP for the intended workspace and configure the client to run `/Applications/Anvil Space.app/Contents/MacOS/anvil-space-mcp` over stdio with `--workspace` followed by the absolute path of the existing workspace.

Local builds may have an ad hoc signature. Before distribution, sign nested executables, the app and the DMG with Developer ID Application, enable hardened runtime, notarize and staple the ticket to the DMG. See the [Tauri signing guide](https://v2.tauri.app/distribute/sign/macos/). Before testing recording, configure the `NSMicrophoneUsageDescription` purpose string in `Info.plist` and the `com.apple.security.device.audio-input` entitlement for the hardened app. Test both granting and denying microphone access.

## Browser mode for interface development

```powershell
python -m http.server 8000 --bind 127.0.0.1 --directory ui
```

Open [localhost:8000](http://localhost:8000). On Linux and macOS, use `python3` if that is the executable name. Browser mode uses a virtual disk in `localStorage`.

## Anvil Mods

Anvil Mods are third-party plugins for the canvas.

```
<workspace>/plugins/meu-plugin/plugin.json
```

Copy `plugins-example/exemplo-relogio/` into `plugins/` and reload. **Settings → Anvil Mods** lists enabled, disabled, and legacy extensions. A manifest can configure a clock or a text label. Legacy `plugin.js` files stay in the workspace and require migration to a declarative format. See the [Anvil Mods specification](SPEC.md#7-anvil-mods-reload-to-apply-changes).

Use **Settings → Appearance → Export theme** to share the active palette as JSON. **Import theme** adds and applies a separate copy.

## Tests

```bash
cargo test -p tela-core --locked
node tests/format.test.mjs
```

The [development guide](docs/development.md#interface-tests) explains how to run the interface and color tests with Playwright's Chromium.

</details>

[Code signing policy](docs/code-signing.md) · [Application privacy notice](docs/privacy.md) · [MIT](LICENSE)
