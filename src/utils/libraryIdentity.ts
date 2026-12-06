import type { LiveSearchResult } from '../services/mediaApi';
import type {
  ComicEditionRecord,
  CueStoreState,
  ReadItem,
  ReadProgress,
} from '../types';
import {
  findKnownComicEditionByIsbn,
  getCuratedComicEditionRecords,
  getKnownComicEditionSpec,
  normalizeComicEditionId,
} from './editions';

export function normalizeImportTitle(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[:/\\\-–—_.,!?'’"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractCleanIsbn(raw: string): string {
  const cleaned = raw.replace(/[^0-9Xx]/g, '').toUpperCase();
  if (cleaned.length === 13 || cleaned.length === 10) return cleaned;
  return '';
}

export function canonicalImportReadKey(rawTitle: string): string {
  let s = rawTitle
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[/\\]/g, ' ');

  const colonIdx = s.indexOf(':');
  if (colonIdx > 4) {
    const editionSuffixMatch = s.match(
      /:\s*(?:dc\s+compact(?:\s+comics)?(?:\s+edition)?|compact\s+(?:comics|edition)|omnibus|compendium|complete\s+collection|epic\s+collection|deluxe(?:\s+edition)?|absolute(?:\s+edition)?|collector'?s?\s+edition|trade\s+paperback|tpb|tp|hardcover|hc|paperback|box\s+set|a\s+novel|a\s+memoir|graphic\s+novel|vol(?:ume)?\.?\s*\d+|book\s+(?:\d+|one|two|three|four|five)|#\d+).*$/i
    );
    if (editionSuffixMatch && editionSuffixMatch.index !== undefined) {
      const before = s.slice(0, editionSuffixMatch.index);
      const volKeep = editionSuffixMatch[0].match(
        /\b(?:vol(?:ume)?\.?\s*\d+|book\s+(?:\d+|one|two|three|four|five)|#\d+)\b/i
      );
      s = volKeep ? `${before} ${volKeep[0]}` : before;
    }
  }

  return s
    .replace(/\b(?:volume)\b/g, 'vol')
    .replace(/\bbook\s+one\b/g, ' ')
    .replace(/\bbook\s+two\b/g, 'vol 2')
    .replace(/\bbook\s+three\b/g, 'vol 3')
    .replace(/\bbook\s+four\b/g, 'vol 4')
    .replace(/\bbook\s+five\b/g, 'vol 5')
    .replace(/\b(?:vol\.?\s*1|book\s+1)\b/g, ' ')
    .replace(
      /\b(?:dc\s+compact(?:\s+comics)?(?:\s+edition)?|compact\s+(?:comics|edition)|omnibus|compendium|complete\s+collection|epic\s+collection|deluxe\s+edition|collector'?s?\s+edition|trade\s+paperback|tpb|tp|hardcover|hc|paperback|box\s+set|edition|printing)\b/g,
      ' '
    )
    .replace(/[:\-–—_.,!?'"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalComicSeriesBaseKey(rawTitle: string): string {
  return canonicalImportReadKey(rawTitle)
    .replace(/\b(?:vol\.?\s*\d+|book\s+\d+|#\d+)\b.*$/i, ' ')
    .replace(/\bby\s+[a-z0-9\s.&]+$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferComicEditionFromTitle(
  rawTitle: string
): 'compact' | 'omnibus' | 'hardcover' | 'tpb' | undefined {
  const lower = rawTitle.toLowerCase();
  if (/\b(?:dc\s+compact|compact\s+(?:comics|edition))\b/.test(lower)) return 'compact';
  if (/\bomnibus\b/.test(lower)) return 'omnibus';
  if (/\b(?:hc|hardcover|deluxe\s+edition|absolute)\b/.test(lower)) return 'hardcover';
  if (/\b(?:tp|tpb|trade\s+paperback)\b/.test(lower)) return 'tpb';
  return undefined;
}

export function extractExplicitComicVolNumber(rawTitle: string): number | undefined {
  const lower = rawTitle.toLowerCase();
  const wordNums: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
  };
  const m = lower.match(/\b(?:vol(?:ume)?\.?\s*|book\s+)(\d+|one|two|three|four|five|six)\b/i);
  if (!m) return undefined;
  return wordNums[m[1].toLowerCase()] ?? Number(m[1]);
}

function extractImdbIdFromString(raw?: string): string | undefined {
  const m = raw?.match(/(tt\d{5,12})/i);
  return m ? m[1].toLowerCase() : undefined;
}

/** Finds an existing Show ID in state using canonical external IDs first, then normalized title/year. */
export function findMatchingShowId(
  state: CueStoreState,
  query: {
    id?: string;
    tmdbId?: number;
    tvmazeId?: number;
    anilistId?: number;
    imdbId?: string;
    malId?: number;
    title: string;
    year?: number;
  }
): string | undefined {
  if (query.id && state.shows[query.id]) return query.id;
  if (query.tmdbId && state.shows[`tmdb-tv-${query.tmdbId}`]) return `tmdb-tv-${query.tmdbId}`;

  const qImdb = query.imdbId?.trim().toLowerCase() || extractImdbIdFromString(query.id);
  const qNorm = normalizeImportTitle(query.title);
  const titleMatches: Array<{ id: string; year: number }> = [];

  for (const id of state.showOrder) {
    const s = state.shows[id];
    if (!s) continue;
    if (query.tmdbId && s.tmdbId === query.tmdbId) return id;
    if (query.tvmazeId && s.tvmazeId === query.tvmazeId) return id;
    if (query.anilistId && s.anilistId === query.anilistId) return id;
    if (
      query.malId &&
      (s.malId === query.malId || s.importSync?.mergedMalIds?.includes(query.malId))
    ) {
      return id;
    }
    if (qImdb) {
      const sImdb = s.imdbId?.toLowerCase() || extractImdbIdFromString(id);
      if (sImdb === qImdb) return id;
    }
    if (qNorm && normalizeImportTitle(s.title) === qNorm) {
      titleMatches.push({ id, year: s.year || 0 });
    }
  }

  if (titleMatches.length === 1) return titleMatches[0].id;
  if (titleMatches.length > 1) {
    const byYear = query.year
      ? titleMatches.find((m) => !m.year || Math.abs(m.year - query.year!) <= 2)
      : undefined;
    return byYear?.id || titleMatches[0].id;
  }
  return undefined;
}

/** Finds an existing Movie ID in state using canonical external IDs first, then normalized title+year. */
export function findMatchingMovieId(
  state: CueStoreState,
  query: {
    id?: string;
    tmdbId?: number;
    itunesId?: number;
    imdbId?: string;
    title: string;
    year?: number;
  }
): string | undefined {
  if (query.id && state.movies[query.id]) return query.id;
  if (query.tmdbId && state.movies[`tmdb-movie-${query.tmdbId}`]) {
    return `tmdb-movie-${query.tmdbId}`;
  }

  const qImdb = query.imdbId?.trim().toLowerCase() || extractImdbIdFromString(query.id);
  const qNorm = normalizeImportTitle(query.title);
  const titleMatches: Array<{ id: string; year: number }> = [];

  for (const id of state.movieOrder) {
    const m = state.movies[id];
    if (!m) continue;
    if (query.tmdbId && m.tmdbId === query.tmdbId) return id;
    if (query.itunesId && m.itunesId === query.itunesId) return id;
    if (qImdb) {
      const mImdb = m.imdbId?.toLowerCase() || extractImdbIdFromString(id);
      if (mImdb === qImdb) return id;
    }
    if (qNorm && normalizeImportTitle(m.title) === qNorm) {
      titleMatches.push({ id, year: m.year || 0 });
    }
  }

  if (titleMatches.length > 0) {
    if (query.year) {
      const exactYear = titleMatches.find((m) => !m.year || Math.abs(m.year - query.year!) <= 2);
      if (exactYear) return exactYear.id;
    } else {
      return titleMatches[0].id;
    }
  }
  return undefined;
}

/** Extracts all known clean ISBNs associated with a ReadItem (item.isbn, id, saved editions, curated specs). */
export function collectReadItemIsbns(r: ReadItem): string[] {
  const out = new Set<string>();
  const add = (raw?: string) => {
    if (!raw) return;
    const c = extractCleanIsbn(raw);
    if (c) out.add(c);
  };
  add(r.isbn);
  const idIsbn = r.id.match(/(97[89]\d{10}|\d{9}[0-9Xx])/)?.[1];
  add(idIsbn);
  for (const ed of r.editions || []) add(ed.isbn);
  if (r.format === 'comic') {
    const spec = getKnownComicEditionSpec(r.title);
    for (const ed of spec?.editions || []) add(ed.isbn);
  }
  return Array.from(out);
}

/** Finds an existing ReadItem ID in state using ISBN, edition ISBN, MAL/AniList/OL ID, canonical title, or comic series rules. */
export function findMatchingReadId(
  state: CueStoreState,
  query: {
    id?: string;
    isbn?: string;
    malId?: number;
    anilistId?: number;
    openLibraryKey?: string;
    format?: ReadItem['format'];
    comicKind?: 'series' | 'collection';
    title: string;
    year?: number;
  }
): string | undefined {
  if (query.id && state.readItems[query.id]) return query.id;

  const qIsbn = query.isbn ? extractCleanIsbn(query.isbn) : '';
  const knownIsbnMatch = qIsbn ? findKnownComicEditionByIsbn(qIsbn) : undefined;
  const qNorm = normalizeImportTitle(query.title);
  const qCanon = canonicalImportReadKey(query.title);
  const qBaseKey = query.format === 'comic' ? canonicalComicSeriesBaseKey(query.title) : '';
  const candEdition = query.format === 'comic' ? inferComicEditionFromTitle(query.title) : undefined;
  const candVol = query.format === 'comic' ? extractExplicitComicVolNumber(query.title) : undefined;

  let unbookmarkedIsbnMatch: string | undefined;
  let canonMatchId: string | undefined;
  let comicBaseMatchId: string | undefined;

  for (const id of state.readOrder) {
    const r = state.readItems[id];
    if (!r) continue;
    const isBookmarked = Boolean(state.readProgress[id]?.bookmarked);
    if (query.malId && r.malId === query.malId) return id;
    if (query.anilistId && r.anilistId === query.anilistId) return id;
    if (query.openLibraryKey && r.openLibraryKey === query.openLibraryKey) return id;

    if (qIsbn) {
      const rIsbns = collectReadItemIsbns(r);
      const directMatch = rIsbns.includes(qIsbn);
      const specKeyMatch = Boolean(
        knownIsbnMatch &&
          r.format === 'comic' &&
          canonicalImportReadKey(r.title).replace(/\s+/g, ' ') ===
            canonicalImportReadKey(knownIsbnMatch.canonicalKey).replace(/\s+/g, ' ')
      );
      if (directMatch || specKeyMatch) {
        if (isBookmarked) return id;
        if (!unbookmarkedIsbnMatch) unbookmarkedIsbnMatch = id;
      }
    }

    const rNorm = normalizeImportTitle(r.title);
    const sameFormatOrNovel = !query.format || r.format === query.format;
    if (qNorm && rNorm === qNorm && sameFormatOrNovel) {
      if (isBookmarked) return id;
      if (!canonMatchId) canonMatchId = id;
    }
    if (qNorm && rNorm === qNorm && !canonMatchId) {
      canonMatchId = id;
    }
    if (qCanon && canonicalImportReadKey(r.title) === qCanon && sameFormatOrNovel) {
      if (isBookmarked && !canonMatchId) canonMatchId = id;
      else if (!canonMatchId) canonMatchId = id;
    }

    if (!comicBaseMatchId && query.format === 'comic' && r.format === 'comic' && qBaseKey) {
      if (canonicalComicSeriesBaseKey(r.title) === qBaseKey) {
        const rp = state.readProgress[id];
        const existingEdition = rp?.edition || inferComicEditionFromTitle(r.title);
        const existingVol = extractExplicitComicVolNumber(r.title);
        if (candEdition && existingEdition === candEdition) {
          if (!candVol || !existingVol || candVol === existingVol) {
            comicBaseMatchId = id;
          }
        } else {
          const isSingleBookOrVol1 = (!candVol || candVol === 1) && candEdition !== 'omnibus';
          if (isSingleBookOrVol1 && (r.comicKind === 'series' || query.comicKind === 'series')) {
            comicBaseMatchId = id;
          }
        }
      }
    }
  }

  return unbookmarkedIsbnMatch || canonMatchId || comicBaseMatchId;
}

/** Finds an existing GameItem ID in state using canonical external IDs first, then normalized title. */
export function findMatchingGameId(
  state: CueStoreState,
  query: {
    id?: string;
    igdbId?: number;
    steamAppId?: number;
    imdbId?: string;
    title: string;
    year?: number;
  }
): string | undefined {
  if (query.id && state.games[query.id]) return query.id;

  const qImdb = query.imdbId?.trim().toLowerCase() || extractImdbIdFromString(query.id);
  const qNorm = normalizeImportTitle(query.title);

  for (const id of state.gameOrder) {
    const g = state.games[id];
    if (!g) continue;
    if (query.igdbId && g.igdbId === query.igdbId) return id;
    if (query.steamAppId && g.steamAppId === query.steamAppId) return id;
    if (qImdb) {
      const gImdb = g.imdbId?.toLowerCase() || extractImdbIdFromString(id);
      if (gImdb === qImdb) return id;
    }
    if (qNorm && normalizeImportTitle(g.title) === qNorm) return id;
  }
  return undefined;
}

/** Maps a LiveSearchResult to any stored item ID in state (even if not bookmarked yet). */
export function findAnyStoredIdForLiveResult(
  state: CueStoreState,
  item: LiveSearchResult
): string | undefined {
  if (item.kind === 'show') {
    const numExt = Number(item.externalId);
    return findMatchingShowId(state, {
      id: item.id,
      tmdbId: item.source === 'tmdb' && Number.isFinite(numExt) ? numExt : undefined,
      tvmazeId: item.source === 'tvmaze' && Number.isFinite(numExt) ? numExt : undefined,
      anilistId: item.source === 'anilist' && Number.isFinite(numExt) ? numExt : undefined,
      title: item.title,
      year: item.year,
    });
  }
  if (item.kind === 'movie') {
    const numExt = Number(item.externalId);
    return findMatchingMovieId(state, {
      id: item.id,
      tmdbId: item.source === 'tmdb' && Number.isFinite(numExt) ? numExt : undefined,
      itunesId: item.source === 'itunes' && Number.isFinite(numExt) ? numExt : undefined,
      title: item.title,
      year: item.year,
    });
  }
  if (item.kind === 'read') {
    const format: ReadItem['format'] =
      item.mediaType === 'manga' ? 'manga' : item.mediaType === 'comic' ? 'comic' : 'novel';
    const numExt = Number(item.externalId);
    return findMatchingReadId(state, {
      id: item.id,
      isbn: item.isbn,
      anilistId: item.source === 'anilist' && Number.isFinite(numExt) ? numExt : undefined,
      openLibraryKey:
        item.source === 'openlibrary' && typeof item.externalId === 'string'
          ? item.externalId
          : undefined,
      format,
      comicKind: item.comicKind,
      title: item.title,
      year: item.year,
    });
  }
  return findMatchingGameId(state, {
    id: item.id,
    igdbId: item.igdbId,
    steamAppId: item.steamAppId,
    title: item.title,
    year: item.year,
  });
}

/** Returns the bookmarked library ID matching a LiveSearchResult across canonical IDs & titles. */
export function findMatchingLibraryIdForLiveResult(
  state: CueStoreState,
  item: LiveSearchResult
): string | undefined {
  const id = findAnyStoredIdForLiveResult(state, item);
  if (!id) return undefined;
  if (item.kind === 'show') return state.showProgress[id]?.bookmarked ? id : undefined;
  if (item.kind === 'movie') return state.movieProgress[id] ? id : undefined;
  if (item.kind === 'read') return state.readProgress[id]?.bookmarked ? id : undefined;
  return state.gameProgress[id]?.bookmarked ? id : undefined;
}

export interface ComicIsbnEditionMatch {
  existingId: string;
  existingItem: ReadItem;
  existingProgress?: ReadProgress;
  matchedEdition: ComicEditionRecord;
  alreadyOnEdition: boolean;
}

/** Checks whether a scanned/searched comic ISBN matches an existing comic (or one of its editions) in the user's library. */
export function findComicEditionMatchForIsbn(
  state: CueStoreState,
  item: LiveSearchResult
): ComicIsbnEditionMatch | null {
  const qIsbn = extractCleanIsbn(item.isbn || '');
  if (!qIsbn || item.kind !== 'read' || item.mediaType !== 'comic') return null;

  const existingId = findMatchingReadId(state, {
    id: item.id,
    isbn: qIsbn,
    format: 'comic',
    comicKind: item.comicKind,
    title: item.title,
    year: item.year,
  });
  if (!existingId) return null;

  const existingItem = state.readItems[existingId];
  const existingProgress = state.readProgress[existingId];
  if (!existingItem || !existingProgress?.bookmarked) return null;

  const curatedList = getCuratedComicEditionRecords(existingItem);
  const knownMatch = findKnownComicEditionByIsbn(qIsbn);
  const inferredFormat = inferComicEditionFromTitle(item.title) || 'tpb';

  const matchedFromCatalog = curatedList.find(
    (e) => e.isbn && extractCleanIsbn(e.isbn) === qIsbn
  );
  const matchedEdition: ComicEditionRecord =
    matchedFromCatalog ||
    knownMatch?.edition || {
      id: `isbn-${qIsbn}`,
      format: inferredFormat,
      category: inferredFormat === 'omnibus' ? 'hardcover' : inferredFormat,
      title: item.title,
      shortLabel:
        inferredFormat === 'compact'
          ? 'DC Compact TPB'
          : inferredFormat === 'omnibus'
            ? 'Omnibus'
            : inferredFormat === 'hardcover'
              ? 'Hardcover'
              : 'Standard TPB',
      subtitle: item.subtitle || item.overview.slice(0, 90),
      issueCount: Math.max(1, item.totalUnits || existingItem.totalUnits),
      coverUrl: item.posterUrl || undefined,
      year: item.year,
      publisher: item.comicPublisher,
      isbn: qIsbn,
      source: 'openlibrary',
    };

  const activeEdition =
    curatedList.find((e) => e.id === existingProgress.editionId) ||
    curatedList.find(
      (e) => e.category === normalizeComicEditionId(existingProgress.edition)
    );

  const alreadyOnEdition = Boolean(
    existingId === item.id ||
      existingProgress.editionId === matchedEdition.id ||
      (activeEdition?.isbn && extractCleanIsbn(activeEdition.isbn) === qIsbn) ||
      (existingItem.isbn && extractCleanIsbn(existingItem.isbn) === qIsbn)
  );

  return {
    existingId,
    existingItem,
    existingProgress,
    matchedEdition,
    alreadyOnEdition,
  };
}

/** Finds another bookmarked comic in the library representing the same edition/series as `readId`. */
export function findDuplicateComicMatch(
  state: CueStoreState,
  readId: string
): { duplicateId: string; duplicateItem: ReadItem } | null {
  const current = state.readItems[readId];
  if (!current || current.format !== 'comic') return null;

  const curIsbns = new Set(collectReadItemIsbns(current));
  const curCanon = canonicalImportReadKey(current.title);

  for (const otherId of state.readOrder) {
    if (otherId === readId) continue;
    const other = state.readItems[otherId];
    if (!other || other.format !== 'comic') continue;
    if (!state.readProgress[otherId]?.bookmarked) continue;

    const otherIsbns = collectReadItemIsbns(other);
    if (otherIsbns.some((isbn) => curIsbns.has(isbn))) {
      return { duplicateId: otherId, duplicateItem: other };
    }
    if (curCanon && canonicalImportReadKey(other.title) === curCanon) {
      return { duplicateId: otherId, duplicateItem: other };
    }
  }
  return null;
}
