import type { ConceptDiagramData } from '@/shared/ui/concept-diagram';
import type { GlossaryTerm, Pitfall, Prereq, Source } from '@/entities/lesson';
import type { HooksScenario } from '@/widgets/mini-hooks/model/types';
import { STEP_ELEMENT } from '../react-internals/data';

/**
 * Данные темы «React изнутри: хуки и контекст».
 *
 * Тема продолжает «React изнутри: свой рендерер и хуки» и берёт оттуда одну вещь как есть —
 * `createElement` (`STEP_ELEMENT`, импортом, а не копией). Всё остальное здесь своё: у того
 * рендерера нет пропуска поддерева, а без него не показать ни `memo`, ни контекст, ни то,
 * почему `setState` тем же значением иногда всё же вызывает функцию.
 *
 * Код мини-реализации — строки `STEP_*`, напечатанные по разделам; `MINI_HOOKS_CODE` — они же
 * подряд. Эту склейку исполняют **и тест, и демо** через `buildMiniHooks` из
 * `widgets/mini-hooks/model/build.ts`. Код сценариев (`SCENARIO_*`) исполняется дважды:
 * мини-версией и **настоящим React 19.3.0** — в `tests/unit/react-hooks-internals.test.ts`.
 *
 * React в тесте работает на поддельном документе (как в `react-internals.test.ts`) и на
 * **`scheduler/unstable_mock`** вместо настоящего планировщика: тест подкладывает его в кеш
 * модулей до загрузки `react-dom`. Так нарезка перехода управляется без таймеров — «отдать
 * поток после первого компонента» — и разрыв стора воспроизводится у React детерминированно.
 * Экран после каждого коммита тест снимает через `__REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot` —
 * тем же входом, которым пользуются инструменты разработчика.
 *
 * Что проверено этим тестом (Node 26.8.2, React 19.3.0, отладочная сборка):
 *   — `HOOK_CELLS`: форма каждой ячейки списка хуков — у мини-версии и у файбера React;
 *     `useContext` ячейки не занимает, `useSyncExternalStore` занимает две;
 *   — `CONTEXT_LOG`: кто вызван при смене темы, пользователя и постороннего состояния — у обоих;
 *   — `CELLS_LOG`: когда вызывается фабрика `useMemo`, что делает запись в `ref.current` — у обоих;
 *   — `SAME_VALUE_LOG`: `setState` тем же значением — ноль, один, ноль вызовов — у обоих;
 *   — `REDUCER_SAME_LOG`: `dispatch` к тому же состоянию вызывает функцию каждый раз — у обоих;
 *   — `TEAR_UPDATE_SCREENS` и `TEAR_MOUNT_LOG`: разрыв без хука и его отсутствие с хуком;
 *   — тексты ошибок правил хуков: «больше», «меньше», «вне компонента».
 *
 * Намеренные отличия зафиксированы тестом отдельно: срочный рендер мини-версия делает вместе
 * с переходом (React — отдельно, двумя коммитами), `memo` над текстовыми детьми у неё
 * не срабатывает, а бесконечный цикл из-за некешированного `getSnapshot` останавливает
 * предохранитель демо, а не счётчик вложенных обновлений.
 */

/* ───────────────────────────── Код мини-реализации ───────────────────────────── */

/** Каркас: файбер, у которого есть работа своя и работа ниже, и пропуск поддерева. */
export const STEP_BAILOUT = `const NoLanes = 0;
const SyncLane = 1;         // обновление из обработчика: рендер одним куском
const TransitionLane = 2;   // из startTransition: рендер режется на кванты

let root = null;            // { current, pendingProps, pendingLanes }
let wipRoot = null;
let nextUnitOfWork = null;
let renderLanes = NoLanes;  // какие обновления входят в этот рендер
let deletions = [];
let renderedFibers = [];    // чьи функции вызваны в этом рендере — дети раньше родителей

function createFiber(type, key, props) {
  return {
    type, key, props,
    memoizedProps: null,    // пропсы прошлого рендера — с ними сравнивают новые
    memoizedState: null,    // у компонента — первая ячейка списка хуков
    updateQueue: null,      // эффекты этого рендера
    dependencies: null,     // какие контексты компонент прочитал
    lanes: NoLanes,         // есть работа у самого файбера
    childLanes: NoLanes,    // есть работа где-то ниже
    return: null, child: null, sibling: null, alternate: null,
    index: 0, rendered: false,
  };
}

function createWorkInProgress(current, props) {
  let wip = current.alternate;
  if (wip === null) {
    wip = createFiber(current.type, current.key, props);
    wip.alternate = current;
    current.alternate = wip;
  }
  wip.props = props;
  wip.memoizedProps = current.memoizedProps;
  wip.memoizedState = current.memoizedState;
  wip.dependencies = current.dependencies;
  wip.updateQueue = null;
  wip.lanes = current.lanes;
  wip.childLanes = current.childLanes;
  wip.child = current.child;   // пока нет сверки — те же дети, что на экране
  wip.sibling = null;
  wip.rendered = false;
  return wip;
}

// memo — тип-обёртка: решение о пропуске принимает beginWork, а не сам компонент
function memo(type) {
  return { $$memo: true, type };
}

function beginWork(wip) {
  const current = wip.alternate;
  if (wip.type.$$context) pushProvider(wip.type, wip.props.value);   // стек — до любого пропуска
  if (current !== null) {
    if (wip.type.$$memo && shallowEqual(current.memoizedProps, wip.props)) {
      wip.props = current.memoizedProps;   // memo: равные пропсы считаются теми же
    }
    if (wip.props === current.memoizedProps && (wip.lanes & renderLanes) === NoLanes) {
      return bailout(wip);                 // ни новых пропсов, ни своей работы
    }
  }
  wip.lanes = NoLanes;
  if (typeof wip.type === 'function' || wip.type.$$memo) return updateFunctionComponent(current, wip);
  if (wip.type.$$context) return updateProvider(current, wip);
  reconcileChildren(wip, wip.props.children);   // корень и хост-элементы
  return wip.child;
}

function bailout(wip) {
  if ((wip.childLanes & renderLanes) === NoLanes) return null;   // ниже работы нет — поддерево не трогаем
  let prev = null;                                               // есть — спускаемся, не вызывая функцию
  for (let old = wip.alternate.child; old !== null; old = old.sibling) {
    const child = createWorkInProgress(old, old.memoizedProps);   // те же пропсы: ребёнок тоже сможет пропуститься
    child.return = wip;
    child.index = old.index;
    if (prev) prev.sibling = child;
    else wip.child = child;
    prev = child;
  }
  return wip.child;
}

function performUnitOfWork(fiber) {
  const next = beginWork(fiber);
  fiber.memoizedProps = fiber.props;
  if (next !== null) return next;
  for (let node = fiber; node !== null; node = node.return) {
    completeUnitOfWork(node);
    if (node === wipRoot) return null;
    if (node.sibling !== null) return node.sibling;
  }
  return null;
}

function completeUnitOfWork(fiber) {
  if (fiber.type.$$context) popProvider(fiber.type);
  if (fiber.rendered) renderedFibers.push(fiber);
}

// Сверка без хоста: тип и ключ решают, обновить файбер или завести новый
function reconcileChildren(wip, elements) {
  const current = wip.alternate;
  const oldByKey = new Map();
  for (let old = current ? current.child : null; old !== null; old = old.sibling) {
    oldByKey.set(old.key ?? old.index, old);
  }
  let prev = null;
  wip.child = null;
  elements.forEach((element, index) => {
    const key = element.key ?? index;
    const old = oldByKey.get(key);
    let fiber;
    if (old && old.type === element.type) {
      oldByKey.delete(key);
      fiber = createWorkInProgress(old, element.props);
    } else {
      fiber = createFiber(element.type, element.key, element.props);
    }
    fiber.index = index;
    fiber.return = wip;
    if (prev) prev.sibling = fiber;
    else wip.child = fiber;
    prev = fiber;
  });
  oldByKey.forEach((old) => deletions.push(old));
}

function shallowEqual(a, b) {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => key === 'children'
    // createElement кладёт детей в новый массив на каждый вызов — сравниваем поэлементно
    ? a.children.length === b.children.length && a.children.every((child, i) => Object.is(child, b.children[i]))
    : Object.is(a[key], b[key]));
}`;

