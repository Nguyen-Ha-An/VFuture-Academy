import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, seriousAxeFindings, settle, withQuery } from '../studio-harness/staff-ui-support';
import memberMessages from '../../../src/messages/staff-ui/admin-members.json';
import overviewMessages from '../../../src/messages/staff-ui/admin-overview.json';
import baseEn from '../../../src/messages/en.json';
import baseVi from '../../../src/messages/vi.json';

const USER_ID = '00000000-0000-4000-8000-000000000101';
const routes = ['/admin', '/admin/users', `/admin/users/${USER_ID}`, '/admin/branches', '/admin/branches/ans', '/admin/roles', '/admin/audit', '/admin/mcp', '/admin/enrollment-migration'];

for (const lang of ['en', 'vi'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1440, 1024, 768, 390] as const) {
      test(`Canvas Admin ${lang} ${theme} ${width}: readable pages, responsive tables and WCAG AA`, async ({ page }, info) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width, height: width <= 768 ? 844 : 900 });
        const browserErrors: string[] = [];
        page.on('pageerror', (error) => browserErrors.push(error.message));
        for (const route of routes) {
          await page.goto(withQuery(route, { lang, theme, userId: USER_ID }));
          await expect(page.locator('.vf-canvas')).toBeVisible();
          await expect(page.locator('main h1')).toBeVisible();
          await expect(page.locator('[data-slot="chart-skeleton"]')).toHaveCount(0);
          await settle(page.locator('main'));
          await expect(page.locator('html')).toHaveAttribute('lang', lang);
          await expectNoHorizontalScroll(page);
          expect(await seriousAxeFindings(page), route).toEqual([]);
          if (route === '/admin') {
            const overview = overviewMessages[lang].overview;
            const main = page.locator('main');
            await expect(main.getByRole('region', { name: overview.invitations }).getByRole('link')).toHaveAttribute('href', '/admin/users?invitationId=00000000-0000-4000-8000-000000000301');
            await expect(main.getByRole('region', { name: overview.courses }).getByRole('link')).toHaveAttribute('href', '/admin/branches/ans?tab=courses&courseId=fixture-course');
            await expect(main.locator('[data-slot="stat-grid"], [data-slot="activity-feed"], [data-slot="chart-card"]')).toHaveCount(0);
          }
          if (route === '/admin/users') {
            const invite = page.getByRole('button', { name: (lang === 'en' ? baseEn : baseVi).memberAdmin.inviteMember, exact: true });
            expect((await invite.boundingBox())!.height, 'The InstUI icon and label share one compact button row').toBeLessThan(48);
            const table = page.getByRole('table', { name: (lang === 'en' ? baseEn : baseVi).memberAdmin.title, exact: true });
            await expect(table).toBeVisible();
            const box = (await table.boundingBox())!;
            expect(box.x + box.width, 'The real InstUI member table fits its workspace').toBeLessThanOrEqual(width + 1);
          }
          if (['/admin', '/admin/users', '/admin/branches/ans', '/admin/enrollment-migration'].includes(route)) await page.screenshot({ path: info.outputPath(`canvas-${route.split('/').at(-1)}-${lang}-${theme}-${width}.png`) });
        }
        expect(browserErrors).toEqual([]);
      });
    }
  }
}

test('320px invitation actions remain reachable by keyboard and preserve revocation', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(withQuery('/admin/users', { lang: 'en', theme: 'dark', tab: 'invitations' }));
  const actions = page.getByRole('button', { name: `${memberMessages.en.members.invitationActions}: thao.nguyen@example.test`, exact: true });
  await expect(actions).toBeVisible();
  await actions.focus();
  await page.keyboard.press('Enter');
  const revoke = page.getByRole('menuitem', { name: baseEn.memberAdmin.revoke, exact: true });
  await expect(revoke).toBeVisible();
  await settle(page.getByRole('menu'));
  expect(await seriousAxeFindings(page)).toEqual([]);
  await revoke.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').getByRole('button', { name: baseEn.memberAdmin.confirm }).click();
  const invitation = page.getByRole('row').filter({ hasText: 'thao.nguyen@example.test' });
  await expect(invitation).not.toContainText('Pending');
  await expect(page.getByRole('menu')).toBeHidden();
  await settle(page.locator('body'));
  await expectNoHorizontalScroll(page);
  expect(await seriousAxeFindings(page)).toEqual([]);
});


test('Admin home links to one invitation and reissues it atomically at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(withQuery('/admin', { lang: 'en', theme: 'light' }));
  await page.getByRole('link', { name: /thao.nguyen@example.test/ }).click();
  await expect(page.getByRole('table')).toHaveCount(1);
  await expect(page.getByText('quang.le@example.test')).toHaveCount(0);
  await page.getByRole('button', { name: /Invitation actions/ }).click();
  await page.getByRole('menuitem', { name: baseEn.memberAdmin.reissue }).click();
  await page.getByRole('dialog').getByRole('button', { name: baseEn.memberAdmin.confirm }).click();
  const sheet = page.getByRole('dialog', { name: baseEn.memberAdmin.inviteMember });
  await expect(sheet.getByRole('link')).toHaveAttribute('href', /invite\/local-fixture/);
  await expectNoHorizontalScroll(page);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  const requests = await page.evaluate(() => window.__adminFixture.requests.filter((request) => request.method === 'POST'));
  expect(requests.map((request) => request.path)).toEqual(['/api/v1/admin/invitations/00000000-0000-4000-8000-000000000301/reissue']);
  await expect(page.getByText('Revoked', { exact: true })).toBeVisible();
  await expect(page.getByText('Pending', { exact: true })).toBeVisible();
  await expectNoHorizontalScroll(page);
});
