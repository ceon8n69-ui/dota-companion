import { z } from 'zod';

export const settingsSchema = z.object({
  language: z.enum(['ru', 'en']).default('ru'),
  steamId: z.string().nullable().default(null),
  autoUpdateData: z.boolean().default(true),
  autoUpdateApp: z.boolean().default(true),
  cosmeticNameLanguage: z.enum(['en', 'ru']).default('en'),
  launchOnStartup: z.boolean().default(false),
  modelLibraryPath: z.string().nullable().default(null),
  draftBracket: z.enum(['herald_guardian', 'crusader_archon', 'legend_ancient', 'divine_immortal', 'all']).default('legend_ancient'),
  hotkeys: z
    .object({
      toggleOverlay: z.string().default('CommandOrControl+Shift+O'),
      openSkinStudio: z.string().default('CommandOrControl+Shift+S'),
      draftAnalyzer: z.string().default('CommandOrControl+Shift+D'),
      overlayInteract: z.string().default('CommandOrControl+Shift+L'),
    })
    .default({
      toggleOverlay: 'CommandOrControl+Shift+O',
      openSkinStudio: 'CommandOrControl+Shift+S',
      draftAnalyzer: 'CommandOrControl+Shift+D',
      overlayInteract: 'CommandOrControl+Shift+L',
    }),
  overlay: z
    .object({
      mode: z.enum(['compact', 'full', 'draft', 'items', 'stats']).default('compact'),
      opacity: z.number().min(0.3).max(1).default(0.92),
      autoShow: z.boolean().default(true),
      hoverToInteract: z.boolean().default(true),
      bounds: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }).nullable().default(null),
    })
    .default({ mode: 'compact', opacity: 0.92, autoShow: true, hoverToInteract: true, bounds: null }),
  gsi: z
    .object({ port: z.number().int().min(1024).max(65535).default(3017), token: z.string().nullable().default(null), dotaPath: z.string().nullable().default(null) })
    .default({ port: 3017, token: null, dotaPath: null }),
});

export type AppSettings = z.infer<typeof settingsSchema>;
export const settingsPatchSchema = settingsSchema.partial();
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;
export const DEFAULT_SETTINGS: AppSettings = settingsSchema.parse({});
