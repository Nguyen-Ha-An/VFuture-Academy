import { test } from 'node:test';
import assert from 'node:assert/strict';
import { submitInvitation } from '../functions/src/invitation.mjs';

const input = {
  id: '00000000-0000-4000-8000-000000000301', token: 'a'.repeat(43),
  email: 'staff@example.test', expiresAt: new Date(Date.now() + 86400000).toISOString(),
  locale: 'vi', roleId: 'teacher',
};
const request = overrides => ({ json: async () => ({ ...input, ...overrides }) });
const store = { rateLimit: async () => {} };
test('fixed-origin, localized invitations use the same one-time link in both formats', async () => {
  for (const [locale, roleId, label] of [['vi', 'teacher', 'Giáo viên'], ['en', 'school_admin', 'School administrator']]) {
    let mail;
    const response = await submitInvitation(request({ locale, roleId, url: 'https://other.example' }),
      { store, sendMail: async message => { mail = message; } });
    assert.equal(response.status, 202);
    assert.deepEqual(mail.recipients.to, [{ address: input.email }]);
    assert.ok(mail.content.subject.includes(label));
    for (const body of [mail.content.html, mail.content.plainText]) {
      assert.ok(body.includes('https://academy.vfuturelabs.org/invite/' + input.token));
      assert.ok(body.includes('UTC+7'));
      assert.ok(!body.includes('other.example'));
    }
  }
});
test('rejects malformed or expired mail and returns a generic failure on transport errors', async () => {
  let calls = 0;
  const sendMail = async () => { calls++; throw new Error(input.token); };
  for (const bad of [{ token: '<tag>' }, { email: 'a@b.com,c@d.com' }, { expiresAt: '2001-01-01' }]) {
    assert.equal((await submitInvitation(request(bad), { store, sendMail })).status, 400);
  }
  assert.equal(calls, 0);
  assert.deepEqual(await submitInvitation(request({}), { store, sendMail }), { status: 503 });
  assert.equal(calls, 1);
});
