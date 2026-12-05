/**
 * Smoke test: the page loads, the corner preset computes and renders an envelope, both presets
 * switch, and dragging a plot vertex with the mouse changes the plot (one undo step).
 * Screenshots go to e2e/screenshots/ (1366×768). The basemap may be unreachable (sandbox): the
 * map then runs on its fallback style and every layer of ours still renders.
 */
import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'e2e/screenshots';

type W = {
  __map?: {
    isMoving(): boolean;
    project(ll: [number, number]): { x: number; y: number };
    getCanvas(): HTMLCanvasElement;
    getSource(id: string): { getData(): Promise<{ features: unknown[] }> } | undefined;
    getLayer(id: string): unknown;
  };
  __store?: {
    getState(): {
      presetId: string | null;
      result: { plot: { area: number } } | null;
      state: { plot: [number, number][] };
      dragging: boolean;
      past: unknown[];
      applyPreset(id: string): void;
    };
  };
};

async function ready(page: Page) {
  await page.waitForFunction(
    () => {
      const w = window as unknown as W;
      return !!w.__map && !!w.__store?.getState().result && !!w.__map.getLayer('kx-envelope');
    },
    null,
    { timeout: 45_000 },
  );
}

const featureCount = (page: Page, source: string) =>
  page.evaluate(async (id) => {
    const src = (window as unknown as W).__map?.getSource(id);
    if (!src) return -1;
    const data = await src.getData();
    return data.features.length;
  }, source);

const settle = (page: Page) =>
  page.waitForFunction(() => {
    const m = (window as unknown as W).__map;
    return !!m && !m.isMoving();
  }, null, { timeout: 15_000 });

async function choosePreset(page: Page, id: 'corner' | 'vacant') {
  const btn = page.getByTestId(`preset-${id}`);
  if (await btn.count()) await btn.first().click();
  else await page.evaluate((p) => (window as unknown as W).__store!.getState().applyPreset(p), id);
  await page.waitForFunction((p) => (window as unknown as W).__store!.getState().presetId === p, id);
  await page.waitForFunction(() => !!(window as unknown as W).__store!.getState().result);
}

