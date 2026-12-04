import type { CueStoreState, MediaDomain, PersonalMood } from '../types';
import { resolveComicEditionCover } from './editions';
import { getReadStats, getShowStats } from './stats';

export interface RecentEntryItem {
  key: string;
  domain: MediaDomain;
  kind: 'show' | 'movie' | 'read' | 'game';
  id: string;
  title: string;
  poster: string;
  ratio: number;
  activityMs: number;
  activityDateRaw?: string;
  subtitle: string;
  contextLabel?: string;
}

export interface JournalHistoryItem {
  key: string;
  domain: MediaDomain;
  kind: 'show' | 'movie' | 'read' | 'game';
  id: string;
  title: string;
  creator: string;
  subType: string;
  poster: string;
  ratio: number;
  isFinished: boolean;
  activityMs: number;
  activityDateRaw?: string;
  dateLabel: string;
  statusLabel: string;
  contextLabel?: string;
  rating?: number;
  mood?: PersonalMood;
  latestNoteText?: string;
  allNotesText: string;
  noteCount: number;
  genres: string[];
}

export interface HistoryDateBucket {
  key: string;
  label: string;
  sortMs: number;
}

const MONTH_ABBR = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTH_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/**
 * Parses either a YYYY-MM-DD finished date (anchored at UTC noon so local
 * timezone offsets never shift the calendar day) or a full ISO timestamp.
 * Returns 0 when empty or invalid.
 */
export function parseActivityTimestampMs(raw?: string): number {
  const s = (raw || '').trim();
  if (!s) return 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const ms = Date.parse(`${s}T12:00:00Z`);
    return Number.isFinite(ms) ? ms : 0;
  }
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Formats an activity date string concisely for poster card subtitles
 * (e.g. "Nov 27" within the same calendar year, or "Jul 2025" for prior years).
 */
export function formatRecentEntryDate(raw?: string, nowMs = Date.now()): string {
  const ms = parseActivityTimestampMs(raw);
  if (ms <= 0) return '';
  const d = new Date(ms);
  const now = new Date(nowMs);
  const s = (raw || '').trim();
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(s);
  const year = isDateOnly ? d.getUTCFullYear() : d.getFullYear();
  const monthIdx = isDateOnly ? d.getUTCMonth() : d.getMonth();
  const day = isDateOnly ? d.getUTCDate() : d.getDate();
  const month = MONTH_ABBR[monthIdx] || '';
  if (!month) return '';
  if (year === now.getFullYear()) {
    return `${month} ${day}`;
  }
  return `${month} ${year}`;
}

interface CandidateActivity {
  ms: number;
  raw?: string;
}

function pickLatestActivity(candidates: Array<string | undefined>): CandidateActivity {
  let bestMs = 0;
  let bestRaw: string | undefined;
  for (const raw of candidates) {
    const ms = parseActivityTimestampMs(raw);
    if (ms > bestMs) {
      bestMs = ms;
      bestRaw = raw;
    }
  }
  return { ms: bestMs, raw: bestRaw };
}

function mapJournalKind(
  mediaKind: CueStoreState['journalEntries'][number]['mediaKind']
): 'show' | 'movie' | 'read' | 'game' {
  if (mediaKind === 'show' || mediaKind === 'movie' || mediaKind === 'game') return mediaKind;
  return 'read';
}

/**
 * Collects recently logged, finished, rated, or tracked entries across Watch,
 * Read, and Play ordered newest-first by latest activity timestamp.
 */
