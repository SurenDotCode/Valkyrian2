import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
test.beforeEach(async ({ page }) => {
  await page.goto('/');
});
test('keyboard sample journey, stable filters, prompt focus, downloaded sample', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Load Sample Noisy Text', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#totals')).toHaveText('11 detected · 11 active redactions');
  await page.locator('#mode').focus();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /EMAIL .* filter/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#totals')).toHaveText('11 detected · 8 active redactions');
  await expect(page.locator('#output')).toContainText('PHONE_01');
  await page.getByRole('button', { name: 'Prompt Log' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Prompt Log' })).toBeFocused();
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Sanitized File' }).focus();
  await page.keyboard.press('Enter');
  const download = await event;
  expect(download.suggestedFilename()).toBe('valkyrian_sanitized_output.txt');
  const bytes = await readFile((await download.path())!);
  expect(bytes.toString()).toContain('mira@example.com');
  expect(bytes.toString()).toContain('CARD_01');
  expect(bytes.toString()).not.toContain('4111 1111 1111 1111');
});
test('actual CSV upload and download preserve exact independent bytes with zero processing requests', async ({
  page,
  context,
  browserName,
}) => {
  if (browserName === 'chromium')
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  else
    await page.evaluate(() => {
      let copied = '';
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (value: string) => {
            copied = value;
          },
          readText: async () => copied,
        },
      });
    });
  await page.waitForLoadState('networkidle');
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  const csv = '\uFEFF"name","note","email"\r\n"Zoë","said ""hi""\t","mira@example.com"\r\n,,\r\n';
  await page
    .locator('#file')
    .setInputFiles({ name: 'notes.CSV', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.locator('#output')).toContainText('[REDACTED]');
  const event = page.waitForEvent('download');
  await page.locator('#download').click();
  const dl = await event;
  expect(dl.suggestedFilename()).toBe('notes_sanitized.csv');
  expect(await readFile((await dl.path())!)).toEqual(
    Buffer.from('\uFEFF"name","note","email"\r\n"Zoë","said ""hi""\t","[REDACTED]"\r\n,,\r\n'),
  );
  await page.locator('#mode').selectOption('pseudo');
  await page.getByRole('button', { name: /EMAIL .* filter/ }).click();
  await page.getByRole('button', { name: /EMAIL .* filter/ }).click();
  await page.locator('#copy').click();
  await expect(page.locator('#copy')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    csv.replace('mira@example.com', 'EMAIL_01'),
  );
  await page
    .locator('#input')
    .fill('<img src="https://example.com/leak" onerror="alert(1)"> a@example.com');
  await expect(page.locator('#output')).toContainText('<img src=');
  expect(await page.locator('#output img').count()).toBe(0);
  expect(requests).toEqual([]);
});
test('invalid empty oversized unreadable and non-UTF8 uploads reset export state with recovery', async ({
  page,
}) => {
  for (const f of [
    { name: 'bad.pdf', buffer: Buffer.from('x') },
    { name: 'empty.txt', buffer: Buffer.from(' \r\n') },
    { name: 'large.txt', buffer: Buffer.alloc(524289, 65) },
    { name: 'bad.txt', buffer: Buffer.from([255, 254]) },
  ]) {
    await page.locator('#sample').click();
    await page.locator('#file').setInputFiles({ ...f, mimeType: 'text/plain' });
    await expect(page.locator('#download')).toBeDisabled();
    await expect(page.locator('#input')).toHaveValue('');
    await expect(page.locator('#totals')).toHaveText('0 detected · 0 active redactions');
    await expect(page.locator('#statusbox')).toBeVisible();
  }
  await page.evaluate(() => {
    FileReader.prototype.readAsArrayBuffer = function () {
      this.dispatchEvent(new ProgressEvent('error'));
    };
  });
  await page.locator('#file').setInputFiles({
    name: 'read.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('a@example.com'),
  });
  await expect(page.locator('#status')).toContainText('could not be read');
  await page.locator('#recover').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#download')).toBeEnabled();
  await page.locator('#clear').click();
  await expect(page.locator('#copy')).toBeDisabled();
  await expect(page.locator('#output')).toBeEmpty();
});
test('delayed earlier file cannot overwrite Clear or a newer paste', async ({ page }) => {
  await page.evaluate(() => {
    const original = FileReader.prototype.readAsArrayBuffer;
    FileReader.prototype.readAsArrayBuffer = function (blob) {
      setTimeout(() => original.call(this, blob), 150);
    };
  });
  await page.locator('#file').setInputFiles({
    name: 'slow.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('old@example.com'),
  });
  await page.locator('#clear').click();
  await page.waitForTimeout(300);
  await expect(page.locator('#input')).toHaveValue('');
  await page.locator('#file').setInputFiles({
    name: 'slow.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('old@example.com'),
  });
  await page.locator('#input').fill('new@example.com');
  await page.waitForTimeout(300);
  await expect(page.locator('#input')).toHaveValue('new@example.com');
});
test('clipboard failure gives truthful recovery', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async () => {
        throw new Error('denied');
      },
    });
  });
  await page.locator('#sample').click();
  await page.locator('#copy').click();
  await expect(page.locator('#status')).toContainText('Clipboard unavailable');
  await expect(page.locator('#copy')).toHaveText('Copy Output');
});
test('mobile tabs keyboard controls and accessibility in normal and error states', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#sample').click();
  await page.getByRole('tab', { name: 'Raw Input' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Sanitized Output' })).toBeFocused();
  await expect(page.locator('#outpane')).toBeVisible();
  await expect(page.locator('#rawpane')).toBeHidden();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page
    .locator('#file')
    .setInputFiles({ name: 'bad.pdf', mimeType: 'text/plain', buffer: Buffer.from('x') });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.locator('#prompt').click();
  await page.locator('#close').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#prompttext')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#close')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#prompt')).toBeFocused();
});

test('desktop preview, scroll sync toggle, audit metadata and reload privacy', async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('#sample').click();
  await page.screenshot({ path: testInfo.outputPath('desktop.png'), fullPage: true });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const event = page.waitForEvent('download');
  await page.locator('#auditexport').click();
  const dl = await event;
  const audit = JSON.parse((await readFile((await dl.path())!)).toString());
  expect(audit.detected.EMAIL).toBe(3);
  expect(JSON.stringify(audit)).not.toContain('mira');
  expect(Object.keys(audit).sort()).toEqual([
    'activeRedactions',
    'detected',
    'enabledCategories',
    'mode',
    'nonLuhnIdsIgnored',
    'timestamp',
  ]);
  await page.locator('#input').fill('mira@example.com\n'.repeat(100));
  await page.locator('#input').evaluate((e) => {
    e.scrollTop = 500;
  });
  await expect
    .poll(() => page.locator('#output').evaluate((e) => e.scrollTop))
    .toBeGreaterThan(100);
  await page.locator('#sync').uncheck();
  const before = await page.locator('#output').evaluate((e) => e.scrollTop);
  await page.locator('#input').evaluate((e) => {
    e.scrollTop = 0;
  });
  await page.waitForTimeout(100);
  expect(await page.locator('#output').evaluate((e) => e.scrollTop)).toBe(before);
  await page.reload();
  await expect(page.locator('#input')).toHaveValue('');
  await expect(page.locator('#download')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('stale clipboard completion cannot claim the new mode was copied', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: () => new Promise((resolve) => setTimeout(resolve, 250)),
    });
  });
  await page.locator('#sample').click();
  await page.locator('#copy').click();
  await page.locator('#mode').selectOption('partial');
  await page.waitForTimeout(400);
  await expect(page.locator('#copy')).toHaveText('Copy Output');
  await expect(page.locator('#status')).not.toHaveText('Output copied to clipboard.');
});
test('an older upload cannot overwrite a newer file', async ({ page }) => {
  await page.evaluate(() => {
    const original = FileReader.prototype.readAsArrayBuffer;
    FileReader.prototype.readAsArrayBuffer = function (blob) {
      setTimeout(() => original.call(this, blob), (blob as File).name === 'older.txt' ? 250 : 10);
    };
  });
  await page.locator('#file').setInputFiles({
    name: 'older.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('old@example.com'),
  });
  await page.locator('#file').setInputFiles({
    name: 'newer.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('new@example.com'),
  });
  await page.waitForTimeout(400);
  await expect(page.locator('#input')).toHaveValue('new@example.com');
});
test('narrow reflow, forced colors and keyboard prompt reading remain usable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.locator('#sample').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#download').scrollIntoViewIfNeeded();
  await expect(page.locator('#download')).toBeInViewport();
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await page.locator('#input').evaluate((e) => getComputedStyle(e).color)).not.toBe(
    'rgba(0, 0, 0, 0)',
  );
  await page.locator('#prompt').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.locator('#prompttext')).toBeFocused();
  await page.keyboard.press('PageDown');
  await expect
    .poll(() => page.locator('#prompttext').evaluate((e) => e.scrollTop))
    .toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#prompt')).toBeFocused();
});

