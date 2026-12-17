import type { ConceptDiagramData } from '@/shared/ui/concept-diagram';
import type { GlossaryTerm, Pitfall, Prereq, Source } from '@/entities/lesson';

/**
 * Данные темы «Звук: Web Audio API».
 *
 * Редакторский проход: политика autoplay отделена от снимка стенда; 128 — значение
 * по умолчанию, a-rate отделён от k-rate. Схема эха использует параметры ECHO_CODE;
 * новые проверки automationRate, sampleRate и пустого входа ворклета — media-audio.spec.ts.
 * Firefox 155 не предоставляет automationRate: присваивание без проверки создавало обычное
 * свойство и не меняло расчёт; проверяется отдельным выводом той же пробы.
 *
 * Тема написана 2026-11-03. Видео (`<video>`, кодеки, MSE) — в соседней медиатеме, здесь
 * `<audio>` упомянут одной фразой как источник графа. Микрофон и `getUserMedia` — в «WebRTC».
 *
 * ── Стенд ─────────────────────────────────────────────────────────────────────────────────
 * Playwright 1.63: headless Chromium 153.0.8010.12 (обязательный), Firefox 155, WebKit 26.6,
 * macOS arm64. Каждый пример с выводом исполняет `tests/e2e/media-audio.spec.ts` — той же
 * строкой, что видит читатель: страница и файлы отдаются маленьким `node:http` на `localhost`.
 * Почему не `page.route`, как в соседних спеках: два препятствия, оба сняты запуском.
 *   — `audioWorklet` есть только в безопасном контексте: на `http://a.test` его нет
 *     (`undefined`) во всех трёх движках, а `AudioContext` там создаётся;
 *   — на `https://a.test` через `page.route` Chromium модуль ворклета не получает:
 *     `AbortError: Failed to load worklet module script … (Network error)` — запрос ворклета
 *     мимо перехвата. `localhost` — безопасный контекст, и сервер настоящий.
 * Звук: `tests/fixtures/media-audio/tone-440.wav` — ffmpeg 8, синус 440 Гц, 44 100 Гц, моно,
 * 16 бит, 0,1 с, 8 898 байт (`ffmpeg -f lavfi -i sine=frequency=440:sample_rate=44100:duration=0.1
 * -ac 1 -c:a pcm_s16le tone-440.wav`). Амплитуда синуса ffmpeg по умолчанию — 1/8 (пик 0.125).
 * Каталог проб — `scratchpad/au/` (`p1…p10.mjs`).
 *
 * ⚠️ Ловушка стенда: `page.evaluate` в Playwright **считается жестом пользователя**
 * (`navigator.userActivation.hasBeenActive === true` внутри него) — контекст, созданный там,
 * сразу `running` во всех трёх движках. Поведение без жеста снимается только кодом, который
 * страница исполняет сама (`<script>`), а жест — настоящим `page.click`.
 *
 * Что снято пробами:
 *   — без жеста: `new AudioContext()` → `suspended`, `resume()` не выполняется и не
 *     отклоняется (через секунду промис висит), `currentTime` = 0. После `page.click` тот же,
 *     ранее вызванный `resume()` выполняется (раньше нового), состояние `running`. Одинаково
 *     в Chromium, Firefox и WebKit. Флаги `--autoplay-policy=…` в Chromium на это не влияют.
 *     В консоль: Chromium — предупреждение «The AudioContext was not allowed to start…»,
 *     Firefox — два предупреждения, WebKit — ничего;
 *   — `new AudioContext()` в обработчике настоящего клика: Chromium — сразу `running`,
 *     Firefox и WebKit — `suspended`, а `running` становится чуть позже. В WebKit, пока
 *     главный поток занят, этот переход не случается: созданный в клике контекст без
 *     `await ctx.resume()` за 300 мс занятого цикла не вызвал `process()` ни разу. Новый
 *     узел ворклета в WebKit тоже включается не сразу (1 вызов за 300 мс занятости сразу после
 *     создания), поэтому `BUSY_CODE` ждёт первого отчёта из `process()`. В Chromium
 *     при 48 000 Гц сразу после старта получалось 41–63 вызова, после прогрева 500 мс
 *     — 112. Тест media-audio.spec.ts и листинг используют один и тот же прогрев;
 *   — эхо на `DelayNode` 10 мс: ненулевые сэмплы ровно `0: 1` и `480: 0.5` (Chromium, Firefox);
 *     WebKit даёт ещё `479: 0.0000054` и `480: 0.49999` — задержка там интерполируется;
 *   — фильтр нижних частот 1000 Гц: 440 Гц −28 → −27 дБ, 6000 Гц −28 → −59 дБ (Chromium,
 *     WebKit; одинаково). У Firefox нет `OfflineAudioContext.prototype.suspend`;
 *   — остановка синуса 440 Гц на 50-й мс: `gain.value = 0` — скачок 0.977 на сэмпле 2432
 *     (блок 19 × 128: `suspend(0.05)` округлён вверх до границы блока); линейный спуск за 10 мс —
 *     0.058, это наибольший шаг самой синусоиды: 2π·440/48000 = 0.0576;
 *   — `linearRampToValueAtTime(0, 0.1)` без якоря: 1 → 0.75 → 0.5 → 0.25 → 0 от нуля,
 *     во всех трёх; `exponentialRampToValueAtTime(0, …)` — `RangeError` во всех трёх;
 *   — `ConstantSourceNode.start(0.01).stop(0.02)` — единицы на сэмплах 480…959 ровно;
 *   — `suspend(0.001)` останавливает на 128-м кадре, `suspend(0.003)` — на 256-м;
 *   — живой контекст: за 50 мс занятого цикла `currentTime` в Chromium принимает 16 разных
 *     значений, все кратны 128 кадрам, шаги 128 и 256; в WebKit 20 значений, шаги по 128;
 *     в Firefox — одно значение на всю задачу;
 *   — `baseLatency` при `latencyHint` interactive / balanced / playback: Chromium 0.00533 /
 *     0.01 / 0.02133 с (256 / 480 / 1024 кадра); Firefox 0 у всех; WebKit 0.00267 у всех.
 *     `outputLatency` Chromium: 0 до первого блока, затем 0.016; Firefox ≈0.0128; WebKit ≈0.0051.
 *     Первый замер на устройстве 48 000 Гц, повторный — 44 100 Гц (см. LATENCY_ROWS).
 *   — `renderQuantumSize`: в Chromium 153 есть (128; с `renderSizeHint: 256` — 256), в Firefox
 *     и WebKit свойства нет;
 *   — ворклет: блок 128 сэмплов, 1280 кадров — 10 вызовов `process()`, константа 0.8 → 0.4;
 *     в глобальной области ворклета нет `setTimeout`, `fetch`, `performance`, `queueMicrotask`,
 *     `window`; `Atomics` есть; `TextDecoder` — только в WebKit;
 *   — главный поток занят 300 мс: `process()` за это время вызван 110–114 раз при ожидаемых
 *     0.3 × 48000 / 128 ≈ 113 (Chromium, Firefox, WebKit). Тест держит отношение, не число;
 *   — `decodeAudioData`: файл 44 100 Гц в контексте 48 000 → 4800 сэмплов, 0.1 с; в
 *     `OfflineAudioContext` на 44 100 — 4410. Буфер после декодирования отсоединён (0 байт)
 *     в Chromium и Firefox, в WebKit — нет (8898). Мусор вместо файла — `EncodingError`;
 *   — круг из двух `GainNode` без задержки Chromium не глушит (пик 2, а не 0, как просит
 *     спецификация), поэтому о кругах в графе тема молчит;
 *   — `createMediaElementSource` второй раз на тот же `<audio>` — `InvalidStateError` в Chromium
 *     и WebKit; Firefox второй источник создаёт молча.
 */

