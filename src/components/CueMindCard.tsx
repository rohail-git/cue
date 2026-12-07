import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Compass,
  Eye,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import {
  fetchAllDiscoverRails,
  fetchTmdbRecommendations,
  hydrateLiveGameItem,
  hydrateLiveMovie,
  hydrateLiveReadItem,
  hydrateLiveShow,
  type LiveSearchResult,
} from '../services/mediaApi';
import { useCueStore } from '../store/useCueStore';
import type { MediaDomain } from '../types';
import {
  computeCueMind,
  computeCueMindDiscover,
  type CueMindDiscoverPick,
  type CueMindThought,
  type DiscoverMindScope,
  type MindIntent,
  type TasteAnchorTitle,
} from '../utils/cueMind';
import { scanAndRepairLibrary } from '../utils/libraryHeal';
import { MediaImage } from './MediaImage';

const INTENT_TABS: Array<{ id: MindIntent; label: string }> = [
  { id: 'auto', label: 'Smart' },
  { id: 'quick', label: 'Quick' },
  { id: 'deep', label: 'Deep' },
  { id: 'finish', label: 'Finish' },
];

const DISCOVER_SCOPE_TABS: Array<{ id: DiscoverMindScope; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'watch', label: 'Watch' },
  { id: 'read', label: 'Read' },
  { id: 'play', label: 'Play' },
];

let cachedLiveDiscoverPool: { ts: number; items: LiveSearchResult[] } | null = null;
const DISCOVER_POOL_TTL_MS = 10 * 60_000;

const cachedAnchorRecsByKey = new Map<
  string,
  { ts: number; anchor: TasteAnchorTitle; items: LiveSearchResult[] }
>();

function formatBadgeLabel(item: LiveSearchResult): string {
  if (item.mediaType === 'tv') return 'SHOW';
  if (item.mediaType === 'anime') return 'ANIME';
  if (item.mediaType === 'movie') return 'MOVIE';
  if (item.mediaType === 'manga') return 'MANGA';
  if (item.mediaType === 'comic') return 'COMIC';
  if (item.mediaType === 'novel') return 'NOVEL';
  return 'GAME';
}

function domainAccentText(domain: MediaDomain | 'all'): string {
  if (domain === 'watch') return 'text-watch';
  if (domain === 'read') return 'text-read';
  if (domain === 'play') return 'text-play';
  return 'text-brand';
}

