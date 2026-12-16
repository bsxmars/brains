import type { CacheMode, Outcome } from './types';

/** Тот же расчёт, что в раскрываемом примере перед демо. */
export function loadCache(source: string) {
  return new Function(`${source}\nreturn revisit;`)() as (
    mode: CacheMode, seconds: number, changed: boolean,
  ) => Outcome;
}
