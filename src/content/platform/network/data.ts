/** Сеть и кеширование. Исходники примеров используются в tests/unit/network.test.ts.
 * Resource Timing даёт оценку размера. Условные 300 байт сами по себе не доказывают 304.
 * Время в примере с CSS задано для расчёта, результаты браузера проверяет network.spec.ts.
 * Сопоставление вариантов и проверка копии — RFC 9111, фоновое обновление — RFC 5861.
 */
import type { ConceptDiagramData } from '@/shared/ui/concept-diagram';
import type { CacheMode } from '@/widgets/cache-headers/model/types';
import type { HolDiagramData } from '@/widgets/network-hol-diagram/model/types';
import type { GlossaryTerm, Pitfall, Prereq, SourceGroup } from '@/entities/lesson';
/**
 * ── Что проверено запуском ───────────────────────────────────────────────────────────────
 * Chromium **153.0.8010.12** (Playwright 1.63, headless, свежий профиль на диске) против
 * локального сервера на Node **24.11**. Сервер считал, сколько запросов реально до него дошло
 * и какие из них были условными; страница подключала одиннадцать одинаковых ассетов по 14 КБ,
 * различавшихся только заголовком `Cache-Control`. Протокол — `http/1.1` (локальный сервер
 * без TLS), это важно для оговорок ниже.
 *
 *   Первый заход: 11 ассетов — 11 запросов, у всех transferSize 14 313.
 *   Повторная навигация (ушли на другую страницу и вернулись): до сервера дошли только три —
 *        `no-store`, `no-cache` и `Vary: *`. Остальные восемь отдал кеш: `transferSize` 0
 *        при `decodedBodySize` 14 013. Это и есть «0 RTT».
 *   `no-cache` + `ETag`: условный запрос **каждый раз**, ответ `304` — `transferSize` 300,
 *        `decodedBodySize` 0. Тело не поехало, RTT заплачен.
 *   `no-store`: полная загрузка каждый раз, transferSize 14 313.
 *   **Ответ без `Cache-Control` вовсе** (только `Last-Modified` месячной давности) на повторном
 *        заходе взят из кеша, ноль запросов, — эвристическая свежесть подтверждена.
 *   После протухания (`max-age=1`, пауза 2.5 с): `max-age=1` и `must-revalidate` — условный
 *        запрос и `304`; `stale-while-revalidate=600` — протухшая копия отдана мгновенно
 *        (`transferSize` 0) **и рядом вторая запись того же URL на 14 313 байт**: фоновое
 *        обновление. Оно оказалось **безусловным** — полный `200`, а не `If-None-Match`.
 *   Жёсткая перезагрузка (кеш отключён через CDP): все 11 ассетов запрошены заново.
 *   Параллельность HTTP/1.1: страница с двенадцатью медленными ассетами дала максимум
 *        **6 одновременных запросов** на origin.
 *
 * ── Preflight: снято отдельно (Chromium 153.0.8010.12, сентябрь 2026) ────────────────────
 * Два локальных origin (страница на :4398, API на :4399), сервер считал дошедшие `OPTIONS`;
 * каждый случай на собственном URL, чтобы записи кеша не смешивались, и `Allow-*` ровно те,
 * что нужны случаю. Простой запрос — 0 preflight; `application/json` без `Access-Control-Max-Age`
 * — 1 на два вызова подряд и снова 1 через шесть секунд (умолчание 5 секунд); `Max-Age: 600`
 * — 1 на два вызова; `Max-Age: 1` с паузой 2.5 с — 1 и ещё 1. При `Allow-Methods: POST` запрос
 * `PUT` дал новый `OPTIONS` и **CORS-отказ** (до сервера не дошёл), при `Allow-Methods:
 * GET, POST, PUT` — прошёл без нового `OPTIONS`, как и запрос с ни разу не использованным
 * заголовком из `Allow-Headers`. `credentials: omit` и `include` на одном URL потребовали
 * по своему preflight.
 *
 * ── Третий проход: снято запуском (Chromium 153.0.8010.12, Playwright 1.63, Node 26.8.2) ──
 * Стенд — свои `node:http` на двух портах (два origin) и HTTP/2 поверх TLS с самоподписанным
 * сертификатом. Всё — факты поведения, ни одного таймерного числа.
 *   — `Server-Timing: db;dur=53, render;dur=12;desc="tpl"` → `serverTiming` своего origin:
 *     `db` 53 и `render` 12 с описанием. Чужой origin **без** `Timing-Allow-Origin`: фазы
 *     (`domainLookupStart`, `connectStart`, `requestStart`, `responseStart`) — 0, `transferSize`,
 *     `encodedBodySize`, `decodedBodySize` — 0, `nextHopProtocol` — пустая строка, `serverTiming`
 *     — пуст. Контроль — тот же URL с `Timing-Allow-Origin: *`: всё на месте.
 *   — `Range` на сервер, который его не умеет: `200`, файл целиком, `ok: true` — «не ошибка» верно;
 *   — `If-Range` проверен со стороны браузера, а не своим сервером (сервер стенда можно написать
 *     как угодно — это ничего не доказывает). HTTP-кеш Chromium сам докачивает оборванную
 *     загрузку: ответ `200` с `ETag: "v42"` и `Accept-Ranges: bytes` рвётся на 80 000 байт из
 *     200 000; следующий `fetch` того же URL уходит с `Range: bytes=80000-80000` и
 *     `If-Range: "v42"` (пробный байт), затем `bytes=80000-199999`, и странице приходит `200`
 *     на 200 000 байт, склеенных верно. Сменилась версия — сервер ответил `200` новым файлом,
 *     и браузер взял его целиком: ни одного байта старой версии (содержимое версий разное).
 *     Слабый `W/"v42"` — **ни одного `Range`**: оборванное качается заново с нуля. То есть
 *     «сравнение в `If-Range` сильное» видно по самому браузеру.
 *   — `Transfer-Encoding` в HTTP/2: сервер на сырых кадрах (сам `node:http2` такой заголовок
 *     отправить не даёт — бросает ещё до сети). Ответ без него — страница `ok`, `h2`; тот же ответ
 *     с `transfer-encoding: chunked` — `net::ERR_HTTP2_PROTOCOL_ERROR`, с `connection: keep-alive`
 *     — тоже страница ошибки. Ответ кусками без длины: по HTTP/1.1 в `fetch` виден
 *     `transfer-encoding: chunked`, по HTTP/2 заголовка нет, тело то же. HTTP/3 локально не
 *     поднимался — запрет там остаётся по RFC 9114;
 *   — `103 Early Hints` (раньше «здесь не проверялось»): по HTTP/2 CSS из подсказки запрошен
 *     **до** того, как сервер отдал HTML, и разметка второй раз за ним не пошла. Повторный заход
 *     при CSS в кеше (`max-age=3600`) — **ни одного** запроса за CSS; новый CSS — снова один
 *     запрос до HTML. Контроль без подсказки: CSS запрошен после HTML, повтор — из кеша.
 */

