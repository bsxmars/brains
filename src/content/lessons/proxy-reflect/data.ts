import type { ConceptDiagramData } from '@/shared/ui/concept-diagram';
import type { GlossaryTerm, Pitfall, Prereq, Source } from '@/entities/lesson';
import type { CostBar, ProxyOp } from '@/widgets/proxy-traps/model/types';
import type { Snippet } from '@/widgets/snippet-lab/model/types';

/**
 * Данные темы «Proxy и Reflect: перехват операций над объектом».
 *
 * Редакторский проход: Reflect вызывает метод переданного объекта, а не отключает Proxy;
 * set преобразует ответ в boolean и не откатывает побочные эффекты. Это и новые вводный
 * пример, freeze и revocable проверяются proxy-reflect.test.ts. Там же проверяются
 * пересчёт суммы через геттер, проверка количества и копирование при первой записи.
 *
 * Тема написана 2026-10-02 выносом раздела «Proxy и Reflect» (`#s9`) из «Объектной модели»:
 * весь его материал переехал сюда без потерь — `PROXY_OPS`, `RECEIVER_*`, `SET_BOOL_*`,
 * `INVARIANT_ROWS`, `PROXY_COST*`, `PROXY_POLYFILL_NOTE`, `REFLECT_*`, `MEMBRANE_*`, источник
 * «ECMA-262 · 10.5», листинг песочницы «потерянный receiver». Проверки переехали вместе с ними
 * из `tests/unit/object-model.test.ts` в `tests/unit/proxy-reflect.test.ts`. В «Объектной модели»
 * на месте раздела остались два абзаца и ссылка сюда; якорь `#s9` там сохранён.
 *
 * ── Стенд ─────────────────────────────────────────────────────────────────────────────────
 * Node **24.11.0** (V8 13.6), Chromium **153.0.8010.12** (Playwright 1.63).
 * Примеры с корзиной и заказом проверены в Node 26.8.2.
 *
 *   — журнал ловушек: handler из `TRACE_CODE` (тринадцать ловушек, каждая пишет имя
 *     и делегирует в `Reflect`) над `{ x: 1 }` и над функцией — по нему собраны `TRAP_ROWS`
 *     и `PROXY_OPS`; тест прогоняет каждую операцию заново;
 *   — Chromium 153 на `http://localhost:4810/`: `structuredClone(proxy)`, `port.postMessage`,
 *     `window.postMessage` и `IDBObjectStore.put` с прокси бросают `DOMException`
 *     `DataCloneError`, `code` 25, текст «#<Object> could not be cloned». Вызов метода класса
 *     с `#`-полем через прокси — `TypeError` с тем же текстом, что в Node. Это снято **только
 *     стендом**: тест браузер не поднимает, в Node он проверяет `structuredClone`
 *     и `MessagePort.postMessage`;
 *   — `PROXY_COST` переехал из «Объектной модели» как есть: замер Node 26.8.2, V8 14.6,
 *     Apple M1 (там же история перемеров). Новых таймерных замеров тема не делала;
 *     отношение «прокси дороже в разы» сторожит `tests/unit/cost-invariants.test.ts`.
 *
 * Номера шагов алгоритма клонирования в HTML — по тексту
 * спецификации (раздел StructuredSerializeInternal), не по исходникам браузера.
 */

// ─── Зачин ─────────────────────────────────────────────────────────────────────────────────

export const PLAIN_PROXY =
  'Прокси — как секретарь у двери кабинета. Любая просьба к хозяину — «покажи», «положи», «есть ли у тебя» — идёт через секретаря. Он может записать её в журнал, отказать или ответить сам. `Reflect` позволяет выполнить операцию у указанного объекта: секретарь может передать просьбу хозяину, сохранив её получателя.';

export const GLOSSARY: GlossaryTerm[] = [
  {
    k: 'target и handler',
    d: '`new Proxy(target, handler)` берёт два объекта. **target** (цель) — объект, который прокси представляет. **handler** — объект с функциями-перехватчиками. Сам прокси — третий, новый объект.',
  },
  {
    k: 'внутренний метод',
    d: 'Операция, которую движок выполняет над объектом: прочитать свойство (`[[Get]]`), записать (`[[Set]]`), перечислить ключи (`[[OwnPropertyKeys]]`) и так далее. Из кода по имени её не вызвать — их вызывают точка, `in`, `delete`, `Object.keys` и прочий синтаксис.',
  },
  {
    k: 'ловушка (trap)',
    d: 'Функция в handler’е, которую движок зовёт **вместо** внутреннего метода прокси: `get` вместо `[[Get]]`, `has` вместо `[[HasProperty]]`. Ловушек тринадцать — по одной на внутренний метод. Нет ловушки — операция уходит прямо в target.',
  },
  {
    k: '`Reflect`',
    d: 'Встроенный объект с тринадцатью функциями — по одной на каждый внутренний метод, с теми же именами, что у ловушек. `Reflect.get(t, k, r)` вызывает чтение у `t` с получателем `r`; если `t` — прокси, его ловушка тоже сработает.',
  },
  {
    k: 'receiver',
    d: 'Объект, от имени которого идёт чтение или запись: обычно сам прокси или объект, у которого прокси стоит прототипом. Именно он станет `this` в геттере и сеттере.',
  },
  {
    k: 'инвариант',
    d: 'Правило, которое движок проверяет после ловушки: ответ не должен противоречить target. Ловушка, которая врёт про замороженное свойство, получает `TypeError`.',
  },
  {
    k: 'внутренний слот',
    d: 'Скрытые данные самого объекта, не обычное свойство: `[[MapData]]` у `Map`, `[[DateValue]]` у `Date`. Приватные `#`-поля учитываются отдельно и тоже не являются обычными свойствами. Такие данные не передаются от цели к прокси.',
  },
];

export const PREREQ_NOTE =
  'Прокси подменяет операции, которые уже разобраны в «Объектной модели». Без них непонятно, что именно перехватывается.';

export const PREREQ: Prereq[] = [
  {
    t: 'Прототипы и чтение `[[Get]]`, запись `[[Set]]`',
    d: 'Чтение `obj.x` ищет ключ по цепочке прототипов, а запись ищет в цепочке причину **не** создавать свойство. Обе операции — внутренние методы, и обе передают по цепочке получателя: от его имени вызовется найденный геттер. Цепочка как таковая — в [«Объектной модели», раздел «Прототипы»](/js/object-model/#s2).',
    href: '/js/object-model/#s1',
    hrefLabel: '«Объектная модель», раздел «Модель»',
    tone: 'info',
  },
  {
    t: 'Дескрипторы и замки',
    d: 'У свойства есть флаги `writable`, `enumerable`, `configurable`; `Object.freeze` снимает `writable` и `configurable` у всех ключей и запрещает новые. На этих флагах стоят инварианты прокси: что target запретил, того ловушка не скроет.',
    href: '/js/object-model/#s5',
    hrefLabel: '«Объектная модель», раздел «Дескрипторы»',
    tone: 'warn',
  },
  {
    t: '`#`-поля живут в слоте, а не в свойстве',
    d: 'Приватное поле записано в сам объект, который создал конструктор, и доступ к нему проверяет именно этот объект. Ни одна операция над ключами его не видит.',
    href: '/js/object-model/#s4',
    hrefLabel: '«Объектная модель», раздел «Классы»',
    tone: 'warn',
  },
  {
    t: 'Что такое структурное клонирование',
    d: '`structuredClone`, `postMessage` и IndexedDB копируют данные одним алгоритмом. Он берёт не всё: функции, DOM-узлы, прототипы и приватные поля не переживают копирования.',
    href: '/js/serialization/#s4',
    hrefLabel: '«Копирование и сериализация», раздел «Structured clone по шагам»',
    tone: 'err',
  },
];

// ─── Раздел 1 · ловушка и Reflect ──────────────────────────────────────────────────────────

/** Простое чтение до универсального handler с тринадцатью ловушками. */
export const PROXY_READ_CODE = `const target = { name: 'Аня', age: 29 };
const log = [];
const p = new Proxy(target, {
  get(target, key, receiver) {
    log.push('get ' + String(key));
    return Reflect.get(target, key, receiver);
  },
});

p.name; // 'Аня'
log;    // ['get name']`;

