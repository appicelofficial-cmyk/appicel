'use strict';
// Local browser regression: all data routes are fixtures and external traffic is blocked.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(path.join(process.cwd(), 'node_modules/playwright-core'));
const origin = process.argv[2] || 'http://localhost:3244';
const baseline = process.argv.includes('--baseline');
const url = new URL(origin);
if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.protocol !== 'http:') throw Error('Local preview only');
const output = path.resolve('review-artifacts/mobile-board-bottom', baseline ? 'baseline' : 'fixed');
fs.mkdirSync(output, { recursive: true });

async function main() {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const checks = [], errors = [];
  let current;
  try {
    const sizes = baseline ? [[393, 700]] : [[320, 568], [375, 667], [393, 700], [430, 932], [740, 390]];
    for (const [width, height] of sizes) {
      const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      const page = await context.newPage(); current = page;
      page.on('pageerror', e => errors.push(e.message));
      const state = { paused: true };
      await page.route('**/*', r => {
        const target = new URL(r.request().url());
        if (target.hostname.endsWith('.supabase.co')) return r.fulfill({ contentType: 'application/json', body: '[]' });
        if (target.origin !== origin) return r.abort();
        if (!target.pathname.startsWith('/api/')) return r.continue();
        let body = { ok: true };
        if (target.pathname === '/api/site-admission') body = { paused: state.paused };
        else if (target.pathname === '/api/site-announcement') body = { message: 'メンテナンス中' };
        else if (target.pathname === '/api/translate-content') body = { available: false };
        else if (target.pathname === '/api/checkout-status') body = { status: 'none' };
        else if (target.pathname === '/api/board-availability') body = { server_now: new Date().toISOString(), cells: [], holds: [], editors: [], slots: Array.from({ length: 1024 }, (_, i) => ({ x: i % 32, y: Math.floor(i / 32), slot_id: '11111111-1111-4111-8111-' + String(i).padStart(12, '0') })) };
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
      });
      await page.goto(origin, { waitUntil: 'networkidle' });
      await page.locator('[data-testid="board-viewport"][aria-busy="false"]').waitFor();
      await page.getByTestId('maintenance-notice').waitFor();
      const board = page.getByTestId('board-viewport');
      const nav = page.locator('main > nav');
      const cdp = await context.newCDPSession(page);
      const finger = (id, x, y) => ({ id, x, y, radiusX: 2, radiusY: 2, force: 1 });
      const send = async (type, touchPoints) => { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints }); await page.waitForTimeout(35); };
      const view = () => page.getByTestId('board-grid').evaluate(el => { const m = new DOMMatrix(getComputedStyle(el).transform); return { x: m.m41, y: m.m42, scale: m.a }; });
      async function center() {
        const b = await board.boundingBox(), n = await nav.boundingBox();
        return { x: width / 2, y: (Math.max(0, b.y) + Math.min(height, b.y + b.height, n.y)) / 2 };
      }
      async function panToBottom() {
        for (let i = 0; i < 14; i++) {
          const c = await center();
          await send('touchStart', [finger(1, c.x, c.y)]);
          await send('touchMove', [finger(1, c.x, c.y - 170)]);
          await send('touchEnd', []);
        }
      }
      async function geometry() {
        const cell = await page.locator('[data-cell="16,31"]').boundingBox();
        const b = await board.boundingBox(), n = await nav.boundingBox();
        return { boardBottom: b.y + b.height, controlsTop: n.y, cellBottom: cell.y + cell.height, cellTop: cell.y, boardTop: b.y, viewportHeight: height };
      }
      const initial = await view(), c = await center();
      await send('touchStart', [finger(1, c.x - 20, c.y), finger(2, c.x + 20, c.y)]);
      await send('touchMove', [finger(1, c.x - 80, c.y), finger(2, c.x + 80, c.y)]);
      await send('touchEnd', []);
      const zoomed = await view();
      assert(zoomed.scale > initial.scale * 2, 'Real touch pinch should zoom the board');
      await panToBottom();
      const bottom = await geometry();
      await page.screenshot({ path: path.join(output, `board-${width}x${height}.png`) });
      if (baseline) {
        assert(bottom.cellBottom > bottom.controlsTop + 2, 'Baseline must reproduce the clipped last row');
        checks.push({ width, height, clippingReproduced: true, ...bottom });
        await context.close();
        continue;
      }
      function assertVisible(g) {
        assert(g.boardBottom <= g.controlsTop + 1, 'Board viewport must end above the mode controls');
        assert(g.cellBottom <= g.controlsTop + 1 && g.cellBottom <= height + 1, 'Entire last row must be above the mode controls');
        assert(g.cellTop >= g.boardTop - 1, 'Last row must be inside the board viewport');
      }
      assertVisible(bottom);
      const hit = await page.locator('[data-cell="16,31"]').evaluate(el => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.bottom - 2); return el === hit || el.contains(hit); });
      assert(hit, 'Last row must receive taps, without the controls intercepting them');
      assert.equal(await page.getByTestId('cell-detail').count(), 0, 'Dragging must not select a cell');
      const refresh = async () => { const response = page.waitForResponse(r => r.url().endsWith('/api/site-admission')); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await response; };
      state.paused = false; await refresh(); await page.getByTestId('maintenance-notice').waitFor({ state: 'detached' });
      await page.waitForTimeout(100); assert(Math.abs((await view()).scale - zoomed.scale) < 0.001, 'Removing the notice must preserve zoom');
      state.paused = true; await refresh(); await page.getByTestId('maintenance-notice').waitFor();
      await page.waitForTimeout(100); await panToBottom(); assertVisible(await geometry());
      // Safe-area insets and larger controls must reserve their actual height through normal layout.
      await nav.evaluate(el => { el.style.paddingBottom = '34px'; });
      await page.waitForTimeout(100); await panToBottom(); assertVisible(await geometry());
      assert(Math.abs((await view()).scale - zoomed.scale) < 0.001, 'Resizing the available area must preserve zoom');
      await page.getByRole('button', { name: '片手モード（4列）', exact: true }).click();
      await page.locator('main[data-view-mode="one-hand"]').waitFor();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(100);
      const finalCell = await page.locator('[data-cell]').last().boundingBox(), controls = await nav.boundingBox();
      assert(finalCell.y + finalCell.height <= controls.y + 1, 'One-hand mode must still scroll the last row above controls');
      await page.getByRole('button', { name: '通常の盤面に戻る', exact: true }).click();
      await page.locator('main[data-view-mode="board"]').waitFor();
      await page.waitForTimeout(100); await panToBottom(); assertVisible(await geometry());
      assert(Math.abs((await view()).scale - zoomed.scale) < 0.001, 'Returning to the board must preserve zoom');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      checks.push({ width, height, lastRowVisibleAndHitTestable: true, noticeChangesPreserveZoom: true, controlsHeightRespected: true, oneHandLastRowVisible: true, ...bottom });
      await context.close();
    }
    assert.deepEqual(errors, []);
    const result = { passed: true, baseline, externalWrites: 0, checks, pageErrors: errors };
    fs.writeFileSync(path.join(output, 'browser.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } catch (error) {
    if (current && !current.isClosed()) await current.screenshot({ path: path.join(output, 'failure.png') });
    throw error;
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
