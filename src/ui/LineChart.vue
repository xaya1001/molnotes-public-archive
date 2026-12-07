<script setup lang="ts">
import FigureCard from "./FigureCard.vue";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import * as echarts from "echarts/core";
import { LineChart, ScatterChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import type { EChartsType } from "echarts/core";
import { lineChartAxisBounds } from "./line-chart-axis.ts";

echarts.use([
  LineChart,
  ScatterChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  SVGRenderer,
]);

/** One plotted series: a line, or scattered points such as measured readings. */
export interface ChartSeries {
  name: string;
  points: { x: number; y: number }[];
  scatter?: boolean;
}

const props = defineProps<{
  /** The single series, when `series` is not given. */
  points?: { x: number; y: number }[];
  /** Several named series with a legend; scatter ones are drawn as points only. */
  series?: ChartSeries[];
  caption?: string;
  xLabel: string;
  yLabel: string;
  /** Fixed axis range; otherwise the axis follows the data, starting at 0 for nonnegative values. */
  xDomain?: readonly [number, number];
  yDomain?: readonly [number, number];
}>();

const paletteTokens = [
  "--accent",
  "--ink",
  "--success",
  "--danger",
  "--ink-muted",
] as const;

const element = ref<HTMLElement | null>(null);
const height = ref(220);
const hiddenSeries = ref<Record<string, boolean>>({});
const activeSeriesName = ref<string | null>(null);
const activePointIndex = ref<number | null>(null);
const dataTableOpen = ref(false);
let chart: EChartsType | undefined;
let resizeObserver: ResizeObserver | undefined;

const normalizedSeries = computed<ChartSeries[]>(
  () => props.series ?? [{ name: props.yLabel, points: props.points ?? [] }],
);
const showLegend = computed(() => normalizedSeries.value.length > 1);
const visibleSeries = computed(() =>
  normalizedSeries.value.filter((item) => !hiddenSeries.value[item.name]),
);

function formatValue(value: number) {
  if (!Number.isFinite(value)) return String(value);
  const normalized = Number(value.toPrecision(12));
  return Object.is(normalized, -0) ? "0" : String(normalized);
}

function seriesColorToken(index: number) {
  return `var(${paletteTokens[index % paletteTokens.length]})`;
}

const activeEntry = computed(() => {
  if (activePointIndex.value === null) return null;
  const available = visibleSeries.value.filter(
    (item) => item.points.length > 0,
  );
  if (!available.length) return null;
  const current =
    available.find((item) => item.name === activeSeriesName.value) ??
    available[0];
  const index = Math.max(
    0,
    Math.min(activePointIndex.value, current.points.length - 1),
  );
  return {
    series: current,
    seriesIndex: normalizedSeries.value.indexOf(current),
    index,
    point: current.points[index],
    total: current.points.length,
  };
});

const activeReadout = computed(() => {
  if (activePointIndex.value === null) return "";
  const entry = activeEntry.value;
  if (!entry) return visibleSeries.value.length ? "" : "当前未显示任何序列";
  const prefix = showLegend.value ? `${entry.series.name}，` : "";
  return `${prefix}第 ${entry.index + 1}/${entry.total} 点：${props.xLabel} ${formatValue(entry.point.x)}，${props.yLabel} ${formatValue(entry.point.y)}`;
});

function syncActivePoint() {
  if (activePointIndex.value === null) return;
  const entry = activeEntry.value;
  if (!entry) return;
  activeSeriesName.value = entry.series.name;
  activePointIndex.value = entry.index;
}

function syncTooltip() {
  const entry = activeEntry.value;
  if (!chart || !entry || entry.seriesIndex < 0) return;
  chart.dispatchAction({
    type: "showTip",
    seriesIndex: entry.seriesIndex,
    dataIndex: entry.index,
  });
}

function toggleSeries(name: string) {
  hiddenSeries.value = {
    ...hiddenSeries.value,
    [name]: !hiddenSeries.value[name],
  };
  syncActivePoint();
  render();
  syncTooltip();
}

function onChartFocus() {
  if (activePointIndex.value === null) {
    const first = visibleSeries.value.find((item) => item.points.length > 0);
    if (!first) return;
    activeSeriesName.value = first.name;
    activePointIndex.value = 0;
  } else {
    syncActivePoint();
  }
  syncTooltip();
}

function onChartKeydown(event: KeyboardEvent) {
  const available = visibleSeries.value.filter(
    (item) => item.points.length > 0,
  );
  if (!available.length) return;
  const currentSeriesIndex = Math.max(
    0,
    available.findIndex((item) => item.name === activeSeriesName.value),
  );
  let targetSeries = available[currentSeriesIndex];
  let index = activePointIndex.value ?? 0;
  switch (event.key) {
    case "ArrowRight":
      event.preventDefault();
      index = Math.min(targetSeries.points.length - 1, index + 1);
      break;
    case "ArrowLeft":
      event.preventDefault();
      index = Math.max(0, index - 1);
      break;
    case "Home":
      event.preventDefault();
      index = 0;
      break;
    case "End":
      event.preventDefault();
      index = targetSeries.points.length - 1;
      break;
    case "ArrowDown":
      if (available.length <= 1) return;
      event.preventDefault();
      targetSeries = available[(currentSeriesIndex + 1) % available.length];
      index = Math.min(index, targetSeries.points.length - 1);
      break;
    case "ArrowUp":
      if (available.length <= 1) return;
      event.preventDefault();
      targetSeries =
        available[
          (currentSeriesIndex - 1 + available.length) % available.length
        ];
      index = Math.min(index, targetSeries.points.length - 1);
      break;
    default:
      return;
  }
  activeSeriesName.value = targetSeries.name;
  activePointIndex.value = index;
  syncTooltip();
}

function token(name: string) {
  if (!element.value) throw new Error("Chart mount element is missing");
  return getComputedStyle(element.value).getPropertyValue(name).trim();
}

function render() {
  const ink = token("--ink-muted");
  const rule = token("--rule");
  const font = token("--font-sans");
  const axis = {
    type: "value" as const,
    nameTextStyle: { color: ink, fontFamily: font, fontSize: 12 },
    axisLabel: { color: ink, fontFamily: font, fontSize: 12 },
    axisLine: { lineStyle: { color: token("--rule-strong") } },
    splitLine: { lineStyle: { color: rule } },
  };
  const palette = [
    token("--accent"),
    token("--ink"),
    token("--success") || "#2a7",
    token("--danger") || "#c33",
    token("--ink-muted"),
  ];
  const series = normalizedSeries.value;
  const selected = Object.fromEntries(
    series.map((item) => [item.name, !hiddenSeries.value[item.name]]),
  );
  chart?.setOption(
    {
      grid: {
        left: 54,
        right: 18,
        top: 24,
        bottom: 48,
      },
      legend: {
        show: false,
        selected,
      },
      tooltip: { trigger: "axis", textStyle: { fontFamily: font } },
      xAxis: {
        ...axis,
        ...lineChartAxisBounds(series, "x", props.xDomain),
        name: props.xLabel,
        nameLocation: "middle",
        nameGap: 30,
      },
      yAxis: {
        ...axis,
        ...lineChartAxisBounds(series, "y", props.yDomain),
        name: props.yLabel,
      },
      series: series.map((item, i) => ({
        name: item.name,
        type: item.scatter ? "scatter" : "line",
        data: item.points.map(({ x, y }) => [x, y]),
        symbolSize: item.scatter ? 9 : 6,
        symbol: item.scatter ? "diamond" : "circle",
        color: palette[i % palette.length],
      })),
    },
    { replaceMerge: ["series"] },
  );
}

onMounted(() => {
  if (!element.value) throw new Error("Chart mount element is missing");
  chart = echarts.init(element.value, undefined, { renderer: "svg" });
  chart.on("legendselectchanged", (event: unknown) => {
    const selected = (event as { selected?: Record<string, boolean> })
      ?.selected;
    if (!selected) return;
    const next: Record<string, boolean> = {};
    for (const [name, visible] of Object.entries(selected)) {
      if (!visible) next[name] = true;
    }
    hiddenSeries.value = next;
    syncActivePoint();
  });
  resizeObserver = new ResizeObserver(([entry]) => {
    height.value = Math.max(220, Math.round(entry.contentRect.width * 0.5));
    chart?.resize();
    syncTooltip();
  });
  resizeObserver.observe(element.value);
  render();
});
watch(
  () => [
    props.points,
    props.series,
    props.xLabel,
    props.yLabel,
    props.xDomain,
    props.yDomain,
  ],
  () => {
    syncActivePoint();
    render();
    syncTooltip();
  },
);
onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  chart?.dispose();
});
</script>

