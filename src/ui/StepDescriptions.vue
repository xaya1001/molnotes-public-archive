<script setup lang="ts">
import type { ComponentPublicInstance } from "vue";

defineProps<{
  items: { title: string; text: string; number?: number; block?: string }[];
  numbered?: boolean;
  columns?: boolean;
  interactive?: boolean;
  activeIndex?: number | null;
  idPrefix?: string;
}>();

const emit = defineEmits<{
  select: [index: number];
  locate: [index: number];
  clear: [];
}>();

const triggerEls: (HTMLButtonElement | null)[] = [];

function setTriggerRef(
  el: Element | ComponentPublicInstance | null,
  index: number,
) {
  triggerEls[index] = el instanceof HTMLButtonElement ? el : null;
}

function focusStep(index: number) {
  const button = triggerEls[index];
  if (!button) return;
  button.focus({ preventScroll: true });
  button.scrollIntoView({ block: "nearest" });
}

defineExpose({ focusStep });
</script>
<template>
  <div class="step-descriptions-layout">
    <ol
      class="step-descriptions"
      :class="{
        'step-descriptions--columns': columns,
        'step-descriptions--numbered': numbered,
        'step-descriptions--interactive': interactive,
      }"
    >
      <li
        v-for="(item, index) in items"
        :key="index"
        :id="idPrefix ? `${idPrefix}-step-${index}` : undefined"
        class="step-description"
        :class="{
          'step-description--interactive': interactive,
          'step-description--active': interactive && activeIndex === index,
          'step-description--blocked': Boolean(item.block),
          'step-description--dimmed':
            interactive && activeIndex != null && activeIndex !== index,
        }"
      >
        <template v-if="interactive">
          <button
            :ref="(el) => setTriggerRef(el, index)"
            type="button"
            class="step-description-trigger"
            :aria-pressed="activeIndex === index"
            :data-step-item="index"
            @click="emit('select', index)"
            @keydown.esc="emit('clear')"
          >
            <span
              v-if="numbered"
              class="step-number"
              :class="{ 'step-number--blocked': item.block }"
              >{{ item.number ?? index + 1 }}</span
            >
            <span v-if="item.title" class="step-description-title">{{
              item.title
            }}</span>
            <span v-if="item.text" class="step-description-text">{{
              item.text
            }}</span>
          </button>
          <button
            v-if="activeIndex === index"
            type="button"
            class="step-description-locate"
            :aria-label="`定位步骤 ${item.number ?? index + 1} 到图内`"
            @click="emit('locate', index)"
            @keydown.esc="emit('clear')"
          >
            定位到图
          </button>
        </template>
        <template v-else>
          <span
            v-if="numbered"
            class="step-number"
            :class="{ 'step-number--blocked': item.block }"
            >{{ item.number ?? index + 1 }}</span
          >
          <h4 v-if="item.title">{{ item.title }}</h4>
          <p v-if="item.text">{{ item.text }}</p>
        </template>
      </li>
    </ol>
  </div>
</template>
<style scoped>
.step-descriptions-layout {
  container-type: inline-size;
}
.step-descriptions {
  display: grid;
  gap: var(--space-5) var(--space-4);
  margin: var(--space-3) 0 0;
  padding: 0;
  list-style: none;
}
.step-descriptions--interactive {
  gap: var(--space-3) var(--space-4);
}
.step-description {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-1) var(--space-2);
  align-content: start;
  margin: 0;
}
.step-descriptions--numbered
  .step-description:not(.step-description--interactive) {
  grid-template-columns: var(--figure-step-size) minmax(0, 1fr);
}
.step-description--interactive {
  padding: var(--space-2) var(--space-3);
  border: 1px solid transparent;
  border-radius: var(--radius);
  transition:
    opacity var(--duration) var(--ease),
    background-color var(--duration) var(--ease),
    border-color var(--duration) var(--ease);
}
.step-description--interactive:hover {
  background: var(--paper-deep);
}
.step-description--active,
.step-description--active:hover {
  border-color: var(--accent);
  background: var(--accent-soft);
}
.step-description--blocked.step-description--active,
.step-description--blocked.step-description--active:hover {
  border-color: var(--danger);
  background: var(--danger-soft);
}
.step-description--dimmed {
  opacity: 0.52;
}
.step-description--dimmed:hover,
.step-description--dimmed:focus-within {
  opacity: 0.92;
}
.step-description-trigger {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-1) var(--space-2);
  align-content: start;
  width: 100%;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.step-descriptions--numbered .step-description-trigger {
  grid-template-columns: var(--figure-step-size) minmax(0, 1fr);
}
.step-description h4,
.step-description-title {
  margin: 0;
  color: var(--ink);
  font: 600 var(--text-sm) / 1.7 var(--font-sans);
  transition: color var(--duration) var(--ease);
}
.step-description--active .step-description-title {
  color: var(--accent-strong);
}
.step-description--blocked.step-description--active .step-description-title {
  color: var(--danger);
}
.step-description p,
.step-description-text {
  margin: 0;
  color: var(--ink-soft);
  font: var(--text-sm) / 1.7 var(--font-sans);
}
.step-descriptions--numbered p,
.step-descriptions--numbered .step-description-text {
  grid-column: 2;
}
.step-description-locate {
  justify-self: start;
  margin-top: var(--space-1);
  padding: var(--space-1) var(--space-2);
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--accent-strong);
  font: 500 var(--text-sm) / 1.3 var(--font-sans);
  cursor: pointer;
  transition:
    background-color var(--duration) var(--ease),
    color var(--duration) var(--ease);
}
.step-descriptions--numbered .step-description-locate {
  margin-left: var(--figure-step-size);
}
.step-description-locate:hover {
  background: rgb(29 77 128 / 0.1);
}
.step-description--blocked .step-description-locate {
  color: var(--danger);
}
.step-description--blocked .step-description-locate:hover {
  background: rgb(163 50 42 / 0.1);
}
.step-number {
  grid-row: 1 / 3;
}
@container (min-width: 600px) {
  .step-descriptions--columns {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
