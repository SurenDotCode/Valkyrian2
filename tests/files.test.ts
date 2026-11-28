import { test, expect } from 'vitest';
import { uploadError, decodeUpload } from '../src/files';
import { MAX_BYTES } from '../src/sanitizer';

test('upload metadata enforces size before reading and permits case-insensitive formats', () => {
  expect(uploadError({ name: 'data.CsV', size: MAX_BYTES })).toBeNull();
  expect(uploadError({ name: 'data.txt', size: MAX_BYTES + 1 })).toContain('512 KiB');
  expect(uploadError({ name: 'data.csv.exe', size: 1 })).toContain('Unsupported');
});
test('upload decoding preserves every UTF-8 byte outside transformation', () => {
  const text = '\uFEFF"Zoë",\t"a@example.com"\r\n';
  expect(decodeUpload(new TextEncoder().encode(text).buffer)).toBe(text);
});
test('invalid encoding and whitespace files produce explicit failure', () => {
  expect(() => decodeUpload(new Uint8Array([0xff]).buffer)).toThrow('not valid UTF-8');
  expect(() => decodeUpload(new TextEncoder().encode('\uFEFF \t\r\n').buffer)).toThrow(
    'File is empty',
  );
});
