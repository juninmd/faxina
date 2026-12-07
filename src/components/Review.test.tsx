import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Rule } from "../domain";
import Review from "./Review";

const rule = (id: string, overrides: Partial<Rule> = {}): Rule => ({
  id,
  name: id,
  app: id,
  group: "Sistema",
  size: 1024 * 1024,
  files: 3,
  path: `C:\\Users\\ana\\AppData\\Local\\${id}`,
  consequence: "recriado sozinho",
  ...overrides,
});

const render = (rules: Rule[]) =>
  renderToStaticMarkup(
    <Review
      rules={rules}
      groups={["Sistema", "Navegadores", "Inteligência artificial"]}
      scanned
      selected={["jogos"]}
      excluded={[]}
      detail={rules[0]}
      onSelect={() => undefined}
      onSelectMany={() => undefined}
      onDetail={() => undefined}
      onExclude={() => undefined}
      onConfirm={() => undefined}
      onScan={() => undefined}
    />,
  );

describe("Review", () => {
  test("shows search, category, status and sort controls", () => {
    const html = render([
      rule("temp", { name: "Temporários", group: "Sistema" }),
      rule("chrome", { name: "Cache do Chrome", group: "Navegadores", path: "C:\\Chrome\\Cache" }),
    ]);
    expect(html).toContain('aria-label="Buscar cache por nome, aplicativo, categoria ou pasta"');
    expect(html).toContain("Todas as categorias");
    expect(html).toContain("Opt-in");
    expect(html).toContain("Tamanho · maior primeiro");
    expect(html).toContain("Nome da pasta");
    expect(html).toContain("Sistema");
    expect(html).toContain("Navegadores");
    expect(html).toContain("Selecionar");
    expect(html).toContain("1 MB");
  });

  test("does not offer select-all for a category made only of opt-in items", () => {
    const html = render([
      rule("models", {
        name: "Modelos",
        group: "Inteligência artificial",
        caution: "baixa de novo",
      }),
    ]);
    expect(html).toContain("Inteligência artificial");
    expect(html).not.toContain(">Selecionar<");
  });

  test("a category header does not read Limpar when every location of its selected cache was left out", () => {
    const one = "C:\\Chrome\\Cache\\one";
    const two = "C:\\Chrome\\Cache\\two";
    const html = renderToStaticMarkup(
      <Review
        rules={[
          rule("chrome", {
            name: "Cache do Chrome",
            group: "Navegadores",
            path: one,
            paths: [one, two],
            locations: [
              { path: one, size: 1024, files: 1 },
              { path: two, size: 1024, files: 1 },
            ],
          }),
        ]}
        groups={["Navegadores"]}
        scanned
        selected={["chrome"]}
        skipped={{ chrome: [one, two] }}
        excluded={[]}
        detail={rule("chrome", { path: one })}
        onSelect={() => undefined}
        onSelectMany={() => undefined}
        onDetail={() => undefined}
        onExclude={() => undefined}
        onConfirm={() => undefined}
        onScan={() => undefined}
      />,
    );
    expect(html).not.toContain(">Limpar<");
    expect(html).toContain(">Selecionar<");
  });

  test("keeps the opt-in warning and the protected state visible", () => {
    const html = render([
      rule("blocked", { name: "Offline", group: "Navegadores", blocked: true }),
      rule("models", { name: "Modelos", group: "Inteligência artificial", caution: "baixa de novo" }),
    ]);
    expect(html).toContain("Protegido · dados pessoais");
    expect(html).toContain("baixa de novo");
  });
});