export const PAGE_HTML = `<link rel="stylesheet" href="/style.css">
<script defer src="/app.js"></script>

<img src="/logo.webp" alt="Логотип">
<div class="hero"></div>`;

export const PAGE_CSS = `.hero {
  min-height: 320px;
  background-image: url("/hero.webp");
}`;

export const GLOSSARY: GlossaryTerm[] = [
  { k: 'Ресурс', d: 'То, что браузер запрашивает по адресу. Например, HTML-документ, таблица стилей или картинка.' },
  { k: 'Источник (origin)', d: 'Сочетание схемы, имени хоста и порта. У `https://shop.example` и `https://api.example` разные источники.' },
  { k: 'Заголовки', d: 'Служебные поля запроса или ответа. Например, `Content-Type` сообщает тип содержимого.' },
  { k: 'Тело ответа', d: 'Сами данные, например байты изображения. У некоторых ответов есть только заголовки.' },
  { k: 'HTTP-кеш', d: 'Место, где браузер сохраняет ответы, чтобы использовать их при следующих запросах.' },
  { k: 'Валидатор', d: 'Метка версии (`ETag`) или дата изменения (`Last-Modified`), по которой сервер может проверить сохранённую копию.' },
];

export const PLAIN_RTT =
  'Если второй вопрос зависит от ответа на первый, придётся дважды ждать почту. Если оба вопроса уже известны, два письма можно отправить одновременно.';

