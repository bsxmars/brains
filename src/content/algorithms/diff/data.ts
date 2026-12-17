import type { ConceptDiagramData } from '@/shared/ui/concept-diagram';
import type { GlossaryTerm, Pitfall, Prereq, Source } from '@/entities/lesson';
import type { DiffPair, MoveScenario } from '@/widgets/diff-lab/model/types';

/**
 * Данные темы «Diff: как git и фреймворки находят разницу».
 *
 * Тема написана 2026-10-01, первой в направлении «Алгоритмы во фронтенде».
 *
 * ── Стенд ─────────────────────────────────────────────────────────────────────────────────
 * Пакет `diff` (jsdiff) **9.0.0**, git **2.44.0**, Vue **3.5.47** (`@vue/runtime-core`),
 * React и react-dom **19.3.1**, happy-dom **21.0.4**, Node 26.8.2 — всё из `node_modules`
 * проекта и системы, декабрь 2026. Скрипты стенда — в scratchpad агента (`agent-diff/`).
 *
 * Что снято и чем пересобирается в `tests/unit/diff.test.ts`:
 *   — `MYERS_CODE` сверен с `diffArrays` из jsdiff на 2000 случайных парах (алфавит 2–4 буквы,
 *     длина 0–14): совпало **не только число правок, но и сам скрипт** — 2000 из 2000.
 *     Тест повторяет сверку на своих парах, на `diffChars` и на строках фикстуры;
 *   — пример из статьи Майерса `ABCABBA → CBABAC`: D = 5, снимки `v` по шагам (`V_ROWS`);
 *   — цена: файл `@vue/runtime-core/dist/runtime-core.cjs.js` (9 214 строк) с тремя правками
 *     (замена строки 1001, удаление 3001, вставка перед 5001). Таблица LCS — 9 214² = 84 897 796
 *     клеток; `myers` с массивами за `Proxy`, считающим чтения элементов, — 27 664 чтения
 *     (вместе с обратным путём). Это счёт операций, не время: таймеров на стенде нет;
 *   — git: `git diff --no-index --diff-algorithm=myers|minimal|patience|histogram` на фикстуре
 *     `GIT_OLD`/`GIT_NEW`. `myers` и `minimal` дали одно и то же (7 −, 7 +), `patience`
 *     и `histogram` — одно и то же (9 −, 9 +). Хвост вывода с первой строки `@@` — дословно;
 *   — `LIS_CODE` совпал с `getSequence` из исходника Vue (функция вырезана из
 *     `runtime-core.cjs.js` и собрана `new Function`, наружу Vue её не экспортирует) на 2000
 *     случайных перестановках 1…n — **те же индексы**, а не только длина;
 *   — перемещения: настоящие Vue и React рендерят `<ul>` с `<li key>` в happy-dom,
 *     `Node.prototype.insertBefore/appendChild` подменены счётчиком; «перемещение» — вызов,
 *     у которого узел уже был ребёнком того же `<ul>`. `vueMoves` и `reactMoves` совпали
 *     с обоими фреймворками по набору и **порядку** узлов на сценариях `MOVE_SCENARIOS`
 *     и на 300 случайных парах (с удалениями и новыми ключами);
 *   — 1000 случайных перестановок 10 ключей (ГПСЧ Лемера, зерно 2026): Vue в среднем 5,681
 *     перемещения, React 7,138; поровну в 232 случаях, React больше — в 768, меньше — ни разу;
 *     максимум React 9 (n − 1), Vue 7. На всех 1000: перемещений у Vue = n − LIS, а `myers`
 *     по тем же ключам даёт ровно вдвое больше правок.
 *
 * Из документации и исходников, без проверки запуском: устройство patience (уникальные строки,
 * LIS, рекурсия между якорями) — по записи Брэма Коэна; «histogram опирается и на редкие
 * строки» и «`--minimal` тратит больше времени ради минимума» — по документации git; переход
 * patience на обычного Майерса там, где уникальных строк нет, — по исходнику git
 * (`xdiff/xpatience.c`), не проверено. Что алгоритмы **выдают** на фикстуре — снято.
 * «В непрерывной серии правок этой реализации удаления раньше вставок» — проверено на 5000 случайных парах (в тесте —
 * на своих).
 */

