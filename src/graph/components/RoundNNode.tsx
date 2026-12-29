import { ROUNDN_OP_META, type RoundNOp, type RoundNNode as RoundNNodeType } from "../nodeClasses";
import { makeOpNodeComponent } from "./standardNode";

export const RoundNComponent = makeOpNodeComponent<RoundNOp, RoundNNodeType>(ROUNDN_OP_META, (n) => n.cachedResult, { icon: (op) => ROUNDN_OP_META[op].label, operands: ["value", "digits"] });
