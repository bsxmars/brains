import type { MiniScenario } from '@/widgets/mini-reactivity/model/types';
import type { ReactiveScenario } from '@/widgets/proxy-reactivity/model/types';
import type { Pitfall } from '@/entities/lesson';
import type { ConceptDiagramData } from '@/shared/ui/concept-diagram';

export const DEP_TABLE_DIAGRAM: ConceptDiagramData = {
  id: 'mini-vue-dep-address',
  title: 'Где хранится подписка на поле объекта и на `ref`',
  description: 'В учебной реализации `Dep` хранит подписчиков и номер версии. Для `state.a` нужен поиск по объекту и ключу. У счётчика `count`, созданного через `ref`, свой `Dep` уже есть.',
  width: 1080, height: 530,
  nodes: [
    { id: 'raw', x: 10, y: 10, width: 260, height: 220, label: 'state.a', detail: 'Ловушка get знает исходный объект state и ключ a. targetMap выбирает Map этого объекта.', tone: 'info' },
    { id: 'key', x: 400, y: 10, width: 270, height: 220, label: 'depsMap.get("a")', detail: 'Отдельный Dep: набор подписчиков и версия поля a. Другой ключ — другой Dep.', tone: 'info' },
    { id: 'effect', x: 800, y: 155, width: 270, height: 220, label: 'Текущий эффект E', detail: 'Dep хранит E. Сам E хранит обратную ссылку на Dep и увиденную версию — для проверки и очистки.', tone: 'ok' },
    { id: 'ref', x: 400, y: 300, width: 270, height: 220, label: 'count.value', detail: 'Геттер ref сразу берёт count.dep. Поиск по объекту и ключу в targetMap не нужен.', tone: 'warn' },
  ],
  edges: [{ from: 'raw', to: 'key' }, { from: 'key', to: 'effect' }, { from: 'ref', to: 'effect' }],
  note: 'Показаны ссылки учебной версии с Set и seen. В Vue 3.5 связь представлена Link в двух списках; роль прямой и обратной связи сохраняется.',
};

/**
 * Учебная реализация и два демо темы «Реактивность Vue».
 *
 * Главное здесь — `MINI_VUE_CODE`: мини-реализация реактивности, разложенная на шесть шагов
 * `STEP_*`. Каждый шаг печатается в теме `<CodeBlock code={STEP_…} />`, а склейка шагов
 * **та же самая строка** исполняется и демо (`widgets/mini-reactivity/model/session.ts`
 * собирает её `new Function`), и тестом. Копии нет: расхождение между напечатанным
 * и исполняемым невозможно по построению, а расхождение с настоящим Vue — красный тест.
 *
 * Что чем проверено (`tests/unit/vue-internals.test.ts`, Node 26.8.2, `@vue/runtime-core`
 * 3.5.42, **обе** сборки — `NODE_ENV=production` и отладочная, потому что `index.js`
 * пакета — переключатель по окружению):
 *
 *   - сценарии демо `MINI_SCENARIOS` дают одинаковый журнал на мини-версии и на Vue;
 *   - примеры `RECEIVER_CODE`, `BRANCH_CODE` исполняются как напечатаны, на обеих;
 *   - условная зависимость отписывается; `computed` ленив, кеширует и не будит читателей
 *     при прежнем значении; три записи — один прогон задания; `sync → pre → post → nextTick`;
 *     добавление и удаление ключа будят перебор, запись существующего — нет; `NaN` не будит;
 *     `ref` глубокий, `shallowRef` нет; вложенные эффекты копятся одинаково;
 *   - каждое «без этой строки сломается» в тексте проверено **сломанным вариантом**:
 *     тест подменяет одну строку в `MINI_VUE_CODE` и показывает поломку (receiver, кеш
 *     прокси, очистка, копия `Set`, два прохода `notify`, `Object.is`);
 *   - намеренные отличия закреплены явно: порядок заданий `pre` вне компонента (Vue — по
 *     порядку записи, мини — по `id`), порядок подписчиков внутри одной записи, подписка
 *     `computed` без читателей (Vue отписывается, мини — нет; проверено по полю `dep.subs`
 *     внутреннего `Link` — поле внутреннее и может смениться).
 *
 * По исходнику `reactivity.cjs.prod.js` 3.5.42 (не запуском): удаление опустевшего `Dep`
 * из `depsMap` (`removeSub` → `dep.map.delete`), `globalVersion`, `startBatch`/`endBatch`,
 * `prepareDeps`/`cleanupDeps` с версией `-1`, битовые флаги эффекта, флаг `QUEUED`
 * и двоичный поиск в `runtime-core` (`getId`, `findInsertionIndex`).
 *
 * ⚠️ **Не проверено ничем, подписано источником:** переход ядра на alien-signals в линии
 * 3.6. Другой версии Vue в проекте нет.
 *
 * ── Проход «за кадром» ─────────────────────────────────────────────────────────────────
 *
 *   — «Массивы и коллекции» раскрыты в сравнении с Vue 3.5 (`COLLECTIONS_CODE`):
 *     пример исполняется тестом на Vue в обеих сборках, вывод — `COLLECTIONS_LOG`. Отдельным
 *     прогоном (Node 26.8.2, `@vue/reactivity` 3.5.42): `reactive(map).get !== Map.prototype.get`
 *     (метод подменён обёрткой), смена значения существующего ключа будит `forEach`, `values()`
 *     и `entries()`, но не `keys()`;
 *   — «Компонент как эффект» — одна фраза со ссылкой в «Сортировке по `id`»: разобран в
 *     «Vue 3 изнутри: рендерер и patch»;
 *   — Отладочные хуки описаны рядом с графом корзины;
 *   — «alien-signals и Vapor Mode» — alien-signals остаётся в `ALIEN_NOTE`; Vapor Mode и сигналы
 *     как модель — отдельная тема «Vapor Mode во Vue», ссылка в «Смежном».
 *
 * Ссылки на соседние темы: `WATCH_NOTE` сокращён до выжимки со ссылкой на раздел `flush`
 * в «Vue 3 изнутри: watch, effectScope и computed 3.5»; строка `effectScope` в `REAL_ROWS` —
 * туда же, раздел `effectScope`; «Сортировка по `id`» — на раздел «Компонент» в
 * «Vue 3 изнутри: рендерер и patch».
 */

