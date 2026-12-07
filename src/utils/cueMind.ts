import { getAllCuratedDiscoverCandidates, getCollectionsForTitle } from '../data/discoverCollections';
import { COMIC_ISSUE_CACHE_VERSION, type LiveSearchResult } from '../services/mediaApi';
import type { CueStoreState, MediaDomain, PersonalMood } from '../types';
import { evaluateCustomListProgress } from './containers';
import { resolveComicEditionCover } from './editions';
import {
  cleanDisplayGenres,
  formatEpisodeCode,
  getReadStats,
  getShowStats,
  isMovieReleased,
} from './stats';

export const CUE_MIND_UNLOCK_THRESHOLD = 5;

export type MindIntent = 'auto' | 'quick' | 'deep' | 'finish';
export type DiscoverMindScope = 'all' | MediaDomain;

export interface TasteAnchorTitle {
  id: string;
  kind: 'show' | 'movie' | 'read' | 'game';
  domain: MediaDomain;
  title: string;
  rating?: number;
  genres: string[];
  creator?: string;
  tmdbId?: number;
  cast?: string[];
  year?: number;
}

export interface CueTasteProfile {
  learnedEntriesCount: number;
  unlockThreshold: number;
  isUnlocked: boolean;
  trackedTitlesCount: number;
  journalCount: number;
  topGenres: string[];
  genreWeights: Record<string, number>;
  avoidGenres: string[];
  topCreators: string[];
  creatorWeights: Record<string, number>;
  topCast: string[];
  castWeights: Record<string, number>;
  topMoods: PersonalMood[];
  preferredDomains: MediaDomain[];
  underexploredDomains: MediaDomain[];
  preferredDecade?: number;
  pacePreference: 'bite-sized' | 'balanced' | 'epic';
  anchorTitles: TasteAnchorTitle[];
  summaryLine: string;
}

export interface CueMindThought {
  id: string;
  intent: Exclude<MindIntent, 'auto'>;
  tag: string;
  headline: string;
  reason: string;
  domain: MediaDomain | 'all';
  actionLabel: string;
  score?: number;
  progressPct?: number;
  metaLine?: string;
  target?: {
    kind: 'show' | 'movie' | 'read' | 'game' | 'list';
    id: string;
    title: string;
    posterUrl?: string;
  };
  requiresHeal?: boolean;
}

export interface CueMindDiscoverPick {
  id: string;
  domain: MediaDomain;
  tag: string;
  reason: string;
  matchPct: number;
  item: LiveSearchResult;
}

export interface CueMindSnapshot {
  greeting: string;
  balanceNote: string;
  brokenCoverCount: number;
  staleComicCount: number;
  taste: CueTasteProfile;
  thoughts: CueMindThought[];
}

const MOOD_GENRE_HINTS: Record<PersonalMood, string[]> = {
  mindblown: ['Sci-Fi', 'Mystery', 'Thriller', 'Psychological'],
  loved: ['Drama', 'Adventure', 'Fantasy'],
  intense: ['Action', 'Thriller', 'Crime', 'Horror'],
  cozy: ['Comedy', 'Fantasy', 'Slice of Life', 'Animation'],
  emotional: ['Drama', 'Romance'],
  funny: ['Comedy', 'Animation'],
};

const GENERIC_CREATOR_RE =
  /^(author|director|creator|series|movie|feature film|tv series|television|anime|manga|comic|novel|studio|streaming|video game|pc|ps5|xbox|switch|steam deck|marvel comics|dc comics|image comics|dark horse comics|idw publishing|various|unknown|n\/a|none)$/i;

function normTitle(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/^the\s+/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normName(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitCreditNames(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;&/]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3 && !GENERIC_CREATOR_RE.test(s));
}

function getTimeContext(): {
  greeting: string;
  windowHint: 'morning' | 'afternoon' | 'evening' | 'night';
} {
  const hr = new Date().getHours();
  if (hr >= 5 && hr < 12) return { greeting: 'Morning pulse', windowHint: 'morning' };
  if (hr >= 12 && hr < 17) return { greeting: 'Afternoon focus', windowHint: 'afternoon' };
  if (hr >= 17 && hr < 22) return { greeting: 'Evening cue', windowHint: 'evening' };
  return { greeting: 'Late-night session', windowHint: 'night' };
}

function daysSinceIso(iso?: string): number | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return null;
  return Math.max(0, (Date.now() - ts) / 86_400_000);
}

function isRecentIso(iso?: string, days = 14): boolean {
  const d = daysSinceIso(iso);
  return d !== null && d <= days;
}

function recencyMultiplier(iso?: string): number {
  const days = daysSinceIso(iso);
  if (days === null) return 1.0;
  if (days <= 7) return 1.35;
  if (days <= 30) return 1.18;
  if (days <= 90) return 1.05;
  return 1.0;
}

function averageRecordValues(rec?: Record<string | number, number>): number | undefined {
  if (!rec) return undefined;
  const vals = Object.values(rec).filter((v) => typeof v === 'number' && v > 0);
  if (vals.length === 0) return undefined;
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.round(avg * 10) / 10;
}

function ratingSignalWeight(rating?: number): number {
  if (typeof rating !== 'number' || rating <= 0) return 0;
  if (rating >= 4.5) return 4.0;
  if (rating >= 4.0) return 2.4;
  if (rating >= 3.5) return 0.8;
  if (rating <= 2.0) return -3.0;
  if (rating <= 2.5) return -1.5;
  return 0;
}

function dampenWeight(raw: number, scale = 2.15): number {
  if (raw === 0) return 0;
  return Number((Math.sign(raw) * Math.log1p(Math.abs(raw)) * scale).toFixed(2));
}

function addWeightedEntity(
  weightsMap: Map<string, { display: string; raw: number }>,
  name: string | undefined,
  weight: number
) {
  const clean = (name || '').trim();
  if (!clean || GENERIC_CREATOR_RE.test(clean)) return;
  const key = normName(clean);
  if (!key) return;
  const existing = weightsMap.get(key);
  if (existing) {
    existing.raw += weight;
  } else {
    weightsMap.set(key, { display: clean, raw: weight });
  }
}

