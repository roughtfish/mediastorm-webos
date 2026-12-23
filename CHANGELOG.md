# Changelog

What changed in each version of mediastorm for LG webOS, newest first.

## 1.20.0 (2026-12-04)

- Finding a special is smarter: apostrophes and accents no longer break a match, a single title word is searched with the show's name, a title made of the show's own words falls back to the posting date, and near misses are listed under the exact matches as "Might be it" with the reason. A search that got no answer from an indexer is now said, with Search again.
- Resuming goes back to the release you started on (kept per episode or film, on this TV), without searching again, so a special found by name still plays. If that release has gone, it searches as before and says so.
- Continue watching cards show how many episodes are left in the season you're on.
- A new Streaming Services button on the home screen, next to Genres. It opens a
  grid of services (Netflix, Disney+, Amazon Prime, Apple TV+, Paramount+,
  HBO Max, Hulu); pick one to see what's currently top of its
  chart, as Top 10 Movies and Top 10 Shows rows. Uses the same Top 10 lists as the
  mediastorm web app, fetched through mediastorm.
- Server settings on the "Who's watching?" screen, to change the server
  address or trailer page without signing out first. Changing the server
  signs the TV out so you can sign in to the new one.
- A Reviews button on film and series pages. It shows QR codes for the title's IMDb reviews, Rotten Tomatoes, Metacritic and (for films) Letterboxd; scan one with your phone to read the reviews there. IMDb and Letterboxd go straight to the title; Rotten Tomatoes and Metacritic open a search.
- Playback: press Info (or Yellow) for a panel on what's playing (release name, picture, source, size) and the other releases mediastorm lined up. If 4K releases were lined up but a lower resolution is playing, it says so and why each 4K one wasn't used.
- Choose release: the header now counts the 4K releases (and how many your settings would use), and 4K releases are tagged in gold.
- Streaming Services: each service also shows what's popular on it in the UK and what came out in the last month, as extra rows under the Top 10s. These need a mediastorm server that supports TMDB discover lists; if yours doesn't, the rows are just left out. Hulu isn't available in the UK, so it keeps only its Top 10s.
- Fixed "Couldn't change that: watchedSet is not defined" when marking a
  film as watched or unwatched. The change itself went through, but the error
  showed and the ✓ didn't refresh.
- Fixed the "In <collection>" row on a film's page failing to draw for films that belong to a collection.
- A trailer page address typed without https:// now has it added, instead of failing with error 6.
- Series posters (your watchlist, streaming service rows) now show a small number for how many episodes you have left, but only on shows you've started and not finished. It appears when mediastorm has the count to hand.
- Fixed widescreen 4K films being labelled 1080p (in the Info panel and the "Found it" line). The resolution now goes by the picture's width, not its height, so a 3840-wide film with the black bars cropped off reads as 2160p.

## 1.19.2 (2026-11-27)

- Fixed the prep screen's title running into the status text underneath it
  for a long title (a tidied local/seedbox file name can run much longer
  than a release title usually does and wrap to two lines).
- The OSD's end-of-video clock time now keeps advancing while paused,
  instead of freezing at whatever it showed the instant you paused.
- The OSD now shows resolution alongside HDR (previously HDR only), and
  the same color-coded provider chip from the prep screen's attempt list,
  covering Plex/Jellyfin/library sources too.
- The home screen's placeholder tile for local/library items (no poster)
  now clamps its title to 3 lines, so a long tidied file name can no
  longer grow tall enough to run into the play icon above it.

## 1.19.1 (2026-11-26)

- The screen shown while mediastorm finds a release to play now has the
  title's own backdrop art behind it and a spinning loading ring, instead
  of a plain blue screen with a pulsing dot.
- When more than one release is being weighed, the prep screen names which
  one's being checked, shows a running attempt log (ticked off, crossed
  out, or still queued as each is checked), and flashes "Found it" with
  the resolution/HDR before cutting to playback. Each attempt is tagged
  with a compact color-coded chip for its actual provider (TorBox,
  Real-Debrid, AllDebrid, Premiumize, Debrid-Link, or Usenet), read once
  it's resolved rather than just "Debrid".
- Fixed the attempt list carrying over the previous episode's releases
  into the next one's prep screen.
- The player's on-screen time display now also shows the actual clock
  time playback will finish (e.g. "1:00:00 / 2:00:00 · Ends 23:08"),
  updating live while seeking.

