// The code map the chat queries (0027): for each non-test source file under `packages/` a card
// (package, purpose, the ADRs its comments cite, its exported names) and, for each exported name,
// the files that import it by name. Code builds it in memory from the files of one commit, read as
// git objects through the object reader (`git/objects.ts`, 0025), never from a worktree, with no
// model. It is cached by the base commit's sha: the first call after the base moved rebuilds it,
// and nothing is stored.
//
// What it sees: named imports (`type` forms and `as`), the barrels' `export { x } from` and
// `export * from`, and an imported name the file exports again (`export { x as y }`), so a renamed
// name is found by either name and its importers count for the defining name. What it does not see:
// namespace imports, dynamic imports and a name reached through an object.

import { isSecretPath } from "../context/secrets";
import type { GitObjectReader } from "../git/objects";

/** The most exported names a card lists before `+N` (0027). */
export const CARD_EXPORTS_MAX = 12;

/** One name a file defines: where, and what it is. */
export interface Definition {
  readonly name: string;
  readonly line: number;
  readonly kind: string;
}

/** An ADR a card cites, with its title when `docs/decisions/` holds it. */
export interface CitedAdr {
  readonly number: string;
  readonly title: string;
}

export interface Card {
  readonly path: string;
  readonly package: string;
  readonly purpose: string;
  readonly adrs: readonly CitedAdr[];
  /** Every name the file exports: its own, those it re-exports and those a barrel passes on. */
  readonly exports: readonly string[];
}

/** A module that exports a name, perhaps under another name than its defining one. */
export interface Exposure {
  readonly path: string;
  readonly as: string;
  readonly line: number;
}

export interface Importer {
  readonly path: string;
  readonly line: number;
  /** The name the import used. */
  readonly as: string;
}

/** An exported name at its definition, with where it is also exported and who imports it. */
export interface CodeSymbol {
  readonly path: string;
  readonly name: string;
  readonly line: number;
  readonly kind: string;
  readonly exposures: readonly Exposure[];
  readonly importers: readonly Importer[];
}

export interface PackageLine {
  readonly name: string;
  readonly files: number;
  readonly role: string;
}

export interface CodeMap {
  readonly sha: string;
  readonly cards: readonly Card[];
  readonly packages: readonly PackageLine[];
  /** The symbols by the name they are defined under and by the names they are exported as. */
  readonly byName: ReadonlyMap<string, readonly CodeSymbol[]>;
}

/** What one file says, before any module is resolved. */
interface Parsed {
  readonly purpose: string;
  readonly adrs: readonly string[];
  readonly defs: readonly Definition[];
  /** `export { local as exported }` with no `from`. */
  readonly exported: readonly { local: string; exported: string; line: number }[];
  /** `export { name as exported } from "from"`. */
  readonly reexports: readonly { name: string; exported: string; from: string; line: number }[];
  /** `export * from "from"`. */
  readonly stars: readonly string[];
  readonly imports: readonly { local: string; name: string; from: string; line: number }[];
}

const IDENT = "[A-Za-z_$][\\w$]*";

/** Pure: the 1-based line of each offset, by the line starts of `text`. */
function lineFinder(text: string): (offset: number) => number {
  const starts = [0];
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((starts[mid] ?? 0) <= offset) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };
}

