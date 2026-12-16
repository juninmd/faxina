import { expect, holeDone, ipcCalls, open, test } from "./fixtures";

// Undo brings back only what the last removal sent to the trash: the webview never names paths.

test("Desfazer after a removal to the trash asks the backend to restore that removal", async ({ app }) => {
  await open(app, "Limpar", "Duplicatas");
  await app.getByRole("button", { name: "Procurar", exact: true }).click();
  await app.getByRole("button", { name: /Mandar 3 para a Lixeira/ }).click();
  await expect.poll(async () => (await ipcCalls(app, "delete_paths")).length).toBe(1);
  await holeDone(app);

  await app.getByRole("button", { name: "Desfazer", exact: true }).click();
  await expect(app.getByText("3 itens voltaram ao lugar de origem.")).toBeVisible();
  const [restore, ...more] = await ipcCalls(app, "restore_last");
  expect(more).toEqual([]);
  expect(restore.args).toEqual({});
});