test('loads, renders the envelope, switches presets and drags a vertex', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  await ready(page);

  // default preset: the Khaosan × Tanao corner site
  expect(await page.evaluate(() => (window as unknown as W).__store!.getState().presetId)).toBe('corner');
  await expect.poll(() => featureCount(page, 'kx-envelope')).toBeGreaterThan(0);
  await expect.poll(() => featureCount(page, 'kx-edges')).toBeGreaterThanOrEqual(3);
  await settle(page);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/01-corner.png` });

  // second preset and back
  const areaCorner = await page.evaluate(() => (window as unknown as W).__store!.getState().result!.plot.area);
  await choosePreset(page, 'vacant');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as W).__store!.getState().result!.plot.area))
    .not.toBeCloseTo(areaCorner, 0);
  await expect.poll(() => featureCount(page, 'kx-envelope')).toBeGreaterThan(0);
  await settle(page);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/02-vacant.png` });

  await choosePreset(page, 'corner');
  await settle(page);
  await page.waitForTimeout(600);

  // drag the plot vertex nearest the middle of the map
  const target = await page.evaluate(() => {
    const w = window as unknown as W;
    const m = w.__map!;
    const r = m.getCanvas().getBoundingClientRect();
    const cx = r.width / 2;
    const cy = r.height / 2;
    const pts = w.__store!.getState().state.plot.map((ll) => m.project(ll));
    pts.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
    return { x: r.left + pts[0].x, y: r.top + pts[0].y };
  });
  const before = await page.evaluate(() => {
    const s = (window as unknown as W).__store!.getState();
    return { area: s.result!.plot.area, past: s.past.length, plot: JSON.stringify(s.state.plot) };
  });

  await page.mouse.move(target.x, target.y);
  await page.waitForTimeout(150);
  await page.mouse.down();
  for (let k = 1; k <= 12; k++) {
    await page.mouse.move(target.x + 4 * k, target.y + 3 * k);
    await page.waitForTimeout(16);
  }
  await page.waitForFunction(() => (window as unknown as W).__store!.getState().dragging);
  await page.screenshot({ path: `${SHOTS}/03-dragging.png` });
  await page.mouse.up();

  await page.waitForFunction(() => !(window as unknown as W).__store!.getState().dragging);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as W).__store!.getState().result!.plot.area))
    .not.toBeCloseTo(before.area, 1);
  const after = await page.evaluate(() => {
    const s = (window as unknown as W).__store!.getState();
    return { past: s.past.length, plot: JSON.stringify(s.state.plot) };
  });
  expect(after.plot).not.toBe(before.plot);
  expect(after.past).toBe(before.past + 1); // the whole drag is one undo step
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/04-after-drag.png` });

  expect(errors, errors.join('\n')).toEqual([]);
});

test('sidebar flow: building type, designs, sides editor and folds', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await ready(page);

  // step 3 shows the headline and the design list with a verdict per scheme
  await expect(page.getByTestId('max-gfa')).toBeVisible();
  await expect(page.getByTestId('verdict-A')).toBeVisible();
  await expect(page.getByTestId('checklist')).toBeVisible();

  // a banned type replaces the result with the reason
  await page.getByTestId('type-hotel').click();
  await expect(page.getByTestId('not-permitted')).toBeVisible();
  await expect(page.getByTestId('design-A')).toHaveCount(0);
  await page.getByTestId('type-shop').click();
  await expect(page.getByTestId('design-A')).toBeVisible();

  // selecting another design moves the checklist to it
  await page.getByTestId('design-B').click();
  await expect(page.getByTestId('design-B')).toHaveAttribute('aria-pressed', 'true');

  // the sides editor opens inline and numbers the sides on the map
  await page.getByTestId('edit-sides').click();
  await expect(page.getByTestId('edge-0')).toBeVisible();
  await expect.poll(() => page.locator('.kx-edge-label b').count()).toBeGreaterThan(0);
  await page.getByTestId('edit-sides').click();
  await expect(page.getByTestId('edge-0')).toHaveCount(0);

  // reference and settings stay folded until asked for
  await expect(page.getByTestId('zone-S1')).toHaveCount(0);
  await page.getByTestId('fold-settings').click();
  await expect(page.getByTestId('zone-S1')).toBeVisible();
  await page.getByTestId('fold-rules').click();
  await expect(page.locator('[data-testid^="rule-"]').first()).toBeVisible();

  expect(errors, errors.join('\n')).toEqual([]);
});

test('v2: floor schedule adds up, the link carries the inputs, typing a width is one undo step', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await ready(page);

  // the schedule's total equals the card's floor area
  await expect(page.getByTestId('floor-schedule')).toBeVisible();
  const total = (await page.getByTestId('sched-gfa').textContent())?.replace(/[^\d]/g, '');
  const card = (await page.getByTestId('design-detail').locator('.metric dd').first().textContent())?.replace(/[^\d]/g, '');
  expect(total).toBeTruthy();
  expect(total).toBe(card);

  // a fresh preset leaves the link clean; a change writes the inputs into it
  expect(await page.evaluate(() => location.hash)).toBe('');
  await page.getByTestId('type-office').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#s=/);
  const link = await page.evaluate(() => location.href);

  // a second tab opened on that link shows the same type
  const other = await context.newPage();
  await other.goto(link);
  await ready(other);
  expect(await other.evaluate(() => (window as unknown as { __store: { getState(): { state: { type: string } } } }).__store.getState().state.type)).toBe('office');
  await expect(other.getByTestId('type-office')).toHaveAttribute('aria-checked', 'true');
  await other.close();

  // typing a road width is one undo step, not one per keystroke
  await page.getByTestId('edit-sides').click();
  const width = page.getByTestId('edge-width-2');
  await expect(width).toBeVisible();
  const before = await page.evaluate(() => (window as unknown as W).__store!.getState().past.length);
  await width.fill('');
  await width.pressSequentially('16.5', { delay: 40 });
  await width.press('Enter');
  const after = await page.evaluate(() => (window as unknown as W).__store!.getState().past.length);
  expect(after - before).toBe(1);

  expect(errors, errors.join('\n')).toEqual([]);
});