export const PROXY_INTRO_NOTE =
  '`Object.defineProperty` вешает геттер на конкретный ключ и ничего не знает о ключах, которые появятся потом. Прокси стоит перед объектом целиком и перехватывает саму операцию: чтение любого ключа, даже несуществующего, `in`, `delete`, перебор ключей. Так можно заметить и чтение ещё не существующего свойства, и появление нового ключа.';

/**
 * Handler, на котором сняты все журналы темы, — настоящий, а не эскиз.
 *
 * ⚠️ В «Объектной модели» здесь стоял листинг с двумя ловушками и комментарием «и так все
 * тринадцать» — исполнить его было нельзя. Теперь handler собирается циклом по `Reflect`:
 * у него ровно тринадцать функций с именами ловушек (тест сверяет и число, и имена).
 * Эту строку исполняет демо-пульт (`widgets/proxy-traps/model/run.ts`) и тест.
 */
export const TRACE_CODE = `function trace(target) {
  const log = [];
  const handler = {};
  // у Reflect ровно тринадцать функций — по одной на ловушку
  for (const name of Object.getOwnPropertyNames(Reflect)) {
    handler[name] = (...args) => {
      log.push(name);                // отметиться в журнале
      return Reflect[name](...args); // и сделать то, что сделал бы движок
    };
  }
  return { p: new Proxy(target, handler), log };
}

const { p, log } = trace({ name: 'Аня', age: 29 });
p.name;    // 'Аня'
log;       // ['get']`;

export const PROXY_HANDLER_NOTE =
  'Ловушка — функция в handler’е, которую движок зовёт **вместо** внутреннего метода. Она не наблюдает за операцией со стороны, как обработчик события, а выполняет её: что ловушка вернула, то и стало результатом. `Reflect` вызывает внутренний метод переданного target; receiver при этом сохраняется. Так ловушка перехватывает операцию, не отменяя её.';

/**
 * `Reflect` — вторая половина пары. Перенесено из «Объектной модели» (там стояло отдельным
 * подразделом); правка одна — карточка про `new.target` ссылается на тему по адресу.
 */
export const REFLECT_PAIRS = [
  {
    k: 'тринадцать и тринадцать',
    d: 'У `Reflect` ровно столько же функций, сколько у прокси ловушек, и имена совпадают один в один. Так задумано: `Reflect.X` вызывает соответствующий внутренний метод переданного объекта. Поэтому ловушка, которая «ничего не меняет», пишется механически: `get: (t, k, r) => Reflect.get(t, k, r)`.',
  },
  {
    k: 'успех или отказ',
    d: '`Reflect.set` и `Reflect.defineProperty` отдают `boolean`, а `Object.defineProperty` при отказе бросает. Обычный отказ этих операций можно получить как false, не превращая его в исключение. Ловушке `set` удобно вернуть этот признак успеха; `Reflect.set` отдаёт его сам. Исключения из геттера, другой ловушки или нарушения инварианта при этом не подавляются.',
  },
  {
    k: 'receiver третьим аргументом',
    d: 'Третий аргумент `Reflect.get(target, key, receiver)` задаёт, **для какого получателя** идёт чтение. Без него геттер, найденный в прототипе, получит в `this` цель, а не исходный объект. Это самая частая ошибка с прокси, она разобрана в разделе [«Receiver и ответ set»](#s3).',
  },
  {
    k: '`Reflect.ownKeys` — это `[[OwnPropertyKeys]]`',
    d: 'Это прямой вызов внутреннего метода, а не склейка `getOwnPropertyNames` с `getOwnPropertySymbols`. Поэтому он единственный отвечает на вопрос «какие ключи есть у объекта» полностью: строки, символы и неперечисляемые сразу.',
  },
  {
    k: '`Reflect.construct` и `new.target`',
    d: 'Единственный способ вызвать конструктор, подставив `new.target` отличным от него самого. Прототип нового объекта берётся из `new.target.prototype` (шаги `new` — в [«Объектной модели», раздел «Модель»](/js/object-model/#s1)), значит через `Reflect.construct` можно создать экземпляр одного класса с прототипом другого.',
  },
  {
    k: 'не функция и не конструктор',
    d: '`Reflect` нельзя вызвать и нельзя применить с `new`: у него нет ни `[[Call]]`, ни `[[Construct]]`. Это пространство имён, как `Math`. Отдельная польза у `Reflect.apply`: он работает, даже если у функции переопределён `apply`.',
  },
];

export const REFLECT_NOTE =
  '`Reflect.get(target, key, receiver)` читает свойство у цели и сохраняет исходного получателя. Если передать вместо target сам прокси, снова сработает его ловушка: `Reflect` не отключает перехват. Поэтому внутри `get` передают цель, а не `p`. Если цель тоже прокси, операция пройдёт и через его ловушки.';

// ─── Раздел 2 · тринадцать ловушек ─────────────────────────────────────────────────────────

/**
 * Тринадцать ловушек и операции, которые их вызывают.
 *
 * Ни одна клетка не набрана по памяти: тест (блок «тринадцать ловушек») исполняет каждую
 * операцию из `ops` над прокси `trace(...)` и требует, чтобы ловушка `trap` была в журнале.
 * `fn: true` — цель функция (ловушки `apply` и `construct` бывают только у таких прокси).
 * Операция записана так, как её исполняет тест: телом функции от `p`.
 */
export interface TrapRow {
  trap: string;
  method: string;
  ops: string[];
  fn?: boolean;
  note: string;
}

export const TRAP_ROWS: TrapRow[] = [
  {
    trap: 'get',
    method: '[[Get]]',
    ops: ['p.x', "p['x']", 'Object.create(p).x', '`${p}`'],
    note: 'Любое чтение, в том числе через наследника: у `Object.create(p)` нет своего `x`, поиск уходит в прототип — в прокси. Шаблонная строка читает `Symbol.toPrimitive`, `toString` и `Symbol.toStringTag` — три вызова `get`.',
  },
  {
    trap: 'set',
    method: '[[Set]]',
    ops: ['p.x = 2', 'p.x++', 'Object.create(p).y = 1'],
    note: '`p.x++` — это `get`, затем `set`. Запись в наследника тоже приходит в прокси: присваивание ищет в цепочке, нет ли там сеттера или запрета.',
  },
  {
    trap: 'has',
    method: '[[HasProperty]]',
    ops: ["'x' in p", "Reflect.has(p, 'x')", "'x' in Object.create(p)"],
    note: 'Оператор `in` и всё, что спрашивает «есть ли ключ в цепочке». `Object.hasOwn` сюда не приходит: он спрашивает про собственное свойство.',
  },
  {
    trap: 'deleteProperty',
    method: '[[Delete]]',
    ops: ['delete p.x', "Reflect.deleteProperty(p, 'x')"],
    note: 'Только `delete`. Присваивание `undefined` удалением не считается — это `set`.',
  },
  {
    trap: 'ownKeys',
    method: '[[OwnPropertyKeys]]',
    ops: ['Reflect.ownKeys(p)', 'Object.getOwnPropertyNames(p)', 'Object.keys(p)', 'for (const k in p) {}', '({ ...p })'],
    note: 'Всё, что перечисляет ключи. Но `Object.keys`, `for…in` и спред спрашивают ещё и дескриптор каждого ключа, чтобы отсеять неперечисляемые.',
  },
  {
    trap: 'getOwnPropertyDescriptor',
    method: '[[GetOwnProperty]]',
    ops: ["Object.getOwnPropertyDescriptor(p, 'x')", "Object.hasOwn(p, 'x')", 'Object.keys(p)', 'p.x = 2'],
    note: 'Самая «невидимая» ловушка. Её зовут `Object.hasOwn`, перебор ключей — на каждый ключ — и даже обычное присваивание: `Reflect.set` возвращается в прокси узнать, есть ли уже такое свойство.',
  },
  {
    trap: 'defineProperty',
    method: '[[DefineOwnProperty]]',
    ops: ["Object.defineProperty(p, 'y', { value: 1 })", 'p.x = 2', 'Object.freeze(p)'],
    note: 'Явное определение свойства, заморозка — и снова присваивание: запись в итоге создаёт или меняет свойство через `[[DefineOwnProperty]]` получателя, а получатель — прокси.',
  },
  {
    trap: 'getPrototypeOf',
    method: '[[GetPrototypeOf]]',
    ops: ['Object.getPrototypeOf(p)', 'p instanceof Object', 'Object.prototype.isPrototypeOf(p)', 'for (const k in p) {}'],
    note: '`instanceof` идёт по цепочке прототипов и спрашивает её у прокси. `for…in` — тоже: ему нужны и унаследованные ключи.',
  },
  {
    trap: 'setPrototypeOf',
    method: '[[SetPrototypeOf]]',
    ops: ['Object.setPrototypeOf(p, null)', 'Reflect.setPrototypeOf(p, null)'],
    note: 'Смена прототипа. Присваивание `p.__proto__ = …` сначала приходит в `set`: `__proto__` — аксессор на `Object.prototype`, а не синтаксис.',
  },
  {
    trap: 'isExtensible',
    method: '[[IsExtensible]]',
    ops: ['Object.isExtensible(p)', 'Object.isFrozen(p)', 'Object.isSealed(p)'],
    note: '`isFrozen` и `isSealed` начинают с вопроса «можно ли добавлять ключи» — и на `true` дальше не идут.',
  },
  {
    trap: 'preventExtensions',
    method: '[[PreventExtensions]]',
    ops: ['Object.preventExtensions(p)', 'Object.seal(p)', 'Object.freeze(p)'],
    note: 'Все три замка начинают с запрета новых ключей, потом проходят по существующим.',
  },
  {
    trap: 'apply',
    method: '[[Call]]',
    ops: ['p()', 'p.call(null)', 'Reflect.apply(p, null, [])'],
    fn: true,
    note: 'Только у прокси над функцией. `p.call(null)` — сначала `get` за методом `call`, потом сам вызов.',
  },
  {
    trap: 'construct',
    method: '[[Construct]]',
    ops: ['new p()', 'Reflect.construct(p, [])', 'new (class extends p {})()'],
    fn: true,
    note: '`new` и `super()` в наследнике. После `construct` приходит ещё `get` за `prototype`: `new.target` — сам прокси, и прототип нового объекта читается у него.',
  },
];

