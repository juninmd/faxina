import { describe, expect, test } from "bun:test";
import { failureHint } from "./failureHint";

describe("failureHint", () => {
  test("names the program holding the files instead of the raw OS error", () => {
    for (const reason of [
      "O arquivo já está sendo usado por outro processo. (os error 32); aberto em ApCent.exe",
      "C:\\Users\\a\\AppData\\Local\\Temp\\x.log está aberto em ApCent.exe",
    ]) {
      const hint = failureHint(reason);
      expect(hint?.program).toBe("ApCent.exe");
      expect(hint?.text).not.toContain("os error");
      expect(hint?.text).toContain("Feche o programa");
    }
  });

  test("a held file without a known program still says what to do", () => {
    expect(failureHint("x.log está aberto em outro programa")).toEqual({
      text: "Outro programa ainda está usando parte desses arquivos. Feche-o e limpe de novo.",
    });
  });

  test("other reasons pass through and an empty one shows nothing", () => {
    expect(failureHint("o caminho é longo demais para a Lixeira")?.text).toBe(
      "o caminho é longo demais para a Lixeira",
    );
    expect(failureHint(undefined)).toBeNull();
    expect(failureHint("  ")).toBeNull();
  });
});
