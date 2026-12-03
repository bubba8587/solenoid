// [[B19]] spreadsheetHabits: Greedy Queue's and Local Search's rules popup (tree/specs/computation/frame-analysis-verbs.md § The
// rules popups). The card keeps what is wired (tables, formulas, numbers) and its outputs; every setting is asked here, a
// section per question, and the card lists the answers as a numbered list of plain rules.
import { useSyncExternalStore } from "react";
import { queueRules } from "../queueRulesStore";
import { processEdited } from "../process";
import { getOwningEditor, getOwningView } from "../activeGraph";
import { reconcileTypesAfterEdit } from "../fcReconcile";
import { appThemeStore } from "../appTheme";
import { GreedyQueueNode, LocalSearchNode, QUEUE_ORDER_OPTIONS, QUEUE_TURNS_OPTIONS, QUEUE_STEP_START_OPTIONS, QUEUE_FIT_OPTIONS,
  SEARCH_REACH_OPTIONS, SEARCH_ENDS_OPTIONS, SEARCH_STUCK_OPTIONS, TRANSITION_DIRECTION_OPTIONS, TRANSITION_UNLISTED_OPTIONS } from "../nodes/queue";
import { useFeedShape } from "./ColumnPickerField";
import { useConnectedInputs } from "./inlineInput";
import { RulesPopup, RulesSection, RulesRow, RulesSeg, RulesColumn, RulesGroup } from "./RulesPopup";

type QueueCard = GreedyQueueNode | LocalSearchNode;

/** A column setting's text: the picked name, "wired" when a cable sets it, or empty. */
function columnOf(node: QueueCard, key: string, wired: Set<string>): string {
  if (wired.has(key)) return "wired";
  return (node.stringLiterals[key] ?? "").trim();
}

/** The card's rules as a numbered list, each a name and its answer in plain words. */
export function queueRuleSteps(node: QueueCard, wired: Set<string>): { name: string; value: string }[] {
  const cost = [columnOf(node, "costColumn", wired), wired.has("cost") ? "formula" : "", wired.has("transitions") ? "transitions" : ""].filter(Boolean);
  const group = columnOf(node, "group", wired);
  const steps: { name: string; value: string }[] = [];
  if (node instanceof GreedyQueueNode) {
    const col = columnOf(node, "orderColumn", wired);
    const first = node.orderBy === "cost"
      ? cost.length ? "lowest cost first" : ""
      : col ? `${node.orderDir === "desc" ? "largest" : "smallest"} ${col} first` : "";
    // The Order formula breaks a first key's ties, or orders alone without one.
    const order = first
      ? wired.has("order") ? `${first}, then by formula` : first
      : wired.has("order") ? "by formula" : node.orderBy === "cost" ? "as listed (no cost to compare)" : "as listed";
    steps.push({ name: "Next", value: order });
    steps.push({ name: "Cost", value: cost.length ? cost.join(" + ") : "none" });
    steps.push({ name: "Groups", value: group ? `by ${group}, ${node.turns === "best" ? "best match overall" : "round-robin"}` : "one" });
    const opens = columnOf(node, "step", wired);
    const fresh = node.stepStart === "start" && wired.has("start") ? ", each from its start" : "";
    steps.push({ name: "Steps", value: opens ? `by ${opens}${fresh}` : `all at once${fresh}` });
    // A wired Budget counts once the engine ran with it: a blank one sets no budget, and cachedOver is blank then.
    const budget = wired.has("budget") ? node.cachedOver != null : node.literals.budget != null;
    if (budget) steps.push({ name: "Per step", value: `within Budget, ${node.mode === "skip" ? "skip" : "stop at"} what won't fit` });
  } else {
    steps.push({ name: "Cost", value: cost.length ? cost.join(" + ") : "none" });
    steps.push({ name: "Groups", value: group ? `${group} (${node.reach === "within" ? "reorder only" : "can move"})` : "single group" });
    // Round trip needs a Groups table with starting points; otherwise each sequence ends at its last item.
    steps.push({ name: "Route", value: node.ends === "return" && wired.has("start") ? "round trip" : "ends at last item" });
    steps.push({ name: "Search", value: node.stuck === "look" ? "thorough" : "quick" });
  }
  return steps;
}

