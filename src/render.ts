import { replacement, type Category, type Mode, type Scan } from './sanitizer';

/** Safe text-only rendering, cached independently for each editor pane. */
export function createPanelRenderer(target: HTMLElement) {
  let previousScan: Scan | undefined;
  let previousOptions = '';

  return (text: string, scan: Scan, enabled: ReadonlySet<Category>, mode: Mode | null) => {
    const options = `${mode ?? 'original'}:${[...enabled].sort().join(',')}`;
    if (scan === previousScan && options === previousOptions) return;

    const content = document.createDocumentFragment();
    let position = 0;
    for (const entity of scan.entities) {
      content.append(document.createTextNode(text.slice(position, entity.start)));
      const raw = text.slice(entity.start, entity.end);
      const active = enabled.has(entity.category);
      const displayed = mode && active ? replacement(entity, raw, mode) : raw;
      if (active) {
        const mark = document.createElement('mark');
        mark.className = entity.category;
        mark.title = `${entity.category} \u00b7 ${entity.validation}`;
        mark.textContent = displayed;
        content.append(mark);
      } else content.append(document.createTextNode(displayed));
      position = entity.end;
    }
    content.append(document.createTextNode(text.slice(position)));
    target.replaceChildren(content);
    previousScan = scan;
    previousOptions = options;
  };
}

/** Details are generated on demand; closed lists need no per-entity DOM work. */
export function createDetailsRenderer(container: HTMLDetailsElement, list: HTMLElement) {
  let previousScan: Scan | undefined;
  let previousFilters = '';
  return (scan: Scan, enabled: ReadonlySet<Category>) => {
    if (!container.open) {
      list.replaceChildren();
      previousScan = undefined;
      return;
    }
    const filters = [...enabled].sort().join(',');
    if (scan === previousScan && filters === previousFilters) return;
    const rows = document.createDocumentFragment();
    for (const entity of scan.entities) {
      const row = document.createElement('li');
      row.textContent = `${entity.category} \u00b7 characters ${entity.start + 1}\u2013${entity.end} \u00b7 ${entity.validation} \u00b7 ${enabled.has(entity.category) ? 'enabled' : 'excluded'} \u00b7 ${entity.token}`;
      rows.append(row);
    }
    list.replaceChildren(rows);
    previousScan = scan;
    previousFilters = filters;
  };
}
