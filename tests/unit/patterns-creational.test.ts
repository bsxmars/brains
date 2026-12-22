import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createContext, runInContext } from 'node:vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as t from '@/content/patterns/creational/data';
import { execute, tsHarness } from '../helpers/ts-diagnose';

/**
 * Утверждения темы «Создание объектов» — компилятором и исполнением.
 *
 * Каждый пример — строка из `data.ts`, та самая, что напечатана на странице:
 *   — компиляция `tsc` со `strict`; ошибки сверяются с пометками `// ts(NNNN)` по строкам,
 *     строки без пометки обязаны остаться чистыми;
 *   — исполнение: TypeScript стирается `transpileModule`, код выполняется в асинхронной функции
 *     (у примеров есть `await` верхнего уровня), `console.log` подменён — сверяется вывод;
 *   — примеры про кеш модулей и копии пакетов раскладываются во временную папку и запускаются
 *     настоящим `node`: в процессе vitest модули грузит не Node, а Vite.
 */

const OPTIONS: ts.CompilerOptions = {
  strict: true,
  noEmit: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleDetection: ts.ModuleDetectionKind.Force,
  lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
  types: [],
  skipLibCheck: true,
};

const { checkPage } = tsHarness(OPTIONS);

/** Строки, которые компилятор отвергает, при выполнении бросили бы — их выкидываем. */
const COMPILE_ONLY = [/ts\((2511|2345|2673|2684)\)/];

/** Разложить файлы во временной папке и запустить `node <entry>`; вернуть строки вывода. */
function runNode(files: Record<string, string>, entry: string): string[] {
  const dir = mkdtempSync(path.join(tmpdir(), 'patterns-'));
  try {
    for (const [rel, code] of Object.entries(files)) {
      const full = path.join(dir, rel);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, code);
    }
    return execFileSync(process.execPath, [entry], { cwd: dir, encoding: 'utf8' }).trim().split('\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('раздел 1 · зачем', () => {
  it('до фабрики неизвестный код даёт полис АБ', async () => {
    const code = t.POLICY_TYPES + '\n' + t.PROBLEM_CODE;
    checkPage(code);
    const before = await execute(code);
    expect(before).toEqual(['tf-1', 'ab-1', 'ab-1']);
    expect(t.IMPORT_RESULTS.map((row) => row[1])).toEqual(before);
    expect(await execute(code + '\n' + t.IMPORT_FILE_CODE)).toEqual([...before, ...before]);
  });
});

describe('раздел 2 · фабрика', () => {
  it('форма и импорт принимают обоих партнёров и отклоняют незнакомые ключи', async () => {
    const code = t.POLICY_TYPES + '\n' + t.FACTORY_CODE;
    checkPage(code);
    const file = code + '\n' + t.IMPORT_FILE_CODE;
    checkPage(file);
    const after = await execute(file);
    expect(after).toEqual(['tf-1', 'Неизвестный партнёр: xx', 'ab-1']);
    expect(t.IMPORT_RESULTS.map((row) => row[2])).toEqual(after);
    expect(await execute(code + `
      for (const key of ['tf', 'ab']) {
        console.log(onImport(key));
        console.log(await onFormSubmit(key));
      }
    `)).toEqual(['tf-1', true, 'ab-1', true]);
    for (const call of ['onImport', 'onFormSubmit']) {
      for (const key of ['xx', 'constructor']) {
        await expect(execute(`${code}\n${call}('${key}');`)).rejects.toThrow(`Неизвестный партнёр: ${key}`);
      }
    }
  });

  it('фабричный метод: наследник сужает тип возврата, абстрактную фабрику не создать', async () => {
    checkPage(t.FACTORY_CLASSIC_CODE);
    expect(await execute(t.FACTORY_CLASSIC_CODE, COMPILE_ONLY)).toEqual(t.FACTORY_CLASSIC_OUT);
  });

  it('реестр: наивный дженерик — ts(2339), InstanceType — ts(2322), карта типов сходится', async () => {
    checkPage(t.FACTORY_REGISTRY_CODE);
    expect(await execute(t.FACTORY_REGISTRY_CODE, COMPILE_ONLY)).toEqual(t.FACTORY_REGISTRY_OUT);
  });

  it('lib.dom типизирует createElement тем же приёмом: карта тегов', () => {
    const dom = readFileSync(path.join(path.dirname(createRequire(import.meta.url).resolve('typescript')), 'lib.dom.d.ts'), 'utf8');
    expect(dom).toMatch(/createElement<K extends keyof HTMLElementTagNameMap>\(tagName: K[^)]*\): HTMLElementTagNameMap\[K\]/);
  });

  it('фабричная функция: методы у каждого свои, this терять нечего', async () => {
    checkPage(t.FACTORY_FN_CODE);
    expect(await execute(t.FACTORY_FN_CODE)).toEqual(t.FACTORY_FN_OUT);
  });

  it('ключ `constructor` молча создаёт {}, `Object.hasOwn` его отвергает', async () => {
    checkPage(t.REGISTRY_KEY_CODE);
    expect(await execute(t.REGISTRY_KEY_CODE)).toEqual(t.REGISTRY_KEY_OUT);
  });
});

