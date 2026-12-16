import 'server-only';
import { createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { NextResponse } from 'next/server';
import { mcpEnabled } from '@/features/studio-mcp/config';
import { createReadOnlyDatabase } from '@/features/studio-mcp/db/read-only-database';
import { isMcpAccessBlocked } from '@/features/studio-mcp/auth/access-block';
import { mcpUnauthIpKey } from '@/features/studio-mcp/http/handle-request';
import { hasStudioConsentAccess, isConsentTester } from '@/features/oauth-consent/admission';
import { getActorForUserId } from '@/lib/permissions';
import { enforceRateLimit, RATE_LIMITS } from '@/lib/rate-limit';
import { ApiError } from '@/lib/api';
import { academyOAuth, browserCookie, callback, clientId, issuer, scope } from './provider';
import { digest, oauthStore, secret } from './store';

const keys = createRemoteJWKSet(new URL('https://chatgpt.com/oauth/jwks.json'));
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
const failure = (error = 'invalid_request', status = 400) => Response.json({ error }, { status, headers });
const single = (p: URLSearchParams) => new Set(p.keys()).size === p.size;
export const challenge = (value: string) => createHash('sha256').update(value).digest('base64url');

// Only the fixed ChatGPT document and key location are trusted. Never fetch a supplied URL.
let validUntil = 0;
async function clientMetadataValid() {
  if (Date.now() < validUntil) return true;
  const response = await fetch(clientId, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(5000) });
  if (!response.ok) return false;
  const doc = await response.json();
  const methods = doc.token_endpoint_auth_methods_supported ?? [doc.token_endpoint_auth_method];
  if (doc.client_id !== clientId || doc.jwks_uri !== 'https://chatgpt.com/oauth/jwks.json'
    || !Array.isArray(doc.redirect_uris) || !doc.redirect_uris.includes(callback)
    || !Array.isArray(methods) || !methods.includes('private_key_jwt')) return false;
  validUntil = Date.now() + 300000;
  return true;
}

export function endpoint(action: 'metadata' | 'authorize' | 'token' | 'revoke') {
  return async (request: Request) => {
    try {
      if (!mcpEnabled() || !academyOAuth()) return new Response(null, { status: 404, headers });
      const base = issuer();
      const url = new URL(request.url);
      if (url.origin !== base) return failure();
      const root = base + '/api/v1/oauth/';
      if (action === 'metadata') return Response.json({
        issuer: base, authorization_endpoint: root+'authorize', token_endpoint: root+'token',
        revocation_endpoint: root+'revoke', response_types_supported: ['code'],
        grant_types_supported: ['authorization_code','refresh_token'],
        code_challenge_methods_supported: ['S256'], scopes_supported: [scope,'offline_access'],
        client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
        token_endpoint_auth_methods_supported: ['private_key_jwt'],
        revocation_endpoint_auth_methods_supported: ['private_key_jwt'],
        token_endpoint_auth_signing_alg_values_supported: ['RS256'],
      }, { headers });
      const db = createReadOnlyDatabase();
      await enforceRateLimit(db, 'oauth:'+action+':'+mcpUnauthIpKey(request), RATE_LIMITS.mcpUnauthIp);
      const resource = base + '/api/mcp';
      if (action === 'authorize') {
        const p = url.searchParams;
        const state = p.get('state');
        const pkce = p.get('code_challenge');
        const scopes = (p.get('scope') || scope).split(' ');
        if (!single(p) || p.get('client_id') !== clientId || p.get('redirect_uri') !== callback
          || p.get('response_type') !== 'code' || p.get('resource') !== resource || !state || state.length > 1024
          || p.get('code_challenge_method') !== 'S256' || !pkce || !/^[\w-]{43}$/.test(pkce)) return failure();
        if (!scopes.includes(scope) || scopes.some(s => s !== scope && s !== 'offline_access')) return failure('invalid_scope');
        if (!await clientMetadataValid()) return failure('temporarily_unavailable', 503);
        const browser = secret(), id = secret();
        await oauthStore('start', { id: digest(id), browser: digest(browser), params: { state, challenge: pkce, resource, scopes } });
        const response = NextResponse.redirect(base+'/studio/connect/authorize?authorization_id='+id, { status: 303, headers });
        response.cookies.set(browserCookie, browser, { secure: true, httpOnly: true, sameSite: 'lax', path: '/', maxAge: 600 });
        return response;
      }
      if (url.search || !/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('content-type') ?? '')
        || !request.body || Number(request.headers.get('content-length')) > 16384) return failure();
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if ((size += value.length) > 16384) { await reader.cancel(); return failure(); }
        chunks.push(value);
      }
      const p = new URLSearchParams(Buffer.concat(chunks).toString());
      if (!single(p) || (p.has('client_id') && p.get('client_id') !== clientId)
        || p.get('client_assertion_type') !== 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer') return failure('invalid_client');
      if (!await clientMetadataValid()) return failure('temporarily_unavailable', 503);
      let jti: string;
      try {
        const { payload } = await jwtVerify(p.get('client_assertion') ?? '', keys, {
          algorithms: ['RS256'], issuer: clientId, subject: clientId, audience: [base, root+action],
          requiredClaims: ['exp','iat','jti'], maxTokenAge: 300, clockTolerance: 10,
        });
        if (!payload.jti || typeof payload.jti !== 'string' || payload.exp! > Date.now()/1000+600) return failure('invalid_client');
        jti = digest(payload.jti);
      } catch { return failure('invalid_client'); }
      if (action === 'revoke') {
        if (!p.get('token')) return failure();
        await oauthStore('revoke', { hash: digest(p.get('token')!), jti });
        return new Response(null, { status: 200, headers });
      }
      const grant = p.get('grant_type');
      const code = grant === 'authorization_code';
      if (!code && grant !== 'refresh_token') return failure('unsupported_grant_type');
      if ((code || p.has('resource')) && p.get('resource') !== resource) return failure('invalid_target');
      const verifier = p.get('code_verifier') ?? '';
      if (code && (p.get('redirect_uri') !== callback || !/^[\w.~-]{43,128}$/.test(verifier))) return failure();
      const value = p.get(code ? 'code' : 'refresh_token');
      if (!value) return failure();
      const access = 'vfa_'+secret(), refresh = 'vfr_'+secret();
      const result = await oauthStore<{ userId: string; ttl: number } | null>(grant, {
        hash: digest(value), challenge: challenge(verifier), access: digest(access), refresh: digest(refresh), jti,
      });
      if (!result?.userId || !isConsentTester(result.userId) || await isMcpAccessBlocked(result.userId, db)
        || !hasStudioConsentAccess(await getActorForUserId(result.userId, db))) return failure('invalid_grant');
      return Response.json({ access_token: access, refresh_token: refresh, token_type: 'Bearer',
        expires_in: result.ttl, scope }, { headers });
    } catch (error) {
      return error instanceof ApiError && error.status === 429 ? failure('slow_down',429) : failure('temporarily_unavailable',503);
    }
  };
}
