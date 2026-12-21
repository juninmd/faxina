import { describe, expect, test } from "bun:test";
import { button, callsOf, click, instantSwallow, mockIpc, render, rowBox, shiftClick, withDom } from "../../test/dom";
import type { DeleteReport } from "../lib/api";
import type { OrbitItem } from "../lib/orbit";
import { BigFiles } from "./BigFiles";

withDom();

const file = (name: string) => `/home/demo/Arquivos/${name}`;

const shown = async () => {
  const ipc = mockIpc();
  const orbit: OrbitItem[][] = [];
  const reports: DeleteReport[] = [];
  const host = await render(
    <BigFiles
      swallow={instantSwallow()}
      root="/home/demo"
      onAnalyze={() => undefined}
      onDeleted={(r) => reports.push(r)}
      onOrbit={(items) => orbit.push(items)}
    />,
  );
  return { ipc, host, orbit, reports };
};

describe("BigFiles", () => {
  test("Shift + click takes the range and only that range reaches the trash", async () => {
    const { ipc, host, reports } = await shown();
    await click(rowBox(host, file("backup.zip")));
    await shiftClick(rowBox(host, file("curso.mp4")));
    expect(rowBox(host, file("filme.mkv")).checked).toBe(false);

    await click(button(host, /Mandar 3 para a Lixeira/));
    expect(callsOf(ipc, "delete_paths").map((c) => c.args)).toEqual([
      { paths: ["backup.zip", "maquina.vdi", "curso.mp4"].map(file), permanent: false },
    ]);
    expect(reports).toHaveLength(1);
  });

  test("a range follows the filter on screen: hidden files are never picked", async () => {
    const { host } = await shown();
    await click(button(host, /Vídeos|Mídia/));
    await click(rowBox(host, file("filme.mkv")));
    await shiftClick(rowBox(host, file("curso.mp4")));
    expect(button(host, /para a Lixeira/).textContent).toContain("Mandar 2 ");
  });

  test("the Órbita gets each pick with its size and the panel's name", async () => {
    const { host, orbit } = await shown();
    await click(rowBox(host, file("filme.mkv")));
    await click(button(host, /na Órbita/));
    expect(orbit).toEqual([
      [expect.objectContaining({ path: file("filme.mkv"), size: 5e9, route: "path", source: "Grandes" })],
    ]);
    expect(rowBox(host, file("filme.mkv")).checked).toBe(false);
  });
});