export function CueMindCard({
  domainFilter = 'all',
  initialSide = 'continue',
  onSideChange,
}: {
  domainFilter?: 'all' | MediaDomain;
  initialSide?: 'continue' | 'discover';
  onSideChange?: (side: 'continue' | 'discover') => void;
}) {
  const {
    state,
    pushRoute,
    switchTab,
    patchMediaMetadata,
    updateSettings,
    showToast,
    addLiveShowToStore,
    addLiveMovieToStore,
    addLiveReadToStore,
    addLiveGameToStore,
    updateReadEditionCovers,
    dismissMindRecommendation,
    recordMindDiscoverAccept,
  } = useCueStore();

  const collapsed = Boolean(state.settings.cueMindCollapsed);

  const [mindSide, setMindSide] = useState<'continue' | 'discover'>(initialSide);
  const [intent, setIntent] = useState<MindIntent>('auto');
  const [thoughtIndex, setThoughtIndex] = useState(0);

  const [discoverScope, setDiscoverScope] = useState<DiscoverMindScope>(domainFilter);
  const [discoverIndex, setDiscoverIndex] = useState(0);
  const [livePool, setLivePool] = useState<LiveSearchResult[]>(
    () => cachedLiveDiscoverPool?.items || []
  );
  const [anchorRecItems, setAnchorRecItems] = useState<LiveSearchResult[]>([]);
  const [anchorRecMap, setAnchorRecMap] = useState<Map<string, TasteAnchorTitle>>(
    () => new Map()
  );
  const [busyAction, setBusyAction] = useState<'preview' | 'add' | null>(null);
  const [repairing, setRepairing] = useState(false);

  useEffect(() => {
    setMindSide(initialSide);
  }, [initialSide]);

  useEffect(() => {
    setDiscoverScope(domainFilter);
    setDiscoverIndex(0);
    setThoughtIndex(0);
  }, [domainFilter]);

  const setSide = (next: 'continue' | 'discover') => {
    setMindSide(next);
    onSideChange?.(next);
  };

  const toggleCollapsed = () => {
    updateSettings({ cueMindCollapsed: !collapsed });
  };

  const snapshot = useMemo(
    () => computeCueMind(state, intent, domainFilter),
    [state, intent, domainFilter]
  );

  const activeThought: CueMindThought =
    snapshot.thoughts[thoughtIndex % snapshot.thoughts.length] || snapshot.thoughts[0];

  const mergedLivePool = useMemo(() => {
    if (anchorRecItems.length === 0) return livePool;
    return [...anchorRecItems, ...livePool];
  }, [anchorRecItems, livePool]);

  const discoverPicks = useMemo(
    () => computeCueMindDiscover(state, snapshot.taste, mergedLivePool, discoverScope, anchorRecMap),
    [state, snapshot.taste, mergedLivePool, discoverScope, anchorRecMap]
  );

  const activeDiscover: CueMindDiscoverPick | null =
    discoverPicks.length > 0 ? discoverPicks[discoverIndex % discoverPicks.length] : null;

  // Fetch general live Discover pool when expanded (or use session cache)
  useEffect(() => {
    if (collapsed) return;
    if (
      cachedLiveDiscoverPool &&
      Date.now() - cachedLiveDiscoverPool.ts < DISCOVER_POOL_TTL_MS
    ) {
      setLivePool(cachedLiveDiscoverPool.items);
      return;
    }
    let cancelled = false;
    fetchAllDiscoverRails(state.settings.tmdbApiKey)
      .then((rails) => {
        if (cancelled) return;
        const flat: LiveSearchResult[] = [];
        for (const r of rails) {
          for (const it of r.items) flat.push(it);
        }
        cachedLiveDiscoverPool = { ts: Date.now(), items: flat };
        setLivePool(flat);
      })
      .catch(() => {
        // Curated candidate pool stays active immediately even if live rails fail
      });
    return () => {
      cancelled = true;
    };
  }, [collapsed, state.settings.tmdbApiKey]);

  // Fetch collaborative TMDB recommendations seeded from top 2 Watch anchors
  const watchSeeds = useMemo(() => {
    const out: Array<{ mediaType: 'tv' | 'movie'; tmdbId: number; anchor: TasteAnchorTitle }> = [];
    for (const a of snapshot.taste.anchorTitles) {
      if (a.kind !== 'show' && a.kind !== 'movie') continue;
      const tmdbId =
        a.tmdbId ??
        (a.kind === 'show' ? state.shows[a.id]?.tmdbId : state.movies[a.id]?.tmdbId);
      if (typeof tmdbId === 'number' && tmdbId > 0) {
        out.push({
          mediaType: a.kind === 'show' ? 'tv' : 'movie',
          tmdbId,
          anchor: a,
        });
      }
      if (out.length >= 2) break;
    }
    return out;
  }, [snapshot.taste.anchorTitles, state.shows, state.movies]);

  useEffect(() => {
    if (collapsed || watchSeeds.length === 0) return;
    let cancelled = false;

    const applySeeds = () => {
      const items: LiveSearchResult[] = [];
      const map = new Map<string, TasteAnchorTitle>();
      for (const s of watchSeeds) {
        const k = `${s.mediaType}:${s.tmdbId}`;
        const cached = cachedAnchorRecsByKey.get(k);
        if (cached) {
          for (const it of cached.items) {
            if (!map.has(it.id)) {
              map.set(it.id, s.anchor);
              items.push(it);
            }
          }
        }
      }
      if (!cancelled && items.length > 0) {
        setAnchorRecItems(items);
        setAnchorRecMap(map);
      }
    };

    const missing = watchSeeds.filter((s) => {
      const k = `${s.mediaType}:${s.tmdbId}`;
      const cached = cachedAnchorRecsByKey.get(k);
      return !cached || Date.now() - cached.ts >= DISCOVER_POOL_TTL_MS;
    });

    if (missing.length === 0) {
      applySeeds();
      return;
    }

    Promise.all(
      missing.map(async (s) => {
        const items = await fetchTmdbRecommendations(s.mediaType, s.tmdbId, state.settings.tmdbApiKey);
        const k = `${s.mediaType}:${s.tmdbId}`;
        cachedAnchorRecsByKey.set(k, { ts: Date.now(), anchor: s.anchor, items });
      })
    )
      .then(() => applySeeds())
      .catch(() => {
        // Silent fallback to rails + curated catalog
      });

    return () => {
      cancelled = true;
    };
  }, [collapsed, watchSeeds, state.settings.tmdbApiKey]);

  const handleRunSelfHeal = async () => {
    if (repairing) return;
    setRepairing(true);
    try {
      const summary = await scanAndRepairLibrary(state, patchMediaMetadata);
      if (summary.repaired > 0 || summary.clearedStaleComics > 0) {
        showToast(
          `Self-healed ${summary.repaired} covers & ${summary.clearedStaleComics} comic caches`,
          undefined,
          undefined,
          { domain: 'watch', subtitle: 'Cue Mind Integrity' }
        );
      } else {
        showToast(`Verified ${summary.scanned} library items — all healthy`);
      }
    } finally {
      setRepairing(false);
    }
  };

  const handleOpenThoughtTarget = (thought: CueMindThought) => {
    if (thought.requiresHeal) {
      handleRunSelfHeal();
      return;
    }
    const tgt = thought.target;
    if (!tgt) {
      setSide('discover');
      return;
    }
    if (tgt.kind === 'show') pushRoute({ view: 'show-detail', showId: tgt.id });
    else if (tgt.kind === 'movie') pushRoute({ view: 'movie-detail', movieId: tgt.id });
    else if (tgt.kind === 'read') pushRoute({ view: 'read-detail', readId: tgt.id });
    else if (tgt.kind === 'game') pushRoute({ view: 'game-detail', gameId: tgt.id });
    else pushRoute({ view: 'list-detail', listId: tgt.id });
  };

  const handleDiscoverAction = async (pick: CueMindDiscoverPick, andAdd: boolean) => {
    if (busyAction) return;
    setBusyAction(andAdd ? 'add' : 'preview');
    const item = pick.item;
    try {
      if (item.kind === 'movie') {
        const movie = hydrateLiveMovie(item);
        addLiveMovieToStore(state.movies[movie.id] || movie, 'watchlist', andAdd);
        if (andAdd) recordMindDiscoverAccept(item.genres);
        else pushRoute({ view: 'movie-detail', movieId: movie.id });
        return;
      }
      if (item.kind === 'read') {
        const readItem = hydrateLiveReadItem(item);
        if (!state.readItems[readItem.id]) {
          addLiveReadToStore(readItem, 'want_to_read', andAdd);
        } else {
          updateReadEditionCovers(
            readItem.id,
            readItem.editionCovers || {},
            readItem.title,
            readItem.editionIssueCounts,
            readItem.editionVariants
          );
          if (andAdd) addLiveReadToStore(state.readItems[readItem.id], 'want_to_read', true);
        }
        if (andAdd) recordMindDiscoverAccept(item.genres);
        else pushRoute({ view: 'read-detail', readId: readItem.id });
        return;
      }
      if (item.kind === 'game') {
        const game = hydrateLiveGameItem(item);
        addLiveGameToStore(state.games[game.id] || game, 'backlog', andAdd);
        if (andAdd) recordMindDiscoverAccept(item.genres);
        else pushRoute({ view: 'game-detail', gameId: game.id });
        return;
      }
      const show = state.shows[item.id] || (await hydrateLiveShow(item, state.settings.tmdbApiKey));
      addLiveShowToStore(show, andAdd);
      if (andAdd) recordMindDiscoverAccept(item.genres);
      else pushRoute({ view: 'show-detail', showId: show.id });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSkipDiscover = (pick: CueMindDiscoverPick) => {
    dismissMindRecommendation(pick.item.id, pick.item.genres);
    setDiscoverIndex(0);
  };

  const showIntroBanner = snapshot.taste.isUnlocked && !state.settings.cueMindIntroDismissed;
  const healCount = snapshot.brokenCoverCount + snapshot.staleComicCount;

  const collapsedTeaser =
    mindSide === 'discover' && activeDiscover
      ? `${activeDiscover.item.title} · ${activeDiscover.matchPct}% match`
      : activeThought.headline;

  return (
    <section
      aria-label="Cue Mind"
      className={`border-y border-white/[0.08] transition-all ${
        collapsed ? 'py-2.5 mb-5' : 'py-3.5 mb-6'
      }`}
    >
      {/* Top Header Row */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        {collapsed ? (
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={false}
            aria-controls="cue-mind-body"
            className="flex items-center gap-2 min-w-0 flex-1 text-left group"
          >
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-brand shrink-0">
              <Sparkles className="w-3.5 h-3.5" />
              Cue Mind
            </span>
            <span className="text-[11px] text-ink-faint shrink-0 hidden sm:inline">
              · {snapshot.greeting}
            </span>
            <span className="text-xs text-ink-dim truncate group-hover:text-ink transition-colors">
              · {collapsedTeaser}
            </span>
          </button>
        ) : (
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-brand shrink-0">
              <Sparkles className="w-3.5 h-3.5" />
              Cue Mind
            </span>
            <span className="text-[11px] text-ink-faint truncate">· {snapshot.greeting}</span>
          </div>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          {!collapsed && (
            <>
              <div className="inline-flex items-center gap-0.5 mr-1">
                <button
                  type="button"
                  onClick={() => setSide('continue')}
                  aria-pressed={mindSide === 'continue'}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                    mindSide === 'continue'
                      ? 'bg-white/[0.12] text-ink'
                      : 'text-ink-dim hover:text-ink hover:bg-white/[0.05]'
                  }`}
                >
                  <span>Continue</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSide('discover')}
                  aria-pressed={mindSide === 'discover'}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                    mindSide === 'discover'
                      ? 'bg-white/[0.12] text-ink'
                      : 'text-ink-dim hover:text-ink hover:bg-white/[0.05]'
                  }`}
                >
                  <Compass className="w-3 h-3" />
                  <span>Discover</span>
                </button>
              </div>

              {mindSide === 'continue' && snapshot.thoughts.length > 1 && (
                <button
                  type="button"
                  onClick={() => setThoughtIndex((i) => (i + 1) % snapshot.thoughts.length)}
                  aria-label="Next thought"
                  className="h-7 px-2 rounded-full inline-flex items-center gap-1 text-[11px] font-medium text-ink-dim hover:text-ink hover:bg-white/[0.06] transition-colors shrink-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span className="tabular-nums">
                    {(thoughtIndex % snapshot.thoughts.length) + 1}/{snapshot.thoughts.length}
                  </span>
                </button>
              )}

              {mindSide === 'discover' && discoverPicks.length > 1 && (
                <button
                  type="button"
                  onClick={() => setDiscoverIndex((i) => (i + 1) % discoverPicks.length)}
                  aria-label="Next recommendation"
                  className="h-7 px-2 rounded-full inline-flex items-center gap-1 text-[11px] font-medium text-ink-dim hover:text-ink hover:bg-white/[0.06] transition-colors shrink-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span className="tabular-nums">
                    {(discoverIndex % discoverPicks.length) + 1}/{discoverPicks.length}
                  </span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-controls="cue-mind-body"
            aria-label={collapsed ? 'Expand Cue Mind' : 'Collapse Cue Mind'}
            className="w-7 h-7 rounded-full inline-flex items-center justify-center text-ink-dim hover:text-ink hover:bg-white/[0.07] transition-colors shrink-0"
          >
            {collapsed ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronUp className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Body */}
      {!collapsed && (
        <div id="cue-mind-body">
          {/* First-Time Unlock Intro (frameless accent rule) */}
          {showIntroBanner && (
            <div className="border-l-2 border-brand/70 pl-3 py-1 mt-2.5 flex items-center justify-between gap-3 flex-wrap animate-fade-in">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-xs font-semibold text-ink">
                  Cue Mind unlocked · learned from {snapshot.taste.learnedEntriesCount} entries
                </p>
                <p className="text-[11.5px] text-ink-dim leading-snug">
                  Pick what to <span className="text-ink font-medium">Continue</span> or flip to{' '}
                  <span className="text-ink font-medium">Discover</span> tailored matches.
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSide('discover');
                    setDiscoverIndex(0);
                    updateSettings({ cueMindIntroDismissed: true });
                  }}
                  className="px-3 py-1 rounded-full bg-brand text-brand-ink text-[11px] font-semibold hover:opacity-95"
                >
                  Try Discover
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ cueMindIntroDismissed: true })}
                  className="px-2.5 py-1 rounded-full bg-white/[0.06] text-[11px] font-semibold text-ink-dim hover:text-ink"
                >
                  Got it
                </button>
              </div>
            </div>
          )}

          {/* Sub-filter Strip */}
          <div className="mt-2.5 flex items-center gap-1 overflow-x-auto no-scrollbar">
            {mindSide === 'continue'
              ? INTENT_TABS.map((t) => {
                  const active = intent === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setIntent(t.id);
                        setThoughtIndex(0);
                      }}
                      aria-pressed={active}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 transition-colors ${
                        active
                          ? 'bg-white/[0.11] text-ink'
                          : 'text-ink-dim hover:text-ink hover:bg-white/[0.05]'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })
              : DISCOVER_SCOPE_TABS.map((t) => {
                  const active = discoverScope === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setDiscoverScope(t.id);
                        setDiscoverIndex(0);
                      }}
                      aria-pressed={active}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 transition-colors ${
                        active
                          ? 'bg-white/[0.11] text-ink'
                          : 'text-ink-dim hover:text-ink hover:bg-white/[0.05]'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
          </div>

          {/* Active Recommendation Content (frameless editorial layout) */}
          <div key={mindSide} data-mind-side={mindSide} className="animate-detail-flip">
            {mindSide === 'continue' ? (
              <div className="pt-3 pb-1 flex items-center gap-3.5 min-w-0">
                {activeThought.target?.posterUrl && (
                  <button
                    type="button"
                    onClick={() => handleOpenThoughtTarget(activeThought)}
                    className="w-[50px] h-[74px] rounded-lg overflow-hidden bg-surface-raised shrink-0"
                  >
                    <MediaImage
                      src={activeThought.target.posterUrl}
                      alt={activeThought.target.title}
                      className="w-full h-full object-cover"
                    />
                  </button>
                )}

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span
                      className={`text-[10px] font-bold uppercase tracking-[0.09em] leading-none ${domainAccentText(
                        activeThought.domain
                      )}`}
                    >
                      {activeThought.tag}
                    </span>
                    {activeThought.metaLine && (
                      <span className="text-[10.5px] text-ink-faint truncate tabular-nums">
                        · {activeThought.metaLine}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenThoughtTarget(activeThought)}
                    className="block w-full text-left font-display font-bold text-[15.5px] text-ink leading-snug truncate hover:text-brand transition-colors"
                  >
                    {activeThought.headline}
                  </button>
                  <p className="text-xs text-ink-dim leading-relaxed line-clamp-2 mt-0.5">
                    {activeThought.reason}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenThoughtTarget(activeThought)}
                  aria-label={activeThought.actionLabel}
                  className="h-8 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-ink inline-flex items-center gap-1 shrink-0 transition-colors"
                >
                  <span className="hidden sm:inline">{activeThought.actionLabel}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-brand" />
                </button>
              </div>
            ) : activeDiscover ? (
              <div className="pt-3 pb-1 flex items-start gap-3.5 min-w-0">
                <button
                  type="button"
                  onClick={() => handleDiscoverAction(activeDiscover, false)}
                  className="w-[52px] h-[78px] rounded-lg overflow-hidden bg-surface-raised shrink-0"
                >
                  <MediaImage
                    src={activeDiscover.item.posterUrl}
                    alt={activeDiscover.item.title}
                    className="w-full h-full object-cover"
                  />
                </button>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                    <span
                      className={`text-[10px] font-bold uppercase tracking-[0.09em] leading-none ${domainAccentText(
                        activeDiscover.domain
                      )}`}
                    >
                      {activeDiscover.tag}
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-faint leading-none">
                      · {formatBadgeLabel(activeDiscover.item)}
                    </span>
                    <span className="text-[11px] font-semibold text-watched tabular-nums ml-auto">
                      {activeDiscover.matchPct}% match
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDiscoverAction(activeDiscover, false)}
                    className="block w-full text-left font-display font-bold text-[15.5px] text-ink leading-snug truncate hover:text-brand transition-colors"
                  >
                    {activeDiscover.item.title}
                  </button>

                  <p className="text-[11px] text-ink-faint truncate tabular-nums">
                    {[activeDiscover.item.year, activeDiscover.item.director]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>

                  <p className="text-xs text-ink-dim leading-snug line-clamp-2 mt-1">
                    {activeDiscover.reason}
                  </p>

                  <div className="flex items-center gap-2 mt-2.5 flex-wrap">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => handleDiscoverAction(activeDiscover, true)}
                      className="h-7 px-3 rounded-full bg-brand text-brand-ink text-[11.5px] font-semibold inline-flex items-center gap-1 hover:opacity-95 disabled:opacity-50"
                    >
                      {busyAction === 'add' ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>Add</span>
                    </button>

                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => handleDiscoverAction(activeDiscover, false)}
                      className="h-7 px-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[11.5px] font-semibold text-ink inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      {busyAction === 'preview' ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-ink-dim" />
                      )}
                      <span>Preview</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSkipDiscover(activeDiscover)}
                      aria-label={`Skip ${activeDiscover.item.title}`}
                      className="h-7 px-2 rounded-full text-[11px] font-medium text-ink-dim hover:text-ink hover:bg-white/[0.06] inline-flex items-center gap-1 ml-auto transition-colors"
                    >
                      <X className="w-3 h-3" />
                      <span>Skip</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="pt-3 pb-1 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink">
                    All caught up in this Discover filter
                  </p>
                  <p className="text-[11px] text-ink-dim mt-0.5">
                    Switch to All or open Search to explore more titles.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => switchTab('search')}
                  className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-ink shrink-0 transition-colors"
                >
                  Open Search
                </button>
              </div>
            )}
          </div>

          {/* Slim Editorial Footer */}
          <div className="mt-2.5 pt-2 border-t border-white/[0.05] flex items-center justify-between gap-2 flex-wrap">
            <p className="text-[11px] text-ink-faint min-w-0">
              {mindSide === 'discover' ? snapshot.taste.summaryLine : snapshot.balanceNote}
            </p>
            <div className="flex items-center gap-3 shrink-0">
              {healCount > 0 && (
                <button
                  type="button"
                  disabled={repairing}
                  onClick={handleRunSelfHeal}
                  className="text-[11px] font-medium text-ink-dim hover:text-ink inline-flex items-center gap-1 disabled:opacity-50 transition-colors"
                >
                  {repairing ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Wrench className="w-3 h-3" />
                  )}
                  <span>
                    {repairing
                      ? 'Repairing…'
                      : `Repair ${healCount} ${healCount === 1 ? 'item' : 'items'}`}
                  </span>
                </button>
              )}
              {mindSide === 'discover' && (
                <button
                  type="button"
                  onClick={() => switchTab('search')}
                  className="text-[11px] font-semibold text-brand hover:underline"
                >
                  Browse all →
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
