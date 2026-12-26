// Retakes the README pictures (docs/img) with the real interface and the invented computer of `readme-demo.ts`.
// Usage: PW_CHROMIUM=<path to Chromium> bun scripts/readme-shots.ts [name...]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { createServer } from "vite";
import { installIpcMock } from "../test/ipc-mock";
import { README_DEMO } from "./readme-demo";

const root = join(import.meta.dirname, "..");
const out = (name: string) => join(root, "docs/img", `${name}.webp`);
const only = process.argv.slice(2);
const wanted = (name: string) => !only.length || only.includes(name);

const server = await createServer({
  root,
  configFile: join(root, "vite.config.ts"),
  logLevel: "error",
  server: { port: Number(process.env.PORT ?? 1430) },
});
await server.listen();
const url = server.resolvedUrls?.local[0] ?? "";
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });

/** 1600 px wide WebP through CDP, because `page.screenshot` only writes PNG and JPEG. */
async function save(page: Page, name: string, part?: string): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const view = page.viewportSize() ?? { width: 1280, height: 810 };
  const box = (part && (await page.locator(part).boundingBox())) || { x: 0, y: 0, ...view };
  // CDP ignores the device scale factor of the page, so the clip sets the final width.
  const clip = { ...box, scale: 1600 / box.width };
  const { data } = await cdp.send("Page.captureScreenshot", { format: "webp", quality: 88, clip });
  writeFileSync(out(name), Buffer.from(data, "base64"));
  console.log(`docs/img/${name}.webp`);
}

async function app(): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 810 },
    locale: "pt-BR",
    reducedMotion: "reduce",
    // The interface copy follows the system it runs on; the demo computer is a Windows one.
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  });
  await page.addInitScript(installIpcMock, README_DEMO);
  await page.goto(url);
  // The "analysis done" notice would cover the pictures.
  await page.getByRole("button", { name: "Dispensar aviso" }).click();
  return page;
}

async function go(page: Page, space: string, tab: string): Promise<void> {
  await page.locator("nav button.rail-item", { hasText: space }).first().click();
  await page.getByRole("tab", { name: tab }).click();
}

const shots: Record<string, () => Promise<Page>> = {
  overview: () => app(),
  map: async () => {
    const page = await app();
    await go(page, "Explorar", "Mapa");
    await page.getByRole("button", { name: "Mapear pasta pessoal" }).click();
    await page.setViewportSize({ width: 1280, height: 920 });
    await page.getByRole("button", { name: "Expandir mapa" }).click();
    return page;
  },
  rings: async () => {
    const page = await shots.map();
    await page.getByRole("button", { name: "Anéis" }).click();
    return page;
  },
  caches: async () => {
    const page = await app();
    await go(page, "Limpar", "Caches");
    await page.getByText("Itens encontrados").evaluate((el) => el.scrollIntoView());
    await page.locator("main").evaluate((el) => el.scrollBy(0, -110));
    return page;
  },
  dupes: async () => {
    const page = await app();
    await go(page, "Limpar", "Duplicatas");
    await page.getByRole("button", { name: "Procurar", exact: true }).click();
    return page;
  },
  search: async () => {
    const page = await app();
    await go(page, "Explorar", "Mapa");
    await page.getByRole("button", { name: "Mapear pasta pessoal" }).click();
    await page.getByRole("tab", { name: "Buscar" }).click();
    await page.getByPlaceholder("Nome ou padrão").fill("*");
    return page;
  },
  growth: async () => {
    const page = await app();
    await go(page, "Explorar", "Mapa");
    await page.getByRole("button", { name: "Mapear pasta pessoal" }).click();
    await page.getByRole("tab", { name: "Cresceu" }).click();
    return page;
  },
  worktrees: async () => {
    const page = await app();
    await go(page, "Limpar", "Repositórios");
    await page.getByRole("button", { name: "Procurar repositórios" }).click();
    return page;
  },
};

for (const [name, open] of Object.entries(shots)) {
  if (!wanted(name)) continue;
  const page = await open();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(1200);
  // The map pictures show only the map: the header and the tray are in every other one.
  await save(page, name, name === "map" || name === "rings" ? ".native-map" : undefined);
  await page.close();
}

if (wanted("banner")) {
  const uri = (file: string, type: string) =>
    `data:${type};base64,${readFileSync(join(root, file)).toString("base64")}`;
  const page = await browser.newPage({ viewport: { width: 1600, height: 800 } });
  await page.addInitScript(installIpcMock, README_DEMO);
  // The app's own page, emptied, so the banner uses its fonts.
  await page.goto(url);
  await page.evaluate(
    ([icon, shot]) => {
      document.body.innerHTML = `
      <div style="position:fixed;inset:0;z-index:99;overflow:hidden;color:#f4f4fb;font-family:var(--font-sans);
        background:radial-gradient(60% 70% at 85% 15%,#ff6a3d2e,transparent 70%),radial-gradient(50% 60% at 10% 95%,#4f7dd62b,transparent 70%),#07080f">
        <div style="position:absolute;left:90px;top:170px;width:760px">
          <div style="display:flex;align-items:center;gap:26px;font-size:116px;font-weight:800;letter-spacing:-.045em;line-height:1">
            <img src="${icon}" width="128" height="128" alt="">Faxina</div>
          <p style="margin:44px 0 0;font-size:41px;font-weight:700;line-height:1.25;letter-spacing:-.02em">Veja onde foi parar seu espaço<br>
            e mande o lixo para <span style="color:#ffae4a">um buraco negro.</span></p>
          <p style="margin:26px 0 0;font-size:24px;line-height:1.5;color:#a9abc2">Mapa do disco, limpeza de caches e caça a duplicatas<br>num app nativo leve, feito com Tauri e Rust.</p>
        </div>
        <img src="${shot}" alt="" style="position:absolute;left:880px;top:96px;width:1150px;border-radius:18px;border:1px solid #2b2d45;
          box-shadow:0 50px 120px #000c;transform:perspective(2200px) rotateY(-14deg) rotateX(3deg)">
      </div>`;
    },
    [uri("assets/icon.svg", "image/svg+xml"), uri("docs/img/overview.webp", "image/webp")],
  );
  await page.waitForTimeout(500);
  await save(page, "banner");
}

await browser.close();
await server.close();
