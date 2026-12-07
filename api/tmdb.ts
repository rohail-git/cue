const TMDB_BASE = 'https://api.themoviedb.org/3';

export interface TmdbProxyResponse {
  status: number;
  body: Record<string, unknown>;
  cacheControl: string;
}

export function resolveTmdbCredential(env?: Record<string, string | undefined>): string {
  return (
    env?.TMDB_READ_TOKEN ||
    env?.TMDB_ACCESS_TOKEN ||
    env?.TMDB_API_KEY ||
    process.env.TMDB_READ_TOKEN ||
    process.env.TMDB_ACCESS_TOKEN ||
    process.env.TMDB_API_KEY ||
    ''
  ).trim();
}

export async function tmdbFetchJson(
  path: string,
  credential: string,
  queryParams?: Record<string, string | number | undefined>
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null }> {
  const cleanCred = credential.trim();
  if (!cleanCred) return { ok: false, status: 401, data: null };

  const url = new URL(`${TMDB_BASE}${path}`);
  for (const [k, v] of Object.entries(queryParams || {})) {
    if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  }

  const isBearerToken = cleanCred.length > 60 || cleanCred.startsWith('eyJ');
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (isBearerToken) {
    headers.Authorization = `Bearer ${cleanCred}`;
  } else {
    url.searchParams.set('api_key', cleanCred);
  }

  try {
    const res = await fetch(url.toString(), {
      headers,
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    const data = (await res.json()) as Record<string, unknown>;
    return { ok: true, status: res.status, data };
  } catch {
    return { ok: false, status: 502, data: null };
  }
}

function getDateWindow(daysBack = 185) {
  const now = new Date();
  const past = new Date(now.getTime() - daysBack * 86400 * 1000);
  return {
    cutoffIso: past.toISOString().slice(0, 10),
    todayIso: now.toISOString().slice(0, 10),
  };
}

export function stripAnimeSeasonSuffix(title: string): string {
  return title
    .replace(/\s*[:\-–—]\s*(?:the\s+)?(?:final|new|last)\s+season(?:\s*part\s*\d+)?$/i, '')
    .replace(/\s*\(?\b(?:season|series|part|cour)\s*\d+\)?$/i, '')
    .replace(/\s+\d+(?:st|nd|rd|th)\s+season$/i, '')
    .replace(/\s+(?:II|III|IV|V|VI)$/i, '')
    .replace(/\s+2$/i, '')
    .trim();
}

interface AniListTrendingAnimeEntry {
  english?: string;
  romaji?: string;
  year?: number;
}

async function fetchAniListTrendingAnimeTitles(limit = 22): Promise<AniListTrendingAnimeEntry[]> {
  try {
    const query = `query ($perPage: Int) {
      Page(perPage: $perPage) {
        media(type: ANIME, format_in: [TV, ONA], status: RELEASING, sort: [TRENDING_DESC, POPULARITY_DESC]) {
          title { english romaji }
          startDate { year }
          isAdult
        }
      }
    }`;
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query, variables: { perPage: limit } }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: {
        Page?: {
          media?: Array<{
            title?: { english?: string; romaji?: string };
            startDate?: { year?: number };
            isAdult?: boolean;
          }>;
        };
      };
    };
    return (json.data?.Page?.media || [])
      .filter((m) => !m.isAdult && (m.title?.english || m.title?.romaji))
      .map((m) => ({
        english: m.title?.english || undefined,
        romaji: m.title?.romaji || undefined,
        year: m.startDate?.year || undefined,
      }));
  } catch {
    return [];
  }
}

interface TmdbTvResult {
  id: number;
  name?: string;
  original_name?: string;
  first_air_date?: string;
  poster_path?: string;
  backdrop_path?: string;
  overview?: string;
  vote_average?: number;
  vote_count?: number;
  original_language?: string;
  origin_country?: string[];
  genre_ids?: number[];
  popularity?: number;
}

function normAnimeTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/[:\-–—_.,!?'’"()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function resolveAnimeToTmdbShow(
  entry: AniListTrendingAnimeEntry,
  credential: string
): Promise<TmdbTvResult | null> {
  const candidates = Array.from(
    new Set(
      [
        entry.english ? stripAnimeSeasonSuffix(entry.english) : '',
        entry.romaji ? stripAnimeSeasonSuffix(entry.romaji) : '',
        entry.english || '',
        entry.romaji || '',
      ]
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
    )
  );

  for (const query of candidates.slice(0, 2)) {
    const res = await tmdbFetchJson('/search/tv', credential, {
      query,
      language: 'en-US',
      include_adult: 'false',
      page: 1,
    });
    if (!res.ok || !res.data) continue;
    const list = (Array.isArray(res.data.results) ? res.data.results : []) as TmdbTvResult[];
    const qNorm = normAnimeTitle(query);
    let best: TmdbTvResult | null = null;
    let bestScore = -999;

    for (const r of list) {
      if (!r.id || !r.poster_path || !r.name) continue;
      const hasAnimation = Array.isArray(r.genre_ids) && r.genre_ids.includes(16);
      const isJa = r.original_language === 'ja' || r.origin_country?.includes('JP');
      const isKids = Array.isArray(r.genre_ids) && r.genre_ids.includes(10762);
      if (!hasAnimation && !isJa) continue;

      let sc = 0;
      if (hasAnimation) sc += 45;
      if (isJa) sc += 40;
      if (isKids) sc -= 20;

      const nameNorm = normAnimeTitle(r.name);
      const origNorm = r.original_name ? normAnimeTitle(r.original_name) : '';
      if (nameNorm === qNorm || origNorm === qNorm) sc += 55;
      else if (nameNorm.startsWith(qNorm) || origNorm.startsWith(qNorm)) sc += 30;
      else if (nameNorm.includes(qNorm) || qNorm.includes(nameNorm)) sc += 15;
      else sc -= 25;

      sc += Math.min(20, Math.log10(Math.max(1, r.popularity || 1)) * 6);
      if (sc > bestScore) {
        bestScore = sc;
        best = r;
      }
    }

    if (best && bestScore >= 60) {
      return best;
    }
  }
  return null;
}

