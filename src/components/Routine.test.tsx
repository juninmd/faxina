import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_SETTINGS } from "../domain";
import type { MotionPref } from "../lib/motion";
import Routine from "./Routine";

const render = (motion: MotionPref, storageError = false) =>
  renderToStaticMarkup(
    <Routine
      settings={DEFAULT_SETTINGS}
      rules={[]}
      history={[]}
      update={() => undefined}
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
});
