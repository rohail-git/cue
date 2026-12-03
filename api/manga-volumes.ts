import type { MangaVolumeMeta } from '../src/types';

export interface MangaVolumesResponse {
  ok: boolean;
  found: boolean;
  title: string;
  source?: 'wikipedia' | 'mangadex' | 'apple';
  volumes: MangaVolumeMeta[];
  checkedAt: string;
}

const UA_HEADERS = {
  'User-Agent': 'CueMediaApp/1.0 (https://cue-three-theta.vercel.app)',
};

const SPINOFF_TERMS =
  /\b(novel|light novel|doujinshi|anthology|fanbook|databook|guidebook|colored|full color|official colored|party|spin[- ]?off|chibi|omake|4-koma|pilot|one[- ]?shot|box set|3-in-1|2-in-1|omnibus|deluxe edition|coloring book|illustration|artbook|bundle|pack)\b/i;

function normalizeTitle(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[:\-–—_.,!?'’"()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanWikiText(raw: string): string {
  return raw
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/<ref[\s\S]*?<\/ref>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\{\{nihongo\|([^|{}]+)(?:\|[^{}]*)?\}\}/gi, '$1')
    .replace(/\{\{nowrap\|([^{}]+)\}\}/gi, '$1')
    .replace(/\{\{transl\|[^|{}]+\|([^{}]+)\}\}/gi, '$1')
    .replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, '$1')
    .replace(/''+/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanReleaseDate(raw?: string): string | undefined {
  if (!raw) return undefined;
  let cleaned = raw
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/<ref[\s\S]*?<\/ref>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const startDateMatch = cleaned.match(/\{\{[Ss]tart date\|(\d{4})\|(\d{1,2})\|(\d{1,2})/);
  if (startDateMatch) {
    const [, y, m, d] = startDateMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  cleaned = cleaned
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || /^(?:TBA|TBD|N\/A|—|-)$/i.test(cleaned)) return undefined;
  return cleaned.length >= 4 && cleaned.length <= 40 ? cleaned : undefined;
}

function extractBalancedTemplates(text: string, templatePrefix: string): string[] {
  const results: string[] = [];
  const lower = text.toLowerCase();
  const needle = `{{${templatePrefix.toLowerCase()}`;
  let idx = 0;
  while (idx < lower.length) {
    const start = lower.indexOf(needle, idx);
    if (start === -1) break;
    const afterChar = text[start + needle.length];
    if (afterChar === '/' || (afterChar && !/[\s|\r\n}]/.test(afterChar))) {
      idx = start + needle.length;
      continue;
    }
    let depth = 0;
    let end = start;
    while (end < text.length) {
      if (text[end] === '{' && text[end + 1] === '{') {
        depth += 1;
        end += 2;
        continue;
      }
      if (text[end] === '}' && text[end + 1] === '}') {
        depth -= 1;
        end += 2;
        if (depth <= 0) break;
        continue;
      }
      end += 1;
    }
    results.push(text.slice(start, end));
    idx = end;
  }
  return results;
}

function parseTemplateParams(block: string): Record<string, string> {
  let inner = block.trim();
  if (inner.startsWith('{{')) inner = inner.slice(2);
  if (inner.endsWith('}}')) inner = inner.slice(0, -2);

  const parts: string[] = [];
  let braceDepth = 0;
  let bracketDepth = 0;
  let cur = '';
  for (let i = 0; i < inner.length; i += 1) {
    const c = inner[i];
    const n = inner[i + 1];
    if (c === '{' && n === '{') {
      braceDepth += 1;
      cur += '{{';
      i += 1;
      continue;
    }
    if (c === '}' && n === '}' && braceDepth > 0) {
      braceDepth -= 1;
      cur += '}}';
      i += 1;
      continue;
    }
    if (c === '[' && n === '[') {
      bracketDepth += 1;
      cur += '[[';
      i += 1;
      continue;
    }
    if (c === ']' && n === ']' && bracketDepth > 0) {
      bracketDepth -= 1;
      cur += ']]';
      i += 1;
      continue;
    }
    if (c === '|' && braceDepth === 0 && bracketDepth === 0) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur.trim()) parts.push(cur);

  const params: Record<string, string> = {};
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i];
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim().toLowerCase();
    const val = part.slice(eqIdx + 1).trim();
    if (key) params[key] = val;
  }
  return params;
}

