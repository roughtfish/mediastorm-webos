// Headless checks: opens the app in Chromium against a mock mediastorm server
// and clicks through the main screens. Run with `npm test`.
// Needs Chromium: `npx playwright install chromium` the first time.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const { mockServer, seed } = require('./mock');

// APP_DIR lets the same tests run against an unpacked .ipk, i.e. the minified build that ships.
const APP = 'file://' + path.resolve(process.env.APP_DIR || path.join(__dirname, '..'), 'index.html');
let failed = 0;

async function test(name, fn) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage();
  const errors = [];
  // Real code errors only: the sandbox has no network, so failed image/font loads are ignored.
  page.on('pageerror', (e) => errors.push(String(e)));
  const state = await mockServer(page);
  try {
    await fn(page, state);
    assert.deepStrictEqual(errors, [], 'page errors: ' + errors.join(' | '));
    console.log('ok   ' + name);
  } catch (e) {
    failed++;
    console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').join('\n     '));
    await page.screenshot({ path: path.join(__dirname, 'out-' + name.replace(/\W+/g, '-') + '.png') }).catch(() => {});
  }
  await ctx.close();
}

const focused = (page) => page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-t'));
const text = (page, sel) => page.$$eval(sel, (els) => els.map((e) => e.textContent.trim()));

