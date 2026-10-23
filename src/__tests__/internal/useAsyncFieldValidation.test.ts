import { describe, it, expect, vi } from 'vitest';
import { useAsyncFieldValidation } from '../../internal/useAsyncFieldValidation';

function makeFc(resolveWith: (field: string) => string[] | null, delayMs = 10) {
    return {
        validateFieldWithWarningsAsync: vi.fn(async (field: string) => {
            await new Promise((r) => setTimeout(r, delayMs));
            return { errors: resolveWith(field), warnings: [] };
        }),
    } as any;
}

describe('useAsyncFieldValidation', () => {
    it('scheduleFieldAsync sets isValidating true immediately, resolves to the error after the delay', async () => {
        const fc = makeFc(() => ['bad']);
        const a = useAsyncFieldValidation({ fc, parseOptions: {}, debounceMs: 5, asyncTimeout: 1000 });
        const onResolve = vi.fn();
        a.scheduleFieldAsync({ field: 'email', value: 'x', getAllData: () => ({}) }, onResolve);
        expect(a.isValidating.value).toBe(true);
        await new Promise((r) => setTimeout(r, 30));
        expect(onResolve).toHaveBeenCalledWith({ errors: ['bad'], warnings: [] });
        expect(a.isValidating.value).toBe(false);
    });

    it('a second schedule for the SAME field cancels the first (last call wins)', async () => {
        const fc = makeFc((field) => (field === 'email' ? ['first'] : ['second']), 10);
        const a = useAsyncFieldValidation({ fc, parseOptions: {}, debounceMs: 5, asyncTimeout: 1000 });
        const onResolve = vi.fn();
        a.scheduleFieldAsync({ field: 'email', value: 'x', getAllData: () => ({}) }, onResolve);
        a.scheduleFieldAsync({ field: 'email', value: 'y', getAllData: () => ({}) }, onResolve);
        await new Promise((r) => setTimeout(r, 40));
        expect(onResolve).toHaveBeenCalledTimes(1); // the first was cancelled before it ever fired
    });

    it('cancelFieldAsync invalidates an in-flight result for that field without affecting a DIFFERENT field', async () => {
        const fc = makeFc(() => ['err'], 20);
        const a = useAsyncFieldValidation({ fc, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000 });
        const onA = vi.fn();
        const onB = vi.fn();
        a.scheduleFieldAsync({ field: 'a', value: 'x', getAllData: () => ({}) }, onA);
        await new Promise((r) => setTimeout(r, 5));
        a.scheduleFieldAsync({ field: 'b', value: 'x', getAllData: () => ({}) }, onB);
        a.cancelFieldAsync('a');
        await new Promise((r) => setTimeout(r, 40));
        expect(onA).not.toHaveBeenCalled(); // cancelled
        expect(onB).toHaveBeenCalledWith({ errors: ['err'], warnings: [] }); // unaffected by cancelling 'a'
    });

    it('cancelFieldAsync clears a still-pending (not yet fired) debounce timer, preventing it from ever settling', async () => {
        const fc = makeFc(() => ['err'], 10);
        const a = useAsyncFieldValidation({ fc, parseOptions: {}, debounceMs: 50, asyncTimeout: 1000 });
        const onResolve = vi.fn();
        a.scheduleFieldAsync({ field: 'email', value: 'x', getAllData: () => ({}) }, onResolve);
        a.cancelFieldAsync('email'); // debounce timer hasn't fired yet — this is the "existing timer" branch
        await new Promise((r) => setTimeout(r, 70));
        expect(onResolve).not.toHaveBeenCalled();
    });

    it('cancelAll with no tracked fields still settles isValidating to false', () => {
        const fc = makeFc(() => ['err'], 10);
        const a = useAsyncFieldValidation({ fc, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000 });
        expect(() => a.cancelAll()).not.toThrow();
        expect(a.isValidating.value).toBe(false);
    });

    it('cancelAll defaults a tracked field\'s epoch to 1 (not NaN) when it was never scheduled through scheduleFieldAsync', async () => {
        const fc = makeFc(() => ['err'], 10);
        const a = useAsyncFieldValidation({ fc, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000 });
        // asyncInFlight/fieldEpoch are exposed because useValidationOrchestrator reads them directly
        // (settleTriggerField) — simulates a field tracked as in-flight whose epoch was never set.
        a.asyncInFlight.set('externallyTracked', 1);
        expect(a.fieldEpoch.has('externallyTracked')).toBe(false);
        a.cancelAll();
        expect(a.fieldEpoch.get('externallyTracked')).toBe(1);
    });

    it('cancelAll clears every pending timer', async () => {
        const fc = makeFc(() => ['err'], 20);
        const a = useAsyncFieldValidation({ fc, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000 });
        const onResolve = vi.fn();
        a.scheduleFieldAsync({ field: 'a', value: 'x', getAllData: () => ({}) }, onResolve);
        a.cancelAll();
        await new Promise((r) => setTimeout(r, 30));
        expect(onResolve).not.toHaveBeenCalled();
    });

    it('bumpEpoch invalidates an in-flight result even without cancelFieldAsync', async () => {
        const fc = makeFc(() => ['err'], 20);
        const a = useAsyncFieldValidation({ fc, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000 });
        const onResolve = vi.fn();
        a.scheduleFieldAsync({ field: 'a', value: 'x', getAllData: () => ({}) }, onResolve);
        await new Promise((r) => setTimeout(r, 5));
        a.bumpEpoch(); // simulates a whole-form validate()/reset()
        await new Promise((r) => setTimeout(r, 30));
        expect(onResolve).not.toHaveBeenCalled();
    });

    it('a rejecting validator does not throw out of scheduleFieldAsync and calls onResolve zero times', async () => {
        const fc = { validateFieldWithWarningsAsync: vi.fn(async () => { throw new Error('boom'); }) } as any;
        const a = useAsyncFieldValidation({ fc, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000 });
        const onResolve = vi.fn();
        expect(() => a.scheduleFieldAsync({ field: 'a', value: 'x', getAllData: () => ({}) }, onResolve)).not.toThrow();
        await new Promise((r) => setTimeout(r, 20));
        expect(onResolve).not.toHaveBeenCalled();
        expect(a.isValidating.value).toBe(false);
    });

    it('cancelAll invalidates a call that already escaped debounce and is genuinely in-flight', async () => {
        const fc = makeFc(() => ['err'], 20);
        const a = useAsyncFieldValidation({ fc, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000 });
        const onResolve = vi.fn();
        a.scheduleFieldAsync({ field: 'a', value: 'x', getAllData: () => ({}) }, onResolve);
        await new Promise((r) => setTimeout(r, 5)); // debounce (0ms) has fired; validator call is in-flight
        a.cancelAll();
        await new Promise((r) => setTimeout(r, 40));
        expect(onResolve).not.toHaveBeenCalled();
    });

    it('destroy() invalidates any in-flight result and cancels all timers', async () => {
        const fc = makeFc(() => ['err'], 20);
        const a = useAsyncFieldValidation({ fc, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000 });
        const onResolve = vi.fn();
        a.scheduleFieldAsync({ field: 'a', value: 'x', getAllData: () => ({}) }, onResolve);
        a.destroy();
        await new Promise((r) => setTimeout(r, 30));
        expect(onResolve).not.toHaveBeenCalled();
    });

    it('bumpEpoch() after destroy() does not wrap epoch back into a valid-looking range', async () => {
        const fc = makeFc(() => ['err'], 5);
        const a = useAsyncFieldValidation({ fc, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000 });
        a.destroy();
        expect(a.getEpoch()).toBe(-1);
        // A consumer retaining the object past its lifecycle calling bumpEpoch() must not revive
        // the sentinel — without the `destroyed` guard, -1 + 1 wraps to 0, a valid-looking epoch
        // that could collide with a legitimate pre-destroy snapshot.
        const bumped = a.bumpEpoch();
        expect(bumped).toBe(-1);
        expect(a.getEpoch()).toBe(-1);
        // A result captured before destroy (epoch 0) must still read as stale post-destroy.
        const onResolve = vi.fn();
        a.scheduleFieldAsync({ field: 'a', value: 'x', getAllData: () => ({}) }, onResolve);
        await new Promise((r) => setTimeout(r, 20));
        expect(onResolve).not.toHaveBeenCalled();
    });
});
