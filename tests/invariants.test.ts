import { test, expect } from 'vitest';
import { isIP } from 'node:net';
import { expandIP, scan, transform, categories } from '../src/sanitizer';

test('IP validation agrees with the independent Node oracle across deterministic families', () => {
  const cases = [
    '::',
    '::1',
    '::ffff:192.0.2.1',
    '2001:db8::',
    '1:2:3:4:5:6:7:8',
    '1:2:3:4:5:6:7:8:9',
  ];
  for (let octet = 0; octet <= 300; octet++) cases.push(`192.0.2.${octet}`);
  for (let value = 0; value < 128; value++)
    cases.push(`2001:db8::${value.toString(16)}`, `2001:db8:::${value.toString(16)}`);
  for (const address of cases)
    expect(expandIP(address) !== null, address).toBe(isIP(address) !== 0);
});

test('accepted spans remain ordered and original slices reconstruct generated documents exactly', () => {
  const values = [
    'a@example.com',
    '9876543210',
    '4111111111111111',
    'ABCDE1234F',
    '234567890123',
    '2001:db8::1',
  ];
  for (let rotation = 0; rotation < values.length; rotation++) {
    const input =
      '\uFEFF' + [...values.slice(rotation), ...values.slice(0, rotation)].join(',\r\n');
    const found = scan(input);
    expect(found.entities).toHaveLength(6);
    let end = 0;
    for (const entity of found.entities) {
      expect(entity.start).toBeGreaterThanOrEqual(end);
      expect(entity.end).toBeGreaterThan(entity.start);
      end = entity.end;
    }
    expect(transform(input, found, 'full', new Set())).toBe(input);
    expect(transform(input, found, 'full', new Set(categories))).toBe(
      '\uFEFF' + Array(6).fill('[REDACTED]').join(',\r\n'),
    );
  }
});
