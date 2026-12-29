import { ARITHMETIC_OP_META, type ArithmeticOp, type ArithmeticNode as ArithmeticNodeType } from "../nodeClasses";
import { arithmeticIcon } from "./opIcons";
import { makeOpNodeComponent } from "./standardNode";

export const ArithmeticComponent = makeOpNodeComponent<ArithmeticOp, ArithmeticNodeType>(ARITHMETIC_OP_META, (n) => n.cachedResult, { icon: arithmeticIcon, operands: ["a", "b"] });
