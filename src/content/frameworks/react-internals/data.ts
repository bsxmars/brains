import type { ConceptDiagramData } from '@/shared/ui/concept-diagram';
import type { GlossaryTerm, Pitfall, Prereq, Source } from '@/entities/lesson';
import type { MiniScenario } from '@/widgets/mini-fiber/model/types';

/**
 * Данные темы «React изнутри: свой рендерер и хуки».
 *
 * Тема собирает мини-React по шагам. Каждый шаг — строка кода (`STEP_*`), напечатанная
 * в своём разделе; `MINI_REACT_CODE` — те же строки подряд. Эту склейку исполняют **и тест,
 * и демо**, обе стороны через `buildMiniReact` из `widgets/mini-fiber/model/build.ts`. Копий
 * кода нет нигде: правка шага в теме — это правка того, что проверяется.
 *
 * Код сценариев (`SCENARIO_*`) тоже строки, и они исполняются дважды: мини-версией и
 * **настоящим React 19.3.0** (`react-dom/client` из `node_modules` курса) — в тесте
 * `tests/unit/react-internals.test.ts`. React рендерит в поддельный документ из обычных
 * объектов, записанный в самом тесте: jsdom в зависимостях курса нет, а клиентскому
 * рендереру для этих сценариев хватает `createElement`, `appendChild`, `insertBefore`,
 * `removeChild` и текстовых узлов. Сверяется наблюдаемое: итоговая разметка, лог
 * компонентов (порядок рендеров и эффектов), сохранность состояния, перестановки узлов.
 *
 * Что проверено этим тестом (Node 26.8.2, React 19.3.0, отладочная сборка — её выбирает
 * `NODE_ENV=test` у vitest):
 *   — `EFFECTS_MOUNT_LOG` и `EFFECTS_UPDATE_LOG` — дословно у обоих;
 *   — `UNMOUNT_LOG` — очистки при удалении сверху вниз у обоих;
 *   — три `setN(c => c + 1)` — один рендер и `3` у обоих; три `setN(n + 1)` — один рендер и `1`;
 *   — перестановка `[a, b, c] → [c, a, b]`: узлы те же объекты, двигаются `a` и `b` — у обоих;
 *   — первое монтирование — одна вставка в контейнер у обоих;
 *   — `NO_BAILOUT_LOG` — **расхождение**, зафиксированное тестом: мини-версия зовёт соседа,
 *     React — нет;
 *   — `HOOK_SCENE_STEPS`: React бросает «Rendered more hooks than during the previous render»,
 *     мини-версия молча выдаёт новую ячейку.
 *
 * Не проверено запуском, а взято из исходников React (ссылки в `SOURCES`): что там хуки —
 * связный список, а очередь — кольцо с полосами; устройство `lanes`, Suspense и переходов.
 * Эти утверждения стоят только в разделе «Против настоящего React» и помечены как устройство,
 * а не как наблюдение.
 *
 * ── Проход «за кадром» (блок снят: его пункты раскрыты в разделах) ─────────────────────
 *
 *   — `react-reconciler` → карточка `RECONCILER_NOTE` в разделе «Две фазы». Пакета в
 *     `node_modules` курса нет, поэтому устройство — по README (ссылка в `SOURCES`); сверено
 *     только то, что видно в бандле `react-dom` 19.3.0: `commitUpdate(domElement, type,
 *     oldProps, newProps)` и `commitTextUpdate(textInstance, oldText, newText)` — те же
 *     сигнатуры, что в `HOST_SHAPE`; функции `prepareUpdate` в бандле нет вовсе;
 *     `resolveUpdatePriority` и `canHydrateInstance` — есть;
 *   — серверный рендер и гидратация → две строки `DIFF`. Гидратация проверена тестом
 *     (`hydrateRoot` на поддельном документе, отладочная сборка) и отдельным прогоном
 *     продакшен-сборки: узлов не создано ни одного, прежние узлы остались теми же объектами,
 *     лог клиента дословно `EFFECTS_MOUNT_LOG`;
 *   — React DevTools → `DEVTOOLS_CODE` в разделе «Против настоящего React». Код исполняется
 *     тестом как напечатан; вывод `DEVTOOLS_LOG` совпал и в продакшен-сборке (отдельный прогон
 *     Node 26.8.2, React 19.3.0): `inject` — один раз при загрузке `react-dom`,
 *     `onCommitFiberRoot` — на каждый коммит, объектов корня в `current` два, и они чередуются.
 *
 * Ссылки на соседние темы: строки `DIFF` про полосы, прерывание и Suspense ведут в
 * «React изнутри: конкурентность и lanes», про настоящие хуки и контекст — в «React изнутри:
 * хуки и контекст»; карточка про `lastPlacedIndex` в «Сверке» — на раздел «С ключами»
 * в «Vue 3 изнутри: рендерер и patch» (та же перестановка `[a, b, c] → [c, a, b]`, один перенос).
 */

/* ───────────────────────────── Код мини-рендерера ───────────────────────────── */

/** Элемент: JSX — это вызов функции, результат — обычный объект. */
export const STEP_ELEMENT = `const TEXT = 'TEXT';

// Учебный эквивалент <li key="a">текст</li> — createElement('li', { key: 'a' }, 'текст')
function createElement(type, config, ...children) {
  const { key, ...props } = config ?? {};
  props.children = children
    .flat()                                             // массив из map() — тоже дети
    .filter((child) => child != null && typeof child !== 'boolean')
    .map((child) => (typeof child === 'object' ? child : createText(child)));
  return { type, key: key == null ? null : String(key), props };
}

// Строка и число становятся элементами того же вида — дальше код не различает случаи
function createText(value) {
  return { type: TEXT, key: null, props: { nodeValue: String(value), children: [] } };
}`;