// ─── Зачин ─────────────────────────────────────────────────────────────────────────────────

export const GLOSSARY: GlossaryTerm[] = [
  {
    k: 'скрипт правок',
    d: 'Список шагов для перехода от старой версии к новой. Он показывает, какие элементы оставить, какие удалить и какие вставить.',
  },
  {
    k: 'D — число правок',
    d: 'Сумма удалений и вставок в кратчайшем скрипте. Например, если нужно удалить одну букву и вставить другую, D = 2.',
  },
  {
    k: 'подпоследовательность',
    d: 'Элементы, взятые из последовательности по порядку, но не обязательно подряд. `ACE` — подпоследовательность `ABCDE`, а `CA` — нет.',
  },
  {
    k: 'LCS',
    d: 'Longest common subsequence — наибольшая общая подпоследовательность двух последовательностей. Это то, что скрипт правок может оставить на месте.',
  },
  {
    k: 'LIS',
    d: 'Longest increasing subsequence — наибольшая возрастающая подпоследовательность одного массива чисел. Vue использует её, чтобы выбрать узлы, которые можно не двигать.',
  },
  {
    k: 'ключ (`key`)',
    d: 'Метка элемента списка в шаблоне. По ней фреймворк узнаёт тот же элемент в новом списке, где бы тот ни оказался.',
  },
];

/** Строки одного блока обычного git diff для pets.txt, без заголовка @@. */
export const GIT_PET_DIFF = `-кот
+кит
 пёс`;

export const GIT_COMPARISONS = [
  ['`git diff`', 'индекс → файл на диске', 'кит → лис'],
  ['`git diff --cached`', 'последний коммит → индекс', 'кот → кит'],
  ['`git diff HEAD`', 'последний коммит → файл на диске', 'кот → лис'],
];

export const PREREQ_NOTE =
  'Тема опирается на две вещи из других тем и на одну, которой на сайте нет, — она объяснена прямо на карточке.';

export const PREREQ: Prereq[] = [
  {
    t: 'Оценка «O-большое»',
    d: '`O(n·m)` значит: работа растёт как произведение длин. Два файла по 10 000 строк — сто миллионов шагов. `O((n+m)·D)` — работа растёт с длиной файлов, умноженной на число правок, и при мелкой правке почти линейна.',
    tone: 'info',
  },
  {
    t: 'Ключи в списках',
    d: 'В React и Vue у элементов списка есть `key`. Без ключа элементы сопоставляются по позиции, с ключом — по имени. От этого зависит, сохранит ли элемент своё состояние.',
    href: '/frameworks/react-rerender/#s3',
    hrefLabel: '«Ре-рендеринг в React», раздел «Ключи»',
    tone: 'info',
  },
  {
    t: 'Рендерер сравнивает два дерева',
    d: 'Фреймворк держит прошлое дерево элементов и строит новое; в DOM уходит только разница. Как устроено это сравнение целиком — тема отдельная; здесь нужен только его кусок про списки.',
    href: '/frameworks/vue-patch-internals/#s2',
    hrefLabel: '«Vue 3 изнутри: рендерер и patch», раздел «mount и patch»',
    tone: 'info',
  },
];

// ─── Раздел 1. Задача: скрипт правок ───────────────────────────────────────────────────────

/** Пример из статьи Майерса (1986) — сквозной для разделов про LCS и Майерса. */
export const PAIR_A = 'ABCABBA';
export const PAIR_B = 'CBABAC';

/** Скрипт, который выдаёт `myers` на сквозном примере; совпадает с jsdiff. Сверяется тестом. */
export const SCRIPT_PRINT = `было:   A B C A B B A
стало:  C B A B A C

скрипт: −A −B  C +B  A  B −B  A +C
D = 5: три удаления, две вставки
оставлено: C A B A — 4 элемента`;

export const SCRIPT_FORMULA_NOTE =
  'Без знака записаны сохранённые буквы. Обе строки содержат цепочку `C A B A`. Из семи старых букв удаляем три, к четырём оставленным добавляем две. Всего пять правок. Если длины строк — n и m, а длина LCS — L, получим **D = (n − L) + (m − L)**.';

