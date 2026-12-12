/**
 * Bind an Academy request to the rendered account and scope. These values
 * are optimistic preconditions only, never the source of authorization.
 * Signed uploads and other origins must never receive Academy headers.
 */
export const staffFetch: typeof fetch = (input, init) => {
  const send = () => globalThis.fetch(input, init);
  if (typeof document === 'undefined') return send();
  const target = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
  if (target.origin !== location.origin || !/^\/api\/v1\/(studio|grading|teaching|admin|uploads|notebooks|media)\//.test(target.pathname)) return send();
  const shell = document.querySelector<HTMLElement>('[data-staff-actor] [data-staff-scope][data-workspace]');
  const guard = shell?.closest<HTMLElement>('[data-staff-actor]');
  if (!shell || !guard) return send();
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  headers.set('x-vfuture-staff-actor', guard.dataset.staffActor!);
  headers.set('x-vfuture-staff-workspace', shell.dataset.workspace!);
  headers.set('x-vfuture-staff-scope', shell.dataset.staffScope!);
  if (guard.dataset.savedScope !== undefined && !headers.has('x-vfuture-expected-saved-scope')) {
    headers.set('x-vfuture-expected-saved-scope', guard.dataset.savedScope);
  }
  return globalThis.fetch(input, { ...init, headers, redirect: 'error' });
};