function extractChapterRangeFromListField(rawField: string, prevEnd: number): {
  startChapter?: number;
  endChapter?: number;
} {
  if (!rawField) return {};
  const strippedRefs = rawField
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/<ref[\s\S]*?<\/ref>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  // 1. Check {{Numbered list|start=N|...}} or {{ol|start=N|...}}
  const nlBlocks = [
    ...extractBalancedTemplates(strippedRefs, 'Numbered list'),
    ...extractBalancedTemplates(strippedRefs, 'ol'),
  ];
  if (nlBlocks.length > 0) {
    let minStart = Infinity;
    let totalCount = 0;
    for (const blk of nlBlocks) {
      let inner = blk.slice(2, -2);
      const args: string[] = [];
      let braceDepth = 0;
      let bracketDepth = 0;
      let cur = '';
      for (let i = 0; i < inner.length; i += 1) {
        const c = inner[i];
        const n = inner[i + 1];
        if (c === '{' && n === '{') {
          braceDepth += 1;
          cur += '{{';
          i += 1;
          continue;
        }
        if (c === '}' && n === '}' && braceDepth > 0) {
          braceDepth -= 1;
          cur += '}}';
          i += 1;
          continue;
        }
        if (c === '[' && n === '[') {
          bracketDepth += 1;
          cur += '[[';
          i += 1;
          continue;
        }
        if (c === ']' && n === ']' && bracketDepth > 0) {
          bracketDepth -= 1;
          cur += ']]';
          i += 1;
          continue;
        }
        if (c === '|' && braceDepth === 0 && bracketDepth === 0) {
          args.push(cur);
          cur = '';
          continue;
        }
        cur += c;
      }
      if (cur.trim()) args.push(cur);

      let blockStart = prevEnd + totalCount + 1;
      let blockItems = 0;
      for (let i = 1; i < args.length; i += 1) {
        const arg = args[i].trim();
        if (!arg) continue;
        const eq = arg.match(/^([a-zA-Z0-9_-]+)\s*=\s*(.*)$/s);
        if (eq) {
          const k = eq[1].toLowerCase();
          if (k === 'start') {
            const parsedStart = Number.parseInt(eq[2], 10);
            if (Number.isFinite(parsedStart) && parsedStart >= 1) {
              blockStart = parsedStart;
            }
          }
          continue;
        }
        blockItems += 1;
      }
      if (blockItems > 0) {
        if (blockStart < minStart) minStart = blockStart;
        totalCount += blockItems;
      }
    }
    if (totalCount > 0 && Number.isFinite(minStart)) {
      return {
        startChapter: minStart,
        endChapter: minStart + totalCount - 1,
      };
    }
  }

  // 2. Check explicit numbered lines (* 001., * 1., * Chapter 1, {{nihongo|"1. ...}})
  const lines = strippedRefs.split(/\r?\n/);
  const nums: number[] = [];
  let hashLines = 0;
  let bulletLines = 0;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^#\s*/.test(line)) {
      hashLines += 1;
    } else if (/^\*\s+/.test(line)) {
      bulletLines += 1;
    }
    const chMatch = line.match(
      /^(?:[*#:|-]+\s*)?(?:\{\{(?:nihongo|transl|nowrap)\|)?["'[]*(?:chapter\s+|ch\.?\s*)?(\d{1,4})(?:\s*[.:\-–—|"'\s]|$)/i
    );
    if (chMatch) {
      const n = Number.parseInt(chMatch[1], 10);
      const isLikelyYear = n >= 1950 && n <= 2035 && Math.abs(n - (prevEnd + 1)) > 80;
      const isWildJump = prevEnd > 0 && n > prevEnd + 65;
      if (Number.isFinite(n) && n >= 1 && n <= 5000 && !isLikelyYear && !isWildJump) {
        nums.push(n);
      }
    }
  }

  if (nums.length > 0) {
    const sorted = [...nums].sort((a, b) => a - b);
    // Discard trailing/leading outliers if we have >= 3 numbers
    if (sorted.length >= 3) {
      const median = sorted[Math.floor(sorted.length / 2)];
      const filtered = sorted.filter((n) => Math.abs(n - median) <= 35);
      if (filtered.length > 0) {
        return { startChapter: filtered[0], endChapter: filtered[filtered.length - 1] };
      }
    }
    return { startChapter: sorted[0], endChapter: sorted[sorted.length - 1] };
  }

  const listLineCount = hashLines > 0 ? hashLines : bulletLines;
  if (listLineCount > 0) {
    const startChapter = Math.max(1, prevEnd + 1);
    return { startChapter, endChapter: startChapter + listLineCount - 1 };
  }

  return {};
}