/** Корень: откуда берутся дорожки, кто режет рендер и что делает коммит. */
export const STEP_ROOT = `let isTransition = false;
let syncScheduled = false;
let taskScheduled = false;
let pendingPassive = null;

function render(element) {
  if (root === null) {
    const fiber = createFiber('ROOT', null, { children: [] });
    fiber.memoizedProps = fiber.props;
    root = { current: fiber, pendingProps: null, pendingLanes: NoLanes };
  }
  root.pendingProps = { children: [element] };
  root.pendingLanes |= SyncLane;
  ensureRootIsScheduled();
}

function startTransition(callback) {
  const prev = isTransition;
  isTransition = true;
  try { callback(); } finally { isTransition = prev; }
}

function requestUpdateLane() {
  return isTransition ? TransitionLane : SyncLane;
}

// Пометить работой сам файбер и дорожку к нему: пропуски выше не пройдут мимо
function scheduleUpdateOnFiber(fiber, lane) {
  fiber.lanes |= lane;
  if (fiber.alternate) fiber.alternate.lanes |= lane;
  for (let parent = fiber.return; parent !== null; parent = parent.return) {
    parent.childLanes |= lane;
    if (parent.alternate) parent.alternate.childLanes |= lane;
  }
  root.pendingLanes |= lane;
  ensureRootIsScheduled();
}

function ensureRootIsScheduled() {
  if (wipRoot !== null) {     // обновление посреди нарезанного рендера: начатое — в корзину
    wipRoot = null;
    nextUnitOfWork = null;
  }
  if (root.pendingLanes & SyncLane) {
    if (!syncScheduled) { syncScheduled = true; host.scheduleMicrotask(performSyncWork); }
  } else if (!taskScheduled) {
    taskScheduled = true;
    host.scheduleTask(performConcurrentWork);
  }
}

function performSyncWork() { syncScheduled = false; performWork(); }
function performConcurrentWork() { taskScheduled = false; performWork(); }

function performWork() {
  flushPassiveEffects();
  if (wipRoot === null) {
    if (root.pendingLanes === NoLanes) return;
    prepareFreshStack(root.pendingLanes);
  }
  const sliced = (renderLanes & SyncLane) === NoLanes;
  while (nextUnitOfWork !== null && !(sliced && host.shouldYield())) {
    nextUnitOfWork = performUnitOfWork(nextUnitOfWork);
  }
  if (nextUnitOfWork !== null) {             // отдали поток — продолжим следующей задачей
    if (!taskScheduled) { taskScheduled = true; host.scheduleTask(performConcurrentWork); }
    return;
  }
  if (sliced && !isRenderConsistentWithExternalStores()) {
    prepareFreshStack(renderLanes | SyncLane);   // стор сдвинулся между кусками — заново, без перерывов
    while (nextUnitOfWork !== null) nextUnitOfWork = performUnitOfWork(nextUnitOfWork);
  }
  commitRoot();
}

function prepareFreshStack(lanes) {
  unwindProviders();
  renderLanes = lanes;
  wipRoot = createWorkInProgress(root.current, root.pendingProps ?? root.current.memoizedProps);
  nextUnitOfWork = wipRoot;
  deletions = [];
  renderedFibers = [];
  storeChecks = [];
}

function commitRoot() {
  const unmounts = [];
  deletions.forEach((fiber) => collectUnmountEffects(fiber, unmounts));
  for (const fiber of renderedFibers) {
    for (let hook = fiber.memoizedState; hook !== null; hook = hook.next) {
      if (hook.processed) hook.queue.pending.splice(0, hook.processed);   // очередь чистит коммит
    }
  }
  root.current = wipRoot;                    // экран — это теперь дерево, собранное рендером
  root.pendingProps = null;
  root.pendingLanes &= ~renderLanes;
  wipRoot = null;
  renderLanes = NoLanes;
  pendingPassive = { fibers: renderedFibers.filter((fiber) => fiber.updateQueue !== null), unmounts };
  host.scheduleTask(flushPassiveEffects);
}`;

/** Общий механизм: диспетчер и две функции, которые ведут курсор по списку ячеек. */
export const STEP_DISPATCHER = `let currentlyRenderingFiber = null;
let currentHook = null;          // ячейка прошлого рендера, до которой дошли
let workInProgressHook = null;   // ячейка этого рендера
let didReceiveUpdate = false;    // изменилось ли то, что видит компонент
let dispatcher = null;           // вне рендера хуков нет

function updateFunctionComponent(current, wip) {
  didReceiveUpdate = current === null || wip.props !== current.memoizedProps
    || (wip.dependencies !== null && wip.dependencies.lanes !== NoLanes);   // сменился контекст
  const Component = wip.type.$$memo ? wip.type.type : wip.type;
  const children = renderWithHooks(current, wip, Component, wip.props);
  if (!didReceiveUpdate) {
    current.lanes &= ~renderLanes;   // функцию вызвали, результат тот же: снять работу и с текущего
    wip.updateQueue = null;
    return bailout(wip);
  }
  reconcileChildren(wip, children == null ? [] : [children]);
  return wip.child;
}

function renderWithHooks(current, wip, Component, props) {
  currentlyRenderingFiber = wip;
  wip.memoizedState = null;          // список ячеек строится заново
  wip.dependencies = null;
  wip.rendered = true;
  dispatcher = current !== null && current.memoizedState !== null
    ? HooksDispatcherOnUpdate
    : HooksDispatcherOnMount;
  try {
    const children = Component(props);
    if (currentHook !== null && currentHook.next !== null) {
      throw new Error('Rendered fewer hooks than expected. This may be caused by an accidental early return statement.');
    }
    return children;
  } finally {
    dispatcher = null;
    currentlyRenderingFiber = null;
    currentHook = null;
    workInProgressHook = null;
  }
}

// Первый рендер: завести ячейку и прицепить её в конец списка
function mountWorkInProgressHook(type) {
  const hook = { type, memoizedState: null, queue: null, next: null };
  if (workInProgressHook === null) currentlyRenderingFiber.memoizedState = workInProgressHook = hook;
  else workInProgressHook = workInProgressHook.next = hook;
  return hook;
}

// Следующие рендеры: шагнуть по списку прошлого рендера и скопировать ячейку
function updateWorkInProgressHook(type) {
  currentHook = currentHook === null
    ? currentlyRenderingFiber.alternate.memoizedState
    : currentHook.next;
  if (currentHook === null) throw new Error('Rendered more hooks than during the previous render.');
  const hook = { type, memoizedState: currentHook.memoizedState, queue: currentHook.queue, next: null };
  if (workInProgressHook === null) currentlyRenderingFiber.memoizedState = workInProgressHook = hook;
  else workInProgressHook = workInProgressHook.next = hook;
  return hook;
}

const HooksDispatcherOnMount = {
  useState: mountState, useReducer: mountReducer, useRef: mountRef,
  useMemo: mountMemo, useCallback: mountCallback, useContext: readContext,
  useEffect: mountEffect, useSyncExternalStore: mountSyncExternalStore,
};
const HooksDispatcherOnUpdate = {
  useState: updateState, useReducer: updateReducer, useRef: updateRef,
  useMemo: updateMemo, useCallback: updateCallback, useContext: readContext,
  useEffect: updateEffect, useSyncExternalStore: updateSyncExternalStore,
};

function resolveDispatcher() {
  if (dispatcher === null) {
    throw new Error('Invalid hook call. Hooks can only be called inside of the body of a function component.');
  }
  return dispatcher;
}

// То, что импортирует приложение, — только переадресация к текущему диспетчеру
function useState(initial) { return resolveDispatcher().useState(initial); }
function useReducer(reducer, arg, init) { return resolveDispatcher().useReducer(reducer, arg, init); }
function useRef(initial) { return resolveDispatcher().useRef(initial); }
function useMemo(create, deps) { return resolveDispatcher().useMemo(create, deps); }
function useCallback(callback, deps) { return resolveDispatcher().useCallback(callback, deps); }
function useContext(context) { return resolveDispatcher().useContext(context); }
function useEffect(create, deps) { return resolveDispatcher().useEffect(create, deps); }
function useSyncExternalStore(subscribe, getSnapshot) {
  return resolveDispatcher().useSyncExternalStore(subscribe, getSnapshot);
}`;

