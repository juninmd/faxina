import { describe, expect, test } from "bun:test";
import { signingConfig } from "./windows-signing";

const ok = {
  AZURE_SIGNING_ENDPOINT: "https://wus2.codesigning.azure.net",
  AZURE_SIGNING_ACCOUNT: "faxina-signing",
  AZURE_SIGNING_PROFILE: "faxina-public",
};

describe("signingConfig", () => {
  test("signs every Windows bundle through Azure Artifact Signing", () => {
    expect(signingConfig(ok)).toEqual({
      bundle: {
        windows: {
          signCommand:
            "artifact-signing-cli -e https://wus2.codesigning.azure.net -a faxina-signing -c faxina-public -d Faxina %1",
        },
      },
    });
  });

  // The values land in a command line run by the bundler: anything shaped like extra arguments
  // or shell syntax must stop the release instead of reaching it.
  test("refuses values that could smuggle arguments or commands", () => {
    expect(() => signingConfig({ ...ok, AZURE_SIGNING_ACCOUNT: "x & calc" })).toThrow();
    expect(() => signingConfig({ ...ok, AZURE_SIGNING_PROFILE: "p -d Evil" })).toThrow();
    expect(() => signingConfig({ ...ok, AZURE_SIGNING_ENDPOINT: "https://evil.example.com" })).toThrow();
    expect(() => signingConfig({ ...ok, AZURE_SIGNING_ENDPOINT: "http://wus2.codesigning.azure.net" })).toThrow();
  });

  test("a missing value is an error, never an unsigned build that claims to be signed", () => {
    expect(() => signingConfig({ ...ok, AZURE_SIGNING_PROFILE: undefined })).toThrow();
  });
});