<template>
  <FigureCard :caption="caption">
    <div
      v-if="showLegend"
      class="chart-legend"
      role="group"
      aria-label="曲线图例"
    >
      <button
        v-for="(item, i) in normalizedSeries"
        :key="item.name"
        type="button"
        class="chart-legend-item"
        :aria-pressed="!hiddenSeries[item.name]"
        @click="toggleSeries(item.name)"
      >
        <span
          class="chart-legend-swatch"
          :class="{ 'chart-legend-swatch--scatter': item.scatter }"
          :style="{ '--series-color': seriesColorToken(i) }"
          aria-hidden="true"
        />
        <span class="chart-legend-label">{{ item.name }}</span>
      </button>
    </div>
    <div
      ref="element"
      class="line-chart"
      :style="{ height: height + 'px' }"
      tabindex="0"
      role="img"
      :aria-label="`${yLabel} 随 ${xLabel} 变化的曲线`"
      @focus="onChartFocus"
      @keydown="onChartKeydown"
    ></div>
    <p
      class="chart-readout"
      :class="{ 'visually-hidden': !activeReadout }"
      aria-live="polite"
      aria-atomic="true"
    >
      {{ activeReadout }}
    </p>
    <details
      class="chart-data"
      @toggle="dataTableOpen = ($event.target as HTMLDetailsElement).open"
    >
      <summary class="chart-data-summary">数据表</summary>
      <template v-if="dataTableOpen">
        <div v-if="visibleSeries.length" class="table-scroll chart-data-scroll">
          <table class="data-table chart-data-table">
            <caption class="visually-hidden">
              {{
                caption || `${yLabel} 随 ${xLabel} 变化的数据表`
              }}
            </caption>
            <thead>
              <tr>
                <th v-if="showLegend" scope="col">序列</th>
                <th scope="col">{{ xLabel }}</th>
                <th scope="col">{{ yLabel }}</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="item in visibleSeries" :key="item.name">
                <tr
                  v-for="(point, p) in item.points"
                  :key="`${item.name}-${p}`"
                >
                  <th v-if="showLegend" scope="row">{{ item.name }}</th>
                  <td data-numeric="">{{ formatValue(point.x) }}</td>
                  <td data-numeric="">{{ formatValue(point.y) }}</td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
        <p v-else class="chart-data-empty">当前未显示任何序列。</p>
      </template>
    </details>
  </FigureCard>