// ─── Вводный раздел ────────────────────────────────────────────────────────────────────────

export const GLOSSARY: GlossaryTerm[] = [
  {
    k: 'сэмпл',
    d: 'Одно число — мгновенная амплитуда сигнала, обычно от −1 до 1. Звук в Web Audio — это длинный ряд таких чисел в `Float32Array`.',
  },
  {
    k: 'частота дискретизации',
    d: 'Сколько сэмплов приходится на секунду звука: 44 100 или 48 000. Свойство `sampleRate`. Сэмпл номер 480 при 48 000 Гц — это ровно 10 мс от начала.',
  },
  {
    k: 'кадр (sample frame)',
    d: 'Сэмплы всех каналов на один момент времени. В моно кадр — один сэмпл, в стерео — два. Длину буфера, задержку и границы блоков Web Audio считает в кадрах.',
  },
  {
    k: 'узел',
    d: 'Объект, который создаёт, меняет или слушает звук: генератор, громкость, фильтр, задержка. Узлы соединяют методом `connect`, и сигнал течёт по этим соединениям.',
  },
  {
    k: 'поток рендеринга звука',
    d: 'Отдельный поток браузера, который считает сэмплы для колонок. JS страницы работает в главном потоке и только описывает, что считать.',
  },
  {
    k: 'децибел, дБ',
    d: 'Уровень сигнала в логарифмической шкале. Минус 20 дБ — в 10 раз тише по амплитуде, минус 40 дБ — в 100 раз. `AnalyserNode` отдаёт уровни именно в дБ.',
  },
  {
    k: 'жест пользователя',
    d: 'Клик, нажатие клавиши или касание. Обработчик пользовательского действия — обычное место для resume(); разрешение автоматического запуска зависит от политики браузера и страницы.',
  },
];

export const PLAIN_AUDIO =
  'Для одной ноты достаточно соединить генератор с регулятором громкости, а регулятор — с выходом. Получается такая же цепочка, как у гитары с педалью и усилителем. Измените громкость среднего узла, и на выходе та же нота прозвучит тише.';

export const PREREQ_NOTE = 'Тема опирается на три вещи из соседних тем.';

export const PREREQ: Prereq[] = [
  {
    t: 'Типизированный массив',
    d: 'Сэмплы лежат в `Float32Array` — виде поверх буфера байтов. Файл приходит как `ArrayBuffer`.',
    href: '/js/binary-data/#s1',
    hrefLabel: '«Двоичные данные», раздел «Буфер и вид»',
    tone: 'info',
  },
  {
    t: 'Задача и цикл событий',
    d: 'Главный поток выполняет задачи по одной. Пока задача идёт, ни таймер, ни сообщение не обработаются.',
    href: '/js/event-loop/#s1',
    hrefLabel: '«Event Loop», раздел «Один оборот цикла, по шагам»',
    tone: 'info',
  },
  {
    t: 'Порт сообщений',
    d: 'Пара портов: что отправлено `postMessage` в один, приходит событием `message` в другой. Через такой порт говорят с ворклетом.',
    href: '/js/message-channel/#basics',
    hrefLabel: '«MessageChannel», раздел «Как это выглядит в коде»',
    tone: 'info',
  },
];

// ─── Раздел 1. Первый звук ─────────────────────────────────────────────────────────────────

export const FIRST_HTML = '<button>Сыграть</button>';

/** Исполняется тестом как `<script type="module">` под `FIRST_HTML`; клик — настоящий `page.click`. */
export const FIRST_CODE = `const ctx = new AudioContext();              // переиспользуется при следующих кликах
console.log('создан:', ctx.state);

document.querySelector('button').addEventListener('click', async () => {
  await ctx.resume();                          // запросить запуск из обработчика жеста
  console.log('после клика:', ctx.state);
  if (ctx.state !== 'running') return;

  const tone = new OscillatorNode(ctx, { frequency: 440 });   // нота ля
  const volume = new GainNode(ctx, { gain: 0.2 });            // амплитуда ×0.2
  tone.connect(volume).connect(ctx.destination);              // генератор → громкость → колонки

  const now = ctx.currentTime;
  tone.start(now);
  tone.stop(now + 0.3);                        // остановка через 0.3 с по часам контекста
  tone.onended = () => {
    tone.disconnect();
    volume.disconnect();
    console.log('доиграл');
  };
});`;

export const FIRST_OUT = `создан: suspended
после клика: running
доиграл`;

