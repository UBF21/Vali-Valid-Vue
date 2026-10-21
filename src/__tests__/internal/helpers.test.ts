import { describe, it, expect, vi } from 'vitest';
import {
    deepClone, computeIsValid, isStaleEpoch, incrementInFlight, decrementInFlight, withTimeout,
} from '../../internal/helpers';

describe('deepClone', () => {
    it('clones nested objects/arrays/dates without sharing references', () => {
        const original = { a: [1, { b: new Date('2026-01-01') }] };
        const clone = deepClone(original);
        expect(clone).toEqual(original);
        expect(clone).not.toBe(original);
        expect(clone.a).not.toBe(original.a);
        expect((clone.a[1] as any).b).not.toBe((original.a[1] as any).b);
    });

    it('returns primitives as-is', () => {
        expect(deepClone(5)).toBe(5);
        expect(deepClone(null)).toBe(null);
        expect(deepClone('x')).toBe('x');
    });
});

describe('computeIsValid', () => {
    it('is true for an empty errors object', () => {
        expect(computeIsValid({})).toBe(true);
    });

    it('is true when every field is null or undefined', () => {
        expect(computeIsValid({ a: null, b: undefined })).toBe(true);
    });

    it('is false when any field has a non-empty error array', () => {
        expect(computeIsValid({ a: null, b: ['required'] })).toBe(false);
    });

    it('is true when a field has an empty error array', () => {
        expect(computeIsValid({ a: [] })).toBe(true);
    });
});

describe('isStaleEpoch', () => {
    it('is false when both the global and per-field epoch still match', () => {
        const fieldEpoch = new Map([['email', 2]]);
        expect(isStaleEpoch({ current: 1 }, fieldEpoch, { field: 'email', epoch: 1, fieldEpoch: 2 })).toBe(false);
    });

    it('is true when the global epoch moved on', () => {
        const fieldEpoch = new Map([['email', 2]]);
        expect(isStaleEpoch({ current: 2 }, fieldEpoch, { field: 'email', epoch: 1, fieldEpoch: 2 })).toBe(true);
    });

    it('is true when the per-field epoch moved on without the global one changing', () => {
        const fieldEpoch = new Map([['email', 3]]);
        expect(isStaleEpoch({ current: 1 }, fieldEpoch, { field: 'email', epoch: 1, fieldEpoch: 2 })).toBe(true);
    });

    it('treats a field never seen in the per-field epoch map as epoch 0 (not stale against a fresh snapshot of 0)', () => {
        const fieldEpoch = new Map<string, number>();
        expect(isStaleEpoch({ current: 0 }, fieldEpoch, { field: 'neverScheduled', epoch: 0, fieldEpoch: 0 })).toBe(false);
    });
});

describe('incrementInFlight / decrementInFlight', () => {
    it('increments from absent to 1, then again to 2', () => {
        const map = new Map<string, number>();
        incrementInFlight(map, 'a');
        expect(map.get('a')).toBe(1);
        incrementInFlight(map, 'a');
        expect(map.get('a')).toBe(2);
    });

    it('decrements and deletes the key once it reaches zero', () => {
        const map = new Map([['a', 1]]);
        decrementInFlight(map, 'a');
        expect(map.has('a')).toBe(false);
    });

    it('decrements a counter above zero without deleting the key', () => {
        const map = new Map([['a', 2]]);
        decrementInFlight(map, 'a');
        expect(map.get('a')).toBe(1);
        expect(map.has('a')).toBe(true);
    });
});

describe('withTimeout', () => {
    it('resolves normally when the promise settles before the timeout', async () => {
        await expect(withTimeout(Promise.resolve('ok'), 50)).resolves.toBe('ok');
    });

    it('rejects once the timeout elapses before the promise settles', async () => {
        vi.useFakeTimers();
        const never = new Promise(() => {});
        const result = withTimeout(never, 10);
        const assertion = expect(result).rejects.toThrow('[ValiValid] Async timeout');
        await vi.advanceTimersByTimeAsync(10);
        await assertion;
        vi.useRealTimers();
    });

    it('returns the promise unchanged when ms <= 0', () => {
        const p = Promise.resolve('x');
        expect(withTimeout(p, 0)).toBe(p);
    });
});
