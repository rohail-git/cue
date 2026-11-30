import { useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  Clock,
  Filter,
  LayoutList,
  LayoutGrid,
  Search,
  X,
} from 'lucide-react';
import { MediaImage } from '../components/MediaImage';
import { MOOD_OPTIONS } from '../components/PersonalNotesSection';
import { useCueStore } from '../store/useCueStore';
import type { JournalEntry, MediaDomain, PersonalMood } from '../types';
import { formatRecentEntryDate } from '../utils/recentEntries';
import { formatRelativeTime } from '../utils/stats';

type HistorySort = 'newest' | 'oldest' | 'domain' | 'mood' | 'title';
type HistoryViewMode = 'list' | 'grid';
type HistoryFilter = 'all' | MediaDomain;

export function JournalHistoryView() {
  const { state, pushRoute, setFilterSheetOpen, goBack } = useCueStore();

  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [sort, setSort] = useState<HistorySort>('newest');
  const [viewMode, setViewMode] = useState<HistoryViewMode>('list');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredEntries = useMemo(() => {
    let entries = [...state.journalEntries];

    if (filter !== 'all') {
      entries = entries.filter((e) => e.domain === filter);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      entries = entries.filter(
        (e) =>
          e.mediaTitle.toLowerCase().includes(q) ||
          e.text.toLowerCase().includes(q) ||
          e.contextLabel?.toLowerCase().includes(q)
      );
    }

    switch (sort) {
      case 'newest':
        entries.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        break;
      case 'oldest':
        entries.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        break;
      case 'domain':
        entries.sort((a, b) => a.domain.localeCompare(b.domain) || a.mediaTitle.localeCompare(b.mediaTitle));
        break;
      case 'mood':
        entries.sort((a, b) => {
          const aMood = a.mood ? MOOD_OPTIONS.findIndex((m) => m.key === a.mood) : 99;
          const bMood = b.mood ? MOOD_OPTIONS.findIndex((m) => m.key === b.mood) : 99;
          return aMood - bMood || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });
        break;
      case 'title':
        entries.sort((a, b) => a.mediaTitle.localeCompare(b.mediaTitle));
        break;
    }

    return entries;
  }, [state.journalEntries, filter, sort, searchQuery]);

  const entriesByDate = useMemo(() => {
    const groups: Record<string, JournalEntry[]> = {};
    for (const entry of filteredEntries) {
      const dateKey = formatRecentEntryDate(entry.createdAt);
      if (!groups[dateKey]) groups[dateKey] = [];
      groups[dateKey].push(entry);
    }
    return groups;
  }, [filteredEntries]);

  const sortedDateGroups = useMemo(() => {
    return Object.entries(entriesByDate)
      .map(([date, entries]) => ({ date, entries }))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [entriesByDate]);

  const totalCount = filteredEntries.length;
  const domainCounts = useMemo(() => {
    const counts: Record<HistoryFilter, number> = { all: state.journalEntries.length, watch: 0, read: 0, play: 0 };
    for (const e of state.journalEntries) counts[e.domain]++;
    return counts;
  }, [state.journalEntries]);

  const handleOpenEntry = (entry: JournalEntry) => {
    if (entry.mediaKind === 'show') pushRoute({ view: 'show-detail', showId: entry.mediaId });
    else if (entry.mediaKind === 'movie') pushRoute({ view: 'movie-detail', movieId: entry.mediaId });
    else if (entry.mediaKind === 'game') pushRoute({ view: 'game-detail', gameId: entry.mediaId });
    else pushRoute({ view: 'read-detail', readId: entry.mediaId });
  };

  const getMoodObj = (mood?: PersonalMood) => mood ? MOOD_OPTIONS.find((m) => m.key === mood) : undefined;

  const domainBadgeClass = (domain: MediaDomain) =>
    domain === 'watch'
      ? 'bg-watch/15 text-watch border-watch/25'
      : domain === 'read'
        ? 'bg-read/15 text-read border-read/25'
        : 'bg-play/15 text-play border-play/25';

  return (
    <div className="min-h-dvh pb-28 md:pb-14 bg-background">
      {/* Header */}
      <div className="sticky top-0 z-30 bg-background/95 backdrop-blur-sm border-b border-white/[0.06] px-4 sm:px-6 lg:px-10">
        <div className="flex items-center justify-between gap-3 h-16 md:h-14">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back to journal"
            className="glass-btn h-10 w-10 rounded-full flex items-center justify-center text-ink shrink-0"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div className="flex-1 min-w-0">
            <h1 className="font-display font-bold text-xl text-ink truncate">Journal History</h1>
            <p className="text-xs text-ink-dim truncate">{totalCount} {totalCount === 1 ? 'entry' : 'entries'}</p>
          </div>

          <button
            type="button"
            onClick={() => setFilterSheetOpen(true)}
            aria-label="Filters"
            className="glass-btn h-10 w-10 rounded-full flex items-center justify-center text-ink shrink-0"
          >
            <Filter className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Toolbar: Search + Filter + Sort + View */}
        <div className="flex items-center gap-2 flex-wrap px-0.5 pb-3">
          {/* Search */}
          <div className="relative flex-1 min-w-[180px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-faint" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search entries..."
              className="w-full h-9 rounded-xl bg-surface border border-white/10 pl-10 pr-4 text-sm text-ink placeholder:text-ink-faint outline-none focus:border-brand"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-ink-faint hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Domain Filter */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(['all', 'watch', 'read', 'play'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border shrink-0 transition-colors whitespace-nowrap ${
                  filter === f
                    ? f === 'all'
                      ? 'bg-white border-white text-[#131519]'
                      : `bg-${f}/15 border-${f}/40 text-${f}`
                    : 'bg-surface border-white/10 text-ink-dim hover:text-ink'
                }`}
              >
                {f === 'all' ? `All (${domainCounts.all})` : f.charAt(0).toUpperCase() + f.slice(1) + ` (${domainCounts[f]})`}
              </button>
            ))}
          </div>

          {/* Sort */}
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as HistorySort)}
            className="h-9 rounded-xl bg-surface border border-white/10 px-3 pr-8 py-0 text-sm text-ink outline-none focus:border-brand appearance-none bg-no-repeat bg-right bg-[length:16px]"
            style={{
              backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23666' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E\")",
              backgroundPosition: 'right 8px center',
            }}
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="domain">By Domain</option>
            <option value="mood">By Mood</option>
            <option value="title">By Title A-Z</option>
          </select>

          {/* View Mode Toggle */}
          <div className="inline-flex rounded-full bg-surface border border-white/10 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              className={`p-1.5 rounded-full transition-colors ${viewMode === 'list' ? 'bg-white/10 text-ink' : 'text-ink-dim hover:text-ink'}`}
            >
              <LayoutList className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`p-1.5 rounded-full transition-colors ${viewMode === 'grid' ? 'bg-white/10 text-ink' : 'text-ink-dim hover:text-ink'}`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 pt-4 pb-20">
        {totalCount === 0 ? (
          <div className="rounded-[24px] bg-surface border border-white/[0.05] p-10 text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-surface-raised border border-white/10 flex items-center justify-center mx-auto">
              <Calendar className="w-7 h-7 text-ink-dim" />
            </div>
            <div>
              <p className="text-base font-semibold text-ink">No journal entries yet</p>
              <p className="text-sm text-ink-dim mt-1">Start logging notes from any media detail page or the Journal tab.</p>
            </div>
          </div>
        ) : viewMode === 'list' ? (
          // List View - Grouped by Date
          <div className="space-y-6" role="list" aria-label="Journal entries grouped by date">
            {sortedDateGroups.map(({ date, entries }) => (
              <section key={date} className="space-y-3" aria-labelledby={`date-${date}`}>
                <h2 id={`date-${date}`} className="text-[11px] font-bold uppercase tracking-wider text-ink-faint flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5" />
                  {date} · {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
                </h2>
                <div className="space-y-2" role="list">
                  {entries.map((entry) => {
                    const moodObj = getMoodObj(entry.mood);
                    return (
                      <article
                        key={entry.id}
                        className="rounded-[20px] bg-surface border border-white/[0.05] p-3.5 flex items-start gap-3 group"
                        role="listitem"
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenEntry(entry)}
                          className="w-12 h-[68px] rounded-xl overflow-hidden bg-surface-raised shrink-0"
                        >
                          <MediaImage
                            src={entry.mediaPoster}
                            alt={entry.mediaTitle}
                            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                          />
                        </button>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => handleOpenEntry(entry)}
                              className="text-sm font-semibold text-ink hover:text-brand transition-colors truncate text-left"
                            >
                              {entry.mediaTitle}
                            </button>
                            <span className="text-[11px] text-ink-faint shrink-0">
                              {formatRelativeTime(entry.createdAt)}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            <span
                              className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded border ${domainBadgeClass(entry.domain)}`}
                            >
                              {entry.domain}
                            </span>
                            {entry.contextLabel && (
                              <span className="text-[11px] text-ink-dim tabular-nums">{entry.contextLabel}</span>
                            )}
                            {moodObj && (
                              <span className="text-xs" title={moodObj.label}>
                                {moodObj.emoji}
                              </span>
                            )}
                          </div>

                          <p className="text-[13.5px] text-ink/90 leading-snug mt-1.5 line-clamp-3">{entry.text}</p>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        ) : (
          // Grid View
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3" role="list" aria-label="Journal entries grid">
            {filteredEntries.map((entry) => {
              const moodObj = getMoodObj(entry.mood);
              const domainTone =
                entry.domain === 'watch'
                  ? { badge: 'text-watch', border: 'border-watch ring-watch', bar: 'bg-watch', label: 'Watch' }
                  : entry.domain === 'read'
                    ? { badge: 'text-read', border: 'border-read ring-read', bar: 'bg-read', label: 'Read' }
                    : { badge: 'text-play', border: 'border-play ring-play', bar: 'bg-play', label: 'Play' };

              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => handleOpenEntry(entry)}
                  className="w-full flex flex-col items-stretch justify-start self-start text-left group"
                  role="listitem"
                >
                  <div
                    className={`relative aspect-[2/3] w-full rounded-[16px] overflow-hidden bg-surface border transition-all ${'border-white/8'}`}
                  >
                    <MediaImage
                      src={entry.mediaPoster}
                      alt={entry.mediaTitle}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                    <span
                      className={`absolute top-1.5 left-1.5 px-1.5 py-[2px] rounded bg-[#0F1318]/85 border border-white/10 text-[9px] font-semibold uppercase tracking-wide leading-none ${domainTone.badge}`}
                    >
                      {domainTone.label}
                    </span>
                    {moodObj && (
                      <span className="absolute top-1.5 right-1.5 text-base" title={moodObj.label}>
                        {moodObj.emoji}
                      </span>
                    )}
                    <div className="absolute bottom-0 inset-x-0 h-[3px] bg-black/50">
                      <div className={`h-full ${domainTone.bar}`} style={{ width: '100%' }} />
                    </div>
                  </div>
                  <p className="mt-2 w-full text-sm font-medium text-ink line-clamp-2 leading-snug">{entry.mediaTitle}</p>
                  <p className="w-full text-[11.5px] text-ink-dim truncate tabular-nums mt-0.5">
                    {entry.contextLabel || formatRelativeTime(entry.createdAt)}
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