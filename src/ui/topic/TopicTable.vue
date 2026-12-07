<script setup lang="ts">
import FigureCard from "../FigureCard.vue";
import UiDialog from "../UiDialog.vue";
import {
  vTableCard,
  numericCell,
  extractTableTsv,
  copyTableText,
} from "../table-card.ts";
import { computed, onBeforeUnmount, ref } from "vue";
import { tableTextAlign, tableColumnStyle } from "./table-text.ts";
import { provideTableStructureScales } from "./table-structure-scale.ts";
import TableText from "./TableText.vue";
import TableStructure from "./TableStructure.vue";
import type { TableRow, TableSpan } from "./blocks.ts";
import { paragraphPieces, sourceIdsOf } from "./chapter-text.ts";
import { useTopic } from "./context.ts";
import TopicRefs from "./TopicRefs.vue";

/**
 * A captioned three-line table. A cell is text (where `[1,2]` becomes source
 * buttons), a link or a compound drawing; data columns are centered; with `rowHeader` the first
 * cell of each row is a row header.
 */
provideTableStructureScales();
const props = defineProps<{
  caption: string;
  columns: string[];
  spans?: TableSpan[];
  rows: TableRow[];
  note?: string;
  rowHeader?: boolean;
}>();
const groups = computed(() => {
  const result: { label: string; colspan: number }[] = [];
  for (let column = 1; column <= props.columns.length;) {
    const span = props.spans?.find((s) => s.from === column);
    const colspan = span ? span.to - span.from + 1 : 1;
    result.push({ label: span?.label ?? "", colspan });
    column += colspan;
  }
  return result;
});
const columnStyles = computed(() =>
  props.columns.map((_, column) =>
    tableColumnStyle(
      props.rows.flatMap((row) => {
        if (typeof row === "string") return [];
        const cell = row[column];
        return [
          typeof cell === "string" ? cell : "text" in cell ? cell.text : "",
        ];
      }),
    ),
  ),
);
const canCopy = computed(
  () =>
    !props.rows.some(
      (row) =>
        typeof row !== "string" &&
        row.some((cell) => typeof cell !== "string" && "figure" in cell),
    ),
);
const overflowing = ref(false);
const wideOpen = ref(false);
const tableElement = ref<HTMLTableElement>();
const expandButton = ref<HTMLButtonElement>();
const copyFeedback = ref("");
const copyFailed = ref(false);
let triggerButton: HTMLElement | null = null;
let copyTimer: ReturnType<typeof setTimeout> | undefined;

function onOverflow(value: boolean) {
  overflowing.value = value;
}

function openWide(event: MouseEvent) {
  triggerButton =
    (event.currentTarget as HTMLElement | null) ?? expandButton.value ?? null;
  wideOpen.value = true;
}

function restoreFocus(event: Event) {
  if (triggerButton?.isConnected) {
    event.preventDefault();
    triggerButton.focus();
  }
}

async function copyTable() {
  if (!tableElement.value || !canCopy.value) return;
  const tsv = extractTableTsv(tableElement.value);
  if (tsv === null) return;
  const ok = await copyTableText(tsv);
  copyFailed.value = !ok;
  copyFeedback.value = ok ? "已复制" : "复制失败";
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copyFeedback.value = "";
  }, 2400);
}

onBeforeUnmount(() => {
  clearTimeout(copyTimer);
});

const { content } = useTopic();
const sourceIds = sourceIdsOf(content.sources);
const pieces = (cell: string) =>
  paragraphPieces(cell, [], new Set(), sourceIds);
</script>