export const TRAP_TABLE: string[][] = TRAP_ROWS.map((r) => [
  r.trap,
  `\`${r.method}\``,
  r.ops.map((o) => `\`${o}\``).join(' · '),
  r.note,
]);

export const TRAP_TABLE_NOTE =
  'Ловушек ровно тринадцать: по одной на каждый внутренний метод обычного объекта и ещё две, `apply` и `construct`, — для объекта-функции. Ловушки `enumerate` больше нет: её удалили в ES2016, так что статьи про «четырнадцать ловушек» устарели.';

/** Общая цель пульта — выражение, его исполняет `runOp` для операций без своей `target`. */
export const PROXY_TARGET = "{ name: 'Аня', age: 29 }";

/**
 * Пятнадцать операций пульта. Перенесены из «Объектной модели» с четырьмя правками ради того,
 * чтобы демо считало само (`widgets/proxy-traps/model/run.ts`), а не листало литерал:
 *
 *   p.age = 30          результат `30` вместо `true`: значение присваивания — присвоенное,
 *                       а `true` — то, что вернула ловушка `set`, его видно в подписи;
 *   for…in              подпись дописана до `keys.push(k)`, результат — массив ключей;
 *   p.inc(), p.get('a') у операций своя цель (`target`): класс с `#n` и `Map`. Раньше это были
 *                       «p» и «pm» без кода, который их создаёт.
 *   Object.freeze       ⚠️ порядок исправлен: было «getOwnPropertyDescriptor × 2, затем
 *                       defineProperty × 2», движок (и спецификация, SetIntegrityLevel) идёт
 *                       по ключам парами: дескриптор, определение, дескриптор, определение.
 *                       Число вызовов (шесть) было верным — старая проверка считала только его
 *                       и виды ловушек, порядок не сверялся. Нашлось, когда демо стало считать само.
 *
 * Последовательности ловушек сняты handler’ом `TRACE_CODE`; тест (блок «пульт ловушек»)
 * прогоняет каждую строку тем же `runOp`, что и демо, и сверяет `traps` и `res`.
 *
 * История из «Объектной модели»: четыре строки там когда-то разошлись с оригиналом — все
 * в сторону «ловушек больше, чем кажется» (`p.age = 30` — три, а не одна; у `JSON.stringify`
 * первая ловушка `get("toJSON")`; у `for…in` `getPrototypeOf` сразу после `ownKeys`;
 * `Object.freeze` — шесть вызовов).
 */
export const PROXY_OPS: ProxyOp[] = [
  {
    op: 'p.name',
    traps: [{ name: 'get', note: "(target, 'name', p) → Reflect.get" }],
    res: "'Аня'",
    note: 'Базовый случай. Ловушка получает третьим аргументом receiver — его обязательно пробрасывать в `Reflect.get`.',
  },
  {
    op: 'p.missing',
    traps: [{ name: 'get', note: 'ловушка вызвана и для несуществующего ключа' }],
    res: 'undefined',
    note: 'Ловушка `get` получает ключ `missing`, даже если такого свойства у объекта нет.',
  },
  {
    op: 'p.age = 30',
    traps: [
      { name: 'set', note: 'возвращает признак успеха' },
      { name: 'getOwnPropertyDescriptor', note: 'сюда вернул Reflect.set — receiver это сам прокси' },
      { name: 'defineProperty', note: 'и запись тоже пошла обратно через прокси' },
    ],
    res: '30',
    tone: 'warn',
    note: 'Три ловушки вместо одной. `Reflect.set(t, k, v, receiver)` получает `receiver === p`. Когда получатель — не сама цель, спецификация проверяет и создаёт свойство через `[[GetOwnProperty]]` и `[[DefineOwnProperty]]` получателя, то есть снова через ваш handler. Одну ловушку даст запись `target[k] = v` вручную, но тогда запись через наследников прокси будет работать неправильно. И не забудьте `return`: `undefined` — ложное значение, а это `TypeError` в строгом режиме, то есть в любом модуле и любом классе.',
  },
  {
    op: "'name' in p",
    traps: [{ name: 'has' }],
    res: 'true',
    note: 'Оператор `in` вызывает свой внутренний метод, `[[HasProperty]]`, а не чтение `[[Get]]`.',
  },
  {
    op: 'delete p.age',
    traps: [{ name: 'deleteProperty' }],
    res: 'true',
    note: 'Для неконфигурируемого свойства ловушка не может ответить «удалено»: движок проверит ответ, и сработает инвариант.',
  },
  {
    op: 'Object.keys(p)',
    traps: [
      { name: 'ownKeys', note: 'получить список ключей' },
      { name: 'getOwnPropertyDescriptor', times: 2, note: 'на каждый ключ — отфильтровать неперечисляемые' },
    ],
    res: "['name', 'age']",
    note: 'Две ловушки на один вызов, а не одна. Прокси с `ownKeys`, но без `getOwnPropertyDescriptor` часто отдаёт пустоту: дескрипторов на target нет, фильтр их и вырезает.',
  },
  {
    op: 'JSON.stringify(p)',
    traps: [
      { name: 'get', note: 'сначала toJSON — про эту ловушку забывают' },
      { name: 'ownKeys' },
      { name: 'getOwnPropertyDescriptor', times: 2 },
      { name: 'get', times: 2, note: 'значение каждого ключа' },
    ],
    res: '\'{"name":"Аня","age":29}\'',
    tone: 'warn',
    note: 'Шесть обращений к handler’у на одну сериализацию. Первым делом спрашивается `toJSON` — и если он у target есть, всё сворачивается в одну ловушку, остального не будет вовсе. Если у цели дорогие геттеры, каждый вызовется по разу.',
  },
  {
    op: 'for (const k in p) keys.push(k)',
    code: 'const keys = [];\nfor (const k in p) keys.push(k);\nreturn keys;',
    traps: [
      { name: 'ownKeys' },
      { name: 'getPrototypeOf', note: 'сразу после ownKeys — обойти цепочку' },
      { name: 'getOwnPropertyDescriptor', times: 2 },
    ],
    res: "['name', 'age']",
    note: 'Ловушки `enumerate` не существует — её удалили в ES2016. `for…in` собирает ключи из `ownKeys`, цепочку берёт у `getPrototypeOf`, а перечисляемость проверяет дескриптором.',
  },
  {
    op: 'p instanceof Object',
    traps: [{ name: 'getPrototypeOf' }],
    res: 'true',
    note: '`instanceof` читает цепочку — значит проходит через ловушку `getPrototypeOf`.',
  },
  {
    op: 'Object.freeze(p)',
    traps: [
      { name: 'preventExtensions' },
      { name: 'ownKeys' },
      { name: 'getOwnPropertyDescriptor', note: 'ключ name: какой он сейчас' },
      { name: 'defineProperty', note: 'name: writable: false, configurable: false' },
      { name: 'getOwnPropertyDescriptor', note: 'то же для age' },
      { name: 'defineProperty' },
    ],
    res: 'p',
    tone: 'warn',
    note: 'Шесть вызовов: сначала запрет новых ключей, потом по каждому ключу пара «спросить дескриптор — переопределить». Прокси над уже замороженным объектом почти ничего не может изменить: инварианты заставят ловушки отвечать так же, как цель. Отдельно: `Object.isFrozen(p)` после заморозки — ещё четыре вызова: `isExtensible`, `ownKeys` и дескриптор на каждый ключ.',
  },
  {
    op: 'p === target',
    traps: [],
    res: 'false',
    tone: 'err',
    note: 'Сравнение по ссылке — не внутренний метод. Прокси всегда отдельный объект. Отсюда классический баг: положили в `Set` оригинал, ищете прокси — не находите.',
  },
  {
    op: 'typeof p',
    traps: [],
    res: "'object'",
    tone: 'warn',
    note: '`typeof` не перехватывается. Над функцией даст `function`, над объектом — `object`, изменить нельзя.',
  },
  {
    op: 'structuredClone(p)',
    traps: [],
    res: 'DataCloneError',
    tone: 'err',
    note: 'Ни одной ловушки: клонирование отвергает прокси до всякого обращения к нему. Почему — в разделе [«Прокси и цель: разные ссылки и скрытые данные»](#s5).',
  },
  {
    op: 'p.inc()  // внутри this.#n',
    target: 'new (class Counter { #n = 0; inc() { return ++this.#n; } })()',
    traps: [{ name: 'get', note: 'вернула функцию inc, и на этом всё' }],
    res: 'TypeError',
    tone: 'err',
    note: 'Вызов записан как `p.inc()`, значит `this === p`. Слот `#n` есть только у target: «Cannot read private member #n from an object whose class did not declare it». Приватные поля не проходят ни через один внутренний метод.',
  },
  {
    op: "p.get('a')  // target — Map",
    target: "new Map([['a', 1]])",
    traps: [{ name: 'get', note: 'вернула Map.prototype.get' }],
    res: 'TypeError',
    tone: 'err',
    note: '«Method Map.prototype.get called on incompatible receiver». Та же природа: методы `Map` читают слот `[[MapData]]` у `this`, а `this` — прокси.',
  },
];