export const CONNECTION_ROWS = [
  ['DNS', 'Узнать IP-адрес по имени сайта', '100 мс', 'Адрес ещё есть в кеше DNS'],
  ['TCP', 'Установить соединение с сервером', '200 мс', 'Есть подходящее открытое соединение'],
  ['TLS 1.3', 'Согласовать ключи и проверить сертификат', '300 мс', 'Соединение уже защищено'],
  ['HTTP', 'Отправить запрос и получить первый байт HTML', '400 мс', 'Можно использовать локальный ответ без проверки'],
];

export const VERSIONS_ROWS = [
  ['Транспорт', 'TCP', 'TCP', 'QUIC поверх UDP'],
  ['Как передаются ответы', 'В браузере обычно по очереди на каждом соединении', 'Несколько потоков в одном соединении', 'Несколько потоков в одном соединении'],
  ['Кому приходится ждать пропущенные байты', 'Запросам на том же соединении', 'Всем потокам с данными после пропуска в TCP', 'Потокам, чьи данные потерялись'],
];

export const HOL_SCENE_CODE = `Номер      1    2    3    4    5    6    7    8
Файл      CSS   JS WEBP  CSS   JS WEBP  CSS   JS
                         ↑
                  пакет потерялся`;

const holLane = (name: string, list: [number, string][], lost: number) => ({
  name,
  packets: list.map(([n, file]) => ({
    n,
    file,
    state: n === lost ? ('lost' as const) : list.some(([m]) => m === lost) && n > lost ? ('held' as const) : ('got' as const),
  })),
});
const CSS: [number, string][] = [[1, 'css'], [4, 'css'], [7, 'css']];
const JS: [number, string][] = [[2, 'js'], [5, 'js'], [8, 'js']];
const WEBP: [number, string][] = [[3, 'webp'], [6, 'webp']];

export const HOL_DIAGRAM: HolDiagramData = {
  title: 'Пакет #4 потерян: что браузер уже получил, а что ждёт',
  total: 8,
  legend: [
    { state: 'got', t: 'отдан браузеру' },
    { state: 'lost', t: 'потерян — ждём повторной отправки' },
    { state: 'held', t: 'дошёл, лежит в памяти, но не отдан' },
  ],
  versions: [
    {
      k: 'HTTP/1.1',
      sub: 'три TCP-соединения — у каждого своя очередь',
      lanes: [holLane('TCP · style.css', CSS, 4), holLane('TCP · app.js', JS, 4), holLane('TCP · logo.webp', WEBP, 4)],
      verdict: 'ждёт один файл из трёх',
      tone: 'ok',
    },
    {
      k: 'HTTP/2',
      sub: 'одно TCP-соединение: потоки есть только у HTTP, TCP видит одну ленту',
      lanes: [holLane('TCP · все три файла', [...CSS, ...JS, ...WEBP].sort((a, b) => a[0] - b[0]), 4)],
      verdict: 'ждут все три файла',
      tone: 'err',
    },
    {
      k: 'HTTP/3 (QUIC)',
      sub: 'одно соединение, но порядок держится внутри каждого потока',
      lanes: [holLane('поток · style.css', CSS, 4), holLane('поток · app.js', JS, 4), holLane('поток · logo.webp', WEBP, 4)],
      verdict: 'ждёт один файл из трёх',
      tone: 'ok',
    },
  ],
  caption:
    'Номера обозначают порядок отправки в примере. При потере пакета с данными нескольких потоков QUIC ждать будут все затронутые потоки.',
};

export const DEPENDENCIES: ConceptDiagramData = {
  id: 'network-dependencies',
  title: 'Откуда браузер узнаёт адрес каждого файла',
  description: 'Стрелка ведёт от документа с адресом к ресурсу по этому адресу.',
  width: 1020, height: 320,
  nodes: [
    { id: 'html', label: 'index.html', detail: 'Три адреса в разметке', x: 16, y: 112, width: 250, height: 96, tone: 'ink' },
    { id: 'css', label: 'style.css', detail: 'Стили блока .hero', x: 385, y: 8, width: 250, height: 96, tone: 'info' },
    { id: 'js', label: 'app.js', detail: 'Сценарий страницы', x: 385, y: 112, width: 250, height: 96, tone: 'neutral' },
    { id: 'logo', label: 'logo.webp', detail: 'Логотип из тега img', x: 385, y: 216, width: 250, height: 96, tone: 'ok' },
    { id: 'hero', label: 'hero.webp', detail: 'Фон из таблицы стилей', x: 754, y: 8, width: 250, height: 96, tone: 'warn' },
  ],
  edges: [
    { from: 'html', to: 'css', via: [[325, 160], [325, 56]] },
    { from: 'html', to: 'js' },
    { from: 'html', to: 'logo', via: [[325, 160], [325, 264]] },
    { from: 'css', to: 'hero' },
  ],
};

