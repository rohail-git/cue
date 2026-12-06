import type {
  CueStoreState,
  EntityKind,
  EntityRef,
  GameItem,
  MediaDomain,
  Movie,
  ReadItem,
  Show,
} from '../types';

export interface CanonicalAliasTarget {
  slug: string;
  displayName: string;
  aliases: string[];
}

export const CHARACTER_ALIASES: CanonicalAliasTarget[] = [
  { slug: 'son-goku', displayName: 'Son Goku', aliases: ['goku', 'son goku', 'kakarot'] },
  { slug: 'vegeta', displayName: 'Vegeta', aliases: ['vegeta', 'prince vegeta'] },
  { slug: 'son-gohan', displayName: 'Son Gohan', aliases: ['gohan', 'son gohan'] },
  { slug: 'piccolo', displayName: 'Piccolo', aliases: ['piccolo', 'ma junior'] },
  { slug: 'monkey-d-luffy', displayName: 'Monkey D. Luffy', aliases: ['luffy', 'monkey d luffy', 'straw hat luffy'] },
  { slug: 'roronoa-zoro', displayName: 'Roronoa Zoro', aliases: ['zoro', 'roronoa zoro'] },
  { slug: 'naruto-uzumaki', displayName: 'Naruto Uzumaki', aliases: ['naruto', 'naruto uzumaki'] },
  { slug: 'sasuke-uchiha', displayName: 'Sasuke Uchiha', aliases: ['sasuke', 'sasuke uchiha'] },
  { slug: 'saitama', displayName: 'Saitama', aliases: ['saitama', 'caped baldy'] },
  { slug: 'genos', displayName: 'Genos', aliases: ['genos', 'demon cyborg'] },
  { slug: 'eren-yeager', displayName: 'Eren Yeager', aliases: ['eren yeager', 'eren jaeger'] },
  { slug: 'levi-ackerman', displayName: 'Levi Ackerman', aliases: ['levi', 'levi ackerman'] },
  { slug: 'tanjiro-kamado', displayName: 'Tanjiro Kamado', aliases: ['tanjiro', 'tanjiro kamado'] },
  { slug: 'yuji-itadori', displayName: 'Yuji Itadori', aliases: ['yuji itadori', 'itadori'] },
  { slug: 'satoru-gojo', displayName: 'Satoru Gojo', aliases: ['gojo', 'satoru gojo'] },
  { slug: 'ichigo-kurosaki', displayName: 'Ichigo Kurosaki', aliases: ['ichigo', 'ichigo kurosaki'] },
  { slug: 'guts', displayName: 'Guts', aliases: ['guts', 'black swordsman'] },
  { slug: 'thorfinn', displayName: 'Thorfinn', aliases: ['thorfinn', 'thorfinn karlsefni'] },
  { slug: 'denji', displayName: 'Denji', aliases: ['denji', 'chainsaw man'] },
  { slug: 'spider-man', displayName: 'Spider-Man', aliases: ['spider man', 'spiderman', 'peter parker', 'peter benjamin parker'] },
  { slug: 'miles-morales', displayName: 'Miles Morales', aliases: ['miles morales', 'spider man miles morales'] },
  { slug: 'batman', displayName: 'Batman', aliases: ['batman', 'bruce wayne'] },
  { slug: 'superman', displayName: 'Superman', aliases: ['superman', 'clark kent', 'kal el'] },
  { slug: 'wonder-woman', displayName: 'Wonder Woman', aliases: ['wonder woman', 'diana prince'] },
  { slug: 'the-flash', displayName: 'The Flash', aliases: ['flash', 'the flash', 'barry allen', 'wally west'] },
  { slug: 'green-lantern', displayName: 'Green Lantern', aliases: ['green lantern', 'hal jordan', 'john stewart', 'kyle rayner'] },
  { slug: 'joker', displayName: 'The Joker', aliases: ['joker', 'the joker'] },
  { slug: 'nightwing', displayName: 'Nightwing', aliases: ['nightwing', 'dick grayson'] },
  { slug: 'iron-man', displayName: 'Iron Man', aliases: ['iron man', 'tony stark'] },
  { slug: 'captain-america', displayName: 'Captain America', aliases: ['captain america', 'steve rogers'] },
  { slug: 'wolverine', displayName: 'Wolverine', aliases: ['wolverine', 'logan', 'james howlett'] },
  { slug: 'daredevil', displayName: 'Daredevil', aliases: ['daredevil', 'matt murdock'] },
  { slug: 'doctor-doom', displayName: 'Doctor Doom', aliases: ['doctor doom', 'dr doom', 'victor von doom'] },
  { slug: 'invincible', displayName: 'Invincible', aliases: ['invincible', 'mark grayson'] },
  { slug: 'geralt-of-rivia', displayName: 'Geralt of Rivia', aliases: ['geralt', 'geralt of rivia', 'white wolf'] },
  { slug: 'arthur-morgan', displayName: 'Arthur Morgan', aliases: ['arthur morgan'] },
  { slug: 'joel-miller', displayName: 'Joel Miller', aliases: ['joel', 'joel miller'] },
  { slug: 'ellie', displayName: 'Ellie', aliases: ['ellie', 'ellie williams'] },
  { slug: 'kratos', displayName: 'Kratos', aliases: ['kratos'] },
  { slug: 'master-chief', displayName: 'Master Chief', aliases: ['master chief', 'john 117'] },
];

