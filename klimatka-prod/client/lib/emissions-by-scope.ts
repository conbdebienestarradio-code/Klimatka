import type { CalculationResult, EnvironmentalInput } from "@shared/environment";

export function emissionsByScope(runs: CalculationResult[]) {
  const totals: Record<"direct" | "grid" | "contractual" | "indirect", number | null> = {
    direct: null,
    grid: null,
    contractual: null,
    indirect: null,
  };

  for (const run of runs) {
    const tonnes = run.co2eTotalTonnes;
    if (
      tonnes === null || !Number.isFinite(tonnes) ||
      run.dataQualityRating === "Insuficiente" ||
      run.digitalUsage || run.category === "AI" || run.category === "INTERNET"
    ) continue;

    const scope = /^Scope\s+([123])\b/i.exec(run.scope)?.[1];
    if (!scope) continue;
    const activity = run.snapshot.activity as EnvironmentalInput | undefined;
    const key = scope === "1" ? "direct"
      : scope === "3" ? "indirect"
      : activity?.subcategory === "MARKET_BASED" || /market-based/i.test(run.scope)
        ? "contractual" : "grid";
    totals[key] = (totals[key] ?? 0) + tonnes;
  }

  return totals;
}
