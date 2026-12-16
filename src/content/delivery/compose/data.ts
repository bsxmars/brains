import type { GlossaryTerm, Pitfall, Prereq, Source } from '@/entities/lesson';
import type { Scenario, ServiceRow } from '@/widgets/service-startup/model/types';

/**
 * Данные темы «Docker Compose: несколько сервисов».
 *
 * Конспекта-источника у темы нет: материал собран здесь, и потому правило проекта работает
 * в полную силу — **каждое число снято прогоном, а не вспомнено**.
 *
 * ГДЕ СНЯТО. Docker Engine 27.4.0, Docker Compose v2.31.0-desktop.2, macOS (arm64).
 * Образы: `postgres:16-alpine` (PostgreSQL 16.15), `redis:7-alpine` (Redis 7.4.11),
 * `nginx:alpine`. Все проекты назывались с префиксом `lesson-compose-` и убраны
 * командой `docker compose -p <проект> down -v` сразу после замеров.
 *
 * ЧТО СНЯТО И ГДЕ ЛЕЖИТ ЗАПИСЬ.
 *
 *  1. Два прогона одного стека (веб-приложение + база + кеш) на **пустом томе**, отличающиеся
 *     одной строкой в `depends_on`. Запись — вывод
 *     `docker events --format '{{.TimeNano}};{{index .Actor.Attributes "com.docker.compose.service"}};{{.Action}}'`
 *     и логи самих процессов; лежит в `tests/fixtures/compose/`, разбирается
 *     `tests/unit/compose.test.ts`. Числа ниже — из этой записи, а не из памяти.
 *  2. Разрешение имён, порты, слои конфигурации, тома и перезапуски — проект
 *     `lesson-compose-c` и соседние; вывод каждой команды приведён в соответствующих
 *     константах дословно.
 *
 * ВТОРОЙ ПРОХОД: ЧТО ДОПИСАНО ПО ДОКУМЕНТАЦИИ, А НЕ ЗАМЕРОМ. Docker при этом проходе
 * не запускался; у дописанного нет чисел, и страница их не приписывает:
 *   — `ENV_ORDER`, первый и последний пункты: `docker compose run -e` сильнее всех, `ENV`
 *     из образа слабее всех — docs.docker.com, «Environment variables precedence»;
 *   — `PROFILE_NOTE`, правила слияния файлов (замена одиночных значений, склейка `ports`,
 *     слияние `environment` по имени и `volumes` по пути в контейнере) — «Merge Compose files»;
 *   — `WATCH_*`: действия `sync`/`rebuild`/`sync+restart`, `up --watch`, учёт `.dockerignore` —
 *     «Use Compose Watch». ⚠️ Не проверено запуском;
 *   — `STOP_NOTE`: `deploy.resources.limits.memory` как лимит памяти сервиса — Compose file
 *     reference, `deploy`. ⚠️ Не проверено запуском.
 *
 * ТРЕТИЙ ПРОХОД: БЛОК «ЗА КАДРОМ» РАСКРЫТ И УДАЛЁН (решение автора курса). Docker не запускался:
 *   — «Сборка образа прямо в файле» → подраздел в «Изоляции, остановке и окружениях»
 *     (`BUILD_CODE`, `BUILD_FACTS`), по документации; правила кеша — ссылкой на тему про Docker;
 *   — «Лимиты и ресурсы» → синтаксис `deploy.resources` (`limits`, `reservations`) дописан
 *     в `STOP_NOTE`; что видит Node под лимитом и чем заявка отличается от потолка — ссылками
 *     на «Память в Node» и Kubernetes, без пересказа;
 *   — «Оркестраторы» → тема уже говорит это в разделе про `depends_on` (карточка про Kubernetes
 *     и readiness-пробу) и в «Смежном на сайте»; пункт снят как дубль.
 *
 * ⚠️ ЧЕГО ЗДЕСЬ НЕТ. Абсолютные миллисекунды машинозависимы: на другой машине и на другом
 * образе базы они будут другими. Поэтому тест закрепляет **отношения и порядок событий**
 * («приложение стартовало раньше, чем база начала принимать соединения»), а не дословные
 * числа — как и требует «Как меряют в этом курсе» в AGENTS.md.
 */

// ---------------------------------------------------------------------------
// Прогоны
// ---------------------------------------------------------------------------

/**
 * Метаданные двух прогонов.
 *
 * `t0` — момент, когда была введена команда `up` (снят `perl -MTime::HiRes` перед запуском);
 * от него отсчитываются все отметки на шкале демо. `elapsedMs` — сколько команда работала
 * целиком, вместе с остановкой стека.
 */
export const RUNS = {
  plain: {
    project: 'lesson-compose-a',
    t0: 1789468893.613,
    elapsedMs: 10989,
    exit: 1,
    fixture: 'tests/fixtures/compose/plain-events.txt',
  },
  healthy: {
    project: 'lesson-compose-b',
    t0: 1789468905.763,
    elapsedMs: 2343,
    exit: 0,
    fixture: 'tests/fixtures/compose/healthy-events.txt',
  },
} as const;

export const SERVICES: ServiceRow[] = [
  { name: 'db', role: 'postgres:16-alpine' },
  { name: 'cache', role: 'redis:7-alpine' },
  { name: 'app', role: 'подключается и выходит' },
];

/**
 * Две записи для демо.
 *
 * События `create`, `start`, `probe`, `healthy` и `die` — из `docker events`; `ready`
 * и `connect` — из логов самих процессов, потому что демон о них не знает, и в этом вся суть:
 * расстояние между «процесс готов» и «Compose об этом узнал» без healthcheck бесконечно.
 *
 * ⚠️ В первом сценарии события `ready` нет вовсе — и это не пропуск. Приложение упало через
 * 824 мс, `up` тут же начал сносить стек, и захват логов кончился раньше, чем база дописала
 * `initdb`. Момент её готовности в этом прогоне попросту неизвестен; в парном прогоне того же
 * файла база начала принимать соединения через 522 мс после того, как приложение уже упало
 * (`tests/fixtures/compose/plain-first-run.log`).
 */
export const SCENARIOS: Scenario[] = [
  {
    id: 'plain',
    label: 'без healthcheck',
    depends: 'depends_on: [db, cache]',
    project: RUNS.plain.project,
    verdictTone: 'err',
    verdict:
      'Приложение завершилось с ошибкой (код 1) через 824 мс: psql получил «Connection refused» — «в соединении отказано». Compose сделал то, что обещал: дождался запуска процессов. А база в этот момент ещё создавала свои файлы (initdb) и не принимала соединений на порту 5432.',
    events: [
      { at: 216, service: 'db', kind: 'create', label: 'контейнер создан' },
      { at: 221, service: 'cache', kind: 'create', label: 'контейнер создан' },
      { at: 294, service: 'app', kind: 'create', label: 'контейнер создан' },
      {
        at: 565,
        service: 'db',
        kind: 'start',
        label: 'процесс запущен — для depends_on этого достаточно',
        tone: 'warn',
      },
      { at: 565, service: 'cache', kind: 'start', label: 'процесс запущен' },
      {
        at: 717,
        service: 'app',
        kind: 'start',
        label: 'зависимости «выполнены», приложение стартует',
        tone: 'warn',
      },
      {
        at: 824,
        service: 'app',
        kind: 'connect',
        label: 'psql: connection to server at "db" (172.21.0.3), port 5432 failed: Connection refused',
        tone: 'err',
      },
      { at: 824, service: 'app', kind: 'die', exit: 1, label: 'вышел с кодом 1', tone: 'err' },
    ],
  },
  {
    id: 'healthy',
    label: 'с condition: service_healthy',
    depends: 'depends_on: { db: { condition: service_healthy } }',
    project: RUNS.healthy.project,
    verdictTone: 'ok',
    verdict:
      'Приложение завершилось успешно (код 0) через 2112 мс. Оно стартовало на 1311 мс позже, чем в первом случае. Это не потеря, а плата за то, что запрос к базе прошёл с первой попытки.',
    events: [
      { at: 141, service: 'db', kind: 'create', label: 'контейнер создан' },
      { at: 141, service: 'cache', kind: 'create', label: 'контейнер создан' },
      { at: 171, service: 'app', kind: 'create', label: 'контейнер создан' },
      { at: 377, service: 'cache', kind: 'start', label: 'процесс запущен' },
      { at: 388, service: 'db', kind: 'start', label: 'процесс запущен, база создаёт файлы (initdb)', tone: 'warn' },
      {
        at: 1207,
        service: 'db',
        kind: 'ready',
        label: 'в логе базы: database system is ready to accept connections',
        tone: 'ok',
      },
      { at: 1379, service: 'cache', kind: 'probe', label: 'проба: redis-cli ping' },
      { at: 1388, service: 'db', kind: 'probe', label: 'проба: pg_isready -U app -d appdb' },
      { at: 1420, service: 'cache', kind: 'healthy', label: 'health_status: healthy', tone: 'ok' },
      {
        at: 1430,
        service: 'db',
        kind: 'healthy',
        label: 'health_status: healthy — Compose узнал о готовности на 223 мс позже самой готовности',
        tone: 'ok',
      },
      {
        at: 2028,
        service: 'app',
        kind: 'start',
        label: 'условие выполнено, приложение стартует',
        tone: 'ok',
      },
      { at: 2112, service: 'app', kind: 'die', exit: 0, label: 'select 1 вернул 1, код 0', tone: 'ok' },
    ],
  },
];

