// [[B3]] sameNodeEverywhere, [[A1]] visualGraphCalculator
import { getNodesBounds, getViewportForBounds } from "@xyflow/react";
import type { Padding } from "@xyflow/system";
import { boundZoom, MIN_ZOOM } from "./viewPresets";
import type { View } from "./view";
// Never zooms in past 1; the zoom is exact, off the step grid, as every fit is. Collapsed-group callers: [[group-collapse#Camera targets across collapsed groups]].

type NodeLike = { id: string; width?: number; height?: number };

type ZoomView = Pick<View, "position" | "nodeElement" | "measured" | "container" | "setCamera">;

const FRAME_PADDING: Padding = "4.545%";

/** The class default must never outrank RF's measure, or a collapsed card frames at its expanded height. */
export function frameSize(surface: Pick<ZoomView, "measured" | "nodeElement">, node: NodeLike): { width: number; height: number } {
  const m = surface.measured?.(node.id);
  if (m && m.w > 0 && m.h > 0) return { width: m.w, height: m.h };
  const el = surface.nodeElement(node.id);
  // measuredBox exception: a narrowed surface (measured + nodeElement) so callers outside the flow view can frame; same ladder minus the stored-size tier.
  if (el && el.offsetWidth > 0 && el.offsetHeight > 0) return { width: el.offsetWidth, height: el.offsetHeight };
  return { width: node.width ?? 0, height: node.height ?? 0 };
}

/** How much of the canvas the app's bars cover at that edge: the main canvas runs under them, a scene's or a popup's
 *  doesn't. */
function chromeOver(el: HTMLElement, edge: "top" | "bottom"): number {
  if (typeof el.getBoundingClientRect !== "function" || typeof document === "undefined") return 0;
  const bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--chrome-${edge}-px`)) || 0;
  const rect = el.getBoundingClientRect();
  return Math.max(0, bar - (edge === "top" ? rect.top : window.innerHeight - rect.bottom));
}

export async function zoomAt(
  surface: ZoomView,
  nodes: ReadonlyArray<NodeLike>,
  params?: { padding?: Padding },
): Promise<void> {
  const lites = nodes
    .map((node) => ({ node, position: surface.position(node.id) }))
    .filter((r): r is { node: NodeLike; position: NonNullable<typeof r.position> } => !!r.position)
    .map(({ node, position }) => ({
      id: node.id,
      position: { x: position.x, y: position.y },
      measured: frameSize(surface, node),
      data: {},
    }));
  if (lites.length === 0) return;
  const bounds = getNodesBounds(lites);
  const w = surface.container.clientWidth;
  const top = chromeOver(surface.container, "top");
  const h = surface.container.clientHeight - top - chromeOver(surface.container, "bottom");
  const k = boundZoom(getViewportForBounds(bounds, w, h, MIN_ZOOM, 1, params?.padding ?? FRAME_PADDING).zoom);
  await surface.setCamera({ x: w / 2 - (bounds.x + bounds.width / 2) * k, y: top + h / 2 - (bounds.y + bounds.height / 2) * k, k });
}
