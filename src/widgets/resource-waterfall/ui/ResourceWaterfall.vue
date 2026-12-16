<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { linear, niceTicks } from '@/shared/lib/chart';
import ChartFrame from '@/shared/ui/ChartFrame.vue';
import DemoFrame from '@/shared/ui/DemoFrame.vue';
import { Button, SegmentedControl } from '@/shared/ui';
import type { WaterfallRow } from '../model/types';
import { loadTiming } from '../model/timing';
import { fmtKb as kb } from '@/shared/lib/format';

const props = defineProps<{ source: string }>();
const { resourceTimings, waterfallPhases, delivery } = loadTiming(props.source);
const WIDTH = 880;
const ROW_H = 26;
const BAR = 13;
const PAD = { top: 16, right: 208, bottom: 42, left: 200 };
const PLOT_W = WIDTH - PAD.left - PAD.right;
const rows = ref<WaterfallRow[]>([]);
const scope = ref('first');
const mounted = ref(false);
const options = [
  { value: 'first', label: 'первые 20' },
  { value: 'all', label: 'все записи' },
];

const labels = {
  local: 'из кеша',
  validated: 'проверка',
  body: 'с телом',
  empty: 'без тела*',
  worker: 'воркер',
  unknown: 'нет данных',
};

function shortName(url: string): string {
  try {
    const parsed = new URL(url, location.href);
    const file = parsed.pathname.split('/').filter(Boolean).pop() ?? parsed.hostname;
    const label = parsed.origin === location.origin ? file : `${parsed.hostname}/${file}`;
    return label.length > 23 ? `${label.slice(0, 22)}…` : label;
  } catch {
    return url.slice(0, 26);
  }
}

function collect() {
  rows.value = resourceTimings(performance).map((entry, i) => ({
    key: `${entry.name}#${i}`,
    name: shortName(entry.name),
    full: entry.name,
    start: entry.startTime,
    end: entry.responseEnd,
    phases: waterfallPhases(entry),
    delivery: delivery(entry),
    protocol: entry.nextHopProtocol,
    transferSize: entry.transferSize,
  })).sort((a, b) => a.start - b.start);
}

let observer: PerformanceObserver | null = null;

onMounted(() => {
  mounted.value = true;
  collect();

  // Ресурсы догружаются и после монтирования: шрифт, картинка, соседний остров. Снимок,
  // сделанный один раз, показал бы неполную картину — поэтому подписываемся на новые записи.
  if (typeof PerformanceObserver !== 'undefined') {
    observer = new PerformanceObserver(() => collect());
    observer.observe({ type: 'resource', buffered: true });
  }
});

onBeforeUnmount(() => observer?.disconnect());

const visible = computed(() => scope.value === 'first' ? rows.value.slice(0, 20) : rows.value);

const chartHeight = computed(() => PAD.top + PAD.bottom + Math.max(1, visible.value.length) * ROW_H);
const plotHeight = computed(() => chartHeight.value - PAD.top - PAD.bottom);

/** Верх шкалы — конец самого позднего ресурса, с небольшим запасом. */
const maxMs = computed(() => {
  const end = Math.max(1, ...visible.value.map((r) => r.end));
  return end * 1.04;
});

const x = computed(() => linear([0, maxMs.value], [0, PLOT_W]));

const xTicks = computed(() =>
  niceTicks([0, maxMs.value], 5)
    .filter((t) => t <= maxMs.value)
    .map((t) => ({ at: x.value(t), label: String(Math.round(t)) })),
);

const yTicks = computed(() =>
  visible.value.map((row, i) => ({ at: i * ROW_H + ROW_H / 2, label: row.name })),
);

const stats = computed(() => ({
  local: visible.value.filter(row => row.delivery === 'local').length,
  validated: visible.value.filter(row => row.delivery === 'validated').length,
  body: visible.value.filter(row => row.delivery === 'body').length,
  protocols: [...new Set(visible.value.map(row => row.protocol).filter(Boolean))],
  empty: visible.value.filter(row => row.delivery === 'empty').length,
  worker: visible.value.filter(row => row.delivery === 'worker').length,
  unknown: visible.value.filter(row => row.delivery === 'unknown').length,
  transferred: visible.value.reduce((sum, row) => sum + row.transferSize, 0),
}));

function reload() {
  location.reload();
}
</script>

