<script setup lang="ts">
import { computed, ref } from 'vue';
import DemoFrame from '@/shared/ui/DemoFrame.vue';
import CodeView from '@/shared/ui/CodeView.vue';
import Md from '@/shared/ui/Md.vue';
import { SegmentedControl } from '@/shared/ui';
import { loadCache } from '../model/run';
import type { CacheMode, Outcome } from '../model/types';

const props = defineProps<{ modes: CacheMode[]; source: string }>();
const revisit = loadCache(props.source);
const policies = props.modes.map(({ label }) => ({ label, value: label }));
const policy = ref(policies[0].value);
const current = computed(() => props.modes.find(mode => mode.label === policy.value) ?? props.modes[0]);
const header = computed(() => `Cache-Control: ${current.value.policy}` + (current.value.etag ? '\nETag: "v1"' : ''));
const times = [5, 11, 16].map(minute => ({
  value: String(minute * 60), label: `12:${String(minute).padStart(2, '0')}`,
}));
const versions = [
  { value: 'v1', label: 'v1 · без изменений' },
  { value: 'v2', label: 'v2 · изменена в 12:03' },
];
const seconds = ref(times[1].value);
const version = ref('v1');
const outcome = computed(() => revisit(current.value, Number(seconds.value), version.value === 'v2'));

const branches: { question: string; exit: string; result: Outcome }[] = [
  { question: 'Копия сохранена?', exit: 'Нет → GET → 200 с телом', result: 'miss' },
  { question: 'Можно сразу взять свежую копию?', exit: 'Да → из кеша без запроса', result: 'fresh' },
  { question: 'Допустимо обновление в фоне?', exit: 'Да → из кеша и фоновый запрос', result: 'background' },
  { question: 'Есть метка для проверки?', exit: 'Нет → GET → 200 с телом', result: 'unconditional' },
  { question: 'Сервер подтвердил версию v1?', exit: 'Да → 304 без тела', result: 'validated' },
];
const messages: Record<Outcome, string> = {
  miss: 'Сохранённой копии нет. Сервер вернёт файл целиком.',
  fresh: 'Браузер не отправит запрос за стилями.',
  background: 'Браузер покажет сохранённые стили, пока идёт обновление.',
  unconditional: 'Без метки версии серверу придётся передать весь файл.',
  modified: 'Метка изменилась. Сервер пришлёт новый файл с ответом 200.',
  validated: 'Сервер подтвердит версию ответом 304 без тела.',
};
const fromCache = computed(() => ['fresh', 'background', 'validated'].includes(outcome.value));
const last = computed(() => branches.findIndex(branch => branch.result === outcome.value));
</script>

<template>
  <DemoFrame>
    <template #toolbar>
      <div class="ch-controls">
        <span class="t-label">Модель · первый ответ в 12:00</span>
        <SegmentedControl v-model="policy" class="l-pills" label="Политика кеширования" :options="policies" />
      </div>
    </template>

    <div class="ch-body">
      <CodeView class="ch-header" lang="text" :code="header" />
      <div class="ch-settings">
        <div class="ch-controls">
          <span class="t-label">Повторный визит</span>
          <SegmentedControl v-model="seconds" class="l-pills" label="Повторный визит" :options="times" />
        </div>
        <div class="ch-controls">
          <span class="t-label">Версия на сервере</span>
          <SegmentedControl v-model="version" class="l-pills" label="Версия на сервере" :options="versions" />
        </div>
      </div>
      <div class="ch-tree">
        <div v-for="(branch, i) in branches" :key="branch.result" class="ch-branch">
          <span class="ch-question" :class="{ 'ch-path': last === -1 || i <= last }">
            {{ branch.question }}
          </span>
          <span class="ch-exit" :aria-current="outcome === branch.result ? 'step' : undefined">
            {{ branch.exit }}
          </span>
        </div>
        <span class="ch-exit" :aria-current="outcome === 'modified' ? 'step' : undefined">
          Нет → 200 с новой версией
        </span>
      </div>
      <output :data-outcome="outcome">
        {{ messages[outcome] }}
        Браузер применит {{ fromCache ? 'v1 из кеша' : version + ' из ответа сервера' }}.
      </output>
      <Md :text="current.note" />
    </div>
  </DemoFrame>
</template>

<style scoped>
.ch-controls, .ch-body, .ch-tree {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
.ch-body {
  padding: 20px;
  gap: 18px;
  font-size: var(--fs-6);
  line-height: 1.6;
  color: var(--prose);
}
.ch-header {
  margin: 0;
  padding: 14px 16px;
  border-radius: var(--r2);
  background: var(--ink);
  color: var(--code-fg);
  font-family: var(--mono);
  font-size: var(--fs-3);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.ch-settings {
  display: flex;
  flex-wrap: wrap;
  gap: 16px 30px;
}
.ch-tree { gap: 18px; font-size: var(--fs-5); }
.ch-branch { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
.ch-question, .ch-exit {
  display: flex;
  align-items: center;
  position: relative;
  padding: 10px 14px;
  border-radius: var(--r2);
  color: var(--text-muted);
  background: var(--surface-2);
}
.ch-question::before, .ch-question::after {
  position: absolute;
  color: var(--text-muted);
  line-height: 1;
}
.ch-question::before { content: '→'; left: calc(100% + 4px); }
.ch-question::after { content: '↓'; top: calc(100% + 1px); left: 50%; }
.ch-tree > .ch-exit { align-self: flex-start; box-sizing: border-box; width: calc(50% - 12px); }
.ch-path { background: var(--tone-info-bg); color: var(--tone-info-text); }
.ch-exit[aria-current], output {
  color: var(--tone-ok-text);
  background: var(--tone-ok-bg);
  font-weight: 600;
}
output { padding: 12px 16px; border-radius: var(--r2); }
@media (max-width: 540px) {
  .ch-body { padding: 14px; }
  .ch-tree { font-size: var(--fs-4); line-height: 1.4; }
  .ch-question, .ch-exit { padding: 8px; }
}
</style>
