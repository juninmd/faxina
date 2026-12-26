// The invented Windows computer shown in the README pictures. Nothing here is read from a disk.
import type { BigFile, DupGroup, JunkItem, Kind, Suggestion, ViewNode, Worktree } from "../src/lib/api";
import type { IpcMockOptions } from "../test/ipc-mock";

const GB = 1024 ** 3;
const DAY = 86_400;
const now = Math.floor(Date.now() / 1000);
const HOME = "C:\\Users\\ana";
const at = (path: string) => `${HOME}\\${path}`;

type Leaf = [name: string, gb: number, kind: Kind, extra?: { days?: number; files?: number; keep?: boolean }];
type Branch = { name: string; kind: Kind; clean?: boolean; children: (Leaf | Branch)[] };

const RECLAIMABLE = new Set<Kind>(["cache", "build"]);

function grow(node: Leaf | Branch, parent: string, clean = false): ViewNode {
  if (Array.isArray(node)) {
    const [name, gb, kind, extra = {}] = node;
    const isDir = !/\.\w{2,5}$/.test(name);
    return {
      name,
      path: `${parent}\\${name}`,
      size: Math.round(gb * GB),
      files: extra.files ?? (isDir ? Math.round(gb * 900) + 12 : 1),
      modified: now - (extra.days ?? 20) * DAY,
      kind,
      isDir,
      grouped: false,
      reclaimable: clean || (isDir && RECLAIMABLE.has(kind) && !extra.keep),
      children: [],
    };
  }
  const path = parent ? `${parent}\\${node.name}` : HOME;
  const children = node.children.map((c) => grow(c, path, clean || node.clean)).sort((a, b) => b.size - a.size);
  return {
    name: node.name,
    path,
    size: children.reduce((sum, c) => sum + c.size, 0),
    files: children.reduce((sum, c) => sum + c.files, 0),
    modified: Math.max(...children.map((c) => c.modified)),
    kind: node.kind,
    isDir: true,
    grouped: false,
    reclaimable: Boolean(clean || node.clean),
    children,
  };
}

const tree = grow(
  {
    name: "ana",
    kind: "media",
    children: [
      {
        name: "AppData",
        kind: "apps",
        children: [
          {
            name: "Local",
            kind: "apps",
            children: [
              { name: "Docker", kind: "apps", children: [["docker_data.vhdx", 14.6, "apps", { days: 2 }]] },
              { name: "pnpm", kind: "cache", clean: true, children: [["store", 4.2, "cache", { files: 61_200 }]] },
              {
                name: "npm-cache",
                kind: "cache",
                clean: true,
                children: [["_cacache", 3.1, "cache", { files: 38_400 }]],
              },
              {
                name: "Google",
                kind: "apps",
                children: [
                  ["Cache", 2.4, "cache", { files: 18_200, days: 0 }],
                  ["Extensions", 0.4, "apps"],
                ],
              },
              {
                name: "Programs",
                kind: "apps",
                children: [
                  ["Microsoft VS Code", 0.9, "apps"],
                  ["Obsidian", 0.4, "apps"],
                ],
              },
              ["Temp", 1.2, "cache", { files: 5_100, days: 1 }],
            ],
          },
          {
            name: "Roaming",
            kind: "apps",
            children: [
              ["Spotify", 2.4, "cache", { files: 7_900 }],
              ["Code", 0.7, "cache", { files: 2_200 }],
              ["discord", 0.5, "cache"],
            ],
          },
        ],
      },
      {
        name: "Projetos",
        kind: "build",
        children: [
          {
            name: "motor-rust",
            kind: "build",
            children: [
              ["target", 6.4, "build", { files: 21_300, days: 41 }],
              ["src", 0.02, "code"],
              [".git", 0.2, "git"],
            ],
          },
          {
            name: "ml-experimentos",
            kind: "build",
            children: [
              ["dados", 3.6, "documents", { days: 95 }],
              [".venv", 4.1, "build", { files: 30_100, days: 95 }],
              ["modelos", 2.8, "other", { days: 95 }],
            ],
          },
          {
            name: "loja-web",
            kind: "build",
            children: [
              ["node_modules", 1.6, "build", { files: 48_000, days: 12 }],
              [".next", 1.3, "build", { days: 12 }],
              ["public", 0.4, "media"],
            ],
          },
        ],
      },
      {
        name: "Fotos",
        kind: "media",
        children: [
          {
            name: "2026",
            kind: "media",
            children: [
              ["Chapada", 5.3, "media"],
              ["Aniversário", 2.9, "media"],
              ["Celular", 4.4, "media"],
            ],
          },
          {
            name: "2025",
            kind: "media",
            children: [
              ["Litoral", 4.1, "media"],
              ["Celular", 5.7, "media"],
            ],
          },
          ["RAW", 6.9, "media", { days: 300 }],
        ],
      },
      {
        name: "Vídeos",
        kind: "media",
        children: [
          {
            name: "Viagem",
            kind: "media",
            children: [
              ["drone.mov", 5.1, "media", { days: 310 }],
              ["dia-01.mp4", 4.2, "media", { days: 310 }],
              ["dia-02.mp4", 3.6, "media", { days: 310 }],
            ],
          },
          {
            name: "Gravações",
            kind: "media",
            children: [
              ["aula-react.mkv", 2.1, "media", { days: 380 }],
              ["live-março.mkv", 5.3, "media", { days: 260 }],
            ],
          },
        ],
      },
      {
        name: "Documentos",
        kind: "documents",
        children: [
          { name: "Máquinas virtuais", kind: "other", children: [["dev-ubuntu.vhdx", 18.2, "other", { days: 400 }]] },
          ["Faculdade", 2.6, "documents", { days: 200 }],
          ["Contratos", 0.9, "documents", { days: 60 }],
        ],
      },
      {
        name: "Downloads",
        kind: "archives",
        children: [
          ["Windows11_x64.iso", 6.1, "archives", { days: 390 }],
          ["ubuntu-24.04-desktop.iso", 5.8, "archives", { days: 370 }],
          ["setup-editor.exe", 4.4, "apps", { days: 210 }],
          ["backup-fotos-antigo.zip", 3.3, "archives", { days: 420 }],
        ],
      },
      {
        name: "Jogos",
        kind: "apps",
        children: [
          ["Aventura", 6.9, "apps"],
          ["Corrida", 5.8, "apps"],
          ["Puzzle", 3.8, "apps"],
        ],
      },
    ],
  },
  "",
);

