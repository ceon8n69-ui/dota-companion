/**
 * Public Steam inventory reader (Dota 2 app 570, context 2). No API key needed;
 * the user's inventory must be public in Steam privacy settings.
 */

export type JsonFetcher = (url: string) => Promise<unknown>;

export interface InventoryAsset {
  assetId: string;
  marketHashName: string;
  name: string;
  iconUrl: string | null;
  tradable: boolean;
}

const STEAM64 = /^7656119\d{10}$/;

/** Accepts SteamID64, a /profiles/<id> URL, a /id/<vanity> URL or a bare vanity name. */
export function parseSteamInput(input: string): { steamId: string } | { vanity: string } {
  const s = input.trim();
  if (STEAM64.test(s)) return { steamId: s };
  const prof = /steamcommunity\.com\/profiles\/(\d{17})/i.exec(s);
  if (prof && STEAM64.test(prof[1])) return { steamId: prof[1] };
  const vanity = /steamcommunity\.com\/id\/([\w-]+)/i.exec(s);
  if (vanity) return { vanity: vanity[1] };
  if (/^[\w-]{2,64}$/.test(s)) return { vanity: s };
  throw new Error('Укажите SteamID64 или ссылку на профиль Steam');
}

export async function resolveSteamId(input: string, fetchText: (url: string) => Promise<string>): Promise<string> {
  const parsed = parseSteamInput(input);
  if ('steamId' in parsed) return parsed.steamId;
  const xml = await fetchText(`https://steamcommunity.com/id/${encodeURIComponent(parsed.vanity)}?xml=1`);
  const m = /<steamID64>(\d{17})<\/steamID64>/.exec(xml);
  if (!m) throw new Error(`Профиль Steam «${parsed.vanity}» не найден`);
  return m[1];
}

interface RawInventory {
  success?: number | boolean;
  total_inventory_count?: number;
  assets?: Array<{ assetid: string; classid: string; instanceid: string }>;
  descriptions?: Array<{
    classid: string;
    instanceid: string;
    market_hash_name?: string;
    name?: string;
    icon_url?: string;
    tradable?: number;
  }>;
  more_items?: number;
  last_assetid?: string;
  error?: string;
}

export async function fetchDotaInventory(steamId: string, fetchJson: JsonFetcher): Promise<InventoryAsset[]> {
  const out: InventoryAsset[] = [];
  let start: string | undefined;
  for (let page = 0; page < 50; page++) {
    const url =
      `https://steamcommunity.com/inventory/${steamId}/570/2?l=english&count=2000` + (start ? `&start_assetid=${start}` : '');
    const data = (await fetchJson(url)) as RawInventory | null;
    if (!data || (data.success !== 1 && data.success !== true)) {
      throw new Error(data?.error ?? 'Инвентарь недоступен. Проверьте, что он открыт в настройках приватности Steam.');
    }
    const desc = new Map((data.descriptions ?? []).map((d) => [`${d.classid}_${d.instanceid}`, d]));
    for (const a of data.assets ?? []) {
      const d = desc.get(`${a.classid}_${a.instanceid}`);
      if (!d) continue;
      out.push({
        assetId: a.assetid,
        marketHashName: d.market_hash_name ?? d.name ?? '',
        name: d.name ?? d.market_hash_name ?? '',
        iconUrl: d.icon_url ? `https://community.cloudflare.steamstatic.com/economy/image/${d.icon_url}` : null,
        tradable: d.tradable === 1,
      });
    }
    if (!data.more_items || !data.last_assetid) break;
    start = data.last_assetid;
  }
  return out;
}

/** Quality prefixes Steam adds to market names (Inscribed, Genuine, ...). */
const QUALITY_PREFIXES = [
  'Inscribed',
  'Genuine',
  'Elder',
  'Unusual',
  'Self-Made',
  'Exalted',
  'Frozen',
  'Corrupted',
  'Cursed',
  'Heroic',
  'Favored',
  'Ascendant',
  'Autographed',
  'Legacy',
  'Infused',
  'Auspicious',
  'Base',
  'Standard',
];
const PREFIX_RE = new RegExp(`^(?:(?:${QUALITY_PREFIXES.join('|')})\\s+)+`, 'i');

export function normalizeItemName(name: string): string {
  return name.replace(PREFIX_RE, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Match inventory assets to catalog item ids by normalized English name. */
export function matchInventory(
  assets: InventoryAsset[],
  catalog: Array<{ id: number; nameEn: string }>,
): { matches: Map<string, number>; unmatched: string[] } {
  const byName = new Map<string, number>();
  for (const c of catalog) {
    const k = normalizeItemName(c.nameEn);
    if (!byName.has(k)) byName.set(k, c.id);
  }
  const matches = new Map<string, number>();
  const unmatched = new Set<string>();
  for (const a of assets) {
    const id = byName.get(normalizeItemName(a.marketHashName)) ?? byName.get(normalizeItemName(a.name));
    if (id !== undefined) matches.set(a.assetId, id);
    else unmatched.add(a.marketHashName);
  }
  return { matches, unmatched: [...unmatched] };
}
