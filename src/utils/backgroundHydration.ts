import type {
  CueStoreState,
  PendingReadImportSync,
  PendingShowImportSync,
  ReadItem,
  ReadProgress,
  Show,
  ShowProgress,
} from '../types';
import { getAllEpisodes, getEpisodeKey, getShowStats, isEpisodeReleased } from './stats';

export interface PendingHydrationTask {
  kind: 'show' | 'movie' | 'read' | 'game';
  id: string;
  title: string;
  priorityTier: 0 | 1 | 2;
  dateScore: number;
}

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

function toDateMs(raw?: string): number {
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

/** Collects and priority-sorts all library items still needing full metadata/episode/chapter hydration. */
export function getPendingHydrationQueue(state: CueStoreState, nowMs = Date.now()): PendingHydrationTask[] {
  const cutoffMs = nowMs - ONE_YEAR_MS;
  const tasks: PendingHydrationTask[] = [];

  for (const id of state.showOrder) {
    const s = state.shows[id];
    const p = state.showProgress[id];
    if (!s || !p?.bookmarked || !s.importPendingHydration) continue;
    const dateScore = toDateMs(p.finishedAt || p.lastWatchedAt);
    const tier: 0 | 1 | 2 = p.status === 'watching' ? 0 : dateScore >= cutoffMs ? 1 : 2;
    tasks.push({ kind: 'show', id, title: s.title, priorityTier: tier, dateScore });
  }

  for (const id of state.movieOrder) {
    const m = state.movies[id];
    const p = state.movieProgress[id];
    if (!m || !p || !m.importPendingHydration) continue;
    const dateScore = toDateMs(p.watchedAt);
    const tier: 0 | 1 | 2 = p.status === 'watchlist' ? 1 : dateScore >= cutoffMs ? 1 : 2;
    tasks.push({ kind: 'movie', id, title: m.title, priorityTier: tier, dateScore });
  }

  for (const id of state.readOrder) {
    const r = state.readItems[id];
    const p = state.readProgress[id];
    if (!r || !p?.bookmarked || !r.importPendingHydration) continue;
    const dateScore = toDateMs(p.lastReadAt || p.finishedAt);
    const tier: 0 | 1 | 2 = p.status === 'reading' ? 0 : dateScore >= cutoffMs ? 1 : 2;
    tasks.push({ kind: 'read', id, title: r.title, priorityTier: tier, dateScore });
  }

  for (const id of state.gameOrder) {
    const g = state.games[id];
    const p = state.gameProgress[id];
    if (!g || !p?.bookmarked || !g.importPendingHydration) continue;
    const dateScore = toDateMs(p.lastPlayedAt || p.finishedAt);
    const tier: 0 | 1 | 2 = p.status === 'playing' ? 0 : dateScore >= cutoffMs ? 1 : 2;
    tasks.push({ kind: 'game', id, title: g.title, priorityTier: tier, dateScore });
  }

  return tasks.sort((a, b) => {
    if (a.priorityTier !== b.priorityTier) return a.priorityTier - b.priorityTier;
    return b.dateScore - a.dateScore;
  });
}

/** Replays pending episode/season/rating/date progress onto a freshly hydrated Show. */
export function replayPendingShowImportSync(
  freshShow: Show,
  prevProg: ShowProgress | undefined,
  sync: PendingShowImportSync | undefined
): { nextProg: ShowProgress | undefined; remainingSync: PendingShowImportSync | undefined } {
  if (!prevProg) return { nextProg: prevProg, remainingSync: undefined };

  const epCounts: Record<string, number> = { ...(prevProg.episodeCounts || {}) };
  const epFinishedAt: Record<string, string> = { ...(prevProg.episodeFinishedAt || {}) };
  const epRatings: Record<string, number> = { ...(prevProg.episodeRatings || {}) };
  const seasonRatings: Record<number, number> = { ...(prevProg.seasonRatings || {}) };
  const seasonRatingSource: Record<number, 'auto' | 'manual'> = {
    ...(prevProg.seasonRatingSource || {}),
  };
  const seasonFinishedAt: Record<number, string> = { ...(prevProg.seasonFinishedAt || {}) };

  const hasDetailedEps = Boolean(
    sync?.episodeCounts && Object.keys(sync.episodeCounts).length > 0
  );
  const hasSeasonCounts = Boolean(
    sync?.seasonWatchedCounts && Object.keys(sync.seasonWatchedCounts).length > 0
  );

  if (sync?.episodeCounts) {
    for (const [k, count] of Object.entries(sync.episodeCounts)) {
      epCounts[k] = Math.max(epCounts[k] || 0, count);
    }
  }
  if (sync?.episodeFinishedAt) {
    for (const [k, iso] of Object.entries(sync.episodeFinishedAt)) {
      if (!epFinishedAt[k]) epFinishedAt[k] = iso;
    }
  }
  if (sync?.episodeRatings) {
    for (const [k, r] of Object.entries(sync.episodeRatings)) {
      if (!epRatings[k]) epRatings[k] = r;
    }
  }
  if (sync?.seasonRatings) {
    for (const [sStr, r] of Object.entries(sync.seasonRatings)) {
      const sNum = Number(sStr);
      if (Number.isFinite(sNum) && !seasonRatings[sNum]) {
        seasonRatings[sNum] = r;
        seasonRatingSource[sNum] = 'manual';
      }
    }
  }
  if (sync?.seasonFinishedAt) {
    for (const [sStr, iso] of Object.entries(sync.seasonFinishedAt)) {
      const sNum = Number(sStr);
      if (Number.isFinite(sNum) && !seasonFinishedAt[sNum]) {
        seasonFinishedAt[sNum] = iso;
      }
    }
  }

  if (sync?.seasonWatchedCounts) {
    for (const [sStr, count] of Object.entries(sync.seasonWatchedCounts)) {
      const sNum = Number(sStr);
      const season = freshShow.seasons.find((s) => s.number === sNum);
      if (!season || count <= 0) continue;
      const limit = Math.min(count, season.episodes.length);
      for (let idx = 0; idx < limit; idx += 1) {
        const ep = season.episodes[idx];
        const code = getEpisodeKey(ep.season, ep.number);
        epCounts[code] = Math.max(epCounts[code] || 0, 1);
      }
    }
  }

  // If the show was marked finished with only 1-episode stub placeholders, fill all aired episodes
  const stubOnlyKeys =
    Object.keys(epCounts).length > 0 &&
    Object.keys(epCounts).every((k) => /^S\d+E01$/i.test(k));
  const shouldFillAllAired =
    Boolean(sync?.markAllAiredCompleted) ||
    (prevProg.status === 'finished' && !hasDetailedEps && !hasSeasonCounts && stubOnlyKeys);

  if (shouldFillAllAired) {
    for (const ep of getAllEpisodes(freshShow)) {
      if (!isEpisodeReleased(ep)) continue;
      const code = getEpisodeKey(ep.season, ep.number);
      epCounts[code] = Math.max(epCounts[code] || 0, 1);
    }
  }

  // Match any pending IMDb TV episode rows by exact/fuzzy episode title inside freshShow
  let unresolvedImdbEps: PendingShowImportSync['pendingImdbEpisodes'];
  if (sync?.pendingImdbEpisodes?.length) {
    const allEps = getAllEpisodes(freshShow);
    const epByNorm = new Map(
      allEps.map((e) => [e.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), e] as const)
    );
    const stillMissing: NonNullable<PendingShowImportSync['pendingImdbEpisodes']> = [];
    for (const pe of sync.pendingImdbEpisodes) {
      const norm = pe.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const hit = epByNorm.get(norm);
      if (hit) {
        const code = getEpisodeKey(hit.season, hit.number);
        epCounts[code] = Math.max(epCounts[code] || 0, 1);
        if (pe.rating && !epRatings[code]) epRatings[code] = pe.rating;
        if (pe.dateStr && !epFinishedAt[code]) epFinishedAt[code] = pe.dateStr;
      } else {
        stillMissing.push(pe);
      }
    }
    if (stillMissing.length > 0 && allEps.length === 0) {
      unresolvedImdbEps = stillMissing;
    }
  }

  const intermediate: ShowProgress = {
    ...prevProg,
    episodeCounts: epCounts,
    ...(Object.keys(epFinishedAt).length > 0 ? { episodeFinishedAt: epFinishedAt } : {}),
    ...(Object.keys(epRatings).length > 0 ? { episodeRatings: epRatings } : {}),
    ...(Object.keys(seasonRatings).length > 0
      ? { seasonRatings, seasonRatingSource }
      : {}),
    ...(Object.keys(seasonFinishedAt).length > 0 ? { seasonFinishedAt } : {}),
  };

  const stats = getShowStats(freshShow, intermediate);
  const nextStatus: ShowProgress['status'] =
    stats.airedEpisodes > 0 && stats.watchedUnique >= stats.airedEpisodes
      ? 'finished'
      : stats.watchedUnique > 0 || prevProg.status === 'watching'
        ? 'watching'
        : prevProg.status;

  return {
    nextProg: {
      ...intermediate,
      status: nextStatus,
    },
    remainingSync: unresolvedImdbEps ? { pendingImdbEpisodes: unresolvedImdbEps } : undefined,
  };
}

