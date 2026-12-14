# Assinatura do instalador do Windows e winget

O `release.yml` já sabe assinar o instalador e publicar no winget, mas as duas etapas só ligam
quando as credenciais existem. Sem elas, a release sai como antes: sem assinatura e sem winget.

## Assinatura (Azure Artifact Signing)

Custo: a conta Basic do Azure Artifact Signing (antigo Trusted Signing) cobra uma mensalidade
(cerca de US$ 10 por mês) e exige verificação de identidade.

1. Crie a conta de assinatura, o perfil de certificado (público) e um App Registration com o papel
   *Artifact Signing Certificate Profile Signer* nesse perfil.
2. Em **Settings › Secrets and variables › Actions** do repositório:
   - Variáveis: `AZURE_SIGNING_ENDPOINT` (ex.: `https://wus2.codesigning.azure.net`),
     `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE`.
   - Segredos: `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID`.
3. A próxima release do Windows instala o `artifact-signing-cli` (versão fixa no workflow), gera a
   configuração com `scripts/windows-signing.ts` (que recusa valores fora do formato esperado) e
   passa `--config` para o `tauri build`. A chave do updater continua a mesma.

Para desligar, apague a variável `AZURE_SIGNING_ACCOUNT`.

## winget

1. Envie a primeira versão à mão, uma única vez:
   `wingetcreate new https://github.com/juninmd/faxina/releases/download/vX.Y.Z/Faxina_X.Y.Z_x64-setup.exe`
   e espere o PR no `microsoft/winget-pkgs` ser aceito. Use só o instalador `-setup.exe` (NSIS).
2. Crie as variáveis `WINGET_PACKAGE_ID` (o identificador aceito, ex.: `juninmd.Faxina`),
   `WINGETCREATE_VERSION` (a tag de uma release do `microsoft/winget-create`, sem o `v`) e
   `WINGETCREATE_SHA256` (o SHA-256 do `wingetcreate.exe` dessa release), e o segredo
   `WINGET_TOKEN` (token clássico com o escopo `public_repo`, usado só para abrir o PR no fork).
   Sem versão e hash conferidos, o job falha antes de rodar a ferramenta.
3. Depois de cada release publicada, o job `winget` abre o PR da nova versão com o `wingetcreate`.
   O token vai pela variável de ambiente `WINGET_CREATE_GITHUB_TOKEN`, nunca na linha de comando.

O job roda sem permissões do `GITHUB_TOKEN`; o único segredo que ele vê é o `WINGET_TOKEN`, e só
depois de o hash do `wingetcreate.exe` bater com `WINGETCREATE_SHA256`.
