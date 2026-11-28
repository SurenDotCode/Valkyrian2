import { MAX_BYTES } from './sanitizer';

/** Validate metadata before FileReader touches the input bytes. */
export function uploadError(file: { name: string; size: number }): string | null {
  if (!/\.(txt|csv)$/i.test(file.name)) {
    return 'Unsupported file. Choose a UTF-8 .txt or .csv file, or load the sample.';
  }
  if (file.size > MAX_BYTES) {
    return 'File exceeds 512 KiB. Choose a smaller file or load the sample.';
  }
  return null;
}

/** Keep BOM/newlines intact. Decode errors never become a successful document. */
export function decodeUpload(bytes: ArrayBuffer): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error('File is not valid UTF-8. Save it as UTF-8 and retry, or load the sample.');
  }
  if (!text.trim()) throw new Error('File is empty. Choose a file with text or load the sample.');
  return text;
}
