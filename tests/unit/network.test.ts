import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { COMPRESSION_MEASURED, DICTIONARY_CODE, DICTIONARY_LIMITS, DICTIONARY_MEASURED, PITFALLS, RESOURCE_TIMING_SOURCE } from '@/content/platform/network/data';
import { loadTiming } from '@/widgets/resource-waterfall/model/timing';
import { STAND as SW_STAND } from '@/content/render/service-worker/data';

/**
 * «Сеть и кеширование», сжатие со словарём. Браузерная половина (Chromium шлёт
 * `Available-Dictionary` и распаковывает `dcz`) снята стендом и описана в `data.ts`; здесь
 * закреплена серверная половина — размеры, которые детерминированы и повторяются в Node.
 * Файлы те же, что на стенде: `vue.global.prod.js` из установленного Vue и он же со вставкой
 * в 25 байт после сотого килобайта.
 */
const require = createRequire(import.meta.url);
const vuePath = require.resolve('vue/dist/vue.global.prod.js');
const vueVersion: string = require('vue/package.json').version;
const v1 = readFileSync(vuePath);
const v2 = Buffer.concat([v1.subarray(0, 100000), Buffer.from('/*patch*/console.log(42);'), v1.subarray(100000)]);

const num = (s: string) => Number(s.replace(/\*|\s/g, ''));
const row = (label: string) => {
  const r = DICTIONARY_MEASURED.rows.find((x) => x[0].startsWith(label));
  if (!r) throw new Error(`в DICTIONARY_MEASURED нет строки «${label}»`);
  return num(r[1]);
};

describe('network: сжатие бандла Vue', () => {
  it('замер снят на Vue 3.5.47 — на другой версии числа законно другие', () => {
    // При обновлении Vue нужно пересчитать обе таблицы и хеш словаря в data.ts.
    expect(vueVersion).toBe('3.5.47');
  });

  it('размеры и доли исходного файла для каждого уровня сжатия', () => {
    const br = (quality: number) => zlib.brotliCompressSync(v1, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: quality,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: v1.length,
      },
    });
    const sizes = [
      v1.length, zlib.gzipSync(v1).length, zlib.gzipSync(v1, { level: 9 }).length,
      br(4).length, br(11).length, zlib.zstdCompressSync(v1).length,
      zlib.zstdCompressSync(v1, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 19 } }).length,
    ];
    expect(COMPRESSION_MEASURED.rows.map(([, bytes]) => num(bytes))).toEqual(sizes);
    expect(COMPRESSION_MEASURED.rows.map(([, , percent]) => num(percent.replace('%', ''))))
      .toEqual(sizes.map((size) => Number((100 * size / v1.length).toFixed(1))));
  });

  it('хеш словаря и размеры второй версии совпадают с данными бандла', () => {
    const hash = createHash('sha256').update(v1).digest('base64');
    expect(DICTIONARY_CODE).toContain(`Available-Dictionary: :${hash}:`);
    const level19 = { params: { [zlib.constants.ZSTD_c_compressionLevel]: 19 } };
    expect(row('без сжатия')).toBe(v2.length);
    expect(row('zstd 19')).toBe(zlib.zstdCompressSync(v2, level19).length);
    expect(row('brotli 11')).toBe(zlib.brotliCompressSync(v2).length);
    // dcz = 8 байт магии и длины + 32 байта SHA-256 словаря + кадр zstd со словарём.
    const dcz = 40 + zlib.zstdCompressSync(v2, { dictionary: v1, ...level19 }).length;
    expect(row('`dcz`')).toBe(dcz);
  });

  it('словарь выигрывает у лучшего сжатия без словаря больше чем в сотню раз — отношение, ради которого карточка', () => {
    expect(row('brotli 11') / row('`dcz`')).toBeGreaterThan(100);
  });

  it('текст называет заголовок в 40 байт и условие «словарь живёт в HTTP-кеше»', () => {
    // Подстроки смысловые: без них карточка перестаёт объяснять, откуда 101 байт и почему no-store не работает.
    expect(DICTIONARY_LIMITS).toContain('40');
    expect(DICTIONARY_LIMITS).toContain('`no-store`');
  });
});

describe('network: аварийный Service Worker', () => {
  it('перехват /sw.js обновлению не мешает — раздел и тонкое место говорят одно', () => {
    // Стенд «Service Worker изнутри» (Chromium): v1 отдавал /sw.js из своего кеша странице,
    // а update() всё равно поставил v2. Раздел раньше требовал «никогда не перехватывать /sw.js».
    expect(SW_STAND.selfIntercept.pageFetch).toBe("const VERSION = 'v1';");
    expect(SW_STAND.selfIntercept.afterUpdate.v.startsWith('v2')).toBe(true);
    const mdx = readFileSync(new URL('../../src/content/platform/network/index.mdx', import.meta.url), 'utf8');
    expect(mdx).not.toContain('никогда не должен перехватывать `/sw.js`');
    expect(mdx).toContain('**мимо обработчика `fetch`**');
    const pit = PITFALLS.find((p) => p.t.startsWith('Service Worker, который держит'))!;
    expect(pit.d).toContain('аварийную кнопку **не** ломает');
  });
});


describe('network: настоящие интервалы Resource Timing', () => {
  const { resourceTimings, waterfallPhases } = loadTiming(RESOURCE_TIMING_SOURCE);
  const timing = {
    domainLookupStart: 30, domainLookupEnd: 35,
    connectStart: 40, connectEnd: 60,
    requestStart: 90, responseStart: 120, responseEnd: 150,
  };

  it('очередь между фазами не выдаётся за DNS, соединение или TTFB', () => {
    // Паузы 35→40 и 60→90 намеренно не входят ни в один интервал.
    expect(waterfallPhases(timing)).toEqual([
      { key: 'dns', from: 30, to: 35 },
      { key: 'connect', from: 40, to: 60 },
      { key: 'wait', from: 90, to: 120 },
      { key: 'transfer', from: 120, to: 150 },
    ]);
  });

  it('переиспользованное соединение не рисует фиктивное рукопожатие', () => {
    expect(waterfallPhases({ ...timing, domainLookupEnd: 30, connectEnd: 40 }).map((p) => p.key))
      .toEqual(['wait', 'transfer']);
  });

  it('скрытые тайминги не превращаются в передачу от нуля до responseEnd', () => {
    expect(waterfallPhases({ ...timing, responseStart: 0 })).toEqual([]);
    expect(waterfallPhases({ ...timing, domainLookupEnd: NaN, connectEnd: 20 }).map((p) => p.key))
      .toEqual(['wait', 'transfer']);
  });

  it('запись навигации включена: документ не теряется среди подресурсов', () => {
    const navigation = { name: 'document' } as PerformanceEntry;
    const resource = { name: 'app.js' } as PerformanceEntry;
    const performance = { getEntriesByType: (type: string) => type === 'navigation' ? [navigation] : [resource] };
    expect(resourceTimings(performance)).toEqual([navigation, resource]);
  });
});
