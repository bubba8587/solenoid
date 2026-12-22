// [[B19]] spreadsheetHabits: Inventory Simulator's rules popup (tree/specs/computation/inventory-pack.md § The card). The card
// keeps its numbers and its answers; the three choices are asked here, each with what it means, and the card lists them.
import { useSyncExternalStore } from "react";
import { inventoryRules } from "../inventoryRulesStore";
import { processEdited } from "../process";
import { getOwningEditor, getOwningView } from "../activeGraph";
import { reconcileTypesAfterEdit } from "../fcReconcile";
import { appThemeStore } from "../appTheme";
import { ORDER_POLICY_OPTIONS, SALES_PER_OPTIONS, SERVICE_GOAL_OPTIONS, STOCKOUT_OPTIONS, type InventorySimulatorNode } from "../nodes/inventory";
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
  const per = node.salesPer;
  const steps = [
    { name: "Order size", value: node.mode === "upto" ? `refill to ${size ?? "max stock"}` : size ? `${size} units` : "fixed quantity" },
    { name: "Stock check interval", value: wired.has("review") ? "from a cable" : `${formatScalar(every)} ${per}${every === 1 ? "" : "s"}` },
    { name: "Out-of-stock outcome", value: node.how === "lost" ? "lost sale" : "late sale" },
  ];
  if (!pointGiven(node, wired)) {
    const measure = node.goal === "cycles" ? "on-time restocks" : "demand met";
    steps.push({ name: "Target in-stock rate", value: wired.has("target") ? measure : `${formatScalar(Number(((node.literals.target ?? 0.95) * 100).toPrecision(12)))}% ${measure}` });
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
  function set(rules: Parameters<InventorySimulatorNode["setRules"]>[0]) {
    node.setRules(rules);
    const ed = getOwningEditor(node.id);
    const ar = getOwningView(node.id);
    void processEdited(node.id, ed && ar ? reconcileTypesAfterEdit(ed, ar) : []);
    void ar?.rerenderNode(node.id);
    inventoryRules.open({ ...state! });
  }
  const given = pointGiven(node, wired);
  return (
    <RulesPopup title={state.title} accent={state.accent} onClose={() => inventoryRules.close()} note="Set quantities, costs, and lead time on the card.">
      <RulesSection title="Sales">
        <RulesRow label="Sales period length" help="Lead time, stock checks, and storage cost use this too. Your numbers stay as you typed them.">
          <RulesSeg label="Sales period length" value={node.salesPer} options={SALES_PER_OPTIONS} onChange={(v) => set({ salesPer: v })} />
        </RulesRow>
      </RulesSection>
      <RulesSection title="Orders and shortages">
        <RulesRow label="Order size" help={<>“Refill to max stock” orders the difference between your max and what you have, counting what&apos;s already on the way.</>}>
          <RulesSeg label="Order size" value={node.mode} options={ORDER_POLICY_OPTIONS} onChange={(v) => set({ mode: v })} />
        </RulesRow>
        <RulesRow label="Out-of-stock outcome" help="“Late sale” means the customer waits for the next delivery. “Lost sale” means they leave.">
          <RulesSeg label="Out-of-stock outcome" value={node.how} options={STOCKOUT_OPTIONS} onChange={(v) => set({ how: v })} />
        </RulesRow>
      </RulesSection>
      <RulesSection title="Reorder point search">
        <RulesRow label="In-stock rate measure" idle={given} help={given
          ? "You already set a “Reorder point”. Leave it blank to find one instead."
          : <>“Demand met” counts units. If people wanted 100 and you had 95, that&apos;s 95%.<br />“On-time restocks” counts deliveries. If 19 out of 20 arrived before you ran out, that&apos;s 95%.</>}>
          <RulesSeg label="In-stock rate measure" value={node.goal} options={SERVICE_GOAL_OPTIONS} onChange={(v) => set({ goal: v })} />
        </RulesRow>
      </RulesSection>
    </RulesPopup>
  );
}