export const WATERFALL_ROWS = [
  ['Полоса начинается поздно', 'Когда стал известен адрес? В колонке `Initiator` найдите документ, стиль или скрипт, который вызвал загрузку.'],
  ['Долго устанавливается соединение', 'Сколько времени заняли DNS и подключение? Используют ли следующие запросы то же соединение?'],
  ['После отправки долго нет ответа', 'В ожидание входят путь до сервера, обработка и обратный путь. Заголовок `Server-Timing` может показать время работы базы или шаблона.'],
  ['Долго передаётся тело', 'Сравните объём ответа, степень сжатия и скорость соединения.'],
];

export const RESOURCE_TIMING_SOURCE = `// Фазы по собственным отметкам Resource Timing. Очереди остаются промежутками.
function waterfallPhases(entry) {
  // Ноль может означать защиту таймингов: начало передачи неизвестно.
  if (entry.responseStart === 0) return [];
  const phases = [
    { key: 'dns', from: entry.domainLookupStart, to: entry.domainLookupEnd },
    { key: 'connect', from: entry.connectStart, to: entry.connectEnd },
    { key: 'wait', from: entry.requestStart, to: entry.responseStart },
    { key: 'transfer', from: entry.responseStart, to: entry.responseEnd },
  ];
  return phases.filter(({ from, to }) => Number.isFinite(from) && Number.isFinite(to) && to > from);
}

// 300 без сведений о кеше может означать и пустой ответ.
function delivery(entry) {
  if (entry.workerStart > 0) return 'worker';
  if (!entry.responseStart) return 'unknown';
  if (entry.transferSize === 0 && (entry.deliveryType === 'cache' || entry.decodedBodySize > 0)) {
    return 'local';
  }
  if (entry.transferSize === 300) {
    return entry.deliveryType === 'cache' || entry.responseStatus === 304
      ? 'validated' : 'empty';
  }
  return entry.transferSize > 300 ? 'body' : 'unknown';
}

function resourceTimings(performance) {
  return [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')];
}`;

export const PLAIN_FRESHNESS =
  'Представьте расписание на остановке. Пока действует указанное на нём время, можно пользоваться своей фотографией. Позже вы звоните диспетчеру и называете номер версии. Ответа «всё по-прежнему» достаточно, чтобы продолжить пользоваться снимком.';

export const CACHE_ROWS = [
  ['Первый визит или копия удалена', 'Обычный GET', '200', 'Из сети'],
  ['Свежую копию можно использовать сразу', 'Нет', '—', 'Из кеша'],
  ['Срок истёк, есть ETag, версия прежняя', 'GET с If-None-Match', '304', 'Из кеша'],
  ['Срок истёк, есть ETag, версия изменилась', 'GET с If-None-Match', '200', 'Из сети'],
  ['Предыдущий ответ содержал no-store', 'Обычный GET', '200', 'Из сети'],
];

export const FIRST_RESPONSE = `HTTP/1.1 200 OK
Content-Type: text/css
Cache-Control: max-age=600
ETag: "v1"`;

export const CONDITIONAL_CODE = `GET /style.css HTTP/1.1
Host: shop.example
If-None-Match: "v1"

HTTP/1.1 304 Not Modified
ETag: "v1"
Cache-Control: max-age=600`;

