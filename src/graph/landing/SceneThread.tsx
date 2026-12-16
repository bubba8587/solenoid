// [[B3]] sameNodeEverywhere
import { useLayoutEffect, useRef, useState } from "react";
import { getCablePath, Position } from "../cablePaths";

// Mounts as the first child of the position:relative inner; the SVG has no viewBox, so one unit is one pixel.

const STAGE_SELECTOR = ".sol-scene-stage, .sol-landing__stage, .sol-diagram";

/** Layout coordinates of `el` relative to `ancestor`, unaffected by CSS transform animations or scroll. */
function offsetIn(el: HTMLElement, ancestor: HTMLElement): { x: number; y: number } {
  let x = 0;
  let y = 0;
  let cur: HTMLElement | null = el;
  while (cur && cur !== ancestor) {
    x += cur.offsetLeft;
    y += cur.offsetTop;
    cur = cur.offsetParent as HTMLElement | null;
  }
  return { x, y };
}

export function SceneThread() {
  const ref = useRef<SVGSVGElement>(null);
  const [paths, setPaths] = useState<string[]>([]);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const svg = ref.current;
    const inner = svg?.parentElement;
    if (!inner) return;

    const compute = () => {
      const stages = Array.from(inner.querySelectorAll<HTMLElement>(STAGE_SELECTOR));
      const pts = stages.map((el) => {
        const { x, y } = offsetIn(el, inner);
        return {
          cx: x + el.offsetWidth / 2,
          top: y,
          bottom: y + el.offsetHeight,
        };
      });
      const ds: string[] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        ds.push(getCablePath("spline", {
          sourceX: a.cx, sourceY: a.bottom, sourcePosition: Position.Bottom,
          targetX: b.cx, targetY: b.top, targetPosition: Position.Top,
        }));
      }
      setPaths(ds);
      setSize({ w: inner.offsetWidth, h: inner.offsetHeight });
    };

    let queued = false;
    let raf = 0;
    let gone = false;
    const schedule = () => {
      if (queued || gone) return;
      queued = true;
      raf = requestAnimationFrame(() => { queued = false; compute(); });
    };

    compute();
    const ro = new ResizeObserver(schedule);
    ro.observe(inner);
    for (const el of inner.querySelectorAll(STAGE_SELECTOR)) ro.observe(el);
    window.addEventListener("resize", schedule);
    document.fonts?.ready.then(schedule).catch(() => {});
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return (
    <svg
      ref={ref}
      className="sol-scene-thread"
      style={{ width: size.w, height: size.h }}
      aria-hidden="true"
      focusable="false"
    >
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}
