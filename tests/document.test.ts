import { test, expect, vi } from 'vitest';
import { SanitizationDocument } from '../src/document';
import { scan, categories } from '../src/sanitizer';

test('mode and filter changes reuse detection and document replacement resets pseudonyms', () => {
  const detect = vi.fn(scan),
    document = new SanitizationDocument(detect),
    all = new Set(categories);
  document.replace('a@example.com,b@example.com');
  expect(detect).toHaveBeenCalledTimes(2);
  expect(document.output('pseudo', all)).toBe('EMAIL_01,EMAIL_02');
  expect(document.output('partial', all)).toBe('***@example.com,***@example.com');
  expect(document.output('full', new Set())).toBe('a@example.com,b@example.com');
  document.replace('a@example.com,b@example.com');
  expect(detect).toHaveBeenCalledTimes(2);
  document.replace('b@example.com');
  expect(document.output('pseudo', all)).toBe('EMAIL_01');
  document.replace('');
  expect(document.text).toBe('');
  expect(document.detections.entities).toEqual([]);
  expect(document.output('full', all)).toBe('');
});