// ---------------------------------------------------------------------------
// Раздел 1. Сервис, сеть и имена
// ---------------------------------------------------------------------------

export const STACK_CODE = `# compose.yml — конфигурация исторического стенда; app.sh для повторения приведён отдельно
name: lesson-compose-b

services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: secret
      POSTGRES_DB: appdb
    volumes:
      - dbdata:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U app -d appdb']
      interval: 1s
      timeout: 3s
      retries: 30

  cache:
    image: redis:7-alpine

  app:
    image: postgres:16-alpine
    depends_on:
      db:
        condition: service_healthy
    entrypoint: ['/bin/sh', '/app.sh']
    volumes:
      - ./app.sh:/app.sh:ro

volumes:
  dbdata:`;

export const RESOLV_CODE = `# изнутри контейнера api, проект lesson-compose-c
$ cat /etc/resolv.conf
nameserver 127.0.0.11
options ndots:0

$ getent hosts web
172.24.0.2        web  web

$ getent hosts lesson-compose-c-web-1
172.24.0.2        lesson-compose-c-web-1  lesson-compose-c-web-1

$ getent hosts db          # такого сервиса в проекте нет
$ echo $?
2

$ getent hosts example.com # внешние имена резолвер форвардит наружу
8.47.69.6         example.com  example.com`;

export const NAMES_ROWS = [
  {
    k: '`127.0.0.11`',
    what: 'встроенная справочная имён Docker (резолвер) — единственный `nameserver` в `/etc/resolv.conf`',
    why: 'снято: `cat /etc/resolv.conf` внутри контейнера',
  },
  {
    k: 'имя сервиса',
    what: '`web` → `172.24.0.2`, работает из любого сервиса проекта',
    why: 'Compose регистрирует имя сервиса в сети проекта как дополнительное имя (алиас)',
  },
  {
    k: 'имя контейнера',
    what: '`lesson-compose-c-web-1` → тот же адрес',
    why: 'у контейнера несколько имён (`DNSNames`): полное имя, имя сервиса и короткий id',
  },
  {
    k: 'чужое имя',
    what: 'не резолвится: `getent` возвращает код 2',
    why: 'у соседнего проекта своя сеть, и её имена отсюда не видны',
  },
  {
    k: 'внешнее имя',
    what: '`example.com` резолвится',
    why: 'резолвер переспрашивает DNS-сервер хоста',
  },
];

export const SCALE_CODE = `$ docker compose -p lesson-compose-c up -d --scale api=3
$ docker compose -p lesson-compose-c exec bare getent ahostsv4 api
172.24.0.8      STREAM api
172.24.0.8      DGRAM  api
172.24.0.9      STREAM api
172.24.0.9      DGRAM  api
172.24.0.3      STREAM api
172.24.0.3      DGRAM  api

$ docker compose -p lesson-compose-c exec bare getent hosts api
172.24.0.8        api  api          # один адрес: первый из трёх`;

export const NAME_FACTS = [
  {
    t: 'Сеть создаётся сама',
    d: 'В файле нет ни строки про сеть, а Compose всё равно создал сеть `lesson-compose-c_default` (обычного типа `bridge`) и подключил к ней все сервисы. Секцию `networks` пишут явно, только когда сетей нужно больше одной.',
  },
  {
    t: 'Имя сервиса — это адрес',
    d: 'В строке подключения пишут `db`, а не `localhost` и не IP-адрес: `localhost` внутри контейнера — это сам контейнер. Адрес из записи выше (`172.24.0.2`) в конфигурации не встречается ни разу и меняется от запуска к запуску: в одном из замеров тот же сервис получил `172.21.0.2`, в другом `172.23.0.3`.',
    tone: 'warn' as const,
  },
];

export const PORT_ROWS = [
  {
    k: 'внутри сети → `web:80`',
    v: 'отдал страницу nginx',
    why: '`ports` для этого не нужен вовсе: внутри сети открыты все порты контейнера',
  },
  {
    k: 'внутри сети → `web:18080`',
    v: 'нет ответа',
    why: '18080 — порт **хоста**, то есть вашего компьютера; в сети проекта такого порта нет',
  },
  {
    k: 'с хоста → `localhost:18080`',
    v: 'http 200',
    why: 'это и делает `ports: ["18080:80"]`',
  },
  {
    k: 'с хоста → `localhost:80`',
    v: 'соединения нет',
    why: 'порт 80 наружу не публиковали',
  },
];

// ---------------------------------------------------------------------------
// Раздел 3. Порядок запуска
// ---------------------------------------------------------------------------

export const DEPENDS_SHORT_CODE = `services:
  app:
    depends_on:
      - db        # ← «сначала запусти db». И ровно это, ни слова больше`;

export const DEPENDS_HEALTH_CODE = `services:
  db:
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U app -d appdb']
      interval: 1s
      timeout: 3s
      retries: 30

  app:
    depends_on:
      db:
        condition: service_healthy   # ← вот это и есть ожидание готовности`;

export const APP_FAIL_LOG = `# depends_on: [db] — прогон lesson-compose-a, том пустой
app-1  | APP resolve db: 172.21.0.3   db  db
app-1  | APP db=FAIL
app-1  | APP err: psql: error: connection to server at "db" (172.21.0.3),
app-1  |          port 5432 failed: Connection refused
app-1  |          Is the server running on that host and accepting TCP/IP connections?
app-1  | APP exit=1

# события демона, мс от команды up:
#   565  db     start          ← условие depends_on выполнено
#   717  app    start
#   824  app    die (exit 1)`;

export const APP_OK_LOG = `# condition: service_healthy — прогон lesson-compose-b, том тоже пустой
app-1  | APP resolve db: 172.23.0.3   db  db
app-1  | APP db=OK rows=1
app-1  | APP exit=0

# события демона, мс от команды up:
#    388  db    start
#   1207  db    «ready to accept connections» (лог самой базы)
#   1430  db    health_status: healthy
#   2028  app   start          ← ждали 1640 мс после старта базы
#   2112  app   die (exit 0)`;

export const CONDITIONS_ROWS = [
  {
    k: '`service_started`',
    what: 'процесс в контейнере запущен',
    when: 'по умолчанию, в том числе в короткой форме `depends_on: [db]`',
    tone: 'err' as const,
  },
  {
    k: '`service_healthy`',
    what: 'проверка готовности сервиса прошла успешно',
    when: 'у сервиса, которого ждут, должен быть описан `healthcheck`; без него Compose откажется запускать сервисы',
    tone: 'ok' as const,
  },
  {
    k: '`service_completed_successfully`',
    what: 'контейнер завершился с кодом 0',
    when: 'для разовых задач: обновить схему базы (миграции), заполнить её начальными данными',
    tone: 'info' as const,
  },
];

export const START_NUMBERS = [
  {
    k: 'приложение стартовало',
    plain: '717 мс',
    healthy: '2028 мс',
    what: 'ожидание готовности отодвинуло старт на 1311 мс',
  },
  {
    k: 'чем кончилось',
    plain: 'код 1, «Connection refused»',
    healthy: 'код 0, `select 1` вернул 1',
    what: 'та же команда, тот же образ, тот же пустой том',
  },
  {
    k: 'база приняла соединения',
    plain: 'уже после падения',
    healthy: '1207 мс',
    what: 'в первом запуске момент неизвестен: запись логов оборвалась раньше',
  },
  {
    k: '`up` работал',
    plain: '10 989 мс',
    healthy: '2343 мс',
    what: 'в первом запуске 10 секунд ушло на остановку базы — см. тонкое место «Остановка стека может занять десять секунд»',
  },
];

export const DEPENDS_FACTS = [
  {
    t: 'Порядок — не то же самое, что готовность',
    d: '`depends_on` умеет только выстроить очередь запуска. В обоих запусках база стартовала раньше приложения, но помогло это только во втором — там приложение ещё и ждало, пока база будет готова.',
    tone: 'err' as const,
  },
  {
    t: 'Повторные попытки подключения в приложении всё равно нужны',
    d: 'Даже с `service_healthy` соединение может оборваться на ходу: база перезапускается, кеш выбрасывает записи, сеть на секунду пропадает. Ожидание при старте защищает только **первое** подключение. Переподключаться приложение должно уметь само.',
  },
];

