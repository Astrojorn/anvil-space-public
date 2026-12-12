# Code signing policy

## English

The Windows signing workflow stages the desktop and MCP executables for Authenticode, repackages NSIS using those exact bytes, and stages the installer for its own signature. It verifies the expected publisher certificate and timestamps, compares the embedded executables with the signed inputs, then generates the Tauri updater signature, manifest and checksum. The default workflow run only stages unsigned binaries for inspection. It never publishes a GitHub release.

Before enabling signing:

1. Complete SignPath Foundation onboarding. Enforce MFA and specify the maintainers who can review changes and the approvers who can authorize each signing request. Require manual approval in SignPath. The source branch and release tags must be protected. Restrict the GitHub environment `signpath-windows` to the default branch with approval controls where available.
2. Register the GitHub trusted build system. Import `.signpath/windows-app.xml` and `.signpath/windows-installer.xml` under the matching slugs. Check the version fields against the executable samples. Use only GitHub-hosted runners.
3. Set environment variables `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`, `SIGNPATH_POLICY_SLUG` and `SIGNPATH_CERT_THUMBPRINT`. Set the scoped secret `SIGNPATH_API_TOKEN`. Set `ANVIL_DISTRIBUTION_REPOSITORY`, `ANVIL_UPDATER_PUBLIC_KEY` and the existing Tauri updater key secrets through the environment. Set `SIGNPATH_ENABLED=true` only after approval. Keep the updater public key and distribution URL used by existing installations.
4. Verify a signed upgrade on disposable Windows data, including uninstall. The generated NSIS uninstaller is outside the Authenticode scope of these two requests. Confirm its treatment with SignPath before enabling production signing. Stage the verified artifacts for human review and promote only under a matching new version tag. The legacy Windows release workflow is excluded once SignPath signing is enabled.
5. Publish the signing policy on the home and download pages, listing the role holders and linking the [application privacy notice](privacy.md). Include SignPath attribution once service is granted.

References: [Foundation conditions](https://signpath.org/terms) · [GitHub integration](https://docs.signpath.io/trusted-build-systems/github)

## Português do Brasil

O fluxo envia os executáveis do app e do MCP para assinatura Authenticode, recompõe o instalador NSIS com esses arquivos e solicita a assinatura do instalador. Verifica o certificado, o carimbo de tempo e os executáveis incorporados antes de gerar a assinatura do atualizador Tauri, o manifesto e o checksum. Por padrão, o fluxo apenas prepara arquivos sem assinatura. A publicação passa por revisão humana.

Antes de ativar a assinatura:

1. Conclua a adesão ao SignPath Foundation. Exija MFA, indique os responsáveis pela revisão e pela aprovação de cada solicitação e configure aprovação manual no SignPath. Proteja a branch principal e as tags de release. Restrinja o ambiente GitHub `signpath-windows` à branch principal e use aprovação quando disponível.
2. Cadastre o GitHub como sistema de build confiável. Importe os XMLs de `.signpath/` com os nomes correspondentes, confira a versão nos executáveis de exemplo e use runners hospedados pelo GitHub.
3. Configure as variáveis e os segredos da seção em inglês no ambiente. Ative `SIGNPATH_ENABLED=true` somente após aprovação. Preserve a chave pública do atualizador e o endereço de distribuição usados nas instalações existentes.
4. Teste uma atualização assinada e a desinstalação no Windows com dados descartáveis. O desinstalador gerado pelo NSIS está fora do escopo Authenticode das duas solicitações. Confirme esse ponto com o SignPath antes de ativar o fluxo de produção. Revise os arquivos antes de promovê-los sob uma nova tag correspondente à versão. A ativação exclui o fluxo antigo de release do Windows.
5. Publique a política na página inicial e na página de download, indique quem ocupa cada papel e vincule o [aviso de privacidade](privacy.md). Inclua o crédito ao SignPath após a aprovação.
