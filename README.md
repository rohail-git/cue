# Cue — Watch · Read · Play

Cue is a private, mobile-first media journal and progress tracker for **Shows & Movies**, **Books, Manga & Comics**, and **Video Games**.

**Live App:** [cue-three-theta.vercel.app](https://cue-three-theta.vercel.app)

---

## Core Architecture: Atomic Units & Smart Containers

Cue separates media tracking into two layers so you never double-log progress:

- **Atomic Units (The Bricks):** Single TV/anime episodes, comic issues, book/manga chapters, movies, and game story chapters/missions.
- **Smart Containers (The Buckets):** Linear containers (TV seasons, manga volumes, game campaigns) and overlapping relational containers (Comic TPBs, Hardcovers, Omnibuses, Compendiums, Movie Collections, and custom Reading Orders/Events).
- **Automatic Bi-Directional Sync & Auto-Populated Containers:** Logging individual comic issues (`#1–6`) automatically advances and checks off any TPBs or Omnibuses containing those issues — and checking off a collected edition retroactively marks its underlying issues read across your library. Loading an Omnibus or collected edition matches exact Fandom collection metadata & official cover art, immediately auto-populates its constituent parent series right inside **Synced Smart Containers** in **Advanced** detail view (rendered with clean frameless hairline rows ranked by relevance, shared-issue coverage, and series popularity, plus a collapsible *"Additional containers & series"* overflow toggle for large multi-series editions), and reconciles previewed series progress with stored atomic read units.
- **Catch-Up Prompt Sheet:** Marking a non-adjacent episode, chapter, or issue prompts to catch up all skipped prior atoms (with a per-title *"Never ask"* toggle).
- **Finished Date Timeline Sync & Multi-Run History:** Edit finished dates at every level — individual atoms (episodes, comic issues, book/manga chapters, game chapters), TV seasons, full titles, and collections/series/custom lists — with automatic cross-container issue date sync and multi-run history (`completedRuns`) reflected directly in **Your Days**, **16-Week Pulse**, **When You Engage**, and **Hall of Fame**.
- **Automatic Rating Rollups with Manual Override (`Episodes → Season → Show`):** Rating individual episodes rolls up cleanly into each season (`Auto avg`) and across to parent shows, overlapping comic containers, and custom/curated collections — and rating whole seasons manually or mixing per-season and per-episode ratings computes a balanced per-season hierarchy without double-counting or dropping ratings, while preserving manual overrides at both the Season and Show levels with one-tap reset to average.
- **Resilient Multi-API Adapters & Offline Queueing:** All external providers are normalized into unified Cue schemas with `Promise.allSettled` fault isolation, strict timeouts across client & serverless calls (`src/utils/safeFetch.ts`), per-host `429` backoff, and an **Offline ISBN Queue** (`pendingIsbnScans`) that saves shelf scans offline and auto-syncs when online.

---

## Key Features

- **Cue Queue (`Up Next`), Pill-Filtered Scroll-Up History & Universal Search:** Unfinished released episodes, chapters, comic issues, and active games in one clean queue — automatically filtering out unreleased TBA or future solicitations while preserving dateless classic shows, paired with a deduplicated 5-item scroll-up recent history feed that dynamically filters by the active pill across **Cue**, **Watch** (`Shows | Anime | Movies`), **Read** (`Novels | Manga | Comics`), and **Play** (`Playing | Backlog | Completed | Dropped`, plus `Owned`/`Wishlist` sub-filters), plus URL-hashed browser history synchronization and side-scrollable **Search** filters across **`All | Watch | Read | Play | Cast | Creators`** (searching TMDB actors/directors/showrunners, AniList staff, Open Library authors, IGDB game studios, and local library credits alongside preserved Search scroll & results across Back navigation).
- **Cue Mind (`Continue` & `Discover`):** Contextual taste engine hidden cleanly behind Journal onboarding until you have logged at least 5 entries, helping you either resume momentum (`Smart`, `Quick`, `Deep`, `Finish`) or discover trending runs and series.
- **Watch (Shows, Anime & Movies):** Separate first-class filters (`All | Shows | Anime | Movies`), badges, and dedicated **Trending Anime** Discover rail powered by TMDB multi-season TV data (keeping all seasons & episodes inside one show card), **Season Detail Sheets** with TMDB/TVMaze seasonal posters (with fullscreen cover zoom), custom season titles, air dates, synopses, per-season progress & finished dates, dedicated per-season ratings, and season-scoped Journal notes (plus automatic background backfill for cached shows), automatic Japanese-animation detection, non-destructive library migration, and 1-tap `TV Show / Anime` reclassification inside `ShowDetailView` and `Fix info & episodes`, plus episode stills, per-episode ratings, rewatches, "Where to watch" providers, and subtle Blu-ray / 4K / DVD collection tracking.
- **Read (Novels, Manga, Comics & Omnibuses):** Open Library + **Apple Books** fast parallel novel search (filtering study guides & summary spam), MangaDex, MangaUpdates, AniList, Google Books, and cross-publisher comic issue hydration covering **Marvel, DC, Image, Dark Horse Comics, IDW Publishing, BOOM! Studios**, optional universal **Comic Vine** (`COMICVINE_API_KEY`), live **MangaUpdates + MangaDex chapter count resolution** for ongoing series, **Official Manga Volumes** (`api/manga-volumes.ts`: default Simple manga view ordered **`Volumes` | `Grouped` | `All`** with official volume detail sheets, chapter ranges, English titles, US release dates, ISBNs, and American covers from Apple Books US / MangaDex EN → JP fallback), **run-scoped comic edition discovery & guardrails** (strict series-prefix matching, run-era publication year gate, single-issue & Absolute Universe disambiguation, creator cross-checking, auto-pruning stale cached editions, and 1-tap edition hiding), rich atom detail sheets with fullscreen cover zoom across all comic issues, manga volumes/chapters, novel chapters, show episodes, and game chapters/missions, user-assisted **"Fix info & count"** tools (including a pasteable **Issues collected** manifest resolver that fetches real issue lists & covers), live camera **ISBN Barcode Scanner** with **edition-ISBN deduplication** (detecting matching series/editions already in your library with a 1-tap *"Switch to edition (keeps progress)"* prompt, duplicate comic merge notice, curated ISBN reverse lookup, Wikipedia ISBN reprint wikitable lookup, distributor-to-publisher cleanup, and format-aware estimates), custom indie comic run creator, and subtle **Collecting** (`Owned` / `Wishlist` tracking at single-issue, edition, and book/series levels with variant/shelf notes and cross-container atomic sync).
- **Play (Games):** IGDB & Steam-backed game library with automatic Steam/IGDB enrichment for imported stubs (`api/igdb.ts?action=enrich`), story chapter/mission tracking, storefront/platform ownership tracking (`Steam`, `Epic Games`, `GOG`, `Itch.io`, physical consoles), one-tap **Suggest chapters & missions** (via curated catalog, Wikipedia/web lookup, or Google AI Mode copy-and-paste parser), and **"Fix info & art"** for auto-matching or editing covers, developers, overviews, and chapters.
- **Simple & Advanced Detail Modes:** Switch seamlessly between distraction-free quick logging (with a **Grouped / All** toggle for long chapter/issue lists), clickable **Cast → Creators** uniform 3:4 portrait card rails in both Simple & Advanced detail views across Watch, Read, and Play (backed by TMDB actor/director portraits, AniList anime/manga staff portraits, Fandom comic creator portraits, IGDB studio logos, and Wikipedia/Open Library enrichment — linking entities like *Christian Bale*, *Darwyn Cooke*, *Jonathan Hickman*, or *FromSoftware* to a frameless **Entity Works** view ordered **Newest → Oldest** with live library matching), and a completely frameless, hairline-separated **Advanced** layout with deep per-unit stats, finished-date editing, ratings histograms, timelines, synced smart containers, and detailed collection logs (format, purchase date, price, live `$/min` / `$/page` / `$/hr`, owner, includes, and notes).
- **Journal, Analytics, Recent Entries, History & Dedicated Library:** Unified Journal with customizable uploaded or URL **profile picture & cover banner**, a single top-aligned **Recent Entries** activity rail across Watch, Read, and Play linked to a dedicated full **Library** page (`All | Watch | Read | Play` tabs with status/collection filters and bulk actions), **History** page (deduplicated container-level timeline across Watch, Read, and Play ordered chronologically from recently finished to earlier entries with numeric date grouping, `Finished only` toggle, domain pills, multi-field search across titles/creators/notes/dates, sort options, and list/grid modes), and a frameless hairline-separated **Advanced** analytics dashboard featuring 16-Week Pulse (`Logs` / `Time`), Your Days 16x7 activity grid, When You Engage matrix, Hall of Fame records, backlog time forecast, Taste DNA, an Advanced **My Collection** ledger with inline add/edit support across Watch, Read, and Play, and a **Year-in-Review / 2026 Wrapped** generator with PNG card export.
- **Event Reading Orders & Bulk Edit:** Chronological issue-level comic Reading Orders (e.g., *House of X / Powers of X*, *Secret Wars (2015)*, *Annihilation*) with reordering and live atomic sync, plus multi-select **Bulk Edit** across Watch, Read, and Play.
- **Smart Safe Import, Canonical ID Deduplication & Two-Phase Hydration:** Export human-readable **Library CSV**, **Comics CSV**, **Finished Log TXT**, or lossless Cue JSON backups; safely import **Trakt full `.zip` exports** (preserving canonical TMDB/IMDb/TVDB IDs, exact watched episodes, season ratings, and episode ratings), **MyAnimeList Anime & Manga `.xml.gz`** archives (multi-season anime container consolidation + batched AniList MAL ID enrichment), **IMDb CSVs** (`tt...` → TMDB `/find` resolution and parent show `TV Episode` attachment), **Goodreads CSVs** (consolidating English & Japanese manga volume runs into unified manga series containers, grouping single comic issues, cleaning Excel-escaped ISBN13s, and saving reviews/notes), **Letterboxd CSVs**, **League of Comic Geeks CSVs**, **Cue backups**, and **plain-text / Google Calendar `.txt` finished logs**. Cross-provider **Canonical Library Identity Matching** prevents Search duplicates and upgrades imported stubs **in-place** Just-in-Time when opened (or via a pausable **Priority Background Hydration Queue** for active/recent titles), alongside persistent **Undo Recent Import** rollback and optional no-account cloud sync.

---

## Serverless API Routes (`api/`)

| File | Purpose |
| --- | --- |
| `api/tmdb.ts` | TMDB proxy for shows, `/find` IMDb → TMDB resolution, live AniList → TMDB multi-season `trending-anime` resolver, movies, trending rails, and watch providers |
| `api/igdb.ts` | IGDB / Twitch game search, discovery feeds, and IGDB + Steam stub enrichment (`action=enrich`) |
| `api/trending-games.ts` | Trending & recent game discovery feed |
| `api/comic-series.ts` | Comic series, Dark Horse / IDW / BOOM! / Fandom / optional Comic Vine runs, omnibuses & single issues |
| `api/manga-chapters.ts` | Live MangaUpdates + MangaDex chapter count & publication status resolver for ongoing manga |
| `api/manga-volumes.ts` | Official manga volumes, chapter ranges, US release dates & Apple Books US / MangaDex covers |
| `api/game-chapters.ts` | Story chapter & mission lookup and web suggestion parser |
| `api/imdb-resolve.ts` | Batched IMDb title ID resolution for GDPR/CSV imports |
| `api/sync.ts` | No-account pairing-code cloud state sync |
| `api/health.ts` | Upstream API connectivity & latency check (surfaced in Settings) |

---

## Development

```bash
npm install
npm run dev
npm run build
```

Production builds run `tsc -b && vite build` and deploy to Vercel (`vercel --prod --yes`).