/** `useRef`: ячейка с объектом — и больше ничего. */
export const STEP_REF = `function mountRef(initial) {
  const hook = mountWorkInProgressHook('useRef');
  hook.memoizedState = { current: initial };
  return hook.memoizedState;
}

function updateRef() {
  return updateWorkInProgressHook('useRef').memoizedState;   // тот же объект, что при монтировании
}`;

/** `useMemo` и `useCallback`: пара «значение, зависимости» и сравнение через `Object.is`. */
export const STEP_MEMO = `function areHookInputsEqual(next, prev) {
  if (prev === null) return false;     // без массива зависимостей — пересчёт на каждом рендере
  for (let i = 0; i < prev.length && i < next.length; i++) {
    if (!Object.is(next[i], prev[i])) return false;
  }
  return true;
}

function mountMemo(create, deps) {
  const hook = mountWorkInProgressHook('useMemo');
  const value = create();
  hook.memoizedState = [value, deps === undefined ? null : deps];
  return value;
}

function updateMemo(create, deps) {
  const hook = updateWorkInProgressHook('useMemo');
  const nextDeps = deps === undefined ? null : deps;
  const [prevValue, prevDeps] = hook.memoizedState;
  if (nextDeps !== null && areHookInputsEqual(nextDeps, prevDeps)) return prevValue;   // пара не тронута
  const value = create();
  hook.memoizedState = [value, nextDeps];
  return value;
}

// useCallback — тот же useMemo, только «вычислять» нечего: хранится сама функция
function mountCallback(callback, deps) {
  const hook = mountWorkInProgressHook('useCallback');
  hook.memoizedState = [callback, deps === undefined ? null : deps];
  return callback;
}

function updateCallback(callback, deps) {
  const hook = updateWorkInProgressHook('useCallback');
  const nextDeps = deps === undefined ? null : deps;
  const [prevCallback, prevDeps] = hook.memoizedState;
  if (nextDeps !== null && areHookInputsEqual(nextDeps, prevDeps)) return prevCallback;
  hook.memoizedState = [callback, nextDeps];
  return callback;
}`;

/** `useReducer` и `useState`: очередь, редьюсер и ранний выход. */
export const STEP_REDUCER = `function basicStateReducer(state, action) {
  return typeof action === 'function' ? action(state) : action;
}

function mountReducer(reducer, initialArg, init) {
  const hook = mountWorkInProgressHook('useReducer');
  hook.memoizedState = init !== undefined ? init(initialArg) : initialArg;
  hook.queue = { pending: [], lastRenderedReducer: reducer, lastRenderedState: hook.memoizedState, dispatch: null };
  hook.queue.dispatch = dispatchReducerAction.bind(null, currentlyRenderingFiber, hook.queue);
  return [hook.memoizedState, hook.queue.dispatch];
}

// useState — тот же useReducer с готовым редьюсером. Отличие одно — в dispatch
function mountState(initial) {
  const hook = mountWorkInProgressHook('useState');
  hook.memoizedState = typeof initial === 'function' ? initial() : initial;
  hook.queue = { pending: [], lastRenderedReducer: basicStateReducer, lastRenderedState: hook.memoizedState, dispatch: null };
  hook.queue.dispatch = dispatchSetState.bind(null, currentlyRenderingFiber, hook.queue);
  return [hook.memoizedState, hook.queue.dispatch];
}

function updateReducer(reducer) { return updateReducerImpl(updateWorkInProgressHook('useReducer'), reducer); }
function updateState() { return updateReducerImpl(updateWorkInProgressHook('useState'), basicStateReducer); }

function updateReducerImpl(hook, reducer) {
  const queue = hook.queue;
  let state = hook.memoizedState;            // состояние последнего коммита
  for (const update of queue.pending) {
    state = update.hasEagerState ? update.eagerState : reducer(state, update.action);
  }
  hook.processed = queue.pending.length;     // убрать из очереди — дело коммита
  if (!Object.is(state, hook.memoizedState)) didReceiveUpdate = true;
  hook.memoizedState = state;
  queue.lastRenderedReducer = reducer;
  queue.lastRenderedState = state;
  return [state, queue.dispatch];
}

function dispatchReducerAction(fiber, queue, action) {
  queue.pending.push({ action, hasEagerState: false, eagerState: null });
  scheduleUpdateOnFiber(fiber, requestUpdateLane());
}

function dispatchSetState(fiber, queue, action) {
  const update = { action, hasEagerState: false, eagerState: null };
  const alternate = fiber.alternate;
  if (fiber.lanes === NoLanes && (alternate === null || alternate.lanes === NoLanes)) {
    // Работы у файбера нет ни в одном из деревьев — новое состояние можно посчитать прямо здесь
    update.hasEagerState = true;
    update.eagerState = queue.lastRenderedReducer(queue.lastRenderedState, action);
    if (Object.is(update.eagerState, queue.lastRenderedState)) return;   // то же значение — рендера не будет
  }
  queue.pending.push(update);
  scheduleUpdateOnFiber(fiber, requestUpdateLane());
}`;

/** Контекст: стек значений при обходе и пометка читателей мимо пропсов. */
export const STEP_CONTEXT = `const providerStack = [];   // { context, value } — что было до провайдера

function createContext(defaultValue) {
  const context = { $$context: true, _currentValue: defaultValue, displayName: undefined };
  context.Provider = context;       // в React 19 <Ctx value> и <Ctx.Provider value> — одно и то же
  return context;
}

function pushProvider(context, value) {
  providerStack.push({ context, value: context._currentValue });
  context._currentValue = value;
}
function popProvider(context) {
  context._currentValue = providerStack.pop().value;
}
function unwindProviders() {        // брошенный посреди дерева рендер оставил провайдеры на стеке
  while (providerStack.length) {
    const { context, value } = providerStack.pop();
    context._currentValue = value;
  }
}

// Чтение — это и подписка: запись на файбере. Ячейки в списке хуков нет
function readContext(context) {
  const fiber = currentlyRenderingFiber;
  if (fiber.dependencies === null) fiber.dependencies = { lanes: NoLanes, contexts: [] };
  fiber.dependencies.contexts.push(context);
  return context._currentValue;
}

function updateProvider(current, wip) {
  if (current !== null && !Object.is(current.memoizedProps.value, wip.props.value)) {
    propagateContextChange(wip, wip.type);
  }
  reconcileChildren(wip, wip.props.children);
  return wip.child;
}

// Обойти поддерево провайдера и дать работу каждому, кто читал этот контекст
function propagateContextChange(provider, context) {
  const visit = (fiber) => {
    for (; fiber !== null; fiber = fiber.sibling) {
      if (fiber.dependencies !== null && fiber.dependencies.contexts.includes(context)) {
        fiber.lanes |= renderLanes;
        if (fiber.alternate) fiber.alternate.lanes |= renderLanes;
        fiber.dependencies.lanes |= renderLanes;
        for (let p = fiber.return; p !== null && p !== provider && p !== provider.alternate; p = p.return) {
          p.childLanes |= renderLanes;              // дорожка вниз — сквозь любой memo
          if (p.alternate) p.alternate.childLanes |= renderLanes;
        }
      }
      if (fiber.type !== context) visit(fiber.child);   // вложенный провайдер того же контекста — граница
    }
  };
  visit(provider.child);
}`;

