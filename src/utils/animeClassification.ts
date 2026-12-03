import type { Show } from '../types';

export const JAPANESE_ANIME_NETWORKS = [
  'tv tokyo',
  'tokyo mx',
  'mbs',
  'mainichi broadcasting system',
  'fuji tv',
  'at-x',
  'bs11',
  'tbs',
  'nippon tv',
  'nhk',
  'tv asahi',
  'crunchyroll',
  'abema',
  'kansai tv',
  'cbc',
  'ytv',
  'wowow',
  'bandai channel',
  'tv aichi',
  'tv osaka',
  'aniplex',
  'tx network',
  'sbs',
] as const;

const JAPANESE_NETWORK_SET = new Set<string>(JAPANESE_ANIME_NETWORKS);

export function isTmdbAnime(input: {
  genreIds?: number[];
  genres?: string[];
  originalLanguage?: string;
  originCountry?: string[];
  isMovie?: boolean;
}): boolean {
  if (input.isMovie) return false;
  const genresLower = (input.genres || []).map((g) => g.toLowerCase());
  if (genresLower.includes('anime')) return true;

  const hasAnimation =
    Boolean(input.genreIds?.includes(16)) || genresLower.includes('animation');
  if (!hasAnimation) return false;

  const isJapaneseLang = input.originalLanguage?.toLowerCase() === 'ja';
  const isJapaneseCountry = Boolean(
    input.originCountry?.some((c) => c.toUpperCase() === 'JP')
  );
  return isJapaneseLang || isJapaneseCountry;
}

export function isTvMazeAnime(input: {
  language?: string;
  type?: string;
  genres?: string[];
  networkCountry?: string;
}): boolean {
  const genresLower = (input.genres || []).map((g) => g.toLowerCase());
  if (genresLower.includes('anime')) return true;

  if (input.type === 'Animation') {
    const isJapanese =
      input.language === 'Japanese' ||
      input.networkCountry?.toUpperCase() === 'JP';
    return isJapanese;
  }
  return false;
}

function isJapaneseNetwork(network?: string): boolean {
  if (!network) return false;
  const lower = network.trim().toLowerCase();
  if (!lower) return false;
  if (JAPANESE_NETWORK_SET.has(lower)) return true;
  return JAPANESE_ANIME_NETWORKS.some((n) => lower.includes(n));
}

export function inferShowMediaType(
  show: Pick<
    Show,
    'id' | 'mediaType' | 'mediaTypeManual' | 'genres' | 'anilistId' | 'network'
  >
): 'tv' | 'anime' {
  if (show.mediaTypeManual) {
    return show.mediaType === 'anime' ? 'anime' : 'tv';
  }
  if (show.mediaType === 'anime') return 'anime';
  if (Boolean(show.anilistId) || show.id.startsWith('anilist-')) return 'anime';

  const genresLower = (show.genres || []).map((g) => g.toLowerCase());
  if (genresLower.includes('anime')) return 'anime';
  if (genresLower.includes('animation') && isJapaneseNetwork(show.network)) {
    return 'anime';
  }
  return 'tv';
}

export function syncAnimeGenre(genres: string[], isAnime: boolean): string[] {
  const list = Array.isArray(genres) ? genres : [];
  const hasAnime = list.some((g) => g.toLowerCase() === 'anime');
  if (isAnime) {
    return hasAnime ? [...list] : ['Anime', ...list];
  }
  const filtered = list.filter((g) => g.toLowerCase() !== 'anime');
  return filtered.length > 0 ? filtered : ['Series'];
}
