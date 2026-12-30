// [[B11]] maximalMerge, [[C100]] chartIsAValue, [[C114]] cardsView
import { CellImage } from "./cubeCell";
import { CategoryChip } from "./CategoryChip";
import { useMemo, useRef, useSyncExternalStore, type CSSProperties } from "react";
import { appThemeStore } from "../appTheme";
import { paletteStore, resolveColor } from "../palette";
import { boxTintVars, namedColor } from "./boxTint";
import type { KpiPayload, ScalePayload, RecordPayload, RecordSize } from "../chartValue";
import { recordNumberText, recordFieldText, recordLaneText, titleIndexFor } from "../chartValue";
import { formatScalar } from "./format";
import { formatNumberWithAnnotation, type FormatAnnotation } from "../formatAnnotationStore";
import { cellUnitAnnotation } from "../unitColumn";
import { MasonryGallery, type Track } from "./MasonryGallery";
import { stopDragStart } from "../coarse";
import { AutoCard, cardChipColors } from "./AutoCard";
import { MoreButton, useLeftOut } from "./MoreButton";
import { COUNT_STRIP_H } from "./figureRoom";
import "./chartCards.css";

function fscaleStyle(fscale: number | undefined): React.CSSProperties | undefined {
  return fscale && fscale !== 1 ? ({ "--chart-fscale": fscale } as React.CSSProperties) : undefined;
}

/** The format the value shows in: the one on its Value input, wearing the value's own unit where that sets none. */
export function kpiAnnotation(format: FormatAnnotation | undefined, valueUnit: string | undefined): FormatAnnotation | undefined {
  if (!valueUnit) return format;
  if (format && format.unit && format.unit !== "none") return format;
  return { format: "auto", ...format, ...cellUnitAnnotation(valueUnit) } as FormatAnnotation;
}

/** `format` is the format on the KPI's Value input (a Format Controller there or upstream): the value and its change wear it. */
/** A KPI's change against its prior: the change, its direction, its arrow and the color the direction reads in (good
 *  green, bad red, flat dim). The open card's delta line and the collapsed card's one line share it. */
export function kpiTrend(payload: KpiPayload): { delta: number | null; dir: number; arrow: string; color: string } {
  const { value, prev, goodUp } = payload;
  const has = value !== null && Number.isFinite(value);
  const delta = has && prev !== null && Number.isFinite(prev) ? value! - prev : null;
  const dir = delta === null ? 0 : Math.sign(delta);
  const good = (dir > 0 && goodUp) || (dir < 0 && !goodUp);
  const color = dir === 0 ? "var(--text-dim)" : `color-mix(in srgb, ${good ? "var(--sol-ok)" : "var(--sol-error)"} 70%, var(--text))`;
  return { delta, dir, arrow: dir > 0 ? "▲" : dir < 0 ? "▼" : "▬", color };
}

export function KpiCard({ payload, fscale, format }: { payload: KpiPayload; fscale?: number; format?: FormatAnnotation }) {
  const { value, prev, unit, valueUnit } = payload;
  const ann = kpiAnnotation(format, valueUnit);
  const num = (n: number) => (ann ? formatNumberWithAnnotation(n, ann) : formatScalar(n));
  const has = value !== null && Number.isFinite(value);
  const { delta, arrow, color } = kpiTrend(payload);
  const pct = delta !== null && prev !== null && prev !== 0 ? (delta / Math.abs(prev)) * 100 : null;
  return (
    <div className="sol-kpi" style={fscaleStyle(fscale)}>
      <div className="sol-kpi__value" style={{ "--chars": (has ? num(value!) : "—").length + (unit?.length ?? 0) } as React.CSSProperties}>
        {has ? num(value!) : "—"}
        {unit ? <span className="sol-kpi__unit">{unit}</span> : null}
      </div>
      {delta !== null && (
        <div className="sol-kpi__delta" style={{ color }}>
          <span className="sol-kpi__arrow">{arrow}</span>
          {num(Math.abs(delta))}
          {pct !== null ? ` (${formatScalar(Math.round(Math.abs(pct) * 10) / 10)}%)` : ""}
        </div>
      )}
    </div>
  );
}

/** A field's value as a card draws it: its column's chip, else its text. */
function fieldValue(f: RecordPayload["cards"][number][number]) {
  return f.chip !== undefined && f.value !== null ? <CategoryChip value={recordFieldText(f)} index={f.chip} /> : recordFieldText(f);
}