// ---------------------------------------------------------------------------
// Раздел 2. Healthcheck
// ---------------------------------------------------------------------------

/** Та же проверка, что в замере: только сервис базы, без условия у приложения. */
export const HEALTH_CODE = `services:
  db:
    image: postgres:16-alpine
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U app -d appdb']   # код 0 — готов
      interval: 1s        # как часто спрашивать
      timeout: 3s         # сколько ждать ответа
      retries: 30         # сколько неудач подряд — и unhealthy`;

export const HEALTH_FIELDS = [
  {
    k: '`test`',
    what: 'сама команда проверки; `CMD` запускает её напрямую, `CMD-SHELL` — строкой через оболочку `sh -c`',
    why: 'код выхода 0 — сервис готов, любой другой — нет',
  },
  {
    k: '`interval`',
    what: 'пауза между проверками',
    why: 'в замере 1 с; из-за неё Compose узнал о готовности базы на 223 мс позже',
  },
  {
    k: '`timeout`',
    what: 'сколько ждать ответа одной проверки',
    why: 'не ответила вовремя — проверка не прошла',
  },
  {
    k: '`retries`',
    what: 'сколько неудач подряд переводят сервис в `unhealthy` («нездоров»)',
    why: 'до первого успеха статус — `starting` («запускается»)',
  },
  {
    k: '`start_period`',
    what: 'время на разгон в начале: неудачи в этот период не засчитываются',
    why: 'нужно базам, которые долго стартуют, — иначе сервис станет `unhealthy` раньше, чем успеет подняться',
  },
];

export const HEALTH_FACTS = [
  {
    t: 'Проверки начинаются не сразу',
    d: 'Первая проверка базы прошла на 1388 мс — через один `interval` после старта контейнера (388 мс). Пока проверки не было, сервис в статусе `starting`, и условие `service_healthy` не выполнено.',
  },
  {
    t: 'Compose узнаёт о готовности с опозданием',
    d: 'База написала «ready to accept connections» на 1207 мс, а статус `healthy` Docker выставил на 1430 мс — **на 223 мс позже**. Это цена интервала между проверками: Compose узнаёт о готовности не раньше следующей проверки.',
    tone: 'warn' as const,
  },
  {
    t: 'Проверка отвечает только на свой вопрос',
    d: '`pg_isready` запускается внутри контейнера базы и подключается к ней локально, без сети (через локальный сокет). Он проверяет «сервер отвечает», а не «моё приложение подключится по сети с нужным паролем к нужной базе». Ответы на эти два вопроса совпадают далеко не всегда.',
    tone: 'err' as const,
  },
];

export const READY_RULES = [
  'Проверка должна проверять **то, чем пользуется тот, кто её ждёт**. Если приложение подключается по сети и делает запрос, пусть проверка делает то же самое, а не смотрит, жив ли процесс.',
  'Проверка должна быть лёгкой и быстрой: она запускается каждые `interval` секунд всё время, пока работает контейнер, а не только при старте.',
  'Проверка не должна зависеть от других сервисов. Иначе, когда упадёт сосед, `unhealthy` станет и этот сервис, и искать поломку вы начнёте не там.',
];

// ---------------------------------------------------------------------------
// Раздел 4. Тома
// ---------------------------------------------------------------------------

export const VOLUME_CODE = `# три запуска подряд одного и того же сервиса, пишущего строку в /data/marker.txt

$ docker compose -p lesson-compose-e up      # 1. том только что создан
writer-1  | --- что лежит в /data:
writer-1  | --- маркер:
writer-1  | (маркера нет)
writer-1  | --- после записи:
writer-1  | запись 1789473841

$ docker compose -p lesson-compose-e down    # 2. без -v
 Container lesson-compose-e-writer-1  Removed
 Network lesson-compose-e_default     Removed
$ docker volume ls --filter name=lesson-compose-e
lesson-compose-e_payload                     # ← том остался

$ docker compose -p lesson-compose-e up      # 3. поднимаем снова
writer-1  | --- маркер:
writer-1  | запись 1789473841                # ← данные на месте
writer-1  | --- после записи:
writer-1  | запись 1789473841
writer-1  | запись 1789473843

$ docker compose -p lesson-compose-e down -v # 4. а вот теперь с -v
 Volume lesson-compose-e_payload  Removed    # ← том снесён
$ docker compose -p lesson-compose-e up
writer-1  | (маркера нет)                    # ← данных нет`;

export const VOLUME_ROWS = [
  {
    k: '`docker compose down`',
    v: 'контейнеры и сеть',
    keep: 'том остаётся',
    tone: 'ok' as const,
  },
  {
    k: '`docker compose down -v`',
    v: 'контейнеры, сеть **и тома проекта**',
    keep: 'данных больше нет',
    tone: 'err' as const,
  },
  {
    k: '`docker compose rm`',
    v: 'только остановленные контейнеры',
    keep: 'том остаётся',
    tone: 'ok' as const,
  },
];

export const VOLUME_FACTS = [
  {
    t: 'Пустой именованный том заполняется файлами из образа',
    d: 'Пустой именованный том подключили к папке `/usr/share/nginx/html`. При первом использовании Docker **скопировал в него файлы, которые лежали в этой папке в образе**: внутри оказались `index.html` и `50x.html`. Так Docker поступает только с пустым томом, а не с папкой хоста.',
    tone: 'ok' as const,
  },
  {
    t: 'А папка с хоста закрывает файлы образа',
    d: 'Пустую папку с хоста подключили поверх папки образа (такое подключение называют bind-монтированием). `ls` внутри показал только `.` и `..`: файлы образа под ней не видны. Копирования здесь нет и не будет.',
    tone: 'err' as const,
  },
  {
    t: 'Том переживает контейнер, но не `-v`',
    d: 'Имя тома складывается из имени проекта и имени тома в файле: `lesson-compose-e_payload`. Если контейнер удалить и создать заново, том не пострадает. А `down -v` удаляет его вместе с данными, ничего не спрашивая.',
    tone: 'warn' as const,
  },
];

// ---------------------------------------------------------------------------
// Раздел 5. Переменные окружения
// ---------------------------------------------------------------------------

export const ENV_CODE = `# .env рядом с compose.yml
GREETING=from-dotenv

# extra.env
GREETING=from-env-file
FROM_FILE_ONLY=yes

# compose.yml
services:
  api:                       # все слои разом
    env_file: ./extra.env
    environment:
      GREETING: from-environment

  quiet:                     # только env_file
    env_file: ./extra.env

  bare: {}                   # ничего

  subst:                     # подстановка в значение
    environment:
      GREETING: \${GREETING}
      MISSING: \${NOT_DEFINED_ANYWHERE}`;

export const ENV_ROWS = [
  {
    k: '`api`',
    v: '`from-environment`',
    why: '`environment` перебивает `env_file`',
    tone: 'ok' as const,
  },
  {
    k: '`quiet`',
    v: '`from-env-file`',
    why: 'значение пришло из `env_file`, а `.env` тут вообще ни при чём',
  },
  {
    k: '`bare`',
    v: 'переменной нет',
    why: '**`.env` сам по себе внутрь контейнера не попадает**',
    tone: 'err' as const,
  },
  {
    k: '`subst`',
    v: '`from-dotenv`',
    why: 'Compose подставил `${GREETING}` из `.env`, когда читал `compose.yml`',
  },
  {
    k: '`subst`, но `GREETING=from-shell` в шелле',
    v: '`from-shell`',
    why: 'переменная из оболочки, в которой запускали команду, сильнее `.env`',
    tone: 'warn' as const,
  },
];

export const ENV_ORDER = [
  '**Сильнее всех — `docker compose run -e`.** Значение, переданное прямо в команде разового запуска, перебивает всё, что записано в файлах. (По документации; в замере этой темы не участвовало.)',
  '**`.env` нужен файлу `compose.yml`, а не контейнеру.** Из него Compose берёт значения для подстановок `${...}`, когда читает `compose.yml`. Сервис, у которого не описана ни одна переменная, не получит из `.env` ничего — это проверено на сервисе `bare`.',
  '**Переменная из оболочки перебивает `.env` в подстановке.** Когда в оболочке задали `GREETING=from-shell`, `compose config` показал `from-shell` там, где без неё стояло `from-dotenv`.',
  '**`env_file` передаёт переменные внутрь контейнера**, но значение из `environment` его перебивает.',
  '**`environment` сильнее файлов**: у сервиса `api`, где были и `env_file`, и `.env`, внутри оказалось `from-environment`. Значение, записанное в `environment` прямо текстом, оболочка не перебивает — перебить можно только подстановку `${...}`.',
  '**Слабее всех — `ENV` из Dockerfile.** Он действует, только если Compose не задал ту же переменную ни в `environment`, ни в `env_file`. Поэтому `ENV NODE_ENV=production` в образе — значение по умолчанию, а не гарантия. (По документации; в замере не участвовало. Что ещё записано в конфиг образа — в [разделе «Что такое образ»](/delivery/docker/#s1).)',
];

