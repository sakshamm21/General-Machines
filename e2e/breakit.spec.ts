/**
 * Break-it pass in the browser (v2): what a reviewer trying to break the tool would do. Every case checks
 * that the page throws no error and never shows NaN, Infinity or "undefined".
 */
import { expect, test, type Page } from '@playwright/test';

type S = {
  state: { plot: [number, number][]; type: string; assumptions: { groundFloor: number; targetGfa: number | null } };
  result: { plot: { valid: boolean; issues: { message: string }[] }; designsPending?: boolean } | null;
  past: unknown[];
  setPlot?(p: [number, number][]): void;
  undo(): void;
  redo(): void;
  applyPreset(id: string): void;
};
type W = { __map?: { getLayer(id: string): unknown }; __store?: { getState(): S; setState(p: Partial<S>): void } };

async function ready(page: Page) {
  await page.waitForFunction(() => {
    const w = window as unknown as W;
    return !!w.__map && !!w.__store?.getState().result && !!w.__map.getLayer('kx-envelope');
  }, null, { timeout: 45_000 });
}

/** Wait until the designs have caught up with the last input. */
const designsDone = (page: Page) =>
  page.waitForFunction(() => {
    const r = (window as unknown as W).__store?.getState().result;
    return !!r && !r.designsPending;
  }, null, { timeout: 30_000 });

async function noJunk(page: Page) {
  const text = await page.locator('#root').innerText();
  expect(text).not.toMatch(/\bNaN\b|Infinity|undefined|\[object Object\]/);
}

function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/tiles|openfreemap|arcgis|Failed to load resource|net::|AJAXError|fetch/i.test(m.text())) errors.push(m.text());
  });
  return errors;
}

