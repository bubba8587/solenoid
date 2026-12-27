// [[components#The design system]]: a realm's arms, drawn (`arms.ts`), the same wherever the realm is named.
import { memo, useId, useMemo } from "react";
import { CHARGES, arms, type Blazon } from "./arms";

const SHIELD = "M4 3H60V34C60 53 47 64 32 70C17 64 4 53 4 34Z";

/** Where a charge goes and how large, by what else is on the shield. */
const SEATS: Partial<Record<Blazon["field"], readonly (readonly [number, number, number])[]>> = {
  pale: [[32, 33, 0.95]], fess: [[32, 33, 0.9]], bend: [[32, 33, 0.8]], sinister: [[32, 33, 0.8]], cross: [[32, 31, 0.75]],
  chevron: [[17, 18, 0.85], [47, 18, 0.85], [32, 55, 0.85]], chief: [[32, 44, 1.6]], bordure: [[32, 34, 1.55]], pile: [[32, 17, 1.05]],
};
const MIDDLE = [[32, 34, 1.85]] as const, SMALL = [[32, 34, 2.2]] as const;
/** Fields whose charge lies on the ordinary itself, in the color under it. */
const ON: ReadonlySet<Blazon["field"]> = new Set<Blazon["field"]>(["pale", "fess", "bend", "sinister", "cross", "pile"]);
const CHECKS = Array.from({ length: 25 }, (_, i) => (i % 2 ? "" : `M${(i % 5) * 11.2 + 4} ${Math.floor(i / 5) * 13.6 + 3}h11.2v13.6h-11.2z`)).join("");

function Ordinary({ field, fill }: { field: Blazon["field"]; fill: string }) {
  const band = (d: string, w: number) => <path d={d} fill="none" stroke={fill} strokeWidth={w} />;
  const part = (d: string) => <path d={d} fill={fill} />;
  switch (field) {
    case "pale": return band("M32 0V72", 24);
    case "fess": return band("M0 33H64", 24);
    case "bend": return band("M-4 -3L68 69", 21);
    case "sinister": return band("M68 -3L-4 69", 21);
    case "chevron": return band("M-2 62L32 30L66 62", 12);
    case "cross": return band("M32 0V72M0 31H64", 18);
    case "saltire": return band("M-2 -2L66 64M66 -2L-2 64", 13);
    case "chief": return part("M0 0H64V23H0Z");
    case "bordure": return band(SHIELD, 15);
    case "pall": return band("M-2 -4L32 32L66 -4M32 30V72", 13);
    case "pile": return part("M10 0H54L32 60Z");
    case "per pale": return part("M32 0H64V72H32Z");
    case "per fess": return part("M0 34H64V72H0Z");
    case "per bend": return part("M4 3L62 62V72H4Z");
    case "quarterly": return part("M32 0H64V34H32ZM0 34H32V72H0Z");
    case "barry": return band("M0 20H64M0 43H64M0 66H64", 11.5);
    case "paly": return band("M18 0V72M37 0V72M56 0V72", 9.5);
    case "bendy": return band("M-14 26L50 90M-14 -4L70 80M8 -14L80 58", 10);
    case "chequy": return part(CHECKS);
    default: return null;
  }
}

export const Arms = memo(function Arms({ name, color, size = 16 }: { name: string; color: number; /** Its width in px. */ size?: number }) {
  const clip = useId();
  const a = useMemo(() => arms(name, color), [name, color]);
  const under = a.metalField ? a.metal : a.color, over = a.metalField ? a.color : a.metal;
  // Small, a shield keeps one sign: the charge alone, or the ordinary where there is none.
  const small = size < 22, field = small && a.charge ? "plain" : a.field;
  const ink = !small && ON.has(a.field) ? under : over;
  return (
    <svg className="world-arms" width={size} height={size * 1.125} viewBox="0 0 64 72" role="img" aria-label={`Arms of ${name}: ${a.words}`}>
      <title>{a.words}</title>
      <clipPath id={clip}><path d={SHIELD} /></clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width={64} height={72} fill={under} />
        <Ordinary field={field} fill={over} />
        {a.charge && (small ? SMALL : SEATS[a.field] ?? MIDDLE).map(([x, y, k], i) => <path key={i} d={CHARGES[a.charge!].d} transform={`translate(${x} ${y}) scale(${k})`} fill={ink} />)}
      </g>
      <path className="world-arms__rim" d={SHIELD} fill="none" strokeWidth={Math.max(2, 70 / size)} />
    </svg>
  );
});
