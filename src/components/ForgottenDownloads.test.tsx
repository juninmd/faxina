import { describe, expect, test } from "bun:test";
import { act } from "react";
import { button, callsOf, click, instantSwallow, mockIpc, render, rowBox, withDom } from "../../test/dom";
import ForgottenDownloads from "./ForgottenDownloads";

withDom();

const DL = "/home/demo/Downloads";

const shown = async () => {
  const ipc = mockIpc();
  const swallow = instantSwallow();
  const host = await render(
    <ForgottenDownloads swallow={swallow} onDeleted={() => undefined} onRemoved={() => undefined} />,
  );
  return { ipc, swallow, host };
};

describe("ForgottenDownloads", () => {
  test("lists old installers and images with nothing ticked: they are the user's files", async () => {
    const { host } = await shown();
    expect(rowBox(host, `${DL}/distro.iso`).checked).toBe(false);
    expect(rowBox(host, `${DL}/setup-editor.exe`).checked).toBe(false);
  });

  test("an older age asks the backend again and narrows the list", async () => {
    const { ipc, host } = await shown();
    await click(button(host, "12+ meses"));
    expect(callsOf(ipc, "forgotten_downloads").map((c) => c.args.months)).toEqual([6, 12]);
    expect(host.querySelector(`label[data-path="${DL}/distro.iso"]`)).toBeNull();
  });

  test("removal sends only the ticked file, to the trash, through the guarded command", async () => {
    const { ipc, host } = await shown();
    await act(async () => rowBox(host, `${DL}/distro.iso`).click());
    await click(button(host, /para a Lixeira/));
    expect(callsOf(ipc, "delete_paths").map((c) => c.args)).toEqual([
      { paths: [`${DL}/distro.iso`], permanent: false },
    ]);
  });
});