async function fetchWikipediaVolumes(title: string): Promise<MangaVolumeMeta[]> {
  try {
    const qNorm = normalizeTitle(title);
    const qTokens = qNorm.split(' ').filter((w) => w.length >= 2);
    if (qTokens.length === 0) return [];

    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      `intitle:"List of ${title}" chapters OR volumes`
    )}&srlimit=8&format=json&origin=*`;
    const searchRes = await fetch(searchUrl, {
      headers: UA_HEADERS,
      signal: AbortSignal.timeout(5500),
    });
    if (!searchRes.ok) return [];
    const searchJson = (await searchRes.json()) as {
      query?: { search?: Array<{ title?: string }> };
    };

    const candidates = (searchJson.query?.search || [])
      .map((s) => s.title || '')
      .filter(Boolean)
      .map((pageTitle) => {
        const pLower = pageTitle.toLowerCase();
        if (
          /\b(episodes?|characters?|songs?|soundtrack|awards?|films?|movies?|novel|light novel)\b/.test(
            pLower
          )
        ) {
          return { pageTitle, score: -100 };
        }
        const pNorm = normalizeTitle(pageTitle);
        const tokenHits = qTokens.filter((t) => pNorm.includes(t)).length;
        if (tokenHits < qTokens.length) return { pageTitle, score: -50 };
        let score = 40;
        if (pLower.includes(`list of ${title.toLowerCase()} manga volumes`)) score += 80;
        else if (pLower.includes(`list of ${title.toLowerCase()} volumes`)) score += 75;
        else if (pLower.includes(`list of ${title.toLowerCase()} chapters`)) score += 70;
        else if (pLower.includes('volumes')) score += 45;
        else if (pLower.includes('chapters')) score += 40;
        if (/\(\d+[–-]\d+\)/.test(pageTitle)) score -= 20;
        return { pageTitle, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);

    const bestPage = candidates[0]?.pageTitle;
    if (!bestPage) return [];

    const fetchPagesWikitext = async (titles: string[]): Promise<string[]> => {
      if (titles.length === 0) return [];
      const joined = titles.slice(0, 12).join('|');
      const res = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&titles=${encodeURIComponent(
          joined
        )}&format=json&origin=*`,
        {
          headers: UA_HEADERS,
          signal: AbortSignal.timeout(6500),
        }
      );
      if (!res.ok) return [];
      const json = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              revisions?: Array<{ slots?: { main?: { '*': string } } }>;
            }
          >;
        };
      };
      return Object.values(json.query?.pages || {})
        .map((p) => p.revisions?.[0]?.slots?.main?.['*'] || '')
        .filter(Boolean);
    };

    const rootTexts = await fetchPagesWikitext([bestPage]);
    const rootText = rootTexts[0] || '';
    if (!rootText) return [];

    let combinedWikitext = rootText;
    const initialBlocks = extractBalancedTemplates(rootText, 'Graphic novel list');
    if (initialBlocks.length < 3) {
      const transcludes = Array.from(
        new Set(
          Array.from(rootText.matchAll(/\{\{:\s*([^|{}\r\n]+)\s*\}\}/g)).map((m) =>
            m[1].trim()
          )
        )
      ).slice(0, 10);
      if (transcludes.length > 0) {
        const subTexts = await fetchPagesWikitext(transcludes);
        if (subTexts.length > 0) {
          combinedWikitext = subTexts.join('\n');
        }
      }
    }

    const blocks = extractBalancedTemplates(combinedWikitext, 'Graphic novel list');
    if (blocks.length === 0) return [];

    const parsedRaw: Array<{
      number: number;
      title?: string;
      startChapter?: number;
      endChapter?: number;
      releaseDate?: string;
      isbn?: string;
    }> = [];

    let runningPrevEnd = 0;
    for (const blk of blocks) {
      const p = parseTemplateParams(blk);
      const volNumRaw = p['volumenumber'] || p['volume'] || '';
      const volNum = Number.parseInt(volNumRaw, 10);
      if (!Number.isFinite(volNum) || volNum < 1 || volNum > 500) continue;

      const listRaw = [
        p['chapterlist'],
        p['chapterlistcol1'],
        p['chapterlistcol2'],
        p['chapters'],
      ]
        .filter(Boolean)
        .join('\n');
      const { startChapter, endChapter } = extractChapterRangeFromListField(
        listRaw,
        runningPrevEnd
      );
      if (endChapter && endChapter >= (startChapter || 1)) {
        runningPrevEnd = endChapter;
      }

      const titleField = p['licensedtitle'] || p['englishtitle'] || p['title'] || '';
      const rawTitle = titleField ? cleanWikiText(titleField) : '';
      const cleanTitle =
        rawTitle && !/^(?:tba|none|-)$/i.test(rawTitle) ? rawTitle : undefined;
      const releaseDate =
        cleanReleaseDate(p['licensedreldate']) ||
        cleanReleaseDate(p['englishreldate']) ||
        cleanReleaseDate(p['reldate']) ||
        cleanReleaseDate(p['originalreldate']);
      const isbn = cleanWikiText(
        p['licensedisbn'] || p['englishisbn'] || p['isbn'] || p['originalisbn'] || ''
      ).replace(/[^0-9Xx-]/g, '');

      parsedRaw.push({
        number: volNum,
        ...(cleanTitle ? { title: cleanTitle } : {}),
        ...(startChapter ? { startChapter } : {}),
        ...(endChapter ? { endChapter } : {}),
        ...(releaseDate ? { releaseDate } : {}),
        ...(isbn ? { isbn } : {}),
      });
    }

    // Deduplicate & sort by volume number
    const byNum = new Map<number, (typeof parsedRaw)[number]>();
    for (const entry of parsedRaw) {
      const prev = byNum.get(entry.number);
      if (!prev || (!prev.endChapter && entry.endChapter)) {
        byNum.set(entry.number, entry);
      }
    }
    const sorted = Array.from(byNum.values()).sort((a, b) => a.number - b.number);
    if (sorted.length === 0) return [];

    // Estimate average chapters per volume to fill any rare gap in Wikipedia wikitext
    const validLengths = sorted
      .filter((v) => v.startChapter && v.endChapter && v.endChapter >= v.startChapter)
      .map((v) => v.endChapter! - v.startChapter! + 1);
    const avgLen =
      validLengths.length > 0
        ? Math.max(
            4,
            Math.round(validLengths.reduce((s, n) => s + n, 0) / validLengths.length)
          )
        : 9;

    const finalized: MangaVolumeMeta[] = [];
    for (let i = 0; i < sorted.length; i += 1) {
      const cur = sorted[i];
      const prevFinal = finalized[finalized.length - 1];
      let startCh = cur.startChapter;
      let endCh = cur.endChapter;

      if (!startCh || !endCh || endCh < startCh) {
        const expectedStart = prevFinal ? prevFinal.endChapter + 1 : 1;
        const nextKnown = sorted.slice(i + 1).find((n) => n.startChapter && n.startChapter > expectedStart);
        startCh = expectedStart;
        if (nextKnown && i + 1 < sorted.length && sorted[i + 1].number === cur.number + 1 && nextKnown.startChapter) {
          endCh = Math.max(startCh, nextKnown.startChapter - 1);
        } else {
          endCh = startCh + avgLen - 1;
        }
      } else if (prevFinal && startCh <= prevFinal.endChapter) {
        startCh = prevFinal.endChapter + 1;
        if (endCh < startCh) endCh = startCh;
      }

      finalized.push({
        number: cur.number,
        ...(cur.title ? { title: cur.title } : {}),
        startChapter: startCh,
        endChapter: endCh,
        ...(cur.releaseDate ? { releaseDate: cur.releaseDate } : {}),
        ...(cur.isbn ? { isbn: cur.isbn } : {}),
      });
    }

    return finalized;
  } catch {
    return [];
  }
}