export function buildRecentEntries(
  state: CueStoreState,
  limit = 18,
  nowMs = Date.now()
): RecentEntryItem[] {
  const historyMap = new Map<string, { ms: number; raw: string; codeLabel?: string }>();
  for (const h of state.history || []) {
    const key = `${h.mediaKind}:${h.mediaId}`;
    const ms = parseActivityTimestampMs(h.loggedAt);
    const prev = historyMap.get(key);
    if (!prev || ms > prev.ms) {
      historyMap.set(key, {
        ms,
        raw: h.loggedAt,
        codeLabel: h.codeLabel,
      });
    }
  }

  const journalMap = new Map<string, { ms: number; raw: string }>();
  for (const j of state.journalEntries || []) {
    const kind = mapJournalKind(j.mediaKind);
    const key = `${kind}:${j.mediaId}`;
    const ms = parseActivityTimestampMs(j.createdAt);
    const prev = journalMap.get(key);
    if (!prev || ms > prev.ms) {
      journalMap.set(key, { ms, raw: j.createdAt });
    }
  }

  const byKey = new Map<string, RecentEntryItem & { orderIdx: number }>();
  let orderCounter = 0;

  const upsert = (entry: RecentEntryItem) => {
    const existing = byKey.get(entry.key);
    if (existing) {
      if (entry.activityMs > existing.activityMs) {
        byKey.set(entry.key, { ...entry, orderIdx: existing.orderIdx });
      }
      return;
    }
    byKey.set(entry.key, { ...entry, orderIdx: orderCounter++ });
  };

  for (const id of state.showOrder) {
    const show = state.shows[id];
    const prog = state.showProgress[id];
    if (!show || !prog?.bookmarked) continue;
    const key = `show:${show.id}`;
    const hist = historyMap.get(key);
    const jnl = journalMap.get(key);
    const act = pickLatestActivity([
      prog.finishedAt,
      prog.lastWatchedAt,
      ...(prog.completedRuns || []).map((r) => r.finishedAt),
      ...Object.values(prog.episodeFinishedAt || {}),
      ...Object.values(prog.seasonFinishedAt || {}),
      hist?.raw,
      jnl?.raw,
    ]);
    const st = getShowStats(show, prog);
    const dateLabel = formatRecentEntryDate(act.raw, nowMs);
    upsert({
      key,
      domain: 'watch',
      kind: 'show',
      id: show.id,
      title: show.title,
      poster: show.posterUrl,
      ratio: st.progressRatio,
      activityMs: act.ms,
      activityDateRaw: act.raw,
      subtitle: dateLabel || String(show.year || 'Show'),
      contextLabel: hist?.codeLabel,
    });
  }

  for (const id of state.movieOrder) {
    const movie = state.movies[id];
    const prog = state.movieProgress[id];
    if (!movie || !prog) continue;
    const key = `movie:${movie.id}`;
    const hist = historyMap.get(key);
    const jnl = journalMap.get(key);
    const act = pickLatestActivity([
      prog.watchedAt,
      ...(prog.completedRuns || []).map((r) => r.finishedAt),
      hist?.raw,
      jnl?.raw,
    ]);
    const dateLabel = formatRecentEntryDate(act.raw, nowMs);
    upsert({
      key,
      domain: 'watch',
      kind: 'movie',
      id: movie.id,
      title: movie.title,
      poster: movie.posterUrl,
      ratio: prog.watchCount > 0 ? 1 : 0,
      activityMs: act.ms,
      activityDateRaw: act.raw,
      subtitle: dateLabel || String(movie.year || 'Movie'),
      contextLabel: hist?.codeLabel,
    });
  }

  for (const id of state.readOrder) {
    const item = state.readItems[id];
    const prog = state.readProgress[id];
    if (!item || !prog?.bookmarked) continue;
    const key = `read:${item.id}`;
    const hist = historyMap.get(key);
    const jnl = journalMap.get(key);
    const act = pickLatestActivity([
      prog.finishedAt,
      prog.lastReadAt,
      ...(prog.completedRuns || []).map((r) => r.finishedAt),
      ...Object.values(prog.unitFinishedAt || {}),
      hist?.raw,
      jnl?.raw,
    ]);
    const st = getReadStats(item, prog);
    const dateLabel = formatRecentEntryDate(act.raw, nowMs);
    upsert({
      key,
      domain: 'read',
      kind: 'read',
      id: item.id,
      title: item.title,
      poster: resolveComicEditionCover(item, prog.edition, prog),
      ratio: st.ratio,
      activityMs: act.ms,
      activityDateRaw: act.raw,
      subtitle: dateLabel || item.creator || String(item.year || 'Read'),
      contextLabel: hist?.codeLabel,
    });
  }

  for (const id of state.gameOrder) {
    const game = state.games[id];
    const prog = state.gameProgress[id];
    if (!game || !prog?.bookmarked) continue;
    const key = `game:${game.id}`;
    const hist = historyMap.get(key);
    const jnl = journalMap.get(key);
    const act = pickLatestActivity([
      prog.finishedAt,
      prog.lastPlayedAt,
      ...(prog.completedRuns || []).map((r) => r.finishedAt),
      ...Object.values(prog.chapterFinishedAt || {}),
      hist?.raw,
      jnl?.raw,
    ]);
    const dateLabel = formatRecentEntryDate(act.raw, nowMs);
    upsert({
      key,
      domain: 'play',
      kind: 'game',
      id: game.id,
      title: game.title,
      poster: game.coverUrl,
      ratio: Math.max(0, Math.min(1, (prog.completionPct || 0) / 100)),
      activityMs: act.ms,
      activityDateRaw: act.raw,
      subtitle: dateLabel || prog.platform || game.platforms[0] || String(game.year || 'Game'),
      contextLabel: hist?.codeLabel,
    });
  }

  // Ensure any recently logged history entry whose underlying item still exists
  // appears even if it was later unbookmarked.
  for (const h of state.history || []) {
    const key = `${h.mediaKind}:${h.mediaId}`;
    if (byKey.has(key)) continue;
    const ms = parseActivityTimestampMs(h.loggedAt);
    const dateLabel = formatRecentEntryDate(h.loggedAt, nowMs);
    if (h.mediaKind === 'show' && state.shows[h.mediaId]) {
      const show = state.shows[h.mediaId];
      const st = getShowStats(show, state.showProgress[h.mediaId]);
      upsert({
        key,
        domain: 'watch',
        kind: 'show',
        id: show.id,
        title: show.title,
        poster: show.posterUrl,
        ratio: st.progressRatio,
        activityMs: ms,
        activityDateRaw: h.loggedAt,
        subtitle: dateLabel || String(show.year || 'Show'),
        contextLabel: h.codeLabel,
      });
    } else if (h.mediaKind === 'movie' && state.movies[h.mediaId]) {
      const movie = state.movies[h.mediaId];
      const prog = state.movieProgress[h.mediaId];
      upsert({
        key,
        domain: 'watch',
        kind: 'movie',
        id: movie.id,
        title: movie.title,
        poster: movie.posterUrl,
        ratio: (prog?.watchCount || 0) > 0 ? 1 : 0,
        activityMs: ms,
        activityDateRaw: h.loggedAt,
        subtitle: dateLabel || String(movie.year || 'Movie'),
        contextLabel: h.codeLabel,
      });
    } else if (h.mediaKind === 'read' && state.readItems[h.mediaId]) {
      const item = state.readItems[h.mediaId];
      const prog = state.readProgress[h.mediaId];
      const st = getReadStats(item, prog);
      upsert({
        key,
        domain: 'read',
        kind: 'read',
        id: item.id,
        title: item.title,
        poster: resolveComicEditionCover(item, prog?.edition, prog),
        ratio: st.ratio,
        activityMs: ms,
        activityDateRaw: h.loggedAt,
        subtitle: dateLabel || item.creator || String(item.year || 'Read'),
        contextLabel: h.codeLabel,
      });
    } else if (h.mediaKind === 'game' && state.games[h.mediaId]) {
      const game = state.games[h.mediaId];
      const prog = state.gameProgress[h.mediaId];
      upsert({
        key,
        domain: 'play',
        kind: 'game',
        id: game.id,
        title: game.title,
        poster: game.coverUrl,
        ratio: Math.max(0, Math.min(1, (prog?.completionPct || 0) / 100)),
        activityMs: ms,
        activityDateRaw: h.loggedAt,
        subtitle: dateLabel || prog?.platform || game.platforms[0] || String(game.year || 'Game'),
        contextLabel: h.codeLabel,
      });
    }
  }

  return [...byKey.values()]
    .sort((a, b) => {
      if (b.activityMs !== a.activityMs) return b.activityMs - a.activityMs;
      return a.orderIdx - b.orderIdx;
    })
    .slice(0, Math.max(1, limit))
    .map(({ orderIdx: _idx, ...rest }) => rest);
}