/** Файбер и прерываемый цикл обхода. */
export const STEP_FIBER = `let currentRoot = null;     // дерево, которое сейчас на экране
let wipRoot = null;         // дерево «в работе» — work-in-progress
let nextUnitOfWork = null;  // файбер, с которого цикл продолжит

function createFiber(type, key, props) {
  return {
    type, key, props,
    stateNode: null,   // узел хоста; у компонента-функции его нет
    return: null,      // родитель
    child: null,       // первый ребёнок
    sibling: null,     // следующий брат
    alternate: null,   // пара из другого дерева
    index: 0, flags: 0, hooks: null,
  };
}

// Цикл, который можно прервать: между файберами он спрашивает, не пора ли отдать поток
function workLoop(shouldYield) {
  while (nextUnitOfWork && !shouldYield()) {
    nextUnitOfWork = performUnitOfWork(nextUnitOfWork);
  }
  if (nextUnitOfWork) return true;   // прервались — работа осталась
  if (wipRoot) commitRoot();         // дерево достроено — коммит целиком
  return false;
}

// Одна единица работы: обработать файбер и вернуть следующий — вниз, вбок или вверх
function performUnitOfWork(fiber) {
  if (typeof fiber.type === 'function') updateFunctionComponent(fiber);
  else updateHostComponent(fiber);

  if (fiber.child) return fiber.child;
  for (let next = fiber; next; next = next.return) {
    completeUnitOfWork(next);        // всё поддерево next готово
    if (next.sibling) return next.sibling;
  }
  return null;
}`;

/** Две фазы и два буфера. */
export const STEP_PHASES = `// Второй буфер: у файбера есть пара, и новый рендер пишет в неё, а не в свежий объект
function createWorkInProgress(current, props) {
  let wip = current.alternate;
  if (wip === null) {
    wip = createFiber(current.type, current.key, props);
    wip.stateNode = current.stateNode;
    wip.alternate = current;
    current.alternate = wip;
  }
  wip.props = props;
  wip.flags = 0;
  wip.child = null;
  wip.sibling = null;
  wip.hooks = null;
  return wip;
}

function updateHostComponent(fiber) {
  if (!fiber.stateNode) {
    // Узел создаётся в render-фазе, но в документ пока не попадает
    fiber.stateNode = fiber.type === TEXT
      ? host.createTextInstance(fiber.props.nodeValue)
      : host.createInstance(fiber.type, fiber.props);
  } else if (fiber.alternate && propsChanged(fiber.alternate.props, fiber.props)) {
    fiber.flags |= UPDATE;
  }
  reconcileChildren(fiber, fiber.props.children);
}

// На обратном пути: новый узел собирает детей у себя, вне документа, а файбер
// с работой для коммита встаёт в список эффектов — дети раньше родителя
function completeUnitOfWork(fiber) {
  if (fiber.stateNode && !fiber.alternate && fiber.type !== TEXT) {
    for (const node of hostNodesBelow(fiber)) host.appendInitialChild(fiber.stateNode, node);
  }
  if (fiber.flags || fiber.hooks) wipRoot.effects.push(fiber);
}

function commitRoot() {
  const finished = wipRoot;
  deletions.forEach(commitDeletion);              // 1. снести то, что пропало
  finished.effects.forEach(commitMutation);       // 2. вставки и правки
  currentRoot = finished;                         // 3. буферы меняются ролями
  wipRoot = null;
  finished.effects.forEach(commitLayoutEffects);  // 4. layout-эффекты — та же задача
  schedulePassiveEffects(finished.effects);       // 5. useEffect — потом
}

function commitMutation(fiber) {
  if (fiber.flags & PLACEMENT) commitPlacement(fiber);
  if (fiber.flags & UPDATE) {
    const prev = fiber.alternate.props;
    if (fiber.type === TEXT) host.commitTextUpdate(fiber.stateNode, prev.nodeValue, fiber.props.nodeValue);
    else host.commitUpdate(fiber.stateNode, fiber.type, prev, fiber.props);
  }
  for (const hook of fiber.hooks ?? []) {
    if (hook.kind === 'state') hook.queue.splice(0, hook.consumed);  // очередь — см. useState
    if (hook.kind === 'layout' && hook.changed) runDestroy(hook);    // очистка — см. эффекты
  }
}`;

