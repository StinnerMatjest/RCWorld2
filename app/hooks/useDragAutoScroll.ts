import { useEffect } from "react";

/** How close to the top or bottom of the window (px) a held item starts scrolling the page. */
const EDGE = 120;
/** Scroll speed (px per frame) right at the edge. */
const MAX_SPEED = 16;

/**
 * Scrolls the page while something is being dragged near the top or bottom edge
 * of the window, so a photo can be carried from one end of a long gallery to the
 * other. The browser's own drag-and-drop scrolling is slow and unreliable.
 * Pass true for as long as a drag is going on.
 */
export function useDragAutoScroll(dragging: boolean) {
  useEffect(() => {
    if (!dragging) return;
    let pointerY: number | null = null;
    let frame = 0;

    const onDragOver = (e: DragEvent) => { pointerY = e.clientY; };
    const step = () => {
      if (pointerY !== null) {
        const fromBottom = window.innerHeight - pointerY;
        if (pointerY < EDGE) window.scrollBy(0, -MAX_SPEED * Math.min(1, (EDGE - pointerY) / EDGE));
        else if (fromBottom < EDGE) window.scrollBy(0, MAX_SPEED * Math.min(1, (EDGE - fromBottom) / EDGE));
      }
      frame = requestAnimationFrame(step);
    };

    window.addEventListener("dragover", onDragOver);
    frame = requestAnimationFrame(step);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      cancelAnimationFrame(frame);
    };
  }, [dragging]);
}
