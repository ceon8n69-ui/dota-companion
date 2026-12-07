# Dota Companion

Windows desktop companion for Dota 2: Skin Studio (cosmetics catalog, custom sets, collection), hero and item reference, and, in later stages, draft analysis, builds, overlay and analytics.

Status: **stages 1–8 done** (Desktop Foundation, Dota Data, Skin Studio, 3D Viewer, Draft Analyzer, Build Assistant, Live Overlay, Match History & Analytics). Installer and backups from stage 9 are in place; the optimization and security review is next.

## Quick start (Windows)

```bash
npm install
npm run dev          # app with hot reload
npm test             # unit tests (Vitest)
npm run test:e2e     # build + end-to-end tests (Playwright + Electron)
npm run dist:win     # NSIS installer in release/ (electron-builder, on Windows)
npm run dist:win:nsis  # same installer built with makensis, works on Linux/CI without wine
```

The installer is per-user (no admin rights), installs to `%LOCALAPPDATA%\Programs\Dota Companion`, creates desktop and Start menu shortcuts and an uninstaller. User data (database, sets, image cache, daily backups) lives in `%APPDATA%\Dota Companion` and survives updates; the uninstaller asks before deleting it.

Requirements: Node.js 22+, Windows 10/11 x64.

> better-sqlite3 13 loads in both Node and Electron here. If the app reports a NODE_MODULE_VERSION mismatch on your machine, run `npx electron-builder install-app-deps` (and `npm rebuild better-sqlite3` before unit tests).

## Data sources

