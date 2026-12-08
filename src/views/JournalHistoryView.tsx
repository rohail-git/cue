import { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  Clock,
  LayoutGrid,
  LayoutList,
  Search,
  Star,
  X,
} from 'lucide-react';
import { MediaImage } from '../components/MediaImage';
import { MOOD_OPTIONS } from '../components/PersonalNotesSection';
import { useCueStore } from '../store/useCueStore';
import type { MediaDomain, PersonalMood } from '../types';
import {
  buildJournalHistoryEntries,
  getHistoryDateBucket,
  type JournalHistoryItem,
} from '../utils/recentEntries';
import { formatRating } from '../utils/ratings';

type HistorySort = 'newest' | 'oldest' | 'rating' | 'domain' | 'title';
type HistoryViewMode = 'list' | 'grid';
type HistoryFilter = 'all' | MediaDomain;

const DOMAIN_PILLS: Array<{
  id: HistoryFilter;
  label: string;
  activeClass: string;
}> = [
  {
    id: 'all',
    label: 'All',
    activeClass: 'bg-white border-white text-[#131519]',
  },
  {
    id: 'watch',
    label: 'Watch',
    activeClass: 'bg-watch/15 border-watch/45 text-watch',
  },
  {
    id: 'read',
    label: 'Read',
    activeClass: 'bg-read/15 border-read/45 text-read',
  },
  {
    id: 'play',
    label: 'Play',
    activeClass: 'bg-play/15 border-play/45 text-play',
  },
];

function compareByChronologicalOrder(
  a: JournalHistoryItem,
  b: JournalHistoryItem,
  dir: 'desc' | 'asc'
): number {
  const aDated = a.activityMs > 0;
  const bDated = b.activityMs > 0;
  if (aDated !== bDated) return aDated ? -1 : 1;
  if (aDated && bDated && a.activityMs !== b.activityMs) {
    return dir === 'desc' ? b.activityMs - a.activityMs : a.activityMs - b.activityMs;
  }
  return a.title.localeCompare(b.title);
}

