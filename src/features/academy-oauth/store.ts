import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { createAzureDataClient } from '@/lib/database/azure-client';
import { StudioMcpError } from '@/features/studio-mcp/errors';
import { clientId, issuer } from './provider';

export const digest = (s: string) => createHash('sha256').update(s).digest('hex');
export const secret = () => randomBytes(32).toString('base64url');

export async function oauthStore<T>(op: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await createAzureDataClient('service_role')
    .rpc('academy_mcp_oauth', { op, p: { ...params, resource: issuer() + '/api/mcp' } })
    .abortSignal(AbortSignal.timeout(8000));
  if (error) throw new StudioMcpError('SERVICE_UNAVAILABLE');
  return data as T;
}

export async function verifyAcademyToken(token: string) {
  if (!/^vfa_[\w-]{43}$/.test(token)) throw new StudioMcpError('UNAUTHENTICATED');
  const grant = await oauthStore<{ userId: string; expiresAt: number } | null>('access', { hash: digest(token) });
  if (!grant?.userId || !(grant.expiresAt > Date.now()/1000)) throw new StudioMcpError('UNAUTHENTICATED');
  return { ...grant, clientId };
}
