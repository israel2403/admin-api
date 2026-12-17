import { ApiException } from './api-error.js';

export const JSON_API = 'application/vnd.api+json';
type Media = { type: string; subtype: string; parameters: Map<string, string> };
const token = /^[!#$%&'*+.^_`|~0-9a-z-]+$/i;

// A quoted profile can contain semicolons/commas; delimiters only split outside quotes.
function split(value: string, separator: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quoted = false;
  let escaped = false;
  for (const char of value) {
    if (char === separator && !quoted) { parts.push(current); current = ''; continue; }
    current += char;
    if (escaped) { escaped = false; continue; }
    if (quoted && char === '\\') { escaped = true; continue; }
    if (char === '"') quoted = !quoted;
  }
  if (quoted || escaped) throw new Error('Invalid quoted value');
  parts.push(current);
  return parts;
}

function parse(value: string): Media {
  const [essence, ...rest] = split(value, ';');
  const normalized = essence.trim().toLowerCase();
  const [type, subtype, extra] = (normalized === '*' ? '*/*' : normalized).split('/');
  if (!type || !subtype || extra !== undefined || !token.test(type) || !token.test(subtype) ||
      (type === '*' && subtype !== '*')) throw new Error('Invalid media type');
  const parameters = new Map<string, string>();
  for (const item of rest) {
    const i = item.indexOf('=');
    if (!item.trim()) continue;
    if (i < 1) throw new Error('Invalid parameter');
    const key = item.slice(0, i).trim().toLowerCase();
    const raw = item.slice(i + 1).trim();
    if (!token.test(key) || (!token.test(raw) && !/^"(?:[^"\\]|\\.)*"$/.test(raw))) throw new Error('Invalid parameter');
    const parameter = raw.startsWith('"') ? raw.slice(1, -1) : raw;
    if (key === 'q' && (!parameter.trim() || !Number.isFinite(Number(parameter)) || Number(parameter) < 0 || Number(parameter) > 1)) {
      throw new Error('Invalid quality');
    }
    parameters.set(key, parameter);
  }
  return { type, subtype, parameters };
}

const exact = (media: Media) => media.type === 'application' && media.subtype === 'vnd.api+json';
const allowed = (media: Media, names: string[]) => [...media.parameters.keys()].every((key) => names.includes(key));

export function checkContentType(value: string | undefined) {
  try {
    const media = parse(value ?? '');
    // JSON:API 1.1 profiles are accepted by identity-service; extensions and other parameters are not.
    if (exact(media) && allowed(media, ['profile'])) return;
  } catch { /* invalid representations are unsupported */ }
  throw ApiException.failure('UNSUPPORTED_MEDIA_TYPE', 'Usa application/vnd.api+json.');
}

export function checkAccept(value: string | undefined) {
  if (!value?.trim()) return;
  try {
    const ranges = split(value, ',').filter((part) => part.trim()).map(parse);
    const supported = ranges.filter((media) => allowed(media, ['ext', 'profile', 'q']) &&
      (!exact(media) || !media.parameters.has('ext')));
    if (ranges.some(exact) && !supported.some(exact)) throw new Error('Unsupported exact alternative');
    const matches = supported.flatMap((media) => {
      const specificity = exact(media) ? 3 :
        media.type === '*' && media.subtype === '*' ? 0 :
        media.type === 'application' && media.subtype === '*' ? 1 :
        media.type === 'application' && media.subtype === '*+json' ? 2 : -1;
      return specificity < 0 ? [] : [{ specificity, quality: Number(media.parameters.get('q') ?? 1) }];
    }).sort((a, b) => b.specificity - a.specificity || b.quality - a.quality);
    if (matches.length && matches[0].quality > 0) return;
  } catch { /* invalid or unsupported alternatives are not acceptable */ }
  throw ApiException.failure('NOT_ACCEPTABLE', 'No hay una representación JSON:API aceptable.');
}