// ─── Раздел 2. LCS и таблица ───────────────────────────────────────────────────────────────

export const LCS_CODE = `// t[i][j] — длина наибольшей общей подпоследовательности
// у первых i элементов a и первых j элементов b.
function lcsTable(a, b) {
  const t = [];
  for (let i = 0; i <= a.length; i++) t.push(new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      t[i][j] = a[i - 1] === b[j - 1]
        ? t[i - 1][j - 1] + 1                    // совпали — берём оба
        : Math.max(t[i - 1][j], t[i][j - 1]);    // иначе лучшее из двух
    }
  }
  return t;   // ответ — в правом нижнем углу: t[a.length][b.length]
}`;

/** Таблица `lcsTable(PAIR_A, PAIR_B)`; печатается тестом тем же форматом и сверяется. */
export const LCS_TABLE_PRINT = `      C  B  A  B  A  C
   0  0  0  0  0  0  0
A  0  0  0  1  1  1  1
B  0  0  1  1  2  2  2
C  0  1  1  1  2  2  3
A  0  1  1  2  2  3  3
B  0  1  2  2  3  3  3
B  0  1  2  2  3  3  3
A  0  1  2  3  3  4  4`;

export const LCS_TABLE_NOTE =
  'Вдоль края подписаны буквы двух строк. Нули соответствуют пустому началу. В правом нижнем углу стоит 4 — максимальная длина общей цепочки. Чтобы восстановить её, идём от этой клетки назад. При совпадении записываем букву и шагаем по диагонали. Иначе выбираем соседа сверху или слева с большим значением. При равенстве можно выбрать любого из двух.';

/** Стенд: runtime-core Vue 3.5.47, три правки. Сверяется тестом. */
export const COST = {
  file: '@vue/runtime-core/dist/runtime-core.cjs.js',
  lines: 9214,
  d: 4,
  cells: 84_897_796,
  reads: 27_664,
};

export const COST_ROWS = [
  { k: 'таблица LCS', v: '84 897 796 клеток', d: 'Заполняется вся, сколько бы ни изменилось: 9 214 × 9 214. Числа по 4 байта — около 340 МБ, и всю таблицу надо держать до обратного хода.' },
  { k: 'Майерс', v: '27 664 чтения', d: 'Столько раз алгоритм прочитал строки за время поиска и восстановления пути. Большинство строк совпало, поэтому понадобилось всего четыре правки.' },
];

export const COST_NOTE =
  'В каждой версии файла Vue по 9 214 строк. Одну строку заменили, одну удалили и одну вставили. Это четыре правки. Для таблицы посчитаны заполненные клетки, для Майерса — обращения к строкам файла.';

// ─── Раздел 3. Майерс ──────────────────────────────────────────────────────────────────────

export const PLAIN_GRAPH =
  'На сетке каждая точка показывает, сколько букв мы уже прочитали в обоих словах. Шаг вправо означает «удалить букву», вниз — «вставить». Если буквы совпали, можно пройти по диагонали и сохранить букву без правки. В правом нижнем углу оба слова прочитаны до конца.';

export const MYERS_CODE = `// Кратчайший скрипт правок: только «удалить» и «вставить».
// x — позиция в a, y — позиция в b, диагональ k = x − y.
function myers(a, b) {
  const n = a.length, m = b.length;
  const v = { 1: 0 };      // v[k] — самый дальний x на диагонали k
  const trace = [];        // trace[d] — снимок v после шага d
  for (let d = 0; d <= n + m; d++) {
    for (let k = -d; k <= d; k += 2) {
      // На диагональ k приходят сверху (вставка, с k + 1)
      // или слева (удаление, с k − 1) — берём того, кто ушёл дальше.
      const down = k === -d || (k !== d && v[k - 1] < v[k + 1]);
      let x = down ? v[k + 1] : v[k - 1] + 1;
      let y = x - k;
      // Пока элементы совпадают, идём по диагонали без новых правок.
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[k] = x;
      if (x >= n && y >= m) {
        trace.push({ ...v });
        return { d, script: backtrack(trace, a, b), trace };
      }
    }
    trace.push({ ...v });
  }
}

// Обратный путь: из (n, m) к (0, 0) по снимкам v.
function backtrack(trace, a, b) {
  let x = a.length, y = b.length;
  const script = [];
  for (let d = trace.length - 1; d > 0; d--) {
    const v = trace[d - 1], k = x - y;     // v — каким он был перед шагом d
    const down = k === -d || (k !== d && v[k - 1] < v[k + 1]);
    const prevK = down ? k + 1 : k - 1;
    const prevX = v[prevK], prevY = prevX - prevK;
    while (x > prevX && y > prevY) { x--; y--; script.push(['=', a[x]]); }
    if (down) { y--; script.push(['+', b[y]]); }
    else { x--; script.push(['-', a[x]]); }
  }
  while (x > 0) { x--; script.push(['=', a[x]]); }   // начальная змейка
  return script.reverse();
}`;

