import { scan, transform, type Category, type Mode, type Scan } from './sanitizer';

/** One in-memory document. Presentation changes reuse its accepted spans. */
export class SanitizationDocument {
  private source = '';
  private accepted: Scan;

  constructor(private readonly detect: typeof scan = scan) {
    this.accepted = detect('');
  }

  get text(): string {
    return this.source;
  }
  get detections(): Scan {
    return this.accepted;
  }

  replace(text: string): void {
    if (text === this.source) return;
    this.source = text;
    this.accepted = this.detect(text);
  }

  output(mode: Mode, enabled: ReadonlySet<Category>): string {
    return transform(this.source, this.accepted, mode, enabled);
  }
}
