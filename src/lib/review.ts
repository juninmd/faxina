import type { Rule } from "../domain";
import { groupRules } from "./grouping";

export type ReviewStatus = "all" | "selected" | "optin" | "busy" | "protected";
export type ReviewSort = "category" | "size-desc" | "size-asc" | "name" | "folder";

export interface ReviewFilters {
  query: string;
  /** Category name, or `all`. */
  group: string;
  status: ReviewStatus;
}

export interface ReviewSection {
  group: string;
  rules: Rule[];
  size: number;
  files: number;
}

// `normalize(...).toLocaleLowerCase` plus `localeCompare(..., "pt-BR")` allocate and build a new
// collator on every comparison; a sort of a few hundred rules calls this thousands of times per
// keystroke. Fold strings once and reuse one pt-BR collator.
const folded = new Map<string, string>();
const collator = new Intl.Collator("pt-BR");

const fold = (s: string) => {
  const cached = folded.get(s);
  if (cached !== undefined) return cached;
  const value = s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");
  if (folded.size >= 5000) folded.clear();
  folded.set(s, value);
  return value;
};

/** Last segment of the first location: the folder people recognize in the review. */
export function folderName(rule: Rule): string {
  const path = rule.paths?.[0] || rule.path;
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function ruleMatches(
  rule: Rule,
  filters: ReviewFilters,
  selected: ReadonlySet<string>,
  excluded: ReadonlySet<string>,
): boolean {
  if (filters.group !== "all" && rule.group !== filters.group) return false;

  switch (filters.status) {
    case "selected":
      if (!selected.has(rule.id) || rule.blocked || excluded.has(rule.id)) return false;
      break;
    case "optin":
      if (!rule.caution) return false;
      break;
    case "busy":
      if (!rule.busy) return false;
      break;
    case "protected":
      if (!rule.blocked && !excluded.has(rule.id)) return false;
      break;
    default:
      break;
  }

  const words = fold(filters.query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = fold(
    [rule.name, rule.app, rule.group, folderName(rule), ...(rule.paths?.length ? rule.paths : [rule.path])].join(" "),
  );
  return words.every((word) => haystack.includes(word));
}

const byText = (a: string, b: string) => collator.compare(fold(a), fold(b));

/** A copy of the rules in the requested order; ties fall back to the display name. */
export function sortRules(rules: Rule[], sort: ReviewSort): Rule[] {
  const sorted = [...rules];
  switch (sort) {
    case "size-desc":
      sorted.sort((a, b) => b.size - a.size || byText(a.name, b.name));
      break;
    case "size-asc":
      sorted.sort((a, b) => a.size - b.size || byText(a.name, b.name));
      break;
    case "name": {
      const keyed = sorted.map((rule) => ({ rule, name: fold(rule.name) }));
      keyed.sort((a, b) => collator.compare(a.name, b.name));
      return keyed.map((entry) => entry.rule);
    }
    case "folder": {
      const keyed = sorted.map((rule) => ({ rule, name: fold(rule.name), folder: fold(folderName(rule)) }));
      keyed.sort((a, b) => collator.compare(a.folder, b.folder) || collator.compare(a.name, b.name));
      return keyed.map((entry) => entry.rule);
    }
    default:
      break;
  }
  return sorted;
}

/**
 * The review list: filter, then bucket by category, sort inside and (for size sorts) order the
 * categories by what they weigh. Totals always describe what is visible after the filters.
 */
export function reviewSections(
  rules: Rule[],
  groups: string[],
  filters: ReviewFilters,
  sort: ReviewSort,
  selected: Iterable<string>,
  excluded: Iterable<string>,
): ReviewSection[] {
  const selectedSet = new Set(selected);
  const excludedSet = new Set(excluded);
  const visible = rules.filter((rule) => ruleMatches(rule, filters, selectedSet, excludedSet));
  const sections = groupRules(visible, groups).map(([group, members]) => {
    const ordered = sortRules(members, sort);
    return {
      group,
      rules: ordered,
      size: ordered.reduce((sum, rule) => sum + rule.size, 0),
      files: ordered.reduce((sum, rule) => sum + rule.files, 0),
    };
  });
  if (sort === "size-desc") {
    sections.sort((a, b) => b.size - a.size || byText(a.group, b.group));
  } else if (sort === "size-asc") {
    sections.sort((a, b) => a.size - b.size || byText(a.group, b.group));
  }
  return sections;
}
