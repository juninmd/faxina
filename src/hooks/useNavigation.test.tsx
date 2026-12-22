import { afterEach, describe, expect, test } from "bun:test";
import { act } from "react";
import { render, withDom } from "../../test/dom";
import { setMotionPref } from "../lib/motion";
import { useNavigation } from "./useNavigation";

withDom();

const doc = document as unknown as { startViewTransition?: (cb: () => void) => void };
let morphs = 0;
let nav: ReturnType<typeof useNavigation> | undefined;

function Probe() {
  nav = useNavigation();
  return <p>{nav.page}</p>;
}

afterEach(() => {
  // Removes the override and uncovers the real user agent.
  Reflect.deleteProperty(navigator, "userAgent");
  localStorage.removeItem("faxina.motion");
  delete doc.startViewTransition;
  morphs = 0;
});

async function visit(userAgent: string) {
  Object.defineProperty(navigator, "userAgent", { value: userAgent, configurable: true });
  setMotionPref("always");
  doc.startViewTransition = (cb) => {
    morphs += 1;
    cb();
  };
  const host = await render(<Probe />);
  await act(async () => nav?.setPage("map"));
  return host.textContent;
}

describe("useNavigation", () => {
  // A view transition took the whole app down on Linux (WebKitGTK without the DMABUF renderer).
  test("changes page without a view transition on Linux, and keeps the morph on Windows", async () => {
    expect(await visit("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15")).toBe("map");
    expect(morphs).toBe(0);
    expect(await visit("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("map");
    expect(morphs).toBe(1);
  });
});