export const ENV_MISSING = `$ docker compose config
WARN[0000] The "NOT_DEFINED_ANYWHERE" variable is not set. Defaulting to a blank string.

$ docker compose exec subst printenv MISSING
                       # пустая строка, и сервис поднялся как ни в чём не бывало`;

// ---------------------------------------------------------------------------
// Раздел 7. Тонкие места
// ---------------------------------------------------------------------------

export const PITFALLS: Pitfall[] = [
  {
    n: '01',
    t: '`depends_on` без условия не ждёт готовности',
    tone: 'err',
    d: 'Короткая форма означает только «сначала запусти db». В замере приложение стартовало на 717 мс и обратилось к базе, которая ещё не принимала соединений: на 824 мс `psql` получил «Connection refused». Тот же файл с `condition: service_healthy` отработал успешно.',
  },
  {
    n: '02',
    t: 'Ошибка то есть, то нет: если данные базы уже созданы, всё «работает»',
    tone: 'err',
    lang: 'text',
    code: 'up на пустом томе   → exit 1, 824 мс\nup на готовом томе  → exit 0, 858 мс',
    d: 'Разница только в том, создала ли база свои файлы (`initdb`) в прошлый раз. Поэтому ошибка месяцами прячется в проекте и всплывает в CI, где том всегда пустой.',
  },
  {
    n: '03',
    t: '`service_healthy` не работает без healthcheck у того, кого ждут',
    tone: 'warn',
    d: 'Условие смотрит на результат проверки готовности. Если у сервиса `healthcheck` не описан ни в файле, ни в образе, Compose откажется запускать сервисы, а не «подождёт как-нибудь».',
  },
  {
    n: '04',
    t: 'Проверка отвечает на свой вопрос, а не на ваш',
    tone: 'err',
    d: '`pg_isready` в контейнере базы подключается локально, без сети: он проверяет «сервер отвечает», а не «моё приложение подключится по сети тем пользователем к той базе». Ответы совпадают не всегда, а условие `service_healthy` верит проверке на слово.',
  },
  {
    n: '05',
    t: 'Compose узнаёт о готовности с опозданием',
    tone: 'warn',
    d: 'База написала «ready to accept connections» на 1207 мс, а Docker выставил `healthy` на 1430 мс. Эти 223 мс набежали из-за интервала между проверками. Уменьшить его бесплатно нельзя: проверка запускается всё время, пока работает контейнер.',
  },
  {
    n: '06',
    t: '`links` больше ничего не даёт',
    d: 'Дополнительное имя из `links: [one:database]` действительно находится — проверено. Но имя сервиса и так доступно в сети проекта без единой строки настроек. `links` остался со времён, когда Docker ещё не умел создавать для проектов собственные сети. В новых файлах он не нужен.',
  },
  {
    n: '07',
    t: 'Порт для хоста и порт внутри сети — разные вещи',
    tone: 'err',
    lang: 'text',
    code: 'ports: ["18080:80"]\n\nвнутри сети  → http://web:80     ✓\nвнутри сети  → http://web:18080  ✗\nс хоста      → localhost:18080   ✓',
    d: '`ports` открывает путь **с хоста** — компьютера, на котором запущен Docker. Соседнему сервису он не нужен вовсе и ничего для него не меняет: внутри сети доступны все порты контейнера. Публиковать порт базы «чтобы приложение достучалось» — значит вынести её наружу без причины.',
  },
  {
    n: '08',
    t: 'Папка с хоста закрывает содержимое образа',
    tone: 'err',
    d: 'Пустая папка с хоста, подключённая поверх папки образа, даёт пустую папку: в замере `ls` показал `.` и `..`. У пустого **именованного** тома поведение обратное — Docker заполняет его файлами из образа (внутри оказались `index.html` и `50x.html`). Две похожие строки в `volumes`, два противоположных исхода.',
  },
  {
    n: '09',
    t: '`down -v` уносит данные молча',
    tone: 'err',
    lang: 'text',
    code: 'down     → том lesson-compose-e_payload остался\ndown -v  → Volume lesson-compose-e_payload Removed',
    d: 'Подтверждения никто не спросит. Флаг удаляет тома проекта — те, что объявлены в `volumes:`. Так что «почищу-ка я за собой» на машине разработчика стоит ему локальной базы со всеми данными.',
  },
  {
    n: '10',
    t: '`restart: always` превращает падение в бесконечный цикл',
    tone: 'warn',
    lang: 'text',
    code: 'RestartCount=7 за 12 секунд\nметки запусков: 773, 773, 774, 774, 775, 777, 780',
    d: 'Паузы между перезапусками растут — Docker каждый раз увеличивает ожидание, — но цикл не кончается никогда. Сервис, который падает из-за опечатки в настройках, будет вечно «перезапускаться», вместо того чтобы упасть и остановиться. `on-failure` с лимитом попыток обычно ближе к тому, что вы хотели; `unless-stopped` цикл не прерывает — он отличается от `always` только тем, что уважает ручную остановку.',
  },
  {
    n: '11',
    t: '`container_name` отменяет масштабирование',
    tone: 'warn',
    lang: 'text',
    code: 'WARNING: The "solo" service is using the custom\ncontainer name "lesson-compose-f-fixed". Docker requires\neach container to have a unique name. Remove the custom\nname to scale the service.',
    d: 'Имя контейнера обязано быть уникальным, поэтому второго экземпляра не будет. Дословный текст предупреждения — из замера с `--scale solo=2`.',
  },
  {
    n: '12',
    t: '`${VAR}` без значения — пустая строка и предупреждение',
    tone: 'err',
    d: 'Compose печатает `WARN[0000] The "..." variable is not set. Defaulting to a blank string.` и продолжает работу. Сервис поднимется с пустым паролем или пустым адресом, а предупреждение затеряется в выводе `up`. Значение по умолчанию задают так: `${VAR:-значение}`. Сделать переменную обязательной — так: `${VAR:?нужен адрес}`.',
  },
  {
    n: '13',
    t: 'Остановка стека может занять десять секунд',
    tone: 'warn',
    lang: 'text',
    code: 'lesson-compose-a-db-1   exit=137\nup работал 10 989 мс вместо 4488 мс',
    d: 'База в середине `initdb` не ответила на `SIGTERM`, прождала всю отсрочку и получила `SIGKILL` — отсюда 10 лишних секунд и код 137. К нехватке памяти этот код здесь отношения не имеет. Замер отсрочки — в подразделе [«Остановка»](#s6), механизм сигналов — в [разделе «Запуск: первый процесс и сигналы»](/delivery/docker/#s6) темы про Docker.',
  },
  {
    n: '14',
    t: 'Одно имя, три адреса — и клиент выбирает сам',
    d: 'После `--scale api=3` `getent ahostsv4 api` вернул три адреса. Никто не распределяет запросы между ними: библиотека клиента возьмёт первый адрес и, скорее всего, запомнит его навсегда. Распределять нагрузку должен отдельный посредник (прокси), а не справочная имён.',
  },
  {
    n: '15',
    t: '`up` против `up -d`: куда деваются логи',
    d: '`up` остаётся подключённым к контейнерам и печатает их вывод вперемешку, подписывая строки именем сервиса; Ctrl+C останавливает все сервисы. `up -d` сразу возвращает терминал, и логи надо смотреть отдельной командой: `docker compose logs -f`, `logs --tail=100 db`.',
  },
  {
    n: '16',
    t: 'Имя проекта берётся из имени папки',
    d: 'Без `name:` в файле и без `-p` проект называется по имени папки. Поэтому две копии репозитория в разных папках получают **разные** сети, тома и контейнеры. Отсюда же вопрос «почему у меня пустая база»: том с данными принадлежит проекту, а не файлу.',
  },
];

