// [[B19]] spreadsheetHabits: Inventory Simulator's rules popup (tree/specs/computation/inventory-pack.md § The card). The card
// keeps its numbers and its answers; the four choices are asked here, each with what it means, and the card lists them.
import { useSyncExternalStore } from "react";
import { inventoryRules } from "../inventoryRulesStore";
import { processEdited } from "../process";
import { getOwningEditor, getOwningView } from "../activeGraph";
import { reconcileTypesAfterEdit } from "../fcReconcile";
import { appThemeStore } from "../appTheme";
import { ORDER_POLICY_OPTIONS, SALES_PER_OPTIONS, SERVICE_GOAL_OPTIONS, STOCKOUT_OPTIONS, type InventorySimulatorNode } from "../nodes/inventory";
import { useConnectedInputs } from "./inlineInput";
import { RulesPopup, RulesSection, RulesRow, RulesSeg } from "./RulesPopup";

/** Whether the card is given its reorder point, so there is nothing to find. */
export const pointGiven = (node: InventorySimulatorNode, wired: Set<string>): boolean =>
  wired.has("point") || node.literals.point !== undefined;

/** Whether refills fill to a max the card is given, so the order quantity does nothing. */
export const maxGiven = (node: InventorySimulatorNode, wired: Set<string>): boolean =>
  node.mode === "upto" && (wired.has("max") || node.literals.max !== undefined);

/** The rules the popup sets, as the card lists them, under the popup's own names; the numbers stay in their fields. */
export function inventoryRuleSteps(node: InventorySimulatorNode, given: boolean): { name: string; value: string }[] {
  const chosen = <T extends string>(options: { value: T; label: string }[], v: T) => options.find((o) => o.value === v)!.label.toLowerCase();
  return [
    { name: "Sales period length", value: chosen(SALES_PER_OPTIONS, node.salesPer) },
    { name: "Order size", value: chosen(ORDER_POLICY_OPTIONS, node.mode) },
    { name: "Out-of-stock outcome", value: chosen(STOCKOUT_OPTIONS, node.how) },
    // With a reorder point given nothing is searched for, so the measure does nothing.
    ...(given ? [] : [{ name: "In-stock rate measure", value: chosen(SERVICE_GOAL_OPTIONS, node.goal) }]),
  ];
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
        <RulesRow label="Sales period length" help="Lead time, stock checks, and storage cost use this too.">
          <RulesSeg label="Sales period length" value={node.salesPer} options={SALES_PER_OPTIONS} onChange={(v) => set({ salesPer: v })} />
        </RulesRow>
      </RulesSection>
      <RulesSection title="Orders and shortages">
        <RulesRow label="Order size" help={<>“Refill to max stock” orders the difference between your max and what you have, counting what&apos;s already on the way. Leave “Max stock” blank on the card to use your reorder point plus one order quantity.</>}>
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
