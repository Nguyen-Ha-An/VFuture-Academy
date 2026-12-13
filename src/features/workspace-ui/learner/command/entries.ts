import { learnerDestinations } from '@/features/learner/destinations';
import { routes } from '@/lib/routes';

/**
 * The learner command menu's authorized destinations. Global navigation owns workspace entry;
 * command search also exposes useful Profile section shortcuts such as XP. Preferences hand off
 * to the shared Account owner instead of duplicating its mutation controls. Pure, so the
 * trigger chunk can import it without cmdk.
 */

export type LearnerCommandGroup = 'goTo' | 'explore' | 'account' | 'workspaces';

export type LearnerCommandEntry = {
  /** Unique cmdk value; never matched against the query. */
  id: string;
  group: LearnerCommandGroup;
  href: string;
  label: string;
  /** The other locale's label plus synonyms, searched after the label. */
  keywords: string;
  /** Section code (A1–A6) shown beside Go to entries. */
  code?: string;
  /** The `g` then digit shortcut from BenchBar, for Go to entries. */
  shortcutKey?: string;
};

export type LearnerCommandDestinations = {
  studio?: string | null;
  grading?: string | null;
  admin?: string | null;
};

/** Translators the entries read: `learner.focus`, `common`, `bench.learner.command` and its keywords. */
export type LearnerCommandTranslators = {
  focus: (key: string) => string;
  common: (key: string) => string;
  command: (key: string) => string;
  keywords: (key: string) => string;
};

export function learnerCommandEntries({ focus, common, command, keywords }: LearnerCommandTranslators, destinations: LearnerCommandDestinations = {}, locale = 'en'): LearnerCommandEntry[] {
  const entry = (group: LearnerCommandGroup, key: string, href: string, label: string, extra: Partial<LearnerCommandEntry> = {}): LearnerCommandEntry =>
    ({ id: `${group}:${key}`, group, href, label, keywords: keywords(key), ...extra });
  const profile = routes.learner.profile();
  const workspaces = [
    { key: 'studio', href: destinations.studio, label: common('openStudio') },
    { key: 'grading', href: destinations.grading, label: common('openGrading') },
    { key: 'admin', href: destinations.admin, label: common('openAdmin') },
  ].flatMap(item => item.href ? [entry('workspaces', item.key, item.href, item.label)] : []);
  return [
    ...learnerDestinations(locale).map(({ key, href, label, keywords: search, code, shortcutKey }) => ({
      id: `goTo:${key}`, group: 'goTo' as const, href, label, code, shortcutKey,
      keywords: ['learning', 'courses', 'explore'].includes(key) ? `${search} ${keywords(key)}` : search,
    })),
    entry('explore', 'resources', routes.learner.resources(), focus('resources')),
    entry('explore', 'opportunities', routes.learner.opportunities(), focus('opportunities')),
    entry('explore', 'projects', routes.learner.projects(), focus('projects')),
    // The Projects page's primary action, so a proposal is one jump away.
    entry('explore', 'propose', routes.learner.newProject(), command('propose')),
    entry('account', 'profile', profile, focus('profile')),
    entry('account', 'certificates', `${profile}#certificates-heading`, focus('certificates')),
    entry('account', 'xp', `${profile}#xp-heading`, 'XP'),
    entry('account', 'leaderboard', routes.learner.leaderboard(), focus('leaderboard')),
    ...workspaces,
  ];
}