// ---------------------------------------------------------------------------
// Мини-реализация: шесть шагов и склейка
// ---------------------------------------------------------------------------

/** Шаг 1: `reactive` на `Proxy`. */
export const STEP_REACTIVE = `const RAW = Symbol('raw')
const reactiveMap = new WeakMap()   // исходный объект → его прокси

const isObject = (v) => v !== null && typeof v === 'object'
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
const toRaw = (v) => (isObject(v) && v[RAW]) || v

const handlers = {
  get(target, key, receiver) {
    if (key === RAW) return target
    const value = Reflect.get(target, key, receiver)
    track(target, key)
    // вложенный объект становится прокси только сейчас, при первом чтении
    return isObject(value) ? reactive(value) : value
  },
  set(target, key, value, receiver) {
    value = toRaw(value)
    const had = hasOwn(target, key)
    const old = target[key]
    const ok = Reflect.set(target, key, value, receiver)
    if (!ok) return false
    if (!had) trigger(target, key, 'add')
    else if (!Object.is(old, value)) trigger(target, key, 'set')
    return ok
  },
  deleteProperty(target, key) {
    const had = hasOwn(target, key)
    const ok = Reflect.deleteProperty(target, key)
    if (had && ok) trigger(target, key, 'delete')
    return ok
  },
  has(target, key) {
    track(target, key)
    return Reflect.has(target, key)
  },
  ownKeys(target) {
    track(target, ITERATE_KEY)   // зависим не от ключа, а от набора ключей
    return Reflect.ownKeys(target)
  },
}

function reactive(target) {
  if (!isObject(target) || target[RAW]) return target   // примитив или уже прокси
  let proxy = reactiveMap.get(target)
  if (!proxy) reactiveMap.set(target, (proxy = new Proxy(target, handlers)))
  return proxy
}`;

/** Шаг 2: таблица зависимостей, `track` и `trigger`. */
export const STEP_TRACK = `const targetMap = new WeakMap()     // target → Map(key → Dep)
const ITERATE_KEY = Symbol('iterate')
let activeEffect = null             // кто выполняется прямо сейчас

function createDep() {
  const dep = new Set()             // подписчики
  dep.version = 0                   // растёт на каждое изменение
  return dep
}

function track(target, key) {
  if (!activeEffect) return         // читают вне эффекта — записывать некого
  let depsMap = targetMap.get(target)
  if (!depsMap) targetMap.set(target, (depsMap = new Map()))
  let dep = depsMap.get(key)
  if (!dep) depsMap.set(key, (dep = createDep()))
  trackDep(dep)
}

function trackDep(dep) {
  if (!activeEffect) return
  if (!dep.has(activeEffect)) {
    dep.add(activeEffect)
    activeEffect.deps.push(dep)     // обратная ссылка: чтобы потом отписаться
  }
  activeEffect.seen.set(dep, dep.version)
}

function trigger(target, key, type) {
  const depsMap = targetMap.get(target)
  if (!depsMap) return
  const deps = [depsMap.get(key)]
  if (type === 'add' || type === 'delete') deps.push(depsMap.get(ITERATE_KEY))
  const subs = new Set()            // эффект, читавший и ключ, и перебор, — один раз
  for (const dep of deps) {
    if (!dep) continue
    dep.version++
    dep.forEach((sub) => subs.add(sub))
  }
  notify(subs)
}

function triggerDep(dep) {
  dep.version++
  notify(dep)
}

function notify(subs) {
  const list = [...subs]            // копия: прогон эффекта перестраивает dep на ходу
  for (const e of list) if (e.computed) wake(e)    // сперва пометить computed
  for (const e of list) if (!e.computed) wake(e)   // потом будить эффекты
}

function wake(e) {
  if (e.running) return             // эффект сам себя не перезапускает
  if (e.scheduler) e.scheduler()
  else if (isDirty(e)) e.run()
}`;

/** Шаг 3: эффект — запуск, очистка, вложенность, защита от рекурсии. */
export const STEP_EFFECT = `let nextId = 0

function createEffect(fn, scheduler) {
  const e = {
    id: nextId++, fn, scheduler, deps: [], seen: new Map(),
    active: true, running: false, computed: null,
    run() {
      if (!e.active) return fn()
      cleanup(e)                    // старые связи — долой, соберём заново
      const prev = activeEffect     // вложенный эффект вернёт место внешнему
      activeEffect = e
      e.running = true
      try {
        return fn()
      } finally {
        e.running = false
        activeEffect = prev
      }
    },
  }
  return e
}

function cleanup(e) {
  for (const dep of e.deps) dep.delete(e)
  e.deps.length = 0
  e.seen.clear()
}

function effect(fn, options = {}) {
  const e = createEffect(fn, options.scheduler)
  e.run()
  const runner = () => e.run()
  runner.effect = e
  return runner
}

function stop(runner) {
  cleanup(runner.effect)
  runner.effect.active = false   // отписан; прямой вызов просто выполнит fn
}`;

/** Шаг 4: `ref` и `shallowRef`. */
export const STEP_REF = `function ref(value) {
  return createRef(value, false)
}

function shallowRef(value) {
  return createRef(value, true)
}

function createRef(value, shallow) {
  let raw = shallow ? value : toRaw(value)
  let current = shallow ? value : reactive(value)
  const dep = createDep()
  return {
    __v_isRef: true,
    dep,
    get value() {
      trackDep(dep)
      return current
    },
    set value(next) {
      const nextRaw = shallow ? next : toRaw(next)
      if (Object.is(nextRaw, raw)) return
      raw = nextRaw
      current = shallow ? next : reactive(next)
      triggerDep(dep)
    },
  }
}`;