export const CACHE_MODES: CacheMode[] = [
  { label: 'max-age', policy: 'max-age=600', etag: true,
    note: 'Десять минут браузер может использовать копию сразу. После этого он проверяет её по `ETag`.' },
  { label: 'no-cache', policy: 'no-cache', etag: true,
    note: 'Копию можно сохранить. Перед каждым повторным использованием нужна успешная проверка.' },
  { label: 'no-store', policy: 'no-store', etag: false,
    note: 'HTTP-кешу запрещено хранить этот ответ. Даже если файл остался прежним, для следующего запроса потребуется его тело.' },
  { label: 'Без метки', policy: 'max-age=600', etag: false,
    note: 'У ответа нет ни `ETag`, ни `Last-Modified`. Когда срок истечёт, у браузера не будет метки для проверки.' },
  { label: 'must-revalidate', policy: 'max-age=600, must-revalidate', etag: true,
    note: 'После истечения срока нужна успешная проверка. Если сервер недоступен, кеш обязан вернуть ошибку. Пока копия свежая, можно пользоваться ею.' },
  { label: 'Обновление в фоне', policy: 'max-age=600, stale-while-revalidate=300', etag: true,
    note: 'Ещё пять минут после истечения срока браузер может сразу показать старую версию и обновить её в фоне. Здесь он использует эту возможность. На следующем визите результат зависит от того, успело ли завершиться обновление.' },
];

// Упрощённая модель одного GET. Каждая точка отсчитывается от одной исходной записи.
export const CACHE_SOURCE = `function revisit({ policy, etag }, seconds, changed) {
  const directives = new Map(policy.split(', ').map(item => item.split('=')));
  if (directives.has('no-store')) return 'miss';
  const lifetime = Number(directives.get('max-age') ?? 0);
  if (!directives.has('no-cache') && seconds < lifetime) return 'fresh';
  const extra = Number(directives.get('stale-while-revalidate') ?? 0);
  if (extra && seconds < lifetime + extra) return 'background';
  if (!etag) return 'unconditional';
  return changed ? 'modified' : 'validated';
}`;

export const POLICY_ROWS = [
  ['`/index.html`', '`no-cache` и `ETag`', 'При следующем открытии проверить, на какие файлы ссылается HTML.'],
  ['`/app.a83f021e.js` и `/style.b72c1345.css`', '`max-age=31536000, immutable`', 'Файлы с хешем содержимого можно использовать год. При изменении файла сборка даёт ему новый адрес.'],
  ['`/api/catalog`', '`max-age=60`', 'Если каталог общий и допустима задержка в минуту, повторное открытие списка может обойтись без сети.'],
  ['`/api/profile`', '`private, no-cache`', 'Разрешить хранение только в частном кеше и проверять перед использованием.'],
  ['Ответ, который нельзя сохранять в HTTP-кеше', '`no-store`', 'При следующем обращении снова запросить данные.'],
];

export const HASH_CONFIG_CODE = `# Хешированные ассеты: год + immutable
location ~* \\.[0-9a-f]{8,}\\.(js|css|woff2|png|svg)$ {
    add_header Cache-Control "public, max-age=31536000, immutable";
}

# HTML: всегда проверять
location = /index.html {
    add_header Cache-Control "no-cache";
}`;
export const RANGE_CODE = `GET /video.mp4 HTTP/1.1
Range: bytes=1048576-              ← «с первого мегабайта и до конца»
If-Range: "v42"                    ← «но только если файл всё ещё версии v42»

HTTP/1.1 206 Partial Content       ← версия та же: пришёл только хвост
Content-Range: bytes 1048576-5242879/5242880
ETag: "v42"

HTTP/1.1 200 OK                    ← файл сменился: пришёл весь новый файл`;

export const COMPRESSION_MEASURED = {
  head: ['формат и уровень', 'байт', 'от исходного'],
  cols: 'minmax(220px,1.2fr) minmax(110px,.6fr) minmax(110px,.6fr)',
  kinds: ['mono', 'mono', 'prose'] as ('mono' | 'prose' | 'muted' | 'ok' | 'warn')[],
  minWidth: 460,
  rows: [
    ['без сжатия', '174 794', '100%'],
    ['gzip 6 (умолчание zlib)', '63 795', '36.5%'],
    ['gzip 9 (максимум)', '63 739', '36.5%'],
    ['brotli 4', '65 003', '37.2%'],
    ['brotli 11 (максимум)', '56 654', '**32.4%**'],
    ['zstd 3 (умолчание)', '66 677', '38.1%'],
    ['zstd 19', '59 134', '33.8%'],
  ],
};

