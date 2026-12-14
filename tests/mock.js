// A stand-in for the mediastorm server, answering just what the screens ask for.
const T = (id, name, mediaType, extra) => Object.assign({
  id, name, mediaType, year: 2024, overview: 'About ' + name, poster: { url: '' }, backdrop: { url: '' },
  imdbId: id === 'm1' ? 'tt0133093' : ''
}, extra || {});

async function mockServer(page) {
  const state = { lists: [], requests: [], watchedCalls: [], watchedEpisodes: {} };
  // Nothing outside the mock is reachable in tests (and artwork isn't needed).
  await page.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith('file://') || u.startsWith('http://mock')) return route.continue();
    return route.abort();
  });
  await page.route('http://mock/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url()); const p = u.pathname;
    state.requests.push(req.method() + ' ' + p + u.search);
    let body = {};
    if (p.endsWith('/users')) body = [{ id: 'p1', name: 'Mark' }, { id: 'p2', name: 'Sam' }];
    else if (p.includes('/display-list')) {
      const url = u.searchParams.get('url'); state.lists.push(url);
      const movie = /movies/.test(url);
      body = { items: [1, 2, 3].map((i) => ({ title: T((movie ? 'm' : 's') + i, (movie ? 'Film ' : 'Show ') + i, movie ? 'movie' : 'series') })) };
    } else if (req.method() === 'POST' && /history\/watched/.test(p)) {
      const data = JSON.parse(req.postData() || '{}');
      state.watchedCalls.push({ bulk: /bulk/.test(p), data });
      [].concat(data).forEach((u) => {      // remember it, like the real server, so a refresh shows the same ticks
        const k = u.seasonNumber + ':' + u.episodeNumber;
        if (u.watched) state.watchedEpisodes[k] = { seasonNumber: u.seasonNumber, episodeNumber: u.episodeNumber };
        else delete state.watchedEpisodes[k];
      });
      body = { ok: true };
    } else if (/\/history\/series\//.test(p)) {
      body = { watchedEpisodes: state.watchedEpisodes };
    } else if (p.includes('/metadata/series/details')) {
      // Season 1: three aired episodes. Season 2: one aired, one not out yet.
      const ep = (s, e, d) => ({ seasonNumber: s, episodeNumber: e, name: 'Episode ' + e, airedDate: d });
      body = { title: T('s1', 'Show 1', 'series'), seasons: [
        { number: 1, episodes: [ep(1, 1, '2020-01-01'), ep(1, 2, '2020-01-08'), ep(1, 3, '2020-01-15')] },
        { number: 2, episodes: [ep(2, 1, '2021-01-01'), ep(2, 2, '2999-01-01')] }] };
    } else if (/title/.test(p)) body = { title: T('m1', 'Film 1', 'movie') };
    else if (/libraries|watchlist|continue|history|calendar|similar|watched/.test(p)) body = [];
    else if (p.includes('top')) body = { items: [] };
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
  });
  return state;
}

// Pretend the TV is already signed in to the mock server (set once, so a reload keeps whatever the app saved).
async function seed(page, extra) {
  await page.addInitScript((e) => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    localStorage.setItem('mediastorm-tv', JSON.stringify(Object.assign(
      { server: 'http://mock', token: 'tok', profiles: [{ id: 'p1', name: 'Mark' }, { id: 'p2', name: 'Sam' }], clientId: 'x' }, e)));
  }, extra);
}

module.exports = { mockServer, seed, T };