const ALIAS_LOOKUP = new Map<string, CanonicalAliasTarget>();
for (const target of CHARACTER_ALIASES) {
  for (const a of target.aliases) {
    ALIAS_LOOKUP.set(a, target);
  }
}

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

/** Resolves a canonical slug and display name for a character, cast member, or creator. */
export function buildCanonicalEntityId(
  kind: EntityKind,
  rawName: string
): { canonicalId: string; canonicalName: string; normKey: string } {
  const cleanDisplay = stripEntityDisplayQualifiers(rawName) || rawName.trim();
  const norm = normalizeEntityName(cleanDisplay);
  if (kind === 'character' && norm) {
    const aliasHit = ALIAS_LOOKUP.get(norm);
    if (aliasHit) {
      return {
        canonicalId: `${kind}:${aliasHit.slug}`,
        canonicalName: aliasHit.displayName,
        normKey: norm,
      };
    }
  }
  const slug = norm.replace(/\s+/g, '-') || 'unknown';
  return {
    canonicalId: `${kind}:${slug}`,
    canonicalName: cleanDisplay,
    normKey: norm,
  };
}

/** Returns all lowercase normalized names/aliases associated with an entity for cross-library matching. */
export function getEntitySearchAliases(entity: Pick<EntityRef, 'kind' | 'canonicalId' | 'name'>): string[] {
  const norm = normalizeEntityName(entity.name);
  const out = new Set<string>();
  if (norm) out.add(norm);
  if (entity.kind === 'character') {
    const slug = entity.canonicalId.replace(/^character:/, '');
    const target = CHARACTER_ALIASES.find((a) => a.slug === slug) || ALIAS_LOOKUP.get(norm);
    if (target) {
      for (const a of target.aliases) out.add(a);
    }
  }
  return Array.from(out);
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
  comicWiki?: EntityRef['comicWiki'];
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

  // Keep brother/duo credits ("Anthony & Joe Russo", "Joel & Ethan Coen") together
  const hasComma = cleaned.includes(',') || cleaned.includes(';') || cleaned.includes('\n');
  const rawParts = hasComma
    ? cleaned.split(/[,;\n]+/)
    : cleaned.split(/\s+(?:&|and)\s+/i).every((p) => p.trim().includes(' '))
      ? cleaned.split(/\s+(?:&|and)\s+/i)
      : [cleaned];

  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of rawParts) {
    // Handle trailing "& Name" inside comma lists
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

const NON_ACTING_ROLE_RE =
  /\b(stunt\s+double|stunts?|photo\s+double|body\s+double|double\s+for|stand[\s-]?in|motion\s+capture|mocap|puppeteer|assistant|uncredited\s+extra)\b/i;

/** Returns true when a raw TMDB character string actually describes a stunt double or crew role. */
export function isNonActingCreditRole(raw?: string): boolean {
  if (!raw) return false;
  return NON_ACTING_ROLE_RE.test(raw);
}

/** Splits TMDB character credit strings ("Barry Allen / The Flash") into clean canonical names. */
export function splitCharacterNames(raw?: string): string[] {
  if (!raw) return [];
  const parts = raw.split(/\s*\/\s*/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    if (isNonActingCreditRole(p)) continue;
    const clean = stripEntityDisplayQualifiers(p)
      .replace(/\s*\((?:uncredited|voice|archive footage|archive sound|credit only)\)\s*/gi, '')
      .trim();
    if (!clean || clean.length < 2) continue;
    if (isNonActingCreditRole(clean)) continue;
    if (
      /^(self|himself|herself|themselves|narrator|announcer|host|guest|cameo|various|extra|background|unknown|tba|unnamed|voice|additional voices?)$/i.test(
        clean
      )
    ) {
      continue;
    }
    const norm = normalizeEntityName(clean);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(clean);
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

function showMatchesEntity(
  s: Show,
  entity: EntityRef,
  aliases: string[]
): string | null {
  if (entity.kind === 'cast') {
    const hit = (s.cast || []).find(
      (c) =>
        (entity.tmdbPersonId &&
          (c.tmdbPersonId === entity.tmdbPersonId || Number(c.id) === entity.tmdbPersonId)) ||
        aliases.includes(normalizeEntityName(c.actor))
    );
    if (hit) return hit.character ? `as ${hit.character}` : 'Cast';
  }
  if (entity.kind === 'character') {
    const hit = (s.cast || []).find((c) => {
      const charParts = splitCharacterNames(c.character).map((x) => normalizeEntityName(x));
      return charParts.some((cp) => aliases.includes(cp)) || aliases.includes(normalizeEntityName(c.character));
    });
    if (hit) return hit.actor ? `Played by ${hit.actor}` : 'Character';
    const titleNorm = normalizeEntityName(s.title);
    if (aliases.some((a) => a.length >= 4 && titleNorm.includes(a))) return 'Featured';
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

function movieMatchesEntity(
  m: Movie,
  entity: EntityRef,
  aliases: string[]
): string | null {
  if (entity.kind === 'cast') {
    const hit = (m.cast || []).find(
      (c) =>
        (entity.tmdbPersonId &&
          (c.tmdbPersonId === entity.tmdbPersonId || Number(c.id) === entity.tmdbPersonId)) ||
        aliases.includes(normalizeEntityName(c.actor))
    );
    if (hit) return hit.character ? `as ${hit.character}` : 'Cast';
  }
  if (entity.kind === 'character') {
    const hit = (m.cast || []).find((c) => {
      const charParts = splitCharacterNames(c.character).map((x) => normalizeEntityName(x));
      return charParts.some((cp) => aliases.includes(cp)) || aliases.includes(normalizeEntityName(c.character));
    });
    if (hit) return hit.actor ? `Played by ${hit.actor}` : 'Character';
    const titleNorm = normalizeEntityName(m.title);
    if (aliases.some((a) => a.length >= 4 && titleNorm.includes(a))) return 'Featured';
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

function readMatchesEntity(
  r: ReadItem,
  entity: EntityRef,
  aliases: string[]
): string | null {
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
  if (entity.kind === 'character') {
    const titleNorm = normalizeEntityName(r.title);
    if (aliases.some((a) => a.length >= 4 && titleNorm.includes(a))) {
      return 'Lead / Featured';
    }
  }
  return null;
}

function gameMatchesEntity(
  g: GameItem,
  entity: EntityRef,
  aliases: string[]
): string | null {
  if (entity.kind === 'creator') {
    const devs = splitCreatorNames(g.developer);
    if (devs.some((d) => aliases.includes(normalizeEntityName(d)))) {
      return 'Developer';
    }
  }
  if (entity.kind === 'character') {
    const titleNorm = normalizeEntityName(g.title);
    if (aliases.some((a) => a.length >= 4 && titleNorm.includes(a))) {
      return 'Featured';
    }
  }
  return null;
}

/** Scans the user's Cue library for works matching an entity so library items are immediately surfaced and deduped. */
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