/**
 * Сжатие со словарём (Compression Dictionary Transport). Снято запуском: Chromium 153.0.8010.12 (Playwright 1.63) против своего `node:http`
 * на `localhost:49721`, Node 26.8.2. В декабре 2026 пересчитаны размеры и хеш словаря.
 * Первая версия — `vue.global.prod.js` из Vue 3.5.47 (174 794 байта)
 * с `Use-As-Dictionary`; вторая — тот же файл со вставкой в 25 байт (174 819). Сервер сжимал
 * `zlib.zstdCompressSync(v2, { dictionary: v1 })` уровнем 19 и дописывал заголовок `dcz` (магия +
 * SHA-256 словаря, 40 байт). Размеры детерминированы, время не мерялось. Контроль — та же пара, где
 * первая версия отдана с `no-store`: `Available-Dictionary` не ушёл, вторая версия приехала целиком.
 */
export const DICTIONARY_CODE = `# 1. первая версия: «запомни меня как словарь»
GET /v1/app.js
← Use-As-Dictionary: match="/v*/app.js", id="app-v1"
← Cache-Control: max-age=3600

# 2. следующая версия: браузер сам называет, что у него есть
GET /v2/app.js
→ Accept-Encoding: gzip, deflate, br, zstd, dcb, dcz
→ Available-Dictionary: :G0GfPWYwpZ3t8RUeHzkc2zaPv1TrHg1vrGpyYelI6W8=:
→ Dictionary-ID: "app-v1"
← Content-Encoding: dcz
← Vary: accept-encoding, available-dictionary`;

export const DICTIONARY_MEASURED = {
  head: ['вторая версия бандла', 'байт по сети'],
  cols: 'minmax(260px,1.4fr) minmax(120px,.6fr)',
  kinds: ['prose', 'mono'] as ('mono' | 'prose' | 'muted' | 'ok' | 'warn')[],
  minWidth: 400,
  rows: [
    ['без сжатия', '174 819'],
    ['zstd 19', '59 164'],
    ['brotli 11', '56 638'],
    ['`dcz`: zstd 19, словарь — первая версия', '**101**'],
  ],
};
export const DICTIONARY_LIMITS =
  'Вторая версия отличается всего на 25 байт. В Chromium 153 размер тела `dcz` составил 101 байт, включая 40 байт заголовка. При `no-store` у первой версии браузер не смог использовать её как словарь.';

export const PREFLIGHT_MEASURED = {
  head: ['что проверяли', 'ушло `OPTIONS`', 'что из этого следует'],
  cols: 'minmax(250px,1.4fr) minmax(110px,.5fr) minmax(280px,1.7fr)',
  kinds: ['prose', 'mono', 'prose'] as ('mono' | 'prose' | 'muted' | 'ok' | 'warn')[],
  minWidth: 760,
  rows: [
    ['`GET` без своих заголовков; `POST` с `text/plain`', '0', 'Оба запроса отправлены сразу'],
    ['`POST` с `application/json`, два вызова подряд', '1', 'Кеш есть и **без** `Access-Control-Max-Age`'],
    ['он же, третий вызов через 6 секунд', '1', 'Умолчание — 5 секунд: запись живёт считанные секунды, но живёт'],
    ['`Access-Control-Max-Age: 600`, два вызова', '1', 'Разрешение сохранилось для второго вызова'],
    ['`Access-Control-Max-Age: 1`, пауза 2.5 с', '1 + 1', 'Ко второму вызову разрешение истекло'],
    ['`Allow-Methods: POST`, затем запрос `PUT`', '1', '**CORS-отказ:** `PUT` до сервера не дошёл — его остановил preflight'],
    ['`Allow-Methods: GET, POST, PUT`: `POST`, затем `PUT`', '1 + 0', 'В кеш попадают **все** разрешённые методы, а не только запрошенный'],
    ['он же — `PUT` с ни разу не использованным `x-trace`', '0', 'И заголовки из `Allow-Headers` тоже'],
    ['тот же URL: `credentials: omit`, затем `include`', '1 + 1', 'Разрешения для omit недостаточно для include'],
  ],
};

export const PREFLIGHT_CODE = `POST /favorites HTTP/1.1
Host: api.example
Content-Type: application/json

{"productId": 42}`;

export const PREFLIGHT_STEPS = `Первое добавление     OPTIONS → 204    POST → 200
Второе добавление                      POST → 200`;

export const PRELOAD_CODE = `<link rel="preload" href="/hero.webp" as="image" fetchpriority="high">`;