const all: ViewNode[] = [];
const walk = (n: ViewNode) => {
  all.push(n);
  n.children.forEach(walk);
};
walk(tree);

const big: BigFile[] = all
  .filter((n) => !n.isDir)
  .sort((a, b) => b.size - a.size)
  .map(({ path, name, size, modified, kind }) => ({ path, name, size, modified, kind }));

const REASON: Partial<Record<Kind, string>> = {
  build: "Artefato de build: o projeto recria quando precisar",
  cache: "Cache: o app baixa de novo",
};
const suggestions: Suggestion[] = all
  .filter((n) => n.reclaimable && !n.children.length)
  .sort((a, b) => b.size - a.size)
  .slice(0, 8)
  .map(({ path, name, size, kind }) => ({ path, name, size, kind, reason: REASON[kind] ?? "" }));

const cache = (
  id: string,
  label: string,
  group: string,
  gb: number,
  files: number,
  path: string,
  extra: Partial<JunkItem> = {},
): JunkItem => ({
  id,
  label,
  group,
  size: Math.round(gb * GB),
  files,
  paths: [path],
  ...extra,
});
const junk = {
  scanId: 1,
  groups: [
    "Sistema",
    "Navegadores",
    "Comunicação",
    "Mídia e design",
    "Desenvolvimento",
    "Editores e IDEs",
    "Contêineres e infra",
    "Inteligência artificial",
  ],
  items: [
    cache("temp", "Temporários antigos", "Sistema", 1.2, 5_100, at("AppData\\Local\\Temp")),
    cache("wer", "Relatórios de erro", "Sistema", 0.2, 87, at("AppData\\Local\\Microsoft\\Windows\\WER")),
    cache(
      "chrome",
      "Cache de páginas",
      "Navegadores",
      2.4,
      18_200,
      at("AppData\\Local\\Google\\Chrome\\User Data\\Default\\Cache"),
    ),
    cache("firefox", "Cache do Firefox", "Navegadores", 0.5, 4_600, at("AppData\\Local\\Mozilla\\Firefox\\Profiles")),
    cache("discord", "Cache do Discord", "Comunicação", 0.5, 2_900, at("AppData\\Roaming\\discord\\Cache")),
    cache("spotify", "Cache de músicas e capas", "Mídia e design", 2.4, 7_900, at("AppData\\Local\\Spotify\\Storage")),
    cache("npm", "Cache do npm", "Desenvolvimento", 3.1, 38_400, at("AppData\\Local\\npm-cache")),
    cache("pnpm-store", "Store do pnpm", "Desenvolvimento", 4.2, 61_200, at("AppData\\Local\\pnpm\\store")),
    cache("pip", "Cache do pip", "Desenvolvimento", 0.8, 1_300, at("AppData\\Local\\pip\\Cache")),
    cache("cargo", "Cache de crates", "Desenvolvimento", 1.7, 9_800, at(".cargo\\registry\\cache")),
    cache("vscode", "Cache e logs do VS Code", "Editores e IDEs", 0.7, 2_200, at("AppData\\Roaming\\Code\\Cache")),
    cache("hf", "Modelos do Hugging Face", "Inteligência artificial", 13.4, 42, at(".cache\\huggingface"), {
      caution: "Modelos baixados: o próximo uso baixa tudo de novo.",
    }),
  ],
};