## 1.17.0 (2026-11-14)

- Declared the app's required Access Control Group (ACG), which LG now
  needs for every Luna API call an app makes, optional on webOS TV 26 and
  mandatory from webOS TV 27. The only such call in the app is launching
  the TV's own YouTube app as a fallback when a trailer can't play
  embedded, which needs `application.launcher`; `requiredACG` in
  appinfo.json now lists it instead of being empty.

## 1.16.3 (2026-11-14)

- Reverted seek preview thumbnails. Tracked the feature all the way through
  to a real cause: mediastorm's own thumbnail generation calls into its own
  internal streaming endpoint and gets a 5XX error back, every time, for at
  least this content. Confirmed entirely on mediastorm's side, so nothing
  left to fix here; the app is back to how it played before.

## 1.15.0 (2026-11-14)

- Search results now put recent titles first. mediastorm's own ranking
  doesn't factor in release date, so a near-exact older match could
  outrank a new release; results are now reordered to float anything from
  the last couple of years to the top, without otherwise disturbing
  mediastorm's own ordering.

## 1.14.2 (2026-10-20)

- The library row's refresh button now uses a proper curled-arrow icon,
  drawn as an SVG for a crisp, consistent look, rather than a text
  character that depends on the TV's own font support.

## 1.14.1 (2026-10-20)

- A refresh button next to a library row's title (Evo Downloads, or any
  other mediastorm library source), for picking up something added since
  the app was opened without restarting it. Refreshes just that row, the
  rest of the home screen stays exactly as it was.

## 1.14.0 (2026-10-20)

- A proper splash screen: webOS now shows the app's own background colour
  and the bolt mark the instant it's launched, rather than a blank screen
  until the page itself has loaded. This is a genuine platform feature
  (`splashBackground`/`splashColor` in appinfo.json), shown natively before
  any of the app's own code has even started running, so it covers the one
  gap nothing in the app itself ever could.

## 1.13.11 (2026-10-20)

- Removed What's new auto-showing on update. After several attempts at
  tracking down why it kept flashing and vanishing on a real device, each
  fix closing off one genuine possibility without being the actual cause,
  it's been dropped rather than keep guessing. The button on the profile
  screen stays, since that's worked correctly throughout.

## 1.13.8 (2026-10-20)

- Fixed What's new showing nothing (or showing then vanishing) for real this
  time: it's checked from two places, once the app's version is known and
  once home finishes loading, since either can genuinely happen first on a
  real device, and both were regularly firing close enough together that
  the second one found the first's own answer already on record and
  reported nothing to show, undoing it. It's now decided once, ever, per
  app launch, no matter how many times or where it's asked from.

## 1.13.5 (2026-10-20)

- Fixed What's new auto-closing almost instantly. The previous fix was the
  wrong mechanism: this one's a stray or still-held OK press landing on the
  auto-focused Close button the moment it appears and activating it, a
  known class of problem the app already guards against everywhere else a
  new screen appears, just not here yet. It now gets that same guard.

## 1.13.4 (2026-10-20)

- Fixed What's new flashing up then disappearing: the home screen can
  quietly refresh itself in the background shortly after it loads, the AI
  picks row finishing late is a common cause, and that refresh was
  rebuilding home's own navigation underneath the box, cutting it loose
  even though it hadn't actually been closed. The background refresh now
  waits until nothing like that is open before redrawing.

## 1.13.3 (2026-10-20)

- Fixed What's new not appearing on the update that introduced it: the
  tracking it relies on had nothing recorded yet for anyone updating into
  that release, so it silently treated every existing install like a fresh
  one. An already-signed-in install is now itself taken as a sign this isn't
  someone's first run. Only matters for this one update; from here on it
  tracks normally.

## 1.13.2 (2026-10-20)

- What's new now opens by itself, once, the first time the home screen
  loads after the app's been updated, rather than only being a button to
  go find on the profile screen. Still there as a button too, for looking
  back at it later. Doesn't show anything on a fresh install, since there's
  nothing "new" to someone who just installed it.

## 1.13.1 (2026-10-20)

- A What's new box, opened from the version line on the profile screen,
  showing the last several releases' own notes, newest first. Kept inside
  the app itself rather than read from GitHub, since release notes aren't
  guaranteed to be there.

## 1.13.0 (2026-10-20)