<template>
  <FigureCard v-table-card="onOverflow" table :caption="caption">
    <div v-if="overflowing || canCopy" class="table-card-actions">
      <span
        v-if="copyFeedback && !wideOpen"
        class="table-card-feedback"
        :class="{ 'table-card-feedback--error': copyFailed }"
        role="status"
      >
        {{ copyFeedback }}
      </span>
      <button
        v-if="canCopy"
        type="button"
        class="button button--quiet table-card-action"
        @click="copyTable"
      >
        复制表格
      </button>
      <button
        v-if="overflowing"
        ref="expandButton"
        type="button"
        class="button button--quiet table-card-action"
        :aria-label="`放大查看：${caption}`"
        @click="openWide"
      >
        放大查看
      </button>
    </div>
    <div class="table-scroll">
      <table ref="tableElement" class="data-table">
        <caption class="visually-hidden">
          {{
            caption
          }}
        </caption>
        <thead>
          <tr v-if="spans?.length" class="column-groups">
            <th
              v-for="(group, i) in groups"
              :key="i"
              :colspan="group.colspan"
              :scope="group.label ? 'colgroup' : undefined"
            >
              <span v-if="group.label" class="group-label"
                ><TableText :text="group.label"
              /></span>
            </th>
          </tr>
          <tr>
            <th
              v-for="(column, i) in columns"
              :key="column"
              scope="col"
              :class="{ 'short-heading': tableTextAlign(column) === 'center' }"
              :style="{ textAlign: columnStyles[i].textAlign }"
            >
              <TableText :text="column" />
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, r) in rows"
            :key="r"
            :class="{ 'group-row': typeof row === 'string' }"
          >
            <th
              v-if="typeof row === 'string'"
              :colspan="columns.length"
              scope="rowgroup"
            >
              <TableText :text="row" />
            </th>
            <template v-else>
              <component
                :is="rowHeader && i === 0 ? 'th' : 'td'"
                v-for="(cell, i) in row"
                :key="i"
                :scope="rowHeader && i === 0 ? 'row' : undefined"
                :data-numeric="
                  typeof cell === 'string' && numericCell(cell) ? '' : undefined
                "
                :style="
                  typeof cell === 'string' && numericCell(cell)
                    ? undefined
                    : columnStyles[i]
                "
              >
                <TableStructure
                  v-if="typeof cell !== 'string' && 'figure' in cell"
                  :reference="cell.figure"
                />
                <a
                  v-else-if="typeof cell !== 'string'"
                  :href="cell.href"
                  :target="
                    cell.href.startsWith('/') && !cell.href.startsWith('//')
                      ? undefined
                      : '_blank'
                  "
                  rel="noreferrer"
                  ><TableText :text="cell.text"
                /></a>
                <template v-for="(piece, j) in pieces(cell)" v-else :key="j">
                  <TopicRefs v-if="piece.kind === 'refs'" :ids="piece.ids" />
                  <TableText
                    v-else-if="piece.kind === 'text'"
                    :text="piece.text"
                  />
                </template>
              </component>
            </template>
          </tr>
        </tbody>
      </table>
    </div>
    <template v-if="note" #caption><TableText :text="note" /></template>
  </FigureCard>
  <UiDialog
    v-model:open="wideOpen"
    :title="caption"
    size="full"
    close-label="关闭表格"
    @close-auto-focus="restoreFocus"
  >
    <template #toolbar>
      <template v-if="canCopy">
        <span
          v-if="copyFeedback && wideOpen"
          class="table-card-feedback"
          :class="{ 'table-card-feedback--error': copyFailed }"
          role="status"
        >
          {{ copyFeedback }}
        </span>
        <button
          type="button"
          class="button button--quiet table-card-action"
          @click="copyTable"
        >
          复制表格
        </button>
      </template>
    </template>
    <div v-if="wideOpen" class="table-dialog-body">
      <div class="table-dialog-scroll">
        <table class="data-table">
          <caption class="visually-hidden">
            {{
              caption
            }}
          </caption>
          <thead>
            <tr v-if="spans?.length" class="column-groups">
              <th
                v-for="(group, i) in groups"
                :key="i"
                :colspan="group.colspan"
                :scope="group.label ? 'colgroup' : undefined"
              >
                <span v-if="group.label" class="group-label"
                  ><TableText :text="group.label"
                /></span>
              </th>
            </tr>
            <tr>
              <th
                v-for="(column, i) in columns"
                :key="column"
                scope="col"
                :class="{
                  'short-heading': tableTextAlign(column) === 'center',
                }"
                :style="{ textAlign: columnStyles[i].textAlign }"
              >
                <TableText :text="column" />
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(row, r) in rows"
              :key="r"
              :class="{ 'group-row': typeof row === 'string' }"
            >
              <th
                v-if="typeof row === 'string'"
                :colspan="columns.length"
                scope="rowgroup"
              >
                <TableText :text="row" />
              </th>
              <template v-else>
                <component
                  :is="rowHeader && i === 0 ? 'th' : 'td'"
                  v-for="(cell, i) in row"
                  :key="i"
                  :scope="rowHeader && i === 0 ? 'row' : undefined"
                  :data-numeric="
                    typeof cell === 'string' && numericCell(cell)
                      ? ''
                      : undefined
                  "
                  :style="
                    typeof cell === 'string' && numericCell(cell)
                      ? undefined
                      : columnStyles[i]
                  "
                >
                  <TableStructure
                    v-if="typeof cell !== 'string' && 'figure' in cell"
                    :reference="cell.figure"
                  />
                  <a
                    v-else-if="typeof cell !== 'string'"
                    :href="cell.href"
                    :target="
                      cell.href.startsWith('/') && !cell.href.startsWith('//')
                        ? undefined
                        : '_blank'
                    "
                    rel="noreferrer"
                    ><TableText :text="cell.text"
                  /></a>
                  <template v-for="(piece, j) in pieces(cell)" v-else :key="j">
                    <TopicRefs v-if="piece.kind === 'refs'" :ids="piece.ids" />
                    <TableText
                      v-else-if="piece.kind === 'text'"
                      :text="piece.text"
                    />
                  </template>
                </component>
              </template>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="note" class="figure-card-caption table-dialog-note">
        <TableText :text="note" />
      </p>
    </div>
  </UiDialog>
</template>

<style scoped>
.data-table th,
.data-table td {
  text-align: center;
  vertical-align: middle;
  font-weight: 400;
}
.short-heading {
  min-width: var(--table-heading-width);
}
.column-groups th {
  border-bottom: none;
  padding-inline: var(--space-1);
}
.group-label {
  display: block;
  border-bottom: 1px solid var(--ink);
  padding-bottom: var(--space-2);
}
.group-row th {
  text-align: left;
  padding-block: var(--space-3) var(--space-1);
}
</style>