interface AppleVolumeCoverInfo {
  number: number;
  coverUrl: string;
  releaseDate?: string;
  subtitle?: string;
}

async function fetchAppleUsVolumes(
  title: string
): Promise<Map<number, AppleVolumeCoverInfo>> {
  const out = new Map<number, AppleVolumeCoverInfo>();
  try {
    const queryAllowsSpinoff = SPINOFF_TERMS.test(title);
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
      `${title} Vol`
    )}&media=ebook&country=us&limit=200`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return out;
    const json = (await res.json()) as {
      results?: Array<{
        trackName?: string;
        artworkUrl100?: string;
        releaseDate?: string;
      }>;
    };

    const escaped = escapeRegExp(title.trim()).replace(/\\s\+/g, '\\s+');
    const regex = new RegExp(
      `^${escaped}(?:\\s*[,:\\-–—]\\s*|\\s+)(?:Vol\\.?|Volume)\\s*(\\d{1,3})(?:\\s*[:,\\-–—]\\s*(.+?)|\\s*(?:\\([^)]*\\))?)$`,
      'i'
    );

    for (const r of json.results || []) {
      const name = String(r.trackName || '').trim();
      const art = String(r.artworkUrl100 || '').trim();
      if (!name || !art) continue;
      if (!queryAllowsSpinoff && SPINOFF_TERMS.test(name)) continue;

      const m = name.match(regex);
      if (!m) continue;
      const volNum = Number.parseInt(m[1], 10);
      if (!Number.isFinite(volNum) || volNum < 1 || volNum > 500) continue;

      const highRes = art.replace(/\/100x100bb/i, '/600x600bb');
      const subtitle = m[2]?.replace(/\([^)]*\)$/, '').trim();
      if (!out.has(volNum)) {
        out.set(volNum, {
          number: volNum,
          coverUrl: highRes,
          releaseDate: r.releaseDate ? r.releaseDate.slice(0, 10) : undefined,
          ...(subtitle ? { subtitle } : {}),
        });
      }
    }
  } catch {
    // ignore Apple Books timeout
  }
  return out;
}

interface MangaDexVolumeResult {
  volumes: MangaVolumeMeta[];
  enCovers: Map<number, string>;
  jaCovers: Map<number, string>;
}

async function fetchMangaDexVolumes(
  title: string,
  targetYear?: number
): Promise<MangaDexVolumeResult> {
  const empty: MangaDexVolumeResult = {
    volumes: [],
    enCovers: new Map(),
    jaCovers: new Map(),
  };
  try {
    const qNorm = normalizeTitle(title);
    const searchRes = await fetch(
      `https://api.mangadex.org/manga?title=${encodeURIComponent(
        title
      )}&limit=6&order[followedCount]=desc`,
      {
        headers: UA_HEADERS,
        signal: AbortSignal.timeout(5500),
      }
    );
    if (!searchRes.ok) return empty;
    const searchJson = (await searchRes.json()) as {
      data?: Array<{
        id: string;
        attributes?: {
          title?: Record<string, string>;
          altTitles?: Array<Record<string, string>>;
          year?: number | null;
        };
      }>;
    };

    const scored = (searchJson.data || [])
      .map((m) => {
        const titlesMap = m.attributes?.title || {};
        const candidates = [
          titlesMap.en,
          titlesMap['ja-ro'],
          ...Object.values(titlesMap),
          ...(m.attributes?.altTitles || []).map((t) => t.en || t['ja-ro'] || ''),
        ].filter(Boolean) as string[];
        let bestSc = -100;
        for (const c of candidates) {
          const cNorm = normalizeTitle(c);
          let sc = 0;
          if (cNorm === qNorm) sc += 120;
          else if (cNorm.startsWith(qNorm)) sc += 65;
          else if (cNorm.includes(qNorm)) sc += 35;
          else sc -= 50;
          if (targetYear && m.attributes?.year) {
            const diff = Math.abs(m.attributes.year - targetYear);
            if (diff === 0) sc += 30;
            else if (diff >= 6) sc -= 20;
          }
          if (SPINOFF_TERMS.test(c) && !SPINOFF_TERMS.test(title)) sc -= 70;
          if (sc > bestSc) bestSc = sc;
        }
        return { m, sc: bestSc };
      })
      .sort((a, b) => b.sc - a.sc);

    const best = scored[0]?.m;
    if (!best || scored[0].sc < 30) return empty;

    const mangaId = best.id;
    const [aggRes, covPage1Res] = await Promise.all([
      fetch(`https://api.mangadex.org/manga/${mangaId}/aggregate`, {
        headers: UA_HEADERS,
        signal: AbortSignal.timeout(5500),
      }),
      fetch(
        `https://api.mangadex.org/cover?manga[]=${mangaId}&limit=100&offset=0&order[volume]=asc`,
        {
          headers: UA_HEADERS,
          signal: AbortSignal.timeout(5500),
        }
      ),
    ]);

    const enCovers = new Map<number, string>();
    const jaCovers = new Map<number, string>();
    const ingestCovers = (
      list: Array<{ attributes?: { volume?: string | null; locale?: string | null; fileName?: string } }>
    ) => {
      for (const c of list) {
        const volNum = Number.parseInt(c.attributes?.volume || '', 10);
        const file = c.attributes?.fileName;
        if (!Number.isFinite(volNum) || volNum < 1 || !file) continue;
        const url = `https://uploads.mangadex.org/covers/${mangaId}/${file}.256.jpg`;
        const loc = (c.attributes?.locale || '').toLowerCase();
        if (loc === 'en' && !enCovers.has(volNum)) {
          enCovers.set(volNum, url);
        } else if (!jaCovers.has(volNum)) {
          jaCovers.set(volNum, url);
        }
      }
    };

    if (covPage1Res.ok) {
      const cov1 = (await covPage1Res.json()) as {
        total?: number;
        data?: Array<{ attributes?: { volume?: string | null; locale?: string | null; fileName?: string } }>;
      };
      ingestCovers(cov1.data || []);
      if ((cov1.total || 0) > 100) {
        try {
          const covPage2Res = await fetch(
            `https://api.mangadex.org/cover?manga[]=${mangaId}&limit=100&offset=100&order[volume]=asc`,
            { headers: UA_HEADERS, signal: AbortSignal.timeout(5500) }
          );
          if (covPage2Res.ok) {
            const cov2 = (await covPage2Res.json()) as {
              data?: Array<{ attributes?: { volume?: string | null; locale?: string | null; fileName?: string } }>;
            };
            ingestCovers(cov2.data || []);
          }
        } catch {
          // ignore page 2 cover timeout
        }
      }
    }

    const volumes: MangaVolumeMeta[] = [];
    if (aggRes.ok) {
      const agg = (await aggRes.json()) as {
        volumes?: Record<string, { chapters?: Record<string, { chapter?: string }> }>;
      };
      const volEntries = Object.entries(agg.volumes || {})
        .map(([k, v]) => ({ num: Number.parseInt(k, 10), raw: v }))
        .filter((x) => Number.isFinite(x.num) && x.num >= 1 && x.num <= 500)
        .sort((a, b) => a.num - b.num);

      for (const { num, raw } of volEntries) {
        const chNums = Object.values(raw.chapters || {})
          .map((c) => Number.parseFloat(c.chapter || ''))
          .filter((n) => Number.isFinite(n) && n >= 1 && n <= 5000)
          .map((n) => Math.floor(n))
          .sort((a, b) => a - b);
        if (chNums.length === 0) continue;

        let cleanCh = chNums;
        if (chNums.length >= 3) {
          const median = chNums[Math.floor(chNums.length / 2)];
          const filtered = chNums.filter((n) => Math.abs(n - median) <= 25);
          if (filtered.length > 0) cleanCh = filtered;
        }
        volumes.push({
          number: num,
          startChapter: cleanCh[0],
          endChapter: cleanCh[cleanCh.length - 1],
        });
      }
    }

    return { volumes, enCovers, jaCovers };
  } catch {
    return empty;
  }
}