export const PROXY_DEMO_NOTE =
  'Одна строка кода — не всегда одна ловушка. `p.age = 30` проходит через `set`, а потом `Reflect.set` возвращается в прокси за `getOwnPropertyDescriptor` и `defineProperty`. `Object.keys(p)` зовёт `ownKeys` и `getOwnPropertyDescriptor` на каждый ключ. А пять последних операций показывают обратное: есть вещи, которые прокси не перехватит никогда.';

// ─── Раздел 3 · receiver ───────────────────────────────────────────────────────────────────

export const PLAIN_RECEIVER =
  'Геттер похож на общий шаблон письма: текст один, а имя нужно взять из анкеты конкретного адресата. Target — где найден шаблон, receiver — чью анкету использовать. Вызов геттера с этим receiver задаёт его `this`.';

/**
 * Исполняемый вариант бывшего фрагмента из двух `return` подряд (в «Объектной модели» он
 * был иллюстрацией и исполниться не мог). Тест выполняет строку и сверяет оба комментария.
 */
export const RECEIVER_CODE = `const target = {
  name: 'Аня',
  get label() { return 'я ' + this.name; },
};

const lost = new Proxy(target, {
  get: (t, key) => Reflect.get(t, key),                     // ✗
});
const kept = new Proxy(target, {
  get: (t, key, receiver) => Reflect.get(t, key, receiver), // ✓
});

const a = Object.create(lost); a.name = 'Оля';
const b = Object.create(kept); b.name = 'Оля';

a.label;   // 'я Аня' — геттер получил this = target
b.label;   // 'я Оля' — this = b, как и без прокси`;

/** Один геттер, но разные получатели; исходник RECEIVER_CODE стоит перед схемой. */
export const RECEIVER_DIAGRAM: ConceptDiagramData = {
  id: 'proxy-receiver-getter',
  title: 'Почему `a.label` возвращает «я Аня», а `b.label` — «я Оля»?',
  description: 'В обоих случаях геттер читает `this.name`. Первая ловушка вызывает `Reflect.get` без третьего аргумента, поэтому `this` указывает на `target`. Вторая передаёт `b` третьим аргументом, и геттер берёт имя у `b`.',
  width: 920,
  height: 580,
  nodes: [
    { id: 'lost-read', x: 24, y: 64, width: 220, height: 190, label: 'a.label', detail: 'Ловушка lost не передала receiver.', tone: 'warn' },
    { id: 'lost-this', x: 350, y: 64, width: 220, height: 190, label: 'this = target', detail: 'Reflect.get(t, key) выбрал цель получателем.', tone: 'warn' },
    { id: 'lost-result', x: 676, y: 64, width: 220, height: 190, label: '«я Аня»', detail: 'Геттер прочитал target.name.', tone: 'err' },
    { id: 'kept-read', x: 24, y: 364, width: 220, height: 190, label: 'b.label', detail: 'Ловушка kept передала receiver = b.', tone: 'info' },
    { id: 'kept-this', x: 350, y: 364, width: 220, height: 190, label: 'this = b', detail: 'Геттер выполняется для исходного b.', tone: 'info' },
    { id: 'kept-result', x: 676, y: 364, width: 220, height: 190, label: '«я Оля»', detail: 'Геттер прочитал собственное b.name.', tone: 'ok' },
  ],
  edges: [
    { from: 'lost-read', to: 'lost-this', label: 'Reflect.get(t, key)', labelX: 460, labelY: 30 },
    { from: 'lost-this', to: 'lost-result' },
    { from: 'kept-read', to: 'kept-this', label: 'Reflect.get(t, key, receiver)', labelX: 460, labelY: 330 },
    { from: 'kept-this', to: 'kept-result' },
  ],
  note: 'Статическая схема двух чтений из одного исходника. Место поиска геттера не меняется; меняется this внутри него. Сохранение receiver важно и когда сам прокси служит прототипом другого объекта.',
};

export const RECEIVER_NOTE =
  'Если не передать `receiver` в `Reflect.get`, геттер прочитает `this.name` напрямую у `target`, в обход прокси. Ловушка `get` этого чтения не заметит. Как это влияет на пересчёт суммы в корзине, видно в разделе [«Практическое применение прокси»](#s6).';

export const SET_BOOL_CODE = `'use strict';
const p = new Proxy({}, { set() { /* забыли return */ } });
p.x = 1;
// TypeError: 'set' on proxy: trap returned falsish for property 'x'`;

export const SET_BOOL_NOTE =
  'Ответ `set` — признак успеха: движок приводит его к boolean. Обычно возвращают `true`, `false` или результат `Reflect.set`. `undefined` означает отказ: присваивание в строгом режиме (в том числе в модуле) бросит `TypeError`, а в нестрогом завершится молча. В этом примере цель не менялась, потому что ловушка ничего не записала. Если она успела изменить target, отказ и исключение эти изменения не откатят.';

// ─── Раздел 4 · инварианты ─────────────────────────────────────────────────────────────────

