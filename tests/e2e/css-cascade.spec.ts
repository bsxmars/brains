import { expect, test } from '@playwright/test';
import {
  LAYER_SCENE_CODE, LAYER_SCENE_HTML, LAYER_SCENE_STEPS, LIBRARY_UPDATE,
} from '../../src/content/render/css-cascade/data';

test('цвет кнопки до и после обновления библиотеки зависит от первого объявления слоёв', async ({ page }) => {
  const color = async (css: string) => {
    await page.setContent(`<!doctype html><style>${css}</style>${LAYER_SCENE_HTML}`);
    return page.locator('#panel .btn').evaluate((el) => getComputedStyle(el).color);
  };
  const updated = LAYER_SCENE_CODE + '\n' + LIBRARY_UPDATE;
  const gray = 'rgb(128, 128, 128)';
  expect(await color(LAYER_SCENE_CODE)).toBe('rgb(255, 0, 0)');
  expect(await color(updated)).toBe(gray);
  for (const step of LAYER_SCENE_STEPS) {
    const css = step.prepend ? step.code + '\n' + updated : updated + '\n' + step.code;
    expect(await color(css), step.k).toBe(step.result === 'синяя' ? 'rgb(0, 0, 255)' : gray);
    if (step.prepend) expect(await color(updated + '\n' + step.code), step.k).toBe(gray);
  }
});

test('демо наследования показывает значения для образца и его родителя', async ({ page }) => {
  await page.goto('/render/css-cascade/#s3');
  const section = page.locator('#s3');
  const stage = section.locator('#defaulting-lab-root');
  await stage.scrollIntoViewIfNeeded();

  const value = (keyword: string) => stage.locator('.cell')
    .filter({ has: page.locator(`[data-kw="${keyword}"]`) })
    .locator('.cell__value');

  // Если образец снова станет flex-элементом, inline в этой проверке превратится в block.
  await expect(value('initial')).toHaveText('inline');
  await expect(value('revert')).toHaveText('block');
  await expect(value('inherit')).toHaveText('flow-root');
  await expect(value('revert-layer')).toHaveText('inline-block');

  await section.getByRole('radio', { name: 'text-decoration-line', exact: true }).click();
  await expect(value('inherit')).toHaveText('underline');
  await expect(value('unset')).toHaveText('none');

  await section.getByRole('radio', { name: 'font-weight', exact: true }).click();
  await expect(value('inherit')).toHaveText('600');
  await expect(value('unset')).toHaveText('600');
  await expect(value('revert')).toHaveText('900');
});

test('демо getComputedStyle меняет стадию для ширины и отступов без бокса', async ({ page }) => {
  await page.goto('/render/css-cascade/#s4');
  const section = page.locator('#s4');
  const row = (name: string) => section.locator('.row')
    .filter({ has: page.getByText(name, { exact: true }) });

  await expect(row('width').locator('.cell--value')).toHaveText(/px"$/);
  await expect(row('line-height')).toHaveAttribute('data-stage', 'used');
  await expect(row('width')).toHaveAttribute('data-stage', 'used');

  await section.getByRole('radio', { name: 'display: none', exact: true }).click();

  for (const [name, value] of [['width', '50%'], ['padding-left', '10%'], ['margin-left', 'auto']]) {
    await expect(row(name)).toHaveAttribute('data-stage', 'computed');
    await expect(row(name).locator('.cell--value')).toHaveText(JSON.stringify(value));
  }
  await expect(row('color')).toHaveAttribute('data-stage', 'used');
  await expect(row('line-height')).toHaveAttribute('data-stage', 'used');
});