export const MEASURED = [
  {
    k: '`depends_on: [db]` — приложение стартовало и упало',
    v: 'старт 717 мс, падение 824 мс, код 1',
    where: 'lesson-compose-a',
  },
  {
    k: '`condition: service_healthy` — то же приложение прошло',
    v: 'старт 2028 мс, выход 2112 мс, код 0',
    where: 'lesson-compose-b',
  },
  {
    k: 'база начала принимать соединения',
    v: '1207 мс',
    where: 'лог postgres',
  },
  {
    k: '`healthy` выставлен демоном',
    v: '1430 мс (+223 мс)',
    where: '`docker events`',
  },
  {
    k: 'тот же файл на готовом томе',
    v: 'код 0 за 858 мс',
    where: 'lesson-compose-a',
  },
  {
    k: 'имя сервиса под `--scale api=3`',
    v: 'три адреса',
    where: 'lesson-compose-c',
  },
  {
    k: 'том после `down` / после `down -v`',
    v: 'остался / удалён',
    where: 'lesson-compose-e',
  },
  {
    k: '`restart: always` на падающем сервисе',
    v: '7 перезапусков за 12 с',
    where: 'lesson-compose-d',
  },
  {
    k: '`.env` внутри контейнера без `environment`',
    v: 'переменной нет',
    where: 'lesson-compose-c',
  },
];

// ---------------------------------------------------------------------------
// Раздел 8. Источники
// ---------------------------------------------------------------------------

export const SOURCES: Source[] = [
  {
    title: 'Compose file reference — `depends_on`',
    href: 'https://docs.docker.com/reference/compose-file/services/#depends_on',
    what: 'три условия и то, что короткая форма означает `service_started`',
  },
  {
    title: 'Compose file reference — `healthcheck`',
    href: 'https://docs.docker.com/reference/compose-file/services/#healthcheck',
    what: '`test`, `interval`, `timeout`, `retries`, `start_period`',
  },
  {
    title: 'Control startup order',
    href: 'https://docs.docker.com/compose/how-tos/startup-order/',
    what: 'официальная формулировка: ждать готовности — обязанность приложения',
  },
  {
    title: 'Environment variables precedence',
    href: 'https://docs.docker.com/compose/how-tos/environment-variables/envvars-precedence/',
    what: 'полная таблица приоритетов; проверена прогоном в разделе [«Переменные окружения»](#s5)',
  },
  {
    title: 'Compose file reference — `volumes`',
    href: 'https://docs.docker.com/reference/compose-file/volumes/',
    what: 'именованные тома, их имена и жизненный цикл',
  },
  {
    title: 'Networking in Compose',
    href: 'https://docs.docker.com/compose/how-tos/networking/',
    what: 'сеть по умолчанию, имена сервисов как хосты, порты внутри и снаружи',
  },
  {
    title: 'Container networking — embedded DNS',
    href: 'https://docs.docker.com/engine/network/',
    what: 'резолвер `127.0.0.11` и что он делает с внешними именами',
  },
  {
    title: 'Start containers automatically',
    href: 'https://docs.docker.com/engine/containers/start-containers-automatically/',
    what: 'политики перезапуска и растущие паузы между попытками',
  },
  {
    title: 'Compose Specification',
    href: 'https://github.com/compose-spec/compose-spec/blob/main/spec.md',
    what: 'сама спецификация формата — то, что реализует Compose v2',
  },
];

// ---------------------------------------------------------------------------
// Раздел 3 · штатный ответ на всю тему: up --wait
// ---------------------------------------------------------------------------

/**
 * ⚠️ Снято прогоном: Docker Engine 27.4.0, macOS arm64, образ `alpine:3`, сервис становится
 * здоровым через 4 с (`sleep 4; touch /tmp/ready`), проба `test -f` с интервалом 1 с.
 *
 * ⚠️ Первый заход этого замера соврал — и соврал **в пользу тезиса**, что хуже всего.
 * Образа не было локально, и в число попало скачивание: `up -d` «вернулся за 4670 мс»,
 * почти вровень с `--wait`. Выглядело правдоподобно и убивало весь сюжет. С уже скачанным
 * образом разница оказалась десятикратной. Отсюда правило для любого замера запуска:
 * **сначала прогреть образы, потом мерить**.
 */
export const WAIT_RUNS = {
  head: ['команда', 'вернула управление через', 'состояние сервиса в этот момент'],
  rows: [
    ['`docker compose up -d`', '**460 мс**', '`starting` — проверка готовности ещё ни разу не прошла'],
    ['`docker compose up -d --wait`', '**4808 мс**', '`healthy` — дождалась'],
    ['`up -d --wait --wait-timeout 6` на сервисе, который здоровым не станет', '**2828 мс**, код возврата **1**', '`unhealthy` — ждать дальше нечего'],
  ],
};

export const WAIT_NOTE =
  'Это стандартное решение для всей темы. `depends_on` управляет порядком запуска **внутри** набора сервисов. `--wait` отвечает на вопрос снаружи: «можно ли уже с ними работать». Обычный `up` вернул управление через 460 мс, когда проверка готовности ещё ни разу не прошла. Следующая строка вашего скрипта обратится к базе, которая ещё не отвечает.';

export const WAIT_TIMEOUT_NOTE =
  'Третья строка самая полезная. `--wait` **не ждёт вечно**. Если проверка готовности провалилась `retries` раз подряд, сервис становится `unhealthy`, и команда сразу возвращает **код 1**, не дожидаясь заданного предела. Поэтому 2828 мс вместо шести секунд: предел тут ни при чём, просто ждать больше нечего. В CI `up -d --wait` заменяет самодельные циклы `until psql ... ; do sleep 1; done`: команда дождётся готовности, а если не дождётся — завершится с ошибкой и вернёт ненулевой код.';

// ---------------------------------------------------------------------------
// Раздел 6 · изоляция сетью
// ---------------------------------------------------------------------------

export const NET_CODE = `services:
  app:
    networks: [front, back]     # и наружу, и к базе
  db:
    networks: [back]            # только к своим

networks:
  front:
  back:
    internal: true              # ← сеть без выхода наружу`;

/** ⚠️ Снято тем же прогоном: две сети, \`ping 1.1.1.1\` изнутри каждого контейнера. */
export const NET_RUNS = {
  head: ['проверка', 'app (front + back)', 'db (только back)'],
  rows: [
    ['резолвится ли имя соседа', '**да**', '**да**'],
    ['доступен ли внешний адрес `1.1.1.1`', '**да**', '**нет**'],
    ['сетей у контейнера', '2', '1'],
  ],
};

export const NET_NOTE =
  '`internal: true` отрезает **выход наружу** и не трогает связь внутри. База и приложение по-прежнему находят друг друга по имени, но из базы нельзя ни скачать пакет, ни обратиться к внешнему адресу. Это самая дешёвая изоляция: одна строка в файле вместо правил файрвола. Отсюда и ответ, зачем вообще несколько сетей: не для порядка, а чтобы у части сервисов вовсе не было пути в интернет.';

// ---------------------------------------------------------------------------
// Раздел 6 · остановка: кто уходит сам, а кого убивают
// ---------------------------------------------------------------------------

export const STOP_CODE = `services:
  polite:
    # ловит сигнал и выходит сам
    command: sh -c "trap 'exit 0' TERM; while true; do sleep 0.2; done"
  stubborn:
    # игнорирует TERM — значит будет SIGKILL по истечении отсрочки
    command: sh -c "trap '' TERM; while true; do sleep 0.2; done"
    stop_grace_period: 3s`;

/** ⚠️ Снято прогоном: `docker compose stop`, время от команды до остановки контейнера. */
export const STOP_RUNS = {
  head: ['контейнер', 'остановлен за', 'код выхода', 'что произошло'],
  rows: [
    ['ловит `SIGTERM`', '**290 мс**', '**0**', 'процесс завершился сам, как и положено'],
    ['игнорирует `SIGTERM`', '**3220 мс**', '**137**', 'прождал всю отсрочку `stop_grace_period: 3s` и был принудительно завершён сигналом `SIGKILL`'],
  ],
};

export const STOP_NOTE =
  'Код **137** — это `128 + 9`, «убит сигналом `SIGKILL`». Почему процесс может не услышать `SIGTERM` вовсе (shell-форма `CMD`, Node первым процессом) и что поправить в образе — в [разделе «Запуск: первый процесс и сигналы»](/delivery/docker/#s6); в Compose для этого есть `init: true`.';

/** Лимиты — по документации (`deploy.resources`), не прогоном; см. шапку файла. */
export const STOP_LIMITS =
  'Тот же код 137 бывает и у процесса, который упёрся в потолок памяти (`OOMKilled`). Различают два случая полем `OOMKilled` в `docker inspect`, а не кодом. Потолок задают в `deploy.resources.limits` (`memory: 256M`, `cpus: "0.5"`), а в `deploy.resources.reservations` — сколько сервису обещать. Для Node этот потолок надо согласовать с потолком кучи — в [разделе «Лимиты и контейнеры»](/js/node-memory/#s4) темы про память Node.';

