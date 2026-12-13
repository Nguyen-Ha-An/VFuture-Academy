'use client';

import Link from 'next/link';
import { learnerDestinations, learnerSection } from '@/features/learner/destinations';
import { useState, type SyntheticEvent } from 'react';
import { Link as NativeLink } from '@instructure/ui-link/v11_7';
import { Button as NativeButton } from '@instructure/ui-buttons/v11_7';
import { SideNavBar } from '@instructure/ui-side-nav-bar/v11_7';
import { useLocale } from 'next-intl';
import { usePathname } from 'next/navigation';
import { BookOpen, CalendarDays, Compass, GraduationCap, LayoutDashboard, Settings, UserRound, PencilRuler, type LucideIcon } from 'lucide-react';
import { BrandMark } from '@/features/workspace-ui/ui/primitives';

type Destination = { key: string; href: string; label: string; icon: LucideIcon };

/** Workspace entry links use server-resolved admission destinations. The rail grants no access. */
export function GlobalNavigation({ studio, grading, admin, mobile = false, onNavigate, onNavigateRequest, label, onAccount, accountOpen = false, accountControls, onCourses, coursesOpen = false, coursesControls }: { studio?: string | null; grading?: string | null; admin?: string | null; mobile?: boolean; onNavigate?: () => void; onNavigateRequest?: (event: SyntheticEvent<unknown>, href: string) => void; label?: string; onAccount?: (event: SyntheticEvent<unknown>) => void; accountOpen?: boolean; accountControls?: string; onCourses?: (event: SyntheticEvent<unknown>) => void; coursesOpen?: boolean; coursesControls?: string }) {
  const vi = useLocale() === 'vi';
  const [minimized, setMinimized] = useState(false);
  const pathname = usePathname();
  const section = learnerSection(pathname);
  const accountRoute = section === 'profile';
  const [today, courses, explore, calendar] = learnerDestinations(vi ? 'vi' : 'en');
  const items: Destination[] = [
    { ...today, label: onNavigateRequest ? today.label : vi ? 'Tổng quan' : 'Dashboard', icon: LayoutDashboard },
    { ...courses, icon: BookOpen },
    { ...calendar, icon: CalendarDays },
    { ...explore, icon: Compass },
    ...(studio ? [{ key: 'studio', href: studio, label: 'Studio', icon: PencilRuler }] : []),
    ...(grading ? [{ key: 'grading', href: grading, label: vi ? 'Giảng dạy' : 'Teaching', icon: GraduationCap }] : []),
    ...(admin ? [{ key: 'admin', href: admin, label: vi ? 'Quản trị' : 'Admin', icon: Settings }] : []),
    ...(!onAccount ? [{ key: 'profile', href: '/app/profile', label: vi ? 'Tài khoản' : 'Account', icon: UserRound }] : []),
  ];
  const active = (item: Destination) => {
    if (item.key === 'studio' || item.key === 'grading' || item.key === 'admin') return pathname.startsWith(`/${item.key}`);
    if (item.key === 'learning') return section === 'learning' || section === 'tasks' || section === 'results';
    return section === item.key;
  };
  const navigationLabel = label ?? (vi ? 'Điều hướng toàn cục' : 'Global navigation');
  const accountLabel = vi ? 'Tài khoản' : 'Account';
  if (mobile) return <nav className="canvas-global-nav canvas-global-nav-mobile" aria-label={navigationLabel}>
    <ul>{items.map(item => item.key === 'courses' && onCourses ? <li key={item.key}><NativeButton type="button" onClick={onCourses} aria-haspopup="dialog" aria-expanded={coursesOpen} aria-controls={coursesControls} aria-current={active(item) ? 'page' : undefined} color="secondary" withBackground={coursesOpen || active(item)} size="small" display="block" textAlign="start" renderIcon={<item.icon aria-hidden="true" />}>{item.label}</NativeButton></li> : <li key={item.key}><NativeLink forceButtonRole={false} as={Link} href={item.href} data-academy-managed-navigation={onNavigateRequest ? 'true' : undefined} onClick={event => onNavigateRequest ? onNavigateRequest(event, item.href) : onNavigate?.()} aria-current={active(item) ? 'page' : undefined} color="link" size="small" display="flex" renderIcon={<item.icon aria-hidden="true" />}>{item.label}</NativeLink></li>)}
      {onAccount && <li><NativeButton type="button" className="canvas-account-trigger" onClick={onAccount} aria-haspopup="dialog" aria-expanded={accountOpen} aria-controls={accountControls} aria-current={accountRoute ? 'page' : undefined} color="secondary" withBackground={accountOpen || accountRoute} size="small" display="block" textAlign="start" renderIcon={<UserRound aria-hidden="true" />}>{accountLabel}</NativeButton></li>}
    </ul>
  </nav>;
  // Native 11.7.10 owns its minimized state: its controlled prop does not update
  // child labels. Mirror the supported callback into the layout token, without remounting.
  return <div className="canvas-global-nav" data-minimized={minimized ? 'true' : 'false'}>
    <SideNavBar defaultMinimized={false} onMinimized={(_event, value) => setMinimized(value)} label={navigationLabel} toggleLabel={{ expandedLabel: vi ? 'Thu gọn điều hướng' : 'Collapse navigation', minimizedLabel: vi ? 'Mở rộng điều hướng' : 'Expand navigation' }} themeOverride={{ width: '84px', minimizedWidth: '56px', margin: '0', minimizedMargin: '0', contentMargin: '0', contentGap: '0', borderRadius: '0', minimizedBorderRadius: '0', backgroundColor: '#064d53', fontColor: '#fff' }}>
      <SideNavBar.Item as={Link} href="/app" className="canvas-global-brand" icon={<BrandMark className="canvas-brand-symbol" />} label="VFuture" data-academy-managed-navigation={onNavigateRequest ? 'true' : undefined} onClick={event => onNavigateRequest ? onNavigateRequest(event, today.href) : onNavigate?.()} />
      {items.map(item => item.key === 'courses' && onCourses ? <SideNavBar.Item key={item.key} as="button" type="button" onClick={onCourses} aria-haspopup="dialog" aria-expanded={coursesOpen} aria-controls={coursesControls} aria-current={active(item) ? 'page' : undefined} selected={coursesOpen || active(item)} icon={<item.icon aria-hidden="true" />} label={item.label} themeOverride={{ borderRadius: '0', fontSize: '11px', contentPadding: '9px 5px', fontColor: '#fff', hoverBackgroundColor: '#09616a', selectedBackgroundColor: '#fff', selectedFontColor: '#075961', innerFocusOutlineColor: '#f4d78a' }} /> : <SideNavBar.Item key={item.key} as={Link} href={item.href} data-academy-managed-navigation={onNavigateRequest ? 'true' : undefined} onClick={event => onNavigateRequest ? onNavigateRequest(event, item.href) : onNavigate?.()} selected={active(item)} aria-current={active(item) ? 'page' : undefined} icon={<item.icon aria-hidden="true" />} label={item.label} themeOverride={{ borderRadius: '0', fontSize: '11px', contentPadding: '9px 5px', fontColor: '#fff', hoverBackgroundColor: '#09616a', selectedBackgroundColor: '#fff', selectedFontColor: '#075961', innerFocusOutlineColor: '#f4d78a' }} />)}
      {onAccount && <SideNavBar.Item as="button" type="button" className="canvas-account-trigger" onClick={onAccount} aria-haspopup="dialog" aria-expanded={accountOpen} aria-controls={accountControls} aria-current={accountRoute ? 'page' : undefined} selected={accountOpen || accountRoute} icon={<UserRound aria-hidden="true" />} label={accountLabel} themeOverride={{ borderRadius: '0', fontSize: '11px', contentPadding: '9px 5px', fontColor: '#fff', hoverBackgroundColor: '#09616a', selectedBackgroundColor: '#fff', selectedFontColor: '#075961', innerFocusOutlineColor: '#f4d78a' }} />}
    </SideNavBar>
  </div>;
}
