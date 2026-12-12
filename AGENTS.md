# Working on Anvil Space

[English](#english) · [Português do Brasil](#português-do-brasil)

## English

## Windows working directory


- Run commands from the directory containing `Cargo.toml`. See the [README](README.md) for running the app and the [development guide](docs/development.md) for verifying changes.
- Consult the [specification](SPEC.md) when changing the `tela: 1` format or the plugin API. Preserve support for existing workspaces and unknown card properties.
- Use native ES modules in `ui/`. The Tauri shell and disk operations live in `src-tauri/` and `crates/tela-core/`.
- Check mouse, focus, and shortcut changes in the native window. Record visible changes under **Unreleased** in the [changelog](CHANGELOG.md).

## Rust review

- For Rust reviews, use BeautifulRust's `rust-review` skill. Consult `rust-best-practices` when you need to substantiate a suggestion. Keep the project's lint configuration.
- Use `anvil-rust-analyzer` on demand to locate definitions, references, and types. The skill starts local read queries when the session server is disabled.

## Performance

- Keep compression, file conversion, and heavy I/O off the UI threads. Use WebView workers or Rust blocking tasks. Never hold the workspace mutex through lengthy I/O.
- Traverse only the requested tree or set of objects. Avoid rereading, remounting, or indexing the entire workspace during navigation or operations on subsets.
- Set limits before allocating and throughout decompression. Prefer streaming, transferable buffers, media references, and direct writes. Keep large payloads out of text controls.
- Write in bounded batches. Record recovery information before making changes and wait for pending writes before rolling back. Avoid serializing the entire journal again for each imported file.
- Check scaling changes in the native window with both small and dense workspaces. Record elapsed time, visible pauses, and the number of reads or writes when the change affects those costs. See the [performance checklist](docs/development.md#import-and-export-performance).

---

## Português do Brasil

# Trabalhar no Anvil Space

## Pasta de trabalho no Windows


- Execute os comandos na pasta que contém `Cargo.toml`. Use o [README](README.md) para rodar o app e o [guia de desenvolvimento](docs/development.md) para verificar mudanças.
- Consulte a [especificação](SPEC.md) ao alterar o formato `tela: 1` ou a API de plugins. Preserve a leitura de workspaces existentes e as propriedades desconhecidas dos cards.
- Mantenha `ui/` em módulos ES nativos. O shell Tauri e as operações de disco ficam em `src-tauri/` e `crates/tela-core/`.
- Verifique mudanças de mouse, foco ou atalhos na janela nativa. Registre mudanças visíveis em **Em desenvolvimento** no [changelog](CHANGELOG.md).

## Revisão Rust

- Em revisões Rust, use a skill `rust-review` do BeautifulRust e consulte `rust-best-practices` quando precisar justificar uma sugestão. Mantenha a configuração de lint do projeto.
- Use `anvil-rust-analyzer` sob demanda para localizar definições, referências e tipos. A skill inicia consultas locais de leitura quando o servidor da sessão está desativado.

## Desempenho

- Mantenha compressão, conversão de arquivos e I/O pesado fora das threads de interface. Use workers na WebView ou tarefas bloqueantes em Rust. Nunca segure o mutex do workspace durante I/O longo.
- Percorra apenas a árvore ou o conjunto de objetos solicitado. Evite releitura, remontagem ou indexação completa em caminhos de navegação e operações sobre subconjuntos.
- Defina limites antes de alocar e durante descompactação. Prefira streaming, buffers transferíveis, mídia por referência e gravação direta. Evite carregar payloads extensos em controles de texto.
- Faça escritas em lotes limitados. Registre a recuperação antes das alterações e espere gravações pendentes terminarem antes de reverter. Evite reserializar o diário inteiro a cada arquivo de uma importação.
- Verifique mudanças de escala com casos pequenos e densos na janela nativa. Registre tempo, pausas observadas e quantidade de leituras ou escritas quando a mudança afetar esses custos. Veja o [roteiro de desempenho](docs/development.md#desempenho-em-importação-e-exportação).
