import { resolveL10nString } from '@/content-engine/compile/localize';
import type { L10nString, Locale } from '@/content-engine';
import { recordOf } from '@/features/learning/record';

export function localized(value: unknown, locale: Locale, defaultLocale: Locale): string {
  if (typeof value === 'string') return value;
  const map = recordOf(value);
  return map ? resolveL10nString(map as L10nString, locale, defaultLocale) : '';
}

export function localizedOutline(value: unknown, locale: Locale, defaultLocale: Locale, statuses: Record<string, string>) {
  const modules = recordOf(value)?.modules;
  return {
    modules: Array.isArray(modules) ? modules.flatMap((moduleValue) => {
      const courseModule = recordOf(moduleValue);
      if (!courseModule || typeof courseModule.id !== 'string') return [];
      const items = Array.isArray(courseModule.items) ? courseModule.items.flatMap((itemValue) => {
        const item = recordOf(itemValue);
        if (!item || typeof item.id !== 'string' || !['lesson', 'exam', 'assignment'].includes(String(item.type))) return [];
        return [{
          id: item.id,
          type: item.type,
          title: localized(item.title, locale, defaultLocale),
          required: item.required !== false,
          status: statuses[item.id] ?? 'not_started',
          ...(typeof item.estimatedMinutes === 'number' ? { estimatedMinutes: item.estimatedMinutes } : {}),
        }];
      }) : [];
      return [{ id: courseModule.id, title: localized(courseModule.title, locale, defaultLocale), items }];
    }) : [],
  };
}