/** Сверка детей, флаги и то, как коммит их исполняет. */
export const STEP_RECONCILE = `const PLACEMENT = 1;   // вставить или переставить узел
const UPDATE = 2;      // поменять свойства узла
let deletions = [];    // старые файберы, которые коммит снесёт

function reconcileChildren(wip, elements) {
  const current = wip.alternate;
  const oldByKey = new Map();
  for (let old = current ? current.child : null; old; old = old.sibling) {
    oldByKey.set(old.key ?? old.index, old);   // без ключа — сопоставляем по позиции
  }

  let lastPlacedIndex = 0;
  let prev = null;
  elements.forEach((element, index) => {
    const key = element.key ?? index;
    const old = oldByKey.get(key);
    let fiber;
    if (old && old.type === element.type) {
      oldByKey.delete(key);
      fiber = createWorkInProgress(old, element.props);          // тип совпал — обновляем
      if (old.index < lastPlacedIndex) fiber.flags |= PLACEMENT; // стоял левее — переставить
      else lastPlacedIndex = old.index;
    } else {
      fiber = createFiber(element.type, element.key, element.props); // не совпал — новый
      if (current) fiber.flags |= PLACEMENT;  // в новом поддереве вставка одна — на вершине
    }
    fiber.index = index;
    fiber.return = wip;
    if (prev) prev.sibling = fiber;
    else wip.child = fiber;
    prev = fiber;
  });

  oldByKey.forEach((old) => deletions.push(old));   // никто не забрал — снести
}

function propsChanged(prev, next) {
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  keys.delete('children');
  return [...keys].some((key) => !Object.is(prev[key], next[key]));
}

function commitPlacement(fiber) {
  const parent = hostParentOf(fiber);
  const before = hostSiblingOf(fiber);
  for (const node of hostNodesOf(fiber)) {
    if (before) host.insertBefore(parent, node, before);
    else host.appendChild(parent, node);
  }
}

function commitDeletion(fiber) {
  const parent = hostParentOf(fiber);
  runUnmountEffects(fiber);
  for (const node of hostNodesOf(fiber)) host.removeChild(parent, node);
}

// Узлы хоста: свой, а у компонента-функции — верхние узлы его поддерева
function hostNodesOf(fiber) {
  return fiber.stateNode ? [fiber.stateNode] : hostNodesBelow(fiber);
}
function hostNodesBelow(fiber) {
  const nodes = [];
  for (let child = fiber.child; child; child = child.sibling) nodes.push(...hostNodesOf(child));
  return nodes;
}
function hostParentOf(fiber) {
  let parent = fiber.return;
  while (!parent.stateNode) parent = parent.return;
  return parent.stateNode;
}
// Перед чем вставлять: ближайший брат, который сам не едет, — поднимаясь сквозь компоненты
function hostSiblingOf(fiber) {
  for (let f = fiber; f; f = f.return) {
    for (let s = f.sibling; s; s = s.sibling) {
      if (s.flags & PLACEMENT) continue;
      const [node] = hostNodesOf(s);
      if (node) return node;
    }
    if (f.return && f.return.stateNode) return null;   // дошли до узла-родителя — в конец
  }
  return null;
}`;

/** Хуки: массив ячеек на файбере, найденных по номеру вызова. */
export const STEP_HOOKS = `let wipFiber = null;
let hookIndex = 0;

function updateFunctionComponent(fiber) {
  wipFiber = fiber;
  hookIndex = 0;
  fiber.hooks = [];
  const child = fiber.type(fiber.props);   // тот самый «вызов функции компонента»
  reconcileChildren(fiber, child == null ? [] : [child]);
}

// Хук своего имени не знает: его ячейку находят по номеру вызова в прошлом рендере
function nextOldHook() {
  const old = wipFiber.alternate?.hooks?.[hookIndex] ?? null;
  hookIndex++;
  return old;
}

function useState(initial) {
  const old = nextOldHook();
  const queue = old ? old.queue : [];
  let state = old ? old.state : typeof initial === 'function' ? initial() : initial;
  for (const action of queue) {
    state = typeof action === 'function' ? action(state) : action;
  }
  const setState = old ? old.setState : (action) => {
    queue.push(action);   // обновление — запись в очередь, а не новое значение
    scheduleUpdate();
  };
  // Очередь чистит коммит: выброшенный рендер не должен съесть обновления
  wipFiber.hooks.push({ kind: 'state', state, queue, consumed: queue.length, setState });
  return [state, setState];
}`;

/** Планирование: откуда берётся батчинг и прерывание. */
export const STEP_SCHEDULE = `let rootProps = null;
let scheduled = false;

function render(element, container) {
  if (!currentRoot) {
    currentRoot = createFiber('ROOT', null, { children: [] });
    currentRoot.stateNode = container;
  }
  rootProps = { children: [element] };
  scheduleUpdate();
}

// Любое обновление начинает рендер от корня заново: недостроенное дерево выбрасывается
function scheduleUpdate() {
  wipRoot = createWorkInProgress(currentRoot, rootProps);
  wipRoot.effects = [];
  deletions = [];
  nextUnitOfWork = wipRoot;
  if (scheduled) return;   // сколько бы setState ни пришло — работа одна
  scheduled = true;
  host.scheduleMicrotask(performWork);
}

function performWork() {
  scheduled = false;
  flushPassiveEffects();   // хвост прошлого коммита — до нового рендера
  if (!wipRoot) return;
  if (workLoop(host.shouldYield)) {
    scheduled = true;
    host.scheduleTask(performWork);   // отпустили поток — продолжим следующей задачей
  }
}`;

