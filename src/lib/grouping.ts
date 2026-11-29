import type { Rule } from "../domain";

/**
 * Fallback category order used before the first scan. The backend sends the real list with every
 * junk scan (`JunkScan.groups`), built from `src-tauri/src/junk_groups.rs`; keep both in sync.
 */
export const GROUP_ORDER = [
  "Sistema",
  "Navegadores",
  "Comunicação",
  "Jogos",
  "Mídia e design",
  "Produtividade",
  "Desenvolvimento",
  "Editores e IDEs",
  "Contêineres e infra",
  "Inteligência artificial",
  "Instaladores",
];

/**
 * Rules bucketed by category, in `order`. Categories the order does not know go last, sorted by
 * name, so an item added by a newer backend never disappears from the review.
 */
export function groupRules(rules: Rule[], order: string[] = GROUP_ORDER): [string, Rule[]][] {
  const rank = new Map(order.map((group, index) => [group, index]));
  const buckets = new Map<string, Rule[]>();
  for (const rule of rules) {
    const group = rule.group || "Outros";
    const bucket = buckets.get(group);
    if (bucket) bucket.push(rule);
    else buckets.set(group, [rule]);
  }
  const last = order.length;
  return [...buckets].sort(([a], [b]) => {
    const delta = (rank.get(a) ?? last) - (rank.get(b) ?? last);
    return delta || a.localeCompare(b, "pt-BR");
  });
}
