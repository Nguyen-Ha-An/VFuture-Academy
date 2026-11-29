import { describe, expect, it } from 'vitest';

import { PRODUCTION_FILES_ORIGIN, resolveFilesOrigin } from '@/features/files/origin';

describe('Files origin selection', () => {
  it('pins production to Files even if a preview origin is present without explicit preview mode', () => {
    expect(resolveFilesOrigin({
      NODE_ENV: 'production', VERCEL_ENV: 'production',
      ACADEMY_FILES_PREVIEW_ORIGIN: 'https://academy-files-preview.azurestaticapps.net',
    })).toBe(PRODUCTION_FILES_ORIGIN);
  });

  it('uses an explicitly approved Azure Static Web Apps origin only in Vercel preview', () => {
    expect(resolveFilesOrigin({
      NODE_ENV: 'production', VERCEL_ENV: 'preview', ACADEMY_FILES_ORIGIN_MODE: 'preview',
      ACADEMY_FILES_PREVIEW_ORIGIN: 'https://academy-files-preview.azurestaticapps.net',
    })).toBe('https://academy-files-preview.azurestaticapps.net');
  });

  it('allows only an exact explicitly approved product-owned preview hostname', () => {
    expect(resolveFilesOrigin({
      NODE_ENV: 'development', ACADEMY_FILES_ORIGIN_MODE: 'preview',
      ACADEMY_FILES_PREVIEW_ORIGIN: 'https://academy-files-preview.vfuturelabs.org',
      ACADEMY_FILES_PREVIEW_HOSTNAME: 'academy-files-preview.vfuturelabs.org',
    })).toBe('https://academy-files-preview.vfuturelabs.org');
  });

  it.each([
    ['preview mode without an origin', { VERCEL_ENV: 'preview', ACADEMY_FILES_ORIGIN_MODE: 'preview' }],
    ['preview mode in production', { NODE_ENV: 'production', VERCEL_ENV: 'production', ACADEMY_FILES_ORIGIN_MODE: 'preview', ACADEMY_FILES_PREVIEW_ORIGIN: 'https://academy-files-preview.azurestaticapps.net' }],
    ['a production Files host selected as preview', { VERCEL_ENV: 'preview', ACADEMY_FILES_ORIGIN_MODE: 'preview', ACADEMY_FILES_PREVIEW_ORIGIN: PRODUCTION_FILES_ORIGIN }],
    ['an unapproved custom host', { NODE_ENV: 'development', ACADEMY_FILES_ORIGIN_MODE: 'preview', ACADEMY_FILES_PREVIEW_ORIGIN: 'https://academy-files-preview.vfuturelabs.org' }],
    ['a mismatched custom hostname', { NODE_ENV: 'development', ACADEMY_FILES_ORIGIN_MODE: 'preview', ACADEMY_FILES_PREVIEW_ORIGIN: 'https://other.vfuturelabs.org', ACADEMY_FILES_PREVIEW_HOSTNAME: 'academy-files-preview.vfuturelabs.org' }],
    ['an insecure preview URL', { NODE_ENV: 'development', ACADEMY_FILES_ORIGIN_MODE: 'preview', ACADEMY_FILES_PREVIEW_ORIGIN: 'http://academy-files-preview.azurestaticapps.net' }],
    ['a Vercel preview without explicit mode', { NODE_ENV: 'production', VERCEL_ENV: 'preview' }],
  ] as const)('fails closed for %s', (_name, environment) => {
    expect(() => resolveFilesOrigin(environment)).toThrow();
  });
});