let browser;
(async () => {
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});

  await test('home bar has Search, Genres, Streaming Services', async (page) => {
    await seed(page, { profileId: 'p1' });
    await page.goto(APP);
    await page.waitForSelector('#home-streaming');
    assert.deepStrictEqual(await text(page, '.home-bar .btn'), ['Search', 'Genres', 'Streaming Services', 'Mark']);
  });

  await test('Streaming Services: 7 tiles, Top 10 Movies and Shows rows, Up/Down between rows', async (page, st) => {
    await seed(page, { profileId: 'p1' });
    await page.goto(APP);
    await page.click('#home-streaming');
    await page.waitForSelector('.svc-tile');
    assert.strictEqual((await text(page, '.svc-tile')).length, 7);
    assert.ok(!(await text(page, '.svc-tile')).includes('Crunchyroll'));
    await page.click('[data-svc="netflix"]');
    await page.waitForSelector('#svc-rows .row');
    assert.deepStrictEqual(await text(page, '#svc-rows h2'), ['Top 10 Movies', 'Top 10 Shows']);
    assert.strictEqual(await focused(page), '0');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(150);
    assert.strictEqual(await focused(page), '3', 'Down should land in the Shows row');
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(150);
    assert.strictEqual(await focused(page), '0', 'Up should return to the Movies row');
    assert.ok(st.lists.some((u) => /netflix-top-10-movies/.test(u)), 'asked for the Netflix movies list');
  });

  await test('Reviews button opens QR codes: IMDb direct reviews + Rotten Tomatoes search', async (page) => {
    await seed(page, { profileId: 'p1' });
    await page.goto(APP);
    await page.click('#home-streaming');
    await page.click('[data-svc="netflix"]');
    await page.waitForSelector('#svc-rows [data-t]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.reviews-btn');
    await page.click('.reviews-btn');
    await page.waitForSelector('.qr-panel');
    assert.strictEqual((await page.$$('.qr-panel svg')).length, 2);
    // The mock title carries imdbId tt0133093, so the IMDb code must be the direct reviews page.
    const labels = await text(page, '.qr-panel .muted');
    assert.deepStrictEqual(labels, ['reviews', 'search']);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.qr-panel', { state: 'detached' });
  });

  await test('Server settings: saves the trailer page, adding https:// when missing', async (page) => {
    await seed(page, { profileId: '' });
    await page.goto(APP);
    await page.waitForSelector('#server-settings');
    await page.click('#server-settings');
    await page.waitForSelector('#ss-save');
    await page.fill('.field[data-key="trailerPage"] input', 'example.github.io/x/trailer.html');
    await page.click('#ss-save');
    await page.waitForSelector('#server-settings');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('mediastorm-tv')));
    assert.strictEqual(saved.trailerPage, 'https://example.github.io/x/trailer.html');
    assert.strictEqual(saved.server, 'http://mock');
  });

  await test('Server settings: changing the server signs out', async (page) => {
    await seed(page, { profileId: '' });
    await page.goto(APP);
    await page.click('#server-settings');
    await page.fill('.field[data-key="server"] input', 'http://other');
    await page.click('#ss-save');
    await page.waitForSelector('#signin');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('mediastorm-tv')));
    assert.strictEqual(saved.token, '');
    assert.strictEqual(saved.server, 'http://other');
  });

  // Opens the first show on Netflix's page: Show 1, with the mock's two seasons.
  async function openSeries(page) {
    await seed(page, { profileId: 'p1' });
    await page.goto(APP);
    await page.click('#home-streaming');
    await page.click('[data-svc="netflix"]');
    await page.waitForSelector('#svc-rows [data-t="3"]');
    await page.focus('#svc-rows [data-t="3"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#episodes .card');
  }
  async function pickChoice(page, label) {
    await page.waitForSelector('#confirm [data-c]');
    await page.click('#confirm [data-c]:text-is("' + label + '")');
  }

  await test('Series: More menu marks a whole season watched (one bulk call, no page errors)', async (page, st) => {
    await openSeries(page);
    assert.strictEqual((await page.$$('#episodes .card')).length, 3);
    await page.click('.more-btn');
    await pickChoice(page, 'Mark Season 1 watched');
    await page.waitForFunction(() => document.querySelectorAll('#episodes .seen').length === 3);
    assert.strictEqual(st.watchedCalls.length, 1);
    assert.strictEqual(st.watchedCalls[0].bulk, true);
    assert.deepStrictEqual(st.watchedCalls[0].data.map((u) => u.episodeNumber), [1, 2, 3]);
    assert.ok(st.watchedCalls[0].data.every((u) => u.watched === true && u.mediaType === 'episode'));
  });

  await test('Series: an episode not out yet is never marked watched', async (page, st) => {
    await openSeries(page);
    await page.click('.tab[data-season="1"]');
    await page.waitForSelector('#episodes .card.unaired');
    await page.click('.more-btn');
    await pickChoice(page, 'Mark Season 2 watched');
    await page.waitForFunction(() => document.querySelectorAll('#episodes .seen').length === 1);
    assert.strictEqual(st.watchedCalls.length, 1);
    const sent = [].concat(st.watchedCalls[0].data);
    assert.deepStrictEqual(sent.map((u) => u.episodeNumber), [1], 'only the aired episode');
  });

  await test('Series: holding OK on an episode offers mark watched, and unmarking afterwards works', async (page, st) => {
    await openSeries(page);
    await page.evaluate(() => document.querySelector('#episodes .card').onhold());   // what a long OK press calls
    await pickChoice(page, 'Mark as watched');
    await page.waitForFunction(() => document.querySelectorAll('#episodes .seen').length === 1);
    assert.strictEqual(st.watchedCalls[0].bulk, false);
    assert.strictEqual(st.watchedCalls[0].data.watched, true);
    await page.evaluate(() => document.querySelector('#episodes .card').onhold());
    await pickChoice(page, 'Mark as unwatched');
    await page.waitForFunction(() => document.querySelectorAll('#episodes .seen').length === 0);
    assert.strictEqual(st.watchedCalls[1].data.watched, false);
  });

  await test('Film: Mark as watched goes through with no error (the watchedSet bug)', async (page, st) => {
    await seed(page, { profileId: 'p1' });
    await page.goto(APP);
    await page.click('#home-streaming');
    await page.click('[data-svc="netflix"]');
    await page.waitForSelector('#svc-rows [data-t="0"]');
    await page.focus('#svc-rows [data-t="0"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.more-btn');
    await page.click('.more-btn');
    await pickChoice(page, 'Mark as watched');
    await page.waitForSelector('.watched-tag');
    assert.strictEqual(st.watchedCalls.length, 1);
    assert.strictEqual(st.watchedCalls[0].data.mediaType, 'movie');
    assert.ok(!(await text(page, '#toast')).join('').includes('Couldn'), 'no error toast');
  });

  await test('Helpers: release labels, version compare, URL fixing, durations', async (page) => {
    await page.goto(APP);
    const r = await page.evaluate(() => ({
      rel: Release.describe({ title: 'The.Trip.S05E01.2160p.WEB-DL.DDP5.1.Atmos.DV.H.265-GRP', attributes: {} }),
      newer: [Fmt.newerVersion('1.20.0', '1.19.2'), Fmt.newerVersion('1.19.2', '1.20.0'), Fmt.newerVersion('v1.20.0', '1.20.0')],
      urls: [Fmt.fixUrl('a.b/c'), Fmt.fixUrl('http://x'), Fmt.fixUrl('')],
      time: Fmt.fmtTime(3725), debrid: Release.debridName('torbox'),
      data: [Data.STREAMING.length, Data.WHATS_NEW[0].v]
    }));
    assert.deepStrictEqual(r.rel.main, ['4K', 'WEB-DL', 'Dolby Vision']);
    assert.strictEqual(r.rel.service, 'Usenet');
    assert.deepStrictEqual(r.newer, [true, false, false]);
    assert.deepStrictEqual(r.urls, ['https://a.b/c', 'http://x', '']);
    assert.strictEqual(r.time, '1h 2m');
    assert.strictEqual(r.debrid, 'TorBox');
    assert.deepStrictEqual(r.data, [7, '1.20.0']);
  });

  await browser.close();
  if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
  console.log('\nall passed');
})();