<template>
  <DemoFrame>
    <template #toolbar>
      <div class="bar">
        <span class="t-label">загрузка этого урока</span>
        <div class="controls">
          <SegmentedControl v-model="scope" class="l-pills" label="Какие ресурсы показывать" :options="options" />
          <Button variant="secondary" @click="reload">перезагрузить и снять заново</Button>
        </div>
      </div>
    </template>

    <div class="body">
      <div v-if="!mounted" class="empty">Читаем журнал загрузки…</div>
      <template v-else-if="visible.length">
        <div class="stats">
          <span>Показано {{ visible.length }} из {{ rows.length }}</span>
          <span data-delivery="local">{{ stats.local }} из кеша без сети</span>
          <span data-delivery="validated">Проверка копии — {{ stats.validated }}</span>
          <span data-delivery="body">С телом — {{ stats.body }}</span>
          <span v-if="stats.empty" data-delivery="empty">Без тела* — {{ stats.empty }}</span>
          <span v-if="stats.worker" data-delivery="worker">Через воркер — {{ stats.worker }}</span>
          <span v-if="stats.unknown" data-delivery="unknown">Нет данных — {{ stats.unknown }}</span>
          <span v-if="stats.protocols.length">{{ stats.protocols.join(', ') }}</span>
          <span>Сумма transferSize ≈ {{ kb(stats.transferred) }}</span>
        </div>

        <ChartFrame :width="WIDTH" :height="chartHeight" :pad="PAD" :x-ticks="xTicks"
          :y-ticks="yTicks" x-label="мс от начала навигации">
          <g v-for="(row, i) in visible" :key="row.key" :data-delivery="row.delivery"
            :transform="`translate(0, ${i * ROW_H + ROW_H / 2})`">
            <title>{{ row.full }} · {{ row.protocol }} · {{ labels[row.delivery] }}</title>
            <rect v-if="row.delivery === 'local'" class="cached-mark"
              :x="x(row.start)" :y="-BAR / 2" width="3" :height="BAR" />
            <template v-else>
              <rect v-for="part in row.phases" :key="part.key" class="segment" :data-part="part.key"
                :x="x(part.from)" :y="-BAR / 2" :width="Math.max(1, x(part.to) - x(part.from))" :height="BAR" />
            </template>
            <text class="tag" :x="PLOT_W + 16" dominant-baseline="middle">{{ labels[row.delivery] }}</text>
            <text class="tag" :x="PLOT_W + PAD.right - 8" text-anchor="end" dominant-baseline="middle">
              {{ Math.round(row.end - row.start) }} мс
            </text>
          </g>
          <line class="edge" x1="0" :y1="plotHeight" :x2="PLOT_W" :y2="plotHeight" />
        </ChartFrame>

        <div class="legend">
          <span class="legend__item"><i data-part="dns"></i>DNS</span>
          <span class="legend__item"><i data-part="connect"></i>соединение + TLS</span>
          <span class="legend__item"><i data-part="wait"></i>ожидание после запроса</span>
          <span class="legend__item"><i data-part="transfer"></i>передача</span>
        </div>
        <div v-if="stats.empty" class="disclaimer">
          * Браузер не уточнил, была ли это проверка копии или обычный пустой ответ. Статус можно посмотреть в Network.
        </div>
      </template>
      <div v-else class="empty">Браузер не сообщил о загрузках.</div>
    </div>

    <template #footer>
      <div class="disclaimer">
        Зелёная отметка означает локальную выдачу. При проверке сервер отвечает без повторной
        передачи файла. Если браузер скрыл детали или запрос обрабатывал воркер, определить
        источник тела по этим данным нельзя.
      </div>
    </template>
  </DemoFrame>
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}
.controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.body {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 22px 20px;
}

.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  font-family: var(--mono);
  font-size: var(--fs-3);
  color: var(--text-muted);
}
[data-delivery='local'] { color: var(--tone-ok-text); }
[data-delivery='validated'], [data-delivery='empty'] { color: var(--tone-warn-text); }
[data-delivery='body'] { color: var(--tone-info-text); }

.segment[data-part='dns'] {
  fill: var(--bar-neutral);
}
.segment[data-part='connect'] {
  fill: var(--bar-violet);
}
.segment[data-part='wait'] {
  fill: var(--bar-amber);
}
.segment[data-part='transfer'] {
  fill: var(--bar-green);
}

.cached-mark {
  fill: var(--tone-ok-strong);
}
.edge {
  stroke: var(--border-strong);
  stroke-width: 1;
}

.tag {
  fill: currentColor;
  font-family: var(--mono);
  font-size: var(--fs-2);
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
}
.legend__item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: var(--mono);
  font-size: var(--fs-2);
  color: var(--text-muted);
}
.legend__item i {
  width: 14px;
  height: 10px;
  border-radius: 2px;
}
.legend__item i[data-part='dns'] {
  background: var(--bar-neutral);
}
.legend__item i[data-part='connect'] {
  background: var(--bar-violet);
}
.legend__item i[data-part='wait'] {
  background: var(--bar-amber);
}
.legend__item i[data-part='transfer'] {
  background: var(--bar-green);
}

.empty {
  padding: 18px 0;
  font-family: var(--mono);
  font-size: var(--fs-3);
  color: var(--dim);
}

.disclaimer {
  font-size: var(--fs-5);
  line-height: 1.55;
  color: var(--text-muted);
}
</style>