test('garbage typed into the number fields is refused or clamped, never computed', async ({ page }) => {
  const errors = watch(page);
  await page.goto('/');
  await ready(page);

  // road width: letters, negative, huge, comma decimal
  await page.getByTestId('edit-sides').click();
  const width = page.getByTestId('edge-width-2');
  for (const junk of ['abc', '-5', '1e9', '0', '12,5', '   ']) {
    await width.fill(junk);
    await width.press('Tab');
    await designsDone(page);
    await noJunk(page);
  }

  // settings: open the fold and abuse every field
  await page.getByTestId('fold-settings').click();
  for (const id of ['as-ground', 'as-upper-res', 'as-efficiency', 'as-target']) {
    const f = page.getByTestId(id);
    if (!(await f.count())) continue;
    for (const junk of ['0', '-1', '99999999', 'NaN', 'Infinity', '2.4.4']) {
      await f.fill(junk);
      await f.press('Tab');
      await designsDone(page);
      await noJunk(page);
    }
  }
  const a = await page.evaluate(() => (window as unknown as W).__store!.getState().state.assumptions);
  expect(a.groundFloor).toBeGreaterThanOrEqual(2.4);
  expect(a.groundFloor).toBeLessThanOrEqual(6);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('a broken or hostile link opens the default site, and a hostile road name is shown as text', async ({ page }) => {
  const errors = watch(page);
  for (const hash of ['#s=@@@', '#s=e30', '#s=' + 'A'.repeat(4000), '#s=eyJ2IjoyLCJwIjpbWzAsMF1dfQ']) {
    await page.goto('/' + hash);
    await ready(page);
    await noJunk(page);
  }
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  await page.goto('/');
  await ready(page);
  const plot = await page.evaluate(() => (window as unknown as W).__store!.getState().state.plot);
  const evil = { v: 2, p: plot, e: plot.map(() => ({ k: 'road', o: 'auto', w: 10, n: '<img src=x onerror="window.__pwned=1">' })), t: 'office' };
  await page.goto('/#s=' + b64(evil));
  await page.reload();
  await ready(page);
  await designsDone(page);
  await page.getByTestId('edit-sides').click();
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(await page.locator('img[src="x"]').count()).toBe(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('a self-crossing plot shows the reason, and undo brings the plot back', async ({ page }) => {
  const errors = watch(page);
  await page.goto('/');
  await ready(page);
  const before = await page.evaluate(() => (window as unknown as W).__store!.getState().state.plot);
  // swap two corners: a bow-tie
  await page.evaluate(() => {
    const st = (window as unknown as { __store: { getState(): S & { setPlot(p: [number, number][], record?: boolean): void } } }).__store.getState();
    const p = st.state.plot.slice();
    [p[0], p[1]] = [p[1], p[0]];
    st.setPlot(p);
  });
  await expect(page.getByTestId('invalid-plot')).toContainText(/crosses itself/);
  await noJunk(page);
  await page.getByTestId('undo').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__store!.getState().state.plot)).toEqual(before);
  await ready(page);
  await expect(page.getByTestId('invalid-plot')).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('rapid clicking across presets, types, zones and undo/redo ends in a consistent state', async ({ page }) => {
  const errors = watch(page);
  await page.goto('/');
  await ready(page);
  const types = ['residential', 'house', 'shop', 'office', 'hotel'];
  for (let k = 0; k < 30; k++) {
    const pick = k % 6;
    if (pick < 2) await page.getByTestId(`type-${types[k % types.length]}`).click();
    else if (pick === 2) await page.getByTestId(k % 2 ? 'preset-vacant' : 'preset-corner').click();
    else if (pick === 3) await page.getByTestId('undo').click({ trial: false }).catch(() => {});
    else if (pick === 4) await page.getByTestId('redo').click().catch(() => {});
    else await page.getByTestId(`type-${types[(k + 2) % types.length]}`).click();
  }
  await designsDone(page);
  // the result belongs to the final state
  const ok = await page.evaluate(() => {
    const s = (window as unknown as W).__store!.getState();
    return !!s.result && !s.result.designsPending;
  });
  expect(ok).toBe(true);
  await noJunk(page);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('phone size: no sideways scroll, the answer and the designs are reachable', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 375, height: 700 }, isMobile: true, hasTouch: true });
  const errors = watch(page);
  await page.goto('/');
  await ready(page);
  await designsDone(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.getByTestId('max-gfa').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('max-gfa')).toBeVisible();
  await page.getByTestId('design-D').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('design-D')).toBeVisible();
  await noJunk(page);
  await page.screenshot({ path: 'e2e/screenshots/phone.png' });
  expect(errors, errors.join('\n')).toEqual([]);
  await page.close();
});

test('design D: selecting it from the headline shows two buildings and a per-building checklist', async ({ page }) => {
  const errors = watch(page);
  await page.goto('/');
  await ready(page);
  await designsDone(page);
  await page.getByTestId('cap-split').getByRole('button').click();
  await expect(page.getByTestId('design-detail')).toContainText('Separate buildings');
  await expect(page.getByTestId('floor-schedule')).toContainText('Building 2');
  await expect(page.getByTestId('check-capreading')).toBeVisible();
  await expect(page.getByTestId('check-separation')).toBeVisible();
  await noJunk(page);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('no design D: the list and the headline say why (a shop)', async ({ page }) => {
  const errors = watch(page);
  await page.goto('/');
  await ready(page);
  await page.getByTestId('type-shop').click();
  await designsDone(page);
  await expect(page.getByTestId('design-D-none')).toContainText('operating area');
  await expect(page.getByTestId('cap-nosplit')).toBeVisible();
  await expect(page.getByTestId('design-D')).toHaveCount(0);
  await page.getByTestId('type-residential').click();
  await designsDone(page);
  await expect(page.getByTestId('design-D')).toBeVisible();
  await expect(page.getByTestId('design-D-none')).toHaveCount(0);
  await noJunk(page);
  expect(errors, errors.join('\n')).toEqual([]);
});
