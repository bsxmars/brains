import { gzipSync } from 'node:zlib';
import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { waitForServer } from '../helpers/wait-for-server';
import { describe, expect, it } from 'vitest';
import * as t from '@/content/delivery/nginx-proxy/data';
import { loadLocationApi, loadServerApi } from '@/widgets/nginx-lab/model/run';

/**
 * Тема «Nginx как обратный прокси».
 *
 * `LOCATION_CODE`, `PROXY_CODE` и `SERVER_CODE` — строки из темы: напечатаны на странице
 * и исполняются демо. Здесь они прогоняются по журналам стенда — ответам настоящего nginx
 * 1.30.0 в Docker (как снято — шапка `data.ts`). На каждый адрес модель обязана назвать ту же
 * location, тот же путь у бэкенда и тот же редирект; на каждый `Host` — тот же server.
 *
 * Старые журналы не выдаются за переснятые. Дополнительный короткий HTTP-стенд проверяет
 * границы buffering/read_timeout на локальном образе nginx, если Docker доступен.
 */

const loc = loadLocationApi(t.LOCATION_CODE, t.PROXY_CODE);
const srv = loadServerApi(t.SERVER_CODE);
const locs = loc.parseLocations(t.LOC_CONF);

const docker = promisify(execFile);
const IMAGE = 'nginx:1.30.0-alpine-slim';
const HAS_NGINX = (() => {
  try {
    execFileSync('docker', ['image', 'inspect', IMAGE], { stdio: 'pipe', timeout: 3000 });
    execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], { stdio: 'pipe', timeout: 3000 });
    return true;
  } catch { return false; }
})();