export const FIRST_NOTE =
  '`AudioContext` — сам звуковой движок: у него свои часы, своя частота дискретизации и выход на колонки `ctx.destination`. `OscillatorNode` рисует синусоиду нужной частоты, `GainNode` умножает каждый сэмпл на `gain`. `connect` возвращает узел, к которому подключили, поэтому цепочку пишут одной строкой. `start` и `stop` принимают **время по часам контекста**, а не задержку: «играй с `now`, замолчи в `now + 0.3`».';

export const ONE_SHOT_NOTE =
  'Генератор и проигрыватель буфера — одноразовые. Второй `start` на том же узле бросает `InvalidStateError`. Так задумано: на каждую ноту создают новый узел, а сами сэмплы — `AudioBuffer` — переиспользуют сколько угодно раз.';

export const AUTOPLAY_CODE = `const ctx = new AudioContext();
ctx.resume().then(() => console.log('первый resume выполнен'));
setTimeout(() => console.log('через секунду:', ctx.state, ctx.currentTime), 1000);

document.querySelector('button').onclick = async () => {
  await ctx.resume();
  console.log('после клика:', ctx.state);
};`;

export const AUTOPLAY_OUT = `через секунду: suspended 0
первый resume выполнен
после клика: running`;

export const AUTOPLAY_NOTE =
  'На свежих страницах стенда автозапуск не был предварительно разрешён. Контекст остался suspended, currentTime не рос, а первый resume ждал пользовательского действия. Это не универсальный исход: настройки, разрешения и политика браузера могут позволить запуск раньше. Запрашивайте resume в обработчике действия пользователя и учитывайте фактический ctx.state; не используйте предупреждение консоли как признак успеха или отказа.';

export const PLAIN_AUTOPLAY =
  'Создание звукового графа и разрешение его запустить — разные действия. Как собранный инструмент и разрешение начать концерт: узлы уже существуют, но контекст может оставаться на паузе, пока браузер не разрешит воспроизведение.';

// ─── Раздел 2. Граф узлов ──────────────────────────────────────────────────────────────────

export const NODE_ROWS: { k: string; v: string; w: string }[] = [
  { k: '`OscillatorNode`', v: 'источник', w: 'синус, квадрат, пила или треугольник нужной частоты' },
  { k: '`AudioBufferSourceNode`', v: 'источник', w: 'проигрывает готовые сэмплы из `AudioBuffer` — короткие звуки, декодированный файл' },
  { k: '`MediaElementAudioSourceNode`', v: 'источник', w: 'забирает звук из `<audio>` или `<video>`: длинную запись играет элемент, а граф её обрабатывает' },
  { k: '`ConstantSourceNode`', v: 'источник', w: 'одно и то же число на каждом сэмпле — удобно для управления параметрами' },
  { k: '`GainNode`', v: 'обработка', w: 'умножает сигнал на `gain`: громкость, плавное появление и затухание' },
  { k: '`BiquadFilterNode`', v: 'обработка', w: 'фильтр: срезает высокие (`lowpass`), низкие (`highpass`) или полосу частот' },
  { k: '`DelayNode`', v: 'обработка', w: 'выдаёт вход с опозданием на `delayTime` секунд — основа эха' },
  { k: '`AnalyserNode`', v: 'анализ', w: 'пропускает сигнал без изменений и даёт прочитать его форму и спектр' },
  { k: '`ctx.destination`', v: 'выход', w: 'колонки; в `OfflineAudioContext` — итоговый буфер' },
];

export const GRAPH_NOTE =
  'К одному входу можно подключить несколько узлов — их сигналы **складываются**. Один выход можно подключить к нескольким входам — сигнал **раздваивается**. Из этих двух правил собирается любая сеть: параллельные эффекты, смесь нескольких источников, ответвление на анализатор. `disconnect()` снимает связь на ходу.';

export const PLAIN_OFFLINE =
  '`OfflineAudioContext` просчитывает граф в AudioBuffer без вывода на колонки и ожидания реального времени. Как запись в студии вместо концерта: можно проверить каждый сэмпл. Точный вывод приведённых проб относится к их параметрам и движкам; сложная обработка не обязана закончиться быстрее длительности записи.';

/** Исполняется тестом как модуль; вывод сверяется в Chromium. */
export const ECHO_SETTINGS = { sampleRate: 48000, frames: 4800, delay: 0.01, gain: 0.5, amplitude: 1 } as const;

export const ECHO_CODE = `const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: ${ECHO_SETTINGS.frames}, sampleRate: ${ECHO_SETTINGS.sampleRate} }); // ${ECHO_SETTINGS.frames / ECHO_SETTINGS.sampleRate} с

const click = new AudioBuffer({ length: 1, sampleRate: ${ECHO_SETTINGS.sampleRate} });
click.getChannelData(0)[0] = ${ECHO_SETTINGS.amplitude};                 // щелчок: один сэмпл громкостью 1

const source = new AudioBufferSourceNode(ctx, { buffer: click });
const echo = new DelayNode(ctx, { delayTime: ${ECHO_SETTINGS.delay} });   // на 10 мс позже
const quiet = new GainNode(ctx, { gain: ${ECHO_SETTINGS.gain} });          // и вдвое тише

source.connect(ctx.destination);                         // прямой путь
source.connect(echo).connect(quiet).connect(ctx.destination);   // путь через эхо
source.start();

const out = (await ctx.startRendering()).getChannelData(0);
const heard = [...out.keys()].filter((i) => out[i] !== 0).map((i) => \`\${i}: \${out[i]}\`);
console.log(heard.join(', '));`;

