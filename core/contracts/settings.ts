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
    })
    .default({
      toggleOverlay: 'CommandOrControl+Shift+O',
      openSkinStudio: 'CommandOrControl+Shift+S',
      draftAnalyzer: 'CommandOrControl+Shift+D',
    }),
});

export type AppSettings = z.infer<typeof settingsSchema>;
export const settingsPatchSchema = settingsSchema.partial();
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;
export const DEFAULT_SETTINGS: AppSettings = settingsSchema.parse({});
