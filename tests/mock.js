// A stand-in for the mediastorm server, answering just what the screens ask for.
const T = (id, name, mediaType, extra) => Object.assign({
  id, name, mediaType, year: 2024, overview: 'About ' + name, poster: { url: '' }, backdrop: { url: '' },
  imdbId: id === 'm1' ? 'tt0133093' : ''
}, extra || {});

async function mockServer(page) {
  const state = { lists: [], requests: [], watchedCalls: [], watchedEpisodes: {}, discover: [], discoverFails: false };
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
    else if (p.includes('/indexers/search')) {
      const rel = (title, extra) => Object.assign({ title, serviceType: 'usenet', attributes: {}, filterStatus: 'passed' }, extra || {});
      body = { results: [
        rel('Film.1.2024.2160p.WEB-DL.DDP5.1.DV.H.265-AAA'),
        rel('Film.1.2024.2160p.WEB-DL.H.265-BBB', { filterStatus: 'filtered', filterReason: 'Too large' }),
        rel('Film.1.2024.1080p.WEB-DL.H.264-CCC'),
        rel('Film.1.2024.720p.WEBRip.x264-DDD')] };
    } else if (p.includes('/display-list') && u.searchParams.get('source') === 'tmdb-list') {
      const media = u.searchParams.get('mediaType'), q = u.searchParams.get('discoverQuery');
      state.discover.push({ media, q });
      if (state.discoverFails) return route.fulfill({ status: 404, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: 'not found' });
      const tag = /release_date|first_air_date/.test(q) ? 'new' : 'pop';
      body = { items: [1, 2].map((i) => ({ title: T('d-' + tag + '-' + media + i, (tag === 'new' ? 'New ' : 'Popular ') + (media === 'movie' ? 'Film ' : 'Show ') + i, media === 'movie' ? 'movie' : 'series') })) };
    } else if (p.includes('/display-list')) {
      const url = u.searchParams.get('url'); state.lists.push(url);
      const movie = /movies/.test(url);
      body = { items: [1, 2, 3].map((i) => ({ title: Object.assign(T((movie ? 'm' : 's') + i, (movie ? 'Film ' : 'Show ') + i, movie ? 'movie' : 'series'),
        // Show 1 is part-way through (4 left), Show 2 not started (10), Show 3 finished (0)
        movie ? {} : { watchState: ['partial', 'none', 'complete'][i - 1], unwatchedCount: [4, 10, 0][i - 1] }) })) };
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
    else if (/\/watchlist$/.test(p)) body = [
      { id: 'w1', mediaType: 'series', name: 'Watchlist Show', year: 2020, posterUrl: '', watchState: 'partial', unwatchedCount: 7 },
      { id: 'w2', mediaType: 'series', name: 'Untouched Show', year: 2021, posterUrl: '', watchState: 'none', unwatchedCount: 12 },
      { id: 'w3', mediaType: 'movie', name: 'Watchlist Film', year: 2022, posterUrl: '' }];
    else if (/\/history\/continue$/.test(p)) body = [
      { seriesId: 'tvdb:series:cw1', seriesTitle: 'Continue Show', year: 2020, posterUrl: '', nextEpisode: { seasonNumber: 1, episodeNumber: 2, title: 'Two' }, lastWatched: { seasonNumber: 1, episodeNumber: 1 }, resumePercent: 40, watchedEpisodeCount: 3, totalEpisodeCount: 40 },
      { seriesId: 'tvdb:series:cw2', seriesTitle: 'Caught Up Show', year: 2020, posterUrl: '', nextEpisode: { seasonNumber: 2, episodeNumber: 2, title: 'Two' }, lastWatched: { seasonNumber: 2, episodeNumber: 1 }, resumePercent: 10 }];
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
