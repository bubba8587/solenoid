import { IsInNode as IsInNodeType, TallyNode as TallyNodeType } from "../nodeClasses";
import { makeNodeComponent } from "./standardNode";

export const IsInComponent = makeNodeComponent<IsInNodeType>((n) => n.cachedResult);
export const TallyComponent = makeNodeComponent<TallyNodeType>((n) => n.cachedResult);