/** Continuously computes the user's evolving taste signature from their logged history & library. */
export function computeTasteProfile(state: CueStoreState): CueTasteProfile {
  const rawGenreWeights: Record<string, number> = {};
  const creatorAccumulator = new Map<string, { display: string; raw: number }>();
  const castAccumulator = new Map<string, { display: string; raw: number }>();
  const moodCounts = new Map<PersonalMood, number>();
  const decadeWeights = new Map<number, number>();
  const domainCounts: Record<MediaDomain, number> = { watch: 0, read: 0, play: 0 };

  let trackedTitlesCount = 0;
  let quickSignals = 0;
  let epicSignals = 0;

  const anchorCandidates: Array<TasteAnchorTitle & { weight: number }> = [];
  const journalCountByMedia = new Map<string, number>();

  for (const entry of state.journalEntries || []) {
    journalCountByMedia.set(
      entry.mediaId,
      (journalCountByMedia.get(entry.mediaId) || 0) + 1
    );
    if (entry.mood) {
      moodCounts.set(entry.mood, (moodCounts.get(entry.mood) || 0) + 1);
    }
  }

  const addSignal = (opts: {
    id: string;
    kind: 'show' | 'movie' | 'read' | 'game';
    domain: MediaDomain;
    title: string;
    genres: string[];
    creators?: Array<{ name: string; factor?: number }>;
    cast?: string[];
    year?: number;
    rating?: number;
    mood?: PersonalMood;
    weight: number;
    activityIso?: string;
    pace?: 'quick' | 'epic';
    tmdbId?: number;
  }) => {
    domainCounts[opts.domain] += 1;
    const cleanedGenres = cleanDisplayGenres(opts.genres);
    const rWeight = ratingSignalWeight(opts.rating);
    const jBonus = Math.min(2.4, (journalCountByMedia.get(opts.id) || 0) * 0.8);
    const moodBonus = opts.mood
      ? opts.mood === 'loved' || opts.mood === 'mindblown'
        ? 2.0
        : 1.2
      : 0;
    const recency = recencyMultiplier(opts.activityIso);
    const baseSignal = opts.weight + rWeight + moodBonus + jBonus;
    const totalW = baseSignal * (baseSignal > 0 ? recency : 1);

    for (const g of cleanedGenres) {
      rawGenreWeights[g] = (rawGenreWeights[g] || 0) + totalW;
    }

    if (opts.mood) {
      moodCounts.set(opts.mood, (moodCounts.get(opts.mood) || 0) + 1);
      for (const mg of MOOD_GENRE_HINTS[opts.mood] || []) {
        rawGenreWeights[mg] = (rawGenreWeights[mg] || 0) + 0.65 * recency;
      }
    }

    let primaryCreator: string | undefined;
    for (const c of opts.creators || []) {
      const cleanC = (c.name || '').trim();
      if (!cleanC || GENERIC_CREATOR_RE.test(cleanC)) continue;
      if (!primaryCreator) primaryCreator = cleanC;
      addWeightedEntity(creatorAccumulator, cleanC, totalW * (c.factor ?? 1.0));
    }

    if (totalW > 1.2 && opts.cast && opts.cast.length > 0) {
      for (const actor of opts.cast.slice(0, 4)) {
        addWeightedEntity(castAccumulator, actor, totalW * 0.55);
      }
    }

    if (opts.year && opts.year >= 1950 && opts.year <= new Date().getFullYear() + 1) {
      const dec = Math.floor(opts.year / 10) * 10;
      decadeWeights.set(dec, (decadeWeights.get(dec) || 0) + Math.max(0.4, totalW));
    }

    if (opts.pace === 'quick') quickSignals += 1;
    else if (opts.pace === 'epic') epicSignals += 1;

    if (
      totalW >= 2.8 ||
      (typeof opts.rating === 'number' && opts.rating >= 4) ||
      opts.mood === 'loved' ||
      opts.mood === 'mindblown'
    ) {
      anchorCandidates.push({
        id: opts.id,
        kind: opts.kind,
        domain: opts.domain,
        title: opts.title,
        rating: opts.rating,
        genres: cleanedGenres,
        creator: primaryCreator,
        tmdbId: opts.tmdbId,
        cast: opts.cast?.slice(0, 3),
        year: opts.year,
        weight: totalW,
      });
    }
  };

  for (const id of state.showOrder) {
    const s = state.shows[id];
    const prog = state.showProgress[id];
    if (!s || !prog?.bookmarked) continue;
    trackedTitlesCount += 1;
    const st = getShowStats(s, prog);
    const effRating =
      prog.rating ??
      averageRecordValues(prog.seasonRatings) ??
      averageRecordValues(prog.episodeRatings);
    let w = 1.0;
    if (st.watchedUnique > 0) w += 1.5;
    if (st.isFinished || st.isCaughtUp) w += 2.0;
    if (st.rewatchCount > 0 && st.isFinished) w += 1.6;
    if (isRecentIso(prog.lastWatchedAt, 14)) w += 1.0;

    const creators: Array<{ name: string; factor?: number }> = [];
    for (const c of (s.creators || []).slice(0, 3)) {
      if (c.name) creators.push({ name: c.name, factor: 1.0 });
    }
    if (s.network) creators.push({ name: s.network, factor: 0.4 });

    addSignal({
      id: s.id,
      kind: 'show',
      domain: 'watch',
      title: s.title,
      genres: s.genres,
      creators,
      cast: (s.cast || []).map((c) => c.actor).filter(Boolean),
      year: s.year,
      rating: effRating,
      mood: prog.mood,
      weight: w,
      activityIso: prog.finishedAt || prog.lastWatchedAt,
      pace: (s.runtimeAvg || 42) <= 34 ? 'quick' : (s.totalEpisodes || 10) >= 28 ? 'epic' : undefined,
      tmdbId: s.tmdbId,
    });
  }

  for (const id of state.movieOrder) {
    const m = state.movies[id];
    const prog = state.movieProgress[id];
    if (!m || !prog) continue;
    trackedTitlesCount += 1;
    let w = 1.0;
    if ((prog.watchCount || 0) > 0) w += 2.0;
    if ((prog.watchCount || 0) > 1) w += 1.6;
    if (isRecentIso(prog.watchedAt, 14)) w += 1.0;

    const directors = splitCreditNames(m.director).map((name) => ({ name, factor: 1.1 }));
    addSignal({
      id: m.id,
      kind: 'movie',
      domain: 'watch',
      title: m.title,
      genres: m.genres,
      creators: directors,
      cast: (m.cast || []).map((c) => c.actor).filter(Boolean),
      year: m.year,
      rating: prog.rating,
      mood: prog.mood,
      weight: w,
      activityIso: prog.watchedAt,
      pace: m.runtime >= 145 ? 'epic' : m.runtime > 0 && m.runtime <= 98 ? 'quick' : undefined,
      tmdbId: m.tmdbId,
    });
  }

  for (const id of state.readOrder) {
    const r = state.readItems[id];
    const prog = state.readProgress[id];
    if (!r || !prog?.bookmarked) continue;
    trackedTitlesCount += 1;
    const st = getReadStats(r, prog);
    const effRating = prog.rating ?? averageRecordValues(prog.unitRatings);
    let w = 1.0;
    if (st.current > 0) w += 1.5;
    if (st.isFinished || st.isCaughtUp) w += 2.0;
    if (st.rereadCount > 1) w += 1.6;
    if (isRecentIso(prog.lastReadAt, 14)) w += 1.0;

    const creators: Array<{ name: string; factor?: number }> = [];
    for (const cName of splitCreditNames(r.creator)) {
      creators.push({ name: cName, factor: 1.0 });
    }
    if (r.comicPublisher && normName(r.comicPublisher) !== normName(r.creator)) {
      creators.push({ name: r.comicPublisher, factor: 0.35 });
    }
    // Extract recurring writers/artists from cached issue credits
    const issueCredSeen = new Set<string>();
    for (const meta of Object.values(r.issueDetails || {})) {
      for (const field of [meta.writers, meta.artists]) {
        for (const n of splitCreditNames(field)) {
          const nk = normName(n);
          if (!issueCredSeen.has(nk) && issueCredSeen.size < 4) {
            issueCredSeen.add(nk);
            creators.push({ name: n, factor: 0.65 });
          }
        }
      }
      if (issueCredSeen.size >= 4) break;
    }

    addSignal({
      id: r.id,
      kind: 'read',
      domain: 'read',
      title: r.title,
      genres: r.genres,
      creators,
      year: r.year,
      rating: effRating,
      mood: prog.mood,
      weight: w,
      activityIso: prog.finishedAt || prog.lastReadAt,
      pace:
        r.unit === 'issues' || r.format === 'manga'
          ? 'quick'
          : r.totalUnits >= 25
            ? 'epic'
            : undefined,
    });
  }

  for (const id of state.gameOrder) {
    const g = state.games[id];
    const prog = state.gameProgress[id];
    if (!g || !prog?.bookmarked) continue;
    trackedTitlesCount += 1;
    const effRating = prog.rating ?? averageRecordValues(prog.chapterRatings);
    let w = 1.0;
    if (prog.status === 'dropped') w -= 2.2;
    else if (prog.status === 'playing' || (prog.hoursPlayed || 0) > 0) w += 1.5;
    if (prog.status === 'completed') w += 2.0;
    if (prog.platinum || (prog.playthroughCount || 0) > 1) w += 1.6;
    if (isRecentIso(prog.lastPlayedAt, 14)) w += 1.0;

    const creators: Array<{ name: string; factor?: number }> = [];
    for (const dev of splitCreditNames(g.developer)) {
      creators.push({ name: dev, factor: 1.0 });
    }
    if (g.franchise && normName(g.franchise) !== normName(g.developer)) {
      creators.push({ name: g.franchise, factor: 0.85 });
    }

    addSignal({
      id: g.id,
      kind: 'game',
      domain: 'play',
      title: g.title,
      genres: g.genres,
      creators,
      year: g.year,
      rating: effRating,
      mood: prog.mood,
      weight: w,
      activityIso: prog.finishedAt || prog.lastPlayedAt,
      pace: (prog.hoursPlayed || 0) >= 35 ? 'epic' : (prog.hoursPlayed || 0) <= 10 ? 'quick' : undefined,
    });
  }

  // Incorporate live skip/dismiss feedback immediately with clear signal weight
  for (const [g, count] of Object.entries(state.mindFeedback?.dismissedGenres || {})) {
    rawGenreWeights[g] = (rawGenreWeights[g] || 0) - count * 1.25;
  }

  // Log-dampen genre, creator, and cast weights so high-volume counts don't saturate scoring
  const genreWeights: Record<string, number> = {};
  for (const [g, raw] of Object.entries(rawGenreWeights)) {
    const d = dampenWeight(raw, 2.15);
    if (d !== 0) genreWeights[g] = d;
  }

  const creatorWeights: Record<string, number> = {};
  for (const { display, raw } of creatorAccumulator.values()) {
    const d = dampenWeight(raw, 1.85);
    if (d !== 0) creatorWeights[display] = d;
  }

  const castWeights: Record<string, number> = {};
  for (const { display, raw } of castAccumulator.values()) {
    const d = dampenWeight(raw, 1.65);
    if (d !== 0) castWeights[display] = d;
  }

  const sortedGenres = Object.entries(genreWeights).sort((a, b) => b[1] - a[1]);
  const topGenres = sortedGenres.filter(([, w]) => w > 0.5).slice(0, 6).map(([g]) => g);
  const avoidGenres = sortedGenres
    .filter(([, w]) => w < -0.5)
    .sort((a, b) => a[1] - b[1])
    .slice(0, 4)
    .map(([g]) => g);

  const topCreators = Object.entries(creatorWeights)
    .filter(([, w]) => w > 1.4)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([c]) => c);

  const topCast = Object.entries(castWeights)
    .filter(([, w]) => w > 1.2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([c]) => c);

  const topMoods = Array.from(moodCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([m]) => m);

  const preferredDomains = (['watch', 'read', 'play'] as MediaDomain[]).sort(
    (a, b) => domainCounts[b] - domainCounts[a]
  );
  const underexploredDomains = (['watch', 'read', 'play'] as MediaDomain[]).filter(
    (d) =>
      domainCounts[d] === 0 ||
      (trackedTitlesCount >= 4 && domainCounts[d] <= Math.floor(trackedTitlesCount / 6))
  );

  const sortedDecades = Array.from(decadeWeights.entries()).sort((a, b) => b[1] - a[1]);
  const preferredDecade = sortedDecades[0]?.[0];

  const pacePreference: CueTasteProfile['pacePreference'] =
    epicSignals >= quickSignals + 2
      ? 'epic'
      : quickSignals >= epicSignals + 2
        ? 'bite-sized'
        : 'balanced';

  anchorCandidates.sort((a, b) => b.weight - a.weight);
  const anchorTitles: TasteAnchorTitle[] = anchorCandidates.slice(0, 8).map((a) => ({
    id: a.id,
    kind: a.kind,
    domain: a.domain,
    title: a.title,
    rating: a.rating,
    genres: a.genres,
    creator: a.creator,
    tmdbId: a.tmdbId,
    cast: a.cast,
    year: a.year,
  }));

  const journalCount = (state.journalEntries || []).length;
  const learnedEntriesCount = Math.max(trackedTitlesCount, journalCount);
  const isUnlocked = learnedEntriesCount >= CUE_MIND_UNLOCK_THRESHOLD;

  const summaryParts: string[] = [];
  if (topGenres.length > 0) summaryParts.push(`Loves ${topGenres.slice(0, 2).join(' & ')}`);
  if (topCreators.length > 0) summaryParts.push(`follows ${topCreators[0]}`);
  else if (preferredDomains.length > 0 && domainCounts[preferredDomains[0]] > 0) {
    const domLabel =
      preferredDomains[0] === 'watch' ? 'Watch' : preferredDomains[0] === 'read' ? 'Read' : 'Play';
    summaryParts.push(`leans ${domLabel}`);
  }
  if (pacePreference !== 'balanced') {
    summaryParts.push(pacePreference === 'epic' ? 'prefers deep epics' : 'prefers quick sessions');
  }

  const summaryLine =
    learnedEntriesCount === 0
      ? 'Log your first title or note to start teaching Cue Mind your taste.'
      : summaryParts.length > 0
        ? `Learned from ${learnedEntriesCount} ${
            learnedEntriesCount === 1 ? 'entry' : 'entries'
          } · ${summaryParts.join(' · ')}.`
        : `Learning from ${learnedEntriesCount} ${learnedEntriesCount === 1 ? 'entry' : 'entries'}.`;

  return {
    learnedEntriesCount,
    unlockThreshold: CUE_MIND_UNLOCK_THRESHOLD,
    isUnlocked,
    trackedTitlesCount,
    journalCount,
    topGenres,
    genreWeights,
    avoidGenres,
    topCreators,
    creatorWeights,
    topCast,
    castWeights,
    topMoods,
    preferredDomains,
    underexploredDomains,
    preferredDecade,
    pacePreference,
    anchorTitles,
    summaryLine,
  };
}

