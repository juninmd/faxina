import { describe, expect, test } from "bun:test";
import { undoNotice } from "./undo";

describe("undoNotice", () => {
  test("says everything came back", () => {
    expect(undoNotice({ restored: ["/a", "/b"], failed: [] })).toBe("2 itens voltaram ao lugar de origem.");
  });

  test("names what stayed in the trash and why, so nothing looks restored that is not", () => {
    const text = undoNotice({ restored: ["/a"], failed: [{ path: "/b", error: "não está mais na Lixeira" }] });
    expect(text).toContain("1 item voltou");
    expect(text).toContain("1 ficou na Lixeira: não está mais na Lixeira");
  });

  test("never claims a restore when nothing came back", () => {
    const text = undoNotice({ restored: [], failed: [{ path: "/a", error: "use “Colocar de Volta” no Finder" }] });
    expect(text.startsWith("Nada voltou")).toBe(true);
  });
});