test('copy feedback lasts two seconds and edited text keeps its caret', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', { value: async () => {} });
  });
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.locator('#input').fill('a@example.com');
  await page.locator('#copy').click();
  await expect(page.locator('#copy')).toHaveText('Copied');
  await page.clock.fastForward(1999);
  await expect(page.locator('#copy')).toHaveText('Copied');
  await page.clock.fastForward(1);
  await expect(page.locator('#copy')).toHaveText('Copy Output');
  await page.locator('#copy').click();
  await page.locator('#mode').selectOption('partial');
  await expect(page.locator('#copy')).toHaveText('Copy Output');
  await expect(page.locator('#status')).toBeEmpty();
  await page.locator('#input').focus();
  await page.keyboard.press('Home');
  await page.keyboard.insertText('Note: ');
  await expect(page.locator('#input')).toHaveValue('Note: a@example.com');
  expect(
    await page.locator('#input').evaluate((e) => (e as HTMLTextAreaElement).selectionStart),
  ).toBe(6);
});

test('presentation changes reuse source marks and generate audit rows only when opened', async ({
  page,
}) => {
  await page.locator('#sample').click();
  await expect(page.locator('#entities li')).toHaveCount(0);
  const rawMark = await page.locator('#highlights mark').first().elementHandle();
  await page.locator('#mode').selectOption('partial');
  expect(
    await rawMark!.evaluate((node) => node === document.querySelector('#highlights mark')),
  ).toBe(true);
  await page.locator('#detection-details summary').click();
  await expect(page.locator('#entities li')).toHaveCount(11);
  await expect(page.locator('#entities')).toContainText('format match');
  await page.locator('#clear').click();
  await expect(page.locator('#entities li')).toHaveCount(0);
});