/**
 * Computes a chronologically sortable date bucket for JournalHistoryView grouping
 * (Today, Yesterday, recent days, Month Year, or Earlier when undated).
 */
export function getHistoryDateBucket(
  activityMs: number,
  activityDateRaw?: string,
  nowMs = Date.now()
): HistoryDateBucket {
  if (!Number.isFinite(activityMs) || activityMs <= 0) {
    return { key: 'earlier', label: 'Earlier · No date', sortMs: 0 };
  }
  const d = new Date(activityMs);
  const now = new Date(nowMs);
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test((activityDateRaw || '').trim());
  const year = isDateOnly ? d.getUTCFullYear() : d.getFullYear();
  const monthIdx = isDateOnly ? d.getUTCMonth() : d.getMonth();
  const day = isDateOnly ? d.getUTCDate() : d.getDate();

  const dayNoonMs = Date.UTC(year, monthIdx, day, 12, 0, 0);
  const todayNoonMs = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const diffDays = Math.round((todayNoonMs - dayNoonMs) / 86_400_000);

  if (diffDays === 0) {
    return { key: `day-${year}-${monthIdx}-${day}`, label: 'Today', sortMs: dayNoonMs };
  }
  if (diffDays === 1) {
    return { key: `day-${year}-${monthIdx}-${day}`, label: 'Yesterday', sortMs: dayNoonMs };
  }
  if (diffDays >= 2 && diffDays <= 6) {
    const label = `${MONTH_ABBR[monthIdx] || ''} ${day}`.trim();
    return { key: `day-${year}-${monthIdx}-${day}`, label, sortMs: dayNoonMs };
  }
  const monthName = MONTH_FULL[monthIdx] || MONTH_ABBR[monthIdx] || '';
  return {
    key: `month-${year}-${monthIdx}`,
    label: `${monthName} ${year}`.trim(),
    sortMs: Date.UTC(year, monthIdx, 1, 12, 0, 0),
  };
}