describe('раздел 3 · строитель', () => {
  it('заготовка копит чужие шаги: 2 и 4', async () => {
    checkPage(t.BUILDER_CODE);
    expect(await execute(t.BUILDER_CODE)).toEqual(t.BUILDER_OUT);
  });

  it('неизменяемый строитель: 2 и 2', async () => {
    checkPage(t.FROZEN_BUILDER_CODE);
    expect(await execute(t.FROZEN_BUILDER_CODE)).toEqual(t.FROZEN_BUILDER_OUT);
  });

  it('build() без размера — ts(2684), порядок шагов любой', () => {
    checkPage(t.STRICT_BUILDER_CODE);
  });

  it('без поля `state` проверка молча пропускает всё, а само поле в .js не попадает', () => {
    const withoutState = t.STRICT_BUILDER_CODE.split('\n')
      .filter((l) => !l.includes('declare private readonly state'))
      .map((l) => (l.includes('ts(2684)') ? l.slice(0, l.indexOf('//')).trimEnd() : l))
      .join('\n');
    checkPage(withoutState);
    const js = ts.transpileModule(t.STRICT_BUILDER_CODE, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText;
    expect(js).not.toMatch(/\bstate\b/);
  });
});

describe('раздел 4 · прототип', () => {
  it('четыре способа скопировать экземпляр с #-полем', async () => {
    const code = t.CLONE_CODE + '\n' + t.CLONE_COMPARE_CODE;
    checkPage(code);
    expect(await execute(code)).toEqual(t.CLONE_OUT);
  });

  it('при общем массиве меток правка копии попадёт в оригинал', async () => {
    const shared = t.CLONE_CODE.replace('[...this.tags]', 'this.tags');
    expect(await execute(shared)).toEqual(['new,vip', 'new,vip']);
  });

  it('строка про JSON в таблице: Date стал строкой, Map — {}, undefined пропал', () => {
    const copy = JSON.parse(JSON.stringify({ d: new Date('2026-01-01'), m: new Map([[1, 2]]), u: undefined }));
    expect(typeof copy.d).toBe('string');
    expect(copy.m).toEqual({});
    expect('u' in copy).toBe(false);
    expect(() => JSON.stringify({ n: 1n })).toThrow(TypeError);
  });

  it('structuredClone: функцию не копирует — DataCloneError', () => {
    let name = '';
    try {
      structuredClone({ f: () => 1 });
    } catch (e) {
      name = (e as Error).name;
    }
    expect(name).toBe('DataCloneError');
  });

  it('копия из видеокурса делит Date с оригиналом', async () => {
    checkPage(t.SHARED_DATE_CODE);
    expect(await execute(t.SHARED_DATE_CODE)).toEqual(t.SHARED_DATE_OUT);
  });
});

describe('раздел 5 · одиночка', () => {
  it('Symbol.for даёт один символ в двух vm realms, но globalThis хранит разные экземпляры', () => {
    const a = createContext({});
    const b = createContext({});
    const key = "Symbol.for('lesson.singleton.scope-probe')";
    const install = `globalThis[${key}] ??= new Map()`;
    expect(runInContext(key, a)).toBe(runInContext(key, b));
    expect(runInContext(key, a)).toBe(Symbol.for('lesson.singleton.scope-probe'));
    const first = runInContext(install, a) as Map<string, string>;
    const second = runInContext(install, b) as Map<string, string>;
    expect(runInContext(install, a)).toBe(first);
    expect(first).not.toBe(second);
    first.set('owner', 'A');
    second.set('owner', 'B');
    expect(runInContext(`globalThis[${key}].get('owner')`, a)).toBe('A');
    expect(runInContext(`globalThis[${key}].get('owner')`, b)).toBe('B');
    // Общий ключ в реестре символов не превращает разные глобальные объекты в один.
    expect(t.DUPLICATE_NOTE).toContain('одного globalThis');
  });

  it('private constructor — ts(2673), а в .js второй экземпляр создаётся', async () => {
    checkPage(t.SINGLETON_CLASS_CODE);
    expect(await execute(t.SINGLETON_CLASS_CODE, COMPILE_ONLY)).toEqual(t.SINGLETON_CLASS_OUT);
  });

  it('модуль выполняется один раз на адрес: `?v=2` — второй экземпляр', () => {
    const files = Object.fromEntries(t.MODULE_FILES.map((f) => [f.path, f.code]));
    expect(runNode(files, 'main.mjs')).toEqual(t.MODULE_OUT);
    // Новый экземпляр исполняет код снова, но HMR может перенести состояние между экземплярами.
    // Настоящий механизм dispose/hot.data отдельно исполняют существующие hmr.test.ts.
    expect(t.MODULE_NOTE).toContain('dispose и import.meta.hot.data');
    expect(t.MODULE_NOTE).not.toContain('всё состояние модуля начинается с нуля');
  });

  it('две копии пакета — две карты и два класса, Symbol.for сводит в одну', () => {
    const lib = t.DUPLICATE_FILES.find((f) => f.path.endsWith('cache-lib/index.mjs'))!.code;
    const app = t.DUPLICATE_FILES.find((f) => f.path === 'app.mjs')!.code;
    const files: Record<string, string> = { 'app.mjs': app };
    for (const owner of ['widgets', 'charts']) {
      files[`node_modules/${owner}/package.json`] = JSON.stringify({ name: owner, type: 'module', main: 'index.mjs' });
      files[`node_modules/${owner}/index.mjs`] = "export * from 'cache-lib';\n";
      files[`node_modules/${owner}/node_modules/cache-lib/package.json`] = JSON.stringify({
        name: 'cache-lib',
        type: 'module',
        main: 'index.mjs',
      });
      files[`node_modules/${owner}/node_modules/cache-lib/index.mjs`] = lib;
    }
    expect(runNode(files, 'app.mjs')).toEqual(t.DUPLICATE_OUT);
  });

  it('состояние модуля на сервере: Аня видит профиль Бориса', async () => {
    checkPage(t.SSR_LEAK_CODE);
    expect(await execute(t.SSR_LEAK_CODE)).toEqual(t.SSR_LEAK_OUT);
  });
});

describe('тонкие места', () => {
  it('у каждого пункта свой номер и текст', () => {
    expect(new Set(t.PITFALLS.map((p) => p.n)).size).toBe(t.PITFALLS.length);
    expect(t.PITFALLS.every((p) => p.t && p.d)).toBe(true);
  });

  it('словарь: «нет значения при выполнении» — про C++, а не про Smalltalk (там класс — объект)', () => {
    // GoF, Prototype: паттерн важнее в C++, «где классы — не объекты»; в Smalltalk класс — объект.
    const d = t.GLOSSARY.find((g) => g.k === 'паттерн проектирования')!.d;
    expect(d).toContain('В C++ у класса нет значения при выполнении, а в Smalltalk класс — объект');
    expect(d).not.toMatch(/C\+\+ и Smalltalk — языков, где у класса нет значения/);
  });

  it('abstract и private constructor стираются: в .js нет ни слова', () => {
    const js = ts.transpileModule(t.SINGLETON_CLASS_CODE + '\n' + t.FACTORY_CLASSIC_CODE, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;
    expect(js).not.toMatch(/\babstract\b|\bprivate\b/);
  });
});


describe('практический контракт', () => {
  it('область запроса кеширует пользователя локально и не разделяет черновые изменения', async () => {
    checkPage(t.PRACTICE_CODE);
    expect(await execute(t.PRACTICE_CODE)).toEqual(t.PRACTICE_OUT);
  });

  it('без копирования общая запись сохраняет черновик даже между разными замыканиями', async () => {
    const shared = t.PRACTICE_CODE.replace('{ ...db.findUser(userId) }', 'db.findUser(userId)');
    expect(await execute(shared)).toEqual([true, 'Борис', 'Черновое имя', 3]);
  });
});
