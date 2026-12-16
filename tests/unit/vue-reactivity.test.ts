// Настоящий Vue 3.5 в happy-dom: это проверки реактивности и DOM, не стоимости кадра.
import { createRequire } from 'node:module';
import { Window } from 'happy-dom';
import { afterAll, describe, expect, it } from 'vitest';
import {
  BRANCH_SCENE_CODE, FLUSH_HEAD, FLUSH_ROWS, FLUSH_SCENE_CODE, GLOSSARY,
  DIAMOND_CODE, DIAMOND_OUTPUT, GRAPH_FACTS, NAME_CODE, PITFALLS, REF_VS_REACTIVE, SCOPE_NOTE, TRAPS,
} from '@/content/frameworks/vue-reactivity/data';

const require = createRequire(import.meta.url);
const win = new Window();
const KEYS = ['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'SVGElement', 'Text', 'Comment', 'Event', 'MouseEvent'];
const saved = new Map(KEYS.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
for (const k of KEYS) {
  Object.defineProperty(globalThis, k, { value: k === 'window' ? win : (win as unknown as Record<string, unknown>)[k], configurable: true, writable: true });
}
afterAll(() => {
  for (const [k, d] of saved) {
    if (d) Object.defineProperty(globalThis, k, d);
    else delete (globalThis as Record<string, unknown>)[k];
  }
});
const Vue = require('vue') as typeof import('vue');
const { computed, createApp, effect, h, KeepAlive, nextTick, ref, watch, watchEffect } = Vue;

describe('границы контейнера и области Vue 3.5', () => {
  it('чтение внутри колбэка watch не расширяет его источник', () => {
    const source = ref(0), other = ref(0);
    let calls = 0;
    const stopWatcher = watch(source, () => { calls++; void other.value; }, { flush: 'sync' });
    source.value++;
    other.value++;
    expect(calls).toBe(1);
    stopWatcher();
    expect(GLOSSARY.find((term) => term.k === 'эффект')?.d).toContain('чтения внутри колбэка к ним не добавляются');
  });
  it('деструктуризация value оставляет снимок, computed переживает stop области', () => {
    const n = ref(1);
    const { value } = n;
    const scope = Vue.effectScope();
    const c = scope.run(() => computed(() => n.value * 2))!;
    expect(c.value).toBe(2);
    scope.stop();
    n.value = 2;
    expect([value, c.value]).toEqual([1, 4]);
    // Рекомендация ref не означает невозможность потерять связь или остановку computed.
    expect(REF_VS_REACTIVE).toContain('тоже теряет связь');
    expect(SCOPE_NOTE).toContain('не регистрируется в списке эффектов');
  });

  it('конечный ref в интерполяции разворачивается, доступ к элементу массива — нет', async () => {
    const arr = Vue.reactive([ref(2)]);
    expect(Vue.isRef(arr[0])).toBe(true);
    const { app, el } = mount({ setup: () => ({ arr }), render: Vue.compile('<p>{{ arr[0] }}</p>') });
    expect(el.textContent).toBe('2');
    arr[0]!.value = 3;
    await nextTick();
    expect(el.textContent).toBe('3');
    app.unmount();
    expect(PITFALLS.find((p) => p.n === '5.7')?.d).toContain('разворот при выводе');
  });
});

const mount = (root: Parameters<typeof createApp>[0]) => {
  const el = win.document.createElement('div') as unknown as Element;
  win.document.body.appendChild(el as never);
  const app = createApp(root);
  app.mount(el);
  return { app, el };
};

describe('примеры из темы о реактивности', () => {
  it('наблюдатель имени пропускает смену возраста', async () => {
    const names: string[] = [];
    const scope = Vue.effectScope();
    const run = new Function('reactive', 'watchEffect', 'nextTick', 'console',
      `return (async () => {
${NAME_CODE}
})()`);
    try {
      await scope.run(() => run(Vue.reactive, watchEffect, nextTick, { log: (name: string) => names.push(name) }));
      expect(names).toEqual(['Аня', 'Оля']);
    } finally {
      scope.stop();
    }
  });

  it('добавление города меняет список ключей, смена имени меняет только значение', () => {
    const user = Vue.reactive<{ name: string; city?: string }>({ name: 'Аня' });
    const names: string[] = [];
    const cities: (string | undefined)[] = [];
    const keys: string[][] = [];
    const copies: object[] = [];
    const scope = Vue.effectScope();
    scope.run(() => {
      effect(() => names.push(user.name));
      effect(() => cities.push(user.city));
      effect(() => keys.push(Object.keys(user)));
      effect(() => copies.push({ ...user }));
    });
    user.name = 'Оля';
    user.city = 'Омск';
    delete user.city;
    scope.stop();
    expect(names).toEqual(['Аня', 'Оля']);
    expect(cities).toEqual([undefined, 'Омск', undefined]);
    expect(keys).toEqual([['name'], ['name', 'city'], ['name']]);
    expect(copies).toEqual([
      { name: 'Аня' }, { name: 'Оля' }, { name: 'Оля', city: 'Омск' }, { name: 'Оля' },
    ]);
  });

  it('ромб на Vue: одна запись обновляет обе ветви до вывода суммы и веса', () => {
    const pairs: number[][] = [];
    const scope = Vue.effectScope();
    try {
      const run = new Function('Vue', 'console', DIAMOND_CODE);
      scope.run(() => run(Vue, { log: (...values: number[]) => pairs.push(values) }));
      // Без nextTick: промежуточная пара [300, 500] была бы видна сразу.
      expect(pairs).toEqual([[200, 500], [300, 750]]);
      expect(pairs.map((pair) => pair.join(' ')).join('\n')).toBe(DIAMOND_OUTPUT);
    } finally {
      scope.stop();
    }
  });

  it('E5 пропускает изменение количества, пока подробности скрыты', () => {
    const values: number[] = [];
    let runs = 0;
    const run = new Function('reactive', 'effect', 'log', BRANCH_SCENE_CODE);
    const scope = Vue.effectScope();
    scope.run(() => run(Vue.reactive, (fn: () => void) => effect(() => { runs++; fn(); }),
      (n: number) => values.push(n)));
    scope.stop();
    expect(values).toEqual([1, 2]);
    expect(runs).toBe(3);
  });

  it('три записи из листинга — одна правка DOM, sync и pre видят прежний текст', async () => {
    const log: [string, number, string | null][] = [];
    const run = new Function('ref', 'watch', 'log', FLUSH_SCENE_CODE + '\nreturn { n, addThree }');
    let addThree!: () => void;
    let renders = 0;
    const { app, el } = mount({
      setup() {
        const counter = run(ref, watch, (mode: string, value: number) => log.push([mode, value, el.textContent]));
        addThree = counter.addThree;
        return () => { renders++; return h('span', counter.n.value); };
      },
    });
    try {
      addThree();
      expect(el.textContent).toBe('0');
      await nextTick();
      expect(log).toEqual([
        ['sync', 1, '0'], ['sync', 2, '0'], ['sync', 3, '0'],
        ['pre', 3, '0'], ['post', 3, '3'],
      ]);
      expect(renders).toBe(2); // монтирование и одно обновление
      expect(el.textContent).toBe('3');
    } finally {
      app.unmount();
    }
  });

  it('после stop прямой вызов runner читает счётчик без новой подписки', () => {
    const code = PITFALLS.find(p => p.n === '5.4')!.code!;
    const count = ref(0);
    const values: number[] = [];
    new Function('effect', 'stop', 'count', 'log', code)(effect, Vue.stop, count, (value: number) => values.push(value));
    count.value++;
    expect(values).toEqual([0, 1]);
  });

  it('собственный push меняет длину, но не вызывает watchEffect повторно', async () => {
    const code = PITFALLS.find(p => p.n === '5.5')!.code!;
    const arr = Vue.reactive<number[]>([]);
    const lengths: number[] = [];
    const scope = Vue.effectScope();
    const run = new Function('watchEffect', 'arr', 'log', code);
    try {
      scope.run(() => run(watchEffect, arr, (n: number) => lengths.push(n)));
      await nextTick();
      expect(lengths).toEqual([0]);
      expect(arr.length).toBe(1);
      arr.push(1);
      await nextTick();
      expect(lengths).toEqual([0, 2]);
      expect(arr.length).toBe(3);
    } finally {
      scope.stop();
    }
  });

  it('watchEffect отслеживает только чтение до await', async () => {
    const code = TRAPS.find(t => t.id === 'await')!.code.join('\n');
    const run = new Function('ref', 'watchEffect', 'nextTick', 'log', `return (async () => {
${code}
})()`);
    const lines: string[] = [];
    const scope = Vue.effectScope();
    try {
      await scope.run(() => run(ref, watchEffect, nextTick, (line: string) => lines.push(line)));
      expect(lines).toEqual(['a = 1', 'b = 1', 'a = 2', 'b = 2']);
    } finally {
      scope.stop();
    }
  });
});

describe('GRAPH_FACTS: computed, который пишет в свой источник', () => {
  it('ошибки нет, эффект записи не видит, кеш не держится', () => {
    const n = ref(0);
    let calls = 0;
    const seen: number[] = [];
    const c = computed(() => {
      calls++;
      const v = n.value;
      n.value = v + 1;
      return v;
    });
    expect(() => effect(() => void seen.push(c.value))).not.toThrow();
    expect([calls, seen, n.value]).toEqual([1, [0], 1]);
    void c.value;
    void c.value;
    expect(calls).toBe(3);
    const fact = GRAPH_FACTS.find((f) => f.t.includes('побочных эффектов'))!;
    expect(fact.d).not.toContain('Maximum recursive updates exceeded');
    expect(fact.d).toContain('кеш не держится');
  });
});

describe('FLUSH_ROWS «Компонент размонтирован»', () => {
  it('pre и post отброшены, sync выполнен на записи', async () => {
    const log: string[] = [];
    const n = ref(0);
    const show = ref(true);
    const Child = {
      setup() {
        watch(n, () => void log.push('pre'));
        watch(n, () => void log.push('post'), { flush: 'post' });
        watch(n, () => void log.push('sync'), { flush: 'sync' });
        return () => h('p', n.value);
      },
    };
    const { app } = mount({ render: () => (show.value ? h(Child) : null) });
    n.value++;
    show.value = false;
    await nextTick();
    await nextTick();
    app.unmount();
    expect(log).toEqual(['sync']);
    const row = FLUSH_ROWS.find((r) => r[0] === 'Компонент размонтирован')!;
    expect(FLUSH_HEAD.slice(1)).toEqual(["'pre' · по умолчанию", "'post'", "'sync'"]);
    expect(row.slice(1)).toEqual(['задание отброшено', 'задание отброшено', 'выполнится']);
  });
});

describe('PITFALLS 5.3: KeepAlive не приостанавливает рендер', () => {
  it('скрытый компонент перерисовывается и его watchEffect срабатывает', async () => {
    const n = ref(0);
    const show = ref(true);
    let renders = 0;
    let effects = 0;
    const A = {
      setup() {
        watchEffect(() => {
          void n.value;
          effects++;
        });
        return () => (renders++, h('p', n.value));
      },
    };
    const B = { render: () => h('i', 'b') };
    const { app, el } = mount({ render: () => h(KeepAlive, null, [show.value ? h(A) : h(B)]) });
    show.value = false;
    await nextTick();
    const [r0, e0] = [renders, effects];
    n.value++;
    await nextTick();
    expect([renders - r0, effects - e0]).toEqual([1, 1]);
    expect(el.innerHTML).toBe('<i>b</i>');
    app.unmount();
    const p = PITFALLS.find((x) => x.n === '5.3')!;
    expect(p.d).not.toContain('приостановлен через `pause`');
    expect(p.d).toContain('скрытый компонент перерисовывается');
  });
});
