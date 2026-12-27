// [[A1]] visualGraphCalculator, [[components#The design system]]: the World surface's quests: who asks what in the year on the
// scrubber, one opened at a time, and what its giver keeps back shown only when asked for.
import { memo, useEffect, useRef, useState } from "react";
import type { HexMapPayload, HexMapQuest } from "../../chartValue";
import { ChevronRightIcon } from "../Icons";
import { Marks, type Keeper } from "./Keep";
import { Link } from "./WorldPanels";
import { tileName } from "./worldLevels";
import { onMap } from "./worldQuests";

export const QuestsPanel = memo(function QuestsPanel({ payload, top, quests, year, open, keeper, onOpen, onEnd }: {
  payload: HexMapPayload;
  /** The whole world, which names the end of a quest that is off this map. */
  top: HexMapPayload;
  quests: readonly HexMapQuest[]; year: number;
  /** The name of the one opened. */
  open: string | null;
  keeper?: Keeper;
  onOpen(name: string | null): void;
  /** To where it is asked, or to where it leads. */
  onEnd(q: HexMapQuest, end: "tile" | "goal"): void;
}) {
  const list = useRef<HTMLDivElement>(null);
  // One opened from Find or from the map may be far down the list.
  useEffect(() => { if (open) list.current?.querySelector('[data-open="true"]')?.scrollIntoView({ block: "nearest" }); }, [open]);
  if (quests.length === 0) return <p className="world-kept__none">Nobody asks for anything in the year {year}.</p>;
  const nameOf = (q: HexMapQuest, end: "tile" | "goal"): string => {
    if (onMap(payload, q[end])) return tileName(payload, q[end], year);
    const there = top.quests?.find((x) => x.name === q.name);
    return there ? tileName(top, there[end], year) : "";
  };
  return (
    <div ref={list} className="world-surface__scroll world-surface__tile world-kept">
      <ul>
        {quests.map((q) => {
          const shown = q.name === open, at = nameOf(q, "tile");
          return (
            <li key={q.name} data-open={shown}>
              <div className="world-kept__row world-surface__row">
                <button type="button" className="world-quest" aria-expanded={shown} onClick={() => onOpen(shown ? null : q.name)}>
                  <ChevronRightIcon size={13} />
                  <span>{q.name}<small>{[q.giver, at && q.giver.includes(at) ? "" : at].filter(Boolean).join(", ")}</small></span>
                </button>
                <Marks kind="quest" name={q.name} payload={payload} keeper={keeper} small />
              </div>
              {shown && <Quest q={q} at={at} goal={q.about || nameOf(q, "goal")} onEnd={onEnd} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
});

function Quest({ q, at, goal, onEnd }: { q: HexMapQuest; at: string; goal: string; onEnd(q: HexMapQuest, end: "tile" | "goal"): void }) {
  const [secret, setSecret] = useState(false);
  return (
    <div className="world-story">
      <p>{q.text}</p>
      <dl>
        {at && <div><dt>Asked at</dt><dd><Link onClick={() => onEnd(q, "tile")}>{at}</Link></dd></div>}
        {goal && <div><dt>Leads to</dt><dd><Link onClick={() => onEnd(q, "goal")}>{goal}</Link></dd></div>}
        {q.reward && <div><dt>Reward</dt><dd>{q.reward.replace(/\.$/, "")}</dd></div>}
        <div><dt>Open</dt><dd>{q.to === null ? `Since ${q.from}` : `${q.from} to ${q.to}`}</dd></div>
      </dl>
      {q.against && <><h5>In the way</h5><p>{q.against}</p></>}
      {q.otherwise && <><h5>If nobody goes</h5><p>{q.otherwise}</p></>}
      {q.secret && (
        <>
          <button type="button" className="world-quest world-quest--secret" aria-expanded={secret} onClick={() => setSecret(!secret)}><ChevronRightIcon size={12} />What they don't say</button>
          {secret && <p>{q.secret}</p>}
        </>
      )}
    </div>
  );
}
