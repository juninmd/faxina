import { describe, expect, test } from "bun:test";
import { button, callsOf, click, instantSwallow, mockIpc, render, rowBox, withDom } from "../../test/dom";
import { DupesPanel } from "./DupesPanel";

withDom();

const searched = async (options: Parameters<typeof mockIpc>[0] = {}) => {
  const ipc = mockIpc(options);
  const swallow = instantSwallow();
  const host = await render(<DupesPanel swallow={swallow} defaultRoot="/home/demo" />);
  await click(button(host, "Procurar"));
  return { ipc, swallow, host };
};

describe("DupesPanel", () => {
  test("pre-picks every copy but the oldest of each group", async () => {
    const { host } = await searched();
    expect(rowBox(host, "/home/demo/fotos/a.jpg").checked).toBe(false);
    expect(rowBox(host, "/home/demo/backup/a.jpg").checked).toBe(true);
    expect(rowBox(host, "/home/demo/old/a.jpg").checked).toBe(true);
    expect(rowBox(host, "/home/demo/x/b.pdf").checked).toBe(false);
    expect(button(host, /Mandar 3 para a Lixeira/)).toBeTruthy();
  });

  test("the last unpicked copy of a group can never be ticked", async () => {
    const { host } = await searched();
    await click(rowBox(host, "/home/demo/fotos/a.jpg"));
    expect(rowBox(host, "/home/demo/fotos/a.jpg").checked).toBe(false);

    // Freeing a copy lets the user choose a different keeper.
    await click(rowBox(host, "/home/demo/old/a.jpg"));
    await click(rowBox(host, "/home/demo/fotos/a.jpg"));
    expect(rowBox(host, "/home/demo/fotos/a.jpg").checked).toBe(true);
    expect(rowBox(host, "/home/demo/old/a.jpg").checked).toBe(false);
  });

  test("removes only the picked copies, to the trash, after the native confirm", async () => {
    const { ipc, swallow, host } = await searched();
    await click(button(host, /Mandar 3 para a Lixeira/));

    expect(ipc.dialogs).toEqual([expect.stringContaining("Uma cópia de cada grupo é mantida")]);
    const [del] = callsOf(ipc, "delete_paths");
    expect(del.args.permanent).toBe(false);
    expect([...(del.args.paths as string[])].sort()).toEqual([
      "/home/demo/backup/a.jpg",
      "/home/demo/old/a.jpg",
      "/home/demo/y/b.pdf",
    ]);
    expect(swallow.keys).toHaveLength(1);
  });

  test("a cancelled confirm removes nothing and keeps the picks", async () => {
    const { ipc, swallow, host } = await searched({ dialog: "cancel" });
    await click(button(host, /Mandar 3 para a Lixeira/));

    expect(callsOf(ipc, "delete_paths")).toEqual([]);
    expect(swallow.keys).toEqual([]);
    expect(rowBox(host, "/home/demo/old/a.jpg").checked).toBe(true);
  });

  test("a refused file stays listed while the removed ones leave", async () => {
    const { host } = await searched({ failPaths: ["/home/demo/old/a.jpg"] });
    await click(button(host, /Mandar 3 para a Lixeira/));

    expect(host.querySelector('[data-path="/home/demo/backup/a.jpg"]')).toBeNull();
    expect(host.querySelector('[data-path="/home/demo/old/a.jpg"]')).not.toBeNull();
    expect(host.querySelector('[data-path="/home/demo/fotos/a.jpg"]')).not.toBeNull();
  });
});
