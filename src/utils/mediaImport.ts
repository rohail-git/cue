import type {
  CueStoreState,
  GameItem,
  GamePlatform,
  Movie,
  PendingReadImportSync,
  PendingShowImportSync,
  ReadItem,
  Show,
} from '../types';
import { lookupKnownGameChapters } from './gameChapters';
import {
  canonicalComicSeriesBaseKey,
  canonicalImportReadKey,
  extractCleanIsbn,
  extractExplicitComicVolNumber,
  findMatchingGameId,
  findMatchingMovieId,
  findMatchingReadId,
  findMatchingShowId,
  inferComicEditionFromTitle,
  normalizeImportTitle,
} from './libraryIdentity';

export {
  canonicalComicSeriesBaseKey,
  canonicalImportReadKey,
  extractCleanIsbn,
  extractExplicitComicVolNumber,
  inferComicEditionFromTitle,
  normalizeImportTitle,
};

export type ImportSourceType =
  | 'imdb-ratings'
  | 'imdb-account-export'
  | 'imdb-watchlist'
  | 'imdb-list'
  | 'letterboxd'
  | 'goodreads'
  | 'comic-geeks-csv'
  | 'cue-library-csv'
  | 'trakt-tvtime-json'
  | 'trakt-zip'
  | 'mal-anime-xml'
  | 'mal-manga-xml'
  | 'text-finished-log'
  | 'cue-backup'
  | 'unknown';

export type ImportConflictPolicy = 'skip_existing' | 'merge_missing';

export interface ResolvedImdbTitle {
  id: string;
  title: string;
  qid?: string;
  q?: string;
  year?: number;
  posterUrl?: string;
  cast?: string;
}

export interface ImportCandidate {
  tempId: string;
  kind: 'show' | 'movie' | 'read' | 'game';
  domain: 'watch' | 'read' | 'play';
  mediaType: 'tv' | 'anime' | 'movie' | 'novel' | 'manga' | 'comic' | 'game';
  title: string;
  year: number;
  externalConst?: string;
  tmdbId?: number;
  tvdbId?: number;
  imdbId?: string;
  malId?: number;
  anilistId?: number;
  url?: string;
  posterUrl?: string;
  genres: string[];
  creator?: string;
  runtime?: number;
  communityRating?: number;
  userRating?: number; // 1..5 scale
  completed: boolean;
  inProgress?: boolean;
  readStatus?: 'reading' | 'want_to_read' | 'finished';
  totalUnits?: number;
  dateStr?: string;
  extraRuns?: Array<{ finishedAt: string; note?: string; rating?: number }>;
  seasonDates?: Record<number, string>;
  platformHint?: GamePlatform;
  overview?: string;
  importNote?: string;
  pendingShowSync?: PendingShowImportSync;
  pendingReadSync?: PendingReadImportSync;
  mergedSourceCount?: number;
  needsResolution?: boolean;
  rowNumber?: number;
  existingId?: string;
  existingTitle?: string;
}

export interface SkippedImportRow {
  rowNumber: number;
  title: string;
  reason: string;
}

export interface ParsedImportBatch {
  source: ImportSourceType;
  sourceLabel: string;
  candidates: ImportCandidate[];
  skipped: SkippedImportRow[];
  needsIdResolution?: boolean;
  cueBackupState?: CueStoreState;
  error?: string;
}

export interface PreparedImportEntry {
  candidate: ImportCandidate;
  selected: boolean;
  show?: Show;
  movie?: Movie;
  read?: ReadItem;
  game?: GameItem;
}

function slugifyImportId(prefix: string, title: string, externalId?: string): string {
  if (externalId) {
    const cleanExt = externalId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (cleanExt) return `${prefix}-${cleanExt}`;
  }
  const base = normalizeImportTitle(title).replace(/\s+/g, '-').slice(0, 48) || 'item';
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  }
  return `${prefix}-${base}-${hash.toString(36).slice(0, 5)}`;
}
export { slugifyImportId };

/** RFC-4180 compliant CSV parser handling UTF-8 BOM, quoted commas, escaped quotes, and CRLF/LF. */
export function parseCsvRows(input: string): string[][] {
  const clean = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];

    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

function buildHeaderIndex(headerRow: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  headerRow.forEach((h, idx) => {
    const key = h.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (key && map[key] === undefined) {
      map[key] = idx;
    }
  });
  return map;
}

function cell(row: string[], headers: Record<string, number>, ...keys: string[]): string {
  for (const k of keys) {
    const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
    const idx = headers[norm];
    if (idx !== undefined && idx < row.length) {
      return row[idx].trim();
    }
  }
  return '';
}

function parseYear(raw: string, fallback = 2024): number {
  const m = raw.match(/\b(19\d\d|20\d\d)\b/);
  return m ? Number(m[1]) : fallback;
}

function parseRatingTenToFive(raw: string): number | undefined {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Math.max(1, Math.min(5, Math.round(num / 2)));
}

function parseStarRatingFive(raw: string): number | undefined {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Math.max(1, Math.min(5, Math.round(num)));
}

const KNOWN_ANIME_HINTS = [
  'anime',
  'attack on titan',
  'demon slayer',
  'one punch man',
  'one-punch man',
  'jujutsu kaisen',
  'chainsaw man',
  'death note',
  'vinland saga',
  'solo leveling',
  'cowboy bebop',
  'fullmetal alchemist',
  'hunter x hunter',
  'mob psycho',
  'naruto',
  'one piece',
  'bleach',
  'frieren',
  'dandadan',
  'steins;gate',
  'neon genesis evangelion',
  'ramparts of ice',
  'spy x family',
  'dragon ball',
];

export function classifyImdbRow(
  rawTitleType: string,
  title: string,
  genres: string[]
): { kind: ImportCandidate['kind']; mediaType: ImportCandidate['mediaType'] } | { skipReason: string } {
  const t = rawTitleType.toLowerCase().replace(/[^a-z]/g, '');
  if (t === 'tvepisode' || t === 'podcastepisode' || t === 'episode') {
    return { skipReason: 'Individual episode row — import parent series instead' };
  }
  if (t === 'podcastseries') {
    return { skipReason: 'Podcast series is not currently tracked' };
  }
  if (t === 'videogame' || t === 'game') {
    return { kind: 'game', mediaType: 'game' };
  }
  if (t === 'tvseries' || t === 'tvminiseries' || t === 'miniseries' || t === 'tvshort' || t === 'tvanimation') {
    const hay = `${title} ${genres.join(' ')}`.toLowerCase();
    const hasAnim = genres.length === 0 || genres.some((g) => g.toLowerCase() === 'animation');
    const looksAnime =
      genres.some((g) => g.toLowerCase() === 'anime') ||
      (hasAnim && KNOWN_ANIME_HINTS.some((kw) => hay.includes(kw)));
    return { kind: 'show', mediaType: looksAnime ? 'anime' : 'tv' };
  }
  if (
    !t ||
    t === 'movie' ||
    t === 'feature' ||
    t === 'tvmovie' ||
    t === 'short' ||
    t === 'video' ||
    t === 'tvspecial'
  ) {
    return { kind: 'movie', mediaType: 'movie' };
  }
  return { skipReason: `Unsupported IMDb title type (${rawTitleType})` };
}

function parseImdbAccountExportCsv(
  rows: string[][],
  headers: Record<string, number>,
  fileName = ''
): ParsedImportBatch {
  const skipped: SkippedImportRow[] = [];
  const byId = new Map<string, ImportCandidate>();
  const hasRatingCol = headers['rating'] !== undefined || headers['yourrating'] !== undefined;
  const isWatchlist = fileName.toLowerCase().includes('watchlist');

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const rawId = cell(r, headers, 'Title ID', 'Const').toLowerCase();
    if (!rawId) continue;

    if (!/^tt\d{5,12}$/.test(rawId)) {
      skipped.push({
        rowNumber: i + 1,
        title: rawId,
        reason: 'Not a valid IMDb title ID (expected tt...)',
      });
      continue;
    }

    const ratingRaw = cell(r, headers, 'Rating', 'Your Rating');
    const userRating = parseRatingTenToFive(ratingRaw);
    const dateStr = cell(r, headers, 'Last Modified Date', 'Date Rated', 'Created') || undefined;

    const existing = byId.get(rawId);
    if (existing) {
      const existingDate = existing.dateStr || '';
      const nextDate = dateStr || '';
      if (nextDate > existingDate || (!existing.userRating && userRating)) {
        byId.set(rawId, {
          ...existing,
          userRating: userRating ?? existing.userRating,
          dateStr: nextDate || existing.dateStr,
        });
      }
      continue;
    }

    byId.set(rawId, {
      tempId: `imdb-${rawId}`,
      kind: 'movie',
      domain: 'watch',
      mediaType: 'movie',
      title: rawId,
      year: parseYear(dateStr || '', 2024),
      externalConst: rawId,
      imdbId: rawId,
      url: `https://www.imdb.com/title/${rawId}/`,
      genres: [],
      userRating,
      completed: isWatchlist ? false : Boolean(userRating || hasRatingCol),
      dateStr,
      needsResolution: true,
      rowNumber: i + 1,
    });
  }

  const candidates = Array.from(byId.values()).sort((a, b) =>
    (b.dateStr || '').localeCompare(a.dateStr || '')
  );

  if (candidates.length === 0 && skipped.length === 0) {
    return {
      source: 'unknown',
      sourceLabel: 'IMDb Account Export',
      candidates: [],
      skipped: [],
      error: 'No IMDb Title IDs (tt...) found in this CSV.',
    };
  }

  return {
    source: 'imdb-account-export',
    sourceLabel: 'IMDb Account Export (IDs)',
    candidates,
    skipped,
    needsIdResolution: candidates.length > 0,
  };
}

export function applyResolvedImdbBatch(
  batch: ParsedImportBatch,
  resolvedMap: Record<string, ResolvedImdbTitle | null>
): ParsedImportBatch {
  const nextCandidates: ImportCandidate[] = [];
  const nextSkipped = [...batch.skipped];

  for (const c of batch.candidates) {
    if (!c.needsResolution || !c.externalConst) {
      nextCandidates.push(c);
      continue;
    }

    const id = c.externalConst.toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(resolvedMap, id)) {
      nextCandidates.push(c);
      continue;
    }

    const info = resolvedMap[id];
    if (!info || !info.title) {
      nextSkipped.push({
        rowNumber: c.rowNumber || 0,
        title: id,
        reason: 'Title ID not found on IMDb',
      });
      continue;
    }

    const classified = classifyImdbRow(info.qid || info.q || '', info.title, []);
    if ('skipReason' in classified) {
      nextSkipped.push({
        rowNumber: c.rowNumber || 0,
        title: `${info.title} (${id})`,
        reason: classified.skipReason,
      });
      continue;
    }

    nextCandidates.push({
      ...c,
      imdbId: id,
      title: info.title,
      year: info.year || c.year,
      kind: classified.kind,
      domain: classified.kind === 'game' ? 'play' : 'watch',
      mediaType: classified.mediaType,
      posterUrl: info.posterUrl || '',
      creator: info.cast || c.creator,
      genres: [
        classified.mediaType === 'anime'
          ? 'Anime'
          : classified.kind === 'game'
            ? 'Video Game'
            : classified.kind === 'show'
              ? 'Series'
              : 'Feature Film',
      ],
      needsResolution: false,
    });
  }

  const stillPending = nextCandidates.some((c) => Boolean(c.needsResolution));
  return {
    ...batch,
    sourceLabel: stillPending ? 'IMDb Account Export (IDs)' : 'IMDb Account Export',
    candidates: nextCandidates,
    skipped: nextSkipped,
    needsIdResolution: stillPending,
  };
}

function parseImdbCsv(rows: string[][], headers: Record<string, number>, fileName = ''): ParsedImportBatch {
  const hasYourRating = headers['yourrating'] !== undefined || headers['daterated'] !== undefined;
  const isWatchlistFile = fileName.toLowerCase().includes('watchlist');
  const hasPosition = headers['position'] !== undefined;
  const source: ImportSourceType = hasYourRating
    ? 'imdb-ratings'
    : isWatchlistFile
      ? 'imdb-watchlist'
      : hasPosition
        ? 'imdb-list'
        : 'imdb-watchlist';
  const sourceLabel =
    source === 'imdb-ratings'
      ? 'IMDb Ratings CSV'
      : source === 'imdb-list'
        ? 'IMDb List CSV'
        : 'IMDb Watchlist CSV';

  const candidates: ImportCandidate[] = [];
  const skipped: SkippedImportRow[] = [];
  const seen = new Set<string>();
  const episodeRows: Array<{
    rowNumber: number;
    imdbId: string;
    fullTitle: string;
    parentTitleHint: string;
    epTitle: string;
    rating?: number;
    dateStr?: string;
  }> = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const title = cell(r, headers, 'Title', 'Original Title');
    if (!title) continue;

    const rawType = cell(r, headers, 'Title Type');
    const normType = rawType.toLowerCase().replace(/[^a-z]/g, '');
    const imdbId = cell(r, headers, 'Const').toLowerCase();
    const yourRating = parseRatingTenToFive(cell(r, headers, 'Your Rating'));
    const dateRated = cell(r, headers, 'Date Rated');

    if (normType === 'tvepisode' || normType === 'episode') {
      const colonIdx = title.indexOf(':');
      const parentTitleHint = colonIdx > 0 ? title.slice(0, colonIdx).trim() : '';
      const epTitle = colonIdx > 0 ? title.slice(colonIdx + 1).trim() : title;
      if (imdbId) {
        episodeRows.push({
          rowNumber: i + 1,
          imdbId,
          fullTitle: title,
          parentTitleHint,
          epTitle,
          rating: yourRating,
          dateStr: dateRated || cell(r, headers, 'Release Date', 'Created') || undefined,
        });
      } else {
        skipped.push({
          rowNumber: i + 1,
          title,
          reason: 'Individual episode row — missing IMDb ID',
        });
      }
      continue;
    }

    const genresRaw = cell(r, headers, 'Genres');
    const genres = genresRaw
      ? genresRaw.split(',').map((g) => g.trim()).filter(Boolean)
      : [];

    const classified = classifyImdbRow(rawType, title, genres);
    if ('skipReason' in classified) {
      skipped.push({ rowNumber: i + 1, title, reason: classified.skipReason });
      continue;
    }

    const dedupeKey = imdbId || `${classified.kind}:${normalizeImportTitle(title)}`;
    if (seen.has(dedupeKey)) {
      skipped.push({ rowNumber: i + 1, title, reason: 'Duplicate row inside CSV' });
      continue;
    }
    seen.add(dedupeKey);

    const imdbRating = Number(cell(r, headers, 'IMDb Rating')) || undefined;
    const runtime = Number(cell(r, headers, 'Runtime (mins)')) || undefined;
    const year = parseYear(cell(r, headers, 'Year', 'Release Date'));
    const directors = cell(r, headers, 'Directors');
    const desc = cell(r, headers, 'Description');

    const completed = Boolean(yourRating || dateRated || (hasYourRating && !isWatchlistFile));
    const domain = classified.kind === 'game' ? 'play' : 'watch';

    candidates.push({
      tempId: imdbId ? `imdb-${imdbId}` : `imp-${i}-${normalizeImportTitle(title).slice(0, 16)}`,
      kind: classified.kind,
      domain,
      mediaType: classified.mediaType,
      title,
      year,
      externalConst: imdbId || undefined,
      imdbId: /^tt\d{5,12}$/i.test(imdbId) ? imdbId : undefined,
      url: cell(r, headers, 'URL') || undefined,
      genres: genres.length > 0 ? genres.slice(0, 3) : [classified.kind === 'game' ? 'Video Game' : 'Drama'],
      creator: directors || undefined,
      runtime,
      communityRating: imdbRating,
      userRating: yourRating,
      completed,
      dateStr: dateRated || cell(r, headers, 'Release Date', 'Created') || undefined,
      overview: desc || undefined,
    });
  }

  // Attach IMDb TV Episode rows to matching parent Show candidates in the same CSV
  if (episodeRows.length > 0) {
    const showByNorm = new Map<string, ImportCandidate>();
    for (const c of candidates) {
      if (c.kind === 'show') {
        const k = normalizeImportTitle(c.title);
        if (k && !showByNorm.has(k)) showByNorm.set(k, c);
      }
    }
    for (const ep of episodeRows) {
      const parentNorm = normalizeImportTitle(ep.parentTitleHint);
      let targetShow = parentNorm ? showByNorm.get(parentNorm) : undefined;
      if (!targetShow && parentNorm) {
        for (const [k, cand] of showByNorm.entries()) {
          if (parentNorm.startsWith(k) || k.startsWith(parentNorm)) {
            targetShow = cand;
            break;
          }
        }
      }
      if (targetShow) {
        if (!targetShow.pendingShowSync) targetShow.pendingShowSync = {};
        if (!targetShow.pendingShowSync.pendingImdbEpisodes) {
          targetShow.pendingShowSync.pendingImdbEpisodes = [];
        }
        targetShow.pendingShowSync.pendingImdbEpisodes.push({
          imdbId: ep.imdbId,
          title: ep.epTitle,
          rating: ep.rating,
          dateStr: ep.dateStr,
        });
        targetShow.mergedSourceCount = (targetShow.mergedSourceCount || 1) + 1;
      } else {
        skipped.push({
          rowNumber: ep.rowNumber,
          title: ep.fullTitle,
          reason: 'Episode row (parent series not found in CSV)',
        });
      }
    }
  }

  return { source, sourceLabel, candidates, skipped };
}

