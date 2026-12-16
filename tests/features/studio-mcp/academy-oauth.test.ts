import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { endpoint, challenge } from '@/features/academy-oauth/endpoints';
import { callback, clientId } from '@/features/academy-oauth/provider';
import { mcpProtectedResourceMetadata } from '@/features/studio-mcp/http/challenge';
import { oauthStore } from '@/features/academy-oauth/store';

vi.mock('server-only',()=>({}));
vi.mock('@/features/studio-mcp/http/handle-request',()=>({mcpUnauthIpKey:()=> 'test'}));
vi.mock('@/features/studio-mcp/db/read-only-database',()=>({createReadOnlyDatabase:()=>({})}));
vi.mock('@/features/studio-mcp/auth/access-block',()=>({isMcpAccessBlocked:async()=>false}));
vi.mock('@/features/oauth-consent/admission',()=>({hasStudioConsentAccess:()=>true,isConsentTester:()=>true}));
vi.mock('@/lib/permissions',()=>({getActorForUserId:async()=>({})}));
vi.mock('@/lib/rate-limit',()=>({enforceRateLimit:vi.fn(), RATE_LIMITS:{}}));
vi.mock('@/features/academy-oauth/store',async importOriginal=>({
  ...await importOriginal<typeof import('@/features/academy-oauth/store')>(),oauthStore:vi.fn(),
}));
const base='https://academy.example';
const resource=base+'/api/mcp';
const root=base+'/oauth2/';
const verifier='v'.repeat(43);
const params={client_id:clientId,redirect_uri:callback,state:'test',response_type:'code',resource,
  scope:'studio.read offline_access',code_challenge_method:'S256',code_challenge:challenge(verifier)};
const authorize=(extra={})=>endpoint('authorize')(new Request(root+'authorize?'+new URLSearchParams({...params,...extra})));

describe('Academy personal OAuth',()=>{
  beforeEach(()=>{
    for(const [name,value] of Object.entries({ACADEMY_BACKEND:'azure',NEXT_PUBLIC_ACADEMY_BACKEND:'azure',
      NEXT_PUBLIC_APP_URL:base,MCP_RESOURCE_URL:resource,STUDIO_MCP_PROVIDER:'academy',STUDIO_MCP_ENABLED:'1'})) vi.stubEnv(name,value);
    vi.stubGlobal('fetch',async()=>Response.json({client_id:clientId,redirect_uris:[callback],
      jwks_uri:'https://chatgpt.com/oauth/jwks.json',token_endpoint_auth_method:'private_key_jwt'}));
  });
  afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks();});
  it('links discovery, keeps state server-side and sets a browser binding',async()=>{
    expect(mcpProtectedResourceMetadata()).toMatchObject({resource,authorization_servers:[base]});
    expect(await (await endpoint('metadata')(new Request(base))).json()).toMatchObject({issuer:base,code_challenge_methods_supported:['S256']});
    const result=await authorize();
    expect(result.status).toBe(303);
    expect(result.headers.get('location')).toMatch(/authorize\?authorization_id=[\w-]{43}$/);
    expect(result.headers.get('set-cookie')).toContain('HttpOnly');
    vi.stubEnv('STUDIO_MCP_ENABLED','0');
    expect((await authorize()).status).toBe(404);
  });
  it.each([{redirect_uri:callback+'x'},{resource:base},{client_id:'unknown'},{code_challenge_method:'plain'},{scope:'admin'}])('rejects %j',async extra=>{
    expect((await authorize(extra)).status).toBe(400);
    expect(oauthStore).not.toHaveBeenCalled();
  });
  it('fails closed when the request store is unavailable',async()=>{
    vi.mocked(oauthStore).mockRejectedValueOnce(new Error('synthetic internal failure'));
    const response=await authorize();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({error:'temporarily_unavailable'});
  });
  it('requires signed client authentication and exchanges digests only',async()=>{
    const {privateKey,publicKey}=await generateKeyPair('RS256');
    const key=await exportJWK(publicKey);
    vi.stubGlobal('fetch',async()=>Response.json({keys:[{...key,kid:'test'}]}));
    const jwt=await new SignJWT({}).setProtectedHeader({alg:'RS256',kid:'test'}).setIssuer(clientId)
      .setSubject(clientId).setAudience(root+'token').setIssuedAt().setExpirationTime('2m').setJti('test').sign(privateKey);
    const exchange=(assertion:string)=>endpoint('token')(new Request(root+'token',{method:'POST',body:new URLSearchParams({
      resource,redirect_uri:callback,grant_type:'authorization_code',code:'synthetic-code',code_verifier:verifier,
      client_assertion_type:'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',client_assertion:assertion,
    })}));
    expect((await exchange('invalid')).status).toBe(400);
    vi.mocked(oauthStore).mockResolvedValueOnce({userId:'tester',ttl:900});
    const result=await (await exchange(jwt)).json();
    expect(result).toMatchObject({expires_in:900,token_type:'Bearer'});
    for(const value of [result.access_token,result.refresh_token,verifier,'synthetic-code',jwt])
      expect(JSON.stringify(vi.mocked(oauthStore).mock.calls)).not.toContain(value);
  });
});
