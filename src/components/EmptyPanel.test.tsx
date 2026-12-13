import { describe, expect, test } from "bun:test";
import { button, callsOf, click, instantSwallow, mockIpc, render, withDom } from "../../test/dom";
import { EmptyPanel } from "./EmptyPanel";

withDom();

const searched = async (options: Parameters<typeof mockIpc>[0] = {}) => {
  const ipc = mockIpc(options);
  const swallow = instantSwallow();
  const host = await render(<EmptyPanel swallow={swallow} defaultRoot="/home/demo" />);
  await click(button(host, /^Procurar/));
  return { ipc, swallow, host };
};

const boxes = (host: HTMLElement) => [...host.querySelectorAll<HTMLInputElement>("ul input[type=checkbox]")];

describe("EmptyPanel", () => {
  test("nothing is picked until the user asks", async () => {
    const { host } = await searched();
    expect(boxes(host)).toHaveLength(2);
    expect(boxes(host).some((b) => b.checked)).toBe(false);
  });

  test("folders go to the trash and dangling links only through their own command", async () => {
    const { ipc, host } = await searched();
    await click(button(host, /Marcar todos|Selecionar todos/));
    await click(button(host, /^Limpar/));

    expect(ipc.dialogs).toEqual([expect.stringContaining("só o link, nunca o destino")]);
    expect(callsOf(ipc, "delete_paths").map((c) => c.args)).toEqual([
      { paths: ["/home/demo/vazia"], permanent: false },
    ]);
    expect(callsOf(ipc, "delete_broken_links").map((c) => c.args)).toEqual([{ paths: ["/home/demo/link-quebrado"] }]);
    expect(boxes(host)).toHaveLength(0);
  });

  test("a cancelled confirm removes nothing", async () => {
    const { ipc, swallow, host } = await searched({ dialog: "cancel" });
    await click(button(host, /Marcar todos|Selecionar todos/));
    await click(button(host, /^Limpar/));

    expect(swallow.keys).toEqual([]);
    expect(ipc.calls.filter((c) => c.cmd.startsWith("delete_"))).toEqual([]);
  });
});
