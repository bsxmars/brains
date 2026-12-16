import { expect, test } from '@playwright/test';
import { PAGE_CSS, PAGE_HTML, PRELOAD_CODE } from '../../src/content/platform/network/data';

const path = '/platform/network/';

test('водопад учитывает все доступные записи и не выдаёт 300 за точный размер', async ({ page }) => {
  await page.goto(path);
  const demo = page.locator('#s2 astro-island');
  await demo.locator('> *').first().scrollIntoViewIfNeeded();
  await expect(demo).not.toHaveAttribute('ssr');
  const chart = demo.locator('svg g[data-delivery]');
  await page.evaluate(async () => {
    const count = performance.getEntriesByType('resource').length;
    for (let i = count; i < 22; i++) await (await fetch('?probe=' + i)).text();
  });
  await demo.getByRole('radio', { name: 'все записи' }).click();
  await expect.poll(() => page.evaluate(() => {
    const actual = document.querySelectorAll('#s2 svg g[data-delivery]').length;
    const total = performance.getEntriesByType('navigation').length + performance.getEntriesByType('resource').length;
    return total > 20 && actual === total;
  })).toBe(true);
  await expect(demo.locator('.stats')).toContainText('transferSize ≈');
  await demo.getByRole('radio', { name: 'первые 20' }).click();
  await expect(chart).toHaveCount(20);

  // После проверки браузер может скрыть статус 304 за той же оценкой, что у пустого 200.
  await Promise.all([
    page.waitForEvent('framenavigated', frame => frame === page.mainFrame()),
    demo.getByRole('button', { name: 'перезагрузить и снять заново' }).click(),
  ]);
  await demo.locator('> *').first().scrollIntoViewIfNeeded();
  await expect(demo).not.toHaveAttribute('ssr');
  await expect(demo.locator('.stats')).toBeVisible();
  expect(await demo.evaluate(el => {
    const counts = [...el.querySelectorAll('.stats [data-delivery]')];
    const rows = [...el.querySelectorAll('svg g[data-delivery]')];
    return rows.length > 0 && rows.every(row => counts.some(counter =>
      counter.getAttribute('data-delivery') === row.getAttribute('data-delivery')
    )) && counts.every(counter =>
      Number(counter.textContent?.match(/\d+/)?.[0]) === rows.filter(row =>
        row.getAttribute('data-delivery') === counter.getAttribute('data-delivery')
      ).length
    );
  })).toBe(true);
});

for (const width of [375, 1280]) {
  test(`дерево кеша меняет путь и версию файла при ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(path);
    const demo = page.locator('#s3 astro-island');
    await demo.locator('> *').first().scrollIntoViewIfNeeded();
    await expect(demo).not.toHaveAttribute('ssr');
    const choose = (name: string) => demo.getByRole('radio', { name, exact: true }).click();
    const result = demo.locator('output');
    const active = demo.locator('[aria-current="step"]');
    await expect(active).toContainText('304');
    await choose('v2 · изменена в 12:03');
    await expect(result).toContainText('v2 из ответа');
    await choose('12:05');
    await expect(active).toContainText('без запроса');
    await expect(result).toContainText('v1 из кеша');
    await choose('no-cache');
    await expect(active).toContainText('200 с новой версией');
    await choose('Обновление в фоне');
    await choose('12:11');
    await expect(active).toContainText('фоновый запрос');
    await choose('12:16');
    await expect(result).toContainText('v2 из ответа');
    await expect(page.evaluate(() => document.documentElement.scrollWidth)).resolves.toBeLessThanOrEqual(width);
  });
}

for (const preload of [false, true]) {
  test(`зависимость фоновой картинки от CSS при preload=${preload}`, async ({ page }) => {
    const seen: string[] = [];
    let release!: () => void;
    const styles = new Promise<void>(resolve => { release = resolve; });
    await page.route('https://shop.example/**', async route => {
      const file = new URL(route.request().url()).pathname;
      seen.push(file);
      if (file === '/') return route.fulfill({ contentType: 'text/html', body: (preload ? PRELOAD_CODE : '') + PAGE_HTML });
      if (file === '/style.css') {
        await styles;
        return route.fulfill({ contentType: 'text/css', body: PAGE_CSS });
      }
      return route.fulfill({ status: 204 });
    });
    await page.goto('https://shop.example/', { waitUntil: 'commit' });
    try {
      await expect.poll(() => seen).toEqual(expect.arrayContaining(['/style.css', '/app.js', '/logo.webp']));
      if (preload) await expect.poll(() => seen).toContain('/hero.webp');
      else expect(seen).not.toContain('/hero.webp');
    } finally {
      release();
    }
    await expect.poll(() => seen).toContain('/hero.webp');
  });
}
