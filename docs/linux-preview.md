# Linux Preview (x86-64)

[English](#english) · [Português do Brasil](#português-do-brasil)

## English

Use **one** package. The AppImage runs from its current location. The DEB installs the desktop launcher and `anvil-space-mcp` under `/usr/bin`. Both use the same workspace format. Back up an existing workspace before testing a preview.

Extract the GitHub Actions artifact into a new directory. Open a terminal in that directory and check the files against the included SHA-256 list. This detects corruption, but does not authenticate the publisher.

```sh
sha256sum -c SHA256SUMS.txt
```

### AppImage

```sh
chmod +x ./Anvil-Space-*-Linux-Preview-x86_64.AppImage
./Anvil-Space-*-Linux-Preview-x86_64.AppImage
```

If FUSE is unavailable, use `--appimage-extract` and run `./squashfs-root/AppRun`. Keep the AppImage in a permanent location before copying the MCP configuration. If you move it, copy the configuration again.

### Debian / Ubuntu

```sh
sudo apt install ./Anvil-Space-*-Linux-Preview-amd64.deb
anvil-space
```

Remove the package with `sudo apt remove anvil-space`. Install preview updates manually. The Windows updater and native screen color picker are unavailable. Image clipboard support depends on WebKitGTK.

### Build and tests

The [Linux workflow](../.github/workflows/linux-preview.yml) builds on Ubuntu 22.04 with WebKitGTK 4.1. Run it on a pull request or manually from Actions once the workflow is on the default branch. Download the artifact named `Anvil-Space-Linux-Preview-x86_64`. This workflow does not publish a GitHub release.

The [package tests](../scripts/linux-preview.sh) install and remove the DEB on a disposable runner. They check MCP initialization and the creation of a first workspace in isolated home directories under X11 and Wayland. The AppImage is tested after extraction, without a FUSE mount. Before a stable release, test real desktop sessions, GPU rendering, clipboard, audio, file dialogs and upgrades with a copy of an existing workspace.

## Português do Brasil

Escolha **um** pacote. O AppImage roda na pasta em que você o salvar. O DEB instala o atalho no menu de aplicativos e os executáveis em `/usr/bin`. Os dois usam o mesmo formato de workspace. Faça um backup antes de testar a prévia com dados existentes.

Extraia o ZIP do GitHub Actions em uma pasta nova. Abra um terminal nessa pasta e execute `sha256sum -c SHA256SUMS.txt`. Essa verificação detecta arquivos corrompidos, mas não autentica o distribuidor.

- **AppImage** — siga os [comandos do AppImage](#appimage). Se o sistema não tiver FUSE, use `--appimage-extract` e execute `./squashfs-root/AppRun`. Guarde o AppImage em uma pasta fixa antes de copiar a configuração MCP. Se mover o arquivo, copie a configuração novamente.
- **DEB** — siga os [comandos de instalação](#debian--ubuntu). Para desinstalar, use `sudo apt remove anvil-space`.
- **Limitações** — atualize manualmente. O atualizador do Windows e o conta-gotas nativo não estão disponíveis. A cópia de imagens depende do WebKitGTK.

O [fluxo Linux Preview](../.github/workflows/linux-preview.yml) gera os dois pacotes no Ubuntu 22.04 e testa o MCP e a criação do workspace em sessões virtuais X11 e Wayland. O teste usa o AppImage extraído. O fluxo disponibiliza os arquivos no GitHub Actions sem criar uma release pública.
