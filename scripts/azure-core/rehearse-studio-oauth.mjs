import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { buildAzureSchema } from './schema.mjs';
const runtime = process.env.PGLITE_MODULE_PATH;
const { PGlite } = await import(pathToFileURL(resolve(runtime,'dist/index.js')).href);
const { pgcrypto } = await import(pathToFileURL(resolve(runtime,'dist/contrib/pgcrypto.js')).href);
const db = new PGlite({ extensions: { pgcrypto } });
const user = '11111111-1111-4111-8111-111111111111';
const resource = 'https://academy.example/api/mcp';
async function rpc(op, p={}) {
  return (await db.query('select public.academy_mcp_oauth($1,$2) as result',
    [op, JSON.stringify({resource, user, ...p})])).rows[0].result;
}
try {
  await db.exec(buildAzureSchema().sql);
  await db.query("insert into academy_identity.users(id,email) values($1,'tester@example.test')",[user]);
  await db.exec('set role authenticated');
  await assert.rejects(rpc('list'),/permission denied/);
  await db.exec('reset role; set role service_role');
  const request = { id:'request',browser:'browser',params:{resource,challenge:'pkce'} };
  await rpc('start',request);
  assert.deepEqual(await rpc('inspect',request),request.params);
  assert.equal(await rpc('inspect',{...request,browser:'other'}),null);
  assert.deepEqual(await rpc('deny',request),request.params);
  assert.equal(await rpc('approve',request),null);
  const redeem = {hash:'code',challenge:'pkce',access:'a',refresh:'r'};
  async function begin() {
    await rpc('start',request);
    assert.deepEqual(await rpc('inspect',request),request.params);
    assert.equal(await rpc('approve',{...request,code:'wrong',user:'22222222-2222-4222-8222-222222222222'}),null);
    await rpc('approve',{...request,code:'code'});
  }
  await begin();
  assert.equal(await rpc('authorization_code',{...redeem,jti:'bad',challenge:'bad'}),null);
  const results = await Promise.all(['first','second'].map(jti=>rpc('authorization_code',{...redeem,jti})));
  assert.deepEqual(results.filter(Boolean),[{userId:user,ttl:900}]);
  assert.equal((await rpc('access',{hash:'a'})).userId,user);
  assert.equal(await rpc('access',{hash:'a',resource:'other'}),null);
  const rotate = { hash:'r', access:'b', refresh:'s', jti:'third' };
  assert.equal((await rpc('refresh_token',rotate)).userId,user);
  assert.equal(await rpc('refresh_token',{...rotate,jti:'fourth'}),null);
  assert.equal(await rpc('access',{hash:'b'}),null);
  await begin();
  await rpc('authorization_code',{...redeem,access:'c',refresh:'t',jti:'fifth'});
  const [grant] = await rpc('list');
  assert.equal(Date.parse(grant.expires)-Date.parse(grant.created),30*86400000);
  assert.equal(await rpc('disconnect',{id:grant.id,user:'22222222-2222-4222-8222-222222222222'}),false);
  assert.equal(await rpc('disconnect',{id:grant.id}),true);
  assert.equal(await rpc('access',{hash:'c'}),null);
  assert.deepEqual(await rpc('list'),[]);
  await begin();
  await rpc('authorization_code',{...redeem,access:'d',refresh:'u',jti:'sixth'});
  await db.exec("reset role; update academy_identity.mcp_credentials set expires=now() where hash='d'; set role service_role");
  assert.equal(await rpc('access',{hash:'d'}),null);
  await db.exec("reset role; update academy_identity.mcp_grants set expires=now(); set role service_role");
  assert.equal(await rpc('refresh_token',{...rotate,hash:'u',jti:'seventh'}),null);
  await begin();
  await db.exec("reset role; update academy_identity.mcp_grants set created=now()-interval '3 minutes'; set role service_role");
  assert.equal(await rpc('authorization_code',{...redeem,jti:'eighth'}),null);
  console.log('Studio OAuth service ACL, consent, redemption, rotation, replay and revocation passed');
} finally { await db.close(); }
