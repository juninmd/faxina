import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_SETTINGS } from "../domain";
import type { MotionPref } from "../lib/motion";
import Routine from "./Routine";

const render = (motion: MotionPref, storageError = false, settings = DEFAULT_SETTINGS, backgroundError = "") =>
  renderToStaticMarkup(
    <Routine
      settings={settings}
      rules={[]}
      history={[]}
      update={() => undefined}
      onBackground={() => undefined}
      backgroundError={backgroundError}
      storageError={storageError}
      motion={motion}
      onMotion={() => undefined}
    />,
  );

describe("Routine", () => {
  // The animation choice left the rail; it must still be reachable, or Windows users with
  // "Animation effects" off could never turn the black hole back on.
  test("offers all three animation choices with the current one checked", () => {
    const html = render("always");
    expect(html).toContain('role="radiogroup" aria-label="Animações"');
    expect(html.match(/type="radio"/g)?.length).toBe(3);
    expect(html).toMatch(/checked=""\/><span class="capitalize">sempre</);
    expect(html.match(/name="motion" checked=""/g)?.length).toBe(1);
  });

  test("only says something about storage when saving failed", () => {
    expect(render("system")).not.toContain("Não foi possível salvar");
    expect(render("system", true)).toContain("Não foi possível salvar");
  });

  // The login start only makes sense for a routine that exists; it must never turn on by itself.
  test("offers the closed-app notice only when the routine or the disk warning is on, and off by default", () => {
    const off = render("system", false, { ...DEFAULT_SETTINGS, lowDisk: 0 });
    expect(off).toMatch(/aria-label="Avisar mesmo com o Faxina fechado"[^>]*disabled=""/);
    expect(off).toContain("o lembrete aparece quando você abrir o Faxina");
    const on = render("system", false, { ...DEFAULT_SETTINGS, schedule: true, background: true });
    expect(on).toContain("a notificação chega no horário escolhido");
    expect(on).not.toMatch(/aria-label="Avisar mesmo com o Faxina fechado"[^>]*disabled=""/);
    // The low-disk warning is on by default and also needs the app running to reach the user.
    const disk = render("system");
    expect(disk).not.toMatch(/aria-label="Avisar mesmo com o Faxina fechado"[^>]*disabled=""/);
    expect(disk).toMatch(/<option value="10" selected="">Avisar quando sobrar menos de 10%/);
  });

  test("says why the login start could not change", () => {
    expect(render("system", false, DEFAULT_SETTINGS, "Não foi possível ligar")).toContain('role="alert"');
  });
});