function parseLetterboxdCsv(rows: string[][], headers: Record<string, number>, fileName = ''): ParsedImportBatch {
  const isWatchlist = fileName.toLowerCase().includes('watchlist');
  const candidates: ImportCandidate[] = [];
  const skipped: SkippedImportRow[] = [];
  const seen = new Set<string>();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const title = cell(r, headers, 'Name', 'Title');
    if (!title) continue;
    const year = parseYear(cell(r, headers, 'Year'));
    const key = `${normalizeImportTitle(title)}::${year}`;
    if (seen.has(key)) {
      skipped.push({ rowNumber: i + 1, title, reason: 'Duplicate row inside CSV' });
      continue;
    }
    seen.add(key);

    const rating = parseStarRatingFive(cell(r, headers, 'Rating'));
    const watchedDate = cell(r, headers, 'Watched Date', 'Date');
    const completed = !isWatchlist && (Boolean(rating || watchedDate) || !fileName.toLowerCase().includes('watchlist'));

    candidates.push({
      tempId: `lb-${i}-${normalizeImportTitle(title).slice(0, 16)}`,
      kind: 'movie',
      domain: 'watch',
      mediaType: 'movie',
      title,
      year,
      url: cell(r, headers, 'Letterboxd URI', 'URL') || undefined,
      genres: ['Feature Film'],
      userRating: rating,
      completed,
      dateStr: watchedDate || undefined,
    });
  }

  return {
    source: 'letterboxd',
    sourceLabel: 'Letterboxd CSV',
    candidates,
    skipped,
  };
}

const MANGA_PUBLISHERS = [
  'viz',
  'shueisha',
  '集英社',
  'kodansha',
  '講談社',
  'shogakukan',
  '小学館',
  'yen press',
  'seven seas',
  'square enix',
  'tokyopop',
  'del rey manga',
  'dark horse manga',
  'panini manga',
  'sublime',
  'denpa',
  'udon',
  'hakusensha',
  '白泉社',
  'kadokawa',
  '角川',
  'akita shoten',
  '秋田書店',
  'futabasha',
  'one peace books',
  'ghost ship',
  'vertical comics',
  'glenat',
  'kurokawa',
];

const MANGA_SERIES_AND_CREATORS = [
  'dragon ball',
  'one piece',
  'naruto',
  'boruto',
  'bleach',
  'berserk',
  'vagabond',
  'vinland saga',
  'chainsaw man',
  'jujutsu kaisen',
  'demon slayer',
  'attack on titan',
  'my hero academia',
  'death note',
  'hunter x hunter',
  'fullmetal alchemist',
  'tokyo ghoul',
  '20th century boys',
  'akira',
  'one-punch man',
  'one punch man',
  'frieren',
  'dandadan',
  'spy x family',
  'solo leveling',
  'slam dunk',
  'haikyu',
  'blue lock',
  'sakamoto days',
  'kagurabachi',
  'jojo',
  'mob psycho',
  'neon genesis evangelion',
  'sailor moon',
  'akira toriyama',
  'eiichiro oda',
  'kentaro miura',
  'naoki urasawa',
  'takehiko inoue',
  'tatsuki fujimoto',
  'gege akutami',
  'hajime isayama',
  'masashi kishimoto',
  'tite kubo',
  'hiromu arakawa',
  'junji ito',
  'katsuhiro otomo',
  'kohei horikoshi',
  'koyoharu gotouge',
  'toyotaro',
];

const COMIC_PUBLISHERS = [
  'marvel',
  'dc comics',
  'dc black label',
  'vertigo',
  'wildstorm',
  'image comics',
  'dark horse',
  'idw',
  'boom! studios',
  'boom studios',
  'valiant',
  'dynamite',
  'oni press',
  'archie',
  'titan comics',
  'top cow',
  'skybound',
  'aftershock',
  'fantagraphics',
  'drawn & quarterly',
  'first second',
  'humanoids',
  'zenescope',
  'panini',
  '2000 ad',
  'rebellion',
  'black mask',
  'awa studios',
  'dstlry',
  'mad cave',
  'ghost machine',
  'icon comics',
  'max comics',
  'milestone',
  'young animal',
  'avatar press',
  'crossgen',
  'vault comics',
  'scout comics',
  'bad idea',
  'magnetic press',
  'abrams comicarts',
];

const COMIC_FRANCHISE_KEYWORDS = [
  'avengers',
  'x-men',
  'uncanny x',
  'astonishing x',
  'new x-men',
  'all-new x',
  'house of x',
  'powers of x',
  'x-force',
  'x-factor',
  'wolverine',
  'spider-man',
  'spiderman',
  'spider-gwen',
  'spider-verse',
  'venom',
  'carnage',
  'daredevil',
  'punisher',
  'hawkeye',
  'hulk',
  'she-hulk',
  'skaar',
  'iron man',
  'captain america',
  'thor:',
  'the mighty thor',
  'loki:',
  'fantastic four',
  'silver surfer',
  'doctor strange',
  'black panther',
  'black widow',
  'moon knight',
  'deadpool',
  'ant-man',
  'guardians of the galaxy',
  'ms. marvel',
  'captain marvel',
  'jessica jones',
  'luke cage',
  'iron fist',
  'ghost rider',
  'scarlet witch',
  'eternals',
  'inhumans',
  'runaways',
  'young avengers',
  'thunderbolts',
  'secret wars',
  'civil war',
  'infinity gauntlet',
  'infinity war',
  'dark reign',
  'annihilation',
  'house of m',
  'planet hulk',
  'world war hulk',
  'old man logan',
  'patsy walker',
  'hellcat',
  'gwenpool',
  'miles morales',
  'batman',
  'superman',
  'wonder woman',
  'justice league',
  'green lantern',
  'the flash',
  'flash:',
  'aquaman',
  'nightwing',
  'batgirl',
  'batwoman',
  'supergirl',
  'teen titans',
  'suicide squad',
  'harley quinn',
  'joker',
  'catwoman',
  'green arrow',
  'hellblazer',
  'swamp thing',
  'watchmen',
  'injustice',
  'kingdom come',
  'crisis on infinite earths',
  'final crisis',
  'infinite crisis',
  'dark nights',
  'flashpoint',
  'blackest night',
  'all-star superman',
  'doom patrol',
  'transmetropolitan',
  'preacher',
  'fables',
  'y: the last man',
  'invincible',
  'walking dead',
  'monstress',
  'spawn',
  'hellboy',
  'sin city',
  'scott pilgrim',
  'east of west',
  'descender',
  'paper girls',
  'black science',
  'deadly class',
  'something is killing the children',
  'power rangers',
  'mighty morphin',
  'teenage mutant ninja turtles',
  'tmnt',
  'grimm fairy tales',
  'hack/slash',
  'kick-ass',
  'the boys',
  'umbrella academy',
  'locke & key',
  'dark phoenix',
  'days of future past',
  'winter soldier',
  'galactus',
  'thanos',
  'ultron',
  'doctor doom',
  'magneto',
  'elektra',
  'ultimates',
  'ultimate spider',
  'ultimate x-men',
  'marvels',
  'marvel 1602',
  'marvel zombies',
];

const COMIC_CREATORS = [
  'jonathan hickman',
  'matt fraction',
  'brian michael bendis',
  'ed brubaker',
  'chris claremont',
  'al ewing',
  'mark millar',
  'jeph loeb',
  'tom king',
  'tom taylor',
  'peter j. tomasi',
  'greg pak',
  'jeff parker',
  'paul jenkins',
  'jed mackay',
  'kathryn immonen',
  'stuart immonen',
  'marjorie m. liu',
  'marjorie liu',
  'tini howard',
  'kyle higgins',
  'melissa flores',
  'joe brusha',
  'geoff johns',
  'grant morrison',
  'scott snyder',
  'alan moore',
  'frank miller',
  'robert kirkman',
  'brian k. vaughan',
  'chip zdarsky',
  'donny cates',
  'garth ennis',
  'warren ellis',
  'mark waid',
  'jason aaron',
  'kieron gillen',
  'kelly thompson',
  'dan slott',
  'stan lee',
  'jack kirby',
  'jim starlin',
  'walt simonson',
  'peter david',
  'kurt busiek',
  'alex ross',
  'jim lee',
  'todd mcfarlane',
  'mike mignola',
  'jeff lemire',
  'rick remender',
  'joshua williamson',
  'james tynion',
  'ram v',
  'gail simone',
  'kelly sue deconnick',
  'g. willow wilson',
  'saladin ahmed',
  'charles soule',
  'nick spencer',
  'gerry duggan',
  'benjamin percy',
  'ryan north',
  'daniel warren johnson',
  'sean murphy',
  'greg rucka',
  'paul dini',
  "dennis o'neil",
  'marv wolfman',
  'george perez',
  'john byrne',
  'roy thomas',
  'roger stern',
  'j.m. dematteis',
  'david michelinie',
  'fabian nicieza',
  'joe kelly',
  'zeb wells',
  'christopher priest',
  'cullen bunn',
  'dennis hopeless',
  'eve l. ewing',
  'declan shalvey',
  'si spurrier',
  'mike carey',
  'craig kyle',
  'christopher yost',
  'darwyn cooke',
  'tim sale',
  'david aja',
  'steve mcniven',
  'esad ribic',
  'pepe larraz',
  'ryan stegman',
];