export const MYERS_NOTE =
  'Координата x показывает, сколько букв прочитано в старом слове, y — в новом. На одной диагонали разность `k = x − y` постоянна. После каждой вставки или удаления алгоритм проходит все совпадающие буквы. Для каждой диагонали в `v[k]` достаточно хранить самый дальний достигнутый x при данном числе правок. Сохранив значения после каждого шага, можно пройти от конца назад и выписать сами правки.';

/**
 * Фронт по шагам для `myers(PAIR_A, PAIR_B)` — строки собирает тест из `trace` через
 * `frontier` (`widgets/diff-lab/model/run.ts`) тем же форматом и сверяет с этим литералом.
 */
export const V_ROWS: string[][] = [
  ['0', 'k = 0: (0, 0)'],
  ['1', 'k = −1: (0, 1) · k = 1: (1, 0)'],
  ['2', 'k = −2: (2, 4) · k = 0: (2, 2) · k = 2: (3, 1)'],
  ['3', 'k = −3: (3, 6) · k = −1: (4, 5) · k = 1: (5, 4) · k = 3: (5, 2)'],
  ['4', 'k = −4: за краем · k = −2: (4, 6) · k = 0: (5, 5) · k = 2: (7, 5) · k = 4: (7, 3)'],
  ['5', 'k = −5: за краем · k = −3: за краем · k = −1: (5, 6) · k = 1: (7, 6)'],
];

export const V_NOTE =
  'После двух удалений, `A` и `B`, совпадает первая `C`. Так путь доходит до точки (3, 1). Правый нижний угол (7, 6) впервые достигнут после пяти правок. Точки за краем уже вышли за границу строки.';

export const DEMO_PAIRS: DiffPair[] = [
  { id: 'kit', label: 'кот → кит', a: 'кот', b: 'кит' },
  { id: 'paper', label: 'Пример Майерса', a: PAIR_A, b: PAIR_B },
  { id: 'wagon', label: 'вагон → огонь', a: 'вагон', b: 'огонь' },
  { id: 'cat', label: 'кошка → окошко', a: 'кошка', b: 'окошко' },
  { id: 'diff', label: 'diff → delta', a: 'diff', b: 'delta' },
];

export const DEMO_CAPTION =
  'Совпадающие буквы позволяют идти по диагонали бесплатно. Шаг по горизонтали или вертикали стоит одну правку. У пары `кот → кит` два шага по диагонали отвечают за `к` и `т`, а между ними нужны удаление и вставка.';

export const COMPLEXITY_NOTE =
  'Если строки имеют длины n и m, а кратчайший скрипт содержит D правок, время поиска ограничено **O((n + m)·(D + 1))**. При нескольких правках объём работы растёт примерно как суммарная длина строк. При множестве различий время может вырасти до квадратичного. В этой реализации снимки для обратного хода занимают O((D + 1)²) памяти.';

// ─── Раздел 4. git diff ────────────────────────────────────────────────────────────────────

export const GIT_OLD = `function load(id) {
  const res = fetch(url(id));
  if (!res.ok) {
    return null;
  }
  return res.json();
}

function save(item) {
  const res = post(url(item.id), item);
  if (!res.ok) {
    return null;
  }
  return item;
}
`;

export const GIT_NEW = `function save(item) {
  const res = post(url(item.id), item);
  if (!res.ok) {
    throw new Error('save');
  }
  return item;
}

function remove(id) {
  const res = del(url(id));
  if (!res.ok) {
    return null;
  }
  return id;
}
`;

