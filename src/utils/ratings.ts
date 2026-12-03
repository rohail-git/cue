import type { GameProgress, RatingSource, ReadProgress, Show, ShowProgress } from '../types';
import { getEpisodeKey } from './stats';

export function roundRatingHalf(avg: number): number {
  return Math.max(0.5, Math.min(5, Math.round(avg * 2) / 2));
}

export function roundRatingTenth(avg: number): number {
  return Math.max(0.5, Math.min(5, Math.round(avg * 10) / 10));
}

export function formatRating(val: number): string {
  return Number.isInteger(val) ? val.toFixed(0) : val.toFixed(1);
}

export function getSeasonEpisodeAverage(
  show: Show,
  seasonNumber: number,
  progress?: ShowProgress
): { avg: number; count: number; total: number } | null {
  const season = show.seasons.find((s) => s.number === seasonNumber);
  if (!season || season.episodes.length === 0) return null;
  const ratings = progress?.episodeRatings || {};
  const vals: number[] = [];
  for (const ep of season.episodes) {
    const r = ratings[getEpisodeKey(ep.season, ep.number)];
    if (typeof r === 'number' && r > 0) vals.push(r);
  }
  if (vals.length === 0) return null;
  return {
    avg: vals.reduce((s, r) => s + r, 0) / vals.length,
    count: vals.length,
    total: season.episodes.length,
  };
}

export function getEffectiveSeasonRating(
  show: Show,
  seasonNumber: number,
  progress?: ShowProgress
): { rating: number; source: RatingSource; episodeCount: number } | null {
  const epAvg = getSeasonEpisodeAverage(show, seasonNumber, progress);
  const seasonRating = progress?.seasonRatings?.[seasonNumber];
  const seasonSource = progress?.seasonRatingSource?.[seasonNumber];

  if (typeof seasonRating === 'number' && seasonRating > 0 && seasonSource !== 'auto') {
    return {
      rating: seasonRating,
      source: 'manual',
      episodeCount: epAvg?.count || 0,
    };
  }
  if (epAvg && epAvg.count > 0) {
    return {
      rating: epAvg.avg,
      source: 'auto',
      episodeCount: epAvg.count,
    };
  }
  if (typeof seasonRating === 'number' && seasonRating > 0) {
    return {
      rating: seasonRating,
      source: seasonSource || 'manual',
      episodeCount: 0,
    };
  }
  return null;
}

export function getShowCalculatedAverage(
  show: Show,
  progress?: ShowProgress
): { avg: number; count: number; basis: 'episodes' | 'seasons' } | null {
  const hasManualSeasonRating = show.seasons.some((s) => {
    const r = progress?.seasonRatings?.[s.number];
    const src = progress?.seasonRatingSource?.[s.number];
    return typeof r === 'number' && r > 0 && src !== 'auto';
  });

  const validEpRatings: number[] = [];
  for (const season of show.seasons) {
    for (const ep of season.episodes) {
      const r = progress?.episodeRatings?.[getEpisodeKey(ep.season, ep.number)];
      if (typeof r === 'number' && r > 0) {
        validEpRatings.push(r);
      }
    }
  }

  if (!hasManualSeasonRating && validEpRatings.length > 0) {
    return {
      avg: validEpRatings.reduce((s, r) => s + r, 0) / validEpRatings.length,
      count: validEpRatings.length,
      basis: 'episodes',
    };
  }

  const effectiveSeasonRatings: number[] = [];
  for (const season of show.seasons) {
    const effective = getEffectiveSeasonRating(show, season.number, progress);
    if (effective && effective.rating > 0) {
      effectiveSeasonRatings.push(effective.rating);
    }
  }

  if (effectiveSeasonRatings.length > 0) {
    return {
      avg: effectiveSeasonRatings.reduce((s, r) => s + r, 0) / effectiveSeasonRatings.length,
      count: effectiveSeasonRatings.length,
      basis: 'seasons',
    };
  }

  const legacyEpRatings = Object.values(progress?.episodeRatings || {}).filter(
    (r): r is number => typeof r === 'number' && r > 0
  );
  if (legacyEpRatings.length > 0) {
    return {
      avg: legacyEpRatings.reduce((s, r) => s + r, 0) / legacyEpRatings.length,
      count: legacyEpRatings.length,
      basis: 'episodes',
    };
  }
  return null;
}

export function getReadUnitsAverage(
  progress?: ReadProgress
): { avg: number; count: number } | null {
  const vals = Object.values(progress?.unitRatings || {}).filter(
    (r): r is number => typeof r === 'number' && r > 0
  );
  if (vals.length === 0) return null;
  return {
    avg: vals.reduce((s, r) => s + r, 0) / vals.length,
    count: vals.length,
  };
}

export function getGameChaptersAverage(
  progress?: GameProgress
): { avg: number; count: number } | null {
  const vals = Object.values(progress?.chapterRatings || {}).filter(
    (r): r is number => typeof r === 'number' && r > 0
  );
  if (vals.length === 0) return null;
  return {
    avg: vals.reduce((s, r) => s + r, 0) / vals.length,
    count: vals.length,
  };
}

/**
 * Applies an atom-derived average rating automatically while preserving explicit or
 * legacy manual ratings (`source !== 'auto'`) until the user resets back to auto.
 */
export function applyAutoRating(
  currentRating: number | undefined,
  currentSource: RatingSource | undefined,
  calculatedAvg: number | null
): { rating: number | undefined; source: RatingSource | undefined } {
  if (typeof currentRating === 'number' && currentRating > 0 && currentSource !== 'auto') {
    return {
      rating: currentRating,
      source: currentSource || 'manual',
    };
  }
  if (calculatedAvg !== null && Number.isFinite(calculatedAvg) && calculatedAvg > 0) {
    return {
      rating: roundRatingTenth(calculatedAvg),
      source: 'auto',
    };
  }
  return {
    rating: undefined,
    source: undefined,
  };
}