export const HINTS_ROWS = [
  ['dns-prefetch', 'Заранее узнать адрес по имени', 'Ресурс с другого домена может понадобиться'],
  ['preconnect', 'Заранее установить соединение', 'Скоро понадобится API на другом источнике'],
  ['preload', 'Загрузить файл для текущей страницы', 'Адрес важной картинки скрыт в CSS'],
  ['modulepreload', 'Загрузить и подготовить модуль JavaScript', 'Модуль понадобится при запуске приложения'],
  ['prefetch', 'Подготовить ресурс для возможного перехода', 'Читатель, вероятно, откроет следующую статью'],
];

export const EARLY_HINTS_CODE = `HTTP/1.1 103 Early Hints
Link: </style.css>; rel=preload; as=style

HTTP/1.1 200 OK
Content-Type: text/html`;

export const LAYERS_ROWS = [
  ['HTTP-кеш браузера', 'Браузер сверяет запрос и заголовки сохранённого ответа', 'Посмотреть Cache-Control, Age и метку версии'],
  ['CDN', 'Общий кеш на пути к исходному серверу может ответить сразу нескольким посетителям', 'Посмотреть Age и Cache-Status, если CDN их передаёт'],
  ['Service Worker', 'Код сайта может вернуть ответ из Cache Storage или вызвать fetch', 'Проверить контроллер страницы и содержимое Cache Storage'],
];

export const STRATEGIES = [
  ['Cache First', 'Копия, при промахе — fetch', 'Файл с хешем в имени'],
  ['Network First', 'fetch, при сбое — копия', 'Страница, доступная и без сети'],
  ['Stale While Revalidate', 'Сразу копия, параллельно обновление. При промахе ждём fetch', 'Аватар пользователя'],
  ['Cache Only', 'Только сохранённый ответ', 'Уже скачанная офлайн-книга'],
  ['Network Only', 'Только fetch, без резервной копии в Cache Storage', 'Отправка формы'],
];

export const NETWORK_FIRST_CODE = `// Фрагмент обработчика для публичной страницы каталога
async function networkFirst(request, cache) {
  let response;
  try {
    response = await fetch(request, { signal: AbortSignal.timeout(3000) });
  } catch (error) {
    const saved = await cache.match(request);
    if (saved) return saved;
    throw error;
  }
  if (response.ok) {
    // Если хранилище заполнено, страницу всё равно можно показать.
    await cache.put(request, response.clone()).catch(console.warn);
  }
  return response;
}`;

export const SW_UPDATE_CODE = `// --- на странице ---
const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });

reg.addEventListener('updatefound', () => {
  const nw = reg.installing;
  if (!nw) return;
  nw.addEventListener('statechange', () => {
    // installed + есть контроллер = новая версия ждёт в waiting
    if (nw.state === 'installed' && navigator.serviceWorker.controller) {
      showToast('Доступна новая версия', {
        action: () => nw.postMessage({ type: 'SKIP_WAITING' }),
      });
    }
  });
});

// перезагружаемся ровно один раз, когда контроллер сменился
let reloaded = false;
navigator.serviceWorker.addEventListener('controllerchange', () => {
  if (reloaded) return;
  reloaded = true;
  location.reload();
});

// --- в sw.js ---
self.addEventListener('message', (e) => {
  if (e.data?.type === 'SKIP_WAITING') self.skipWaiting();
});`;


export const SW_KILLSWITCH_CODE = `// /sw.js
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await caches.delete('catalog-v1');
    await self.registration.unregister();
  })());
});`;