/** Эффекты: layout — внутри коммита, useEffect — после. */
export const STEP_EFFECTS = `let pendingPassive = null;
let pendingUnmounts = [];

function useLayoutEffect(create, deps) { pushEffect('layout', create, deps); }
function useEffect(create, deps) { pushEffect('passive', create, deps); }

function pushEffect(kind, create, deps) {
  const old = nextOldHook();
  const changed = !old || !deps || deps.some((dep, i) => !Object.is(dep, old.deps[i]));
  wipFiber.hooks.push({ kind, create, deps, changed, destroy: old ? old.destroy : null });
}

function runDestroy(hook) {
  if (hook.destroy) hook.destroy();
  hook.destroy = null;
}
function runCreate(hook) {
  const destroy = hook.create();
  hook.destroy = typeof destroy === 'function' ? destroy : null;
}

// Очистки layout-эффектов прошли в commitMutation; здесь — сами эффекты, дети раньше родителя
function commitLayoutEffects(fiber) {
  for (const hook of fiber.hooks ?? []) {
    if (hook.kind === 'layout' && hook.changed) runCreate(hook);
  }
}

function schedulePassiveEffects(fibers) {
  pendingPassive = { fibers, unmounts: pendingUnmounts };
  pendingUnmounts = [];
  host.scheduleTask(flushPassiveEffects);
}

// Сначала все очистки, потом все эффекты: новый эффект не увидит несобранный старый
function flushPassiveEffects() {
  if (!pendingPassive) return;
  const { fibers, unmounts } = pendingPassive;
  pendingPassive = null;
  unmounts.forEach((destroy) => destroy());
  const passive = fibers.flatMap((f) => (f.hooks ?? []).filter((h) => h.kind === 'passive' && h.changed));
  passive.forEach(runDestroy);
  passive.forEach(runCreate);
}

// Удаление идёт сверху вниз: родитель раньше детей; layout — сразу, useEffect — позже
function runUnmountEffects(fiber) {
  for (const hook of fiber.hooks ?? []) {
    if (hook.kind === 'layout') runDestroy(hook);
    if (hook.kind === 'passive' && hook.destroy) pendingUnmounts.push(hook.destroy);
  }
  for (let child = fiber.child; child; child = child.sibling) runUnmountEffects(child);
}`;

/**
 * Весь рендерер — шаги подряд. Порядок склейки не важен для работы (объявления функций
 * всплывают, а `let` успевают выполниться до первого вызова), он важен для чтения.
 */
export const MINI_REACT_CODE = [
  STEP_ELEMENT,
  STEP_FIBER,
  STEP_PHASES,
  STEP_RECONCILE,
  STEP_HOOKS,
  STEP_SCHEDULE,
  STEP_EFFECTS,
].join('\n\n');

/**
 * Как этим пользоваться: хост — объект с операциями, рендерер — функция от него.
 * Печатается в разделе про фазы; тот же объект (с журналом) лежит в `widgets/mini-fiber/model/host.ts`.
 */
export const HOST_SHAPE = `const host = {
  // render-фаза: узлы создаются и собираются вне документа
  createInstance(type, props) {},
  createTextInstance(text) {},
  appendInitialChild(parent, child) {},
  // commit: единственное место, где меняется то, что видит пользователь
  appendChild(parent, child) {},
  insertBefore(parent, child, before) {},
  removeChild(parent, child) {},
  commitUpdate(node, type, prevProps, nextProps) {},
  commitTextUpdate(node, prevText, nextText) {},
  // планирование
  scheduleMicrotask(callback) {},
  scheduleTask(callback) {},
  shouldYield() {},   // пора ли отдать поток
};`;

/**
 * Раздел «Две фазы»: настоящий host config. Устройство — по README `react-reconciler`;
 * сигнатуры `commitUpdate`/`commitTextUpdate` и отсутствие `prepareUpdate` сверены по бандлу
 * `react-dom` 19.3.0 (см. шапку).
 */
export const RECONCILER_NOTE =
  'Пакет `react-reconciler` отвечает за сверку и хуки. Автор рендерера задаёт операции для своей среды. Например, React Three Fiber работает со сценой Three.js, а Ink выводит интерфейс в терминал. Набор обязательных операций зависит от версии пакета.';

/* ─────────────────────────────── Сценарии ─────────────────────────────── */

/**
 * Код сценариев исполняется как есть: у мини-версии `h` — её `createElement`, у React —
 * `React.createElement`. `log` — вывод компонента, `expose` — ручка для кнопки демо и теста.
 */
export const SCENARIO_MOUNT = `function Item({ label }) {
  log('render Item ' + label);
  useLayoutEffect(() => log('layout Item ' + label));
  useEffect(() => log('effect Item ' + label));
  return h('li', null, label);
}

function App() {
  log('render App');
  useLayoutEffect(() => log('layout App'));
  useEffect(() => log('effect App'));
  return h('ul', null, h(Item, { label: 'a' }), h(Item, { label: 'b' }));
}`;

export const SCENARIO_UPDATE = `function Counter() {
  const [n, setN] = useState(0);
  log('render Counter n=' + n);
  useLayoutEffect(() => {
    log('layout n=' + n);
    return () => log('cleanup layout n=' + n);
  }, [n]);
  useEffect(() => {
    log('effect n=' + n);
    return () => log('cleanup effect n=' + n);
  }, [n]);
  expose('setState', () => setN((c) => c + 1));
  return h('p', null, 'n = ', n);
}

function App() {
  return h('div', null, h(Counter), h('span', null, 'сосед'));
}`;

export const SCENARIO_KEYS = `let mounted = 0;

function Row({ id }) {
  const [serial] = useState(() => ++mounted);   // выдаётся один раз — при монтировании
  log('render Row ' + id);
  return h('li', null, id + ' · смонтирован ' + serial + '-м');
}

function App() {
  const [order, setOrder] = useState(['a', 'b', 'c']);
  expose('setState', () => setOrder((o) => [o[2], o[0], o[1]]));
  return h('ul', null, order.map((id) => h(Row, { key: id, id })));
}`;

export const SCENARIO_BATCH = `function App() {
  const [n, setN] = useState(0);
  log('render App n=' + n);
  expose('setState', () => {
    setN((c) => c + 1);
    setN((c) => c + 1);
    setN((c) => c + 1);
  });
  expose('stale', () => {
    setN(n + 1);
    setN(n + 1);
    setN(n + 1);
  });
  return h('p', null, 'n = ', n);
}`;

