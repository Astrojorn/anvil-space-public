# Anvil Space backups and MCP integration

[English](#english) · [Português do Brasil](#português-do-brasil)

## English

## Workspace backups

Open **Settings → Backup and restore** to add one or more folders. **Back up now** creates a ZIP and copies it to every destination configured for that workspace. The history lists the destinations that received a copy. If a USB drive is disconnected, the other copies can still finish.

- For Google Drive, OneDrive, Dropbox, or a similar service, choose a folder managed by the provider's sync client. The client uploads the ZIP to the cloud. Anvil Space's history confirms the write to the local folder.
- For Cloudflare R2, choose a unique object key in a private bucket, for example `anvil/meu-workspace-2026-12-04.anvilbk`. Generate a [presigned S3 URL](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) for PUT on that object. Paste the URL and enter a password of at least 12 characters. Omit options that require custom headers from the signature.
- Anvil Space encrypts each R2 backup before uploading. It uses AES-256-GCM authenticated chunks and derives the key from the password with PBKDF2-HMAC-SHA256. Each file uses a random salt and nonce prefix. The history omits the URL and password. Local and synced copies remain standard ZIP archives.
- To restore from R2, generate a new presigned GET URL for the same object and enter the password. For a local ZIP, choose **Restore ZIP backup**. Restore validates and extracts the package before making it available in a fresh directory. You can open that directory afterward.
- Backups run manually and include Spaces, topics, workspace settings, the tab session, original media, groups, and trash. The app excludes caches and temporary files. R2 uploads are limited to 4 GiB per object. ZIP restore has a 64 GiB limit on extracted content.
- The desktop saves pending edits before taking a backup. If persistent files change during the read or a transaction journal remains pending, the backup fails and can be retried.

## MCP

### Saved templates

Use `list_models` with `category` set to `all`, `pinned`, `frequent` or `recent`. The last three return up to six templates each. Use `offset` and `limit` for pagination. `read_model {"id":"modelo_abcdefgh"}` returns geometry and style by default. Add `full:true` for content.

Use `manage_model` with the current Space revision for saving and applying. Use comma-separated block IDs. Saving a size or style takes one source. Applying it accepts several targets. All actions on existing templates require their current `modelRevision`.

```json
{"action":"save","kind":"size","title":"Wide note","ids":"c_source","space":"","revision":"…"}
{"action":"apply","id":"modelo_abcdefgh","modelRevision":"…","space":"","revision":"…","ids":"c_a,c_b"}
{"action":"pin","id":"modelo_abcdefgh","modelRevision":"…","position":0}
```

Choose `style` for appearance or `blocks` for a selection with its groups and internal arrows. Applying blocks accepts `x` and `y` instead of target IDs. Use `rename` with `title`, `unpin`, or `trash` to manage saved templates. Pinning an existing item at a new position reorders it. The app and MCP share usage data in the workspace. If a committed application returns `usageRecorded:false`, avoid repeating the insertion.

### Search, inspection and smaller responses

- `search {"query":"desobediencia","compact":true,"context":true,"limit":10}` ignores accents and returns one excerpt per matching block. Use `block` with `tag`, `mention` or `rating` (e.g. `"query":"4"`), or filter by `type`. Follow `nextOffset` using `offset`. Check `skippedFiles` before assuming the answer is exhaustive. Boards are limited to 8 MiB and documents to 1 MiB. Global topic hits may have up to eight owners. The in-memory cache checks file size and modification time.
- `find_objects {"space":"","type":"audio"}` lists a type. `read_region {"space":"","x":0,"y":0,"w":800,"h":600}` returns intersecting blocks and accepts `color` and `type`. `read_connections {"space":"","id":"c_start"}` returns direct relationships in this Space.
- `read_space {"space":"","fields":"type,preview,groupId","previewChars":60,"track":true}` always includes IDs. Use `read_changes {"space":"","revision":"…"}` on the same connection. It compares canvas attributes, order and bodies, excluding external files. On `resyncRequired`, repeat the tracked read. Up to eight snapshots are retained. Use `edit_canvas` with `compact:true` for batches. Clients reading structured content can set `params._meta["anvil/structuredOnly"]` to true to omit duplicate JSON text.
- `render_space {"space":"","maxEdge":800}` draws a schematic PNG with labels. Use the four region bounds to zoom. For actual pixels use `read_image {"space":"","id":"…","field":"src"}` on a media block. Maximum output edge is 1600 px. No OCR or desktop screenshot.
- `create_card` and `edit_canvas` support `tag` (one #tag or @mention per line) and `rating` (0–5). For audio, call `put_canvas_audio {"file":"sample.wav","extension":"wav"}` from the exchange directory (24 MiB maximum), or replace file with `base64` (1 MiB decoded). Use the returned reference in an `edit_canvas` operation such as `{"op":"create","type":"audio","props":{"src":"media:…","audioTitle":"Interview"},"markdown":"Description"}`. Only request media when needed. The client receives the data.

### Workspace name

Call `read_workspace` with `{}` to obtain the display name and settings revision. With write access, call `rename_workspace` with `{"name":"Library","revision":"REV"}`. Use the workspace revision returned above. The folder and Space titles stay unchanged. Refresh the revision after concurrent edits.

### Space icons and banners

Read the page icon with `read_space` (also in summary mode). Use its revision in `edit_canvas` and replace the example IDs. The page icon belongs to the Space. A board shortcut's optional `icon` remains independent.

```json
{
  "space": "books",
  "revision": "REV",
  "operations": [
    {"op":"space_icon","icon":{"emoji":"📚"}},
    {"op":"update","id":"banner_id","props":{"bannerIcon":true,"crop":"0,0.2,1,0.6","bannerPosition":"0.5,0.5"}}
  ]
}
```

Use `put_canvas_image` and pass its returned PNG reference as `{"op":"space_icon","icon":{"image":"media:…png"}}`. Use `"icon":null` to clear it. Omit the operation to keep the icon. Set `props.bannerIcon` to true, false or null to show, hide or inherit the local preference. Use `read_card` to inspect the stored attributes. For a new banner image use `{"op":"update","id":"banner_id","props":{"src":"media:…png","assetName":"cover.png"}}`. A different source resets omitted framing and filename fields. Crop uses normalized left, top, right and bottom edges. Position uses normalized x,y. Pixel rulers and hover hints belong to the editor.


The app distributes `anvil-space-mcp.exe` alongside `Anvil Space.exe`. **Settings → MCP integration** copies the configuration for the open workspace. The server supports JSON-RPC over STDIO and MCP protocol revisions 2026-07-28, 2025-11-25, 2025-06-18, 2025-03-26, and 2024-11-05.

Use `search` with `space` and `limit` to narrow its results. Canvas results may include the ID and type of a block so you can call `read_card` directly. Use `compact: true` with `read_space` for geometry, references, and colors without repeating every attribute. `create_space` accepts a card position in the parent and Markdown for an initial note.

The open canvas refreshes after an MCP write. If a local edit is pending, the desktop compares the revision on disk before saving and keeps the local edit if a conflict occurs. Select **MCP** at the top of the Workspace panel to view its last 100 operations.

### Workspace access

In **Settings → MCP integration → MCP access for this workspace**, choose **Read and write**, **Read only**, or **Blocked**. For example, if a client is already connected with `--write`, switching to **Read only** lets that connection continue using `read_space` and prevents `edit_canvas`. A revoked write returns JSON-RPC `-32040` with `workspace_access_read_only`. Blocking all access returns `workspace_access_blocked`. **Read and write** also requires `--write` in the client's command.

### Clients

- **Codex**. **Copy Codex configuration** sets `cwd` to the directory containing the selected MCP executable or launcher. This keeps startup independent of the chat folder. Replace the existing `[mcp_servers.anvil_space]` section when updating. Paste the copied configuration in `config.toml` or register it with `codex mcp add anvil_space -- <executável> --workspace <pasta>`. Point the command to the MCP executable and use an existing workspace. [Codex MCP documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- **Claude Desktop and Claude Code**. Add the copied entry to `mcpServers` in a local client or configure it as a STDIO server in the CLI. [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp)
- **Gemini CLI**. Add the copied entry to `mcpServers` in `settings.json`. [Gemini CLI MCP documentation](https://geminicli.com/docs/tools/mcp-server/)
- **ChatGPT on the web**. Subject to account and workspace policy, configure the official **Secure MCP Tunnel** with the STDIO profile. Use the MCP executable with `--workspace <pasta>` as the command. Add a custom MCP server in ChatGPT, choose **Tunnel**, and select the registered tunnel. The account owner configures credentials, authorizes the tunnel, and connects it to ChatGPT. [Secure MCP Tunnel documentation](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)

### Operations and limits

| Tools | Use |
| --- | --- |
| `list_spaces`, `read_space` | Browse the hierarchy and read the stacking order, types, positions, dimensions, and attributes of blocks. The root Space uses an empty ID. |
| `read_card`, `search` | Read a block's Markdown or attributes and find saved content. |
| `read_audio` | Read an audio block's file by ID, along with its description, size, and revision. Returns up to 24 MiB of MCP audio content. |
| `list_documents`, `read_document` | List and read shared topics and legacy documents for each Space. |
| `create_space`, `create_card`, `create_topic` | Create Spaces, textual blocks, and shared topics. |
| `update_card`, `update_document` | Modify allowed content and move or resize blocks. Read the current revision before changing existing content. |
| `export_space`, `import_space` | Exchange a Space as Markdown. Import accepts standalone text blocks, creates new IDs, and preserves the layout. Use a full ZIP for media and links between Spaces. |
| `export_workspace`, `restore_workspace` | Create or restore a full ZIP in a local exchange folder approved by `--exchange <pasta>`. |

The default connection is read-only. `--write` enables writes and restore. Use matching desktop and MCP executable versions when writing to an open workspace. Changes to existing content require the current revision. If a desktop storage operation is in progress, wait and retry.

The server reads saved data. Use a test workspace for your first connection. A remote client receives the data returned by tools, subject to account and tunnel permissions. The local server starts without an HTTP listener or provider credentials. Configure any account integration separately in each client.

Create a native Bookmark with `create_bookmark`, supplying the Space, its current revision, and an HTTP(S) URL. The tool saves the URL immediately. The desktop usually fetches its preview when the Space opens. Pass `preview: false` to skip that fetch or `title` to keep a custom title across preview updates.

### Describe an audio block

1. Use `read_space` to find the `audio` block type and its ID.
2. Call `read_audio` with `space` and `id`. The server returns the audio and the current description. The client needs to accept [MCP](https://ts.sdk.modelcontextprotocol.io/server#image-and-audio-results) audio content to deliver the recording to the model.
3. With authorized edition, send `update_card` with `space`, `id`, `revision` returned and the new description in `markdown`. The audio file remains the same.

### Building schemas and editing blocks

Use `canvas_schema` to discover operations and properties of each type and `edit_canvas` with the current revision to apply a batch of up to 60 operations in a Space. The chosen keys in the lot allow to connect or format the new blocks in the same call.

```json
{
  "space": "projetos",
  "revision": "<revisão retornada por read_space>",
  "operations": [
    {"op":"create","key":"inicio","type":"note","markdown":"## Objetivo","props":{"color":"teal"},"x":24,"y":48},
    {"op":"create","key":"codigo","type":"code","markdown":"fn main() {}","props":{"language":"rust"}},
    {"op":"arrange","ids":["@inicio","@codigo"],"layout":"row","gap":48},
    {"op":"create","type":"arrow","props":{"from":"@inicio","to":"@codigo","head":"arrow"}}
  ]
}
```

Use `placement: "snap"` to align with nearby guides or `placement: "insert"` to make room in a column. `format` copies colors, dimensions, or both. Use `sourceSpace` to take the template block from another Space. In curved arrows, the points are relative to the original block. In free lines, the points are local to the block.

Operation `topic` creates shared paper and inserts topical block into canvas. `read_canvas_data` returns paper path after and revision after `update_document`. Use `data` for tables, bases and queries, and `records` to update records after ID preserving others. `read_canvas_data` page logs or select a `recordId`. Use `put_canvas_image` after files after after 1 MiB or a reference after the existing acquis. `remove` unlinks the blocks and their arrows while holding shared files and media.

Cite other Spaces with `[[Projetos/2026]]` in Markdown for the app to calculate backlinks. For a navigation card, use `board` with `props.target` pointing to an existing Space.

### Space Shortcut Icon

Use `read_card` to consult `icon`. The `null` value indicates that the shortcut inherits the Space icon. In `edit_canvas`, use `icon` in a `create` or `update` operation of a `board` block. These examples are individual operations. Send each one with the current revision of Space.

```json
{"op":"update","id":"c_atalho","icon":{"emoji":"🧭"}}
```

```json
{"op":"update","id":"c_atalho","icon":{"image":"<src retornado por put_canvas_image>"}}
```

```json
{"op":"update","id":"c_atalho","icon":null}
```

Omitting `icon` preserves the current icon. The image can come from the existing collection. The title of the shortcut, its destination and the destination Space icon are independent.

### Create blocks below another

Use `below` with the ID of a block in the same canvas or a `@chave` reference created before in the same batch. The new block inherits `x` and `w` by default and is 24 units of the reference block. If after another block takes place, creation looks after space below after and holds neighbors after site. `copyHeight: true` copies height too! Explicit fields `x`, `w` and `h` have priority. Use `below` without `y` or `placement`.

```json
{
  "space": "",
  "revision": "<revisão>",
  "operations": [
    {"op":"create","key":"referencia","type":"board","props":{"target":"projetos"},"x":48,"y":24,"w":280,"h":96},
    {"op":"create","key":"atalho","type":"board","props":{"target":"ideias"},"below":"@referencia","copyHeight":true},
    {"op":"create","type":"title","props":{"level":"h3"},"markdown":"Um título que pode quebrar em duas linhas","below":"@atalho"}
  ]
}
```

`create_space`, `create_card` and `create_bookmark` also accept `below` and `copyHeight`. For H3 in `create_card`, send `"type":"title","level":"h3"`. In `edit_canvas`, H3 without explicit height uses at least the standard height of the title at the interface.

### Diagnosis of MCP calls

The coordinates of the canvas accept decimal numbers. It is possible to reuse the `read_space` geometry in the recording tools.

When the call of a registered tool receives invalid arguments, the JSON-RPC `-32602` response includes `data.field`, `data.expected` and `data.reason`. The MCP panel shows the diagnosis, duration on the server and the call number of the session. This duration covers the validation and local execution of the call, without measuring connection, revision of permissions or response time of the client.


### Consultations with short answers

- `count_spaces` returns only the total. It includes Space root and Spaces children achievable by hierarchy. Shortcuts and synchronized groups are out of this count.
- `list_spaces(titles: false)` boosts the reading titles. `read_space(summary: true)` returns only Space after revision after the number of blocks.
- `search(compact: true)` omits the path and the line when it already has Space and the ID of the block.
- `edit_canvas(compact: true)` maintains the revision, the amount changed and the lot keys. The history preserves the summary of operations.

The permission is recorded in the workspace and is valid for the MCP server of this version. Use the same version of the server and desktop to apply the policy described in [Access by workspace](#workspace-access).

---

## Português do Brasil

# Backup e integração MCP do Anvil Space

## Backup do workspace

Em **Configurações → Backup e restauração**, adicione uma ou mais pastas. Cada clique em **Fazer backup agora** gera um ZIP e o copia para todos os destinos cadastrados para aquele workspace. O histórico identifica cada destino que recebeu a cópia. Se um pendrive estiver ausente, as outras cópias ainda podem concluir.

- Para Google Drive, OneDrive, Dropbox ou equivalente, escolha uma pasta disponível pelo cliente de sincronização do provedor. O cliente do provedor é responsável por enviar o ZIP à nuvem. O histórico do Anvil Space confirma a gravação na pasta local.
- Para Cloudflare R2, crie um objeto com nome exclusivo em um bucket privado, por exemplo `anvil/meu-workspace-2026-12-04.anvilbk`. Gere uma [URL S3 assinada](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) para PUT nesse objeto. Cole a URL e informe uma senha de ao menos 12 caracteres. Opções de URL que exigem cabeçalhos personalizados não devem ser incluídas na assinatura.
- A cópia R2 é criptografada antes do envio com AES‑256‑GCM em blocos autenticados e uma chave derivada da senha por PBKDF2‑HMAC‑SHA256. Um sal e um prefixo de nonce aleatórios são usados em cada arquivo. A URL e a senha não são salvas no histórico. ZIPs em destinos locais e pastas sincronizadas são legíveis como ZIPs comuns.
- Para restaurar do R2, gere uma nova URL assinada GET para o mesmo objeto e informe a senha. Para um ZIP local, use **Restaurar backup ZIP**. A restauração só publica a pasta depois de extrair e validar o pacote e sempre cria um diretório novo, com a opção de abri-lo em seguida.
- A execução é manual. São incluídos Spaces, tópicos, configurações do workspace, sessão, originais de mídia, grupos e lixeira. Caches e arquivos transitórios ficam fora. O envio para R2 é limitado por objeto a 4 GiB, e a restauração ZIP tem limite de 64 GiB extraídos.
- O desktop salva as edições antes da captura. Se arquivos duráveis mudarem durante a leitura ou se houver um diário de transação pendente, o backup falha e pode ser repetido.

## MCP

### Modelos salvos

Use `list_models` com `category` igual a `all`, `pinned`, `frequent` ou `recent`. As três últimas categorias retornam até seis modelos cada. Use `offset` e `limit` para paginar. `read_model {"id":"modelo_abcdefgh"}` retorna medidas e estilo. Inclua `full:true` para ler o conteúdo.

Use `manage_model` com a revisão atual do Space ao salvar ou aplicar. Separe os IDs por vírgula. Salve tamanho ou estilo de um bloco e aplique em vários. Informe a `modelRevision` atual nas ações sobre modelos existentes.

```json
{"action":"save","kind":"size","title":"Nota larga","ids":"c_origem","space":"","revision":"…"}
{"action":"apply","id":"modelo_abcdefgh","modelRevision":"…","space":"","revision":"…","ids":"c_a,c_b"}
{"action":"pin","id":"modelo_abcdefgh","modelRevision":"…","position":0}
```

Escolha `style` para a aparência e `blocks` para uma seleção com seus grupos e setas internas. Para inserir blocos, use `x` e `y` no lugar dos IDs de destino. Use `rename` com `title`, `unpin` ou `trash` para renomear, desafixar ou enviar à lixeira. Fixar novamente em outra posição altera a ordem. O app e o MCP compartilham os dados de uso no workspace. Se a aplicação retornar `usageRecorded:false`, o conteúdo já foi gravado. Evite repetir a inserção.

### Busca, inspeção e respostas menores

- `search {"query":"desobediencia","compact":true,"context":true,"limit":10}` ignora acentos e traz um trecho por bloco encontrado. Use `block` com `tag`, `mention` ou `rating` (por exemplo, `"query":"4"`), ou filtre por `type`. Passe `nextOffset` como `offset` na próxima página. Verifique `skippedFiles` antes de considerar a busca completa. O limite é 8 MiB por canvas e 1 MiB por documento. Tópicos na busca global podem indicar até oito origens. O cache em memória verifica tamanho e data de modificação.
- `find_objects {"space":"","type":"audio"}` lista por tipo. `read_region {"space":"","x":0,"y":0,"w":800,"h":600}` localiza blocos que intersectam a área e aceita `color` e `type`. `read_connections {"space":"","id":"c_start"}` mostra relações diretas no Space.
- `read_space {"space":"","fields":"type,preview,groupId","previewChars":60,"track":true}` inclui sempre o ID. Use `read_changes {"space":"","revision":"…"}` na mesma conexão. Compara atributos, ordem e conteúdo dos blocos, sem arquivos externos. Ao receber `resyncRequired`, repita a leitura com `track`. São mantidas até oito revisões. Use `edit_canvas` com `compact:true` para lotes. Clientes que leem dados estruturados podem definir `params._meta["anvil/structuredOnly"]` como true para omitir o texto JSON duplicado.
- `render_space {"space":"","maxEdge":800}` desenha um mapa esquemático PNG com rótulos. Para ampliar, informe os quatro limites de região. Para ver os pixels use `read_image {"space":"","id":"…","field":"src"}` em um bloco de mídia. O lado máximo de saída é 1600 px. Não há OCR nem captura da janela.
- `create_card` e `edit_canvas` aceitam `tag` (uma #tag ou @menção por linha) e `rating` (0–5). Use `put_canvas_audio {"file":"sample.wav","extension":"wav"}` com a pasta de troca (até 24 MiB) ou troque file por `base64` (até 1 MiB decodificado). Use a referência retornada em uma operação de `edit_canvas` como `{"op":"create","type":"audio","props":{"src":"media:…","audioTitle":"Entrevista"},"markdown":"Descrição"}`. Solicite mídia apenas quando necessário. O cliente recebe os dados.

### Nome do workspace

Chame `read_workspace` com `{}` para consultar o nome e a revisão das configurações. Com acesso de escrita, use `rename_workspace` com `{"name":"Biblioteca","revision":"REV"}`. Substitua REV pela revisão do workspace. A pasta e os títulos dos Spaces permanecem iguais. Consulte a revisão novamente após edições simultâneas.

### Ícones de Space e banners

Consulte o ícone da página em `read_space`, inclusive com `summary:true`. Use a revisão retornada em `edit_canvas` e substitua os identificadores do exemplo. O campo `icon` do atalho de Space continua independente.

```json
{
  "space": "books",
  "revision": "REV",
  "operations": [
    {"op":"space_icon","icon":{"emoji":"📚"}},
    {"op":"update","id":"banner_id","props":{"bannerIcon":true,"crop":"0,0.2,1,0.6","bannerPosition":"0.5,0.5"}}
  ]
}
```

Envie um PNG com `put_canvas_image` e use o valor de `src` em `{"op":"space_icon","icon":{"image":"media:…png"}}`. Use `"icon":null` para remover. Omita a operação para preservar. Em `props.bannerIcon`, use true para mostrar, false para ocultar e null para seguir a preferência local. Consulte os atributos com `read_card`. Para substituir a imagem, use `{"op":"update","id":"banner_id","props":{"src":"media:…png","assetName":"capa.png"}}`. Uma origem diferente limpa enquadramento e nome anteriores quando omitidos. O recorte usa as bordas esquerda, superior, direita e inferior de 0 a 1. A posição usa x,y de 0 a 1. Réguas e dicas ao passar o mouse são recursos do editor.


O executável `anvil-space-mcp.exe` é distribuído ao lado de `Anvil Space.exe`. **Configurações → Integração MCP** copia a configuração para o workspace aberto. Há suporte a JSON-RPC sobre STDIO e às revisões MCP 2026-07-28, 2025-11-25, 2025-06-18, 2025-03-26 e 2024-11-05.

Use `search` com `space` e `limit` para reduzir o retorno. Resultados de quadros podem incluir o ID e o tipo do bloco para chamar `read_card` diretamente. `read_space` aceita `compact: true` para listar geometria, referências e cores sem repetir todos os atributos. `create_space` aceita a posição do card no pai e o Markdown de uma nota inicial.

O canvas aberto atualiza depois de uma gravação MCP. Se houver edição local pendente, o desktop compara a versão do disco antes de gravar e preserva a edição local em caso de conflito. Use **MCP** no topo do painel lateral para alternar para as últimas 100 operações do workspace.


### Acesso por workspace

Em **Configurações → Integração MCP → Acesso MCP neste workspace**, escolha **Leitura e edição**, **Somente leitura** ou **Bloqueado**. Por exemplo, se um cliente já estiver conectado com `--write`, escolha **Somente leitura** para continuar usando `read_space` e impedir `edit_canvas` na mesma conexão. O servidor devolve `-32040` com `workspace_access_read_only` para uma edição revogada ou `workspace_access_blocked` quando todo o acesso é bloqueado. O modo **Leitura e edição** ainda exige `--write` no cliente para a escrita.

### Clientes

- **Codex**. **Copiar configuração Codex** preenche `cwd` com a pasta do executável MCP ou do lançador selecionado. Assim, a inicialização independe da pasta da conversa. Ao atualizar, substitua a seção `[mcp_servers.anvil_space]` existente. Cole a configuração copiada em `config.toml` ou registre com `codex mcp add anvil_space -- <executável> --workspace <pasta>`. O caminho deve apontar ao executável MCP, e o workspace precisa existir. [Documentação Codex](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- **Claude Desktop e Claude Code**. Use a entrada copiada em `mcpServers` para o cliente local, ou configure como servidor STDIO no CLI. [Documentação Claude Code](https://code.claude.com/docs/en/mcp)
- **Gemini CLI**. Adicione a entrada copiada em `mcpServers` no arquivo `settings.json`. [Documentação Gemini CLI](https://geminicli.com/docs/tools/mcp-server/)
- **ChatGPT web**. Dentro das políticas da sua conta/workspace, configure o **Secure MCP Tunnel** oficial com o perfil STDIO e use como comando o executável MCP com `--workspace <pasta>`. No ChatGPT, adicione um servidor MCP personalizado com **Tunnel** e selecione o túnel registrado. As credenciais, a autorização do túnel e o vínculo ao ChatGPT precisam ser feitos na conta do titular. [Documentação Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)

### Operações e limites

| Ferramentas | Uso |
| --- | --- |
| `list_spaces`, `read_space` | Navegar pela hierarquia e ler a ordem de empilhamento, tipos, posição, tamanho e atributos dos blocos. O Space raiz usa ID vazio. |
| `read_card`, `search` | Ler Markdown ou atributos de um bloco e localizar conteúdo salvo. |
| `read_audio` | Ler o arquivo de um bloco de áudio pelo ID, com sua descrição, tamanho e revisão. Retorna conteúdo de áudio MCP de até 24 MiB. |
| `list_documents`, `read_document` | Listar e ler tópicos compartilhados e documentos legados de cada Space. |
| `create_space`, `create_card`, `create_topic` | Criar Spaces, blocos textuais e tópicos compartilhados. |
| `update_card`, `update_document` | Modificar conteúdo permitido e mover ou redimensionar blocos. Leia a revisão atual antes da mutação. |
| `export_space`, `import_space` | Trocar o Markdown de um Space. A importação recebe blocos textuais independentes, cria IDs novos e preserva a disposição. Use o ZIP completo para mídias e links entre Spaces. |
| `export_workspace`, `restore_workspace` | Criar ou restaurar um ZIP completo em uma pasta de troca local aprovada por `--exchange <pasta>`. |

Leitura é o padrão. A opção `--write` ativa alterações e restauração. Use a mesma versão dos dois executáveis para gravar com o workspace aberto. Mutações de conteúdo já existente exigem a revisão atual. Se houver uma operação de armazenamento do desktop em andamento, aguarde e tente novamente.

O servidor lê dados já gravados. Use um workspace de teste para a primeira conexão. Um cliente remoto recebe os dados que as ferramentas devolvem, conforme as permissões da conta e do túnel. O servidor local inicia sem listener HTTP e sem credenciais de provedores. A integração com contas exige configuração separada em cada cliente.


Para criar um Bookmark nativo, use `create_bookmark` com o Space, a revisão atual e a URL HTTP(S). A ferramenta grava a URL imediatamente. Por padrão, o app desktop busca a prévia quando o Space é aberto. Use `preview: false` para pular a busca automática e `title` para definir um título que permanece nas atualizações.


### Descrever um áudio

1. Use `read_space` para encontrar o bloco de tipo `audio` e seu ID.
2. Chame `read_audio` com `space` e `id`. O servidor devolve o áudio e a descrição atual. O cliente precisa aceitar [conteúdo de áudio MCP](https://ts.sdk.modelcontextprotocol.io/server#image-and-audio-results) para entregar a gravação ao modelo.
3. Com edição autorizada, envie `update_card` com `space`, `id`, a `revision` retornada e a nova descrição em `markdown`. O arquivo de áudio permanece o mesmo.

### Montar esquemas e editar blocos

Use `canvas_schema` para descobrir operações e propriedades de cada tipo e `edit_canvas` com a revisão atual para aplicar um lote de até 60 operações em um Space. As chaves escolhidas no lote permitem conectar ou formatar os novos blocos na mesma chamada.

```json
{
  "space": "projetos",
  "revision": "<revisão retornada por read_space>",
  "operations": [
    {"op":"create","key":"inicio","type":"note","markdown":"## Objetivo","props":{"color":"teal"},"x":24,"y":48},
    {"op":"create","key":"codigo","type":"code","markdown":"fn main() {}","props":{"language":"rust"}},
    {"op":"arrange","ids":["@inicio","@codigo"],"layout":"row","gap":48},
    {"op":"create","type":"arrow","props":{"from":"@inicio","to":"@codigo","head":"arrow"}}
  ]
}
```

Use `placement: "snap"` para alinhar às guias próximas e `placement: "insert"` para abrir espaço numa coluna. `format` copia cores, tamanho ou ambos. `sourceSpace` permite usar como modelo um bloco de outro Space. Em setas curvas, os pontos são relativos ao bloco de origem. Em linhas livres, os pontos são locais ao bloco.

A operação `topic` cria um documento compartilhado e insere o bloco Tópicos no canvas. `read_canvas_data` retorna o caminho e a revisão do documento para `update_document`. Use `data` para tabelas, bases e consultas, e `records` para atualizar registros por ID preservando os demais. `read_canvas_data` pagina registros ou seleciona um `recordId`. Use `put_canvas_image` para arquivos de até 1 MiB, ou uma referência do acervo existente. `remove` desvincula os blocos e suas setas, mantendo arquivos e mídias compartilhados.

Cite outros Spaces com `[[Projetos/2026]]` no Markdown para o app calcular backlinks. Para um card de navegação, use `board` com `props.target` apontando a um Space existente.

### Ícone de um atalho de Space

Use `read_card` para consultar `icon`. O valor `null` indica que o atalho herda o ícone do Space. Em `edit_canvas`, use `icon` em uma operação `create` ou `update` de um bloco `board`. Estes exemplos são operações individuais. Envie cada uma com a revisão atual do Space.

```json
{"op":"update","id":"c_atalho","icon":{"emoji":"🧭"}}
```

```json
{"op":"update","id":"c_atalho","icon":{"image":"<src retornado por put_canvas_image>"}}
```

```json
{"op":"update","id":"c_atalho","icon":null}
```

Omitir `icon` preserva o ícone atual. A imagem pode vir do acervo existente. O título do atalho, seu destino e o ícone do Space de destino são independentes.

### Criar blocos abaixo de outro

Use `below` com o ID de um bloco no mesmo canvas ou uma referência `@chave` criada antes no mesmo lote. O novo bloco herda `x` e `w` por padrão e fica a 24 unidades do bloco de referência. Se outro bloco ocupar o lugar, a criação procura espaço mais abaixo e mantém os vizinhos no lugar. `copyHeight: true` também copia a altura. Campos explícitos `x`, `w` e `h` têm prioridade. Use `below` sem `y` ou `placement`.

```json
{
  "space": "",
  "revision": "<revisão>",
  "operations": [
    {"op":"create","key":"referencia","type":"board","props":{"target":"projetos"},"x":48,"y":24,"w":280,"h":96},
    {"op":"create","key":"atalho","type":"board","props":{"target":"ideias"},"below":"@referencia","copyHeight":true},
    {"op":"create","type":"title","props":{"level":"h3"},"markdown":"Um título que pode quebrar em duas linhas","below":"@atalho"}
  ]
}
```

`create_space`, `create_card` e `create_bookmark` também aceitam `below` e `copyHeight`. Para H3 em `create_card`, envie `"type":"title","level":"h3"`. Em `edit_canvas`, H3 sem altura explícita usa pelo menos a altura padrão do título na interface.

### Diagnosticar chamadas MCP

As coordenadas do canvas aceitam números decimais. É possível reutilizar a geometria de `read_space` nas ferramentas de gravação.

Quando a chamada de uma ferramenta registrada recebe argumentos inválidos, a resposta JSON-RPC `-32602` inclui `data.field`, `data.expected` e `data.reason`. O painel MCP mostra o diagnóstico, a duração no servidor e o número da chamada da sessão. Essa duração cobre a validação e a execução local da chamada, sem medir conexão, revisão de permissões ou tempo de resposta do cliente.


### Consultas com respostas curtas

- `count_spaces` devolve somente o total. Inclui o Space raiz e os Spaces filhos alcançáveis por hierarquia. Atalhos e grupos sincronizados ficam fora dessa contagem.
- `list_spaces(titles: false)` pula a leitura dos títulos. `read_space(summary: true)` devolve apenas o Space, a revisão e a quantidade de blocos.
- `search(compact: true)` omite o caminho e a linha quando já tem o Space e o ID do bloco.
- `edit_canvas(compact: true)` mantém a revisão, a quantidade alterada e as chaves do lote. O histórico preserva o resumo das operações.

A permissão é gravada no workspace e vale para o servidor MCP desta versão. Use a mesma versão do servidor e do desktop para aplicar a política descrita em [Acesso por workspace](#acesso-por-workspace).