/** Соединения из ECHO_CODE; цифры — параметры той же пробы, не отдельный замер. */
export const ECHO_DIAGRAM: ConceptDiagramData = {
  id: 'audio-dry-and-echo',
  title: 'Один источник, две ветви, общий выход',
  description: 'source подключён к destination напрямую и через цепочку DelayNode → GainNode. На выходе ветви складываются: исходный импульс и его задержанная копия.',
  width: 920,
  height: 600,
  nodes: [
    { id: 'source', x: 24, y: 80, width: 220, height: 180, label: 'source', detail: `Импульс амплитуды ${ECHO_SETTINGS.amplitude}.`, tone: 'info' },
    { id: 'destination', x: 676, y: 80, width: 220, height: 180, label: 'destination', detail: 'Входящие сигналы складываются.', tone: 'ok' },
    { id: 'delay', x: 24, y: 390, width: 220, height: 180, label: 'echo · DelayNode', detail: `Задержка ${ECHO_SETTINGS.delay} с (${ECHO_SETTINGS.delay * 1000} мс).`, tone: 'warn' },
    { id: 'gain', x: 350, y: 390, width: 220, height: 180, label: 'quiet · GainNode', detail: `Умножить амплитуду на ${ECHO_SETTINGS.gain}.`, tone: 'info' },
  ],
  edges: [
    { from: 'source', to: 'destination', label: 'прямой путь', labelX: 460, labelY: 154 },
    { from: 'source', to: 'delay', fromSide: 'bottom', toSide: 'top', label: 'ветвь эха', labelX: 216, labelY: 332 },
    { from: 'delay', to: 'gain' },
    { from: 'gain', to: 'destination', fromSide: 'right', toSide: 'bottom', via: [[786, 480]] },
  ],
  note: 'Статическая схема графа. Задержана только одна ветвь. Обратной связи здесь нет, поэтому получится одна копия импульса, а не бесконечно повторяющееся эхо. В OfflineAudioContext destination записывает результат в буфер.',
};

export const ECHO_OUT = '0: 1, 480: 0.5';

export const ECHO_NOTE =
  'В записанном выводе Chromium из 4800 сэмплов ненулевые только два: исходный щелчок на нулевом и эхо на 480-м — 10 мс при 48 000 Гц, с половиной исходной амплитуды. Остальные 4798 — ровно ноль. WebKit размазывает эхо на соседний сэмпл (на 479-м — 0.0000054): задержку он считает с интерполяцией. На слух разницы нет, но сравнивать сэмплы «на равенство» между браузерами нельзя.';

/** Исполняется тестом как модуль; вывод сверяется в Chromium. У Firefox нет `suspend` у офлайн-контекста. */
export const FILTER_CODE = `const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: 48000, sampleRate: 48000 });

const low = new OscillatorNode(ctx, { frequency: 440 });
const high = new OscillatorNode(ctx, { frequency: 6000 });
const before = new AnalyserNode(ctx, { fftSize: 2048 });
const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1000 });
const after = new AnalyserNode(ctx, { fftSize: 2048 });

low.connect(before);
high.connect(before);                          // два тона на одном входе — сумма
before.connect(filter).connect(after).connect(ctx.destination);
low.start();
high.start();

function level(analyser, hz) {                 // уровень частоты hz в дБ
  const db = new Float32Array(analyser.frequencyBinCount);
  analyser.getFloatFrequencyData(db);
  return Math.round(db[Math.round(hz / (ctx.sampleRate / analyser.fftSize))]);
}

ctx.suspend(0.5).then(() => {                  // остановиться на середине и посмотреть
  console.log('до фильтра:', level(before, 440), level(before, 6000));
  console.log('после:', level(after, 440), level(after, 6000));
  ctx.resume();
});
await ctx.startRendering();`;

export const FILTER_OUT = `до фильтра: -28 -28
после: -27 -59`;

export const FILTER_NOTE =
  'Анализатор раскладывает последние 2048 сэмплов на частоты: каждая ячейка массива — полоса шириной 48 000 / 2048 ≈ 23 Гц. До фильтра оба тона одинаково громкие, −28 дБ. Фильтр нижних частот на 1000 Гц пропустил 440 Гц почти без потерь и ослабил 6000 Гц на 31 дБ — примерно в 35 раз по амплитуде. Так же строят визуализацию музыки: `AnalyserNode` в конце цепочки, а `getByteFrequencyData` раз в кадр — рисовать столбики на холсте.';

// ─── Раздел 3. Время звука ─────────────────────────────────────────────────────────────────

export const CLOCK_NOTE =
  'У звука свои часы — `ctx.currentTime`, в секундах от создания контекста. Они идут по сэмплам, которые уже посчитаны, а не по системному времени. Пока контекст `suspended`, часы стоят. `performance.now()` — часы страницы, в миллисекундах, и с часами звука они расходятся с первой секунды. Переводит одно в другое `ctx.getOutputTimestamp()`: он отдаёт пару `{ contextTime, performanceTime }` — оценку того, какой момент звука выводится и как он соотносится с `performance.now()`.';

export const PLAIN_CLOCK =
  'Часы звука — это счётчик тактов у барабанщика. Вы не говорите ему «через 250 мс ударь»: пока ваша записка дойдёт, он собьётся. Вы говорите «ударь на такте 17», и он ударит точно, потому что сам считает такты. `start(when)` — это «на такте 17», а `setTimeout` — записка.';

/** Исполняется тестом как модуль. */
export const START_CODE = `const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: 4800, sampleRate: 48000 });
const one = new ConstantSourceNode(ctx, { offset: 1 });   // единица на каждом сэмпле
one.connect(ctx.destination);
one.start(0.01);                                        // с 10-й миллисекунды
one.stop(0.02);                                         // до 20-й

const out = (await ctx.startRendering()).getChannelData(0);
console.log('звучит с', out.indexOf(1), 'по', out.lastIndexOf(1));`;

export const START_OUT = 'звучит с 480 по 959';

export const START_NOTE =
  'Звук начался ровно на 480-м сэмпле и кончился на 959-м — до сэмпла, а не «примерно через 10 мс». Отсюда правило ритма: метроном, барабаны и последовательность нот планируют заранее через `start(when)`, на полсекунды вперёд. А `setTimeout` нужен, только чтобы вовремя дописать следующую порцию нот. Колбэк таймера может опоздать на десятки миллисекунд — как и почему, разобрано в [«Event Loop», раздел «Таймеры: почему `0` это не ноль»](/js/event-loop/#s4). На слух это сбитый ритм.';

export const AUTOMATION_LEAD =
  'Параметр узла — `gain.gain`, `filter.frequency`, `osc.frequency` — не просто число, а `AudioParam`. Ему задают расписание по часам звука. При a-rate значение вычисляется для каждого сэмпла; при k-rate — одно значение на блок. GainNode.gain в примере по умолчанию работает с a-rate.';

