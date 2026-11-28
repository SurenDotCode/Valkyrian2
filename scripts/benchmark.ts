import { scan } from '../src/sanitizer';
import { sample } from '../src/sample';
import { performance } from 'node:perf_hooks';

for (const [name, fixture] of [
  ['sample repeated 100 times', sample.repeat(100)],
  ['unbroken ASCII token at input limit', 'a'.repeat(512 * 1024)],
  ['sample repeated 1000 times', sample.repeat(1000)],
] as const) {
  scan(fixture);
  const times = Array.from({ length: 10 }, () => {
    const start = performance.now();
    scan(fixture);
    return performance.now() - start;
  }).sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      fixture: name,
      bytes: Buffer.byteLength(fixture),
      node: process.version,
      platform: process.platform,
      warmups: 1,
      samples: 10,
      medianMs: (times[4] + times[5]) / 2,
      minMs: times[0],
      maxMs: times[9],
    }),
  );
}
