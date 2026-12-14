import { expect, holeDone, ipcCalls, ipcDialogs, open, test } from "./fixtures";

// The critical path of a disk cleaner: what the user picked is what reaches the backend, the
// destination they chose travels with it, and backing out removes nothing.

test.describe("caches: pick, confirm, remove", () => {
  test("the recommended picks go to the trash by ID, and opt-in items stay out", async ({ app }) => {
    await open(app, "Limpar");
    await app.getByRole("button", { name: "Continuar" }).click();

    const dialog = app.getByRole("dialog", { name: "Para onde vai o que está na Órbita?" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio", { name: /Enviar à Lixeira/ })).toBeChecked();
    expect(await ipcCalls(app, "junk_clean")).toEqual([]);

    await dialog.getByRole("button", { name: "Engolir agora" }).click();
    // The trash keeps the bytes on disk: the hole must not call them freed.
    await expect(app.getByText("enviados à Lixeira", { exact: true })).toBeVisible();
    await holeDone(app);

    const [clean, ...more] = await ipcCalls(app, "junk_clean");
    expect(more).toEqual([]);
    expect(clean.args.permanent).toBe(false);
    expect(clean.args.scanId).toBe(7);
    expect([...(clean.args.ids as string[])].sort()).toEqual(["npm", "tmp"]);
    expect(await ipcCalls(app, "delete_paths")).toEqual([]);
  });

  test("backing out of the dialog removes nothing", async ({ app }) => {
    await open(app, "Limpar");
    const dialog = app.getByRole("dialog");

    await app.getByRole("button", { name: "Continuar" }).click();
    await app.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await app.getByRole("button", { name: "Continuar" }).click();
    await dialog.getByRole("button", { name: "Voltar" }).click();
    await expect(dialog).toHaveCount(0);

    await app.getByRole("button", { name: "Continuar" }).click();
    await dialog.getByRole("button", { name: "Fechar confirmação" }).click();
    await expect(dialog).toHaveCount(0);

    const removals = (await ipcCalls(app)).filter((c) => /^(junk_clean|delete_)/.test(c.cmd));
    expect(removals).toEqual([]);
  });

  test("Simular asks for a dry run and removes nothing", async ({ app }) => {
    await open(app, "Limpar");
    await app.getByRole("button", { name: "Continuar" }).click();
    const dialog = app.getByRole("dialog");

    await dialog.getByRole("button", { name: "Simular" }).click();
    await expect(dialog.getByRole("status")).toContainText("Nada foi removido.");

    expect(await ipcCalls(app, "junk_preview")).toHaveLength(1);
    expect(await ipcCalls(app, "junk_clean")).toEqual([]);
  });

  test("a permanent removal needs its own acknowledgement, which never carries over", async ({ app }) => {
    await open(app, "Limpar");
    await app.getByRole("button", { name: "Continuar" }).click();
    const dialog = app.getByRole("dialog");
    const go = dialog.getByRole("button", { name: "Engolir agora" });
    const ack = dialog.getByRole("checkbox", { name: /não pode ser desfeita/ });

    await dialog.getByRole("radio", { name: /Excluir permanentemente/ }).check();
    await expect(go).toBeDisabled();
    await ack.check();
    await expect(go).toBeEnabled();

    // Switching away and back asks again.
    await dialog.getByRole("radio", { name: /Enviar à Lixeira/ }).check();
    await dialog.getByRole("radio", { name: /Excluir permanentemente/ }).check();
    await expect(ack).not.toBeChecked();
    await expect(go).toBeDisabled();

    await ack.check();
    await go.click();
    await holeDone(app);

    const [clean] = await ipcCalls(app, "junk_clean");
    expect(clean.args.permanent).toBe(true);
  });
});

test.describe("duplicates: one copy of each group always stays", () => {
  test("the panel's delete sends only the picked copies to the trash", async ({ app }) => {
    await open(app, "Limpar", "Duplicatas");
    await app.getByRole("button", { name: "Procurar", exact: true }).click();

    // The default rule keeps the oldest copy of each group.
    const remove = app.getByRole("button", { name: /Mandar 3 para a Lixeira/ });
    await expect(remove).toBeVisible();
    await expect(app.getByRole("checkbox", { name: "/home/demo/fotos/a.jpg" })).not.toBeChecked();
    // The last unpicked copy of a group cannot be ticked.
    await app.getByRole("checkbox", { name: "/home/demo/fotos/a.jpg" }).click();
    await expect(app.getByRole("checkbox", { name: "/home/demo/fotos/a.jpg" })).not.toBeChecked();

    await remove.click();
    await expect.poll(async () => (await ipcCalls(app, "delete_paths")).length).toBe(1);
    await holeDone(app);

    expect(await ipcDialogs(app)).toEqual([expect.stringContaining("Uma cópia de cada grupo é mantida")]);
    const [del] = await ipcCalls(app, "delete_paths");
    expect(del.args.permanent).toBe(false);
    expect([...(del.args.paths as string[])].sort()).toEqual([
      "/home/demo/backup/a.jpg",
      "/home/demo/old/a.jpg",
      "/home/demo/y/b.pdf",
    ]);
    // Removed rows leave the list, and a group down to its keeper is no longer a duplicate.
    await expect(app.locator("label[data-path]")).toHaveCount(0);
  });

  test.describe("when the native confirm is cancelled", () => {
    test.use({ ipc: { dialog: "cancel" } });

    test("nothing is removed", async ({ app }) => {
      await open(app, "Limpar", "Duplicatas");
      await app.getByRole("button", { name: "Procurar", exact: true }).click();
      await app.getByRole("button", { name: /Mandar 3 para a Lixeira/ }).click();

      await expect.poll(() => ipcDialogs(app)).toHaveLength(1);
      expect(await ipcCalls(app, "delete_paths")).toEqual([]);
      await expect(app.getByRole("checkbox", { name: "/home/demo/old/a.jpg" })).toBeChecked();
    });
  });

  test.describe("when a file is in use", () => {
    test.use({ ipc: { failPaths: ["/home/demo/old/a.jpg"] } });

    test("the refused copy stays listed and visible", async ({ app }) => {
      await open(app, "Limpar", "Duplicatas");
      await app.getByRole("button", { name: "Procurar", exact: true }).click();
      await app.getByRole("button", { name: /Mandar 3 para a Lixeira/ }).click();
      await expect.poll(async () => (await ipcCalls(app, "delete_paths")).length).toBe(1);
      await holeDone(app);

      const kept = app.locator('label[data-path="/home/demo/old/a.jpg"]');
      await expect(kept).toBeVisible();
      await expect(kept).toHaveCSS("opacity", "1");
      await expect(app.locator('label[data-path="/home/demo/backup/a.jpg"]')).toHaveCount(0);
    });
  });
});

test.describe("Órbita: one confirmation for everything queued", () => {
  test("duplicates and caches leave together with the destination picked once", async ({ app }) => {
    await open(app, "Limpar", "Duplicatas");
    await app.getByRole("button", { name: "Procurar", exact: true }).click();
    await app.getByRole("button", { name: "Pôr 3 na Órbita" }).click();

    const tray = app.getByRole("complementary", { name: "Órbita" });
    await expect(tray.getByRole("button", { name: /Tirar a\.jpg da Órbita/ })).toHaveCount(2);
    await tray.getByRole("button", { name: /^Engolir/ }).click();

    const dialog = app.getByRole("dialog");
    await dialog.getByRole("radio", { name: /Excluir permanentemente/ }).check();
    await dialog.getByRole("checkbox", { name: /não pode ser desfeita/ }).check();
    await dialog.getByRole("button", { name: "Engolir agora" }).click();
    await holeDone(app);

    const [del, ...moreDeletes] = await ipcCalls(app, "delete_paths");
    expect(moreDeletes).toEqual([]);
    expect(del.args.permanent).toBe(true);
    expect([...(del.args.paths as string[])].sort()).toEqual([
      "/home/demo/backup/a.jpg",
      "/home/demo/old/a.jpg",
      "/home/demo/y/b.pdf",
    ]);
    const [clean] = await ipcCalls(app, "junk_clean");
    expect(clean.args.permanent).toBe(true);
    expect([...(clean.args.ids as string[])].sort()).toEqual(["npm", "tmp"]);
  });
});

test.describe("repositories: git's verdict bounds the opt-in", () => {
  test("locked rows cannot be picked and each removal carries its own level", async ({ app }) => {
    await open(app, "Limpar", "Repositórios");
    await app.getByRole("button", { name: "Procurar repositórios" }).click();

    const row = (name: string) => app.getByRole("checkbox", { name: new RegExp(`/home/demo/${name}\\b`) });
    await expect(row("repo-wt4")).toBeDisabled();
    await expect(row("repo-wt3")).toBeDisabled();

    await app.getByRole("button", { name: "Marcar todos os elegíveis" }).click();
    await expect(row("repo-wt1")).toBeChecked();
    await expect(row("repo-wt2")).toBeChecked();
    await expect(row("repo-wt3")).not.toBeChecked();

    await app.getByRole("button", { name: /^Remover 2/ }).click();
    await expect.poll(async () => (await ipcCalls(app, "delete_worktrees")).length).toBe(2);
    await holeDone(app);

    const calls = (await ipcCalls(app, "delete_worktrees")).map((c) => c.args);
    expect(calls).toEqual(
      expect.arrayContaining([
        { paths: ["/home/demo/repo-wt1"], optIn: "synced" },
        { paths: ["/home/demo/repo-wt2"], optIn: "local" },
      ]),
    );
    expect(calls).toHaveLength(2);
    expect(await ipcCalls(app, "delete_paths")).toEqual([]);
  });
});

for (const viewport of [
  { width: 960, height: 640 },
  { width: 1280, height: 720 },
]) {
  test(`the scan notice never covers the review's Continuar button at ${viewport.width}px`, async ({ app }) => {
    await app.setViewportSize(viewport);
    await open(app, "Limpar");
    const notice = app.getByText("Análise concluída. Revise os itens para liberar espaço.");
    await expect(notice).toBeVisible();
    const go = await app.getByRole("button", { name: "Continuar" }).boundingBox();
    const toast = await notice.boundingBox();
    if (!go || !toast) throw new Error("both elements must be on screen");
    const crossY = toast.y < go.y + go.height && go.y < toast.y + toast.height;
    const crossX = toast.x < go.x + go.width && go.x < toast.x + toast.width;
    expect(crossX && crossY).toBe(false);
    // Clicking right away works: nothing sits on top of the button while the notice is up.
    await app.getByRole("button", { name: "Continuar" }).click({ timeout: 2_000 });
    await expect(app.getByRole("dialog")).toBeVisible();
  });
}