/** Replays pending volume/chapter/issue counts onto a freshly hydrated ReadItem. */
export function replayPendingReadImportSync(
  mergedItem: ReadItem,
  prevProg: ReadProgress | undefined,
  sync: PendingReadImportSync | undefined,
  prevTotalUnits: number
): { nextProg: ReadProgress | undefined; remainingSync: PendingReadImportSync | undefined } {
  if (!prevProg) return { nextProg: prevProg, remainingSync: undefined };

  const unitSet = new Set<number>(prevProg.completedUnits || []);
  let keepCompletedVolumes: number[] | undefined;

  if (sync?.completedVolumes?.length) {
    if (mergedItem.mangaVolumes && mergedItem.mangaVolumes.length > 0) {
      const volSet = new Set(sync.completedVolumes);
      for (const vol of mergedItem.mangaVolumes) {
        if (!volSet.has(vol.number)) continue;
        for (let ch = vol.startChapter; ch <= vol.endChapter; ch += 1) {
          if (ch >= 1) unitSet.add(ch);
        }
      }
    } else {
      keepCompletedVolumes = sync.completedVolumes;
    }
  }

  if (sync?.completedChaptersCount && sync.completedChaptersCount > 0) {
    const cap = Math.min(sync.completedChaptersCount, Math.max(1, mergedItem.totalUnits));
    for (let u = 1; u <= cap; u += 1) unitSet.add(u);
  }

  if (sync?.completedIssueNumbers?.length) {
    for (const iss of sync.completedIssueNumbers) {
      if (iss >= 1) unitSet.add(iss);
    }
  }

  if (
    (sync?.markAllCompleted || (prevProg.status === 'finished' && !sync?.completedVolumes?.length)) &&
    mergedItem.totalUnits > 0 &&
    (prevTotalUnits !== mergedItem.totalUnits || unitSet.size < mergedItem.totalUnits)
  ) {
    if (prevProg.status === 'finished') {
      for (let u = 1; u <= mergedItem.totalUnits; u += 1) unitSet.add(u);
    }
  }

  const completedUnits = Array.from(unitSet).sort((a, b) => a - b);
  const highest = completedUnits.length > 0 ? completedUnits[completedUnits.length - 1] : 0;
  const currentUnit = Math.max(prevProg.currentUnit || 0, highest);
  const maxCompletedUnit = Math.max(prevProg.maxCompletedUnit || 0, currentUnit);
  const status: ReadProgress['status'] =
    mergedItem.totalUnits > 0 && completedUnits.length >= mergedItem.totalUnits
      ? 'finished'
      : completedUnits.length > 0 || prevProg.status === 'reading'
        ? 'reading'
        : prevProg.status;

  return {
    nextProg: {
      ...prevProg,
      status,
      completedUnits,
      currentUnit: status === 'finished' ? mergedItem.totalUnits : currentUnit,
      maxCompletedUnit: Math.max(maxCompletedUnit, status === 'finished' ? mergedItem.totalUnits : currentUnit),
    },
    remainingSync: keepCompletedVolumes ? { completedVolumes: keepCompletedVolumes } : undefined,
  };
}