export const AUTOMATION_ROWS: { k: string; v: string }[] = [
  { k: '`setValueAtTime(v, t)`', v: 'в момент `t` стать `v` — скачком' },
  { k: '`linearRampToValueAtTime(v, t)`', v: 'ровно дойти до `v` к моменту `t`, **начиная с предыдущего события**' },
  { k: '`exponentialRampToValueAtTime(v, t)`', v: 'то же по экспоненте — так громкость звучит естественнее; `v` не может быть 0' },
  { k: '`setTargetAtTime(v, t, τ)`', v: 'с момента `t` плавно стремиться к `v`, за `τ` секунд пройдя ~63 % пути' },
  { k: '`cancelScheduledValues(t)`', v: 'снять всё расписанное после `t`' },
];

/** Исполняется тестом как модуль; вывод сверяется в Chromium и WebKit. */
export const SMOOTH_GAIN_CODE = `volume.gain.setValueAtTime(volume.gain.value, now); // начальная точка
volume.gain.linearRampToValueAtTime(0, now + 0.01); // конец перехода`;

/** A-rate и k-rate на одной линейной огибающей; исполняется в трёх движках. */
export const PARAM_RATE_CODE = `async function ramp(rate) {
  const ctx = new OfflineAudioContext(1, 256, 48000);
  const source = new ConstantSourceNode(ctx, { offset: 1 });
  const gain = new GainNode(ctx, { gain: 0 });
  const canChooseRate = 'automationRate' in gain.gain;
  if (rate === 'k-rate' && !canChooseRate) return 'переключение недоступно';
  if (canChooseRate) gain.gain.automationRate = rate;
  source.connect(gain).connect(ctx.destination);
  gain.gain.setValueAtTime(0, 0);
  gain.gain.linearRampToValueAtTime(1, 256 / 48000);
  source.start();
  const out = (await ctx.startRendering()).getChannelData(0);
  return [out[64], out[128]].map(x => x.toFixed(2)).join(', ');
}
console.log('a-rate:', await ramp('a-rate'));
console.log('k-rate:', await ramp('k-rate'));`;

export const PARAM_RATE_OUT = `a-rate: 0.25, 0.50
k-rate: 0.00, 0.50`;

export const PARAM_RATE_FIREFOX_OUT = `a-rate: 0.25, 0.50
k-rate: переключение недоступно`;

export const REQUEST_RATE_CODE = `const ctx = new AudioContext({ sampleRate: 44100 });
console.log('запрошено: 44100, получено:', ctx.sampleRate);
await ctx.close();`;

export const CLICK_CODE = `async function stopAt50ms(how) {
  const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: 4800, sampleRate: 48000 });
  const tone = new OscillatorNode(ctx, { frequency: 440 });
  const volume = new GainNode(ctx);
  tone.connect(volume).connect(ctx.destination);
  tone.start();

  ctx.suspend(0.05).then(() => {               // «пользователь нажал стоп»
    const now = ctx.currentTime;
    if (how === 'рывком') {
      volume.gain.value = 0;
    } else {
${SMOOTH_GAIN_CODE.split('\n').map(line => '      ' + line).join('\n')}
    }
    ctx.resume();
  });

  const out = (await ctx.startRendering()).getChannelData(0);
  let jump = 0;                                // самый большой шаг между соседними сэмплами
  for (let i = 1; i < out.length; i++) jump = Math.max(jump, Math.abs(out[i] - out[i - 1]));
  return jump.toFixed(3);
}

console.log('рывком:', await stopAt50ms('рывком'));
console.log('за 10 мс:', await stopAt50ms('плавно'));`;

export const CLICK_OUT = `рывком: 0.977
за 10 мс: 0.058`;

export const CLICK_NOTE =
  'Синусоида 440 Гц при 48 000 Гц меняется от сэмпла к сэмплу не больше чем на 0.058. Рывок застал её почти на гребне — 0.977 — и за один сэмпл бросил в ноль. Резкий обрыв добавляет широкополосную составляющую и может быть слышен как **щелчок**. Спуск за 10 мс оставил самый большой шаг тем же 0.058 — тем, что даёт сама волна: максимальный скачок больше не превышает естественный шаг этой синусоиды. Для плавного изменения звучащего сигнала задают переход; присваивание value допустимо, например, для начальной настройки до запуска.';

export const ANCHOR_NOTE =
  'linearRampToValueAtTime задаёт конец перехода; его начало связано с предшествующим событием расписания. Явный setValueAtTime в примере задаёт нужное начальное значение и now. Если автоматизация уже идёт, новое расписание нужно согласовать с прежним; для удержания текущего значения при отмене событий есть cancelAndHoldAtTime(now).';

// ─── Раздел 4. Блоки и задержка ────────────────────────────────────────────────────────────

export const BLOCK_NOTE =
  'Поток звука считает не по сэмплу, а **блоками сэмплов**. Размер по умолчанию — 128 кадров: при 48 000 Гц это около 2,67 мс. На каждый блок он проходит весь граф: источники выдают блок, обработчики преобразуют его, а выход собирает результат. Изменения из главного потока — новый узел, `value`, `connect` — вступают в силу на границе блока. Расписание параметров с a-rate считается и внутри блока; k-rate меняет значение на границе блока.';

export const PLAIN_BLOCK =
  'Блоки похожи на поезд с вагонами фиксированного для контекста размера. Поток звука отправляет вагон за вагоном, без пауз. Вы с перрона можете поменять маршрут, но только между вагонами: ушедший вагон уже в пути. Если очередной вагон не собран вовремя, на выходе дыра — треск и заикание.';

/** Исполняется тестом как модуль. */
export const SUSPEND_CODE = `const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: 4800, sampleRate: 48000 });
for (const t of [0.001, 0.003]) {
  ctx.suspend(t).then(() => {
    console.log('просили', t * 48000, 'кадр, остановились на', ctx.currentTime * 48000);
    ctx.resume();
  });
}
await ctx.startRendering();`;

export const SUSPEND_OUT = `просили 48 кадр, остановились на 128
просили 144 кадр, остановились на 256`;

