import type { JournalLine, ReactiveApi } from './types';

// У обоих демо темы «Vue 3 изнутри» одна реализация MINI_VUE_CODE.
// Журнал добавляет наблюдение к её функциям, не меняя код, показанный в уроке.
function loadWithTrace(code: string, trace: (line: string) => void): ReactiveApi {
  const withReads = replaceOnce(code, 'function track(target, key) {',
    `function track(target, key) {
  if (activeEffect) trace('track ' + String(key))`);
  const withWrites = replaceOnce(withReads, 'function trigger(target, key, type) {',
    `function trigger(target, key, type) {
  trace('trigger ' + String(key) + ' · ' + type)`);
  return new Function('trace', withWrites)(trace) as ReactiveApi;
}

/**
 * Тот же код, но с потерянным receiver: одна строка подменена на другую. Подменяемое сначала
 * ищется — если его в коде больше нет, лучше упасть, чем молча показать неподменённый код.
 */
export function replaceOnce(code: string, from: string, to: string): string {
  if (!code.includes(from)) throw new Error(`в коде нет строки «${from}» — подменять нечего`);
  return code.replace(from, to);
}

/** Выполнить сценарий над данной реализацией; `log` получает вывод эффектов. */
export function runScenario(api: ReactiveApi, scenario: string, log: (line: string) => void): void {
  new Function('reactive', 'effect', 'log', scenario)(api.reactive, api.effect, (x: unknown) => log(String(x)));
}

/** Журнал мини-версии: служебные строки и вывод эффектов в том порядке, в каком они случились. */
export function journal(code: string, scenario: string): JournalLine[] {
  const lines: JournalLine[] = [];
  const api = loadWithTrace(code, (text) => lines.push({ kind: 'trace', text }));
  runScenario(api, scenario, (text) => lines.push({ kind: 'out', text }));
  return lines;
}

/** Только вывод эффектов — то, что сравнивается с Vue. */
export function outputOf(api: ReactiveApi, scenario: string): string[] {
  const out: string[] = [];
  runScenario(api, scenario, (text) => out.push(text));
  return out;
}
