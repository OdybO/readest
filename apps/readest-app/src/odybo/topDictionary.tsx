// The React notebook and dictionary controls stay mounted. Only rearrange the
// provider's own DOM, restoring the exact nodes (and listeners) on undock.
import { useLayoutEffect, useRef } from 'react';

const originals = new WeakMap<HTMLElement, () => void>();
const contextLabels = ['整句翻译', '整句原文', '原句', '词组短语', '时态', '句子拆解', '难点'];
const breakpoint = '(min-width: 760px)';

function column(name: string, label: string) {
  const el = document.createElement('div');
  el.className = 'odybo-' + name;
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', label);
  el.tabIndex = 0;
  return el;
}

export function layoutDockedAnswer(card: HTMLElement) {
  if (!card.hasAttribute('data-odybo-docked')) return;
  const root = card.querySelector<HTMLElement>(':scope > [data-odybo-answer]');
  if (
    !root ||
    originals.has(root) ||
    !card.closest('.notebook-container')?.querySelector('[data-odybo-top]')
  )
    return;
  const outer = [...card.children];
  const nodes = [...root.children];
  const pronunciation = root.querySelector(':scope > [data-odybo-sounds]');
  const choices = card.querySelector(':scope > div:has([data-odybo-switch])');
  const bar = document.createElement('div');
  bar.className = 'odybo-cardbar';
  if (choices) bar.append(choices);
  if (pronunciation) bar.append(pronunciation);
  if (bar.childElementCount) card.prepend(bar);
  if (window.matchMedia(breakpoint).matches) {
    const meaning = column('definition', '释义和用法');
    const context = column('context', '语境和原句');
    const groups = new Map<string, Element[]>();
    let label = '';
    for (const node of root.children) {
      if (node.hasAttribute('data-odybo-section')) label = node.getAttribute('data-odybo-section')!;
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label)!.push(node);
    }
    for (const [name, items] of groups) if (!contextLabels.includes(name)) meaning.append(...items);
    for (const name of contextLabels) context.append(...(groups.get(name) ?? []));
    for (const child of outer) if (child !== root && child !== choices) meaning.append(child);
    root.append(meaning);
    if (context.childElementCount) root.append(context);
    root.classList.add('odybo-columns');
  }
  originals.set(root, () => {
    root.classList.remove('odybo-columns');
    root.replaceChildren(...nodes);
    card.replaceChildren(...outer);
    originals.delete(root);
  });
}

export function TopDictionary() {
  const ref = useRef<HTMLStyleElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current?.closest('.notebook-container');
    if (!panel) return;
    const query = window.matchMedia(breakpoint);
    const restore = () =>
      panel
        .querySelectorAll<HTMLElement>('[data-odybo-docked] > [data-odybo-answer]')
        .forEach((root) => originals.get(root)?.());
    const arrange = () => {
      restore();
      panel.querySelectorAll<HTMLElement>('[data-odybo-docked]').forEach(layoutDockedAnswer);
    };
    arrange();
    query.addEventListener('change', arrange);
    return () => {
      query.removeEventListener('change', arrange);
      restore();
    };
  }, []);
  return (
    <style ref={ref} data-odybo-top=''>
      {css}
    </style>
  );
}

