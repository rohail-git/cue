import type {
  ComicWikiSlug,
  CueStoreState,
  EntityKind,
  EntityRef,
  GameItem,
  MediaDomain,
  Movie,
  ReadItem,
  Show,
} from '../types';

const GENERIC_CREATOR_PLACEHOLDERS = new Set([
  'author',
  'creator',
  'feature film',
  'streaming',
  'studio',
  'various',
  'unknown',
  'staff',
  'n/a',
  'dc comics',
  'marvel',
  'marvel comics',
  'image comics',
  'dark horse',
  'dark horse comics',
  'idw publishing',
  'boom! studios',
  'boom studios',
  'viz media',
  'kodansha',
  'shueisha',
  'penguin random house',
  'penguin random house nz',
]);

/** Strips parenthetical voice/continuity tags, accents, and punctuation for stable entity matching. */
export function normalizeEntityName(raw: string): string {
  return raw
    .replace(/\((?:voice|uncredited|new earth|earth-\d+|prime earth|post-crisis|pre-crisis|self|himself|herself|archive footage|guest)[^)]*\)/gi, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^(?:written\s+by|story\s+by|art\s+by|pencils\s+by|directed\s+by|created\s+by)\s+/i, '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[:/\\\-–—_.,!?'’"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripEntityDisplayQualifiers(raw: string): string {
  return raw
    .replace(/\((?:voice|uncredited|new earth|earth-\d+|prime earth|post-crisis|pre-crisis)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const NON_ACTING_ROLE_RE =
  /\b(stunt\s+double|stunts?|photo\s+double|body\s+double|double\s+for|stand[\s-]?in|motion\s+capture|mocap|puppeteer|assistant|uncredited\s+extra)\b/i;

/** Returns true when a raw TMDB character string actually describes a stunt double or crew role. */
export function isNonActingCreditRole(raw?: string): boolean {
  if (!raw) return false;
  return NON_ACTING_ROLE_RE.test(raw);
}

/** Resolves a canonical slug and display name for a cast member or creator. */
export function buildCanonicalEntityId(
  kind: EntityKind,
  rawName: string
): { canonicalId: string; canonicalName: string; normKey: string } {
  const cleanDisplay = stripEntityDisplayQualifiers(rawName) || rawName.trim();
  const norm = normalizeEntityName(cleanDisplay);
  const slug = norm.replace(/\s+/g, '-') || 'unknown';
  return {
    canonicalId: `${kind}:${slug}`,
    canonicalName: cleanDisplay,
    normKey: norm,
  };
}

/** Returns normalized names associated with an entity for cross-library matching. */
export function getEntitySearchAliases(entity: Pick<EntityRef, 'name'>): string[] {
  const norm = normalizeEntityName(entity.name);
  return norm ? [norm] : [];
}

/** Creates a canonicalized EntityRef ready for navigation or deduplication. */
export function createEntityRef(input: {
  kind: EntityKind;
  name: string;
  role?: string;
  avatarUrl?: string;
  domainHint?: MediaDomain;
  sourceContextTitle?: string;
  tmdbPersonId?: number;
  anilistId?: number;
  igdbCompanyName?: string;
  comicWiki?: ComicWikiSlug;
}): EntityRef {
  const { canonicalId, canonicalName } = buildCanonicalEntityId(input.kind, input.name);
  return {
    canonicalId,
    kind: input.kind,
    name: canonicalName,
    ...(input.role ? { role: input.role } : {}),
    ...(input.avatarUrl ? { avatarUrl: input.avatarUrl } : {}),
    ...(input.domainHint ? { domainHint: input.domainHint } : {}),
    ...(input.sourceContextTitle ? { sourceContextTitle: input.sourceContextTitle } : {}),
    ...(input.tmdbPersonId ? { tmdbPersonId: input.tmdbPersonId } : {}),
    ...(input.anilistId ? { anilistId: input.anilistId } : {}),
    ...(input.igdbCompanyName ? { igdbCompanyName: input.igdbCompanyName } : {}),
    ...(input.comicWiki ? { comicWiki: input.comicWiki } : {}),
  };
}

/** Splits multi-creator strings ("Geoff Johns, Ethan Van Sciver", "Al Ewing & Jahnoy Lindsay") while keeping duos like "Anthony & Joe Russo" intact. */
export function splitCreatorNames(raw?: string): string[] {
  if (!raw) return [];
  const cleaned = raw.trim();
  if (!cleaned) return [];
  if (GENERIC_CREATOR_PLACEHOLDERS.has(cleaned.toLowerCase())) return [];

  const hasComma = cleaned.includes(',') || cleaned.includes(';') || cleaned.includes('\n');
  const rawParts = hasComma
    ? cleaned.split(/[,;\n]+/)
    : cleaned.split(/\s+(?:&|and)\s+/i).every((p) => p.trim().includes(' '))
      ? cleaned.split(/\s+(?:&|and)\s+/i)
      : [cleaned];

  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of rawParts) {
    const subParts = part.includes('&') && part.split('&').every((s) => s.trim().includes(' '))
      ? part.split(/\s*&\s*/)
      : [part];
    for (const s of subParts) {
      const name = stripEntityDisplayQualifiers(s);
      if (!name || name.length < 2) continue;
      const lower = name.toLowerCase();
      if (GENERIC_CREATOR_PLACEHOLDERS.has(lower)) continue;
      if (/^penguin random house/i.test(lower)) continue;
      if (/^\d{4}/.test(name)) continue;
      const norm = normalizeEntityName(name);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      out.push(name);
    }
  }
  return out;
}

/** Deduplicates EntityRef lists by canonicalId, preferring entries with portraits or canonical external IDs. */
export function dedupeEntityRefs(refs: EntityRef[], maxCount = 8): EntityRef[] {
  const byId = new Map<string, EntityRef>();
  for (const ref of refs) {
    if (!ref.name.trim()) continue;
    const existing = byId.get(ref.canonicalId);
    if (!existing) {
      byId.set(ref.canonicalId, ref);
      continue;
    }
    byId.set(ref.canonicalId, {
      ...existing,
      avatarUrl: existing.avatarUrl || ref.avatarUrl,
      tmdbPersonId: existing.tmdbPersonId || ref.tmdbPersonId,
      anilistId: existing.anilistId || ref.anilistId,
      igdbCompanyName: existing.igdbCompanyName || ref.igdbCompanyName,
      comicWiki: existing.comicWiki || ref.comicWiki,
      role:
        existing.role && existing.role.length >= (ref.role?.length || 0)
          ? existing.role
          : ref.role || existing.role,
    });
  }
  return Array.from(byId.values()).slice(0, maxCount);
}

export interface LocalEntityWorkMatch {
  domain: MediaDomain;
  kind: 'show' | 'movie' | 'read' | 'game';
  id: string;
  mediaType: Show['mediaType'] | 'movie' | ReadItem['format'] | 'game';
  title: string;
  year: number;
  posterUrl: string;
  roleNote?: string;
  libraryStatus?: string;
  libraryRating?: number;
  tmdbId?: number;
  anilistId?: number;
  igdbId?: number;
  isbn?: string;
}

function showMatchesEntity(s: Show, entity: EntityRef, aliases: string[]): string | null {
  if (entity.kind === 'cast') {
    const hit = (s.cast || []).find(
      (c) =>
        (entity.tmdbPersonId &&
          (c.tmdbPersonId === entity.tmdbPersonId || Number(c.id) === entity.tmdbPersonId)) ||
        aliases.includes(normalizeEntityName(c.actor))
    );
    if (hit) return hit.character ? `as ${hit.character}` : 'Cast';
  }
  if (entity.kind === 'creator') {
    const creatorHit = (s.creators || []).find(
      (c) =>
        (entity.tmdbPersonId && c.tmdbPersonId === entity.tmdbPersonId) ||
        aliases.includes(normalizeEntityName(c.name))
    );
    if (creatorHit) return creatorHit.role || 'Creator';
  }
  return null;
}

function movieMatchesEntity(m: Movie, entity: EntityRef, aliases: string[]): string | null {
  if (entity.kind === 'cast') {
    const hit = (m.cast || []).find(
      (c) =>
        (entity.tmdbPersonId &&
          (c.tmdbPersonId === entity.tmdbPersonId || Number(c.id) === entity.tmdbPersonId)) ||
        aliases.includes(normalizeEntityName(c.actor))
    );
    if (hit) return hit.character ? `as ${hit.character}` : 'Cast';
  }
  if (entity.kind === 'creator') {
    const dirs = splitCreatorNames(m.director);
    if (
      (entity.tmdbPersonId && m.directorTmdbId === entity.tmdbPersonId) ||
      dirs.some((d) => aliases.includes(normalizeEntityName(d)))
    ) {
      return 'Director';
    }
  }
  return null;
}

function readMatchesEntity(r: ReadItem, entity: EntityRef, aliases: string[]): string | null {
  if (entity.kind === 'creator') {
    const topCreators = splitCreatorNames(r.creator);
    if (topCreators.some((c) => aliases.includes(normalizeEntityName(c)))) {
      return r.format === 'novel' ? 'Author' : 'Creator';
    }
    if (r.issueDetails) {
      for (const meta of Object.values(r.issueDetails)) {
        const w = splitCreatorNames(meta.writers);
        if (w.some((x) => aliases.includes(normalizeEntityName(x)))) return 'Writer';
        const a = splitCreatorNames(meta.artists);
        if (a.some((x) => aliases.includes(normalizeEntityName(x)))) return 'Artist';
      }
    }
  }
  return null;
}

function gameMatchesEntity(g: GameItem, entity: EntityRef, aliases: string[]): string | null {
  if (entity.kind === 'creator') {
    const devs = splitCreatorNames(g.developer);
    if (devs.some((d) => aliases.includes(normalizeEntityName(d)))) {
      return 'Developer';
    }
  }
  return null;
}

/** Scans the user's Cue library for works matching a Cast member or Creator so library items are surfaced and deduped. */
export function collectLocalLibraryWorksForEntity(
  entity: EntityRef,
  state: CueStoreState
): LocalEntityWorkMatch[] {
  const aliases = getEntitySearchAliases(entity);
  if (aliases.length === 0) return [];
  const results: LocalEntityWorkMatch[] = [];

  for (const id of state.showOrder) {
    const s = state.shows[id];
    const p = state.showProgress[id];
    if (!s || !p?.bookmarked) continue;
    const roleNote = showMatchesEntity(s, entity, aliases);
    if (!roleNote) continue;
    results.push({
      domain: 'watch',
      kind: 'show',
      id: s.id,
      mediaType: s.mediaType,
      title: s.title,
      year: s.year || 0,
      posterUrl: s.posterUrl,
      roleNote,
      libraryStatus: p.status,
      libraryRating: p.rating,
      tmdbId: s.tmdbId,
      anilistId: s.anilistId,
    });
  }

  for (const id of state.movieOrder) {
    const m = state.movies[id];
    const p = state.movieProgress[id];
    if (!m || !p) continue;
    const roleNote = movieMatchesEntity(m, entity, aliases);
    if (!roleNote) continue;
    results.push({
      domain: 'watch',
      kind: 'movie',
      id: m.id,
      mediaType: 'movie',
      title: m.title,
      year: m.year || 0,
      posterUrl: m.posterUrl,
      roleNote,
      libraryStatus: p.status,
      libraryRating: p.rating,
      tmdbId: m.tmdbId,
    });
  }

  for (const id of state.readOrder) {
    const r = state.readItems[id];
    const p = state.readProgress[id];
    if (!r || !p?.bookmarked) continue;
    const roleNote = readMatchesEntity(r, entity, aliases);
    if (!roleNote) continue;
    results.push({
      domain: 'read',
      kind: 'read',
      id: r.id,
      mediaType: r.format,
      title: r.title,
      year: r.year || 0,
      posterUrl: r.coverUrl,
      roleNote,
      libraryStatus: p.status,
      libraryRating: p.rating,
      anilistId: r.anilistId,
      isbn: r.isbn,
    });
  }

  for (const id of state.gameOrder) {
    const g = state.games[id];
    const p = state.gameProgress[id];
    if (!g || !p?.bookmarked) continue;
    const roleNote = gameMatchesEntity(g, entity, aliases);
    if (!roleNote) continue;
    results.push({
      domain: 'play',
      kind: 'game',
      id: g.id,
      mediaType: 'game',
      title: g.title,
      year: g.year || 0,
      posterUrl: g.coverUrl,
      roleNote,
      libraryStatus: p.status,
      libraryRating: p.rating,
      igdbId: g.igdbId,
    });
  }

  return results;
}

/** Searches local bookmarked library items for Cast members or Creators. */
export function searchLocalLibraryEntities(
  query: string,
  filter: 'all' | EntityKind,
  state: CueStoreState
): EntityRef[] {
  const normQ = normalizeEntityName(query);
  if (!normQ || normQ.length < 2) return [];
  const candidates: EntityRef[] = [];

  const matchesText = (name: string) => {
    const n = normalizeEntityName(name);
    return n.includes(normQ) || normQ.includes(n);
  };

  for (const id of state.showOrder) {
    const s = state.shows[id];
    if (!s || !state.showProgress[s.id]?.bookmarked) continue;
    if (filter === 'all' || filter === 'cast') {
      for (const c of s.cast || []) {
        if (isNonActingCreditRole(c.character)) continue;
        if (matchesText(c.actor)) {
          const parsedId = Number(c.id);
          candidates.push(
            createEntityRef({
              kind: 'cast',
              name: c.actor,
              role: c.character ? `as ${c.character} · ${s.title}` : s.title,
              ...(c.avatarUrl ? { avatarUrl: c.avatarUrl } : {}),
              domainHint: 'watch',
              sourceContextTitle: s.title,
              tmdbPersonId: c.tmdbPersonId || (Number.isInteger(parsedId) && parsedId > 0 ? parsedId : undefined),
              anilistId: c.anilistId,
            })
          );
        }
      }
    }
    if (filter === 'all' || filter === 'creator') {
      for (const cr of s.creators || []) {
        if (matchesText(cr.name)) {
          candidates.push(
            createEntityRef({
              kind: 'creator',
              name: cr.name,
              role: cr.role ? `${cr.role} · ${s.title}` : `Creator · ${s.title}`,
              ...(cr.avatarUrl ? { avatarUrl: cr.avatarUrl } : {}),
              domainHint: 'watch',
              sourceContextTitle: s.title,
              tmdbPersonId: cr.tmdbPersonId,
            })
          );
        }
      }
    }
  }

  for (const id of state.movieOrder) {
    const m = state.movies[id];
    if (!m || !state.movieProgress[m.id]) continue;
    if (filter === 'all' || filter === 'cast') {
      for (const c of m.cast || []) {
        if (isNonActingCreditRole(c.character)) continue;
        if (matchesText(c.actor)) {
          const parsedId = Number(c.id);
          candidates.push(
            createEntityRef({
              kind: 'cast',
              name: c.actor,
              role: c.character ? `as ${c.character} · ${m.title}` : m.title,
              ...(c.avatarUrl ? { avatarUrl: c.avatarUrl } : {}),
              domainHint: 'watch',
              sourceContextTitle: m.title,
              tmdbPersonId: c.tmdbPersonId || (Number.isInteger(parsedId) && parsedId > 0 ? parsedId : undefined),
            })
          );
        }
      }
    }
    if (filter === 'all' || filter === 'creator') {
      for (const d of splitCreatorNames(m.director)) {
        if (matchesText(d)) {
          candidates.push(
            createEntityRef({
              kind: 'creator',
              name: d,
              role: `Director · ${m.title}`,
              domainHint: 'watch',
              sourceContextTitle: m.title,
              tmdbPersonId: m.directorTmdbId,
            })
          );
        }
      }
    }
  }

  if (filter === 'all' || filter === 'creator') {
    for (const id of state.readOrder) {
      const r = state.readItems[id];
      if (!r || !state.readProgress[r.id]?.bookmarked) continue;
      for (const c of splitCreatorNames(r.creator)) {
        if (matchesText(c)) {
          candidates.push(
            createEntityRef({
              kind: 'creator',
              name: c,
              role: `${r.format === 'novel' ? 'Author' : r.format === 'manga' ? 'Mangaka' : 'Creator'} · ${r.title}`,
              domainHint: 'read',
              sourceContextTitle: r.title,
              ...(r.comicSeriesWiki ? { comicWiki: r.comicSeriesWiki } : {}),
            })
          );
        }
      }
      if (r.issueDetails) {
        for (const meta of Object.values(r.issueDetails).slice(0, 8)) {
          for (const w of splitCreatorNames(meta.writers)) {
            if (matchesText(w)) {
              candidates.push(
                createEntityRef({
                  kind: 'creator',
                  name: w,
                  role: `Writer · ${r.title}`,
                  domainHint: 'read',
                  sourceContextTitle: r.title,
                  ...(meta.wiki || r.comicSeriesWiki ? { comicWiki: meta.wiki || r.comicSeriesWiki } : {}),
                })
              );
            }
          }
          for (const a of splitCreatorNames(meta.artists)) {
            if (matchesText(a)) {
              candidates.push(
                createEntityRef({
                  kind: 'creator',
                  name: a,
                  role: `Artist · ${r.title}`,
                  domainHint: 'read',
                  sourceContextTitle: r.title,
                  ...(meta.wiki || r.comicSeriesWiki ? { comicWiki: meta.wiki || r.comicSeriesWiki } : {}),
                })
              );
            }
          }
        }
      }
    }

    for (const id of state.gameOrder) {
      const g = state.games[id];
      if (!g || !state.gameProgress[g.id]?.bookmarked) continue;
      for (const d of splitCreatorNames(g.developer)) {
        if (matchesText(d)) {
          candidates.push(
            createEntityRef({
              kind: 'creator',
              name: d,
              role: `Developer · ${g.title}`,
              domainHint: 'play',
              sourceContextTitle: g.title,
              igdbCompanyName: d,
            })
          );
        }
      }
    }
  }

  return dedupeEntityRefs(candidates, 12);
}

/** Builds curated empty-query browse cards for the Cast or Creators Search tabs. */
export function getBrowseEntitiesForScope(
  kind: EntityKind,
  state: CueStoreState
): EntityRef[] {
  if (kind === 'cast') {
    const counts = new Map<string, { ref: EntityRef; count: number }>();
    const addActor = (
      actor: string,
      character: string,
      title: string,
      avatarUrl: string,
      tmdbPersonId?: number
    ) => {
      if (!actor.trim() || isNonActingCreditRole(character)) return;
      const ref = createEntityRef({
        kind: 'cast',
        name: actor,
        role: character ? `${character} · ${title}` : title,
        ...(avatarUrl ? { avatarUrl } : {}),
        domainHint: 'watch',
        sourceContextTitle: title,
        tmdbPersonId,
      });
      const existing = counts.get(ref.canonicalId);
      if (existing) {
        existing.count += 1;
        if (!existing.ref.avatarUrl && ref.avatarUrl) existing.ref = ref;
      } else {
        counts.set(ref.canonicalId, { ref, count: 1 });
      }
    };

    for (const id of state.movieOrder) {
      const m = state.movies[id];
      if (!m || !state.movieProgress[m.id]) continue;
      for (const c of (m.cast || []).slice(0, 6)) {
        const pid = c.tmdbPersonId || (Number(c.id) > 0 ? Number(c.id) : undefined);
        addActor(c.actor, c.character, m.title, c.avatarUrl, pid);
      }
    }
    for (const id of state.showOrder) {
      const s = state.shows[id];
      if (!s || !state.showProgress[s.id]?.bookmarked) continue;
      for (const c of (s.cast || []).slice(0, 6)) {
        const pid = c.tmdbPersonId || (Number(c.id) > 0 ? Number(c.id) : undefined);
        addActor(c.actor, c.character, s.title, c.avatarUrl, pid);
      }
    }
    return Array.from(counts.values())
      .sort(
        (a, b) =>
          b.count - a.count || Number(Boolean(b.ref.avatarUrl)) - Number(Boolean(a.ref.avatarUrl))
      )
      .slice(0, 16)
      .map((x) => x.ref);
  }

  // creators
  const creators: EntityRef[] = [];
  for (const id of state.movieOrder) {
    const m = state.movies[id];
    if (!m || !state.movieProgress[m.id]) continue;
    for (const d of splitCreatorNames(m.director)) {
      creators.push(
        createEntityRef({
          kind: 'creator',
          name: d,
          role: `Director · ${m.title}`,
          domainHint: 'watch',
          sourceContextTitle: m.title,
          tmdbPersonId: m.directorTmdbId,
        })
      );
    }
  }
  for (const id of state.showOrder) {
    const s = state.shows[id];
    if (!s || !state.showProgress[s.id]?.bookmarked) continue;
    for (const cr of s.creators || []) {
      creators.push(
        createEntityRef({
          kind: 'creator',
          name: cr.name,
          role: cr.role || `Creator · ${s.title}`,
          ...(cr.avatarUrl ? { avatarUrl: cr.avatarUrl } : {}),
          domainHint: 'watch',
          sourceContextTitle: s.title,
          tmdbPersonId: cr.tmdbPersonId,
        })
      );
    }
  }
  for (const id of state.readOrder) {
    const r = state.readItems[id];
    if (!r || !state.readProgress[r.id]?.bookmarked) continue;
    for (const c of splitCreatorNames(r.creator)) {
      creators.push(
        createEntityRef({
          kind: 'creator',
          name: c,
          role: `${r.format === 'novel' ? 'Author' : r.format === 'manga' ? 'Mangaka' : 'Creator'} · ${r.title}`,
          domainHint: 'read',
          sourceContextTitle: r.title,
          ...(r.comicSeriesWiki ? { comicWiki: r.comicSeriesWiki } : {}),
        })
      );
    }
  }
  for (const id of state.gameOrder) {
    const g = state.games[id];
    if (!g || !state.gameProgress[g.id]?.bookmarked) continue;
    for (const d of splitCreatorNames(g.developer)) {
      creators.push(
        createEntityRef({
          kind: 'creator',
          name: d,
          role: `Developer · ${g.title}`,
          domainHint: 'play',
          sourceContextTitle: g.title,
          igdbCompanyName: d,
        })
      );
    }
  }
  return dedupeEntityRefs(creators, 16);
}
