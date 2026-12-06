import type { ComicWikiSlug, CueStoreState, EntityKind, EntityRef, MediaDomain } from '../types';
import {
  createEntityRef,
  collectLocalLibraryWorksForEntity,
  dedupeEntityRefs,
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
  { ts: number; data: { creators: EntityRef[] } }
>();
const entityWorksCache = new Map<string, { ts: number; data: EntityProfileResult }>();
const inflightEntityLoads = new Map<string, Promise<EntityProfileResult>>();
const PORTRAIT_CACHE_TTL_MS = 30 * 60 * 1000;
const portraitCache = new Map<string, { ts: number; url: string | null }>();
const inflightPortraitLookups = new Map<string, Promise<string | null>>();

/** Lazily fetches top Creators for any Anime or Manga from AniList GraphQL. */
export async function fetchAniListMediaCredits(
  title: string,
  mediaType: 'ANIME' | 'MANGA'
): Promise<{ creators: EntityRef[] }> {
  const cleanTitle = title.replace(/\s*\(\d{4}\)\s*$/g, '').trim();
  if (cleanTitle.length < 2) return { creators: [] };

  const cacheKey = `anilist::${mediaType}::${cleanTitle.toLowerCase()}`;
  const cached = creditsCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const query = `query ($search: String, $type: MediaType) {
    Media(search: $search, type: $type, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
      id
      title { english romaji }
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
    if (!res.ok) return { creators: [] };
    const json = (await res.json()) as {
      data?: {
        Media?: {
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

    const out = { creators: dedupeEntityRefs(creators, 6) };
    creditsCache.set(cacheKey, { ts: Date.now(), data: out });
    return out;
  } catch {
    return { creators: [] };
  }
}

/** Lazily fetches featured comic writers and artists from Fandom wikis. */
export async function fetchComicMediaCredits(
  wiki: ComicWikiSlug,
  pageTitle: string
): Promise<{ creators: EntityRef[] }> {
  if (!pageTitle.trim()) return { creators: [] };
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
    if (!res.ok) return { creators: [] };
    const data = (await res.json()) as {
      creators?: Array<{ name: string; role?: string; avatarUrl?: string }>;
    };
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
    const out = { creators };
    creditsCache.set(cacheKey, { ts: Date.now(), data: out });
    return out;
  } catch {
    return { creators: [] };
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
  const varDecl = entity.anilistId ? '$id: Int' : '$search: String';
  const gql = `query (${varDecl}) {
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

    const holder = json.data?.Staff;
    const edges = holder?.staffMedia?.edges || [];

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
      const roleNote = edge.staffRole || 'Staff';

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
      subtitle: holder?.primaryOccupations?.slice(0, 2).join(' · '),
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

/** Resolves a Cast member or Creator profile and library-linked chronological works (Newest -> Oldest). */
export async function fetchEntityProfileAndWorks(
  entity: EntityRef,
  state: CueStoreState
): Promise<EntityProfileResult> {
  const localMatches = collectLocalLibraryWorksForEntity(entity, state);

  const cacheKey = `${entity.canonicalId}::${entity.tmdbPersonId || ''}::${entity.anilistId || ''}::${entity.igdbCompanyName || ''}`;
  const cached = entityWorksCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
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

    const tasks: Array<Promise<void>> = [];

    if (entity.kind === 'cast') {
      tasks.push(
        fetchTmdbPersonWorks(entity).then((res) => {
          if (res.avatarUrl && !avatarUrl) avatarUrl = res.avatarUrl;
          if (res.subtitle && !subtitle) subtitle = res.subtitle;
          rawLiveEntries.push(...res.works);
        })
      );
    } else if (entity.domainHint === 'play' || entity.igdbCompanyName) {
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

    await Promise.allSettled(tasks);

    const baseResult: EntityProfileResult = {
      entity,
      avatarUrl,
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

/**
 * Enriches missing portraits for Cast & Creators via Wikipedia batch lookup,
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

  for (const e of entities) {
    if (!e.canonicalId || seenIds.has(e.canonicalId)) continue;
    seenIds.add(e.canonicalId);
    if (e.avatarUrl) {
      out[e.canonicalId] = e.avatarUrl;
      continue;
    }
    const cached = portraitCache.get(e.canonicalId);
    if (cached && now - cached.ts < PORTRAIT_CACHE_TTL_MS) {
      if (cached.url) out[e.canonicalId] = cached.url;
      continue;
    }
    uniqueMissing.push(e);
  }

  if (uniqueMissing.length === 0) return out;

  const awaitedPromises: Array<Promise<void>> = [];
  const toResolve: EntityRef[] = [];

  for (const e of uniqueMissing) {
    const inflight = inflightPortraitLookups.get(e.canonicalId);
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
        portraitCache.set(entity.canonicalId, { ts: Date.now(), url });
      };

      // Source 1: Wikipedia batch
      const wikiTargets = Array.from(new Set(toResolve.map((e) => e.name)));
      const wikiMap = await fetchWikipediaBatchPortraits(wikiTargets);
      const stillMissing: EntityRef[] = [];

      for (const e of toResolve) {
        const hit = wikiMap.get(e.name.toLowerCase());
        if (hit) {
          setHit(e, hit);
        } else {
          stillMissing.push(e);
        }
      }

      // Source 2 & 3: TMDB person (watch) + IGDB company logo (play creators)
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
          } else if (e.domainHint === 'watch') {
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
        .filter((e) => e.kind === 'creator')
        .slice(0, 4);
      await Promise.all(
        searchCandidates.map(async (e) => {
          const hit = await fetchWikipediaSearchPortrait(e);
          if (hit) {
            setHit(e, hit);
          }
        })
      );

      for (const e of toResolve) {
        if (!resolvedById.has(e.canonicalId)) {
          portraitCache.set(e.canonicalId, { ts: Date.now(), url: null });
        }
      }

      return resolvedById;
    })();

    for (const e of toResolve) {
      const p = batchPromise
        .then((map) => map.get(e.canonicalId) || null)
        .finally(() => {
          if (inflightPortraitLookups.get(e.canonicalId) === p) {
            inflightPortraitLookups.delete(e.canonicalId);
          }
        });
      inflightPortraitLookups.set(e.canonicalId, p);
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
 * Searches Cast and Creators across local library items, TMDB people, AniList staff,
 * Open Library authors, and IGDB studios.
 */
export async function searchLiveEntities(
  query: string,
  filter: 'all' | EntityKind,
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

    // 2. AniList Staff (Mangaka / Directors)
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

    // 3. Open Library Authors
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

    // 4. IGDB Game Studio lookup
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

    // Enrich missing portraits on top live candidates (e.g., Scott Snyder, Matt Haig)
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
