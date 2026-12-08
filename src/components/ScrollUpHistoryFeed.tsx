import { useLayoutEffect, useMemo, useRef } from 'react';
import type React from 'react';
import { Calendar, ListFilter } from 'lucide-react';
import type { HistoryEntry } from '../types';
import { BingersMediaRow } from './BingersMediaRow';
import { CueWordmark } from './CueLogo';

interface MobileDomainBarProps {
  title: string;
  domainLabel?: string;
  calendarMode?: boolean;
  onOpenFilter?: () => void;
  onToggleCalendar?: () => void;
  filterAriaLabel?: string;
  calendarAriaLabel?: string;
  rightSlot?: React.ReactNode;
}

/** Minimal mobile-only sticky utility bar matching desktop branding without clutter. */
export function MobileDomainBar({
  title,
  domainLabel,
  calendarMode = false,
  onOpenFilter,
  onToggleCalendar,
  filterAriaLabel,
  calendarAriaLabel,
  rightSlot,
}: MobileDomainBarProps) {
  const sublabel = calendarMode ? title : domainLabel;
  const showSublabel = Boolean(sublabel && sublabel.trim().toLowerCase() !== 'cue');

  return (
    <div className="md:hidden sticky top-0 z-30 h-[52px] px-4 flex items-center justify-between bg-background/95 backdrop-blur-md">
      <div className="flex items-baseline gap-2 min-w-0">
        <CueWordmark className="text-[21px] leading-none" />
        {showSublabel && (
          <>
            <span
              className="text-ink-faint text-[14px] leading-none select-none relative -top-[1px]"
              aria-hidden="true"
            >
              ·
            </span>
            <span className="text-[13.5px] leading-none font-semibold tracking-tight text-brand truncate">
              {sublabel}
            </span>
          </>
        )}
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {rightSlot}
        {onOpenFilter && (
          <button
            type="button"
            onClick={onOpenFilter}
            aria-label={filterAriaLabel || 'Filter'}
            className="h-9 w-9 rounded-full flex items-center justify-center text-ink-dim hover:text-ink hover:bg-surface transition-colors"
          >
            <ListFilter className="w-[18px] h-[18px]" />
          </button>
        )}
        {onToggleCalendar && (
          <button
            type="button"
            onClick={onToggleCalendar}
            aria-label={calendarAriaLabel || 'Calendar'}
            className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors ${
              calendarMode
                ? 'bg-brand/15 text-brand'
                : 'text-ink-dim hover:text-ink hover:bg-surface'
            }`}
          >
            <Calendar className="w-[18px] h-[18px]" />
          </button>
        )}
      </div>
    </div>
  );
}

interface ScrollUpHistoryFeedProps {
  historyItems: HistoryEntry[];
  onOpenHistoryItem: (entry: HistoryEntry) => void;
  stickyHeader?: React.ReactNode;
  resetAnchorKey?: string;
  children: React.ReactNode;
  limit?: number;
}

/**
 * Anchors the viewport directly at `children` (e.g. Watch next / Read next / Playing now)
 * while placing chronological `historyItems` cleanly above the top fold so scrolling UP
 * reveals completed history smoothly without jumping.
 */
export function ScrollUpHistoryFeed({
  historyItems,
  onOpenHistoryItem,
  stickyHeader,
  resetAnchorKey = '',
  children,
  limit = 5,
}: ScrollUpHistoryFeedProps) {
  const headerWrapRef = useRef<HTMLDivElement>(null);
  const historyWrapRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const prevHistoryCountRef = useRef(historyItems.length);
  const prevHistoryHeightRef = useRef(0);
  const initializedKeyRef = useRef<string | null>(null);

  const processedHistoryItems = useMemo(() => {
    // Deduplicate by mediaId, keeping the most recent entry (latest loggedAt)
    const seen = new Map<string, HistoryEntry>();
    for (const entry of historyItems) {
      const existing = seen.get(entry.mediaId);
      if (!existing || new Date(entry.loggedAt) > new Date(existing.loggedAt)) {
        seen.set(entry.mediaId, entry);
      }
    }
    // Sort by loggedAt descending (newest first) to take the last 5 recents,
    // then reverse to oldest-first so newest sits right above anchor.
    const sortedDesc = Array.from(seen.values()).sort(
      (a, b) => new Date(b.loggedAt).getTime() - new Date(a.loggedAt).getTime()
    );
    const lastFive = sortedDesc.slice(0, Math.max(1, limit));
    return lastFive.reverse();
  }, [historyItems, limit]);

  useLayoutEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
  }, []);

  useLayoutEffect(() => {
    const historyEl = historyWrapRef.current;
    const anchorEl = anchorRef.current;
    if (!anchorEl) return;

    const getTopOffset = () => {
      const headerHeight = headerWrapRef.current?.getBoundingClientRect().height || 0;
      if (headerHeight > 0) return headerHeight;
      return window.innerWidth >= 768 ? 84 : 52;
    };

    const alignToAnchor = () => {
      const targetTop = Math.max(
        0,
        anchorEl.getBoundingClientRect().top + window.scrollY - getTopOffset()
      );
      window.scrollTo({ top: targetTop, behavior: 'instant' as ScrollBehavior });
    };

    const currentHistoryHeight = historyEl ? historyEl.getBoundingClientRect().height : 0;
    const keyChanged = initializedKeyRef.current !== resetAnchorKey;

    if (keyChanged) {
      initializedKeyRef.current = resetAnchorKey;
      prevHistoryCountRef.current = processedHistoryItems.length;
      prevHistoryHeightRef.current = currentHistoryHeight;

      alignToAnchor();
      const rafId = window.requestAnimationFrame(() => {
        alignToAnchor();
        prevHistoryHeightRef.current = historyEl ? historyEl.getBoundingClientRect().height : 0;
      });
      return () => window.cancelAnimationFrame(rafId);
    }

    if (processedHistoryItems.length !== prevHistoryCountRef.current) {
      const delta = currentHistoryHeight - prevHistoryHeightRef.current;
      prevHistoryCountRef.current = processedHistoryItems.length;
      prevHistoryHeightRef.current = currentHistoryHeight;
      if (Math.abs(delta) > 1) {
        window.scrollBy({ top: delta, behavior: 'instant' as ScrollBehavior });
      }
      return;
    }

    prevHistoryHeightRef.current = currentHistoryHeight;
  }, [processedHistoryItems.length, resetAnchorKey]);

  return (
    <div className="min-h-dvh">
      {stickyHeader && (
        <div ref={headerWrapRef} className="md:hidden sticky top-0 z-30">
          {stickyHeader}
        </div>
      )}

      <div className="max-w-2xl mx-auto px-4 sm:px-6">
        {/* Scroll-up chronological history (oldest -> newest so newest sits right above main anchor) */}
        <div
          ref={historyWrapRef}
          data-history-feed
          className={
            processedHistoryItems.length > 0
              ? 'pt-3 md:pt-[84px] pb-3 mb-4 md:pb-[72px] border-b border-white/[0.08]'
              : 'md:pt-[84px]'
          }
        >
          {processedHistoryItems.map((entry) => (
            <BingersMediaRow
              key={entry.id}
              title={entry.title}
              primaryLine={entry.codeLabel}
              secondaryLine={entry.subtitle}
              posterUrl={entry.posterUrl}
              isHistory
              onOpen={() => onOpenHistoryItem(entry)}
            />
          ))}
        </div>

        {/* Main anchored viewport section ("Watch next", "Novels / Manga / Comics", "Playing now") */}
        <div
          ref={anchorRef}
          data-main-anchor
          className="min-h-[calc(100dvh-50px)] md:min-h-[calc(100dvh-82px)] pt-2 pb-28 md:pb-14"
        >
          {children}
        </div>
      </div>
    </div>
  );
}
