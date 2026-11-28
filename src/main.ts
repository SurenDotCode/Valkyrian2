import './style.css';
import {
  categories,
  exportBytes,
  exportName,
  MAX_BYTES,
  type Category,
  type Mode,
} from './sanitizer';
import { SanitizationDocument } from './document';
import { createPanelRenderer, createDetailsRenderer } from './render';
import { uploadError, decodeUpload } from './files';
import { sample } from './sample';
import promptLog from '../PROMPT_LOG.md?raw';
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = el<HTMLTextAreaElement>('input'),
  output = el<HTMLPreElement>('output'),
  highlights = el<HTMLPreElement>('highlights');
const file = el<HTMLInputElement>('file'),
  mode = el<HTMLSelectElement>('mode');
const enabled = new Set<Category>(categories);
const documentState = new SanitizationDocument();
const renderRaw = createPanelRenderer(highlights);
const renderOutput = createPanelRenderer(output);
const detailPanel = el<HTMLDetailsElement>('detection-details');
const renderDetails = createDetailsRenderer(detailPanel, el('entities'));
detailPanel.ontoggle = () => renderDetails(documentState.detections, enabled);
let filename = '',
  sanitized = '',
  revision = 0,
  outputRevision = 0,
  copyTimer: ReturnType<typeof setTimeout>;