/** Внешний стор: снимок, подписка и проверка согласованности. */
export const STEP_STORE = `let storeChecks = [];   // что прочитано из сторов в нарезанном рендере

function mountSyncExternalStore(subscribe, getSnapshot) {
  const fiber = currentlyRenderingFiber;
  const hook = mountWorkInProgressHook('useSyncExternalStore');
  const value = getSnapshot();
  hook.memoizedState = value;
  const inst = { value, getSnapshot };
  hook.queue = inst;
  // Подписка — эффект, а у эффекта своя ячейка: хук занимает две
  mountEffectImpl('useEffect ← подписка', () => subscribeToStore(fiber, inst, subscribe), [subscribe]);
  pushEffect(true, () => updateStoreInstance(fiber, inst, value, getSnapshot), null, { destroy: null });
  if ((renderLanes & SyncLane) === NoLanes) storeChecks.push({ getSnapshot, value });
  return value;
}

function updateSyncExternalStore(subscribe, getSnapshot) {
  const fiber = currentlyRenderingFiber;
  const hook = updateWorkInProgressHook('useSyncExternalStore');
  const value = getSnapshot();
  const changed = !Object.is(hook.memoizedState, value);
  if (changed) {
    hook.memoizedState = value;
    didReceiveUpdate = true;
  }
  const inst = hook.queue;
  updateEffectImpl('useEffect ← подписка', () => subscribeToStore(fiber, inst, subscribe), [subscribe]);
  if (changed || inst.getSnapshot !== getSnapshot) {
    pushEffect(true, () => updateStoreInstance(fiber, inst, value, getSnapshot), null, { destroy: null });
    if ((renderLanes & SyncLane) === NoLanes) storeChecks.push({ getSnapshot, value });
  }
  return value;
}

// После коммита: запомнить показанное и сразу проверить, не устарело ли оно уже
function updateStoreInstance(fiber, inst, value, getSnapshot) {
  inst.value = value;
  inst.getSnapshot = getSnapshot;
  if (checkIfSnapshotChanged(inst)) forceStoreRerender(fiber);
}

function subscribeToStore(fiber, inst, subscribe) {
  return subscribe(() => {
    if (checkIfSnapshotChanged(inst)) forceStoreRerender(fiber);
  });
}

function checkIfSnapshotChanged(inst) {
  return !Object.is(inst.value, inst.getSnapshot());
}

// Только синхронно: нарезанный рендер мог бы собрать экран из разных версий стора
function forceStoreRerender(fiber) {
  scheduleUpdateOnFiber(fiber, SyncLane);
}

// Конец нарезанного рендера: всё ли прочитанное ещё совпадает со стором
function isRenderConsistentWithExternalStores() {
  return storeChecks.every((check) => Object.is(check.getSnapshot(), check.value));
}`;

/** `useEffect` — коротко: ячейка с зависимостями и объект `inst`, где живёт очистка. */
export const STEP_EFFECT = `function pushEffect(hasEffect, create, deps, inst) {
  const effect = { hasEffect, create, deps, inst };
  if (currentlyRenderingFiber.updateQueue === null) currentlyRenderingFiber.updateQueue = [];
  currentlyRenderingFiber.updateQueue.push(effect);
  return effect;
}

function mountEffectImpl(type, create, deps) {
  const hook = mountWorkInProgressHook(type);
  hook.memoizedState = pushEffect(true, create, deps === undefined ? null : deps, { destroy: null });
}

function updateEffectImpl(type, create, deps) {
  const hook = updateWorkInProgressHook(type);
  const nextDeps = deps === undefined ? null : deps;
  const prev = hook.memoizedState;
  const changed = nextDeps === null || !areHookInputsEqual(nextDeps, prev.deps);
  hook.memoizedState = pushEffect(changed, create, nextDeps, prev.inst);   // inst общий: в нём очистка
}

function mountEffect(create, deps) { mountEffectImpl('useEffect', create, deps); }
function updateEffect(create, deps) { updateEffectImpl('useEffect', create, deps); }

// Задача после коммита: сначала все очистки, потом все эффекты
function flushPassiveEffects() {
  if (pendingPassive === null) return;
  const { fibers, unmounts } = pendingPassive;
  pendingPassive = null;
  unmounts.forEach((destroy) => destroy());
  const effects = fibers.flatMap((fiber) => fiber.updateQueue).filter((effect) => effect.hasEffect);
  effects.forEach((effect) => {
    if (effect.inst.destroy) effect.inst.destroy();
    effect.inst.destroy = null;
  });
  effects.forEach((effect) => {
    const destroy = effect.create();
    effect.inst.destroy = typeof destroy === 'function' ? destroy : null;
  });
}

function collectUnmountEffects(fiber, out) {
  for (let hook = fiber.memoizedState; typeof fiber.type !== 'string' && hook !== null; hook = hook.next) {
    const destroy = hook.memoizedState?.inst?.destroy;   // ячейка эффекта хранит объект эффекта
    if (destroy) out.push(destroy);
  }
  for (let child = fiber.child; child !== null; child = child.sibling) collectUnmountEffects(child, out);
}`;

/**
 * Вся мини-реализация подряд. Первым — `createElement` из «React изнутри», импортом:
 * элемент тот же, меняется только то, что с ним делают.
 */
export const MINI_HOOKS_CODE = [
  STEP_ELEMENT,
  STEP_BAILOUT,
  STEP_ROOT,
  STEP_DISPATCHER,
  STEP_REF,
  STEP_MEMO,
  STEP_REDUCER,
  STEP_CONTEXT,
  STEP_STORE,
  STEP_EFFECT,
].join('\n\n');

/* ─────────────────────────────── Сценарии ─────────────────────────────── */

export const SEARCH_STATE_CODE = `const [query, setQuery] = useState('');
const [tick, setTick] = useState(0);`;

export const SEARCH_STATES = [
  { action: null, label: 'Первый рендер', query: '', tick: 0 },
  { action: 'query', label: 'Задали запрос «ш»', query: 'ш', tick: 0 },
  { action: 'tick', label: 'Увеличили счётчик', query: 'ш', tick: 1 },
];

/**
 * Код сценариев исполняется как есть: у мини-версии `h` — её `createElement`, у React —
 * `React.createElement`, и так же со всеми хуками, `memo`, `createContext` и `startTransition`.
 * `log` — вывод компонента, `expose` — ручка наружу для кнопки демо и для теста.
 */
export const SCENARIO_CELLS = `const Theme = createContext('светлая');
Theme.displayName = 'Theme';

const FRUITS = ['ананас', 'банан', 'вишня', 'груша', 'дыня'];

function Search() {
  ${SEARCH_STATE_CODE.replaceAll('\n', '\n  ')}
  const clicks = useRef(0);
  const found = useMemo(() => {
    log('useMemo: фильтрую по «' + query + '»');
    return FRUITS.filter((fruit) => fruit.includes(query));
  }, [query]);
  const pick = useCallback((fruit) => setQuery(fruit), []);
  const theme = useContext(Theme);
  useEffect(() => log('effect: query=«' + query + '»'), [query]);
  log('render Search tick=' + tick);

  expose('query', () => setQuery((q) => (q === '' ? 'ш' : '')));
  expose('tick', () => setTick((t) => t + 1));
  expose('ref', () => { clicks.current += 1; });
  expose('same', () => setQuery(query));
  return h('p', null, theme + ': ' + found.join(', '));
}

function App() {
  return h(Theme, { value: 'тёмная' }, h(Search));
}`;

export const SCENARIO_CONTEXT = `const Settings = createContext(null);   // тема и язык — одним объектом
Settings.displayName = 'Settings';
const User = createContext(null);       // пользователь — отдельным контекстом
User.displayName = 'User';

function ThemeLabel() {
  const { theme } = useContext(Settings);
  log('render ThemeLabel');
  return h('i', null, theme);
}

function LangLabel() {
  const { lang } = useContext(Settings);   // читает только язык — но подписан на весь объект
  log('render LangLabel');
  return h('i', null, lang);
}

function UserBadge() {
  const user = useContext(User);
  log('render UserBadge');
  return h('b', null, user);
}

const Toolbar = memo(function Toolbar() {
  log('render Toolbar');
  return h('div', null, h(ThemeLabel), h(LangLabel), h(UserBadge));
});

const Sidebar = memo(function Sidebar() {
  log('render Sidebar');
  return h('aside', null, 'меню');
});

function App() {
  const [theme, setTheme] = useState('светлая');
  const [user, setUser] = useState('Аня');
  const [tick, setTick] = useState(0);
  const settings = useMemo(() => ({ theme, lang: 'ru' }), [theme]);
  log('render App');

  expose('theme', () => setTheme((t) => (t === 'светлая' ? 'тёмная' : 'светлая')));
  expose('user', () => setUser((u) => (u === 'Аня' ? 'Борис' : 'Аня')));
  expose('tick', () => setTick((t) => t + 1));
  return h(Settings, { value: settings },
    h(User, { value: user }, h(Toolbar), h(Sidebar)));
}`;