/** Pure: the items of a `{ a, type b, c as d }` list, comments dropped. */
function braceItems(list: string): { name: string; as: string }[] {
  const items: { name: string; as: string }[] = [];
  for (const raw of list
    .replace(/\/\/.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(",")) {
    const match = new RegExp(`^\\s*(?:type\\s+)?(${IDENT})(?:\\s+as\\s+(${IDENT}))?\\s*$`).exec(
      raw,
    );
    if (match?.[1] !== undefined) items.push({ name: match[1], as: match[2] ?? match[1] });
  }
  return items;
}

/** Pure: the comment text of a file, line by line (a `//` tail, or a line of a block comment). */
function commentLines(text: string): string[] {
  const found: string[] = [];
  let inBlock = false;
  for (const line of text.split("\n")) {
    let rest = line;
    if (inBlock) {
      const end = rest.indexOf("*/");
      found.push(end === -1 ? rest : rest.slice(0, end));
      if (end === -1) continue;
      inBlock = false;
      rest = rest.slice(end + 2);
    }
    const block = rest.indexOf("/*");
    const slashes = /(^|[^:])\/\//.exec(rest);
    const slash = slashes === null ? -1 : slashes.index + (slashes[1]?.length ?? 0);
    if (slash !== -1 && (block === -1 || slash < block)) {
      found.push(rest.slice(slash + 2));
    } else if (block !== -1) {
      const end = rest.indexOf("*/", block + 2);
      found.push(rest.slice(block + 2, end === -1 ? undefined : end));
      inBlock = end === -1;
    }
  }
  return found;
}

/** The longest purpose a card shows, in characters. */
const PURPOSE_MAX = 140;

/**
 * Pure: a file's first comment as its purpose: the leading `//` lines or the first block comment,
 * cut at the first sentence and at `PURPOSE_MAX` characters.
 */
export function purposeOf(text: string): string {
  const lines = text.split("\n");
  let at = 0;
  if (lines[0]?.startsWith("#!") === true) at = 1;
  while (at < lines.length && (lines[at] ?? "").trim() === "") at += 1;
  const collected: string[] = [];
  const first = (lines[at] ?? "").trim();
  if (first.startsWith("//")) {
    for (; at < lines.length && (lines[at] ?? "").trim().startsWith("//"); at += 1) {
      collected.push((lines[at] ?? "").trim().replace(/^\/\/+\s?/, ""));
    }
  } else if (first.startsWith("/*")) {
    for (; at < lines.length; at += 1) {
      const line = (lines[at] ?? "").trim();
      collected.push(
        line
          .replace(/^\/\*+\s?/, "")
          .replace(/\*\/\s*$/, "")
          .replace(/^\*\s?/, ""),
      );
      if (line.includes("*/")) break;
    }
  }
  const whole = collected.join(" ").replace(/\s+/g, " ").trim();
  const cut = /^.*?\.(?=\s|$)/.exec(whole)?.[0] ?? whole;
  return cut.length > PURPOSE_MAX ? `${cut.slice(0, PURPOSE_MAX - 1).trimEnd()}…` : cut;
}

const DEFINITION = new RegExp(
  `^export\\s+(?:declare\\s+)?(async\\s+function\\*?|function\\*?|abstract\\s+class|class|const\\s+enum|enum|interface|type|const|let|var)\\s+(${IDENT})`,
  "gm",
);
const BRACED_EXPORT = /^export\s+(?:type\s+)?\{([^}]*)\}(?:\s*from\s*["']([^"']+)["'])?/gm;
const STAR_EXPORT = /^export\s+\*(?:\s+as\s+([\w$]+))?\s+from\s+["']([^"']+)["']/gm;
const NAMED_IMPORT =
  /^import\s+(?:type\s+)?(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/gm;

/** Pure: what `text` of one source file says. */
export function parseSource(text: string): Parsed {
  const lineAt = lineFinder(text);
  const defs: Definition[] = [];
  for (const match of text.matchAll(DEFINITION)) {
    const kind = (match[1] ?? "")
      .replace(/\s+/g, " ")
      .replace(/^async /, "")
      .replace(/\*$/, "");
    defs.push({ name: match[2] ?? "", line: lineAt(match.index), kind });
  }
  const exported: { local: string; exported: string; line: number }[] = [];
  const reexports: { name: string; exported: string; from: string; line: number }[] = [];
  for (const match of text.matchAll(BRACED_EXPORT)) {
    const line = lineAt(match.index);
    for (const item of braceItems(match[1] ?? "")) {
      if (match[2] === undefined) exported.push({ local: item.name, exported: item.as, line });
      else reexports.push({ name: item.name, exported: item.as, from: match[2], line });
    }
  }
  const stars: string[] = [];
  for (const match of text.matchAll(STAR_EXPORT)) {
    if (match[1] === undefined) stars.push(match[2] ?? "");
    else defs.push({ name: match[1], line: lineAt(match.index), kind: "namespace" });
  }
  const imports: { local: string; name: string; from: string; line: number }[] = [];
  for (const match of text.matchAll(NAMED_IMPORT)) {
    const line = lineAt(match.index);
    for (const item of braceItems(match[1] ?? "")) {
      imports.push({ local: item.as, name: item.name, from: match[2] ?? "", line });
    }
  }
  const adrs = new Set<string>();
  for (const line of commentLines(text)) {
    for (const found of line.matchAll(/\b(00\d\d)\b/g)) {
      if (found[1] !== "0000") adrs.add(found[1] ?? "");
    }
  }
  return {
    purpose: purposeOf(text),
    adrs: [...adrs].toSorted(),
    defs,
    exported,
    reexports,
    stars,
    imports,
  };
}

/** Pure: whether `path` is a source file the map holds: under `packages/`, not a test. */
export function isMapSource(path: string): boolean {
  if (!/^packages\/[^/]+\/.+\.tsx?$/.test(path)) return false;
  if (/\.test\.tsx?$/.test(path) || path.split("/").includes("test")) return false;
  return !isSecretPath(path);
}

const SUFFIXES = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

/** Pure: the module of `from` as imported by `importer`, when it is one of `files`. */
export function resolveModule(
  importer: string,
  from: string,
  files: ReadonlySet<string>,
): string | null {
  let base: string;
  if (from.startsWith(".")) {
    const parts = importer.split("/").slice(0, -1);
    for (const part of from.split("/")) {
      if (part === "..") parts.pop();
      else if (part !== ".") parts.push(part);
    }
    base = parts.join("/");
  } else {
    const own = /^@dipsaus-orchestrator\/([a-z0-9-]+)(?:\/(.+))?$/.exec(from);
    if (own?.[1] === undefined) return null;
    base = `packages/${own[1]}/src${own[2] === undefined ? "/index" : `/${own[2]}`}`;
  }
  const bare = base.replace(/\.(?:js|ts|tsx)$/, "");
  for (const stem of [base, bare]) {
    for (const suffix of SUFFIXES) {
      if (files.has(`${stem}${suffix}`)) return `${stem}${suffix}`;
    }
  }
  return null;
}

/** A name a module exports: its definition's file and name. */
interface Origin {
  readonly path: string;
  readonly name: string;
}

const ADR_FILE = /^docs\/decisions\/(\d{4})-[^/]+\.md$/;

/** Pure: the ADR titles by number from the first lines of the decision files. */
function adrTitles(texts: ReadonlyMap<string, string>): Map<string, string> {
  const titles = new Map<string, string>();
  for (const [path, text] of texts) {
    const number = ADR_FILE.exec(path)?.[1];
    const title = /^# \d{4} (.+)$/m.exec(text)?.[1];
    if (number !== undefined && title !== undefined) titles.set(number, title.trim());
  }
  return titles;
}

/** The export tables of every file: the names each exports, with their defining file and name. */
interface Tables {
  readonly tableOf: (path: string) => ReadonlyMap<string, Origin>;
  /** Each place that exports a name under its own or another name, by the defining origin. */
  readonly exposures: readonly { origin: Origin; exposure: Exposure }[];
}

const keyOf = (origin: Origin): string => `${origin.path}\0${origin.name}`;

/** Follows `export { x } from`, `export * from` and an imported name exported again, once a file. */
function exportTables(parsed: ReadonlyMap<string, Parsed>, files: ReadonlySet<string>): Tables {
  const tables = new Map<string, Map<string, Origin>>();
  const exposures: { origin: Origin; exposure: Exposure }[] = [];
  const visiting = new Set<string>();
  const originOf = (path: string, from: string, name: string): Origin | undefined => {
    const module = resolveModule(path, from, files);
    return module === null ? undefined : tableOf(module).get(name);
  };
  const tableOf = (path: string): Map<string, Origin> => {
    const known = tables.get(path);
    if (known !== undefined) return known;
    const table = new Map<string, Origin>();
    const file = parsed.get(path);
    if (file === undefined || visiting.has(path)) return table;
    visiting.add(path);
    for (const def of file.defs) table.set(def.name, { path, name: def.name });
    const imported = new Map(file.imports.map((item) => [item.local, item]));
    for (const item of file.exported) {
      const via = imported.get(item.local);
      const origin =
        via === undefined ? { path, name: item.local } : originOf(path, via.from, via.name);
      if (origin === undefined) continue;
      table.set(item.exported, origin);
      if (item.exported !== origin.name || via !== undefined) {
        exposures.push({ origin, exposure: { path, as: item.exported, line: item.line } });
      }
    }
    for (const item of file.reexports) {
      const origin = originOf(path, item.from, item.name);
      if (origin === undefined) continue;
      table.set(item.exported, origin);
      exposures.push({ origin, exposure: { path, as: item.exported, line: item.line } });
    }
    for (const from of file.stars) {
      const module = resolveModule(path, from, files);
      if (module === null) continue;
      for (const [name, origin] of tableOf(module)) {
        if (!table.has(name)) table.set(name, origin);
      }
    }
    visiting.delete(path);
    tables.set(path, table);
    return table;
  };
  for (const path of parsed.keys()) tableOf(path);
  return { tableOf, exposures };
}

const byPathLine = (a: { path: string; line: number }, b: { path: string; line: number }): number =>
  a.path.localeCompare(b.path) || a.line - b.line;

/** The symbols of every definition, with where each is also exported and who imports it by name. */
function symbolsFrom(
  parsed: ReadonlyMap<string, Parsed>,
  files: ReadonlySet<string>,
  tables: Tables,
): Map<string, CodeSymbol> {
  const defined = new Map<string, Definition & { path: string }>();
  for (const [path, file] of parsed) {
    for (const def of file.defs) defined.set(keyOf({ path, name: def.name }), { path, ...def });
    // A name exported under another name from a local definition has its definition here.
    for (const item of file.exported) {
      const key = keyOf({ path, name: item.local });
      if (!defined.has(key) && !file.imports.some((other) => other.local === item.local)) {
        defined.set(key, { path, name: item.local, line: item.line, kind: "name" });
      }
    }
  }
  const exposed = new Map<string, Exposure[]>();
  for (const { origin, exposure } of tables.exposures) {
    exposed.set(keyOf(origin), [...(exposed.get(keyOf(origin)) ?? []), exposure]);
  }
  const imported = new Map<string, Importer[]>();
  for (const [path, file] of parsed) {
    for (const item of file.imports) {
      const module = resolveModule(path, item.from, files);
      const origin = module === null ? undefined : tables.tableOf(module).get(item.name);
      const key = origin === undefined ? undefined : keyOf(origin);
      if (key !== undefined && origin?.path !== path) {
        imported.set(key, [...(imported.get(key) ?? []), { path, line: item.line, as: item.name }]);
      }
    }
  }
  return new Map(
    [...defined].map(([key, def]) => [
      key,
      {
        ...def,
        exposures: (exposed.get(key) ?? []).toSorted(byPathLine),
        importers: (imported.get(key) ?? []).toSorted(byPathLine),
      },
    ]),
  );
}

/**
 * Pure: the map of `sources` (path to text) at `sha`, with `decisions` (the decision files by
 * path) for the ADR titles.
 */
export function buildMap(
  sha: string,
  sources: ReadonlyMap<string, string>,
  decisions: ReadonlyMap<string, string>,
): CodeMap {
  const known = new Set(sources.keys());
  const parsed = new Map([...sources].map(([path, text]) => [path, parseSource(text)] as const));
  const titles = adrTitles(decisions);
  const tables = exportTables(parsed, known);
  const byName = new Map<string, CodeSymbol[]>();
  const add = (name: string, symbol: CodeSymbol): void => {
    const list = byName.get(name) ?? [];
    if (!list.includes(symbol)) list.push(symbol);
    byName.set(name, list);
  };
  for (const symbol of symbolsFrom(parsed, known, tables).values()) {
    add(symbol.name, symbol);
    for (const exposure of symbol.exposures) add(exposure.as, symbol);
  }
  const named = new Map(
    [...byName].map(([name, list]) => [
      name,
      list.toSorted((a, b) => a.path.localeCompare(b.path)),
    ]),
  );
  const cards: Card[] = [...parsed.entries()]
    .map(([path, file]) => ({
      path,
      package: path.split("/")[1] ?? "",
      purpose: file.purpose,
      adrs: file.adrs.map((number) => ({ number, title: titles.get(number) ?? "" })),
      exports: [...tables.tableOf(path).keys()],
    }))
    .toSorted((a, b) => a.path.localeCompare(b.path));
  const counts = new Map<string, number>();
  for (const card of cards) counts.set(card.package, (counts.get(card.package) ?? 0) + 1);
  const packages = [...counts.entries()]
    .map(([name, count]) => ({
      name,
      files: count,
      role: parsed.get(`packages/${name}/src/index.ts`)?.purpose ?? "",
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
  return { sha, cards, packages, byName: named };
}

/** Reads the files of `sha` as git objects and builds its map (0027). */
export async function buildCodeMap(git: GitObjectReader, sha: string): Promise<CodeMap> {
  const listed = await git.files(sha, ["packages", "docs/decisions"]);
  const sources = listed.filter(isMapSource);
  const decisions = listed.filter((path) => ADR_FILE.test(path));
  const read = await git.blobs(sha, [...sources, ...decisions]);
  const pick = (paths: readonly string[]): Map<string, string> =>
    new Map(
      paths.flatMap((path) => (read.has(path) ? [[path, read.get(path) ?? ""] as const] : [])),
    );
  return buildMap(sha, pick(sources), pick(decisions));
}

/** A map with the time of the commit it was built from, in seconds. */
export interface BuiltMap {
  readonly map: CodeMap;
  readonly time: number;
}

/**
 * The maps of the offices, each held while the base commit is the same (0027): the first call after
 * the base moved builds again, at once, and no timer or store keeps it. A build in progress is
 * shared by the calls that wait on it.
 */
export class CodeMapCache {
  readonly #held = new Map<string, { sha: string; built: Promise<BuiltMap> }>();

  /** The map of the base commit of `key`'s repository, or null when the base is not known. */
  async get(key: string, git: GitObjectReader): Promise<BuiltMap | null> {
    const base = await git.base();
    if (base === null) return null;
    const held = this.#held.get(key);
    if (held?.sha === base.sha) return held.built;
    const built = (async (): Promise<BuiltMap> => {
      const map = await buildCodeMap(git, base.sha);
      const tip = (await git.log(base.sha, undefined, 1))[0];
      return { map, time: tip?.time ?? 0 };
    })();
    this.#held.set(key, { sha: base.sha, built });
    try {
      return await built;
    } catch (error) {
      if (this.#held.get(key)?.built === built) this.#held.delete(key);
      throw error;
    }
  }
}

/** The cards `package`, `path` (a prefix) and `query` (a word, case-folded) pick, best match first. */
export function cardsOf(
  map: CodeMap,
  filter: { package?: string; path?: string; query?: string },
): Card[] {
  const within = map.cards.filter(
    (card) =>
      (filter.package === undefined || card.package === filter.package) &&
      (filter.path === undefined || card.path.startsWith(filter.path)),
  );
  if (filter.query === undefined) return within;
  const word = filter.query.toLowerCase();
  const rank = (card: Card): number =>
    card.path.toLowerCase().includes(word)
      ? 0
      : card.exports.some((name) => name.toLowerCase().includes(word))
        ? 1
        : card.purpose.toLowerCase().includes(word)
          ? 2
          : 3;
  return within
    .map((card) => ({ card, rank: rank(card) }))
    .filter((item) => item.rank < 3)
    .toSorted((a, b) => a.rank - b.rank || a.card.path.localeCompare(b.card.path))
    .map((item) => item.card);
}

/** The symbols named `name` (defined or exported under it), those of `path` (a prefix) when given. */
export function symbolsOf(map: CodeMap, name: string, path?: string): readonly CodeSymbol[] {
  return (map.byName.get(name) ?? []).filter(
    (symbol) => path === undefined || symbol.path.startsWith(path),
  );
}
