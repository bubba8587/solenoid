// [[B19]] spreadsheetHabits: Inventory Simulator's rules popup (tree/specs/computation/inventory-pack.md § The card). The card
// keeps its numbers and its answers; the three choices are asked here, each with what it means, and the card lists them.
import { useSyncExternalStore } from "react";
import { inventoryRules } from "../inventoryRulesStore";
import { processEdited } from "../process";
import { getOwningEditor, getOwningView } from "../activeGraph";
import { reconcileTypesAfterEdit } from "../fcReconcile";
import { appThemeStore } from "../appTheme";
import { ORDER_POLICY_OPTIONS, SERVICE_GOAL_OPTIONS, STOCKOUT_OPTIONS, type InventorySimulatorNode } from "../nodes/inventory";
import { formatScalar } from "./format";
import { useConnectedInputs } from "./inlineInput";
import { RulesPopup, RulesSection, RulesRow, RulesSeg } from "./RulesPopup";

/** Whether the card is given its reorder point, so there is nothing to find. */
export const pointGiven = (node: InventorySimulatorNode, wired: Set<string>): boolean =>
  wired.has("point") || node.literals.point !== undefined;

/** The card's rules as a numbered list, each a name and its answer in plain words. */
export function inventoryRuleSteps(node: InventorySimulatorNode, wired: Set<string>): { name: string; value: string }[] {
  const typed = (key: string) => (wired.has(key) ? undefined : node.literals[key]);
  const amount = typed("amount");
  const size = amount === undefined ? undefined : formatScalar(amount);
  const every = typed("review") ?? 1;
  const steps = [
    { name: "Order", value: node.mode === "upto" ? `top up to ${size ?? "a max"}` : `${size ?? "same"} every time` },
    { name: "Check stock", value: wired.has("review") ? "on a schedule" : every === 1 ? "every period" : `every ${formatScalar(every)} periods` },
    { name: "When you run out", value: node.how === "lost" ? "customers leave" : "customers wait" },
  ];
  if (!pointGiven(node, wired)) {
    const share = wired.has("target") ? "" : `${formatScalar(Number(((node.literals.target ?? 0.95) * 100).toPrecision(12)))}% `;
    steps.push({ name: "Aim for", value: `${share}${node.goal === "cycles" ? "restocked in time" : "demand met"}` });
  }
  return steps;
}

export function InventoryRulesPopup() {
  const state = useSyncExternalStore(inventoryRules.subscribe, inventoryRules.get);
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const wired = useConnectedInputs(state?.node.id ?? "");
  if (!state) return null;
  const node = state.node;

  // A setting saves and recalculates as a card's own edit does, then the card and this popup draw again.
  function set(apply: () => void) {
    apply();
    const ed = getOwningEditor(node.id);
    const ar = getOwningView(node.id);
    void processEdited(node.id, ed && ar ? reconcileTypesAfterEdit(ed, ar) : []);
    void ar?.rerenderNode(node.id);
    inventoryRules.open({ ...state! });
  }
  const given = pointGiven(node, wired);
  return (
    <RulesPopup title={state.title} accent={state.accent} onClose={() => inventoryRules.close()} note="Set quantities, costs, and timing on the card.">
      <RulesSection title="Ordering">
        <RulesRow label="How much to order" help="Topping up orders whatever gets you back to your max, counting what's already on the way.">
          <RulesSeg label="How much to order" value={node.mode} options={ORDER_POLICY_OPTIONS} onChange={(v) => set(() => node.setPolicy(v))} />
        </RulesRow>
        <RulesRow label="When you run out" help="If they wait, the next delivery goes to them first. If they leave, you lose the sale.">
          <RulesSeg label="When you run out" value={node.how} options={STOCKOUT_OPTIONS} onChange={(v) => set(() => { node.how = v; })} />
        </RulesRow>
      </RulesSection>
      <RulesSection title="Finding a reorder point">
        <RulesRow label="What to aim for" idle={given} help={given
          ? "You already set a reorder point. Leave it blank to find one instead."
          : "Demand met is the share of units you had when people wanted them. Restocked in time is the share of deliveries that came before you ran out, so even one unit short is a miss."}>
          <RulesSeg label="What to aim for" value={node.goal} options={SERVICE_GOAL_OPTIONS} onChange={(v) => set(() => { node.goal = v; })} />
        </RulesRow>
      </RulesSection>
    </RulesPopup>
  );
}