/** Стор без React: одно число и список слушателей. Общий для обоих вариантов разрыва. */
const STORE_CODE = `function createStore() {
  let value = 0;
  const listeners = new Set();
  return {
    get: () => value,
    set: (next) => {
      value = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const store = createStore();`;

const tearScenario = (read: string) => `${STORE_CODE}

function Cell({ name }) {
  ${read}
  log(name + '=' + value);
  return h('b', null, name + '=' + value + ' ');
}

function App() {
  const [round, setRound] = useState(0);
  expose('transition', () => startTransition(() => setRound((r) => r + 1)));
  expose('storeSet', () => store.set(store.get() + 1));
  return h('p', null,
    h(Cell, { name: 'A', round }),
    h(Cell, { name: 'B', round }),
    h(Cell, { name: 'C', round }));
}`;

export const SCENARIO_TEAR_PLAIN = tearScenario('const value = store.get();   // чтение в рендере, без подписки');
export const SCENARIO_TEAR_SYNC = tearScenario('const value = useSyncExternalStore(store.subscribe, store.get);');

/** Разрыв на монтировании: подписки ещё нет, спасает только проверка в конце рендера. */
const tearMountScenario = (read: string) => `${STORE_CODE}

function Cell({ name }) {
  ${read}
  log(name + '=' + value);
  return h('b', null, name + '=' + value + ' ');
}

function App() {
  const [shown, setShown] = useState(false);
  expose('reveal', () => startTransition(() => setShown(true)));
  expose('storeSet', () => store.set(store.get() + 1));
  return h('p', null, shown
    ? [h(Cell, { key: 'A', name: 'A' }), h(Cell, { key: 'B', name: 'B' }), h(Cell, { key: 'C', name: 'C' })]
    : null);
}`;

export const SCENARIO_TEAR_MOUNT_PLAIN = tearMountScenario('const value = store.get();');
export const SCENARIO_TEAR_MOUNT_SYNC = tearMountScenario('const value = useSyncExternalStore(store.subscribe, store.get);');

const TEAR_ACTIONS = [
  {
    name: 'transition',
    label: 'изменить стор после вызова A',
    interleave: { afterLogs: 1, then: 'storeSet', label: 'store.set(store.get() + 1)' },
  },
  { name: 'storeSet', label: 'store.set вне рендера' },
];

export const DEMO_SCENARIOS: HooksScenario[] = [
  {
    key: 'cells',
    label: 'ячейки одного компонента',
    code: SCENARIO_CELLS,
    actions: [
      { name: 'query', label: 'setQuery: «» ↔ «ш»' },
      { name: 'tick', label: 'увеличить tick на 1' },
      { name: 'ref', label: 'clicks.current += 1' },
      { name: 'same', label: 'setQuery(query)' },
    ],
    note: 'Запрос «ш» оставляет в списке вишню и грушу. При увеличении `tick` в журнале появляется новый вызов `Search`, а записи о фильтрации нет. При записи в `clicks.current` меняется только число внутри ref.',
  },
  {
    key: 'context',
    label: 'контекст мимо memo',
    code: SCENARIO_CONTEXT,
    actions: [
      { name: 'theme', label: 'сменить тему' },
      { name: 'user', label: 'сменить пользователя' },
      { name: 'tick', label: 'App: постороннее состояние' },
    ],
    note: 'При смене темы React пропускает вызов `Toolbar`, но проходит через него к `ThemeLabel` и `LangLabel`. Оба читают `Settings`. Ветка `Sidebar` пропускается целиком.',
  },
  {
    key: 'tear-plain',
    label: 'стор без хука',
    code: SCENARIO_TEAR_PLAIN,
    actions: TEAR_ACTIONS,
    tearCheck: true,
    note: 'Если значение стора изменится с 0 на 1 сразу после вызова A, на экране окажется `A=0 B=1 C=1`. При прямом чтении через `store.get()` React не получает уведомлений об изменении.',
  },
  {
    key: 'tear-sync',
    label: 'стор через useSyncExternalStore',
    code: SCENARIO_TEAR_SYNC,
    actions: TEAR_ACTIONS,
    tearCheck: true,
    note: 'Если стор изменится после вызова A, подписка запустит синхронное обновление. Все три компонента прочитают новое значение до коммита.',
  },
];

/* ──────────────────────── Что сверено с настоящим React ──────────────────────── */

/** Компонент со всеми хуками темы — по одному. Список его ячеек сверяется с файбером React. */
export const HOOK_CELLS_CODE = `const Theme = createContext('светлая');
const store = { get: () => 7, subscribe: () => () => {} };

function Probe() {
  const [count] = useState(0);
  const box = useRef(null);
  const double = useMemo(() => count * 2, [count]);
  const onClick = useCallback(() => count, [count]);
  const theme = useContext(Theme);
  useEffect(() => {}, [count]);
  const seven = useSyncExternalStore(store.subscribe, store.get);
  const [mode] = useReducer((state, action) => action, 'чтение');
  return h('p', null, theme + ' ' + double + ' ' + seven + ' ' + mode);
}

function App() {
  return h(Theme, { value: 'тёмная' }, h(Probe));
}`;

export const HOOK_CELLS = [
  { hook: 'useState', shape: 'очередь', note: '`memoizedState` — значение, `queue` — очередь обновлений и `dispatch`' },
  { hook: 'useRef', shape: '{ current }', note: 'объект, созданный один раз' },
  { hook: 'useMemo', shape: '[значение, deps]', note: 'пара «результат, зависимости»' },
  { hook: 'useCallback', shape: '[значение, deps]', note: 'та же пара, в ней сама функция' },
  { hook: 'useEffect', shape: 'эффект', note: 'объект эффекта: `create`, `deps`, `inst` с очисткой' },
  { hook: 'useSyncExternalStore', shape: 'снимок стора', note: 'снимок, в `queue` — `{ value, getSnapshot }`' },
  { hook: 'useSyncExternalStore', shape: 'эффект', note: 'вторая ячейка того же хука: эффект подписки' },
  { hook: 'useReducer', shape: 'очередь', note: 'то же устройство, что у `useState`' },
];

/**
 * `SCENARIO_CELLS` по шагам — логи дословно одинаковы у React и у мини-версии.
 * Порядок шагов важен: `same` сразу после `tick` вызывает функцию, повторный `same` — уже нет.
 */
export const CELLS_LOG = {
  mount: ['useMemo: фильтрую по «»', 'render Search tick=0', 'effect: query=«»'],
  steps: [
    ['query', ['useMemo: фильтрую по «ш»', 'render Search tick=0', 'effect: query=«ш»']],
    ['tick', ['render Search tick=1']],
    ['ref', []],
    ['same', ['render Search tick=1']],
    ['same', []],
    ['query', ['useMemo: фильтрую по «»', 'render Search tick=1', 'effect: query=«»']],
  ] as Array<[string, string[]]>,
};

/** `SCENARIO_CONTEXT` по шагам — дословно у обоих. */
export const CONTEXT_LOG = {
  mount: ['render App', 'render Toolbar', 'render ThemeLabel', 'render LangLabel', 'render UserBadge', 'render Sidebar'],
  steps: [
    ['theme', ['render App', 'render ThemeLabel', 'render LangLabel']],
    ['user', ['render App', 'render UserBadge']],
    ['tick', ['render App']],
    ['theme', ['render App', 'render ThemeLabel', 'render LangLabel']],
  ] as Array<[string, string[]]>,
};

export const SAME_VALUE_CODE = `function Child() {
  log('render Child');
  return h('i', null, 'ребёнок');
}

function App() {
  const [n, setN] = useState(0);
  log('render App n=' + n);
  expose('set0', () => setN(0));
  expose('set1', () => setN(1));
  return h('p', null, h(Child), String(n));
}`;

