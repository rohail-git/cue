import type { ComicWikiSlug, CueStoreState, EntityRef, MediaDomain } from '../types';
import {
  createEntityRef,
  collectLocalLibraryWorksForEntity,
  dedupeEntityRefs,
  detectComicWikiHint,
  getCanonicalCharacterMeta,
  normalizeEntityName,
  searchLocalLibraryEntities,
} from '../utils/entities';
import { findAnyStoredIdForLiveResult } from '../utils/libraryIdentity';
import { resolveOpenLibraryCoverFromIsbn, type LiveSearchResult } from './mediaApi';
import { resilientFetch as fetch } from '../utils/safeFetch';

export interface EntityWorkItem {
  workKey: string;
  domain: MediaDomain;
  kind: 'show' | 'movie' | 'read' | 'game';
  mediaType: 'tv' | 'anime' | 'movie' | 'novel' | 'manga' | 'comic' | 'game';
  title: string;
  year: number;
  releaseDateIso?: string;
  posterUrl: string;
  roleNote?: string;
  rating?: number;
  inLibrary: boolean;
  libraryId?: string;
  libraryStatus?: string;
  libraryRating?: number;
  liveItem?: LiveSearchResult;
}

export interface EntityProfileResult {
  entity: EntityRef;
  subtitle?: string;
  avatarUrl?: string;
  works: EntityWorkItem[];
}

const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';
const CACHE_TTL_MS = 15 * 60 * 1000;

const creditsCache = new Map<
  string,
  { ts: number; data: { characters: EntityRef[]; creators: EntityRef[] } }
>();
const entityWorksCache = new Map<string, { ts: number; data: EntityProfileResult }>();
const inflightEntityLoads = new Map<string, Promise<EntityProfileResult>>();
const PORTRAIT_CACHE_TTL_MS = 30 * 60 * 1000;
const portraitCache = new Map<string, { ts: number; url: string | null }>();
const inflightPortraitLookups = new Map<string, Promise<string | null>>();
const tvMazeCharCache = new Map<
  string,
  { ts: number; data: Array<{ characterName: string; actorName: string; avatarUrl: string }> }
>();
const inflightTvMazeCharLookups = new Map<
  string,
  Promise<Array<{ characterName: string; actorName: string; avatarUrl: string }>>
>();

/** Fetches dedicated in-costume character portraits from TVMaze for a TV series. */
export async function fetchTvMazeCharacterPortraits(
  showTitle: string,
  tvmazeId?: number
): Promise<Array<{ characterName: string; actorName: string; avatarUrl: string }>> {
  const cleanTitle = showTitle.trim();
  if (!cleanTitle && !tvmazeId) return [];
  const cacheKey = `${tvmazeId || ''}::${cleanTitle.toLowerCase()}`;
  const cached = tvMazeCharCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < PORTRAIT_CACHE_TTL_MS) {
    return cached.data;
  }
  const existing = inflightTvMazeCharLookups.get(cacheKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      const url = tvmazeId
        ? `https://api.tvmaze.com/shows/${tvmazeId}/cast`
        : `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(cleanTitle)}&embed=cast`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
      if (!res.ok) return [];
      const json = (await res.json()) as
        | Array<{
            person?: { name?: string };
            character?: { name?: string; image?: { medium?: string; original?: string } };
          }>
        | {
            _embedded?: {
              cast?: Array<{
                person?: { name?: string };
                character?: { name?: string; image?: { medium?: string; original?: string } };
              }>;
            };
          };
      const rawCast = Array.isArray(json) ? json : json._embedded?.cast || [];
      const out = rawCast
        .map((c) => {
          const img = c.character?.image?.medium || c.character?.image?.original || '';
          const characterName = (c.character?.name || '').trim();
          const actorName = (c.person?.name || '').trim();
          if (!img || !characterName) return null;
          return { characterName, actorName, avatarUrl: img };
        })
        .filter(
          (x): x is { characterName: string; actorName: string; avatarUrl: string } =>
            Boolean(x)
        );
      if (out.length > 0) {
        tvMazeCharCache.set(cacheKey, { ts: Date.now(), data: out });
      }
      return out;
    } catch {
      return [];
    } finally {
      inflightTvMazeCharLookups.delete(cacheKey);
    }
  })();

  inflightTvMazeCharLookups.set(cacheKey, task);
  return task;
}

/** Fetches IGDB characters and mugshots for a given IGDB game id. */
export async function fetchIgdbGameCharacters(igdbId?: number): Promise<EntityRef[]> {
  if (!igdbId || igdbId <= 0) return [];
  try {
    const res = await fetch(`/api/igdb?action=game-characters&igdbId=${igdbId}`, {
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      configured?: boolean;
      items?: Array<{ id: number; name: string; avatarUrl?: string }>;
    };
    if (!data.configured || !Array.isArray(data.items)) return [];
    return data.items
      .filter((c) => Boolean(c.name))
      .map((c) =>
        createEntityRef({
          kind: 'character',
          name: c.name,
          role: 'Game Character',
          ...(c.avatarUrl ? { avatarUrl: c.avatarUrl } : {}),
          domainHint: 'play',
        })
      );
  } catch {
    return [];
  }
}

async function fetchIgdbSearchWorksForCharacter(
  query: string
): Promise<Array<{ live: LiveSearchResult; releaseDateIso?: string; roleNote?: string }>> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  try {
    const res = await fetch(`/api/igdb?action=search&q=${encodeURIComponent(clean)}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      configured?: boolean;
      items?: Array<{
        id: string;
        igdbId: number;
        title: string;
        year: number;
        rating: number;
        posterUrl: string;
        backdropUrl: string;
        overview: string;
        developer: string;
        platforms: string[];
        genres: string[];
        franchise?: string;
      }>;
    };
    if (!data.configured || !Array.isArray(data.items)) return [];
    return data.items.slice(0, 20).map((g) => ({
      live: {
        domain: 'play' as const,
        kind: 'game' as const,
        id: g.id,
        source: 'igdb' as const,
        externalId: g.igdbId,
        igdbId: g.igdbId,
        title: g.title,
        year: g.year,
        mediaType: 'game' as const,
        genres: g.genres,
        rating: g.rating,
        posterUrl: g.posterUrl,
        backdropUrl: g.backdropUrl,
        overview: g.overview,
        director: g.developer,
        platforms: g.platforms,
        ...(g.franchise ? { franchise: g.franchise } : {}),
      },
      releaseDateIso: g.year ? `${g.year}-01-01` : undefined,
      roleNote: 'Game Appearance',
    }));
  } catch {
    return [];
  }
}

const ICONIC_ANIME_SLUGS = new Set([
  'son-goku',
  'vegeta',
  'son-gohan',
  'piccolo',
  'monkey-d-luffy',
  'roronoa-zoro',
  'naruto-uzumaki',
  'sasuke-uchiha',
  'saitama',
  'genos',
  'eren-yeager',
  'levi-ackerman',
  'tanjiro-kamado',
  'yuji-itadori',
  'satoru-gojo',
  'ichigo-kurosaki',
  'guts',
  'thorfinn',
  'denji',
]);

const ICONIC_COMIC_SLUGS = new Set([
  'spider-man',
  'miles-morales',
  'batman',
  'superman',
  'wonder-woman',
  'the-flash',
  'green-lantern',
  'joker',
  'nightwing',
  'iron-man',
  'captain-america',
  'wolverine',
  'daredevil',
  'doctor-doom',
  'invincible',
]);

/** Lazily fetches top 6 Characters & Creators for any Anime or Manga from AniList GraphQL. */
export async function fetchAniListMediaCredits(
  title: string,
  mediaType: 'ANIME' | 'MANGA'
): Promise<{ characters: EntityRef[]; creators: EntityRef[] }> {
  const cleanTitle = title.replace(/\s*\(\d{4}\)\s*$/g, '').trim();
  if (cleanTitle.length < 2) return { characters: [], creators: [] };

  const cacheKey = `anilist::${mediaType}::${cleanTitle.toLowerCase()}`;
  const cached = creditsCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const query = `query ($search: String, $type: MediaType) {
    Media(search: $search, type: $type, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
      id
      title { english romaji }
      characters(sort: [ROLE, RELEVANCE], page: 1, perPage: 6) {
        edges {
          role
          node {
            id
            name { full }
            image { medium large }
          }
        }
      }
      staff(sort: [RELEVANCE], page: 1, perPage: 8) {
        edges {
          role
          node {
            id
            name { full }
            image { medium large }
          }
        }
      }
    }
  }`;

  try {
    const res = await fetch(ANILIST_GRAPHQL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables: { search: cleanTitle, type: mediaType } }),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return { characters: [], creators: [] };
    const json = (await res.json()) as {
      data?: {
        Media?: {
          characters?: {
            edges?: Array<{
              role?: string;
              node?: { id?: number; name?: { full?: string }; image?: { medium?: string; large?: string } };
            }>;
          };
          staff?: {
            edges?: Array<{
              role?: string;
              node?: { id?: number; name?: { full?: string }; image?: { medium?: string; large?: string } };
            }>;
          };
        };
      };
    };

    const media = json.data?.Media;
    const domainHint: MediaDomain = mediaType === 'ANIME' ? 'watch' : 'read';

    const characters: EntityRef[] = (media?.characters?.edges || [])
      .filter((e) => e.node?.name?.full)
      .slice(0, 6)
      .map((e) =>
        createEntityRef({
          kind: 'character',
          name: e.node!.name!.full!,
          role: e.role === 'MAIN' ? 'Main' : 'Supporting',
          avatarUrl: e.node!.image?.medium || e.node!.image?.large || '',
          domainHint,
          sourceContextTitle: cleanTitle,
          anilistId: e.node!.id,
        })
      );

    const creators: EntityRef[] = (media?.staff?.edges || [])
      .filter((e) => e.node?.name?.full)
      .filter((e) =>
        /creator|story|art|director|character\s+design|series\s+composition|script/i.test(
          e.role || ''
        )
      )
      .slice(0, 6)
      .map((e) =>
        createEntityRef({
          kind: 'creator',
          name: e.node!.name!.full!,
          role: e.role || (mediaType === 'ANIME' ? 'Staff' : 'Mangaka'),
          avatarUrl: e.node!.image?.medium || e.node!.image?.large || '',
          domainHint,
          sourceContextTitle: cleanTitle,
          anilistId: e.node!.id,
        })
      );

    const out = {
      characters: dedupeEntityRefs(characters, 6),
      creators: dedupeEntityRefs(creators, 6),
    };
    creditsCache.set(cacheKey, { ts: Date.now(), data: out });
    return out;
  } catch {
    return { characters: [], creators: [] };
  }
}

/** Lazily fetches featured comic characters and writers/artists from Fandom wikis. */
export async function fetchComicMediaCredits(
  wiki: ComicWikiSlug,
  pageTitle: string
): Promise<{ characters: EntityRef[]; creators: EntityRef[] }> {
  if (!pageTitle.trim()) return { characters: [], creators: [] };
  const cacheKey = `comic::${wiki}::${pageTitle.toLowerCase()}`;
  const cached = creditsCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  try {
    const res = await fetch(
      `/api/comic-series?mode=credits&wiki=${encodeURIComponent(wiki)}&pageTitle=${encodeURIComponent(
        pageTitle
      )}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) return { characters: [], creators: [] };
    const data = (await res.json()) as {
      characters?: Array<{ name: string; role?: string; avatarUrl?: string }>;
      creators?: Array<{ name: string; role?: string; avatarUrl?: string }>;
    };
    const characters = dedupeEntityRefs(
      (data.characters || []).map((c) =>
        createEntityRef({
          kind: 'character',
          name: c.name,
          role: c.role || 'Featured',
          ...(c.avatarUrl ? { avatarUrl: c.avatarUrl } : {}),
          domainHint: 'read',
          comicWiki: wiki,
          sourceContextTitle: pageTitle,
        })
      ),
      6
    );
    const creators = dedupeEntityRefs(
      (data.creators || []).map((c) =>
        createEntityRef({
          kind: 'creator',
          name: c.name,
          role: c.role || 'Creator',
          ...(c.avatarUrl ? { avatarUrl: c.avatarUrl } : {}),
          domainHint: 'read',
          comicWiki: wiki,
          sourceContextTitle: pageTitle,
        })
      ),
      6
    );
    const out = { characters, creators };
    creditsCache.set(cacheKey, { ts: Date.now(), data: out });
    return out;
  } catch {
    return { characters: [], creators: [] };
  }
}

