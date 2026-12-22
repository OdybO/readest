import { useState } from 'react';
import { Toggle } from '@/components/primitives/toggle';

export const columnsEvent = 'odybo:top-columns';
const key = 'odybo.topColumns';
export function columnsEnabled() {
  try {
    return localStorage.getItem(key) !== 'off';
  } catch {
    return true;
  }
}
export function ColumnsToggle() {
  const [enabled, set] = useState(columnsEnabled);
  return (
    <Toggle
      checked={enabled}
      onChange={() => {
        localStorage.setItem(key, enabled ? 'off' : 'on');
        set(!enabled);
        window.dispatchEvent(new Event(columnsEvent));
      }}
    />
  );
}