export const DEMO_SCENARIOS: MiniScenario[] = [
  {
    key: 'mount',
    label: 'первый рендер',
    code: SCENARIO_MOUNT,
    note: '`appendInitialChild` собирает список вне документа. В коммите один вызов `appendChild` вставляет готовый список в контейнер. Эффекты обоих `Item` выполняются раньше эффекта `App`.',
  },
  {
    key: 'update',
    label: 'обновление',
    code: SCENARIO_UPDATE,
    action: { name: 'setState', label: 'setN(c => c + 1)' },
    note: 'При обновлении счётчика меняется один текстовый узел. Номер файбера в `current` тоже меняется. После коммита текущим становится парный файбер.',
  },
  {
    key: 'keys',
    label: 'перестановка по ключам',
    code: SCENARIO_KEYS,
    action: { name: 'setState', label: 'перенести последнюю строку в начало' },
    note: 'Номер, который строка получила при монтировании, сохраняется за её ключом. При первой перестановке хост переносит строки `a` и `b` за `c` двумя вызовами `appendChild`.',
  },
  {
    key: 'batch',
    label: 'три обновления подряд',
    code: SCENARIO_BATCH,
    action: { name: 'setState', label: 'три setN(c => c + 1)' },
    note: 'Три вызова `setN` добавляют в очередь три функции. При первом нажатии счётчик проходит от `0` до `3` за один рендер. На экране сразу появляется `3`.',
  },
];

/* ──────────────────────── Что сверено с настоящим React ──────────────────────── */

/** Первое монтирование `SCENARIO_MOUNT`: лог дословно одинаков у обоих рендереров. */
export const EFFECTS_MOUNT_LOG = [
  'render App',
  'render Item a',
  'render Item b',
  'layout Item a',
  'layout Item b',
  'layout App',
  'effect Item a',
  'effect Item b',
  'effect App',
];

/** Одно обновление `SCENARIO_UPDATE` после монтирования: тоже дословно у обоих. */
export const EFFECTS_UPDATE_LOG = [
  'render Counter n=1',
  'cleanup layout n=0',
  'layout n=1',
  'cleanup effect n=0',
  'effect n=1',
];

/** Удаление поддерева: очистки идут сверху вниз — у React и у мини-версии. */
export const UNMOUNT_CODE = `function Leaf() {
  useLayoutEffect(() => () => log('cleanup layout Leaf'));
  useEffect(() => () => log('cleanup effect Leaf'));
  return h('i', null, 'лист');
}

function Middle() {
  useLayoutEffect(() => () => log('cleanup layout Middle'));
  useEffect(() => () => log('cleanup effect Middle'));
  return h('b', null, h(Leaf));
}

function App() {
  const [shown, setShown] = useState(true);
  expose('hide', () => setShown(false));
  return h('div', null, shown ? h(Middle) : null);
}`;

export const UNMOUNT_LOG = [
  'cleanup layout Middle',
  'cleanup layout Leaf',
  'cleanup effect Middle',
  'cleanup effect Leaf',
];

/** Намеренное отличие: у мини-версии нет bailout — сосед обновлённого компонента вызывается. */
export const NO_BAILOUT_CODE = `function Sibling() {
  log('render Sibling');
  return h('span', null, 'сосед');
}

function Counter() {
  const [n, setN] = useState(0);
  log('render Counter');
  expose('bump', () => setN((c) => c + 1));
  return h('b', null, n);
}

function App() {
  log('render App');
  return h('div', null, h(Counter), h(Sibling));
}`;

export const NO_BAILOUT_LOG = {
  mini: ['render App', 'render Counter', 'render Sibling'],
  react: ['render Counter'],
};

/* ───────────────────────────── Текст темы ───────────────────────────── */

export const GLOSSARY: GlossaryTerm[] = [
  {
    k: 'элемент',
    d: 'Объект, который получается из JSX. Поле `type` задаёт тег или компонент, `props` содержит его свойства, а `key` помогает найти тот же элемент при обновлении.',
  },
  {
    k: 'файбер',
    d: 'Узел внутреннего дерева React и единица работы при обходе. Файбер компонента хранит его хуки, а файбер HTML-элемента — ссылку на DOM-узел.',
  },
  {
    k: 'хост',
    d: 'Среда, в которой рендерер строит интерфейс. Для `react-dom` это DOM. Хост предоставляет операции для создания, вставки, обновления и удаления узлов.',
  },
  {
    k: 'work-in-progress и `alternate`',
    d: '`current` — текущее дерево файберов. Рабочее дерево (work-in-progress) описывает следующее состояние интерфейса. Поле `alternate` связывает две версии файбера, когда у него появляется пара.',
  },
  {
    k: 'коммит',
    d: 'Фаза, в которой React применяет подготовленные изменения. В браузере React обновляет DOM и запускает layout-эффекты до следующей отрисовки.',
  },
  {
    k: 'флаги',
    d: 'Пометки для коммита. Например, `Placement` означает, что узел нужно вставить или переместить, а `Update` — что нужно обновить его свойства или текст.',
  },
];

export const PREREQ_NOTE =
  'Мини-версия повторяет поведение React, а не выводит его заново. Каким это поведение бывает — сколько раз зовётся функция компонента, что делает ключ, почему три `setState` дают один рендер, — здесь считается известным; ответ тут на другой вопрос: каким кодом оно получается.';