</template>

<style scoped>
.chart-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
}

.chart-legend-item {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  max-width: 100%;
  min-height: 2rem;
  padding: var(--space-1) var(--space-3);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--ink);
  font: 500 var(--text-sm) / 1.35 var(--font-sans);
  text-align: left;
  cursor: pointer;
  transition:
    opacity var(--duration) var(--ease),
    background-color var(--duration) var(--ease),
    border-color var(--duration) var(--ease);
}

.chart-legend-item:hover {
  border-color: var(--ink-muted);
}

.chart-legend-item[aria-pressed="false"] {
  opacity: 0.55;
  border-color: var(--rule);
  background: var(--paper-deep);
  color: var(--ink-soft);
  text-decoration: line-through;
}

.chart-legend-swatch {
  flex: none;
  width: 0.875rem;
  height: 2px;
  background: var(--series-color);
  border-radius: 1px;
}

.chart-legend-swatch--scatter {
  width: 0.5rem;
  height: 0.5rem;
  transform: rotate(45deg);
  border-radius: 1px;
}

.chart-legend-label {
  min-width: 0;
  overflow-wrap: anywhere;
}

.line-chart {
  width: 100%;
  border-radius: var(--radius-sm);
}

.chart-readout {
  margin: var(--space-2) 0 0;
  color: var(--ink-soft);
  font: var(--text-sm) / 1.5 var(--font-sans);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.chart-data {
  margin-top: var(--space-3);
  border-top: 1px solid var(--rule);
}

.chart-data-summary {
  display: inline-flex;
  align-items: center;
  min-height: 2rem;
  padding-top: var(--space-2);
  color: var(--ink-soft);
  font: 500 var(--text-sm) / 1.4 var(--font-sans);
  cursor: pointer;
}

.chart-data-summary:hover {
  color: var(--ink);
}

.chart-data-scroll {
  max-height: 18rem;
  overflow: auto;
  margin-top: var(--space-2);
}

.chart-data-table th[scope="row"] {
  font-weight: 400;
  text-align: left;
}

.chart-data-table td[data-numeric] {
  font-variant-numeric: tabular-nums;
}

.chart-data-empty {
  margin: var(--space-2) 0 0;
  color: var(--ink-muted);
  font: var(--text-sm) / 1.5 var(--font-sans);
}
</style>