export const SUSPEND_NOTE =
  'Остановиться посреди блока движок не может: `suspend` округляет момент вверх, до ближайшей границы. Поэтому в примере со щелчком громкость упала не на 2400-м сэмпле, ровно на 50-й миллисекунде, а на 2432-м — в начале 20-го блока. И часы живого контекста шагают так же. В Chromium за 50 мс занятого цикла `currentTime` принял 16 разных значений, каждое кратно 128 кадрам. Firefox на всю задачу отдаёт одно и то же значение — читать часы звука в цикле ожидания там бесполезно.';

export const LATENCY_NOTE =
  'Блок — не единственная задержка. Между «сэмпл посчитан» и «звук вышел из колонки» лежат ещё два отрезка, и контекст сообщает оба:';

export const LATENCY_FACTS = [
  '**`baseLatency`** — оценка задержки обработки между AudioDestinationNode и передачей аудиосистеме. Желаемый баланс задержки и устойчивости задают через `new AudioContext({ latencyHint })`: interactive просит меньшую задержку, playback — больший запас. Конкретный результат определяет реализация;',
  '**`outputLatency`** — путь через систему и звуковую карту до колонки. Браузер получает оценку этого пути от аудиосистемы; на стенде Chromium до первого посчитанного блока возвращал 0.',
];

// baseLatency × sampleRate, при частоте устройства по умолчанию. Строки каждого
// замера сверяются в media-audio.spec.ts на устройстве с соответствующей частотой.
export const LATENCY_ROWS = [
  { rate: 44100, hint: 'interactive', chromium: 256, firefox: 0, webkit: 128 },
  { rate: 44100, hint: 'balanced', chromium: 441, firefox: 0, webkit: 128 },
  { rate: 44100, hint: 'playback', chromium: 1024, firefox: 0, webkit: 128 },
  { rate: 48000, hint: 'interactive', chromium: 256, firefox: 0, webkit: 128 },
  { rate: 48000, hint: 'balanced', chromium: 480, firefox: 0, webkit: 128 },
  { rate: 48000, hint: 'playback', chromium: 1024, firefox: 0, webkit: 128 },
] as const;

export function formatLatency(frames: number, rate: number): string {
  const ms = (1000 * frames / rate).toLocaleString('ru-RU', { maximumFractionDigits: 1 });
  return frames === 0 ? '0' : frames + ' / ' + ms + ' мс';
}

export const LATENCY_TABLE_NOTE =
  'В Chromium при `balanced` задержка одинакова — 10 мс. За это время при 44 100 Гц проходит 441 кадр, при 48 000 Гц — 480. В Firefox оценка равна нулю, в WebKit — одному блоку. Это результаты двух замеров с частотой устройства по умолчанию. `latencyHint` задаёт предпочтение. На своём устройстве читайте `baseLatency` и `outputLatency` у контекста. Даже их сумма не даёт точного времени от нажатия до слышимого звука.';

export const QUANTUM_NOTE =
  'В Web Audio 1.1 размер по умолчанию равен 128; интерфейс предусматривает выбор другого размера, а поддержка зависит от движка. В Chromium 153 у контекста есть свойство `renderQuantumSize` и параметр `renderSizeHint`: `new AudioContext({ renderSizeHint: 256 })` даёт блок в 256 сэмплов. В Firefox 155 и WebKit 26.6 такого свойства нет. Код, который зашил 128 в длину массивов, сломается там, где блок станет другим; длину берут у самого массива — `output[0].length`.';

// ─── Раздел 5. AudioWorklet ────────────────────────────────────────────────────────────────

export const WORKLET_LEAD_NOTE =
  'Готовых узлов хватает на громкость, фильтры и эхо. Свою обработку — искажение, синтезатор, шумоподавление — пишут на `AudioWorklet`. Это файл с классом, который поток звука вызывает на каждый блок. Код исполняется **в потоке рендеринга звука**, рядом со встроенными узлами, а не на главном потоке.';

export const PLAIN_WORKLET =
  'Ворклет — ваш музыкант в оркестровой яме. Дирижёр — поток звука — выдаёт ему очередную порцию сэмплов и ждёт обработанный блок. Срок определяется размером блока и sampleRate. Сидеть в зрительном зале (главный поток) музыкант не может: там бывает шумно, и он пропустил бы взмах палочки. Со зрителями он переписывается записками — через порт.';

/** Файл модуля. Тест отдаёт эту строку по адресу `quieter.js`. */
export const WORKLET_PROCESSOR_CODE = `// quieter.js — исполняется в потоке рендеринга звука
class Quieter extends AudioWorkletProcessor {
  calls = 0;

  constructor() {
    super();
    this.port.onmessage = () => this.port.postMessage(this.calls);   // ответ главному потоку
  }

  process(inputs, outputs) {
    const input = inputs[0] ?? [];                  // первый вход: массив каналов
    const output = outputs[0];
    for (let ch = 0; ch < output.length; ch++) {
      for (let i = 0; i < output[ch].length; i++) output[ch][i] = (input[ch]?.[i] ?? 0) * 0.5;
    }
    if (this.calls === 0) this.port.postMessage({ blockSize: output[0].length, sampleRate });
    this.calls++;
    return true;                              // «я ещё нужен» — иначе узел могут выключить
  }
}

registerProcessor('quieter', Quieter);`;

/** Исполняется тестом как модуль; `quieter.js` — `WORKLET_PROCESSOR_CODE`. */
export const WORKLET_MAIN_CODE = `const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: 1280, sampleRate: 48000 });
await ctx.audioWorklet.addModule('quieter.js');       // загрузить класс в поток звука

const quieter = new AudioWorkletNode(ctx, 'quieter');
const source = new ConstantSourceNode(ctx, { offset: 0.8 });
source.connect(quieter).connect(ctx.destination);
source.start();

const firstReport = new Promise((done) => (quieter.port.onmessage = (e) => done(e.data)));
const out = (await ctx.startRendering()).getChannelData(0);
const report = await firstReport;
console.log(\`блок: \${report.blockSize}, частота: \${report.sampleRate}\`);
console.log('на выходе:', out[0].toFixed(2), out[1279].toFixed(2));

quieter.port.onmessage = (e) => console.log('вызовов process():', e.data);
quieter.port.postMessage('сколько?');`;