export async function fetchOfficialMangaVolumesPayload(
  title: string,
  year?: number,
  totalChapters?: number
): Promise<MangaVolumesResponse> {
  const checkedAt = new Date().toISOString();
  const [wikiRes, appleRes, mdRes] = await Promise.allSettled([
    fetchWikipediaVolumes(title),
    fetchAppleUsVolumes(title),
    fetchMangaDexVolumes(title, year),
  ]);

  const wikiVols = wikiRes.status === 'fulfilled' ? wikiRes.value : [];
  const appleMap = appleRes.status === 'fulfilled' ? appleRes.value : new Map<number, AppleVolumeCoverInfo>();
  const md = mdRes.status === 'fulfilled'
    ? mdRes.value
    : { volumes: [], enCovers: new Map<number, string>(), jaCovers: new Map<number, string>() };

  let baseVolumes: MangaVolumeMeta[] = [];
  let source: MangaVolumesResponse['source'];

  if (wikiVols.length >= 2 || (wikiVols.length >= 1 && md.volumes.length <= 1)) {
    baseVolumes = wikiVols;
    source = 'wikipedia';
  } else if (md.volumes.length >= 1) {
    baseVolumes = md.volumes;
    source = 'mangadex';
  } else if (appleMap.size >= 2 && totalChapters && totalChapters > 0) {
    const appleNums = Array.from(appleMap.keys()).sort((a, b) => a - b);
    const maxVol = appleNums[appleNums.length - 1];
    const approxPerVol = Math.max(4, Math.round(totalChapters / Math.max(1, maxVol)));
    baseVolumes = appleNums.map((num) => {
      const start = Math.min(totalChapters, (num - 1) * approxPerVol + 1);
      const end = num === maxVol ? totalChapters : Math.min(totalChapters, num * approxPerVol);
      const info = appleMap.get(num)!;
      return {
        number: num,
        ...(info.subtitle ? { title: info.subtitle } : {}),
        startChapter: start,
        endChapter: Math.max(start, end),
        ...(info.releaseDate ? { releaseDate: info.releaseDate } : {}),
      };
    });
    source = 'apple';
  }

  if (baseVolumes.length === 0) {
    return { ok: true, found: false, title, volumes: [], checkedAt };
  }

  const enriched: MangaVolumeMeta[] = baseVolumes.map((v) => {
    const appleInfo = appleMap.get(v.number);
    const mdEn = md.enCovers.get(v.number);
    const mdJa = md.jaCovers.get(v.number);

    let coverUrl: string | undefined;
    let coverRegion: 'us' | 'jp' | undefined;
    if (appleInfo?.coverUrl) {
      coverUrl = appleInfo.coverUrl;
      coverRegion = 'us';
    } else if (mdEn) {
      coverUrl = mdEn;
      coverRegion = 'us';
    } else if (mdJa) {
      coverUrl = mdJa;
      coverRegion = 'jp';
    }

    return {
      ...v,
      ...(v.title ? {} : appleInfo?.subtitle ? { title: appleInfo.subtitle } : {}),
      ...(v.releaseDate ? {} : appleInfo?.releaseDate ? { releaseDate: appleInfo.releaseDate } : {}),
      ...(coverUrl ? { coverUrl, coverRegion } : {}),
    };
  });

  return {
    ok: true,
    found: true,
    title,
    source,
    volumes: enriched,
    checkedAt,
  };
}

function jsonResponse(body: unknown, status = 200, maxAgeSec = 86400): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `s-maxage=${maxAgeSec}, stale-while-revalidate=604800`,
      'Access-Control-Allow-Origin': '*',
    },
  });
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
    const title = (url.searchParams.get('title') || '').trim();
    const yearRaw = Number(url.searchParams.get('year'));
    const year = Number.isFinite(yearRaw) && yearRaw > 1900 ? yearRaw : undefined;
    const totalRaw = Number(url.searchParams.get('total'));
    const total = Number.isFinite(totalRaw) && totalRaw > 0 ? totalRaw : undefined;

    if (!title || title.length < 2) {
      return jsonResponse({ ok: false, found: false, title: '', volumes: [], checkedAt: new Date().toISOString() }, 400, 60);
    }

    const payload = await fetchOfficialMangaVolumesPayload(title, year, total);
    return jsonResponse(payload, 200, 86400);
  } catch {
    return jsonResponse(
      { ok: false, found: false, title: '', volumes: [], checkedAt: new Date().toISOString() },
      200,
      60
    );
  }
}
