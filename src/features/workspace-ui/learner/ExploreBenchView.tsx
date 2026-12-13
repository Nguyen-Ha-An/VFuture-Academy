import Link from 'next/link';
import { ArrowRight, BookOpen, BriefcaseBusiness, FolderKanban, LibraryBig } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { PageHeader } from '../ui/PageHeader';
import './explore.css';

const icons = { courses: BookOpen, projects: FolderKanban, opportunities: BriefcaseBusiness, resources: LibraryBig };
export type ExploreDestination = { section?: keyof typeof icons; href: string; label: string; description: string };

/** The four existing catalog destinations, with a single link per choice. */
export function ExploreBenchView({ destinations }: { destinations: ExploreDestination[] }) {
  const t = useTranslations('learner.focus');
  const bench = useTranslations('bench.learner.explore');
  return <section aria-labelledby="explore-title" className="canvas-page canvas-learning canvas-explore">
    <PageHeader kicker={bench('kicker')} title={t('exploreTitle')} titleId="explore-title" lead={t('exploreDescription')} />
    <ul className="vf-l-explore">
      {destinations.map(({ href, label, description, section }) => {
        const Icon = icons[section ?? 'resources'];
        return <li key={href}>
          <Link href={href}>
            <span className="vf-explore-icon"><Icon aria-hidden size={22} /></span>
            <h2>{label}</h2>
            <p>{description}</p>
            <ArrowRight className="vf-l-arrow" aria-hidden size={18} />
          </Link>
        </li>;
      })}
    </ul>
  </section>;
}