export const WORKLET_OUT = `блок: 128, частота: 48000
на выходе: 0.40 0.40
вызовов process(): 10`;

export const WORKLET_NOTE =
  '`addModule` загружает файл в отдельную глобальную область внутри потока звука. `registerProcessor` даёт классу имя, а `new AudioWorkletNode(ctx, \'quieter\')` в главном потоке создаёт узел и экземпляр класса по ту сторону. При параметрах этой пробы 1280 кадров дали 10 блоков, и process вызван 10 раз по 128 сэмплов на канал: `inputs[номер входа][номер канала]` — `Float32Array`. Ответ пишут в такой же `outputs`.';

export const WORKLET_SCOPE_FACTS = [
  '**нет `setTimeout`, `fetch`, `performance`, `queueMicrotask`, `window`** — ни в одном из трёх движков. Есть `sampleRate`, `currentTime`, `currentFrame` и `port`. Ворклет не ходит в сеть и ничего не ждёт: всё нужное ему приносят;',
  '**`process()` обязан успеть за блок.** При блоке 128 и частоте 48 000 Гц это около 2,67 мс на весь граф, включая встроенные узлы. Опоздал — на выходе дыра, и пользователь слышит треск. Поэтому внутри process избегают частых выделений памяти и непредсказуемой работы: пауза сборщика может помешать уложиться в срок;',
  '**`port` — обычный `MessagePort`**, сообщения копируются структурным клонированием. Для команд вида «смени пресет» этого хватает. Поток сэмплов из ворклета наружу — например, для записи — гоняют через общую память: кольцевой буфер на `SharedArrayBuffer` и `Atomics`, без копий и без задач в цикле событий.',
];

export const WORKLET_PORT_LINKS =
  'Как устроен порт и почему сообщение — это задача главного потока, — в [«MessageChannel», раздел «Как это выглядит в коде»](/js/message-channel/#basics). Общий буфер и атомарный флажок — в [«Общая память и Atomics», раздел «Общий буфер: одна память на несколько потоков»](/js/atomics/#s1). В браузере общий буфер есть только на изолированной странице — [«Безопасность фронтенда», раздел «Изоляция страницы: COOP и COEP»](/platform/security/#s7).';

/** Исполняется тестом: страница с кнопкой, клик запускает живой контекст. */
export const BUSY_CODE = `document.querySelector('button').onclick = async () => {
  const ctx = new AudioContext({ sampleRate: 48000 });
  await ctx.resume();                          // дождаться, пока звук действительно пошёл
  await ctx.audioWorklet.addModule('quieter.js');
  const quieter = new AudioWorkletNode(ctx, 'quieter');
  const started = new Promise((done) => (quieter.port.onmessage = e => done(e.data)));   // первый отчёт process()
  const silence = new ConstantSourceNode(ctx, { offset: 0 });
  silence.connect(quieter).connect(ctx.destination);
  silence.start();
  const { blockSize } = await started;          // размер сообщает сам процессор

  const calls = () => new Promise((reply) => {
    quieter.port.onmessage = (e) => typeof e.data === 'number' && reply(e.data);
    quieter.port.postMessage('сколько?');
  });

  await new Promise(resolve => setTimeout(resolve, 500)); // прогрев вне замера
  const before = await calls();
  const start = performance.now();
  while (performance.now() - start < 300) {}   // главный поток занят 300 мс
  const after = await calls();

  console.log('за 300 мс занятости:', after - before, 'вызовов process()');
  console.log('блоков в 300 мс звука:', Math.round(0.3 * ctx.sampleRate / blockSize));
};`;

export const BUSY_OUT = `за 300 мс занятости: 112 вызовов process()
блоков в 300 мс звука: 113`;

export const BUSY_NOTE =
  'Первые полсекунды отведены на запуск аудиосистемы. Затем главный поток занят 300 мс, а ворклет продолжает вызывать `process()`. При 48 000 Гц за это время проходит 14 400 кадров. Делим на 128 кадров в блоке и получаем 112,5 блока. При 44 100 Гц за те же 300 мс получится около 103 блоков. Число вызовов меняется от запуска к запуску. Проба с нулевым сигналом показывает работу ворклета, но не позволяет судить о качестве звука.';

// ─── Раздел 6. Декодирование ───────────────────────────────────────────────────────────────

/** Исполняется тестом как модуль; `tone-440.wav` — из `tests/fixtures/media-audio/`. */
export const DECODE_CODE = `const ctx = new AudioContext({ sampleRate: 48000 });
const bytes = await (await fetch('tone-440.wav')).arrayBuffer();
console.log('файл:', bytes.byteLength, 'байт');

const tone = await ctx.decodeAudioData(bytes);       // байты файла → сэмплы
console.log('в контексте', ctx.sampleRate, 'Гц:', tone.length, 'сэмплов,', tone.duration, 'с');
console.log('байтов в исходном буфере:', bytes.byteLength);

const player = new AudioBufferSourceNode(ctx, { buffer: tone });
player.connect(ctx.destination);                     // player.start() — по клику`;

export const DECODE_OUT = `файл: 8898 байт
в контексте 48000 Гц: 4800 сэмплов, 0.1 с
байтов в исходном буфере: 0`;

export const DECODE_NOTE =
  'Файл — WAV на 44 100 Гц, 0,1 с, то есть 4410 сэмплов. А в буфере их 4800: `decodeAudioData` сразу пересчитывает звук на частоту **контекста**, чтобы играть без преобразований. В `OfflineAudioContext` на 44 100 Гц тот же файл даёт ровно 4410. Декодирование работает и в контексте `suspended`: жест нужен звуку, а не разбору файла. Поэтому звуки игры декодируют заранее, при загрузке, а по клику только создают `AudioBufferSourceNode` и зовут `start`.';

export const DECODE_FACTS = [
  '**Исходный `ArrayBuffer` после вызова пуст** — 0 байт в Chromium и Firefox: браузер забирает его себе, как при передаче в воркер. В WebKit буфер остаётся целым. Нужен файл дважды — декодируйте копию, `bytes.slice(0)`;',
  '**Мусор вместо файла — отказ промиса с `EncodingError`**, а не тихий пустой буфер;',
  '**Декодированный звук весит много.** Каждый сэмпл — 4 байта `Float32`, на каждый канал. Минута стерео при 48 000 Гц — 23 МБ в памяти, даже если MP3 весил 1 МБ. Длинную музыку поэтому не декодируют целиком, а играют через `<audio>` и при нужде подключают к графу `MediaElementAudioSourceNode`.',
];

