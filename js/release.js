// Turns a release name and mediastorm's scoring into the plain labels the
// release picker shows (4K, WEB-DL, Dolby Vision, why it ranks where it does).
var Release = (function () {
  'use strict';
  var plainReason = Util.plainReason;
  // Release names carry most of what matters; this turns the common tags into
  // plain labels.
  function has(name, re) { return new RegExp('(^|[^a-z0-9])(' + re + ')([^a-z0-9]|$)', 'i').test(name); }
  function describeRelease(r) {
    var n = String(r.title || ''), attrs = r.attributes || {};
    var main = [], extra = [];
    var res = has(n, '2160p|4k|uhd') ? '4K' : has(n, '1080p') ? '1080p' : has(n, '720p') ? '720p' : has(n, '576p|480p|sd') ? 'SD' : (attrs.resolution || '');
    if (res) main.push(res);
    var source = has(n, 'remux') ? 'Remux' : has(n, 'web-?dl') ? 'WEB-DL' : has(n, 'web-?rip') ? 'WEBRip' :
      has(n, 'blu-?ray|bdrip|brrip') ? 'Blu-ray' : has(n, 'web') ? 'WEB' : has(n, 'hdtv') ? 'HDTV' : '';
    if (source) main.push(source);
    if (has(n, 'dv|dovi|dolby[ .]?vision') || attrs.hasDV === 'true') main.push('Dolby Vision');
    if (has(n, 'hdr10\\+|hdr10p|hdr10plus')) main.push('HDR10+');
    else if (has(n, 'hdr10|hdr')) main.push('HDR');
    else if (has(n, 'hlg')) main.push('HLG');
    var codec = has(n, 'x265|h\\.?265|hevc') ? 'HEVC' : has(n, 'x264|h\\.?264|avc') ? 'H.264' : has(n, 'av1') ? 'AV1' : '';
    if (codec) extra.push(codec);
    // Audio tags are often glued to the channel count (DDP5.1, AAC2.0), so these
    // only need a non-letter in front.
    var tag = function (re) { return new RegExp('(^|[^a-z])(' + re + ')', 'i').test(n); };
    var audio = tag('truehd') ? 'TrueHD' : tag('dts-?hd[ .]?ma') ? 'DTS-HD MA' : tag('dts[-:]?x(?![a-z])') ? 'DTS:X' :
      tag('ddp|dd\\+|e-?ac-?3') ? 'Dolby Digital Plus' : tag('dd(?=[0-9 .]|$)|ac-?3') ? 'Dolby Digital' : tag('dts') ? 'DTS' :
      tag('aac') ? 'AAC' : tag('flac') ? 'FLAC' : tag('opus') ? 'Opus' : '';
    var ch = (/(^|[^0-9])([257]\.[01])([^0-9]|$)/.exec(n) || [])[2];
    if (audio) extra.push(audio + (ch ? ' ' + ch : '') + (has(n, 'atmos') ? ' Atmos' : ''));
    var langs = [];
    if (has(n, 'multi')) langs.push('Multi-language');
    if (has(n, 'dual')) langs.push('Dual audio');
    [['french|truefrench|vff|vfq|vf2', 'French'], ['german|ger', 'German'], ['ita|italian', 'Italian'],
     ['spa|spanish|castellano|latino', 'Spanish'], ['nordic', 'Nordic'], ['hindi', 'Hindi'], ['jpn|japanese', 'Japanese'],
     ['kor|korean', 'Korean'], ['rus|russian', 'Russian'], ['pol|polish', 'Polish'], ['dutch|nl', 'Dutch']]
      .forEach(function (l) { if (has(n, l[0])) langs.push(l[1]); });
    if (!langs.length && attrs.languages) langs.push(attrs.languages);
    var group = (/-([A-Za-z0-9]+)(\.(mkv|mp4))?$/.exec(n) || [])[1] || '';
    var debrid = /debrid/i.test(r.serviceType || '');
    return {
      main: main, extra: extra, langs: langs, group: group, debrid: debrid,
      service: debrid ? debridName(attrs.provider || attrs.debridProvider) : 'Usenet',
      size: r.sizeBytes ? (r.sizeBytes / 1073741824).toFixed(1) + ' GB' : ''
    };
  }
  // Debrid releases often don't say which service will provide them until
  // they're resolved; mediastorm then uses whichever has it first.
  function debridName(provider) {
    var p = String(provider || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!p) return 'Debrid';
    return { torbox: 'TorBox', realdebrid: 'Real-Debrid', rd: 'Real-Debrid', alldebrid: 'AllDebrid',
             premiumize: 'Premiumize', debridlink: 'Debrid-Link' }[p] || provider;
  }
  // A short "why it ranks here" from mediastorm's scoring breakdown.
  function rankingWhy(r) {
    var b = (r && r.scoreBreakdown) || [];
    var good = b.filter(function (x) { return x && x.points > 0 && (x.reason || x.criterion); })
      .sort(function (p, q) { return q.points - p.points; }).slice(0, 3)
      .map(function (x) {
        var t = plainReason(x.reason || x.criterion).replace(/^matches preferred terms\s*/i, '').replace(/\s*\(weight \d+\)$/, '');
        return t.length > 44 ? t.slice(0, 42) + '…' : t;
      });
    return good.join(' · ');
  }
  // ---------- finding a special ----------
  // Specials (season 0) are rarely numbered S00Exx on the indexers: they're
  // named by title, by air date, or numbered as an ordinary episode of the
  // latest series. This works out what to search for and which results are
  // the special ("matches"), which might be ("maybe", with the reason), and
  // which are just other episodes.
  //   - Names are compared with punctuation, accents and apostrophes removed
  //     on both sides, so "Don't" finds "Dont" and "Café" finds "Cafe".
  //   - Words that are in the show's own name aren't distinctive, so they
  //     aren't used to pick the special out, unless that leaves nothing.
  var COMMON = ['the', 'and', 'of', 'a', 'in', 'on', 'to', 'part', 'special', 'murder', 'episode'];
  function norm(t) {
    var x = String(t || '').toLowerCase().replace(/&/g, ' and ');
    if (x.normalize) x = x.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return x.replace(/['\u2019`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function words(t) { return norm(t).split(' ').filter(Boolean); }
  function specialFinder(showName, episode) {
    var pad2 = Util.pad2;
    var title = String(episode.title || '').trim();
    var part = (title.match(/\((\d+)\)\s*$/) || [])[1] || null;
    var bare = title.replace(/\s*\((\d+)\)\s*$/, '');
    var showWords = words(showName), showSet = {};
    showWords.forEach(function (w) { showSet[w] = true; });
    var keyWords = words(bare).filter(function (w) { return (w.length > 2 || /\d/.test(w)) && COMMON.indexOf(w) < 0 && !showSet[w]; });
    var showKey = showWords.filter(function (w) { return w.length > 2 || /\d/.test(w); });
    var dateKey = /^\d{4}-\d{2}-\d{2}$/.test(episode.aired || '') ? episode.aired : '';
    var d1 = dateKey.replace(/-/g, '.'), d2 = dateKey.replace(/-/g, ' ');
    var base = showName + (' S' + pad2(episode.season) + 'E' + pad2(episode.episode));

    // Best guesses first. A single word on its own is too vague for an indexer
    // ("hit" returns thousands), so it goes with the show's name instead.
    var queries = [];
    if (keyWords.length > 1) {
      if (part) queries.push({ q: keyWords.join(' ') + ' Part ' + part });
      queries.push({ q: keyWords.join(' ') });
    } else if (keyWords.length === 1) {
      queries.push({ q: showName + ' ' + keyWords[0] });
    }
    queries.push({ q: base, ids: true });
    if (bare) {
      // Not "Show Show" when the title already starts with the show's name.
      var named = norm(bare).indexOf(norm(showName)) === 0 ? bare : showName + ' ' + bare;
      queries.push({ q: named });
      if (part) queries.push({ q: named + ' S01E' + pad2(+part) });   // listed as its own show
    }
    if (dateKey) queries.push({ q: showName + ' ' + d1 });
    if (dateKey) queries.push({ q: showName });   // the whole show; picked out by posting date below

    function flatOf(r) { return ' ' + norm(r.title) + ' '; }
    function hasWord(flat, w) { return flat.indexOf(' ' + w + ' ') >= 0; }
    function wrongPart(flat) {
      if (!part) return false;
      var m = flat.match(/ part (\d+) /);
      return Boolean(m && +m[1] !== +part);
    }
    function matches(r) {
      var flat = flatOf(r), raw = String(r.title || '').toLowerCase();
      if (wrongPart(flat)) return false;
      if (dateKey && (raw.indexOf(d1) >= 0 || raw.indexOf(dateKey) >= 0 || flat.indexOf(' ' + d2 + ' ') >= 0)) return true;
      return keyWords.length > 0 && keyWords.every(function (w) { return hasWord(flat, w); });
    }
    // Not certain, but worth showing: most of the title's words, or the show's
    // name on a release posted within days of the air date. '' if neither.
    function maybe(r) {
      var flat = flatOf(r);
      if (wrongPart(flat)) return '';
      if (keyWords.length > 1) {
        var n = keyWords.filter(function (w) { return hasWord(flat, w); }).length;
        if (n >= Math.ceil(keyWords.length * 0.6) && n < keyWords.length) return 'Matches part of its title';
      }
      if (dateKey && r.publishDate && showKey.every(function (w) { return hasWord(flat, w); })) {
        var days = (Date.parse(r.publishDate) - Date.parse(dateKey)) / 864e5;
        if (days >= -1 && days <= 10) return days < 1 ? 'Posted the day it aired' : 'Posted ' + Math.round(days) + (Math.round(days) === 1 ? ' day' : ' days') + ' after it aired';
      }
      return '';
    }
    return { queries: queries, keyWords: keyWords, dateKey: dateKey, part: part, bare: bare, matches: matches, maybe: maybe,
             filters: keyWords.length > 0 || Boolean(dateKey) };
  }

  return { has: has, describe: describeRelease, debridName: debridName, why: rankingWhy, norm: norm, specialFinder: specialFinder };
})();