/** Шаг 5: `computed` и проверка версий. */
export const STEP_COMPUTED = `function computed(getter) {
  const c = {
    __v_isRef: true,
    dep: createDep(),
    dirty: true,
    ran: false,
    cached: undefined,
    effect: null,
    refresh() {
      if (!c.dirty) return
      c.dirty = false
      if (c.ran && !isDirty(c.effect)) return   // источники не изменились
      const next = c.effect.run()
      c.ran = true
      if (!Object.is(next, c.cached)) {
        c.cached = next
        c.dep.version++                // подписчики увидят: значение другое
      }
    },
    get value() {
      c.refresh()                      // лениво: считаем только при чтении
      trackDep(c.dep)                  // computed — сам источник для читающего
      return c.cached
    },
  }
  c.dep.computed = c
  // computed — подписчик своих источников: при их изменении он не считает,
  // а только помечает себя и будит своих читателей
  c.effect = createEffect(getter, () => {
    if (c.dirty) return
    c.dirty = true
    notify(c.dep)
  })
  c.effect.computed = c
  return c
}

// изменилось ли хоть что-то из прочитанного в прошлый раз
function isDirty(e) {
  for (const dep of e.deps) {
    if (dep.computed) dep.computed.refresh()   // досчитать computed, если он помечен
    if (dep.version !== e.seen.get(dep)) return true
  }
  return false
}`;

/** Шаг 6: очередь, микрозадача, `nextTick`, `watch`. */
export const STEP_SCHEDULER = `const queue = []
const postQueue = []
const resolved = Promise.resolve()
let currentFlush = null
let flushPending = false
let flushing = false
let flushIndex = -1

function queueJob(job) {
  if (queue.indexOf(job, flushIndex + 1) !== -1) return   // уже ждёт — второй раз не ставим
  let i = flushIndex + 1
  while (i < queue.length && queue[i].id <= job.id) i++   // по возрастанию id
  queue.splice(i, 0, job)
  queueFlush()
}

function queuePostJob(job) {
  if (!postQueue.includes(job)) postQueue.push(job)
  queueFlush()
}

function queueFlush() {
  if (flushPending || flushing) return
  flushPending = true
  currentFlush = resolved.then(flushJobs)   // одна микрозадача на все записи
}

function flushJobs() {
  flushPending = false
  flushing = true
  for (flushIndex = 0; flushIndex < queue.length; flushIndex++) queue[flushIndex]()
  queue.length = 0
  flushIndex = -1
  for (const job of postQueue.splice(0)) job()
  flushing = false
  if (queue.length || postQueue.length) return flushJobs()   // post-задание снова что-то записало
  currentFlush = null
}

function nextTick(fn) {
  const p = currentFlush || resolved
  return fn ? p.then(fn) : p
}

function watch(source, cb, { flush = 'pre' } = {}) {
  const getter = typeof source === 'function' ? source : () => source.value
  let oldValue
  let ran = false
  const job = () => {
    if (!e.active || (ran && !isDirty(e))) return
    ran = true
    const value = e.run()
    if (!cb) return
    if (Object.is(value, oldValue)) return
    cb(value, oldValue)
    oldValue = value
  }
  const e = createEffect(getter, () => {
    if (flush === 'sync') job()
    else if (flush === 'post') queuePostJob(job)
    else queueJob(job)
  })
  job.id = e.id
  job.effect = e
  if (cb) {
    oldValue = e.run()                 // стартовое значение для первого cb
    ran = true
  } else if (flush === 'post') queuePostJob(job)   // и первый прогон — после
  else job()
  return () => stop({ effect: e })
}

function watchEffect(fn, options) {
  return watch(fn, null, options)
}`;

/**
 * Что реализация отдаёт наружу. Первая строка — публичные имена Vue, вторая — внутренности,
 * которые демо читает напрямую, вместо отладочных хуков `onTrack`/`onTrigger`.
 */
export const STEP_EXPORT = `return {
  reactive, toRaw, ref, shallowRef, computed, effect, stop, watch, watchEffect, nextTick,
  targetMap, ITERATE_KEY, queue, postQueue, getActiveEffect: () => activeEffect,
}`;

/**
 * Вся мини-реализация одной строкой — тело функции. Функции объявлены через `function`,
 * поэтому порядок шагов в склейке не важен: объявления всплывают.
 */
export const MINI_VUE_CODE = [
  STEP_REACTIVE,
  STEP_TRACK,
  STEP_EFFECT,
  STEP_REF,
  STEP_COMPUTED,
  STEP_SCHEDULER,
  STEP_EXPORT,
].join('\n\n');

// ---------------------------------------------------------------------------
// Вводный раздел · словарь
// ---------------------------------------------------------------------------

/** Исполняется тестом как напечатано — и мини-версией, и Vue. */
export const RECEIVER_CODE = `const state = reactive({
  first: 'Ада',
  last: 'Лавлейс',
  get full() { return this.first + ' ' + this.last },
})
effect(() => log(state.full))   // 'Ада Лавлейс'
state.first = 'Августа'         // 'Августа Лавлейс' — эффект перезапустился`;

/** Строка, которую демо и тест подменяют, чтобы показать «потерянный receiver». */
export const RECEIVER_LINE = 'Reflect.get(target, key, receiver)';
export const RECEIVER_LOST = 'target[key]';

/**
 * Сценарии демо. `out` — вывод эффектов, одинаковый у мини-версии и у Vue;
 * `lost` — вывод мини-версии с `target[key]` вместо `Reflect.get(…, receiver)`.
 * Оба поля сверяет тест.
 */
