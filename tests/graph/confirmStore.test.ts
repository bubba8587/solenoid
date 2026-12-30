// [[B13]] aiInScope, [[mcp-server#The channel]]
// A question that comes on its own, while the person may be in another dialog: neither one answers the other.
import { beforeEach, describe, expect, it } from "vitest";
import { answerConfirm, confirmStore, dismissConfirm, requestChoice, requestConfirm } from "../../src/graph/confirmStore";

const up = () => confirmStore.get()?.message ?? null;
/** A question put up, and what it has been answered so far. */
function ask(message: string, unprompted = false) {
  const out: { said?: boolean } = {};
  void requestConfirm({ message, unprompted }).then((v) => { out.said = v; });
  return out;
}
const settle = () => new Promise((r) => setTimeout(r, 0));
beforeEach(() => { while (confirmStore.get()) answerConfirm("cancel"); });

describe("an unprompted question", () => {
  it("waits for the dialog that is open, then comes up", async () => {
    const mine = ask("Mine?"), theirs = ask("Theirs?", true);
    await settle();
    expect([up(), mine.said, theirs.said]).toEqual(["Mine?", undefined, undefined]);
    answerConfirm(true);
    await settle();
    expect([up(), mine.said, theirs.said]).toEqual(["Theirs?", true, undefined]);
    answerConfirm(true);
    await settle();
    expect([up(), theirs.said]).toEqual([null, true]);
  });

  it("steps aside for one the person asks for, and is back after it, unanswered", async () => {
    const theirs = ask("Theirs?", true), mine = ask("Mine?");
    await settle();
    expect([up(), theirs.said]).toEqual(["Mine?", undefined]);
    dismissConfirm();
    await settle();
    expect([up(), mine.said, theirs.said]).toEqual(["Theirs?", false, undefined]);
  });

  it("each of several comes up in turn", async () => {
    const mine = ask("Mine?"), first = ask("First?", true), second = ask("Second?", true);
    answerConfirm(false);
    answerConfirm(true);
    answerConfirm(false);
    await settle();
    expect([up(), mine.said, first.said, second.said]).toEqual([null, false, true, false]);
  });
});

it("a question the person asks for over another of theirs answers it as a press outside would", async () => {
  const kept = requestChoice({ message: "Keep?", dismissAs: "alt" });
  ask("Mine?");
  expect([await kept, up()]).toEqual(["alt", "Mine?"]);
});
