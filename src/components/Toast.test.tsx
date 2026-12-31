import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { act } from "react";
import { button, render, withDom } from "../../test/dom";
import { useNotice } from "../hooks/useNotice";
import Toast from "./Toast";

withDom();

const timers = spyOn(globalThis, "setTimeout");
afterEach(() => timers.mockClear());
const countdowns = () => timers.mock.calls.filter(([, ms]) => ms === 15000).length;

let api: ReturnType<typeof useNotice> | undefined;

function Probe({ paused }: { paused: boolean }) {
  api = useNotice(paused);
  return <Toast {...api} />;
}

const setup = async (paused = false) => {
  const host = await render(<Probe paused={paused} />);
  const say = (...args: Parameters<ReturnType<typeof useNotice>["setNotice"]>) =>
    act(async () => api?.setNotice(...args));
  return { host, say };
};

describe("Toast", () => {
  test("a failure never wears the success check, uses alert urgency, and the next notice starts clean", async () => {
    const { host, say } = await setup();
    await say("Nada voltou.", null, "error");
    expect(host.querySelector("[data-tone]")?.getAttribute("data-tone")).toBe("error");
    expect(host.querySelector('[role="alert"]')?.getAttribute("aria-live")).toBe("assertive");
    await say("Pronto.");
    expect(host.querySelector("[data-tone]")?.getAttribute("data-tone")).toBe("ok");
    expect(host.querySelector('[role="status"]')?.getAttribute("aria-live")).toBe("polite");
  });

  test("the time to undo only counts while the notice can be seen", async () => {
    const undo = { label: "Desfazer", run: () => undefined };
    const covered = await setup(true);
    await covered.say("1 item removido.", undo);
    expect(button(covered.host, "Desfazer")).toBeDefined();
    expect(countdowns()).toBe(0);
    const visible = await setup();
    await visible.say("1 item removido.", undo);
    expect(countdowns()).toBe(1);
  });
});