export const PREREQ: Prereq[] = [
  {
    t: 'Что такое ре-рендер и две фазы',
    d: '`setState` помечает компонент, React вызывает функцию заново, сравнивает результат и правит DOM только там, где есть разница. Здесь этот абзац превращается в код — полезно знать, как он выглядит снаружи.',
    href: '/frameworks/react-rerender/#s1',
    hrefLabel: 'Ре-рендеринг в React · Модель',
    tone: 'info' as const,
  },
  {
    t: 'Что микрозадача выполняется до отрисовки',
    d: 'Батчинг в мини-версии — один флаг и одна микрозадача. Почему этого хватает, чтобы промежуточное состояние не попало на экран, объясняет порядок цикла событий, а не React.',
    href: '/js/event-loop/#s3',
    hrefLabel: 'Event Loop · Checkpoint',
    tone: 'err' as const,
  },
  {
    t: 'Как планировщик отпускает поток',
    d: 'Прерываемый цикл здесь спрашивает `shouldYield()` и продолжает следующей задачей. Чем именно React ставит эту задачу и почему не `setTimeout` — в теме про каналы сообщений.',
    href: '/js/message-channel/#s4',
    hrefLabel: 'MessageChannel · Тайминг',
    tone: 'warn' as const,
  },
];

/** «На пальцах» к каждому шагу — там, где понятие впервые встречается. */
export const PLAIN_ELEMENT =
  'Элемент похож на строку в списке покупок. Можно вписать в список молоко, но в холодильнике оно появится только после похода в магазин. Так и создание элемента само по себе ничего не меняет на экране.';

export const PLAIN_LINKED =
  'Ссылка `nextUnitOfWork` служит закладкой. Она указывает на следующий файбер, поэтому после паузы обход продолжается с нужного места.';

export const PLAIN_EFFECTS =
  'С помощью `useLayoutEffect` можно измерить всплывающую подсказку и поправить её положение, прежде чем пользователь её увидит. В мини-версии `useEffect` отложен в отдельную задачу. В React после клика он может сработать ещё до paint — до того, как браузер нарисует кадр.';

/** Лид раздела «Элемент»: в MDX-атрибуте кавычки и фигурные скобки неудобны, поэтому строкой. */
export const S1_LEAD =
  'В учебной версии JSX-записи `<li key="a">текст</li>` соответствует вызов `createElement(\'li\', { key: \'a\' }, \'текст\')`. Он возвращает объект с описанием элемента списка.';

/** Раздел «Элемент»: чем элемент настоящего React отличается от нашего. Сверено тестом. */
export const ELEMENT_DIFF =
  'В React 19.3 у элемента есть метка `$$typeof` со значением `Symbol.for(\'react.transitional.element\')`. Для `<p>текст</p>` поле `props.children` содержит строку. Учебный рендерер оборачивает текст в элемент типа `TEXT`, чтобы обходить текстовые узлы по тому же правилу, что и остальные.';

/** Раздел «Сверка»: связь с разделом про ключи в соседней теме. */
export const KEYS_LINK =
  'Если поставить `key={index}` и вставить строку в начало списка, прежнее состояние первой строки достанется новой первой строке. [«Ре-рендеринг в React», раздел «Ключи»](/frameworks/react-rerender/#s3).';

/** Порядок операций с существующими узлами сверяет react-internals.test.ts на SCENARIO_KEYS. */
export const REORDER_COMMIT = {
  head: ['Операция', 'Порядок в DOM'],
  rows: [
    ['До коммита', 'a b c'],
    ['Перенести `a` в конец списка', 'b c a'],
    ['Перенести `b` в конец списка', 'c a b'],
  ],
};

/**
 * Сквозной пример к порядку хуков. Автор курса (2026-09-29): не сокращать, а объяснять подробно.
 * Порядок ячеек задаёт nextOldHook в STEP_HOOKS. Оба исхода сверены с React 19.3.
 */
export const HOOK_SCENE_CODE = `function Profile({ showAge }) {
  const [name] = useState('Аня');
  if (showAge) {
    const [age] = useState(30);       // хук под условием
  }
  const [theme] = useState('светлая');
  …
}`;

export const HOOK_SCENE_STEPS: { k: string; what: string }[] = [
  {
    k: 'Рендер 1 · `showAge = false`',
    what: 'Вызов для `age` пропущен. В ячейке 0 хранится имя `\'Аня\'`, в ячейке 1 — тема `\'светлая\'`.',
  },
  {
    k: 'Рендер 2 · `showAge = true`',
    what: 'Теперь вторым вызывается хук для `age`. В ячейке 1 уже лежит `\'светлая\'`, поэтому начальное значение `30` не используется. Для `theme` нужна третья ячейка. Мини-версия создаёт её, а React 19.3 сообщает об ошибке `Rendered more hooks than during the previous render`.',
  },
  {
    k: 'Тот же сдвиг без ошибки',
    what: 'Если две ветви вызывают одинаковое число `useState`, но читают имя и тему в разном порядке, React видит прежнюю последовательность хуков. Ошибки не будет, хотя переменным достанутся чужие значения.',
  },
];

/** Раздел «Хуки»: связь с очередью в соседней теме. */
export const QUEUE_LINK =
  'При начальном `n = 0` три вызова `setN(n + 1)` ставят в очередь три единицы. Итог — `1`. При трёх вызовах `setN(c => c + 1)` каждая функция получает результат предыдущей. Итог — `3`. [«Ре-рендеринг в React», раздел «Батчинг и нарезка»](/frameworks/react-rerender/#s4).';


/** Раздел «Батчинг». */
export const BATCH_NOTE =
  'В React способ планирования зависит от приоритета обновления. [«Ре-рендеринг в React», раздел «Батчинг и нарезка»](/frameworks/react-rerender/#s4).';