function normalizeFoldLower(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function stripImportHtml(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyReadFormat(input: {
  title: string;
  author?: string;
  additionalAuthors?: string;
  publisher?: string;
  binding?: string;
  bookshelves?: string;
  exclusiveShelf?: string;
  genres?: string[];
}): 'comic' | 'manga' | 'novel' {
  const titleNorm = normalizeFoldLower(input.title || '');
  const titleNoParens = titleNorm.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const pubNorm = normalizeFoldLower(input.publisher || '');
  const creatorNorm = normalizeFoldLower(
    [input.author, input.additionalAuthors].filter(Boolean).join(' ')
  );
  const shelfAndBind = normalizeFoldLower(
    [input.bookshelves, input.exclusiveShelf, input.binding, ...(input.genres || [])]
      .filter(Boolean)
      .join(' ')
  );

  // 1. Explicit shelf / binding / genre tags
  if (/\b(manga|tankobon|manhwa|manhua|shonen|seinen|shojo|shoujo|webtoon)\b/.test(shelfAndBind)) {
    return 'manga';
  }
  if (
    /\b(comics?|graphic[\s-]?novels?|trade paperback|tpb|floppies|bande dessinee)\b/.test(
      shelfAndBind
    )
  ) {
    return 'comic';
  }

  // 2. Manga publishers, Japanese script titles, or known manga series/mangaka
  const hasCjk = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(
    `${input.title || ''} ${input.publisher || ''} ${input.author || ''}`
  );
  if (
    hasCjk ||
    MANGA_PUBLISHERS.some((p) => pubNorm.includes(p)) ||
    /\bmanga\b/.test(pubNorm) ||
    MANGA_SERIES_AND_CREATORS.some((k) => titleNorm.includes(k) || creatorNorm.includes(k))
  ) {
    return 'manga';
  }

  // 3. Comic publishers
  const isExactDcOrImagePub = pubNorm === 'dc' || pubNorm === 'image' || /\bdc\s+comics?\b/.test(pubNorm);
  if (
    isExactDcOrImagePub ||
    COMIC_PUBLISHERS.some((p) => pubNorm.includes(p)) ||
    /\bcomics?\b/.test(pubNorm)
  ) {
    return 'comic';
  }

  // 4. Comic single-issue numbering outside parens (e.g. "Superman: Rebirth (2016) #1")
  if (/(?:^|\s)#\d{1,4}\b/.test(titleNoParens)) {
    return 'comic';
  }

  // 5. Collected comic format keywords, comic franchises, or curated comic-only writers
  if (
    /\b(omnibus|complete collection|epic collection|masterworks|dc compact|absolute edition|trade paperback|tpb|graphic novel)\b/.test(
      titleNorm
    ) ||
    COMIC_FRANCHISE_KEYWORDS.some((kw) => titleNorm.includes(kw)) ||
    COMIC_CREATORS.some((cr) => creatorNorm.includes(cr))
  ) {
    return 'comic';
  }

  return 'novel';
}

function extractMangaSeriesAndVolume(rawTitle: string): { seriesTitle: string; volumeNumber?: number } {
  // Japanese Goodreads pattern: "ドラゴンボール超 20 [Dragon Ball Super 20: ...]"
  const jpBracketMatch = rawTitle.match(/\[([^\]]+)\]\s*$/);
  const working = jpBracketMatch ? jpBracketMatch[1].trim() : rawTitle.trim();

  // Strip parenthetical series marker like "(Dragon Ball Super, #1)" -> "#1" handled below
  const cleanedSeriesTag = working
    .replace(/\(([^)]*#\d+[^)]*)\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Pattern 1: "Title, Vol. 1: Subtitle" or "Title Vol 20 - Subtitle" or "Title Deluxe Volume 3"
  const volMatch = cleanedSeriesTag.match(
    /^(.*?)(?:,\s*|\s+[-–—]\s*|\s+)(?:(?:deluxe|collector'?s|omnibus|3-in-1)\s+)?(?:vol(?:ume)?\.?|v\.)\s*(\d+)(?:\s*[:\-–—].*)?$/i
  );
  if (volMatch && volMatch[1].trim().length >= 2) {
    return {
      seriesTitle: volMatch[1].replace(/[,\-–—:\s]+$/g, '').trim(),
      volumeNumber: Number(volMatch[2]),
    };
  }

  // Pattern 2: "Dragon Ball Super 20: ..." or "Dragon Ball Super 20" (trailing standalone volume int <= 200)
  const numColonMatch = cleanedSeriesTag.match(/^(.*?)\s+(\d{1,3})(?:\s*[:\-–—].*)$/);
  if (numColonMatch && numColonMatch[1].trim().length >= 2) {
    const n = Number(numColonMatch[2]);
    if (n >= 0 && n <= 200) {
      return {
        seriesTitle: numColonMatch[1].replace(/[,\-–—:\s]+$/g, '').trim(),
        volumeNumber: n,
      };
    }
  }

  // Pattern 3: bare trailing number inside JP bracketed titles or CSV, e.g. "Dragon Ball Super 18"
  if (jpBracketMatch) {
    const bareNum = cleanedSeriesTag.match(/^(.*?)\s+(\d{1,3})$/);
    if (bareNum && bareNum[1].trim().length >= 2) {
      return {
        seriesTitle: bareNum[1].trim(),
        volumeNumber: Number(bareNum[2]),
      };
    }
  }

  // Pattern 4: explicit hash in raw title ("Series Name, #12")
  const hashMatch = working.match(/^(.*?)(?:,\s*|\s+)#(\d+)(?:\s*[:\-–—)\]]|$)/);
  if (hashMatch && hashMatch[1].trim().length >= 2) {
    return {
      seriesTitle: hashMatch[1].replace(/[(\[,\-–—:\s]+$/g, '').trim(),
      volumeNumber: Number(hashMatch[2]),
    };
  }

  const noVol = working.replace(/\s*\([^)]*#\d+[^)]*\)\s*$/, '').trim() || working;
  return { seriesTitle: noVol };
}

function extractSingleComicIssueSeries(
  rawTitle: string
): { seriesTitle: string; issueNumber: number } | null {
  if (
    /\b(?:omnibus|compendium|tpb|tp|hardcover|hc|trade\s+paperback|deluxe|absolute|compact\s+comics|complete\s+collection|epic\s+collection|box\s+set|vol(?:ume)?\.?\s*\d+)\b/i.test(
      rawTitle
    )
  ) {
    return null;
  }
  const m = rawTitle.match(/^(.+?)\s+#(\d+)(?:\b|\s|$)/);
  if (!m) return null;
  const issueNum = Number(m[2]);
  if (!Number.isFinite(issueNum) || issueNum < 0) return null;
  return {
    seriesTitle: m[1].trim(),
    issueNumber: issueNum,
  };
}

function parseGoodreadsCsv(rows: string[][], headers: Record<string, number>): ParsedImportBatch {
  const candidates: ImportCandidate[] = [];
  const skipped: SkippedImportRow[] = [];
  const seenNonGrouped = new Set<string>();

  interface GoodreadsRowItem {
    rowNumber: number;
    rawTitle: string;
    cleanTitle: string;
    author: string;
    publisher: string;
    isbn: string;
    pages: number;
    year: number;
    myRating?: number;
    readStatus: 'reading' | 'want_to_read' | 'finished';
    mediaType: 'novel' | 'manga' | 'comic';
    dateStr?: string;
    note?: string;
  }

  const parsedRows: GoodreadsRowItem[] = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const rawTitle = cell(r, headers, 'Title');
    if (!rawTitle) continue;
    const cleanTitle = rawTitle.replace(/\s*\([^)]*#\d+[^)]*\)\s*$/, '').trim() || rawTitle;

    const author = cell(r, headers, 'Author', 'Author l-f').replace(/\s+/g, ' ').trim();
    const additionalAuthors = cell(r, headers, 'Additional Authors').replace(/\s+/g, ' ').trim();
    const publisher = cell(r, headers, 'Publisher');
    const exclusiveShelf = cell(r, headers, 'Exclusive Shelf').toLowerCase();
    const bookshelves = cell(r, headers, 'Bookshelves', 'Bookshelves with positions').toLowerCase();
    const binding = cell(r, headers, 'Binding');
    const isbn =
      extractCleanIsbn(cell(r, headers, 'ISBN13')) || extractCleanIsbn(cell(r, headers, 'ISBN'));
    const pages = Number(cell(r, headers, 'Number of Pages')) || 320;
    const year = parseYear(cell(r, headers, 'Original Publication Year', 'Year Published'));
    const myRating = parseStarRatingFive(cell(r, headers, 'My Rating'));
    const review = stripImportHtml(cell(r, headers, 'My Review'));
    const privNotes = stripImportHtml(cell(r, headers, 'Private Notes'));
    const note = [review, privNotes].filter(Boolean).join(' — ') || undefined;

    const shelfState = exclusiveShelf || bookshelves;
    const readStatus: 'reading' | 'want_to_read' | 'finished' = shelfState.includes('currently')
      ? 'reading'
      : shelfState === 'read' || /\bread\b/.test(exclusiveShelf)
        ? 'finished'
        : 'want_to_read';

    const mediaType = classifyReadFormat({
      title: rawTitle,
      author,
      additionalAuthors,
      publisher,
      binding,
      bookshelves,
      exclusiveShelf,
    });

    parsedRows.push({
      rowNumber: i + 1,
      rawTitle,
      cleanTitle,
      author,
      publisher,
      isbn,
      pages,
      year,
      myRating,
      readStatus,
      mediaType,
      dateStr: cell(r, headers, 'Date Read', 'Date Added') || undefined,
      note,
    });
  }

  const mangaGroups = new Map<
    string,
    Array<GoodreadsRowItem & { seriesTitle: string; volumeNumber?: number }>
  >();
  const singleIssueGroups = new Map<
    string,
    Array<GoodreadsRowItem & { seriesTitle: string; issueNumber: number }>
  >();

  for (const item of parsedRows) {
    if (item.mediaType === 'manga') {
      const info = extractMangaSeriesAndVolume(item.rawTitle);
      const groupKey = normalizeImportTitle(info.seriesTitle);
      if (groupKey && (info.volumeNumber !== undefined || parsedRows.filter((p) => p.mediaType === 'manga').length > 1)) {
        const list = mangaGroups.get(groupKey) || [];
        list.push({ ...item, seriesTitle: info.seriesTitle, volumeNumber: info.volumeNumber });
        mangaGroups.set(groupKey, list);
        continue;
      }
    }

    if (item.mediaType === 'comic') {
      const single = extractSingleComicIssueSeries(item.rawTitle);
      if (single) {
        const groupKey = normalizeImportTitle(single.seriesTitle);
        if (groupKey) {
          const list = singleIssueGroups.get(groupKey) || [];
          list.push({ ...item, seriesTitle: single.seriesTitle, issueNumber: single.issueNumber });
          singleIssueGroups.set(groupKey, list);
          continue;
        }
      }
    }

    const key = item.isbn || normalizeImportTitle(item.cleanTitle);
    if (seenNonGrouped.has(key)) {
      skipped.push({ rowNumber: item.rowNumber, title: item.cleanTitle, reason: 'Duplicate row inside CSV' });
      continue;
    }
    seenNonGrouped.add(key);

    const totalUnits =
      item.mediaType === 'comic'
        ? Math.max(4, Math.min(80, Math.round(item.pages / 24)))
        : item.mediaType === 'manga'
          ? Math.max(6, Math.min(120, Math.round(item.pages / 18)))
          : Math.max(8, Math.min(120, Math.round(item.pages / 14)));

    candidates.push({
      tempId: `gr-${item.rowNumber}-${normalizeImportTitle(item.cleanTitle).slice(0, 16)}`,
      kind: 'read',
      domain: 'read',
      mediaType: item.mediaType,
      title: item.cleanTitle,
      year: item.year,
      externalConst: item.isbn || undefined,
      posterUrl: item.isbn
        ? `https://covers.openlibrary.org/b/isbn/${item.isbn}-L.jpg?default=false`
        : undefined,
      genres: [item.mediaType === 'comic' ? 'Comics' : item.mediaType === 'manga' ? 'Manga' : 'Fiction'],
      creator: item.author || 'Author',
      userRating: item.myRating,
      completed: item.readStatus === 'finished',
      inProgress: item.readStatus === 'reading',
      readStatus: item.readStatus,
      totalUnits,
      dateStr: item.dateStr,
      overview: item.publisher ? `${item.cleanTitle} · Published by ${item.publisher}.` : undefined,
      importNote: item.note,
      pendingReadSync: item.readStatus === 'finished' ? { markAllCompleted: true } : undefined,
      rowNumber: item.rowNumber,
    });
  }

  // Emit grouped Manga containers with exact completed volumes preserved
  let groupIdx = 0;
  for (const [, group] of mangaGroups.entries()) {
    groupIdx += 1;
    const sortedByVol = [...group].sort((a, b) => (a.volumeNumber ?? 999) - (b.volumeNumber ?? 999));
    const displayTitle = sortedByVol[0].seriesTitle;
    const completedVols = Array.from(
      new Set(
        sortedByVol
          .filter((g) => g.readStatus === 'finished' && typeof g.volumeNumber === 'number')
          .map((g) => g.volumeNumber!)
      )
    ).sort((a, b) => a - b);

    const anyFinished = sortedByVol.some((g) => g.readStatus === 'finished');
    const anyReading = sortedByVol.some((g) => g.readStatus === 'reading');
    const allFinished = sortedByVol.every((g) => g.readStatus === 'finished');

    // If the user logged individual volumes, treat multi-volume series with multiple read vols as 'reading' (or 'finished' if single entry marked read with no volume split)
    const readStatus: 'reading' | 'want_to_read' | 'finished' =
      group.length === 1 && sortedByVol[0].volumeNumber === undefined
        ? sortedByVol[0].readStatus
        : anyReading || (anyFinished && completedVols.length > 0)
          ? 'reading'
          : anyFinished && allFinished
            ? 'finished'
            : 'want_to_read';

    const ratings = sortedByVol.map((g) => g.myRating).filter((n): n is number => Boolean(n));
    const avgRating =
      ratings.length > 0
        ? Math.max(1, Math.min(5, Math.round(ratings.reduce((a, b) => a + b, 0) / ratings.length)))
        : undefined;
    const coverEntry = sortedByVol.find((g) => g.isbn) || sortedByVol[0];
    const latestDate = sortedByVol
      .map((g) => g.dateStr)
      .filter((d): d is string => Boolean(d))
      .sort()
      .pop();
    const notes = sortedByVol
      .map((g) => (g.note && g.volumeNumber ? `Vol. ${g.volumeNumber}: ${g.note}` : g.note))
      .filter((n): n is string => Boolean(n));

    const estimatedMaxVol = Math.max(
      completedVols.length > 0 ? Math.max(...completedVols) : 1,
      group.length
    );

    candidates.push({
      tempId: `gr-manga-${groupIdx}-${normalizeImportTitle(displayTitle).slice(0, 16)}`,
      kind: 'read',
      domain: 'read',
      mediaType: 'manga',
      title: displayTitle,
      year: Math.min(...sortedByVol.map((g) => g.year)),
      externalConst: coverEntry.isbn || undefined,
      posterUrl: coverEntry.isbn
        ? `https://covers.openlibrary.org/b/isbn/${coverEntry.isbn}-L.jpg?default=false`
        : undefined,
      genres: ['Manga'],
      creator: sortedByVol.find((g) => g.author)?.author || 'Author',
      userRating: avgRating,
      completed: readStatus === 'finished',
      inProgress: readStatus === 'reading',
      readStatus,
      totalUnits: Math.max(12, estimatedMaxVol * 10),
      dateStr: latestDate,
      overview:
        completedVols.length > 0
          ? `${displayTitle} · ${completedVols.length} volumes imported from Goodreads.`
          : sortedByVol[0].publisher
            ? `${displayTitle} · Published by ${sortedByVol[0].publisher}.`
            : undefined,
      importNote: notes.length > 0 ? notes.slice(0, 5).join(' · ') : undefined,
      pendingReadSync:
        completedVols.length > 0
          ? { completedVolumes: completedVols }
          : readStatus === 'finished'
            ? { markAllCompleted: true }
            : undefined,
      mergedSourceCount: group.length,
      rowNumber: sortedByVol[0].rowNumber,
    });
  }

  // Emit grouped single comic issue runs into unified series containers
  for (const [, group] of singleIssueGroups.entries()) {
    groupIdx += 1;
    const sorted = [...group].sort((a, b) => a.issueNumber - b.issueNumber);
    const displayTitle = sorted[0].seriesTitle;
    const completedIssues = Array.from(
      new Set(
        sorted.filter((g) => g.readStatus === 'finished' && g.issueNumber > 0).map((g) => g.issueNumber)
      )
    ).sort((a, b) => a - b);
    const anyFinished = completedIssues.length > 0;
    const anyReading = sorted.some((g) => g.readStatus === 'reading');
    const readStatus: 'reading' | 'want_to_read' | 'finished' = anyReading || anyFinished
      ? 'reading'
      : 'want_to_read';
    const ratings = sorted.map((g) => g.myRating).filter((n): n is number => Boolean(n));
    const avgRating =
      ratings.length > 0
        ? Math.max(1, Math.min(5, Math.round(ratings.reduce((a, b) => a + b, 0) / ratings.length)))
        : undefined;
    const coverEntry = sorted.find((g) => g.isbn) || sorted[0];
    const latestDate = sorted
      .map((g) => g.dateStr)
      .filter((d): d is string => Boolean(d))
      .sort()
      .pop();
    const maxIss = Math.max(6, completedIssues.length > 0 ? Math.max(...completedIssues) : sorted.length);

    candidates.push({
      tempId: `gr-comic-${groupIdx}-${normalizeImportTitle(displayTitle).slice(0, 16)}`,
      kind: 'read',
      domain: 'read',
      mediaType: 'comic',
      title: displayTitle,
      year: Math.min(...sorted.map((g) => g.year)),
      externalConst: coverEntry.isbn || undefined,
      posterUrl: coverEntry.isbn
        ? `https://covers.openlibrary.org/b/isbn/${coverEntry.isbn}-L.jpg?default=false`
        : undefined,
      genres: ['Comics'],
      creator: sorted.find((g) => g.author)?.author || sorted[0].publisher || 'Author',
      userRating: avgRating,
      completed: false,
      inProgress: readStatus === 'reading',
      readStatus,
      totalUnits: maxIss,
      dateStr: latestDate,
      overview: `${displayTitle} · ${group.length} issue(s) imported from Goodreads.`,
      pendingReadSync:
        completedIssues.length > 0 ? { completedIssueNumbers: completedIssues } : undefined,
      mergedSourceCount: group.length,
      rowNumber: sorted[0].rowNumber,
    });
  }

  return {
    source: 'goodreads',
    sourceLabel: 'Goodreads Library CSV',
    candidates,
    skipped,
  };
}

function formatEpisodeKeyCode(season: number, episode: number): string {
  return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
}

function isLikelyAnimeTitleOrGenres(title: string, genres: string[] = []): boolean {
  const hay = `${title} ${genres.join(' ')}`.toLowerCase();
  return (
    genres.some((g) => g.toLowerCase() === 'anime') ||
    KNOWN_ANIME_HINTS.some((kw) => hay.includes(kw))
  );
}

/** Parses MyAnimeList XML export (`<myanimelist>`) for Anime (grouped into multi-season shows + movies) and Manga. */
export function parseMalXml(xmlText: string): ParsedImportBatch {
  const extractBlocks = (tag: string): string[] => {
    const out: string[] = [];
    const re = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(xmlText)) !== null) {
      out.push(m[1]);
    }
    return out;
  };

  const readTag = (block: string, tag: string): string => {
    const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    if (!m) return '';
    let val = m[1].trim();
    const cdata = val.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
    if (cdata) val = cdata[1];
    return stripImportHtml(val);
  };

  const validDate = (raw: string): string | undefined => {
    if (!raw || raw.startsWith('0000')) return undefined;
    return normalizeImportDateIso(raw);
  };

  const splitAnimeBaseTitleAndSeason = (
    rawTitle: string
  ): { baseTitle: string; seasonNum?: number } => {
    let base = rawTitle.trim();
    let seasonNum: number | undefined;

    const extractSeason = (s: string): number | undefined => {
      const m =
        s.match(/\b(?:season|series)\s*(\d+)\b/i) ||
        s.match(/\b(\d+)(?:st|nd|rd|th)\s+season\b/i) ||
        s.match(/\bpart\s+(\d+)\b/i);
      if (m) return Number(m[1]);
      if (/\b(?:final|last)\s+season\b/i.test(s)) return undefined;
      const roman = s.match(/\s+(II|III|IV|V|VI)$/i);
      if (roman) {
        const map: Record<string, number> = { II: 2, III: 3, IV: 4, V: 5, VI: 6 };
        return map[roman[1].toUpperCase()];
      }
      return undefined;
    };

    seasonNum = extractSeason(base);
    base = base
      .replace(/\s*[:\-–—]\s*(?:the\s+)?(?:final|new|last)\s+season(?:\s*part\s*\d+)?$/i, '')
      .replace(/\s*\(?\b(?:season|series|part|cour)\s*\d+\)?$/i, '')
      .replace(/\s+\d+(?:st|nd|rd|th)\s+season$/i, '')
      .replace(/\s+(?:II|III|IV|V|VI)$/i, '')
      .replace(/\s+2$/i, '')
      .trim();

    return { baseTitle: base || rawTitle.trim(), seasonNum };
  };

  const animeBlocks = extractBlocks('anime');
  if (animeBlocks.length > 0) {
    interface MalAnimeParsed {
      malId: number;
      title: string;
      baseTitle: string;
      inferredSeason?: number;
      seriesType: string;
      totalEpisodes: number;
      watchedEpisodes: number;
      startDate?: string;
      finishDate?: string;
      score?: number;
      status: string;
      comments: string;
      rowNumber: number;
    }

    const parsedAnime: MalAnimeParsed[] = [];
    const candidates: ImportCandidate[] = [];
    const skipped: SkippedImportRow[] = [];

    animeBlocks.forEach((blk, idx) => {
      const malId = Number(readTag(blk, 'series_animedb_id')) || 0;
      const title = readTag(blk, 'series_title');
      if (!title) return;
      const seriesType = readTag(blk, 'series_type') || 'TV';
      const totalEpisodes = Number(readTag(blk, 'series_episodes')) || 0;
      const watchedEpisodes = Number(readTag(blk, 'my_watched_episodes')) || 0;
      const startDate = validDate(readTag(blk, 'my_start_date'));
      const finishDate = validDate(readTag(blk, 'my_finish_date'));
      const rawScore = Number(readTag(blk, 'my_score')) || 0;
      const score = rawScore > 0 ? parseRatingTenToFive(String(rawScore)) : undefined;
      const status = readTag(blk, 'my_status');
      const comments = readTag(blk, 'my_comments');

      if (seriesType.toLowerCase() === 'movie') {
        const completed = status === 'Completed' || (totalEpisodes > 0 && watchedEpisodes >= totalEpisodes);
        candidates.push({
          tempId: `mal-movie-${malId || idx}`,
          kind: 'movie',
          domain: 'watch',
          mediaType: 'movie',
          title,
          year: Number((finishDate || startDate || '').slice(0, 4)) || 2024,
          externalConst: malId ? `mal-${malId}` : undefined,
          malId: malId || undefined,
          genres: ['Anime', 'Feature Film'],
          userRating: score,
          completed,
          dateStr: finishDate || startDate,
          importNote: comments || undefined,
          overview: `${title} · MAL Anime Movie.`,
          rowNumber: idx + 1,
        });
        return;
      }

      const split = splitAnimeBaseTitleAndSeason(title);
      parsedAnime.push({
        malId,
        title,
        baseTitle: split.baseTitle,
        inferredSeason: split.seasonNum,
        seriesType,
        totalEpisodes,
        watchedEpisodes,
        startDate,
        finishDate,
        score,
        status,
        comments,
        rowNumber: idx + 1,
      });
    });

    // Group TV/ONA/OVA entries under unified multi-season base show containers
    const groups = new Map<string, MalAnimeParsed[]>();
    for (const a of parsedAnime) {
      const k = normalizeImportTitle(a.baseTitle);
      if (!k) continue;
      const list = groups.get(k) || [];
      list.push(a);
      groups.set(k, list);
    }

    let grpIdx = 0;
    for (const [, group] of groups.entries()) {
      grpIdx += 1;
      const sorted = [...group].sort((a, b) => {
        const sa = a.inferredSeason ?? (a.seriesType === 'TV' ? 1 : 99);
        const sb = b.inferredSeason ?? (b.seriesType === 'TV' ? 1 : 99);
        if (sa !== sb) return sa - sb;
        const da = a.startDate || a.finishDate || '9999';
        const db = b.startDate || b.finishDate || '9999';
        if (da !== db) return da.localeCompare(db);
        return a.malId - b.malId;
      });

      const primary = sorted[0];
      const seasonWatchedCounts: Record<number, number> = {};
      const seasonRatings: Record<number, number> = {};
      const seasonFinishedAt: Record<number, string> = {};
      const mergedMalIds: number[] = [];

      const usedSeasons = new Set<number>();
      let nextSeq = 1;
      for (const entry of sorted) {
        if (entry.malId) mergedMalIds.push(entry.malId);
        let sNum = entry.inferredSeason;
        if (!sNum || usedSeasons.has(sNum)) {
          while (usedSeasons.has(nextSeq)) nextSeq += 1;
          sNum = nextSeq;
        }
        usedSeasons.add(sNum);
        if (entry.watchedEpisodes > 0) {
          seasonWatchedCounts[sNum] = Math.max(seasonWatchedCounts[sNum] || 0, entry.watchedEpisodes);
        } else if (entry.status === 'Completed' && entry.totalEpisodes > 0) {
          seasonWatchedCounts[sNum] = Math.max(seasonWatchedCounts[sNum] || 0, entry.totalEpisodes);
        }
        if (entry.score) seasonRatings[sNum] = entry.score;
        if (entry.finishDate) seasonFinishedAt[sNum] = entry.finishDate;
      }

      const allCompleted = sorted.every((e) => e.status === 'Completed');
      const anyProgress = sorted.some(
        (e) => e.status === 'Watching' || e.status === 'Completed' || e.watchedEpisodes > 0
      );
      const scores = sorted.map((e) => e.score).filter((n): n is number => Boolean(n));
      const avgRating =
        scores.length > 0
          ? Math.max(1, Math.min(5, Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)))
          : undefined;
      const dates = sorted
        .map((e) => e.finishDate || e.startDate)
        .filter((d): d is string => Boolean(d))
        .sort();
      const notes = sorted
        .map((e) => (e.comments ? (sorted.length > 1 ? `${e.title}: ${e.comments}` : e.comments) : ''))
        .filter(Boolean);

      candidates.push({
        tempId: `mal-anime-${primary.malId || grpIdx}`,
        kind: 'show',
        domain: 'watch',
        mediaType: 'anime',
        title: primary.baseTitle,
        year: Number((dates[0] || '').slice(0, 4)) || 2024,
        externalConst: primary.malId ? `mal-${primary.malId}` : undefined,
        malId: primary.malId || undefined,
        genres: ['Anime'],
        userRating: avgRating,
        completed: allCompleted,
        inProgress: !allCompleted && anyProgress,
        dateStr: dates[dates.length - 1],
        seasonDates: Object.keys(seasonFinishedAt).length > 0 ? seasonFinishedAt : undefined,
        importNote: notes.length > 0 ? notes.slice(0, 5).join(' · ') : undefined,
        overview:
          sorted.length > 1
            ? `${primary.baseTitle} · ${sorted.length} MAL entries grouped.`
            : `${primary.baseTitle} · Imported from MyAnimeList.`,
        pendingShowSync: {
          ...(Object.keys(seasonWatchedCounts).length > 0 ? { seasonWatchedCounts } : {}),
          ...(Object.keys(seasonRatings).length > 0 ? { seasonRatings } : {}),
          ...(Object.keys(seasonFinishedAt).length > 0 ? { seasonFinishedAt } : {}),
          ...(mergedMalIds.length > 0 ? { mergedMalIds } : {}),
          ...(allCompleted ? { markAllAiredCompleted: true } : {}),
        },
        mergedSourceCount: sorted.length,
        rowNumber: primary.rowNumber,
      });
    }

    return {
      source: 'mal-anime-xml',
      sourceLabel: 'MyAnimeList Anime XML',
      candidates,
      skipped,
    };
  }

  const mangaBlocks = extractBlocks('manga');
  if (mangaBlocks.length > 0) {
    const candidates: ImportCandidate[] = [];
    const seen = new Set<string>();
    mangaBlocks.forEach((blk, idx) => {
      const malId = Number(readTag(blk, 'manga_mangadb_id')) || 0;
      const title = readTag(blk, 'manga_title');
      if (!title) return;
      const key = malId ? `mal:${malId}` : normalizeImportTitle(title);
      if (seen.has(key)) return;
      seen.add(key);

      const totalChapters = Number(readTag(blk, 'manga_chapters')) || 0;
      const readVolumes = Number(readTag(blk, 'my_read_volumes')) || 0;
      const readChapters = Number(readTag(blk, 'my_read_chapters')) || 0;
      const startDate = validDate(readTag(blk, 'my_start_date'));
      const finishDate = validDate(readTag(blk, 'my_finish_date'));
      const rawScore = Number(readTag(blk, 'my_score')) || 0;
      const score = rawScore > 0 ? parseRatingTenToFive(String(rawScore)) : undefined;
      const status = readTag(blk, 'my_status');
      const comments = readTag(blk, 'my_comments');

      const readStatus: 'reading' | 'want_to_read' | 'finished' =
        status === 'Completed'
          ? 'finished'
          : status === 'Reading' || status === 'On-Hold' || readChapters > 0 || readVolumes > 0
            ? 'reading'
            : 'want_to_read';

      candidates.push({
        tempId: `mal-manga-${malId || idx}`,
        kind: 'read',
        domain: 'read',
        mediaType: 'manga',
        title,
        year: Number((finishDate || startDate || '').slice(0, 4)) || 2024,
        externalConst: malId ? `mal-${malId}` : undefined,
        malId: malId || undefined,
        genres: ['Manga'],
        creator: 'Mangaka',
        userRating: score,
        completed: readStatus === 'finished',
        inProgress: readStatus === 'reading',
        readStatus,
        totalUnits: totalChapters > 0 ? totalChapters : undefined,
        dateStr: finishDate || startDate,
        importNote: comments || undefined,
        overview: `${title} · Imported from MyAnimeList.`,
        pendingReadSync: {
          ...(readChapters > 0 ? { completedChaptersCount: readChapters } : {}),
          ...(readVolumes > 0
            ? { completedVolumes: Array.from({ length: readVolumes }, (_, i) => i + 1) }
            : {}),
          ...(readStatus === 'finished' ? { markAllCompleted: true } : {}),
        },
        rowNumber: idx + 1,
      });
    });

    return {
      source: 'mal-manga-xml',
      sourceLabel: 'MyAnimeList Manga XML',
      candidates,
      skipped: [],
    };
  }

  return {
    source: 'unknown',
    sourceLabel: 'XML Export',
    candidates: [],
    skipped: [],
    error: 'No <anime> or <manga> entries found in this MyAnimeList XML file.',
  };
}

/** Parses an entire multi-file Trakt ZIP export archive cleanly, preserving TMDB/IMDb/TVDB IDs, episode progress & ratings. */
export function parseTraktZipArchive(files: Record<string, string>): ParsedImportBatch {
  const byBaseName = new Map<string, string>();
  for (const [fullPath, content] of Object.entries(files)) {
    const base = (fullPath.split('/').pop() || fullPath).toLowerCase();
    byBaseName.set(base, content);
  }

  interface TraktIds {
    tmdb?: number;
    imdb?: string;
    tvdb?: number;
    trakt?: number;
  }

  interface ShowAccum {
    key: string;
    title: string;
    year: number;
    tmdbId?: number;
    imdbId?: string;
    tvdbId?: number;
    airedEpisodes?: number;
    plays?: number;
    lastWatchedAt?: string;
    userRating?: number;
    inWatchlist?: boolean;
    episodeCounts: Record<string, number>;
    episodeFinishedAt: Record<string, string>;
    episodeRatings: Record<string, number>;
    seasonRatings: Record<number, number>;
  }

  interface MovieAccum {
    key: string;
    title: string;
    year: number;
    tmdbId?: number;
    imdbId?: string;
    completed: boolean;
    lastWatchedAt?: string;
    userRating?: number;
    runDates: Set<string>;
  }

  const showsMap = new Map<string, ShowAccum>();
  const moviesMap = new Map<string, MovieAccum>();

  const toIds = (raw: unknown): TraktIds => {
    if (!raw || typeof raw !== 'object') return {};
    const o = raw as Record<string, unknown>;
    return {
      tmdb: typeof o.tmdb === 'number' && o.tmdb > 0 ? o.tmdb : undefined,
      imdb: typeof o.imdb === 'string' && /^tt\d+/i.test(o.imdb) ? o.imdb.toLowerCase() : undefined,
      tvdb: typeof o.tvdb === 'number' && o.tvdb > 0 ? o.tvdb : undefined,
      trakt: typeof o.trakt === 'number' && o.trakt > 0 ? o.trakt : undefined,
    };
  };

  const makeShowKey = (ids: TraktIds, title: string): string => {
    if (ids.tmdb) return `tmdb:${ids.tmdb}`;
    if (ids.imdb) return `imdb:${ids.imdb}`;
    if (ids.tvdb) return `tvdb:${ids.tvdb}`;
    return `title:${normalizeImportTitle(title)}`;
  };

  const makeMovieKey = (ids: TraktIds, title: string, year: number): string => {
    if (ids.tmdb) return `tmdb:${ids.tmdb}`;
    if (ids.imdb) return `imdb:${ids.imdb}`;
    return `title:${normalizeImportTitle(title)}:${year}`;
  };

  const getOrCreateShow = (rawShow: unknown): ShowAccum | null => {
    if (!rawShow || typeof rawShow !== 'object') return null;
    const s = rawShow as Record<string, unknown>;
    const title = typeof s.title === 'string' ? s.title.trim() : '';
    if (!title) return null;
    const ids = toIds(s.ids);
    const key = makeShowKey(ids, title);
    let acc = showsMap.get(key);
    if (!acc) {
      acc = {
        key,
        title,
        year: Number(s.year) || 2024,
        tmdbId: ids.tmdb,
        imdbId: ids.imdb,
        tvdbId: ids.tvdb,
        airedEpisodes: typeof s.aired_episodes === 'number' ? s.aired_episodes : undefined,
        episodeCounts: {},
        episodeFinishedAt: {},
        episodeRatings: {},
        seasonRatings: {},
      };
      showsMap.set(key, acc);
    } else {
      if (!acc.tmdbId && ids.tmdb) acc.tmdbId = ids.tmdb;
      if (!acc.imdbId && ids.imdb) acc.imdbId = ids.imdb;
      if (!acc.tvdbId && ids.tvdb) acc.tvdbId = ids.tvdb;
      if (!acc.airedEpisodes && typeof s.aired_episodes === 'number') {
        acc.airedEpisodes = s.aired_episodes;
      }
    }
    return acc;
  };

  const getOrCreateMovie = (rawMovie: unknown): MovieAccum | null => {
    if (!rawMovie || typeof rawMovie !== 'object') return null;
    const m = rawMovie as Record<string, unknown>;
    const title = typeof m.title === 'string' ? m.title.trim() : '';
    if (!title) return null;
    const year = Number(m.year) || 2024;
    const ids = toIds(m.ids);
    const key = makeMovieKey(ids, title, year);
    let acc = moviesMap.get(key);
    if (!acc) {
      acc = {
        key,
        title,
        year,
        tmdbId: ids.tmdb,
        imdbId: ids.imdb,
        completed: false,
        runDates: new Set<string>(),
      };
      moviesMap.set(key, acc);
    } else {
      if (!acc.tmdbId && ids.tmdb) acc.tmdbId = ids.tmdb;
      if (!acc.imdbId && ids.imdb) acc.imdbId = ids.imdb;
    }
    return acc;
  };

  const parseArraySafe = (raw: string): Array<Record<string, unknown>> => {
    try {
      const val = JSON.parse(raw);
      return Array.isArray(val) ? val : [];
    } catch {
      return [];
    }
  };

  // Process shards file by file so large histories don't spike memory
  for (const [name, text] of byBaseName.entries()) {
    if (!name.endsWith('.json') || text.trim().length <= 4) continue;

    if (/^watched-movies-?\d*\.json$/.test(name)) {
      for (const row of parseArraySafe(text)) {
        const m = getOrCreateMovie(row.movie);
        if (!m) continue;
        m.completed = true;
        const ts = typeof row.last_watched_at === 'string' ? row.last_watched_at : undefined;
        if (ts) {
          if (!m.lastWatchedAt || ts > m.lastWatchedAt) m.lastWatchedAt = ts;
          m.runDates.add(ts);
        }
      }
      continue;
    }

    if (/^ratings-movies-?\d*\.json$/.test(name)) {
      for (const row of parseArraySafe(text)) {
        const m = getOrCreateMovie(row.movie);
        if (!m) continue;
        const r5 = parseRatingTenToFive(String(row.rating || ''));
        if (r5) m.userRating = r5;
        if (!m.lastWatchedAt && typeof row.rated_at === 'string') m.lastWatchedAt = row.rated_at;
      }
      continue;
    }

    if (/^watched-shows-?\d*\.json$/.test(name)) {
      for (const row of parseArraySafe(text)) {
        const s = getOrCreateShow(row.show);
        if (!s) continue;
        if (typeof row.plays === 'number') s.plays = Math.max(s.plays || 0, row.plays);
        const ts = typeof row.last_watched_at === 'string' ? row.last_watched_at : undefined;
        if (ts && (!s.lastWatchedAt || ts > s.lastWatchedAt)) s.lastWatchedAt = ts;
      }
      continue;
    }

    if (/^ratings-shows-?\d*\.json$/.test(name)) {
      for (const row of parseArraySafe(text)) {
        const s = getOrCreateShow(row.show);
        if (!s) continue;
        const r5 = parseRatingTenToFive(String(row.rating || ''));
        if (r5) s.userRating = r5;
        if (!s.lastWatchedAt && typeof row.rated_at === 'string') s.lastWatchedAt = row.rated_at;
      }
      continue;
    }

    if (/^ratings-seasons\.json$/.test(name)) {
      for (const row of parseArraySafe(text)) {
        const s = getOrCreateShow(row.show);
        const seasonObj = row.season as { number?: number } | undefined;
        const sNum = Number(seasonObj?.number);
        const r5 = parseRatingTenToFive(String(row.rating || ''));
        if (s && Number.isInteger(sNum) && sNum >= 1 && r5) {
          s.seasonRatings[sNum] = r5;
        }
      }
      continue;
    }

    if (/^ratings-episodes-?\d*\.json$/.test(name)) {
      for (const row of parseArraySafe(text)) {
        const s = getOrCreateShow(row.show);
        const epObj = row.episode as { season?: number; number?: number } | undefined;
        const sNum = Number(epObj?.season);
        const eNum = Number(epObj?.number);
        const r5 = parseRatingTenToFive(String(row.rating || ''));
        if (s && Number.isInteger(sNum) && sNum >= 1 && Number.isInteger(eNum) && eNum >= 1 && r5) {
          s.episodeRatings[formatEpisodeKeyCode(sNum, eNum)] = r5;
        }
      }
      continue;
    }

    if (/^watched-history-?\d*\.json$/.test(name)) {
      for (const row of parseArraySafe(text)) {
        const rowType = String(row.type || '').toLowerCase();
        const watchedAt = typeof row.watched_at === 'string' ? row.watched_at : undefined;
        if (rowType === 'movie' || (row.movie && !row.episode)) {
          const m = getOrCreateMovie(row.movie);
          if (!m) continue;
          m.completed = true;
          if (watchedAt) {
            if (!m.lastWatchedAt || watchedAt > m.lastWatchedAt) m.lastWatchedAt = watchedAt;
            m.runDates.add(watchedAt);
          }
        } else if (rowType === 'episode' || row.episode) {
          const s = getOrCreateShow(row.show);
          const epObj = row.episode as { season?: number; number?: number } | undefined;
          const sNum = Number(epObj?.season);
          const eNum = Number(epObj?.number);
          if (s && Number.isInteger(sNum) && sNum >= 1 && Number.isInteger(eNum) && eNum >= 1) {
            const code = formatEpisodeKeyCode(sNum, eNum);
            s.episodeCounts[code] = (s.episodeCounts[code] || 0) + 1;
            if (watchedAt && (!s.episodeFinishedAt[code] || watchedAt > s.episodeFinishedAt[code])) {
              s.episodeFinishedAt[code] = watchedAt;
            }
            if (watchedAt && (!s.lastWatchedAt || watchedAt > s.lastWatchedAt)) {
              s.lastWatchedAt = watchedAt;
            }
          }
        }
      }
      continue;
    }

    if (/^lists-(watchlist|favorites|.*)\.json$/.test(name)) {
      const isWatchlist = name === 'lists-watchlist.json';
      for (const row of parseArraySafe(text)) {
        if (row.movie) {
          const m = getOrCreateMovie(row.movie);
          if (m) {
            const listedAt = typeof row.listed_at === 'string' ? row.listed_at : undefined;
            if (!m.lastWatchedAt && listedAt) m.lastWatchedAt = listedAt;
          }
        } else if (row.show) {
          const s = getOrCreateShow(row.show);
          if (s && isWatchlist) s.inWatchlist = true;
        }
      }
    }
  }

  const candidates: ImportCandidate[] = [];
  let idx = 0;

  for (const s of showsMap.values()) {
    idx += 1;
    const watchedUniqueEps = Object.keys(s.episodeCounts).length;
    const aired = s.airedEpisodes || 0;
    const completed =
      aired > 0
        ? watchedUniqueEps >= aired || (watchedUniqueEps === 0 && (s.plays || 0) >= aired)
        : Boolean(s.lastWatchedAt && !s.inWatchlist && watchedUniqueEps === 0 && (s.plays || 0) > 0);
    const inProgress = !completed && (watchedUniqueEps > 0 || (s.plays || 0) > 0);
    const isAnime = isLikelyAnimeTitleOrGenres(s.title);
    const hasEpData = watchedUniqueEps > 0 || Object.keys(s.seasonRatings).length > 0 || Object.keys(s.episodeRatings).length > 0;

    candidates.push({
      tempId: s.tmdbId ? `trakt-show-${s.tmdbId}` : `trakt-show-${idx}`,
      kind: 'show',
      domain: 'watch',
      mediaType: isAnime ? 'anime' : 'tv',
      title: s.title,
      year: s.year,
      tmdbId: s.tmdbId,
      tvdbId: s.tvdbId,
      imdbId: s.imdbId,
      externalConst: s.imdbId || (s.tmdbId ? `tmdb-${s.tmdbId}` : undefined),
      genres: [isAnime ? 'Anime' : 'Series'],
      userRating: s.userRating,
      completed,
      inProgress,
      dateStr: s.lastWatchedAt,
      overview:
        watchedUniqueEps > 0
          ? `${s.title} · ${watchedUniqueEps} episode(s) watched via Trakt.`
          : `${s.title} · Imported from Trakt.`,
      pendingShowSync: hasEpData || completed
        ? {
            ...(watchedUniqueEps > 0 ? { episodeCounts: s.episodeCounts } : {}),
            ...(Object.keys(s.episodeFinishedAt).length > 0
              ? { episodeFinishedAt: s.episodeFinishedAt }
              : {}),
            ...(Object.keys(s.episodeRatings).length > 0 ? { episodeRatings: s.episodeRatings } : {}),
            ...(Object.keys(s.seasonRatings).length > 0 ? { seasonRatings: s.seasonRatings } : {}),
            ...(completed && watchedUniqueEps === 0 ? { markAllAiredCompleted: true } : {}),
          }
        : undefined,
      mergedSourceCount: watchedUniqueEps > 1 ? watchedUniqueEps : undefined,
    });
  }

  for (const m of moviesMap.values()) {
    idx += 1;
    const extraRuns = Array.from(m.runDates)
      .sort()
      .map((d) => ({ finishedAt: d }));
    candidates.push({
      tempId: m.tmdbId ? `trakt-movie-${m.tmdbId}` : `trakt-movie-${idx}`,
      kind: 'movie',
      domain: 'watch',
      mediaType: 'movie',
      title: m.title,
      year: m.year,
      tmdbId: m.tmdbId,
      imdbId: m.imdbId,
      externalConst: m.imdbId || (m.tmdbId ? `tmdb-${m.tmdbId}` : undefined),
      genres: ['Feature Film'],
      userRating: m.userRating,
      completed: m.completed,
      dateStr: m.lastWatchedAt,
      extraRuns: extraRuns.length > 0 ? extraRuns : undefined,
      overview: `${m.title} (${m.year}) · Imported from Trakt.`,
    });
  }

  if (candidates.length === 0) {
    return {
      source: 'unknown',
      sourceLabel: 'Trakt Export ZIP',
      candidates: [],
      skipped: [],
      error: 'No watched shows, movies, ratings, or watchlist items found inside this ZIP.',
    };
  }

  candidates.sort((a, b) => (b.dateStr || '').localeCompare(a.dateStr || ''));

  return {
    source: 'trakt-zip',
    sourceLabel: 'Trakt Full Export (.zip)',
    candidates,
    skipped: [],
  };
}

function parseJsonImport(rawText: string): ParsedImportBatch {
  const parsed = JSON.parse(rawText);

  if (parsed?.app === 'cue' && parsed?.state?.shows && parsed?.state?.readItems) {
    const s = parsed.state as CueStoreState;
    const preview: ImportCandidate[] = [
      ...(s.showOrder || []).slice(0, 50).map((id) => ({
        tempId: `bak-s-${id}`,
        kind: 'show' as const,
        domain: 'watch' as const,
        mediaType: s.shows[id]?.mediaType || ('tv' as const),
        title: s.shows[id]?.title || id,
        year: s.shows[id]?.year || 2024,
        genres: s.shows[id]?.genres || [],
        completed: s.showProgress[id]?.status === 'finished',
      })),
    ];
    return {
      source: 'cue-backup',
      sourceLabel: 'Cue Backup JSON',
      candidates: preview,
      skipped: [],
      cueBackupState: s,
    };
  }

  const candidates: ImportCandidate[] = [];
  const skipped: SkippedImportRow[] = [];
  const seen = new Set<string>();

  const extractIdsObj = (holder: Record<string, unknown> | null) => {
    const ids = holder?.ids && typeof holder.ids === 'object' ? (holder.ids as Record<string, unknown>) : null;
    return {
      tmdbId: typeof ids?.tmdb === 'number' && ids.tmdb > 0 ? ids.tmdb : undefined,
      tvdbId: typeof ids?.tvdb === 'number' && ids.tvdb > 0 ? ids.tvdb : undefined,
      imdbId: typeof ids?.imdb === 'string' && /^tt\d+/i.test(ids.imdb) ? ids.imdb.toLowerCase() : undefined,
    };
  };

  const visit = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;

    const showObj =
      obj.show && typeof obj.show === 'object' ? (obj.show as Record<string, unknown>) : null;
    const movieObj =
      obj.movie && typeof obj.movie === 'object' ? (obj.movie as Record<string, unknown>) : null;

    const showTitle =
      (typeof obj.series_name === 'string' && obj.series_name) ||
      (typeof obj.show_title === 'string' && obj.show_title) ||
      (showObj && typeof showObj.title === 'string' ? showObj.title : '');
    const movieTitle =
      (typeof obj.movie_title === 'string' && obj.movie_title) ||
      (movieObj && typeof movieObj.title === 'string' ? movieObj.title : '');

    if (showTitle) {
      const ids = extractIdsObj(showObj);
      const k = ids.tmdbId ? `show:tmdb:${ids.tmdbId}` : `show:${normalizeImportTitle(showTitle)}`;
      if (!seen.has(k)) {
        seen.add(k);
        const yearVal = Number(showObj?.year || obj.year) || 2024;
        const isAnime = isLikelyAnimeTitleOrGenres(showTitle);
        candidates.push({
          tempId: ids.tmdbId ? `json-s-tmdb-${ids.tmdbId}` : `json-s-${candidates.length}`,
          kind: 'show',
          domain: 'watch',
          mediaType: isAnime ? 'anime' : 'tv',
          title: showTitle,
          year: yearVal,
          tmdbId: ids.tmdbId,
          tvdbId: ids.tvdbId,
          imdbId: ids.imdbId,
          externalConst: ids.imdbId,
          genres: [isAnime ? 'Anime' : 'Series'],
          userRating: parseRatingTenToFive(String(obj.rating || '')),
          completed: Boolean(obj.completed || obj.last_watched_at),
          dateStr:
            (typeof obj.last_watched_at === 'string' && obj.last_watched_at) ||
            (typeof obj.rated_at === 'string' && obj.rated_at) ||
            undefined,
        });
      }
      return;
    }

    if (movieTitle) {
      const ids = extractIdsObj(movieObj);
      const k = ids.tmdbId ? `movie:tmdb:${ids.tmdbId}` : `movie:${normalizeImportTitle(movieTitle)}`;
      if (!seen.has(k)) {
        seen.add(k);
        const yearVal = Number(movieObj?.year || obj.year) || 2024;
        candidates.push({
          tempId: ids.tmdbId ? `json-m-tmdb-${ids.tmdbId}` : `json-m-${candidates.length}`,
          kind: 'movie',
          domain: 'watch',
          mediaType: 'movie',
          title: movieTitle,
          year: yearVal,
          tmdbId: ids.tmdbId,
          imdbId: ids.imdbId,
          externalConst: ids.imdbId,
          genres: ['Feature Film'],
          userRating: parseRatingTenToFive(String(obj.rating || '')),
          completed: Boolean(obj.watched_at || obj.last_watched_at || obj.plays),
          dateStr:
            (typeof obj.last_watched_at === 'string' && obj.last_watched_at) ||
            (typeof obj.watched_at === 'string' && obj.watched_at) ||
            (typeof obj.rated_at === 'string' && obj.rated_at) ||
            undefined,
        });
      }
      return;
    }

    if (typeof obj.title === 'string' && obj.title.trim()) {
      const k = `movie:${normalizeImportTitle(obj.title)}`;
      if (!seen.has(k)) {
        seen.add(k);
        const isShow = String(obj.type || obj.media_type || '').toLowerCase().includes('show');
        candidates.push({
          tempId: `json-g-${candidates.length}`,
          kind: isShow ? 'show' : 'movie',
          domain: 'watch',
          mediaType: isShow ? 'tv' : 'movie',
          title: obj.title.trim(),
          year: Number(obj.year) || 2024,
          genres: [isShow ? 'Series' : 'Feature Film'],
          userRating: parseRatingTenToFive(String(obj.rating || '')),
          completed: Boolean(obj.watched || obj.watched_at),
        });
      }
      return;
    }

    Object.values(obj).forEach(visit);
  };

  visit(parsed);

  if (candidates.length === 0) {
    return {
      source: 'unknown',
      sourceLabel: 'JSON Archive',
      candidates: [],
      skipped,
      error: 'No recognizable show, movie, or Cue backup entries found in this JSON file.',
    };
  }

  return {
    source: 'trakt-tvtime-json',
    sourceLabel: 'Trakt / TV Time JSON',
    candidates,
    skipped,
  };
}

const MONTH_INDEX_BY_ABBR: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const GCAL_HEADER_RE =
  /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\s+(\d{4}),\s+(mon|tue|wed|thu|fri|sat|sun)$/i;

const GENERIC_DATE_LINE_RE =
  /^(?:(\d{4}-\d{2}-\d{2})|((?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{4}))\s*(?:[-–—:|]|•)?\s+(.+)$/i;

const COMPANION_BLOCKLIST = new Set([
  'you',
  'me',
  'us',
  'him',
  'her',
  'them',
  'superman',
  'dignity',
  'god',
  'cheats',
  'all',
  'every',
  'fire',
  'love',
  'death',
  'wolves',
  'dragons',
  'monsters',
  'giants',
  'my',
  'your',
  'the',
]);

const TEXT_LOG_SHOW_HINTS = [
  'the boys',
  'star trek',
  'star wars: visions',
  'dark',
  'stranger things',
  'walking dead',
  'daryl dixon',
  'the bear',
  'reacher',
  'ted lasso',
  'peacemaker',
  'fallout',
  'daredevil',
  'the pitt',
  'lincoln lawyer',
  'only murders',
  'love death & robots',
  'love, death & robots',
  'agatha all along',
  'creature commandos',
  'lanterns',
  'spider-noir',
  'visionquest',
  'knight of the seven kingdoms',
  'alien: earth',
  'secret level',
  'caped crusader',
  'my adventures with superman',
  "x-men '97",
  'mandalorian',
  'wandavision',
  'loki',
  'arcane',
  'invincible',
  'severance',
  'succession',
  'andor',
  'brooklyn nine-nine',
  'parks and recreation',
  'modern family',
  'new girl',
  'community',
  'defending jacob',
  'umbrella academy',
  'queen\'s gambit',
  'falcon and the winter soldier',
  'life in pieces',
  'ultimate spider-man',
  'bad batch',
  'nine perfect strangers',
  'hawkeye',
  'book of boba fett',
  'mare of easttown',
  'moon knight',
  'obi-wan kenobi',
  'ms. marvel',
  'sherlock',
  'legend of vox machina',
  'under the banner of heaven',
  'the old man',
  'black bird',
  'gravity falls',
  'over the garden wall',
  'she-hulk',
  'rings of power',
  'the crown',
  'tales of the jedi',
  'chernobyl',
  'tulsa king',
  'wednesday',
  'house of the dragon',
  'big little lies',
  'mayfair witches',
  'silo',
  'black mirror',
  'secret invasion',
  'ahsoka',
  'pokemon sun and moon',
  'avengers assemble',
  'harley quinn',
  'martin mystery',
  'transformers: war for cybertron',
  'transformers: war for cybertron trilogy',
  'sean combs',
  'the boroughs',
  "widow's bay",
  'solos',
  'atlanta',
];

const TEXT_LOG_ANIME_HINTS = [
  ...KNOWN_ANIME_HINTS,
  'fire force',
  'my hero academia',
  'dr. stone',
  'dr stone',
  'kaiju no. 8',
  'kaiju no 8',
  'oshino ko',
  'oshi no ko',
  'mushoku tensei',
  'gachiakuta',
  'witch hat atelier',
  'takopi',
  'fragrant flower',
  'smoking behind the supermarket',
  'tales of wedding rings',
  'you and i are polar opposites',
  'cells at work',
  'castlevania',
  'promised neverland',
  'fate/stay night',
  'fruits basket',
  'god of high school',
  're:zero',
  'deca-dence',
  'haikyu',
  'higurashi',
  'made in abyss',
  'kaguya-sama',
  'redo of healer',
  'way of the househusband',
  'yu-gi-oh',
  'tokyo revengers',
  'jojo',
  'devil is a part-timer',
  'ranking of kings',
  'cyberpunk: edgerunners',
  'sailor moon',
  'spy × family',
  'summer time rendering',
  'eminence in shadow',
  'tiger & bunny',
  'odd taxi',
  'gintama',
  'misfit of demon king academy',
  'uncle from another world',
  'magical revolution',
  'revenger',
  'farming life in another world',
  'handyman saitou',
  'blue lock',
  'campfire cooking',
  'strongest exorcist',
  'arknights',
  'tengoku daimakyo',
  'edens zero',
  'atelier ryza',
  'bastard!!',
  'gundam',
  'tower of god',
  'chillin',
  'to your eternity',
  'infinite darkness',
  'orange',
  'hidden dungeon',
];

const TEXT_LOG_GAME_HINTS = [
  'resident evil',
  'uncharted',
  'kingdom hearts',
  'mortal kombat',
  'sekiro',
  'death stranding',
  'devil may cry',
  'ghost of tsushima',
  'spider-man remastered',
  "marvel's spider-man",
  'miles morales',
  'control',
  'god of war',
  'final fantasy vii remake',
  'final fantasy xv',
  'star wars jedi',
  'injustice 2',
  'code vein',
  'one piece: pirate warriors',
  'gotham knights',
  'evil within',
  'callisto protocol',
  'telltale series',
  'batman: the enemy within',
  'walking dead: the final season',
  'man of medan',
  'lego marvel super heroes',
  'halo:',
  'halo 2',
  'halo 3',
  'halo 4',
  'nioh',
  'god eater',
  'zenless zone zero',
  'onimusha',
  'marvel cosmic invasion',
  'pokemon soulsilver',
  'monster hunter',
  'fire emblem',
];

export function normalizeImportDateIso(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed}T12:00:00.000Z`;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return undefined;
  return new Date(parsed).toISOString();
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatHumanDateLabel(ymd?: string): string {
  if (!ymd) return '';
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return ymd;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[Number(m[2]) - 1] || m[2]} ${Number(m[3])}, ${m[1]}`;
}

function isVenueOrAddressLine(line: string): boolean {
  if (/^[\p{Extended_Pictographic}]/u.test(line)) return false;
  if (/^(?:fully\s+)?(?:finished|rewatched|watched|reread|replayed|completed|played|beat|read)\b/i.test(line)) {
    return false;
  }
  return (
    /\b[A-Z]\d[A-Z]\s*\d[A-Z]\d\b/.test(line) ||
    /,\s*ON\b/i.test(line) ||
    /,\s*Canada\s*$/i.test(line) ||
    /^\d+\s+[A-Z][\w\s]+,\s*[A-Z]/.test(line) ||
    /\b(?:Landmark|Cineplex|AMC|Regal)\s+Cinemas?\b/i.test(line)
  );
}

interface ParsedTextLogOccurrence {
  rowNumber: number;
  kind: ImportCandidate['kind'];
  domain: ImportCandidate['domain'];
  mediaType: ImportCandidate['mediaType'];
  title: string;
  year: number;
  explicitYear?: number;
  creator?: string;
  userRating?: number;
  dateYmd?: string;
  seasonNum?: number;
  notes: string[];
  platformHint?: GamePlatform;
  genreHints: string[];
  rawLine: string;
}

function extractTrailingCompanions(input: string): { title: string; companions?: string } {
  const m = input.match(
    /^(.*?)\s+\bwith\s+([A-Z][a-z]+(?:\s*,\s*[A-Z][a-z]+)*(?:\s*,?\s*(?:and|&)\s+[A-Z][a-z]+)?)\s*$/
  );
  if (!m) return { title: input };
  const names = m[2]
    .split(/,|\band\b|&/i)
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean);
  if (names.length === 0 || names.some((n) => COMPANION_BLOCKLIST.has(n))) {
    return { title: input };
  }
  return { title: m[1].trim(), companions: `with ${m[2].trim()}` };
}

function parseFinishedLogLine(
  rawLine: string,
  rowNumber: number,
  dateYmd?: string
): ParsedTextLogOccurrence | null {
  let text = rawLine.trim().replace(/^[-*•]\s+/, '').trim();
  if (!text) return null;

  const notes: string[] = [];

  // 1. Inline star ratings (⭐)
  const stars = text.match(/⭐/g);
  const userRating = stars ? Math.max(1, Math.min(5, stars.length)) : undefined;
  text = text.replace(/⭐[\uFE0F]*/g, '').replace(/\s+/g, ' ').trim();

  // 2. Leading emoji domain hints
  let emojiHint: 'show' | 'movie' | 'game' | 'read' | undefined;
  let forceReadNovel = false;
  let forceReadComic = false;

  const leadingEmojis: string[] = [];
  while (true) {
    const em = text.match(/^([\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}][\uFE0F\u200D]*)\s*/u);
    if (!em) break;
    leadingEmojis.push(em[1].replace(/[\uFE0F\u200D]/g, ''));
    text = text.slice(em[0].length).trim();
  }
  for (const e of leadingEmojis) {
    if (e === '📺') emojiHint = 'show';
    else if (e === '🎬') emojiHint = 'movie';
    else if (e === '🍿') {
      emojiHint = 'movie';
      notes.push('Theater');
    } else if (e === '🎮' || e === '🕹') emojiHint = 'game';
    else if (e === '📖') emojiHint = 'read';
    else if (e === '📱') {
      emojiHint = 'read';
      forceReadComic = true;
      notes.push('Digital');
    } else if (e === '🤖' || e === '🎧') {
      emojiHint = 'read';
      forceReadNovel = true;
      notes.push('Audiobook');
    }
  }

  // 3. Action verb prefix
  let verbRead = false;
  let verbWatch = false;
  const verbMatch = text.match(
    /^(?:(Fully\s+Finished|Finished\s+Reading|Finished\s+Watching|Finished\s+Playing|Finished|Rewatched|Reread|Replayed|Completed|Watched|Played|Beat|Read)\s+)/i
  );
  if (verbMatch) {
    const v = verbMatch[1].toLowerCase();
    if (v.includes('reading') || v === 'reread' || v === 'read') verbRead = true;
    if (v === 'rewatched' || v.includes('watching')) {
      verbWatch = true;
      if (v === 'rewatched') notes.push('Rewatch');
    }
    text = text.slice(verbMatch[0].length).trim();
  }

  if (!text) return null;

  // 4. Trailing parenthetical note like "(Up To Season 4)" or "(with Cheats)" before companion check
  text = text.replace(/\s+\((Up\s+To\s+Season\s+\d+|Day\s+\d+\/\d+|with\s+Cheats)\)\s*$/i, (_m, q) => {
    notes.push(q.trim());
    return '';
  });
  text = text.replace(/\s+\((with\s+Cheats)\)/i, (_m, q) => {
    notes.push(q.trim());
    return '';
  });

  // 5. Trailing companion names ("with Mazra, Adeel and Aliza")
  const comp = extractTrailingCompanions(text);
  text = comp.title;
  if (comp.companions) notes.push(comp.companions);

  // Check trailing note again if companion was after it (e.g. "Community with Mazra (Up To Season 4)")
  text = text.replace(/\s+\((Up\s+To\s+Season\s+\d+|Day\s+\d+\/\d+|with\s+Cheats)\)\s*$/i, (_m, q) => {
    notes.push(q.trim());
    return '';
  });

  // 6. Explicit inline media qualifiers
  let explicitTagKind: ImportCandidate['kind'] | undefined;
  let platformHint: GamePlatform | undefined;

  if (/\(audiobook\)/i.test(text)) {
    explicitTagKind = 'read';
    forceReadNovel = true;
    notes.push('Audiobook');
    text = text.replace(/\s*\(audiobook\)/gi, '').trim();
  }
  const tvTagMatch = text.match(/\((?:(\d{4})\s+)?(?:TV\s+series|miniseries)\)/i);
  let explicitYearFromTag: number | undefined;
  if (tvTagMatch) {
    explicitTagKind = 'show';
    if (tvTagMatch[1]) explicitYearFromTag = Number(tvTagMatch[1]);
    text = text.replace(/\s*\((?:\d{4}\s+)?(?:TV\s+series|miniseries)\)/gi, '').trim();
  }
  if (/\(video\s+game\)/i.test(text)) {
    explicitTagKind = 'game';
    text = text.replace(/\s*\(video\s+game\)/gi, '').trim();
  }
  if (/\(film\s+series\)/i.test(text)) {
    explicitTagKind = 'movie';
    notes.push('Film series');
    text = text.replace(/\s*\(film\s+series\)/gi, '').trim();
  }

  // Platform / run qualifiers
  const runQualifiers: Array<[RegExp, string, GamePlatform?]> = [
    [/\s*\(PC\)\s*/i, 'PC', 'PC'],
    [/\s*\(PS5([^)]*)\)\s*/i, 'PS5', 'PS5'],
    [/\s*\(PS4([^)]*)\)\s*/i, 'PS4', 'PS5'],
    [/\s*\(Switch\)\s*/i, 'Switch', 'Switch'],
    [/\s*\(Xbox[^)]*\)\s*/i, 'Xbox', 'Xbox'],
    [/\s*\(GameCube\)\s*/i, 'GameCube'],
    [/\s+on\s+(PS5|PS4|Switch|PC|Xbox)\b/i, '$1'],
    [/\s*\((base\s+game|mid-game|version\s+[\d.]+)\)\s*/i, '$1'],
    [/\s*\[(1st\s+run|2nd\s+run|\d+(?:st|nd|rd|th)\s+run)\]\s*/i, '$1'],
    [/\s*\((finale|DiC\s+dub)\)\s*/i, '$1'],
  ];
  for (const [re, label, plat] of runQualifiers) {
    const m = text.match(re);
    if (m) {
      const resolvedLabel = label === '$1' ? m[1] : label;
      notes.push(resolvedLabel);
      if (plat && !platformHint) platformHint = plat;
      else if (/\bPS5\b/i.test(m[1] || '')) platformHint = 'PS5';
      else if (/\bPC\b/i.test(m[1] || '')) platformHint = 'PC';
      else if (/\bSwitch\b/i.test(m[1] || '')) platformHint = 'Switch';
      else if (/\bXbox\b/i.test(m[1] || '')) platformHint = 'Xbox';
      if (plat || /\bon\s+(?:PS5|PS4|Switch|PC|Xbox)\b|\b(?:1st|2nd)\s+run\b|\bbase game\b|\bmid-game\b|\bGameCube\b/i.test(m[0])) {
        if (!explicitTagKind && !emojiHint) explicitTagKind = 'game';
      }
      text = text.replace(re, ' ').replace(/\s+/g, ' ').trim();
    }
  }

  if (/\bNew\s+Game\s+Plus\b/i.test(text)) {
    notes.push('New Game Plus');
    if (!explicitTagKind && !emojiHint) explicitTagKind = 'game';
    text = text.replace(/\s+\bNew\s+Game\s+Plus\b/i, '').trim();
  }
  if (/\s+Again$/i.test(text)) {
    notes.push('Replay / Rewatch');
    text = text.replace(/\s+Again$/i, '').trim();
  }

  // 7. Extract season / part qualifiers BEFORE final classification (explicit season overrides 🎬 movie emoji)
  let seasonNum: number | undefined;
  let hasExplicitSeason = false;
  let candidateTitle = text;

  const parenSeasonMatch = candidateTitle.match(
    /\s*\(season\s+(\d+)(?:\s*(?:part|volume|:)[^)]*)?\)(?:\s*\((?:part|volume)[^)]*\))*/i
  );
  if (parenSeasonMatch) {
    seasonNum = Number(parenSeasonMatch[1]);
    hasExplicitSeason = true;
    const partMatch = parenSeasonMatch[0].match(/\b(part\s+\d+|volume\s+\d+|Fishman Island)\b/i);
    const colonSub = parenSeasonMatch[0].match(/season\s+\d+\s*:\s*([^)]+)/i);
    const subNote = partMatch ? partMatch[1] : colonSub ? colonSub[1].trim() : '';
    notes.push(`Season ${seasonNum}${subNote ? ` · ${subNote}` : ''}`);
    candidateTitle = candidateTitle.replace(parenSeasonMatch[0], '').trim();
    // Also clean leftover subtitle/part parens like "(season 16: Punk Hazard)"
    candidateTitle = candidateTitle.replace(/\s*\([^)]*season[^)]*\)/gi, '').trim();
  }

  // Match unparenthesized Season markers: "Title Season 2", "Title - Season 3: Subtitle", "Title 2nd Season"
  if (!hasExplicitSeason) {
    const bareSeasonMatch = candidateTitle.match(
      /(?:\s*[-–—:]\s*|\s+)Season\s+(\d+)(?:\s*[:\-–—]\s*([^([]+))?(?:\s+Part\s+(\d+))?$/i
    );
    if (bareSeasonMatch) {
      seasonNum = Number(bareSeasonMatch[1]);
      hasExplicitSeason = true;
      notes.push(`Season ${seasonNum}${bareSeasonMatch[3] ? ` Part ${bareSeasonMatch[3]}` : ''}`);
      candidateTitle = candidateTitle.slice(0, bareSeasonMatch.index).trim();
    }
  }

  if (!hasExplicitSeason) {
    const ordinalSeasonMatch = candidateTitle.match(/\s+(?:(\d+)(?:st|nd|rd|th)\s+Season)\s*$/i);
    if (ordinalSeasonMatch) {
      seasonNum = Number(ordinalSeasonMatch[1]);
      hasExplicitSeason = true;
      notes.push(`Season ${seasonNum}`);
      candidateTitle = candidateTitle.slice(0, ordinalSeasonMatch.index).trim();
    }
  }

  // Clean trailing "(part N)" / "Part N" on non-movie/non-game titles (e.g. "Spy x Family (part 1)", "Mushoku Tensei Part 2")
  if (/\s*\(part\s+(\d+)\)\s*$/i.test(candidateTitle)) {
    const pm = candidateTitle.match(/\s*\(part\s+(\d+)\)\s*$/i)!;
    notes.push(`Part ${pm[1]}`);
    hasExplicitSeason = true;
    candidateTitle = candidateTitle.slice(0, pm.index).trim();
  }

  if (/\s+OVA'?s$/i.test(candidateTitle)) {
    notes.push("OVAs");
    hasExplicitSeason = true;
    candidateTitle = candidateTitle.replace(/\s+OVA'?s$/i, '').trim();
  }

  // 8. Extract explicit release year (YYYY) at end of title
  let explicitYear: number | undefined = explicitYearFromTag;
  const trailingYearMatch = candidateTitle.match(/\s*\((19\d\d|20\d\d)\)\s*$/);
  if (trailingYearMatch) {
    explicitYear = Number(trailingYearMatch[1]);
    const stripped = candidateTitle.slice(0, trailingYearMatch.index).trim();
    // Preserve year on "One Piece (2023)" so live-action doesn't merge into anime "One Piece", and keep on Read events
    if (emojiHint !== 'read' && !verbRead && stripped.toLowerCase() !== 'one piece') {
      candidateTitle = stripped;
    }
  }
  if (candidateTitle.toLowerCase() === 'one piece' && explicitYear === 2023) {
    candidateTitle = 'One Piece (2023)';
  }

  // Strip leftover `: The Final Season Part N` or trailing `Part N` for known anime/TV shows (never Dune: Part One or Compilation Part I)
  const lowerCand = candidateTitle.toLowerCase();
  if (
    /\s+(?:part\s+\d+|volume\s+\d+|:\s*volume\s+\d+|:\s*the\s+final(?:\s+season(?:\s+part\s+\d+)?)?)$/i.test(
      candidateTitle
    ) &&
    !/dune:\s*part|last of us\s+part|compilation\s+part/i.test(lowerCand) &&
    emojiHint !== 'read' &&
    !verbRead
  ) {
    const pm = candidateTitle.match(
      /(\s+(?:part\s+\d+|volume\s+\d+|:\s*volume\s+\d+|:\s*the\s+final(?:\s+season(?:\s+part\s+\d+)?)?))$/i
    )!;
    notes.push(pm[1].replace(/^[:\s]+/, '').trim());
    hasExplicitSeason = true;
    candidateTitle = candidateTitle.slice(0, pm.index).trim();
  }

  // Strip Roman II suffix on Mob Psycho 100 II if needed? Keep distinct or normalize cleanly; keep "Mob Psycho 100" when followed by " II"
  if (/^mob psycho 100 ii$/i.test(candidateTitle)) {
    seasonNum = 2;
    hasExplicitSeason = true;
    notes.push('Season 2');
    candidateTitle = 'Mob Psycho 100';
  }
  if (/^haikyu!+(?:\s+to\s+the\s+top)?$/i.test(candidateTitle)) {
    hasExplicitSeason = true;
    candidateTitle = 'Haikyu!!';
  }

  // 9. Author extraction for audiobooks / novels ("Title by Author, translated by ...")
  let creator: string | undefined;
  const looksBookLine =
    emojiHint === 'read' || verbRead || forceReadNovel;
  if (
    looksBookLine &&
    !/\b(?:omnibus|hc|tp|tpb|vol\.|volume|complete collection|edition)\b/i.test(candidateTitle)
  ) {
    const transMatch = candidateTitle.match(/,\s*(translated\s+by\s+.+)$/i);
    if (transMatch) {
      notes.push(transMatch[1].trim());
      candidateTitle = candidateTitle.slice(0, transMatch.index).trim();
    }
    const byMatch = candidateTitle.match(/^(.+?)\s+by\s+([A-Z][^,()]{2,50})$/);
    if (byMatch) {
      candidateTitle = byMatch[1].trim();
      creator = byMatch[2].trim();
    }
  }

  // 10. Final domain & mediaType classification
  const titleNorm = normalizeFoldLower(candidateTitle);
  const fullLower = normalizeFoldLower(text);

  let kind: ImportCandidate['kind'] = 'movie';
  let mediaType: ImportCandidate['mediaType'] = 'movie';

  const looksComicOrBookKeywords =
    /\b(omnibus|reading order|compendium|complete collection|epic collection|dc compact)\b/i.test(
      candidateTitle
    ) ||
    /\s+(?:TP|TPB|HC)$/i.test(candidateTitle) ||
    /\bVol\.\s*\d+\b.*\b(?:TP|HC)\b/i.test(candidateTitle) ||
    /^war of kings$/i.test(candidateTitle);

  const looksMangaInLog =
    /\((?:manga|manhwa|manhua)\)/i.test(candidateTitle) ||
    /\b(?:welcome back,?\s+papa|hidden dungeon only i can enter|betrayed by the hero|dragon ball super)\b/i.test(
      candidateTitle
    );

  const knownGameMatch =
    Boolean(lookupKnownGameChapters(candidateTitle)) ||
    TEXT_LOG_GAME_HINTS.some((kw) => titleNorm.includes(kw));

  const knownAnimeMatch =
    titleNorm !== 'one piece (2023)' &&
    TEXT_LOG_ANIME_HINTS.some((kw) => titleNorm.includes(kw));
  const knownShowMatch = TEXT_LOG_SHOW_HINTS.some((kw) => titleNorm.includes(kw));

  // Explicit season always overrides 🎬 movie emoji (e.g. "🎬 Finished X-Men '97 (season 2)")
  if (emojiHint === 'read' || verbRead || explicitTagKind === 'read' || looksComicOrBookKeywords) {
    kind = 'read';
    if (forceReadNovel) {
      mediaType = 'novel';
    } else if (looksMangaInLog) {
      mediaType = 'manga';
    } else if (
      forceReadComic ||
      /\s+(?:TP|TPB|HC)$/i.test(candidateTitle) ||
      /\b(?:omnibus|reading order|dc compact|compendium|complete collection|epic collection)\b/i.test(
        candidateTitle
      ) ||
      /^war of kings$/i.test(candidateTitle)
    ) {
      mediaType = 'comic';
    } else {
      mediaType = classifyReadFormat({
        title: candidateTitle,
        author: creator,
        genres: notes,
      });
    }
  } else if (emojiHint === 'game' || explicitTagKind === 'game' || (!emojiHint && knownGameMatch && !hasExplicitSeason)) {
    kind = 'game';
    mediaType = 'game';
  } else if (emojiHint === 'show' || explicitTagKind === 'show' || hasExplicitSeason) {
    kind = 'show';
    mediaType = knownAnimeMatch ? 'anime' : 'tv';
  } else if (emojiHint === 'movie' || explicitTagKind === 'movie') {
    kind = 'movie';
    mediaType = 'movie';
  } else if (knownGameMatch) {
    kind = 'game';
    mediaType = 'game';
  } else if (knownAnimeMatch) {
    kind = 'show';
    mediaType = 'anime';
  } else if (knownShowMatch) {
    kind = 'show';
    mediaType = 'tv';
  } else if (/\b(?:trilogy|marathon)\b/i.test(fullLower) || verbWatch || explicitYear) {
    kind = 'movie';
    mediaType = 'movie';
  }

  // Refine TV show vs Anime if movie/show edge case (e.g. Demon Slayer: Infinity Castle -> movie, Dragon Ball Z -> show)
  if (kind === 'show' && knownAnimeMatch) {
    mediaType = 'anime';
  }

  const domain: ImportCandidate['domain'] =
    kind === 'read' ? 'read' : kind === 'game' ? 'play' : 'watch';

  const derivedYear =
    explicitYear ||
    (dateYmd ? Number(dateYmd.slice(0, 4)) : undefined) ||
    2024;

  const genreHints =
    mediaType === 'anime'
      ? ['Anime']
      : kind === 'show'
        ? ['Series']
        : kind === 'game'
          ? ['Video Game']
          : mediaType === 'comic'
            ? ['Comics']
            : mediaType === 'manga'
              ? ['Manga']
              : kind === 'read'
                ? ['Fiction']
                : ['Feature Film'];

  return {
    rowNumber,
    kind,
    domain,
    mediaType,
    title: candidateTitle,
    year: derivedYear,
    explicitYear,
    creator,
    userRating,
    dateYmd,
    seasonNum,
    notes: Array.from(new Set(notes.filter(Boolean))),
    platformHint,
    genreHints,
    rawLine,
  };
}

function consolidateTextLogOccurrences(
  occurrences: ParsedTextLogOccurrence[]
): ImportCandidate[] {
  const groups = new Map<string, ParsedTextLogOccurrence[]>();

  for (const occ of occurrences) {
    const titleKey = normalizeImportTitle(occ.title);
    if (!titleKey) continue;
    const yearSuffix = occ.kind === 'movie' && occ.explicitYear ? `::${occ.explicitYear}` : '';
    const key = `${occ.kind}::${titleKey}${yearSuffix}`;
    const list = groups.get(key) || [];
    list.push(occ);
    groups.set(key, list);
  }

  const candidates: ImportCandidate[] = [];
  let idx = 0;

  for (const list of groups.values()) {
    // Deduplicate identical dateYmd entries (keeping richer rating/notes/title)
    const byDate = new Map<string, ParsedTextLogOccurrence>();
    const undated: ParsedTextLogOccurrence[] = [];

    for (const occ of list) {
      if (!occ.dateYmd) {
        undated.push(occ);
        continue;
      }
      const prev = byDate.get(occ.dateYmd);
      if (!prev) {
        byDate.set(occ.dateYmd, occ);
      } else {
        byDate.set(occ.dateYmd, {
          ...prev,
          userRating: Math.max(prev.userRating || 0, occ.userRating || 0) || undefined,
          creator: prev.creator || occ.creator,
          platformHint: prev.platformHint || occ.platformHint,
          seasonNum: prev.seasonNum ?? occ.seasonNum,
          notes: Array.from(new Set([...prev.notes, ...occ.notes])),
          mediaType: prev.mediaType === 'anime' || occ.mediaType === 'anime' ? 'anime' : occ.mediaType,
          explicitYear: prev.explicitYear || occ.explicitYear,
        });
      }
    }

    const sortedDated = Array.from(byDate.values()).sort((a, b) =>
      (a.dateYmd || '').localeCompare(b.dateYmd || '')
    );
    const ordered = [...sortedDated, ...undated];
    const latest = sortedDated[sortedDated.length - 1] || ordered[0];
    const first = ordered[0];

    const extraRuns: NonNullable<ImportCandidate['extraRuns']> = sortedDated.map((occ) => ({
      finishedAt: normalizeImportDateIso(occ.dateYmd!)!,
      ...(occ.notes.length > 0 ? { note: occ.notes.join(' · ') } : {}),
      ...(occ.userRating ? { rating: occ.userRating } : {}),
    }));

    const seasonDates: Record<number, string> = {};
    for (const occ of ordered) {
      if (occ.kind === 'show' && occ.seasonNum && occ.dateYmd) {
        seasonDates[occ.seasonNum] = normalizeImportDateIso(occ.dateYmd)!;
      }
    }

    const bestRating = ordered.reduce<number | undefined>(
      (best, occ) => (occ.userRating && (!best || occ.userRating > best) ? occ.userRating : best),
      undefined
    );

    const allNotes = Array.from(new Set(ordered.flatMap((o) => o.notes)));
    const summaryBits: string[] = [];
    if (latest.dateYmd) summaryBits.push(`Finished ${formatHumanDateLabel(latest.dateYmd)}`);
    if (extraRuns.length > 1) summaryBits.push(`${extraRuns.length} logged runs`);
    if (allNotes.length > 0) summaryBits.push(allNotes.slice(0, 4).join(' · '));

    idx += 1;
    candidates.push({
      tempId: `txt-${idx}-${normalizeImportTitle(latest.title).replace(/\s+/g, '-').slice(0, 18)}`,
      kind: latest.kind,
      domain: latest.domain,
      mediaType: ordered.some((o) => o.mediaType === 'anime') ? 'anime' : latest.mediaType,
      title: latest.title,
      year: latest.explicitYear || first.year || latest.year,
      genres: latest.genreHints,
      creator: ordered.find((o) => o.creator)?.creator,
      userRating: bestRating,
      completed: true,
      readStatus: latest.kind === 'read' ? 'finished' : undefined,
      dateStr: latest.dateYmd ? normalizeImportDateIso(latest.dateYmd) : undefined,
      extraRuns: extraRuns.length > 0 ? extraRuns : undefined,
      seasonDates: Object.keys(seasonDates).length > 0 ? seasonDates : undefined,
      platformHint: ordered.find((o) => o.platformHint)?.platformHint,
      overview: summaryBits.length > 0 ? summaryBits.join(' · ') : undefined,
      importNote: allNotes.length > 0 ? allNotes.slice(0, 5).join(' · ') : undefined,
      rowNumber: latest.rowNumber,
    });
  }

  return candidates.sort((a, b) => (b.dateStr || '').localeCompare(a.dateStr || ''));
}

export function parseTextFinishedLog(rawText: string, _fileName = ''): ParsedImportBatch {
  const clean = rawText.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/);

  // Detect Google Calendar Schedule / Agenda blocks first
  const hasGcalHeaders = lines.some((l) => GCAL_HEADER_RE.test(l.trim()));
  const occurrences: ParsedTextLogOccurrence[] = [];
  const skipped: SkippedImportRow[] = [];

  if (hasGcalHeaders) {
    let pendingDay: number | null = null;
    let currentYmd: string | undefined;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      if (/^\d{1,2}$/.test(line)) {
        const nextLine = (lines[i + 1] || '').trim();
        if (GCAL_HEADER_RE.test(nextLine)) {
          const d = Number(line);
          if (d >= 1 && d <= 31) {
            pendingDay = d;
            continue;
          }
        }
      }

      const hdrMatch = line.match(GCAL_HEADER_RE);
      if (hdrMatch) {
        const month = MONTH_INDEX_BY_ABBR[hdrMatch[1].toLowerCase()];
        const year = Number(hdrMatch[2]);
        const day = pendingDay ?? 1;
        pendingDay = null;
        if (month && year) {
          currentYmd = formatYmd(year, month, day);
        }
        continue;
      }

      if (
        /^all day$/i.test(line) ||
        /^\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*[–-]\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?$/i.test(line) ||
        /^\d{1,2}:\d{2}(?:\s*(?:am|pm))?$/i.test(line)
      ) {
        continue;
      }

      if (isVenueOrAddressLine(line)) {
        skipped.push({
          rowNumber: i + 1,
          title: line,
          reason: 'Venue / street address line',
        });
        continue;
      }

      const parsed = parseFinishedLogLine(line, i + 1, currentYmd);
      if (parsed) {
        occurrences.push(parsed);
      } else {
        skipped.push({ rowNumber: i + 1, title: line, reason: 'Unrecognized empty log entry' });
      }
    }
  } else {
    // Generic plain-text finished log: dated lines ("2026-11-04 - Finished ...") or plain/bullet list
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#')) continue;
      if (isVenueOrAddressLine(line)) {
        skipped.push({ rowNumber: i + 1, title: line, reason: 'Venue / street address line' });
        continue;
      }

      let dateYmd: string | undefined;
      let body = line;
      const dateMatch = line.match(GENERIC_DATE_LINE_RE);
      if (dateMatch) {
        if (dateMatch[1]) {
          dateYmd = dateMatch[1];
        } else if (dateMatch[2]) {
          const d = new Date(dateMatch[2]);
          if (!Number.isNaN(d.getTime())) {
            dateYmd = formatYmd(d.getFullYear(), d.getMonth() + 1, d.getDate());
          }
        }
        body = dateMatch[3].trim();
      }

      const parsed = parseFinishedLogLine(body, i + 1, dateYmd);
      if (parsed) occurrences.push(parsed);
    }
  }

  const candidates = consolidateTextLogOccurrences(occurrences);
  if (candidates.length === 0) {
    return {
      source: 'unknown',
      sourceLabel: 'Text Finished Log',
      candidates: [],
      skipped,
      error: 'No finished titles could be parsed from this text log.',
    };
  }

  return {
    source: 'text-finished-log',
    sourceLabel: hasGcalHeaders ? 'Google Calendar Finished Log (.txt)' : 'Finished Log (.txt)',
    candidates,
    skipped,
  };
}