export const REACTIVE_SCENARIOS: ReactiveScenario[] = [
  {
    id: 'basic',
    label: 'чтение и запись',
    code: `const s = reactive({ n: 1 });
effect(() => log('n = ' + s.n));
s.n = 2;
s.n = 2; // то же значение`,
    out: ['n = 1', 'n = 2'],
    lost: ['n = 1', 'n = 2'],
    note: '`get` записывает в журнал, что эффект читал `n`, `set` по журналу его будит. При повторной записи двойки `Object.is` возвращает `true`, и эффект больше не запускается.',
  },
  {
    id: 'refused-write',
    label: 'запись запрещена',
    code: `const raw = { n: 1 };
Object.defineProperty(raw, 'n', { writable: false });
const s = reactive(raw);
effect(() => log('n = ' + s.n));
log('запись: ' + Reflect.set(s, 'n', 2));`,
    out: ['n = 1', 'запись: false'],
    lost: ['n = 1', 'запись: false'],
    note: 'Свойство `n` доступно только для чтения. `Reflect.set` возвращает `false`, поэтому ловушка пропускает вызов `trigger` и эффект больше не запускается.',
  },
  {
    id: 'keys',
    label: 'новый ключ',
    code: `const s = reactive({ a: 1 });
effect(() => log('ключи: ' + Object.keys(s)));
s.b = 2; // новый ключ
s.a = 5; // старый ключ`,
    out: ['ключи: a', 'ключи: a,b'],
    lost: ['ключи: a', 'ключи: a,b'],
    note: 'Изменение `a` запускает `readA`. Добавление или удаление `b` меняет список ключей и запускает `keys`. Повторная запись `b = 1` в уже существующее поле список ключей не меняет.',
  },
  {
    id: 'has',
    label: 'in и delete',
    code: `const s = reactive({});
effect(() => log('b есть: ' + ('b' in s)));
s.b = 1;
delete s.b;`,
    out: ['b есть: false', 'b есть: true', 'b есть: false'],
    lost: ['b есть: false', 'b есть: true', 'b есть: false'],
    note: 'Ключа `b` ещё нет, а зависимость от него уже есть: ловушка `has` получила имя. Это то, чего не умел Vue 2 на `defineProperty`, — следить за ключом, которого нет.',
  },
  {
    id: 'getter',
    label: 'геттер',
    code: RECEIVER_CODE,
    out: ['Ада Лавлейс', 'Августа Лавлейс'],
    lost: ['Ада Лавлейс'],
    note: 'С `receiver` геттер читает `first` и `last` через прокси. С `target[key]` в журнал попадает только `full`. Запись в `first` пропускает эффект, и в выводе остаётся «Ада Лавлейс».',
  },
  {
    id: 'nested',
    label: 'вложенный объект',
    code: `const s = reactive({ user: { name: 'Аня' } });
effect(() => log('имя: ' + s.user.name));
s.user.name = 'Оля';
log('одна обёртка: ' + (s.user === s.user));`,
    out: ['имя: Аня', 'имя: Оля', 'одна обёртка: true'],
    lost: ['имя: Аня', 'имя: Оля', 'одна обёртка: true'],
    note: 'Вложенный объект заворачивается в момент чтения, а `WeakMap` `reactiveMap` держит одну обёртку на объект. Без неё каждое `s.user` давало бы новый прокси, и `s.user === s.user` было бы `false`.',
  },
  {
    id: 'private',
    label: '#-поле',
    code: `class Counter {
  #n = 0;
  get n() { return this.#n; }
}
const s = reactive(new Counter());
try {
  effect(() => log(s.n));
} catch (e) {
  log(e.name);
}`,
    out: ['TypeError'],
    lost: ['0'],
    note: 'Обратная сторона receiver: геттер с `this` = прокси не находит слот `#n`. С `target[key]` поле читается — но ценой того, что журнал не видит чтений внутри геттера. В Vue чтение `s.n` через этот геттер тоже вызовет `TypeError`.',
  },
];

export const RECEIVER_NOTE =
  'Геттер `full` читает `this.first` и `this.last`. При вызове `Reflect.get(target, key, receiver)` его `this` указывает на прокси. Поэтому ловушка `get` видит все три чтения. Если заменить вызов на `target[key]`, геттер прочитает имя и фамилию напрямую у исходного объекта. Эффект подпишется только на `full` и пропустит смену имени. Подробнее в теме [«Proxy и Reflect»](/js/proxy-reflect/#s3).';

export const CACHE_NOTE =
  'При первом обращении к `state.user` функция `reactive` создаёт прокси для вложенного объекта и сохраняет пару «объект → прокси» в `reactiveMap`. Следующее чтение вернёт ту же обёртку. Именно поэтому `state.user === state.user` даёт `true`.';

export const SET_NOTE =
  'Если `Reflect.set` вернул `false`, ловушка сразу сообщает об отказе и пропускает вызов `trigger`. После успешной записи она сравнивает старое и новое значение через `Object.is` и молчит, если ничего не изменилось. Она же различает `\'add\'` — ключа не было — и `\'set\'`: от этого различия зависит, разбудит ли `trigger` тех, кто перебирал ключи. `toRaw(value)` на входе нужен, чтобы в исходный объект ложился исходный объект, а не прокси: иначе данные начали бы ссылаться на обёртки.';

// ---------------------------------------------------------------------------
// track / trigger
// ---------------------------------------------------------------------------

/** Форма таблицы — ровно то, что демо читает из `targetMap` в сценарии «ветка if». */
export const TABLE_SHAPE = `targetMap                              WeakMap: объект → его ключи
  { show: true, a: 1, b: 2 }  →  Map: ключ → Dep
      'show'       →  Dep { E }          version 0
      'a'          →  Dep { E }          version 0
      ITERATE_KEY  →  Dep { keys }       только если кто-то перебирал ключи`;

export const PLAIN_TABLE =
  'Картотека в библиотеке: ящик на каждую полку (объект), в ящике — карточка на каждую книгу (ключ), на карточке — список читателей (`Dep`). `track` вписывает в карточку того, кто сейчас сидит в читальном зале. `trigger` берёт карточку и обзванивает всех, кто в ней записан.';

export const ACTIVE_NOTE =
  'Перед вызовом функции учебная версия сохраняет её эффект в `activeEffect`. Если во время вызова сработает `get`, функция `track` узнает, кого добавить в список подписчиков. После выхода из функции восстанавливается предыдущее значение `activeEffect`.';

export const BACKREF_NOTE =
  'Связь хранится с обеих сторон. Свойство знает, какие эффекты запускать при записи. У эффекта есть собственный список `deps`. По нему можно снять прежние подписки без перебора всех свойств приложения.';

export const ITERATE_NOTE =
  '`Object.keys(state)` получает список ключей. Для этой зависимости в таблице есть служебный ключ `ITERATE_KEY`. Запись `state.a = 2` в существующее поле список не меняет. Спред устроен иначе. Выражение `{ ...state }` читает ещё и значения, поэтому такой эффект запустится снова.';

export const NOTIFY_NOTE =
  'Во время запуска эффект удаляет себя из списка подписчиков и может тут же добавиться обратно. Если перебирать исходный `Set`, один и тот же эффект может встретиться повторно. Поэтому `notify` сначала копирует список.';