/**
 * Инварианты по каждой ловушке — таблица, которую не набирали, а прогнали. Перенесена
 * из «Объектной модели» без изменений.
 *
 * У каждой строки исполнимое нарушение: `target`, `handler` и `op` склеиваются
 * в `new Proxy(target, handler)` и выполняются тестом (блок «инварианты по каждой ловушке»).
 * Тест требует двух вещей сразу: нарушение даёт `TypeError`, а **тот же handler** над
 * `control` — там, где он задан, — проходит. Без второй половины проверка не отличила бы
 * «сработал инвариант» от «handler сломан сам по себе».
 *
 * `control` нет у строк, где запрет не зависит от target: он действует всегда.
 * Ловушка `apply` в таблице отсутствует намеренно: инвариантов у неё нет вовсе.
 */
/** Неперезаписываемое неконфигурируемое свойство нельзя представить другим значением. */
export const FROZEN_GET_CODE = `const target = Object.freeze({ name: 'Аня' });
const p = new Proxy(target, { get: () => 'Оля' });
p.name; // TypeError: ловушка обязана вернуть 'Аня'`;

export interface InvariantRow {
  trap: string;
  rule: string;
  target: string;
  handler: string;
  op: string;
  control?: string;
}

export const INVARIANT_ROWS: InvariantRow[] = [
  {
    trap: 'getPrototypeOf',
    rule: 'у нерасширяемого target — только его настоящий прототип',
    target: 'Object.preventExtensions({})',
    handler: '{ getPrototypeOf: () => Array.prototype }',
    op: 'Object.getPrototypeOf(p)',
    control: '{}',
  },
  {
    trap: 'getPrototypeOf',
    rule: 'всегда — объект или `null`',
    target: '{}',
    handler: '{ getPrototypeOf: () => 42 }',
    op: 'Object.getPrototypeOf(p)',
  },
  {
    trap: 'setPrototypeOf',
    rule: 'нерасширяемому нельзя «успешно» сменить прототип',
    target: 'Object.preventExtensions({})',
    handler: '{ setPrototypeOf: () => true }',
    op: 'Object.setPrototypeOf(p, Array.prototype)',
    control: '{}',
  },
  {
    trap: 'isExtensible',
    rule: 'ответ обязан совпасть с target',
    target: '{}',
    handler: '{ isExtensible: () => false }',
    op: 'Object.isExtensible(p)',
    control: 'Object.preventExtensions({})',
  },
  {
    trap: 'preventExtensions',
    rule: '`true` — только если target действительно заперт',
    target: '{}',
    handler: '{ preventExtensions: () => true }',
    op: 'Object.preventExtensions(p)',
    control: 'Object.preventExtensions({})',
  },
  {
    trap: 'getOwnPropertyDescriptor',
    rule: 'не спрятать неконфигурируемое свойство',
    target: 'Object.freeze({ x: 1 })',
    handler: '{ getOwnPropertyDescriptor: () => undefined }',
    op: "Object.getOwnPropertyDescriptor(p, 'x')",
    control: '{ x: 1 }',
  },
  {
    trap: 'getOwnPropertyDescriptor',
    rule: 'не выдать изменяемое за «только чтение и навсегда»',
    target: "Object.defineProperty({}, 'x', { value: 1, writable: true })",
    handler: '{ getOwnPropertyDescriptor: () => ({ value: 1, writable: false, configurable: false }) }',
    op: "Object.getOwnPropertyDescriptor(p, 'x')",
    control: "Object.defineProperty({}, 'x', { value: 1 })",
  },
  {
    trap: 'defineProperty',
    rule: 'нерасширяемому не «добавить» ключ',
    target: 'Object.preventExtensions({})',
    handler: '{ defineProperty: () => true }',
    op: "Object.defineProperty(p, 'x', { value: 1 })",
    control: '{}',
  },
  {
    trap: 'has',
    rule: 'не спрятать неконфигурируемое свойство',
    target: 'Object.freeze({ x: 1 })',
    handler: '{ has: () => false }',
    op: "'x' in p",
    control: '{ x: 1 }',
  },
  {
    trap: 'has',
    rule: 'у нерасширяемого target — не спрятать **никакое**',
    target: 'Object.preventExtensions({ x: 1 })',
    handler: '{ has: () => false }',
    op: "'x' in p",
    control: '{ x: 1 }',
  },
  {
    trap: 'get',
    rule: 'неизменяемое и неконфигурируемое — ровно значение target',
    target: 'Object.freeze({ x: 1 })',
    handler: '{ get: () => 2 }',
    op: 'p.x',
    control: '{ x: 1 }',
  },
  {
    trap: 'get',
    rule: 'неконфигурируемый аксессор без геттера — только `undefined`',
    target: "Object.defineProperty({}, 'x', { set() {} })",
    handler: '{ get: () => 2 }',
    op: 'p.x',
    control: "Object.defineProperty({}, 'x', { set() {}, configurable: true })",
  },
  {
    trap: 'set',
    rule: 'не «записать» в неизменяемое и неконфигурируемое',
    target: 'Object.freeze({ x: 1 })',
    handler: '{ set: () => true }',
    op: 'p.x = 2',
    control: '{ x: 1 }',
  },
  {
    trap: 'set',
    rule: 'не «записать» в неконфигурируемый аксессор без сеттера',
    target: "Object.defineProperty({}, 'x', { get() { return 1; } })",
    handler: '{ set: () => true }',
    op: 'p.x = 2',
    control: "Object.defineProperty({}, 'x', { get() { return 1; }, configurable: true })",
  },
  {
    trap: 'deleteProperty',
    rule: 'не «удалить» неконфигурируемое свойство',
    target: 'Object.freeze({ x: 1 })',
    handler: '{ deleteProperty: () => true }',
    op: 'delete p.x',
    control: '{ x: 1 }',
  },
  {
    trap: 'deleteProperty',
    rule: 'у нерасширяемого target — не «удалить» **никакое** свойство',
    target: 'Object.preventExtensions({ x: 1 })',
    handler: '{ deleteProperty: () => true }',
    op: 'delete p.x',
    control: '{ x: 1 }',
  },
  {
    trap: 'ownKeys',
    rule: 'включить все неконфигурируемые ключи',
    target: 'Object.freeze({ x: 1 })',
    handler: '{ ownKeys: () => [] }',
    op: 'Reflect.ownKeys(p)',
    control: '{ x: 1 }',
  },
  {
    trap: 'ownKeys',
    rule: 'у нерасширяемого target — ровно его ключи, без лишних',
    target: 'Object.preventExtensions({})',
    handler: "{ ownKeys: () => ['y'] }",
    op: 'Reflect.ownKeys(p)',
    control: '{}',
  },
  {
    trap: 'ownKeys',
    rule: 'всегда — без повторов, только строки и символы',
    target: '{}',
    handler: "{ ownKeys: () => ['a', 'a'] }",
    op: 'Reflect.ownKeys(p)',
  },
  {
    trap: 'construct',
    rule: 'всегда — объект',
    target: 'function () {}',
    handler: '{ construct: () => 1 }',
    op: 'new p()',
  },
];

/** Та же таблица в виде строк для `Table`: нарушение печатается тремя частями, как его собирает тест. */
export const INVARIANT_TABLE: string[][] = INVARIANT_ROWS.map((row) => [
  row.trap,
  row.rule,
  `\`${row.target}\` · \`${row.handler}\` · \`${row.op}\``,
]);

export const INVARIANTS_NOTE =
  'Чем больше у target неизменяемых свойств и других ограничений, тем меньше свободы у ловушек. Для виртуального объекта, чьи данные лежат отдельно, можно выбрать отдельную цель — например, пустой `{}`. Это не отменяет инварианты: ответы всё равно должны согласовываться с состоянием выбранной цели.';

// ─── Раздел 5 · личность и слоты ───────────────────────────────────────────────────────────

/** Строка консоли: выражение и ответ движка. `out` сверяет тест, исполняя `expr` после `setup`. */
export interface Probe {
  expr: string;
  out: string;
  why: string;
}

/** Листинг «как в консоли»: подготовка, затем выражения с ответами в комментариях. */
function listing(setup: string, probes: Probe[]): string {
  const width = Math.max(...probes.map((p) => p.expr.length));
  return `${setup}\n\n${probes.map((p) => `${p.expr.padEnd(width)}  // ${p.out}`).join('\n')}`;
}

export const IDENTITY_SETUP = `const target = { name: 'Аня' };
const p = new Proxy(target, {});        // пустой handler: всё «как было»
const list = new Proxy([1, 2], {});
const fn = new Proxy(function () {}, {});
const date = new Proxy(new Date(0), {});
const seen = new WeakMap([[target, 'метка']]);`;

