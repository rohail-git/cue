import { ChevronRight, Clapperboard, PenTool, Sparkles, User } from 'lucide-react';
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

export function EntityCreditsSection({
  characters = [],
  cast = [],
  creators = [],
}: EntityCreditsSectionProps) {
  const { pushRoute } = useCueStore();

  const dedupedCharacters = dedupeEntityRefs(characters, 6);
  const dedupedCast = dedupeEntityRefs(cast, 8);
  const dedupedCreators = dedupeEntityRefs(creators, 6);

  if (
    dedupedCharacters.length === 0 &&
    dedupedCast.length === 0 &&
    dedupedCreators.length === 0
  ) {
    return null;
  }

  const openEntity = (entity: EntityRef) => {
    pushRoute({ view: 'entity-detail', entity });
  };

  const hasCharacterPortraits = dedupedCharacters.some((c) => Boolean(c.avatarUrl));

  return (
    <div className="divide-y divide-white/[0.06]">
      {dedupedCharacters.length > 0 && (
        <section className="py-3.5" aria-label="Characters">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-ink-dim shrink-0" />
              <h2 className="font-display font-bold text-[15px] text-ink">Characters</h2>
            </div>
            <span className="text-[11px] text-ink-faint tabular-nums">
              {dedupedCharacters.length}
            </span>
          </div>

          {hasCharacterPortraits ? (
            <div className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1">
              {dedupedCharacters.map((ch) => (
                <button
                  key={ch.canonicalId}
                  type="button"
                  onClick={() => openEntity(ch)}
                  className="w-[88px] sm:w-[96px] shrink-0 text-left group"
                >
                  <div className="aspect-[3/4] rounded-xl overflow-hidden bg-surface border border-white/[0.07] group-hover:border-brand/50 transition-colors flex items-center justify-center">
                    {ch.avatarUrl ? (
                      <MediaImage
                        src={ch.avatarUrl}
                        alt={ch.name}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    ) : (
                      <span className="text-sm font-bold text-ink-dim">
                        {getInitials(ch.name)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-semibold text-ink group-hover:text-brand truncate mt-1.5 transition-colors">
                    {ch.name}
                  </p>
                  {ch.role && (
                    <p className="text-[10px] uppercase tracking-wider text-ink-faint truncate">
                      {ch.role}
                    </p>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              {dedupedCharacters.map((ch) => (
                <button
                  key={ch.canonicalId}
                  type="button"
                  onClick={() => openEntity(ch)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface border border-white/[0.08] hover:border-brand/50 text-xs font-medium text-ink transition-colors group"
                >
                  <User className="w-3 h-3 text-ink-dim group-hover:text-brand transition-colors shrink-0" />
                  <span className="truncate max-w-[170px]">{ch.name}</span>
                  <ChevronRight className="w-3 h-3 text-ink-faint group-hover:text-ink shrink-0" />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {dedupedCast.length > 0 && (
        <section className="py-3.5" aria-label="Cast">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-1.5">
              <Clapperboard className="w-3.5 h-3.5 text-ink-dim shrink-0" />
              <h2 className="font-display font-bold text-[15px] text-ink">Cast</h2>
            </div>
            <span className="text-[11px] text-ink-faint tabular-nums">{dedupedCast.length}</span>
          </div>

          <div className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1">
            {dedupedCast.map((c) => (
              <button
                key={c.canonicalId}
                type="button"
                onClick={() => openEntity(c)}
                className="w-[96px] sm:w-[104px] shrink-0 text-left group"
              >
                <div className="aspect-[3/4] rounded-xl overflow-hidden bg-surface border border-white/[0.07] group-hover:border-brand/50 transition-colors flex items-center justify-center">
                  {c.avatarUrl ? (
                    <MediaImage
                      src={c.avatarUrl}
                      alt={c.name}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  ) : (
                    <span className="text-sm font-bold text-ink-dim">
                      {getInitials(c.name)}
                    </span>
                  )}
                </div>
                <p className="text-xs font-semibold text-ink group-hover:text-brand truncate mt-1.5 transition-colors">
                  {c.name}
                </p>
                {c.role && (
                  <p className="text-[10px] uppercase tracking-wider text-ink-faint truncate">
                    {c.role}
                  </p>
                )}
              </button>
            ))}
          </div>
        </section>
      )}

      {dedupedCreators.length > 0 && (
        <section className="py-3.5" aria-label="Creators">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-1.5">
              <PenTool className="w-3.5 h-3.5 text-ink-dim shrink-0" />
              <h2 className="font-display font-bold text-[15px] text-ink">Creators</h2>
            </div>
            <span className="text-[11px] text-ink-faint tabular-nums">
              {dedupedCreators.length}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {dedupedCreators.map((cr) => (
              <button
                key={cr.canonicalId}
                type="button"
                onClick={() => openEntity(cr)}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface border border-white/[0.08] hover:border-brand/50 text-left transition-colors group"
              >
                {cr.avatarUrl ? (
                  <div className="w-5 h-5 rounded-full overflow-hidden bg-background shrink-0">
                    <MediaImage
                      src={cr.avatarUrl}
                      alt={cr.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <span className="w-5 h-5 rounded-full bg-white/[0.07] text-[10px] font-bold text-ink-dim flex items-center justify-center shrink-0">
                    {getInitials(cr.name)}
                  </span>
                )}
                <span className="text-xs font-semibold text-ink group-hover:text-brand truncate max-w-[160px] transition-colors">
                  {cr.name}
                </span>
                {cr.role && (
                  <span className="text-[10.5px] text-ink-faint shrink-0">· {cr.role}</span>
                )}
                <ChevronRight className="w-3 h-3 text-ink-faint group-hover:text-ink shrink-0" />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