export const GIT_CHANGE_NOTE =
  'В файле `api.js` автор удалил функцию `load`, добавил `remove` и поправил одну строку в сохранившейся `save`. Вместо `return null` она теперь выбрасывает ошибку.';

/**
 * Вывод `git diff --no-index --diff-algorithm=myers` с первой строки `@@`. Сверяется тестом.
 * Неизменённая пустая строка в выводе git — один пробел; он записан `\x20`, чтобы редактор
 * не срезал его как хвостовой.
 */
export const GIT_MYERS = `@@ -1,15 +1,15 @@
-function load(id) {
-  const res = fetch(url(id));
+function save(item) {
+  const res = post(url(item.id), item);
   if (!res.ok) {
-    return null;
+    throw new Error('save');
   }
-  return res.json();
+  return item;
 }
\x20
-function save(item) {
-  const res = post(url(item.id), item);
+function remove(id) {
+  const res = del(url(id));
   if (!res.ok) {
     return null;
   }
-  return item;
+  return id;
 }`;

/** То же с `--diff-algorithm=patience`; `histogram` выдаёт ровно это же. Сверяется тестом. */
export const GIT_PATIENCE = `@@ -1,15 +1,15 @@
-function load(id) {
-  const res = fetch(url(id));
-  if (!res.ok) {
-    return null;
-  }
-  return res.json();
-}
-
 function save(item) {
   const res = post(url(item.id), item);
   if (!res.ok) {
-    return null;
+    throw new Error('save');
   }
   return item;
 }
+
+function remove(id) {
+  const res = del(url(id));
+  if (!res.ok) {
+    return null;
+  }
+  return id;
+}`;

export const GIT_ROWS = [
  { k: '`myers` (по умолчанию)', v: '7 − / 7 +', d: 'Общие проверки и скобки связали строки из разных функций.' },
  { k: '`minimal`', v: '7 − / 7 +', d: 'Git тратит больше усилий на поиск минимума. Здесь результат совпал с обычным diff.' },
  { k: '`patience`', v: '9 − / 9 +', d: 'Уникальные строки помогли сохранить границы функции save.' },
  { k: '`histogram`', v: '9 − / 9 +', d: 'Опорой могут служить и редко встречающиеся строки. Здесь вывод совпал с patience.' },
];

/** Строки, которые встречаются ровно один раз в каждом файле. Сверяется тестом. */
export const UNIQUE_LINES = ['function save(item) {', '  const res = post(url(item.id), item);', '  return item;', ''];

/** Якоря patience: LIS по позициям уникальных строк. Пустая строка выпадает. Сверяется тестом. */
export const ANCHORS = ['function save(item) {', '  const res = post(url(item.id), item);', '  return item;'];

export const PATIENCE_STEPS = [
  { k: '1. Уникальные строки', d: 'Берутся строки, которые встречаются ровно по одному разу и в старом файле, и в новом. Здесь их четыре: заголовок `save`, строка с `post`, `return item;` и пустая строка между функциями. Строки `}` и `if (!res.ok) {` повторяются, поэтому пока их пропускаем.' },
  { k: '2. Строки в прежнем порядке', d: 'Уникальные строки выстраиваются по порядку в новом файле, и под каждой пишется её номер в старом: 9, 10, 14, 8. Из этих номеров берётся наибольшая возрастающая подпоследовательность — та же LIS, что ищет Vue для списков: 9, 10, 14. Пустая строка выпала: в старом файле она стояла **до** `save`, в новом — после. Оставшиеся три — якоря.' },
  { k: '3. Между якорями', d: 'Промежутки между опорными строками Git сравнивает тем же способом. Например, между `post` и `return item;` строка `if (!res.ok) {` уже встречается по разу и сама становится якорем. Где уникальных строк не осталось совсем, Git сравнивает этот фрагмент алгоритмом Майерса.' },
];

// ─── Раздел 5. Списки с ключами ────────────────────────────────────────────────────────────