function looksLikeTextFinishedLog(trimmed: string, fileName = ''): boolean {
  if (
    /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\s+\d{4},\s+(?:mon|tue|wed|thu|fri|sat|sun)\b/i.test(
      trimmed
    )
  ) {
    return true;
  }
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith('.txt') || lowerName.endsWith('.text') || lowerName.endsWith('.log')) {
    return true;
  }
  return (
    /^[\u{1F300}-\u{1FAFF}]/mu.test(trimmed) ||
    /^(?:\d{4}-\d{2}-\d{2}\s+[-–—:|]\s+)?(?:fully\s+)?(?:finished|rewatched|watched|reread|played|beat|completed)\s+/im.test(
      trimmed
    )
  );
}

function parseComicGeeksCsv(rows: string[][], headers: Record<string, number>): ParsedImportBatch {
  const candidates: ImportCandidate[] = [];
  const skipped: SkippedImportRow[] = [];
  const seen = new Set<string>();

  interface RawIssueGroup {
    seriesTitle: string;
    seriesRaw: string;
    publisher: string;
    year: number;
    readCount: number;
    totalCount: number;
    maxRating?: number;
    latestDate?: string;
    rowNumber: number;
    formatHint: string;
    tags: string;
  }
  const issueGroups = new Map<string, RawIssueGroup>();

  const cleanSeriesBase = (rawSeries: string): string =>
    rawSeries
      .replace(/\s*\(Vol\.\s*\d+\)\s*/gi, ' ')
      .replace(/\s*\((?:19|20)\d{2}(?:\s*-\s*(?:Present|(?:19|20)\d{2}))?\)\s*/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const fullTitle = cell(r, headers, 'Full Title');
    const seriesName = cell(r, headers, 'Series Name');
    if (!fullTitle && !seriesName) continue;

    const publisher = cell(r, headers, 'Publisher Name');
    const releaseDate = cell(r, headers, 'Release Date');
    const datePurchased = cell(r, headers, 'Date Purchased');
    const markedRead = cell(r, headers, 'Marked Read') === '1';
    const inCollection = cell(r, headers, 'In Collection') === '1';
    const inWishlist = cell(r, headers, 'In Wish List') === '1';
    const mediaFormat = cell(r, headers, 'Media Format');
    const tags = cell(r, headers, 'Tags');
    const rating = parseStarRatingFive(cell(r, headers, 'My Rating'));
    const year = parseYear(releaseDate || seriesName || datePurchased, 2024);
    const dateStr = normalizeImportDateIso(datePurchased || releaseDate);

    const isCollectedEdition =
      /\b(TP|TPB|HC|Omnibus|Compendium|Complete Collection|Deluxe Edition|Compact)\b/i.test(
        fullTitle
      ) || !/#\d+(?:\.\d+|\.[A-Z]+)?\b/i.test(fullTitle);

    if (isCollectedEdition && fullTitle) {
      const key = normalizeImportTitle(fullTitle);
      if (seen.has(key)) {
        skipped.push({ rowNumber: i + 1, title: fullTitle, reason: 'Duplicate row inside CSV' });
        continue;
      }
      seen.add(key);

      const mediaType = classifyReadFormat({
        title: fullTitle,
        publisher,
        binding: mediaFormat,
        genres: [tags],
      });
      const readStatus: ImportCandidate['readStatus'] = markedRead ? 'finished' : 'want_to_read';
      const notes = [
        publisher,
        inCollection ? 'In Collection' : inWishlist ? 'Wishlist' : '',
        tags,
      ]
        .filter(Boolean)
        .join(' · ');

      candidates.push({
        tempId: `clz-${i}-${key.slice(0, 16)}`,
        kind: 'read',
        domain: 'read',
        mediaType,
        title: fullTitle,
        year,
        genres: [mediaType === 'manga' ? 'Manga' : mediaType === 'comic' ? 'Comics' : 'Fiction'],
        creator: publisher || 'Publisher',
        userRating: rating,
        completed: markedRead,
        readStatus,
        dateStr,
        overview: notes || undefined,
        rowNumber: i + 1,
      });
    } else if (seriesName) {
      const baseTitle = cleanSeriesBase(seriesName) || fullTitle.replace(/\s+#\d.*$/, '').trim();
      const groupKey = normalizeImportTitle(seriesName);
      const prev = issueGroups.get(groupKey);
      if (!prev) {
        issueGroups.set(groupKey, {
          seriesTitle: baseTitle,
          seriesRaw: seriesName,
          publisher,
          year,
          readCount: markedRead ? 1 : 0,
          totalCount: 1,
          maxRating: rating,
          latestDate: dateStr,
          rowNumber: i + 1,
          formatHint: mediaFormat,
          tags,
        });
      } else {
        prev.totalCount += 1;
        if (markedRead) prev.readCount += 1;
        if (rating && (!prev.maxRating || rating > prev.maxRating)) prev.maxRating = rating;
        if (dateStr && (!prev.latestDate || dateStr > prev.latestDate)) prev.latestDate = dateStr;
      }
    }
  }

  for (const grp of issueGroups.values()) {
    const key = normalizeImportTitle(grp.seriesTitle);
    if (!key) continue;
    const mediaType = classifyReadFormat({
      title: grp.seriesRaw,
      publisher: grp.publisher,
      binding: grp.formatHint,
      genres: [grp.tags],
    });
    const isFinished = grp.readCount > 0;
    candidates.push({
      tempId: `clz-s-${grp.rowNumber}-${key.slice(0, 16)}`,
      kind: 'read',
      domain: 'read',
      mediaType,
      title: grp.seriesTitle,
      year: grp.year,
      genres: [mediaType === 'manga' ? 'Manga' : 'Comics'],
      creator: grp.publisher || 'Publisher',
      userRating: grp.maxRating,
      completed: isFinished,
      readStatus: isFinished ? 'finished' : 'want_to_read',
      totalUnits: grp.totalCount,
      dateStr: grp.latestDate,
      overview: `${grp.seriesRaw} · ${grp.readCount}/${grp.totalCount} issues logged`,
      rowNumber: grp.rowNumber,
    });
  }

  return {
    source: 'comic-geeks-csv',
    sourceLabel: 'League of Comic Geeks CSV',
    candidates,
    skipped,
  };
}

function parseCueLibraryCsv(rows: string[][], headers: Record<string, number>): ParsedImportBatch {
  const candidates: ImportCandidate[] = [];
  const skipped: SkippedImportRow[] = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const title = cell(r, headers, 'Title');
    if (!title) continue;
    const domainRaw = cell(r, headers, 'Domain').toLowerCase();
    const typeRaw = cell(r, headers, 'Type').toLowerCase();
    const statusRaw = cell(r, headers, 'Status').toLowerCase();
    const creator = cell(r, headers, 'Publisher / Studio') || undefined;
    const year = parseYear(cell(r, headers, 'Release Year'), 2024);
    const userRating = parseStarRatingFive(cell(r, headers, 'My Rating'));
    const dateStr = normalizeImportDateIso(
      cell(r, headers, 'Finished Date') || cell(r, headers, 'Date Purchased')
    );
    const notes = cell(r, headers, 'Notes') || undefined;

    let kind: ImportCandidate['kind'] = 'movie';
    let mediaType: ImportCandidate['mediaType'] = 'movie';
    if (domainRaw === 'play' || typeRaw === 'game') {
      kind = 'game';
      mediaType = 'game';
    } else if (domainRaw === 'read' || ['comic', 'manga', 'novel'].includes(typeRaw)) {
      kind = 'read';
      mediaType = typeRaw === 'comic' ? 'comic' : typeRaw === 'manga' ? 'manga' : 'novel';
    } else if (typeRaw === 'anime') {
      kind = 'show';
      mediaType = 'anime';
    } else if (typeRaw === 'tv show' || typeRaw === 'show' || typeRaw === 'series') {
      kind = 'show';
      mediaType = 'tv';
    }

    const completed =
      statusRaw === 'finished' || statusRaw === 'watched' || statusRaw === 'completed';

    candidates.push({
      tempId: `cuecsv-${i}-${normalizeImportTitle(title).slice(0, 16)}`,
      kind,
      domain: kind === 'read' ? 'read' : kind === 'game' ? 'play' : 'watch',
      mediaType,
      title,
      year,
      genres: [
        mediaType === 'anime'
          ? 'Anime'
          : kind === 'show'
            ? 'Series'
            : kind === 'game'
              ? 'Video Game'
              : mediaType === 'comic'
                ? 'Comics'
                : mediaType === 'manga'
                  ? 'Manga'
                  : kind === 'read'
                    ? 'Fiction'
                    : 'Feature Film',
      ],
      creator,
      userRating,
      completed,
      readStatus:
        kind === 'read'
          ? completed
            ? 'finished'
            : statusRaw === 'reading'
              ? 'reading'
              : 'want_to_read'
          : undefined,
      dateStr,
      overview: notes,
      rowNumber: i + 1,
    });
  }

  return {
    source: 'cue-library-csv',
    sourceLabel: 'Cue Library CSV',
    candidates,
    skipped,
  };
}