export function QueueRulesPopup() {
  const state = useSyncExternalStore(queueRules.subscribe, queueRules.get);
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const id = state?.node.id ?? "";
  const items = useFeedShape(id, "items").map((c) => c.name);
  const transitionCols = useFeedShape(id, "transitions");
  const wired = useConnectedInputs(id);
  if (!state) return null;
  const node = state.node;
  const close = () => queueRules.close();

  // A setting saves and recalculates as a card's own edit does, then the card and this popup draw again.
  function set(apply: () => void) {
    apply();
    const ed = getOwningEditor(node.id);
    const ar = getOwningView(node.id);
    void processEdited(node.id, ed && ar ? reconcileTypesAfterEdit(ed, ar) : []);
    queueRules.open({ ...state! });
  }
  const setColumn = (key: string) => (v: string) => set(() => { node.stringLiterals[key] = v; });
  // A column a cable sets reads as wired here; its row's control steps aside.
  const column = (key: string, label: string, blank: string) =>
    wired.has(key) ? <span className="sol-rules__word">wired</span>
      : <RulesColumn label={label} value={node.stringLiterals[key] ?? ""} columns={items} blank={blank} onChange={setColumn(key)} />;

  const hasTransitions = wired.has("transitions");
  const transitionNumbers = transitionCols.filter((c) => c.type === "number").map((c) => c.name);
  const needsTransitions = hasTransitions ? undefined : "Connect a Transitions table on the card to enable.";
  const transitions = (
    <RulesGroup title="Transitions">
      <RulesRow label="Direction" idle={!hasTransitions} help={needsTransitions ?? "Two-way treats each row as symmetric. One-way applies only from From to To (e.g., one-way streets or changeovers)."}>
        <RulesSeg label="Direction" value={node.transitionsDirection} options={TRANSITION_DIRECTION_OPTIONS} onChange={(v) => set(() => { node.transitionsDirection = v; })} />
      </RulesRow>
      <RulesRow label="Unlisted pairs" idle={!hasTransitions} help={needsTransitions ?? (node.transitionsUnlisted === "none"
        ? "Answers an error naming the first pair missing from the Transitions table."
        : "Routes through intermediate items using the lowest-cost chain of listed pairs.")}>
        <RulesSeg label="Unlisted pairs" value={node.transitionsUnlisted} options={TRANSITION_UNLISTED_OPTIONS} onChange={(v) => set(() => { node.transitionsUnlisted = v; })} />
      </RulesRow>
      <RulesRow label="Item name column" idle={!hasTransitions} help={needsTransitions ?? "Column in your items table that matches the From and To names in Transitions."}>
        <RulesColumn label="Item name column" value={node.transitionsMatch} columns={items} blank="First text column" onChange={(v) => set(() => { node.transitionsMatch = v; })} />
      </RulesRow>
      <RulesRow label="Transition cost column" idle={!hasTransitions} help={needsTransitions ?? "Numeric column in Transitions to add to each step's cost."}>
        <RulesColumn label="Transition cost column" value={node.transitionsOf} columns={transitionNumbers} blank="First number column" onChange={(v) => set(() => { node.transitionsOf = v; })} />
      </RulesRow>
    </RulesGroup>
  );

  if (node instanceof GreedyQueueNode) {
    const order = node.orderBy === "cost" ? "cost" : node.orderDir;
    const hasGroups = wired.has("group") || !!node.stringLiterals.group || wired.has("start");
    const hasBudget = wired.has("budget") ? node.cachedOver != null : node.literals.budget != null;
    return (
      <RulesPopup title={state.title} accent={state.accent} onClose={close} note="Connect formulas, tables, and numeric limits on the card.">
        <RulesSection title="Selection order">
          <RulesRow label="Priority" help={node.orderBy === "cost"
            ? "Picks the lowest-cost available item next (including transition cost), like nearest-neighbor routing."
            : "Sorts available items by the chosen column. A connected Order formula breaks ties."}>
            <RulesSeg label="Priority" value={order} options={QUEUE_ORDER_OPTIONS} onChange={(v) => set(() => {
              if (v === "cost") node.orderBy = "cost";
              else { node.orderBy = "column"; node.orderDir = v; }
            })} />
          </RulesRow>
          <RulesRow label="Order column" idle={node.orderBy === "cost" && !wired.has("orderColumn")} help={node.orderBy === "cost" ? "Unused when Priority is Lowest cost first." : undefined}>
            {column("orderColumn", "Order column", "Input row order")}
          </RulesRow>
        </RulesSection>
        <RulesSection title="Item cost">
          <RulesRow label="Cost column" help="Per-item cost counted toward the total and budget, plus any connected Cost formula or Transitions.">
            {column("costColumn", "Cost column", "None")}
          </RulesRow>
          {transitions}
        </RulesSection>
        <RulesSection title="Groups">
          <RulesRow label="Group column" help="Assigns items to specific groups. Rows with a blank group can be taken by any group.">
            {column("group", "Group column", "Single group")}
          </RulesRow>
          <RulesGroup>
            <RulesRow label="Turn order" idle={!hasGroups} help={hasGroups
              ? "Round-robin gives each group one pick per turn. Best match always picks the highest-priority group/item pair."
              : "Select a Group column or connect a Groups table to enable."}>
              <RulesSeg label="Turn order" value={node.turns} options={QUEUE_TURNS_OPTIONS} onChange={(v) => set(() => { node.turns = v; })} />
            </RulesRow>
          </RulesGroup>
        </RulesSection>
        <RulesSection title="Steps & capacity">
          <RulesRow label="Opening step" help="Column giving the step number when each item becomes available.">
            {column("step", "Opening step", "All at step 1")}
          </RulesRow>
          <RulesRow label="Step start" idle={!wired.has("start")} help={wired.has("start")
            ? "Continue resumes from each group's previous pick. Reset returns each group to its starting point every step."
            : "Connect a Groups table with starting points to enable."}>
            <RulesSeg label="Step start" value={node.stepStart} options={QUEUE_STEP_START_OPTIONS} onChange={(v) => set(() => { node.stepStart = v; })} />
          </RulesRow>
          <RulesRow label="Oversize items" idle={!hasBudget} help={hasBudget
            ? "Stop step ends that group's step at the first item that won't fit. Skip to next passes it and tries later items that still fit."
            : wired.has("budget") ? "Connected Budget is blank (no limit)." : "Set or connect a Budget on the card to enable."}>
            <RulesSeg label="Oversize items" value={node.mode} options={QUEUE_FIT_OPTIONS} onChange={(v) => set(() => { node.mode = v; })} />
          </RulesRow>
        </RulesSection>
      </RulesPopup>
    );
  }

  const hasGroups = wired.has("group") || !!node.stringLiterals.group || wired.has("start");
  return (
    <RulesPopup title={state.title} accent={state.accent} onClose={close} note="Connect formulas, tables, and round limits on the card.">
      <RulesSection title="Objective & cost">
        <RulesRow label="Cost column" help="Per-item cost to minimize, combined with any Cost formula, Penalty formula, or Transitions table on the card.">
          {column("costColumn", "Cost column", "None")}
        </RulesRow>
        {transitions}
      </RulesSection>
      <RulesSection title="Groups & routes">
        <RulesRow label="Group column" help="Splits items into separate sequences (e.g., routes, crews, or machines) optimized together.">
          {column("group", "Group column", "Single group")}
        </RulesRow>
        <RulesGroup>
          <RulesRow label="Reassignment" idle={!hasGroups} help={hasGroups
            ? "Choose whether items can move between groups or only be reordered within their current group."
            : "Select a Group column or connect a Groups table to enable."}>
            <RulesSeg label="Reassignment" value={node.reach} options={SEARCH_REACH_OPTIONS} onChange={(v) => set(() => { node.reach = v; })} />
          </RulesRow>
        </RulesGroup>
        <RulesRow label="Route shape" idle={!wired.has("start")} help={wired.has("start")
          ? "Round trip adds the return transition cost from each group's last item back to its starting point."
          : "Connect a Groups table with starting points to enable round trips."}>
          <RulesSeg label="Route shape" value={node.ends} options={SEARCH_ENDS_OPTIONS} onChange={(v) => set(() => { node.ends = v; })} />
        </RulesRow>
      </RulesSection>
      <RulesSection title="Search">
        <RulesRow label="Effort" help="Quick stops at the first local optimum. Thorough searches past dead ends (up to 10× slower, never worse).">
          <RulesSeg label="Effort" value={node.stuck} options={SEARCH_STUCK_OPTIONS} onChange={(v) => set(() => { node.stuck = v; })} />
        </RulesRow>
      </RulesSection>
    </RulesPopup>
  );
}
