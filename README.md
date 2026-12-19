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
  <a href="https://anvilspace.app/download/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/readme/windows.svg">
      <img src="docs/readme/windows-light.svg" width="252" alt="Download Anvil Space for Windows x64 (.exe)">
    </picture>
  </a>
</p>
<p align="center">
  <a href="https://github.com/Astrojorn/anvil-space-public/releases/latest"><img src="https://raw.githubusercontent.com/Astrojorn/anvil-space-public/readme-stats/badge.svg" width="244" alt="Latest version and Windows installer downloads"></a>
</p>

<p align="center">
  <a href="#english">English</a> · <a href="#português-do-brasil">Português do Brasil</a> · <a href="https://github.com/Astrojorn/anvil-space-public/releases">All releases</a>
</p>

![Anvil Space canvas](docs/screenshot.png)

## English

A **local-first** infinite canvas for notes, tasks, text, images, documents, frames, drawings, and arrows. Nest boards inside each other to organize your work. Anvil Space saves everything in readable **`.md`** files on your machine and requires neither an account nor cloud storage. It's a lightweight Rust and Tauri 2 desktop app released under the MIT license.

[Download for Windows](https://github.com/Astrojorn/anvil-space-public/releases/latest) · [Send feedback](https://github.com/Astrojorn/anvil-space-public/issues/new/choose) · [Contribute](CONTRIBUTING.md)

[Code signing policy](docs/code-signing.md) · [Application privacy notice](docs/privacy.md)

- [Changelog](CHANGELOG.md)
- [App versioning](docs/development.md#app-versioning)
- [Specification](SPEC.md)
- [Backlog and roadmap](SPEC.md#10-backlog-and-roadmap)
- [Development and testing guide](docs/development.md)

## Backups and MCP

See the [backup, restore, and MCP guide](docs/backup-mcp.md) to configure backup destinations, Cloudflare R2, and AI clients.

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

On Linux and macOS, the Cargo commands are the same after installing the platform dependencies. [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/)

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

## License

MIT. See [`LICENSE`](LICENSE).

---

## Português do Brasil

Canvas infinito **local-first**: notas, tarefas, textos, imagens, documentos, quadros, desenhos e setas,
com **boards dentro de boards** (pastas). Tudo é salvo em arquivos **`.md`** legíveis na sua máquina —
sem conta, sem nuvem. App desktop leve (Rust + Tauri 2). Código aberto (MIT).

![Canvas do Anvil Space](docs/screenshot.png)

[Baixar para Windows](https://github.com/Astrojorn/anvil-space-public/releases/latest) · [Enviar feedback](https://github.com/Astrojorn/anvil-space-public/issues/new/choose) · [Contribuir](CONTRIBUTING.md)

[Política de assinatura](docs/code-signing.md) · [Aviso de privacidade](docs/privacy.md)

- [Atualizações do projeto](CHANGELOG.md)
- [Como numerar versões](docs/development.md#versões-do-app)
- [Especificação](SPEC.md)
- [Backlog e roadmap](SPEC.md#10-backlog-e-roadmap)
- [Guia de desenvolvimento e testes](docs/development.md)

## Backup e integração MCP

Veja o [guia de backup, restauração e MCP](docs/backup-mcp.md) para configurar os destinos, o R2 e os clientes de IA.

## Rodar no Windows

Instale [Rust](https://rustup.rs) com a toolchain MSVC, o Microsoft C++ Build Tools com o workload **Desenvolvimento para desktop com C++** e o runtime WebView2. As instruções de instalação estão no [guia de pré-requisitos do Tauri 2](https://v2.tauri.app/start/prerequisites/#windows).

Abra o PowerShell sem privilégios de administrador, na pasta do código que contém `Cargo.toml` e `src-tauri/`. Se o terminal estiver na pasta pai, entre com `Set-Location .\tela`. Rodar o Anvil Space como administrador pode interferir em atalhos de outros apps abertos com permissões comuns. [Isolamento de privilégios no Windows](https://learn.microsoft.com/en-us/windows/security/threat-protection/security-policy-settings/user-account-control-allow-uiaccess-applications-to-prompt-for-elevation-without-using-the-secure-desktop)

```powershell
cargo install tauri-cli --version '^2' --locked
cargo tauri dev
```

Instale o CLI uma vez. Durante o desenvolvimento, use `Ctrl+R` na janela do Anvil Space para recarregar a interface e os plugins. Se uma alteração em Rust ou nas configurações do Tauri ainda não tiver entrado em vigor, pare o processo com `Ctrl+C` no PowerShell e rode `cargo tauri dev` novamente.

Em instalações novas, o workspace padrão fica em `Documentos/Anvil Space`. O app continua abrindo o workspace anterior e reconhece as pastas padrão antigas `Documentos/Anvi Space` e `Documentos/Tela`. Você pode abrir outra pasta pelo menu **Workspace → Abrir pasta…**. Para mover o canvas, segure o botão direito e arraste o fundo do board.

Dê dois cliques num card de pasta para abrir o board em outra aba. O Anvil Space salva a sessão no workspace e retoma a última aba ativa em 100%, com o banner no topo ou a região com mais cards centralizada. Para personalizar a borda de uma pasta, selecione o card e clique em **Borda** na barra flutuante.

Arraste um card para dentro de uma pasta ou use **Mover para pasta…** no menu do card. Use `Ctrl+X`, `Ctrl+C` e `Ctrl+V` para recortar, copiar e colar entre boards. Uma cópia de um ícone de pasta funciona como atalho para a mesma pasta. Escreva `[[Nome da pasta]]` para criar um link clicável.

Abra **Objetos do workspace** no menu Workspace para encontrar os cards ativos. Na aba **Lixeira**, você pode restaurar itens excluídos ou excluí-los definitivamente.

Selecione um **Quadro** e use os botões de tamanho e alinhamento da barra de seleção para ajustar o título. No menu **Converter** de um Bookmark carregado, escolha **Button-mark** para exibir apenas o ícone do site e o título. Use o mesmo menu para recuperar a prévia completa.

Clique em **Imagem** na barra lateral ou pressione **I** para abrir o acervo. Escolha uma miniatura para inserir a imagem na página atual ou use **Enviar imagem** para importar um arquivo. O card aparece no centro da área visível.

### Bases e consultas no canvas

No menu **Mais** da barra lateral, escolha **Base de dados** e clique no canvas. Use **Adicionar propriedade** no cabeçalho da tabela para criar colunas e **Novo registro** para começar uma linha. Clique numa célula para editar. Use **Enter** para confirmar ou **Esc** para cancelar a edição de texto. O ícone ao lado do nome abre a ficha do registro dentro do card.

Em uma célula de seleção, digite e pressione **Enter** para criar a etiqueta. Na seta ao lado da opção você pode mudar a cor ou abrir **Editar propriedade**. A criação e a edição de propriedades usam uma janela flutuante. Em **Configurar visualização**, use o painel do card para salvar filtros, ordenação e colunas visíveis, ou escolha **Quadro** para organizar registros por uma propriedade.

Arraste a divisória no cabeçalho da tabela para ajustar uma coluna. A **Expansão automática** vem ligada no canto superior direito do card. Se o crescimento encontrar outro card, ele para no contato e sinaliza o conflito. A expansão é retomada quando o espaço fica livre.

Para reunir bases, use **Reutilizar propriedade** ao adicionar uma coluna e escolha essa propriedade como origem de uma **Consulta de dados**. Para relacionar itens específicos, crie uma coluna **Relação**, escolha a base de destino e vincule os registros. Uma coluna **Resumo** pode mostrar valores, contagens, somas ou médias desses registros. Os dados são gravados nos arquivos Markdown do workspace.

O ícone **Grafo do workspace**, entre o menu Workspace e as abas, alterna a visualização do grafo e o canvas. No grafo, dê dois cliques num círculo para abrir a pasta ou num losango para localizar o objeto. A visualização desktop roda offline e usa o núcleo Rust do Anvil Space. [Redstone Graph View](https://github.com/Astrojorn/redstone-graph-view)

Para gerar o instalador NSIS para Windows x64, execute `cargo tauri build --bundles nsis --ci -- --locked`. O instalador inclui o desktop e o MCP. A saída fica em `target/release/bundle/nsis/`. Veja [publicação e atualizações no Windows](docs/development.md#publicação-e-atualizações-no-windows) para gerar um pacote assinado.

No Linux e no macOS, os comandos Cargo são os mesmos após instalar as dependências da plataforma. [Pré-requisitos do Tauri 2](https://v2.tauri.app/start/prerequisites/)

## Sem compilar (modo navegador, para desenvolver a interface)

```powershell
python -m http.server 8000 --bind 127.0.0.1 --directory ui
```

Abra [localhost:8000](http://localhost:8000). No Linux e no macOS, use `python3` se o executável se chamar assim. O modo navegador usa um disco virtual em `localStorage`.

## Anvil Mods

Anvil Mods são plugins de terceiros para o canvas.

```
<workspace>/plugins/meu-plugin/plugin.json
```
Copie `plugins-example/exemplo-relogio/` para `plugins/` e recarregue. **Configurações → Anvil Mods** mostra extensões ativas, desativadas ou legadas. O manifesto pode configurar um relógio ou uma etiqueta de texto. Arquivos `plugin.js` antigos ficam no workspace e precisam ser migrados para um modelo declarativo. Veja a [especificação de Anvil Mods](SPEC.md#7-anvil-mods-atualizar--recarregar).

Em **Configurações → Aparência**, use **Exportar tema** para compartilhar a paleta ativa em JSON. **Importar tema** adiciona e aplica uma cópia independente.

## Testes

```bash
cargo test -p tela-core --locked
node tests/format.test.mjs
```

O [guia de desenvolvimento](docs/development.md#testes-de-interface) mostra como rodar os testes de interface e de cores com o Chromium do Playwright.

## Licença

MIT — veja [`LICENSE`](LICENSE).