export function parseImportFile(rawText: string, fileName = ''): ParsedImportBatch {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      source: 'unknown',
      sourceLabel: 'Empty Input',
      candidates: [],
      skipped: [],
      error: 'Select a CSV, JSON, or TXT log file or paste text to preview.',
    };
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return parseJsonImport(trimmed);
    } catch {
      return {
        source: 'unknown',
        sourceLabel: 'Invalid JSON',
        candidates: [],
        skipped: [],
        error: 'Malformed JSON file or pasted text.',
      };
    }
  }

  if (trimmed.startsWith('<') && /<myanimelist>/i.test(trimmed)) {
    return parseMalXml(trimmed);
  }

  // Detect Google Calendar Schedule/Agenda plain-text exports before CSV parsing
  if (
    /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\s+\d{4},\s+(?:mon|tue|wed|thu|fri|sat|sun)\b/i.test(
      trimmed
    )
  ) {
    return parseTextFinishedLog(trimmed, fileName);
  }

  const rows = parseCsvRows(trimmed);
  if (rows.length >= 2) {
    const headers = buildHeaderIndex(rows[0]);

    if (
      headers['const'] !== undefined ||
      headers['titletype'] !== undefined ||
      headers['imdbrating'] !== undefined ||
      headers['yourrating'] !== undefined
    ) {
      return parseImdbCsv(rows, headers, fileName);
    }

    if (headers['titleid'] !== undefined) {
      if (headers['prompttype'] !== undefined || headers['dismissaldate'] !== undefined) {
        return {
          source: 'unknown',
          sourceLabel: 'IMDb Dismissals Log',
          candidates: [],
          skipped: [],
          error:
            'This looks like an IMDb recommendation dismissals log (IMDbPersonalization.Dismissals.csv). Upload IMDbRatings.UserRatings.csv or a Watchlist/List export instead.',
        };
      }
      return parseImdbAccountExportCsv(rows, headers, fileName);
    }

    if (
      headers['letterboxduri'] !== undefined ||
      (headers['name'] !== undefined && headers['year'] !== undefined)
    ) {
      return parseLetterboxdCsv(rows, headers, fileName);
    }

    if (headers['exclusiveshelf'] !== undefined || headers['authorlf'] !== undefined || headers['bookid'] !== undefined) {
      return parseGoodreadsCsv(rows, headers);
    }

    if (headers['fulltitle'] !== undefined && (headers['publishername'] !== undefined || headers['markedread'] !== undefined)) {
      return parseComicGeeksCsv(rows, headers);
    }

    if (headers['domain'] !== undefined && headers['type'] !== undefined && headers['title'] !== undefined) {
      return parseCueLibraryCsv(rows, headers);
    }

    // Generic Title + Type fallback CSV
    if (headers['title'] !== undefined) {
      return parseImdbCsv(rows, headers, fileName);
    }
  }

  if (looksLikeTextFinishedLog(trimmed, fileName)) {
    return parseTextFinishedLog(trimmed, fileName);
  }

  return {
    source: 'unknown',
    sourceLabel: 'Unrecognized Import',
    candidates: [],
    skipped: [],
    error: 'Unrecognized format. Supported: IMDb CSV, Letterboxd CSV, Goodreads CSV, JSON backups, and .txt finished logs.',
  };
}