const copy = (hash: string, gb: number, files: [string, number][]): DupGroup => ({
  hash,
  size: Math.round(gb * GB),
  files: files.map(([path, days]) => ({ path, modified: now - days * DAY })),
});
const duplicates = [
  copy("a1", 3.3, [
    [at("Downloads\\backup-fotos-antigo.zip"), 420],
    ["D:\\Backup\\backup-fotos-antigo.zip", 400],
  ]),
  copy("b2", 2.1, [
    [at("Vídeos\\Gravações\\aula-react.mkv"), 380],
    [at("Downloads\\aula-react (1).mkv"), 90],
    [at("Documentos\\Faculdade\\aula-react.mkv"), 61],
  ]),
  copy("c3", 0.7, [
    [at("Fotos\\2025\\Litoral\\video-praia.mp4"), 330],
    [at("Fotos\\2025\\Celular\\video-praia.mp4"), 320],
  ]),
];

const checkout = (path: string, branch: string, gb: number, days: number, extra: Partial<Worktree> = {}): Worktree => ({
  path,
  kind: "worktree",
  branch,
  head: "9f2c1ab",
  modified: now - days * DAY,
  size: Math.round(gb * GB),
  files: 48_200,
  ignored: 46_100,
  allowance: "synced",
  reason: null,
  ahead: 0,
  changes: 0,
  ...extra,
});

const grew = (path: string, before: number, after: number) => ({
  path: at(path),
  before: before * GB,
  beforeKnown: true,
  after: after * GB,
  growth: (after - before) * GB,
});
const total = tree.size;
const grown = [
  grew("AppData\\Local\\Docker", 8.1, 14.6),
  grew("Projetos\\motor-rust\\target", 2.2, 6.4),
  grew("Vídeos\\Gravações", 3.9, 7.4),
  grew("AppData\\Local\\pnpm\\store", 1.6, 4.2),
];
const step = (gb: number) => ({ delta: gb * GB, grown: grown.slice(0, 2) });
const disk = { mount: "C:\\", total: 512 * GB, free: 41.7 * GB, readOnly: false };

export const README_DEMO: IpcMockOptions = {
  home: HOME,
  tree,
  answers: {
    list_disks: [disk, { mount: "D:\\", total: 1024 * GB, free: 612 * GB, readOnly: false }],
    disk_info: disk,
    recycle_bin_info: { bytes: 6.2 * GB, items: 318 },
    get_suggestions: suggestions,
    get_growth: { root: HOME, previousAt: now - 14 * DAY, delta: 16.8 * GB, grown },
    get_trend: {
      root: HOME,
      points: [31.2, 24.5, 16.8, 0].map((gb, i) => ({ takenAt: now - (3 - i) * 14 * DAY, total: total - gb * GB })),
      steps: [step(6.7), step(7.7), step(16.8)],
      steady: [at("AppData\\Local\\Docker")],
    },
    largest_files: big,
    search_files: big.map((f) => ({ ...f, isDir: false })),
    junk_scan: junk,
    find_vdisks: [
      { path: at("AppData\\Local\\Docker\\wsl\\disk\\docker_data.vhdx"), label: "Docker Desktop", size: 14.6 * GB },
    ],
    find_duplicates: { cancelled: false, truncated: false, groups: duplicates },
    find_worktrees: [
      checkout(at("Projetos\\loja-web-checkout"), "feat/checkout", 2.1, 31),
      checkout(at("Projetos\\motor-rust-simd"), "perf/simd", 5.8, 64, {
        head: "1d0e7c4",
        files: 9_100,
        ignored: 8_800,
      }),
      checkout(at("Projetos\\api-pagamentos-hotfix"), "hotfix/pix", 1.3, 3, {
        head: "77ab0e2",
        allowance: "recoverable",
        reason: "2 commits ainda não estão no remoto",
        ahead: 2,
      }),
    ],
  },
};