function buildNormalizedLookup(weights: Record<string, number>): Map<string, { display: string; w: number }> {
  const map = new Map<string, { display: string; w: number }>();
  for (const [k, w] of Object.entries(weights)) {
    const nk = normName(k);
    if (!nk) continue;
    const prev = map.get(nk);
    if (!prev || w > prev.w) {
      map.set(nk, { display: k, w });
    }
  }
  return map;
}

function computeItemAffinity(
  genres: string[],
  creatorNames: string[],
  castNames: string[],
  taste: CueTasteProfile,
  creatorLookup: Map<string, { display: string; w: number }>,
  castLookup: Map<string, { display: string; w: number }>
): {
  score: number;
  matchedGenres: string[];
  matchedCreator?: string;
  matchedActor?: string;
} {
  const cleaned = cleanDisplayGenres(genres);
  let genreSum = 0;
  const matchedPairs: Array<{ g: string; w: number }> = [];
  for (const g of cleaned) {
    const gw = taste.genreWeights[g] || 0;
    genreSum += gw;
    if (gw > 1.2) matchedPairs.push({ g, w: gw });
  }
  matchedPairs.sort((a, b) => b.w - a.w);
  const matchedGenres = matchedPairs.slice(0, 2).map((x) => x.g);

  const normalizedGenre =
    cleaned.length > 0 ? genreSum / Math.sqrt(cleaned.length) : 0;
  const clampedGenre = Math.max(-5, Math.min(8, normalizedGenre * 0.65));

  let matchedCreator: string | undefined;
  let bestCreatorW = 0;
  for (const c of creatorNames) {
    for (const part of splitCreditNames(c)) {
      const hit = creatorLookup.get(normName(part));
      if (hit && hit.w > bestCreatorW) {
        bestCreatorW = hit.w;
        matchedCreator = hit.display;
      }
    }
  }
  const creatorBoost = Math.max(0, Math.min(4.5, bestCreatorW * 0.55));

  let matchedActor: string | undefined;
  let bestActorW = 0;
  for (const a of castNames) {
    const hit = castLookup.get(normName(a));
    if (hit && hit.w > bestActorW) {
      bestActorW = hit.w;
      matchedActor = hit.display;
    }
  }
  const actorBoost = Math.max(0, Math.min(3.5, bestActorW * 0.5));

  return {
    score: clampedGenre + creatorBoost + actorBoost,
    matchedGenres,
    matchedCreator,
    matchedActor,
  };
}