function inferComicPublisher(title: string, explicitCreator?: string): string | undefined {
  if (explicitCreator && explicitCreator !== 'Author') return explicitCreator;
  const t = normalizeFoldLower(title);
  if (
    /\b(?:dc compact|superman|batman|wonder woman|green lantern|the flash|flash:|justice league|catwoman|poison ivy|watchmen|absolute power|harley quinn|aquaman|nightwing|teen titans)\b/.test(
      t
    )
  ) {
    return 'DC Comics';
  }
  if (
    /\b(?:avengers|x-men|spider-man|thor|hulk|captain america|daredevil|wolverine|hawkeye|the vision|secret wars|fantastic four|venom|young avengers|war of kings|ultimates|iron man|moon knight|black panther|punisher)\b/.test(
      t
    )
  ) {
    return 'Marvel Comics';
  }
  if (/\b(?:he-man|hellboy|sin city)\b/.test(t)) return 'Dark Horse Comics';
  if (/\b(?:power rangers|marian heretic)\b/.test(t)) return 'BOOM! Studios';
  if (/\b(?:invincible|walking dead|spawn|night fever|monstress)\b/.test(t)) return 'Image Comics';
  return undefined;
}

export function annotateImportDuplicates(
  candidates: ImportCandidate[],
  state: CueStoreState
): ImportCandidate[] {
  return candidates.map((c) => {
    if (c.needsResolution && !c.externalConst && !c.imdbId && !c.tmdbId && !c.malId) {
      return c;
    }

    if (c.kind === 'show') {
      const existingId = findMatchingShowId(state, {
        id: c.tmdbId ? `tmdb-tv-${c.tmdbId}` : undefined,
        tmdbId: c.tmdbId,
        imdbId: c.imdbId || (c.externalConst && /^tt\d+/i.test(c.externalConst) ? c.externalConst : undefined),
        malId: c.malId,
        anilistId: c.anilistId,
        title: c.title,
        year: c.year,
      });
      return existingId &&
        state.shows[existingId] &&
        Boolean(state.showProgress[existingId]?.bookmarked)
        ? { ...c, existingId, existingTitle: state.shows[existingId].title }
        : c;
    }

    if (c.kind === 'movie') {
      const existingId = findMatchingMovieId(state, {
        id: c.tmdbId ? `tmdb-movie-${c.tmdbId}` : undefined,
        tmdbId: c.tmdbId,
        imdbId: c.imdbId || (c.externalConst && /^tt\d+/i.test(c.externalConst) ? c.externalConst : undefined),
        title: c.title,
        year: c.year,
      });
      return existingId &&
        state.movies[existingId] &&
        Boolean(state.movieProgress[existingId])
        ? { ...c, existingId, existingTitle: state.movies[existingId].title }
        : c;
    }

    if (c.kind === 'read') {
      const format: ReadItem['format'] =
        c.mediaType === 'manga' ? 'manga' : c.mediaType === 'comic' ? 'comic' : 'novel';
      const candIsbn = c.externalConst ? extractCleanIsbn(c.externalConst) : '';
      const existingId = findMatchingReadId(state, {
        isbn: candIsbn || undefined,
        malId: c.malId,
        anilistId: c.anilistId,
        format,
        title: c.title,
        year: c.year,
      });
      return existingId &&
        state.readItems[existingId] &&
        Boolean(state.readProgress[existingId]?.bookmarked)
        ? { ...c, existingId, existingTitle: state.readItems[existingId].title }
        : c;
    }

    const existingId = findMatchingGameId(state, {
      imdbId: c.imdbId || (c.externalConst && /^tt\d+/i.test(c.externalConst) ? c.externalConst : undefined),
      title: c.title,
      year: c.year,
    });
    return existingId &&
      state.games[existingId] &&
      Boolean(state.gameProgress[existingId]?.bookmarked)
      ? { ...c, existingId, existingTitle: state.games[existingId].title }
      : c;
  });
}