// This stylesheet exists only while the dictionary is pinned at the top.
const css = `
.notebook-container:has([data-odybo-top]):has([data-odybo-answer]) {
 display:grid;grid-template-columns:auto minmax(0,1fr) auto;grid-template-rows:auto minmax(0,1fr);
 padding-bottom:9px;
}
.notebook-container:has([data-odybo-top]):has([data-odybo-answer]) > .select-text {display:contents}
.notebook-container:has([data-odybo-top]) .notebook-header > :first-child {display:none}
.notebook-container:has([data-odybo-top]) .notebook-header {container-type:normal;padding:0 8px; height:42px}
.notebook-container:has([data-odybo-top]) > .select-text:has([data-odybo-answer]) > :first-child {
 display:flex;align-items:center;min-width:0;gap:10px;padding:0;grid-column:2;grid-row:1;
}
.notebook-container:has([data-odybo-top]) > .select-text > :first-child > :first-child {width:auto;min-width:0;padding:0}
.notebook-container:has([data-odybo-top]) > .select-text > :first-child > :first-child > div:not(:has(button)):empty,
.notebook-container:has([data-odybo-top]) > .select-text > :first-child > :first-child > div:has(> div:empty) {display:none}
.notebook-container:has([data-odybo-top]) > .select-text > :first-child > :nth-child(2) {flex-shrink:0;padding:0;gap:5px}
.notebook-container:has([data-odybo-top]) > .select-text > :first-child > :nth-child(2) button {min-height:27px;padding-inline:9px}
.notebook-container:has([data-odybo-top]) > .select-text > :last-child {grid-column:1/-1;grid-row:2;min-width:0;border-top:1px solid color-mix(in srgb,currentColor 12%, transparent)}
.notebook-container:has([data-odybo-top]) > :last-child {grid-column:3;grid-row:1;align-self:center}
.notebook-container:has([data-odybo-top]) .bottom-tab {border:0;padding-right:5px}
.notebook-container:has([data-odybo-top]) .bottom-tab > [role=button]{min-width:36px;margin:4px 1px}
.notebook-container:has([data-odybo-top]) section:has([data-odybo-answer]){padding:0}
.notebook-container:has([data-odybo-top]) section:has([data-odybo-answer]) > h3 {display:none}
.notebook-container:has([data-odybo-top]) [data-odybo-docked]:has([data-odybo-answer]) {padding:0 14px}
.notebook-container:has([data-odybo-top]) [data-odybo-docked]:has([data-odybo-answer])+div {margin:0 14px}
.odybo-cardbar {display:flex;align-items:center;flex-wrap:wrap;gap:4px 20px;padding:5px 0}
.odybo-cardbar > div {margin:0}
.odybo-cardbar [data-odybo-sounds] {flex:1 1 auto;font-size:.91em}
.odybo-cardbar [data-odybo-switch] {min-height:27px;font-size:.83em}
.notebook-container:has([data-odybo-top]) [data-odybo-section] {margin-top:6px!important}
.notebook-container:has([data-odybo-top]) [data-odybo-section]:first-child {margin-top:0!important}
@media (min-width:760px){
 .notebook-container:has([data-odybo-top]) :is(section,ul,li,[data-testid=dict-card]):has(.odybo-columns) {height:100%;min-height:0;flex-shrink:0}
 .notebook-container:has([data-odybo-top]) [data-odybo-docked]:has(.odybo-columns){height:100%;display:flex;flex-direction:column}
 .odybo-columns {display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);flex:1;min-height:0;line-height:1.48!important}
 .odybo-columns > div {overflow-y:auto;overscroll-behavior:contain;min-height:0;scrollbar-width:thin;padding:2px 14px 9px 0;cursor:auto}
 .odybo-columns > :only-child {grid-column:1/-1}
 .odybo-columns > .odybo-context {padding-left:18px;padding-right:6px;border-left:1px solid color-mix(in srgb,currentColor 16%,transparent)}
}
@media (max-width:759px){
 .notebook-container:has([data-odybo-top]):has([data-odybo-answer]) {grid-template-rows:auto auto minmax(0,1fr)}
 .notebook-container:has([data-odybo-top]) > .select-text:has([data-odybo-answer]) > :first-child {grid-column:1/-1;grid-row:2;padding:0 10px 4px;justify-content:space-between}
 .notebook-container:has([data-odybo-top]) > .select-text > :last-child {grid-row:3}
 .odybo-cardbar [data-odybo-sounds] > div {column-gap:12px!important}
 .odybo-cardbar [data-odybo-sounds] {font-size:.83em}
}
`;