function formatIdleWindow(days: number): string {
  if (days >= 30) {
    const mo = Math.round(days / 30);
    return `${mo}mo ago`;
  }
  const wk = Math.max(1, Math.round(days / 7));
  return `${wk}w ago`;
}

/** Computes Continue recommendations and overall Mind snapshot (maintenance-free recommendation slots). */
export function computeCueMind(
  state: CueStoreState,
  intent: MindIntent = 'auto',
  domainFilter: 'all' | MediaDomain = 'all'
): CueMindSnapshot {
  const { greeting, windowHint } = getTimeContext();
  const taste = computeTasteProfile(state);
  const creatorLookup = buildNormalizedLookup(taste.creatorWeights);
  const castLookup = buildNormalizedLookup(taste.castWeights);

  const candidates: CueMindThought[] = [];

  let brokenCoverCount = 0;
  let staleComicCount = 0;

  let activeWatch = 0;
  let activeRead = 0;
  let activePlay = 0;

  // Scan Shows
  for (const id of state.showOrder) {
    const show = state.shows[id];
    const prog = state.showProgress[id];
    if (!show || !prog?.bookmarked) continue;
    if (!show.posterUrl) brokenCoverCount += 1;
    const st = getShowStats(show, prog);
    if (st.isFinished || st.isCaughtUp || !st.nextEpisode) continue;
    if (st.watchedUnique > 0) activeWatch += 1;

    const remainingEps = Math.max(0, (st.airedEpisodes || st.totalEpisodes) - st.watchedUnique);
    const pct = Math.round(st.airedProgressRatio * 100);
    const nextCode = formatEpisodeCode(st.nextEpisode.season, st.nextEpisode.number);
    const runtime = show.runtimeAvg || 38;
    const daysIdle = daysSinceIso(prog.lastWatchedAt);
    const isNearFinish =
      st.airedProgressRatio >= 0.7 || (st.watchedUnique > 0 && remainingEps > 0 && remainingEps <= 3);
    const isQuick = runtime <= 34;
    const isStalled = st.watchedUnique > 0 && !isNearFinish && daysIdle !== null && daysIdle >= 14;
    const isHotStreak = st.watchedUnique > 0 && daysIdle !== null && daysIdle <= 7;

    const aff = computeItemAffinity(
      show.genres,
      [...(show.creators || []).map((c) => c.name), show.network || ''],
      (show.cast || []).map((c) => c.actor),
      taste,
      creatorLookup,
      castLookup
    );

    const thoughtIntent: Exclude<MindIntent, 'auto'> = isNearFinish
      ? 'finish'
      : isQuick
        ? 'quick'
        : 'deep';

    let score = aff.score * 0.7;
    let tag = '';
    let headline = '';
    let reason = '';

    if (isNearFinish) {
      score += 10.5 + (1 - Math.min(9, remainingEps) / 10) * 2.5 + (isHotStreak ? 1.5 : 0);
      tag = 'Almost done';
      headline = `Finish ${show.title}`;
      reason = `${remainingEps} ${remainingEps === 1 ? 'episode' : 'episodes'} left (${pct}%) · ${nextCode}${
        st.nextEpisode.title ? ` "${st.nextEpisode.title}"` : ''
      }`;
    } else if (isStalled && daysIdle !== null) {
      score += 6.2 + (pct >= 25 ? 1.4 : 0);
      tag = 'Pick back up';
      headline = `Resume ${show.title} · ${nextCode}`;
      reason = `Paused ${formatIdleWindow(daysIdle)} at ${pct}% · ${runtime}m next episode${
        aff.matchedGenres[0] ? ` · ${aff.matchedGenres[0]}` : ''
      }`;
    } else if (isHotStreak) {
      score += 7.8 + (isQuick && windowHint === 'morning' ? 1.2 : 0) + (!isQuick && (windowHint === 'evening' || windowHint === 'night') ? 1.4 : 0);
      tag = 'Active streak';
      headline = `${show.title} · ${nextCode}`;
      reason = `${runtime}m${st.nextEpisode.title ? ` — "${st.nextEpisode.title}"` : ''}${
        aff.matchedCreator
          ? ` · ${aff.matchedCreator}`
          : aff.matchedGenres.length > 0
            ? ` · ${aff.matchedGenres.join(' & ')}`
            : ''
      }`;
    } else {
      score += (st.watchedUnique > 0 ? 5.2 : 2.8) + (isQuick ? 0.6 : 0);
      tag = isQuick ? (windowHint === 'evening' ? 'Evening episode' : 'Quick watch') : 'Series session';
      headline = `Start ${show.title} · ${nextCode}`;
      reason = `${runtime}m episode${
        aff.matchedActor
          ? ` · featuring ${aff.matchedActor}`
          : aff.matchedGenres.length > 0
            ? ` · fits your ${aff.matchedGenres.join(' & ')} taste`
            : ' waiting in queue'
      }`;
    }

    candidates.push({
      id: `${thoughtIntent}-show-${show.id}`,
      intent: thoughtIntent,
      tag,
      headline,
      reason,
      domain: 'watch',
      actionLabel: isNearFinish ? 'Finish now' : 'Watch next',
      score,
      progressPct: pct,
      metaLine: `${nextCode} · ${runtime}m`,
      target: { kind: 'show', id: show.id, title: show.title, posterUrl: show.posterUrl },
    });
  }

  // Scan Movies
  for (const id of state.movieOrder) {
    const m = state.movies[id];
    const prog = state.movieProgress[id];
    if (!m || !prog) continue;
    if (!m.posterUrl) brokenCoverCount += 1;
    if ((prog.watchCount || 0) > 0) continue;
    if (!isMovieReleased(m)) continue;
    activeWatch += 1;

    const aff = computeItemAffinity(
      m.genres,
      [m.director],
      (m.cast || []).map((c) => c.actor),
      taste,
      creatorLookup,
      castLookup
    );

    const isShortFilm = m.runtime > 0 && m.runtime <= 98;
    const thoughtIntent: Exclude<MindIntent, 'auto'> = isShortFilm ? 'quick' : 'deep';
    const timeBonus = windowHint === 'evening' || windowHint === 'night' ? 4.8 : 2.2;
    const score = 3.2 + timeBonus + aff.score * 0.75;

    const cleanDirector = m.director && !GENERIC_CREATOR_RE.test(m.director.trim()) ? m.director.trim() : '';
    const highlight = aff.matchedCreator
      ? `Directed by ${aff.matchedCreator}`
      : aff.matchedActor
        ? `Starring ${aff.matchedActor}`
        : aff.matchedGenres.length > 0
          ? `Matches ${aff.matchedGenres.join(' & ')}`
          : cleanDirector;

    candidates.push({
      id: `${thoughtIntent}-movie-${m.id}`,
      intent: thoughtIntent,
      tag: isShortFilm ? 'Quick feature' : windowHint === 'evening' || windowHint === 'night' ? 'Feature night' : 'Watchlist film',
      headline: `Watch ${m.title}`,
      reason: `${m.year} · ${m.runtime}m${highlight ? ` · ${highlight}` : ''}`,
      domain: 'watch',
      actionLabel: 'Open film',
      score,
      metaLine: `${m.year} · ${m.runtime}m`,
      target: { kind: 'movie', id: m.id, title: m.title, posterUrl: m.posterUrl },
    });
  }

  // Scan Read items
  for (const id of state.readOrder) {
    const r = state.readItems[id];
    const prog = state.readProgress[id];
    if (!r || !prog?.bookmarked) continue;
    const cover = resolveComicEditionCover(r, prog.edition, prog);
    if (!cover) brokenCoverCount += 1;
    if (
      r.format === 'comic' &&
      r.issueDetails &&
      Object.keys(r.issueDetails).length > 0 &&
      r.issueDetailsKey &&
      !r.issueDetailsKey.endsWith(`::${COMIC_ISSUE_CACHE_VERSION}`)
    ) {
      staleComicCount += 1;
    }

    const st = getReadStats(r, prog);
    if (st.isFinished || st.isCaughtUp || st.nextReleasedUnit === null) continue;
    if (st.current > 0) activeRead += 1;

    const rem = Math.max(0, st.releasedTotal - st.current);
    const pct = Math.round(st.releasedRatio * 100);
    const daysIdle = daysSinceIso(prog.lastReadAt);
    const isNearFinish = st.releasedRatio >= 0.68 || (st.current > 0 && rem > 0 && rem <= 4);
    const isQuick = r.unit === 'issues' || r.format === 'manga';
    const isStalled = st.current > 0 && !isNearFinish && daysIdle !== null && daysIdle >= 14;
    const isHotStreak = st.current > 0 && daysIdle !== null && daysIdle <= 7;

    const issueCredits: string[] = [];
    for (const meta of Object.values(r.issueDetails || {}).slice(0, 6)) {
      if (meta.writers) issueCredits.push(meta.writers);
    }

    const aff = computeItemAffinity(
      r.genres,
      [r.creator, r.comicPublisher || '', ...issueCredits],
      [],
      taste,
      creatorLookup,
      castLookup
    );

    const thoughtIntent: Exclude<MindIntent, 'auto'> = isNearFinish
      ? 'finish'
      : isQuick
        ? 'quick'
        : 'deep';

    let score = aff.score * 0.7;
    let tag = '';
    let headline = '';
    let reason = '';

    const nextIssueTitle =
      r.format === 'comic' && st.nextUnit
        ? r.issueDetails?.[st.nextUnit]?.title
        : undefined;

    if (isNearFinish) {
      score += 10.2 + (1 - Math.min(9, rem) / 10) * 2.2 + (isHotStreak ? 1.5 : 0);
      tag = 'Nearly complete';
      headline = `Wrap up ${r.title}`;
      reason = `${rem} ${rem === 1 ? st.unitSingular : st.unitLabel} left (${pct}%) · up next ${st.nextUnitShort}`;
    } else if (isStalled && daysIdle !== null) {
      score += 6.4 + (pct >= 20 ? 1.2 : 0);
      tag = 'Pick back up';
      headline = `Resume ${r.title} (${st.nextUnitShort})`;
      reason = `Last read ${formatIdleWindow(daysIdle)} at ${st.current}/${st.releasedTotal} ${st.unitLabel}${
        aff.matchedCreator ? ` · ${aff.matchedCreator}` : ''
      }`;
    } else if (isHotStreak) {
      score += 7.6 + (isQuick && windowHint === 'morning' ? 2.0 : 0);
      tag = isQuick ? 'Reading streak' : 'Active book';
      headline = `Read ${r.title} · ${st.nextUnitShort}`;
      reason = `${st.current}/${st.releasedTotal} ${st.unitLabel}${
        nextIssueTitle ? ` — "${nextIssueTitle}"` : ''
      }${aff.matchedCreator ? ` · ${aff.matchedCreator}` : ''}`;
    } else if (isQuick) {
      score += (st.current > 0 ? 5.2 : 3.2) + (windowHint === 'morning' || windowHint === 'afternoon' ? 1.8 : 0.6);
      tag = windowHint === 'morning' ? 'Coffee read' : '10 min read';
      headline = `Read ${r.title} (${st.nextUnitShort})`;
      reason = `${st.current}/${st.releasedTotal} ${st.unitLabel} · ${
        aff.matchedCreator || r.comicPublisher || r.creator
      }`;
    } else {
      score += (st.current > 0 ? 4.8 : 2.8) + (windowHint === 'evening' || windowHint === 'night' ? 1.8 : 0.6);
      tag = 'Book session';
      headline = `Read ${r.title}`;
      reason = `${r.creator} · ${st.current}/${st.releasedTotal} ${st.unitLabel}${
        aff.matchedGenres[0] ? ` · ${aff.matchedGenres[0]}` : ''
      }`;
    }

    candidates.push({
      id: `${thoughtIntent}-read-${r.id}`,
      intent: thoughtIntent,
      tag,
      headline,
      reason,
      domain: 'read',
      actionLabel: st.current > 0 ? 'Continue' : 'Start reading',
      score,
      progressPct: pct,
      metaLine: `${st.nextUnitShort} · ${st.current}/${st.releasedTotal}`,
      target: { kind: 'read', id: r.id, title: r.title, posterUrl: cover },
    });
  }

  // Scan Play items
  for (const id of state.gameOrder) {
    const g = state.games[id];
    const prog = state.gameProgress[id];
    if (!g || !prog?.bookmarked) continue;
    if (!g.coverUrl) brokenCoverCount += 1;
    if (prog.status === 'completed' || prog.status === 'dropped') continue;
    if (prog.status === 'playing' || (prog.hoursPlayed || 0) > 0) activePlay += 1;

    const totalChap = g.totalChapters || 0;
    const curChap = prog.currentChapter || 0;
    const pct = totalChap > 0 ? Math.round((curChap / totalChap) * 100) : prog.completionPct || 0;
    const remChap = totalChap > 0 ? Math.max(0, totalChap - curChap) : 99;
    const daysIdle = daysSinceIso(prog.lastPlayedAt);
    const isNearFinish = pct >= 65 || (totalChap > 0 && curChap > 0 && remChap <= 2);
    const isStalled = (prog.status === 'playing' || pct > 10) && !isNearFinish && daysIdle !== null && daysIdle >= 14;
    const isHotStreak = prog.status === 'playing' && daysIdle !== null && daysIdle <= 7;

    const aff = computeItemAffinity(
      g.genres,
      [g.developer, g.franchise || ''],
      [],
      taste,
      creatorLookup,
      castLookup
    );

    const unitLabel = g.chapterUnit || 'chapters';
    const progressSuffix = totalChap
      ? `${curChap}/${totalChap} ${unitLabel}`
      : `${prog.hoursPlayed || 0}h · ${pct}%`;

    const thoughtIntent: Exclude<MindIntent, 'auto'> = isNearFinish ? 'finish' : 'deep';
    let score = aff.score * 0.7;
    let tag = '';
    let headline = '';
    let reason = '';

    if (isNearFinish) {
      score += 10.4 + (pct / 100) * 2.0;
      tag = 'Final stretch';
      headline = `Beat ${g.title}`;
      reason = `${pct}% complete on ${prog.platform} (${progressSuffix})`;
    } else if (isStalled && daysIdle !== null) {
      score += 6.3 + (pct >= 20 ? 1.2 : 0);
      tag = 'Pick back up';
      headline = `Return to ${g.title}`;
      reason = `Paused ${formatIdleWindow(daysIdle)} · ${prog.platform} (${progressSuffix})`;
    } else if (isHotStreak || prog.status === 'playing') {
      score += 7.4 + (windowHint === 'evening' || windowHint === 'night' ? 1.6 : 0.4);
      tag = 'Active campaign';
      headline = `Continue ${g.title}`;
      reason = `${prog.platform} · ${progressSuffix}${
        aff.matchedCreator ? ` · ${aff.matchedCreator}` : ''
      }`;
    } else {
      score += 3.2;
      tag = aff.matchedGenres[0] ? `Matches ${aff.matchedGenres[0]}` : 'Backlog pick';
      headline = `Start ${g.title}`;
      reason = `${prog.platform} · ${g.developer}${
        aff.matchedGenres.length > 0 ? ` · ${aff.matchedGenres.join(' & ')}` : ''
      }`;
    }

    candidates.push({
      id: `${thoughtIntent}-game-${g.id}`,
      intent: thoughtIntent,
      tag,
      headline,
      reason,
      domain: 'play',
      actionLabel: prog.status === 'playing' ? 'Resume run' : 'Open game',
      score,
      progressPct: pct,
      metaLine: `${prog.platform} · ${progressSuffix}`,
      target: { kind: 'game', id: g.id, title: g.title, posterUrl: g.coverUrl },
    });
  }

  // Active custom runs check (only in All view)
  if (domainFilter === 'all') {
    for (const list of state.lists || []) {
      const ev = evaluateCustomListProgress(list, state);
      if (ev.totalItems > 0 && ev.completedItems < ev.totalItems && ev.nextItem) {
        candidates.push({
          id: `finish-list-${list.id}`,
          intent: ev.averageRatio >= 0.6 ? 'finish' : 'deep',
          tag: 'Run progress',
          headline: `Advance "${list.name}"`,
          reason: `${ev.completedItems}/${ev.totalItems} complete · Next: ${ev.nextItem.title}`,
          domain: 'all',
          actionLabel: 'Open run',
          score: 5.4 + ev.averageRatio * 3.2,
          progressPct: Math.round(ev.averageRatio * 100),
          target: { kind: 'list', id: list.id, title: list.name },
        });
      }
    }
  }

  candidates.sort((a, b) => (b.score || 0) - (a.score || 0));

  const activeBuckets = [
    { d: 'Watch', n: activeWatch },
    { d: 'Read', n: activeRead },
    { d: 'Play', n: activePlay },
  ];
  const emptyDomains = activeBuckets.filter((b) => b.n === 0).map((b) => b.d);
  const balanceNote =
    domainFilter !== 'all'
      ? `${domainFilter === 'watch' ? 'Watch' : domainFilter === 'read' ? 'Read' : 'Play'} focus · ${taste.summaryLine}`
      : emptyDomains.length === 0
        ? `Balanced across Watch (${activeWatch}), Read (${activeRead}) & Play (${activePlay})`
        : emptyDomains.length < 3
          ? `${emptyDomains.join(' & ')} ${emptyDomains.length === 1 ? 'is' : 'are'} quiet — check Discover to mix one in`
          : taste.summaryLine;

  const domainCandidates =
    domainFilter === 'all'
      ? candidates
      : candidates.filter((c) => c.domain === domainFilter);

  let filtered =
    intent === 'auto'
      ? domainCandidates
      : domainCandidates.filter((c) => c.intent === intent);
  if (filtered.length === 0) {
    filtered = domainCandidates;
  }

  const seenTargets = new Set<string>();
  const finalThoughts: CueMindThought[] = [];

  if (intent === 'auto' && domainFilter === 'all' && filtered.length > 1) {
    // Keep top pick first, then ensure cross-domain diversity when multiple domains have candidates
    const pool = filtered.filter((t) => {
      const key = t.target ? `${t.target.kind}:${t.target.id}` : t.id;
      if (seenTargets.has(key)) return false;
      seenTargets.add(key);
      return true;
    });

    if (pool.length > 0) {
      finalThoughts.push(pool[0]);
      const usedIds = new Set<string>([pool[0].id]);
      const domainBuckets: Record<MediaDomain, CueMindThought[]> = {
        watch: pool.filter((p) => p.domain === 'watch' && !usedIds.has(p.id)),
        read: pool.filter((p) => p.domain === 'read' && !usedIds.has(p.id)),
        play: pool.filter((p) => p.domain === 'play' && !usedIds.has(p.id)),
      };
      const otherListItems = pool.filter((p) => p.domain === 'all' && !usedIds.has(p.id));
      const rotateOrder: MediaDomain[] = (['watch', 'read', 'play'] as MediaDomain[]).filter(
        (d) => d !== pool[0].domain
      );
      if (pool[0].domain !== 'all') rotateOrder.push(pool[0].domain);

      let round = 0;
      while (finalThoughts.length < 6) {
        let progressed = false;
        for (const d of rotateOrder) {
          const cand = domainBuckets[d][round];
          if (cand && !usedIds.has(cand.id)) {
            finalThoughts.push(cand);
            usedIds.add(cand.id);
            progressed = true;
            if (finalThoughts.length >= 6) break;
          }
        }
        if (!progressed) break;
        round += 1;
      }

      if (finalThoughts.length < 6) {
        for (const extra of [...pool, ...otherListItems]) {
          if (!usedIds.has(extra.id)) {
            finalThoughts.push(extra);
            usedIds.add(extra.id);
            if (finalThoughts.length >= 6) break;
          }
        }
      }
    }
  } else {
    for (const t of filtered) {
      const key = t.target ? `${t.target.kind}:${t.target.id}` : t.id;
      if (seenTargets.has(key)) continue;
      seenTargets.add(key);
      finalThoughts.push(t);
      if (finalThoughts.length >= 6) break;
    }
  }

  if (finalThoughts.length === 0) {
    const domName =
      domainFilter === 'watch' ? 'Watch' : domainFilter === 'read' ? 'Read' : domainFilter === 'play' ? 'Play' : 'active';
    finalThoughts.push({
      id: `mind-discover-fallback-${domainFilter}`,
      intent: 'quick',
      tag: domainFilter === 'all' ? 'Cue Mind' : `${domName} clear`,
      headline:
        domainFilter === 'all'
          ? 'Active queue is clear — explore Discover'
          : `Nothing queued in ${domName} — try Discover`,
      reason: 'Switch to Discover for personalized picks tailored to your taste.',
      domain: domainFilter,
      actionLabel: 'Open Discover',
    });
  }

  return {
    greeting,
    balanceNote,
    brokenCoverCount,
    staleComicCount,
    taste,
    thoughts: finalThoughts,
  };
}