export function buildFallbackShow(c: ImportCandidate): Show {
  const id = c.tmdbId
    ? `tmdb-tv-${c.tmdbId}`
    : slugifyImportId('imp-show', c.title, c.externalConst);
  const runtime = c.runtime || 45;
  const poster = c.posterUrl || '';
  const finalMediaType: 'tv' | 'anime' = c.mediaType === 'anime' ? 'anime' : 'tv';
  const baseGenres = c.genres.length > 0 ? [...c.genres] : [finalMediaType === 'anime' ? 'Anime' : 'Drama'];
  if (finalMediaType === 'anime' && !baseGenres.some((g) => g.toLowerCase() === 'anime')) {
    baseGenres.unshift('Anime');
  }
  const seasonNums = [
    ...(c.seasonDates ? Object.keys(c.seasonDates).map(Number) : []),
    ...(c.pendingShowSync?.seasonWatchedCounts
      ? Object.keys(c.pendingShowSync.seasonWatchedCounts).map(Number)
      : []),
    ...(c.pendingShowSync?.seasonRatings
      ? Object.keys(c.pendingShowSync.seasonRatings).map(Number)
      : []),
  ].filter((n) => Number.isFinite(n) && n >= 1);
  const maxSeason = seasonNums.length > 0 ? Math.max(...seasonNums) : 1;
  const seasons = Array.from({ length: maxSeason }, (_, idx) => {
    const sNum = idx + 1;
    const airIso = c.seasonDates?.[sNum]?.slice(0, 10) || `${c.year}-01-01`;
    const epTotalForSeason = Math.max(1, c.pendingShowSync?.seasonWatchedCounts?.[sNum] || 1);
    return {
      number: sNum,
      episodes: Array.from({ length: epTotalForSeason }, (_, epIdx) => ({
        id: `${id}-s${sNum}e${epIdx + 1}`,
        season: sNum,
        number: epIdx + 1,
        title: `Episode ${epIdx + 1}`,
        airdate: airIso,
        runtime,
        stillUrl: poster,
        overview: '',
      })),
    };
  });
  return {
    id,
    ...(c.tmdbId ? { tmdbId: c.tmdbId } : {}),
    ...(c.tvdbId ? { tvdbId: c.tvdbId } : {}),
    ...(c.imdbId ? { imdbId: c.imdbId } : {}),
    ...(c.malId ? { malId: c.malId } : {}),
    ...(c.anilistId ? { anilistId: c.anilistId } : {}),
    importPendingHydration: true,
    ...(c.pendingShowSync ? { importSync: c.pendingShowSync } : {}),
    title: c.title,
    year: c.year,
    genres: baseGenres,
    rating: c.communityRating || 7.8,
    mediaType: finalMediaType,
    posterUrl: poster,
    backdropUrl: poster,
    overview: c.overview || `${c.title} (${c.year}).`,
    runtimeAvg: runtime,
    network: 'Streaming',
    totalEpisodes: seasons.reduce((acc, s) => acc + s.episodes.length, 0),
    seasons,
    cast: [],
  };
}