export const PERM_NOTE =
  'В новом порядке `F A B C D E` старые индексы равны `5, 0, 1, 2, 3, 4`. Цепочка `0, 1, 2, 3, 4` уже возрастает. Можно сохранить все пять её узлов и передвинуть только `F`. Для перестановки n узлов с уникальными ключами минимум перемещений равен n минус длина самой длинной возрастающей цепочки (LIS).';

export const LIS_CODE = `// Наибольшая возрастающая подпоследовательность за O(n log n).
// Возвращает индексы элементов arr, а не сами значения.
function lis(arr) {
  const tails = [];               // tails[len] — индекс наименьшего хвоста
                                  // цепочки длины len + 1
  const prev = new Array(arr.length);   // предшественник в цепочке
  for (let i = 0; i < arr.length; i++) {
    // двоичный поиск: первая цепочка, чей хвост не меньше arr[i]
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[tails[mid]] < arr[i]) lo = mid + 1; else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;                // arr[i] — новый, меньший хвост длины lo + 1
  }
  // Восстановить цепочку с конца по ссылкам prev.
  const seq = new Array(tails.length);
  for (let len = tails.length, i = tails.at(-1); len-- > 0; i = prev[i]) seq[len] = i;
  return seq;
}`;

export const VUE_MOVES_CODE = `// Какие узлы переставит Vue: края, затем LIS по середине.
// Ключи уникальны; возвращает ключи, которые двигаются, и новые.
function vueMoves(oldKeys, newKeys) {
  let i = 0, e1 = oldKeys.length - 1, e2 = newKeys.length - 1;
  while (i <= e1 && i <= e2 && oldKeys[i] === newKeys[i]) i++;       // с начала
  while (i <= e1 && i <= e2 && oldKeys[e1] === newKeys[e2]) e1--, e2--; // с конца
  const moved = [], mounted = [];
  // Середина: для каждого нового узла — его индекс в старом списке
  // (+1, чтобы 0 значил «узла не было»).
  const oldIndex = new Map(oldKeys.map((k, idx) => [k, idx]));
  const toOld = [];
  for (let j = i; j <= e2; j++) {
    const o = oldIndex.get(newKeys[j]);
    toOld.push(o === undefined ? 0 : o + 1);
  }
  // Кто в возрастающей цепочке старых индексов — стоит правильно.
  // Новые узлы (нули) в цепочку не берём: их всё равно вставлять.
  const old = [];
  toOld.forEach((o, j) => { if (o > 0) old.push(j); });
  const stay = new Set(lis(old.map((j) => toOld[j])).map((idx) => old[idx]));
  // Справа налево: якорь — уже поставленный правый сосед.
  for (let j = toOld.length - 1; j >= 0; j--) {
    const key = newKeys[i + j];
    if (toOld[j] === 0) mounted.push(key);
    else if (!stay.has(j)) moved.push(key);
  }
  return { moved, mounted };
}`;

export const REACT_MOVES_CODE = `// Какие узлы переставит React: один проход слева направо.
function reactMoves(oldKeys, newKeys) {
  const oldIndex = new Map(oldKeys.map((k, idx) => [k, idx]));
  let lastPlacedIndex = 0;       // самый правый старый индекс среди оставленных
  const moved = [], mounted = [];
  for (const key of newKeys) {
    const o = oldIndex.get(key);
    if (o === undefined) mounted.push(key);              // новый узел
    else if (o < lastPlacedIndex) moved.push(key);       // стоял левее — двигаем
    else lastPlacedIndex = o;                            // остаётся, отметка правее
  }
  return { moved, mounted };
}`;

export const FRAMEWORK_FACTS = [
  { t: 'Vue передвинет `F`', d: 'Vue находит самую длинную цепочку узлов, которые сохранили взаимный порядок. Здесь это `A B C D E`. Чтобы получить `F A B C D E`, достаточно поставить `F` перед `A`.' },
  { t: 'React передвинет пять узлов', d: 'React читает новый список слева направо. Первым идёт `F`, и React запоминает его прежний индекс — 5. Все следующие узлы раньше стояли левее. React по очереди ставит их после `F`. Получается тот же список за пять перемещений.' },
];