/** Computes personalized Discover recommendations combining live anchor recs, live rails & curated catalog. */
export function computeCueMindDiscover(
  state: CueStoreState,
  taste: CueTasteProfile,
  livePool: LiveSearchResult[] = [],
  scope: DiscoverMindScope = 'all',
  anchorRecMap?: Map<string, TasteAnchorTitle>
): CueMindDiscoverPick[] {
  const curatedPool = getAllCuratedDiscoverCandidates();
  const combined = [...livePool, ...curatedPool];

  const ownedIds = new Set<string>();
  const ownedDomainTitles = new Set<string>();

  for (const id of state.showOrder) {
    const s = state.shows[id];
    if (!s || !state.showProgress[id]?.bookmarked) continue;
    ownedIds.add(id);
    ownedDomainTitles.add(`watch:${normTitle(s.title)}`);
  }
  for (const id of state.movieOrder) {
    const m = state.movies[id];
    if (!m || !state.movieProgress[id]) continue;
    ownedIds.add(id);
    ownedDomainTitles.add(`watch:${normTitle(m.title)}`);
  }
  for (const id of state.readOrder) {
    const r = state.readItems[id];
    if (!r || !state.readProgress[id]?.bookmarked) continue;
    ownedIds.add(id);
    ownedDomainTitles.add(`read:${normTitle(r.title)}`);
  }
  for (const id of state.gameOrder) {
    const g = state.games[id];
    if (!g || !state.gameProgress[id]?.bookmarked) continue;
    ownedIds.add(id);
    ownedDomainTitles.add(`play:${normTitle(g.title)}`);
  }

  const dismissedSet = new Set(state.mindFeedback?.dismissedIds || []);
  const avoidSet = new Set(taste.avoidGenres);
  const creatorLookup = buildNormalizedLookup(taste.creatorWeights);

  const moodBoostGenres = new Set<string>();
  for (const mood of taste.topMoods) {
    for (const g of MOOD_GENRE_HINTS[mood] || []) moodBoostGenres.add(g);
  }

  const anchorCollectionCache = new Map<string, ReturnType<typeof getCollectionsForTitle>>();
  for (const a of taste.anchorTitles) {
    anchorCollectionCache.set(a.id, getCollectionsForTitle(a.title, a.id));
  }

  const currentYear = new Date().getFullYear();
  const seenKeys = new Set<string>();
  const scored: Array<{ pick: CueMindDiscoverPick; rawScore: number; creatorKey: string }> = [];

  for (const item of combined) {
    if (scope !== 'all' && item.domain !== scope) continue;
    if (!item.posterUrl || !item.title) continue;
    if (ownedIds.has(item.id) || dismissedSet.has(item.id)) continue;
    if (item.year && item.year > currentYear) continue;

    const fiveStarRating = item.rating > 5 ? item.rating / 2 : item.rating;
    if (fiveStarRating > 0 && fiveStarRating < 3.1) continue;

    const dedupeKey = `${item.domain}:${normTitle(item.title)}`;
    if (ownedDomainTitles.has(dedupeKey) || seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const cleanedGenres = cleanDisplayGenres(item.genres || []);
    let score = 0;

    // 1. Direct collaborative anchor match (e.g. TMDB recommendations seeded from top titles)
    const seededAnchor = anchorRecMap?.get(item.id);
    if (seededAnchor) {
      score += 7.5 + (seededAnchor.rating && seededAnchor.rating >= 4.5 ? 1.2 : 0);
    }

    // 2. Normalized genre affinity + negative genre aversion
    let genreSum = 0;
    const matchedPairs: Array<{ g: string; w: number }> = [];
    let avoidCount = 0;
    for (const g of cleanedGenres) {
      const gw = taste.genreWeights[g] || 0;
      genreSum += gw;
      if (gw > 1.0) matchedPairs.push({ g, w: gw });
      if (avoidSet.has(g)) avoidCount += 1;
    }
    matchedPairs.sort((a, b) => b.w - a.w);
    const matchedGenres = matchedPairs.slice(0, 2).map((x) => x.g);

    const normGenreScore =
      cleanedGenres.length > 0 ? genreSum / Math.sqrt(cleanedGenres.length) : 0;
    score += Math.max(-5, Math.min(10.5, normGenreScore * 0.72));
    if (avoidCount > 0) score -= avoidCount * 3.2;

    // 3. Creator / Studio / Author / Developer match (case-insensitive normalized)
    const candCreator = (item.director || '').trim();
    let matchedCreatorDisplay: string | undefined;
    let creatorWeight = 0;
    for (const part of splitCreditNames(candCreator)) {
      const hit = creatorLookup.get(normName(part));
      if (hit && hit.w > creatorWeight) {
        creatorWeight = hit.w;
        matchedCreatorDisplay = hit.display;
      }
    }
    if (creatorWeight > 1.3) {
      score += Math.min(5.5, creatorWeight * 0.65);
    }

    // 4. Cross-media collection / franchise bridge to loved anchor titles
    let collectionLink: { anchor: TasteAnchorTitle; colTitle: string } | null = null;
    const itemCols = getCollectionsForTitle(item.title, item.id);
    if (itemCols.length > 0) {
      for (const anchor of taste.anchorTitles) {
        const anchorCols = anchorCollectionCache.get(anchor.id) || [];
        const shared = itemCols.find((ic) => anchorCols.some((ac) => ac.id === ic.id));
        if (shared) {
          score += anchor.domain !== item.domain ? 6.5 : 5.2;
          collectionLink = { anchor, colTitle: shared.title };
          break;
        }
      }
    }

    // 5. Decade & mood alignment
    const candDecade = item.year ? Math.floor(item.year / 10) * 10 : 0;
    if (taste.preferredDecade && candDecade === taste.preferredDecade) {
      score += 1.1;
    }
    if (cleanedGenres.some((g) => moodBoostGenres.has(g))) {
      score += 1.5;
    }

    // 6. Cross-media balance nudge when viewing All
    if (scope === 'all' && taste.underexploredDomains.includes(item.domain)) {
      score += 1.6;
    }

    // 7. Quality baseline calibration (rewards critical favorites smoothly without drowning taste)
    score += Math.max(-2.0, Math.min(2.8, (fiveStarRating - 3.7) * 1.8));

    const bestGenreAnchor = taste.anchorTitles.find((a) =>
      a.genres.some((ag) => cleanedGenres.includes(ag))
    );

    let tag = 'For your taste';
    let reason = '';

    if (seededAnchor) {
      tag = 'Similar pick';
      const ratingText =
        seededAnchor.rating && seededAnchor.rating >= 4 ? ` (${seededAnchor.rating}★)` : '';
      reason = `Because you loved ${seededAnchor.title}${ratingText}${
        matchedGenres.length > 0 ? ` · ${matchedGenres.join(' & ')}` : ''
      }`;
    } else if (collectionLink) {
      tag = collectionLink.anchor.domain !== item.domain ? 'Cross-media' : 'Franchise link';
      reason = `Connects to ${collectionLink.anchor.title} · ${collectionLink.colTitle}`;
    } else if (creatorWeight > 1.3 && matchedCreatorDisplay) {
      tag = 'Same creator';
      reason = `From ${matchedCreatorDisplay}${
        matchedGenres.length > 0 ? ` · shares ${matchedGenres.join(' & ')}` : ''
      }`;
    } else if (bestGenreAnchor && matchedGenres.length > 0) {
      tag =
        bestGenreAnchor.domain !== item.domain
          ? 'Cross-media taste'
          : matchedGenres[0];
      reason = `Because you ${
        bestGenreAnchor.rating && bestGenreAnchor.rating >= 4
          ? `rated ${bestGenreAnchor.title} ${bestGenreAnchor.rating}★`
          : `tracked ${bestGenreAnchor.title}`
      } · ${matchedGenres.join(' & ')}`;
    } else if (matchedGenres.length > 0) {
      tag = `${matchedGenres[0]} pick`;
      reason = `Matches your ${matchedGenres.join(' & ')} taste${
        candCreator ? ` · ${candCreator}` : ''
      }`;
    } else if (taste.underexploredDomains.includes(item.domain)) {
      tag =
        item.domain === 'watch'
          ? 'Try Watch'
          : item.domain === 'read'
            ? 'Try Read'
            : 'Try Play';
      reason = `${fiveStarRating.toFixed(1)}★ standout${
        cleanedGenres.length > 0 ? ` in ${cleanedGenres.slice(0, 2).join(' · ')}` : ''
      }`;
    } else {
      tag = 'Acclaimed pick';
      reason =
        cleanedGenres.length > 0
          ? `${cleanedGenres.slice(0, 2).join(' · ')} · ${fiveStarRating.toFixed(1)}★ favorite`
          : `${fiveStarRating.toFixed(1)}★ standout worth adding`;
    }

    // Calibrated S-curve match percentage: meaningful spread across 68%–98%
    const matchPct = Math.min(
      98,
      Math.max(68, Math.round(68 + 30 * (1 - Math.exp(-Math.max(0, score) / 11))))
    );

    scored.push({
      rawScore: score,
      creatorKey: candCreator ? normName(candCreator) : '',
      pick: {
        id: `disc-${item.kind}-${item.id}`,
        domain: item.domain,
        tag,
        reason,
        matchPct,
        item,
      },
    });
  }

  scored.sort((a, b) => b.rawScore - a.rawScore);

  // Enforce gentle creator/franchise variety cap (max 2 picks from same creator)
  const creatorCaps = new Map<string, number>();
  const diverseScored = scored.filter((s) => {
    if (!s.creatorKey) return true;
    const cnt = creatorCaps.get(s.creatorKey) || 0;
    if (cnt >= 2) return false;
    creatorCaps.set(s.creatorKey, cnt + 1);
    return true;
  });

  if (scope !== 'all') {
    return diverseScored.slice(0, 12).map((s) => s.pick);
  }

  // Round-robin across Watch / Read / Play so Discover All highlights all sides of Cue
  const buckets: Record<MediaDomain, CueMindDiscoverPick[]> = {
    watch: [],
    read: [],
    play: [],
  };
  for (const s of diverseScored) {
    buckets[s.pick.domain].push(s.pick);
  }

  const mixed: CueMindDiscoverPick[] = [];
  const order =
    taste.preferredDomains.length === 3
      ? taste.preferredDomains
      : (['watch', 'read', 'play'] as MediaDomain[]);
  let idx = 0;
  while (mixed.length < 12) {
    let added = false;
    for (const dom of order) {
      const next = buckets[dom][idx];
      if (next) {
        mixed.push(next);
        added = true;
        if (mixed.length >= 12) break;
      }
    }
    if (!added) break;
    idx += 1;
  }

  return mixed;
}
