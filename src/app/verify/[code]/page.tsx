import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { cache } from 'react';
import { getLocale, getTranslations } from 'next-intl/server';

import { StudentShareHeader } from '@/features/profile/ui/StudentShareHeader';
import { verify } from '@/features/certificates/service';
import { checkPublicRateLimit } from '@/features/marketing/public-http';

export const dynamic = 'force-dynamic';

const verificationForPage = cache(async (code: string) => {
  const requestHeaders = await headers();
  const decision = await checkPublicRateLimit(new Request(
    `https://academy.invalid/verify/${encodeURIComponent(code)}`,
    { headers: requestHeaders },
  ));
  if (!decision.allowed) return { rateLimited: true as const, certificate: null };
  return { rateLimited: false as const, certificate: await verify(code) };
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const [lookup, locale] = await Promise.all([verificationForPage(code), getLocale()]);
  const title = locale === 'vi' ? 'Xác minh chứng chỉ' : 'Certificate verification';
  return {
    title: [lookup.certificate?.courseTitle, title, 'VFuture Academy'].filter(Boolean).join(' | '),
  };
}

export default async function CertificateVerificationPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const [locale, t, lookup] = await Promise.all([
    getLocale(),
    getTranslations('certificateVerification'),
    verificationForPage(code),
  ]);
  const { certificate, rateLimited } = lookup;
  const date = certificate
    ? new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'vi-VN', {
      year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Ho_Chi_Minh',
    }).format(new Date(certificate.issuedAt))
    : null;

  return (
    <main id="main-content" className="student-share grid place-items-center p-3 sm:p-8">
      <section className="w-full max-w-2xl rounded-lg border border-border p-5 sm:p-9">
        <StudentShareHeader locale={locale === 'en' ? 'en' : 'vi'} />
        <div className="mt-8">
          <p className="font-mono text-xs font-medium tracking-[0.18em] text-primary uppercase">{t('eyebrow')}</p>
          <h1 className="mt-4 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">
            {rateLimited
              ? locale === 'vi' ? 'Tạm thời không thể xác minh' : 'Verification temporarily unavailable'
              : certificate ? t('validTitle') : t('invalidTitle')}
          </h1>
          <p className="mt-4 text-muted-foreground">
            {rateLimited
              ? locale === 'vi' ? 'Vui lòng thử xác minh lại sau.' : 'Please try verification again soon.'
              : certificate ? t('validDescription') : t('invalidDescription')}
          </p>
        </div>
        {certificate ? (
          <dl className="mt-8 grid gap-5 rounded-xl border border-border p-5 sm:grid-cols-2">
            <div><dt className="text-sm text-muted-foreground">{t('learner')}</dt><dd className="mt-1 font-semibold">{certificate.learnerDisplayName}</dd></div>
            <div><dt className="text-sm text-muted-foreground">{t('course')}</dt><dd className="mt-1 font-semibold">{certificate.courseTitle}</dd></div>
            <div><dt className="text-sm text-muted-foreground">{t('issued')}</dt><dd className="mt-1">{date}</dd></div>
            <div><dt className="text-sm text-muted-foreground">{t('serial')}</dt><dd className="mt-1 font-mono text-sm">{certificate.serial}</dd></div>
          </dl>
        ) : null}
        {certificate?.pdfUrl ? (
          <a
            href={certificate.pdfUrl}
            rel="noreferrer"
            className="mt-8 mr-5 inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline"
          >
            {locale === 'vi' ? 'Tải chứng chỉ' : 'Download certificate'}
          </a>
        ) : null}
        <Link href="/courses" className="mt-8 inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline">{t('browseCourses')}</Link>
      </section>
    </main>
  );
}