let reader: FileReader | undefined;
function status(message: string) {
  el('statusbox').hidden = !message;
  el('status').textContent = message;
}
function invalidate() {
  revision++;
  if (reader?.readyState === FileReader.LOADING) reader.abort();
  reader = undefined;
  clearTimeout(copyTimer);
  el('copy').textContent = 'Copy Output';
}
function replaceDocument(text = '', name = '') {
  invalidate();
  documentState.replace(text);
  filename = name;
  input.value = text;
  file.value = '';
  render();
}
function reset(message = '') {
  replaceDocument();
  status(message);
}
function render() {
  if (el('status').textContent === 'Output copied to clipboard.') status('');
  outputRevision++;
  clearTimeout(copyTimer);
  el('copy').textContent = 'Copy Output';
  const { text, detections } = documentState;
  const active = detections.entities.filter((e) => enabled.has(e.category)).length;
  sanitized = documentState.output(mode.value as Mode, enabled);
  renderRaw(text, detections, enabled, null);
  renderOutput(text, detections, enabled, mode.value as Mode);
  el('totals').textContent = `${detections.entities.length} detected · ${active} active redactions`;
  el('ignored').textContent = `Non-Luhn IDs Ignored: ${detections.ignored}`;
  el('size').textContent = `${text.length.toLocaleString()} characters`;
  for (const c of categories) {
    const b = el<HTMLButtonElement>('filter-' + c);
    b.textContent = `${c} ${detections.counts[c]}`;
    b.setAttribute('aria-label', `${b.textContent} filter`);
    b.setAttribute('aria-pressed', String(enabled.has(c)));
  }
  const hasText = Boolean(text.trim());
  for (const id of ['copy', 'download', 'auditexport'])
    el<HTMLButtonElement>(id).disabled = !hasText;
  renderDetails(detections, enabled);
  highlights.scrollTop = input.scrollTop;
  highlights.scrollLeft = input.scrollLeft;
}
for (const c of categories) {
  const b = document.createElement('button');
  b.id = 'filter-' + c;
  b.className = c;
  b.setAttribute('aria-label', `${c} filter`);
  b.onclick = () => {
    if (enabled.has(c)) enabled.delete(c);
    else enabled.add(c);
    render();
  };
  el('filters').append(b);
}
input.addEventListener('input', () => {
  invalidate();
  filename = '';
  if (exportBytes(input.value).length > MAX_BYTES) {
    reset('Input exceeds 512 KiB. Paste a smaller document or load the sample.');
    return;
  }
  documentState.replace(input.value);
  status('');
  render();
});
mode.onchange = render;
el('sample').onclick = () => {
  replaceDocument(sample);
  status('Fictional sample loaded. Review detections before sharing.');
};
el('recover').onclick = () => el<HTMLButtonElement>('sample').click();
el('dismiss').onclick = () => status('');
el('clear').onclick = () => {
  reset('Document cleared from this workbench.');
  input.focus();
};
el('upload').onclick = () => file.click();
file.onchange = () => {
  const chosen = file.files?.[0];
  if (!chosen) return;
  reset();
  const current = revision;
  const error = uploadError(chosen);
  if (error) {
    status(error);
    return;
  }
  const pending = new FileReader();
  reader = pending;
  pending.onerror = () => {
    if (current === revision) reset('File could not be read. Try another file or load the sample.');
  };
  pending.onload = () => {
    if (current !== revision) return;
    let text: string;
    try {
      text = decodeUpload(pending.result as ArrayBuffer);
    } catch (error) {
      reset((error as Error).message);
      return;
    }
    replaceDocument(text, chosen.name);
    status(`Loaded ${chosen.name}. Original newlines and UTF-8 BOM are retained until editing.`);
  };
  pending.readAsArrayBuffer(chosen);
};
function download(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
el('download').onclick = () =>
  download(
    exportBytes(sanitized),
    exportName(filename),
    filename.toLowerCase().endsWith('.csv') ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8',
  );
el('auditexport').onclick = () =>
  download(
    exportBytes(
      JSON.stringify(
        {
          timestamp: new Date().toISOString(),
          mode: mode.value,
          enabledCategories: [...enabled],
          detected: documentState.detections.counts,
          activeRedactions: documentState.detections.entities.filter((e) => enabled.has(e.category))
            .length,
          nonLuhnIdsIgnored: documentState.detections.ignored,
        },
        null,
        2,
      ),
    ),
    'valkyrian_audit.json',
    'application/json',
  );
el('copy').onclick = async () => {
  const current = outputRevision;
  try {
    await navigator.clipboard.writeText(sanitized);
    if (current !== outputRevision) return;
    el('copy').textContent = 'Copied';
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      el('copy').textContent = 'Copy Output';
    }, 2000);
    status('Output copied to clipboard.');
  } catch {
    if (current === outputRevision)
      status('Clipboard unavailable. Use Download Sanitized File or select and copy the output.');
  }
};
input.onscroll = () => {
  highlights.scrollTop = input.scrollTop;
  highlights.scrollLeft = input.scrollLeft;
  if (el<HTMLInputElement>('sync').checked)
    output.scrollTop =
      (input.scrollTop / Math.max(1, input.scrollHeight - input.clientHeight)) *
      (output.scrollHeight - output.clientHeight);
};
output.onscroll = () => {
  if (el<HTMLInputElement>('sync').checked)
    input.scrollTop =
      (output.scrollTop / Math.max(1, output.scrollHeight - output.clientHeight)) *
      (input.scrollHeight - input.clientHeight);
};
const dialog = el<HTMLDialogElement>('dialog');
el('prompttext').textContent = promptLog;
dialog.onkeydown = (e) => {
  if (e.key !== 'Tab') return;
  const first = el('close'),
    last = el('prompttext');
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
};
el('prompt').onclick = () => dialog.showModal();
el('close').onclick = () => dialog.close();
dialog.onclose = () => el('prompt').focus();
function tab(which: 'raw' | 'out') {
  for (const name of ['raw', 'out']) {
    el(name + 'pane').classList.toggle('mobile-hidden', name !== which);
    el(name + 'tab').setAttribute('aria-selected', String(name === which));
    el(name + 'tab').tabIndex = name === which ? 0 : -1;
  }
}
for (const name of ['raw', 'out'] as const) {
  el(name + 'tab').onclick = () => tab(name);
  el(name + 'tab').onkeydown = (e) => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      const next =
        e.key === 'Home' ? 'raw' : e.key === 'End' ? 'out' : name === 'raw' ? 'out' : 'raw';
      tab(next);
      el(next + 'tab').focus();
    }
  };
}
const narrowLayout = matchMedia('(max-width: 767px)');
function updatePaneRoles() {
  for (const name of ['raw', 'out']) {
    const pane = el(name + 'pane');
    pane.setAttribute('role', narrowLayout.matches ? 'tabpanel' : 'group');
    if (narrowLayout.matches) {
      pane.setAttribute('aria-labelledby', name + 'tab');
      pane.removeAttribute('aria-label');
    } else {
      pane.removeAttribute('aria-labelledby');
      pane.setAttribute('aria-label', name === 'raw' ? 'Raw Input' : 'Sanitized Output');
    }
  }
}
narrowLayout.addEventListener('change', updatePaneRoles);
updatePaneRoles();
tab('raw');
render();