- A trailer page address can now be entered on the sign-in screen itself,
  the same as the server address, rather than only being set at build time
  in config.js. Leave it blank and trailers open in the TV's YouTube app as
  before; fill it in once and it's remembered on that TV from then on, same
  as everything else on that screen. This means a release build can ship
  with no default baked in at all, since anyone who wants the in-app player
  can just type their own address in, without needing to build the app
  themselves.

## 1.12.10 (2026-10-20)

- The screensaver now requests the same sized backdrop everything else in
  the app uses, rather than the full original picture, so cycling through
  images during idle time pulls less data each time.

## 1.12.9 (2026-10-20)

- Fixed a visible stall opening a film or series page, image loading from
  the top with a pause partway through. It was the one image in the whole
  app that skipped the usual sizing step and loaded whatever the backend
  happened to supply, often the full original picture, sometimes several MB,
  rather than a size suited to the screen.

## 1.12.8 (2026-10-20)

- The previous fix for trailers giving up mid-ad wasn't enough on its own:
  it only kept waiting when the page actually heard something, and multiple
  ads back to back can go completely silent the whole way through, with no
  signal at all until the real trailer starts. The trailer page now checks
  in with the app every couple of seconds on its own, rather than only
  speaking up when something changes, so the app has something to hear
  through however many ads play.

## 1.12.7 (2026-10-20)

- Fixed trailers giving up part-way through a pre-roll ad and showing "This
  trailer won't play here", interrupting what would have played fine. The
  old 12-second timer didn't allow for an ad running first, and an ad
  doesn't always trigger the same "now playing" signal the trailer itself
  does. It now waits for a real stretch of silence from the page instead of
  a single fixed window, so any activity, ad included, keeps it going.

## 1.12.6 (2026-10-20)

- Trailers no longer default to the project's own GitHub Pages hosting when
  `trailerPage` isn't set in `config.js`. Without it configured, the Trailer
  button now offers the TV's YouTube app straight away, the same offer a
  failed embed already gave, rather than quietly depending on hosting the
  person building the app hasn't set up themselves. The README and
  `config.js` both now say plainly that it needs setting for the in-app
  player to work.

## 1.12.5 (2026-10-20)

- Fixed a confusing update notice: mediastorm can flag a new build published
  under the same version number, which showed as "mediastorm 1.5.0 is
  available" even with 1.5.0 already installed. It now says "a newer build
  of mediastorm 1.5.0 is available" when that's the case, and a later
  same-version build still gets its own notice rather than being missed.

## 1.12.4 (2026-10-20)

- Fixed very long titles not being handled well. On the home screen, a long
  title could push the year and type down far enough to overlap the row
  below it; poster cards with no image showed a vertically-centred block of
  text that, once too tall for the card, got clipped at both ends, losing
  the very start of the title with no sign anything was cut off. Both now
  stop cleanly after a few lines with an ellipsis, and the card text starts
  from the title's own beginning rather than a random middle slice.

## 1.12.3 (2026-10-20)

- Fixed the screensaver being too zoomed in on some images. It had an extra
  10% built into the frame on top of the normal pan and zoom, and titles
  with no real backdrop were showing their poster cropped to fill the whole
  screen; both are fixed, and poster-only titles are left out of the
  rotation now rather than shown stretched.

## 1.12.2 (2026-10-20)

- A nicer card for library items that have no real thumbnail (a plain local
  folder, for instance): a muted colour, steady per file, with a play glyph
  and the title along the bottom, instead of plain text on a flat panel. Also
  stops asking mediastorm for artwork on sources that can never have any,
  so there's no wasted request first.

## 1.12.1 (2026-10-20)

- About this release now shows what's actually playing: the video's codec,
  resolution, frame rate and bitrate, and the same for whichever audio track
  is currently selected.

## 1.12.0 (2026-10-20)

- A screensaver: leave the home screen idle for a minute and a half, and the
  background slowly cycles through your watchlist and recently added
  titles, panning and crossfading between them. Any key press ends it and
  returns to the home screen exactly as it was.

## 1.11.6 (2026-10-20)

- Fixed the progress bar briefly showing the previous episode's position
  when a new one starts. It now clears straight away, before the new episode
  has even loaded, rather than holding the old fill until the first update.

## 1.11.5 (2026-10-20)

- Continue watching cards now open straight on the right episode, the same
  as New episodes cards, instead of just opening the series page.

## 1.11.4 (2026-10-20)

