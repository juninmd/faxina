import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// `tauri build` refuses to bundle when a Rust crate and its npm package differ in major.minor
// ("Found version mismatched Tauri packages"); CI never bundles, so check the lockfiles here.
const root = join(import.meta.dir, "..");

function cratesFrom(cargoLock: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [, name, version] of cargoLock.matchAll(/^name = "([^"]+)"\nversion = "([^"]+)"/gm)) {
    out.set(name, [...(out.get(name) ?? []), version]);
  }
  return out;
}

function npmFrom(bunLock: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [, pkg, version] of bunLock.matchAll(
    /"@tauri-apps\/(api|plugin-[a-z-]+)": \["@tauri-apps\/\1@([^"]+)"/g,
  )) {
    out.set(pkg, version);
  }
  return out;
}

const minor = (version: string) => version.split(".").slice(0, 2).join(".");

function mismatches(cargoLock: string, bunLock: string): string[] {
  const crates = cratesFrom(cargoLock);
  const found: string[] = [];
  for (const [pkg, version] of npmFrom(bunLock)) {
    const crate = pkg === "api" ? "tauri" : `tauri-${pkg}`;
    for (const crateVersion of crates.get(crate) ?? []) {
      if (minor(crateVersion) !== minor(version))
        found.push(`${crate} (v${crateVersion}) : @tauri-apps/${pkg} (v${version})`);
    }
  }
  return found;
}

test("crates Tauri e pacotes npm têm o mesmo major.minor nos lockfiles", () => {
  const cargoLock = readFileSync(join(root, "src-tauri", "Cargo.lock"), "utf8");
  const bunLock = readFileSync(join(root, "bun.lock"), "utf8");
  expect(npmFrom(bunLock).size).toBeGreaterThan(1);
  expect(mismatches(cargoLock, bunLock)).toEqual([]);
});

test("uma diferença de minor entre crate e pacote npm é apontada", () => {
  const cargoLock = 'name = "tauri"\nversion = "2.12.0"\n\nname = "tauri-plugin-updater"\nversion = "2.14.1"\n';
  const bunLock = [
    '"@tauri-apps/api": ["@tauri-apps/api@2.12.3", "", {}],',
    '"@tauri-apps/plugin-updater": ["@tauri-apps/plugin-updater@2.13.0", "", {}],',
  ].join("\n");
  expect(mismatches(cargoLock, bunLock)).toEqual([
    "tauri-plugin-updater (v2.14.1) : @tauri-apps/plugin-updater (v2.13.0)",
  ]);
});
