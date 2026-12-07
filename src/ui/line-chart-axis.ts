export function lineChartAxisBounds(
  series: readonly { points: readonly { x: number; y: number | null }[] }[],
  coordinate: "x" | "y",
  domain?: readonly [number, number],
) {
  if (domain) return { min: domain[0], max: domain[1] };
  const hasNegative = series.some(({ points }) =>
    points.some((point) => {
      const value = point[coordinate];
      return value !== null && value < 0 && Number.isFinite(value);
    }),
  );
  // Let ECharts choose ticks for an automatic bound. Passing undefined
  // clears a previously fixed bound when setOption merges the options.
  return { min: hasNegative ? undefined : 0, max: undefined };
}
