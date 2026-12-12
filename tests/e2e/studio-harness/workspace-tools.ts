import type { Page } from '@playwright/test';

export async function openWorkspaceJson(page: Page) {
  await page.getByRole('button', { name: /^(Advanced tools|Công cụ nâng cao)$/ }).click();
  await page.getByRole('button', { name: /^(JSON editor|Trình soạn JSON)$/ }).click();
}