export function JournalHistoryView() {
  const { state, pushRoute, goBack } = useCueStore();

  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [finishedOnly, setFinishedOnly] = useState(false);
  const [sort, setSort] = useState<HistorySort>('newest');
  const [viewMode, setViewMode] = useState<HistoryViewMode>('list');
  const [searchQuery, setSearchQuery] = useState('');

  const allEntries = useMemo(() => buildJournalHistoryEntries(state), [state]);

  const baseScopeEntries = useMemo(() => {
    return finishedOnly ? allEntries.filter((e) => e.isFinished) : allEntries;
  }, [allEntries, finishedOnly]);

  const domainCounts = useMemo(() => {
    const counts: Record<HistoryFilter, number> = {
      all: baseScopeEntries.length,
      watch: 0,
      read: 0,
      play: 0,
    };
    for (const e of baseScopeEntries) counts[e.domain] += 1;
    return counts;
  }, [baseScopeEntries]);

  const filteredEntries = useMemo(() => {
    let entries = [...baseScopeEntries];

    if (filter !== 'all') {
      entries = entries.filter((e) => e.domain === filter);
    }

    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length > 0) {
      entries = entries.filter((e) => {
        const hay = [
          e.title,
          e.creator,
          e.subType,
          e.statusLabel,
          e.contextLabel,
          e.allNotesText,
          e.dateLabel,
          ...e.genres,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return tokens.every((tok) => hay.includes(tok));
      });
    }

    switch (sort) {
      case 'newest':
        entries.sort((a, b) => compareByChronologicalOrder(a, b, 'desc'));
        break;
      case 'oldest':
        entries.sort((a, b) => compareByChronologicalOrder(a, b, 'asc'));
        break;
      case 'rating':
        entries.sort((a, b) => {
          const ar = a.rating || 0;
          const br = b.rating || 0;
          if (br !== ar) return br - ar;
          return compareByChronologicalOrder(a, b, 'desc');
        });
        break;
      case 'domain':
        entries.sort(
          (a, b) =>
            a.domain.localeCompare(b.domain) || compareByChronologicalOrder(a, b, 'desc')
        );
        break;
      case 'title':
        entries.sort((a, b) => a.title.localeCompare(b.title));
        break;
    }

    return entries;
  }, [baseScopeEntries, filter, sort, searchQuery]);

  const isChronological = sort === 'newest' || sort === 'oldest';

  const dateGroups = useMemo(() => {
    if (!isChronological) return [];
    const groups = new Map<
      string,
      { key: string; label: string; sortMs: number; entries: JournalHistoryItem[] }
    >();
    const nowMs = Date.now();
    for (const entry of filteredEntries) {
      const bucket = getHistoryDateBucket(entry.activityMs, entry.activityDateRaw, nowMs);
      const existing = groups.get(bucket.key);
      if (existing) {
        existing.entries.push(entry);
      } else {
        groups.set(bucket.key, {
          key: bucket.key,
          label: bucket.label,
          sortMs: bucket.sortMs,
          entries: [entry],
        });
      }
    }
    return [...groups.values()].sort((a, b) => {
      if (a.sortMs === 0 && b.sortMs !== 0) return 1;
      if (b.sortMs === 0 && a.sortMs !== 0) return -1;
      return sort === 'newest' ? b.sortMs - a.sortMs : a.sortMs - b.sortMs;
    });
  }, [filteredEntries, isChronological, sort]);

  const hasActiveFilters =
    filter !== 'all' || finishedOnly || searchQuery.trim().length > 0;

  const handleOpenEntry = (entry: JournalHistoryItem) => {
    if (entry.kind === 'show') pushRoute({ view: 'show-detail', showId: entry.id });
    else if (entry.kind === 'movie') pushRoute({ view: 'movie-detail', movieId: entry.id });
    else if (entry.kind === 'game') pushRoute({ view: 'game-detail', gameId: entry.id });
    else pushRoute({ view: 'read-detail', readId: entry.id });
  };

  const getMoodObj = (mood?: PersonalMood) =>
    mood ? MOOD_OPTIONS.find((m) => m.key === mood) : undefined;

  const domainBadgeClass = (domain: MediaDomain) =>
    domain === 'watch'
      ? 'bg-watch/15 text-watch border-watch/25'
      : domain === 'read'
        ? 'bg-read/15 text-read border-read/25'
        : 'bg-play/15 text-play border-play/25';

  const renderListCard = (entry: JournalHistoryItem) => {
    const moodObj = getMoodObj(entry.mood);
    return (
      <article
        key={entry.key}
        onClick={() => handleOpenEntry(entry)}
        role="listitem"
        className="border-b border-white/[0.06] py-3.5 px-1.5 rounded-lg hover:bg-white/[0.03] flex items-start gap-3 group cursor-pointer transition-colors"
      >
        <div className="w-12 h-[68px] rounded-lg overflow-hidden bg-surface-raised shrink-0">
          <MediaImage
            src={entry.poster}
            alt={entry.title}
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink group-hover:text-brand transition-colors truncate">
              {entry.title}
            </h3>
            <span className="text-[11px] font-medium text-ink-faint tabular-nums shrink-0">
              {entry.dateLabel}
            </span>
          </div>

          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            <span
              className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded border ${domainBadgeClass(
                entry.domain
              )}`}
            >
              {entry.subType}
            </span>

            {entry.isFinished ? (
              <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-watched/12 text-watched">
                <CheckCircle2 className="w-3 h-3" />
                <span>{entry.statusLabel}</span>
              </span>
            ) : (
              <span className="text-[11px] font-medium text-ink-dim tabular-nums">
                {entry.statusLabel}
              </span>
            )}

            {entry.contextLabel && (
              <span className="text-[11px] text-ink-dim tabular-nums">
                · {entry.contextLabel}
              </span>
            )}

            {typeof entry.rating === 'number' && entry.rating > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-brand tabular-nums">
                · <Star className="w-3 h-3 fill-brand text-brand" />
                {formatRating(entry.rating)}
              </span>
            )}

            {moodObj && (
              <span className="text-xs" title={moodObj.label}>
                {moodObj.emoji}
              </span>
            )}
          </div>

          <p className="text-[11.5px] text-ink-dim truncate mt-1">
            {entry.creator}
            {entry.noteCount > 0 ? ` · ${entry.noteCount} ${entry.noteCount === 1 ? 'note' : 'notes'}` : ''}
          </p>

          {entry.latestNoteText && (
            <p className="text-[12.5px] text-ink/85 leading-snug mt-1.5 line-clamp-2">
              {entry.latestNoteText}
            </p>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="min-h-dvh pb-28 md:pb-14 bg-background">
      {/* Opaque Sticky Header cleanly below floating desktop nav */}
      <div className="sticky top-0 z-20 bg-background pt-3 md:pt-[76px] border-b border-white/[0.06]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10">
          <div className="flex items-center justify-between gap-3 pb-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={goBack}
                aria-label="Back to journal"
                className="h-9 w-9 rounded-full bg-surface border border-white/10 flex items-center justify-center text-ink hover:bg-surface-raised shrink-0 transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>

              <div className="min-w-0">
                <h1 className="font-display font-bold text-xl text-ink truncate">
                  History
                </h1>
                <p className="text-xs text-ink-dim truncate tabular-nums">
                  {hasActiveFilters
                    ? `${filteredEntries.length} of ${allEntries.length} titles`
                    : `${filteredEntries.length} ${
                        filteredEntries.length === 1 ? 'title' : 'titles'
                      } · Finished & logged`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Sort */}
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as HistorySort)}
                aria-label="Sort history"
                className="h-9 rounded-xl bg-surface border border-white/10 px-3 pr-8 text-xs sm:text-sm text-ink outline-none focus:border-brand appearance-none bg-no-repeat bg-[length:15px]"
                style={{
                  backgroundImage:
                    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%239aa3b2' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E\")",
                  backgroundPosition: 'right 8px center',
                }}
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="rating">Highest Rated</option>
                <option value="domain">By Domain</option>
                <option value="title">Title A–Z</option>
              </select>

              {/* View Mode Toggle */}
              <div className="inline-flex rounded-full bg-surface border border-white/10 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-label="List view"
                  aria-pressed={viewMode === 'list'}
                  className={`p-1.5 rounded-full transition-colors ${
                    viewMode === 'list' ? 'bg-white/12 text-ink' : 'text-ink-dim hover:text-ink'
                  }`}
                >
                  <LayoutList className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-label="Grid view"
                  aria-pressed={viewMode === 'grid'}
                  className={`p-1.5 rounded-full transition-colors ${
                    viewMode === 'grid' ? 'bg-white/12 text-ink' : 'text-ink-dim hover:text-ink'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Search + Domain Pills + Finished Toggle */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pb-3">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-faint pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search titles, creators, notes, or dates…"
                aria-label="Search history"
                className="w-full h-10 rounded-xl bg-surface border border-white/10 pl-10 pr-9 text-sm text-ink placeholder:text-ink-faint outline-none focus:border-brand transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-ink-faint hover:text-ink"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
              {DOMAIN_PILLS.map((pill) => {
                const active = filter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setFilter(pill.id)}
                    aria-pressed={active}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border shrink-0 transition-colors whitespace-nowrap ${
                      active
                        ? pill.activeClass
                        : 'bg-surface border-white/10 text-ink-dim hover:text-ink'
                    }`}
                  >
                    {pill.label} ({domainCounts[pill.id]})
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setFinishedOnly((prev) => !prev)}
                aria-pressed={finishedOnly}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold border shrink-0 transition-colors whitespace-nowrap ${
                  finishedOnly
                    ? 'bg-watched/15 border-watched/45 text-watched'
                    : 'bg-surface border-white/10 text-ink-dim hover:text-ink'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Finished only</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 pt-5 pb-20">
        {filteredEntries.length === 0 ? (
          <div className="border-y border-white/[0.08] py-10 px-4 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-surface-raised border border-white/10 flex items-center justify-center mx-auto">
              <Calendar className="w-6 h-6 text-ink-dim" />
            </div>
            <div>
              <p className="text-base font-semibold text-ink">
                {allEntries.length === 0
                  ? 'No finished or logged titles yet'
                  : 'No matching titles'}
              </p>
              <p className="text-sm text-ink-dim mt-1">
                {allEntries.length === 0
                  ? 'Watch episodes, finish books, complete games, or log notes to build your timeline.'
                  : searchQuery.trim()
                    ? `No entries matched "${searchQuery.trim()}" with the current filters.`
                    : 'No entries match the current domain or finished filter.'}
              </p>
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  setFinishedOnly(false);
                  setSearchQuery('');
                }}
                className="px-4 py-2 rounded-full bg-brand text-brand-ink text-xs font-semibold hover:opacity-90 transition-opacity"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : viewMode === 'list' ? (
          isChronological ? (
            <div className="space-y-6" role="list" aria-label="History timeline">
              {dateGroups.map((group) => (
                <section
                  key={group.key}
                  className="space-y-2.5"
                  aria-labelledby={`hist-group-${group.key}`}
                >
                  <h2
                    id={`hist-group-${group.key}`}
                    className="text-[11px] font-bold uppercase tracking-wider text-ink-faint flex items-center gap-2"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>
                      {group.label} · {group.entries.length}{' '}
                      {group.entries.length === 1 ? 'title' : 'titles'}
                    </span>
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 md:gap-x-6 border-t border-white/[0.06]" role="list">
                    {group.entries.map((entry) => renderListCard(entry))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div
              className="grid grid-cols-1 md:grid-cols-2 md:gap-x-6 border-t border-white/[0.06]"
              role="list"
              aria-label="Sorted history entries"
            >
              {filteredEntries.map((entry) => renderListCard(entry))}
            </div>
          )
        ) : (
          <div
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3"
            role="list"
            aria-label="History entries grid"
          >
            {filteredEntries.map((entry) => {
              const domainTone =
                entry.domain === 'watch'
                  ? { badge: 'text-watch', bar: 'bg-watch' }
                  : entry.domain === 'read'
                    ? { badge: 'text-read', bar: 'bg-read' }
                    : { badge: 'text-play', bar: 'bg-play' };

              return (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() => handleOpenEntry(entry)}
                  className="w-full flex flex-col items-stretch justify-start self-start text-left group"
                  role="listitem"
                >
                  <div className="relative aspect-[2/3] w-full rounded-[16px] overflow-hidden bg-surface border border-white/10">
                    <MediaImage
                      src={entry.poster}
                      alt={entry.title}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                    <span
                      className={`absolute top-1.5 left-1.5 px-1.5 py-[2px] rounded bg-[#0F1318]/85 border border-white/10 text-[9px] font-semibold uppercase tracking-wide leading-none ${domainTone.badge}`}
                    >
                      {entry.subType}
                    </span>
                    {typeof entry.rating === 'number' && entry.rating > 0 && (
                      <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 px-1.5 py-[2px] rounded bg-[#0F1318]/85 border border-white/10 text-[10px] font-semibold text-brand tabular-nums leading-none">
                        <Star className="w-2.5 h-2.5 fill-brand text-brand" />
                        {formatRating(entry.rating)}
                      </span>
                    )}
                    <div className="absolute bottom-0 inset-x-0 h-[3px] bg-black/50">
                      <div
                        className={`h-full ${entry.isFinished ? 'bg-watched' : domainTone.bar}`}
                        style={{ width: `${Math.round(Math.max(0.08, entry.ratio) * 100)}%` }}
                      />
                    </div>
                  </div>
                  <p className="mt-2 w-full text-sm font-medium text-ink line-clamp-2 leading-snug">
                    {entry.title}
                  </p>
                  <p className="w-full text-[11.5px] text-ink-dim truncate tabular-nums mt-0.5">
                    {entry.statusLabel} · {entry.dateLabel}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
