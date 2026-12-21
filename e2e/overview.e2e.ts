import { expect, ipcCalls, open, test } from "./fixtures";

// The home screen's main button has to do something: the analysis already queues the recommended
// caches, so offering to queue them again was a click with no effect.

test("the home button swallows what the analysis queued, and queues it again once removed", async ({ app }) => {
  const tray = app.getByRole("complementary", { name: "Órbita" });
  await expect(tray.getByRole("button", { name: "Tirar Cache de pacotes da Órbita" })).toBeVisible();

  await app.getByRole("button", { name: "Engolir a Órbita" }).click();
  const dialog = app.getByRole("dialog", { name: "Para onde vai o que está na Órbita?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Voltar" }).click();
  expect(await ipcCalls(app, "junk_clean")).toEqual([]);

  await tray.getByRole("button", { name: "Tirar Cache de pacotes da Órbita" }).click();
  await app.getByRole("button", { name: /^Pôr .+ na Órbita$/ }).click();
  await expect(tray.getByRole("button", { name: "Tirar Cache de pacotes da Órbita" })).toBeVisible();
  await expect(app.getByRole("button", { name: "Engolir a Órbita" })).toBeVisible();
});

test("selection toggles say they unselect, never that they clean", async ({ app }) => {
  await open(app, "Limpar");
  await expect(app.getByRole("button", { name: "Desmarcar" }).first()).toBeVisible();
  await expect(app.getByRole("button", { name: "Limpar", exact: true })).toHaveCount(0);

  await open(app, "Limpar", "Duplicatas");
  await app.getByRole("button", { name: "Procurar", exact: true }).click();
  await expect(app.getByRole("button", { name: "Desmarcar cópias" }).first()).toBeVisible();

  // The tray's reset and the trash's permanent "Esvaziar" no longer share a name.
  await expect(app.getByRole("button", { name: "Tirar tudo da Órbita" })).toBeVisible();
});
