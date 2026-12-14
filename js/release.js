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
  return { has: has, describe: describeRelease, debridName: debridName, why: rankingWhy };
})();
