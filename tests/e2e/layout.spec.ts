import { expect, test } from '@playwright/test';
import { PAGES } from './pages';

/**
 * Страницу нельзя утащить вбок ни на какой ширине.
 *
 * В оригиналах медиазапросов нет вовсе, и на телефоне это местами видно: сплит демо не
 * складывается, широкие сетки держат `min-width`. Здесь проверка стоит с самого начала, чтобы
 * каждый новый блок сразу проверялся на 320px, а не «потом, когда дойдут руки».
 *
 * 320 — самый узкий телефон, который ещё в ходу; 1440 — где макет перестаёт расти.
 */
const WIDTHS = [320, 768, 1024, 1440];

test('демо flex измеряет ширину в CSS-пикселях на широком экране', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/render/layout-internals/#s3');
  const section = page.locator('#s3');
  const width = section.getByRole('slider', { name: 'ширина контейнера' });
  await width.scrollIntoViewIfNeeded();

  // getBoundingClientRect включает zoom страницы и scaleX ряда. После пересчёта все
  // три ширины в браузере должны совпасть с расчётом в CSS-пикселях.
  await expect(section.locator('td[data-ok="yes"]')).toHaveCount(3);
  await width.press('ArrowRight');
  await expect(section.locator('output[for="flex-lab-width"]')).toHaveText('605 px');
  await expect(section.locator('td[data-ok="yes"]')).toHaveCount(3);
});

test('заголовок каскада переносится целыми словами', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto('/render/css-cascade/');
  await page.evaluate(() => document.fonts.ready);

  const heading = page.getByRole('heading', { level: 1, name: 'Каскад и вычисление стилей' });
  await expect(heading).toHaveCSS('hyphens', 'none');
  await expect(page.locator('.hero-lead')).toHaveCSS('hyphens', 'none');

  const words = await heading.evaluate((element) => {
    const text = element.firstChild;
    if (!(text instanceof Text)) throw new Error('У заголовка должен быть текстовый узел');

    const range = document.createRange();
    return Array.from(text.data.matchAll(/\S+/g), (match) => {
      range.setStart(text, match.index);
      range.setEnd(text, match.index + match[0].length);
      return { word: match[0], lines: range.getClientRects().length, top: range.getBoundingClientRect().top };
    });
  });

  expect(new Set(words.map(({ top }) => top)).size).toBeGreaterThan(1);
  for (const { word, lines } of words) expect(lines, word).toBe(1);
});

for (const width of WIDTHS) {
  for (const path of PAGES) {
    test(`нет горизонтальной прокрутки: ${path} при ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(200);

      const overflow = await page.evaluate(() => {
        const docWidth = document.documentElement.clientWidth;
        const guilty: string[] = [];
        for (const el of Array.from(document.querySelectorAll('*'))) {
          const rect = el.getBoundingClientRect();
          // Элементы со своей горизонтальной прокруткой вылезать не могут — их дело
          // прокручиваться внутри, и они здесь ни при чём.
          if (rect.right > docWidth + 1 && getComputedStyle(el).overflowX !== 'auto') {
            guilty.push(`${el.tagName.toLowerCase()}.${el.className?.toString().slice(0, 40)}`);
          }
        }
        return { scrollWidth: document.documentElement.scrollWidth, docWidth, guilty: guilty.slice(0, 5) };
      });

      expect(
        overflow.scrollWidth,
        `страница шире окна, виноваты: ${overflow.guilty.join(', ')}`,
      ).toBeLessThanOrEqual(overflow.docWidth + 1);
    });
  }
}
