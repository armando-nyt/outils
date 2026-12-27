import {
  type Alias,
  type Document,
  isAlias,
  isMap,
  isScalar,
  isSeq,
  LineCounter,
  type Node,
  parseAllDocuments,
  type Scalar,
  visit,
  type YAMLMap,
} from "yaml";
import { toJsonNumber } from "./number.js";
import { type ConversionOptions, type ConversionResult, TOO_DEEP, TOO_LONG } from "./types.js";

const INDENT = "  ";
const CORE_TAG = "tag:yaml.org,2002:";
/** Tags that say what JSON says already. */
const JSON_TAGS = new Set(["str", "int", "float", "bool", "null", "map", "seq"]);
const OLD_BOOLEAN = /^(?:(y|yes|on)|n|no|off)$/i;
const OLD_OCTAL = /^[-+]?0[0-7]+$/;

/** A problem to show to the user, at a place in the text when there is one. */
class YamlProblem extends Error {
  constructor(
    message: string,
    readonly offset?: number,
  ) {
    super(message);
  }
}

type Entry = { value: unknown; isMerged: boolean };

const quote = (text: string) => `“${text.length > 40 ? `${text.slice(0, 40)}…` : text}”`;
const offsetOf = (node: unknown) => (node as Node | null)?.range?.[0];

/** "<<" copies the keys of another map. YAML 1.2 dropped it, but many files still use it. */
function isMergeKey(key: unknown): boolean {
  if (!isScalar(key)) return false;
  return typeof key.value === "symbol" || (key.value === "<<" && key.type === "PLAIN" && !key.tag);
}

function scalarToJson(node: Scalar): string {
  const { value, source = "" } = node;
  if (typeof value === "number" || typeof value === "bigint") {
    const number = toJsonNumber(value, source);
    if (number === null) {
      throw new YamlProblem(`JSON has no way to write ${quote(source)}.`, offsetOf(node));
    }
    return number;
  }
  if (value === null || typeof value === "boolean") return String(value);
  if (node.tag === `${CORE_TAG}float` && Number.isFinite(Number.parseFloat(source))) {
    return toJsonNumber(Number(source), source) ?? JSON.stringify(source);
  }
  // Dates and binary are kept as they were written.
  return JSON.stringify(typeof value === "string" ? value : source);
}

/** Writes the documents as JSON text, so numbers and the order of keys stay as they are. */
function createWriter(targets: ReadonlyMap<Alias, Node>, maxLength: number) {
  const parts: string[] = [];
  let length = 0;
  const open = new Set<unknown>();
  const entriesOf = new Map<YAMLMap, Map<string, Entry>>();

  function push(text: string): void {
    length += text.length;
    if (length > maxLength) throw new YamlProblem(TOO_LONG);
    parts.push(text);
  }

  function resolve(node: unknown): unknown {
    if (!isAlias(node)) return node;
    const target = targets.get(node);
    if (!target) {
      throw new YamlProblem(`${quote(`*${node.source}`)} has no anchor before it.`, offsetOf(node));
    }
    return target;
  }

  /** Runs `act` inside `node`, which must not contain itself. */
  function enter<T>(node: Node, act: () => T): T {
    if (open.has(node)) {
      throw new YamlProblem("An alias here points to something that contains it.", offsetOf(node));
    }
    open.add(node);
    const result = act();
    open.delete(node);
    return result;
  }

  function toKey(node: unknown): string {
    const key = resolve(node);
    if (key === null) return "null";
    if (!isScalar(key)) {
      throw new YamlProblem(
        "A list or a map is a key here. JSON keys must be text.",
        offsetOf(key),
      );
    }
    if (typeof key.value === "string") return key.value;
    if (typeof key.value === "number" && !Number.isFinite(key.value)) return key.source ?? "";
    const json = scalarToJson(key);
    return json.startsWith('"') ? (JSON.parse(json) as string) : json;
  }

  function mergeInto(entries: Map<string, Entry>, node: unknown): void {
    const source = resolve(node);
    const maps = isSeq(source) ? source.items.map(resolve) : [source];
    for (const map of maps) {
      if (!isMap(map)) {
        throw new YamlProblem("“<<” must be given a map, or a list of maps.", offsetOf(node));
      }
      for (const [key, { value }] of enter(map, () => getEntries(map))) {
        if (!entries.has(key)) entries.set(key, { value, isMerged: true });
      }
    }
  }

  function getEntries(map: YAMLMap): Map<string, Entry> {
    const known = entriesOf.get(map);
    if (known) return known;
    const entries = new Map<string, Entry>();
    for (const pair of map.items) {
      if (isMergeKey(pair.key)) {
        mergeInto(entries, pair.value);
        continue;
      }
      const key = toKey(pair.key);
      if (entries.get(key)?.isMerged === false) {
        throw new YamlProblem(`The key ${quote(key)} is already in this map.`, offsetOf(pair.key));
      }
      entries.set(key, { value: pair.value, isMerged: false });
    }
    entriesOf.set(map, entries);
    return entries;
  }

  function writeItems<T>(
    [start, end]: readonly [string, string],
    items: Iterable<T>,
    newLine: string,
    writeItem: (item: T, newLine: string) => void,
  ): void {
    const inner = newLine + INDENT;
    let isEmpty = true;
    push(start);
    for (const item of items) {
      push(isEmpty ? inner : `,${inner}`);
      isEmpty = false;
      writeItem(item, inner);
    }
    push(isEmpty ? end : newLine + end);
  }

  function write(given: unknown, newLine: string): void {
    const node = resolve(given);
    if (isMap(node)) {
      enter(node, () =>
        writeItems(["{", "}"], getEntries(node), newLine, ([key, { value }], inner) => {
          push(`${JSON.stringify(key)}: `);
          write(value, inner);
        }),
      );
    } else if (isSeq(node)) {
      enter(node, () => writeItems(["[", "]"], node.items, newLine, write));
    } else {
      push(isScalar(node) ? scalarToJson(node) : "null");
    }
  }

  return {
    write,
    writeList: (nodes: readonly unknown[]) => writeItems(["[", "]"], nodes, "\n", write),
    getText: () => parts.join(""),
  };
}