/**
 * Сквозной пример к `NOTIFY_NOTE`. Добавлено по решению автора курса (2026-09-29): абзац про
 * копию подписчиков сжимал в три фразы две страховки и цикл, который получается без обеих.
 * Здесь они разобраны на одной записи в `ref`. Все три исхода сняты тестом на сломанных
 * вариантах `MINI_VUE_CODE` (`tests/unit/vue-internals.test.ts`, «копия Set»): без копии —
 * два прохода обхода и один лишний заход, погашенный `isDirty`; без копии и без проверки
 * версий — обход не заканчивается (срабатывает предохранитель теста на 50 прогонах).
 */
export const NOTIFY_SCENE_CODE = `const r = ref(1)
effect(() => log(r.value))   // эффект E читает r → E в r.dep

r.value = 2                  // triggerDep(r.dep) → notify(r.dep)`;

export const NOTIFY_SCENE_NOTE =
  'Что будет, **если обходить живой `Set`** и будить каждого без вопросов. `notify` берёт `r.dep` — в нём один `E` — и запускает его. Запуск начинается с `cleanup(e)`: `E` вычеркнут из `r.dep`. Потом функция читает `r.value`, и `track` вписывает `E` обратно. Для `Set` это новый элемент, добавленный во время обхода, а такие обход обязан показать. Цикл снова встречает `E`, снова запускает — и снова вычёркивает и вписывает. Обход не кончается никогда: вкладка висит, и ни одной ошибки в консоли, потому что это не рекурсия, а обычный цикл.';

export const NOTIFY_STEPS: { k: string; when: string; what: string; cost: string }[] = [
  {
    k: 'Только проверка версий',
    when: 'второй заход обхода встречает `E` снова',
    what: '`wake` зовёт `isDirty(E)`. Версию `r.dep`, которую `E` видел, он запомнил на только что закончившемся прогоне — она совпадает с текущей. Вывод «ничего не изменилось», и `E` не запускается. Цикл остановлен, но второй заход был: без копии у эффекта те же два прогона — на создании и на записи, — а лишний заход просто погашен.',
    cost: 'Проход по всем зависимостям `E` на каждом лишнем заходе. И защита держится только на проверке версий: в реализации без версий её нет.',
  },
  {
    k: 'Только копия',
    when: 'до обхода: `const list = [...subs]`',
    what: 'Обход идёт по массиву, снятому **до** первого запуска. Что `E` вычеркнул и вписал себя в `r.dep`, массиву всё равно: в нём `E` один раз, и второго захода нет вовсе.',
    cost: 'Новый массив на каждую запись, у которой есть подписчики. Для учебной версии это неважно, для фреймворка — лишняя память на каждом `trigger`; в 3.5 копий нет, связи живут в списках узлов `Link`.',
  },
  {
    k: 'Обе сразу — как в мини-версии',
    when: 'на каждой записи',
    what: 'Копия убирает повторный заход в обычном случае. Проверка версий страхует там, где эффект всё-таки встретился дважды, — например, когда до него дошли и через `computed`, и напрямую.',
    cost: 'Обе цены сразу: и копия, и проверка версий. Настоящий Vue платит за ту же надёжность иначе — см. раздел [«Чем учебная версия отличается от Vue 3.5»](#vue-35).',
  },
];

/** «На пальцах»: продолжение картотеки из `PLAIN_TABLE`. */
export const PLAIN_NOTIFY =
  'Та же картотека. Библиотекарь обзванивает читателей по карточке, а каждый, кому позвонили, сам вычёркивает себя из карточки и тут же вписывает в конец — «я всё ещё читаю». Если звонить по живой карточке, обзвон не кончится никогда: в конце карточки всё время появляется «новая» фамилия. Выхода два: переписать карточку на листок до первого звонка (копия) или перед звонком спрашивать «вы уже в курсе последнего издания?» (версия).';

// ---------------------------------------------------------------------------
// effect
// ---------------------------------------------------------------------------

export const PLAIN_CLEANUP =
  'Список покупок пишут заново перед каждым походом в магазин, а не дописывают к старому. Если на этой неделе торт не печём, яйца из списка пропадут сами — никому не придётся помнить, что их надо вычеркнуть.';

/** Исполняется тестом как напечатано — и мини-версией, и Vue. */
export const BRANCH_CODE = `const state = reactive({ show: true, a: 1, b: 2 })
effect(() => log(state.show ? state.a : state.b))   // 1
state.show = false   // 2 — теперь читается b, а не a
state.a++            // без вывода: эффект больше не читает a
state.b++            // 3`;

export const CLEANUP_NOTE =
  'В учебной версии `cleanup(e)` перед каждым запуском удаляет эффект из прежних списков подписчиков. Затем `track` добавляет его к полям, которые он прочитал заново. Без очистки `state.a++` вывел бы лишнюю двойку. Vue 3.5 переиспользует сохранившиеся связи. Подробности в [сравнении с Vue 3.5](#vue-35).';

export const NESTED_NOTE =
  'Если один эффект запускает другой, `prev` хранит ссылку на внешний эффект. Блок `finally` восстанавливает её даже после ошибки. Следующее чтение снова запишется на внешний эффект.';

export const RECURSE_NOTE =
  'Вызов `effect(() => state.n++)` сначала читает `n` и подписывается на него, а затем сам меняет это поле. Флаг `running` показывает, что эффект ещё выполняется. Функция `wake` пропускает его, и повторного вызова из той же строки не происходит.';

// ---------------------------------------------------------------------------
// ref
// ---------------------------------------------------------------------------

export const PLAIN_REF =
  'Представьте ячейку с номером и журналом обращений. Внутри может лежать то одно число, то другое. Журнал остаётся у ячейки. Так и у `ref` список подписчиков сохраняется при замене числа.';

export const REF_NOTE =
  'Примитив нельзя передать в `new Proxy`. Поэтому `ref(0)` возвращает объект, а число хранится внутри. Чтение `count.value` вызывает геттер этого объекта, присваивание — сеттер.';

export const SHALLOW_NOTE =
  'Пусть `r` хранит обычный объект `{ x: 1 }`. С `ref` вложенный объект получит прокси и `r.value.x++` уведомит подписчиков поля `x`. С `shallowRef` отслеживается только замена `r.value`. Чтобы обновить значение, присвойте `r.value = { x: 2 }`.';

