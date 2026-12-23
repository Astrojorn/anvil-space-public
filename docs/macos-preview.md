# macOS preview

## English

Experimental test only. Pushing the dedicated review/macos-074 branch in Astrojorn/anvil-space-public starts validation. No fork code or signing secrets are used. Only checksums are recorded in the job summary. The runner discards the app and DMG after the job.

From the repository root on a Mac with Xcode command line tools and Rust, a native build with a stable Tauri 2 CLI uses `cargo tauri build --ci --bundles app,dmg -- --locked`. Outputs are under `target/release/bundle/macos/Anvil Space.app` and `target/release/bundle/dmg/`. For a universal build, reproduce the workflow's CLI installation and PATH, then run

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
cargo tauri build --ci --target universal-apple-darwin --bundles app,dmg -- --locked
git diff --exit-code HEAD -- Cargo.lock
export RUNNER_TEMP="$(mktemp -d)"
bash scripts/macos-preview.sh
```

Universal outputs are under `target/universal-apple-darwin/release/bundle/`. The script requires one DMG and a fresh output directory. It checks both architectures of both executables in the app and mounted image, compares their bytes, then creates `target/macos-preview/`. The CLI is pinned to [the multi-binary fix](https://github.com/tauri-apps/tauri/pull/16470). Replace the git install only after a published stable CLI includes it and passes the same checks.

Test on real Intel and Apple Silicon Macs using disposable profiles. Open the app from Applications, create and reopen a Space, then configure the MCP client to run `/Applications/Anvil Space.app/Contents/MacOS/anvil-space-mcp` over stdio with `--workspace` followed by an existing, authorized disposable workspace path. Check initialization, tool listing and a permitted read. Track Gatekeeper warnings separately. Architecture checks cannot establish runtime compatibility.

Before public distribution, add a microphone purpose string (NSMicrophoneUsageDescription), review the audio input entitlement (com.apple.security.device.audio-input) for the app, and test permission grant and refusal. Use a separate trusted signing job with Developer ID Application and hardened runtime, sign nested executables before the app and disk image, notarize and staple, then verify with codesign, stapler and spctl. No credentials belong in this preview.

## Português

Teste experimental. Um push na branch exclusiva review/macos-074 de Astrojorn/anvil-space-public inicia a validação. O fluxo não usa código de forks nem segredos de assinatura. Apenas os checksums ficam no resumo. O runner descarta o app e o DMG ao terminar.

Na raiz do projeto, com as ferramentas de linha de comando do Xcode, Rust e CLI estável do Tauri 2, use `cargo tauri build --ci --bundles app,dmg -- --locked` para a arquitetura local. O app fica em `target/release/bundle/macos/Anvil Space.app` e o DMG em `target/release/bundle/dmg/`. Para o universal, reproduza a instalação do CLI e o PATH do workflow e execute os comandos acima.

Em `target/universal-apple-darwin/release/bundle/`, o script exige um único DMG, verifica as duas arquiteturas nos dois executáveis, compara as cópias do app com as do DMG montado e cria a pasta nova `target/macos-preview/`. Só substitua a revisão experimental por um CLI estável publicado que inclua a correção e passe nas mesmas verificações.

Em Macs Intel e Apple Silicon com perfis descartáveis, abra o app em Aplicativos, crie e reabra um Space e configure o cliente MCP com o caminho acima via stdio, passando `--workspace` e o caminho de um workspace descartável existente e autorizado. Verifique inicialização, listagem de ferramentas e leitura autorizada. Registre avisos do Gatekeeper separadamente. A inspeção das arquiteturas não comprova a execução.

Antes de distribuir, inclua a justificativa do microfone no Info.plist, revise o direito de entrada de áudio do app e teste aceitar e recusar. Em fluxo protegido separado, use Developer ID Application e hardened runtime. Assine de dentro para fora, incluindo MCP, app e DMG. Faça notarização, anexe os comprovantes e valide com codesign, stapler e spctl.