- Fixed local ("Other"-type) library rows never showing, like a plain folder
  mediastorm hasn't title-matched. mediastorm doesn't fill in that library's
  item count the normal way, and the app was only checking that count.

## 1.11.3 (2026-10-15)

- Fixed library thumbnails never loading: the address the app built for them
  was missing `/api` from the path, so every request was a 404. It's a plain
  URL mistake on my part, not anything to do with Plex or mediastorm.

## 1.11.2 (2026-10-15)

- Library rows show only the newest 20, with a "See all" tile when there are
  more. It opens the whole library as a scrolling grid, loading more as you
  go, so a growing collection stays reachable.

## 1.11.1 (2026-10-15)

- Library cards (Plex and Jellyfin sources) now show a thumbnail, from
  Plex/Jellyfin's own per-item image rather than a TMDB match, so it's safe
  to show even for content mediastorm can't identify. Falls back to the
  tidied title, as before, if there isn't one.

## 1.11.0 (2026-10-14)

- Library rows on the home screen: mediastorm's own folders and connected
  sources (Plex, Jellyfin, and the like) each get a row, newest first, below
  Top 10. Since these don't have real posters or titles, cards show a tidied
  version of the file name. Playing one goes straight to the file mediastorm
  already knows about, with no release search, and uses the normal player
  (seeking, subtitles, resume and progress all work as usual). The name
  tidying is best-effort; tell me if any look odd and I'll refine it.

## 1.10.2 (2026-10-14)

- Top 10 today is two rows on the home screen: Top 10 films and Top 10
  series.

## 1.10.1 (2026-10-13)

- Genre pages show the selected title's name, year, description and
  backdrop across the top, like the home screen, with the posters below.

## 1.10.0 (2026-10-13)

- Genres: a Genres button next to Search on the home screen opens film and
  series genres; each shows its popular titles, loading more as you scroll.

## 1.9.2 (2026-10-13)

- Episodes that haven't aired say so. Their cards read "Airs Thu 16 Oct"
  (dimmed), the Play button shows when the next one is due, and pressing one
  says it's not out yet, with Search anyway for an early release, instead of
  a failed search.

## 1.9.1 (2026-10-13)

- Code tidy-up, with no change to how the app works: helpers used by both the
  player and the rest of the app now live once, in `js/util.js`; a leftover
  unused function is gone; and `app.js` and `player.js` start with a list of
  their sections.

## 1.9.0 (2026-10-13)

- Recent searches on the Search screen: your last six searches that found
  something, as one-press buttons (AI ones marked ✦). Each profile has its
  own; hold OK on one to remove it, or use Clear.
- Typing after an AI search starts a new search instead of adding to the
  end of the last one.

## 1.8.3 (2026-10-13)

- Removed the fallback to mediastorm's server-side credits detection, which
  is no longer used. Up next uses the file's chapters and IntroDB/SkipDB,
  and otherwise appears when the episode ends.

## 1.8.2 (2026-10-13)

- Remove from Continue watching moved into the ⋯ menu on film and series
  pages, so the row of buttons no longer runs off the edge of the screen.
  Holding OK on a Continue watching card still works too.

## 1.8.1 (2026-10-12)

- Part-watched episodes show their progress bar again: mediastorm stores
  episode IDs in lower case, and the app was only looking for upper case.
- The series Play button says "Resume S1 E3 from 12m" when the next episode is
  part-watched, like films do.

## 1.8.0 (2026-10-12)

- The app's version, and the server's, show on the sign-in and profile
  screens.
- Once a day the app checks for newer versions of mediastorm (using
  mediastorm's own update check) and of this app (its GitHub releases), and
  says so once per new version.

## Trailer page update (2026-10-12)

- Trailers play without YouTube's captions. (Only `docs/trailer.html`
  changed; no new app build needed.)

## 1.7.7 (2026-10-12)

- About this release and the release picker show your preferred terms in
  plain words ("Atmos, HDR, DV or DoVi") instead of the raw patterns, and
  lines that didn't affect the ranking are greyed out.

## 1.7.6 (2026-10-12)

- The Skip intro button just says "Skip intro", without the OK hint.

## 1.7.5 (2026-10-12)

- Fixed episodes not resuming where you left off when mediastorm held the
  place under the show's other ID (TVDB versus TMDB). The app now looks
  under each of the show's IDs, then in the full progress list.

## 1.7.4 (2026-10-12)