// ---------------------------------------------------------------------------
// computed
// ---------------------------------------------------------------------------

export const LAZY_NOTE =
  'Пусть `double` вычисляет `s.a * 2`. При записи в `s.a` учебная версия помечает результат `double` как устаревший (`dirty = true`). Пересчёт выполняет `refresh`, когда нужно прочитать значение или проверить, требуется ли повторный запуск подписчика.';

export const VERSION_NOTE =
  'После чтения эффект запоминает номер версии в `seen`. Перед следующим запуском `isDirty` сравнивает его с текущей версией. Если пересчёт дал прежний результат, версия `computed` останется той же. Одной этой зависимости для перезапуска не хватит.';

export const GLITCH_NOTE =
  'Если функция читает и `s.a`, и `double.value`, ей нужны согласованные значения. Поэтому в учебной реализации `notify` сначала отмечает вычисления, чей результат мог устареть, и только потом проверяет остальные эффекты.';

/**
 * Сквозной пример к `GLITCH_NOTE`. Добавлено по решению автора курса (2026-09-29): абзац про
 * два прохода `notify` вводил «глитч» и порядок пробуждения одной фразой, без того, как
 * это выглядит по шагам. Журнал без двух проходов — `1 2`, `2 2`, `2 4` — снят тестом
 * «два прохода notify» в `tests/unit/vue-internals.test.ts`, на том же коде. Путь с двумя
 * проходами прочитан по `STEP_TRACK` и `STEP_COMPUTED`.
 */
export const GLITCH_SCENE_CODE = `const s = reactive({ a: 1 })
const double = computed(() => s.a * 2)
effect(() => log(s.a + ' ' + double.value))   // '1 2'

s.a = 2`;

export const GLITCH_SCENE_NOTE =
  'Изначально `a` равно `1`, а `double` равно `2`. После записи `a = 2` правильная пара — `2 4`. В учебном варианте с одним проходом первым запускается эффект. Он уже читает новое `a`, но `double` ещё не помечен для пересчёта и отдаёт прежнее `2`. Так в журнал попадает лишняя пара `2 2`. Затем уведомление доходит до `double`, и эффект выводит `2 4`. Если сначала пометить производные значения, эффект с первого раза прочитает согласованную пару.';

export const GLITCH_STEPS: { k: string; when: string; what: string; cost: string }[] = [
  {
    k: 'Проход 1 — только `computed`',
    when: 'сразу после записи `s.a = 2`',
    what: 'Планировщик `double` ставит `dirty = true` и уведомляет подписчиков. Когда эффект читает `double.value`, функция `refresh` пересчитывает значение. В журнал попадает `2 4`.',
    cost: 'Ничего лишнего: `double` посчитан один раз и ровно тогда, когда его прочли.',
  },
  {
    k: 'Проход 2 — остальные эффекты',
    when: 'после того, как все `computed` помечены',
    what: 'Эффект подписан и на само поле `a`. При повторной проверке `isDirty` видит, что эффект уже прочитал актуальные версии `a` и `double`. Ещё один запуск не нужен.',
    cost: 'Второй проход по списку и одна проверка версий — вместо лишнего запуска с неверными данными.',
  },
];

// ---------------------------------------------------------------------------
// планировщик
// ---------------------------------------------------------------------------

export const PLAIN_QUEUE =
  'В списке дел достаточно один раз записать «обновить сумму заказа». Пока эта задача ждёт, покупатель может несколько раз менять количество. Когда придёт время считать сумму, понадобится последнее количество.';

export const QUEUE_FACTS = [
  {
    t: 'Как избежать повторов',
    d: 'Пока задание ждёт выполнения, `queueJob` находит его в очереди и не добавляет снова. После трёх изменений счётчика задание прочитает последнее значение.',
  },
  {
    t: 'Сортировка по `id`',
    d: 'Задание встаёт по возрастанию `id`. В Vue `id` — номер компонента, а номера растут от родителя к детям: родитель обновляется раньше ребёнка, и ребёнок не рисуется дважды. В мини-версии компонентов нет, и `id` — порядок создания эффекта. Как компонент становится таким заданием — render-эффект экземпляра и патч виртуального DOM — в [«Vue 3 изнутри: рендерер и patch», раздел «Компонент»](/frameworks/vue-patch-internals/#s7).',
  },
  {
    t: 'Микрозадача',
    d: 'Всё откладывание в планировщике — одна строка `resolved.then(flushJobs)`. Микрозадача выполняется после текущего синхронного кода и до отрисовки, поэтому промежуточные `n = 1` и `n = 2` не увидит никто.',
  },
  {
    t: '`nextTick`',
    d: 'Вызов `await nextTick()` ждёт завершения текущего обновления. В учебной версии за него отвечает промис `currentFlush`. Если обновлений нет, продолжение выполнится в следующей микрозадаче.',
  },
];

export const SORT_WARN =
  '⚠️ **Вне компонента настоящий Vue заданий не сортирует.** У `watchEffect` без компонента `id` нет: `runtime-core` считает такие задания `id = -1`, и они идут в порядке записи. Мини-версия сортирует по порядку создания. Пример: записи `b`, потом `a` дают в Vue `B, A`, а в мини-версии — `A, B`. Внутри компонентов, где `id` есть, оба сортируют.';

export const WATCH_NOTE =
  '`watch` собран из тех же частей: эффект с геттером и `scheduler`, который по режиму `flush` выполняет задание сразу (`\'sync\'`), ставит в основную очередь (`\'pre\'`) или в очередь после неё (`\'post\'`). Порядок `sync → pre → post → nextTick` совпадает с Vue. Разбор — в [«Vue 3 изнутри: watch, effectScope и computed 3.5», раздел о режимах flush](/frameworks/vue-watch-internals/#s3).';

// ---------------------------------------------------------------------------
// демо
// ---------------------------------------------------------------------------

export const DEMO_NOTE =
  'После переключения ветки эффект `E` перестаёт читать одно поле и начинает читать другое. Пустой `Dep` означает, что у поля больше нет подписчиков. Учебная реализация оставляет такую запись в таблице.';

