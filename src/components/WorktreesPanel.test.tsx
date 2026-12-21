import { describe, expect, test } from "bun:test";
import { button, callsOf, click, instantSwallow, mockIpc, render, rowBox, shiftClick, withDom } from "../../test/dom";
import { WorktreesPanel } from "./WorktreesPanel";

withDom();

const SYNCED = "/home/demo/repo-wt1";
const LOCAL = "/home/demo/repo-wt2";
const DEFINITIVE = "/home/demo/repo-wt3";
const LOCKED = "/home/demo/repo-wt4";

const searched = async () => {
  const ipc = mockIpc();
  const swallow = instantSwallow();
  const host = await render(<WorktreesPanel swallow={swallow} defaultRoot="/home/demo" />);
  await click(button(host, "Procurar repositórios"));
  return { ipc, swallow, host };
};

const damageSwitch = (host: HTMLElement) => {
  const box = [...host.querySelectorAll("label")]
    .find((l) => /com perda definitiva/.test(l.textContent ?? ""))
    ?.querySelector("input");
  if (!box) throw new Error("no damage switch");
  return box;
};

describe("WorktreesPanel", () => {
  test("only what git calls synced is pre-picked, and locked or definitive rows cannot be picked", async () => {
    const { host } = await searched();
    expect(rowBox(host, SYNCED).checked).toBe(true);
    for (const path of [LOCAL, DEFINITIVE, LOCKED]) expect(rowBox(host, path).checked).toBe(false);
    expect(rowBox(host, SYNCED).disabled).toBe(false);
    expect(rowBox(host, LOCAL).disabled).toBe(false);
    expect(rowBox(host, DEFINITIVE).disabled).toBe(true);
    expect(rowBox(host, LOCKED).disabled).toBe(true);
  });

  test("select-all takes only the eligible rows", async () => {
    const { host } = await searched();
    await click(button(host, "Marcar todos os elegíveis"));
    expect(rowBox(host, SYNCED).checked).toBe(true);
    expect(rowBox(host, LOCAL).checked).toBe(true);
    expect(rowBox(host, DEFINITIVE).checked).toBe(false);
    expect(rowBox(host, LOCKED).checked).toBe(false);
  });

  test("the damage switch unlocks definitive rows, and turning it off drops their picks", async () => {
    const { host } = await searched();
    await click(damageSwitch(host));
    expect(rowBox(host, DEFINITIVE).disabled).toBe(false);
    expect(rowBox(host, LOCKED).disabled).toBe(true);

    await click(rowBox(host, DEFINITIVE));
    await click(damageSwitch(host));
    expect(rowBox(host, DEFINITIVE).checked).toBe(false);
    expect(rowBox(host, DEFINITIVE).disabled).toBe(true);
    expect(rowBox(host, SYNCED).checked).toBe(true);
  });

  test("a Shift range over locked and definitive rows leaves them out: it grants nothing new", async () => {
    const { host } = await searched();
    await click(damageSwitch(host));
    await click(rowBox(host, DEFINITIVE));
    await click(damageSwitch(host));
    // The anchor is now a row that can no longer be picked: only the clicked row changes.
    await shiftClick(rowBox(host, LOCAL));
    expect(rowBox(host, LOCAL).checked).toBe(true);
    for (const path of [DEFINITIVE, LOCKED]) expect(rowBox(host, path).checked).toBe(false);
  });

  test("each row is removed with its own opt-in, never one widened for the batch", async () => {
    const { ipc, host } = await searched();
    await click(damageSwitch(host));
    for (const path of [LOCAL, DEFINITIVE]) await click(rowBox(host, path));
    await click(button(host, /Remover 3/));

    expect(ipc.dialogs).toEqual([expect.stringContaining("podem se perder de vez")]);
    const calls = callsOf(ipc, "delete_worktrees").map((c) => c.args);
    expect(calls).toHaveLength(3);
    expect(calls).toEqual(
      expect.arrayContaining([
        { paths: [SYNCED], optIn: "synced" },
        { paths: [LOCAL], optIn: "local" },
        { paths: [DEFINITIVE], optIn: "definitive" },
      ]),
    );
    expect(callsOf(ipc, "delete_paths")).toEqual([]);
    expect(host.querySelector(`[data-path="${SYNCED}"]`)).toBeNull();
    expect(host.querySelector(`[data-path="${LOCKED}"]`)).not.toBeNull();
  });
});
