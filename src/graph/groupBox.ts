// [[A1]] visualGraphCalculator, [[group-expand-push#LayoutFx]]
// Creation, within-group Tidy and autofit must share these, or Cleanup's tidy-then-autofit cycle drifts the box each run.
export const GROUP_PAD = 24;
export const GROUP_HEADER = 34; // matches GroupNode.css
export const GROUP_MIN_W = 140;
export const GROUP_MIN_H = 90;
