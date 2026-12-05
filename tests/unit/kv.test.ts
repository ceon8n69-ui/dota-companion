import { describe, expect, it } from 'vitest';
import { kvGet, parseKV } from '../../core/kv/parse';

describe('parseKV', () => {
  it('keeps repeated deep blocks as numbered keys', () => {
    const kv = parseKV('"a" { "b" { "m" { "t" "1" } "m" { "t" "2" } } }');
    expect((kv.a as any).b).toEqual({ m: { t: '1' }, 'm#2': { t: '2' } });
  });

  it('parses nested blocks, comments, escapes and conditionals', () => {
    const kv = parseKV(`
      // comment
      "root"
      {
        "name"   "Hello \\"World\\""
        "num"    "5" [$WIN32]
        unquoted value
        "child" { "a" "1" }
        "child" { "b" "2" }
      }`);
    const root = kv.root as Record<string, any>;
    expect(root.name).toBe('Hello "World"');
    expect(root.num).toBe('5');
    expect(root.unquoted).toBe('value');
    expect(root.child).toEqual({ a: '1', b: '2' }); // duplicate blocks merge
  });

  it('looks up keys case-insensitively', () => {
    const kv = parseKV(`"A" { "ItemSlots" { "x" "1" } }`);
    expect(kvGet(kv.A as any, 'itemslots')).toEqual({ x: '1' });
  });

  it('handles BOM and CRLF', () => {
    const kv = parseKV('﻿"lang"\r\n{\r\n\t"Tokens"\r\n\t{\r\n\t\t"K"\t"V"\r\n\t}\r\n}\r\n');
    expect((kv.lang as any).Tokens.K).toBe('V');
  });
});
