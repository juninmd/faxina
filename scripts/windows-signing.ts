// Writes the Tauri config override that signs the Windows bundles with Azure Artifact Signing.
// Usage (CI, Windows job): bun scripts/windows-signing.ts > signing.conf.json
// Reads AZURE_SIGNING_ENDPOINT, AZURE_SIGNING_ACCOUNT and AZURE_SIGNING_PROFILE (repository
// variables). The values end up in a command line, so each one is checked against a strict shape.

const ENDPOINT = /^https:\/\/[a-z0-9-]+\.codesigning\.azure\.net\/?$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9-]{1,62}$/;

export function signingConfig(env: Record<string, string | undefined>): object {
  const endpoint = env.AZURE_SIGNING_ENDPOINT ?? "";
  const account = env.AZURE_SIGNING_ACCOUNT ?? "";
  const profile = env.AZURE_SIGNING_PROFILE ?? "";
  if (!ENDPOINT.test(endpoint))
    throw new Error("AZURE_SIGNING_ENDPOINT must be https://<region>.codesigning.azure.net");
  if (!NAME.test(account)) throw new Error("AZURE_SIGNING_ACCOUNT must be letters, digits and dashes");
  if (!NAME.test(profile)) throw new Error("AZURE_SIGNING_PROFILE must be letters, digits and dashes");
  return {
    bundle: {
      windows: {
        // -d names the installer in the UAC prompt; %1 is the file Tauri asks to sign.
        signCommand: `artifact-signing-cli -e ${endpoint} -a ${account} -c ${profile} -d Faxina %1`,
      },
    },
  };
}

if (import.meta.main) {
  process.stdout.write(`${JSON.stringify(signingConfig(process.env), null, 2)}\n`);
}