export const MOVE_SCENARIOS: MoveScenario[] = [
  { id: 'last-first', label: 'последний в начало', from: 'ABCDEF', to: 'FABCDE', vue: 'F', react: 'ABCDE' },
  { id: 'prepend', label: 'новый в начало', from: 'ABCDEF', to: 'XABCDEF', vue: '', react: '' },
  { id: 'first-last', label: 'первый в конец', from: 'ABCDEF', to: 'BCDEFA', vue: 'A', react: 'A' },
  { id: 'swap', label: 'обмен двух', from: 'ABCDEF', to: 'AECDBF', vue: 'BE', react: 'CDB' },
  { id: 'pairs', label: 'пары местами', from: 'ABCDEF', to: 'BADCFE', vue: 'FDB', react: 'ACE' },
  { id: 'rotate', label: 'два в конец', from: 'ABCDEF', to: 'CDEFAB', vue: 'BA', react: 'AB' },
  { id: 'reverse', label: 'разворот', from: 'ABCDEF', to: 'FEDCBA', vue: 'BCDEF', react: 'EDCBA' },
];

export const RANDOM_STATS = { n: 10, runs: 1000, seed: 2026, vueAvg: 5.681, reactAvg: 7.138, equal: 232, reactWorse: 768, reactMax: 9, vueMax: 7 };

export const RANDOM_NOTE =
  'На 1000 случайных перестановках 10 ключей Vue в среднем двигал **5,7** узла, React — **7,1**. Поровну вышло в 232 случаях, React больше — в 768, меньше — ни разу: у Vue на перестановках всегда минимум. Худший случай React — 9 из 10, то есть n − 1: так выходит, когда в начало уезжает узел из самого конца.';

export const MOVE_CAPTION =
  'Число под буквой — прежняя позиция узла. Счётчик показывает, сколько старых узлов фреймворк передвинул. Вставка новой буквы в этот счёт не входит.';

// ─── Тонкие места ──────────────────────────────────────────────────────────────────────────

export const PITFALLS: Pitfall[] = [
  {
    n: '01', t: 'У одной пары может быть несколько кратчайших скриптов',
    d: 'Из `АБ` можно получить `БА`, сохранив любую из двух букв. Оба варианта требуют удаления и вставки. Когда правки идут подряд без совпадений, в нашей реализации удаления всегда идут раньше вставок. Это правило выбора одного из равных вариантов.',
  },
  {
    n: '02', t: 'Индекс меняется при перестановке',
    d: 'Если ключ задачи — её номер в списке, после сортировки под тем же номером может оказаться другая задача. Тогда введённый в строку текст может остаться на прежнем месте. Постоянный ID связывает строку с самой задачей.',
    tone: 'warn',
  },
  {
    n: '03', t: 'Новый узел не участвует в поиске LIS',
    d: 'При переходе `ABC → BCXA` узел `X` нужно создать. Если старые позиции считать с единицы, получим `[2, 3, 0, 1]`, где ноль означает новый узел. Vue пропускает эту метку. Тогда цепочка `2, 3` сохраняет `B` и `C`, а передвинуть нужно только `A`.',
  },
];

export const SOURCES: Source[] = [
  {
    title: 'E. W. Myers — An O(ND) Difference Algorithm and Its Variations (Algorithmica, 1986)',
    href: 'https://doi.org/10.1007/BF01840446',
    what: 'граф правок, диагонали, змейки, жадный алгоритм; пример `ABCABBA → CBABAC`',
  },
  {
    title: 'James Coglan — The Myers diff algorithm',
    href: 'https://blog.jcoglan.com/2017/02/12/the-myers-diff-algorithm-part-1/',
    what: 'пошаговый разбор с обратным ходом по снимкам `v`',
  },
  {
    title: 'git-diff — `--diff-algorithm`',
    href: 'https://git-scm.com/docs/git-diff',
    what: '`default`/`myers`, `minimal`, `patience`, `histogram`; git 2.44 на стенде',
  },
  {
    title: 'Bram Cohen — Patience Diff Advantages',
    href: 'https://bramcohen.livejournal.com/73318.html',
    what: 'идея patience: уникальные строки как якоря',
  },
  {
    title: 'jsdiff (пакет `diff`)',
    href: 'https://github.com/kpdecker/jsdiff',
    what: 'реализация Майерса на JS; с ней сверяется `myers` темы',
  },
  {
    title: 'Vue — `renderer.ts`',
    href: 'https://github.com/vuejs/core/blob/main/packages/runtime-core/src/renderer.ts',
    what: '`patchKeyedChildren` и `getSequence`',
  },
  {
    title: 'React — `ReactChildFiber.js`',
    href: 'https://github.com/facebook/react/blob/main/packages/react-reconciler/src/ReactChildFiber.js',
    what: '`reconcileChildrenArray`, `placeChild` и `lastPlacedIndex`',
  },
  {
    title: 'Longest increasing subsequence',
    href: 'https://en.wikipedia.org/wiki/Longest_increasing_subsequence',
    what: 'алгоритм за `O(n log n)` и связь с patience sorting',
  },
];