export const STOP_PRACTICE =
  'Что это значит для базы. Между `SIGTERM` и `SIGKILL` у процесса есть `stop_grace_period` (по умолчанию 10 с), и за это время база должна успеть аккуратно закрыть файлы. Не успела — при следующем старте она допишет данные из журнала, куда заранее записывает изменения. Если журнала нет, недописанное пропадёт. Отсюда два правила: **не уменьшать отсрочку у хранилищ** и не полагаться на `docker compose kill` — он не даёт отсрочки вовсе.';

// ---------------------------------------------------------------------------
// Раздел 6 · один стек в разных окружениях
// ---------------------------------------------------------------------------

export const PROFILE_CODE = `services:
  app:
    environment:
      MODE: base
  debugger:
    profiles: [debug]     # поднимается только по требованию`;

/** ⚠️ Снято прогоном: число поднятых сервисов и значение переменной после слияния файлов. */
export const PROFILE_RUNS = {
  head: ['команда', 'что поднялось', 'о чём это'],
  rows: [
    ['`up -d`', '**1 сервис**', 'всё, что с `profiles`, по умолчанию выключено'],
    ['`--profile debug up -d`', '**2 сервиса**', 'профиль включает сервис, не меняя файл'],
    ['`-f compose.yml -f compose.override.yml`', '`MODE` = **override**', 'файлы **объединяются**; если ключ задан в обоих, побеждает значение из последнего'],
  ],
};

export const PROFILE_NOTE =
  'Задача одна — один файл для разных окружений, — а механизма два, и путать их не стоит. **Профиль** решает, запускать ли сервис вообще. **Объединение файлов** решает, с какими настройками. Правила слияния разные для разных ключей: одиночное значение (`image`, `command`) последний файл **заменяет**; `ports` и `expose` **склеиваются** — порт из базового файла никуда не денется; `environment` и `labels` сливаются по имени переменной, `volumes` — по пути внутри контейнера. Проверить результат до запуска можно командой `docker compose config`. Она печатает итоговый файл — после объединения, подстановки переменных и применения профилей, — то есть то, что в итоге получит Docker.';

// ---------------------------------------------------------------------------
// Раздел 6 · сборка образа прямо из файла
// ---------------------------------------------------------------------------

/**
 * ⚠️ По документации (Compose file reference, «Compose Build Specification»; `docker compose
 * build`, `up --build`) — не прогоном: все замеры темы сняты на готовых образах, чтобы сборка
 * не попала в отсчёт старта. Синтаксис YAML разбирается `tests/unit/delivery-configs.test.ts`.
 */
export const BUILD_CODE = `services:
  api:
    build:
      context: .                 # папка, которая уйдёт демону контекстом
      dockerfile: Dockerfile
      target: runtime            # ступень многоступенчатой сборки
      args:
        NODE_VERSION: "24"       # значение для ARG в Dockerfile
    image: registry.example.com/shop/api:dev   # имя, под которым сохранить результат`;

export const BUILD_FACTS = [
  {
    t: '`up` собирает образ только один раз',
    d: 'Если образа сервиса ещё нет, `docker compose up` соберёт его сам. Если есть — возьмёт готовый, **даже когда код с тех пор поменялся**. Отсюда вечное «поправил код, а в контейнере старое». Пересобрать явно: `docker compose up --build` или отдельной командой `docker compose build`.',
    tone: 'err' as const,
  },
  {
    t: 'Под капотом — тот же BuildKit с тем же кешем',
    d: 'Секция `build` запускает ту же сборку, что `docker build`, и правила кеша у неё те же: порядок инструкций решает, что пересоберётся, — [«Порядок инструкций»](/delivery/docker/#s3) в теме про Docker. `target` выбирает ступень, `args` передают значения в `ARG`. Секреты сборки через `args` не передают: для них есть `build.secrets`, по той же причине, что в [тонком месте про секреты в слоях](/delivery/docker/#s7).',
  },
  {
    t: 'Как называется собранный образ',
    d: 'Без `image` Compose называет результат по проекту и сервису: `<проект>-api`. С `image` рядом с `build` — этим именем, и его же потом можно отправить в реестр командой `docker compose push`. Так один файл описывает и сборку для разработки, и имя, под которым образ уедет дальше.',
    tone: 'info' as const,
  },
];

// ---------------------------------------------------------------------------
// Раздел 6 · разработка: код с хоста в контейнере
// ---------------------------------------------------------------------------

export const WATCH_CODE = `services:
  web:
    build: .
    develop:
      watch:
        - action: sync        # правка в src/ — файл копируется в контейнер
          path: ./src
          target: /app/src
        - action: rebuild     # правка package.json — образ пересобирается
          path: package.json

$ docker compose up --watch     # или отдельной командой: docker compose watch`;

export const WATCH_NOTE =
  'Привычный способ отдать контейнеру свежий код — подключить папку проекта целиком: `volumes: ["./:/app"]`. Он работает, но папка хоста **закрывает** всё, что лежало в `/app` в образе (тонкое место 08), включая `node_modules`, собранный под Linux. Вместо него контейнер видит ваш `node_modules`, собранный под macOS, — та же беда, что с забытым `.dockerignore` в [теме про образ](/delivery/docker/#s7). `develop.watch` устроен иначе: Compose следит за указанными путями и **копирует** изменённые файлы в контейнер (`sync`), пересобирает образ (`rebuild`) или копирует и перезапускает сервис (`sync+restart`). Правила `.dockerignore` при этом действуют, так что `node_modules` остаётся тем, что поставил `npm ci` внутри. Одно условие: `sync` только кладёт файл — заметить его и перезагрузиться должно само приложение (сервер разработки с горячей перезагрузкой).';

/* ──────────────────── Вводный раздел · словарь темы ──────────────────── */

/**
 * Слова, которыми тема пользуется раньше, чем объясняет.
 *
 * Тема начинается сразу с отношений между сервисами, а «сервис», «том» и «healthcheck»
 * стоят уже в первом экране. Каждое объясняется одной фразой — но до объяснения читатель,
 * пришедший из поиска, доходит через два раздела.
 */
export const GLOSSARY: GlossaryTerm[] = [
  {
    k: 'сервис',
    d: 'Описание, из которого получается **один контейнер или несколько** (`--scale api=3` даёт три). Имя сервиса при этом одно — и по нему сервис находят в сети. Кто путает сервис с контейнером, тот потом не понимает, что происходит при масштабировании.',
  },
  {
    k: 'проект',
    d: 'Всё, что запущено из одного файла: сервисы, их сеть и тома. Такой набор ещё называют стеком. Имя проекта (по умолчанию — имя папки) становится приставкой в именах контейнеров, сетей и томов. Поэтому два клона репозитория в разных папках не видят друг друга, а после переименования папки данные «пропадают».',
  },
  {
    k: '`depends_on`',
    d: '**Порядок запуска, а не ожидание готовности.** Короткая форма означает `service_started`: процесс стартовал — условие выполнено, даже если база ещё создаёт свои файлы и не отвечает. Вся тема построена на этом различии.',
  },
  {
    k: 'healthcheck',
    d: 'Проверка готовности: команда, которую Docker по расписанию запускает внутри контейнера, чтобы узнать «ты готов?». Каждый такой запуск называют пробой. Пока ни одна проба не прошла, статус — `starting`; после `retries` неудач подряд — `unhealthy`. Условие `condition: service_healthy` работает только вместе с ней.',
  },
  {
    k: 'том (volume)',
    d: 'Папка для данных, которая живёт **дольше контейнера**; ею управляет Docker. Именованный том переживает `down` и пересоздание сервиса. Папка с вашего компьютера, подключённая в контейнер, — другое дело, и правила у неё другие.',
  },
  {
    k: 'встроенный DNS (embedded DNS)',
    d: 'Справочная имён по адресу `127.0.0.11`, она есть в каждом контейнере. Она превращает имя сервиса в IP-адрес. Поэтому в строке подключения пишут `db`, а не IP: адрес при пересоздании контейнера меняется, а имя остаётся.',
  },
  {
    k: 'порт внутри и снаружи',
    d: '`ports: "8080:3000"` делает порт 3000 контейнера доступным с хоста как 8080. Но **внутри сети сервисы обращаются друг к другу по порту самого контейнера** — 3000, — и эта публикация им не нужна. Классическая ошибка: приложение обращается к соседу по опубликованному порту вместо настоящего.',
  },
  {
    k: 'политика перезапуска (restart)',
    d: 'Что Docker делает с упавшим контейнером: `no`, `on-failure`, `always`, `unless-stopped`. Паузы между попытками каждый раз растут, поэтому «оно само поднимется» иногда значит «поднимется через минуту».',
  },
];

/* ──────────────────── Раздел 0 · перед началом ──────────────────── */