export const RESTART_NOTE =
  'Если во время паузы приходит новое обновление, мини-версия начинает обход с корня. React учитывает приоритет обновления, когда решает, продолжить ли начатую работу. В обоих случаях компонент может выполниться несколько раз до одного коммита.';

/** Раздел «Эффекты». */
export const EFFECTS_NOTE =
  'В этих двух примерах React 19.3 запускает эффекты и их очистки в том же порядке, что и учебный рендерер. Подробнее о времени запуска — в разделе [«Модель» темы «Ре-рендеринг в React»](/frameworks/react-rerender/#s1).';

export const UNMOUNT_NOTE =
  'При удалении поддерева очистку первым выполняет родитель, затем его дети. Сначала выполняются очистки всех layout-эффектов, затем в том же порядке — очистки `useEffect`.';

/** Раздел «Против настоящего React»: чего нет в мини-версии. */
export const DIFF = {
  head: ['что', 'мини-версия', 'React'],
  rows: [
    [
      'Пропуск поддерева (bailout)',
      'при обновлении вызывает все компоненты от корня',
      'по `childLanes` определяет, есть ли работа у потомков, и может пропустить целую ветвь — [«Ре-рендеринг в React», раздел «Дерево»](/frameworks/react-rerender/#s2)',
    ],
    [
      'Приоритеты',
      'все обновления одного приоритета',
      'приоритет обновления задаётся полосой (`lane`). Клик срочнее фонового перехода — [«React изнутри: конкурентность и lanes»](/frameworks/react-concurrent-internals/)',
    ],
    [
      'Прерывание',
      'новое обновление запускает обход с корня',
      'может прервать работу ради более срочного обновления — [«React изнутри: конкурентность и lanes»](/frameworks/react-concurrent-internals/)',
    ],
    [
      'Хуки',
      'массив на файбере',
      'хуки образуют связный список. Обновления хука хранятся в кольцевой очереди, у каждой записи есть приоритет — [«React изнутри: хуки и контекст»](/frameworks/react-hooks-internals/)',
    ],
    [
      'Suspense',
      'нет',
      'пока потомок ждёт данные, ближайшая граница Suspense может показать запасной интерфейс — [«React изнутри: конкурентность и lanes»](/frameworks/react-concurrent-internals/)',
    ],
    [
      'Контекст, `ref`, события',
      'нет',
      'изменение контекста обновляет его потребителей. React назначает `ref` в коммите, а большинство событий обрабатывает через делегирование на корневом контейнере — [«React изнутри: хуки и контекст»](/frameworks/react-hooks-internals/)',
    ],
    [
      'Компонент, вернувший массив или строку',
      'нельзя: один элемент или `null`',
      'можно: фрагменты, массивы, строки, числа',
    ],
    [
      'Серверный рендер',
      'нет',
      '`react-dom/server` формирует HTML. На сервере эффекты не выполняются. Подробнее — [«Ре-рендеринг в React», подраздел «Первый рендер»](/frameworks/react-rerender/#s2)',
    ],
    [
      'Гидратация',
      'нет',
      'если серверная разметка совпадает, `hydrateRoot` связывает файберы с уже существующими узлами DOM. При гидратации списка из демо компоненты и эффекты выполняются в том же порядке, что и при первом монтировании',
    ],
  ],
};

export const DIFF_NOTE =
  'После вызова `setState` оба рендерера меняют только текст счётчика. Мини-версия при этом повторно вызывает родителя и соседний компонент.';

/**
 * Раздел «Против настоящего React»: как инструменты разработчика видят дерево файберов.
 * Исполняется тестом как напечатан — хук ставится до загрузки `react-dom`, дальше сценарий
 * `SCENARIO_UPDATE`: монтирование и два `setState`. Вывод — `DEVTOOLS_LOG`.
 */
export const DEVTOOLS_CODE = `// До загрузки react-dom — так делает расширение браузера
const buffers = [];   // корневые файберы, побывавшие на экране

window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
  supportsFiber: true,
  inject(renderer) { return 1; },          // react-dom представился: вот его номер
  onCommitFiberRoot(id, root) {            // зовётся после каждого коммита
    if (buffers.length === 0) walk(root.current.child, '');
    if (!buffers.includes(root.current)) buffers.push(root.current);
    log('коммит: на экране буфер ' + (buffers.indexOf(root.current) + 1) + ' из ' + buffers.length);
  },
  onCommitFiberUnmount() {},
};

// Панель компонентов — тот же обход, что у рабочего цикла: вниз к child, вбок к sibling
function walk(fiber, indent) {
  for (let f = fiber; f; f = f.sibling) {
    if (f.type) log(indent + (f.type.name || f.type));   // у текстового файбера type нет
    walk(f.child, indent + '  ');
  }
}`;

/** Вывод `DEVTOOLS_CODE` на `SCENARIO_UPDATE`: монтирование и два `setState`. */
export const DEVTOOLS_LOG = [
  'App',
  '  div',
  '    Counter',
  '      p',
  '    span',
  'коммит: на экране буфер 1 из 1',
  'коммит: на экране буфер 2 из 2',
  'коммит: на экране буфер 1 из 2',
];

export const DEVTOOLS_NOTE =
  'До загрузки `react-dom` расширение добавляет в `window` объект для связи с React. Рендерер регистрируется через `inject` и при каждом коммите передаёт корень в `onCommitFiberRoot`. От `root.current` DevTools обходит дерево по ссылкам `child` и `sibling`. В последних трёх строках журнала видно, как чередуются два объекта корня.';

/* ────────────────────────────── Тонкие места ────────────────────────────── */

