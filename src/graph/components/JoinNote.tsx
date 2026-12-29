// [[A1]] visualGraphCalculator; tree/specs/computation/frame-verbs.md § join, Row counts
import { Fragment } from "react";
import type { JoinGroup, JoinReport, JoinSideReport } from "../nodes/frame";
import { InfoButton } from "./InfoButton";
import "./joinNote.css";

/** "3 unmatched, 1 repeated", both sides together; empty when every row matched once. */
export function joinNoteText({ left, right }: JoinReport): string {
  const count = (key: "unmatched" | "repeated") => (left?.[key] ?? 0) + (right?.[key] ?? 0);
  return (["unmatched", "repeated"] as const).filter(count).map((key) => `${count(key)} ${key}`).join(", ");
}

/** A value as the list shows it, in quotes where a space at either end would go unseen. */
const seen = (text: string) => (text === "" ? "(empty text)" : text !== text.trim() ? `"${text}"` : text);

const rows = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;

function reasonText({ reason, column }: JoinGroup, other: string): string {
  switch (reason) {
    case "blank": return `${column} is blank`;
    case "error": return `${column} is an error`;
    case "missing": return `${column} isn't in the ${other} table`;
    case "apart": return `Never together in one ${other} row`;
    case "far": return `No ${other} row close enough`;
    case "repeated": return "In the result once for each match";
  }
}

function Groups({ title, groups, other }: { title: string; groups: JoinGroup[]; other: string }) {
  if (!groups.length) return null;
  return (
    <>
      <div className="solenoid-join-note__head">{title}</div>
      {groups.map((g) => (
        <Fragment key={`${g.reason} ${g.column ?? ""}`}>
          <div className="solenoid-join-note__reason">{reasonText(g, other)}</div>
          {g.items.map((item, i) => (
            <div key={i} className="solenoid-join-note__item">
              <span className="solenoid-join-note__value">{seen(item.text)}</span>
              <span className="solenoid-join-note__count">
                {item.matches ? `matches ${rows(item.matches)}` : [item.rows > 1 && rows(item.rows), item.twin && `${seen(item.twin)} on the ${other}`].filter(Boolean).join(", ")}
              </span>
            </div>
          ))}
          {g.items.length === 0 && <div className="solenoid-join-note__item"><span className="solenoid-join-note__count">{rows(g.rows)}</span></div>}
          {g.more > 0 && <div className="solenoid-join-note__item"><span className="solenoid-join-note__count">{g.more} more</span></div>}
        </Fragment>
      ))}
    </>
  );
}

function Side({ side, other, report }: { side: string; other: string; report: JoinSideReport | null }) {
  if (!report) return null;
  return (
    <>
      <Groups title={`Unmatched ${side} rows`} other={other} groups={report.groups.filter((g) => g.reason !== "repeated")} />
      <Groups title={`Repeated ${side} rows`} other={other} groups={report.groups.filter((g) => g.reason === "repeated")} />
    </>
  );
}

/** The Join card's line on rows a person might not expect, and the (i) that lists them. */
export function JoinNote({ report }: { report: JoinReport | null }) {
  const text = report && joinNoteText(report);
  if (!text) return null;
  return (
    <div className="solenoid-join-note">
      <span className="solenoid-node__text-empty">{text}</span>
      <InfoButton title="Unmatched and repeated rows">
        <Side side="left" other="right" report={report.left} />
        <Side side="right" other="left" report={report.right} />
      </InfoButton>
    </div>
  );
}