export const CLOSING =
  '**Страница описывает звук, а считает его другой поток.** Граф узлов задаёт, откуда сигнал берётся и как меняется. Часы контекста задают, когда — до сэмпла. Всё, что меняется на ходу, меняют расписанием, а не присваиванием, иначе щелчок. Свою обработку пишут ворклетом, который укладывается в срок своего блока. Запуск зависит от политики воспроизведения и состояния контекста.';

// ─── Тонкие места ──────────────────────────────────────────────────────────────────────────

export const PITFALLS: Pitfall[] = [
  {
    n: '01',
    t: '`resume()` без жеста молча висит',
    d: 'Когда политика блокирует запуск, resume может ждать разрешения, а currentTime остаётся на месте. Такой исход наблюдался на свежих страницах стенда; считать его обязательным для любого профиля браузера нельзя. Проверяйте `ctx.state` и зовите `resume()` в обработчике клика или нажатия клавиши.',
    tone: 'err',
  },
  {
    n: '02',
    t: 'Контекст из обработчика клика ещё не обязательно `running`',
    d: 'На стенде `new AudioContext()` прямо в обработчике клика в Chromium сразу `running`, а в Firefox и WebKit — `suspended`, и запускается он чуть позже. В WebKit этот запуск ждёт свободного главного потока: займёте его сразу — звука не будет до конца задачи. Поэтому и здесь первым делом `await ctx.resume()`.',
    tone: 'warn',
  },
  {
    n: '03',
    t: 'Спуск начинается с прошлого события, а не с «сейчас»',
    code: 'gain.gain.linearRampToValueAtTime(0, 0.1);\n// громкость: 1 → 0.75 → 0.5 → 0.25 → 0\n// на 0, 25, 50, 75, 100 мс — от нуля, а не от вызова',
    d: 'Начальную точку задаёт предшествующее событие. В показанном примере расписание создаётся при currentTime = 0. Для намеренного перехода с более позднего момента задают явный якорь и учитывают прежнюю автоматизацию.',
    tone: 'err',
  },
  {
    n: '04',
    t: '`exponentialRampToValueAtTime(0, t)` бросает `RangeError`',
    d: 'Экспонента до нуля не доходит никогда, и спецификация это запрещает. Спускают, например, до `0.0001` (ослабление амплитуды на 80 дБ) или берут `setTargetAtTime(0, t, τ)`.',
    tone: 'warn',
  },
  {
    n: '05',
    t: 'Без безопасного контекста нет `audioWorklet`',
    d: 'На `http://` вне `localhost` у контекста нет свойства `audioWorklet` — `undefined` во всех трёх движках, а сам `AudioContext` создаётся как ни в чём не бывало. Ошибка всплывает только на `addModule`: `Cannot read properties of undefined`.',
    tone: 'warn',
  },
  {
    n: '06',
    t: 'Один `<audio>` — один источник графа',
    d: 'Второй `createMediaElementSource` на тот же элемент в Chromium и WebKit бросает `InvalidStateError`, а Firefox второй источник создаёт. Код, проверенный только в Firefox, ломается у остальных. Узел создают один раз и держат.',
    tone: 'warn',
  },
  {
    n: '07',
    t: 'У Firefox нет `suspend` у `OfflineAudioContext`',
    d: '`ctx.suspend is not a function` в Firefox 155. В Chromium и WebKit офлайн-рендер можно остановить на нужном блоке и что-то поменять. Для кросс-браузерного кода события расписывают заранее, через `setValueAtTime` и соседей: их поддерживают все.',
  },
];

// ─── Источники ─────────────────────────────────────────────────────────────────────────────

export const SOURCES: Source[] = [
  {
    title: 'W3C — Web Audio API 1.1',
    href: 'https://www.w3.org/TR/webaudio-1.1/',
    what: 'граф, блок рендеринга, расписание `AudioParam`, `AudioWorklet`, `decodeAudioData`',
  },
  {
    title: 'MDN — Web Audio API',
    href: 'https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API',
    what: 'справочник по узлам и поддержка в браузерах',
  },
  {
    title: 'MDN — Autoplay guide for media and Web Audio APIs',
    href: 'https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay',
    what: 'когда звук разрешён без жеста и как это проверить',
  },
  {
    title: 'Chrome for Developers — Audio Worklet is now available by default',
    href: 'https://developer.chrome.com/blog/audio-worklet',
    what: 'зачем ворклет пришёл на смену `ScriptProcessorNode`',
  },
  {
    title: 'Chrome for Developers — Audio Worklet design pattern',
    href: 'https://developer.chrome.com/blog/audio-worklet-design-pattern',
    what: 'кольцевой буфер на `SharedArrayBuffer` между ворклетом и воркером',
  },
  {
    title: 'Chris Wilson — A Tale of Two Clocks',
    href: 'https://web.dev/articles/audio-scheduling',
    what: 'почему ноты планируют `start(when)`, а `setTimeout` только дописывает расписание',
  },
];

export const RELATED =
  'Смежное на сайте: [MessageChannel](/js/message-channel/) — порт, через который говорят с ворклетом. [Общая память и Atomics](/js/atomics/) — кольцевой буфер между ворклетом и воркером. [Воркеры и параллелизм](/js/workers/) — отдельные потоки для тяжёлого JS. [Event Loop](/js/event-loop/) — почему таймер опаздывает. [Двоичные данные](/js/binary-data/) — `ArrayBuffer` и `Float32Array`, в которых лежит звук. [WebRTC](/platform/webrtc/) — микрофон через `getUserMedia` и звонки. [Canvas](/render/canvas/) — где рисуют спектр из `AnalyserNode`. [Видео в браузере](/js/media-video/) — `<video>` и `<audio>`, автоплей и кодеки. [Голос: запись с микрофона и речь](/js/media-voice/) — запись звука и синтез речи.';