/**
 * Что прокси пропускает к цели, а что нет. Каждую строку тест исполняет после
 * `IDENTITY_SETUP` и сверяет ответ (`formatValue` из `widgets/proxy-traps/model/run.ts`;
 * брошенная ошибка — её имя).
 */
export const IDENTITY_PROBES: Probe[] = [
  { expr: 'p === target', out: 'false', why: 'Прокси — отдельный объект со своей ссылкой. Сравнение ссылок не внутренний метод, перехватывать нечего.' },
  { expr: 'seen.get(p)', out: 'undefined', why: '`Map`, `Set`, `WeakMap` ищут ключ по ссылке. Записали под целью — под прокси не найдёте, и наоборот.' },
  { expr: 'typeof fn', out: "'function'", why: '`typeof` смотрит, есть ли у объекта `[[Call]]`. У прокси он есть ровно тогда, когда есть у цели, — подделать нельзя.' },
  { expr: 'Array.isArray(list)', out: 'true', why: 'Единственная проверка, которая заглядывает сквозь прокси: алгоритм `IsArray` в спецификации сам спрашивает цель.' },
  { expr: 'JSON.stringify(list)', out: "'[1,2]'", why: 'Сериализация решает «массив или объект» тем же `IsArray`, поэтому прокси над массивом уходит в JSON массивом.' },
  { expr: 'Object.prototype.toString.call(list)', out: "'[object Array]'", why: 'Тег `Array` тоже берётся через `IsArray`.' },
  { expr: 'Object.prototype.toString.call(date)', out: "'[object Object]'", why: 'А тег `Date` берётся из слота `[[DateValue]]` самого объекта. У прокси такого слота нет — и `Date` превратился в `Object`.' },
  { expr: 'date.getTime()', out: 'TypeError', why: 'Метод `Date` читает `[[DateValue]]` у `this`, а `this` — прокси. Так же падают методы `Map`, `Set`, `Promise`, `RegExp`.' },
];

export const IDENTITY_CODE = listing(IDENTITY_SETUP, IDENTITY_PROBES);

export const IDENTITY_NOTE =
  'Правило одно: прокси перехватывает **внутренние методы** и только их. Всё, что работает со ссылкой (`===`, ключи коллекций) или со слотом объекта (`Date`, `Map`, `#`-поля), проходит мимо handler’а — и упирается в сам прокси, у которого слотов цели нет.';

export const PRIVATE_SETUP = `class Counter {
  #n = 0;
  inc() { return ++this.#n; }
  static owns(obj) { return #n in obj; }
}
const c = new Counter();
const p = new Proxy(c, {});

// обход: метод зовётся с this = цель
const bound = new Proxy(c, {
  get(t, key) {
    const v = Reflect.get(t, key);
    return typeof v === 'function' ? v.bind(t) : v;
  },
});`;

/** Порядок важен: строки исполняются подряд над одним `c`, счётчик растёт. */
export const PRIVATE_PROBES: Probe[] = [
  { expr: 'p.inc()', out: 'TypeError', why: '«Cannot read private member #n from an object whose class did not declare it». `this` в методе — прокси, а слот `#n` записан в `c`.' },
  { expr: 'Counter.owns(p)', out: 'false', why: 'Проверка `#n in obj` смотрит слот самого объекта. Прокси его не проходит — для класса это чужой объект.' },
  { expr: 'c.inc()', out: '1', why: 'Сам объект в порядке: ломается только вызов через прокси.' },
  { expr: 'bound.inc()', out: '2', why: 'Метод, привязанный к цели, читает слот у `c`. Цена: всё, что метод делает с `this`, идёт мимо ловушек.' },
];

export const PRIVATE_CODE = listing(PRIVATE_SETUP, PRIVATE_PROBES);

/** Все три факта проверены тестом (блок «#-поля сквозь прокси»). */
export const PRIVATE_FACTS = [
  {
    t: 'Почему не помогает никакая ловушка',
    d: 'Доступ `this.#n` — не внутренний метод, а прямое обращение к списку приватных элементов объекта в `this`. Handler его не видит, поэтому и перехватить, и «пробросить» нечего. Ловушка `get` успевает отдать функцию `inc`, а падает уже сам вызов.',
    tone: 'err' as const,
  },
  {
    t: 'Привязка к цели — обход с ценой',
    d: 'Ловушка `get`, которая отдаёт методы через `bind(target)`, позволяет методу читать `#`-поля. Но внутри метода `this.count++` пойдёт прямо в цель: ловушка `get` этого чтения не увидит.',
    tone: 'warn' as const,
  },
  {
    t: 'Поле может жить и на самом прокси',
    d: 'Если базовый класс возвращает из конструктора `new Proxy(this, {})`, наследник получает в `this` этот прокси — и его `#`-поля записываются **прямо на прокси**. Тогда методы наследника через прокси работают. Приватный слот бывает у любого объекта, который прошёл через конструктор, и прокси — не исключение.',
    tone: 'info' as const,
  },
];

export const CLONE_SETUP = `const state = new Proxy({ n: 1 }, {});`;

export const CLONE_PROBES: Probe[] = [
  { expr: 'structuredClone(state)', out: 'DataCloneError', why: 'Сам прокси — отказ.' },
  { expr: 'structuredClone({ inner: state })', out: 'DataCloneError', why: 'Прокси где-то внутри — тоже отказ: алгоритм обходит граф целиком.' },
  { expr: 'structuredClone({ ...state }).n', out: '1', why: 'Спред читает ключи через ловушки и складывает их в обычный объект — а его клонировать можно.' },
];

export const CLONE_CODE = listing(CLONE_SETUP, CLONE_PROBES);

/**
 * Шаги алгоритма — по тексту HTML (StructuredSerializeInternal): «value has any internal slot
 * other than [[Prototype]], [[Extensible]], or [[PrivateElements]]» и «value is an exotic object».
 * Номера шагов в тексте не названы намеренно — они сдвигаются от редакции к редакции.
 */
export const CLONE_NOTE =
  'Алгоритм клонирования из спецификации HTML смотрит на сам объект, а не на его свойства. Прокси — **экзотический объект**: у него свои внутренние методы и два слота, `[[ProxyTarget]]` и `[[ProxyHandler]]`. Алгоритм отказывает любому объекту со слотами, которых не знает, и любому экзотическому, кроме массива, — до того, как прочитает хоть одно свойство. Поэтому журнал ловушек пуст. Тот же алгоритм стоит за `postMessage` и записью в IndexedDB, и все три бросают `DataCloneError` (в браузере это `DOMException` с `code` 25). Где это ломает передачу сообщений, разобрано в [«MessageChannel», раздел «Transfer»](/js/message-channel/#s2).';

export const CLONE_FIX_NOTE =
  'Если у вас есть ссылка на исходный объект, передайте её в `structuredClone`. Для плоского объекта с обычными полями подойдёт и `{ ...state }`. Спред копирует только верхний уровень, поэтому вложенный прокси по-прежнему вызовет `DataCloneError`.';

/**
 * Песочница: листинги, которые читатель запускает и правит сам. Код уходит в воркер
 * (`features/run-snippet/lib/worker.ts`): без `import`/`export`, объекты печатать строками.
 * «Потерянный receiver» переехал из песочницы «Объектной модели». Все четыре исполняет тест
 * (блок «песочница») и сверяет вывод с обещанием в `note`.
 */
