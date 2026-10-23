import type { FormController } from 'vali-valid/form';
import type { SafeParseResult } from 'vali-valid';
import type { FormErrors, FormWarnings } from './types';

export function deepClone<V>(value: V): V {
    if (value === null || typeof value !== 'object') return value;
    if (value instanceof Date) return new Date((value as Date).getTime()) as unknown as V;
    if (Array.isArray(value)) return (value as unknown[]).map(deepClone) as unknown as V;
    const src = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    Object.keys(src).forEach((k) => { out[k] = deepClone(src[k]); });
    return out as V;
}

export function computeIsValid<T>(errs: FormErrors<T>): boolean {
    const vals = Object.values(errs as Record<string, unknown>);
    if (vals.length === 0) return true;
    return vals.every((e) => e === null || e === undefined || (Array.isArray(e) && e.length === 0));
}

/** Fills in every declared field with `null` (valid) — `FormController.flatten()` only reports
 * fields that actually failed, so a whole-form validation result needs this to produce the full
 * per-field map a form UI renders directly under each input. */
export function toFullErrors<T>(fc: FormController<any>, fieldNames: string[], result: SafeParseResult<unknown>): FormErrors<T> {
    const flat = fc.flatten(result);
    const out: FormErrors<T> = {};
    for (const name of fieldNames) {
        (out as Record<string, string[] | null>)[name] = flat[name] ?? null;
    }
    return out;
}

/** Like `toFullErrors()`, but for the non-blocking `'warning'`/`'info'`-severity subset via
 * `FormController.flattenWarnings()` — defaults a declared field with no warning to `[]`, never
 * `undefined`, matching `validateFieldWithWarnings()`'s "always an array" contract. */
export function toFullWarnings<T>(fc: FormController<any>, fieldNames: string[], result: SafeParseResult<unknown>): FormWarnings<T> {
    const flat = fc.flattenWarnings(result);
    const out: FormWarnings<T> = {};
    for (const name of fieldNames) {
        (out as Record<string, string[]>)[name] = flat[name] ?? [];
    }
    return out;
}

export interface EpochSnapshot {
    field: string;
    epoch: number;
    fieldEpoch: number;
}

/** True when a field-async result's epoch no longer matches the current one — a newer call on
 * the same field (or a form-wide reset/validate) has already superseded it. */
export function isStaleEpoch(epochRef: { current: number }, fieldEpochRef: Map<string, number>, snapshot: EpochSnapshot): boolean {
    return epochRef.current !== snapshot.epoch || (fieldEpochRef.get(snapshot.field) ?? 0) !== snapshot.fieldEpoch;
}

/** Increments `map`'s counter for `key` (creating it at 1 if absent). */
export function incrementInFlight(map: Map<string, number>, key: string): void {
    map.set(key, (map.get(key) ?? 0) + 1);
}

/** Decrements `map`'s counter for `key`, deleting the entry once it reaches zero. */
export function decrementInFlight(map: Map<string, number>, key: string): void {
    const remaining = (map.get(key) ?? 1) - 1;
    if (remaining <= 0) map.delete(key);
    else map.set(key, remaining);
}

export function withTimeout<R>(p: Promise<R>, ms: number): Promise<R> {
    if (ms <= 0) return p;
    let timerId: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<R>((_, reject) => {
        timerId = setTimeout(() => reject(new Error('[ValiValid] Async timeout')), ms);
    });
    return Promise.race([
        p.then(
            (v) => { if (timerId) clearTimeout(timerId); return v; },
            (e) => { if (timerId) clearTimeout(timerId); throw e; }
        ),
        timeout,
    ]);
}
