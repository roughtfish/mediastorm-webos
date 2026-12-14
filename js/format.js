// Plain formatting helpers: dates, durations, version numbers, URLs and file names.
// No state and no screens, so they're easy to test on their own.
var Fmt = (function () {
  'use strict';
  function localDate(d) {
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function dayLabel(iso) {
    var today = new Date(), d = new Date(iso + 'T12:00:00');
    var diff = Math.round((new Date(iso + 'T12:00:00') - new Date(localDate(today) + 'T12:00:00')) / 86400000);
    if (diff === 0) return 'Today';
    if (diff === -1) return 'Yesterday';
    if (diff === 1) return 'Tomorrow';
    var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return days[d.getDay()] + ' ' + d.getDate() + ' ' + months[d.getMonth()] + (d.getFullYear() !== today.getFullYear() ? ' ' + d.getFullYear() : '');
  }
  function fmtTime(sec) {
    sec = Math.floor(sec || 0);
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60);
    return h ? h + 'h ' + m + 'm' : m + 'm';
  }
  // Turns a release-style file name into something readable, for library
  // items (local folders, Plex and the like) that have no proper title of
  // their own: "Supercars.2026.Round11.Bathurst.1000.Race.TNTSports4.1080p.x264.English"
  // becomes "Supercars 2026 · Round 11 · Bathurst 1000 · Race".
  var CLEAN_DROP = ['web','webdl','web-dl','webrip','hdtv','hdtvrip','bluray','dvdrip','1080p','720p','2160p','480p','4k',
    'x264','x265','h264','h265','hevc','avc','av1','xvid','aac','ac3','dts','atmos',
    'dd','dd2','dd5','ddp','ddp2','ddp5',   // Dolby Digital / Plus, the ".1"/".0" after them is handled separately
    'english','multi','dual','subs','proper','repack','real'];
  // UK/common sports channel idents that turn up mid-filename, e.g.
  // "TNTSports4", "SkySportsF1" — dropped on sight, unlike a plain "F1".
  var CHANNEL_RE = /^(sky ?sports?|tnt ?sports?|bt ?sport|eurosport|premier ?sports?|dazn|motorsport ?tv|f1 ?tv|racepass|itv\d*|bbc\d*|channel ?4|viaplay)[a-z0-9]*$/i;
  function splitAlphaNum(p) {   // "Round11" -> "Round 11"; "F1" stays as it is
    return p.replace(/^([A-Za-z]+)(\d{2,})$/, '$1 $2');
  }
  function tidyFileName(name) {
    var base = String(name || '').replace(/\.[a-z0-9]{2,4}$/i, '');
    var parts = base.split(/[._]+/).filter(Boolean);
    var kept = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], low = p.toLowerCase(), prevDroppable = i > 0 && (CLEAN_DROP.indexOf(parts[i - 1].toLowerCase()) >= 0 || CHANNEL_RE.test(parts[i - 1]));
      if (CLEAN_DROP.indexOf(low) >= 0) continue;
      if (CHANNEL_RE.test(p)) continue;
      if (/^\d{1,2}$/.test(low) && prevDroppable) continue;   // the "1" in "DDP5.1", and the like
      if (i === parts.length - 1 && /-/.test(p) && !/^\d/.test(p)) continue;   // trailing "-ReleaseGroup"
      kept.push(splitAlphaNum(p).replace(/^[a-z]/, function (c) { return c.toUpperCase(); }));
    }
    return kept.join(' ').replace(/\s+/g, ' ').trim() || base;
  }
  // 1.10.0 is newer than 1.9.2; a leading "v" and anything after a dash are ignored.
  function newerVersion(a, b) {
    var pa = String(a || '').replace(/^v/i, '').split(/[-+]/)[0].split('.').map(Number);
    var pb = String(b || '').replace(/^v/i, '').split(/[-+]/)[0].split('.').map(Number);
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
      var x = pa[i] || 0, y = pb[i] || 0;
      if (x !== y) return x > y;
    }
    return false;
  }
  // YouTube only plays embedded videos on pages from a real website (otherwise
  // "Error 153"), and the app runs from the TV itself. So trailers play inside
  // a small page hosted on GitHub Pages (docs/trailer.html in the repo), shown
  // full-screen here. If that fails, the trailer opens in the TV's YouTube app.
  // No default baked in here on purpose: whoever's set up this TV chooses
  // one, on the sign-in screen, in config.js, or not at all. A function
  // rather than a value computed once, so one entered on the sign-in screen
  // this session takes effect immediately rather than needing a restart.
  // A trailer page typed without https:// would be loaded as a file path and
  // fail (error 6), so add the scheme when it's missing.
  function fixUrl(u) {
    u = String(u || '').trim();
    return u && !/^[a-z][a-z0-9+.-]*:\/\//i.test(u) ? 'https://' + u.replace(/^\/+/, '') : u;
  }
  return { localDate: localDate, dayLabel: dayLabel, fmtTime: fmtTime, newerVersion: newerVersion, fixUrl: fixUrl, tidyFileName: tidyFileName };
})();
