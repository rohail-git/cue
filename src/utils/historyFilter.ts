import type {
  CueStoreState,
  HistoryEntry,
  MediaDomain,
  PlayFilter,
  ReadFilter,
  WatchFilter,
} from '../types';
import { getMediaCollectionBadge } from './collection';

export type ShelfCollectionFilter = 'all' | 'owned' | 'wishlist';

export function filterWatchHistory(
  history: HistoryEntry[],
  state: Pick<CueStoreState, 'shows' | 'showProgress' | 'movies' | 'movieProgress'>,
  filter: WatchFilter,
  shelfFilter: ShelfCollectionFilter = 'all'
): HistoryEntry[] {
  return history.filter((h) => {
    if (h.domain !== 'watch') return false;

    if (filter === 'movie') {
      if (h.mediaKind !== 'movie') return false;
    } else if (filter === 'tv') {
      if (h.mediaKind !== 'show') return false;
      if (state.shows[h.mediaId]?.mediaType === 'anime') return false;
    } else if (filter === 'anime') {
      if (h.mediaKind !== 'show') return false;
      if (state.shows[h.mediaId]?.mediaType !== 'anime') return false;
    }

    if (shelfFilter !== 'all') {
      if (h.mediaKind === 'movie') {
        const movie = state.movies[h.mediaId];
        if (!movie) return false;
        const b = getMediaCollectionBadge('movie', movie, state.movieProgress[h.mediaId]);
        return shelfFilter === 'owned' ? b.hasAnyOwned : b.hasAnyWishlist;
      }
      if (h.mediaKind === 'show') {
        const show = state.shows[h.mediaId];
        if (!show) return false;
        const b = getMediaCollectionBadge('show', show, state.showProgress[h.mediaId]);
        return shelfFilter === 'owned' ? b.hasAnyOwned : b.hasAnyWishlist;
      }
      return false;
    }

    return true;
  });
}

export function filterReadHistory(
  history: HistoryEntry[],
  state: Pick<CueStoreState, 'readItems' | 'readProgress' | 'atomicReadUnits'>,
  filter: ReadFilter,
  shelfFilter: ShelfCollectionFilter = 'all'
): HistoryEntry[] {
  return history.filter((h) => {
    if (h.domain !== 'read') return false;

    const item = state.readItems[h.mediaId];
    if (filter !== 'all') {
      if (!item || item.format !== filter) return false;
    }

    if (shelfFilter !== 'all') {
      if (!item) return false;
      const b = getMediaCollectionBadge(
        'read',
        item,
        state.readProgress[h.mediaId],
        state.atomicReadUnits
      );
      return shelfFilter === 'owned' ? b.hasAnyOwned : b.hasAnyWishlist;
    }

    return true;
  });
}

export function filterPlayHistory(
  history: HistoryEntry[],
  state: Pick<CueStoreState, 'games' | 'gameProgress'>,
  filter: PlayFilter,
  shelfFilter: ShelfCollectionFilter = 'all'
): HistoryEntry[] {
  return history.filter((h) => {
    if (h.domain !== 'play') return false;

    const prog = state.gameProgress[h.mediaId];
    if (filter !== 'all') {
      if (!prog || prog.status !== filter) return false;
    }

    if (shelfFilter !== 'all') {
      const game = state.games[h.mediaId];
      if (!game) return false;
      const b = getMediaCollectionBadge('game', game, prog);
      return shelfFilter === 'owned' ? b.hasAnyOwned : b.hasAnyWishlist;
    }

    return true;
  });
}

export function filterQueueHistory(
  history: HistoryEntry[],
  domainFilter: 'all' | MediaDomain
): HistoryEntry[] {
  if (domainFilter === 'all') return history;
  return history.filter((h) => h.domain === domainFilter);
}
