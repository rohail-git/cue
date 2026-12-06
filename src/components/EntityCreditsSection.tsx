import { Clapperboard, PenTool, Sparkles, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { resolveEntityPortraits } from '../services/entityApi';
import { useCueStore } from '../store/useCueStore';
import type { EntityRef } from '../types';
import { dedupeEntityRefs } from '../utils/entities';
import { MediaImage } from './MediaImage';

interface EntityCreditsSectionProps {
  characters?: EntityRef[];
  cast?: EntityRef[];
  creators?: EntityRef[];
  frameless?: boolean;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function isStudioLogoCard(entity: EntityRef, avatarUrl: string): boolean {
  if (/igdb\.com\/.*\/t_logo_/i.test(avatarUrl)) return true;
  return (
    entity.kind === 'creator' &&
    (entity.domainHint === 'play' || Boolean(entity.igdbCompanyName))
  );
}

export function EntityCreditsSection({
  characters = [],
  cast = [],
  creators = [],
}: EntityCreditsSectionProps) {
  const { pushRoute } = useCueStore();
  const [resolvedAvatars, setResolvedAvatars] = useState<Record<string, string>>({});

  const dedupedCharacters = useMemo(() => dedupeEntityRefs(characters, 6), [characters]);
  const dedupedCast = useMemo(() => dedupeEntityRefs(cast, 8), [cast]);
  const dedupedCreators = useMemo(() => dedupeEntityRefs(creators, 6), [creators]);

  const allVisible = useMemo(
    () => [...dedupedCharacters, ...dedupedCast, ...dedupedCreators],
    [dedupedCharacters, dedupedCast, dedupedCreators]
  );

  const missingKey = useMemo(
    () =>
      allVisible
        .filter((e) => !e.avatarUrl)
        .map((e) => e.canonicalId)
        .join('|'),
    [allVisible]
  );

  useEffect(() => {
    const missing = allVisible.filter((e) => !e.avatarUrl);
    if (missing.length === 0) return;

    let cancelled = false;
    resolveEntityPortraits(missing).then((hits) => {
      if (cancelled) return;
      const entries = Object.entries(hits).filter(([, url]) => Boolean(url));
      if (entries.length === 0) return;
      setResolvedAvatars((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [id, url] of entries) {
          if (next[id] !== url) {
            next[id] = url;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [missingKey, allVisible]);

  if (allVisible.length === 0) {
    return null;
  }

  const openEntity = (entity: EntityRef, enrichedAvatar?: string) => {
    pushRoute({
      view: 'entity-detail',
      entity:
        enrichedAvatar && !entity.avatarUrl
          ? { ...entity, avatarUrl: enrichedAvatar }
          : entity,
    });
  };

  const renderSection = (
    title: string,
    Icon: LucideIcon,
    items: EntityRef[]
  ) => {
    if (items.length === 0) return null;
    return (
      <section className="py-3.5" aria-label={title}>
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-1.5">
            <Icon className="w-3.5 h-3.5 text-ink-dim shrink-0" />
            <h2 className="font-display font-bold text-[15px] text-ink">{title}</h2>
          </div>
          <span className="text-[11px] text-ink-faint tabular-nums">{items.length}</span>
        </div>

        <div className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1">
          {items.map((item) => {
            const resolvedPrimary = item.avatarUrl || resolvedAvatars[item.canonicalId];
            const avatar = resolvedPrimary || item.fallbackAvatarUrl;
            const isLogo = avatar ? isStudioLogoCard(item, avatar) : false;

            return (
              <button
                key={item.canonicalId}
                type="button"
                onClick={() => openEntity(item, resolvedPrimary)}
                className="w-[88px] sm:w-[96px] shrink-0 text-left group"
              >
                <div
                  className={`aspect-[3/4] rounded-xl overflow-hidden border border-white/[0.07] group-hover:border-brand/50 transition-colors flex items-center justify-center ${
                    isLogo
                      ? 'bg-white/[0.04] p-3'
                      : 'bg-gradient-to-br from-white/[0.06] to-white/[0.02]'
                  }`}
                >
                  {avatar ? (
                    <MediaImage
                      src={avatar}
                      alt={item.name}
                      className={
                        isLogo
                          ? 'w-full h-full object-contain'
                          : 'w-full h-full object-cover object-[50%_18%] group-hover:scale-[1.03] transition-transform duration-300'
                      }
                    />
                  ) : (
                    <span className="text-sm font-bold tracking-wide text-ink-dim/80">
                      {getInitials(item.name)}
                    </span>
                  )}
                </div>
                <p className="text-xs font-semibold text-ink group-hover:text-brand truncate mt-1.5 transition-colors">
                  {item.name}
                </p>
                {item.role && (
                  <p className="text-[10px] uppercase tracking-wider text-ink-faint truncate">
                    {item.role}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div className="divide-y divide-white/[0.06]">
      {renderSection('Characters', Sparkles, dedupedCharacters)}
      {renderSection('Cast', Clapperboard, dedupedCast)}
      {renderSection('Creators', PenTool, dedupedCreators)}
    </div>
  );
}