test('production security headers block processing connections and keep browser storage empty', async ({
  page,
}) => {
  const response = await page.request.get('/');
  const headers = response!.headers();
  expect(headers['content-security-policy']).toContain("connect-src 'none'");
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');
  const violation = await page.evaluate(async () => {
    const observed = new Promise<string>((resolve) =>
      document.addEventListener('securitypolicyviolation', (e) => resolve(e.effectiveDirective), {
        once: true,
      }),
    );
    let blocked = false;
    try {
      await fetch('/deliberate-csp-probe');
    } catch {
      blocked = true;
    }
    return { blocked, directive: await observed };
  });
  expect(violation).toEqual({ blocked: true, directive: 'connect-src' });
  await page.locator('#sample').click();
  expect(
    await page.evaluate(() => ({
      local: localStorage.length,
      session: sessionStorage.length,
      cookie: document.cookie,
    })),
  ).toEqual({ local: 0, session: 0, cookie: '' });
});

test('browser workload records real input and mode-change latency without timing gates', async ({
  page,
}, testInfo) => {
  const metrics = await page.evaluate(() => {
    const input = document.getElementById('input') as HTMLTextAreaElement;
    const mode = document.getElementById('mode') as HTMLSelectElement;
    input.value = 'Contact: mira@example.com; phone: 9876543210\n'.repeat(1000);
    const start = performance.now();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const inputMs = performance.now() - start;
    const change = performance.now();
    mode.value = 'pseudo';
    mode.dispatchEvent(new Event('change'));
    return {
      bytes: new TextEncoder().encode(input.value).length,
      inputMs,
      modeMs: performance.now() - change,
      marks: document.querySelectorAll('#output mark').length,
      auditRows: document.querySelectorAll('#entities li').length,
    };
  });
  expect(metrics.marks).toBe(2000);
  expect(metrics.auditRows).toBe(0);
  await expect(page.locator('#output')).toContainText('EMAIL_01');
  console.log(`BROWSER_METRICS ${testInfo.project.name} ${JSON.stringify(metrics)}`);
  await testInfo.attach('browser-metrics', {
    body: JSON.stringify(metrics),
    contentType: 'application/json',
  });
});

test('mobile tab panels expose labels, Home/End navigation and visible keyboard focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#rawtab').focus();
  await page.keyboard.press('End');
  await expect(page.getByRole('tabpanel', { name: 'Sanitized Output' })).toBeVisible();
  await expect(page.locator('#outtab')).toBeFocused();
  expect(await page.locator('#outtab').evaluate((e) => getComputedStyle(e).outlineStyle)).not.toBe(
    'none',
  );
  await page.keyboard.press('Home');
  await expect(page.getByRole('tabpanel', { name: 'Raw Input' })).toBeVisible();
  await expect(page.locator('#rawtab')).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('#rawpane')).toBeVisible();
  await expect(page.locator('#outpane')).toBeVisible();
});
