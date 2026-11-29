import { expect, test } from '@playwright/test';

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
