import type React from 'react';
import { Check } from 'lucide-react';
import { MediaImage } from './MediaImage';

export interface BingersMediaRowProps {
  title: string;
  primaryLine: string;
  secondaryLine?: string;
  posterUrl: string;
  posterTag?: string;
  badgeLabel?: string;
  badgeClassName?: string;
  progressRatio?: number;
  showProgress?: boolean;
  isHistory?: boolean;
  isFlashing?: boolean;
  flashLabel?: string;
  secondaryAction?: React.ReactNode;
  actionContent?: React.ReactNode;
  actionAriaLabel?: string;
  actionDisabled?: boolean;
  actionActive?: boolean;
  onAction?: (e: React.MouseEvent) => void;
  onOpen: () => void;
}

/** Frameless hairline editorial media row across Cue, Watch, Read, Play, and History. */
export function BingersMediaRow({
  title,
  primaryLine,
  secondaryLine,
  posterUrl,
  posterTag,
  badgeLabel,
  badgeClassName,
  progressRatio = 0,
  showProgress = false,
  isHistory = false,
  isFlashing = false,
  flashLabel = 'Done',
  secondaryAction,
  actionContent,
  actionAriaLabel,
  actionDisabled = false,
  actionActive = false,
  onAction,
  onOpen,
}: BingersMediaRowProps) {
  return (
    <div className="border-b border-white/[0.06] last:border-b-0">
      <div
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpen();
          }
        }}
        className={`group relative flex items-center gap-3.5 py-3 px-1.5 rounded-lg cursor-pointer select-none transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand/60 ${
          isHistory
            ? 'opacity-75 hover:opacity-100 hover:bg-white/[0.025]'
            : 'hover:bg-white/[0.03]'
        }`}
      >
        {/* Left portrait poster */}
        <div className="w-[54px] sm:w-[58px] shrink-0 flex flex-col items-center">
          <div
            className={`relative w-full h-[80px] sm:h-[86px] rounded-lg overflow-hidden bg-surface-raised transition-opacity ${
              isHistory ? 'opacity-75' : ''
            }`}
          >
            <MediaImage
              src={posterUrl}
              alt={title}
              className={`w-full h-full object-cover transition-transform duration-300 ${
                isHistory ? 'brightness-75' : 'group-hover:scale-[1.04]'
              }`}
            />
            {!isHistory && showProgress && progressRatio > 0 && (
              <div className="absolute bottom-0 inset-x-0 h-[2.5px] bg-black/55">
                <div
                  className="h-full bg-watched transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.round(progressRatio * 100))}%` }}
                />
              </div>
            )}
          </div>
          {posterTag && !isHistory && (
            <span className="mt-1 text-[9px] font-extrabold tracking-[0.08em] uppercase text-ink leading-none">
              {posterTag}
            </span>
          )}
        </div>

        {/* Middle editorial metadata */}
        <div className="flex-1 min-w-0">
          <h3
            className={`text-[15px] font-semibold leading-[1.3] line-clamp-2 transition-colors ${
              isHistory ? 'text-ink/75' : 'text-ink group-hover:text-brand'
            }`}
          >
            {title}
          </h3>

          <div className="flex items-center gap-1.5 mt-1 min-w-0">
            {badgeLabel && (
              <span
                className={`text-[9.5px] font-bold uppercase tracking-wide px-1.5 py-[2px] rounded shrink-0 leading-none ${
                  badgeClassName || 'bg-white/[0.08] text-ink-dim'
                }`}
              >
                {badgeLabel}
              </span>
            )}
            <p
              className={`text-[12.5px] tabular-nums truncate ${
                isHistory ? 'text-ink-faint' : 'text-ink/85'
              }`}
            >
              {primaryLine}
            </p>
          </div>

          {secondaryLine && (
            <p
              className={`text-[12px] truncate mt-0.5 ${
                isHistory ? 'text-ink-faint/80' : 'text-ink-dim'
              }`}
            >
              {secondaryLine}
            </p>
          )}
        </div>

        {/* Right minimal action area */}
        <div className="shrink-0 flex items-center gap-1.5">
          {secondaryAction && !isHistory && (
            <div onClick={(e) => e.stopPropagation()} className="flex items-center">
              {secondaryAction}
            </div>
          )}
          {isHistory ? (
            <Check className="w-[17px] h-[17px] text-brand opacity-85" strokeWidth={2.4} />
          ) : actionContent ? (
            onAction && !actionDisabled ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAction(e);
                }}
                aria-label={actionAriaLabel || title}
                className={`h-9 min-w-[36px] px-2 rounded-full flex items-center justify-center transition-all active:scale-90 ${
                  actionActive
                    ? 'bg-watched/15 text-watched animate-check-pop'
                    : 'bg-white/[0.05] text-ink-dim hover:bg-brand/15 hover:text-brand'
                }`}
              >
                {actionContent}
              </button>
            ) : (
              <span className="text-sm font-bold text-watched tabular-nums px-1 flex items-center gap-1">
                {actionContent}
              </span>
            )
          ) : null}
        </div>

        {/* Full-row solid completion flash banner */}
        {isFlashing && (
          <div className="absolute inset-0 z-20 rounded-lg bg-brand text-brand-ink flex flex-col items-center justify-center gap-1 animate-complete-flash pointer-events-none">
            <Check className="w-5 h-5" strokeWidth={2.5} />
            <span className="text-[13.5px] font-semibold leading-none">{flashLabel}</span>
          </div>
        )}
      </div>
    </div>
  );
}
