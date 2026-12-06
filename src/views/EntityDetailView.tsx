import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Check,
  ChevronLeft,
  Loader2,
  Plus,
  Star,
} from 'lucide-react';
import { MediaImage } from '../components/MediaImage';
import {
  fetchEntityProfileAndWorks,
  type EntityProfileResult,
  type EntityWorkItem,
} from '../services/entityApi';
import {
  hydrateLiveGameItem,
  hydrateLiveMovie,
  hydrateLiveReadItem,
  hydrateLiveShow,
} from '../services/mediaApi';
import { useCueStore } from '../store/useCueStore';
import type { EntityRef, MediaDomain } from '../types';
import { findAnyStoredIdForLiveResult } from '../utils/libraryIdentity';

function formatKindBadge(kind: EntityRef['kind']): string {
  if (kind === 'character') return 'Character';
  if (kind === 'cast') return 'Cast';
  return 'Creator';
}

function formatStatusLabel(status?: string): string {
  if (!status) return 'In library';
  if (status === 'want_to_read') return 'Want to read';
  if (status === 'watchlist') return 'Watchlist';
  return status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, ' ');
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function EntityDetailView({ entity }: { entity: EntityRef }) {
  const {
    state,
    goBack,
    pushRoute,
    addLiveShowToStore,
    addLiveMovieToStore,
    addLiveReadToStore,
    addLiveGameToStore,
    toggleShowBookmark,
    toggleMovieWatchlist,
    toggleReadBookmark,
    toggleGameBookmark,
  } = useCueStore();

  const [profile, setProfile] = useState<EntityProfileResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [hydratingWorkKey, setHydratingWorkKey] = useState<string | null>(null);
  const [domainFilter, setDomainFilter] = useState<'all' | MediaDomain>('all');
  const [libraryOnly, setLibraryOnly] = useState(false);
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setDomainFilter('all');
    fetchEntityProfileAndWorks(entity, state)
      .then((res) => {
        if (!cancelled) setProfile(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [entity.canonicalId, entity.tmdbPersonId, entity.anilistId, entity.igdbCompanyName]);

  const rawWorks = profile?.works || [];
  const availableDomains = useMemo(() => {
    const set = new Set<MediaDomain>();
    for (const w of rawWorks) set.add(w.domain);
    return Array.from(set);
  }, [rawWorks]);

  const inLibraryCount = useMemo(
    () => rawWorks.filter((w) => w.inLibrary).length,
    [rawWorks]
  );

  const visibleWorks = useMemo(() => {
    const list = rawWorks.filter((w) => {
      if (domainFilter !== 'all' && w.domain !== domainFilter) return false;
      if (libraryOnly && !w.inLibrary) return false;
      return true;
    });
    if (sortOrder === 'oldest') {
      return [...list].sort((a, b) => {
        const yA = a.releaseDateIso || (a.year ? `${a.year}-01-01` : '9999-12-31');
        const yB = b.releaseDateIso || (b.year ? `${b.year}-01-01` : '9999-12-31');
        return yA.localeCompare(yB);
      });
    }
    return list;
  }, [rawWorks, domainFilter, libraryOnly, sortOrder]);

  const navigateToLibraryId = (kind: EntityWorkItem['kind'], id: string) => {
    if (kind === 'show') pushRoute({ view: 'show-detail', showId: id });
    else if (kind === 'movie') pushRoute({ view: 'movie-detail', movieId: id });
    else if (kind === 'read') pushRoute({ view: 'read-detail', readId: id });
    else pushRoute({ view: 'game-detail', gameId: id });
  };

  const handleOpenOrAddWork = async (work: EntityWorkItem, andAddOnly: boolean) => {
    const storedId =
      work.libraryId ||
      (work.liveItem ? findAnyStoredIdForLiveResult(state, work.liveItem) : undefined);

    if (storedId) {
      if (andAddOnly) {
        if (work.kind === 'show' && state.shows[storedId]) {
          if (state.showProgress[storedId]?.bookmarked) toggleShowBookmark(storedId);
          else addLiveShowToStore(state.shows[storedId], true);
        } else if (work.kind === 'movie' && state.movies[storedId]) {
          if (state.movieProgress[storedId]) toggleMovieWatchlist(storedId);
          else addLiveMovieToStore(state.movies[storedId], 'watchlist', true);
        } else if (work.kind === 'read' && state.readItems[storedId]) {
          if (state.readProgress[storedId]?.bookmarked) toggleReadBookmark(storedId);
          else addLiveReadToStore(state.readItems[storedId], 'want_to_read', true);
        } else if (work.kind === 'game' && state.games[storedId]) {
          if (state.gameProgress[storedId]?.bookmarked) toggleGameBookmark(storedId);
          else addLiveGameToStore(state.games[storedId], 'backlog', true);
        }
        return;
      }
      navigateToLibraryId(work.kind, storedId);
      return;
    }

    if (!work.liveItem) return;
    const item = work.liveItem;
    if (hydratingWorkKey === work.workKey) return;
    setHydratingWorkKey(work.workKey);

    try {
      if (item.kind === 'movie') {
        const movie = hydrateLiveMovie(item);
        if (andAddOnly) {
          addLiveMovieToStore(state.movies[movie.id] || movie, 'watchlist', true);
        } else {
          if (!state.movies[movie.id]) addLiveMovieToStore(movie, 'watchlist', false);
          pushRoute({ view: 'movie-detail', movieId: movie.id });
        }
        return;
      }
      if (item.kind === 'read') {
        const readItem = hydrateLiveReadItem(item);
        if (andAddOnly) {
          addLiveReadToStore(state.readItems[readItem.id] || readItem, 'want_to_read', true);
        } else {
          if (!state.readItems[readItem.id]) addLiveReadToStore(readItem, 'want_to_read', false);
          pushRoute({ view: 'read-detail', readId: readItem.id });
        }
        return;
      }
      if (item.kind === 'game') {
        const game = hydrateLiveGameItem(item);
        if (andAddOnly) {
          addLiveGameToStore(state.games[game.id] || game, 'backlog', true);
        } else {
          if (!state.games[game.id]) addLiveGameToStore(game, 'backlog', false);
          pushRoute({ view: 'game-detail', gameId: game.id });
        }
        return;
      }

      // Show hydration
      const hydratedShow = await hydrateLiveShow(item, state.settings.tmdbApiKey);
      if (andAddOnly) {
        addLiveShowToStore(state.shows[hydratedShow.id] || hydratedShow, true);
      } else {
        if (!state.shows[hydratedShow.id]) addLiveShowToStore(hydratedShow, false);
        pushRoute({ view: 'show-detail', showId: hydratedShow.id });
      }
    } finally {
      setHydratingWorkKey(null);
    }
  };

  const displayAvatar = profile?.avatarUrl || entity.avatarUrl || entity.fallbackAvatarUrl;
  const displaySubtitle = profile?.subtitle || entity.role;
  const isLogoHeader = Boolean(
    displayAvatar &&
      (/igdb\.com\/.*\/t_logo_/i.test(displayAvatar) ||
        (entity.kind === 'creator' &&
          (entity.domainHint === 'play' || Boolean(entity.igdbCompanyName))))
  );

  return (
    <div className="min-h-dvh pb-24 bg-background">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-4 md:pt-20 divide-y divide-white/[0.08]">
        {/* Frameless Header */}
        <header className="pb-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={goBack}
              aria-label="Back"
              className="h-9 px-3 rounded-full bg-surface border border-white/10 inline-flex items-center gap-1.5 text-xs font-semibold text-ink hover:bg-surface-raised transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-faint">
              {formatKindBadge(entity.kind)}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <div
              className={`w-16 h-20 sm:w-20 sm:h-24 rounded-2xl overflow-hidden border border-white/10 shrink-0 flex items-center justify-center ${
                isLogoHeader ? 'bg-white/[0.04] p-2' : 'bg-surface'
              }`}
            >
              {displayAvatar ? (
                <MediaImage
                  src={displayAvatar}
                  alt={entity.name}
                  className={
                    isLogoHeader
                      ? 'w-full h-full object-contain'
                      : 'w-full h-full object-cover object-[50%_18%]'
                  }
                />
              ) : (
                <span className="font-display font-bold text-lg text-ink-dim">
                  {getInitials(entity.name)}
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <h1 className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight text-ink leading-tight truncate">
                {entity.name}
              </h1>
              {displaySubtitle && (
                <p className="text-xs sm:text-sm text-ink-dim truncate mt-0.5">
                  {displaySubtitle}
                </p>
              )}
              <p className="text-xs text-ink-faint tabular-nums mt-1.5">
                {loading && rawWorks.length === 0
                  ? 'Finding works…'
                  : `${rawWorks.length} ${rawWorks.length === 1 ? 'work' : 'works'}${
                      inLibraryCount > 0 ? ` · ${inLibraryCount} in your library` : ''
                    }`}
              </p>
            </div>
          </div>

          {/* Filters & Sort */}
          <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {availableDomains.length > 1 && (
                <>
                  {(['all', ...availableDomains] as const).map((d) => {
                    const active = domainFilter === d;
                    const label =
                      d === 'all' ? 'All' : d === 'watch' ? 'Watch' : d === 'read' ? 'Read' : 'Play';
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDomainFilter(d)}
                        className={`px-3 py-1 rounded-full text-xs font-semibold border shrink-0 transition-colors ${
                          active
                            ? 'bg-white border-white text-[#131519]'
                            : 'bg-surface border-white/10 text-ink-dim hover:text-ink'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </>
              )}

              {inLibraryCount > 0 && (
                <button
                  type="button"
                  onClick={() => setLibraryOnly((v) => !v)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border shrink-0 transition-colors ${
                    libraryOnly
                      ? 'bg-watched/20 border-watched/50 text-watched'
                      : 'bg-surface border-white/10 text-ink-dim hover:text-ink'
                  }`}
                >
                  In library ({inLibraryCount})
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSortOrder((s) => (s === 'newest' ? 'oldest' : 'newest'))}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface border border-white/10 text-xs font-semibold text-ink-dim hover:text-ink shrink-0 transition-colors"
            >
              <ArrowDownUp className="w-3 h-3" />
              <span>{sortOrder === 'newest' ? 'Newest first' : 'Oldest first'}</span>
            </button>
          </div>
        </header>

        {/* Chronological Works List */}
        <section className="py-4">
          {loading && rawWorks.length === 0 ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-ink-dim">
              <Loader2 className="w-4 h-4 animate-spin text-brand" />
              <span>Loading credits &amp; filmography / bibliography…</span>
            </div>
          ) : visibleWorks.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <p className="text-sm font-semibold text-ink">No matching works found</p>
              <p className="text-xs text-ink-dim">
                {libraryOnly
                  ? 'No works for this filter are in your Cue library yet.'
                  : 'Try another cast member, character, or creator.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {visibleWorks.map((work) => {
                const liveInLibId = work.liveItem
                  ? findAnyStoredIdForLiveResult(state, work.liveItem)
                  : undefined;
                const isAdded = Boolean(
                  work.inLibrary ||
                    (liveInLibId &&
                      ((work.kind === 'show' && state.showProgress[liveInLibId]?.bookmarked) ||
                        (work.kind === 'movie' && state.movieProgress[liveInLibId]) ||
                        (work.kind === 'read' && state.readProgress[liveInLibId]?.bookmarked) ||
                        (work.kind === 'game' && state.gameProgress[liveInLibId]?.bookmarked)))
                );
                const isBusy = hydratingWorkKey === work.workKey;
                const domainTint =
                  work.domain === 'watch'
                    ? 'text-watch border-watch/35'
                    : work.domain === 'read'
                      ? 'text-read border-read/35'
                      : 'text-play border-play/35';

                return (
                  <div
                    key={work.workKey}
                    className="py-3 flex items-center gap-3 justify-between"
                  >
                    <button
                      type="button"
                      onClick={() => void handleOpenOrAddWork(work, false)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left group"
                    >
                      <div className="w-11 aspect-[2/3] rounded-lg overflow-hidden bg-surface border border-white/10 shrink-0">
                        <MediaImage
                          src={work.posterUrl}
                          alt={work.title}
                          className="w-full h-full object-cover"
                        />
                      </div>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <p className="text-sm font-semibold text-ink group-hover:text-brand truncate transition-colors">
                            {work.title}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-ink-dim tabular-nums">
                          <span>{work.year > 0 ? work.year : 'TBA'}</span>
                          <span className="text-ink-faint">·</span>
                          <span className={`uppercase font-semibold ${domainTint.split(' ')[0]}`}>
                            {work.mediaType}
                          </span>
                          {work.roleNote && (
                            <>
                              <span className="text-ink-faint">·</span>
                              <span className="truncate max-w-[180px] text-ink-dim">
                                {work.roleNote}
                              </span>
                            </>
                          )}
                        </div>

                        {isAdded && (
                          <div className="flex items-center gap-1.5 pt-0.5">
                            <span className="text-[10.5px] font-semibold text-watched">
                              {formatStatusLabel(work.libraryStatus)}
                            </span>
                            {typeof work.libraryRating === 'number' && work.libraryRating > 0 && (
                              <span className="text-[10.5px] font-semibold text-brand inline-flex items-center gap-0.5 tabular-nums">
                                <Star className="w-2.5 h-2.5 fill-brand text-brand" />
                                {work.libraryRating}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleOpenOrAddWork(work, true)}
                      disabled={isBusy}
                      aria-label={isAdded ? `Saved ${work.title}` : `Add ${work.title}`}
                      className={`h-8 w-8 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                        isAdded
                          ? 'bg-watched/15 border-watched/45 text-watched'
                          : 'bg-surface border-white/15 text-ink-dim hover:text-ink hover:border-brand/50'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isAdded ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {loading && rawWorks.length > 0 && (
            <div className="pt-3 flex items-center justify-center gap-2 text-[11px] text-ink-faint">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Checking additional sources…</span>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
