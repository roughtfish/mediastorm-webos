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
    assert.deepStrictEqual((await text(page, '#svc-rows h2')).slice(0, 2), ['Top 10 Movies', 'Top 10 Shows']);
    assert.strictEqual(await focused(page), '0');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(150);
    assert.strictEqual(await focused(page), '3', 'Down should land in the Shows row');
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(150);
    assert.strictEqual(await focused(page), '0', 'Up should return to the Movies row');
    assert.ok(st.lists.some((u) => /netflix-top-10-movies/.test(u)), 'asked for the Netflix movies list');
  });

  await test('Reviews button opens QR codes for IMDb, Rotten Tomatoes, Metacritic and Letterboxd', async (page) => {
    await seed(page, { profileId: 'p1' });
    await page.goto(APP);
    await page.click('#home-streaming');
    await page.click('[data-svc="netflix"]');
    await page.waitForSelector('#svc-rows [data-t]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.reviews-btn');
    await page.click('.reviews-btn');
    await page.waitForSelector('.qr-panel');
    assert.strictEqual((await page.$$('.qr-panel svg')).length, 4, 'IMDb, Rotten Tomatoes, Metacritic and (films) Letterboxd');
    // The mock title carries imdbId tt0133093, so the IMDb code must be the direct reviews page.
    const labels = await text(page, '.qr-panel .muted');
    assert.deepStrictEqual(labels, ['reviews', 'search', 'search', 'film page']);
    assert.deepStrictEqual(await text(page, '.qr-panel strong'), ['IMDb', 'Rotten Tomatoes', 'Metacritic', 'Letterboxd']);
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

  await test('Info panel: says so when a lower resolution plays although 4K was lined up', async (page) => {
    await page.goto(APP);
    const out = await page.evaluate(() => {
      const mk = (name, path, state, extra) => Object.assign({ name, path, state, serviceType: path.indexOf('/debrid/') === 0 ? 'debrid' : 'usenet', result: { title: name, attributes: {} } }, extra || {});
      const hd = mk('Show.S01E01.1080p.WEB.h264-GRP', '/debrid/torbox/x', 'ok', { info: { height: 1080 }, fileSize: 2.5e9 });
      const uhd = mk('Show.S01E01.2160p.WEB-DL.DDP5.1.DV.H.265-GRP', '/usenet/y', 'bad', { why: 'mediastorm couldn\'t prepare that.' });
      const uhd2 = mk('Show.S01E01.2160p.WEB-DL.H.265-OTHER', '/usenet/z', 'ok');
      return {
        lower: Player.infoHtml({ current: hd, candidates: [uhd, uhd2, hd] }),
        fourK: Player.infoHtml({ current: uhd2, candidates: [uhd2, hd] }),
        single: Player.infoHtml({ current: hd, candidates: [hd] })
      };
    });
    assert.ok(/Playing 1080p although 2 4K releases were lined up/.test(out.lower), 'warns about skipped 4K');
    assert.ok(/Lined up by mediastorm: 3, 2 in 4K/.test(out.lower));
    assert.ok(/Couldn&#39;t play/.test(out.lower) && /Ready, ranked lower/.test(out.lower));
    assert.ok(/2\.5 GB/.test(out.lower) && /TorBox/.test(out.lower));
    assert.ok(!/although/.test(out.fourK), 'no warning when 4K is what plays');
    assert.ok(!/Lined up by mediastorm/.test(out.single), 'no list for a single release');
  });

  await test('Info panel: widescreen 4K (cropped height) is labelled 2160p, not 1080p', async (page) => {
    await page.goto(APP);
    const out = await page.evaluate(() => {
      const mk = (name, info) => ({ name, path: '/usenet/a', state: 'ok', serviceType: 'usenet', result: { title: name, attributes: {} }, info });
      const row = (c) => (Player.infoHtml({ current: c, candidates: [c] }).match(/Picture<\/span><b>([^<]*)</) || [])[1];
      return {
        scope4k: row(mk('Film.2160p.UHD.BluRay', { width: 3840, height: 1604 })),
        flat4k: row(mk('Film.2160p', { width: 3840, height: 2160 })),
        scope1080: row(mk('Film.1080p', { width: 1920, height: 804 })),
        hd1080: row(mk('Film.1080p', { width: 1920, height: 1080 })),
        scope720: row(mk('Film.720p', { width: 1280, height: 536 })),
        noWidth: row(mk('Film.1080p', { height: 1080 }))
      };
    });
    assert.ok(/^2160p/.test(out.scope4k), out.scope4k);
    assert.ok(/^2160p/.test(out.flat4k));
    assert.ok(/^1080p/.test(out.scope1080) && /^1080p/.test(out.hd1080));
    assert.ok(/^720p/.test(out.scope720));
    assert.ok(/^1080p/.test(out.noWidth));
  });

  await test('Series posters show how many episodes are left, only for ones part-way through', async (page) => {
    await seed(page, { profileId: 'p1' });
    await page.goto(APP);
    await page.waitForSelector('.row');
    const home = await page.evaluate(() => [...document.querySelectorAll('.card.poster')].map((c) => ({ name: c.textContent.replace(/\d+$/, '').trim(), left: (c.querySelector('i.left') || {}).textContent || '' })));
    const wl = home.filter((c) => /Watchlist Show|Untouched Show|Watchlist Film/.test(c.name));
    assert.strictEqual(wl.find((c) => /Watchlist Show/.test(c.name)).left, '7');
    assert.strictEqual(wl.find((c) => /Untouched/.test(c.name)).left, '', 'not started: no badge');
    assert.strictEqual(wl.find((c) => /Film/.test(c.name)).left, '', 'films never get one');
    await page.click('#home-streaming');
    await page.click('[data-svc="netflix"]');
    await page.waitForSelector('#svc-rows [data-t="0"]');
    const svc = await page.evaluate(() => [...document.querySelectorAll('#svc-rows .card.poster')].map((c) => ({ t: c.textContent.trim(), left: (c.querySelector('i.left') || {}).textContent || '' })));
    const withBadge = svc.filter((c) => c.left);
    assert.ok(withBadge.length >= 1 && withBadge.every((c) => c.left === '4'), JSON.stringify(svc));
  });

  await test('Specials: matching ignores punctuation, copes with titles made of the show\'s own words, and uses the posting date', async (page) => {
    await page.goto(APP);
    const out = await page.evaluate(() => {
      const rel = (title, publishDate) => ({ title, publishDate: publishDate || '0001-01-01T00:00:00Z' });
      const show = '24 Hours in Police Custody';
      // A normal special: found by its title word even though the release numbers it S19E09.
      const a = Release.specialFinder(show, { season: 0, episode: 9, title: 'The Hit', aired: '2026-12-15' });
      // Its title is just the show's own words: nothing distinctive left, so the posting date has to do it.
      const w = Release.specialFinder(show, { season: 0, episode: 9, title: '24 Hours in Police Custody', aired: '2026-12-15' });
      // Apostrophes, accents and '&'.
      const p = Release.specialFinder('Test Show', { season: 0, episode: 1, title: 'Don\'t Look Back & Caf\u00e9', aired: '' });
      const n = Release.specialFinder('Test Show', { season: 0, episode: 1, title: 'Night of the Long Knives', aired: '' });
      const t = Release.specialFinder('Test Show', { season: 0, episode: 1, title: 'The Siege (2)', aired: '' });
      const hit = rel('24.Hours.in.Police.Custody.S19E09.The.Hit.1080p.HDTV.H264-DARKFLiX', '2026-12-16T09:00:00Z');
      return {
        aMatch: a.matches(hit), aOther: a.matches(rel('24.Hours.in.Police.Custody.S19E08.Pawn.Shop.1080p.HDTV', '2026-12-09T09:00:00Z')),
        aQueries: a.queries.map((q) => q.q),
        wQueries: w.queries.map((q) => q.q), wKeys: w.keyWords.length, wMatch: w.matches(hit), wMaybe: w.maybe(hit),
        wTooOld: w.maybe(rel('24.Hours.in.Police.Custody.S05E15.1080p.WEB-DL', '2026-11-01T09:00:00Z')),
        wOtherShow: w.maybe(rel('Police.Interceptors.S19E09.The.Hit.1080p', '2026-12-16T09:00:00Z')),
        wDayOf: w.maybe(rel('24.Hours.in.Police.Custody.S19E09.1080p', '2026-12-15T20:00:00Z')),
        punct: p.matches(rel('Test.Show.Dont.Look.Back.and.Cafe.1080p.HDTV')),
        near: n.matches(rel('Test.Show.Night.Long.1080p')) + '|' + n.maybe(rel('Test.Show.Night.Long.1080p')),
        nearNone: n.maybe(rel('Test.Show.Something.Else.1080p')),
        partRight: t.matches(rel('Test.Show.The.Siege.Part.2.1080p')), partWrong: t.matches(rel('Test.Show.The.Siege.Part.1.1080p')),
        partWrongMaybe: t.maybe(rel('Test.Show.The.Siege.Part.1.1080p'))
      };
    });
    assert.strictEqual(out.aMatch, true);
    assert.strictEqual(out.aOther, false, 'an earlier episode is not the special');
    assert.ok(!out.aQueries.includes('hit') && out.aQueries.includes('24 Hours in Police Custody hit'), 'a single word is searched with the show name: ' + JSON.stringify(out.aQueries));
    assert.strictEqual(out.wQueries.filter((q) => /Custody 24 Hours/i.test(q)).length, 0, 'show name not doubled: ' + JSON.stringify(out.wQueries));
    assert.strictEqual(out.wKeys, 0);
    assert.strictEqual(out.wMatch, false);
    assert.strictEqual(out.wMaybe, 'Posted 1 day after it aired');
    assert.strictEqual(out.wDayOf, 'Posted the day it aired');
    assert.strictEqual(out.wTooOld, '', 'posted weeks before it aired: not it');
    assert.strictEqual(out.wOtherShow, '', 'another show: not it');
    assert.strictEqual(out.punct, true);
    assert.strictEqual(out.near, 'false|Matches part of its title');
    assert.strictEqual(out.nearNone, '');
    assert.strictEqual(out.partRight, true);
    assert.strictEqual(out.partWrong, false);
    assert.strictEqual(out.partWrongMaybe, '', 'the wrong part of a two-parter is never offered');
  });

  await test('Resume: the release that played is remembered per episode (specials included) and per film', async (page) => {
    await page.goto(APP);
    const out = await page.evaluate(() => {
      const show = { kind: 'series', titleId: 'tvdb:series:9' }, film = { kind: 'movie', titleId: 'tmdb:movie:5' };
      const tok = (item, episode) => ({ item, episode, profileId: 'p1' });
      const rel = (t) => ({ result: { title: t, attributes: {} }, name: t });
      Player.rememberRelease(tok(show, { season: 0, episode: 3 }), rel('Special.2160p.NZB'));
      Player.rememberRelease(tok(show, { season: 1, episode: 2 }), rel('Show.S01E02.1080p'));
      Player.rememberRelease(tok(film, null), rel('Film.2160p'));
      Player.rememberRelease(tok(show, { season: 1, episode: 2 }), rel('Show.S01E02.2160p'));   // later, replaces
      Player.rememberRelease(tok(film, null), { name: 'x' });                                  // nothing to resolve: ignored
      const got = (item, ep, profile) => { const m = Player.recallRelease({ item, episode: ep, profileId: profile || 'p1' }); return m && m.result.title; };
      return {
        special: got(show, { season: 0, episode: 3 }), ep: got(show, { season: 1, episode: 2 }), film: got(film, null),
        other: got(show, { season: 1, episode: 3 }), otherProfile: got(show, { season: 1, episode: 2 }, 'p2'), noEpisode: got(show, null)
      };
    });
    assert.strictEqual(out.special, 'Special.2160p.NZB');
    assert.strictEqual(out.ep, 'Show.S01E02.2160p', 'the latest release that played wins');
    assert.strictEqual(out.film, 'Film.2160p');
    assert.ok(!out.other && !out.otherProfile && !out.noEpisode, JSON.stringify(out));
  });

  await test('Resume: only the 40 most recent releases are kept', async (page) => {
    await page.goto(APP);
    const out = await page.evaluate(() => {
      for (let i = 1; i <= 45; i++) Player.rememberRelease({ item: { kind: 'series', titleId: 't' }, episode: { season: 1, episode: i }, profileId: 'p1' }, { result: { title: 'E' + i }, name: 'E' + i });
      const has = (i) => Boolean(Player.recallRelease({ item: { kind: 'series', titleId: 't' }, episode: { season: 1, episode: i }, profileId: 'p1' }));
      return { first: has(1), last: has(45), edge: has(6), kept: Object.keys(JSON.parse(localStorage.getItem('mediastorm-webos-releases'))).length };
    });
    assert.strictEqual(out.kept, 40);
    assert.ok(!out.first && out.last && out.edge, JSON.stringify(out));
  });

  await test('Continue watching cards show episodes left in the season you are on', async (page) => {
    await seed(page, { profileId: 'p1' });
    await page.goto(APP);
    await page.waitForSelector('.row');
    await page.waitForSelector('.card.wide i.left');
    const cw = await page.evaluate(() => [...document.querySelectorAll('.card.wide')].map((c) => ({ t: c.textContent, left: (c.querySelector('i.left') || {}).textContent || '' })));
    // Season 1 has episodes 2 and 3 still to watch; the server's whole-show count (37) is not used.
    assert.strictEqual(cw.find((c) => /Continue Show/.test(c.t)).left, '2');
    assert.strictEqual(cw.find((c) => /Caught Up/.test(c.t)).left, '', 'nothing aired left in the season: no badge');
  });

  await test('Choose release: header counts the 4K releases and marks them', async (page) => {
    await seed(page, { profileId: 'p1' });
    await page.goto(APP);
    await page.click('#home-streaming');
    await page.click('[data-svc="netflix"]');
    await page.waitForSelector('#svc-rows [data-t="0"]');
    await page.focus('#svc-rows [data-t="0"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.more-btn');
    await page.click('button:text-is("Choose release")');
    await page.waitForSelector('.release');
    assert.strictEqual((await text(page, '#picker-status'))[0], '4 releases, 2 in 4K (1 usable), 1 filtered out by your mediastorm settings.');
    assert.strictEqual((await page.$$('.release .tags b.k4')).length, 2);
  });

  await test('Streaming Services: UK popular and new-in-the-last-month rows are added after the Top 10s', async (page, st) => {
    await seed(page, { profileId: 'p1' });
    await page.goto(APP);
    await page.click('#home-streaming');
    await page.click('[data-svc="netflix"]');
    await page.waitForFunction(() => document.querySelectorAll('#svc-rows h2').length === 6);
    assert.deepStrictEqual(await text(page, '#svc-rows h2'), ['Top 10 Movies', 'Top 10 Shows',
      'Popular in the UK: films', 'Popular in the UK: shows', 'New in the last month: films', 'New in the last month: shows']);
    assert.strictEqual(st.discover.length, 4);
    assert.ok(st.discover.every((d) => /watch_region=GB/.test(d.q) && /with_watch_providers=8%7C1796/.test(d.q)), 'UK region and Netflix providers');
    assert.ok(st.discover.filter((d) => /today-30d/.test(d.q)).length === 2);
    // Open a title from an extra row and come back: the rows are still there and numbering still lines up.
    const last = await page.$$eval('#svc-rows [data-t]', (e) => e.length - 1);
    await page.focus('#svc-rows [data-t="' + last + '"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#actions');
    assert.ok(st.requests.some((r) => /titleId=d-new-tv2/.test(r)), 'opened the card that was clicked (the last one, in the last row)');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#svc-rows h2');
    await page.waitForFunction(() => document.querySelectorAll('#svc-rows h2').length === 6);
    assert.strictEqual(await focused(page), String(last), 'focus returns to the same card');
  });

  await test('Streaming Services: a server without TMDB discover still shows the Top 10s, quietly', async (page, st) => {
    st.discoverFails = true;
    await seed(page, { profileId: 'p1' });
    await page.goto(APP);
    await page.click('#home-streaming');
    await page.click('[data-svc="netflix"]');
    await page.waitForSelector('#svc-rows .row');
    await page.waitForTimeout(500);
    assert.deepStrictEqual(await text(page, '#svc-rows h2'), ['Top 10 Movies', 'Top 10 Shows']);
  });

  await test('Streaming Services: Hulu has no UK rows (not available there)', async (page, st) => {
    await seed(page, { profileId: 'p1' });
    await page.goto(APP);
    await page.click('#home-streaming');
    await page.click('[data-svc="hulu"]');
    await page.waitForSelector('#svc-rows .row');
    await page.waitForTimeout(500);
    assert.strictEqual(st.discover.length, 0);
    assert.deepStrictEqual(await text(page, '#svc-rows h2'), ['Top 10 Movies', 'Top 10 Shows']);
  });

  await browser.close();
  if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
  console.log('\nall passed');
})();
