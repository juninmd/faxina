import { describe, expect, test } from "bun:test";
import type { Rule } from "../domain";
import { GROUP_ORDER, groupRules } from "./grouping";

const rule = (id: string, group: string): Rule => ({
  id,
  name: id,
  app: id,
  group,
  size: 1,
  files: 1,
  path: `/tmp/${id}`,
  consequence: "test",
});

describe("groupRules", () => {
  test("orders categories the way the review should read them", () => {
    const rules = [
      rule("jar", "Instaladores"),
      rule("ollama", "Inteligência artificial"),
      rule("docker", "Contêineres e infra"),
      rule("windsurf", "Editores e IDEs"),
      rule("node", "Desenvolvimento"),
      rule("office", "Produtividade"),
      rule("figma", "Mídia e design"),
      rule("steam", "Jogos"),
      rule("discord", "Comunicação"),
      rule("chrome", "Navegadores"),
      rule("temp", "Sistema"),
    ];
    expect(groupRules(rules).map(([group]) => group)).toEqual(GROUP_ORDER);
  });

  test("keeps the rules inside a category in the order they arrived", () => {
    const rules = [rule("b", "Jogos"), rule("a", "Sistema"), rule("c", "Jogos")];
    const groups = groupRules(rules);
    expect(groups.map(([group]) => group)).toEqual(["Sistema", "Jogos"]);
    expect(groups[1][1].map((r) => r.id)).toEqual(["b", "c"]);
  });

  test("puts a category the order does not know last, alphabetically", () => {
    const groups = groupRules([rule("x", "Zeta"), rule("y", "Alfa"), rule("s", "Sistema")]);
    expect(groups.map(([group]) => group)).toEqual(["Sistema", "Alfa", "Zeta"]);
  });

  test("buckets an empty group name under Outros", () => {
    expect(groupRules([rule("x", "")]).map(([group]) => group)).toEqual(["Outros"]);
  });

  test("returns nothing for no rules", () => {
    expect(groupRules([])).toEqual([]);
  });
});
