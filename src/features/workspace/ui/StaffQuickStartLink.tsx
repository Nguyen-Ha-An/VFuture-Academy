import Link from 'next/link';
import { useLocale } from 'next-intl';

export const staffQuickStartHref = '/account/staff-quick-start';

export function StaffQuickStartLink() {
  const locale = useLocale();
  return <Link href={staffQuickStartHref} className="text-sm font-medium text-primary underline underline-offset-4">
    {locale === 'vi' ? 'Hướng dẫn nhanh cho nhân sự' : 'Staff quick start'}
  </Link>;
}
