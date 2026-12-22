import { expect, test } from '@playwright/test';
import { PAGES } from './pages';

const TOPICS = PAGES.filter((path) => path !== '/kit/labs/'
  && path.split('/').filter(Boolean).length === 2);
if (TOPICS.length < 164) throw new Error('Обход саммари потерял темы курса');

for (const path of TOPICS) {
  test(`саммари открыто, словарь по умолчанию свёрнут: ${path}`, async ({ page }) => {
    await page.goto(path);
    const glossary = page.locator('.section--intro details.glossary');
    const toggle = glossary.locator(':scope > summary');
    await expect(toggle).toBeVisible();
    await expect(glossary).toHaveJSProperty('open', false);
    await toggle.click();
    await expect(glossary.locator('.grid > :first-child')).toBeVisible();
    await toggle.click();
    await expect(glossary).toHaveJSProperty('open', false);

    const summary = page.getByRole('region', { name: 'Саммари', exact: true });
    const core = summary.locator('[data-summary-core]');
    await expect(summary.getByRole('heading')).toHaveText(['Саммари']);
    await expect(core).toBeVisible();
    await expect(summary.locator('details, summary')).toHaveCount(0);
    const points = core.locator(':scope > ul > li');
    const count = await points.count();
    expect(count).toBeGreaterThanOrEqual(4);
    expect(count).toBeLessThanOrEqual(7);
    for (const point of await points.all()) await expect(point).toBeVisible();
    const insets = await core.evaluate((card) => {
      const box = card.getBoundingClientRect();
      const list = card.querySelector('ul')!.getBoundingClientRect();
      return [list.top - box.top, list.left - box.left,
        box.right - list.right, box.bottom - list.bottom];
    });
    // Проверяем реальную геометрию: список не касается краёв карточки.
    for (const inset of insets) expect(inset).toBeGreaterThan(8);
    await expect(summary).not.toContainText('Сначала расскажи');
  });
}