/* ──────────────────── Врезки «на пальцах» и подпись к демо ──────────────────── */

/** `depends_on` — во вводном разделе, где различие «запущен / готов» звучит впервые. */
export const PLAIN_DEPENDS =
  'Короткий `depends_on` — это «сначала включи духовку, потом ставь пирог». Кнопку нажали — условие выполнено, и пирог ставят сразу, хотя духовка ещё холодная. `condition: service_healthy` — «ставь, когда термометр покажет 180»: ждут не нажатия кнопки, а нужного состояния.';

/** Имя сервиса как адрес — сразу под первым compose-файлом. */
export const PLAIN_NETWORK =
  'Сеть проекта похожа на офисную АТС. У каждого сервиса внутренний номер, и номер этот — имя: `db`, `cache`, `api`. Набираете имя — справочная (`127.0.0.11`) соединяет с тем, кто сейчас сидит на этом месте. Настоящий адрес за именем меняется при каждом пересоздании контейнера, как меняются сотрудники на должности, — поэтому в конфиге пишут должность, а не личный телефон.';

/** Healthcheck — в начале раздела про готовность. */
export const PLAIN_HEALTHCHECK =
  'Healthcheck — вопрос «ты готов?», который Compose задаёт контейнеру по расписанию. Отвечает не сам сервис, а команда, которую написали вы, и Compose верит ей на слово. Если команда проверяет «процесс жив», а приложению нужно «мой запрос выполнится», ответ «да» будет честным и бесполезным — как спросить ресторан «вы открыты?», когда хотели узнать, есть ли свободный стол.';

/** Том — в начале раздела про данные. */
export const PLAIN_VOLUME =
  'Контейнер — гостиничный номер: после выезда его убирают начисто, и всё, что осталось на столе, пропадает. Именованный том — сейф, арендованный отдельно от номера: сменили номер — сейф с содержимым на месте. `down` сдаёт номер, `down -v` вскрывает ещё и сейф.';

/** Подпись к демо запуска: органы управления и на что смотреть. */
export const STARTUP_DEMO_NOTE =
  'Исторические записи двух запусков сентября 2026 года; в обоих база создаётся с нуля. В первом app обращается к базе после start и получает отказ; во втором условие service_healthy пропускает его только после успешной проверки. Запись не моделирует все будущие состояния зависимости.';

export const PREREQ_NOTE =
  'Compose работает с готовыми образами и обычной сетью — ни то, ни другое он не придумывает сам.';

export const PREREQ: Prereq[] = [
  {
    t: 'Что такое образ и из чего он состоит',
    d: 'Compose не собирает образы заново, а берёт готовые. Образ — шаблон, из которого запускают контейнер. Что внутри образа, почему он столько весит и что такое ступень сборки, разобрано отдельно. Здесь все сервисы берут готовые образы: иначе в замеры старта попала бы ещё и сборка.',
    href: '/delivery/docker/',
    hrefLabel: 'Docker: образ и слои',
    tone: 'info' as const,
  },
  {
    t: 'Имя, адрес и порт',
    d: 'Compose ничего не меняет в том, как работает сеть: он только сам создаёт её и даёт сервисам имена. Прежде чем подключиться, клиент узнаёт по имени IP-адрес (это делает DNS) и открывает соединение на определённый порт этого адреса — номер «двери», за которой слушает процесс. Оба шага и их цена в запросе браузера показаны в теме про сеть.',
    href: '/platform/network/#s1',
    hrefLabel: 'Сеть и кеширование, «От адреса до первого байта»',
    tone: 'warn' as const,
  },

];

/**
 * Смежное на сайте.
 *
 * Блока связей у темы не было: ссылки по тексту есть, а общего выхода «куда дальше» нет —
 * при том что тема стоит ровно посередине направления и естественно ведёт и назад, и вперёд.
 */
export const RELATED =
  'Смежное на сайте: [Docker: образ и слои](/delivery/docker/) — то, из чего состоит каждый сервис этого файла. [Kubernetes: развёртывание](/delivery/kubernetes/) — те же вопросы готовности и порядка, но с пробами и контроллерами вместо `depends_on`. [Сеть и кеширование](/platform/network/) — что такое порт, имя и разрешение адреса. [Память в Node](/js/node-memory/) — почему лимит контейнера и потолок кучи надо согласовывать руками.';

// ---------------------------------------------------------------------------
// Трудные места — подробно
// ---------------------------------------------------------------------------

/**
 * Поля healthcheck на одной временной шкале. Автор курса (2026-09-29): трудное не сокращать,
 * а объяснять подробно и просто. `HEALTH_FIELDS` называл поля таблицей, а `HEALTH_FACTS` —
 * отметки замера по отдельности; здесь поля разобраны на одной шкале того же прогона
 * (`lesson-compose-b`). Отметки — ровно те, что в `HEALTH_FACTS` и `START_NUMBERS`; поведение
 * `retries`, `timeout` и `start_period` — по `HEALTH_FIELDS` и `WAIT_TIMEOUT_NOTE`
 * (документация Compose, `healthcheck`). Новых чисел нет; «около 30 секунд» — арифметика
 * `retries × interval` для проверок, отвечающих отказом сразу.
 */
export const HEALTH_SCENE: string[] = [
  'Возьмём запуск базы с пустым томом из замера и проследим одну шкалу — миллисекунды от команды `up`. **388 мс:** контейнер базы запущен, статус `health: starting`. **1207 мс:** база пишет в лог «ready to accept connections» — она готова. **1388 мс:** первая проверка готовности, через одну секунду после старта контейнера. **1430 мс:** Docker выставляет `healthy`, и только после этого стартует приложение, которое ждёт `service_healthy` (в замере — на 2028 мс).',
  'Что было бы **без проверки**. Без healthcheck Docker знает только «процесс запущен» — это отметка 388 мс. База в этот момент ещё 800 миллисекунд создаёт свои файлы. Приложение, которое стартует по отметке «запущен», приходит к базе в этот промежуток и падает с «Connection refused» — ровно так и вышло в первом прогоне раздела про `depends_on`.',
];

export const HEALTH_FIELD_STEPS: { k: string; what: string; cost: string }[] = [
  {
    k: 'interval: 1s',
    what: 'Объясняет две отметки шкалы. Первая проверка идёт не при старте контейнера, а через один интервал — на 1388 мс, а не на 388. И база была готова уже на 1207 мс, но узнал об этом Docker только на следующей проверке: **223 мс** ожидания — это доля интервала, в которую попал момент готовности.',
    cost: 'Меньше интервал — раньше узнаём о готовности, но проверка идёт всё время жизни контейнера, а не только на старте. `interval: 100ms` ради сотни миллисекунд при запуске — это десять запусков `pg_isready` в секунду вместо одного, и так до остановки контейнера.',
  },
  {
    k: 'timeout: 3s',
    what: 'На шкале не проявился: `pg_isready` отвечал быстро. Он нужен на случай, когда проверка **зависла** — например, ждёт соединения, которое никто не принимает. Через три секунды такая проверка считается проваленной, и следующая начнётся по расписанию.',
    cost: 'Слишком короткий — медленный, но живой сервис будет время от времени проваливать проверку и выглядеть больным.',
  },
  {
    k: 'retries: 30',
    what: 'Пока ни одна проверка не прошла, статус `starting`, и провалы подряд считаются. Тридцатый провал подряд переводит сервис в `unhealthy`: при интервале в секунду и проверке, которая отказывает сразу, это около тридцати секунд. Здесь база прошла с первой попытки, и счётчик не понадобился.',
    cost: 'Мало — медленно стартующую базу объявят нездоровой, и `up --wait` вернёт код 1 раньше, чем она поднимется. Много — настоящая поломка обнаружится позже.',
  },
  {
    k: 'start_period (в примере не задан)',
    what: 'Окно в начале жизни контейнера, в котором провалы **не засчитываются** в `retries`. Для базы, которая стартует за секунду, не нужно. Для той, что при первом запуске минуту накатывает данные, — это способ не раздувать `retries` ради старта.',
    cost: 'Ничего не ускоряет: проверки в этом окне идут как обычно, и первая удачная сразу даёт `healthy`.',
  },
];

/** Продолжение `PLAIN_HEALTHCHECK` — тот же вопрос «ты готов?», но по расписанию. */
export const PLAIN_HEALTH_FIELDS =
  'Тот же вопрос «ты готов?», но теперь видно расписание. `interval` — как часто заглядывать в дверь: раз в секунду — узнаете о готовности не позже чем через секунду, но и стучать будете всю смену. `timeout` — сколько ждать ответа на стук, прежде чем решить «молчит». `retries` — после скольких «не готов» подряд перестать ждать и сказать «заболел». `start_period` — «первые полчаса после открытия не стучать в счёт».';

