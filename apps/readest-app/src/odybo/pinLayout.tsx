// [odybo] Only layout preferences live here. Readest's Notebook owns pinning,
// visibility, tab switching, dictionary lookups, scroll and unpinning.
import React, { useEffect, useRef, useState } from 'react';
import { TopDictionary } from './topDictionary';
import { useDrag } from '@/hooks/useDrag';

type Edge = 'right' | 'left' | 'top';
type Layout = { edge: Edge; height: number; width: number };
const defaultHeight = 100 / 3;
const key = (narrow: boolean) => 'odybo.notebook.' + (narrow ? 'narrow' : 'wide');
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const load = (narrow: boolean, original: string): Layout => {
  const initial: Layout = {
    edge: narrow ? 'top' : 'right',
    height: defaultHeight,
    width: narrow ? 48 : parseFloat(original) || 25,
  };
  try {
    const stored = JSON.parse(localStorage.getItem(key(narrow)) || 'null');
    if (
      stored &&
      ['right', 'left', 'top'].includes(stored.edge) &&
      Number.isFinite(stored.height) &&
      Number.isFinite(stored.width)
    )
      // Old builds persisted 28/43 even when only the edge was changed.
      return {
        ...stored,
        height: stored.height === (narrow ? 43 : 28) ? defaultHeight : stored.height,
      };
  } catch {
    /* local storage unavailable */
  }
  return initial;
};

export function usePinLayout(pinned: boolean, dictionary: boolean, initialWidth: string) {
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const narrow = viewport.width < 640;
  const [layouts, setLayouts] = useState(
    () => [load(false, initialWidth), load(true, initialWidth)] as const,
  );
  useEffect(() => {
    const update = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const layout = layouts[narrow ? 1 : 0];
  const change = (patch: Partial<Layout>) => {
    const next = { ...layout, ...patch };
    setLayouts((old) => (narrow ? [old[0], next] : [next, old[1]]));
    try {
      localStorage.setItem(key(narrow), JSON.stringify(next));
    } catch {
      /* keep for this session */
    }
  };
  const active = pinned && (dictionary || narrow);
  const top = active && layout.edge === 'top';
  const left = active && layout.edge === 'left';
  const min = top
    ? Math.min(defaultHeight, Math.max(22, 19200 / viewport.height))
    : narrow
      ? Math.min(42, 16000 / viewport.width)
      : Math.max(15, Math.min(30, 24000 / viewport.width));
  const max = top ? 65 : narrow ? 57 : 45;
  const percent = clamp(top ? layout.height : layout.width, min, max);
  const resize = (value: number) => {
    const size = clamp(Math.round(value * 10) / 10, min, max);
    change(top ? { height: size } : { width: size });
  };
  // Measure from the actual panel edge: a pinned table of contents may precede it.
  const offset = useRef(0);
  const { handleDragStart, handleDragKeyDown } = useDrag(
    ({ clientX, clientY }) => {
      const pixels = offset.current + (top ? clientY : left ? clientX : -clientX);
      resize((100 * pixels) / (top ? window.innerHeight : window.innerWidth));
    },
    ({ key, step }) => {
      if (
        top ? key === 'ArrowLeft' || key === 'ArrowRight' : key === 'ArrowUp' || key === 'ArrowDown'
      )
        return;
      const grow = top ? 'ArrowDown' : left ? 'ArrowRight' : 'ArrowLeft';
      resize(percent + (key === grow ? 1 : -1) * step * 100);
    },
    ({ canceled }) => {
      if (canceled) resize(percent);
    },
    top ? 'row-resize' : 'col-resize',
  );
  const start = (e: React.MouseEvent | React.TouchEvent) => {
    const box = e.currentTarget.parentElement?.getBoundingClientRect();
    if (!box) return;
    const point = 'touches' in e ? e.touches[0] : e;
    if (!point) return;
    offset.current = top
      ? box.height - point.clientY
      : box.width - (left ? point.clientX : -point.clientX);
    handleDragStart(e);
  };
  const size = `${percent}%`;
  const style: React.CSSProperties = top
    ? {
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        maxWidth: '100%',
        height: size,
        // Android edge-to-edge gives .full-height a !important 100vh.
        // Clamp the actual panel and its drag handle to the same book boundary.
        maxHeight: size,
        minWidth: 0,
      }
    : {
        order: 0,
        position: 'relative',
        minWidth: narrow ? 'min(42vw, 10rem)' : 'min(30vw, 15rem)',
        width: size,
        maxWidth: max + '%',
        flexShrink: 0,
      };
  const handle: React.CSSProperties = {
    touchAction: 'none',
    zIndex: 5,
    ...(top
      ? { top: 'auto', left: 0, bottom: '-10px', width: '100%', height: 24, cursor: 'row-resize' }
      : left
        ? { left: 'auto', right: '-4px' }
        : {}),
  };
  const control = active ? (
    <>
      <style>{`
     .reader-content > .books-grid {min-width:0;order:${left ? 1 : 0}}
     .notebook-container .notebook-header {container-type:inline-size}
     @container (width < 16rem) { .notebook-header > :first-child {display:none} }
     .notebook-container .notebook-header > :last-child {gap:4px}
     .notebook-container .bottom-tab {overflow-x:auto}
     .notebook-container [data-odybo-switch] {max-width:100%;height:auto;white-space:normal}
     .notebook-container .notebook-header button:first-child {min-width:30px;min-height:30px}
     .notebook-container [data-dict-content] {overflow-wrap:anywhere}
     .notebook-container .drag-bar::after {content:'';position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);border-radius:4px;background:currentColor;opacity:.32;width:${top ? '64px' : '4px'};height:${top ? '5px' : '44px'}}
     ${
       top
         ? `
       .reader-content {position:relative}
       .notebook-container .bottom-tab {min-height:40px;height:40px}
       .notebook-container .bottom-tab > [role=button] {margin:2px 6px 6px;padding:4px}
       .notebook-container {padding-bottom:4px}
       .reader-content > .notebook-container {border-bottom:1px solid color-mix(in srgb,currentColor 16%,transparent)}
       .reader-content > .books-grid,:root .reader-content > .sidebar-container.z-20 {align-self:flex-end;height:calc(100% - ${size}) !important}
     `
         : ''
}
    `}</style>
      {top && dictionary && <TopDictionary />}
      <select
        aria-label='固定位置'
        title='固定位置'
        className='cursor-pointer rounded-lg bg-base-300 px-1 text-xs h-8'
        value={layout.edge}
        onChange={(e) => change({ edge: e.target.value as Edge })}
      >
        <option value='left'>左侧</option>
        <option value='top'>顶部</option>
        <option value='right'>右侧</option>
      </select>
    </>
  ) : null;
  return {
    active,
    narrow,
    top,
    left,
    control,
    style: active ? style : {},
    resize: active
      ? {
          style: handle,
          'aria-orientation': top ? ('vertical' as const) : ('horizontal' as const),
          'aria-valuenow': percent,
          'aria-valuemin': min,
          'aria-valuemax': max,
          onMouseDown: start,
          onTouchStart: start,
          onKeyDown: handleDragKeyDown,
        }
      : {},
  };
}
