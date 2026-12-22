import { expect, ipcCalls, open, test } from "./fixtures";

// Real browsers put the Shift key on the click that a label forwards to its checkbox; happy-dom cannot
// prove that, so the range is checked here through the row the user actually clicks.
test("Shift + click on a row takes the range, without selecting text", async ({ app }) => {
  await open(app, "Explorar", "Grandes");
  await app.getByText("backup.zip", { exact: true }).click();
  await app.getByText("curso.mp4", { exact: true }).click({ modifiers: ["Shift"] });

  await expect(app.getByRole("button", { name: /Mandar 3 para a Lixeira/ })).toBeVisible();
  expect(await app.evaluate(() => getSelection()?.toString())).toBe("");
  expect(await ipcCalls(app, "delete_paths")).toEqual([]);
});
