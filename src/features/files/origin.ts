import { ApiError } from '@/lib/api';

export const PRODUCTION_FILES_ORIGIN = 'https://files.vfuturelabs.org';

type FilesOriginEnvironment = Record<string, string | undefined>;

function unavailable(): never {
  throw new ApiError(503, 'FILES_ORIGIN_UNAVAILABLE', 'The configured Files environment is unavailable');
}

/** Production is pinned; preview selection requires an explicit environment and exact approved host. */
export function resolveFilesOrigin(environment: FilesOriginEnvironment = process.env): string {
  const mode = environment.ACADEMY_FILES_ORIGIN_MODE?.trim();
  if (mode !== 'preview') {
    if (mode && mode !== 'production') return unavailable();
    if (environment.VERCEL_ENV === 'preview') return unavailable();
    if (environment.NODE_ENV === 'development'
      && (environment.ACADEMY_FILES_PILOT_WRITES_ENABLED === 'true'
        || environment.ACADEMY_FILES_ASSIGNMENT_WRITES_ENABLED === 'true')) return unavailable();
    return PRODUCTION_FILES_ORIGIN;
  }

  if (environment.VERCEL_ENV === 'production'
    || (environment.NODE_ENV === 'production' && environment.VERCEL_ENV !== 'preview')) return unavailable();

  const configuredOrigin = environment.ACADEMY_FILES_PREVIEW_ORIGIN?.trim();
  if (!configuredOrigin) return unavailable();

  try {
    const url = new URL(configuredOrigin);
    const hostname = url.hostname.toLowerCase();
    const customHostname = environment.ACADEMY_FILES_PREVIEW_HOSTNAME?.trim().toLowerCase();
    const isStaticWebApp = hostname.endsWith('.azurestaticapps.net');
    const isApprovedCustomHostname = Boolean(customHostname)
      && /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(customHostname!)
      && customHostname!.endsWith('.vfuturelabs.org')
      && customHostname !== 'files.vfuturelabs.org'
      && hostname === customHostname;

    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.pathname !== '/'
      || url.search || url.hash || hostname === 'files.vfuturelabs.org'
      || (!isStaticWebApp && !isApprovedCustomHostname)
      || (customHostname && hostname !== customHostname)) return unavailable();

    return url.origin;
  } catch {
    return unavailable();
  }
}
