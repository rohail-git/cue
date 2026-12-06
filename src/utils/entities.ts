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

export interface CanonicalAliasTarget {
  slug: string;
  displayName: string;
  aliases: string[];
  originDomain?: MediaDomain;
  franchiseQuery?: string;
  wikiTitle?: string;
  comicWiki?: ComicWikiSlug;
}

export const CHARACTER_ALIASES: CanonicalAliasTarget[] = [
  // Anime / Manga icons
  { slug: 'son-goku', displayName: 'Son Goku', aliases: ['goku', 'son goku', 'kakarot'], originDomain: 'read', franchiseQuery: 'Dragon Ball', wikiTitle: 'Goku' },
  { slug: 'vegeta', displayName: 'Vegeta', aliases: ['vegeta', 'prince vegeta'], originDomain: 'read', franchiseQuery: 'Dragon Ball', wikiTitle: 'Vegeta' },
  { slug: 'son-gohan', displayName: 'Son Gohan', aliases: ['gohan', 'son gohan'], originDomain: 'read', franchiseQuery: 'Dragon Ball', wikiTitle: 'Gohan' },
  { slug: 'piccolo', displayName: 'Piccolo', aliases: ['piccolo', 'ma junior'], originDomain: 'read', franchiseQuery: 'Dragon Ball', wikiTitle: 'Piccolo (Dragon Ball)' },
  { slug: 'monkey-d-luffy', displayName: 'Monkey D. Luffy', aliases: ['luffy', 'monkey d luffy', 'straw hat luffy'], originDomain: 'read', franchiseQuery: 'One Piece', wikiTitle: 'Monkey D. Luffy' },
  { slug: 'roronoa-zoro', displayName: 'Roronoa Zoro', aliases: ['zoro', 'roronoa zoro'], originDomain: 'read', franchiseQuery: 'One Piece', wikiTitle: 'Roronoa Zoro' },
  { slug: 'naruto-uzumaki', displayName: 'Naruto Uzumaki', aliases: ['naruto', 'naruto uzumaki'], originDomain: 'read', franchiseQuery: 'Naruto', wikiTitle: 'Naruto Uzumaki' },
  { slug: 'sasuke-uchiha', displayName: 'Sasuke Uchiha', aliases: ['sasuke', 'sasuke uchiha'], originDomain: 'read', franchiseQuery: 'Naruto', wikiTitle: 'Sasuke Uchiha' },
  { slug: 'saitama', displayName: 'Saitama', aliases: ['saitama', 'caped baldy'], originDomain: 'read', franchiseQuery: 'One-Punch Man', wikiTitle: 'Saitama (One-Punch Man)' },
  { slug: 'genos', displayName: 'Genos', aliases: ['genos', 'demon cyborg'], originDomain: 'read', franchiseQuery: 'One-Punch Man' },
  { slug: 'eren-yeager', displayName: 'Eren Yeager', aliases: ['eren yeager', 'eren jaeger'], originDomain: 'read', franchiseQuery: 'Attack on Titan', wikiTitle: 'Eren Yeager' },
  { slug: 'levi-ackerman', displayName: 'Levi Ackerman', aliases: ['levi', 'levi ackerman'], originDomain: 'read', franchiseQuery: 'Attack on Titan', wikiTitle: 'Levi Ackerman' },
  { slug: 'tanjiro-kamado', displayName: 'Tanjiro Kamado', aliases: ['tanjiro', 'tanjiro kamado'], originDomain: 'read', franchiseQuery: 'Demon Slayer', wikiTitle: 'Tanjiro Kamado' },
  { slug: 'yuji-itadori', displayName: 'Yuji Itadori', aliases: ['yuji itadori', 'itadori'], originDomain: 'read', franchiseQuery: 'Jujutsu Kaisen', wikiTitle: 'Yuji Itadori' },
  { slug: 'satoru-gojo', displayName: 'Satoru Gojo', aliases: ['gojo', 'satoru gojo'], originDomain: 'read', franchiseQuery: 'Jujutsu Kaisen', wikiTitle: 'Satoru Gojo' },
  { slug: 'ichigo-kurosaki', displayName: 'Ichigo Kurosaki', aliases: ['ichigo', 'ichigo kurosaki'], originDomain: 'read', franchiseQuery: 'Bleach', wikiTitle: 'Ichigo Kurosaki' },
  { slug: 'guts', displayName: 'Guts', aliases: ['guts', 'black swordsman'], originDomain: 'read', franchiseQuery: 'Berserk', wikiTitle: 'Guts (Berserk)' },
  { slug: 'thorfinn', displayName: 'Thorfinn', aliases: ['thorfinn', 'thorfinn karlsefni'], originDomain: 'read', franchiseQuery: 'Vinland Saga' },
  { slug: 'denji', displayName: 'Denji', aliases: ['denji', 'chainsaw man'], originDomain: 'read', franchiseQuery: 'Chainsaw Man', wikiTitle: 'Chainsaw Man' },

  // Comic & Book icons
  { slug: 'spider-man', displayName: 'Spider-Man', aliases: ['spider man', 'spiderman', 'peter parker', 'peter benjamin parker'], originDomain: 'read', franchiseQuery: 'Spider-Man', wikiTitle: 'Spider-Man', comicWiki: 'marvel' },
  { slug: 'miles-morales', displayName: 'Miles Morales', aliases: ['miles morales', 'spider man miles morales'], originDomain: 'read', franchiseQuery: 'Miles Morales', wikiTitle: 'Miles Morales', comicWiki: 'marvel' },
  { slug: 'batman', displayName: 'Batman', aliases: ['batman', 'bruce wayne', 'batman bruce wayne'], originDomain: 'read', franchiseQuery: 'Batman', wikiTitle: 'Batman', comicWiki: 'dc' },
  { slug: 'superman', displayName: 'Superman', aliases: ['superman', 'clark kent', 'kal el'], originDomain: 'read', franchiseQuery: 'Superman', wikiTitle: 'Superman', comicWiki: 'dc' },
  { slug: 'wonder-woman', displayName: 'Wonder Woman', aliases: ['wonder woman', 'diana prince'], originDomain: 'read', franchiseQuery: 'Wonder Woman', wikiTitle: 'Wonder Woman', comicWiki: 'dc' },
  { slug: 'the-flash', displayName: 'The Flash', aliases: ['flash', 'the flash', 'barry allen', 'wally west'], originDomain: 'read', franchiseQuery: 'Flash', wikiTitle: 'Flash (DC Comics character)', comicWiki: 'dc' },
  { slug: 'green-lantern', displayName: 'Green Lantern', aliases: ['green lantern', 'hal jordan', 'john stewart', 'kyle rayner', 'guy gardner'], originDomain: 'read', franchiseQuery: 'Green Lantern', wikiTitle: 'Hal Jordan', comicWiki: 'dc' },
  { slug: 'joker', displayName: 'The Joker', aliases: ['joker', 'the joker'], originDomain: 'read', franchiseQuery: 'Joker', wikiTitle: 'Joker (character)', comicWiki: 'dc' },
  { slug: 'nightwing', displayName: 'Nightwing', aliases: ['nightwing', 'dick grayson'], originDomain: 'read', franchiseQuery: 'Nightwing', wikiTitle: 'Nightwing', comicWiki: 'dc' },
  { slug: 'iron-man', displayName: 'Iron Man', aliases: ['iron man', 'tony stark'], originDomain: 'read', franchiseQuery: 'Iron Man', wikiTitle: 'Iron Man', comicWiki: 'marvel' },
  { slug: 'captain-america', displayName: 'Captain America', aliases: ['captain america', 'steve rogers'], originDomain: 'read', franchiseQuery: 'Captain America', wikiTitle: 'Captain America', comicWiki: 'marvel' },
  { slug: 'wolverine', displayName: 'Wolverine', aliases: ['wolverine', 'logan', 'james howlett'], originDomain: 'read', franchiseQuery: 'Wolverine', wikiTitle: 'Wolverine (character)', comicWiki: 'marvel' },
  { slug: 'daredevil', displayName: 'Daredevil', aliases: ['daredevil', 'matt murdock'], originDomain: 'read', franchiseQuery: 'Daredevil', wikiTitle: 'Daredevil (Marvel Comics character)', comicWiki: 'marvel' },
  { slug: 'doctor-doom', displayName: 'Doctor Doom', aliases: ['doctor doom', 'dr doom', 'victor von doom'], originDomain: 'read', franchiseQuery: 'Fantastic Four', wikiTitle: 'Doctor Doom', comicWiki: 'marvel' },
  { slug: 'invincible', displayName: 'Invincible', aliases: ['invincible', 'mark grayson'], originDomain: 'read', franchiseQuery: 'Invincible', wikiTitle: 'Invincible (character)', comicWiki: 'imagecomics' },
  { slug: 'geralt-of-rivia', displayName: 'Geralt of Rivia', aliases: ['geralt', 'geralt of rivia', 'white wolf'], originDomain: 'read', franchiseQuery: 'The Witcher', wikiTitle: 'Geralt of Rivia' },

  // Game icons
  { slug: 'ryu', displayName: 'Ryu', aliases: ['ryu', 'ryu street fighter'], originDomain: 'play', franchiseQuery: 'Street Fighter', wikiTitle: 'Ryu (Street Fighter)' },
  { slug: 'chun-li', displayName: 'Chun-Li', aliases: ['chun li', 'chun-li'], originDomain: 'play', franchiseQuery: 'Street Fighter', wikiTitle: 'Chun-Li' },
  { slug: 'ken-masters', displayName: 'Ken Masters', aliases: ['ken', 'ken masters'], originDomain: 'play', franchiseQuery: 'Street Fighter', wikiTitle: 'Ken Masters' },
  { slug: 'akuma', displayName: 'Akuma', aliases: ['akuma', 'gouki'], originDomain: 'play', franchiseQuery: 'Street Fighter', wikiTitle: 'Akuma (Street Fighter)' },
  { slug: 'kratos', displayName: 'Kratos', aliases: ['kratos'], originDomain: 'play', franchiseQuery: 'God of War', wikiTitle: 'Kratos (God of War)' },
  { slug: 'master-chief', displayName: 'Master Chief', aliases: ['master chief', 'john 117'], originDomain: 'play', franchiseQuery: 'Halo', wikiTitle: 'Master Chief (Halo)' },
  { slug: 'cloud-strife', displayName: 'Cloud Strife', aliases: ['cloud strife', 'cloud'], originDomain: 'play', franchiseQuery: 'Final Fantasy VII', wikiTitle: 'Cloud Strife' },
  { slug: 'sephiroth', displayName: 'Sephiroth', aliases: ['sephiroth'], originDomain: 'play', franchiseQuery: 'Final Fantasy VII', wikiTitle: 'Sephiroth (Final Fantasy)' },
  { slug: 'solid-snake', displayName: 'Solid Snake', aliases: ['solid snake', 'snake'], originDomain: 'play', franchiseQuery: 'Metal Gear', wikiTitle: 'Solid Snake' },
  { slug: 'mario', displayName: 'Mario', aliases: ['mario', 'super mario'], originDomain: 'play', franchiseQuery: 'Super Mario', wikiTitle: 'Mario' },
  { slug: 'link', displayName: 'Link', aliases: ['link', 'link zelda'], originDomain: 'play', franchiseQuery: 'The Legend of Zelda', wikiTitle: 'Link (The Legend of Zelda)' },
  { slug: 'sonic-the-hedgehog', displayName: 'Sonic the Hedgehog', aliases: ['sonic', 'sonic the hedgehog'], originDomain: 'play', franchiseQuery: 'Sonic the Hedgehog', wikiTitle: 'Sonic the Hedgehog (character)' },
  { slug: 'lara-croft', displayName: 'Lara Croft', aliases: ['lara croft'], originDomain: 'play', franchiseQuery: 'Tomb Raider', wikiTitle: 'Lara Croft' },
  { slug: 'leon-s-kennedy', displayName: 'Leon S. Kennedy', aliases: ['leon s kennedy', 'leon kennedy'], originDomain: 'play', franchiseQuery: 'Resident Evil', wikiTitle: 'Leon S. Kennedy' },
  { slug: 'arthur-morgan', displayName: 'Arthur Morgan', aliases: ['arthur morgan'], originDomain: 'play', franchiseQuery: 'Red Dead Redemption', wikiTitle: 'Arthur Morgan' },
  { slug: 'joel-miller', displayName: 'Joel Miller', aliases: ['joel', 'joel miller'], originDomain: 'play', franchiseQuery: 'The Last of Us', wikiTitle: 'Joel (The Last of Us)' },
  { slug: 'ellie', displayName: 'Ellie', aliases: ['ellie', 'ellie williams'], originDomain: 'play', franchiseQuery: 'The Last of Us', wikiTitle: 'Ellie (The Last of Us)' },
  { slug: 'scorpion', displayName: 'Scorpion', aliases: ['scorpion', 'hanzo hasashi'], originDomain: 'play', franchiseQuery: 'Mortal Kombat', wikiTitle: 'Scorpion (Mortal Kombat)' },
  { slug: 'sub-zero', displayName: 'Sub-Zero', aliases: ['sub zero', 'sub-zero', 'kuai liang', 'bi han'], originDomain: 'play', franchiseQuery: 'Mortal Kombat', wikiTitle: 'Sub-Zero (Mortal Kombat)' },

  // Screen icons
  { slug: 'spock', displayName: 'Spock', aliases: ['spock', 'mr spock', 'lieutenant spock', 'commander spock'], originDomain: 'watch', franchiseQuery: 'Star Trek', wikiTitle: 'Spock' },
  { slug: 'captain-christopher-pike', displayName: 'Captain Christopher Pike', aliases: ['christopher pike', 'captain christopher pike', 'captain pike'], originDomain: 'watch', franchiseQuery: 'Star Trek', wikiTitle: 'Christopher Pike (Star Trek)' },
  { slug: 'james-t-kirk', displayName: 'James T. Kirk', aliases: ['kirk', 'james t kirk', 'captain kirk', 'captain james t kirk'], originDomain: 'watch', franchiseQuery: 'Star Trek', wikiTitle: 'James T. Kirk' },
  { slug: 'christine-chapel', displayName: 'Christine Chapel', aliases: ['christine chapel', 'nurse chapel'], originDomain: 'watch', franchiseQuery: 'Star Trek', wikiTitle: 'Christine Chapel' },
  { slug: 'darth-vader', displayName: 'Darth Vader', aliases: ['darth vader', 'anakin skywalker'], originDomain: 'watch', franchiseQuery: 'Star Wars', wikiTitle: 'Darth Vader' },
  { slug: 'luke-skywalker', displayName: 'Luke Skywalker', aliases: ['luke skywalker'], originDomain: 'watch', franchiseQuery: 'Star Wars', wikiTitle: 'Luke Skywalker' },
  { slug: 'tony-soprano', displayName: 'Tony Soprano', aliases: ['tony soprano'], originDomain: 'watch', franchiseQuery: 'The Sopranos', wikiTitle: 'Tony Soprano' },
  { slug: 'walter-white', displayName: 'Walter White', aliases: ['walter white', 'heisenberg'], originDomain: 'watch', franchiseQuery: 'Breaking Bad', wikiTitle: 'Walter White (Breaking Bad)' },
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

/** Returns canonical metadata (origin medium, franchise query, Wikipedia title, comic wiki) for a known character. */
export function getCanonicalCharacterMeta(
  entity: Pick<EntityRef, 'kind' | 'canonicalId' | 'name'>
): CanonicalAliasTarget | undefined {
  if (entity.kind !== 'character') return undefined;
  const slug = entity.canonicalId.replace(/^character:/, '');
  const bySlug = CHARACTER_ALIASES.find((a) => a.slug === slug);
  if (bySlug) return bySlug;
  return ALIAS_LOOKUP.get(normalizeEntityName(entity.name));
}

/** Returns canonical iconic characters belonging to a matched game/media franchise title. */
export function getCuratedFranchiseCharacters(
  title: string,
  franchise?: string
): EntityRef[] {
  const titleNorm = normalizeEntityName(title);
  const franchiseNorm = normalizeEntityName(franchise || '');
  const haystack = `${titleNorm} ${franchiseNorm}`.trim();
  if (!haystack) return [];

  const matches: EntityRef[] = [];
  for (const target of CHARACTER_ALIASES) {
    if (!target.franchiseQuery) continue;
    const fqNorm = normalizeEntityName(target.franchiseQuery);
    if (!fqNorm) continue;
    if (
      haystack.includes(fqNorm) ||
      (franchiseNorm && fqNorm.includes(franchiseNorm) && franchiseNorm.length >= 4)
    ) {
      matches.push(
        createEntityRef({
          kind: 'character',
          name: target.displayName,
          role: target.franchiseQuery,
          domainHint: target.originDomain || 'play',
          sourceContextTitle: title,
          ...(target.comicWiki ? { comicWiki: target.comicWiki } : {}),
        })
      );
    }
  }
  return matches.slice(0, 6);
}

/** Returns all lowercase normalized names/aliases associated with an entity for cross-library matching. */
export function getEntitySearchAliases(entity: Pick<EntityRef, 'kind' | 'canonicalId' | 'name'>): string[] {
  const norm = normalizeEntityName(entity.name);
  const out = new Set<string>();
  if (norm) out.add(norm);
  if (entity.kind === 'character') {
    const target = getCanonicalCharacterMeta(entity);
    if (target) {
      for (const a of target.aliases) out.add(a);
    }
  }
  return Array.from(out);
}

const DC_FRANCHISE_RE =
  /\b(batman|superman|green\s*lantern|the\s*flash|flashpoint|justice\s*league|wonder\s*woman|aquaman|suicide\s*squad|teen\s*titans|joker|shazam|harley\s*quinn|watchmen|sandman|nightwing|green\s*arrow|supergirl|emerald\s*knights|man\s*of\s*steel|dark\s*knight)\b/i;
const MARVEL_FRANCHISE_RE =
  /\b(spider-?man|avengers|x-men|iron\s*man|captain\s*america|thor|incredible\s*hulk|she-hulk|daredevil|punisher|deadpool|wolverine|fantastic\s*four|guardians\s*of\s*the\s*galaxy|black\s*panther|doctor\s*strange|venom|ant-man|moon\s*knight|loki|hawkeye|eternals|shang-chi)\b/i;
const IMAGE_FRANCHISE_RE =
  /\b(invincible|spawn|walking\s*dead|radiant\s*black|saga|kick-ass)\b/i;

/** Infers the matching comic wiki for movie/show/game titles adapted from comic franchises. */
export function detectComicWikiHint(title?: string): ComicWikiSlug | undefined {
  if (!title) return undefined;
  if (DC_FRANCHISE_RE.test(title)) return 'dc';
  if (MARVEL_FRANCHISE_RE.test(title)) return 'marvel';
  if (IMAGE_FRANCHISE_RE.test(title)) return 'imagecomics';
  return undefined;
}

/** Creates a canonicalized EntityRef ready for navigation or deduplication. */
export function createEntityRef(input: {
  kind: EntityKind;
  name: string;
  role?: string;
  avatarUrl?: string;
  fallbackAvatarUrl?: string;
  domainHint?: MediaDomain;
  sourceContextTitle?: string;
  tmdbPersonId?: number;
  anilistId?: number;
  igdbCompanyName?: string;
  comicWiki?: EntityRef['comicWiki'];
}): EntityRef {
  const { canonicalId, canonicalName, normKey } = buildCanonicalEntityId(input.kind, input.name);
  const rawDisplay = stripEntityDisplayQualifiers(input.name) || input.name.trim();
  const normCanonical = normalizeEntityName(canonicalName);
  const portraitQuery =
    input.kind === 'character' && normKey && normKey !== normCanonical
      ? rawDisplay
      : undefined;
  return {
    canonicalId,
    kind: input.kind,
    name: canonicalName,
    ...(portraitQuery ? { portraitQuery } : {}),
    ...(input.role ? { role: input.role } : {}),
    ...(input.avatarUrl ? { avatarUrl: input.avatarUrl } : {}),
    ...(input.fallbackAvatarUrl ? { fallbackAvatarUrl: input.fallbackAvatarUrl } : {}),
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
      portraitQuery: existing.portraitQuery || ref.portraitQuery,
      avatarUrl: existing.avatarUrl || ref.avatarUrl,
      fallbackAvatarUrl: existing.fallbackAvatarUrl || ref.fallbackAvatarUrl,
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
  aliases: string[],
  franchiseNorm?: string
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
    if (franchiseNorm && franchiseNorm.length >= 4 && titleNorm.includes(franchiseNorm)) {
      return 'Featured';
    }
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
  aliases: string[],
  franchiseNorm?: string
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
    if (franchiseNorm && franchiseNorm.length >= 4 && titleNorm.includes(franchiseNorm)) {
      return 'Featured';
    }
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
  aliases: string[],
  franchiseNorm?: string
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
    if (franchiseNorm && franchiseNorm.length >= 4 && titleNorm.includes(franchiseNorm)) {
      return 'Featured';
    }
  }
  return null;
}

function gameMatchesEntity(
  g: GameItem,
  entity: EntityRef,
  aliases: string[],
  franchiseNorm?: string
): string | null {
  if (entity.kind === 'creator') {
    const devs = splitCreatorNames(g.developer);
    if (devs.some((d) => aliases.includes(normalizeEntityName(d)))) {
      return 'Developer';
    }
  }
  if (entity.kind === 'character') {
    const titleNorm = normalizeEntityName(g.title);
    const gfNorm = normalizeEntityName(g.franchise || '');
    if (
      aliases.some((a) => a.length >= 4 && (titleNorm.includes(a) || gfNorm.includes(a))) ||
      (franchiseNorm && franchiseNorm.length >= 4 && (titleNorm.includes(franchiseNorm) || gfNorm.includes(franchiseNorm)))
    ) {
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
  const meta = getCanonicalCharacterMeta(entity);
  const franchiseNorm = meta?.franchiseQuery ? normalizeEntityName(meta.franchiseQuery) : undefined;
  const results: LocalEntityWorkMatch[] = [];

  for (const id of state.showOrder) {
    const s = state.shows[id];
    const p = state.showProgress[id];
    if (!s || !p?.bookmarked) continue;
    const roleNote = showMatchesEntity(s, entity, aliases, franchiseNorm);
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
    const roleNote = movieMatchesEntity(m, entity, aliases, franchiseNorm);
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
    const roleNote = readMatchesEntity(r, entity, aliases, franchiseNorm);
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
    const roleNote = gameMatchesEntity(g, entity, aliases, franchiseNorm);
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

/** Searches local bookmarked library items and canonical aliases for Characters, Cast, or Creators. */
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

  if (filter === 'all' || filter === 'character') {
    for (const target of CHARACTER_ALIASES) {
      const hitAlias =
        normalizeEntityName(target.displayName).includes(normQ) ||
        target.aliases.some((a) => a.includes(normQ) || normQ === a) ||
        (target.franchiseQuery ? normalizeEntityName(target.franchiseQuery).includes(normQ) : false);
      if (hitAlias) {
        candidates.push(
          createEntityRef({
            kind: 'character',
            name: target.displayName,
            role: target.franchiseQuery || 'Character',
            domainHint: target.originDomain || 'watch',
            ...(target.comicWiki ? { comicWiki: target.comicWiki } : {}),
          })
        );
      }
    }
  }

  for (const id of state.showOrder) {
    const s = state.shows[id];
    if (!s || !state.showProgress[s.id]?.bookmarked) continue;
    for (const c of s.cast || []) {
      if ((filter === 'all' || filter === 'cast') && matchesText(c.actor)) {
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
      if (filter === 'all' || filter === 'character') {
        for (const ch of splitCharacterNames(c.character)) {
          if (matchesText(ch)) {
            candidates.push(
              createEntityRef({
                kind: 'character',
                name: ch,
                role: `${s.title} · ${c.actor}`,
                ...(c.avatarUrl ? { fallbackAvatarUrl: c.avatarUrl } : {}),
                domainHint: 'watch',
                sourceContextTitle: s.title,
              })
            );
          }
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
    for (const c of m.cast || []) {
      if ((filter === 'all' || filter === 'cast') && matchesText(c.actor)) {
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
      if (filter === 'all' || filter === 'character') {
        for (const ch of splitCharacterNames(c.character)) {
          if (matchesText(ch)) {
            candidates.push(
              createEntityRef({
                kind: 'character',
                name: ch,
                role: `${m.title} · ${c.actor}`,
                ...(c.avatarUrl ? { fallbackAvatarUrl: c.avatarUrl } : {}),
                domainHint: 'watch',
                sourceContextTitle: m.title,
              })
            );
          }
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

const BROWSE_CHARACTER_SLUGS = [
  'batman',
  'spider-man',
  'green-lantern',
  'ryu',
  'spock',
  'son-goku',
  'saitama',
  'kratos',
  'geralt-of-rivia',
  'darth-vader',
  'master-chief',
  'monkey-d-luffy',
];

/** Builds curated empty-query browse cards for the Characters, Cast, or Creators Search tabs. */
export function getBrowseEntitiesForScope(
  kind: EntityKind,
  state: CueStoreState
): EntityRef[] {
  if (kind === 'character') {
    const out: EntityRef[] = [];
    for (const slug of BROWSE_CHARACTER_SLUGS) {
      const target = CHARACTER_ALIASES.find((a) => a.slug === slug);
      if (!target) continue;
      out.push(
        createEntityRef({
          kind: 'character',
          name: target.displayName,
          role: target.franchiseQuery || 'Character',
          domainHint: target.originDomain || 'watch',
          ...(target.comicWiki ? { comicWiki: target.comicWiki } : {}),
        })
      );
    }
    for (const id of state.showOrder) {
      const s = state.shows[id];
      if (!s || !state.showProgress[s.id]?.bookmarked) continue;
      for (const c of (s.cast || []).slice(0, 3)) {
        for (const ch of splitCharacterNames(c.character).slice(0, 1)) {
          out.push(
            createEntityRef({
              kind: 'character',
              name: ch,
              role: s.title,
              ...(c.avatarUrl ? { fallbackAvatarUrl: c.avatarUrl } : {}),
              domainHint: 'watch',
              sourceContextTitle: s.title,
            })
          );
        }
      }
      if (out.length >= 24) break;
    }
    return dedupeEntityRefs(out, 16);
  }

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
      .sort((a, b) => b.count - a.count || Number(Boolean(b.ref.avatarUrl)) - Number(Boolean(a.ref.avatarUrl)))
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
