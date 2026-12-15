import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createServerClient: vi.fn(), getUser: vi.fn() }));

vi.mock('@supabase/ssr', () => ({ createServerClient: mocks.createServerClient }));
vi.mock('@/lib/env-client', () => ({ publicEnv: { NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' } }));

import { updateSession } from '@/lib/supabase/middleware';
import { config, middleware } from '@/middleware';

describe('Supabase session middleware', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('verifies the session and persists rotated cookies to both request and response', async () => {
    mocks.createServerClient.mockImplementation((_url, _key, options) => {
      options.cookies.setAll([{ name: 'sb-auth-token', value: 'rotated-token', options: { httpOnly: true, sameSite: 'lax', path: '/' } }]);
      return { auth: { getUser: mocks.getUser } };
    });
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
    const request = new NextRequest('https://academy.example/home', { headers: { cookie: 'sb-auth-token=expired-token' } });

    const response = await updateSession(request);

    expect(mocks.getUser).toHaveBeenCalledOnce();
    expect(request.cookies.get('sb-auth-token')?.value).toBe('rotated-token');
    expect(response.cookies.get('sb-auth-token')?.value).toBe('rotated-token');
  });

  it('keeps exactly the cookie options when no gateway key is configured', async () => {
    vi.stubEnv('SUPABASE_GATEWAY_KEY', '');
    mocks.createServerClient.mockReturnValue({ auth: { getUser: mocks.getUser } });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });

    await updateSession(new NextRequest('https://academy.example/home'));

    const options = mocks.createServerClient.mock.calls[0][2] as Record<string, unknown>;
    expect(Object.keys(options)).toEqual(['cookies']);
  });

  it('sends the server-only gateway key with the middleware session verification', async () => {
    const key = 'kT3vQ8n1Zp0xYw5uLr7sJc2bHd9eGf4aMi6oNq1VtXyAzBlCkD+EgFhIjKm/=';
    vi.stubEnv('SUPABASE_GATEWAY_KEY', key);
    mocks.createServerClient.mockReturnValue({ auth: { getUser: mocks.getUser } });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });

    await updateSession(new NextRequest('https://academy.example/home'));

    const options = mocks.createServerClient.mock.calls[0][2] as {
      cookies: { getAll: unknown; setAll: unknown };
      global: unknown;
    };
    expect(options.global).toEqual({ headers: { 'x-vfuture-gateway-key': key }, fetch: expect.any(Function) });
    expect(typeof options.cookies.getAll).toBe('function');
    expect(typeof options.cookies.setAll).toBe('function');
  });

  it('rejects a malformed gateway key without printing it', async () => {
    vi.stubEnv('SUPABASE_GATEWAY_KEY', 'MALFORMED SECRET');
    mocks.createServerClient.mockReturnValue({ auth: { getUser: mocks.getUser } });

    const failure = await updateSession(new NextRequest('https://academy.example/home'))
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('Invalid SUPABASE_GATEWAY_KEY');
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it('persists a supported lang query as the locale cookie before rendering', async () => {
    mocks.createServerClient.mockReturnValue({ auth: { getUser: mocks.getUser } });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const request = new NextRequest('https://academy.example/courses?lang=en');

    const response = await middleware(request);

    expect(request.cookies.get('locale')?.value).toBe('en');
    expect(response.cookies.get('locale')?.value).toBe('en');
  });

  it.each(['/academy', '/academy/unknown', '/privacy', '/terms', '/contact', '/missing-public-page'])('honors locale on public pages and their not-found state: %s', async (pathname) => {
    mocks.createServerClient.mockReturnValue({ auth: { getUser: mocks.getUser } });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const request = new NextRequest(`https://academy.example${pathname}?lang=en`, { headers: { cookie: 'locale=vi' } });
    const response = await middleware(request);
    expect(request.cookies.get('locale')?.value).toBe('en');
    expect(response.cookies.get('locale')?.value).toBe('en');
  });

  it.each(['/login', '/signup', '/forgot-password', '/reset-password', '/welcome', '/auth/confirm-email'])('honors language selection on the auth family: %s', async (pathname) => {
    mocks.createServerClient.mockReturnValue({ auth: { getUser: mocks.getUser } });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const response = await middleware(new NextRequest(`https://academy.example${pathname}?next=%2Fapp&lang=en`));
    expect(response.cookies.get('locale')?.value).toBe('en');
  });

  it.each(['/api/v1/public/courses', '/auth/callback', '/app/courses', '/account/connected-apps', '/studio', '/admin', '/grading', '/u/student', '/verify/certificate'])('does not change private or utility locale behavior: %s', async (pathname) => {
    mocks.createServerClient.mockReturnValue({ auth: { getUser: mocks.getUser } });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const request = new NextRequest(`https://academy.example${pathname}?lang=en`, { headers: { cookie: 'locale=vi' } });
    const response = await middleware(request);
    expect(request.cookies.get('locale')?.value).toBe('vi');
    expect(response.cookies.get('locale')).toBeUndefined();
  });

  it.each(['/invite/', '/login?next=%2Finvite%2F'])('keeps invitation return links private on %s', async prefix => {
    vi.stubEnv('ACADEMY_BACKEND', 'azure');
    vi.stubEnv('NEXT_PUBLIC_ACADEMY_BACKEND', 'azure');
    const response = await middleware(new NextRequest('https://academy.example' + prefix + 'a'.repeat(43)));
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(response.headers.get('X-Robots-Tag')).toContain('noindex');
  });

  it('overwrites an untrusted requested-path header with the real path and query', async () => {
    mocks.createServerClient.mockReturnValue({ auth: { getUser: mocks.getUser } });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const request = new NextRequest('https://academy.example/app/courses/course-1?step=2', {
      headers: { 'x-vfuture-request-path': '//evil.example/steal' },
    });

    const response = await middleware(request);

    expect(request.headers.get('x-vfuture-request-path')).toBe('/app/courses/course-1?step=2');
    expect(response.headers.get('x-middleware-request-x-vfuture-request-path'))
      .toBe('/app/courses/course-1?step=2');
  });

  it('forwards a unique production CSP nonce to Next and the browser on every request', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    mocks.createServerClient.mockReturnValue({ auth: { getUser: mocks.getUser } });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });

    const first = await middleware(new NextRequest('https://academy.example/courses'));
    const second = await middleware(new NextRequest('https://academy.example/courses'));
    const firstNonce = first.headers.get('x-middleware-request-x-nonce');
    const firstCsp = first.headers.get('content-security-policy');

    expect(firstNonce).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(second.headers.get('x-middleware-request-x-nonce')).not.toBe(firstNonce);
    expect(firstCsp).toContain(`'nonce-${firstNonce}'`);
    const scriptSources = firstCsp?.split(';')
      .map((value) => value.trim())
      .find((value) => value.startsWith('script-src '));
    expect(scriptSources).not.toContain("'unsafe-inline'");
    expect([...first.headers.keys()].filter((key) => key.toLowerCase() === 'content-security-policy'))
      .toHaveLength(1);
    expect(first.headers.get('x-middleware-request-content-security-policy')).toBe(firstCsp);
  });

  it('creates the nonce with Edge Web APIs when Node Buffer is unavailable', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubGlobal('Buffer', undefined);
    mocks.createServerClient.mockReturnValue({ auth: { getUser: mocks.getUser } });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });

    const response = await middleware(new NextRequest('https://academy.example/courses'));

    expect(response.headers.get('x-middleware-request-x-nonce')).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
  });

  it('excludes every sandboxed static asset source from document middleware', () => {
    expect(config.matcher).toEqual([
      '/((?!api/mcp(?:/|$)|\\.well-known/oauth-protected-resource(?:/|$)|studio-workers/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)',
    ]);
  });
  it('limits popup-compatible COOP to auth pages and preserves notebook isolation', async () => {
    mocks.createServerClient.mockReturnValue({ auth: { getUser: mocks.getUser } });mocks.getUser.mockResolvedValue({data:{user:null},error:null});
    const entrance = await middleware(new NextRequest('https://academy.example/'));
    expect(entrance.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin-allow-popups');
    expect(entrance.headers.get('Cache-Control')).toBe('no-store');
    expect((await middleware(new NextRequest('https://academy.example/login'))).headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin-allow-popups');
    expect((await middleware(new NextRequest('https://academy.example/auth/popup'))).headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin-allow-popups');
    expect((await middleware(new NextRequest('https://academy.example/app'))).headers.get('Cross-Origin-Opener-Policy')).toBeNull();
    expect((await middleware(new NextRequest('https://academy.example/app/courses/course/items/item/notebook'))).headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
  });

});