/**
 * Два момента, когда Compose работает с переменными. Автор курса (2026-09-29): не сокращать,
 * а объяснять подробно. `ENV_ROWS` и `ENV_ORDER` давали итог по сервисам и список «кто
 * сильнее», но главная причина путаницы — что подстановка и окружение контейнера случаются
 * в разное время — была рассыпана по пунктам. Пример — тот же `ENV_CODE`; результаты — ровно
 * `ENV_ROWS` (замер) и `ENV_ORDER` (про `ENV` образа — по документации, помечено там же).
 */
export const ENV_SCENE: string[] = [
  'Одна переменная `GREETING` из листинга выше. Путаница с ней почти всегда от одного: Compose работает с переменными **в два разных момента**, и у каждого момента свои источники. **Первый — чтение `compose.yml`:** Compose раскрывает в тексте файла подстановки `${...}`, как в шаблоне письма. **Второй — создание контейнера:** процесс получает окружение, собранное из `env_file` и `environment`. Источник, который участвует в первом моменте, во втором не участвует — и наоборот.',
  'Как это выглядит, если про два момента не знать. В `.env` лежит `GREETING=from-dotenv`, у сервиса `bare` нет ни одной строки про переменные — и внутри него `GREETING` нет вовсе. Кажется, что `.env` «не подхватился». На деле он подхватился — только в первый момент, а подставлять в описание `bare` было нечего.',
];

export const ENV_SOURCES: { k: string; when: string; what: string; loses: string }[] = [
  {
    k: '`.env` рядом с `compose.yml`',
    when: 'чтение файла',
    what: 'Даёт значения для подстановок `${...}`. У `subst` строка `GREETING: ${GREETING}` превратилась в `GREETING: from-dotenv` ещё до создания контейнера.',
    loses: 'переменной оболочки с тем же именем. Внутрь контейнера сам не попадает никогда — только через подстановку',
  },
  {
    k: 'переменная оболочки',
    when: 'чтение файла',
    what: 'Тоже участвует в подстановке, и сильнее `.env`: с `GREETING=from-shell` в оболочке `compose config` показал `from-shell` там, где стояло `from-dotenv`.',
    loses: 'значению, записанному в `environment` текстом: перебить можно только `${...}`, а не готовую строку',
  },
  {
    k: '`env_file: ./extra.env`',
    when: 'создание контейнера',
    what: 'Передаёт переменные файла внутрь контейнера — в обход подстановки. У `quiet` нет ни `environment`, ни `${...}`, а внутри `from-env-file`: значение пришло прямо из файла, `.env` тут ни при чём.',
    loses: '`environment` с тем же именем',
  },
  {
    k: '`environment:`',
    when: 'создание контейнера',
    what: 'Задаёт переменную прямо в описании сервиса. У `api` были и `env_file`, и `.env`, а внутри оказалось `from-environment`.',
    loses: 'только `docker compose run -e` — значению из команды разового запуска',
  },
  {
    k: '`ENV` в Dockerfile',
    when: 'сборка образа — ещё раньше обоих моментов',
    what: 'Записан в конфиг образа и действует, если Compose не передал переменную с тем же именем.',
    loses: 'всем: и `env_file`, и `environment`. Поэтому `ENV NODE_ENV=production` в образе — значение по умолчанию, а не гарантия',
  },
];

/** Врезка к `ENV_SCENE`: два момента — шаблон и конверт. */
export const PLAIN_ENV =
  '`compose.yml` — шаблон письма. `.env` и переменные оболочки — данные для слияния: их подставляют в текст шаблона, пока письмо печатают, и на этом их роль кончается. `env_file` и `environment` — то, что кладут в конверт: это и получит адресат, контейнер. Что не попало ни в текст, ни в конверт, адресат не увидит, сколько бы оно ни лежало на столе отправителя. А `ENV` из Dockerfile — то, что уже напечатано на бланке: вложение с тем же именем его перекрывает.';

// ---------------------------------------------------------------------------
// Схемы
// ---------------------------------------------------------------------------

/**
 * Схема «хост, сеть проекта и справочная имён» (раздел «Сервис, сеть и имена», перед
 * карточкой «Как имя превращается в адрес внутри контейнера»).
 *
 * Всё на ней — из того же раздела и того же проекта `lesson-compose-c`: адреса из
 * `RESOLV_CODE` и `SCALE_CODE`, ответы справочной — из `NAMES_ROWS`, двери наружу —
 * из `PORT_ROWS` (`ports: ["18080:80"]`). Новое только одно — расположение: что лежит
 * внутри сети, а что снаружи, на хосте.
 */
export const NETWORK_DIAGRAM = {
  title: 'Хост, сеть проекта и справочная имён',
  caption:
    'Внутри сети сервисы находят друг друга по имени и видят все порты; с хоста виден только порт, открытый через `ports`.',
  host: 'хост — ваш компьютер',
  hostCalls: [
    { t: '`localhost:18080` → `web:80`', r: 'http 200 — это и делает `ports: ["18080:80"]`', ok: true },
    { t: '`localhost:80`', r: 'соединения нет — наружу не публиковали', ok: false },
  ],
  network: 'сеть `lesson-compose-c_default`',
  containers: [
    { k: 'web', addrs: ['172.24.0.2'], port: ':80' },
    { k: 'api ×3', addrs: ['172.24.0.8', '172.24.0.9', '172.24.0.3'] },
  ],
  innerCalls: [
    { t: '`api` → `web:80`', r: 'отдал страницу', ok: true },
    { t: '`api` → `web:18080`', r: 'нет ответа: 18080 — порт хоста', ok: false },
  ],
  resolver: {
    t: 'справочная `127.0.0.11` — в каждом контейнере',
    rows: [
      { q: '`web`', a: '`172.24.0.2`', ok: true },
      { q: '`api`', a: 'три адреса; `getent hosts` отдаёт первый', ok: true },
      { q: '`example.com`', a: 'переспрашивает DNS-сервер хоста', ok: true },
      { q: '`db`', a: 'не резолвится, код 2: у соседнего проекта своя сеть', ok: false },
    ],
  },
};

/**
 * Схема «одна шкала запуска» (раздел «Проверка готовности», подзаголовок «Четыре поля
 * на одной шкале запуска», сразу после `HEALTH_SCENE`).
 *
 * Все отметки — из `HEALTH_SCENE` и `HEALTH_FIELD_STEPS`: 388, 1207, 1388 и 1430 мс от
 * команды `up`, окно в 223 мс между готовностью базы и статусом `healthy`. Положение на шкале
 * пропорционально этим числам; других чисел на схеме нет. Окно «без проверки» —
 * промежуток, который `HEALTH_SCENE` называет словами: от «запущен» до «готова».
 */
export const HEALTH_TIMELINE = {
  title: 'Исторический запуск базы · сентябрь 2026',
  caption:
    'Готовность базы, статус healthy и старт app — три разных события. В сохранённом прогоне app стартовал на 2028 мс, уже после healthy на 1430 мс. Эти интервалы не являются нормативами Compose.',
  max: 2200,
  ticks: [0, 500, 1000, 1500, 2000],
  rows: [
    { k: 'контейнер запущен, `health: starting`', at: 388, tone: 'warn' },
    { k: 'база создаёт свои файлы', from: 388, to: 1207, tone: 'dim' },
    { k: 'без проверки приложение приходит сюда — «Connection refused»', from: 388, to: 1207, tone: 'err' },
    { k: 'база готова: «ready to accept connections»', at: 1207, tone: 'ok' },
    { k: '`interval: 1s` — первая проверка', from: 388, to: 1388, at: 1388, tone: 'info' },
    { k: '223 мс: база готова, а Docker ещё не знает', from: 1207, to: 1430, tone: 'warn' },
    { k: '`healthy` — условие `service_healthy` выполнено', at: 1430, tone: 'ok' },
    { k: 'условие уже выполнено, Compose ещё запускает app', from: 1430, to: 2028, tone: 'info' },
    { k: 'app стартовал — отдельное событие', at: 2028, tone: 'ok' },
  ],
};

/** Документируемый Compose v2 long-form: это политика явного restart, а не наблюдение здоровья. */
export const DEPENDENCY_RESTART_CODE = `services:
  db:
    image: postgres:16-alpine
    restart: on-failure:3
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d appdb"]
  app:
    image: example/app:1.0
    depends_on:
      db:
        condition: service_healthy
        restart: true`;

/** Минимальная программа для повторения проверки подключения, не утраченный исходник исторической записи. */
export const APP_SCRIPT_CODE = `#!/bin/sh
set -eu
export PGPASSWORD=secret
exec psql -h db -U app -d appdb -v ON_ERROR_STOP=1 -tAc 'SELECT 1'`;