/** `setState` тем же значением: ноль, один, ноль — у обоих. Порядок шагов — часть утверждения. */
export const SAME_VALUE_LOG: Array<[string, string[]]> = [
  ['set0', []],
  ['set1', ['render App n=1', 'render Child']],
  ['set1', ['render App n=1']],
  ['set1', []],
  ['set0', ['render App n=0', 'render Child']],
  ['set0', ['render App n=0']],
  ['set0', []],
];

export const REDUCER_SAME_CODE = `function Child() {
  log('render Child');
  return h('i', null, 'ребёнок');
}

function App() {
  const [mode, dispatch] = useReducer((state, action) => action, 'чтение');
  log('render App ' + mode);
  expose('edit', () => dispatch('правка'));
  return h('p', null, h(Child), mode);
}`;

/** `dispatch` к тому же состоянию: функция вызывается каждый раз, ребёнок — только в первый. */
export const REDUCER_SAME_LOG: Array<[string, string[]]> = [
  ['edit', ['render App правка', 'render Child']],
  ['edit', ['render App правка']],
  ['edit', ['render App правка']],
];

/**
 * Экраны после каждого коммита, когда стор меняется между двумя кусками перехода.
 * `plain` — дословно у обоих. `sync` — у React: срочный рендер и затем сам переход, два
 * коммита; у мини-версии коммит один, последний (намеренное отличие, закреплено тестом).
 */
export const TEAR_UPDATE_SCREENS = {
  plain: ['<p><b>A=0 </b><b>B=1 </b><b>C=1 </b></p>'],
  sync: ['<p><b>A=1 </b><b>B=1 </b><b>C=1 </b></p>', '<p><b>A=1 </b><b>B=1 </b><b>C=1 </b></p>'],
};

/** То же на монтировании: подписки ещё нет. Логи и экраны дословно у обоих. */
export const TEAR_MOUNT_LOG = {
  plain: {
    logs: ['A=0', 'B=1', 'C=1'],
    screens: ['<p><b>A=0 </b><b>B=1 </b><b>C=1 </b></p>'],
  },
  sync: {
    logs: ['A=0', 'B=1', 'C=1', 'A=1', 'B=1', 'C=1'],
    screens: ['<p><b>A=1 </b><b>B=1 </b><b>C=1 </b></p>'],
  },
};

export const MEMO_TEXT_CODE = `const Label = memo(function Label({ children }) {
  log('render Label');
  return h('b', null, children);
});

function App() {
  const [n, setN] = useState(0);
  log('render App');
  expose('bump', () => setN((x) => x + 1));
  return h('p', null, h(Label, null, 'текст'), String(n));
}`;

export const UNCACHED_SNAPSHOT_CODE = `const store = { subscribe: () => () => {}, get: () => ({ value: 1 }) };

function App() {
  const snapshot = useSyncExternalStore(store.subscribe, store.get);   // новый объект на каждый вызов
  return h('p', null, String(snapshot.value));
}`;

/** `useContext` под условием: ячейки нет — список не сдвигается. */
export const COND_CONTEXT_CODE = `const Theme = createContext('светлая');

function App() {
  const [on, setOn] = useState(false);
  expose('on', () => setOn(true));
  const theme = on ? useContext(Theme) : '—';   // так писать нельзя — но что именно сломается?
  const [mark] = useState('!');
  return h('p', null, theme + mark);
}`;

/** Зависимости сравниваются через `Object.is`: `NaN` равен себе, новый объект — нет. */
export const DEPS_IS_CODE = `function App() {
  const [n, setN] = useState(0);
  useMemo(() => log('NaN: пересчёт'), [NaN]);
  useMemo(() => log('объект: пересчёт'), [{ id: 1 }]);
  useMemo(() => log('без массива: пересчёт'));
  expose('bump', () => setN((x) => x + 1));
  return h('p', null, String(n));
}`;

export const DEPS_IS_LOG = ['объект: пересчёт', 'без массива: пересчёт'];

/* ─────────────────────────── Демо по разделам ─────────────────────────── */

const pick = (...keys: string[]) => DEMO_SCENARIOS.filter((scenario) => keys.includes(scenario.key));

/** Каждое демо стоит в том разделе, который объясняет его механизм. */
export const DEMO_CELLS = pick('cells');
export const DEMO_CONTEXT = pick('context');
export const DEMO_TEAR = pick('tear-plain', 'tear-sync');

/* ────────────────────────────── Логи для страницы ────────────────────────────── */

/** Лог шагов строкой: `имя → вывод` или «ничего». Собирается из проверенных тестом массивов. */
const trace = (steps: Array<[string, string[]]>) =>
  steps.map(([name, logs]) => `${name.padEnd(6)} → ${logs.length ? logs.join(' · ') : 'функция не вызвана'}`).join('\n');

export const SAME_VALUE_TRACE = trace(SAME_VALUE_LOG);
export const REDUCER_SAME_TRACE = trace(REDUCER_SAME_LOG);
export const DEPS_IS_TRACE = `bump   → ${DEPS_IS_LOG.join(' · ')}`;
export const TEAR_MOUNT_TRACE = [
  `без хука:  рендер ${TEAR_MOUNT_LOG.plain.logs.join(' ')}  →  ${TEAR_MOUNT_LOG.plain.screens.join('  ')}`,
  `с хуком:   рендер ${TEAR_MOUNT_LOG.sync.logs.join(' ')}  →  ${TEAR_MOUNT_LOG.sync.screens.join('  ')}`,
].join('\n');

/** Таблица ячеек `Probe` — строки `HOOK_CELLS`, та же форма, что сверяет тест. */
export const HOOK_CELLS_TABLE = {
  head: ['#', 'вызов', 'что лежит в ячейке'],
  rows: HOOK_CELLS.map((row, i) => [String(i), `\`${row.hook}\``, row.note]),
};

/* ─────────────────────────────────── Зачин ─────────────────────────────────── */

export const GLOSSARY: GlossaryTerm[] = [
  {
    k: 'ячейка хука',
    d: 'Запись в связном списке на файбере компонента. В зависимости от хука она хранит состояние, ссылку или результат вычисления. Поле `fiber.memoizedState` указывает на первую ячейку, `next` — на следующую.',
  },
  {
    k: 'диспетчер',
    d: 'Набор реализаций хуков. Например, когда приложение вызывает `useState`, диспетчер определяет, создать ячейку или прочитать уже существующую.',
  },
  {
    k: '`lanes` и `childLanes`',
    d: 'Битовые метки обновлений по приоритетам. Поле `lanes` описывает работу самого файбера, `childLanes` — работу его потомков.',
  },
  {
    k: 'bailout',
    d: 'Возможность использовать прежний результат компонента. Если у потомков есть свои обновления, React продолжает обход ветви.',
  },
  {
    k: 'eager state',
    d: 'Состояние, вычисленное ещё при вызове `setState`. Если оно совпало с текущим по `Object.is`, React может пропустить обновление.',
  },
  {
    k: 'внешний стор',
    d: 'Источник данных вне React. Например, хранилище Redux. Чтобы узнать об изменениях, компоненту нужна подписка.',
  },
  {
    k: 'разрыв (tearing)',
    d: 'На одном экране видны значения из разных версий одного источника. Например, один компонент прочитал стор до паузы в рендере, а другой — после того, как стор обновился.',
  },
];

export const PREREQ_NOTE =
  'Тема отвечает на вопрос «каким кодом это получается», а не «как это выглядит снаружи». Что такое файбер и почему хуки нельзя вызывать под условием, когда React пропускает компонент и зачем переходу нарезанный рендер — всё это здесь считается известным.';