export const RELATED =
  'Смежное на сайте: [Vue 3 изнутри, раздел «С ключами»](/frameworks/vue-patch-internals/#s4) — `patchKeyedChildren` и `getSequence` по шагам. [React изнутри, раздел «Сверка»](/frameworks/react-internals/#s4) — `lastPlacedIndex` в мини-React. [Ре-рендеринг в React, раздел «Ключи»](/frameworks/react-rerender/#s3) — что ключ значит для состояния. [Монорепозиторий, раздел «Только изменённое»](/tooling/monorepo/#s4) — где ещё в работе фронтенда решает `git diff`. [CRDT](/algorithms/crdt/) — как правки нескольких редакторов сходятся без сервера. [Git изнутри](/tooling/git-internals/) — объекты, ветки как файлы, слияние и rebase. [Что внутри gzip](/algorithms/deflate/) — LZ77, коды Хаффмана и блоки DEFLATE по битам.';

/** Перенос и новая вставка сверены с реальными Vue/React в diff.test.ts. */
export const PREPEND_CASE = { from: 'ABCDEF', to: 'XABCDEF', mounted: 'X', moved: '' };
export const MECHANISM_DIAGRAM: ConceptDiagramData = {
  id: 'diff-prepend-or-move', title: 'Новый первый элемент и старый последний — разные операции',
  description: 'Во всех узлах один тип элемента и уникальные ключи. Считаются отдельно вставки новых DOM-узлов и перемещения уже существующих.',
  width: 700, height: 600,
  nodes: [
    { id: 'new', x: 10, y: 15, width: 280, height: 240, label: '`ABCDEF → XABCDEF`', detail: '`X` раньше не существовал. Старые индексы идут по возрастанию: 0, 1, 2, 3, 4, 5.', tone: 'info' },
    { id: 'insert', x: 410, y: 15, width: 280, height: 240, label: 'Vue и React: одна вставка', detail: 'Новый `X` добавлен. Перемещений существующих узлов: 0 у обоих.', tone: 'ok' },
    { id: 'old', x: 10, y: 345, width: 280, height: 240, label: '`ABCDEF → FABCDE`', detail: 'Все ключи уже были. Старый индекс первого узла — 5, затем идут 0, 1, 2, 3, 4.', tone: 'warn' },
    { id: 'move', x: 410, y: 345, width: 280, height: 240, label: 'Vue: 1; React: 5 перемещений', detail: 'Vue переносит `F`. React оставляет `F`, а узлы `A…E` отправляет за него.', tone: 'warn' },
  ],
  edges: [{ from: 'new', to: 'insert', label: 'новый ключ' }, { from: 'old', to: 'move', label: 'старый ключ' }],
  note: 'Обычное пополнение ленты сверху нельзя оценивать по худшему случаю перестановки существующего списка.',
};

export const PRACTICE_CASES = [
  { t: 'Ревью кода', d: 'Если после перестановки функций трудно увидеть правку внутри одной из них, попробуйте `git diff --diff-algorithm=histogram`. Посмотрите, какие строки Git выбрал как общие.' },
  { t: 'Список задач', d: 'При проверке сортировки проследите за одной задачей. Её ключ должен остаться тем же, а введённый в её строку текст — переместиться вместе с ней.' },
  { t: 'История документа', d: 'Если сохранились только две версии, diff поможет показать читателю изменения. Чтобы воспроизвести каждый шаг автора, редактору придётся записывать действия во время ввода.' },
];