export const PITFALLS: Pitfall[] = [
  {
    n: '01',
    t: 'Что происходит с узлами незавершённого дерева?',
    d: 'Рендерер может создать DOM-узел и так и не вставить его в документ. Если React отбросит черновик, пользователь этот узел не увидит. Когда ссылок на узел не останется, сборщик мусора сможет освободить память.',
  },
  {
    n: '02',
    t: 'Почему подписка в теле компонента может сработать дважды?',
    d: 'Если рендер начнётся заново, компонент снова выполнит код подписки, даже если на экране ещё ничего не изменилось. Подписку создают в эффекте и снимают в его функции очистки.',
    tone: 'err',
  },
  {
    n: '03',
    t: 'Почему очередь обновлений очищается в коммите?',
    d: 'Если удалить обновление из очереди, как только хук вычислит новое значение, прерванный рендер может его потерять. Мини-версия хранит обработанные записи до коммита. Если обход начнётся заново, хук снова прочитает их из очереди.',
  },
];

/* ───────────────────────────── Источники ───────────────────────────── */

export const SOURCES: Source[] = [
  {
    title: 'Build your own React — Rodrigo Pombo',
    href: 'https://pomb.us/build-your-own-react/',
    what: 'Учебный рендерер Didact, на котором основана мини-версия. По шагам разобраны элементы, файберы, рабочий цикл и хуки.',
  },
  {
    title: 'ReactFiberWorkLoop.js — исходники React',
    href: 'https://github.com/facebook/react/blob/main/packages/react-reconciler/src/ReactFiberWorkLoop.js',
    what: '`workLoopConcurrent`, `performUnitOfWork`, `completeUnitOfWork` и `commitRoot` — обход дерева и коммит.',
  },
  {
    title: 'ReactChildFiber.js — исходники React',
    href: 'https://github.com/facebook/react/blob/main/packages/react-reconciler/src/ReactChildFiber.js',
    what: '`reconcileChildrenArray` и `placeChild` сравнивают старый и новый порядок дочерних узлов с помощью `lastPlacedIndex`.',
  },
  {
    title: 'ReactFiberHooks.js — исходники React',
    href: 'https://github.com/facebook/react/blob/main/packages/react-reconciler/src/ReactFiberHooks.js',
    what: 'Хуки как связный список, `mountState` и `updateReducer`, базовая очередь, ранний выход при том же значении, ошибка «Rendered more hooks».',
  },
  {
    title: 'react-reconciler — README',
    href: 'https://github.com/facebook/react/tree/main/packages/react-reconciler',
    what: 'Настоящий host config: полный список функций, которые пишет автор своего рендерера.',
  },
  {
    title: 'React Fiber Architecture — Andrew Clark',
    href: 'https://github.com/acdlite/react-fiber-architecture',
    what: 'Зачем понадобились файберы: прерываемость, приоритеты, переиспользование работы. Текст написан до выхода Fiber, но идеи в нём те же.',
  },
];

export const RELATED =
  'Смежное на сайте: [«Ре-рендеринг в React»](/frameworks/react-rerender/) — какие компоненты вызываются при обновлении. [«React изнутри: хуки и контекст»](/frameworks/react-hooks-internals/) — как устроены очереди хуков. [«React изнутри: конкурентность и lanes»](/frameworks/react-concurrent-internals/) — как React выбирает работу по приоритету. [«React против Vue»](/frameworks/react-vs-vue/) — как оба фреймворка обновляют один и тот же интерфейс.';


/** Уточнение 2026-11-12: Отдельная задача useEffect названа выбором мини-версии, а не гарантией paint: react-internals.test.ts, редакционная граница; react.dev/reference/react/useEffect. */

/** Причинная схема; это объяснение механизма, не журнал исполнения. */
export const MECHANISM_DIAGRAM: ConceptDiagramData = {
  "id": "react-internals-mechanism",
  "title": "Два дерева файберов при обновлении",
  "description": "React готовит изменения в рабочем дереве, пока текущее дерево описывает видимый интерфейс.",
  "width": 820,
  "height": 570,
  "nodes": [
    {
      "id": "0",
      "x": 20,
      "y": 20,
      "width": 360,
      "height": 210,
      "label": "Текущее дерево (current)",
      "detail": "Хранит состояние компонентов после последнего коммита.",
      "tone": "info"
    },
    {
      "id": "1",
      "x": 440,
      "y": 20,
      "width": 360,
      "height": 210,
      "label": "Рабочее дерево (work-in-progress)",
      "detail": "Рендерер вычисляет новое состояние и помечает узлы, которые нужно изменить.",
      "tone": "neutral"
    },
    {
      "id": "2",
      "x": 20,
      "y": 340,
      "width": 360,
      "height": 210,
      "label": "Прерванный рендер",
      "detail": "Работу можно продолжить или начать заново. Пользователь видит прежний экран.",
      "tone": "warn"
    },
    {
      "id": "3",
      "x": 440,
      "y": 340,
      "width": 360,
      "height": 210,
      "label": "Завершённый рендер",
      "detail": "В коммите React применяет изменения и делает рабочее дерево текущим.",
      "tone": "ok"
    }
  ],
  "edges": [
    {
      "from": "0",
      "to": "1",
      "fromSide": "right",
      "toSide": "left"
    },
    {
      "from": "1",
      "to": "3",
      "fromSide": "bottom",
      "toSide": "top"
    },
    {
      "from": "1",
      "to": "2",
      "fromSide": "bottom",
      "toSide": "top",
      "via": [
        [
          410,
          280
        ],
        [
          200,
          280
        ]
      ],
      "dashed": true
    }
  ]
};
