import { describe, expect, test } from "bun:test";
import { button, click, mockIpc, render, withDom } from "../../test/dom";
import TrendChart from "./TrendChart";

withDom();

describe("TrendChart", () => {
  test("shows every saved scan and flags a folder that grew in all of them", async () => {
    mockIpc();
    const host = await render(<TrendChart root="/home/demo" />);
    expect(host.textContent).toContain("últimas 3 análises");
    expect(host.textContent).toContain("Cresceu em todos os 2 intervalos");
    // The latest interval is picked first; the older one answers a click.
    await click(button(host, /\+5,59 GB/));
    expect(button(host, /\+5,59 GB/).getAttribute("aria-pressed")).toBe("true");
  });

  test("stays out of the way for a folder the history does not hold", async () => {
    mockIpc();
    const host = await render(<TrendChart root="/elsewhere" />);
    expect(host.textContent).toBe("");
  });
});
