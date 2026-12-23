<p align="center">
  <a href="https://anvilspace.app/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/readme/anvil-dark.png">
      <img src="docs/readme/anvil-light.png" width="392" alt="Anvil Space">
    </picture>
  </a>
</p>

<h3 align="center">Um canvas infinito para suas notas e ideias</h3>

<p align="center">Organize notas, imagens e tarefas em Spaces interligados. Seus arquivos ficam em Markdown no seu computador.</p>

<p align="center">
  <a href="https://anvilspace.app/download/"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/windows.svg">
    <img src="docs/readme/windows-light.svg" width="232" alt="Baixar para Windows · .exe · x64">
  </picture></a>
  <a href="https://github.com/Astrojorn/anvil-space-public/releases/download/linux-preview-0.7.4-1/Anvil-Space-0.7.4-Linux-Preview-x86_64.AppImage"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/appimage.svg">
    <img src="docs/readme/appimage-light.svg" width="232" alt="Baixar para Linux Preview · AppImage · x86-64">
  </picture></a>
  <a href="https://github.com/Astrojorn/anvil-space-public/releases/download/linux-preview-0.7.4-1/Anvil-Space-0.7.4-Linux-Preview-amd64.deb"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/deb.svg">
    <img src="docs/readme/deb-light.svg" width="232" alt="Baixar para Linux Preview · DEB · amd64">
  </picture></a>
</p>