export const PITFALLS: Pitfall[] = [
  { n: '01', t: 'Сайт обновился, а браузер показывает старые стили',
    d: 'Сначала проверьте, какой URL указан в полученном HTML. Если он старый, выясните, кто вернул документ. Если URL прежний и при этом изменилось содержимое CSS, браузер вправе использовать свежую копию до конца срока.', tone: 'warn' },
  { n: '02', t: 'Одно изображение в журнале встречается дважды',
    d: 'Сравните адреса, назначение `as` и режим `crossorigin` у предварительной загрузки и фактического запроса. Посмотрите на статус и размер передачи. Две записи ещё не доказывают, что тело передавалось дважды.' },
  { n: '03', t: 'После перезагрузки поведение изменилось',
    d: 'Повторный переход по ссылке, обычная перезагрузка и загрузка с отключённым кешем дают разные условия. В Chromium при обычной перезагрузке документ может пройти проверку, а свежие подресурсы — загрузиться из кеша. Состояние страницы при возврате назад разбирает тема [«Навигации без ожидания»](/platform/instant-navigation/#s2).' },
  { n: '04', t: 'Service Worker, который держит старую версию',
    d: 'Если воркер возвращает старый HTML из Cache Storage, очистка HTTP-кеша не поможет. Проверьте версию контроллера и стратегию навигации. Даже если старая версия отвечает на запрос страницы к `/sw.js`, этот перехват аварийную кнопку **не** ломает. Проверку обновления запускает сам браузер.', tone: 'warn' },
  { n: '05', t: 'Один сильный `ETag` у сжатого и исходного файлов',
    d: 'После сжатия байты изменились. Если сервер сохранил прежнюю сильную метку, при докачке клиент рискует соединить части разных представлений. Согласуйте `Vary: Accept-Encoding` и отдельные сильные метки для каждого варианта.', tone: 'warn' },
  { n: '06', t: 'После ответа `304` браузер снова проверяет файл',
    d: 'Посмотрите заголовки исходного `200` и последующего `304` вместе. Проверка обновляет присланные поля. Если `304` не содержит нового `Cache-Control`, прежний `no-cache` продолжит действовать.' },
];

export const SOURCES: SourceGroup[] = [
  { t: 'HTTP и кеширование', items: [
    '[RFC 9110](https://www.rfc-editor.org/rfc/rfc9110) — условные запросы и диапазоны байтов. [RFC 9111](https://www.rfc-editor.org/rfc/rfc9111) — выбор записи, возраст и проверка.',
    '[RFC 8246](https://www.rfc-editor.org/rfc/rfc8246) — `immutable`. [RFC 5861](https://www.rfc-editor.org/rfc/rfc5861) — фоновое обновление.',
    '[HTTP/1.1](https://www.rfc-editor.org/rfc/rfc9112), [HTTP/2](https://www.rfc-editor.org/rfc/rfc9113), [HTTP/3](https://www.rfc-editor.org/rfc/rfc9114) и [QUIC](https://www.rfc-editor.org/rfc/rfc9000) — соединения и потоки.',
  ] },
  { t: 'Загрузка в браузере', items: [
    '[Resource Timing](https://www.w3.org/TR/resource-timing/) — время, размеры и источник ответа. [Fetch](https://fetch.spec.whatwg.org/#cors-preflight-cache) — кеш предварительных проверок.',
    '[Fetch Priority](https://web.dev/articles/fetch-priority) — приоритеты изображений. [RFC 8297](https://www.rfc-editor.org/rfc/rfc8297) — ранние подсказки.',
    '[Service Workers](https://w3c.github.io/ServiceWorker/) — управление страницей и перехват запросов.',
  ] },
];

export const RELATED =
  'Смежное на сайте — [«HTTP/2 и HTTP/3»](/platform/http2-http3/), [«CDN и серверный кеш»](/platform/cdn-cache/), [«Сжатие в вебе»](/platform/compression/), [«Критический путь и Web Vitals»](/render/rendering-crp/), [«Безопасность фронтенда»](/platform/security/#s2), [«Service Worker изнутри»](/render/service-worker/) и [«Хранилища браузера»](/platform/browser-storage/#s6).';

export const PREREQ_NOTE =
  'RTT, кеш и приоритеты объясняются здесь с нуля. Известными считаются две вещи про устройство браузера: где живёт сеть и чем Service Worker отличается от кода страницы.';

export const PREREQ: Prereq[] = [
  {
    t: 'Что сеть — отдельный процесс',
    d: 'Запросами занимается не ваша вкладка: есть сетевой процесс, общий на браузер, и это объясняет и разделение кешей, и то, почему занятый JS не мешает загрузке, и почему соединения считаются не по вкладкам.',
    href: '/js/browser-architecture/',
    hrefLabel: 'Устройство браузера',
    tone: 'info' as const,
  },
  {
    t: 'Что у воркера свой цикл событий',
    d: 'Service Worker — не часть страницы: у него отдельный контекст, своя очередь задач и своя жизнь, продолжающаяся без открытых вкладок. Без этого раздел [«Service Worker»](#s7) читается как набор странных правил про `waiting` и `skipWaiting`.',
    href: '/js/event-loop/',
    hrefLabel: 'Event Loop',
    tone: 'warn' as const,
  },
];