it.skipIf(!HAS_NGINX)('nginx: buffering on передаёт данные до конца ответа; таймаут после заголовков оставляет 200 с оборванным телом', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nginx-boundaries-'));
  const name = `lesson-nginx-${randomUUID()}`;
  const pending = new Set<http.ServerResponse>();
  let release: (() => void) | undefined;
  const backend = http.createServer((req, res) => {
    pending.add(res);
    res.on('close', () => pending.delete(res));
    if (req.url === '/buffered') {
      res.write('x'.repeat(128 * 1024));
      release = () => res.end('finished');
    } else if (req.url === '/partial') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.write('started');
    } // /headers намеренно молчит до таймаута прокси.
  });
  await new Promise<void>((resolve) => backend.listen(0, '0.0.0.0', resolve));
  const backendPort = (backend.address() as { port: number }).port;
  writeFileSync(join(dir, 'nginx.conf'), `events {}\nhttp {
    access_log off;
    server { listen 8080;
      location = /ready { return 204; }
      location / { proxy_pass http://app:${backendPort}; proxy_read_timeout 250ms;
        proxy_buffering on; proxy_buffers 4 4k; proxy_buffer_size 4k;
        proxy_busy_buffers_size 8k; proxy_max_temp_file_size 0;
      }
      location /partial { proxy_pass http://app:${backendPort};
        proxy_read_timeout 250ms; proxy_buffering off;
      }
    }
  }`);
  try {
    await docker('docker', ['run', '--pull=never', '-d', '--name', name,
      '--add-host', 'app:host-gateway', '-p', '127.0.0.1::8080',
      '-v', `${dir}/nginx.conf:/etc/nginx/nginx.conf:ro`, IMAGE]);
    const { stdout } = await docker('docker', ['inspect', name, '--format', '{{(index (index .NetworkSettings.Ports "8080/tcp") 0).HostPort}}']);
    const port = Number(stdout.trim());
    await waitForServer(`http://127.0.0.1:${port}/ready`, { attempts: 10 });
    const read = (path: string, onData?: () => void) => new Promise<{ status: number; body: string; complete: boolean }>((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port, path, agent: false }, (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; onData?.(); });
        const done = () => resolve({ status: res.statusCode ?? 0, body, complete: res.complete });
        res.on('end', done);
        res.on('aborted', done);
        res.on('error', (error) => { if (res.complete) reject(error); });
      });
      req.setTimeout(5000, () => req.destroy(new Error('HTTP-стенд nginx завис')));
      req.on('error', reject);
    });
    // Backend завершится только после первого чтения клиента. Если прокси собирает
    // весь ответ прежде отправки, этот обмен не сможет успешно завершиться.
    const buffered = await read('/buffered', () => {
      const finish = release;
      release = undefined;
      finish?.();
    });
    expect(buffered).toEqual({ status: 200, body: 'x'.repeat(128 * 1024) + 'finished', complete: true });
    const beforeHeaders = await read('/headers');
    expect(beforeHeaders.status).toBe(504);
    const afterHeaders = await read('/partial');
    expect(afterHeaders).toEqual({ status: 200, body: 'started', complete: false });
    expect(t.TIMEOUT_NOTE).toContain('заменить статус на 504 поздно');
  } finally {
    await docker('docker', ['rm', '-f', name]).catch(() => undefined);
    for (const response of pending) response.destroy();
    backend.closeAllConnections();
    await new Promise<void>((resolve) => backend.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('разбор конфига', () => {
  it('десять location в том же порядке, что на стенде', () => {
    expect(locs.map((l) => [l.text, l.pass])).toEqual([
      ['= /', 'http://backend'],
      ['/', 'http://backend'],
      ['/api/', 'http://backend/'],
      ['/api/v1/', 'http://backend/internal/v1/'],
      ['/v2', 'http://backend/'],
      ['/images/', 'http://backend/img'],
      ['^~ /static/', 'http://backend'],
      ['~ \\.json$', 'http://backend'],
      ['~ ^/api/v1/.+\\.json$', 'http://backend'],
      ['~* \\.(png|jpe?g)$', 'http://backend'],
    ]);
  });
});

describe('модель выбора location против журнала nginx 1.30', () => {
  it('путь заказа с завершающим слешем в proxy_pass и без него', () => {
    const uri = '/api/orders';
    const withoutSlash = loc.parseLocations(t.LOC_CONF.replace('proxy_pass http://backend/;', 'proxy_pass http://backend;'));
    expect(loc.proxyPath(loc.findLocation(locs, uri), uri)).toBe('/orders');
    expect(loc.proxyPath(loc.findLocation(withoutSlash, uri), uri)).toBe('/api/orders');
  });

  for (const [name, journal] of [['LOC_JOURNAL', t.LOC_JOURNAL], ['NORM_JOURNAL', t.NORM_JOURNAL]] as const) {
    it(`${name}: location, путь у бэкенда и редирект — как у nginx (${journal.length} адресов)`, () => {
      for (const p of journal) {
        const found = loc.findLocation(locs, p.uri);
        expect(found.location?.text ?? null, p.uri).toBe(p.location);
        expect(loc.proxyPath(found, p.uri), p.uri).toBe(p.backend);
        if (p.status === 301) {
          // nginx пишет абсолютный адрес со своим портом; путь и аргументы — те же.
          expect(p.redirect, p.uri).toBe(`http://127.0.0.1:8080${found.redirect}`);
        } else {
          expect(found.redirect, p.uri).toBeNull();
        }
      }
    });
  }

  it('все адреса демо есть в журналах — под каждым стоит ответ стенда', () => {
    const known = new Set([...t.LOC_JOURNAL, ...t.NORM_JOURNAL].map((p) => p.uri));
    for (const g of t.PROBE_GROUPS) for (const u of g.uris) expect(known.has(u), u).toBe(true);
  });

  it('утверждения раздела о регулярках и префиксах', () => {
    // Регулярка перебивает префикс /images/, ^~ — защищает /static/.
    expect(loc.findLocation(locs, '/images/logo.png').by).toBe('regex');
    expect(loc.findLocation(locs, '/static/logo.png').by).toBe('^~');
    // Первая по порядку регулярка побеждает более «точную».
    const f = loc.findLocation(locs, '/api/v1/export.json');
    expect(f.regexes.map((r) => r.hit)).toEqual([true]);
    expect(f.longest?.text).toBe('/api/v1/');
    // Префикс сравнивается посимвольно: /v2beta — в location /v2.
    expect(loc.findLocation(locs, '/v2beta').location?.text).toBe('/v2');
    expect(t.LOC_NOTE).toContain('первая по порядку побеждает');
  });

  it('нормализация: %2F раскрывается до разбора «..»', () => {
    expect(loc.normalize('/api/a%2F..%2Fb').path).toBe('/api/b');
    expect(loc.normalize('/api//users').path).toBe('/api/users');
    expect(loc.normalize('/a/..').path).toBe('/');
    expect(t.NORM_NOTE).toContain('`/api/a%2F..%2Fb` доезжает как `/b`');
  });
});

describe('модель выбора server против журнала nginx 1.30', () => {
  const servers = srv.parseServers(t.SERVER_CONF);
  /** Что отвечает каждый server: текст из `return 200 "…"` или обрыв для `return 444`. */
  const answers = [...t.SERVER_CONF.matchAll(/server\s*\{([^}]*)\}/g)].map((m) => {
    const r = /return (\d+)(?: "([^"]*)")?;/.exec(m[1]);
    if (!r) throw new Error('server без return');
    return r[1] === '444' ? null : (r[2] ?? '').replace('\\n', '');
  });

  it(`каждый Host попал в тот же server (${t.SERVER_JOURNAL.length} запросов)`, () => {
    expect(servers).toHaveLength(8);
    for (const p of t.SERVER_JOURNAL) {
      const f = srv.findServer(servers, p.port, p.host);
      const a = answers[f.server.index];
      const expected = a === null ? 'закрыто без ответа' : a.replace('$branch', (p.host ?? '').split('.')[0]);
      expect(expected, `${p.port} ${p.host}`).toBe(p.answer);
    }
  });

  it('звёздочка nginx закрывает несколько меток, первый server — умолчание без default_server', () => {
    expect(srv.findServer(servers, 8081, 'a.b.shop.test').name).toBe('*.shop.test');
    expect(srv.findServer(servers, 8081, 'unknown.example').by).toBe('first');
    expect(srv.findServer(servers, 8082, 'unknown.example').by).toBe('default_server');
  });
});