export function buildFallbackMovie(c: ImportCandidate): Movie {
  const id = c.tmdbId
    ? `tmdb-movie-${c.tmdbId}`
    : slugifyImportId('imp-movie', c.title, c.externalConst);
  const poster = c.posterUrl || '';
  return {
    id,
    ...(c.tmdbId ? { tmdbId: c.tmdbId } : {}),
    ...(c.imdbId ? { imdbId: c.imdbId } : {}),
    importPendingHydration: true,
    title: c.title,
    year: c.year,
    genres: c.genres.length > 0 ? c.genres : ['Feature Film'],
    rating: c.communityRating || 7.8,
    runtime: c.runtime || 120,
    director: c.creator || 'Feature Film',
    posterUrl: poster,
    backdropUrl: poster,
    overview: c.overview || `${c.title} (${c.year}).`,
    releaseDate: `${c.year}-01-01`,
    cast: [],
  };
}

export function buildFallbackReadItem(c: ImportCandidate): ReadItem {
  const id = slugifyImportId('imp-read', c.title, c.externalConst);
  const format = c.mediaType === 'manga' ? 'manga' : c.mediaType === 'comic' ? 'comic' : 'novel';
  const totalUnits = c.totalUnits || (format === 'comic' ? 12 : format === 'manga' ? 100 : 24);
  const cover = c.posterUrl || '';
  const cleanIsbn = c.externalConst ? extractCleanIsbn(c.externalConst) : '';
  const inferredPub = format === 'comic' ? inferComicPublisher(c.title, c.creator) : undefined;
  const isCollected =
    format === 'comic' &&
    /\b(?:omnibus|compendium|complete\s+collection|epic\s+collection|dc\s+compact(?:\s+comics)?|compact\s+(?:comics|edition)|tpb|tp|trade\s+paperback|hardcover|hc|deluxe\s+edition|absolute|box\s+set|collected|vol(?:ume)?\.?\s*\d+|book\s+(?:one|two|three|four|five|\d+))\b/i.test(
      c.title
    );
  const resolvedCreator = c.creator || inferredPub || 'Author';
  return {
    id,
    format,
    unit: format === 'comic' ? 'issues' : 'chapters',
    title: c.title,
    creator: resolvedCreator,
    year: c.year,
    totalUnits,
    totalUnitsSource: c.totalUnits && c.malId ? 'api' : 'estimated',
    baseTotalUnits: totalUnits,
    ...(c.malId ? { malId: c.malId } : {}),
    ...(c.anilistId ? { anilistId: c.anilistId } : {}),
    importPendingHydration: true,
    ...(c.pendingReadSync ? { importSync: c.pendingReadSync } : {}),
    genres: c.genres.length > 0 ? c.genres : [format === 'comic' ? 'Comics' : 'Fiction'],
    rating: c.communityRating ? Number((c.communityRating / 2).toFixed(1)) : 4.3,
    coverUrl: cover,
    backdropUrl: cover,
    overview: c.overview || `${c.title} · ${resolvedCreator}.`,
    ...(isCollected ? { comicKind: 'collection' as const } : {}),
    ...(inferredPub ? { comicPublisher: inferredPub } : {}),
    ...(cleanIsbn ? { isbn: cleanIsbn } : {}),
  };
}

export function buildFallbackGameItem(c: ImportCandidate): GameItem {
  const id = slugifyImportId('imp-game', c.title, c.externalConst);
  const known = lookupKnownGameChapters(c.title);
  const cover = c.posterUrl || '';
  const platforms: GamePlatform[] = c.platformHint
    ? Array.from(new Set<GamePlatform>([c.platformHint, 'PC', 'PS5']))
    : ['PC', 'PS5'];
  return {
    id,
    ...(c.imdbId ? { imdbId: c.imdbId } : {}),
    importPendingHydration: true,
    title: c.title,
    developer: c.creator || 'Studio',
    year: c.year,
    genres: c.genres.length > 0 ? c.genres : ['Video Game'],
    rating: c.communityRating ? Number((c.communityRating / 2).toFixed(1)) : 4.5,
    platforms,
    coverUrl: cover,
    backdropUrl: cover,
    overview: c.overview || `${c.title} (${c.year}).`,
    totalChapters: known?.totalChapters,
    chapterUnit: known?.unit,
    chapterSource: known?.source,
    chapterNote: known?.note,
  };
}
