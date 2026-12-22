import { describe, expect, test } from "bun:test";
import { mockIpc, render, withDom } from "../../test/dom";
import type { ViewNode } from "../lib/api";
import { Sidebar } from "./Sidebar";

withDom();

const node = (path: string): ViewNode =>
  ({
    path,
    name: path,
    size: 625,
    files: 1,
    modified: 0,
    kind: "other",
    isDir: true,
    children: [],
  }) as unknown as ViewNode;

const show = (path: string) => {
  mockIpc();
  return render(
    <Sidebar
      selection={node(path)}
      root="/home/ana"
      scanTotal={10_000}
      suggestions={[]}
      disk={null}
      marked={new Map()}
      onToggleMark={() => undefined}
    />,
  );
};

describe("Sidebar", () => {
  test("offers to mark a folder, but not the mapped folder itself: the backend refuses it", async () => {
    expect((await show("/home/ana/videos")).textContent).toContain("Marcar para excluir");
    expect((await show("/home/ana")).textContent).not.toContain("Marcar para excluir");
  });

  test("the share uses the decimal comma, like every other number", async () => {
    expect((await show("/home/ana/videos")).textContent).toMatch(/6,[23]%/);
  });
});
