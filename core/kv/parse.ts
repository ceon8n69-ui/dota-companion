/**
 * Valve KeyValues (KV1) parser.
 * Used for items_game.txt, items_<lang>.txt, npc_heroes.txt.
 *
 * - Quoted and unquoted tokens, `{` / `}` blocks, `//` comments, `[$CONDITION]` tags (ignored).
 * - Duplicate keys: at the top two levels duplicate blocks are merged (Valve splits big sections);
 *   deeper down they are lists in disguise (e.g. several "asset_modifier" blocks), so repeats are kept
 *   as "key#2", "key#3"... Duplicate scalars: the last one wins.
 */
export type KVValue = string | KVObject;
export interface KVObject {
  [key: string]: KVValue;
}

export class KVParseError extends Error {}

export function parseKV(input: string): KVObject {
  let i = 0;
  const n = input.length;
  // Strip UTF-8 BOM
  if (input.charCodeAt(0) === 0xfeff) i = 1;

  function skipWs(): void {
    while (i < n) {
      const c = input.charCodeAt(i);
      if (c === 32 || c === 9 || c === 10 || c === 13) {
        i++;
      } else if (c === 47 && input.charCodeAt(i + 1) === 47) {
        // comment
        while (i < n && input.charCodeAt(i) !== 10) i++;
      } else {
        break;
      }
    }
  }

  function readToken(): string | null {
    skipWs();
    if (i >= n) return null;
    const c = input[i];
    if (c === '{' || c === '}') {
      i++;
      return c;
    }
    if (c === '"') {
      i++;
      let out = '';
      let start = i;
      while (i < n) {
        const ch = input.charCodeAt(i);
        if (ch === 92 /* \ */) {
          out += input.slice(start, i);
          const next = input[i + 1];
          out += next === 'n' ? '\n' : next === 't' ? '\t' : next ?? '';
          i += 2;
          start = i;
        } else if (ch === 34 /* " */) {
          out += input.slice(start, i);
          i++;
          return out;
        } else {
          i++;
        }
      }
      // Unterminated string: return what we have (Valve files sometimes end abruptly)
      return out + input.slice(start, i);
    }
    const start = i;
    while (i < n) {
      const ch = input.charCodeAt(i);
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 123 || ch === 125 || ch === 34) break;
      i++;
    }
    return input.slice(start, i);
  }

  function isConditional(tok: string): boolean {
    return tok.length > 2 && tok[0] === '[' && tok[tok.length - 1] === ']';
  }

  function assign(obj: KVObject, key: string, value: KVValue, depth: number): void {
    const prev = obj[key];
    if (prev !== undefined && typeof prev === 'object' && typeof value === 'object') {
      if (depth <= 1) {
        Object.assign(prev, value);
        return;
      }
      let n = 2;
      while (`${key}#${n}` in obj) n++;
      obj[`${key}#${n}`] = value;
    } else {
      obj[key] = value;
    }
  }

  function parseBlock(isRoot: boolean, depth = 0): KVObject {
    const obj: KVObject = Object.create(null);
    for (;;) {
      let key = readToken();
      if (key === null) {
        if (isRoot) return obj;
        return obj; // tolerate missing closing brace at EOF
      }
      if (key === '}') {
        if (isRoot) throw new KVParseError(`Unexpected "}" at ${i}`);
        return obj;
      }
      if (key === '{') throw new KVParseError(`Unexpected "{" at ${i}`);
      let value = readToken();
      if (value !== null && value !== '{' && isConditional(value)) value = readToken();
      if (value === null) return obj;
      if (value === '{') {
        assign(obj, key, parseBlock(false, depth + 1), depth);
      } else if (value === '}') {
        throw new KVParseError(`Missing value for key "${key}" at ${i}`);
      } else {
        // optional conditional after a scalar value
        const save = i;
        const peek = readToken();
        if (peek === null || !isConditional(peek)) i = save;
        assign(obj, key, value, depth);
      }
      key = '';
    }
  }

  return parseBlock(true);
}

/** Case-insensitive child lookup (Valve keys are inconsistent in casing). */
export function kvGet(obj: KVObject | undefined, key: string): KVValue | undefined {
  if (!obj) return undefined;
  if (key in obj) return obj[key];
  const lower = key.toLowerCase();
  for (const k of Object.keys(obj)) if (k.toLowerCase() === lower) return obj[k];
  return undefined;
}

export function kvObj(v: KVValue | undefined): KVObject | undefined {
  return v !== undefined && typeof v === 'object' ? v : undefined;
}

export function kvStr(v: KVValue | undefined): string | undefined {
  return typeof v === 'string' ? v : undefined;
}