/** Reads what the JSON will need or lose: aliases, comments, tags and old spellings. */
function survey(documents: readonly Document[], lineOf: (offset: number) => number) {
  const targets = new Map<Alias, Node>();
  const tags = new Set<string>();
  let hasComments = false;
  let hasAnchors = false;
  let oldBoolean = "";
  let oldOctal = "";

  function readScalar(node: Scalar): void {
    if (node.type !== "PLAIN" || node.tag) return;
    const { value, source = "" } = node;
    const line = lineOf(offsetOf(node) ?? 0);
    const boolean = typeof value === "string" ? OLD_BOOLEAN.exec(value) : null;
    if (boolean && !oldBoolean) {
      oldBoolean = `Line ${line}: ${quote(source)} is text here. Tools that follow YAML 1.1 can read it as ${boolean[1] ? "true" : "false"}.`;
    }
    if (typeof value === "bigint" && !oldOctal && OLD_OCTAL.test(source)) {
      const octal = Number.parseInt(source, 8);
      if (octal !== Number(value) && Number(source) === Number(value)) {
        oldOctal = `Line ${line}: ${quote(source)} is ${value} here. Tools that follow YAML 1.1 read it as octal, which is ${octal}.`;
      }
    }
  }

  for (const document of documents) {
    const anchors = new Map<string, Node>();
    hasComments ||= Boolean(document.commentBefore || document.comment);
    visit(document, {
      Node(position, node) {
        hasComments ||= Boolean(node.commentBefore || node.comment);
        if (isAlias(node)) {
          const target = anchors.get(node.source);
          if (target) targets.set(node, target);
          return;
        }
        if (node.anchor) {
          anchors.set(node.anchor, node);
          hasAnchors = true;
        }
        const tag = node.tag?.replace(CORE_TAG, "!!");
        if (tag && !JSON_TAGS.has(tag.slice(2))) tags.add(tag);
        if (isScalar(node) && position !== "key") readScalar(node);
      },
    });
  }

  const notes: string[] = [];
  if (documents.length > 1) {
    const nulls = documents.some(isEmpty) ? " Empty ones are null." : "";
    notes.push(`These ${documents.length} YAML documents are one list in JSON.${nulls}`);
  }
  const lost = [
    hasComments ? "comments" : "",
    hasAnchors ? "anchors" : "",
    tags.size > 0 ? `tags (${[...tags].slice(0, 3).join(", ")}${tags.size > 3 ? ", …" : ""})` : "",
  ].filter(Boolean);
  if (lost.length > 0) {
    const names = [lost.slice(0, -1).join(", "), lost.at(-1)].filter(Boolean).join(" or ");
    notes.push(`JSON has no ${names}. Editing the JSON removes them from the YAML too.`);
  }
  if (oldBoolean) notes.push(oldBoolean);
  if (oldOctal) notes.push(oldOctal);
  return { targets, notes };
}

/** Nothing between two "---" is a document too, and so is nothing after the last one. */
function isEmpty({ contents }: Document): boolean {
  return contents === null || (isScalar(contents) && contents.value === null && !contents.source);
}

/** Converts YAML 1.2 to formatted JSON. Several documents become a list. */
export function yamlToJson(
  yaml: string,
  { maxLength = Number.POSITIVE_INFINITY }: ConversionOptions = {},
): ConversionResult {
  const lineCounter = new LineCounter();
  try {
    const documents: Document[] = [
      ...parseAllDocuments(yaml, {
        lineCounter,
        prettyErrors: false,
        intAsBigInt: true,
        resolveKnownTags: false,
        // The library compares every pair of keys, which is slow. The writer checks them.
        uniqueKeys: false,
      }),
    ];
    for (const { errors } of documents) {
      const [error] = errors;
      if (!error) continue;
      // The library catches this one itself, and gives it as a mistake in the text.
      if (/call stack|recursion/i.test(error.message)) return { ok: false, error: TOO_DEEP };
      throw new YamlProblem(error.message.replace(/\.?$/, "."), error.pos[0]);
    }
    const { targets, notes } = survey(documents, (offset) => lineCounter.linePos(offset).line);
    const writer = createWriter(targets, maxLength);
    if (documents.length > 1) writer.writeList(documents.map(({ contents }) => contents));
    else writer.write(documents[0]?.contents, "\n");
    return { ok: true, value: { text: writer.getText(), notes } };
  } catch (error) {
    if (error instanceof RangeError) return { ok: false, error: TOO_DEEP };
    if (!(error instanceof YamlProblem)) throw error;
    if (error.offset === undefined) return { ok: false, error: error.message };
    const { line, col } = lineCounter.linePos(error.offset);
    return { ok: false, error: `Line ${line}, column ${col}: ${error.message}` };
  }
}
