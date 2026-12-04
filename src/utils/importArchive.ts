import { gunzipSync, strFromU8, unzipSync } from 'fflate';
import {
  type ParsedImportBatch,
  parseImportFile,
  parseMalXml,
  parseTraktZipArchive,
} from './mediaImport';

/** Parses raw uploaded bytes supporting .zip (Trakt multi-file archive), .gz/.xml.gz (MAL), .xml, .csv, .json, and .txt. */
export function parseImportBytes(bytes: Uint8Array, fileName = ''): ParsedImportBatch {
  const lower = fileName.toLowerCase();
  const isZipMagic = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isGzipMagic = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

  if (isZipMagic || lower.endsWith('.zip')) {
    try {
      const unzipped = unzipSync(bytes);
      const entryNames = Object.keys(unzipped);
      const jsonFiles: Record<string, string> = {};
      let firstSupportedSingle: { name: string; content: string } | null = null;

      for (const name of entryNames) {
        const cleanName = name.toLowerCase();
        const buf = unzipped[name];
        if (!buf || buf.length === 0) continue;

        if (cleanName.endsWith('.json')) {
          // Skip empty JSON arrays/objects like "[]" (2 bytes) for large Trakt archives
          if (buf.length <= 4) {
            const snippet = strFromU8(buf).trim();
            if (snippet === '[]' || snippet === '{}' || !snippet) continue;
          }
          const decoded = strFromU8(buf);
          jsonFiles[name] = decoded;
          if (!firstSupportedSingle) firstSupportedSingle = { name, content: decoded };
        } else if (
          !firstSupportedSingle &&
          (cleanName.endsWith('.csv') || cleanName.endsWith('.xml') || cleanName.endsWith('.txt'))
        ) {
          firstSupportedSingle = { name, content: strFromU8(buf) };
        }
      }

      const jsonNames = Object.keys(jsonFiles);
      const looksLikeTrakt = jsonNames.some((n) =>
        /(?:^|\/)(?:watched|ratings|lists|collection)-(?:shows|movies|seasons|episodes|history|watchlist)/i.test(
          n
        )
      );
      if (looksLikeTrakt) {
        return parseTraktZipArchive(jsonFiles);
      }

      if (firstSupportedSingle) {
        return parseImportFile(firstSupportedSingle.content, firstSupportedSingle.name);
      }

      return {
        source: 'unknown',
        sourceLabel: 'ZIP Archive',
        candidates: [],
        skipped: [],
        error: 'No supported JSON, CSV, XML, or TXT import files were found inside this ZIP.',
      };
    } catch {
      return {
        source: 'unknown',
        sourceLabel: 'Invalid ZIP Archive',
        candidates: [],
        skipped: [],
        error: 'Could not extract this ZIP archive.',
      };
    }
  }

  if (isGzipMagic || lower.endsWith('.gz')) {
    try {
      const decompressed = gunzipSync(bytes);
      const text = strFromU8(decompressed);
      const innerName = fileName.replace(/\.gz$/i, '');
      if (text.trim().startsWith('<') && /<myanimelist>/i.test(text)) {
        return parseMalXml(text);
      }
      return parseImportFile(text, innerName);
    } catch {
      return {
        source: 'unknown',
        sourceLabel: 'Invalid GZIP File',
        candidates: [],
        skipped: [],
        error: 'Could not decompress this .gz archive.',
      };
    }
  }

  const text = strFromU8(bytes);
  if (text.trim().startsWith('<') && /<myanimelist>/i.test(text)) {
    return parseMalXml(text);
  }
  return parseImportFile(text, fileName);
}

/** Reads an uploaded File cleanly as bytes and routes it through archive decompression and smart parsing. */
export async function readUploadedImportFile(file: File): Promise<ParsedImportBatch> {
  const buf = await file.arrayBuffer();
  return parseImportBytes(new Uint8Array(buf), file.name || '');
}