/** Handles `/api/tmdb` proxy requests cleanly with strict action whitelisting. */
export async function handleTmdbProxyRequest(
  params: URLSearchParams,
  env?: Record<string, string | undefined>
): Promise<TmdbProxyResponse> {
  const action = (params.get('action') || 'status').trim().toLowerCase();
  const credential = resolveTmdbCredential(env);

  if (action === 'status') {
    return {
      status: 200,
      body: { configured: Boolean(credential) },
      cacheControl: 'public, s-maxage=60, stale-while-revalidate=300',
    };
  }

  if (!credential) {
    return {
      status: 200,
      body: { configured: false, results: [] },
      cacheControl: 'public, s-maxage=60, stale-while-revalidate=300',
    };
  }

  const win = getDateWindow(185);

  if (action === 'search') {
    const q = (params.get('q') || '').trim();
    if (q.length < 2) {
      return { status: 400, body: { configured: true, error: 'Missing query', results: [] }, cacheControl: 'no-store' };
    }
    const r = await tmdbFetchJson('/search/multi', credential, {
      query: q,
      language: 'en-US',
      include_adult: 'false',
      page: 1,
    });
    return {
      status: 200,
      body: r.ok && r.data ? { configured: true, ...r.data } : { configured: true, results: [] },
      cacheControl: 'public, s-maxage=900, stale-while-revalidate=7200',
    };
  }

  if (action === 'trending-movies') {
    const gte = params.get('gte') || win.cutoffIso;
    const lte = params.get('lte') || win.todayIso;
    const r = await tmdbFetchJson('/discover/movie', credential, {
      sort_by: 'popularity.desc',
      'primary_release_date.gte': gte,
      'primary_release_date.lte': lte,
      language: 'en-US',
      page: 1,
    });
    return {
      status: 200,
      body: r.ok && r.data ? { configured: true, ...r.data } : { configured: true, results: [] },
      cacheControl: 'public, s-maxage=1800, stale-while-revalidate=21600',
    };
  }

  if (action === 'trending-tv') {
    const r = await tmdbFetchJson('/trending/tv/week', credential, {
      language: 'en-US',
    });
    return {
      status: 200,
      body: r.ok && r.data ? { configured: true, ...r.data } : { configured: true, results: [] },
      cacheControl: 'public, s-maxage=1800, stale-while-revalidate=21600',
    };
  }

  if (action === 'trending-anime') {
    const aniList = await fetchAniListTrendingAnimeTitles(22);
    const resolved: TmdbTvResult[] = [];
    const seenIds = new Set<number>();

    // Resolve live AniList trending titles to unified TMDB multi-season TV shows in capped batches
    const CONCURRENCY = 6;
    for (let i = 0; i < aniList.length && resolved.length < 18; i += CONCURRENCY) {
      const batch = aniList.slice(i, i + CONCURRENCY);
      const hits = await Promise.all(batch.map((e) => resolveAnimeToTmdbShow(e, credential)));
      for (const hit of hits) {
        if (hit && !seenIds.has(hit.id)) {
          seenIds.add(hit.id);
          resolved.push(hit);
        }
      }
    }

    // Top up any remaining slots using currently airing non-Kids modern Japanese animation
    if (resolved.length < 15) {
      const recentWin = getDateWindow(45);
      const r = await tmdbFetchJson('/discover/tv', credential, {
        with_genres: '16',
        with_original_language: 'ja',
        without_genres: '10762',
        'air_date.gte': recentWin.cutoffIso,
        'air_date.lte': recentWin.todayIso,
        'first_air_date.gte': '2018-01-01',
        sort_by: 'popularity.desc',
        language: 'en-US',
        page: 1,
      });
      const fallbackList = (r.ok && r.data && Array.isArray(r.data.results) ? r.data.results : []) as TmdbTvResult[];
      for (const hit of fallbackList) {
        if (hit.id && hit.poster_path && hit.name && !seenIds.has(hit.id)) {
          seenIds.add(hit.id);
          resolved.push(hit);
        }
        if (resolved.length >= 18) break;
      }
    }

    return {
      status: 200,
      body: { configured: true, results: resolved },
      cacheControl: 'public, s-maxage=1800, stale-while-revalidate=21600',
    };
  }

  if (action === 'upcoming-movies') {
    const r = await tmdbFetchJson('/movie/upcoming', credential, {
      language: 'en-US',
      page: 1,
    });
    return {
      status: 200,
      body: r.ok && r.data ? { configured: true, ...r.data } : { configured: true, results: [] },
      cacheControl: 'public, s-maxage=1800, stale-while-revalidate=21600',
    };
  }

  if (action === 'upcoming-tv') {
    const gte = params.get('gte') || win.todayIso;
    const r = await tmdbFetchJson('/discover/tv', credential, {
      sort_by: 'popularity.desc',
      'first_air_date.gte': gte,
      language: 'en-US',
      page: 1,
    });
    return {
      status: 200,
      body: r.ok && r.data ? { configured: true, ...r.data } : { configured: true, results: [] },
      cacheControl: 'public, s-maxage=1800, stale-while-revalidate=21600',
    };
  }

  if (action === 'popular-movies') {
    const r = await tmdbFetchJson('/movie/top_rated', credential, {
      language: 'en-US',
      page: 1,
    });
    return {
      status: 200,
      body: r.ok && r.data ? { configured: true, ...r.data } : { configured: true, results: [] },
      cacheControl: 'public, s-maxage=1800, stale-while-revalidate=21600',
    };
  }

  if (action === 'popular-tv') {
    const r = await tmdbFetchJson('/tv/top_rated', credential, {
      language: 'en-US',
      page: 1,
    });
    return {
      status: 200,
      body: r.ok && r.data ? { configured: true, ...r.data } : { configured: true, results: [] },
      cacheControl: 'public, s-maxage=1800, stale-while-revalidate=21600',
    };
  }

  if (action === 'recommendations') {
    const mediaType = params.get('mediaType');
    const id = Number(params.get('id') || '0');
    if ((mediaType !== 'tv' && mediaType !== 'movie') || !Number.isInteger(id) || id <= 0) {
      return {
        status: 400,
        body: { configured: true, error: 'Invalid mediaType or id', results: [] },
        cacheControl: 'no-store',
      };
    }
    let r = await tmdbFetchJson(`/${mediaType}/${id}/recommendations`, credential, {
      language: 'en-US',
      page: 1,
    });
    const hasPrimary = r.ok && r.data && Array.isArray(r.data.results) && r.data.results.length > 0;
    if (!hasPrimary) {
      r = await tmdbFetchJson(`/${mediaType}/${id}/similar`, credential, {
        language: 'en-US',
        page: 1,
      });
    }
    return {
      status: 200,
      body: r.ok && r.data ? { configured: true, ...r.data } : { configured: true, results: [] },
      cacheControl: 'public, s-maxage=21600, stale-while-revalidate=86400',
    };
  }

  if (action === 'tv-detail') {
    const id = Number(params.get('id') || '0');
    if (!Number.isInteger(id) || id <= 0) {
      return { status: 400, body: { configured: true, error: 'Invalid TV id' }, cacheControl: 'no-store' };
    }
    const detail = await tmdbFetchJson(`/tv/${id}`, credential, {
      append_to_response: 'credits,videos',
      language: 'en-US',
    });
    if (!detail.ok || !detail.data) {
      return { status: 200, body: { configured: true, show: null, seasons: [] }, cacheControl: 'no-store' };
    }
    const rawSeasons = Array.isArray(detail.data.seasons)
      ? (detail.data.seasons as Array<{ season_number?: number }>)
      : [];
    const validNums = rawSeasons
      .map((s) => s.season_number || 0)
      .filter((n) => n > 0);
    const seasonResults = await Promise.all(
      validNums.map((sNum) => tmdbFetchJson(`/tv/${id}/season/${sNum}`, credential, { language: 'en-US' }))
    );
    const seasons = seasonResults.filter((sr) => sr.ok && sr.data).map((sr) => sr.data);
    const rawCreatedBy = Array.isArray(detail.data.created_by)
      ? (detail.data.created_by as Array<{ id?: number; name?: string; profile_path?: string }>)
      : [];
    const creators = rawCreatedBy
      .filter((c) => c.name)
      .slice(0, 4)
      .map((c) => ({
        id: c.id,
        name: c.name!,
        avatarUrl: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : undefined,
      }));
    return {
      status: 200,
      body: { configured: true, show: detail.data, seasons, creators },
      cacheControl: 'public, s-maxage=1800, stale-while-revalidate=21600',
    };
  }

  if (action === 'movie-detail') {
    const id = Number(params.get('id') || '0');
    if (!Number.isInteger(id) || id <= 0) {
      return { status: 400, body: { configured: true, error: 'Invalid movie id' }, cacheControl: 'no-store' };
    }
    const detail = await tmdbFetchJson(`/movie/${id}`, credential, {
      append_to_response: 'credits,videos',
      language: 'en-US',
    });
    if (!detail.ok || !detail.data) {
      return { status: 200, body: { configured: true, movie: null }, cacheControl: 'no-store' };
    }
    const credits = detail.data.credits as {
      crew?: Array<{ id?: number; job?: string; name?: string }>;
    } | undefined;
    const directorEntry = credits?.crew?.find((c) => c.job === 'Director');
    const director = directorEntry?.name || 'Feature Film';
    const directorId = directorEntry?.id;

    const videos = detail.data.videos as {
      results?: Array<{ site?: string; type?: string; key?: string; official?: boolean }>;
    } | undefined;
    const vidList = videos?.results || [];
    const ytTrailer =
      vidList.find((v) => v.site === 'YouTube' && v.type === 'Trailer' && v.official && v.key) ||
      vidList.find((v) => v.site === 'YouTube' && v.type === 'Trailer' && v.key) ||
      vidList.find((v) => v.site === 'YouTube' && v.key);
    const trailerUrl = ytTrailer?.key
      ? `https://www.youtube.com/watch?v=${ytTrailer.key}`
      : undefined;

    return {
      status: 200,
      body: {
        configured: true,
        movie: detail.data,
        director,
        directorId,
        trailerUrl,
      },
      cacheControl: 'public, s-maxage=1800, stale-while-revalidate=21600',
    };
  }

  if (action === 'search-person') {
    const qName = (params.get('q') || '').trim();
    if (qName.length < 2) {
      return {
        status: 200,
        body: { configured: true, items: [] },
        cacheControl: 'no-store',
      };
    }
    const sr = await tmdbFetchJson('/search/person', credential, {
      query: qName,
      include_adult: 'false',
      language: 'en-US',
    });
    const rawList = Array.isArray(sr.data?.results)
      ? (sr.data?.results as Array<Record<string, unknown>>)
      : [];
    const items = rawList
      .filter((r) => typeof r.id === 'number' && typeof r.name === 'string' && String(r.name).trim())
      .map((r) => {
        const name = String(r.name).trim();
        const dept = String(r.known_for_department || 'Acting').trim();
        const isActing = dept.toLowerCase() === 'acting';
        const profilePath = typeof r.profile_path === 'string' ? r.profile_path : '';
        const knownForRaw = Array.isArray(r.known_for)
          ? (r.known_for as Array<Record<string, unknown>>)
          : [];
        const knownFor = knownForRaw
          .map((k) => String(k.title || k.name || '').trim())
          .filter(Boolean)
          .slice(0, 3);
        const pop = typeof r.popularity === 'number' ? r.popularity : 0;
        const exactMatch = name.toLowerCase() === qName.toLowerCase() ? 1 : 0;
        return {
          id: Number(r.id),
          name,
          department: dept,
          kind: (isActing ? 'cast' : 'creator') as 'cast' | 'creator',
          avatarUrl: profilePath ? `https://image.tmdb.org/t/p/w185${profilePath}` : '',
          knownFor,
          _score: exactMatch * 10000 + pop,
        };
      })
      .sort((a, b) => b._score - a._score)
      .slice(0, 10)
      .map(({ _score: _, ...rest }) => rest);

    return {
      status: 200,
      body: { configured: true, items },
      cacheControl: 'public, s-maxage=1800, stale-while-revalidate=21600',
    };
  }

  if (action === 'person') {
    let personId = Number(params.get('id') || '0');
    const qName = (params.get('q') || '').trim();
    if ((!Number.isInteger(personId) || personId <= 0) && qName.length >= 2) {
      const sr = await tmdbFetchJson('/search/person', credential, {
        query: qName,
        include_adult: 'false',
        language: 'en-US',
      });
      const hitList = Array.isArray(sr.data?.results)
        ? (sr.data?.results as Array<{ id?: number; name?: string }>)
        : [];
      const exact = hitList.find(
        (h) => h.name && h.name.toLowerCase() === qName.toLowerCase()
      );
      personId = exact?.id || hitList[0]?.id || 0;
    }
    if (!Number.isInteger(personId) || personId <= 0) {
      return {
        status: 200,
        body: { configured: true, person: null, items: [] },
        cacheControl: 'no-store',
      };
    }

    const detail = await tmdbFetchJson(`/person/${personId}`, credential, {
      append_to_response: 'combined_credits',
      language: 'en-US',
    });
    if (!detail.ok || !detail.data) {
      return {
        status: 200,
        body: { configured: true, person: null, items: [] },
        cacheControl: 'no-store',
      };
    }

    const rawCast = Array.isArray(
      (detail.data.combined_credits as { cast?: unknown[] } | undefined)?.cast
    )
      ? ((detail.data.combined_credits as { cast: Array<Record<string, unknown>> }).cast)
      : [];
    const rawCrew = Array.isArray(
      (detail.data.combined_credits as { crew?: unknown[] } | undefined)?.crew
    )
      ? ((detail.data.combined_credits as { crew: Array<Record<string, unknown>> }).crew)
      : [];

    const NOISE_ROLE_RE = /\b(?:self|himself|herself|archive footage|guest|host|narrator)\b/i;
    const deduped = new Map<
      string,
      {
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
        popularity: number;
        voteCount: number;
        mediaType: 'movie' | 'tv' | 'anime';
      }
    >();

    const ingestCredit = (c: Record<string, unknown>, isCrew: boolean) => {
      const mType = c.media_type === 'tv' ? 'tv' : c.media_type === 'movie' ? 'movie' : null;
      const tmdbId = Number(c.id || 0);
      if (!mType || !tmdbId) return;
      const genreIds = Array.isArray(c.genre_ids) ? (c.genre_ids as number[]) : [];
      if (mType === 'tv' && (genreIds.includes(10763) || genreIds.includes(10767))) return;
      const posterPath = typeof c.poster_path === 'string' ? c.poster_path : '';
      if (!posterPath) return;

      const roleRaw = isCrew
        ? String(c.job || c.department || '').trim()
        : String(c.character || '').trim();
      if (!isCrew && roleRaw && NOISE_ROLE_RE.test(roleRaw)) return;
      if (isCrew && !/(?:director|creator|writer|screenplay|producer|showrunner)/i.test(roleRaw)) {
        return;
      }

      const title = String(mType === 'movie' ? c.title || '' : c.name || '').trim();
      if (!title) return;
      const relDate = String(
        mType === 'movie' ? c.release_date || '' : c.first_air_date || ''
      ).trim();
      const year = relDate ? Number(relDate.slice(0, 4)) || 0 : 0;
      const key = `${mType}:${tmdbId}`;
      const roleLabel = isCrew ? roleRaw || 'Creator' : roleRaw ? `as ${roleRaw}` : 'Cast';
      const voteCount = Number(c.vote_count || 0);
      const popularity = Number(c.popularity || 0);
      const isJaAnime =
        mType === 'tv' &&
        genreIds.includes(16) &&
        c.original_language === 'ja';

      const prev = deduped.get(key);
      if (prev) {
        if (roleLabel && !prev.roleLabel.includes(roleLabel)) {
          prev.roleLabel = `${prev.roleLabel} · ${roleLabel}`;
        }
        return;
      }
      deduped.set(key, {
        id: mType === 'movie' ? `tmdb-movie-${tmdbId}` : `tmdb-tv-${tmdbId}`,
        kind: mType === 'movie' ? 'movie' : 'show',
        externalId: tmdbId,
        title,
        releaseDate: relDate,
        year,
        posterUrl: `https://image.tmdb.org/t/p/w500${posterPath}`,
        backdropUrl:
          typeof c.backdrop_path === 'string' && c.backdrop_path
            ? `https://image.tmdb.org/t/p/w1280${c.backdrop_path}`
            : `https://image.tmdb.org/t/p/w500${posterPath}`,
        overview: String(c.overview || '').trim(),
        rating:
          typeof c.vote_average === 'number' && c.vote_average > 0
            ? Number((c.vote_average as number).toFixed(1))
            : 0,
        roleLabel,
        popularity,
        voteCount,
        mediaType: isJaAnime ? 'anime' : mType,
      });
    };

    for (const c of rawCast) ingestCredit(c, false);
    for (const c of rawCrew) ingestCredit(c, true);

    const items = Array.from(deduped.values())
      .filter((w) => w.voteCount >= 10 || w.popularity >= 4 || w.year > 0)
      .sort((a, b) => {
        const dA = a.releaseDate || (a.year ? `${a.year}-01-01` : '0000-00-00');
        const dB = b.releaseDate || (b.year ? `${b.year}-01-01` : '0000-00-00');
        if (dB !== dA) return dB.localeCompare(dA);
        return b.popularity - a.popularity;
      })
      .slice(0, 45);

    const profilePath =
      typeof detail.data.profile_path === 'string' ? detail.data.profile_path : '';
    return {
      status: 200,
      body: {
        configured: true,
        person: {
          id: personId,
          name: String(detail.data.name || qName),
          department: String(detail.data.known_for_department || ''),
          avatarUrl: profilePath ? `https://image.tmdb.org/t/p/w185${profilePath}` : '',
        },
        items,
      },
      cacheControl: 'public, s-maxage=1800, stale-while-revalidate=21600',
    };
  }

  if (action === 'find') {
    const single = params.get('imdb_id') || '';
    const batch = params.get('imdb_ids') || '';
    const rawList = [single, ...batch.split(',')]
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^tt\d{5,12}$/.test(s));
    const uniqueIds = Array.from(new Set(rawList)).slice(0, 20);
    if (uniqueIds.length === 0) {
      return {
        status: 400,
        body: { configured: true, error: 'Missing valid IMDb ID(s)', results: {} },
        cacheControl: 'no-store',
      };
    }

    const results: Record<
      string,
      | {
          kind: 'movie';
          tmdbId: number;
          title: string;
          year?: number;
          posterUrl?: string;
          backdropUrl?: string;
          overview?: string;
          rating?: number;
        }
      | {
          kind: 'show';
          tmdbId: number;
          title: string;
          year?: number;
          posterUrl?: string;
          backdropUrl?: string;
          overview?: string;
          rating?: number;
          isAnime?: boolean;
        }
      | {
          kind: 'episode';
          showTmdbId: number;
          seasonNumber: number;
          episodeNumber: number;
          episodeTitle?: string;
          airDate?: string;
        }
      | null
    > = {};

    const CONCURRENCY = 8;
    for (let i = 0; i < uniqueIds.length; i += CONCURRENCY) {
      const slice = uniqueIds.slice(i, i + CONCURRENCY);
      const settled = await Promise.all(
        slice.map(async (imdbId) => {
          const r = await tmdbFetchJson(`/find/${encodeURIComponent(imdbId)}`, credential, {
            external_source: 'imdb_id',
            language: 'en-US',
          });
          if (!r.ok || !r.data) return [imdbId, null] as const;

          const movieResults = Array.isArray(r.data.movie_results)
            ? (r.data.movie_results as Array<{
                id?: number;
                title?: string;
                release_date?: string;
                poster_path?: string;
                backdrop_path?: string;
                overview?: string;
                vote_average?: number;
              }>)
            : [];
          if (movieResults[0]?.id) {
            const m = movieResults[0];
            return [
              imdbId,
              {
                kind: 'movie' as const,
                tmdbId: m.id!,
                title: m.title || '',
                year: m.release_date ? Number(m.release_date.slice(0, 4)) || undefined : undefined,
                posterUrl: m.poster_path ? `https://image.tmdb.org/t/p/w500${m.poster_path}` : undefined,
                backdropUrl: m.backdrop_path
                  ? `https://image.tmdb.org/t/p/w1280${m.backdrop_path}`
                  : undefined,
                overview: m.overview || undefined,
                rating: typeof m.vote_average === 'number' && m.vote_average > 0 ? Number(m.vote_average.toFixed(1)) : undefined,
              },
            ] as const;
          }

          const tvResults = Array.isArray(r.data.tv_results)
            ? (r.data.tv_results as TmdbTvResult[])
            : [];
          if (tvResults[0]?.id) {
            const tv = tvResults[0];
            const genres = Array.isArray(tv.genre_ids) ? tv.genre_ids : [];
            const isJa = tv.original_language === 'ja' || tv.origin_country?.includes('JP');
            return [
              imdbId,
              {
                kind: 'show' as const,
                tmdbId: tv.id,
                title: tv.name || '',
                year: tv.first_air_date ? Number(tv.first_air_date.slice(0, 4)) || undefined : undefined,
                posterUrl: tv.poster_path ? `https://image.tmdb.org/t/p/w500${tv.poster_path}` : undefined,
                backdropUrl: tv.backdrop_path
                  ? `https://image.tmdb.org/t/p/w1280${tv.backdrop_path}`
                  : undefined,
                overview: tv.overview || undefined,
                rating: typeof tv.vote_average === 'number' && tv.vote_average > 0 ? Number(tv.vote_average.toFixed(1)) : undefined,
                isAnime: genres.includes(16) && Boolean(isJa),
              },
            ] as const;
          }

          const epResults = Array.isArray(r.data.tv_episode_results)
            ? (r.data.tv_episode_results as Array<{
                show_id?: number;
                season_number?: number;
                episode_number?: number;
                name?: string;
                air_date?: string;
              }>)
            : [];
          if (epResults[0]?.show_id && epResults[0]?.season_number && epResults[0]?.episode_number) {
            const ep = epResults[0];
            return [
              imdbId,
              {
                kind: 'episode' as const,
                showTmdbId: ep.show_id!,
                seasonNumber: ep.season_number!,
                episodeNumber: ep.episode_number!,
                episodeTitle: ep.name || undefined,
                airDate: ep.air_date || undefined,
              },
            ] as const;
          }

          return [imdbId, null] as const;
        })
      );
      for (const [id, match] of settled) {
        results[id] = match;
      }
    }

    return {
      status: 200,
      body: { configured: true, results },
      cacheControl: 'public, s-maxage=86400, stale-while-revalidate=604800',
    };
  }

  return {
    status: 400,
    body: { configured: Boolean(credential), error: 'Unsupported action' },
    cacheControl: 'no-store',
  };
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const out = await handleTmdbProxyRequest(url.searchParams);
    return new Response(JSON.stringify(out.body), {
      status: out.status,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': out.cacheControl,
      },
    });
  } catch {
    return new Response(JSON.stringify({ configured: false, results: [] }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    });
  }
}
