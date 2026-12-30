# Development

[English](#english) · [Português do Brasil](#português-do-brasil)

## English

For Linux packaging and native smoke tests, see [Linux Preview](linux-preview.md).

Run the commands in the directory containing `Cargo.toml`. The [README](../README.md) describes the installation of Tauri CLI and the mode of development in Windows.

## Quick checks

```sh
cargo test -p tela-core -p tela-format --locked
node tests/format.test.mjs
node --test tests/layout.test.mjs
```

For optimized desktop integration tests, use `cargo test --locked --profile release-test -p tela --test offline --test spell_limits`. This isolates the test artifacts and uses a single panic strategy for the test harness and native libraries. The distribution profile still aborts on panic.

Use `cargo check -p tela --locked` when changing the desktop shell. This command requires the [native dependencies of the Tauri](https://v2.tauri.app/start/prerequisites/) of the platform. The Rust core can be tested on its own.

## Canvas and graph performance

The **3D Universe** mode uses the same data from the local graph. The Rust calculates the distribution by branch and the positions of the blocks in three axes. WebView receives the coordinates in a call and projects the map in Canvas. The camera, focus and drawing update without new IPC calls. The overview samples up to 4,500 nodes and 5,200 edges of the graph and includes the search results and the selection connections according to the context.

The visual reference is [SelfLore 3D map](https://github.com/lak7/selflore/blob/main/web/graph3d.js). The layout of Anvil Space is based on the hierarchy of Spaces and the relationship of each block with its Space.

The band of the banner covers the visible area plus a margin of 192 px per side. During the pan, its gradients maintain the coordinates of the canvas. The clipping only changes when the camera approaches the margin limit, the scale changes or the width of the window changes. The range of the infinite divider follows the window with its own values.

In Edge headless, a synthetic drag scenario with an animated WebP, 32 bookmarks and a divider updated the clipping of the banner 3 times over 90 frames, down from 90 updates. The p95 of the interval between frames was around 5.7 ms in both cases. This measurement covers three levels of zoom and horizontal coverage of the banner and the divider. The fluidity in the native window with the real workspace is still to be measured.

In Point mode, Rust uses a grid to separate nodes. WebView reuses the drawing layer when moving the camera and consults the visible cells when reconstructing it after zooming or shifting. In the 3D Universe, WebView groups the design by depth range, consults a screen grid to identify the point under the mouse and only orders dates when starting **Animate creation**.

The graph maintains a workspace reading in progress at a time and discards replaced requests before the I/O. The historical MCP consults the cursor less frequently at rest, reads the event files with a single passage size limit and checks the retention at intervals during batches of operations.

## JavaScript type checking

Run the commands below at the project root:

```sh
npm ci --ignore-scripts
npm run typecheck
```

The CI verifies `format.js` and `layout.js` with `// @ts-check`, JSDoc and strict checking. The npm installs the compiler only for development, and `tsc --noEmit` does not generate files. The app and demo continue to serve the original JavaScript modules.

To expand the coverage, add `// @ts-check` to the module and register it in `files` in `tsconfig.json`. Import the types shared with JSDoc and maintain the validations of files and external data in runtime.

## Page codec and WebAssembly

`crates/tela-format` reads the structure of `board.md` and assembles the output Markdown. The native graph uses the same structural reader. The `ui/js/core/format.js` module maintains the conversion of values, legacy data, ID generation and dates and the synchronous API. The desktop interface continues with the JavaScript codec. The fit of the canvas also remains in JavaScript.

To generate the module and test the parity in the root of the app:

```powershell
rustup target add wasm32-unknown-unknown
cargo install --locked --version 0.2.130 --root target/wasm-tools wasm-bindgen-cli
node scripts/build-board-wasm.mjs
node --test tests/board-wasm.test.mjs
```

The test uses the real artifact of `target/board-wasm` and verifies serialization byte for byte, reading, line intervals and recovery by JavaScript codec. The desktop compiler uses the Rust crate without the feature `wasm`. The files generated for the demo are out of `ui/`.

In the `site sigmaboard` directory, run `node preparar-demo.mjs --wasm`. Open `/demo/app/?codec=wasm` by the local server. The standard demo mode uses JavaScript. If the module load fails, the experimental variant also continues with JavaScript. The `data-board-codec` attribute of the `html` element informs the activated codec.

In the first local measurement, with 80 samples after warm-up in Chromium, a synthetic board of 5,000 cards (938 kB) had p95 reading of 21.2 ms in JavaScript and 27.1 ms with WebAssembly. The p95 of writing was 16.6 ms and 20.8 ms. These measures include the bridge and the preparation of JavaScript objects. In Node, the reinsertion of a contiguous column of 2,000 cards fell from 9.76 ms to 0.49 ms in p95 by eliminating already outdated blockers. This second measure covers the fit function, without rendering or mouse events.

## Interface tests

The CI uses Python 3.13. In PowerShell, run the commands below to install test dependencies and run the suite.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r tests/requirements.txt
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path (Get-Location).Path 'target/playwright'
.\.venv\Scripts\python.exe -m playwright install chromium
.\.venv\Scripts\python.exe tests/e2e.py
.\.venv\Scripts\python.exe tests/visual.py
```

In Linux or macOS, use the virtual environment executables in `.venv/bin/`.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r tests/requirements.txt
export PLAYWRIGHT_BROWSERS_PATH="$PWD/target/playwright"
.venv/bin/python -m playwright install chromium
.venv/bin/python tests/e2e.py
.venv/bin/python tests/visual.py
```

In Linux, include `--with-deps` in `playwright install chromium` if you need to install the system libraries. The suite opens an isolated Chromium, serves the `ui/` files by Playwright and uses only the virtual disk of the browser.

The visual test compares colors with [the capture of the README](screenshot.png). The generated images are in `tests/screenshots/`. You can define `TELA_SHOTS` to change the folder and `TELA_CHROMIUM_EXECUTABLE` to test with another Chromium or Chrome executable.

## Testing in the native window

For interaction changes, run `cargo tauri dev` and repeat the affected flow in a test workspace. Check the combinations of mouse, shortcuts and focus on the window itself. For example, drag the background with the right button and then confirm that the left still selects and moves cards. When testing persistence, reload the window and check if the board reopened with the expected data.

## Git and CI

The [CI workflow](../.github/workflows/ci.yml) runs the Rust, Markdown and browser tests on Windows and Linux in pushes and pull requests. In Windows it also checks the compilation of the shell Tauri with `cargo check`. Register visible changes in [changelog](../CHANGELOG.md) along with the code.

## Rust Review Pilot

On December 11, 2026, the persistence and backup review applied the BeautifulRust script and used Clippy in advisory mode. The test of a ZIP without `board.md` reproduced a destination error before the package validation. The correction checks the mandatory files before creating the temporary folder. The same test passed after the change, together with the tests of backup and restoration.

The rust-analyzer-mcp 0.4.0 was executed by STDIO with the root of this repository, the feature `tauri/custom-protocol` and only the definition queries and references. In a startup of the pilot in Windows, the first definition was obtained in 17.1 s. The queries located the implementation of `backup::restore` in `tela-core` and its callers in Tauri and MCP of Anvil. This time includes the initialization of the analysis.

Use BeautifulRust as a complementary script in critical reviews and rust-analyzer-mcp on demand to follow symbols across crates. Both are development tools and remain out of the executable. Clippy pointed out preexisting warnings and the formatting verification passed on the changed file.

## Object organization

Validates the transfers with two boards, a nested folder and a document or image. Check out **Mover for paste...**, drag to the paste, `Ctrl+X` and `Ctrl+V`. Impress a folder icon, move the original folder and confirm that the shortcut continues to open the same board by ID.

In **Workspace → Lixeira**, it provides the restoration after recharge and confirmation of definitive exclusion. The inputs are in `.trash/objetos_*`. The permanent removal in the shell only accepts immediate entries from this directory. The `ui/js/core/objects.js` module serializes navigation operations and reverses the steps completed if a writing or path change fails.

## Workspace graph

Rust reads and relates nodes in `crates/tela-core/src/graph.rs`. This module calculates Points, and `graph_spatial.rs` calculates 3D Universe. The `workspace_graph` command executes in a work thread. WebView uses Canvas to design both modes. Rode `cargo test -p tela-core graph --locked` to validate the index and layout. In the native app, check the mode change, the search, the local filter and the double-click opening.

In a dense point graph, drag one node towards another and check the reaction of the neighbors, the lines and the double click after release. In the 3D Universe, it tests the approximation, rotation and chronological revelation with the option **System** in the two states of the Windows motion preference.

## Emoji catalog

The selector reads `ui/data/emoji-catalog.json` locally. The catalogue contains fully qualified sequences after Emoji 18.0, after the names after and terms after the Portuguese annotation after the CLDR 49. [Unicode after after after 18.0](https://www.unicode.org/Public/18.0.0/emoji/emoji-test.txt) · [CLDR 49](https://github.com/unicode-org/cldr-json/tree/49.0.0) · [Unicode licence](../ui/data/LICENSE-UNICODE.txt)

To regenerate the file, download the three data files and run the generator with the derived annotations before regular annotations.

```sh
python scripts/build_emoji_catalog.py emoji-test.txt annotations-derived-pt.json annotations-pt.json
```

The source files are [emoji-test.txt](https://www.unicode.org/Public/18.0.0/emoji/emoji-test.txt), [derived annotations](https://raw.githubusercontent.com/unicode-org/cldr-json/49.0.0/cldr-json/cldr-annotations-derived-full/annotationsDerived/pt/annotations.json) and [regular annotations ](https://raw.githubusercontent.com/unicode-org/cldr-json/49.0.0/cldr-json/cldr-annotations-full/annotations/pt/annotations.json).

## Import and export performance

- Use a test workspace with a simple page, a tree with dozens of sister pages out of selection and another with many daughter pages, documents and media. Compare the same selection before and after, with the same disk and data.
- Record the duration between click and confirm, the largest interval between frames during processing and how many files the stream read or recorded. In Chromium tools, tasks above 50 ms help to locate blockages. Separate the CPU time from the waiting time for the native dialogue or the disk.
- Confirm the round trip of an old code and a new one. Test the collage and the code file, interruption during preparation, a recording failure and retrieval when reopening. Check internal links, groups, documents and media in the destination.
- The UI maintains a textual history of up to 256 KiB. The v1 format limits the expanded content to 48 MiB, the tablet to 32 MiB and the amount to 1,500 entries. Check the limit during reading and decompression. Use the ZIP for larger packages.
- The interface test covers transfer and clipping PNG. The export tests of the Rust core check the writing of the ZIP. Check responsiveness also on desktop WebView2.

## Checking borders, lists, and formatting

- Use **Borda** in Rectângulo and Quota Block. Check samples of the theme, recent colors, personalized HEX and color removal. Validates the thickness of 3 px of the transparent rectangle.
- In Note and Text, use `1. `, `- ` and `[]`. Press Enter to continue and delete an item at the beginning or in the middle to check the renumbering and the cursor. Check the Markdown saved and undo it.
- Select a model in **Copy** format, change tab and click on the destination. Check the Size, Colors and Both modes and cancellation with Esc.

## App versioning

The desktop version is the `version` field in [`src-tauri/Cargo.toml`](../src-tauri/Cargo.toml). Tauri uses it in the build, installers, and **Settings → Workspace**.

- **Patch** (`0.2.1`) for fixes and small adjustments.
- **Minor** (`0.3.0`) for new features that preserve the ability to read existing data.
- **Major** (`1.0.0`) to mark the stable app. After the first stable release, increment the first number for a breaking change.

Update the field and run `cargo build --release -p tela` to refresh `Cargo.lock`. Record the release in the changelog. The Cargo target produces `anvil-space.exe` on Windows. The distribution copy and the binary packaged by Tauri use the name `Anvil Space.exe`.

## Spelling and the catalog

Windows, Linux and macOS use the same five archives under src-tauri/dictionaries. The desktop executable embeds the files and payload.json at compile time. Only active dictionaries are verified and loaded. The default is pt-BR. Existing local packs and removal records take precedence. Users can disable built-in languages. No network, signing key or writable installation directory is required.

Run `python scripts/check-offline.py --run "<desktop executable>"` on each packaged desktop. The check compares the five embedded ZIPs with their source hashes and exercises the parser without opening a workspace. On Linux use `--launcher` with the extracted AppRun and pass the executable under usr/bin for byte verification. On macOS inspect both slices with lipo and run the universal binary on the host architecture. Verify the DMG against the original app before distribution.

The parser child has five seconds of CPU time to load a dictionary. On Windows, a Job Object limits user CPU time and committed memory. A second monitor samples process user time every 25 ms during parsing. The worker checks the budget again before sending Ready, then keeps the 256 MiB memory limit for queries. The spell_limits test checks the terminated process's CPU time and exit code under Windows. Linux and macOS sample the virtual mappings before reading the dictionary and allow up to 256 MiB of additional address space. A stricter inherited limit still applies. On macOS, keep the libmalloc settings in the worker launcher and scripts/check-offline.py in sync. Only the child uses compact allocation to avoid large virtual reservations.

When updating, check the upstream revision and hashes in sources.json, replace the matching archives and payload, update src-tauri/src/offline.rs and regenerate ui/dictionary-notices.txt from the LICENSE entries in filename order. Run cargo test --locked -p tela --test offline and verify all five languages in the packaged app on each target. Online updates are optional and separate.

The test package lives in `crates/tela-core/tests/fixtures/spell/`. The catalog uses `versao: 1` and a `pacotes` array. Each package includes `id`, `nome`, `versao`, an HTTPS `url`, the final ZIP's `sha256`, `tamanho` in bytes, and `licenca`.

1. Generate an Ed25519 key offline with `openssl genpkey -algorithm ED25519 -out chave.pem`. Keep the private key off the repository, hosting service, and build machine.
2. Run `node scripts/sign-spell-catalog.mjs chave.pem catalogo.json catalogo-assinado.json` in the signing environment. The script prints the public key in Base64.
3. Publish the signed envelope and ZIPs at direct HTTPS URLs. In the build environment, set `ANVI_SPELL_CATALOG_URL` to the envelope URL and `ANVI_SPELL_CATALOG_ED25519_PUBLIC_KEY` to that public key.

Both values are required for downloads. Installed dictionaries keep working without them. To rotate the key, release an app version containing the new key. Rust tests cover valid and invalid signatures and run ZIP downloads against localhost.

Translations live in `ui/js/i18n-catalog.js`. Use `t(...)` for static interface text and preserve user input. Each entry lists Portuguese, English, Spanish, French, Simplified Chinese, and Russian in that order.

## Portable Windows releases

Run `.\scripts\release-windows.ps1` in PowerShell to build and place the executables alongside the checkout. The script installs the launcher once at `Anvil Space MCP\anvil-space-mcp.exe` and updates the version it starts. Keep that command path and the workspace arguments in MCP clients.

The launcher selects a version when a STDIO connection opens. Restart the MCP client to upgrade an already open connection. The previous version stays on disk while it might still be in use.

## Windows releases and updates

The Windows installer uses NSIS and installs per user. Run `cargo tauri build --bundles nsis --ci -- --locked` to generate it in `target/release/bundle/nsis/`. The app keeps the `dev.tela.app` identifier. Launch the installer to switch from a portable copy to an installed edition. The workspace stays in its existing folder.

The installed app and MCP server share one directory. The MCP command copied in Settings refers to that installation. If the installed server is running, disconnect its MCP clients before updating or uninstalling. Reconnect after the update.

### Prepare the repository and update channel

1. Review the files and history before publishing. Connect the checkout to the official repository and configure the `windows-release` GitHub environment.
2. Generate a Tauri **updater signing key** with `cargo tauri signer generate --write-keys <caminho-fora-do-repositório>` and keep a recovery copy. Set the public key as the environment variable `ANVIL_UPDATER_PUBLIC_KEY`. Store the private key and password in the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets. Use the same key for every release on the channel. The spelling catalog uses a separate key.
3. Configure the Authenticode provider before public release. When `ANVIL_WINDOWS_SIGN_COMMAND` contains a signing command with Tauri's `%1` file placeholder, the script requires a valid signature on the app, MCP server, and installer. Keep the provider credential in the release environment.
4. Update the Cargo version, lockfile, and changelog. Push the corresponding stable tag from the default branch, such as `v0.7.0`. The workflow runs tests and creates a **draft** GitHub Release with the installer, updater signature, `latest.json`, and `SHA256SUMS.txt`. Review the draft and publish the stable release after testing.

To generate the same artifacts locally, set the signing variables and run the PowerShell script with a new output directory:

```powershell
./scripts/build-windows-release.ps1 -OutputDirectory target/release-windows-test -UpdateEndpoint 'https://<servidor>/latest.json' -ReleaseBaseUrl 'https://<servidor>/artefatos'
```

The official channel checks GitHub Releases for the version. The updater uses HTTPS and requires a valid signature that matches the version in the manifest. A private repository needs a separate public endpoint for the files users download. In **Settings → About**, review the notes and choose **Download and restart**. Test the chain with two signed test builds and a disposable workspace. Cover open tabs, a rejected save, and a connected MCP client. Update the website installer link when the stable release is published.

---

## Português do Brasil

Consulte a [prévia para Linux](linux-preview.md#português-do-brasil) para gerar pacotes e testar o aplicativo nativo.

# Desenvolvimento

Rode os comandos na pasta que contém `Cargo.toml`. O [README](../README.md) descreve a instalação do Tauri CLI e o modo de desenvolvimento no Windows.

## Verificações rápidas

```sh
cargo test -p tela-core -p tela-format --locked
node tests/format.test.mjs
node --test tests/layout.test.mjs
```

Para os testes de integração otimizados do desktop, execute `cargo test --locked --profile release-test -p tela --test offline --test spell_limits`. O perfil isola os artefatos de teste e usa a mesma estratégia de pânico nos testes e nas bibliotecas nativas. A distribuição continua encerrando o processo em caso de pânico.

Use `cargo check -p tela --locked` ao alterar o shell desktop. Esse comando requer as [dependências nativas do Tauri](https://v2.tauri.app/start/prerequisites/) da plataforma. O núcleo Rust pode ser testado por conta própria.

## Desempenho do canvas e do grafo

O modo **Universo 3D** usa os mesmos dados do grafo local. O Rust calcula a distribuição por ramo e as posições dos blocos em três eixos. A WebView recebe as coordenadas em uma chamada e projeta o mapa em Canvas. A câmera, o foco e o desenho atualizam sem novas chamadas IPC. A visão geral amostra até 4.500 nós e 5.200 arestas do grafo e inclui os resultados da busca e as conexões da seleção conforme o contexto.

A referência visual é o [mapa 3D do SelfLore](https://github.com/lak7/selflore/blob/main/web/graph3d.js). O layout do Anvil Space parte da hierarquia de Spaces e da relação de cada bloco com seu Space.

A faixa do banner cobre a área visível mais uma margem de 192 px por lado. Durante o pan, seus gradientes mantêm as coordenadas do canvas. O recorte só muda quando a câmera se aproxima do limite da margem, a escala muda ou a largura da janela muda. A faixa do divisor infinito acompanha a janela com seus próprios valores.

No Edge headless, um cenário sintético de arrasto com um WebP animado, 32 bookmarks e um divisor atualizou o recorte do banner 3 vezes em 90 quadros, ante 90 atualizações. O p95 do intervalo entre quadros ficou em torno de 5,7 ms nos dois casos. Essa medição cobre três níveis de zoom e a cobertura horizontal do banner e do divisor. Falta medir a fluidez na janela nativa com o workspace real.

No modo Pontos, o Rust usa uma grade para separar nós. A WebView reutiliza a camada de desenho ao mover a câmera e consulta as células visíveis ao reconstruí-la após zoom ou deslocamento. No Universo 3D, a WebView agrupa o desenho por faixa de profundidade, consulta uma grade de tela para identificar o ponto sob o mouse e só ordena datas ao iniciar **Animar criação**.

O grafo mantém uma leitura de workspace em andamento por vez e descarta solicitações substituídas antes do I/O. O histórico MCP consulta o cursor com menos frequência em repouso, lê os arquivos de eventos com limite de tamanho em uma só passagem e verifica a retenção em intervalos durante lotes de operações.

## Verificação de tipos do JavaScript

Rode os comandos abaixo na raiz do projeto:

```sh
npm ci --ignore-scripts
npm run typecheck
```

O CI verifica `format.js` e `layout.js` com `// @ts-check`, JSDoc e checagem estrita. O npm instala o compilador apenas para desenvolvimento, e `tsc --noEmit` não gera arquivos. O app e a demo continuam servindo os módulos JavaScript originais.

Para ampliar a cobertura, acrescente `// @ts-check` no módulo e registre-o em `files` no `tsconfig.json`. Importe os tipos compartilhados com JSDoc e mantenha as validações de arquivos e dados externos em tempo de execução.

## Codec de páginas e WebAssembly

`crates/tela-format` lê a estrutura de `board.md` e monta o Markdown de saída. O grafo nativo usa o mesmo leitor estrutural. O módulo `ui/js/core/format.js` mantém a conversão de valores, os dados legados, a geração de ID e datas e a API síncrona. A interface desktop continua com o codec JavaScript. O encaixe do canvas também permanece em JavaScript.

Para gerar o módulo e testar a paridade na raiz do app:

```powershell
rustup target add wasm32-unknown-unknown
cargo install --locked --version 0.2.130 --root target/wasm-tools wasm-bindgen-cli
node scripts/build-board-wasm.mjs
node --test tests/board-wasm.test.mjs
```

O teste usa o artefato real de `target/board-wasm` e verifica serialização byte a byte, leitura, intervalos de linhas e recuperação pelo codec JavaScript. O compilador do desktop usa o crate Rust sem a feature `wasm`. Os arquivos gerados para a demo ficam fora de `ui/`.

Na pasta `site sigmaboard`, rode `node preparar-demo.mjs --wasm`. Abra `/demo/app/?codec=wasm` pelo servidor local. O modo padrão da demo usa JavaScript. Se a carga do módulo falhar, a variante experimental também continua com JavaScript. O atributo `data-board-codec` do elemento `html` informa o codec ativado.

Na primeira medição local, com 80 amostras após aquecimento no Chromium, um board sintético de 5.000 cards (938 kB) teve p95 de leitura de 21,2 ms em JavaScript e 27,1 ms com WebAssembly. O p95 de escrita foi de 16,6 ms e 20,8 ms. Essas medidas incluem a ponte e o preparo dos objetos JavaScript. No Node, a reinserção de uma coluna contígua de 2.000 cards passou de 9,76 ms para 0,49 ms no p95 ao eliminar bloqueadores já ultrapassados. Essa segunda medida cobre a função de encaixe, sem renderização ou eventos do mouse.

## Testes de interface

O CI usa Python 3.13. No PowerShell, execute os comandos abaixo para instalar as dependências de teste e rodar a suíte.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r tests/requirements.txt
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path (Get-Location).Path 'target/playwright'
.\.venv\Scripts\python.exe -m playwright install chromium
.\.venv\Scripts\python.exe tests/e2e.py
.\.venv\Scripts\python.exe tests/visual.py
```

No Linux ou no macOS, use os executáveis do ambiente virtual em `.venv/bin/`.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r tests/requirements.txt
export PLAYWRIGHT_BROWSERS_PATH="$PWD/target/playwright"
.venv/bin/python -m playwright install chromium
.venv/bin/python tests/e2e.py
.venv/bin/python tests/visual.py
```

No Linux, inclua `--with-deps` em `playwright install chromium` se precisar instalar as bibliotecas de sistema. A suíte abre um Chromium isolado, serve os arquivos de `ui/` pelo Playwright e usa apenas o disco virtual do navegador.

O teste visual compara cores com [a captura do README](screenshot.png). As imagens geradas ficam em `tests/screenshots/`. Você pode definir `TELA_SHOTS` para mudar a pasta e `TELA_CHROMIUM_EXECUTABLE` para testar com outro executável do Chromium ou do Chrome.

## Verificação na janela nativa

Para mudanças de interação, rode `cargo tauri dev` e repita o fluxo afetado num workspace de teste. Confira as combinações de mouse, atalhos e foco na própria janela. Por exemplo, arraste o fundo com o botão direito e depois confirme que o esquerdo ainda seleciona e move cards. Ao testar persistência, recarregue a janela e confira se o board reabriu com os dados esperados.

## Git e CI

O [workflow de CI](../.github/workflows/ci.yml) roda os testes de Rust, Markdown e navegador no Windows e no Linux em pushes e pull requests. No Windows também verifica a compilação do shell Tauri com `cargo check`. Registre mudanças visíveis no [changelog](../CHANGELOG.md) junto com o código.

## Piloto de revisão Rust

Em 11/12/2026, a revisão de persistência e backup aplicou o roteiro do BeautifulRust e usou Clippy em modo consultivo. O teste de um ZIP sem `board.md` reproduziu um erro de destino antes da validação do pacote. A correção checa os arquivos obrigatórios antes de criar a pasta temporária. O mesmo teste passou após a mudança, junto dos testes de backup e restauração.

O rust-analyzer-mcp 0.4.0 foi executado por STDIO com a raiz deste repositório, a feature `tauri/custom-protocol` e somente as consultas de definição e referências. Em uma inicialização do piloto no Windows, a primeira definição foi obtida em 17,1 s. As consultas localizaram a implementação de `backup::restore` em `tela-core` e seus chamadores no Tauri e no MCP do Anvil. Esse tempo inclui a inicialização da análise.

Use BeautifulRust como roteiro complementar em revisões críticas e rust-analyzer-mcp sob demanda para seguir símbolos entre crates. Os dois são ferramentas de desenvolvimento e ficam fora do executável. O Clippy apontou avisos preexistentes e a verificação de formatação passou no arquivo alterado.

## Organização de objetos

Valide as transferências com dois boards, uma pasta aninhada e um documento ou imagem. Confira **Mover para pasta…**, arraste para a pasta, `Ctrl+X` e `Ctrl+V`. Copie um ícone de pasta, mova a pasta original e confirme que o atalho continua abrindo o mesmo board pelo ID.

Em **Workspace → Lixeira**, confira a restauração após recarregar e a confirmação de exclusão definitiva. As entradas ficam em `.trash/objetos_*`. A remoção permanente no shell só aceita entradas imediatas desse diretório. O módulo `ui/js/core/objects.js` serializa as operações com a navegação e reverte as etapas concluídas se uma escrita ou mudança de caminho falhar.

## Grafo do workspace

O Rust lê e relaciona os nós em `crates/tela-core/src/graph.rs`. Esse módulo calcula Pontos, e `graph_spatial.rs` calcula Universo 3D. O comando `workspace_graph` executa em uma thread de trabalho. A WebView usa Canvas para desenhar os dois modos. Rode `cargo test -p tela-core graph --locked` para validar o índice e o layout. No app nativo, confira a troca de modo, a busca, o filtro local e a abertura por duplo clique.

Num grafo denso em Pontos, arraste um nó em direção a outro e confira a reação dos vizinhos, as linhas e o duplo clique após soltar. No Universo 3D, teste a aproximação, a rotação e a revelação cronológica com a opção **Sistema** nos dois estados da preferência de movimento do Windows.

## Catálogo de emojis

O seletor lê `ui/data/emoji-catalog.json` localmente. O catálogo inclui as sequências plenamente qualificadas e os componentes de Emoji 18.0, com nomes e termos de busca das anotações portuguesas do CLDR 49. [Unicode Emoji 18.0](https://www.unicode.org/Public/18.0.0/emoji/emoji-test.txt) · [CLDR 49](https://github.com/unicode-org/cldr-json/tree/49.0.0) · [Licença Unicode](../ui/data/LICENSE-UNICODE.txt)

Para regenerar o arquivo, baixe os três arquivos de dados e rode o gerador com as anotações derivadas antes das anotações regulares.

```sh
python scripts/build_emoji_catalog.py emoji-test.txt annotations-derived-pt.json annotations-pt.json
```

Os arquivos fonte são [emoji-test.txt](https://www.unicode.org/Public/18.0.0/emoji/emoji-test.txt), [anotações derivadas](https://raw.githubusercontent.com/unicode-org/cldr-json/49.0.0/cldr-json/cldr-annotations-derived-full/annotationsDerived/pt/annotations.json) e [anotações regulares](https://raw.githubusercontent.com/unicode-org/cldr-json/49.0.0/cldr-json/cldr-annotations-full/annotations/pt/annotations.json).

## Desempenho em importação e exportação

- Use um workspace de teste com uma página simples, uma árvore com dezenas de páginas irmãs fora da seleção e outra com muitas páginas filhas, documentos e mídias. Compare a mesma seleção antes e depois, com o mesmo disco e dados.
- Registre a duração entre clicar e confirmar, o maior intervalo entre quadros durante o processamento e quantos arquivos o fluxo leu ou gravou. Nas ferramentas do Chromium, tarefas acima de 50 ms ajudam a localizar bloqueios. Separe o tempo de CPU do tempo de espera pelo diálogo nativo ou pelo disco.
- Confirme o round trip de um código antigo e de um novo. Teste a colagem e o arquivo de código, a interrupção durante a preparação, uma falha de gravação e a recuperação ao reabrir. Confira links internos, grupos, documentos e mídias no destino.
- A UI mantém uma prévia textual de até 256 KiB. O formato v1 limita o conteúdo expandido a 48 MiB, o comprimido a 32 MiB e a quantidade a 1.500 entradas. Confira o limite durante a leitura e a descompressão. Use o ZIP para pacotes maiores.
- O teste de interface cobre transferência e recorte PNG. Os testes de exportação do núcleo Rust verificam a escrita do ZIP. Faça a verificação de responsividade também no WebView2 do desktop.

## Verificação de bordas, listas e formatos

- Use **Borda** em Retângulo e Quote Block. Confira amostras do tema, cores recentes, HEX personalizado e remoção da cor. Valide a espessura de 3 px do retângulo transparente.
- Em Nota e Texto, use `1. `, `- ` e `[]`. Pressione Enter para continuar e apague um item no início ou no meio para conferir a renumeração e o cursor. Verifique o Markdown salvo e o desfazer.
- Selecione um modelo em **Copiar formato**, mude de aba e clique no destino. Confira os modos Tamanho, Cores e Ambos e o cancelamento com Esc.

## Versões do app

A versão do desktop é o campo `version` em [`src-tauri/Cargo.toml`](../src-tauri/Cargo.toml). O Tauri usa esse número na build, nos instaladores e em **Configurações → Workspace**.

- **Correção** (`0.2.1`) para consertos e ajustes pequenos.
- **Recurso** (`0.3.0`) para funcionalidades novas que preservam a leitura dos dados existentes.
- **Principal** (`1.0.0`) para estabilizar o app. Após a primeira versão estável, aumente o primeiro número quando houver uma quebra de compatibilidade.

Ao preparar uma versão, altere esse campo, compile com `cargo build --release -p tela` para atualizar o `Cargo.lock` e registre a publicação no changelog. O alvo do Cargo gera `anvil-space.exe` no Windows. O nome da cópia de distribuição e do binário empacotado pelo Tauri é `Anvil Space.exe`.

## Ortografia e catálogo

Windows, Linux e macOS usam os mesmos cinco arquivos de src-tauri/dictionaries. O executável incorpora os pacotes e o payload.json na compilação. Apenas os idiomas ativos passam pela verificação e pelo carregamento. O padrão é pt-BR. Pacotes locais e registros de remoção têm precedência. É possível desativar os idiomas incluídos. O uso offline dispensa rede, chave de assinatura e escrita na pasta de instalação.

Execute `python scripts/check-offline.py --run "<executável do app>"` em cada pacote. O teste compara os cinco ZIPs incorporados com os hashes de origem e executa o corretor sem abrir um workspace. No Linux, use `--launcher` com o AppRun extraído e informe o executável de usr/bin para a verificação dos bytes. No macOS, inspecione as duas arquiteturas com lipo e execute o binário universal na arquitetura do computador. Compare o DMG com o app original antes da distribuição.

O processo do corretor dispõe de cinco segundos de CPU para carregar cada dicionário. No Windows, um Job Object limita o tempo de CPU em modo usuário e a memória comprometida. Durante a análise, um monitor adicional consulta esse tempo a cada 25 ms. O processo confere o limite novamente antes de enviar Ready e mantém o limite de memória de 256 MiB durante as consultas. No Windows, o teste spell_limits verifica o tempo de CPU e o código de saída do processo encerrado. Linux e macOS medem os mapeamentos virtuais antes de ler o dicionário e permitem até 256 MiB adicionais de espaço de endereçamento. Limites herdados mais restritos continuam valendo. No macOS, mantenha as opções da libmalloc iguais no código que inicia o corretor e em scripts/check-offline.py. Apenas o processo auxiliar usa alocação compacta para evitar grandes reservas de memória virtual.

Ao atualizar, confira a revisão e os hashes de origem em sources.json, substitua os pacotes e o manifesto correspondentes, atualize src-tauri/src/offline.rs e gere ui/dictionary-notices.txt com os textos LICENSE em ordem de nome dos arquivos. Execute cargo test --locked -p tela --test offline e confira os cinco idiomas no aplicativo empacotado em cada sistema. As atualizações online são opcionais e independentes.

O pacote de teste fica em `crates/tela-core/tests/fixtures/spell/`. O catálogo usa `versao: 1` e um array `pacotes`. Cada pacote contém `id`, `nome`, `versao`, `url` HTTPS, `sha256` do ZIP final, `tamanho` em bytes e `licenca`.

1. Gere uma chave Ed25519 offline com `openssl genpkey -algorithm ED25519 -out chave.pem`. Guarde a chave privada fora do repositório, da hospedagem e da máquina de build.
2. Execute `node scripts/sign-spell-catalog.mjs chave.pem catalogo.json catalogo-assinado.json` no ambiente de assinatura. O script informa a chave pública em Base64.
3. Publique o envelope assinado e os ZIPs em URLs HTTPS diretas. Configure `ANVI_SPELL_CATALOG_URL` com a URL do envelope e `ANVI_SPELL_CATALOG_ED25519_PUBLIC_KEY` com a chave pública informada, ambas no ambiente de compilação.

Sem os dois valores, os downloads ficam indisponíveis e os dicionários instalados continuam funcionando. Para trocar a chave, publique uma versão do app com a chave nova. Os testes Rust exercitam assinaturas válidas e inválidas e usam localhost para testar o download de ZIP sem depender de hospedagem.

As traduções vivem em `ui/js/i18n-catalog.js`. Use `t(...)` para textos fixos da interface e preserve a entrada do usuário. Cada entrada tem o português seguido de inglês, espanhol, francês, chinês simplificado e russo.


## Publicação portátil para Windows

Execute `.\scripts\release-windows.ps1` no PowerShell para compilar e publicar os executáveis junto ao checkout. O script instala uma vez o iniciador em `Anvil Space MCP\anvil-space-mcp.exe` e atualiza a versão que ele inicia. Nos clientes MCP, use esse caminho fixo como comando e mantenha os argumentos do workspace.

O iniciador seleciona a versão ao abrir uma conexão STDIO. Para atualizar uma conexão que já estava aberta, reinicie o cliente MCP. O publicador deixa a versão anterior em disco enquanto ela pode estar em uso.


## Publicação e atualizações no Windows

A edição instalada usa NSIS por usuário. O comando `cargo tauri build --bundles nsis --ci -- --locked` gera o instalador em `target/release/bundle/nsis/`. Ele conserva o identificador `dev.tela.app`. A cópia portátil passa para a edição instalada ao executar o primeiro instalador. O instalador não precisa copiar a pasta do workspace.

O app instalado e o servidor MCP ficam na mesma pasta. O comando MCP copiado pelas configurações aponta para o executável dessa instalação. Se o servidor da instalação estiver em uso, feche os clientes MCP antes de atualizar ou desinstalar e reconecte depois. O fluxo portátil continua descrito acima.

### Preparar o repositório e o canal

1. Revise os arquivos e o histórico antes de publicar. Conecte o checkout ao repositório oficial e configure o ambiente de release `windows-release` no GitHub.
2. Gere uma chave de **atualização** do Tauri com `cargo tauri signer generate --write-keys <caminho-fora-do-repositório>` e mantenha uma cópia de recuperação. Cadastre a pública em `ANVIL_UPDATER_PUBLIC_KEY` nas variáveis do ambiente e a privada e sua senha nos secrets `TAURI_SIGNING_PRIVATE_KEY` e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Use a mesma chave para todos os releases desse canal. A chave de ortografia é independente.
3. Configure o provedor Authenticode antes do lançamento público. Quando houver um comando de assinatura configurado em `ANVIL_WINDOWS_SIGN_COMMAND`, incluindo o marcador de arquivo `%1` do Tauri, o script exige assinatura válida no app, no MCP e no instalador. A credencial do provedor pertence ao ambiente de release.
4. Atualize a versão no Cargo, o lockfile e o changelog. Envie a tag estável correspondente à branch padrão, por exemplo `v0.7.0`. O workflow roda os testes e cria um **draft** de GitHub Release com o instalador, a assinatura de atualização, `latest.json` e `SHA256SUMS.txt`. Revise o draft e publique como versão estável somente após testar.

Para gerar os mesmos artefatos localmente, configure as variáveis de assinatura e use o script PowerShell com um destino novo:

```powershell
./scripts/build-windows-release.ps1 -OutputDirectory target/release-windows-test -UpdateEndpoint 'https://<servidor>/latest.json' -ReleaseBaseUrl 'https://<servidor>/artefatos'
```

O atualizador verifica a versão no GitHub Releases para o canal oficial, aceita HTTPS e exige uma assinatura que também corresponda à versão anunciada. Um repositório privado exige um endpoint público separado para os arquivos que usuários do app precisam baixar. Em **Configurações → Sobre**, confira as notas e selecione **Baixar e reiniciar**. Valide a cadeia com duas builds assinadas de teste e um workspace descartável, incluindo abas abertas, um salvamento recusado e o MCP conectado. Atualize o link do site para o instalador do GitHub quando o release estável for publicado.