describe('утверждения текста, которые проверяются без nginx', () => {
  it('`//users` в new URL читается как хост, а `//` бросает', () => {
    const u = new URL('//users', 'http://x');
    expect(u.host).toBe('users');
    expect(u.pathname).toBe('/');
    expect(() => new URL('//', 'http://x')).toThrow(TypeError);
    expect(t.DOUBLE_SLASH_NOTE).toContain("`new URL('//users', 'http://x').pathname` — это `/`");
  });

  it('gzip: тело стенда 2811 байт, уровень 1 даёт те же 458, что nginx', () => {
    // То же тело, что отдаёт бэкенд стенда на /json.
    const body = JSON.stringify({
      items: Array.from({ length: 60 }, (_, i) => ({ id: i, title: 'item number ' + i, price: 100 + i })),
    });
    expect(Buffer.byteLength(body)).toBe(2811);
    expect(gzipSync(body, { level: 1 }).length).toBe(458);
    expect(t.GZIP_ROWS.map((r) => r.bytes)).toEqual([2811, 458, 2811, 2811]);
    expect(t.GZIP_NOTE).toContain('2811 байт стали 458');
  });

  it('SSE: «пачка» — одно чтение после всех пяти событий', () => {
    for (const r of t.STREAM_ROWS) {
      for (const reads of [r.v130, r.v127]) {
        // Последнее чтение всегда после пятого события; «пачка» — это ровно [5].
        expect(reads.at(-1)).toBe(5);
        expect([...reads].sort((a, b) => a - b)).toEqual(reads);
      }
    }
    const def = t.STREAM_ROWS[0];
    expect(def.v127).toEqual([5]);
    expect(def.v130).toEqual([1, 2, 3, 4, 5]);
  });

  it('толпа: без блокировки 10 походов к бэкенду, с ней — 1', () => {
    expect(t.CROWD_ROWS.map((r) => r.origin)).toEqual([10, 1]);
  });
});

describe('proxy_pass в location с регуляркой', () => {
  // nginx 1.30.0 (`nginx -t` в nginx:1.30.0-alpine-slim, 2026-10-30): путь с переменной
  // `proxy_pass http://127.0.0.1:9/v2/$1;` в `location ~ ^/api/(.*)$` проходит проверку,
  // без переменной — `[emerg] "proxy_pass" cannot have URI part` (REGEX_PASS_ERROR).
  it('карточка «без URI» не запрещает путь с переменной, который советует REGEX_PASS_NOTE', () => {
    expect(t.REGEX_PASS_NOTE).toContain('proxy_pass http://backend/v2/$1;');
    expect(t.PROXY_RULES[0].what).not.toMatch(/Только так можно писать/);
    expect(t.PROXY_RULES[0].what).toContain('переменная');
  });
});