| Data | Source | Refresh |
|---|---|---|
| Heroes, abilities, talents, facets, items, patches | [odota/dotaconstants](https://github.com/odota/dotaconstants) | on start and on demand |
| Cosmetics (`items_game.txt`), EN/RU names, hero loadout slots | [dotabuff/d2vpkr](https://github.com/dotabuff/d2vpkr), files extracted from the game VPK | on start and on demand |
| Ownership | public Steam inventory (`steamcommunity.com/inventory/<id>/570/2`) | on demand |
| Hero, item, ability icons | Steam CDN; fallback: the installed game | lazily, cached in `%APPDATA%/Dota Companion/asset-cache` |
| Cosmetic icons | the user's installed Dota 2: `game/dota/pak01_dir.vpk` → `panorama/images/<image_inventory>_png.vtex_c`, decoded to PNG (read-only) | lazily, cached |

The installer ships an offline seed (`resources/seed/bundle.json.gz`, built by `npm run seed:build`), so the app works without internet from the first start. Every row stores its upstream `source_id` and `data_version`.

The game client is never modified. Skin Studio shows any loadout in the app; it does not apply cosmetics in real matches.

## Layout

```
electron/          main process: windows, IPC (zod-validated), asset protocol, updater, logging
core/              pure TypeScript, no Electron
  kv/              Valve KeyValues parser
  patch-manager/   source download, normalization into DataBundle
  cosmetics-engine/ items_game parser, slot rules, loadout validation, Steam inventory
  contracts/       typed IPC contract and settings schema
  game-bridge/ draft-engine/ build-engine/ analytics-engine/   interfaces for stages 5–8
database/          Drizzle schema, SQL migrations, repositories
src/               React renderer (pages, components, styles)
tests/unit/        Vitest, including tests on the real seed
tests/e2e/         Playwright driving the built Electron app
```

## Compatibility rules (Skin Studio)

Checked in the UI as you build and again in the main process before saving:

- an item fits a slot when its `item_slot` matches, or the hero slot's `CanEquipFromSlotType` allows it (inclusions/exclusions honored);
- items belong to the selected hero;
- personas replace regular slots that have persona counterparts; persona-slot items require the persona;
- two items that both replace the hero model raise a warning;
- one item per slot, no duplicates.

## 3D Viewer (stage 4)

The app ships no Valve models. Point it (Settings → 3D-модели, or the empty viewer) at a folder of glTF/GLB files you exported from your own Dota 2 install, e.g. with Source 2 Viewer keeping the `models/heroes/...` and `models/items/...` layout. Files are indexed in place and matched to the catalog by game model path (`model_player` in items_game, `Model` in hero scripts).

- base hero model + default items for empty slots + chosen items; skinned parts are re-bound to the hero skeleton by bone name, so they follow animations
- arcanas and personas that replace the hero model use the replacement model when it is in the library
- orbit 360°, zoom, pan, lighting presets, scenes, animation clips, auto-rotate, compare with the standard look, detached window
- particle effects are not rendered (exports don't carry them)

`node scripts/make-test-models.mjs` regenerates the rigged test models used by the tests (no game assets).

## Draft Analyzer (stage 5)

Statistics come from the OpenDota Explorer (read-only SQL over public match data): ranked All Pick matches of the current patch, per rank bracket, aggregated per UTC day — hero win rates, head-to-head matchups and same-team pairs. Days are fetched once (today's partial day is refreshed every 6 h), stored in SQLite and summed locally, so analysis works offline. About 3 requests per day of patch, throttled under OpenDota's free limit (60/min, ~3000/day). Positions come from parsed pro matches (lane + last-hit rank, 90 days) blended with hero roles.

Model (`core/draft-engine/engine.ts`): additive logistic model — hero win-rate log-odds, plus residuals of matchups and synergies over what win rates predict, with small samples shrunk to the expectation. Every suggestion lists its evidence (win %, games) and a confidence level. Automatic draft detection arrives with the Live Overlay (GSI, stage 7).

## Build Assistant (stage 6)

- Popular build: parsed pro games of the hero in the current and previous patch (OpenDota Explorer `player_matches`: purchase log, skill order, result). Items are split into start / early / core / late by median purchase time; components that are later combined (e.g. Perseverance → Battle Fury) are filtered out; win rates and alternatives are shown with sample sizes.
- Public numbers: OpenDota `scenarios/itemTimings` (parsed public matches) — item win rates on the hero.
- Against the draft: rules in `core/build-engine/rules.ts` fire on enemy traits detected from current-patch ability texts and hero roles (disables, magic damage, invisibility, evasion, illusions, summons, healing, passives, escape heroes). Each suggestion names the enemy abilities that triggered it; items missing from the current patch are skipped.
- Skill order and talents: most common choice per level / tier in pro games, with share and games.
- Data per hero is cached for 24 h and works offline from the cache.

## Live Overlay (stage 7)

- Valve's Game State Integration: the app listens on `127.0.0.1:3017` (configurable) and writes `gamestate_integration_dotacompanion.cfg` into `game/dota/cfg/gamestate_integration/` (with a random auth token) after the user presses the button. Dota must be started with the `-gamestateintegration` launch option. No game files are modified; packets with a wrong token are ignored.
- Dota 2 is found through Steam (registry + `libraryfolders.vdf`) or chosen manually; the running game is detected with `tasklist` and by incoming packets.
- Overlay: transparent always-on-top window with Compact / Items / Statistics / Draft / Full modes, opacity, saved position and size, click-through (the panel takes clicks only on hover or in move mode), hotkeys Ctrl+Shift+O (show/hide) and Ctrl+Shift+L (move mode), auto-show when the game starts. Works over the game in borderless-window mode.
- Items mode compares the current inventory with the Build Assistant priority list; Statistics compares GPM/XPM/last hits with OpenDota hero benchmarks; Draft mode shows the Draft Analyzer verdict for the board.
- The player's hero and side from GSI fill the Draft Analyzer automatically. Enemy picks are not sent to players by GSI, so they stay manual.

## Match history, analytics and AI Coach (stage 8)

- Import by SteamID64, a `steamcommunity.com/profiles/…` or `/id/…` link, or a Dota account id. Data comes from OpenDota
  (`/players/{id}`, `/players/{id}/matches` with an explicit column projection, `/matches/{id}`); the player must have
  **Expose Public Match Data** enabled in Dota 2. Turbo and other non-standard modes are excluded by OpenDota's default filter.
- The first import loads the whole history in one request; later imports ask only for the days since the newest stored match.
  Full details of the 40 newest matches are loaded automatically (1.1 s between requests); older ones on demand.
  Imports also run at startup when the last one is older than 6 h, and 5 minutes after Dota 2 closes.
- Storage: `player_profiles`, `player_matches` (normalized row as JSON + indexed columns), `match_details`. Re-imports never
  drop detail-derived fields (estimated position). Everything is included in the regular database backups.
- Analytics: win rate, KDA, GPM/XPM, last hits per minute; by hero, lane, estimated position, game length, solo/party;
  20-game trend; best/worst enemies and allies (win rate shrunk towards the player's average, k = 10); item effectiveness
  (final inventory, compared with the same heroes' games without the item, purchase minute from parsed matches);
  recurring builds; side-by-side comparison of two matches.
- AI Coach is rule-based and only speaks when a check has enough matches: form trend, hero pool, deaths in losses,
  OpenDota benchmark percentiles, game length, lanes, solo vs party, key item timing in wins vs losses, abandons, hardest
  opponents. Every finding shows its numbers and example matches; checks without data are listed under "what's missing".

## In-game coach

Short tips in the overlay during a match (`core/live-coach`), at most one every 7 s, each type can be switched off,
optional voice (Windows speech voices), `Ctrl+Shift+M` mutes it. Inputs: the player's own Game State Integration data,
the game clock and the player's imported match history — never data about opponents, and it never sends input to the game.

- Next item from Build Assistant is affordable; no teleport scroll; gold sitting unused; not enough gold for buyback (from a chosen minute).
- Unspent skill point (levels 1–16, from abilities + talents + attribute bonus reported by the game).
- Rune timers for patch 7.42: bounty every 4 min, water 2:00/4:00, power from 6:00 every 2 min; optional camp stack and day/night.
- GPM below the 25th percentile of players on the hero (OpenDota benchmarks).
- Personal habits: deaths above the average of the player's won games on this hero; key item later than its median minute in wins.

## Known limits

- Match history needs public match data in Dota 2 and an OpenDota-reachable account; purchase logs, lanes and positions exist only for matches OpenDota has parsed (a parse can be requested per match).

- Cosmetic icon URLs on the Steam CDN are derived from `image_inventory`; if an icon is missing upstream the tile shows its name instead.
- Ownership matching uses English market names. Non-cosmetic inventory entries (treasures, tickets) are reported as unmatched.
