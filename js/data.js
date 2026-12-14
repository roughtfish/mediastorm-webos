// Fixed lists the screens draw from: what's new, genres, streaming services.
// Data only, so it can change without touching the screens.
var Data = (function () {
  'use strict';
  // The last several releases' own notes, for the What's New screen reached
  // from the version line on the profile screen. Kept here by hand rather
  // than read from GitHub's release notes, since those aren't guaranteed to
  // carry this text — update this alongside CHANGELOG.md for a new release
  // that's worth mentioning; a small housekeeping one needn't be added.
  var WHATS_NEW = [
    { v: '1.20.0', items: [
      'A Streaming Services button on the home screen: pick Netflix, Disney+, Prime, Apple TV+, Paramount+, HBO Max or Hulu to see what\u2019s top of its chart right now, films and series.',
      'A Reviews button on film and series pages: scan a QR code with your phone to read the IMDb, Rotten Tomatoes, Metacritic or Letterboxd reviews.',
      'Press Info (or Yellow) while playing to see the release, its source, and the other releases mediastorm lined up, including any 4K ones.',
      'Choose release now counts the 4K releases, and Streaming Services adds UK popular and new-in-the-last-month rows.',
      'Server settings on the \u201cWho\u2019s watching?\u201d screen: change the server address or trailer page without signing out first.'
    ] },
    { v: '1.13.0', items: [
      'A trailer page address can be entered on the sign-in screen itself, remembered on that TV from then on, rather than only set at build time.'
    ] },
    { v: '1.12.9', items: [
      'Fixed a stall opening a film or series page: the backdrop image now loads at a size suited to the screen, not the full original picture.'
    ] },
    { v: '1.12.8', items: [
      'Fixed trailers giving up partway through an ad and offering YouTube instead, even when the trailer itself was about to play fine.'
    ] },
    { v: '1.12.4', items: [
      'Fixed very long titles overlapping other text on the home screen, and poster cards losing the start of a long title with no sign anything was cut off.'
    ] },
    { v: '1.12.0', items: [
      'A screensaver: leave the home screen idle for a minute and a half, and the background slowly cycles through your watchlist and recent additions.'
    ] },
    { v: '1.11.5', items: [
      'Continue watching cards now open straight on the right episode, the same as New episodes cards.'
    ] },
    { v: '1.11.0', items: [
      'Library rows: a home screen row for each of mediastorm\'s own library sources (local folders, Plex, Jellyfin), playing straight through with no release search.'
    ] },
    { v: '1.10.0', items: [
      'Genres: film and series genres from the home screen, each with their popular titles.'
    ] }
  ];
  // ---------- genres ----------
  // TMDB's genres (films and series use slightly different lists), and a page
  // of popular titles for each, loading more as you scroll.
  var FILM_GENRES = [[28, 'Action'], [12, 'Adventure'], [16, 'Animation'], [35, 'Comedy'], [80, 'Crime'], [99, 'Documentary'],
    [18, 'Drama'], [10751, 'Family'], [14, 'Fantasy'], [36, 'History'], [27, 'Horror'], [10402, 'Music'], [9648, 'Mystery'],
    [10749, 'Romance'], [878, 'Science Fiction'], [53, 'Thriller'], [10752, 'War'], [37, 'Western']];
  var SERIES_GENRES = [[10759, 'Action & Adventure'], [16, 'Animation'], [35, 'Comedy'], [80, 'Crime'], [99, 'Documentary'],
    [18, 'Drama'], [10751, 'Family'], [10762, 'Kids'], [9648, 'Mystery'], [10764, 'Reality'], [10765, 'Sci-Fi & Fantasy'],
    [10766, 'Soap'], [10767, 'Talk'], [10768, 'War & Politics'], [37, 'Western']];
  // ---------- streaming services ----------
  // What's top of each service's chart right now: MDBList's Top 10 lists, the
  // same ones the mediastorm web app uses, fetched through mediastorm.
  var STREAMING = [
    { id: 'netflix', name: 'Netflix', tmdb: '8|1796', logo: 'https://image.tmdb.org/t/p/w300/wwemzKWzjKYJFfCeiB57q3r4Bcm.png', lists: ['snoak/netflix-top-10-movies', 'snoak/netflix-top-10-shows'] },
    { id: 'disney', name: 'Disney+', tmdb: '337', logo: 'https://image.tmdb.org/t/p/w300/1edZOYAfoyZyZ3rklNSiUpXX30Q.png', lists: ['snoak/disney-plus-top-10-movies', 'snoak/disney-plus-top-10-tv-shows'] },
    { id: 'amazon', name: 'Amazon Prime', tmdb: '9|2100', logo: 'https://image.tmdb.org/t/p/w300/w7HfLNm9CWwRmAMU58udl2L7We7.png', lists: ['snoak/amazon-prime-top-10-shows', 'snoak/amazon-prime-top-10-tv-shows'] },
    { id: 'appletv', name: 'Apple TV+', tmdb: '350', logo: 'https://image.tmdb.org/t/p/w780_filter(negate,000,fff)/bngHRFi794mnMq34gfVcm9nDxN1.png', lists: ['snoak/apple-tv-top-10-movies', 'snoak/apple-tv-top-10-tv-shows'] },
    { id: 'paramount', name: 'Paramount+', tmdb: '531', logo: 'https://image.tmdb.org/t/p/w300/fi83B1oztoS47xxcemFdPMhIzK.png', lists: ['snoak/paramount-plus-top-10-movies', 'snoak/paramount-plus-top-10-tv-shows'] },
    { id: 'hbomax', name: 'HBO Max', tmdb: '1899|384', logo: '', lists: ['snoak/hbo-top-10-movies-2', 'snoak/hbo-top-10-tv-shows'] },
    { id: 'hulu', name: 'Hulu', logo: 'https://image.tmdb.org/t/p/w300/pqUTCleNUiTLAVlelGxUgWn1ELh.png', lists: ['azodath/top-hulu-movies', 'azodath/top-hulu-shows'] }
  ];
  return { WHATS_NEW: WHATS_NEW, FILM_GENRES: FILM_GENRES, SERIES_GENRES: SERIES_GENRES, STREAMING: STREAMING };
})();