/**
 * Builds a complete, container-deduplicated history across Watch, Read, and Play
 * ordered from most recently finished/logged to older/earlier titles.
 */
export function buildJournalHistoryEntries(
  state: CueStoreState,
  nowMs = Date.now()
): JournalHistoryItem[] {
  const historyMap = new Map<string, { ms: number; raw: string; codeLabel?: string }>();
  for (const h of state.history || []) {
    const key = `${h.mediaKind}:${h.mediaId}`;
    const ms = parseActivityTimestampMs(h.loggedAt);
    const prev = historyMap.get(key);
    if (!prev || ms > prev.ms) {
      historyMap.set(key, {
        ms,
        raw: h.loggedAt,
        codeLabel: h.codeLabel,
      });
    }
  }

  const notesByKey = new Map<
    string,
    {
      count: number;
      latestMs: number;
      latestRaw?: string;
      latestText?: string;
      allTexts: string[];
      latestContext?: string;
      latestRating?: number;
      latestMood?: PersonalMood;
    }
  >();
  for (const j of state.journalEntries || []) {
    const kind = mapJournalKind(j.mediaKind);
    const key = `${kind}:${j.mediaId}`;
    const ms = parseActivityTimestampMs(j.createdAt);
    const prev = notesByKey.get(key);
    if (!prev) {
      notesByKey.set(key, {
        count: 1,
        latestMs: ms,
        latestRaw: j.createdAt,
        latestText: j.text,
        allTexts: [j.text, j.contextLabel || ''].filter(Boolean),
        latestContext: j.contextLabel,
        latestRating: j.rating,
        latestMood: j.mood,
      });
    } else {
      prev.count += 1;
      if (j.text) prev.allTexts.push(j.text);
      if (j.contextLabel) prev.allTexts.push(j.contextLabel);
      if (ms >= prev.latestMs) {
        prev.latestMs = ms;
        prev.latestRaw = j.createdAt;
        prev.latestText = j.text;
        prev.latestContext = j.contextLabel;
        if (j.rating !== undefined) prev.latestRating = j.rating;
        if (j.mood !== undefined) prev.latestMood = j.mood;
      }
    }
  }

  const results = new Map<string, JournalHistoryItem>();

  const formatDateLabel = (act: CandidateActivity): string => {
    if (act.ms <= 0) return 'Earlier';
    const bucket = getHistoryDateBucket(act.ms, act.raw, nowMs);
    if (bucket.label === 'Today' || bucket.label === 'Yesterday') return bucket.label;
    return formatRecentEntryDate(act.raw, nowMs) || bucket.label;
  };

  // Shows & Anime
  const showIds = new Set<string>(state.showOrder || []);
  for (const id of Object.keys(state.showProgress || {})) showIds.add(id);
  for (const id of showIds) {
    const show = state.shows[id];
    if (!show) continue;
    const prog = state.showProgress[id];
    const key = `show:${id}`;
    const hist = historyMap.get(key);
    const noteInfo = notesByKey.get(key);
    const st = getShowStats(show, prog);
    const hasActivity = Boolean(
      hist ||
        noteInfo ||
        prog?.status === 'finished' ||
        st.watchedUnique > 0 ||
        prog?.finishedAt ||
        prog?.lastWatchedAt ||
        (prog?.completedRuns && prog.completedRuns.length > 0) ||
        Object.keys(prog?.episodeFinishedAt || {}).length > 0 ||
        Object.keys(prog?.seasonFinishedAt || {}).length > 0 ||
        (prog?.rating || 0) > 0
    );
    if (!hasActivity) continue;

    const act = pickLatestActivity([
      prog?.finishedAt,
      ...(prog?.completedRuns || []).map((r) => r.finishedAt),
      ...Object.values(prog?.seasonFinishedAt || {}),
      ...Object.values(prog?.episodeFinishedAt || {}),
      prog?.lastWatchedAt,
      hist?.raw,
      noteInfo?.latestRaw,
    ]);
    const isFinished =
      prog?.status === 'finished' ||
      st.isFinished ||
      st.isCaughtUp ||
      Boolean(prog?.finishedAt || prog?.completedRuns?.length);
    const statusLabel =
      st.isFinished || prog?.status === 'finished'
        ? 'Finished'
        : st.isCaughtUp
          ? 'Caught up'
          : st.watchedUnique > 0
            ? `${st.watchedUnique}/${st.airedEpisodes || st.totalEpisodes || '?'} eps`
            : 'Logged';

    results.set(key, {
      key,
      domain: 'watch',
      kind: 'show',
      id: show.id,
      title: show.title,
      creator: show.network || 'TV Series',
      subType: show.mediaType === 'anime' ? 'Anime' : 'Show',
      poster: show.posterUrl,
      ratio: isFinished ? 1 : st.progressRatio,
      isFinished,
      activityMs: act.ms,
      activityDateRaw: act.raw,
      dateLabel: formatDateLabel(act),
      statusLabel,
      contextLabel: noteInfo?.latestContext || hist?.codeLabel,
      rating: prog?.rating ?? noteInfo?.latestRating,
      mood: prog?.mood ?? noteInfo?.latestMood,
      latestNoteText: noteInfo?.latestText,
      allNotesText: noteInfo ? noteInfo.allTexts.join(' ') : '',
      noteCount: noteInfo?.count || 0,
      genres: show.genres || [],
    });
  }

  // Movies
  const movieIds = new Set<string>(state.movieOrder || []);
  for (const id of Object.keys(state.movieProgress || {})) movieIds.add(id);
  for (const id of movieIds) {
    const movie = state.movies[id];
    if (!movie) continue;
    const prog = state.movieProgress[id];
    const key = `movie:${id}`;
    const hist = historyMap.get(key);
    const noteInfo = notesByKey.get(key);
    const hasActivity = Boolean(
      hist ||
        noteInfo ||
        prog?.status === 'watched' ||
        (prog?.watchCount || 0) > 0 ||
        prog?.watchedAt ||
        (prog?.completedRuns && prog.completedRuns.length > 0) ||
        (prog?.rating || 0) > 0
    );
    if (!hasActivity) continue;

    const act = pickLatestActivity([
      prog?.watchedAt,
      ...(prog?.completedRuns || []).map((r) => r.finishedAt),
      hist?.raw,
      noteInfo?.latestRaw,
    ]);
    const isFinished =
      prog?.status === 'watched' ||
      (prog?.watchCount || 0) > 0 ||
      Boolean(prog?.watchedAt || prog?.completedRuns?.length);
    const statusLabel =
      (prog?.watchCount || 0) > 1
        ? `Watched ×${prog?.watchCount}`
        : isFinished
          ? 'Watched'
          : 'Logged';

    results.set(key, {
      key,
      domain: 'watch',
      kind: 'movie',
      id: movie.id,
      title: movie.title,
      creator: movie.director || 'Film',
      subType: 'Movie',
      poster: movie.posterUrl,
      ratio: isFinished ? 1 : 0,
      isFinished,
      activityMs: act.ms,
      activityDateRaw: act.raw,
      dateLabel: formatDateLabel(act),
      statusLabel,
      contextLabel: noteInfo?.latestContext || hist?.codeLabel,
      rating: prog?.rating ?? noteInfo?.latestRating,
      mood: prog?.mood ?? noteInfo?.latestMood,
      latestNoteText: noteInfo?.latestText,
      allNotesText: noteInfo ? noteInfo.allTexts.join(' ') : '',
      noteCount: noteInfo?.count || 0,
      genres: movie.genres || [],
    });
  }

  // Read (Novels, Manga, Comics)
  const readIds = new Set<string>(state.readOrder || []);
  for (const id of Object.keys(state.readProgress || {})) readIds.add(id);
  for (const id of readIds) {
    const item = state.readItems[id];
    if (!item) continue;
    const prog = state.readProgress[id];
    const key = `read:${id}`;
    const hist = historyMap.get(key);
    const noteInfo = notesByKey.get(key);
    const st = getReadStats(item, prog);
    const hasActivity = Boolean(
      hist ||
        noteInfo ||
        prog?.status === 'finished' ||
        st.current > 0 ||
        prog?.finishedAt ||
        prog?.lastReadAt ||
        (prog?.completedRuns && prog.completedRuns.length > 0) ||
        Object.keys(prog?.unitFinishedAt || {}).length > 0 ||
        (prog?.rating || 0) > 0
    );
    if (!hasActivity) continue;

    const act = pickLatestActivity([
      prog?.finishedAt,
      ...(prog?.completedRuns || []).map((r) => r.finishedAt),
      ...Object.values(prog?.unitFinishedAt || {}),
      prog?.lastReadAt,
      hist?.raw,
      noteInfo?.latestRaw,
    ]);
    const isFinished =
      st.isFinished ||
      st.isCaughtUp ||
      Boolean(prog?.finishedAt || prog?.completedRuns?.length);
    const statusLabel = st.isFinished
      ? 'Finished'
      : st.isCaughtUp
        ? 'Caught up'
        : st.current > 0
          ? `${st.current}/${st.total} ${item.unit}`
          : 'Logged';

    results.set(key, {
      key,
      domain: 'read',
      kind: 'read',
      id: item.id,
      title: item.title,
      creator: item.creator || item.comicPublisher || 'Author',
      subType: item.format === 'manga' ? 'Manga' : item.format === 'comic' ? 'Comic' : 'Novel',
      poster: resolveComicEditionCover(item, prog?.edition, prog),
      ratio: isFinished ? 1 : st.ratio,
      isFinished,
      activityMs: act.ms,
      activityDateRaw: act.raw,
      dateLabel: formatDateLabel(act),
      statusLabel,
      contextLabel: noteInfo?.latestContext || hist?.codeLabel || (prog?.editionTitle ? prog.editionTitle : undefined),
      rating: prog?.rating ?? noteInfo?.latestRating,
      mood: prog?.mood ?? noteInfo?.latestMood,
      latestNoteText: noteInfo?.latestText,
      allNotesText: noteInfo ? noteInfo.allTexts.join(' ') : '',
      noteCount: noteInfo?.count || 0,
      genres: item.genres || [],
    });
  }

  // Games
  const gameIds = new Set<string>(state.gameOrder || []);
  for (const id of Object.keys(state.gameProgress || {})) gameIds.add(id);
  for (const id of gameIds) {
    const game = state.games[id];
    if (!game) continue;
    const prog = state.gameProgress[id];
    const key = `game:${id}`;
    const hist = historyMap.get(key);
    const noteInfo = notesByKey.get(key);
    const hasActivity = Boolean(
      hist ||
        noteInfo ||
        prog?.status === 'completed' ||
        (prog?.hoursPlayed || 0) > 0 ||
        (prog?.completionPct || 0) > 0 ||
        (prog?.currentChapter || 0) > 0 ||
        prog?.finishedAt ||
        prog?.lastPlayedAt ||
        (prog?.completedRuns && prog.completedRuns.length > 0) ||
        Object.keys(prog?.chapterFinishedAt || {}).length > 0 ||
        (prog?.rating || 0) > 0
    );
    if (!hasActivity) continue;

    const act = pickLatestActivity([
      prog?.finishedAt,
      ...(prog?.completedRuns || []).map((r) => r.finishedAt),
      ...Object.values(prog?.chapterFinishedAt || {}),
      prog?.lastPlayedAt,
      hist?.raw,
      noteInfo?.latestRaw,
    ]);
    const isFinished =
      prog?.status === 'completed' ||
      (prog?.completionPct || 0) >= 100 ||
      Boolean(prog?.finishedAt || prog?.completedRuns?.length);
    const statusLabel = prog?.platinum
      ? 'Platinum'
      : isFinished
        ? 'Completed'
        : (prog?.completionPct || 0) > 0
          ? `${Math.round(prog!.completionPct)}%`
          : (prog?.hoursPlayed || 0) > 0
            ? `${prog!.hoursPlayed}h played`
            : 'Logged';

    results.set(key, {
      key,
      domain: 'play',
      kind: 'game',
      id: game.id,
      title: game.title,
      creator: game.developer || prog?.platform || 'Game',
      subType: 'Game',
      poster: game.coverUrl,
      ratio: isFinished ? 1 : Math.max(0, Math.min(1, (prog?.completionPct || 0) / 100)),
      isFinished,
      activityMs: act.ms,
      activityDateRaw: act.raw,
      dateLabel: formatDateLabel(act),
      statusLabel,
      contextLabel: noteInfo?.latestContext || hist?.codeLabel,
      rating: prog?.rating ?? noteInfo?.latestRating,
      mood: prog?.mood ?? noteInfo?.latestMood,
      latestNoteText: noteInfo?.latestText,
      allNotesText: noteInfo ? noteInfo.allTexts.join(' ') : '',
      noteCount: noteInfo?.count || 0,
      genres: game.genres || [],
    });
  }

  return [...results.values()].sort((a, b) => {
    if (b.activityMs !== a.activityMs) return b.activityMs - a.activityMs;
    if (a.isFinished !== b.isFinished) return a.isFinished ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}
