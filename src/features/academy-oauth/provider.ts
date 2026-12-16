import { academyBackend } from '@/lib/identity/provider';
import { mcpResourceUrl } from '@/features/studio-mcp/config';

export const clientId = 'https://chatgpt.com/oauth/client.json';
export const callback = 'https://chatgpt.com/connector_platform_oauth_redirect';
export const scope = 'studio.read';
export const browserCookie = '__Host-academy-mcp';

export function academyOAuth() {
  const backend = academyBackend();
  const mode = process.env.STUDIO_MCP_PROVIDER ?? (backend === 'azure' ? 'entra' : 'supabase');
  if (backend === 'supabase' ? mode !== 'supabase' : !['academy', 'entra'].includes(mode)) {
    throw new Error('Invalid Studio MCP provider');
  }
  return mode === 'academy';
}

export function issuer() {
  const resource = mcpResourceUrl();
  if (resource.protocol !== 'https:' || resource.origin !== process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '')) {
    throw new Error('Invalid Studio resource origin');
  }
  return resource.origin;
}
