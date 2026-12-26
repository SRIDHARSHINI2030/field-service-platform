"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

const FAR_ENOUGH = 5;

interface Spot {
  technicianId: number;
  /** How far along the row the pointer is, from 0 to 1, and the left edge of what is being dragged. */
  pointer: number;
  edge: number;
}

interface Start<Item> {
  item: Item;
  x: number;
  y: number;
  /** Where the item was picked up, counted from its left edge. */
  inside: number;
  moving: boolean;
}

/**
 * Dragging with the mouse or a pen. Fingers scroll the page instead, and everything a drag does can be
 * done with the form above the board. The browser's own drag and drop is not used, because Firefox does
 * not start it on buttons.
 */
export function useDrag<Item>(on: { over: (item: Item, spot: Spot | null) => void; drop: (item: Item, spot: Spot | null) => void }) {
  const start = useRef<Start<Item> | null>(null);
  const justDropped = useRef(false);
  const [dragging, setDragging] = useState(false);
  const latest = useRef(on);
  useEffect(() => {
    latest.current = on;
  });

  useEffect(() => {
    const spotAt = (event: PointerEvent, { inside }: Start<Item>): Spot | null => {
      const row = document.elementsFromPoint(event.clientX, event.clientY).find((element) => element instanceof HTMLElement && element.dataset.technician);
      if (!(row instanceof HTMLElement)) return null;
      const box = row.getBoundingClientRect();
      return { technicianId: Number(row.dataset.technician), pointer: (event.clientX - box.left) / box.width, edge: (event.clientX - inside - box.left) / box.width };
    };
    const move = (event: PointerEvent) => {
      const from = start.current;
      if (!from) return;
      if (!from.moving && Math.hypot(event.clientX - from.x, event.clientY - from.y) < FAR_ENOUGH) return;
      if (!from.moving) {
        from.moving = true;
        setDragging(true);
      }
      latest.current.over(from.item, spotAt(event, from));
    };
    const end = (event: PointerEvent, dropped: boolean) => {
      const from = start.current;
      start.current = null;
      if (!from?.moving) return;
      setDragging(false);
      // The browser sends a click right after this. It belongs to the drag and must not choose anything.
      justDropped.current = true;
      setTimeout(() => (justDropped.current = false));
      latest.current.drop(from.item, dropped ? spotAt(event, from) : null);
    };
    const up = (event: PointerEvent) => end(event, true);
    const stop = (event: PointerEvent) => end(event, false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", stop);
    };
  }, []);

  return {
    dragging,
    wasDrag: () => justDropped.current,
    grab: (item: Item) => (event: ReactPointerEvent) => {
      if (event.button !== 0 || event.pointerType === "touch") return;
      const inside = event.clientX - event.currentTarget.getBoundingClientRect().left;
      start.current = { item, x: event.clientX, y: event.clientY, inside, moving: false };
    },
  };
}