[macOS Universal · experimental](https://github.com/Astrojorn/anvil-space-public/releases/tag/macos-experimental-0.7.4-1) — Intel e Apple Silicon. Sem assinatura Developer ID ou notarização. O Gatekeeper pode bloquear a abertura. Teste com uma cópia do workspace.
<p align="center">
  <a href="https://github.com/Astrojorn/anvil-space-public/releases"><img src="https://raw.githubusercontent.com/Astrojorn/anvil-space-public/readme-stats/badge.svg" width="244" alt="Versão estável e total de downloads para Windows e Linux"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="https://anvilspace.app/demo/">Experimentar a demo</a> · <a href="https://anvilspace.app/recursos/">Ver todos os recursos</a> · <a href="https://github.com/Astrojorn/anvil-space-public/releases">Todas as versões</a>
</p>

### O Atlas no canvas infinito

Planeje uma expedição com o mapa, a lista de equipamentos e as anotações lado a lado. Arraste os cards, desenhe conexões e abra um **Space** dentro de outro quando um assunto precisar de um quadro próprio.

![Atlas de campo com uma paisagem de montanha, tarefas, anotações e atalhos para três Spaces](docs/readme/atlas-pt.webp)

### Caderno e Atlas na mesma aba

Empilhe as abas do Atlas e do Caderno. Clique no número para ver os dois Spaces ou no nome da pilha para voltar ao último que você abriu. No Caderno, recolha os tópicos da primeira saída para se concentrar nos próximos passos.

![Pilha aberta com Atlas e Caderno acima dos tópicos da expedição e de três tarefas](docs/readme/journal-pt.webp)

### Uma base de dados, três visualizações

Cadastre as tarefas da expedição na **tabela**, mova os cards no **Kanban** conforme concluir cada etapa ou percorra as capas na **galeria**. As três visualizações usam os mesmos registros. Filtre pelo status para ver o que falta preparar.

![Kanban com duas tarefas a fazer e a separação dos mapas concluída](docs/readme/database-pt.webp)

### Trace o percurso sobre uma foto

Desenhe a trilha na paisagem e anote o que observar no próximo trecho. Use uma moldura para mover a foto, os desenhos e as anotações juntos pelo canvas.

![Seta branca sobre a foto de um vale e uma anotação sobre a trilha da serra](docs/readme/routes-pt.webp)

### Explore as conexões no grafo 3D

Abra o **grafo do workspace** para ver como o Caderno, as rotas e as tarefas se conectam ao Atlas. Gire a visualização e dê um clique duplo em um objeto para localizá-lo no canvas. No aplicativo desktop, o grafo funciona offline.

![Grafo 3D com o Atlas conectado ao Caderno, às rotas, às tarefas, à base de dados e à Entrada](docs/readme/graph-pt.webp)

### Seus arquivos e seu espaço de trabalho

O Anvil Space salva as notas em arquivos Markdown legíveis no seu computador. Você pode trabalhar offline e sem criar conta. Pesquise entre Spaces, personalize a paleta ou exporte seu tema em JSON. Você também pode fazer backups em uma pasta local ou no Cloudflare R2 e dar a um cliente de IA acesso somente para leitura pelo MCP.

[Configurar backups ou conectar um cliente MCP](docs/backup-mcp.md) · [Conhecer os Anvil Mods](SPEC.md#7-anvil-mods-atualizar--recarregar) · [Ver o aplicativo desktop](docs/screenshot.png)

[Baixar para Windows](https://github.com/Astrojorn/anvil-space-public/releases/latest) · [Instalar o Linux Preview](docs/linux-preview.md#português-do-brasil) · [Enviar feedback](https://github.com/Astrojorn/anvil-space-public/issues/new/choose) · [Contribuir](CONTRIBUTING.md)

<details>
<summary><strong>Desenvolvimento, Anvil Mods e testes</strong></summary>

O Anvil Space é um aplicativo desktop desenvolvido com Rust e Tauri 2.

- [Atualizações do projeto](CHANGELOG.md)
- [Como numerar versões](docs/development.md#versões-do-app)
- [Especificação](SPEC.md)
- [Backlog e roadmap](SPEC.md#10-backlog-e-roadmap)
- [Guia de desenvolvimento e testes](docs/development.md)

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

No Linux, instale as dependências da plataforma e use os pacotes Linux em vez do NSIS. [Pré-requisitos do Tauri 2](https://v2.tauri.app/start/prerequisites/)

## Compilar no macOS

Instale as Command Line Tools do Xcode (`xcode-select --install`) e o [Rust](https://rustup.rs). [Pré-requisitos do Tauri 2 para macOS](https://v2.tauri.app/start/prerequisites/#macos)

Instale o Tauri CLI uma vez e gere o app e o instalador DMG:

```bash
cargo install tauri-cli --version '^2' --locked
cargo tauri build --bundles app,dmg -- --locked
```

Durante o desenvolvimento, use `cargo tauri dev`. O build gera `target/release/bundle/macos/Anvil Space.app` e um instalador DMG em `target/release/bundle/dmg/`. O pacote `.app` inclui o aplicativo desktop e o servidor MCP.

### Build universal para Apple Silicon e Intel

O comando acima gera um build nativo para a arquitetura local. O build universal precisa da [correção do Tauri para projetos com vários executáveis](https://github.com/tauri-apps/tauri/pull/16470). O CLI 2.13.1 ainda não a inclui. Para testar sem substituir o CLI instalado, execute na raiz do projeto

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

A saída fica em `target/universal-apple-darwin/release/bundle/macos/Anvil Space.app` e `target/universal-apple-darwin/release/bundle/dmg/`. O lipo confere as arquiteturas. Teste a execução em cada tipo de Mac separadamente. Após copiar o app para Aplicativos, autorize o MCP no workspace desejado e configure o cliente para executar `/Applications/Anvil Space.app/Contents/MacOS/anvil-space-mcp` via stdio, com os argumentos `--workspace` e o caminho absoluto da pasta existente.

O build local pode ter uma assinatura ad hoc. Antes de distribuir, assine os executáveis internos, o app e o DMG com Developer ID Application, use hardened runtime, solicite a notarização e anexe o comprovante ao DMG. Consulte o [guia de assinatura do Tauri](https://v2.tauri.app/distribute/sign/macos/). Antes de testar gravações, configure a justificativa `NSMicrophoneUsageDescription` no `Info.plist` e o entitlement `com.apple.security.device.audio-input` no app com hardened runtime. Teste permitir e negar acesso ao microfone.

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

</details>

[Política de assinatura](docs/code-signing.md) · [Aviso de privacidade](docs/privacy.md) · [MIT](LICENSE)
