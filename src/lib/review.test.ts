import { describe, expect, test } from "bun:test";
import type { Rule } from "../domain";
import { folderName, reviewSections, ruleMatches, sortRules } from "./review";

const rule = (id: string, overrides: Partial<Rule> = {}): Rule => ({
  id,
  name: id,
  app: id,
  group: "Sistema",
  size: 100,
  files: 1,
  path: `C:\\Users\\ana\\AppData\\Local\\${id}`,
  ...overrides,
});

const filters = (overrides: Partial<Parameters<typeof ruleMatches>[1]> = {}) => ({
  query: "",
  group: "all",
  status: "all" as const,
  ...overrides,
});

describe("folderName", () => {
  test("takes the last Windows and POSIX segment", () => {
    expect(folderName(rule("a", { path: "C:\\Users\\ana\\AppData\\Local\\Cache" }))).toBe("Cache");
    expect(folderName(rule("b", { path: "/home/ana/.cache/huggingface/hub" }))).toBe("hub");
  });

  test("uses the first location when there are many", () => {
    expect(folderName(rule("c", { paths: ["D:/models/llm", "E:/models/image"] }))).toBe("llm");
  });
});

describe("ruleMatches", () => {
  test("matches name, app, category and folder without accents or case", () => {
    const r = rule("x", {
      name: "Modelos do Unsloth",
      app: "Unsloth",
      group: "Inteligência artificial",
      path: "C:\\Users\\ana\\.unsloth",
    });
    const selected = new Set<string>();
    const excluded = new Set<string>();
    for (const query of ["unsloth", "MODELOS", "inteligencia", "artificial"]) {
      expect(ruleMatches(r, filters({ query }), selected, excluded)).toBe(true);
    }
    expect(ruleMatches(r, filters({ query: "chrome" }), selected, excluded)).toBe(false);
  });

  test("requires every typed word in any order", () => {
    const r = rule("x", { name: "Modelos do Unsloth", app: "Unsloth" });
    const selected = new Set<string>();
    const excluded = new Set<string>();
    expect(ruleMatches(r, filters({ query: "unsloth modelos" }), selected, excluded)).toBe(true);
    expect(ruleMatches(r, filters({ query: "unsloth chrome" }), selected, excluded)).toBe(false);
  });

  test("filters by category and by status", () => {
    const normal = rule("normal");
    const cautious = rule("optin", { caution: "baixa de novo", group: "Jogos" });
    const busy = rule("busy", { busy: true });
    const blocked = rule("blocked", { blocked: true });
    const ignored = rule("ignored", { group: "Jogos" });
    const selected = new Set(["normal", "ignored"]);
    const excluded = new Set(["ignored"]);

    expect(ruleMatches(cautious, filters({ group: "Jogos" }), selected, excluded)).toBe(true);
    expect(ruleMatches(normal, filters({ group: "Jogos" }), selected, excluded)).toBe(false);
    expect(ruleMatches(normal, filters({ status: "selected" }), selected, excluded)).toBe(true);
    expect(ruleMatches(ignored, filters({ status: "selected" }), selected, excluded)).toBe(false);
    expect(ruleMatches(cautious, filters({ status: "optin" }), selected, excluded)).toBe(true);
    expect(ruleMatches(normal, filters({ status: "optin" }), selected, excluded)).toBe(false);
    expect(ruleMatches(busy, filters({ status: "busy" }), selected, excluded)).toBe(true);
    expect(ruleMatches(blocked, filters({ status: "protected" }), selected, excluded)).toBe(true);
    expect(ruleMatches(ignored, filters({ status: "protected" }), selected, excluded)).toBe(true);
    expect(ruleMatches(normal, filters({ status: "protected" }), selected, excluded)).toBe(false);
  });
});

describe("sortRules", () => {
  const rules = [
    rule("small", { name: "Zebra", size: 10, path: "C:/b/zeta" }),
    rule("big", { name: "alfa", size: 900, path: "C:/a/alfa" }),
    rule("mid", { name: "Média", size: 100, path: "C:/c/media" }),
  ];

  test("sorts by size in both directions", () => {
    expect(sortRules(rules, "size-desc").map((r) => r.id)).toEqual(["big", "mid", "small"]);
    expect(sortRules(rules, "size-asc").map((r) => r.id)).toEqual(["small", "mid", "big"]);
  });

  test("sorts by item name and by folder name, accent-insensitively", () => {
    expect(sortRules(rules, "name").map((r) => r.name)).toEqual(["alfa", "Média", "Zebra"]);
    expect(sortRules(rules, "folder").map((r) => r.id)).toEqual(["big", "mid", "small"]);
  });

  test("does not mutate the input", () => {
    const input = [...rules];
    sortRules(input, "size-desc");
    expect(input.map((r) => r.id)).toEqual(["small", "big", "mid"]);
  });
});

describe("reviewSections", () => {
  const rules = [
    rule("s1", { group: "Sistema", size: 50, files: 2 }),
    rule("s2", { group: "Sistema", size: 300, files: 3 }),
    rule("j1", { group: "Jogos", size: 1000, files: 5 }),
    rule("j2", { group: "Jogos", size: 10, files: 1, caution: "opt-in" }),
  ];

  test("keeps the category order and sorts inside each one", () => {
    const sections = reviewSections(rules, ["Sistema", "Jogos"], filters(), "name", [], []);
    expect(sections.map((s) => s.group)).toEqual(["Sistema", "Jogos"]);
    expect(sections[0].rules.map((r) => r.id)).toEqual(["s1", "s2"]);
    expect(sections[1].rules.map((r) => r.id)).toEqual(["j1", "j2"]);
    expect(sections[1].size).toBe(1010);
    expect(sections[1].files).toBe(6);
  });

  test("orders categories by total size when sorting by size", () => {
    const sections = reviewSections(rules, ["Sistema", "Jogos"], filters(), "size-desc", [], []);
    expect(sections.map((s) => s.group)).toEqual(["Jogos", "Sistema"]);
    expect(sections[0].size).toBe(1010);
  });

  test("totals and sections follow the filters", () => {
    const sections = reviewSections(rules, ["Sistema", "Jogos"], filters({ query: "s2" }), "size-desc", [], []);
    expect(sections).toHaveLength(1);
    expect(sections[0].group).toBe("Sistema");
    expect(sections[0].size).toBe(300);
    expect(sections[0].files).toBe(3);
  });

  test("returns nothing when no rule matches", () => {
    expect(reviewSections(rules, ["Sistema"], filters({ query: "nada" }), "category", [], [])).toEqual([]);
  });
});