- Up and down move to the nearest row. Up from an episode no longer skips the
  Play button for the More button, and down from the buttons goes to the
  season you're looking at.

## 1.7.3 (2026-10-12)

- Watched episodes now show as watched even when mediastorm's per-show
  summary misses them: the series page also checks mediastorm's full watched
  list, and works out the next episode from it.

## 1.7.2 (2026-10-12)

- Fixed watched episodes not showing as watched on some shows. mediastorm can
  file a show's history under its TVDB or its TMDB ID depending on where it
  was played from; the app now looks under every ID the show has, and sends
  them all when you watch, so the two stay linked.

## 1.7.1 (2026-10-11)

- Watched films show it: ✓ Watched on the film's page, and a ✓ on its poster
  wherever films appear (home rows, More like this, collections, person
  pages and search).

## 1.7.0 (2026-10-11)

- Fixed shows appearing as "Ted Lasso • S04E02 – Curiouser and Curiouser!".
  Some apps store a show's name with the episode tacked on; the app now uses
  the show's real name on its page and in the watchlist, and repairs a
  watchlist entry saved with the long name when you open the show.

## 1.6.9 (2026-10-11)

- Episodes that haven't aired yet can't be marked watched, on their own or as
  part of Watched up to here or a whole season.

## 1.6.8 (2026-10-11)

- Unwatched from here, on a watched episode: unmarks it and everything after
  it, later seasons included, for rewatching from a point.

## 1.6.7 (2026-10-11)

- Watched up to here also marks every earlier season, not just the earlier
  episodes of the same season.

## 1.6.6 (2026-10-11)

- If a trailer won't play in the app, it asks before opening the YouTube app,
  instead of opening it straight away.
- The trailer page asks YouTube for the highest quality it will give.
  (Re-upload `docs/trailer.html`.)

## 1.6.5 (2026-10-11)

- Trailers play inside the app again. YouTube refuses embedded videos that
  don't come from a website ("Error 153"), so the app now shows a small
  trailer page hosted on GitHub Pages, which holds the YouTube player. The
  YouTube app is still the fallback.

## 1.6.4 (2026-10-11)

- Test build, to find out why trailers wouldn't play in the app (YouTube's
  Error 153).

## 1.6.3 (2026-10-11)

- The Trailer button now appears. mediastorm doesn't include trailers in a
  title's details, so the app asks for them separately.

## 1.6.2 (2026-10-11)

- Holding OK no longer carries on into the screen it opens. Holding it on a
  New episodes card used to open the series and then play an episode.

## 1.6.1 (2026-10-11)

- New episodes and Coming soon show watchlist shows, plus shows from your
  watch history only while they're in Continue watching. A show you've
  removed from Continue watching, or dropped long ago, no longer appears.

## 1.6.0 (2026-10-11)

- Why a release was chosen. The release picker shows what each release was
  ranked for, from mediastorm's scoring. About this release, in the player's
  Down menu, shows where the playing release sat in mediastorm's ranking,
  why any ranked above it were skipped, and mediastorm's full breakdown.

## 1.5.1 (2026-10-11)

- The background takes a subtle tint from the colours of the focused title's
  backdrop, fading between them, on the home screen and on film and series
  pages.

## 1.5.0 (2026-10-11)

- More like this: similar films or series at the bottom of each page.
- Mark as watched: hold OK on an episode to mark it, everything up to it, or
  its season, watched or unwatched. The ⋯ button on a page does the same for
  the season in view, or for a film.
- Holding OK on a New episodes or Coming soon card no longer offers to remove
  it from Continue watching.

## 1.4.0 (2026-10-11)

- + Watchlist on film and series pages, to add or remove a title from your
  mediastorm watchlist.
- New episodes and Coming soon rows on the home screen, for shows on your
  watchlist or that you've watched, and upcoming films on your watchlist.

## 1.3.0 (2026-10-11)

- Skip intro and Skip recap: a button appears during an episode's intro or
  "previously on" recap, and OK jumps past it. It uses the file's chapters or
  IntroDB/SkipDB, so it appears when either knows the episode.

## 1.2.2 (2026-10-11)

- Fewer false alarms from the "this release is a picture" check. A cover
  picture inside a real video no longer counts, and an empty or failed check
  is retried once and then left to the TV, instead of rejecting the release.
  Only definite pictures are marked bad in mediastorm.

## 1.2.1 (2026-10-11)

