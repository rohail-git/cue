import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { MediaImage } from '../components/MediaImage';
import { MOOD_OPTIONS } from '../components/PersonalNotesSection';
import { useCueStore, useModalBackHandler } from '../store/useCueStore';
import type { CueStoreState, JournalEntry, MediaDomain, PersonalMood } from '../types';
import { resolveComicEditionCover } from '../utils/editions';
import { formatRelativeTime } from '../utils/stats';

type DiarySort = 'newest' | 'oldest' | 'title' | 'domain';
type DiaryFilter = 'all' | MediaDomain;

const DOMAIN_PILLS: Array<{
  id: DiaryFilter;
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

const PAGE_SIZE = 40;

export function resolveDiaryEntryPoster(entry: JournalEntry, state: CueStoreState): string {
  if (entry.mediaKind === 'show') {
    return state.shows[entry.mediaId]?.posterUrl || entry.mediaPoster || '';
  }
  if (entry.mediaKind === 'movie') {
    return state.movies[entry.mediaId]?.posterUrl || entry.mediaPoster || '';
  }
  if (entry.mediaKind === 'game') {
    return state.games[entry.mediaId]?.coverUrl || entry.mediaPoster || '';
  }
  const readItem = state.readItems[entry.mediaId];
  if (readItem) {
    const prog = state.readProgress[entry.mediaId];
    return resolveComicEditionCover(readItem, prog?.edition, prog) || entry.mediaPoster || '';
  }
  return entry.mediaPoster || '';
}

function formatShortDate(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function JournalDiaryView({ initialDomain }: { initialDomain?: MediaDomain }) {
  const { state, pushRoute, goBack, addJournalEntry, deleteJournalEntry } = useCueStore();

  const [filter, setFilter] = useState<DiaryFilter>(() => initialDomain || 'all');
  const [moodFilter, setMoodFilter] = useState<PersonalMood | 'all'>('all');
  const [sort, setSort] = useState<DiarySort>('newest');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Compose Note Modal State
  const [composeOpen, setComposeOpen] = useState(false);
  const [draftDomain, setDraftDomain] = useState<MediaDomain>(() => initialDomain || 'watch');
  const [draftMediaId, setDraftMediaId] = useState('');
  const [draftContext, setDraftContext] = useState('');
  const [draftText, setDraftText] = useState('');
  const [draftMood, setDraftMood] = useState<PersonalMood | undefined>('loved');

  useModalBackHandler(composeOpen, () => setComposeOpen(false));

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [filter, moodFilter, sort, searchQuery]);

  const allEntries = state.journalEntries || [];

  const domainCounts = useMemo(() => {
    const counts: Record<DiaryFilter, number> = {
      all: allEntries.length,
      watch: 0,
      read: 0,
      play: 0,
    };
    for (const e of allEntries) counts[e.domain] += 1;
    return counts;
  }, [allEntries]);

  const availableMoods = useMemo(() => {
    const present = new Set<PersonalMood>();
    for (const e of allEntries) {
      if (e.mood) present.add(e.mood);
    }
    return MOOD_OPTIONS.filter((m) => present.has(m.key));
  }, [allEntries]);

  const filteredEntries = useMemo(() => {
    let entries = [...allEntries];

    if (filter !== 'all') {
      entries = entries.filter((e) => e.domain === filter);
    }
    if (moodFilter !== 'all') {
      entries = entries.filter((e) => e.mood === moodFilter);
    }

    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length > 0) {
      entries = entries.filter((e) => {
        const hay = [
          e.mediaTitle,
          e.text,
          e.contextLabel,
          e.domain,
          e.mediaKind,
          formatShortDate(e.createdAt),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return tokens.every((tok) => hay.includes(tok));
      });
    }

    entries.sort((a, b) => {
      if (sort === 'oldest') {
        return Date.parse(a.createdAt) - Date.parse(b.createdAt);
      }
      if (sort === 'title') {
        const cmp = a.mediaTitle.localeCompare(b.mediaTitle);
        return cmp !== 0 ? cmp : Date.parse(b.createdAt) - Date.parse(a.createdAt);
      }
      if (sort === 'domain') {
        const order: Record<MediaDomain, number> = { watch: 0, read: 1, play: 2 };
        const d = order[a.domain] - order[b.domain];
        return d !== 0 ? d : Date.parse(b.createdAt) - Date.parse(a.createdAt);
      }
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });

    return entries;
  }, [allEntries, filter, moodFilter, searchQuery, sort]);

  const displayedEntries = useMemo(
    () => filteredEntries.slice(0, visibleCount),
    [filteredEntries, visibleCount]
  );

  const hasActiveFilters =
    filter !== 'all' || moodFilter !== 'all' || searchQuery.trim().length > 0;

  const domainSelectableItems = useMemo(() => {
    if (draftDomain === 'watch') {
      return [
        ...state.showOrder
          .filter((id) => Boolean(state.shows[id]) && Boolean(state.showProgress[id]?.bookmarked))
          .map((id) => ({
            id,
            kind: 'show' as const,
            title: state.shows[id]?.title || id,
            poster: state.shows[id]?.posterUrl || '',
          })),
        ...state.movieOrder
          .filter((id) => Boolean(state.movies[id]) && Boolean(state.movieProgress[id]))
          .map((id) => ({
            id,
            kind: 'movie' as const,
            title: state.movies[id]?.title || id,
            poster: state.movies[id]?.posterUrl || '',
          })),
      ];
    }
    if (draftDomain === 'read') {
      return state.readOrder
        .filter((id) => Boolean(state.readItems[id]) && Boolean(state.readProgress[id]?.bookmarked))
        .map((id) => ({
          id,
          kind: (state.readItems[id]?.format || 'novel') as 'novel' | 'manga' | 'comic',
          title: state.readItems[id]?.title || id,
          poster: state.readItems[id]?.coverUrl || '',
        }));
    }
    return state.gameOrder
      .filter((id) => Boolean(state.games[id]) && Boolean(state.gameProgress[id]?.bookmarked))
      .map((id) => ({
        id,
        kind: 'game' as const,
        title: state.games[id]?.title || id,
        poster: state.games[id]?.coverUrl || '',
      }));
  }, [draftDomain, state]);

  const openEntryTarget = (entry: JournalEntry) => {
    if (entry.mediaKind === 'show') pushRoute({ view: 'show-detail', showId: entry.mediaId });
    else if (entry.mediaKind === 'movie') pushRoute({ view: 'movie-detail', movieId: entry.mediaId });
    else if (entry.mediaKind === 'game') pushRoute({ view: 'game-detail', gameId: entry.mediaId });
    else pushRoute({ view: 'read-detail', readId: entry.mediaId });
  };

  const handleComposeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftText.trim()) return;
    const picked = domainSelectableItems.find((x) => x.id === draftMediaId) || domainSelectableItems[0];
    if (!picked) return;
    addJournalEntry({
      domain: draftDomain,
      mediaKind: picked.kind,
      mediaId: picked.id,
      mediaTitle: picked.title,
      mediaPoster: picked.poster,
      contextLabel: draftContext.trim() || undefined,
      text: draftText.trim(),
      mood: draftMood,
    });
    setDraftText('');
    setDraftContext('');
    setComposeOpen(false);
  };

  return (
    <div className="min-h-dvh pb-28 md:pb-14 bg-background">
      {/* Opaque Sticky Header cleanly below floating desktop nav */}
      <div className="sticky top-0 z-20 bg-background pt-3 md:pt-[76px] border-b border-white/[0.06]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10">
          <div className="flex items-center justify-between gap-2 pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={goBack}
                aria-label="Back to Journal"
                className="h-9 w-9 rounded-full bg-surface border border-white/10 hover:bg-surface-raised flex items-center justify-center text-ink shrink-0 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h1 className="font-display font-bold text-lg sm:text-xl text-ink leading-tight whitespace-nowrap">
                  Media Diary
                </h1>
                <p className="text-[11px] text-ink-faint tabular-nums truncate">
                  {filteredEntries.length === allEntries.length
                    ? `${allEntries.length} ${allEntries.length === 1 ? 'entry' : 'entries'}`
                    : `Showing ${filteredEntries.length} of ${allEntries.length}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <select
                aria-label="Sort diary entries"
                value={sort}
                onChange={(e) => setSort(e.target.value as DiarySort)}
                className="h-8 pl-2.5 pr-6 rounded-full bg-surface border border-white/10 text-[11.5px] sm:text-xs font-medium text-ink outline-none focus:border-brand appearance-none cursor-pointer bg-no-repeat"
                style={{
                  backgroundImage:
                    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%239aa3b2' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E\")",
                  backgroundPosition: 'right 6px center',
                }}
              >
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="title">A–Z</option>
                <option value="domain">Domain</option>
              </select>

              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                className="h-8 inline-flex items-center gap-1 px-2.5 sm:px-3 rounded-full bg-brand text-brand-ink text-xs font-semibold hover:opacity-95"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Log note</span>
                <span className="sm:hidden">Log</span>
              </button>
            </div>
          </div>

          {/* Search + Domain Filter Pills */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pb-3">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-faint pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search titles, notes, tags, or dates…"
                aria-label="Search diary entries"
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
            </div>
          </div>

          {/* Optional Mood Filter Pills */}
          {availableMoods.length > 0 && (
            <div className="flex items-center gap-1.5 pb-3 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setMoodFilter('all')}
                aria-pressed={moodFilter === 'all'}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 transition-colors ${
                  moodFilter === 'all'
                    ? 'bg-white/[0.12] text-ink'
                    : 'text-ink-dim hover:text-ink hover:bg-white/[0.05]'
                }`}
              >
                All moods
              </button>
              {availableMoods.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setMoodFilter(moodFilter === m.key ? 'all' : m.key)}
                  aria-pressed={moodFilter === m.key}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 transition-colors inline-flex items-center gap-1 ${
                    moodFilter === m.key
                      ? 'bg-brand/15 text-ink border border-brand/40'
                      : 'text-ink-dim hover:text-ink hover:bg-white/[0.05]'
                  }`}
                >
                  <span>{m.emoji}</span>
                  <span>{m.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 pt-5 pb-20">
        {filteredEntries.length === 0 ? (
          <div className="rounded-[24px] bg-surface border border-white/[0.06] p-10 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-surface-raised border border-white/10 flex items-center justify-center mx-auto">
              <BookOpen className="w-6 h-6 text-ink-dim" />
            </div>
            <div>
              <p className="text-base font-semibold text-ink">
                {allEntries.length === 0 ? 'No Media Diary notes yet' : 'No matching notes'}
              </p>
              <p className="text-sm text-ink-dim mt-1">
                {allEntries.length === 0
                  ? 'Log private reflections as you watch, read, or play titles.'
                  : searchQuery.trim()
                    ? `No notes matched "${searchQuery.trim()}" with the current filters.`
                    : 'No notes match the current domain or mood filter.'}
              </p>
            </div>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  setMoodFilter('all');
                  setSearchQuery('');
                }}
                className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-ink transition-colors"
              >
                Clear filters
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-brand text-brand-ink text-xs font-semibold hover:opacity-95"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Write first note</span>
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="divide-y divide-white/[0.06] border-y border-white/[0.06]">
              {displayedEntries.map((entry) => {
                const moodObj = entry.mood
                  ? MOOD_OPTIONS.find((m) => m.key === entry.mood)
                  : undefined;
                const poster = resolveDiaryEntryPoster(entry, state);
                const fullDate = formatShortDate(entry.createdAt);
                const relTime = formatRelativeTime(entry.createdAt);
                return (
                  <article
                    key={entry.id}
                    className="py-3.5 flex items-start gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => openEntryTarget(entry)}
                      className="w-12 h-[68px] rounded-lg overflow-hidden bg-surface-raised shrink-0"
                    >
                      <MediaImage
                        src={poster}
                        alt={entry.mediaTitle}
                        className="w-full h-full object-cover"
                      />
                    </button>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => openEntryTarget(entry)}
                          className="text-sm font-semibold text-ink hover:text-brand transition-colors truncate text-left"
                        >
                          {entry.mediaTitle}
                        </button>
                        <span
                          className="text-[11px] text-ink-faint shrink-0 tabular-nums"
                          title={fullDate}
                        >
                          {fullDate ? `${relTime} · ${fullDate}` : relTime}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        <span
                          className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded ${
                            entry.domain === 'watch'
                              ? 'bg-watch/15 text-watch'
                              : entry.domain === 'read'
                                ? 'bg-read/15 text-read'
                                : 'bg-play/15 text-play'
                          }`}
                        >
                          {entry.domain}
                        </span>
                        {entry.contextLabel && (
                          <span className="text-[11px] text-ink-dim tabular-nums">
                            {entry.contextLabel}
                          </span>
                        )}
                        {moodObj && (
                          <span className="text-xs" title={moodObj.label}>
                            {moodObj.emoji}
                          </span>
                        )}
                      </div>

                      <p className="text-[13.5px] text-ink/90 leading-snug mt-1.5 whitespace-pre-line break-words">
                        {entry.text}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => deleteJournalEntry(entry.id)}
                      aria-label="Delete diary entry"
                      className="p-1.5 rounded-full text-ink-faint hover:text-red-400 hover:bg-white/5 shrink-0 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </article>
                );
              })}
            </div>

            {filteredEntries.length > visibleCount && (
              <div className="mt-5 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                  className="px-5 py-2 rounded-full bg-surface border border-white/10 hover:bg-surface-raised text-xs font-semibold text-ink transition-colors tabular-nums"
                >
                  Show more ({filteredEntries.length - visibleCount} remaining)
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Compose Note Modal */}
      {composeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/75 backdrop-blur-sm p-0 md:p-4"
          onClick={() => setComposeOpen(false)}
        >
          <form
            onSubmit={handleComposeSubmit}
            className="w-full md:max-w-lg bg-surface-raised border border-white/10 rounded-t-[26px] md:rounded-[24px] p-5 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-ink">New journal entry</h3>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="h-8 w-8 rounded-full bg-white/8 flex items-center justify-center text-ink-dim"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(['watch', 'read', 'play'] as const).map((dom) => (
                <button
                  key={dom}
                  type="button"
                  onClick={() => {
                    setDraftDomain(dom);
                    setDraftMediaId('');
                  }}
                  className={`py-2 rounded-xl border text-xs font-semibold capitalize ${
                    draftDomain === dom
                      ? dom === 'watch'
                        ? 'border-watch bg-watch/15 text-ink'
                        : dom === 'read'
                          ? 'border-read bg-read/15 text-ink'
                          : 'border-play bg-play/15 text-ink'
                      : 'border-white/10 bg-surface text-ink-dim'
                  }`}
                >
                  {dom}
                </button>
              ))}
            </div>

            {domainSelectableItems.length === 0 ? (
              <p className="text-xs text-ink-dim py-2">
                Add a title to this section first to log a note.
              </p>
            ) : (
              <select
                value={draftMediaId}
                onChange={(e) => setDraftMediaId(e.target.value)}
                className="w-full rounded-xl bg-surface border border-white/10 px-3 py-2.5 text-sm text-ink outline-none focus:border-brand"
              >
                {domainSelectableItems.map((it) => (
                  <option key={it.id} value={it.id} className="bg-surface">
                    {it.title}
                  </option>
                ))}
              </select>
            )}

            <input
              value={draftContext}
              onChange={(e) => setDraftContext(e.target.value)}
              placeholder="Progress tag (optional, e.g. S03 E03, Ch. 214, Issue #12, 64h)"
              className="w-full rounded-xl bg-surface border border-white/10 px-3 py-2 text-sm text-ink outline-none focus:border-brand"
            />

            <textarea
              rows={3}
              autoFocus
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              placeholder="Write your reflection..."
              className="w-full rounded-2xl bg-surface border border-white/10 p-3 text-sm text-ink outline-none focus:border-brand resize-none"
            />

            <div className="flex items-center gap-1.5 flex-wrap">
              {MOOD_OPTIONS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setDraftMood(draftMood === m.key ? undefined : m.key)}
                  className={`shrink-0 px-2.5 py-1 rounded-full border text-xs ${
                    draftMood === m.key
                      ? 'border-brand bg-brand/15 text-ink'
                      : 'border-white/10 bg-surface text-ink-dim'
                  }`}
                >
                  {m.emoji} {m.label}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={!draftText.trim() || domainSelectableItems.length === 0}
              className="w-full py-2.5 rounded-full bg-brand text-brand-ink text-sm font-semibold disabled:opacity-40"
            >
              Save entry
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
