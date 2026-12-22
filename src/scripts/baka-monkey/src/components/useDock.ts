import { useRef, useState, type PointerEvent } from 'react';
import { getStoredValue, setStoredValue } from '../api';

export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

// Store an edge pair, never pixel coordinates that can move off-screen when
// the panel changes size, the user zooms or the window moves between screens.
export function useDock(site: string) {
  const key = `dock_corner.${site}`;
  const [corner, setCorner] = useState<Corner>(() => getStoredValue(key, 'bottom-right'));
  const [collapsed, setCollapsed] = useState(() => getStoredValue(`dock_collapsed.${site}`, window.innerWidth < 520));
  const dock = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const dragged = useRef(false);

  function setPosition(next: Corner) {
    setCorner(next);
    setStoredValue(key, next);
  }

  function finish() {
    drag.current = null;
    dock.current?.style.removeProperty('translate');
  }

  return {
    dock, corner, setPosition, collapsed,
    setCollapsed(next: boolean) {
      setCollapsed(next);
      setStoredValue(`dock_collapsed.${site}`, next);
    },
    handle: {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (!event.isPrimary || event.button !== 0) return;
        // A native link/image drag underneath the moving dock cancels capture.
        event.preventDefault();
        dragged.current = false;
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const start = drag.current;
        if (start?.id !== event.pointerId || !dock.current) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (!start.moved && Math.hypot(dx, dy) < 6) return;
        start.moved = true;
        dock.current.style.translate = `${dx}px ${dy}px`;
      },
      onPointerUp(event: PointerEvent<HTMLElement>) {
        if (drag.current?.id !== event.pointerId) return;
        if (drag.current.moved) {
          dragged.current = true;
          const top = event.clientY < window.innerHeight / 2;
          const left = event.clientX < window.innerWidth / 2;
          setPosition(top ? left ? 'top-left' : 'top-right' : left ? 'bottom-left' : 'bottom-right');
        }
        finish();
      },
      onLostPointerCapture: finish,
    },
    dragged,
  };
}