- Ratings on film and series pages: IMDb, Rotten Tomatoes (critics and
  audience), Metacritic and Letterboxd, with their logos, plus the age
  rating, runtime and genres. The scores come through mediastorm from
  MDBList, so they need an MDBList API key set up in mediastorm.

## 1.2.0 (2026-10-11)

- Trailers: a Trailer button on film and series pages plays the trailer in
  YouTube's embedded player inside the app (OK pauses, left and right skip
  10 seconds, Back closes). If YouTube won't play it there, it opens in the
  TV's YouTube app instead.

## 1.1.9 (2026-10-11)

- Streams through your server now show in mediastorm's Active Streams panel
  with their title, episode and poster, instead of "Unknown".

## 1.1.8 (2026-10-11)

- Searches for specials go two at a time and stop once the special is found,
  so indexers aren't hit with a burst. Search again retries in one press if
  a search comes back empty.

## 1.1.7 (2026-10-11)

- Specials are also searched by their own words alone (like "rikki neave"),
  which finds releases numbered differently from TVDB. Only the right part of
  a two-part special is shown.

## 1.1.6 (2026-10-11)

- Specials: name and date searches no longer turn into a search of the whole
  series. The list shows only releases that name the special, with Show them
  anyway for the rest.

## 1.1.5 (2026-10-11)

- If something won't play, a box explains why and offers Choose release,
  instead of red text squeezed into the page.
- The buttons under a title stay on one line.
- Specials can be searched by their name and air date as well as S00Exx.

## 1.1.4 (2026-10-11)

- Film pages show the cast and collection on screen, under the Play buttons.
  Film descriptions are cut to 4 lines (More shows the rest), and long titles
  shrink to keep a full row in view.

## 1.1.3 (2026-10-11)

- Fixed the cast row dropping the page back down when moving along it.
- Small layout tidy-ups on series and person pages.

## 1.1.2 (2026-10-11)

- Long descriptions (films, series and episodes) get a More button that shows
  the full text.
- A "Cast and more" hint on series pages shows there's more below the
  episodes.

## 1.1.1 (2026-10-11)

- A Home button at the top of film, series and person pages.

## 1.1.0 (2026-10-11)

- Cast rows on film and series pages, and a page for each person with a short
  bio and everything else they've been in.
- Press Up while watching to pause and see the cast; picking someone saves
  your place.
- Films in a collection (like the Matrix films) list the others.

## 1.0.0 (2026-10-11)

- Speak and Ask AI moved to the top of the search keyboard, with Speak
  selected when Search opens.
- AI picks on the home screen are split into films and series.

## 0.9.9 (2026-10-11)

- Voice search without the keyboard: press Speak and talk into the remote.
  Falls back to LG's keyboard on TVs without speech recognition.

## 0.9.8 (2026-10-11)

- Test build, to check whether the TV offers speech recognition (it does).

## 0.9.7 (2026-10-11)

- Holding OK on a Continue watching card now works with the way LG remotes
  report a held button.

## 0.9.6 (2026-10-11)

- Remove titles from Continue watching: hold OK on the card, or use the
  button on its page.

## 0.9.5 (2026-10-11)

- Speak searches titles, and asks the AI only if no title matches. Ask AI
  sends the same words to the AI.

## 0.9.4 (2026-10-11)

- Voice search through LG's keyboard closes the keyboard and searches by
  itself; Enter no longer reopens it.

## 0.9.3 (2026-10-11)

- Images are requested at the size they're shown, for faster loading and
  smoother scrolling.

## 0.9.2 (2026-10-11)

- Less lag after stopping playback: the page stays in place behind the player
  and only the watch details update.

## 0.9.1 (2026-10-11)

- AI picks retry sooner if a request is dropped.

## 0.9.0 (2026-10-11)

- AI picks row on the home screen, from mediastorm's AI provider.

## 0.8.6 (2026-10-11)

- Up next always starts the next episode from the beginning.

## 0.8.5 (2026-10-11)

- Up next finds the credits from the file's own chapters, and works with
  older mediastorm servers for the IntroDB/SkipDB lookup.

## 0.8.2 to 0.8.4 (2026-10-10)

- Up next: the next episode is offered when the credits start.
- Seeking with left and right: a marker shows where you'll land, quick taps
  make bigger steps, and a long press jumps 2 minutes where the TV holds back
  repeated presses.

## 0.8.0

- First public release.
