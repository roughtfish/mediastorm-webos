// The player: picking and checking a release, playback, seeking, audio and
// subtitles, Up next, Skip intro, the cast strip and progress reporting.
//
// Sections, in order (search for "---------- name"):
//   - preparing
//   - checking a release
//   - starting and switching
//   - subtitles
//   - audio tracks
//   - progress
//   - player events
//   - skip intro / recap
//   - credits
//   - up next
//   - seeking
//   - leaving
//   - cast while paused

// Playback: prepares a title through mediastorm's prequeue, checks the chosen
// release before the TV sees it, falls back to backup releases when one fails,
// and plays the untouched file through the TV's own pipeline (which is what
// makes Dolby Vision and Atmos work). Progress goes back to mediastorm.
var Player = (function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var video = $('video');
  var KEY = Nav.KEY;

  var IMAGE_CODECS = ['mjpeg', 'png', 'bmp', 'gif', 'webp', 'tiff'];
  var MAX_ATTEMPTS = 8;            // releases prepared per play, including the background backup
  var PARALLEL = { usenet: 3, debrid: 2 };   // backups checked at once after a failure
  var RANK_GRACE_MS = 5000;        // how long a ready backup waits for a better-ranked one still being checked
  var START_TIMEOUT_MS = 45000;    // nothing playing after this long counts as a failure
  var STALL_TIMEOUT_MS = 60000;    // buffering mid-film for this long counts too
  var PROGRESS_INTERVAL_MS = 10000;
  var UP_NEXT_SECONDS = 10;        // countdown before the next episode starts

  var s = null;            // the current session
  var upNext = null;       // the "Up next" countdown, while it's showing
  var osdTimer = null;

  // ---------- preparing ----------
  function prepLine(text) { $('prep-status').textContent = text; }
  // The title's own backdrop (or poster, if that's all there is), behind the
  // prep screen's text. Built with the DOM rather than a template string
  // since there's nothing here that needs escaping.
  function prepArt(item) {
    var box = $('prep-art');
    box.innerHTML = '';
    var full = item && (item.backdrop || item.poster);
    if (!full) return;
    var img = document.createElement('img');
    img.alt = '';
    img.onerror = function () { img.remove(); };
    img.src = Util.tmdbSize(full, 'w1280');
    box.appendChild(img);
  }
  // The releases being weighed, ticked off or crossed out as each is
  // checked. Left empty (and so invisible) when there's only one, since a
  // one-item list of what's being checked has nothing to add.
  function prepCandidates(token) {
    var box = $('prep-attempts');
    if (!box) return;
    if (token.candidates.length < 2) { box.innerHTML = ''; return; }
    box.innerHTML = token.candidates.map(function (c) {
      var cls = c.used || c.state === 'ok' ? 'ok' : c.state === 'bad' ? 'bad' : c.state === 'p7' ? 'p7'
        : c.state === 'pending' ? 'pending' : 'queued';
      var badge = serviceBadge(c);
      return '<li class="' + cls + '"><b class="svc-badge svc-' + badge.cls + '">' + Util.esc(badge.abbr) + '</b>' +
        '<span class="prep-attempt-name">' + Util.esc(shortName(c.name || 'release')) + '</span></li>';
    }).join('');
  }

  function prequeueBody(item, episode, profileId, clientId) {
    var body = {
      titleId: item.titleId, titleName: item.name, mediaType: item.kind === 'movie' ? 'movie' : 'series',
      userId: profileId, clientId: clientId, year: item.year || undefined,
      imdbId: item.imdb || undefined, tmdbId: item.tmdb || undefined, tvdbId: item.tvdb || undefined,
      skipHLS: true
    };
    if (episode) { body.seasonNumber = episode.season; body.episodeNumber = episode.episode; }
    return body;
  }

  function describeStage(st) {
    var total = st.progressTotal, cur = st.progressCurrentMax || st.progressCurrent;
    switch (st.status) {
      case 'queued': return 'Getting ready';
      case 'searching': return 'Searching for releases';
      case 'resolving': return total ? 'Preparing release ' + Math.max(1, cur) + ' of ' + total : 'Preparing a release';
      case 'probing': return 'Checking the file';
      default: return st.progressDetail || 'Working';
    }
  }

  async function waitForPrequeue(id, token) {
    var started = Date.now();
    while (true) {
      if (s !== token) throw new Error('cancelled');
      var st = await Api.prequeueStatus(id);
      if (s !== token) throw new Error('cancelled');
      if (st.status === 'ready') return st;
      if (st.status === 'failed' || st.status === 'expired') {
        throw new Error(st.error ? 'mediastorm couldn\'t find a playable release: ' + st.error : 'mediastorm couldn\'t find a playable release.');
      }
      prepLine(describeStage(st));
      if (Date.now() - started > 180000) throw new Error('Preparing took longer than three minutes, so playback was stopped.');
      await new Promise(function (r) { setTimeout(r, 1000); });
    }
  }

  // ---------- checking a release ----------
  function dvProfileNumber(p) {
    if (!p) return 0;
    var parts = String(p).split('.');
    var n = /^dv(he|av)/i.test(parts[0]) ? parts[1] : parts[0];
    return parseInt(n, 10) || 0;
  }

  // Returns { ok, reason, markBad, info } for one candidate path.
  // A release only counts as a picture on clear evidence: the file's format is
  // an image, or every video stream in it is one. A cover picture alongside a
  // real video is fine, and an empty or failed check isn't a verdict: it's
  // tried once more, then the TV is allowed to try the file. Only a definite
  // picture is marked bad in mediastorm, since that hides it from every app.
  function isImageCodec(c) { return IMAGE_CODECS.indexOf(String(c || '').toLowerCase()) !== -1; }
  async function vet(path) {
    var m = null;
    for (var attempt = 0; attempt < 2; attempt++) {
      try { m = await Api.probe(path); } catch (e) { m = null; }
      if (m && ((m.videoStreams || []).length || m.formatName)) break;
      if (attempt === 0) await new Promise(function (r) { setTimeout(r, 2500); });
    }
    if (!m) return { ok: true, info: null };   // couldn't check: let the TV try it
    var format = String(m.formatName || '').toLowerCase();
    var streams = m.videoStreams || [];
    var real = streams.filter(function (st) { return st && st.codecName && !isImageCodec(st.codecName); });
    var images = streams.filter(function (st) { return st && isImageCodec(st.codecName); });
    var imageFormat = /_pipe$|^image2|^(jpeg|png|bmp|gif|webp|tiff)$/.test(format);
    if (imageFormat || (images.length && images.length === streams.length)) {
      return { ok: false, markBad: true, reason: 'This release contains a picture, not a video.' };
    }
    if (!real.length) return { ok: true, info: null };   // nothing conclusive: let the TV try it
    var v = real[0];
    var codec = String(v.codecName || '').toLowerCase();
    var info = { codec: codec, width: v.width, height: v.height, dv: v.hasDolbyVision, dvProfile: v.dolbyVisionProfile,
                 hdr: v.hdrFormat || '', bitRate: v.bitRate || 0, fps: v.avgFrameRate || '', profile: v.profile || '',
                 audio: (m.audioStreams || []).slice().sort(function (a, b) { return a.index - b.index; }),
                 chapters: (m.chapters || []).map(function (ch) { return { title: ch.title || '', start: ch.start, end: ch.end || undefined }; }) };
    if (info.dv && dvProfileNumber(info.dvProfile) === 7) {
      return { ok: false, markBad: false, profile7: true, info: info,
               reason: 'This release is Dolby Vision profile 7, which LG TVs can\'t show as Dolby Vision.' };
    }
    return { ok: true, info: info };
  }

  function hdrLabel(info) {
    if (!info) return '';
    if (info.dv) return 'Dolby Vision' + (info.dvProfile ? ' (profile ' + dvProfileNumber(info.dvProfile) + ')' : '');
    if (/hdr10\+|hdr10plus/i.test(info.hdr)) return 'HDR10+';
    if (/hdr|pq|hlg/i.test(info.hdr)) return info.hdr.toUpperCase().indexOf('HLG') !== -1 ? 'HLG' : 'HDR10';
    return '';
  }
  // The usual marketing name for a vertical resolution, not the raw pixel count.
  // Goes by width first: widescreen films have the black bars cropped off, so a
  // 3840-wide 4K picture can be only ~1600 tall (and would read as 1080p by height).
  function resLabel(height, width) {
    if (width) return (width >= 3000 ? '2160p' : width >= 1800 ? '1080p' : width >= 1200 ? '720p' : height ? height + 'p' : '');
    if (!height) return '';
    return (height >= 2000 ? '2160p' : height >= 1000 ? '1080p' : height >= 700 ? '720p' : height + 'p');
  }

  // Prepares one candidate (resolving it if needed) and checks the file.
  // The work is kept on the candidate, so it's only ever done once: a backup
  // prepared earlier is ready instantly when it's needed.
  function serviceKind(c) { return /usenet/i.test(c.serviceType || '') ? 'usenet' : 'debrid'; }
  // The actual provider once it's known (TorBox, Real-Debrid, ...), read the
  // same way as the resolved path parses it for streamMeta/sourceWhat below.
  // Debrid releases don't say which service will serve them until resolving
  // picks one, so this is just "Debrid" until then.
  function serviceLabel(c) {
    var m = /^\/debrid\/([^/]+)\//.exec(c.path || '');
    if (m) return SERVICES[m[1].toLowerCase().replace(/[^a-z]/g, '')] || m[1];
    return serviceKind(c) === 'usenet' ? 'Usenet' : 'Debrid';
  }
  // A compact color-coded chip for the attempt list, since there's no real
  // logo to show: same provider detection as serviceLabel, just abbreviated.
  var SERVICE_ABBR = { torbox: 'TB', realdebrid: 'RD', alldebrid: 'AD', premiumize: 'PM', debridlink: 'DL' };
  function serviceBadge(c) {
    var m = /^\/debrid\/([^/]+)\//.exec(c.path || '');
    if (m) {
      var key = m[1].toLowerCase().replace(/[^a-z]/g, '');
      return { abbr: SERVICE_ABBR[key] || key.slice(0, 2).toUpperCase(), cls: SERVICE_ABBR[key] ? key : 'other' };
    }
    return serviceKind(c) === 'usenet' ? { abbr: 'NZB', cls: 'usenet' } : { abbr: 'DB', cls: 'debrid' };
  }
  function prepare(c, token, quiet) {
    if (c.prep) return c.prep;
    token.attempts++;
    c.state = 'pending';
    c.prep = (async function () {
      try { return await check(); }
      catch (e) {
        if (e.message === 'cancelled') throw e;
        token.notes.push('Couldn\'t check ' + shortName(c.name) + '.');
        c.state = 'bad'; return c;
      }
    })();
    c.prep.catch(function () {});
    return c.prep;

    function noteFor(cand, text) { token.notes.push(text); cand.why = text; }
    async function check() {
      if (!c.path) {
        try {
          var r = await resolveRelease(c, token, quiet);
          c.path = r && r.webdavPath;
          c.fileSize = r && r.fileSize;
          c.healthStatus = r && r.healthStatus;
        } catch (e) {
          if (e.message === 'cancelled') throw e;
          noteFor(c, failureReason(c, e));   // marked bad, refused, or unavailable
          c.state = 'bad'; return c;
        }
        if (!c.path) { noteFor(c, 'mediastorm couldn\'t prepare ' + (c.name || 'that release') + '.'); c.state = 'bad'; return c; }
      }
      var v = await vet(c.path);
      if (s !== token) throw new Error('cancelled');
      if (v.ok) { c.info = v.info; c.state = 'ok'; return c; }
      noteFor(c, v.reason);
      if (v.markBad) {
        Api.markBad({ releaseName: c.name, serviceType: c.serviceType, sourcePath: c.path, reason: 'webos:not-a-video' })
          .catch(function () {});
      }
      if (v.profile7) { c.info = v.info; c.state = 'p7'; return c; }
      c.state = 'bad'; return c;
    }
  }

  // Picks the release to play. The first check is on its own, since the top
  // release usually works; once anything fails, up to three Usenet or two
  // debrid backups are checked at once. mediastorm's ranking still wins: a
  // ready backup waits briefly for better-ranked ones that are still being
  // checked. Profile 7 releases are skipped while better ones remain, but used
  // as a last resort (the TV can still show the HDR10 base layer).
  async function pickCandidate(token) {
    var list = token.candidates;
    var graceUntil = 0;
    while (true) {
      if (s !== token) throw new Error('cancelled');
      var open = list.filter(function (c) { return !c.used && c.state !== 'bad'; });

      // Best ready release, if every better-ranked one has finished (or the grace time is up).
      var best = null, betterPending = false;
      for (var i = 0; i < open.length; i++) {
        if (open[i].state === 'ok') { best = open[i]; break; }
        if (open[i].state === 'pending' || !open[i].state) betterPending = true;
      }
      if (best && (!betterPending || (graceUntil && Date.now() >= graceUntil))) { best.used = true; return best; }
      if (best && !graceUntil) graceUntil = Date.now() + RANK_GRACE_MS;

      // Start more checks while there's room.
      var limit = token.parallel ? null : 1;
      var busy = { usenet: 0, debrid: 0 }, total = 0;
      open.forEach(function (c) { if (c.state === 'pending') { busy[serviceKind(c)]++; total++; } });
      if (!best) open.forEach(function (c) {
        if (c.state || token.attempts >= MAX_ATTEMPTS) return;
        var k = serviceKind(c);
        if (limit ? total >= limit : busy[k] >= PARALLEL[k]) return;
        prepare(c, token, false);
        busy[k]++; total++;
      });

      var pending = open.filter(function (c) { return c.state === 'pending'; });
      if (!pending.length) {
        if (best) { best.used = true; return best; }
        var p7 = open.filter(function (c) { return c.state === 'p7'; })[0];
        if (p7) { p7.used = true; p7.p7 = true; return p7; }
        throw new Error(token.notes.length ? token.notes[token.notes.length - 1] + ' No other release worked either.' : 'None of the available releases could be played.');
      }

      // Named after the best-ranked release currently being checked (pending
      // is in the same order as token.candidates, i.e. mediastorm's ranking),
      // with how many others are being tried alongside it and which service
      // it's coming from.
      var lead = pending[0];
      prepLine('Checking ' + shortName(lead.name) + (pending.length > 1 ? '  (+' + (pending.length - 1) + ' more)' : '') +
        '  ·  ' + serviceLabel(lead));
      prepCandidates(token);

      var waits = pending.map(function (c) { return c.prep; });
      if (graceUntil) waits.push(new Promise(function (ok) { setTimeout(ok, Math.max(0, graceUntil - Date.now())); }));
      await Promise.race(waits).catch(function (e) { if (e.message === 'cancelled') throw e; });
      if (list.some(function (c) { return c.state === 'bad' || c.state === 'p7'; })) token.parallel = true;
    }
  }

  // While a release plays, the next best one is prepared quietly, so a later
  // failure (the TV can't decode it, or it stalls) switches almost at once.
  async function prepareBackup(token) {
    while (s === token && token.attempts < MAX_ATTEMPTS) {
      var open = token.candidates.filter(function (c) { return !c.used && c.state !== 'bad'; });
      if (open.some(function (c) { return c.state === 'ok' || c.state === 'pending'; })) return;
      var next = open.filter(function (c) { return !c.state; })[0];
      if (!next) return;
      try { await prepare(next, token, true); } catch (e) { return; }
    }
  }

  // Some Usenet setups prepare a release in the background: resolving returns a
  // queue ticket first, and the path once it's ready.
  async function resolveRelease(c, token, quiet) {
    var r = await Api.resolve(c.result, s.profileId);
    if (r && r.webdavPath) return r;
    if (!r || !(r.queueId > 0)) return r;
    var started = Date.now();
    while (Date.now() - started < 120000) {
      if (s !== token) throw new Error('cancelled');
      if (!quiet && !token.parallel) prepLine((r.healthStatus === 'queued' ? 'Queued: ' : 'Preparing: ') + shortName(c.name));
      await new Promise(function (ok) { setTimeout(ok, 1500); });
      r = await Api.queueStatus(r.queueId);
      if (r && r.webdavPath) return r;
      if (r && /fail|error|unhealthy/i.test(r.healthStatus || '')) throw new Error('mediastorm reported the release as ' + r.healthStatus);
    }
    throw new Error('Timed out waiting for mediastorm to prepare it');
  }
  function shortName(n) { n = String(n || 'release'); return n.length > 70 ? n.slice(0, 67) + '…' : n; }
  function failureReason(c, e) {
    var m = String(e && e.message || '');
    var who = c.name ? shortName(c.name) : 'That release';
    if (/infringing|\b451\b/i.test(m)) return 'Real-Debrid refused ' + who + ' (blocked by its filter).';
    if (e && e.status === 409) return who + ' is marked as bad in mediastorm.';
    return 'Couldn\'t prepare ' + who + '.';
  }

  async function urlFor(c) {
    if (/^\/debrid\//.test(c.path)) {
      try {
        var d = await Api.directUrl(c.path);
        // Library files answer with a disk path, which the TV can't open.
        if (d && d.url && /^https?:\/\//i.test(d.url)) return d.url;
      } catch (e) { /* fall through to the server route */ }
    }
    return Api.streamUrl(c.path, s.profileId, streamMeta(s, c));
  }
  // What mediastorm needs to label the stream in its Active Streams panel.
  function streamMeta(t, c) {
    if (!t || !t.item) return null;
    var it = t.item, movie = it.kind === 'movie', ep = t.episode || null;
    var provider = (String(c.path || '').match(/^\/debrid\/([^/]+)\//) || [])[1] || '';
    return {
      mediaType: movie ? 'movie' : 'episode', itemId: progressItemId(t), title: it.name,
      movieName: movie ? it.name : '', seriesName: movie ? '' : it.name, seriesId: movie ? '' : it.titleId,
      episodeName: ep && ep.title || '', seasonNumber: ep ? ep.season : '', episodeNumber: ep ? ep.episode : '',
      year: it.year || '', posterUrl: it.poster || '',
      imdb: it.imdb || '', tmdb: it.tmdb || '', tvdb: it.tvdb || '', titleId: it.titleId || '',
      sourceServiceType: serviceKind(c), debridProvider: provider
    };
  }

  // Where the stream comes from, read from the path mediastorm handed back:
  // /debrid/<service>/..., /webdav/... (Usenet) or localmedia:... (library).
  var SERVICES = { torbox: 'TorBox', realdebrid: 'Real-Debrid', alldebrid: 'AllDebrid', premiumize: 'Premiumize', debridlink: 'Debrid-Link' };
  function sourceWhat(path) {
    var m = /^\/debrid\/([^\/]+)/.exec(path || '');
    if (m) return SERVICES[m[1].toLowerCase().replace(/[^a-z]/g, '')] || m[1];
    var lm = /^(plexmedia|jellyfinmedia|localmedia):/.exec(path || '');
    if (lm) return lm[1] === 'plexmedia' ? 'Plex' : lm[1] === 'jellyfinmedia' ? 'Jellyfin' : 'your library';
    return 'Usenet';
  }
  function sourceLabel(path, url) {
    var direct = url.indexOf(Api.server) !== 0;
    return sourceWhat(path) + (direct ? ', streaming direct' : ', via your server');
  }
  // The same compact chip style as the prep screen's attempt list, for the
  // OSD's source line. Unlike serviceBadge/serviceLabel above (which may run
  // before a debrid release has been resolved to a specific provider), this
  // is only ever called once playback's actually started, so path is always
  // known — covering Plex/Jellyfin/library too, which the prep screen never
  // needs to badge (they're not weighed release candidates).
  function sourceBadge(path) {
    var m = /^\/debrid\/([^/]+)/.exec(path || '');
    if (m) {
      var key = m[1].toLowerCase().replace(/[^a-z]/g, '');
      return { abbr: SERVICE_ABBR[key] || key.slice(0, 2).toUpperCase(), cls: SERVICE_ABBR[key] ? key : 'other' };
    }
    var lm = /^(plexmedia|jellyfinmedia|localmedia):/.exec(path || '');
    if (lm) return lm[1] === 'plexmedia' ? { abbr: 'PX', cls: 'plex' } : lm[1] === 'jellyfinmedia' ? { abbr: 'JF', cls: 'jellyfin' } : { abbr: 'LIB', cls: 'library' };
    return { abbr: 'NZB', cls: 'usenet' };
  }

  function candidateFromResult(result) {
    return { result: result, name: result.title, serviceType: result.serviceType, path: result.knownPath || '' };
  }

  // ---------- starting and switching ----------
  async function start(opts) {
    stop(true);
    var token = {
      item: opts.item, episode: opts.episode || null, profileId: opts.profileId, clientId: opts.clientId,
      onExit: opts.onExit, nextEpisode: opts.nextEpisode || null, startAt: opts.startAt || 0, resume: opts.resume !== false,
      cast: opts.cast || null, onPerson: opts.onPerson || null,
      candidates: [], attempts: 0, parallel: false, notes: [], current: null,
      lastSentAt: 0, playingSince: 0, startTimer: null, stallTimer: null, progressTimer: null, ended: false
    };
    s = token;
    $('prep').className = 'on';
    $('prep-title').textContent = opts.item.name + (token.episode ? '  ' + episodeCode(token.episode) : '');
    prepArt(opts.item);
    $('prep-attempts').innerHTML = '';   // clear the previous episode's list, not just leave it stale till the next check
    prepLine('Getting ready');

    try {
      if (opts.manual) { await startManual(token, opts.manual); return; }
      // Resuming part-way through: the same release as before, if it still works.
      if (token.resume && !token.startAt) {
        var mem = recallRelease(token);
        if (mem) {
          var rp = await resumePoint(token);
          if (s !== token) return;
          token.resumeChecked = true;
          if (rp && rp.position > 30 && rp.percentWatched < 95) {
            token.startAt = rp.position;
            if (await tryRemembered(token, mem)) return;
            if (s !== token) return;
          }
        }
      }
      var pq = await Api.prequeue(prequeueBody(opts.item, token.episode, opts.profileId, opts.clientId));
      if (s !== token) return;
      token.prequeueId = pq.prequeueId;
      if (pq.targetEpisode && opts.item.kind !== 'movie') {
        token.episode = { season: pq.targetEpisode.seasonNumber, episode: pq.targetEpisode.episodeNumber,
                          title: pq.targetEpisode.title || (token.episode && token.episode.title) || '' };
        $('prep-title').textContent = opts.item.name + '  ' + episodeCode(token.episode);
      }
      var st = await waitForPrequeue(pq.prequeueId, token);
      if (s !== token) return;

      token.wantTrackIndex = typeof st.selectedAudioTrack === 'number' ? st.selectedAudioTrack : -1;
      token.wantSubIndex = typeof st.selectedSubtitleTrack === 'number' ? st.selectedSubtitleTrack : -1;
      token.subPref = { on: false };
      (st.subtitleTracks || []).forEach(function (t) {
        if (t.index === token.wantSubIndex) token.subPref = { on: true, lang: t.language || '', forced: Boolean(t.forced) };
      });
      (st.audioTracks || []).forEach(function (t) { if (t.index === token.wantTrackIndex) token.prefLang = t.language || ''; });
      token.candidates.push({ path: st.streamPath, name: st.displayName || (st.selectedResult && st.selectedResult.title) || '',
                              serviceType: st.serviceType, result: st.selectedResult, primary: true,
                              fileSize: st.fileSize, healthStatus: st.healthStatus });
      (st.migrationCandidates || []).forEach(function (r) { token.candidates.push(candidateFromResult(r)); });

      if (token.resume && !token.startAt && !token.resumeChecked) {
        var p = await resumePoint(token);
        if (p && p.position > 30 && p.percentWatched < 95) token.startAt = p.position;
      }
      await playNext(token);
    } catch (e) {
      if (e.message === 'cancelled' || s !== token) return;
      fail(e.message);
    }
  }

  // A release picked by hand skips mediastorm's prequeue, so the profile's
  // audio and subtitle preferences are read here instead.
  async function loadPrefs(token) {
    token.wantTrackIndex = -1;
    token.wantSubIndex = -1;
    var settings = await Api.userSettings(token.profileId).catch(function () { return null; });
    if (s !== token) throw new Error('cancelled');
    var pb = (settings && settings.playback) || {};
    token.prefLang = pb.preferredAudioLanguage || 'eng';
    var mode = String(pb.preferredSubtitleMode || '').toLowerCase();
    mode = mode === 'always' ? 'on' : mode === 'auto' ? 'forced-only' : mode || 'off';
    token.subPref = mode === 'off' ? { on: false }
      : { on: true, lang: pb.preferredSubtitleLanguage || token.prefLang, forced: mode === 'forced-only', forcedOnly: mode === 'forced-only' };
  }

  async function startManual(token, manual) {
    token.manualPick = !manual.libraryItem;   // a library item isn't "picked" from a list of options
    token.libraryItem = !!manual.libraryItem;
    await loadPrefs(token);
    manual.releases.forEach(function (r) { token.candidates.push(candidateFromResult(r)); });
    if (token.resume && !token.startAt) {
      var p = await Api.getProgress(token.profileId, mediaTypeFor(token), progressItemId(token)).catch(function () { return null; });
      if (p && p.position > 30 && p.percentWatched < 95) token.startAt = p.position;
    }
    await playNext(token);
  }

  // ---------- remembering the release you were watching ----------
  // Searching again can turn up different releases (or none, for a special
  // that's only found by name), so the release that played is kept per
  // episode or film, on this TV, and resuming goes back to it first.
  var RELEASES_KEY = 'mediastorm-webos-releases', RELEASES_MAX = 40;
  function releaseKey(token) {
    var ep = token.episode;
    if (token.item.kind !== 'movie' && !(ep && ep.season >= 0 && ep.episode > 0)) return '';
    return token.profileId + '|' + token.item.titleId + '|' + (token.item.kind === 'movie' ? 'film' : ep.season + ':' + ep.episode);
  }
  function releasesLoad() { try { return JSON.parse(localStorage.getItem(RELEASES_KEY)) || {}; } catch (e) { return {}; } }
  function rememberRelease(token, c) {
    var key = releaseKey(token);
    if (!key || !c || !c.result || token.libraryItem) return;
    var all = releasesLoad();
    var newest = Object.keys(all).reduce(function (m, k) { return Math.max(m, all[k].at || 0); }, 0);
    all[key] = { result: c.result, name: c.name || '', at: Math.max(Date.now(), newest + 1) };
    Object.keys(all).sort(function (a, b) { return all[b].at - all[a].at; }).slice(RELEASES_MAX).forEach(function (k) { delete all[k]; });
    try { localStorage.setItem(RELEASES_KEY, JSON.stringify(all)); } catch (e) { /* full: skip */ }
  }
  function recallRelease(token) {
    var key = releaseKey(token);
    var m = key ? releasesLoad()[key] : null;
    return m && m.result ? m : null;
  }

  // Tries the remembered release on its own. True if it's ready to play (and
  // playback has started); false if it's gone, leaving the token clean for a
  // normal search, with a note on why.
  async function tryRemembered(token, mem) {
    prepLine('Going back to the release you started with');
    await loadPrefs(token);
    var c = candidateFromResult(mem.result);
    token.candidates = [c];
    token.attempts = 0;
    await prepare(c, token, false);
    if (s !== token) throw new Error('cancelled');
    if (c.state !== 'ok' && c.state !== 'p7') {
      token.candidates = [];
      token.attempts = 0;
      prepLine('That release isn\'t available any more. Searching again');
      return false;
    }
    token.remembered = true;
    await playNext(token);
    return true;
  }

  async function playNext(token, reason) {
    if (token.switching) return;
    token.switching = true;
    try { await switchTo(token, reason); }
    finally { token.switching = false; }
  }

  async function switchTo(token, reason) {
    if (reason) {
      token.parallel = true;
      osdNote(reason + ' Trying another release.');
      token.playingSince = 0;
      clearTimeout(token.startTimer); clearTimeout(token.stallTimer);
    }
    var c;
    try { c = await pickCandidate(token); }
    catch (e) { if (e.message !== 'cancelled' && s === token) fail(e.message); return; }
    if (s !== token) return;

    // The very first pick (prep screen still showing, nothing played yet):
    // a beat on what was actually found, rather than cutting straight to the
    // player the instant a release passes its check. Long enough to actually
    // read, even when checking itself was fast (cached, single candidate).
    if (!token.current && c.info) {
      prepLine('Found it — ' + [resLabel(c.info.height, c.info.width), hdrLabel(c.info)].filter(Boolean).join('  ·  '));
      prepCandidates(token);
      await new Promise(function (r) { setTimeout(r, 1500); });
      if (s !== token) return;
    }

    var previous = token.current;
    if (previous && reason && previous !== c) {
      previous.why = previous.why || String(reason).replace(/\.$/, '').toLowerCase();
      c.switchedFrom = { name: shortName(previous.name), why: String(reason).replace(/\.$/, '') };
    }
    token.current = c;
    token.creditsAt = 0; token.creditsShown = false;
    if (!c.primary && token.prequeueId) {
      var rest = token.candidates.filter(function (x) { return !x.used && x.state !== 'bad'; })
        .map(function (x) { return x.result; }).filter(Boolean);
      Api.adoptMigration(token.prequeueId, {
        streamPath: c.path, result: c.result, fileSize: c.fileSize || 0, healthStatus: c.healthStatus || '',
        migrationCandidates: rest
      }).catch(function () {});
    }
    var url = await urlFor(c);
    if (s !== token) return;

    $('prep').className = '';
    $('player').className = 'on';
    $('osd-title').textContent = token.item.name;
    $('osd-sub').textContent = [token.episode ? episodeCode(token.episode) + (token.episode.title ? '  ' + token.episode.title : '') : '',
                                [resLabel(c.info && c.info.height, c.info && c.info.width), hdrLabel(c.info)].filter(Boolean).join('  ·  ')].filter(Boolean).join('    ');
    $('osd-release').textContent = c.name || '';
    var srcBadge = sourceBadge(c.path);
    $('osd-source').innerHTML = '<b class="svc-badge svc-' + srcBadge.cls + '">' + Util.esc(srcBadge.abbr) + '</b> ' + Util.esc(sourceLabel(c.path, url));
    // A genuinely new episode (not just switching to a backup source for the
    // same one): clear the progress bar and time straight away, rather than
    // leaving the previous episode's fill showing until the new video's first
    // timeupdate arrives.
    if (!previous) { $('osd-bar').style.width = '0%'; $('osd-time').textContent = ''; }
    if (c.p7) osdNote('Dolby Vision profile 7: expect HDR10 rather than Dolby Vision.');
    else if (!previous && token.notes.length) {
      osdNote(token.notes.length === 1 ? token.notes[0] + ' Playing another release instead.'
        : 'Skipped ' + token.notes.length + ' releases that couldn\'t play here.');
    }

    var resumeAt = previous ? (video.currentTime || token.startAt) : token.startAt;
    video.src = url;
    video.load();
    video.addEventListener('loadedmetadata', function seekOnce() {
      video.removeEventListener('loadedmetadata', seekOnce);
      Audio.autoSelect(token, c);
      Subs.load(token, c, resumeAt > 0 && video.duration && resumeAt < video.duration - 10 ? resumeAt : 0);
      if (resumeAt > 0 && video.duration && resumeAt < video.duration - 10) video.currentTime = resumeAt;
    });
    var p = video.play();
    if (p && p.catch) p.catch(function () { /* the error event handles real failures */ });
    showOsd();

    clearTimeout(token.startTimer);
    token.startTimer = setTimeout(function () {
      if (s === token && !token.playingSince) playNext(token, 'This release didn\'t start.');
    }, START_TIMEOUT_MS);
    clearInterval(token.progressTimer);
    token.progressTimer = setInterval(function () { sendProgress(token, false); }, PROGRESS_INTERVAL_MS);
  }



  // ---------- subtitles ----------
  // mediastorm extracts a text subtitle track from the file as WebVTT, a bit
  // ahead of playback. The app fetches it as it grows and draws the cues itself
  // over the video, so they're large, readable and work over Dolby Vision.
  // Picture-based tracks (PGS) can't be converted, so they're listed but not offered.
  var Subs = (function () {
    var TEXT_CODECS = ['subrip', 'srt', 'ass', 'ssa', 'webvtt', 'vtt', 'mov_text', 'text'];
    var tracks = [], selected = -1, cues = [], path = '', subUrl = '';
    var pollTimer = null, drawTimer = null, lastLen = -1, stable = 0, gen = 0, shown = '';

    function isText(t) { return TEXT_CODECS.indexOf(String(t.codec || '').toLowerCase()) !== -1; }

    function reset() {
      gen++;
      clearTimeout(pollTimer); clearInterval(drawTimer);
      tracks = []; selected = -1; cues = []; path = ''; subUrl = ''; lastLen = -1; stable = 0;
      draw('');
    }

    async function load(token, c, startAt) {
      var keepPref = token.subPref;
      reset();
      var myGen = gen;
      path = c.path;
      var list = [];
      try { var r = await Api.subtitleTracks(c.path); list = (r && r.tracks) || []; } catch (e) { list = []; }
      if (myGen !== gen || s !== token) return;
      tracks = list.map(function (t) {
        return { index: t.index, language: t.language || '', title: t.title || '', codec: t.codec || '',
                 forced: Boolean(t.forced), text: isText(t) };
      });
      var pick = -1;
      if (c.primary && token.wantSubIndex >= 0) {
        tracks.forEach(function (t) { if (t.index === token.wantSubIndex && t.text) pick = t.index; });
      }
      if (pick < 0 && keepPref && keepPref.on) {
        tracks.forEach(function (t) {
          if (pick < 0 && t.text && Audio.sameLang(t.language, keepPref.lang) && t.forced === keepPref.forced) pick = t.index;
        });
        if (pick < 0 && !keepPref.forcedOnly) tracks.forEach(function (t) { if (pick < 0 && t.text && Audio.sameLang(t.language, keepPref.lang)) pick = t.index; });
      }
      if (pick >= 0) choose(pick, startAt);
    }

    async function choose(index, at) {
      gen++;
      var myGen = gen;
      clearTimeout(pollTimer); clearInterval(drawTimer);
      cues = []; lastLen = -1; stable = 0; draw('');
      selected = index;
      if (index < 0) return;
      try {
        var r = await Api.startSubtitles(path, index, at != null ? at : video.currentTime);
        if (myGen !== gen) return;
        subUrl = r && r.subtitleUrl;
      } catch (e) {
        if (myGen === gen) { selected = -1; osdNote('These subtitles couldn\'t be loaded.'); }
        return;
      }
      poll(myGen, 0);
      drawTimer = setInterval(tick, 200);
    }

    // The file grows as mediastorm reads further into the video, so it's
    // fetched again until it stops changing.
    async function poll(myGen, n) {
      if (myGen !== gen || !subUrl) return;
      try {
        var text = await Api.fetchText(subUrl);
        if (myGen !== gen) return;
        if (text.length === lastLen) stable++; else { stable = 0; lastLen = text.length; cues = parse(text); }
      } catch (e) { /* try again on the next round */ }
      if (stable >= 3) return;
      pollTimer = setTimeout(function () { poll(myGen, n + 1); }, n < 2 ? 2500 : 10000);
    }

    function toSec(t) {
      var p = t.trim().split(':'), sec = 0;
      for (var i = 0; i < p.length; i++) sec = sec * 60 + parseFloat(p[i].replace(',', '.'));
      return sec;
    }
    function parse(text) {
      var out = [];
      text.replace(/\r/g, '').split(/\n\n+/).forEach(function (block) {
        var lines = block.split('\n');
        for (var i = 0; i < lines.length; i++) {
          var m = /^\s*([\d:.,]+)\s*-->\s*([\d:.,]+)/.exec(lines[i]);
          if (m) {
            var body = lines.slice(i + 1).join('\n').trim();
            if (body) out.push({ start: toSec(m[1]), end: toSec(m[2]), html: clean(body) });
            break;
          }
        }
      });
      out.sort(function (a, b) { return a.start - b.start; });
      return out;
    }
    // Keep italics and bold; drop every other tag and escape the rest.
    function clean(body) {
      var safe = body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return safe.replace(/&lt;(\/?)(i|b)&gt;/gi, '<$1$2>').replace(/&lt;[^&]*?&gt;/g, '').replace(/\n/g, '<br>');
    }

    function tick() {
      if (selected < 0 || !cues.length) { draw(''); return; }
      var t = video.currentTime, lo = 0, hi = cues.length - 1, last = -1;
      while (lo <= hi) { var mid = (lo + hi) >> 1; if (cues[mid].start <= t) { last = mid; lo = mid + 1; } else hi = mid - 1; }
      var active = [];
      for (var i = last; i >= 0 && i > last - 8; i--) if (cues[i].end > t) active.unshift(cues[i].html);
      draw(active.join('<br>'));
    }
    function draw(html) {
      if (html === shown) return;
      shown = html;
      $('subs').innerHTML = html ? '<span>' + html + '</span>' : '';
    }

    // After a big jump past what's been extracted, start again from there.
    video.addEventListener('seeked', function () {
      if (selected < 0 || !path) return;
      var t = video.currentTime;
      var first = cues.length ? cues[0].start : null, lastEnd = cues.length ? cues[cues.length - 1].end : null;
      if (first == null || t < first - 10 || (stable >= 3 ? false : t > lastEnd + 60)) choose(selected, t);
    });

    function label(t) {
      var bits = [Audio.langName(t.language)];
      if (t.forced) bits.push('forced');
      if (t.title && !/^(forced|full|sdh)$/i.test(t.title.trim())) bits.push(t.title);
      else if (/sdh/i.test(t.title)) bits.push('SDH');
      return bits.join(', ');
    }

    return {
      load: load, reset: reset, choose: choose,
      selected: function () { return selected; },
      list: function () { return tracks; },
      label: label,
      isOn: function () { return selected >= 0; }
    };
  })();

  // ---------- audio tracks ----------
  // The TV plays the file's default track unless told otherwise, which for
  // MULTI releases is often not the one you want. mediastorm picks a track from
  // the profile's preferred audio language; the app applies it, keeps that
  // language across backup releases, and offers a menu on the Down key.
  var Audio = (function () {
    var BIB = { fre: 'fra', ger: 'deu', chi: 'zho', dut: 'nld', cze: 'ces', gre: 'ell', per: 'fas', rum: 'ron',
                slo: 'slk', ice: 'isl', mac: 'mkd', alb: 'sqi', arm: 'hye', baq: 'eus', bur: 'mya', geo: 'kat',
                may: 'msa', tib: 'bod', wel: 'cym' };
    var CODECS = { eac3: 'Dolby Digital Plus', ac3: 'Dolby Digital', truehd: 'Dolby TrueHD', dts: 'DTS', aac: 'AAC',
                   flac: 'FLAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis', pcm_s16le: 'PCM', pcm_s24le: 'PCM' };
    var names = null;
    try { names = new Intl.DisplayNames(['en'], { type: 'language' }); } catch (e) { /* older engine */ }
    var open = false, focusIdx = 0, rows = [];

    function lang2(code) { return String(code || '').toLowerCase().slice(0, 2); }
    function sameLang(a, b) {
      if (!a || !b) return false;
      a = String(a).toLowerCase(); b = String(b).toLowerCase();
      a = BIB[a] || a; b = BIB[b] || b;
      return a === b || lang2(a) === lang2(b);
    }
    function langName(code) {
      if (!code || /^und/i.test(code)) return 'Unknown language';
      var c = String(code).toLowerCase(); c = BIB[c] || c;
      try { var n = names && names.of(c); if (n && n.toLowerCase() !== c) return n; } catch (e) { /* unknown code */ }
      return String(code).toUpperCase();
    }
    function formatName(a) {
      var codec = String(a.codecName || '').toLowerCase();
      var label = CODECS[codec] || codec.toUpperCase();
      if (codec === 'dts' && a.profile) label = /ma/i.test(a.profile) ? 'DTS-HD MA' : /hra|hi/i.test(a.profile) ? 'DTS-HD' : /x/i.test(a.profile) ? 'DTS:X' : 'DTS';
      var ch = a.channels === 1 ? 'mono' : a.channels === 2 ? 'stereo' : a.channels === 6 ? '5.1' : a.channels === 8 ? '7.1' : a.channels ? a.channels + ' channels' : '';
      var atmos = /atmos/i.test(a.profile || '') || /atmos/i.test(a.title || '');
      return [label, ch, atmos ? 'Atmos' : ''].filter(Boolean).join(' ');
    }

    function tvTracks() { return video.audioTracks; }
    function enabledIndex() {
      var t = tvTracks(); if (!t) return -1;
      for (var i = 0; i < t.length; i++) if (t[i].enabled) return i;
      return -1;
    }

    // Rows pair the TV's track list with the file check's details, by position.
    function buildRows() {
      var t = tvTracks(), info = (s && s.current && s.current.info && s.current.info.audio) || [];
      rows = [];
      var n = t ? t.length : 0;
      for (var i = 0; i < n; i++) {
        var a = info[i] || {};
        var language = a.language || t[i].language || '';
        rows.push({ i: i, language: language,
                    title: langName(language), detail: a.codecName ? formatName(a) : (t[i].label || ''),
                    extra: a.title && !/atmos/i.test(a.title) ? a.title : '' });
      }
      return rows;
    }

    function apply(i, nudge) {
      var t = tvTracks(); if (!t || !t[i]) return false;
      for (var j = 0; j < t.length; j++) t[j].enabled = (j === i);
      // Some TV pipelines only switch on the next seek; a tiny step back is enough.
      if (nudge && video.currentTime > 1) video.currentTime = video.currentTime - 0.25;
      showCurrent();
      return true;
    }

    function autoSelect(token, c) {
      var t = tvTracks();
      if (!t || t.length < 2) { showCurrent(); return; }
      buildRows();
      var pick = -1;
      // On mediastorm's own pick, use the track it chose, by its position in the file.
      if (c.primary && token.wantTrackIndex >= 0 && c.info && c.info.audio) {
        c.info.audio.forEach(function (a, pos) { if (a.index === token.wantTrackIndex) pick = pos; });
      }
      var want = token.prefLang || 'eng';
      if (pick < 0 || (rows[pick] && rows[pick].language && !sameLang(rows[pick].language, want) && token.prefLang)) {
        pick = -1;
        rows.forEach(function (r) { if (pick < 0 && sameLang(r.language, want)) pick = r.i; });
      }
      if (pick >= 0 && pick !== enabledIndex()) apply(pick, false);
      else showCurrent();
    }

    // Codec, resolution, frame rate and bitrate for the video, and for
    // whichever audio track the TV currently has selected.
    var VCODECS = { hevc: 'HEVC (H.265)', h265: 'HEVC (H.265)', h264: 'H.264 (AVC)', avc: 'H.264 (AVC)', av1: 'AV1',
                    vp9: 'VP9', vp8: 'VP8', mpeg2video: 'MPEG-2', mpeg4: 'MPEG-4', vc1: 'VC-1' };
    function fmtBitrate(bps) {
      if (!bps) return '';
      return bps >= 1000000 ? (bps / 1000000).toFixed(1) + ' Mbps' : Math.round(bps / 1000) + ' kbps';
    }
    function fmtFps(fr) {
      var m = /^(\d+)\/(\d+)$/.exec(fr || '');
      if (!m || +m[2] === 0) return '';
      var v = (+m[1] / +m[2]);
      var r = Math.round(v * 100) / 100;
      return (r % 1 === 0 ? r : r.toFixed(2)) + ' fps';
    }
    function techLines() {
      var c = s && s.current, i = c && c.info;
      if (!i) return [];
      var vcodec = VCODECS[String(i.codec || '').toLowerCase()] || String(i.codec || '').toUpperCase();
      var video = ['Video', [vcodec, i.profile, i.width && i.height ? i.width + '\u00d7' + i.height : '',
        fmtFps(i.fps), fmtBitrate(i.bitRate)].filter(Boolean).join(' \u00b7 ')];
      var cur = enabledIndex(), row = cur >= 0 ? buildRows()[cur] : null;
      var a = (row && i.audio && i.audio[row.i]) || (i.audio && i.audio[0]);
      var audio = a ? ['Audio', [formatName(a), a.language ? langName(a.language) : '', a.sampleRate ? (a.sampleRate / 1000) + ' kHz' : '',
        fmtBitrate(a.bitRate)].filter(Boolean).join(' \u00b7 ')] : null;
      return audio ? [video, audio] : [video];
    }
    function showCurrent() {
      var cur = enabledIndex();
      var r = cur >= 0 ? buildRows()[cur] : null;
      $('osd-audio').textContent = r ? 'Audio: ' + r.title + (r.detail ? ', ' + r.detail : '') : '';
    }

    // The menu lists audio tracks, then subtitles: Off, the text tracks, and a
    // note about any picture-based tracks that can't be shown.
    var menu = [];
    function buildMenu() {
      buildRows();
      menu = [{ kind: 'head', title: 'Audio' }];
      if (rows.length) rows.forEach(function (r) { menu.push({ kind: 'audio', i: r.i, title: r.title, detail: [r.detail, r.extra].filter(Boolean).join(', ') }); });
      else menu.push({ kind: 'note', title: tvTracks() ? 'The TV didn\'t report any audio tracks.' : 'This TV isn\'t letting the app switch audio tracks.' });
      menu.push({ kind: 'head', title: 'Subtitles' });
      menu.push({ kind: 'sub', i: -1, title: 'Off', detail: '' });
      var bitmaps = 0;
      Subs.list().forEach(function (t) {
        if (t.text) menu.push({ kind: 'sub', i: t.index, title: Subs.label(t), detail: '' });
        else bitmaps++;
      });
      if (bitmaps) menu.push({ kind: 'note', title: bitmaps + (bitmaps === 1 ? ' picture-based track' : ' picture-based tracks') + ' can\'t be shown here.' });
      if (s && s.current) {
        menu.push({ kind: 'head', title: 'This release' });
        menu.push({ kind: 'about', title: 'About this release', detail: 'why it was chosen' });
      }
    }
    function selectable(k) { return menu[k] && (menu[k].kind === 'audio' || menu[k].kind === 'sub' || menu[k].kind === 'about'); }
    function render() {
      var curA = enabledIndex(), curS = Subs.selected();
      $('audio-list').innerHTML = menu.map(function (r, k) {
        if (r.kind === 'head') return '<h3>' + escapeHtml(r.title) + '</h3>';
        if (r.kind === 'note') return '<p class="menu-note">' + escapeHtml(r.title) + '</p>';
        var current = r.kind === 'audio' ? r.i === curA : r.i === curS;
        return '<div class="audio-row' + (k === focusIdx ? ' focus' : '') + (current ? ' current' : '') + '" data-k="' + k + '">' +
          '<b></b><span>' + escapeHtml(r.title) + '</span>' + (r.detail ? '<small>' + escapeHtml(r.detail) + '</small>' : '') + '</div>';
      }).join('');
      var f = $('audio-list').querySelector('.focus');
      if (f) f.scrollIntoView({ block: 'nearest' });
    }
    var escapeHtml = Util.esc;   // shared with the rest of the app, rather than a private copy

    function openMenu() {
      buildMenu();
      var curA = enabledIndex();
      focusIdx = -1;
      menu.forEach(function (r, k) { if (focusIdx < 0 && r.kind === 'audio' && r.i === curA) focusIdx = k; });
      if (focusIdx < 0) menu.forEach(function (r, k) { if (focusIdx < 0 && selectable(k)) focusIdx = k; });
      open = true;
      render();
      $('audio-menu').className = 'on';
      $('osd').className = '';
      clearTimeout(osdTimer);
    }
    function closeMenu() { open = false; aboutOpen = false; $('audio-menu').className = ''; showOsd(); }

    // About this release: where it sat in mediastorm's ranking, what the app
    // skipped on the way, and mediastorm's scoring breakdown (fetched now).
    var aboutOpen = false, aboutSeq = 0;
    function ordinal(n) { var t = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (t[(v - 20) % 10] || t[v] || t[0]); }
    function showAbout() {
      var t = s, c = t && t.current;
      if (!c) return;
      aboutOpen = true;
      var idx = t.candidates.indexOf(c), before = t.candidates.slice(0, Math.max(0, idx));
      var lines = [];
      if (t.libraryItem) lines.push('Playing directly from ' + sourceWhat(c.path) + '. No release search needed.');
      else if (t.remembered && idx <= 0) lines.push('The release you started this one on, so resuming picks up in the same place.');
      else if (t.manualPick) lines.push('You picked this release yourself, in Choose release.');
      else if (idx <= 0) lines.push('mediastorm\'s first choice for your settings.');
      else {
        lines.push('mediastorm\'s ' + ordinal(idx + 1) + ' choice. The ones ranked above it:');
        before.forEach(function (b, i) {
          var why = b.state === 'p7' ? 'Dolby Vision profile 7, which LG TVs can\'t show as Dolby Vision'
            : b.why || (b.state === 'bad' ? 'didn\'t work here' : 'not tried');
          why = why.replace(/\.$/, '');
          lines.push(ordinal(i + 1) + ': ' + shortName(b.name) + ' (' + why.charAt(0).toLowerCase() + why.slice(1) + ')');
        });
      }
      if (c.switchedFrom) lines.push('Switched to this one during playback. The one before (' + c.switchedFrom.name + '): ' + c.switchedFrom.why + '.');
      var tech = techLines();
      $('audio-list').innerHTML = '<h3>About this release</h3>' +
        '<p class="about-name">' + escapeHtml(c.name || 'Unnamed release') + '</p>' +
        '<p class="menu-note">' + escapeHtml(sourceLabel(c.path, video.currentSrc || '')) + '</p>' +
        lines.map(function (l) { return '<p class="about-line">' + escapeHtml(l) + '</p>'; }).join('') +
        (tech.length ? '<h3>What\'s actually playing</h3>' + tech.map(function (t) {
          return '<div class="score-row"><span>' + escapeHtml(t[0]) + '</span><small>' + escapeHtml(t[1]) + '</small></div>';
        }).join('') : '') +
        '<h3>Why mediastorm ranks it here</h3><div id="about-scores"><p class="menu-note">Checking with mediastorm…</p></div>' +
        '<p class="menu-note">Back to return</p>';
      var my = ++aboutSeq;
      var q = t.item.name + (t.episode ? ' S' + pad2(t.episode.season) + 'E' + pad2(t.episode.episode) : '');
      Api.scoredReleases({ query: q, mediaType: t.item.kind === 'movie' ? 'movie' : 'series', userId: t.profileId,
                           clientId: t.clientId, imdbId: t.item.imdb, titleId: t.item.titleId, year: t.item.year })
        .then(function (res) {
          if (my !== aboutSeq || !aboutOpen) return;
          var mine = (res || []).filter(function (x) { return x && x.title === c.name; })[0];
          var box = $('about-scores');
          if (!mine) { box.innerHTML = '<p class="menu-note">This release wasn\'t in a fresh search, so there\'s no breakdown for it right now.</p>'; return; }
          var items = (mine.scoreBreakdown || []).filter(function (x) { return x && (x.reason || x.criterion); });
          box.innerHTML = items.length ? items.map(function (x) {
            var sign = x.points > 0 ? '+' : x.points < 0 ? '−' : '';
            return '<div class="score-row' + (x.points > 0 ? ' up' : x.points < 0 ? ' down' : ' neutral') + '"><span>' + escapeHtml(x.criterion || '') +
              '</span><small>' + escapeHtml(plainReason(x.reason)) + '</small><b>' + sign + '</b></div>';
          }).join('') : '<p class="menu-note">mediastorm didn\'t give a breakdown for this release.</p>';
        }, function () {
          if (my !== aboutSeq || !aboutOpen) return;
          $('about-scores').innerHTML = '<p class="menu-note">mediastorm couldn\'t give a breakdown right now.</p>';
        });
    }

    function step(dir) {
      for (var k = focusIdx + dir; k >= 0 && k < menu.length; k += dir) if (selectable(k)) { focusIdx = k; return; }
    }
    function key(k) {
      if (aboutOpen) {   // the About panel: Back returns to the menu, Up and Down scroll
        if (k === KEY.UP || k === KEY.DOWN) { $('audio-list').scrollTop += (k === KEY.DOWN ? 160 : -160); return; }
        if (k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE || k === KEY.LEFT) { aboutOpen = false; aboutSeq++; render(); return; }
        closeMenu(); return;
      }
      if (k === KEY.UP) { step(-1); render(); }
      else if (k === KEY.DOWN) { step(1); render(); }
      else if (k === KEY.ENTER) {
        var r = menu[focusIdx];
        if (r && r.kind === 'audio') {
          var row = rows.filter(function (x) { return x.i === r.i; })[0];
          if (apply(r.i, true) && s && row) s.prefLang = row.language || s.prefLang;
        } else if (r && r.kind === 'about') {
          showAbout(); return;
        } else if (r && r.kind === 'sub') {
          Subs.choose(r.i);
          if (s) {
            var t = Subs.list().filter(function (x) { return x.index === r.i; })[0];
            s.subPref = t ? { on: true, lang: t.language, forced: t.forced } : { on: false };
          }
        }
        closeMenu();
      }
      else if (k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE || k === KEY.LEFT || k === KEY.RIGHT) closeMenu();
    }

    return { autoSelect: autoSelect, open: openMenu, close: function () { open = false; aboutOpen = false; $('audio-menu').className = ''; },
             isOpen: function () { return open; }, key: key, sameLang: sameLang, langName: langName };
  })();

  // ---------- progress ----------
  function episodeCode(ep) {
    return 'S' + ep.season + ' E' + ep.episode;
  }
  function mediaTypeFor(token) { return token.item.kind === 'movie' ? 'movie' : 'episode'; }
  var pad2 = Util.pad2;
  function progressItemId(token) {
    if (token.item.kind === 'movie') return token.item.titleId;
    var ep = token.episode || { season: 1, episode: 1 };
    return token.item.titleId + ':S' + pad2(ep.season) + 'E' + pad2(ep.episode);
  }

  var plainReason = Util.plainReason;

  // Where to resume. mediastorm can hold an episode's place under its TVDB or
  // its TMDB ID, depending on where it was last played from, and doesn't
  // always link the two. So this asks under each ID the show has, then falls
  // back to the full progress list, matching the season and episode.
  var showIds = Util.showIds;
  async function resumePoint(token) {
    var mt = mediaTypeFor(token);
    var first = await Api.getProgress(token.profileId, mt, progressItemId(token)).catch(function () { return null; });
    if (first && first.position > 0) return first;
    if (mt !== 'episode' || !token.episode) {
      if (mt === 'movie') {   // films: try the other IDs too
        var mids = [];
        if (token.item.tmdb) mids.push('tmdb:movie:' + token.item.tmdb);
        if (token.item.imdb) mids.push(token.item.imdb);
        for (var j = 0; j < mids.length; j++) {
          if (mids[j] === token.item.titleId) continue;
          var mp = await Api.getProgress(token.profileId, 'movie', mids[j]).catch(function () { return null; });
          if (mp && mp.position > 0) return mp;
        }
      }
      return first;
    }
    var se = 'S' + pad2(token.episode.season) + 'E' + pad2(token.episode.episode);
    var ids = showIds(token.item);
    for (var i = 0; i < ids.length; i++) {
      if (ids[i] === token.item.titleId) continue;
      var p = await Api.getProgress(token.profileId, 'episode', ids[i] + ':' + se).catch(function () { return null; });
      if (p && p.position > 0) return p;
    }
    // Last resort: the whole list, by season and episode and any of the show's IDs.
    var all = await Api.progressList(token.profileId).catch(function () { return []; });
    var x = token.item, want = { tvdb: String(x.tvdb || ''), tmdb: String(x.tmdb || ''), imdb: String(x.imdb || '') };
    var hit = (Array.isArray(all) ? all : []).filter(function (q) {
      if (!q || q.mediaType !== 'episode') return false;
      var m = /:S(\d+)E(\d+)$/i.exec(q.itemId || '');
      var sn = q.seasonNumber || (m && +m[1]), en = q.episodeNumber || (m && +m[2]);
      if (+sn !== +token.episode.season || +en !== +token.episode.episode) return false;
      var e = q.externalIds || {};
      return ids.some(function (id) { return String(q.itemId || '').toLowerCase().indexOf(String(id).toLowerCase() + ':') === 0 || q.seriesId === id; }) ||
        (want.tvdb && String(e.tvdb) === want.tvdb) || (want.tmdb && String(e.tmdb) === want.tmdb) || (want.imdb && e.imdb === want.imdb);
    }).sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')); })[0];
    return hit || first;
  }

  async function sendProgress(token, final, ended) {
    if (s !== token || !token.current || !video.duration || !isFinite(video.duration)) return;
    var position = Math.max(0, Math.min(video.currentTime, video.duration));
    if (position <= 0) return;
    var item = token.item;
    var ext = { titleId: item.titleId };
    if (item.imdb) ext.imdb = item.imdb;
    if (item.tmdb) ext.tmdb = String(item.tmdb);
    if (item.tvdb) ext.tvdb = String(item.tvdb);
    var payload = {
      mediaType: mediaTypeFor(token), itemId: progressItemId(token), position: position, duration: video.duration,
      isPaused: final ? true : video.paused, isBuffering: !video.paused && video.readyState < 3,
      playbackEnded: Boolean(ended), timestamp: new Date().toISOString(), externalIds: ext,
      sourcePath: token.current.path, year: item.year || undefined
    };
    if (payload.mediaType === 'episode') {
      payload.seasonNumber = token.episode && token.episode.season;
      payload.episodeNumber = token.episode && token.episode.episode;
      payload.seriesId = item.titleId;
      payload.seriesName = item.name;
      payload.episodeName = (token.episode && token.episode.title) || undefined;
    } else {
      payload.movieName = item.name;
    }
    token.lastSentAt = Date.now();
    var reply;
    try { reply = await Api.sendProgress(token.profileId, payload); } catch (e) { return; }
    if (final || s !== token || !reply) return;
    if (reply.allowedToContinue === false) {
      fail('mediastorm stopped this stream: another device may be using your stream limit.');
    } else if (reply.migrationRequested) {
      playNext(token, reply.migrationReason ? 'mediastorm reported a problem with this release (' + reply.migrationReason + ').' : 'mediastorm reported a problem with this release.');
    }
  }

  // ---------- player events ----------
  video.addEventListener('playing', function () {
    if (!s) return;
    if (!s.playingSince) {
      var t = s;
      setTimeout(function () { if (s === t && t.playingSince) prepareBackup(t); }, 5000);
      findCredits(t, t.current);
    }
    if (!s.playingSince) rememberRelease(s, s.current);
    s.playingSince = s.playingSince || Date.now();
    clearTimeout(s.startTimer);
    clearTimeout(s.stallTimer);
    $('spinner').className = '';
  });
  video.addEventListener('waiting', function () {
    if (!s) return;
    $('spinner').className = 'on';
    var token = s;
    clearTimeout(s.stallTimer);
    if (s.playingSince) {
      s.stallTimer = setTimeout(function () {
        if (s === token && video.readyState < 3 && !video.paused) playNext(token, 'This release stopped loading.');
      }, STALL_TIMEOUT_MS);
    }
  });
  video.addEventListener('error', function () {
    if (!s || !s.current || !video.getAttribute('src')) return;
    var code = video.error ? video.error.code : 0;
    var why = code === 3 ? 'The TV couldn\'t decode this release.' : code === 4 ? 'The TV couldn\'t open this release.' : 'This release failed to play.';
    playNext(s, why);
  });
  // ---------- skip intro / recap ----------
  var skipNow = null;   // the stretch the Skip button is offering
  function updateSkip() {
    var t = s, c = t && t.current, at = video.currentTime, k = null;
    if (c && c.skips && !upNext && !scrub && !Audio.isOpen() && !Cast.isOpen() && !Info.isOpen()) {
      k = c.skips.filter(function (x) { return at >= x.start && at < x.end - 2 && x.dismissed !== true; })[0] || null;
    }
    if (k === skipNow) return;
    skipNow = k;
    var el = $('skip-btn');
    if (k) { el.textContent = k.type === 'recap' ? 'Skip recap' : 'Skip intro'; el.className = 'on'; }
    else el.className = '';
  }
  function doSkip() {
    if (!skipNow) return false;
    var k = skipNow;
    video.currentTime = Math.min(k.end, video.duration ? video.duration - 1 : k.end);
    skipNow = null; $('skip-btn').className = '';
    return true;
  }

  // The current/duration text plus, appended, the clock time playback will
  // actually finish at. Shared by timeupdate, endScrub, and the paused tick
  // below (paused, currentTime holds still but the end clock keeps moving).
  function updateOsdTime() {
    if (!scrub && video.duration) $('osd-time').textContent = fmt(video.currentTime) + ' / ' + fmt(video.duration) + endClock(video.duration - video.currentTime);
  }

  video.addEventListener('timeupdate', function () {
    if (!video.duration) return;
    updateSkip();
    $('osd-bar').style.width = (100 * video.currentTime / video.duration) + '%';
    updateOsdTime();
    var t = s;
    if (t && t.creditsAt && !t.creditsShown && !upNext && !scrub && !video.paused &&
        video.currentTime >= t.creditsAt && video.currentTime < video.duration - 5) {
      t.creditsShown = true;
      Promise.resolve(t.nextEpisode(t.episode)).catch(function () { return null; }).then(function (ep) {
        if (ep && s === t && !upNext) showUpNext(t, ep, true);
      });
    }
  });
  video.addEventListener('ended', function () {
    if (!s || s.ended) return;
    var token = s;
    token.ended = true;
    var saved = sendProgress(token, true, true).catch(function () {});
    var next = (token.episode && token.nextEpisode)
      ? Promise.resolve(token.nextEpisode(token.episode)).catch(function () { return null; })
      : Promise.resolve(null);
    Promise.all([saved, next]).then(function (r) {
      if (s !== token) return;   // left the player meanwhile
      if (r[1]) showUpNext(token, r[1]); else exit();
    });
  });

  // ---------- credits ----------
  // Finds where the credits start, so Up next can appear then rather than at
  // the very end. In order:
  //   1. the file's own chapters, if one in the second half is named as credits
  //      (the same names mediastorm uses), with no server call needed;
  //   2. IntroDB/SkipDB via mediastorm: the newer POST lookup, or the older GET
  //      one on servers that don't have it yet (POST arrived in October 2026).
  //   Otherwise Up next appears when the episode ends.
  var OUTRO_TITLES = ['outro', 'credits', 'end credits', 'ending credits', 'closing credits',
                      'closing titles', 'end titles', 'ed'];
  function chapterTitle(t) {
    var n = String(t || '').toLowerCase().trim().replace(/^\s*\d+\s*[-.:)]\s*/, '');
    try { n = n.replace(new RegExp('[^\\p{L}\\p{N}]+', 'gu'), ' '); }
    catch (e) { n = n.replace(/[^a-z0-9\u00c0-\uffff]+/g, ' '); }
    return n.trim();
  }
  var INTRO_TITLES = ['intro', 'opening credits', 'opening titles', 'opening title sequence', 'title sequence', 'op'];
  var RECAP_TITLES = ['recap', 'previously', 'previously on'];
  // Intro and recap stretches from the file's chapters: [{ type, start, end }].
  function skipsFromChapters(chapters, dur) {
    var out = [];
    (chapters || []).forEach(function (ch, i) {
      if (!ch) return;
      var n = chapterTitle(ch.title);
      var type = INTRO_TITLES.indexOf(n) >= 0 ? 'intro'
        : (RECAP_TITLES.indexOf(n) >= 0 || n.indexOf('previously on ') === 0) ? 'recap' : '';
      if (!type) return;
      var start = Number(ch.start), next = chapters[i + 1];
      var end = Number(ch.end) || (next ? Number(next.start) : 0);
      if (end > start + 5 && end - start < 300 && start < dur * 0.5) out.push({ type: type, start: start, end: end });
    });
    return out;
  }
  function addSkip(c, type, start, end, dur) {
    if (!(end > start + 5 && end - start < 300 && start < dur * 0.5)) return;
    if ((c.skips || []).some(function (k) { return k.type === type; })) return;
    (c.skips = c.skips || []).push({ type: type, start: start, end: end });
  }

  function creditsFromChapters(chapters, usable) {
    for (var i = 0; i < (chapters || []).length; i++) {
      var ch = chapters[i];
      if (ch && OUTRO_TITLES.indexOf(chapterTitle(ch.title)) >= 0 && usable(Number(ch.start))) return Number(ch.start);
    }
    return null;
  }
  // Also finds intros and recaps (for Skip intro), from the same sources.
  async function findCredits(token, c) {
    if (!token || !c || !token.episode || c.creditsChecked) return;
    c.creditsChecked = true;
    var needCredits = !!token.nextEpisode;
    var current = function () { return s === token && token.current === c; };
    for (var w = 0; w < 20 && !(video.duration > 0 && isFinite(video.duration)); w++) {
      await new Promise(function (ok) { setTimeout(ok, 500); });
    }
    if (!current() || !(video.duration > 0 && isFinite(video.duration))) return;
    var dur = video.duration;
    var usable = function (sec) { return typeof sec === 'number' && sec > dur * 0.5 && sec < dur - 10; };
    var use = function (sec) { if (current() && needCredits && usable(sec)) { token.creditsAt = sec; c.creditsAt = sec; } };
    var chapters = (c.info && c.info.chapters) || [];
    if (!c.skips) c.skips = skipsFromChapters(chapters, dur);
    var haveSkips = c.skips.length > 0;
    if (c.creditsAt) { use(c.creditsAt); if (haveSkips) return; }

    var fromChapters = needCredits ? creditsFromChapters(chapters, usable) : null;
    if (fromChapters != null) use(fromChapters);
    var creditsDone = !needCredits || !!c.creditsAt;
    if (creditsDone && haveSkips) return;

    var q = { imdbId: token.item.imdb || '', season: token.episode.season, episode: token.episode.episode,
              duration: dur, chapters: chapters };
    var legacy = false;
    try {
      var r = await Api.skipSegments(q);
      ((r && r.segments) || []).forEach(function (x) {
        if (x && (x.type === 'intro' || x.type === 'recap')) addSkip(c, x.type, Number(x.start), Number(x.end), dur);
      });
      var outro = ((r && r.segments) || []).filter(function (x) { return x.type === 'outro'; })[0];
      if (!creditsDone && outro && usable(outro.start)) { use(outro.start); return; }
      if (creditsDone) return;
    } catch (e) {
      legacy = e && (e.status === 404 || e.status === 405);   // server too old for the POST lookup
    }
    if (legacy && q.imdbId && current()) {
      try {
        var g = await Api.skipSegmentsLegacy(q);
        ['intro', 'recap'].forEach(function (type) {
          var seg = g && g[type];
          if (seg && typeof seg.start_ms === 'number' && typeof seg.end_ms === 'number') addSkip(c, type, seg.start_ms / 1000, seg.end_ms / 1000, dur);
        });
        var ms = g && g.outro && g.outro.start_ms;
        if (!creditsDone && typeof ms === 'number' && usable(ms / 1000)) { use(ms / 1000); return; }
        if (creditsDone) return;
      } catch (e) { /* fall through to detection */ }
    }

    // mediastorm's own server-side credits detection is no longer used, so
    // there's nothing further to ask: without chapters or IntroDB/SkipDB,
    // Up next appears when the episode ends.
  }

  // ---------- up next ----------
  // When an episode ends, the next one starts after a short countdown.
  // OK starts it straight away; Back stops and returns to the series page.
  // duringCredits: shown over the credits while the episode keeps playing.
  // Back then hides it to carry on watching; at the very end it shows as usual.
  function showUpNext(token, ep, duringCredits) {
    hideUpNext();
    $('osd').className = 'hide';
    if (!duringCredits) Subs.reset();
    upNext = { token: token, episode: ep, left: UP_NEXT_SECONDS, timer: null, during: Boolean(duringCredits) };
    $('upnext-hint').textContent = duringCredits ? 'OK to play now, Back to keep watching' : 'OK to play now, Back to stop';
    $('upnext-ep').textContent = episodeCode(ep) + (ep.title ? '  ' + ep.title : '');
    $('upnext-count').textContent = 'Starting in ' + upNext.left;
    $('upnext').className = 'on';
    upNext.timer = setInterval(function () {
      if (!upNext) return;
      upNext.left -= 1;
      if (upNext.left <= 0) playUpNext();
      else $('upnext-count').textContent = 'Starting in ' + upNext.left;
    }, 1000);
  }
  function hideUpNext() {
    if (upNext) clearInterval(upNext.timer);
    upNext = null;
    $('upnext').className = '';
  }
  function playUpNext() {
    var u = upNext;
    hideUpNext();
    if (!u || s !== u.token) return;
    var t = u.token;
    if (u.during) sendProgress(t, true, true).catch(function () {});   // leaving in the credits counts as finished
    // Up next always starts the next episode from the beginning, even if part of it was watched before.
    start({ item: t.item, episode: u.episode, profileId: t.profileId, clientId: t.clientId,
            onExit: t.onExit, nextEpisode: t.nextEpisode, resume: false, startAt: 0,
            cast: t.cast, onPerson: t.onPerson });
  }
  // While genuinely paused (not just between timeupdate ticks), currentTime
  // holds still but the "Ends" clock time shouldn't: it keeps meaning "if you
  // pressed play right now", so it has to keep advancing with the clock.
  var pauseTick = null;
  video.addEventListener('pause', function () {
    if (s) { showOsd(); sendProgress(s, false); }
    clearInterval(pauseTick);
    pauseTick = setInterval(updateOsdTime, 15000);
  });
  video.addEventListener('play', function () { clearInterval(pauseTick); pauseTick = null; });

  function fmt(sec) {
    if (!isFinite(sec)) return '–';
    sec = Math.floor(sec);
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), x = sec % 60;
    return (h ? h + ':' + pad2(m) : m) + ':' + pad2(x);
  }

  // The 24-hour clock time playback will reach a given point from now, e.g.
  // "  ·  Ends 22:45". Blank once there's nothing to count down from.
  function endClock(remaining) {
    if (!isFinite(remaining) || remaining < 0) return '';
    var d = new Date(Date.now() + remaining * 1000);
    return '  ·  Ends ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function showOsd() {
    $('osd').className = '';
    clearTimeout(osdTimer);
    osdTimer = setTimeout(function () { if (!video.paused) $('osd').className = 'hide'; }, 4000);
  }
  function osdNote(text) {
    var n = $('osd-note');
    n.textContent = text;
    n.className = 'on';
    clearTimeout(n._t);
    n._t = setTimeout(function () { n.className = ''; }, 8000);
    showOsd();
  }

  // ---------- seeking ----------
  // Left/right (and rewind/fast-forward) move a marker along the progress bar
  // while the video carries on; it jumps once, when you stop pressing for a
  // moment or press OK. Each jump makes the TV fetch a new part of the file,
  // so one jump is much smoother than one per press.
  //
  // Quick taps speed up by count: 10 seconds, then 30, then a minute, then two.
  // Holding speeds up too where the TV sends repeats while a button is held.
  // On some videos (seen on 4K) the TV holds a long press back and sends a
  // single "repeat" press only on release, so the app can't follow the hold:
  // that press is taken as a long press and jumps two minutes.
  var SCRUB_COMMIT_MS = 650;       // pause in pressing before the jump happens
  var SCRUB_BURST_MS = 550;        // a longer gap starts again at the small step
  var SCRUB_REPEAT_MS = 110;       // held-key repeats faster than this are skipped, for a steady pace
  var LONG_PRESS_JUMP = 120;       // seconds, for a held-back long press
  var scrub = null;
  var keyDown = {};                // keys pressed normally and not yet released

  document.addEventListener('keyup', function (e) { delete keyDown[e.keyCode]; }, true);

  function stepFor(base, taps, heldMs) {
    var byTaps = taps <= 3 ? base : taps <= 6 ? 30 : taps <= 9 ? 60 : 120;
    var byHold = heldMs < 1200 ? base : heldMs < 3000 ? 30 : heldMs < 6000 ? 60 : 120;
    return Math.max(base, byTaps, byHold);
  }
  // key: the key code; repeat: the event's repeat flag.
  function seek(delta, base, key, repeat) {
    if (!video.duration) return;
    var now = Date.now(), dir = delta > 0 ? 1 : -1;
    var heldBack = repeat && key != null && !keyDown[key];   // a repeat with no normal press before it
    if (key != null && !repeat) keyDown[key] = true;
    if (!scrub) scrub = { from: video.currentTime, target: video.currentTime, start: now, last: 0, taps: 0, dir: dir, timer: null };
    else if (repeat && !heldBack && now - scrub.last < SCRUB_REPEAT_MS) return;
    if (dir !== scrub.dir || now - scrub.last > SCRUB_BURST_MS) { scrub.start = now; scrub.taps = 0; }   // new direction or a fresh press
    scrub.dir = dir;
    scrub.last = now;
    var step;
    if (heldBack) step = LONG_PRESS_JUMP;
    else {
      if (!repeat) scrub.taps++;
      step = stepFor(base || Math.abs(delta), scrub.taps, repeat ? now - scrub.start : 0);
    }
    scrub.target = Math.max(0, Math.min(video.duration - 2, scrub.target + dir * step));
    drawScrub();
    clearTimeout(scrub.timer);
    scrub.timer = setTimeout(commitScrub, SCRUB_COMMIT_MS);
  }
  function drawScrub() {
    var m = $('osd-scrub'), t = $('osd-time');
    if (!scrub || !video.duration) { m.className = ''; t.className = ''; return; }
    m.style.left = (100 * scrub.target / video.duration) + '%';
    m.className = 'on';
    var d = scrub.target - scrub.from;
    t.textContent = fmt(scrub.target) + ' / ' + fmt(video.duration) + '   (' + (d >= 0 ? '+' : '−') + fmt(Math.abs(d)) + ')' + endClock(video.duration - scrub.target);
    t.className = 'scrub';
    showOsd();
  }
  function commitScrub() {
    if (!scrub) return;
    var target = scrub.target;
    endScrub();
    if (Math.abs(target - video.currentTime) > 0.5) video.currentTime = target;
    showOsd();
  }
  function endScrub() {
    if (scrub) clearTimeout(scrub.timer);
    scrub = null;
    drawScrub();
    updateOsdTime();
  }

  // ---------- leaving ----------
  function teardown() {
    if (!s) return;
    clearTimeout(s.startTimer); clearTimeout(s.stallTimer); clearInterval(s.progressTimer);
    clearInterval(pauseTick); pauseTick = null;
  }
  function stop(silent) {
    var token = s;
    endScrub();
    hideUpNext();
    teardown();
    if (token && token.current && !token.ended && !silent) sendProgress(token, true);
    s = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
    Audio.close();
    Cast.close();
    skipNow = null; $('skip-btn').className = '';
    Subs.reset();
    $('player').className = '';
    $('prep').className = '';
    $('spinner').className = '';
    return token;
  }
  function exit() {
    var token = stop(false);
    if (token && token.onExit) token.onExit(null, { episode: token.episode });
  }
  function fail(message) {
    var token = stop(false);
    if (token && token.onExit) token.onExit(message, { episode: token.episode });
  }

  // ---------- cast while paused ----------
  // Up pauses and shows the cast across the top. Left and right move, OK opens
  // that person's page (your place is saved first), Up, Down or Back close it.
  var Cast = (function () {
    var open = false, idx = 0, list = [], seq = 0;
    function draw() {
      var track = $('cast-strip-track');
      track.innerHTML = list.map(function (p, i) {
        return '<div class="card person' + (i === idx ? ' sel' : '') + '">' +
          (p.photo ? '<img src="' + escHtml(p.photo.replace(/\/t\/p\/(w\d+|original)\//, '/t/p/w185/')) + '" alt="" onerror="this.remove()">' : '') +
          '<span class="card-fallback">' + escHtml(p.name) + '</span>' +
          '<span class="card-label">' + escHtml(p.name) + (p.character ? '<em>' + escHtml(p.character) + '</em>' : '') + '</span></div>';
      }).join('');
      var sel = track.children[idx];
      if (sel) {   // keep the chosen card in view
        var tr = track.getBoundingClientRect(), r = sel.getBoundingClientRect();
        if (r.left < tr.left + 60) track.scrollLeft -= (tr.left + 60 - r.left);
        else if (r.right > tr.right - 60) track.scrollLeft += (r.right - (tr.right - 60));
      }
    }
    function close() { open = false; seq++; $('cast-strip').className = ''; showOsd(); }
    async function show() {
      var t = s;
      if (!t || !t.cast) return;
      video.pause();
      open = true; idx = 0; list = [];
      var my = ++seq;
      $('cast-strip').className = 'on';
      $('cast-strip-title').textContent = 'Cast';
      $('cast-strip-track').innerHTML = '<span class="muted" style="margin-left:var(--pad)">Loading the cast</span>';
      showOsd();
      var got = [];
      try { got = (await t.cast()) || []; } catch (e) { got = []; }
      if (my !== seq || !open) return;
      list = got;
      if (!list.length) { $('cast-strip-track').innerHTML = '<span class="muted" style="margin-left:var(--pad)">No cast listed for this one.</span>'; return; }
      draw();
    }
    function pick() {
      var p = list[idx], t = s;
      if (!p || !t || !t.onPerson) return;
      close();
      var token = stop(false);   // saves your place
      if (token) token.onPerson(p, { episode: token.episode });
    }
    function key(k) {
      if (k === KEY.LEFT) { if (idx > 0) { idx--; draw(); } }
      else if (k === KEY.RIGHT) { if (idx < list.length - 1) { idx++; draw(); } }
      else if (k === KEY.ENTER) pick();
      else if (k === KEY.UP || k === KEY.DOWN || k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE) close();
      else if (k === KEY.PLAY || k === KEY.PLAYPAUSE) { close(); video.play(); }
    }
    return { show: show, key: key, close: function () { if (open) close(); }, isOpen: function () { return open; } };
  })();
  // A panel of what's playing and what else mediastorm lined up, opened with
  // Info (or Yellow). Mostly there to answer "why this one?": if 4K releases
  // were lined up but a 1080p one is playing, it says so and why each 4K one
  // wasn't used.
  function fmtGB(bytes) { return bytes >= 1e9 ? (bytes / 1e9).toFixed(1) + ' GB' : Math.round(bytes / 1e6) + ' MB'; }
  function relLabels(c) { return Release.describe({ title: c.name || '', attributes: (c.result && c.result.attributes) || {} }); }
  function candStatus(t, c) {
    if (c === t.current) return 'Playing';
    if (c.state === 'bad') return 'Couldn\'t play' + (c.why ? ': ' + c.why.replace(/^mediastorm /, '') : '');
    if (c.state === 'p7') return 'Dolby Vision profile 7, avoided';
    if (c.state === 'ok') return 'Ready, ranked lower';
    if (c.state === 'pending') return 'Being checked';
    return 'Ranked lower, not needed';
  }
  // Pure: builds the panel's HTML from a session token, so it can be checked without a TV.
  function infoHtml(t) {
    var c = t && t.current;
    if (!c) return '';
    var info = c.info || {}, res = resLabel(info.height, info.width), hdr = hdrLabel(info), badge = sourceBadge(c.path);
    var html = '<h3>This release</h3>' +
      '<div class="info-row"><span>Release</span><b>' + escHtml(c.name || 'Unknown') + '</b></div>' +
      '<div class="info-row"><span>Picture</span><b>' + escHtml([res, hdr].filter(Boolean).join('  ·  ') || 'Not reported') + '</b></div>' +
      '<div class="info-row"><span>Source</span><b><b class="svc-badge svc-' + badge.cls + '">' + escHtml(badge.abbr) + '</b> ' + escHtml(sourceWhat(c.path)) + '</b></div>' +
      (c.fileSize ? '<div class="info-row"><span>Size</span><b>' + escHtml(fmtGB(c.fileSize)) + '</b></div>' : '');
    var list = t.candidates || [];
    if (list.length > 1) {
      var is4k = function (x) { return relLabels(x).main.indexOf('4K') !== -1; };
      var fourK = list.filter(is4k), playing4k = res === '2160p' || is4k(c);
      html += '<h3 class="next">Lined up by mediastorm: ' + list.length + (fourK.length ? ', ' + fourK.length + ' in 4K' : ', none in 4K') + '</h3>';
      if (fourK.length && !playing4k) {
        html += '<div class="info-note warn">Playing ' + escHtml(res || 'a lower resolution') + ' although ' + fourK.length + ' 4K release' +
          (fourK.length === 1 ? ' was' : 's were') + ' lined up. See the list for why each wasn\'t used.</div>';
      }
      html += '<ul class="info-list">' + list.slice(0, 8).map(function (x) {
        var b = serviceBadge(x), d = relLabels(x);
        return '<li' + (x === c ? ' class="now"' : '') + '><b class="svc-badge svc-' + b.cls + '">' + escHtml(b.abbr) + '</b>' +
          '<span>' + escHtml(d.main.join(' · ') || shortName(x.name || 'release')) + '</span><span class="st">' + escHtml(candStatus(t, x)) + '</span></li>';
      }).join('') + '</ul>';
    }
    return html;
  }
  var Info = (function () {
    var open = false;
    function close() { open = false; $('info-panel').className = ''; showOsd(); }
    function show() {
      var h = infoHtml(s);
      if (!h) return;
      $('info-panel').innerHTML = h + '<div class="info-hint">Press any button to close</div>';
      $('info-panel').className = 'on';
      open = true;
      showOsd();
    }
    function key(k) {
      if (k === KEY.PLAY || k === KEY.PLAYPAUSE) { close(); video.play(); }
      else close();
    }
    return { show: show, key: key, close: function () { if (open) close(); }, isOpen: function () { return open; } };
  })();
  var escHtml = Util.esc;

  // Player keys take priority while it's open.
  Nav.onKey(function (e) {
    var k = e.keyCode;
    var prepOn = $('prep').className === 'on';
    var playerOn = $('player').className === 'on';
    if (prepOn && (k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE)) { exit(); return true; }
    if (prepOn) return true;
    if (!playerOn) return false;
    if (upNext && upNext.during) {
      if (k === KEY.ENTER || k === KEY.PLAY) { playUpNext(); return true; }
      hideUpNext();   // anything else carries on watching the credits
      if (k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE) { showOsd(); return true; }
    } else if (upNext) {
      if (k === KEY.ENTER || k === KEY.PLAY || k === KEY.PLAYPAUSE) playUpNext();
      else if (k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE || k === KEY.STOP) exit();
      return true;
    }
    if (Info.isOpen()) { Info.key(k); return true; }
    if (Audio.isOpen()) { Audio.key(k); return true; }
    if (Cast.isOpen()) { Cast.key(k); return true; }
    if (scrub) {
      if (k === KEY.LEFT || k === KEY.RIGHT || k === KEY.RW || k === KEY.FF) { /* keep moving, below */ }
      else if (k === KEY.ENTER) { commitScrub(); return true; }
      else if (k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE || k === KEY.STOP) endScrub();   // stopping: drop the jump
      else commitScrub();
    }
    if (k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE || k === KEY.STOP) exit();
    else if (k === KEY.ENTER && skipNow && !video.paused) doSkip();   // OK presses Skip while it's showing
    else if (k === KEY.ENTER || k === KEY.PLAYPAUSE) { if (video.paused) video.play(); else video.pause(); showOsd(); }
    else if (k === KEY.PLAY) { video.play(); showOsd(); }
    else if (k === KEY.PAUSE) { video.pause(); showOsd(); }
    else if (k === KEY.LEFT) seek(-10, 10, k, e.repeat);
    else if (k === KEY.RIGHT) seek(10, 10, k, e.repeat);
    else if (k === KEY.RW) seek(-30, 30, k, e.repeat);
    else if (k === KEY.FF) seek(30, 30, k, e.repeat);
    else if (k === KEY.DOWN) Audio.open();
    else if (k === KEY.UP && s && s.cast) Cast.show();
    else if (k === KEY.INFO || k === KEY.YELLOW) Info.show();
    else showOsd();
    return true;
  });

  // Save position if the app is sent to the background or closed.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && upNext && upNext.during) hideUpNext();
    if (document.hidden && upNext) { exit(); return; }   // don't start an episode nobody's watching
    if (document.hidden && s && s.current) { video.pause(); sendProgress(s, true); }
  });

  return { start: start, stop: exit, get active() { return Boolean(s); }, infoHtml: infoHtml, rememberRelease: rememberRelease, recallRelease: recallRelease };
})();
