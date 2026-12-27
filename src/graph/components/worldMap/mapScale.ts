// [[C100]] chartIsAValue: round lengths for a map's scale bar.

/** A round length near `want` kilometers and no longer: 1, 2 or 5 of some power of ten. */
export function roundKm(want: number): number {
  const p = 10 ** Math.floor(Math.log10(Math.max(1e-3, want)));
  return Number((([5, 2, 1].find((m) => m * p <= want * (1 + 1e-9)) ?? 1) * p).toPrecision(3));
}

export const lengthText = (km: number): string => (km < 1 ? `${Math.round(km * 1000).toLocaleString("en-US")} m` : `${km.toLocaleString("en-US")} km`);
