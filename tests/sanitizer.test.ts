import { test, expect } from 'vitest';
import {
  scan,
  transform,
  categories,
  replacement,
  expandIP,
  exportBytes,
  exportName,
  luhn,
} from '../src/sanitizer';
import { sample } from '../src/sample';
const all = new Set(categories);
test('Luhn rejects an altered card and trivial repeated digits', () => {
  expect(luhn('4111 1111 1111 1111')).toBe(true);
  expect(luhn('4111 1111 1111 1112')).toBe(false);
  expect(luhn('0000000000000000')).toBe(false);
});
test('valid card masks once; rejected maximal ID remains entirely intact', () => {
  const text = '4111 1111 1111 1111,4111 1111 1111 1112';
  const s = scan(text);
  expect(s.counts.CARD).toBe(1);
  expect(s.ignored).toBe(1);
  expect(transform(text, s, 'full', all)).toBe('[REDACTED],4111 1111 1111 1112');
});
test('numeric boundaries preserve CSV fields, lines and alphanumeric IDs', () => {
  const text =
    '2345 6789 0123,4111,1111,1111,1111\n4111\n1111\n1111\n1111\nXABCDE1234FY X4111111111111111Y';
  const s = scan(text);
  expect(s.entities.map((e) => e.category)).toEqual(['AADHAAR']);
  expect(transform(text, s, 'full', all)).toBe(text.replace('2345 6789 0123', '[REDACTED]'));
});
test('equivalent emails phones and IPv6 share stable per-type tokens across filters', () => {
  const text =
    'A+tag@example.com a+TAG@EXAMPLE.COM,9876543210,+91 98765 43210,2001:db8::1,2001:0db8:0:0:0:0:0:1';
  const s = scan(text);
  expect(s.entities.map((e) => e.token)).toEqual([
    'EMAIL_01',
    'EMAIL_01',
    'PHONE_01',
    'PHONE_01',
    'IP_01',
    'IP_01',
  ]);
  expect(s.counts.EMAIL).toBe(2);
  expect(transform(text, s, 'pseudo', new Set(['IP']))).toBe(
    'A+tag@example.com a+TAG@EXAMPLE.COM,9876543210,+91 98765 43210,IP_01,IP_01',
  );
  expect(transform(text, s, 'pseudo', all)).toBe('EMAIL_01 EMAIL_01,PHONE_01,PHONE_01,IP_01,IP_01');
});
test('disabled categories retain whole values without rediscovery', () => {
  const text = '4111 1111 1111 1111,2345 6789 0123,+91 98765 43210';
  expect(transform(text, scan(text), 'full', new Set(['EMAIL']))).toBe(text);
});
test('IPv4 and IPv6 validate whole candidates including mapped addresses', () => {
  expect(expandIP('::ffff:192.0.2.128')).toBe('0000:0000:0000:0000:0000:ffff:c000:0280');
  expect(scan('::ffff:192.0.2.128').counts.IP).toBe(1);
  for (const bad of ['999.1.2.3', '1.2.3.4.5', '2001:db8:::1', '2001:gggg::1', '::ffff:999.1.2.3'])
    expect(scan(bad).entities).toEqual([]);
});
test('partial masks have exact documented outputs', () => {
  const values = [
    '4111111111111111',
    '234567890123',
    '9876543210',
    'ABCDE1234F',
    '192.168.1.2',
    '2001:db8::1',
    'mira@example.com',
    'ab@example.com',
    'a@example.com',
  ];
  expect(
    values.map((v) => {
      const e = scan(v).entities[0];
      return replacement(e, v, 'partial');
    }),
  ).toEqual([
    'XXXX-XXXX-1111',
    'XXXX-XXXX-0123',
    'XXXXXX3210',
    'ABCDE****F',
    '192.168.XXX.XXX',
    '2001:0db8:XXXX:XXXX:XXXX:XXXX:XXXX:XXXX',
    'm***a@example.com',
    '***@example.com',
    '***@example.com',
  ]);
});
test('explicit international phone takes precedence over a Luhn-like candidate', () => {
  expect(scan('+44 7700 900123').entities[0].category).toBe('PHONE');
  expect(scan('07700900123').entities).toHaveLength(0);
});
test('export bytes preserve BOM quoted CSV escaped quotes UTF-8 tabs CRLF and trailing newline', () => {
  const text = '\uFEFF"name","note","email"\r\n"Zoë","said ""hi""\t","mira@example.com"\r\n,,\r\n';
  const expected = '\uFEFF"name","note","email"\r\n"Zoë","said ""hi""\t","[REDACTED]"\r\n,,\r\n';
  expect(exportBytes(transform(text, scan(text), 'full', all))).toEqual(
    new TextEncoder().encode(expected),
  );
  expect(exportName('My.Data.CSV')).toBe('My.Data_sanitized.csv');
  expect(exportName('')).toBe('valkyrian_sanitized_output.txt');
});
test('fictional sample has reproducible occurrence counts and ignored IDs', () => {
  expect(scan(sample).counts).toEqual({ EMAIL: 3, PHONE: 2, CARD: 1, PAN: 1, AADHAAR: 2, IP: 2 });
  expect(scan(sample).ignored).toBe(2);
});
test('untrusted HTML stays data and replacement tokens are never rescanned', () => {
  const text = '<script>alert("x")</script> mira@example.com';
  expect(transform(text, scan(text), 'pseudo', all)).toBe('<script>alert("x")</script> EMAIL_01');
});
test('empty and whitespace documents produce no detections', () => {
  expect(scan('').entities).toEqual([]);
  expect(scan(' \r\n\t').entities).toEqual([]);
});

