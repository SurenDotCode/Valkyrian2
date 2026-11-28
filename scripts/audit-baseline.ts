import { scan } from '../src/sanitizer';
import { performance } from 'node:perf_hooks';
for (const size of [4000, 8000, 16000]) {
  const start = performance.now();
  scan('a'.repeat(size));
  console.log(
    JSON.stringify({ fixture: 'unbroken ASCII token', bytes: size, ms: performance.now() - start }),
  );
}
