import { expect, test } from '@playwright/test';

test('/frameworks/vue-reactivity/ — число записей и запусков при разных flush', async ({ page }) => {
  await page.goto('/frameworks/vue-reactivity/#s3');
  const section = page.locator('#s3');
  const demo = section.locator('astro-island').filter({ has: page.locator('.scheduler-queue-foot') });
  await demo.scrollIntoViewIfNeeded();
  await expect(demo).not.toHaveAttribute('ssr', '');

  // Граница между синхронным кодом и микрозадачей видна в журнале, но это не запись в ref.
  const scenarios = [
    { label: 'три записи подряд', counts: [3, 3, 1, 1, 1, 1] },
    { label: 'одна запись', counts: [1, 1, 1, 1, 1, 1] },
    { label: 'то же значение', counts: [1, 0, 0, 0, 0, 0] },
    { label: "пять записей · цена flush: 'sync'", counts: [5, 5, 1, 1, 1, 1] },
  ];
  for (const [index, { label, counts }] of scenarios.entries()) {
    if (index > 0) await demo.getByText(label, { exact: true }).click();
    await demo.getByRole('button', { name: 'прогнать' }).click();
    await expect(demo.locator('.stat__v'), label).toHaveText(counts.map(String));
  }
});
