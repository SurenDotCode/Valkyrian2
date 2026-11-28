export const categories = ['EMAIL', 'PHONE', 'CARD', 'PAN', 'AADHAAR', 'IP'] as const;
export type Category = (typeof categories)[number];
export type Mode = 'full' | 'partial' | 'pseudo';
export interface Entity {
  category: Category;
  start: number;
  end: number;
  key: string;
  validation: string;
  token: string;
}
export interface Scan {
  entities: Entity[];
  ignored: number;
  counts: Record<Category, number>;
}
export const MAX_BYTES = 512 * 1024;
export function luhn(value: string): boolean {
  const digits = value.replace(/[ -]/g, '');
  if (!/^\d{13,19}$/.test(digits) || /^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  for (let i = digits.length - 1, alternate = false; i >= 0; i--, alternate = !alternate) {
    let n = Number(digits[i]);
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}
export function ipv4(value: string): boolean {
  return (
    /^(?:\d{1,3}\.){3}\d{1,3}$/.test(value) &&
    value.split('.').every((n) => Number(n) <= 255 && (n === '0' || !n.startsWith('0')))
  );
}
export function expandIP(value: string): string | null {
  if (!value.includes(':')) return ipv4(value) ? value : null;
  let v = value.toLowerCase();
  if (v.includes('.')) {
    const tail = v.slice(v.lastIndexOf(':') + 1);
    if (!ipv4(tail)) return null;
    const n = tail.split('.').map(Number);
    v =
      v.slice(0, v.lastIndexOf(':') + 1) +
      ((n[0] << 8) + n[1]).toString(16) +
      ':' +
      ((n[2] << 8) + n[3]).toString(16);
  }
  if (!/^[\da-f:]+$/.test(v) || v.includes(':::') || v.split('::').length > 2) return null;
  const halves = v.split('::');
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (![...left, ...right].every((n) => /^[\da-f]{1,4}$/.test(n))) return null;
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  return [...left, ...Array(missing).fill('0'), ...right].map((n) => n.padStart(4, '0')).join(':');
}
export function scan(text: string): Scan {
  const entities: Entity[] = [];
  // A byte per UTF-16 offset avoids repeatedly searching all earlier spans.
  const occupied = new Uint8Array(text.length);
  let ignored = 0;
  const overlaps = (start: number, end: number) => {
    for (let i = start; i < end; i++) if (occupied[i]) return true;
    return false;
  };
  const add = (category: Category, start: number, raw: string, key: string, validation: string) => {
    const end = start + raw.length;
    if (overlaps(start, end)) return;
    occupied.fill(1, start, end);
    entities.push({ category, start, end, key, validation, token: '' });
  };
  for (const m of text.matchAll(
    /(?<![\w.!#$%&'*+/=?^`{|}~-])'*[\w!#$%&*+/=?^`{|}~-]+(?:[.'][\w!#$%&*+/=?^`{|}~-]+)*@[a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)+/gi,
  )) {
    // Leading quote delimiters are consumed for a maximal boundary, then
    // excluded from the span. Apostrophes inside a local part stay intact.
    const raw = m[0].replace(/^'+/, '');
    add('EMAIL', m.index! + m[0].length - raw.length, raw, raw.toLowerCase(), 'pattern match');
  }
  // Consume entire tokens once, including ordinary words. Requiring an IP
  // separator in an unanchored greedy regex caused quadratic retries.
  for (const m of text.matchAll(/[a-z\d_:.%]+/gi)) {
    const raw = m[0].endsWith('.') && !m[0].endsWith('..') ? m[0].slice(0, -1) : m[0];
    const looksLikeIP =
      (raw.match(/:/g)?.length ?? 0) >= 2 ||
      (/^\d/.test(raw) && (raw.match(/\./g)?.length ?? 0) >= 3);
    if (!looksLikeIP) continue;
    const start = m.index!,
      end = start + raw.length;
    if (overlaps(start, end)) continue;
    const key = expandIP(raw);
    if (key) add('IP', start, raw, key, raw.includes(':') ? 'valid IPv6' : 'valid IPv4');
    else occupied.fill(1, start, end);
  }
  for (const m of text.matchAll(/(?<![a-z\d_])[a-z]{5}\d{4}[a-z](?![a-z\d_])/gi))
    add('PAN', m.index!, m[0], m[0].toUpperCase(), 'format match');
  for (const m of text.matchAll(/(?<![\w.+-])\+?\d(?:[\d -]*\d)?(?![\w+-])/g)) {
    const raw = m[0],
      start = m.index!,
      end = start + raw.length;
    if (overlaps(start, end)) continue;
    const digits = raw.replace(/\D/g, '');
    const explicit = raw.startsWith('+') && /^[1-9]\d{7,14}$/.test(digits);
    const indian =
      (!raw.startsWith('+') && /^[6-9]\d{9}$/.test(digits)) ||
      (raw.startsWith('+') && /^91[6-9]\d{9}$/.test(digits));
    if (explicit || indian)
      add(
        'PHONE',
        start,
        raw,
        indian ? '+91' + digits.slice(-10) : '+' + digits,
        'supported phone format',
      );
    else if (
      /^[2-9]\d{11}$/.test(digits) &&
      (/^\d{12}$/.test(raw) || /^\d{4} \d{4} \d{4}$/.test(raw))
    )
      add('AADHAAR', start, raw, digits, 'format match');
    else if (luhn(raw)) add('CARD', start, raw, digits, 'Luhn checksum passed');
    else {
      if (digits.length === 16) ignored++;
      occupied.fill(1, start, end);
    }
  }
  entities.sort((a, b) => a.start - b.start);
  const counts = Object.fromEntries(categories.map((c) => [c, 0])) as Record<Category, number>;
  const maps = new Map<Category, Map<string, string>>(categories.map((c) => [c, new Map()]));
  for (const e of entities) {
    counts[e.category]++;
    const map = maps.get(e.category)!;
    if (!map.has(e.key)) map.set(e.key, `${e.category}_${String(map.size + 1).padStart(2, '0')}`);
    e.token = map.get(e.key)!;
  }
  return { entities, ignored, counts };
}
export function replacement(e: Entity, raw: string, mode: Mode): string {
  if (mode === 'full') return '[REDACTED]';
  if (mode === 'pseudo') return e.token;
  switch (e.category) {
    case 'CARD':
    case 'AADHAAR':
      return 'XXXX-XXXX-' + e.key.slice(-4);
    case 'PHONE':
      return 'XXXXXX' + e.key.slice(-4);
    case 'PAN':
      return raw.slice(0, 5) + '****' + raw.slice(-1);
    case 'EMAIL': {
      const [local, domain] = raw.split('@');
      return (local.length > 2 ? local[0] + '***' + local.slice(-1) : '***') + '@' + domain;
    }
    case 'IP':
      return e.key.includes(':')
        ? e.key.split(':').slice(0, 2).join(':') + ':XXXX:XXXX:XXXX:XXXX:XXXX:XXXX'
        : e.key.split('.').slice(0, 2).join('.') + '.XXX.XXX';
  }
}
export function transform(
  text: string,
  result: Scan,
  mode: Mode,
  enabled: ReadonlySet<Category>,
): string {
  let out = '',
    position = 0;
  for (const e of result.entities) {
    out += text.slice(position, e.start);
    out += enabled.has(e.category)
      ? replacement(e, text.slice(e.start, e.end), mode)
      : text.slice(e.start, e.end);
    position = e.end;
  }
  return out + text.slice(position);
}
export function exportBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}
export function exportName(name: string): string {
  return name
    ? name.replace(/\.(txt|csv)$/i, '') +
        '_sanitized.' +
        (name.toLowerCase().endsWith('.csv') ? 'csv' : 'txt')
    : 'valkyrian_sanitized_output.txt';
}