test('quoted emails exclude punctuation while internal apostrophes remain supported', () => {
  const text = "'mira@example.com', o'connor@example.com";
  expect(transform(text, scan(text), 'full', all)).toBe("'[REDACTED]', [REDACTED]");
});
test('IP scanner accepts bare compression and rejects malformed maximal tokens', () => {
  for (const value of ['::', '::1', '2001:db8::', '2001:db8::1', '::ffff:192.0.2.128'])
    expect(scan(value).counts.IP).toBe(1);
  for (const value of ['2001:db8::1::', '192.168..1.2', '2001:db8::1%bad', 'a192.168.1.2'])
    expect(scan(value).entities).toHaveLength(0);
});
test('international and national numbers cannot share a pseudonym accidentally', () => {
  const s = scan('+98 7654 3210,9876543210');
  expect(s.entities.map((e) => e.token)).toEqual(['PHONE_01', 'PHONE_02']);
});

test('Luhn accepts every supported card length and rejects out-of-range lengths', () => {
  const cards = [
    '4000000000006',
    '40000000000002',
    '378282246310005',
    '4111111111111111',
    '40000000000000006',
    '400000000000000002',
    '4000000000000000006',
  ];
  for (const card of cards) {
    expect(luhn(card)).toBe(true);
    expect(scan(card).counts.CARD).toBe(1);
    expect(luhn(card.slice(0, -1) + ((Number(card.at(-1)) + 1) % 10))).toBe(false);
  }
  expect(luhn('400000000002')).toBe(false);
  expect(luhn('40000000000000000002')).toBe(false);
});
test('large plain tokens and dense documents preserve maximal boundaries', () => {
  expect(scan('a'.repeat(512 * 1024)).entities).toEqual([]);
  const s = scan('a@example.com,4111111111111112\n'.repeat(2000));
  expect(s.counts.EMAIL).toBe(2000);
  expect(s.ignored).toBe(2000);
  expect(s.entities.every((e) => e.token === 'EMAIL_01')).toBe(true);
});
test('LF and missing trailing newline exports preserve original bytes', () => {
  for (const text of [
    '"a@example.com",\t"Zoë"',
    '"a@example.com",\t"Zoë"\n',
    '"a@example.com",\t"Zoë"\r\n',
  ]) {
    expect(exportBytes(transform(text, scan(text), 'full', all))).toEqual(
      new TextEncoder().encode(text.replace('a@example.com', '[REDACTED]')),
    );
  }
});
test('IPv4 sentence punctuation and expanded IPv6 are validated conservatively', () => {
  expect(transform('At 192.0.2.1.', scan('At 192.0.2.1.'), 'full', all)).toBe('At [REDACTED].');
  for (const bad of [
    '01.2.3.4',
    '2001:db8:0:0:0:0:1',
    '2001:db8:0:0:0:0:0:0:1',
    '12345::1',
    ':2001:db8:0:0:0:0:0:1',
  ])
    expect(expandIP(bad)).toBeNull();
});

test('maximal email token boundaries handle long punctuation-heavy non-emails', () => {
  for (const token of ["a'", 'a!', 'a.', 'a+'])
    expect(scan(token.repeat(262144)).entities).toEqual([]);
});