export const LAB_SNIPPETS: Snippet[] = [
  {
    label: 'потерянный receiver',
    code: `const target = {
  name: 'Аня',
  get label() { return 'я ' + this.name; },
};

const p = new Proxy(target, {
  get(t, key, receiver) {
    return Reflect.get(t, key);   // receiver не проброшен
  },
});

const child = Object.create(p);
child.name = 'Оля';

console.log('child.label →', child.label);`,
    note: 'Ожидается «я Оля», а приходит «я Аня»: без третьего аргумента геттер получает в `this` цель, а не исходный объект. Допишите `receiver` в `Reflect.get` — и наследование геттеров снова заработает.',
  },
  {
    label: '#-поле сквозь прокси',
    code: `class Counter {
  #n = 0;
  inc() { return ++this.#n; }
}

const p = new Proxy(new Counter(), {});

try {
  console.log('p.inc() →', p.inc());
} catch (e) {
  console.log('p.inc() →', e.name + ': ' + e.message);
}`,
    note: 'Вызов падает на `this.#n`. Попробуйте в handler’е ловушку `get`, которая возвращает `v.bind(t)` для функций, — и вызов пройдёт.',
  },
  {
    label: 'клон прокси',
    code: `const state = new Proxy({ n: 1, list: [1, 2] }, {});

try {
  structuredClone(state);
} catch (e) {
  console.log('прокси →', e.name);
}

console.log('копия →', JSON.stringify(structuredClone({ ...state })));`,
    note: 'Прокси не клонируется вовсе, а его спред — обычный объект. Замените `{ ...state }` на `{ inner: state }` — и отказ вернётся: алгоритм находит прокси на любой глубине.',
  },
  {
    label: 'что видит прокси',
    code: `const target = [1, 2];
const p = new Proxy(target, {});

console.log('p === target       →', p === target);
console.log('Array.isArray(p)   →', Array.isArray(p));
console.log('new Set([target]).has(p) →', new Set([target]).has(p));
console.log('typeof p           →', typeof p);`,
    note: '`Array.isArray` видит сквозь прокси массив, а `===` и `Set` различают прокси и цель. Замените `[1, 2]` на функцию — и `typeof p` станет `function`.',
  },
];

export const LAB_DEMO_NOTE =
  'Четыре случая из раздела: потерянный receiver, `#`-поле сквозь прокси, клонирование прокси и что прокси пропускает к цели. Код исполняет ваш браузер, и его можно править.';

// ─── Раздел 6 · практическое применение прокси ────────────────────────────────────────────

/** В этом примере корзину читает только showTotal. */
export const CART_CODE = `const used = new Set();
const cart = new Proxy({
  price: 100,
  quantity: 2,
  get total() { return this.price * this.quantity; },
}, {
  get(target, key, receiver) {
    used.add(key);
    return Reflect.get(target, key, receiver);
  },
  set(target, key, value, receiver) {
    const old = target[key];
    const ok = Reflect.set(target, key, value, receiver);
    if (ok && used.has(key) && !Object.is(old, value)) showTotal();
    return ok;
  },
});

function showTotal() {
  console.log(cart.total);
}

showTotal();              // 200
cart.quantity = 3;        // 300
cart.note = 'Самовывоз';  // без вывода`;

export const VALIDATION_CODE = `const item = new Proxy({ quantity: 2 }, {
  set(target, key, value, receiver) {
    if (key === 'quantity' && (!Number.isInteger(value) || value < 1)) {
      return false;
    }
    return Reflect.set(target, key, value, receiver);
  },
});

Reflect.set(item, 'quantity', 3);  // true
Reflect.set(item, 'quantity', 0);  // false
item.quantity;                     // 3`;

export const COPY_ON_WRITE_SETUP = `const saved = { quantity: 2, delivery: 'Самовывоз' };
let copy = null;

const order = new Proxy(saved, {
  get(target, key, receiver) {
    return Reflect.get(copy ?? target, key, receiver);
  },
  set(target, key, value) {
    if (copy === null) copy = { ...target };
    return Reflect.set(copy, key, value);
  },
});`;

export const COPY_ON_WRITE_CODE = `${COPY_ON_WRITE_SETUP}

console.log(order.quantity, copy);  // 2, null

order.quantity = 3;
order.delivery = 'Курьер';

console.log(order.quantity, order.delivery);  // 3, Курьер
console.log(saved.quantity, saved.delivery);  // 2, Самовывоз`;

// ─── Раздел 7 · мембрана ───────────────────────────────────────────────────────────────────

/**
 * `Proxy.revocable` и мембрана — то, ради чего прокси задуман. Перенесено из «Объектной
 * модели» без изменений.
 *
 * Рабочий эскиз мембраны в одну сторону: всё, что выходит из графа наружу, уходит в обёртке,
 * и один `revoke` гасит все обёртки разом. Промышленные мембраны (экосистема Hardened
 * JavaScript, SES) делают то же в обе стороны — о них здесь только имя, их поведение этой
 * темой не проверялось. Код исполняет тест (блок «мембрана»).
 */
/** Отзыв одной ссылки не отзывает ранее прочитанную ссылку на вложенный объект. */
export const REVOCABLE_CODE = `const target = { user: { name: 'Аня' } };
const { proxy, revoke } = Proxy.revocable(target, {});
const user = proxy.user; // обычная ссылка на target.user
revoke();

user.name;  // 'Аня': эта ссылка не отозвана
proxy.user; // TypeError: отозван сам proxy`;

export const MEMBRANE_CODE = `function membrane(root) {
  const revokes = [];
  // один объект — одна обёртка: иначе p.user !== p.user
  const wrappers = new WeakMap();

  function wrap(value) {
    // примитив отзывать незачем: он не ведёт ни к чему
    if (Object(value) !== value) return value;
    if (wrappers.has(value)) return wrappers.get(value);

    const { proxy, revoke } = Proxy.revocable(value, {
      // всё, что выходит наружу, тоже уходит в обёртке
      get: (t, key, receiver) => wrap(Reflect.get(t, key, receiver)),
      apply: (t, self, args) => wrap(Reflect.apply(t, self, args)),
    });

    revokes.push(revoke);
    wrappers.set(value, proxy);
    return proxy;
  }

  return {
    proxy: wrap(root),
    // один рубильник на весь граф
    revoke: () => revokes.forEach((r) => r()),
  };
}

const api = {
  user: { name: 'Аня', greet() { return 'я ' + this.name; } },
};

const m = membrane(api);
const user = m.proxy.user;   // не сам user, а его обёртка

user.greet();                // 'я Аня'
m.proxy.user === user;       // true

m.revoke();
// user.name → TypeError: Cannot perform 'get' on a proxy
//             that has been revoked`;

export const PLAIN_MEMBRANE =
  'Прокси из `Proxy.revocable` — пропуск в здание, который можно аннулировать. Но если гость успел вынести папку, отзыв пропуска папку не вернёт. Мембрана вместо папки выдаёт ещё один пропуск — к папке, и так к каждой вещи, которую гость получает изнутри. Все пропуска висят на одном рубильнике: выключили — и погасло всё, что гость успел набрать.';

/** Все утверждения сверены тестом (блок «мембрана»). */
export const MEMBRANE_FACTS = [
  {
    t: 'Отозванный прокси отказывает во всём',
    d: 'Любая операция, которая идёт во внутренний метод, — `TypeError`: чтение, `in`, `Object.keys`, вызов, даже `Array.isArray` и `Object.prototype.toString.call`. И объект, у которого отозванный прокси стоит прототипом, падает на первом же чтении мимо собственных ключей. Работают только `===` и `typeof` — они внутренних методов не зовут. Повторный `revoke()` ничего не делает.',
    tone: 'err' as const,
  },
  {
    t: 'Почему одной обёртки мало',
    d: 'Отозвать один прокси — значит отобрать одну ссылку. Всё, что через неё успели прочитать, — `p.user` — лежит у получателя голым и отзыву неподвластно. Мембрана заворачивает каждый выходящий объект и результат каждого вызова, а `WeakMap` следит, чтобы у одного объекта была одна обёртка: иначе `m.proxy.user === m.proxy.user` было бы ложно.',
    tone: 'info' as const,
  },
  {
    t: 'Инвариант ломает наивную мембрану',
    d: 'Заверните так замороженный объект — и первое же чтение вложенного даст `TypeError`: ловушка `get` обязана вернуть **ровно** значение неизменяемого свойства, а возвращает обёртку. Настоящие мембраны поэтому проксируют не сам объект, а пустой «теневой» target и держат настоящий в стороне — тот самый совет «держите target пустым».',
    tone: 'warn' as const,
  },
  {
    t: 'Что в эскизе опущено',
    d: 'Обратное направление: аргументы, которые снаружи передают внутрь, здесь не разворачиваются и не заворачиваются, а ловушки `set`, `getPrototypeOf` и остальные не перехвачены. Полная мембрана перехватывает все тринадцать ловушек в обе стороны — поэтому её и пишут библиотекой, а не по месту.',
    tone: 'dim' as const,
  },
];