export const PREREQ: Prereq[] = [
  {
    t: 'Хуки — ячейки по номеру вызова',
    d: 'Хук не знает своего имени и находит своё состояние по порядку вызова. Там же — очередь `setState` и почему `setN(n + 1)` три раза даёт единицу. Здесь та же идея доведена до связного списка React.',
    href: '/frameworks/react-internals/#s5',
    hrefLabel: 'React изнутри: свой рендерер и хуки · Хуки',
    tone: 'info' as const,
  },
  {
    t: 'Файбер, два буфера и коммит',
    d: '`alternate`, дерево в работе и текущее дерево, render-фаза, которую можно выбросить, и коммит, который прервать нельзя. Ранний выход `setState` решается как раз по двум буферам.',
    href: '/frameworks/react-internals/#s3',
    hrefLabel: 'React изнутри: свой рендерер и хуки · Две фазы',
    tone: 'ok' as const,
  },
  {
    t: 'Когда React пропускает компонент',
    d: 'Три условия bailout, что меняет `memo` и почему контекст идёт мимо него — снаружи, на счётчиках вызовов. Здесь то же самое видно изнутри `beginWork`.',
    href: '/frameworks/react-rerender/#s2',
    hrefLabel: 'Ре-рендеринг в React · Дерево',
    tone: 'warn' as const,
  },
  {
    t: 'Переход режет рендер на куски',
    d: '`startTransition` помечает обновление несрочной полосой, и такой рендер отдаёт поток между файберами. Разрыв стора появляется ровно в этих промежутках.',
    href: '/frameworks/react-concurrent-internals/#s4',
    hrefLabel: 'React изнутри: конкурентность и lanes · Переходы',
    tone: 'err' as const,
  },
];

/* ─────────────────────────────── «На пальцах» ─────────────────────────────── */

export const PLAIN_CHILD_LANES =
  'Узел компонента во внутреннем дереве React называют файбером. После смены запроса у файбера `Search` поле `lanes` отмечает собственное обновление. У его предков поле `childLanes` отмечает работу ниже. По этим отметкам React доходит до `Search`, даже если родителям достаточно прежнего результата.';


export const PLAIN_PROVIDER_STACK =
  'Представьте приложение со светлой темой и тёмной панелью настроек. При входе в панель React запоминает светлую тему и устанавливает тёмную. При выходе возвращает светлую, и следующий компонент за пределами панели снова читает её.';


/* ──────────────────────────────── Пояснения ──────────────────────────────── */

/** Раздел «Каркас». */
export const SKELETON_NOTE =
  'В демо «экран» — это разметка, полученная из дерева файберов после коммита. Как рендерер применяет изменения к узлам, показано в [«React изнутри: свой рендерер и хуки»](/frameworks/react-internals/#s3).';

export const LANES_NOTE =
  'У мини-версии две полосы: для синхронных обновлений и для переходов. Выбор приоритета в React разобран в [«React изнутри: конкурентность и lanes»](/frameworks/react-concurrent-internals/#s1).';

/** Раздел «Диспетчер». */
export const DISPATCHER_REACT_NOTE =
  'В продакшен-сборке React 19.3 четыре диспетчера. Помимо монтирования и обновления есть `HooksDispatcherOnRerender`: если компонент обновил своё состояние во время рендера, React может вызвать его повторно до 25 раз. Вне рендера действует `ContextOnlyDispatcher`. Обычные хуки, в том числе `useState`, сообщают об ошибке `Invalid hook call`. У `use` и `readContext` свои проверки.';

export const CELLS_NOTE =
  'Число вызовов хуков не всегда совпадает с числом ячеек. `useContext` оставляет запись в `fiber.dependencies`. А `useSyncExternalStore` в React 19.3 занимает две ячейки: одну для снимка и одну для эффекта подписки.';

/** Раздел «useRef, useMemo, useCallback». */
export const MEMO_NOTE =
  'При прежних зависимостях `useMemo` возвращает сохранённый результат, а `useCallback` — сохранённую функцию. Если передать в `useCallback` стрелочную функцию, при каждом вызове компонента создаётся новая функция, но хук может вернуть предыдущую. [«Ре-рендеринг в React», раздел «Мемоизация»](/frameworks/react-rerender/#s5).';

export const DEPS_NOTE =
  'Два значения `NaN` равны по `Object.is`, поэтому зависимость `[NaN]` остаётся прежней. Литерал `{ id: 1 }` при каждом вызове создаёт новый объект, и `useMemo` пересчитывает результат. Без массива зависимостей вычисление тоже выполняется при каждом рендере.';

export const REF_NOTE =
  'При монтировании `useRef` создаёт объект `{ current }`, а при следующих вызовах возвращает ту же ссылку. Поэтому `clicks.current += 1` меняет число внутри объекта, не запуская рендер.';

/** Раздел «useReducer и useState». */
export const EAGER_NOTE =
  'Перед вычислением `setState` проверяет `lanes` у файбера и его пары (`alternate`), если она уже создана. Только когда оба свободны от работы, можно сравнить новое значение с `lastRenderedState` и сразу пропустить рендер.';

export const REDUCER_NOTE =
  'В React 19.3 `dispatch` из `useReducer` ставит действие в очередь. Редьюсер может измениться между рендерами, поэтому результат вычисляется при вызове компонента. В примере первый `edit` меняет режим. После следующих нажатий `App` вызывается, видит прежнее состояние и пропускает `Child`.';


export const QUEUE_LINK =
  'Учебный рендерер за один проход обрабатывает весь массив обновлений. В React у каждой записи есть полоса приоритета. Обновления других приоритетов могут остаться в очереди до следующего рендера. [«React изнутри: конкурентность и lanes», раздел «Переходы»](/frameworks/react-concurrent-internals/#s4).';

/** Раздел «Контекст». */
export const CONTEXT_NOTE =
  'Смену темы замечают оба читателя `Settings`. Даже `LangLabel`, который берёт только `lang`, получает новый объект настроек. При смене пользователя обновляется `UserBadge`: он читает отдельный контекст `User`. Обновление счётчика `tick` вызывает только `App`.';


export const NO_MEMO_NOTE =
  'Здесь `useMemo` сохраняет ссылку на настройки при прежней теме. Если создавать `{ theme, lang }` заново при каждом рендере, сравнение `Object.is` в учебной `updateProvider` обнаружит новое значение даже при изменении одного `tick`. Оба читателя `Settings` обновятся.';

export const COND_CONTEXT_NOTE =
  'В этом примере условный вызов `useContext` не сдвигает ячейку `mark`, но нарушает правила хуков. Отладочная сборка React сравнивает порядок вызовов и предупреждает, если он изменился. Для чтения контекста внутри условия в React 19 есть `use(Theme)`.';

/**
 * Повторный setState по шагам. Автор курса (2026-09-29): трудное не сокращать, а объяснять
 * подробно. `EAGER_NOTE` объяснял результат одним абзацем; здесь каждый клик из `SAME_VALUE_LOG`
 * пройден с состоянием двух буферов. Число вызовов — литерал `SAME_VALUE_LOG`, сверенный тестом
 * с React 19.3; механика «рендер снимает пометку только с буфера, который строит» — из кода рендерера.
 */

export const EAGER_SCENE_STEPS: { k: string; what: string }[] = [
  {
    k: '`set0` при `n = 0`',
    what: 'Текущее и новое состояния равны `0`. Проверки в `setState` достаточно. Ни `App`, ни `Child` не вызываются.',
  },
  {
    k: 'первый `set1`',
    what: 'Состояние меняется с `0` на `1`. React вызывает `App` и `Child`. Рабочий файбер теряет отметку и при коммите становится текущим. На прежнем файбере отметка остаётся.',
  },
  {
    k: 'второй `set1`',
    what: 'На запасном файбере ещё есть отметка. Поэтому React пропускает предварительное сравнение и вызывает `App`. Обработка очереди даёт прежнюю единицу, поэтому `Child` можно пропустить. За этот рендер оставшаяся отметка снимается.',
  },
  {
    k: 'третий `set1`',
    what: 'Теперь `setState` может сразу сравнить `1` с `1`. Рендер не требуется.',
  },
];

/** Раздел «Внешний стор». */

export const STORE_NOTE =
  'Подписка сообщает об изменениях стора между рендерами и во время пауз. Если новый снимок отличается по `Object.is`, обработчик планирует синхронное обновление. Перед коммитом прерываемого рендера есть ещё одна проверка: `isRenderConsistentWithExternalStores` сверяет прочитанные снимки с текущими. Она защищает и компоненты, которые ещё не подписались.';

export const EFFECT_LINK =
  'Ячейка эффекта хранит зависимости и ссылку на `inst` с функцией отписки. Когда React вызывает эту функцию, объясняет раздел [«Когда запускаются эффекты» темы «React изнутри: свой рендерер и хуки»](/frameworks/react-internals/#s7).';

