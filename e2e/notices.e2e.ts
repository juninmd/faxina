import { expect, ipcCalls, open, test } from "./fixtures";

// The toast used to float over the page title, and an empty Órbita swallowed nothing without a word.
test("a notice leaves the page title readable, and an empty Órbita says why nothing happens", async ({ app }) => {
  const notice = app.getByText("Análise concluída. Revise os itens para liberar espaço.");
  await expect(notice).toBeVisible();
  const title = await app.getByRole("heading", { level: 1 }).boundingBox();
  const toast = await notice.boundingBox();
  if (!title || !toast) throw new Error("both elements must be on screen");
  expect(toast.y).toBeGreaterThan(title.y + title.height);

  await app.getByRole("button", { name: "Tirar tudo da Órbita" }).click();
  await app.getByRole("button", { name: /Comandos/ }).click();
  // The palette loads on demand: letters typed before its field has the focus are lost.
  await expect(app.getByRole("textbox", { name: "Buscar comando" })).toBeFocused();
  await app.keyboard.type("Engolir a Órbita");
  await app.keyboard.press("Enter");
  await expect(app.getByText("A Órbita está vazia. Marque algo para engolir antes.")).toBeVisible();
  expect(await ipcCalls(app, "junk_clean")).toEqual([]);
});

test("the disk picker starts without a choice, so the first disk can be chosen", async ({ app }) => {
  await open(app, "Explorar");
  await expect(app.getByRole("combobox", { name: "Escolher disco do mapa" })).toHaveValue("");
});
