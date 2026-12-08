// [[dashboards-and-html-pages#HTML pages]]
// One value of an HTML Page drawn in its slot: a figure as a Dashboard box, anything else as text in the page's flow.
// The overlay and a page window both draw with it.
import { isFrameValue, isCubeValue } from "../frame";
import { isChartValue } from "../chartValue";
import { isMermaidValue } from "../mermaidValue";
import { isImageValue } from "../imageValue";
import { isSvgValue } from "../svgValue";
import { isDocumentValue } from "../documentValue";
import type { FormatAnnotation } from "../formatAnnotationStore";
import { RefValueView } from "./inlineRefDisplay";

/** A value drawn as a box rather than in the page's text. */
export function isPageFigure(v: unknown): boolean {
  return isChartValue(v) || isFrameValue(v) || isCubeValue(v) || isMermaidValue(v) || isImageValue(v) || isSvgValue(v) || isDocumentValue(v);
}

/** A table, cube, document or Controls panel keeps its own height, up to a scroll; a chart, diagram or picture fills the box. */
const flows = (v: unknown) => isFrameValue(v) || isCubeValue(v) || isDocumentValue(v) || (isChartValue(v) && v.op === "controls");

export function PageSlotView({ value, name, ann, highlight, sourceId }: { value: unknown; name: string; ann?: FormatAnnotation; highlight?: boolean; sourceId?: string }) {
  if (!isPageFigure(value)) return <RefValueView value={value} refKey={name} ann={ann} highlight={highlight} sourceId={sourceId} />;
  return (
    <section className={`dashboard-box sol-box sol-htmlpage__box${flows(value) ? " sol-htmlpage__box--flow" : ""}`}>
      <div className="dashboard-box__label sol-box__label"><span className="dashboard-box__name">{name}</span></div>
      <div className="dashboard-box__value sol-box__value sol-md"><RefValueView value={value} refKey={name} ann={ann} rich fill sourceId={sourceId} /></div>
    </section>
  );
}
