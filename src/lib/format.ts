const UNITS = ["B", "KB", "MB", "GB", "TB"];

// `Number#toLocaleString` with options builds a new `Intl.NumberFormat` on every call, which is the
// bulk of a render that lists hundreds of sizes (and of every CountUp frame). One formatter per
// precision, built on first use, gives the same text.
const formatters = new Map<number, Intl.NumberFormat>();
/** `n` in pt-BR with at most `digits` decimals, e.g. 1234.5 → "1.234,5". */
export function formatNumber(n: number, digits = 3): string {
  let f = formatters.get(digits);
  if (!f) {
    f = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: digits });
    formatters.set(digits, f);
  }
  return f.format(n);
}

const digitsFor = (v: number, i: number) => (v >= 100 || i === 0 ? 0 : v >= 10 ? 1 : 2);

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  let i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), UNITS.length - 1);
  let v = bytes / 1024 ** i;
  // 1023,99 KB rounds up to "1.024 KB": promote to the next unit instead.
  if (i < UNITS.length - 1 && Math.round(v) >= 1024) {
    i += 1;
    v = bytes / 1024 ** i;
  }
  return `${formatNumber(v, digitsFor(v, i))} ${UNITS[i]}`;
}

/** Splits "12,4 GB" into number and unit so the UI can style them apart. */
export function splitBytes(bytes: number): [string, string] {
  const [n, u] = formatBytes(bytes).split(" ");
  return [n, u];
}

export function formatCount(n: number): string {
  const oneDecimal = (x: number) => formatNumber(x, 1);
  // 999.950 rounds up to "1.000 mil": promote to "1 mi".
  if (n >= 1e6 || Math.round((n / 1e3) * 10) / 10 >= 1000) return `${oneDecimal(n / 1e6)} mi`;
  if (n >= 1e3) return `${oneDecimal(n / 1e3)} mil`;
  return formatNumber(n);
}

/** "1 grupo", "3 grupos": the count with the noun agreeing in number. */
export function countOf(n: number, one: string, many: string): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

/** What a removal did, for the notice: empty folders and links weigh nothing, so they are counted instead. */
export function sentText(freed: number, items: number): string {
  return freed > 0 ? `${formatBytes(freed)} enviados à Lixeira` : countOf(items, "item removido", "itens removidos");
}

export function formatAge(epochSecs: number, now = Date.now()): string {
  if (!epochSecs) return "—";
  const secs = Math.max(0, now / 1000 - epochSecs);
  const table: [number, string, string][] = [
    [31536000, "ano", "anos"],
    [2592000, "mês", "meses"],
    [86400, "dia", "dias"],
    [3600, "hora", "horas"],
    [60, "minuto", "minutos"],
  ];
  for (const [unit, one, many] of table) {
    const v = Math.floor(secs / unit);
    if (v >= 1) return `há ${v} ${v === 1 ? one : many}`;
  }
  return "agora";
}

export function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function parentOf(path: string, root: string): string | null {
  if (path === root) return null;
  const idx = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  if (idx <= 0) return root;
  const parent = path.slice(0, idx);
  return parent.length < root.length ? root : parent;
}