// ─── Раздел 8 · цена ───────────────────────────────────────────────────────────────────────

/**
 * Замер перенесён из «Объектной модели» вместе с историей (см. там же, у прежнего места;
 * коротко — ниже). Таймерных замеров эта тема заново не делала.
 *
 * Своя функция на каждый случай (общая делает inline cache мегаморфным, и «дорого» становится
 * везде) и кольцо из 256 объектов одной формы (иначе чтение вылетает из цикла как инвариант).
 * Медиана пяти прогонов после двух прогревочных, Node 26.8.2, V8 14.6, Apple M1. Числа
 * оригинального конспекта (10 / 66 / 121 мс, ×6.6 и ×12) не воспроизвелись ни в одном режиме.
 * Отношение, а не миллисекунды, сторожит `tests/unit/cost-invariants.test.ts`.
 */
export const PROXY_COST: CostBar[] = [
  { label: 'прямое чтение поля', value: '10 мс · ×1', ratio: 0.04, tone: 'neutral' },
  { label: 'через геттер', value: '95 мс · ×9.5', ratio: 0.39, tone: 'violet' },
  { label: 'через прокси', value: '242 мс · ×24', ratio: 1, tone: 'amber' },
];

export const PROXY_COST_CAPTION = 'записанный замер · 10⁷ чтений одного свойства · Node 26.8.2, V8 14.6, Apple M1';

export const PROXY_COST_NOTE =
  'Порядок величины — **десятки раз**, не проценты. Это цена конкретного искусственного цикла, а не замедление приложения в целом. В приложении сначала находят горячее место профилировщиком. Отдельная деталь замера: `Reflect.get` в ловушке дороже прямого `t[k]` — 242 мс против 177.';

export const PROXY_POLYFILL_NOTE =
  'Прокси **нельзя полифиллить**: без поддержки движка чтение произвольного ключа не перехватить никаким приёмом.';

// ─── Тонкие места ──────────────────────────────────────────────────────────────────────────

/** Каждый листинг исполняет тест (блок «тонкие места»). */
export const PITFALLS: Pitfall[] = [
  {
    n: '01',
    t: 'Прокси и цель — два разных ключа',
    code: "const raw = { id: 1 };\nconst p = new Proxy(raw, {});\nconst selected = new Set([raw]);\n\nselected.has(p);   // false",
    d: 'Коллекции и `===` сравнивают ссылки, а у прокси своя. Баг выглядит как «элемент в списке, а `has` говорит нет»: в одном месте программы лежит сырой объект, в другом — его обёртка. → сравнивать по id или везде держать одно и то же — либо прокси, либо сырой объект.',
    tone: 'err',
  },
  {
    n: '02',
    t: 'Ловушка `set` без `return`',
    code: "'use strict';\nconst p = new Proxy({}, {\n  set(t, k, v) { t[k] = v; }   // запись прошла…\n});\np.x = 1;   // …а это TypeError",
    d: 'Значение записано, но ловушка вернула `undefined`, и строгий режим считает запись отказом. В модуле или классе — исключение на каждом присваивании, в старом скрипте — тишина. → `return Reflect.set(t, k, v, r)`.',
    tone: 'err',
  },
  {
    n: '03',
    t: '`ownKeys` без `getOwnPropertyDescriptor`',
    code: "const p = new Proxy({}, {\n  ownKeys: () => ['a', 'b'],\n});\nReflect.ownKeys(p);   // ['a', 'b']\nObject.keys(p);       // []",
    d: '`Object.keys`, спред и `for…in` спрашивают дескриптор каждого ключа, чтобы отсеять неперечисляемые. У цели ключей `a` и `b` нет — дескриптора нет — ключ отсеян. → вместе с `ownKeys` перехватывать и `getOwnPropertyDescriptor`.',
    tone: 'warn',
  },
  {
    n: '04',
    t: 'Метод встроенного объекта через прокси',
    code: "const m = new Proxy(new Map([['a', 1]]), {});\nm.get('a');\n// TypeError: Method Map.prototype.get\n// called on incompatible receiver",
    d: 'Методы `Map`, `Set`, `Date`, `Promise`, `RegExp` читают внутренний слот у `this`, а `this` — прокси. Ловушка `get` отдаёт метод исправно, падает вызов. → в ловушке `get` привязывать методы к цели через `v.bind(target)`.',
    tone: 'warn',
  },
  {
    n: '05',
    t: 'Консоль Node показывает цель, а не ответы ловушек',
    code: "const p = new Proxy({ a: 1 }, { get: () => 42 });\nconsole.log(p);         // Node 24: { a: 1 }\n                        // Node 26: Proxy({ a: 1 })\nJSON.stringify(p);      // '{\"a\":42}'",
    d: '`console.log` в Node печатает цель напрямую и ловушек не зовёт: так он не вызывает побочных эффектов при отладке. Поэтому прокси, который «отдаёт 42», в консоли показывает `1`. Node 26 хотя бы помечает обёртку — `Proxy({ a: 1 })`, а Node 24 печатает цель как обычный объект, и прокси от него не отличить. → для проверки поведения читать свойства явно; `util.inspect(p, { showProxy: true })` покажет цель и handler раздельно.',
  },
  {
    n: '06',
    t: 'Прокси внутри обычного объекта',
    code: 'const item = new Proxy({ n: 1 }, {});\nstructuredClone({ item })\n// DataCloneError — ни одной ловушки',
    d: 'Отказ приходит до чтения свойств, поэтому ни один handler его не исправит: проблема в самом объекте-прокси. То же с `postMessage` и IndexedDB. Проверьте и вложенные значения перед копированием.',
    tone: 'err',
  },
];

// ─── Источники и смежное ───────────────────────────────────────────────────────────────────

export const SET_SIDE_EFFECT_CODE = PITFALLS.find((item) => item.n === '02')!.code!;

export const SOURCES: Source[] = [
  {
    title: 'ECMA-262 · 10.5 Proxy Object Internal Methods and Internal Slots',
    href: 'https://tc39.es/ecma262/#sec-proxy-object-internal-methods-and-internal-slots',
    what: 'Тринадцать внутренних методов прокси и инварианты по каждой ловушке: почему прокси не может соврать про неконфигурируемое свойство.',
  },
  {
    title: 'ECMA-262 · The Reflect Object',
    href: 'https://tc39.es/ecma262/#sec-reflect-object',
    what: 'Тринадцать функций `Reflect` — по одной на внутренний метод.',
  },
  {
    title: 'ECMA-262 · OrdinarySetWithOwnDescriptor',
    href: 'https://tc39.es/ecma262/#sec-ordinarysetwithowndescriptor',
    what: 'Откуда три ловушки на одно присваивание: при чужом получателе запись идёт через его `[[GetOwnProperty]]` и `[[DefineOwnProperty]]`.',
  },
  {
    title: 'ECMA-262 · IsArray',
    href: 'https://tc39.es/ecma262/#sec-isarray',
    what: 'Единственная проверка, которая смотрит сквозь прокси на цель, — и отказывает, если прокси отозван.',
  },
  {
    title: 'HTML · StructuredSerializeInternal',
    href: 'https://html.spec.whatwg.org/multipage/structured-data.html#structuredserializeinternal',
    what: 'Шаги, на которых прокси получает `DataCloneError`: посторонний внутренний слот и экзотический объект.',
  },
  {
    title: 'MDN · Proxy',
    href: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy',
    what: 'Справочник по ловушкам с примерами и раздел о том, почему методы встроенных объектов и приватные поля не работают через прокси.',
  },
];

export const RELATED =
  'Смежное на сайте: [Объектная модель](/js/object-model/) — внутренние методы, дескрипторы, замки и `#`-поля, которые перехватывает и не может перехватить прокси. [Реактивность Vue](/frameworks/vue-reactivity/#reactive) — как отследить чтения через прокси и обновить подписки. [Транспиляция](/tooling/transpilation/) — почему прокси нельзя перенести в старый движок. [Копирование и сериализация, раздел «Structured clone по шагам»](/js/serialization/#s4) — алгоритм `structuredClone`: что ещё он теряет и на чём падает; там же `JSON.stringify` по шагам.';