export const MINI_SCENARIOS: MiniScenario[] = [
  {
    id: 'branch',
    label: 'ветка if',
    setup: `const state = reactive({ show: true, a: 1, b: 2 })
effect(function E() {
  log(state.show ? 'a = ' + state.a : 'b = ' + state.b)
})`,
    actions: ['state.a++', 'state.b++', 'state.show = !state.show'],
    note: 'При `show = true` эффект `E` читает `a`, при `show = false` — `b`. Переключение меняет подписки. Изменение поля, которое сейчас скрыто, не вызовет `E`.',
  },
  {
    id: 'chain',
    label: 'цепочка computed',
    setup: `const state = reactive({ price: 100, qty: 1 })
const total = computed(function total() {
  log('total пересчитан')
  return state.price * state.qty
})
const pricey = computed(function pricey() {
  log('pricey пересчитан')
  return total.value > 150
})
effect(function E() {
  log(pricey.value ? 'дорого' : 'дёшево')
})`,
    actions: ['state.price += 10', 'state.qty++', 'state.price = 100'],
    note: 'Порог равен 150. При одном товаре рост цены со 100 до 110 меняет сумму, но оставляет ответ «дёшево». Эффект `E` сработает повторно только тогда, когда изменится ответ `pricey`.',
  },
  {
    id: 'batch',
    label: 'три записи — один flush',
    setup: `const state = reactive({ n: 0 })
watchEffect(function sync() { log('n = ' + state.n) }, { flush: 'sync' })
watchEffect(function render() { log('n = ' + state.n) })
watchEffect(function post() { log('n = ' + state.n) }, { flush: 'post' })`,
    actions: ['state.n++; state.n++; state.n++', 'state.n++', 'state.n = state.n'],
    note: 'Три записи подряд: `sync` выполняется трижды — прямо в строке записи, а `render` и `post` встают в очередь по одному разу и выполняются в микрозадаче, уже с последним значением. `state.n = state.n` не будит никого: `set` сравнивает значения.',
  },
  {
    id: 'keys',
    label: 'новый ключ',
    setup: `const state = reactive({ a: 1 })
effect(function keys() { log(Object.keys(state).join(', ')) })
effect(function readA() { log('a = ' + state.a) })`,
    actions: ['state.a++', 'state.b = 1', 'delete state.b'],
    note: '`keys` подписан на перебор, `readA` — на `state.a`. `state.a++` будит только `readA`: набор ключей не изменился. `state.b = 1` добавляет ключ и будит `keys`, но только в первый раз: повторное `state.b = 1` — запись того же значения.',
  },
];

// ---------------------------------------------------------------------------
// настоящий Vue
// ---------------------------------------------------------------------------

export const REAL_HEAD = ['что', 'мини-версия', 'Vue 3.5.42'];

export const REAL_ROWS: string[][] = [
  [
    'Связь эффекта и `Dep`',
    '`Set` подписчиков плюс массив `deps` у эффекта',
    'двусвязные списки узлов `Link`: один узел — одна пара «`Dep` × подписчик», вставленная сразу в два списка. Ни `Set`, ни массивов',
  ],
  [
    'Очистка перед запуском',
    'вычеркнуть всё, вписать заново',
    '`prepareDeps` метит связи версией `-1`, чтение подтверждает связь на месте, `cleanupDeps` удаляет неподтверждённые. Узлы переиспользуются: эффект, читающий то же, что в прошлый раз, ничего не аллоцирует',
  ],
  [
    'Опустевший `Dep`',
    'остаётся в `Map`',
    'удаляется из `depsMap`, когда уходит последний подписчик',
  ],
  [
    '`computed` без читателей',
    'подписан на источники навсегда',
    'подписан, только пока его самого кто-то читает. У источника `computed`, прочитанного вне эффекта, подписчиков нет; после `stop` последнего читателя — снова нет',
  ],
  [
    'Быстрый путь `computed`',
    'нет',
    '`globalVersion` — счётчик всех изменений в системе. Не сдвинулся с прошлого пересчёта — `computed` не проверяет даже версии источников',
  ],
  [
    'Порядок пробуждения',
    'два прохода внутри одного `notify`',
    'пакет `startBatch`/`endBatch` со счётчиком глубины: эффекты копятся в список и запускаются, когда закончилась самая внешняя запись. Порядок подписчиков внутри одной записи — деталь, не контракт: Vue будит подписчиков перебора раньше подписчиков ключа, мини-версия — наоборот',
  ],
  [
    'Массивы, `Map`, `Set`',
    'не поддержаны',
    'ловушки для `length` и индексов, обёртки методов массива (`push` не подписывает), отдельный набор обработчиков для коллекций — см. пример с `Map` и `length`',
  ],
  [
    'Состояние эффекта',
    'поля `active`, `running`, `dirty`',
    'битовая маска `flags`: `RUNNING`, `DIRTY`, `NOTIFIED`, `ALLOW_RECURSE`, `PAUSED` и другие',
  ],
  [
    'Очередь',
    '`indexOf` и линейная вставка',
    'флаг `QUEUED` на задании и двоичный поиск места; задания `pre` без компонента идут по порядку записи',
  ],
  [
    '`readonly`, `shallowReactive`, `markRaw`, `effectScope`',
    'нет',
    'есть; `effectScope` собран своими руками в [«Vue 3 изнутри: watch, effectScope и computed 3.5»](/frameworks/vue-watch-internals/#s4)',
  ],
  [
    'Подписчик `computed`',
    'отдельный объект computed и вложенный эффект с геттером',
    '`ComputedRefImpl` сам является подписчиком, без вложенного `ReactiveEffect`; совместимое поле `effect` ссылается на него самого',
  ],
];

export const REAL_NOTE =
  'Учебная версия каждый раз удаляет подписки и собирает их заново. В Vue 3.5 узел `Link` связывает эффект с источником. Если при очередном запуске эффект снова прочитал то же поле, узел можно использовать повторно. Пример такого подхода есть в теме [«Vue 3 изнутри: watch, effectScope и computed 3.5»](/frameworks/vue-watch-internals/#s5).';