/** A record on one line (`cardstyle=line`): its title, then each other filled value in layout order, no labels. */
function RecordLine({ fields }: { fields: RecordPayload["cards"][number] }) {
  const ti = titleIndexFor(fields);
  return (
    <div className="sol-record-line">
      <span className="sol-record-line__title">{ti >= 0 ? recordFieldText(fields[ti]) : "—"}</span>
      {fields.map((f, j) => (j === ti || f.value === null || f.image ? null : (
        <span key={j} className="sol-record-line__value" title={f.label}>{fieldValue(f)}</span>
      )))}
    </div>
  );
}

/** `flow` (no layout written) lets the stacked boxes wrap into as many columns as the figure's width fits. `style` is
 *  the payload's card style: plain drops the boxes, line draws the record on one line. */
function RecordGrid({ fields, cols, flow, style }: { fields: RecordPayload["cards"][number]; cols: number; flow?: boolean; style?: RecordPayload["style"] }) {
  if (style === "line") return <RecordLine fields={fields} />;
  return (
    <div
      className={`sol-record${flow ? " sol-record--flow" : ""}${style === "plain" ? " sol-record--plain" : ""}`}
      style={flow ? undefined : { gridTemplateColumns: `repeat(${Math.max(1, cols)}, minmax(0, 1fr))` }}
    >
      {fields.map((f, i) => (
        <div
          key={i}
          className={`sol-record__box${f.isTitle ? " sol-record__box--title" : ""}`}
          style={flow ? undefined : { gridRow: `${f.row} / span ${f.rowSpan}`, gridColumn: `${f.col} / span ${f.colSpan}` }}
        >
          {f.isTitle ? null : <div className="sol-record__label">{f.label}</div>}
          {f.image ? (
            <CellImage className="sol-record__img" src={f.image} alt={f.label} />
          ) : (
            <div className={`sol-record__value${f.value === null ? (f.hint ? " sol-record__value--hint" : " sol-record__value--empty") : ""}`}>
              {fieldValue(f)}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

const GALLERY_TRACK_BY_SIZE: Record<RecordSize, { ideal: number; min: number; max: number }> = {
  s: { ideal: 120, min: 100, max: 150 },
  m: { ideal: 170, min: 145, max: 210 },
  l: { ideal: 250, min: 215, max: 310 },
};

function RecordGallery({ payload }: { payload: RecordPayload }) {
  return (
    <MasonryGallery
      count={payload.cards.length}
      track={GALLERY_TRACK_BY_SIZE[payload.size ?? "m"]}
      className="sol-record-gallery"
      layoutKey={payload}
      tile={(i) => <RecordGrid fields={payload.cards[i]} cols={payload.cols} flow={payload.flow} style={payload.style} />}
    />
  );
}

// Wider than Gallery's tracks: a card carries a header row and a grid of field tiles.
const CARDS_TRACK_BY_SIZE: Record<RecordSize, Track> = {
  s: { ideal: 230, min: 200, max: 270 },
  m: { ideal: 300, min: 260, max: 350 },
  l: { ideal: 390, min: 340, max: 450 },
};
const NO_COMPUTED: ReadonlySet<number> = new Set();

function RecordCards({ payload, colorBy }: { payload: RecordPayload; colorBy?: string }) {
  const deck = payload.deck;
  const mode = useSyncExternalStore(appThemeStore.subscribe, appThemeStore.getMode);
  // A slot's name resolves through the palette, so a palette change re-tints the cards.
  const palette = useSyncExternalStore(paletteStore.subscribe, paletteStore.version);
  const tints = useMemo(() => cardTints(deck, colorBy, mode), [deck, colorBy, mode, palette]);
  const tintColumn = deck && colorBy ? deck.names.findIndex((n) => n.trim().toLowerCase() === colorBy.trim().toLowerCase()) : -1;
  const texts = useMemo(() => (deck?.rows ?? []).map((row) => row.map((v, c) => {
    if (v === null) return "";
    return typeof v === "number" ? recordNumberText(v, deck!.formats[c]) : v;
  })), [deck]);
  const chipColors = useMemo(() => (deck
    ? cardChipColors(deck.plan, new Set(deck.chipCols), deck.rows.length, (r, c) => String(deck.rows[r]?.[c] ?? ""))
    : new Map<number, Map<string, number>>()), [deck]);
  if (!deck) return null;
  return (
    <MasonryGallery
      count={deck.rows.length}
      track={CARDS_TRACK_BY_SIZE[payload.size ?? "m"]}
      className="sol-record-gallery"
      layoutKey={`${deck.rows.length}|${payload.clamp ? 1 : 0}`}
      tile={(r) => (
        <AutoCard
          plan={deck.plan}
          layout={deck.layout}
          tint={tints?.[r]}
          tintColumn={tintColumn}
          names={deck.names}
          types={deck.types}
          computed={NO_COMPUTED}
          chipColors={chipColors}
          texts={texts[r]}
          raw={(c) => String(deck.rows[r]?.[c] ?? "")}
          rowNumber={deck.rowNumbers[r] ?? r + 1}
        />
      )}
    />
  );
}

/**
 * Each card's colors from the `colorBy` column's cell: a hex color or a palette slot's name as itself, anything else
 * (another word, a blank) the gray slot. No such column leaves every card plain.
 */
function cardTints(deck: RecordPayload["deck"], colorBy: string | undefined, mode: "dark" | "light"): CSSProperties[] | null {
  const key = colorBy?.trim().toLowerCase();
  if (!deck || !key) return null;
  const c = deck.names.findIndex((n) => n.trim().toLowerCase() === key);
  if (c < 0) return null;
  const gray = resolveColor("gray");
  return deck.rows.map((row) => boxTintVars(namedColor(row[c] === null || row[c] === undefined ? "" : String(row[c])) ?? gray, mode));
}

function NavChevron({ back }: { back?: boolean }) {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path
        d={back ? "M6.5 1l-4 4 4 4" : "M3.5 1l4 4-4 4"}
        fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"
      />
    </svg>
  );
}

function RecordList({ payload }: { payload: RecordPayload }) {
  if (payload.style === "line") {
    return <div className="sol-record-lines">{payload.cards.map((fields, i) => <RecordLine key={i} fields={fields} />)}</div>;
  }
  return (
    <div className="sol-record-list">
      {payload.cards.map((fields, i) => {
        const ti = titleIndexFor(fields);
        return (
          <div key={i} className="sol-record-list__item">
            <div className="sol-record-list__title">{ti >= 0 ? recordFieldText(fields[ti]) : "—"}</div>
            {fields.map((f, j) => j === ti ? null : (
              <div key={j} className="sol-record-list__field">
                <span className="sol-record-list__flabel">{f.label}</span>
                <span className="sol-record-list__fvalue">{fieldValue(f)}</span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

const RECORD_TILE_MIN: Record<RecordSize, number> = { s: 110, m: 150, l: 200 };
const RECORD_LANE_MIN: Record<RecordSize, number> = { s: 140, m: 180, l: 240 };
const RECORD_LIST_MIN: Record<RecordSize, number> = { s: 160, m: 220, l: 300 };

/** The records a view holds back, behind a button that draws them. */
function MoreLine({ n, fs, onMore }: { n?: number; fs?: number; onMore: (from: Element) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  return n ? <div ref={ref} className="sol-record__more"><MoreButton n={n} fs={fs} title="Show more records" onOpen={() => ref.current && onMore(ref.current)} /></div> : null;
}

export function RecordCardView({ payload, width, fscale, title, onStep, colorBy, onMore }: {
  payload: RecordPayload; width?: number; fscale?: number; title?: string; onStep?: (delta: number) => void;
  onMore: (from: Element) => void;
  /** Cards only: the column whose cell colors each card (the options' `c`). */
  colorBy?: string;
}) {
  // Tile size and clamp reach every view: the size sets the no-layout columns' and Board lanes' minimum width.
  const size = payload.size ?? "m";
  const held = (payload.more ?? 0) + (payload.lanes ?? []).reduce((n, l) => n + (l.more ?? 0), 0);
  const told = useLeftOut(held);
  const outer = {
    ...(width ? { width } : undefined),
    ...fscaleStyle(fscale),
    ...(told && held > 0 && !title ? { paddingTop: COUNT_STRIP_H } : undefined),
    "--record-tile": `${RECORD_TILE_MIN[size]}px`,
    "--record-lane": `${RECORD_LANE_MIN[size]}px`,
    "--record-list": `${RECORD_LIST_MIN[size]}px`,
  } as React.CSSProperties;
  const figClass = payload.clamp ? "sol-record-fig sol-record-fig--clamp" : "sol-record-fig";
  const titleLine = title ? <div className="sol-record-figtitle">{title}</div> : null;
  const moreLine = !told && <MoreLine n={payload.more} fs={fscale} onMore={onMore} />;
  if (payload.view === "cards") {
    return (
      <div className={figClass} style={outer}>
        {titleLine}
        <RecordCards payload={payload} colorBy={colorBy} />
        {moreLine}
      </div>
    );
  }
  if (payload.view === "gallery") {
    return (
      <div className={figClass} style={outer}>
        {titleLine}
        <RecordGallery payload={payload} />
        {moreLine}
      </div>
    );
  }
  if (payload.view === "list") {
    return (
      <div className={figClass} style={outer}>
        {titleLine}
        <RecordList payload={payload} />
        {moreLine}
      </div>
    );
  }
  if (payload.view === "board") {
    return (
      <div className={figClass} style={outer}>
        {titleLine}
        <div className={`sol-record-board${payload.wrap ? " sol-record-board--wrap" : ""}`}
          style={payload.wrap ? { gridTemplateColumns: `repeat(${payload.wrap}, minmax(0, 1fr))` } : undefined}>
          {(payload.lanes ?? []).map((lane, li) => (
            <div key={li} className="sol-record-lane">
              <div className="sol-record-lane__label">
                <span className="sol-record-lane__name">{recordLaneText(lane)}</span>
                <span className="sol-record-lane__count">{lane.cards.length + (lane.more ?? 0)}</span>
              </div>
              {lane.cards.length === 0 && !lane.more && <div className="sol-record-lane__none">None</div>}
              {lane.cards.map((ci) => <RecordGrid key={ci} fields={payload.cards[ci] ?? []} cols={payload.cols} flow={payload.flow} style={payload.style} />)}
              {!told && <MoreLine n={lane.more} fs={fscale} onMore={onMore} />}
            </div>
          ))}
        </div>
        {moreLine}
      </div>
    );
  }
  // The column fills a definite height and only the grid gives, so a short host never clips the pager away.
  return (
    <div className={`sol-record-card ${figClass}`} style={outer}>
      {titleLine}
      <div className="sol-record-card__grid">
        {payload.filtered && payload.total === 0
          ? <div className="sol-record__empty">No matches</div>
          : <RecordGrid fields={payload.cards[0] ?? []} cols={payload.cols} flow={payload.flow} style={payload.style === "line" ? "plain" : payload.style} />}
      </div>
      {onStep && payload.total > 1 && (
        <div className="sol-record-nav">
          <button
            type="button" className="sol-record-nav__btn" title="Previous record"
            disabled={payload.index <= 1}
            onClick={(e) => { e.stopPropagation(); onStep(-1); }}
            onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}
          >
            <NavChevron back />
          </button>
          <span className="sol-record-nav__count">{payload.index > 0 ? payload.index : "–"} / {payload.total}{payload.filtered ? " matches" : ""}</span>
          <button
            type="button" className="sol-record-nav__btn" title="Next record"
            disabled={payload.index >= payload.total}
            onClick={(e) => { e.stopPropagation(); onStep(1); }}
            onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}
          >
            <NavChevron />
          </button>
        </div>
      )}
    </div>
  );
}

export function BulletBar({ payload, width, fscale }: { payload: ScalePayload; width?: number; fscale?: number }) {
  const { value, target } = payload;
  const min = Number.isFinite(payload.min) ? payload.min : 0;
  const max = Number.isFinite(payload.max) ? payload.max : min + 1;
  const span = max - min || 1;
  const frac = (x: number) => Math.max(0, Math.min(1, (x - min) / span));
  const has = value !== null && Number.isFinite(value);
  const vFrac = has ? frac(value!) : 0;
  const tFrac = target !== null && Number.isFinite(target) ? frac(target) : null;
  const met = has && target !== null && value! >= target;
  const ann = kpiAnnotation(undefined, payload.valueUnit);
  const num = (n: number) => (ann ? formatNumberWithAnnotation(n, ann) : formatScalar(n));
  return (
    <div className="sol-bullet" style={{ ...(width ? { width } : undefined), ...fscaleStyle(fscale) }}>
      <div className="sol-bullet__row">
        <div className="sol-bullet__track">
          <div
            className="sol-bullet__value"
            style={{ width: `${vFrac * 100}%`, background: met ? "var(--sol-ok)" : "var(--accent)" }}
          />
          {tFrac !== null && <div className="sol-bullet__target" style={{ left: `${tFrac * 100}%` }} />}
        </div>
        <div className="sol-bullet__num">{has ? num(value!) : "—"}</div>
      </div>
      <div className="sol-bullet__scale">
        <span>{num(min)}</span>
        {target !== null && Number.isFinite(target) ? <span className="sol-bullet__tgt-label">target {num(target)}</span> : null}
        <span>{num(max)}</span>
      </div>
    </div>
  );
}