async function fetchTmdbPersonWorks(entity: EntityRef): Promise<{
  avatarUrl?: string;
  subtitle?: string;
  works: Array<{ live: LiveSearchResult; releaseDateIso?: string; roleNote?: string }>;
}> {
  const qs = new URLSearchParams({ action: 'person' });
  if (entity.tmdbPersonId) qs.set('id', String(entity.tmdbPersonId));
  qs.set('q', entity.name);

  try {
    const res = await fetch(`/api/tmdb?${qs.toString()}`, {
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return { works: [] };
    const data = (await res.json()) as {
      configured?: boolean;
      person?: { name?: string; department?: string; avatarUrl?: string } | null;
      items?: Array<{
        id: string;
        kind: 'movie' | 'show';
        externalId: number;
        title: string;
        releaseDate: string;
        year: number;
        posterUrl: string;
        backdropUrl: string;
        overview: string;
        rating: number;
        roleLabel: string;
        mediaType: 'movie' | 'tv' | 'anime';
      }>;
    };
    if (!data.configured) return { works: [] };

    const works = (data.items || []).map((it) => {
      const live: LiveSearchResult = {
        domain: 'watch',
        kind: it.kind,
        id: it.id,
        source: 'tmdb',
        externalId: it.externalId,
        title: it.title,
        subtitle: it.roleLabel || undefined,
        year: it.year || new Date().getUTCFullYear(),
        mediaType: it.mediaType,
        genres: it.mediaType === 'anime' ? ['Anime'] : it.kind === 'movie' ? ['Movie'] : ['Series'],
        rating: it.rating || 0,
        posterUrl: it.posterUrl,
        backdropUrl: it.backdropUrl,
        overview: it.overview,
      };
      return {
        live,
        releaseDateIso: it.releaseDate || (it.year ? `${it.year}-01-01` : undefined),
        roleNote: it.roleLabel || undefined,
      };
    });
    return {
      avatarUrl: data.person?.avatarUrl || undefined,
      subtitle: data.person?.department || undefined,
      works,
    };
  } catch {
    return { works: [] };
  }
}

async function fetchAniListEntityWorks(entity: EntityRef): Promise<{
  avatarUrl?: string;
  subtitle?: string;
  works: Array<{ live: LiveSearchResult; releaseDateIso?: string; roleNote?: string }>;
}> {
  const isChar = entity.kind === 'character';
  const varDecl = entity.anilistId ? '$id: Int' : '$search: String';
  const gql = isChar
    ? `query (${varDecl}) {
        Character(${entity.anilistId ? 'id: $id' : 'search: $search'}) {
          id
          name { full }
          image { large medium }
          media(sort: START_DATE_DESC, page: 1, perPage: 25) {
            edges {
              characterRole
              node {
                id
                type
                format
                isAdult
                title { english romaji }
                startDate { year month day }
                chapters
                episodes
                averageScore
                genres
                description(asHtml: false)
                coverImage { large medium }
                bannerImage
              }
            }
          }
        }
      }`
    : `query (${varDecl}) {
        Staff(${entity.anilistId ? 'id: $id' : 'search: $search'}) {
          id
          name { full }
          image { large medium }
          primaryOccupations
          staffMedia(sort: START_DATE_DESC, page: 1, perPage: 25) {
            edges {
              staffRole
              node {
                id
                type
                format
                isAdult
                title { english romaji }
                startDate { year month day }
                chapters
                episodes
                averageScore
                genres
                description(asHtml: false)
                coverImage { large medium }
                bannerImage
              }
            }
          }
        }
      }`;

  try {
    const res = await fetch(ANILIST_GRAPHQL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: gql,
        variables: entity.anilistId ? { id: entity.anilistId } : { search: entity.name },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { works: [] };
    const json = (await res.json()) as {
      data?: {
        Character?: {
          image?: { large?: string; medium?: string };
          media?: { edges?: Array<{ characterRole?: string; node?: AniListNode }> };
        };
        Staff?: {
          image?: { large?: string; medium?: string };
          primaryOccupations?: string[];
          staffMedia?: { edges?: Array<{ staffRole?: string; node?: AniListNode }> };
        };
      };
    };

    interface AniListNode {
      id: number;
      type: 'ANIME' | 'MANGA';
      format?: string;
      isAdult?: boolean;
      title?: { english?: string; romaji?: string };
      startDate?: { year?: number; month?: number; day?: number };
      chapters?: number;
      episodes?: number;
      averageScore?: number;
      genres?: string[];
      description?: string;
      coverImage?: { large?: string; medium?: string };
      bannerImage?: string;
    }

    const holder = isChar ? json.data?.Character : json.data?.Staff;
    const edges = isChar
      ? json.data?.Character?.media?.edges || []
      : json.data?.Staff?.staffMedia?.edges || [];

    const works: Array<{ live: LiveSearchResult; releaseDateIso?: string; roleNote?: string }> = [];
    for (const edge of edges) {
      const m = edge.node;
      if (!m || m.isAdult) continue;
      const title = (m.title?.english || m.title?.romaji || '').trim();
      if (!title) continue;
      const isAnime = m.type === 'ANIME';
      const isMovieAnime = isAnime && m.format === 'MOVIE';
      const y = m.startDate?.year || 0;
      const mo = m.startDate?.month ? String(m.startDate.month).padStart(2, '0') : '01';
      const dy = m.startDate?.day ? String(m.startDate.day).padStart(2, '0') : '01';
      const releaseDateIso = y ? `${y}-${mo}-${dy}` : undefined;
      const poster = m.coverImage?.large || m.coverImage?.medium || '';
      const roleNote = isChar
        ? (edge as { characterRole?: string }).characterRole === 'MAIN'
          ? 'Main Character'
          : 'Supporting'
        : (edge as { staffRole?: string }).staffRole || 'Staff';

      const live: LiveSearchResult = {
        domain: isAnime ? 'watch' : 'read',
        kind: isMovieAnime ? 'movie' : isAnime ? 'show' : 'read',
        id: isAnime ? `anilist-anime-${m.id}` : `anilist-manga-${m.id}`,
        source: 'anilist',
        externalId: m.id,
        title,
        year: y || new Date().getUTCFullYear(),
        mediaType: isMovieAnime ? 'movie' : isAnime ? 'anime' : 'manga',
        genres: (m.genres || []).slice(0, 3),
        rating: m.averageScore ? Number((m.averageScore / 20).toFixed(1)) : 4.2,
        posterUrl: poster,
        backdropUrl: m.bannerImage || poster,
        overview: (m.description || '').replace(/<[^>]+>/g, '').trim(),
        totalUnits: isAnime ? m.episodes || 12 : m.chapters || 60,
        totalUnitsEstimated: isAnime ? !m.episodes : !m.chapters,
      };
      works.push({ live, releaseDateIso, roleNote });
    }

    return {
      avatarUrl: holder?.image?.large || holder?.image?.medium || undefined,
      subtitle: !isChar
        ? json.data?.Staff?.primaryOccupations?.slice(0, 2).join(' · ')
        : undefined,
      works,
    };
  } catch {
    return { works: [] };
  }
}

async function fetchIgdbCompanyWorks(companyName: string): Promise<{
  avatarUrl?: string;
  works: Array<{ live: LiveSearchResult; releaseDateIso?: string; roleNote?: string }>;
}> {
  try {
    const res = await fetch(
      `/api/igdb?action=company&q=${encodeURIComponent(companyName)}`,
      { signal: AbortSignal.timeout(15000) }
    );
    if (!res.ok) return { works: [] };
    const data = (await res.json()) as {
      configured?: boolean;
      company?: { name?: string; logoUrl?: string } | null;
      items?: Array<{
        id: string;
        igdbId: number;
        title: string;
        year: number;
        rating: number;
        posterUrl: string;
        backdropUrl: string;
        overview: string;
        developer: string;
        platforms: string[];
        genres: string[];
      }>;
    };
    if (!data.configured) return { works: [] };

    const works = (data.items || []).map((g) => ({
      live: {
        domain: 'play' as const,
        kind: 'game' as const,
        id: g.id,
        source: 'igdb' as const,
        externalId: g.igdbId,
        igdbId: g.igdbId,
        title: g.title,
        year: g.year,
        mediaType: 'game' as const,
        genres: g.genres,
        rating: g.rating,
        posterUrl: g.posterUrl,
        backdropUrl: g.backdropUrl,
        overview: g.overview,
        director: g.developer,
        platforms: g.platforms,
      },
      releaseDateIso: g.year ? `${g.year}-01-01` : undefined,
      roleNote: g.developer || 'Developer',
    }));

    return {
      avatarUrl: data.company?.logoUrl || undefined,
      works,
    };
  } catch {
    return { works: [] };
  }
}

async function fetchComicEntityWorks(
  kind: 'character' | 'creator',
  query: string
): Promise<Array<{ live: LiveSearchResult; releaseDateIso?: string; roleNote?: string }>> {
  try {
    const res = await fetch(
      `/api/comic-series?mode=entity&kind=${kind}&q=${encodeURIComponent(query)}`,
      { signal: AbortSignal.timeout(9000) }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      items?: Array<{
        id: string;
        wiki: ComicWikiSlug;
        volTitle: string;
        title: string;
        publisher: string;
        startYear: number;
        runLabel: string;
        issueCount: number;
        coverUrl: string;
        creator: string;
        genres: string[];
        overview: string;
        comicKind?: 'series' | 'collection';
      }>;
    };

    return (data.items || []).map((c) => ({
      live: {
        domain: 'read',
        kind: 'read',
        id: c.id,
        source: 'comicseries',
        externalId: c.volTitle,
        title: c.title,
        subtitle: [c.runLabel, c.publisher].filter(Boolean).join(' · '),
        year: c.startYear,
        mediaType: 'comic',
        comicKind: c.comicKind || 'series',
        comicRunLabel: c.runLabel,
        comicPublisher: c.publisher,
        comicSeriesWiki: c.wiki,
        comicSeriesVolTitle: c.volTitle,
        genres: c.genres,
        rating: 4.4,
        posterUrl: c.coverUrl,
        backdropUrl: c.coverUrl,
        overview: c.overview,
        director: c.creator,
        totalUnits: c.issueCount,
      },
      releaseDateIso: c.startYear ? `${c.startYear}-01-01` : undefined,
      roleNote: kind === 'creator' ? c.creator || 'Creator' : c.runLabel || 'Featured',
    }));
  } catch {
    return [];
  }
}

async function fetchBookAuthorWorks(
  authorName: string
): Promise<Array<{ live: LiveSearchResult; releaseDateIso?: string; roleNote?: string }>> {
  const out: Array<{ live: LiveSearchResult; releaseDateIso?: string; roleNote?: string }> = [];
  const fields = 'key,title,author_name,first_publish_year,cover_i,isbn,publisher,number_of_pages_median';
  try {
    const [olRes, appleRes] = await Promise.allSettled([
      fetch(
        `https://openlibrary.org/search.json?author=${encodeURIComponent(
          authorName
        )}&sort=new&limit=15&fields=${fields}`,
        { signal: AbortSignal.timeout(7000) }
      ),
      fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(
          authorName
        )}&media=ebook&attribute=authorTerm&limit=15&country=us`,
        { signal: AbortSignal.timeout(6000) }
      ),
    ]);

    if (appleRes.status === 'fulfilled' && appleRes.value.ok) {
      const json = (await appleRes.value.json()) as {
        results?: Array<{
          trackId?: number;
          trackName?: string;
          artistName?: string;
          releaseDate?: string;
          artworkUrl100?: string;
          description?: string;
          genres?: string[];
          averageUserRating?: number;
        }>;
      };
      for (const r of json.results || []) {
        if (!r.trackId || !r.trackName) continue;
        if (
          r.artistName &&
          normalizeEntityName(r.artistName) !== normalizeEntityName(authorName) &&
          !normalizeEntityName(r.artistName).includes(normalizeEntityName(authorName))
        ) {
          continue;
        }
        const cover = (r.artworkUrl100 || '').replace(/100x100bb/i, '600x900bb');
        const y = r.releaseDate ? Number(r.releaseDate.slice(0, 4)) || 0 : 0;
        out.push({
          live: {
            domain: 'read',
            kind: 'read',
            id: `apple-book-${r.trackId}`,
            source: 'openlibrary',
            externalId: `apple-${r.trackId}`,
            title: r.trackName,
            year: y || new Date().getUTCFullYear(),
            mediaType: 'novel',
            genres: (r.genres || ['Fiction']).slice(0, 3),
            rating: r.averageUserRating ? Number(r.averageUserRating.toFixed(1)) : 4.2,
            posterUrl: cover,
            backdropUrl: cover,
            overview: (r.description || '').replace(/<[^>]+>/g, '').trim(),
            director: r.artistName || authorName,
            totalUnits: 24,
            totalUnitsEstimated: true,
          },
          releaseDateIso: r.releaseDate ? r.releaseDate.slice(0, 10) : y ? `${y}-01-01` : undefined,
          roleNote: 'Author',
        });
      }
    }

    if (olRes.status === 'fulfilled' && olRes.value.ok) {
      const json = (await olRes.value.json()) as {
        docs?: Array<{
          key?: string;
          title?: string;
          author_name?: string[];
          first_publish_year?: number;
          cover_i?: number;
          isbn?: string[];
          number_of_pages_median?: number;
        }>;
      };
      for (const d of json.docs || []) {
        if (!d.key || !d.title) continue;
        const poster = resolveOpenLibraryCoverFromIsbn(d.isbn, d.cover_i) || '';
        if (!poster) continue;
        const y = d.first_publish_year || 0;
        const cleanIsbn = (d.isbn || []).find((i) => /^97[89]\d{10}$/.test(i.replace(/[^0-9]/g, '')));
        out.push({
          live: {
            domain: 'read',
            kind: 'read',
            id: `ol-${d.key.replace('/works/', '')}`,
            source: 'openlibrary',
            externalId: d.key,
            title: d.title,
            year: y || new Date().getUTCFullYear(),
            mediaType: 'novel',
            genres: ['Fiction'],
            rating: 4.1,
            posterUrl: poster,
            backdropUrl: poster,
            overview: `${d.title} by ${d.author_name?.[0] || authorName}.`,
            director: d.author_name?.[0] || authorName,
            totalUnits: d.number_of_pages_median
              ? Math.max(8, Math.min(80, Math.round(d.number_of_pages_median / 14)))
              : 24,
            totalUnitsEstimated: !d.number_of_pages_median,
            ...(cleanIsbn ? { isbn: cleanIsbn } : {}),
          },
          releaseDateIso: y ? `${y}-01-01` : undefined,
          roleNote: 'Author',
        });
      }
    }
  } catch {
    // ignore partial failures
  }
  return out;
}

async function fetchTmdbSearchWorksForCharacter(
  query: string
): Promise<Array<{ live: LiveSearchResult; releaseDateIso?: string; roleNote?: string }>> {
  try {
    const res = await fetch(`/api/tmdb?action=search&q=${encodeURIComponent(query)}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      configured?: boolean;
      results?: Array<{
        id: number;
        media_type: 'movie' | 'tv';
        title?: string;
        name?: string;
        poster_path?: string;
        backdrop_path?: string;
        overview?: string;
        release_date?: string;
        first_air_date?: string;
        vote_average?: number;
        genre_ids?: number[];
        original_language?: string;
      }>;
    };
    if (!data.configured) return [];

    return (data.results || [])
      .filter((r) => (r.media_type === 'movie' || r.media_type === 'tv') && r.poster_path)
      .slice(0, 15)
      .map((r) => {
        const isMovie = r.media_type === 'movie';
        const rel = isMovie ? r.release_date || '' : r.first_air_date || '';
        const y = rel ? Number(rel.slice(0, 4)) || 0 : 0;
        const poster = `https://image.tmdb.org/t/p/w500${r.poster_path}`;
        const isJaAnime = !isMovie && (r.genre_ids || []).includes(16) && r.original_language === 'ja';
        return {
          live: {
            domain: 'watch',
            kind: isMovie ? 'movie' : 'show',
            id: isMovie ? `tmdb-movie-${r.id}` : `tmdb-tv-${r.id}`,
            source: 'tmdb',
            externalId: r.id,
            title: (isMovie ? r.title : r.name) || '',
            year: y || new Date().getUTCFullYear(),
            mediaType: isJaAnime ? 'anime' : isMovie ? 'movie' : 'tv',
            genres: [isJaAnime ? 'Anime' : isMovie ? 'Movie' : 'Series'],
            rating: r.vote_average ? Number(r.vote_average.toFixed(1)) : 0,
            posterUrl: poster,
            backdropUrl: r.backdrop_path
              ? `https://image.tmdb.org/t/p/w1280${r.backdrop_path}`
              : poster,
            overview: r.overview || '',
          },
          releaseDateIso: rel || (y ? `${y}-01-01` : undefined),
          roleNote: 'Screen Appearance',
        };
      });
  } catch {
    return [];
  }
}

/** Resolves an entity's profile + canonicalized, library-linked chronological works (Newest -> Oldest). */
export async function fetchEntityProfileAndWorks(
  entity: EntityRef,
  state: CueStoreState
): Promise<EntityProfileResult> {
  const slug = entity.canonicalId.split(':')[1] || '';
  const localMatches = collectLocalLibraryWorksForEntity(entity, state);

  const cacheKey = `${entity.canonicalId}::${entity.tmdbPersonId || ''}::${entity.anilistId || ''}::${entity.igdbCompanyName || ''}`;
  const cached = entityWorksCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    // Re-reconcile inLibrary status cleanly against current state
    return reconcileWorksWithLibrary(cached.data, localMatches, state);
  }

  const existingInflight = inflightEntityLoads.get(cacheKey);
  if (existingInflight) {
    const res = await existingInflight;
    return reconcileWorksWithLibrary(res, localMatches, state);
  }

  const loadPromise = (async (): Promise<EntityProfileResult> => {
    let avatarUrl = entity.avatarUrl;
    let subtitle = entity.role;
    const rawLiveEntries: Array<{
      live: LiveSearchResult;
      releaseDateIso?: string;
      roleNote?: string;
    }> = [];

  const isAnimeSlug = ICONIC_ANIME_SLUGS.has(slug);
  const isComicSlug = ICONIC_COMIC_SLUGS.has(slug);
  const charMeta = entity.kind === 'character' ? getCanonicalCharacterMeta(entity) : undefined;
  let canonicalIconicAvatar: string | undefined;
  let superHeroAvatar: string | undefined;
  let fandomCharAvatar: string | undefined;
  let aniListAvatar: string | undefined;

  const inferredComicWiki =
    entity.comicWiki || charMeta?.comicWiki || detectComicWikiHint(entity.sourceContextTitle);

  const tasks: Array<Promise<void>> = [];

  if (entity.kind === 'cast') {
    tasks.push(
      fetchTmdbPersonWorks(entity).then((res) => {
        if (res.avatarUrl && !avatarUrl) avatarUrl = res.avatarUrl;
        if (res.subtitle && !subtitle) subtitle = res.subtitle;
        rawLiveEntries.push(...res.works);
      })
    );
  } else if (entity.kind === 'creator') {
    if (entity.domainHint === 'play' || entity.igdbCompanyName) {
      tasks.push(
        fetchIgdbCompanyWorks(entity.igdbCompanyName || entity.name).then((res) => {
          if (res.avatarUrl && !avatarUrl) avatarUrl = res.avatarUrl;
          rawLiveEntries.push(...res.works);
        })
      );
    } else if (entity.domainHint === 'watch') {
      if (entity.anilistId) {
        tasks.push(
          fetchAniListEntityWorks(entity).then((res) => {
            if (res.avatarUrl && !avatarUrl) avatarUrl = res.avatarUrl;
            if (res.subtitle && !subtitle) subtitle = res.subtitle;
            rawLiveEntries.push(...res.works);
          })
        );
      } else {
        tasks.push(
          fetchTmdbPersonWorks(entity).then((res) => {
            if (res.avatarUrl && !avatarUrl) avatarUrl = res.avatarUrl;
            if (res.subtitle && !subtitle) subtitle = res.subtitle;
            rawLiveEntries.push(...res.works);
          })
        );
      }
    } else {
      // Read creator: manga staff vs comic writer/artist vs novel author
      if (entity.anilistId || /mangaka/i.test(entity.role || '')) {
        tasks.push(
          fetchAniListEntityWorks(entity).then((res) => {
            if (res.avatarUrl && !avatarUrl) avatarUrl = res.avatarUrl;
            if (res.subtitle && !subtitle) subtitle = res.subtitle;
            rawLiveEntries.push(...res.works);
          })
        );
      }
      if (entity.comicWiki || /writer|artist|penciller|creator/i.test(entity.role || '')) {
        tasks.push(
          fetchComicEntityWorks('creator', entity.name).then((items) => {
            rawLiveEntries.push(...items);
          })
        );
      }
      if (!entity.anilistId) {
        tasks.push(
          fetchBookAuthorWorks(entity.name).then((items) => {
            rawLiveEntries.push(...items);
          })
        );
      }
    }
  } else {
    // Character: resolve prominent canonical face + cross-media works across Watch, Read, and Play
    const soloQuery = entity.portraitQuery || charMeta?.wikiTitle || entity.name;
    if (inferredComicWiki || charMeta?.originDomain === 'read' || isComicSlug) {
      tasks.push(
        loadSuperheroPortraitMap().then((map) => {
          const hit = lookupSuperheroPortrait(map, [
            entity.portraitQuery,
            entity.name,
            charMeta?.wikiTitle,
          ]);
          if (hit) superHeroAvatar = hit;
        })
      );
      if (inferredComicWiki) {
        tasks.push(
          fetchComicFandomCharacterPortraits([soloQuery], inferredComicWiki).then((m) => {
            const hit = m[soloQuery.toLowerCase()];
            if (hit) fandomCharAvatar = hit;
          })
        );
      }
    }
    if (charMeta?.wikiTitle) {
      tasks.push(
        fetchWikipediaBatchPortraits([charMeta.wikiTitle]).then((m) => {
          const hit = m.get(charMeta.wikiTitle!.toLowerCase());
          if (hit) canonicalIconicAvatar = hit;
        })
      );
    }
    if (
      entity.anilistId ||
      isAnimeSlug ||
      charMeta?.franchiseQuery === 'Street Fighter' ||
      /main|supporting/i.test(entity.role || '')
    ) {
      tasks.push(
        fetchAniListEntityWorks(entity).then((res) => {
          if (res.avatarUrl) aniListAvatar = res.avatarUrl;
          rawLiveEntries.push(...res.works);
        })
      );
    }
    if (entity.comicWiki || charMeta?.comicWiki || isComicSlug) {
      tasks.push(
        fetchComicEntityWorks('character', entity.name).then((items) => {
          rawLiveEntries.push(...items);
        })
      );
    }
    if (
      Boolean(charMeta?.franchiseQuery) ||
      isComicSlug ||
      (!entity.anilistId && !isAnimeSlug && entity.domainHint === 'watch')
    ) {
      tasks.push(
        fetchTmdbSearchWorksForCharacter(charMeta?.franchiseQuery || entity.name).then((items) => {
          rawLiveEntries.push(...items);
        })
      );
    }
    if (
      charMeta?.originDomain === 'play' ||
      Boolean(charMeta?.franchiseQuery) ||
      isComicSlug ||
      entity.domainHint === 'play'
    ) {
      tasks.push(
        fetchIgdbSearchWorksForCharacter(charMeta?.franchiseQuery || entity.name).then((items) => {
          rawLiveEntries.push(...items);
        })
      );
    }
    if (!subtitle && charMeta?.franchiseQuery) {
      subtitle = charMeta.franchiseQuery;
    }
  }

    await Promise.allSettled(tasks);

    // Choose prominent canonical face by origin medium (never letting actor fallback beat true character art)
    let resolvedAvatar = avatarUrl;
    if (entity.kind === 'character') {
      if (charMeta?.originDomain === 'read' && (entity.anilistId || isAnimeSlug)) {
        resolvedAvatar = aniListAvatar || canonicalIconicAvatar || entity.avatarUrl || entity.fallbackAvatarUrl;
      } else if (inferredComicWiki || superHeroAvatar || isComicSlug) {
        resolvedAvatar =
          superHeroAvatar ||
          fandomCharAvatar ||
          entity.avatarUrl ||
          canonicalIconicAvatar ||
          aniListAvatar ||
          entity.fallbackAvatarUrl;
      } else {
        resolvedAvatar =
          canonicalIconicAvatar ||
          entity.avatarUrl ||
          aniListAvatar ||
          entity.fallbackAvatarUrl;
      }
    }

    const baseResult: EntityProfileResult = {
      entity,
      avatarUrl: resolvedAvatar,
      subtitle,
      works: rawLiveEntries.map((e) => ({
        workKey: canonicalLiveWorkKey(e.live),
        domain: e.live.domain,
        kind: e.live.kind,
        mediaType: e.live.mediaType,
        title: e.live.title,
        year: e.live.year,
        releaseDateIso: e.releaseDateIso,
        posterUrl: e.live.posterUrl,
        roleNote: e.roleNote,
        rating: e.live.rating || undefined,
        inLibrary: false,
        liveItem: e.live,
      })),
    };

    if (rawLiveEntries.length > 0) {
      entityWorksCache.set(cacheKey, { ts: Date.now(), data: baseResult });
    }
    return baseResult;
  })();

  inflightEntityLoads.set(cacheKey, loadPromise);
  try {
    const resolved = await loadPromise;
    return reconcileWorksWithLibrary(resolved, localMatches, state);
  } finally {
    if (inflightEntityLoads.get(cacheKey) === loadPromise) {
      inflightEntityLoads.delete(cacheKey);
    }
  }
}

function canonicalLiveWorkKey(live: LiveSearchResult): string {
  if (live.source === 'tmdb') return `tmdb:${live.kind}:${live.externalId}`;
  if (live.source === 'anilist') return `anilist:${live.kind}:${live.externalId}`;
  if (live.igdbId) return `igdb:${live.igdbId}`;
  if (live.isbn) return `isbn:${live.isbn}`;
  if (live.comicSeriesWiki && live.comicSeriesVolTitle) {
    return `comic:${live.comicSeriesWiki}:${live.comicSeriesVolTitle.toLowerCase()}`;
  }
  return `${live.domain}:${live.kind}:${normalizeEntityName(live.title)}:${live.year || 'x'}`;
}

function reconcileWorksWithLibrary(
  base: EntityProfileResult,
  localMatches: ReturnType<typeof collectLocalLibraryWorksForEntity>,
  state: CueStoreState
): EntityProfileResult {
  const byKey = new Map<string, EntityWorkItem>();

  const getStatusForId = (kind: EntityWorkItem['kind'], id: string) => {
    if (kind === 'show') {
      const p = state.showProgress[id];
      return { status: p?.status, rating: p?.rating };
    }
    if (kind === 'movie') {
      const p = state.movieProgress[id];
      return { status: p?.status, rating: p?.rating };
    }
    if (kind === 'read') {
      const p = state.readProgress[id];
      return { status: p?.status, rating: p?.rating };
    }
    const p = state.gameProgress[id];
    return { status: p?.status, rating: p?.rating };
  };

  for (const lm of localMatches) {
    const key = `lib:${lm.kind}:${lm.id}`;
    byKey.set(key, {
      workKey: key,
      domain: lm.domain,
      kind: lm.kind,
      mediaType: lm.mediaType,
      title: lm.title,
      year: lm.year,
      releaseDateIso: lm.year ? `${lm.year}-01-01` : undefined,
      posterUrl: lm.posterUrl,
      roleNote: lm.roleNote,
      inLibrary: true,
      libraryId: lm.id,
      libraryStatus: lm.libraryStatus,
      libraryRating: lm.libraryRating,
    });
  }

  for (const w of base.works) {
    const matchedId = w.liveItem ? findAnyStoredIdForLiveResult(state, w.liveItem) : w.libraryId;
    const isBookmarked = matchedId
      ? w.kind === 'show'
        ? Boolean(state.showProgress[matchedId]?.bookmarked)
        : w.kind === 'movie'
          ? Boolean(state.movieProgress[matchedId])
          : w.kind === 'read'
            ? Boolean(state.readProgress[matchedId]?.bookmarked)
            : Boolean(state.gameProgress[matchedId]?.bookmarked)
      : false;

    const dedupeKey = matchedId && isBookmarked ? `lib:${w.kind}:${matchedId}` : w.workKey;
    const existing = byKey.get(dedupeKey);
    const libMeta = matchedId ? getStatusForId(w.kind, matchedId) : undefined;

    if (existing) {
      byKey.set(dedupeKey, {
        ...existing,
        posterUrl: existing.posterUrl || w.posterUrl,
        releaseDateIso: w.releaseDateIso || existing.releaseDateIso,
        year: existing.year || w.year,
        roleNote: existing.roleNote || w.roleNote,
        rating: existing.rating || w.rating,
        liveItem: existing.liveItem || w.liveItem,
        inLibrary: existing.inLibrary || isBookmarked,
        libraryId: existing.libraryId || (isBookmarked ? matchedId : undefined),
        libraryStatus: existing.libraryStatus || libMeta?.status,
        libraryRating: existing.libraryRating ?? libMeta?.rating,
      });
      continue;
    }

    // Secondary fuzzy collapse by domain + normalized title + close year so Apple Books & Open Library don't duplicate
    const fuzzKey = Array.from(byKey.values()).find(
      (ex) =>
        ex.domain === w.domain &&
        ex.kind === w.kind &&
        normalizeEntityName(ex.title) === normalizeEntityName(w.title) &&
        (!ex.year || !w.year || Math.abs(ex.year - w.year) <= 1)
    )?.workKey;

    if (fuzzKey) {
      const prev = byKey.get(fuzzKey)!;
      byKey.set(fuzzKey, {
        ...prev,
        posterUrl: prev.posterUrl || w.posterUrl,
        releaseDateIso: prev.releaseDateIso || w.releaseDateIso,
        roleNote: prev.roleNote || w.roleNote,
        liveItem: prev.liveItem || w.liveItem,
      });
      continue;
    }

    byKey.set(dedupeKey, {
      ...w,
      inLibrary: isBookmarked,
      libraryId: isBookmarked ? matchedId : undefined,
      libraryStatus: isBookmarked ? libMeta?.status : undefined,
      libraryRating: isBookmarked ? libMeta?.rating : undefined,
    });
  }

  const works = Array.from(byKey.values()).sort((a, b) => {
    const yA = a.releaseDateIso || (a.year ? `${a.year}-01-01` : '0000-00-00');
    const yB = b.releaseDateIso || (b.year ? `${b.year}-01-01` : '0000-00-00');
    if (yB !== yA) return yB.localeCompare(yA);
    return (b.inLibrary ? 1 : 0) - (a.inLibrary ? 1 : 0);
  });

  return {
    entity: base.entity,
    avatarUrl: base.avatarUrl,
    subtitle: base.subtitle,
    works,
  };
}

const BAD_PORTRAIT_RE =
  /(\.svg(?:\?|$)|Disambig|Commons-logo|Flag_of_|Question_book|Wiki_letter|Symbol_|No_image|Placeholder)/i;

function isUsablePortraitUrl(url?: string): url is string {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  return !BAD_PORTRAIT_RE.test(url);
}

function doesWikiTitleMatchEntity(pageTitle: string, entityName: string): boolean {
  const normPage = normalizeEntityName(pageTitle);
  const normEnt = normalizeEntityName(entityName);
  if (!normPage || !normEnt) return false;
  if (normPage === normEnt || normPage.includes(normEnt) || normEnt.includes(normPage)) {
    return true;
  }
  const entTokens = normEnt.split(/\s+/).filter(Boolean);
  const lastToken = entTokens[entTokens.length - 1] || '';
  return lastToken.length >= 3 && normPage.split(/\s+/).includes(lastToken);
}

function getWikipediaDomainHint(entity: EntityRef): string {
  if (entity.kind === 'character') {
    const contextBase = entity.sourceContextTitle
      ? entity.sourceContextTitle.replace(/[:(\-].*$/, '').trim()
      : '';
    return contextBase ? `${contextBase} character` : 'character';
  }
  if (entity.comicWiki || /writer|artist|penciller|creator/i.test(entity.role || '')) {
    return 'comics';
  }
  if (entity.domainHint === 'read') return 'author';
  if (/director/i.test(entity.role || '')) return 'director';
  return 'creator';
}

async function fetchWikipediaBatchPortraits(
  names: string[]
): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (names.length === 0) return found;

  for (let i = 0; i < names.length; i += 12) {
    const chunk = names.slice(i, i + 12);
    try {
      const res = await fetch(
        `https://en.wikipedia.org/w/api.php?origin=*&action=query&prop=pageimages&piprop=thumbnail&pilicense=any&pithumbsize=320&redirects=1&format=json&titles=${encodeURIComponent(
          chunk.join('|')
        )}`,
        { signal: AbortSignal.timeout(5500) }
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        query?: {
          normalized?: Array<{ from: string; to: string }>;
          redirects?: Array<{ from: string; to: string }>;
          pages?: Record<
            string,
            { title?: string; thumbnail?: { source?: string }; missing?: unknown }
          >;
        };
      };
      const q = json.query;
      const normMap = new Map<string, string>();
      for (const n of q?.normalized || []) normMap.set(n.from, n.to);
      const redirMap = new Map<string, string>();
      for (const r of q?.redirects || []) redirMap.set(r.from, r.to);

      const thumbByTitle = new Map<string, string>();
      for (const p of Object.values(q?.pages || {})) {
        if (p.missing !== undefined || !p.title) continue;
        const src = p.thumbnail?.source;
        if (isUsablePortraitUrl(src)) {
          thumbByTitle.set(p.title.toLowerCase(), src);
        }
      }

      for (const rawName of chunk) {
        const afterNorm = normMap.get(rawName) || rawName;
        const finalTitle = redirMap.get(afterNorm) || afterNorm;
        const hit =
          thumbByTitle.get(finalTitle.toLowerCase()) ||
          thumbByTitle.get(rawName.toLowerCase());
        if (hit) {
          found.set(rawName.toLowerCase(), hit);
        }
      }
    } catch {
      // Continue remaining chunks / sources cleanly
    }
  }
  return found;
}

async function fetchWikipediaSearchPortrait(entity: EntityRef): Promise<string | null> {
  try {
    const query = `${entity.name} ${getWikipediaDomainHint(entity)}`;
    const res = await fetch(
      `https://en.wikipedia.org/w/api.php?origin=*&action=query&generator=search&gsrsearch=${encodeURIComponent(
        query
      )}&gsrlimit=2&prop=pageimages&piprop=thumbnail&pilicense=any&pithumbsize=320&format=json`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          { index?: number; title?: string; thumbnail?: { source?: string } }
        >;
      };
    };
    const pages = Object.values(json.query?.pages || {}).sort(
      (a, b) => (a.index ?? 99) - (b.index ?? 99)
    );
    for (const p of pages) {
      if (!p.title || !isUsablePortraitUrl(p.thumbnail?.source)) continue;
      if (doesWikiTitleMatchEntity(p.title, entity.name)) {
        return p.thumbnail.source;
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchTmdbPersonPortrait(entity: EntityRef): Promise<string | null> {
  try {
    const qs = new URLSearchParams({ action: 'person' });
    if (entity.tmdbPersonId) qs.set('id', String(entity.tmdbPersonId));
    qs.set('q', entity.name);
    const res = await fetch(`/api/tmdb?${qs.toString()}`, {
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      configured?: boolean;
      person?: { avatarUrl?: string } | null;
    };
    const url = data.person?.avatarUrl;
    return isUsablePortraitUrl(url) ? url : null;
  } catch {
    return null;
  }
}

async function fetchIgdbCompanyLogoPortrait(companyName: string): Promise<string | null> {
  try {
    const res = await fetch(
      `/api/igdb?action=company&q=${encodeURIComponent(companyName)}`,
      { signal: AbortSignal.timeout(7000) }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      configured?: boolean;
      company?: { logoUrl?: string } | null;
    };
    const url = data.company?.logoUrl;
    return isUsablePortraitUrl(url) ? url : null;
  } catch {
    return null;
  }
}

const PREFERRED_SUPERHERO_FULLNAMES: Record<string, string> = {
  batman: 'bruce wayne',
  'green lantern': 'hal jordan',
  flash: 'barry allen',
  'the flash': 'barry allen',
  spiderman: 'peter parker',
  'spider man': 'peter parker',
  superman: 'clark kent',
  'captain america': 'steve rogers',
  'iron man': 'tony stark',
  robin: 'dick grayson',
  'wonder woman': 'diana prince',
};

let superheroMapCache: Map<string, string> | null = null;
let superheroMapInflight: Promise<Map<string, string>> | null = null;

async function loadSuperheroPortraitMap(): Promise<Map<string, string>> {
  if (superheroMapCache) return superheroMapCache;
  if (superheroMapInflight) return superheroMapInflight;

  superheroMapInflight = (async () => {
    const map = new Map<string, string>();
    try {
      const res = await fetch(
        'https://cdn.jsdelivr.net/gh/akabab/superhero-api@0.3.0/api/all.json',
        { signal: AbortSignal.timeout(6000) }
      );
      if (!res.ok) return map;
      const list = (await res.json()) as Array<{
        name?: string;
        biography?: { fullName?: string; aliases?: string[] };
        images?: { md?: string; sm?: string; lg?: string };
      }>;
      if (!Array.isArray(list)) return map;

      const setKey = (key: string, img: string, fullNorm: string) => {
        if (!key || !img) return;
        const preferredFull = PREFERRED_SUPERHERO_FULLNAMES[key];
        if (!map.has(key)) {
          map.set(key, img);
        } else if (preferredFull && fullNorm === preferredFull) {
          map.set(key, img);
        }
      };

      for (const item of list) {
        const img = item.images?.md || item.images?.sm || '';
        if (!img || /no-portrait/i.test(img)) continue;
        const nameNorm = normalizeEntityName(item.name || '');
        const fullNorm = normalizeEntityName(item.biography?.fullName || '');
        if (nameNorm) setKey(nameNorm, img, fullNorm);
        if (fullNorm && fullNorm.length >= 4) setKey(fullNorm, img, fullNorm);
      }
      if (map.size > 0) {
        superheroMapCache = map;
      }
      return map;
    } catch {
      return map;
    } finally {
      superheroMapInflight = null;
    }
  })();

  return superheroMapInflight;
}

function lookupSuperheroPortrait(
  map: Map<string, string>,
  candidates: Array<string | undefined>
): string | undefined {
  for (const raw of candidates) {
    if (!raw) continue;
    const norm = normalizeEntityName(raw);
    if (!norm) continue;
    const hit = map.get(norm);
    if (hit) return hit;
  }
  return undefined;
}

async function fetchComicFandomCharacterPortraits(
  names: string[],
  wikiHint?: ComicWikiSlug
): Promise<Record<string, string>> {
  const uniqueNames = Array.from(
    new Set(names.map((n) => n.trim()).filter((n) => n.length >= 2))
  ).slice(0, 8);
  if (uniqueNames.length === 0) return {};
  try {
    const qs = new URLSearchParams({
      mode: 'character-portraits',
      names: uniqueNames.join('|'),
    });
    if (wikiHint) qs.set('wiki', wikiHint);
    const res = await fetch(`/api/comic-series?${qs.toString()}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return {};
    const data = (await res.json()) as { portraits?: Record<string, string> };
    return data.portraits || {};
  } catch {
    return {};
  }
}

/**
 * Enriches missing portraits for visible Characters / Cast / Creators via
 * SuperHero Portrait Index, Fandom 3:4 face smart-cropping, Wikipedia batch lookup,
 * TMDB person fallback, IGDB company logo fallback, and domain-hinted Wikipedia search,
 * with module-level TTL & in-flight dedupe.
 */
export async function resolveEntityPortraits(
  entities: EntityRef[]
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const uniqueMissing: EntityRef[] = [];
  const seenIds = new Set<string>();
  const now = Date.now();

  const portraitKeyFor = (e: EntityRef) =>
    e.portraitQuery ? `${e.canonicalId}::${normalizeEntityName(e.portraitQuery)}` : e.canonicalId;

  for (const e of entities) {
    if (!e.canonicalId || seenIds.has(e.canonicalId)) continue;
    seenIds.add(e.canonicalId);
    if (e.avatarUrl) {
      out[e.canonicalId] = e.avatarUrl;
      continue;
    }
    const cached = portraitCache.get(portraitKeyFor(e));
    if (cached && now - cached.ts < PORTRAIT_CACHE_TTL_MS) {
      if (cached.url) out[e.canonicalId] = cached.url;
      continue;
    }
    uniqueMissing.push(e);
  }

  if (uniqueMissing.length === 0) return out;

  // Separate entities already in-flight vs. new lookups needed
  const awaitedPromises: Array<Promise<void>> = [];
  const toResolve: EntityRef[] = [];

  for (const e of uniqueMissing) {
    const inflight = inflightPortraitLookups.get(portraitKeyFor(e));
    if (inflight) {
      awaitedPromises.push(
        inflight.then((url) => {
          if (url) out[e.canonicalId] = url;
        })
      );
    } else {
      toResolve.push(e);
    }
  }

  if (toResolve.length > 0) {
    const batchPromise = (async () => {
      const resolvedById = new Map<string, string>();
      const setHit = (entity: EntityRef, url: string) => {
        resolvedById.set(entity.canonicalId, url);
        out[entity.canonicalId] = url;
        portraitCache.set(portraitKeyFor(entity), { ts: Date.now(), url });
      };

      // Source 0: SuperHero Portrait Index (563 solo character portraits on jsDelivr CDN)
      const charEntities = toResolve.filter((e) => e.kind === 'character');
      let anySuperHeroHit = false;
      const afterSource0: EntityRef[] = [];

      if (charEntities.length > 0) {
        const shMap = await loadSuperheroPortraitMap();
        for (const e of toResolve) {
          if (e.kind !== 'character') {
            afterSource0.push(e);
            continue;
          }
          const meta = getCanonicalCharacterMeta(e);
          const hit = lookupSuperheroPortrait(shMap, [
            e.portraitQuery,
            e.name,
            meta?.wikiTitle,
          ]);
          if (hit) {
            anySuperHeroHit = true;
            setHit(e, hit);
          } else {
            afterSource0.push(e);
          }
        }
      } else {
        afterSource0.push(...toResolve);
      }

      // Source 0.5: Batched Comic Fandom 3:4 smart-cropped character portraits
      const inferredComicWiki: ComicWikiSlug | undefined = toResolve
        .map(
          (e) =>
            e.comicWiki ||
            (e.kind === 'character' ? getCanonicalCharacterMeta(e)?.comicWiki : undefined) ||
            detectComicWikiHint(e.sourceContextTitle)
        )
        .find(Boolean);
      const isComicBatch = Boolean(inferredComicWiki) || anySuperHeroHit;
      const missingComicChars = isComicBatch
        ? afterSource0.filter((e) => e.kind === 'character')
        : [];
      const afterSource05: EntityRef[] = [];

      if (missingComicChars.length > 0) {
        const queryById = new Map<string, string>();
        for (const e of missingComicChars) {
          const meta = getCanonicalCharacterMeta(e);
          queryById.set(e.canonicalId, e.portraitQuery || meta?.wikiTitle || e.name);
        }
        const fandomMap = await fetchComicFandomCharacterPortraits(
          Array.from(queryById.values()),
          inferredComicWiki
        );
        for (const e of afterSource0) {
          const q = queryById.get(e.canonicalId);
          const hit = q ? fandomMap[q.toLowerCase()] : undefined;
          if (hit) {
            setHit(e, hit);
          } else {
            afterSource05.push(e);
          }
        }
      } else {
        afterSource05.push(...afterSource0);
      }

      // Source 1: Wikipedia batch (CORS-enabled), preferring specific portraitQuery / curated wikiTitle
      const wikiLookupKeyById = new Map<string, string>();
      const wikiTargetSet = new Set<string>();
      for (const e of afterSource05) {
        const meta = e.kind === 'character' ? getCanonicalCharacterMeta(e) : undefined;
        if (e.kind === 'character' && (e.portraitQuery || meta?.wikiTitle)) {
          const preferredTitle = e.portraitQuery || meta!.wikiTitle!;
          wikiLookupKeyById.set(e.canonicalId, preferredTitle);
          wikiTargetSet.add(preferredTitle);
        } else if (
          e.kind !== 'character' ||
          e.name.trim().includes(' ') ||
          e.name.trim().length >= 8
        ) {
          wikiLookupKeyById.set(e.canonicalId, e.name);
          wikiTargetSet.add(e.name);
        }
      }
      const wikiMap = await fetchWikipediaBatchPortraits(Array.from(wikiTargetSet));
      const stillMissing: EntityRef[] = [];

      for (const e of afterSource05) {
        const lookupTitle = wikiLookupKeyById.get(e.canonicalId);
        const hit = lookupTitle ? wikiMap.get(lookupTitle.toLowerCase()) : undefined;
        if (hit) {
          setHit(e, hit);
        } else {
          stillMissing.push(e);
        }
      }

      // Source 2 & 3: TMDB person (watch creators/cast) + IGDB company logo (play creators)
      const afterSource2And3: EntityRef[] = [];
      await Promise.all(
        stillMissing.map(async (e) => {
          if (
            (e.domainHint === 'play' || Boolean(e.igdbCompanyName)) &&
            e.kind === 'creator'
          ) {
            const logo = await fetchIgdbCompanyLogoPortrait(e.igdbCompanyName || e.name);
            if (logo) {
              setHit(e, logo);
              return;
            }
          } else if (
            e.domainHint === 'watch' &&
            (e.kind === 'creator' || e.kind === 'cast')
          ) {
            const avatar = await fetchTmdbPersonPortrait(e);
            if (avatar) {
              setHit(e, avatar);
              return;
            }
          }
          afterSource2And3.push(e);
        })
      );

      // Source 4: Domain-hinted Wikipedia search fallback (capped at 4 misses)
      const searchCandidates = afterSource2And3
        .filter((e) => {
          if (e.kind === 'creator') return true;
          if (e.kind !== 'character') return false;
          const meta = getCanonicalCharacterMeta(e);
          if (meta?.wikiTitle) return true;
          const trimmed = e.name.trim();
          return Boolean(e.sourceContextTitle) || trimmed.includes(' ') || trimmed.length >= 8;
        })
        .slice(0, 4);
      await Promise.all(
        searchCandidates.map(async (e) => {
          const hit = await fetchWikipediaSearchPortrait(e);
          if (hit) {
            setHit(e, hit);
          }
        })
      );

      // Cache negatives briefly so re-renders don't re-hit external APIs
      for (const e of toResolve) {
        if (!resolvedById.has(e.canonicalId)) {
          portraitCache.set(portraitKeyFor(e), { ts: Date.now(), url: null });
        }
      }

      return resolvedById;
    })();

    for (const e of toResolve) {
      const k = portraitKeyFor(e);
      const p = batchPromise
        .then((map) => map.get(e.canonicalId) || null)
        .finally(() => {
          if (inflightPortraitLookups.get(k) === p) {
            inflightPortraitLookups.delete(k);
          }
        });
      inflightPortraitLookups.set(k, p);
      awaitedPromises.push(
        p.then((url) => {
          if (url) out[e.canonicalId] = url;
        })
      );
    }
  }

  await Promise.allSettled(awaitedPromises);
  return out;
}

const ENTITY_SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const entitySearchCache = new Map<string, { ts: number; data: EntityRef[] }>();
const inflightEntitySearches = new Map<string, Promise<EntityRef[]>>();

/**
 * Searches Characters, Cast, and Creators across local library items, canonical character aliases,
 * TMDB people, AniList characters & staff, Open Library authors, and IGDB studios.
 */
export async function searchLiveEntities(
  query: string,
  filter: 'all' | 'character' | 'cast' | 'creator',
  state: CueStoreState
): Promise<EntityRef[]> {
  const cleanQ = query.trim();
  if (cleanQ.length < 2) return [];

  const localHits = searchLocalLibraryEntities(cleanQ, filter, state);
  const cacheKey = `${filter}::${cleanQ.toLowerCase()}`;
  const cached = entitySearchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < ENTITY_SEARCH_CACHE_TTL_MS) {
    return dedupeEntityRefs(
      [...localHits, ...cached.data],
      filter === 'all' ? 8 : 12
    );
  }

  const existingInflight = inflightEntitySearches.get(cacheKey);
  if (existingInflight) {
    const live = await existingInflight;
    return dedupeEntityRefs(
      [...localHits, ...live],
      filter === 'all' ? 8 : 12
    );
  }

  const runSearch = (async (): Promise<EntityRef[]> => {
    const liveCandidates: EntityRef[] = [];
    const tasks: Array<Promise<void>> = [];

    // 1. TMDB people (Cast actors + Directors / Writers / Showrunners)
    if (filter === 'all' || filter === 'cast' || filter === 'creator') {
      tasks.push(
        (async () => {
          try {
            const res = await fetch(
              `/api/tmdb?action=search-person&q=${encodeURIComponent(cleanQ)}`,
              { signal: AbortSignal.timeout(6000) }
            );
            if (!res.ok) return;
            const data = (await res.json()) as {
              configured?: boolean;
              items?: Array<{
                id: number;
                name: string;
                department?: string;
                kind: 'cast' | 'creator';
                avatarUrl?: string;
                knownFor?: string[];
              }>;
            };
            for (const p of data.items || []) {
              if (!p.name) continue;
              if (filter !== 'all' && p.kind !== filter) continue;
              const roleLabel = p.kind === 'cast' ? 'Actor' : p.department || 'Creator';
              const known = (p.knownFor || []).slice(0, 2).join(', ');
              liveCandidates.push(
                createEntityRef({
                  kind: p.kind,
                  name: p.name,
                  role: known ? `${roleLabel} · ${known}` : roleLabel,
                  ...(p.avatarUrl ? { avatarUrl: p.avatarUrl } : {}),
                  domainHint: 'watch',
                  tmdbPersonId: p.id,
                })
              );
            }
          } catch {
            // Non-blocking
          }
        })()
      );
    }

    // 2. AniList Characters
    if (filter === 'all' || filter === 'character') {
      tasks.push(
        (async () => {
          try {
            const gql = `query ($search: String) {
              Page(perPage: 6) {
                characters(search: $search, sort: FAVOURITES_DESC) {
                  id
                  name { full }
                  image { large medium }
                  media(perPage: 1, sort: POPULARITY_DESC) {
                    nodes { title { english romaji } }
                  }
                }
              }
            }`;
            const res = await fetch(ANILIST_GRAPHQL_URL, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ query: gql, variables: { search: cleanQ } }),
              signal: AbortSignal.timeout(5500),
            });
            if (!res.ok) return;
            const json = (await res.json()) as {
              data?: {
                Page?: {
                  characters?: Array<{
                    id: number;
                    name?: { full?: string };
                    image?: { large?: string; medium?: string };
                    media?: { nodes?: Array<{ title?: { english?: string; romaji?: string } }> };
                  }>;
                };
              };
            };
            for (const ch of json.data?.Page?.characters || []) {
              const name = ch.name?.full?.trim();
              if (!name) continue;
              const mediaTitle =
                ch.media?.nodes?.[0]?.title?.english || ch.media?.nodes?.[0]?.title?.romaji;
              const img = ch.image?.large || ch.image?.medium || '';
              liveCandidates.push(
                createEntityRef({
                  kind: 'character',
                  name,
                  role: mediaTitle || 'Anime / Manga Character',
                  ...(img ? { avatarUrl: img } : {}),
                  domainHint: 'watch',
                  anilistId: ch.id,
                  ...(mediaTitle ? { sourceContextTitle: mediaTitle } : {}),
                })
              );
            }
          } catch {
            // Non-blocking
          }
        })()
      );
    }

    // 3. AniList Staff (Mangaka / Directors)
    if (filter === 'creator' || filter === 'all') {
      tasks.push(
        (async () => {
          try {
            const gql = `query ($search: String) {
              Page(perPage: 4) {
                staff(search: $search, sort: FAVOURITES_DESC) {
                  id
                  name { full }
                  primaryOccupations
                  image { large medium }
                }
              }
            }`;
            const res = await fetch(ANILIST_GRAPHQL_URL, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ query: gql, variables: { search: cleanQ } }),
              signal: AbortSignal.timeout(5500),
            });
            if (!res.ok) return;
            const json = (await res.json()) as {
              data?: {
                Page?: {
                  staff?: Array<{
                    id: number;
                    name?: { full?: string };
                    primaryOccupations?: string[];
                    image?: { large?: string; medium?: string };
                  }>;
                };
              };
            };
            for (const st of json.data?.Page?.staff || []) {
              const name = st.name?.full?.trim();
              if (!name) continue;
              const role = (st.primaryOccupations || []).slice(0, 2).join(', ') || 'Creator';
              const img = st.image?.large || st.image?.medium || '';
              liveCandidates.push(
                createEntityRef({
                  kind: 'creator',
                  name,
                  role,
                  ...(img ? { avatarUrl: img } : {}),
                  domainHint: 'read',
                  anilistId: st.id,
                })
              );
            }
          } catch {
            // Non-blocking
          }
        })()
      );
    }

    // 4. Open Library Authors
    if (filter === 'creator' || filter === 'all') {
      tasks.push(
        (async () => {
          try {
            const res = await fetch(
              `https://openlibrary.org/search/authors.json?q=${encodeURIComponent(cleanQ)}&limit=5`,
              { signal: AbortSignal.timeout(5000) }
            );
            if (!res.ok) return;
            const json = (await res.json()) as {
              docs?: Array<{ name?: string; work_count?: number; top_work?: string }>;
            };
            for (const a of json.docs || []) {
              const name = a.name?.trim();
              const workCount = a.work_count || 0;
              const topWork = a.top_work?.trim();
              if (!name || workCount < 2 || !topWork) continue;
              liveCandidates.push(
                createEntityRef({
                  kind: 'creator',
                  name,
                  role: `Author · ${topWork}`,
                  domainHint: 'read',
                })
              );
            }
          } catch {
            // Non-blocking
          }
        })()
      );
    }

    // 5. IGDB Game Studio lookup
    if (filter === 'creator' || (filter === 'all' && cleanQ.length >= 3)) {
      tasks.push(
        (async () => {
          try {
            const res = await fetch(
              `/api/igdb?action=company&q=${encodeURIComponent(cleanQ)}`,
              { signal: AbortSignal.timeout(6500) }
            );
            if (!res.ok) return;
            const json = (await res.json()) as {
              configured?: boolean;
              company?: { name?: string; logoUrl?: string } | null;
              items?: unknown[];
            };
            const compName = json.company?.name?.trim();
            if (!json.configured || !compName) return;
            const qNorm = normalizeEntityName(cleanQ);
            const cNorm = normalizeEntityName(compName);
            if (!cNorm.includes(qNorm) && !qNorm.includes(cNorm)) return;
            liveCandidates.push(
              createEntityRef({
                kind: 'creator',
                name: compName,
                role: 'Game Studio',
                ...(json.company?.logoUrl ? { avatarUrl: json.company.logoUrl } : {}),
                domainHint: 'play',
                igdbCompanyName: compName,
              })
            );
          } catch {
            // Non-blocking
          }
        })()
      );
    }

    await Promise.allSettled(tasks);

    // Enrich missing portraits on top live candidates (e.g., Ryu, Spock, Scott Snyder, Matt Haig)
    const combinedRaw = dedupeEntityRefs([...localHits, ...liveCandidates], 24);
    const missingPortraits = combinedRaw.filter((e) => !e.avatarUrl).slice(0, 8);
    if (missingPortraits.length > 0) {
      const portraitHits = await resolveEntityPortraits(missingPortraits);
      for (let i = 0; i < combinedRaw.length; i += 1) {
        const hit = portraitHits[combinedRaw[i].canonicalId];
        if (hit && !combinedRaw[i].avatarUrl) {
          combinedRaw[i] = { ...combinedRaw[i], avatarUrl: hit };
        }
      }
    }

    if (liveCandidates.length > 0) {
      entitySearchCache.set(cacheKey, { ts: Date.now(), data: combinedRaw });
    }
    return combinedRaw;
  })();

  inflightEntitySearches.set(cacheKey, runSearch);
  try {
    const resolved = await runSearch;
    const normQ = normalizeEntityName(cleanQ);
    const ranked = dedupeEntityRefs([...localHits, ...resolved], 24).sort((a, b) => {
      const aNorm = normalizeEntityName(a.name);
      const bNorm = normalizeEntityName(b.name);
      const aExact = aNorm === normQ ? 2 : aNorm.startsWith(normQ) ? 1 : 0;
      const bExact = bNorm === normQ ? 2 : bNorm.startsWith(normQ) ? 1 : 0;
      if (bExact !== aExact) return bExact - aExact;
      const aPic = a.avatarUrl ? 1 : 0;
      const bPic = b.avatarUrl ? 1 : 0;
      return bPic - aPic;
    });
    return ranked.slice(0, filter === 'all' ? 8 : 12);
  } finally {
    inflightEntitySearches.delete(cacheKey);
  }
}