export const ALIEN_NOTE =
  '**Граница проверки.** Описание внутреннего устройства относится к версии 3.5.42. Сценарии с прокси проверены с Vue 3.5.47. В линии 3.6 ядро реактивности переписано на основе библиотеки alien-signals. Как работает рендеринг в версии 3.6, разбираем в теме [«Vapor Mode во Vue»](/frameworks/vue-vapor/).';

/**
 * Раздел 8 · массивы и коллекции в настоящем Vue. Мини-версия их не поддерживает, поэтому
 * тест исполняет пример только на Vue — в обеих сборках — и сверяет вывод с `COLLECTIONS_LOG`.
 */
export const COLLECTIONS_CODE = `const m = reactive(new Map([['a', 1]]))
effect(() => log('get a = ' + m.get('a')))     // get a = 1
effect(() => log('size = ' + m.size))          // size = 1
effect(() => log('keys = ' + [...m.keys()]))   // keys = a
m.set('a', 2)   // size = 1, get a = 2 — size проснулся, хотя не изменился
m.set('b', 1)   // keys = a,b и size = 2 — get a молчит

const arr = reactive([1, 2, 3])
effect(() => log('arr[0] = ' + arr[0]))        // arr[0] = 1
effect(() => log('arr[2] = ' + arr[2]))        // arr[2] = 3
arr.length = 1  // arr[2] = undefined — arr[0] молчит`;

export const COLLECTIONS_LOG = [
  'get a = 1',
  'size = 1',
  'keys = a',
  'size = 1',
  'get a = 2',
  'keys = a,b',
  'size = 2',
  'arr[0] = 1',
  'arr[2] = 3',
  'arr[2] = undefined',
];

export const PLAIN_COLLECTIONS =
  'Обычный объект — шкаф с подписанными ящиками: вахтёр видит, в какой ящик полезли. `Map` — сейф с кнопками: снаружи видно только, что нажали кнопку «достать», а что достали — нет. Поэтому Vue не караулит сейф, а меняет на нём кнопки на свои: каждая, прежде чем сработать, записывает, кто и что просил.';

export const COLLECTIONS_NOTE =
  'У `Map` и `Set` нет ключей-свойств: `m.get(\'a\')` — это чтение свойства `get` и вызов метода, а вызов прокси не перехватывает. Поэтому у коллекций свой набор обработчиков: ловушка `get` отдаёт вместо настоящего метода обёртку (`m.get !== Map.prototype.get`), и уже она зовёт `track` и `trigger`. `get(k)` и `has(k)` подписывают на ключ `k`. `size`, `values()`, `entries()` и `forEach` — на перебор, и смена значения существующего ключа его будит: `values()` ведь увидит новое значение. `size` делит с ними ту же зависимость, отсюда лишний прогон с прежним `size = 1`. `keys()` подписан на отдельный перебор — только ключей, — и на смену значения не просыпается.';

export const COLLECTIONS_ARRAY_NOTE =
  'У массива ключи есть, это индексы, и работают обычные ловушки. Особый случай один — `length`: `arr.length = 1` будит подписчиков `length` и всех отрезанных индексов, поэтому `arr[2]` проснулся, а `arr[0]` нет. Почему `push` не подписывает эффект на `length` — в разделе [«Жизнь эффекта»](#s5).';

// ---------------------------------------------------------------------------
// тонкие места
// ---------------------------------------------------------------------------

export const PITFALLS: Pitfall[] = [
  {
    n: '01',
    t: 'Обход живого `Set` встречает эффект дважды',
    code: 'for (const e of dep) e.run()   // run вычёркивает e и вписывает снова',
    d: '`Set` при обходе видит элементы, добавленные во время обхода, — даже если их только что удалили. Эффект вычёркивается в `cleanup`, вписывается обратно при чтении, и цикл получает его снова. В мини-версии второй заход гасит проверка версий, но реализация без неё зацикливается: в наших проверках вариант без копии и без `isDirty` упирается в предохранитель на 50 прогонов. → обходить копию: `[...dep]`.',
    tone: 'err',
  },
  {
    n: '02',
    t: 'Почему геттер пропускает изменение имени',
    d: 'На обычных полях разницы нет, поэтому ошибка живёт, пока в состоянии не появится геттер. Тогда `this` внутри него — исходный объект, чтения идут мимо прокси, и эффект перестаёт реагировать на поля, от которых геттер зависит.',
    tone: 'warn',
  },
  {
    n: '03',
    t: 'Без кеша прокси `state.user !== state.user`',
    d: 'Зависимости при этом работают — они пишутся на исходный объект, — поэтому поломка не видна в эффектах. Ломается сравнение ссылок: `includes`, `indexOf`, ключ `Map` по объекту, `watch` на вложенный объект, который «меняется» на каждом чтении.',
    tone: 'err',
  },
  {
    n: '04',
    t: 'Почему `NaN !== NaN` приводит к лишним запускам',
    code: 'state.x = NaN\nstate.x = NaN   // NaN !== NaN — «изменилось»',
    d: 'Строгое неравенство считает `NaN` не равным самому себе, и запись того же `NaN` будит подписчиков каждый раз. `Object.is` это закрывает — и заодно различает `0` и `-0`. У мини-версии и у Vue повторный `NaN` никого не будит, а вариант с `!==` будит.',
  },
  {
    n: '05',
    t: 'Как появляются лишние вложенные эффекты',
    code: 'effect(() => {\n  state.a\n  effect(() => state.b)   // новый при каждом прогоне\n})',
    d: 'Прежний внутренний эффект никто не останавливает: он по-прежнему подписан на `b`. После одного перезапуска внешнего запись в `b` будит два внутренних, после двух — три. Во Vue число прогонов такое же. В компоненте их всех остановит область эффектов компонента (`effectScope`) при размонтировании, вне компонента — только ваш `stop`.',
    tone: 'warn',
  },
  {
    n: '06',
    t: 'Сортировка по `id` без компонентов — не то, что делает Vue',
    d: 'Мини-версия сортирует задания по порядку создания эффекта; Vue вне компонента заданий `pre` не сортирует вовсе и выполняет их в порядке записи. Вывод про «родитель раньше ребёнка» верен только для компонентов, где `id` — номер экземпляра. Это учебное упрощение, а не поведение Vue.',
  },
];