export const UNCACHED_NOTE =
  'Пока данные прежние, два вызова `getSnapshot` должны дать одинаковый результат по `Object.is`. В примере каждый вызов возвращает новый объект. React обнаруживает изменение и снова запускает обновление, пока не сообщит `Maximum update depth exceeded`. В отладочной сборке раньше появляется подсказка `The result of getSnapshot should be cached`.';

/** Раздел «Против React». */
export const DIFF = {
  head: ['что', 'мини-версия', 'React 19.3'],
  rows: [
    [
      'Список хуков',
      'связный список ячеек на файбере',
      'связный список с началом в `fiber.memoizedState`',
    ],
    [
      'Хук вне рендера',
      '`dispatcher = null` — бросает `resolveDispatcher`',
      '`ContextOnlyDispatcher`: каждый хук, кроме `use` и `readContext`, — заглушка, бросающая `Invalid hook call`',
    ],
    [
      '`setState` в теле компонента',
      'нет',
      '`HooksDispatcherOnRerender`: функция вызывается снова, не больше 25 раз подряд',
    ],
    [
      'Очередь обновлений',
      'за один рендер обрабатывается весь массив',
      'кольцевая очередь. Обновления, пропущенные из-за приоритета, учитываются при следующем подходящем рендере — [«Переходы»](/frameworks/react-concurrent-internals/#s4)',
    ],
    [
      'Распространение контекста',
      'при смене значения провайдер сразу обходит поддерево и отмечает читателей',
      'перед пропуском ветви React проверяет, не изменились ли провайдеры выше по дереву (`propagateParentContextChanges`)',
    ],
    [
      'Проверка стора в конце рендера',
      'список `storeChecks`, собранный в этом рендере',
      'обход дерева по флагу на файберах, снимки лежат в `updateQueue.stores`',
    ],
    [
      'Срочное обновление во время перехода',
      'рендерится вместе с переходом — один коммит',
      'отдельно: сначала срочное, потом переход — два коммита',
    ],
    [
      '`memo` над текстовыми детьми',
      'не пропускает: текст завёрнут в элемент, массив детей новый',
      'пропускает: текст — строка, `Object.is` даёт `true`',
    ],
    [
      'Бесконечный цикл обновлений',
      'предохранитель очередей демо',
      'счётчик вложенных обновлений: `Maximum update depth exceeded`',
    ],
  ],
};


/* ─────────────────────────────── Тонкие места ─────────────────────────────── */

export const PITFALLS: Pitfall[] = [
  {
    n: '01',
    t: 'Новый объект в `value` обновляет читателей контекста',
    d: 'В мини-версии `updateProvider` сравнивает значение через `Object.is`; в React 19.3 сравнение при ленивом распространении выполняет `propagateParentContextChanges`. Если каждый раз создавать объект заново, ссылка изменится даже при прежних значениях полей.',
    lang: 'jsx',
    code: `// каждый рендер App — новый объект, все читатели Settings вызваны
<Settings value={{ theme, lang }}>

// та же ссылка, пока theme и lang прежние
const settings = useMemo(() => ({ theme, lang }), [theme, lang]);
<Settings value={settings}>`,
    tone: 'err',
  },
  {
    n: '02',
    t: 'Фильтрация внутри `getSnapshot`',
    d: 'Даже при прежних элементах `filter` возвращает новый массив. Если стор заменяет `items` только при изменении данных, снимком может служить сам массив. Отфильтровать его можно уже в компоненте.',
    code: `// бесконечный цикл: каждый вызов — новый массив
useSyncExternalStore(store.subscribe, () => store.items.filter(isDone));

// снимок — сам массив стора; фильтр — в рендере или в useMemo
const items = useSyncExternalStore(store.subscribe, () => store.items);
const done = useMemo(() => items.filter(isDone), [items]);`,
    tone: 'err',
  },
];

/* ─────────────────────────────── Источники ─────────────────────────────── */

export const SOURCES: Source[] = [
  {
    title: 'ReactFiberHooks.js — исходники React',
    href: 'https://github.com/facebook/react/blob/main/packages/react-reconciler/src/ReactFiberHooks.js',
    what: 'Диспетчеры, ячейки и очереди хуков: `renderWithHooks`, `mountWorkInProgressHook`, `updateWorkInProgressHook`, `areHookInputsEqual`, `dispatchSetState` с eager state, `mountSyncExternalStore` и `forceStoreRerender`.',
  },
  {
    title: 'ReactFiberNewContext.js — исходники React',
    href: 'https://github.com/facebook/react/blob/main/packages/react-reconciler/src/ReactFiberNewContext.js',
    what: '`pushProvider` и `popProvider`, `readContext` с записью в `dependencies`, ленивое распространение — `propagateParentContextChanges`.',
  },
  {
    title: 'ReactFiberBeginWork.js — исходники React',
    href: 'https://github.com/facebook/react/blob/main/packages/react-reconciler/src/ReactFiberBeginWork.js',
    what: '`beginWork`, `bailoutOnAlreadyFinishedWork`, `updateMemoComponent` и `didReceiveUpdate` — где решается, вызывать ли функцию компонента.',
  },
  {
    title: 'useState — react.dev',
    href: 'https://react.dev/reference/react/useState',
    what: 'Документация прямо оговаривает: при том же значении React пропустит детей, но «в некоторых случаях может понадобиться вызвать ваш компонент». Условие этих случаев — два буфера — в документации не названо.',
  },
  {
    title: 'useSyncExternalStore — react.dev',
    href: 'https://react.dev/reference/react/useSyncExternalStore',
    what: 'Контракт `subscribe` и `getSnapshot`, требование кешировать снимок, `getServerSnapshot` для серверного рендера.',
  },
  {
    title: 'What is tearing? — React 18 Working Group',
    href: 'https://github.com/reactwg/react-18/discussions/69',
    what: 'Объяснение разрыва от команды React: почему он появился вместе с конкурентным рендером и почему внешним сторам понадобился отдельный хук.',
  },
];

export const RELATED =
  'Смежное на сайте: [React изнутри: свой рендерер и хуки](/frameworks/react-internals/) — как построить дерево файберов и применить изменения. [Ре-рендеринг в React](/frameworks/react-rerender/) — когда React вызывает компоненты и меняет DOM. [React изнутри: конкурентность и lanes](/frameworks/react-concurrent-internals/) — как приоритет обновления влияет на очередь.';


/** Уточнение 2026-11-12: updateProvider назван учебной функцией; сравнение value в установленном React сверяется в propagateParentContextChanges: react-hooks-internals.test.ts. */

/** Причинная схема; это объяснение механизма, не журнал исполнения. */
export const MECHANISM_DIAGRAM: ConceptDiagramData = {
  "id": "react-hooks-internals-mechanism",
  "title": "Какие компоненты обновятся при смене темы",
  "description": "Изменилось значение Settings, которое читают ThemeLabel и LangLabel. Оба компонента находятся внутри memo(Toolbar).",
  "width": 820,
  "height": 570,
  "nodes": [
    {
      "id": "0",
      "x": 20,
      "y": 20,
      "width": 360,
      "height": 210,
      "label": "Новое значение Settings",
      "detail": "Провайдер получает новый объект настроек. В нём изменилась тема, язык остался прежним.",
      "tone": "info"
    },
    {
      "id": "1",
      "x": 440,
      "y": 20,
      "width": 360,
      "height": 210,
      "label": "memo(Toolbar)",
      "detail": "Пропсы прежние. React пропускает вызов Toolbar и продолжает обход его потомков.",
      "tone": "neutral"
    },
    {
      "id": "2",
      "x": 20,
      "y": 340,
      "width": 360,
      "height": 210,
      "label": "Другой контекст: UserBadge",
      "detail": "UserBadge читает User. При смене темы значение User осталось прежним.",
      "tone": "warn"
    },
    {
      "id": "3",
      "x": 440,
      "y": 340,
      "width": 360,
      "height": 210,
      "label": "Читатели Settings",
      "detail": "ThemeLabel и LangLabel вызываются снова. Оба подписаны на весь объект настроек.",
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
    }
  ]
};
