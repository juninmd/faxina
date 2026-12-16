import { afterEach, describe, expect, test } from "bun:test";
import { button, callsOf, click, mockIpc, render, withDom } from "../../test/dom";
import VirtualDisksCard from "./VirtualDisksCard";

withDom();

const agent = Object.getOwnPropertyDescriptor(Navigator.prototype, "userAgent");
const pretend = (ua: string) => Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true });

afterEach(() => {
  // Back to the prototype's getter, so other tests see the real agent.
  delete (navigator as { userAgent?: string }).userAgent;
  if (agent) Object.defineProperty(Navigator.prototype, "userAgent", agent);
});

describe("VirtualDisksCard", () => {
  test("compacts the disk the user picked, by the path the backend listed", async () => {
    pretend("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
    const ipc = mockIpc();
    const host = await render(<VirtualDisksCard />);
    await click(button(host, "Compactar"));
    expect(callsOf(ipc, "compact_vdisk").map((c) => c.args)).toEqual([
      { path: "C:/Users/demo/AppData/Local/Docker/wsl/disk/docker_data.vhdx" },
    ]);
    expect(host.textContent).toContain("devolvidos, nada apagado");
  });

  test("never asks outside Windows, where these disks do not exist", async () => {
    pretend("Mozilla/5.0 (X11; Linux x86_64)");
    const ipc = mockIpc();
    const host = await render(<VirtualDisksCard />);
    expect(callsOf(ipc, "find_vdisks")).toEqual([]);
    expect(host.textContent).toBe("");
  });
});
