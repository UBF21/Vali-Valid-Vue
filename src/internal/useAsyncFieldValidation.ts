import { ref } from 'vue';
import type { FormController } from 'vali-valid/form';
import type { ParseOptions } from 'vali-valid';
import { decrementInFlight, incrementInFlight, isStaleEpoch, withTimeout } from './helpers';
import type { Shape } from './types';

interface UseAsyncFieldValidationDeps<S extends Shape> {
    fc: FormController<S>;
    parseOptions: ParseOptions;
    debounceMs: number;
    asyncTimeout: number;
}

/** One field's pending async-validation call: the field name, the NEW value being validated
 * (frozen at schedule time), and a THUNK for the full-form snapshot `.when()`-dependent fields
 * need, read at SETTLE time (not schedule time) so a sibling field edited during this field's
 * debounce/in-flight window isn't validated against stale sibling data. */
interface FieldCall {
    field: string;
    value: unknown;
    getAllData: () => Record<string, unknown>;
}

type OnResolve = (result: { errors: string[] | null; warnings: string[] }) => void;

/**
 * Encapsulates debounced-async-field-validation: scheduling a debounced `validateFieldAsync()`
 * call, guarding its result against a newer call on the same field superseding it (per-field
 * epoch) or a whole-form `validate()`/`reset()` superseding it (global epoch), and reporting
 * whether anything is still in flight (`isValidating`).
 *
 * Unlike a React hook, this composable's enclosing function body runs ONCE per `useValiValid()`
 * call (Vue composables don't re-run per render) — so `epoch`/`fieldEpoch`/the debounce-timer and
 * in-flight maps are plain closure variables, not `useRef`-wrapped state.
 */
export function useAsyncFieldValidation<S extends Shape>({ fc, parseOptions, debounceMs, asyncTimeout }: UseAsyncFieldValidationDeps<S>) {
    const isValidating = ref(false);
    // Global epoch: bumped by the caller (validate()/reset()) to invalidate stale results.
    let epoch = 0;
    let destroyed = false;
    // Per-field epoch: bumped by cancelFieldAsync to cancel one field without breaking validate().
    const fieldEpoch = new Map<string, number>();
    const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
    const asyncInFlight = new Map<string, number>();

    function checkIsValidating(): void {
        if (debounceTimers.size === 0 && asyncInFlight.size === 0) isValidating.value = false;
    }

    function cancelFieldAsync(field: string): void {
        const existing = debounceTimers.get(field);
        if (existing) { clearTimeout(existing); debounceTimers.delete(field); }
        asyncInFlight.delete(field);
        fieldEpoch.set(field, (fieldEpoch.get(field) ?? 0) + 1);
        checkIsValidating();
    }

    function cancelAll(): void {
        // Bump every tracked field's own epoch so a call that already escaped debounce and is
        // genuinely in-flight (awaiting fc.validateFieldAsync) still fails its isStaleEpoch check
        // in settleField — clearing the timers/map alone doesn't touch that in-flight promise.
        const fields = new Set([...debounceTimers.keys(), ...asyncInFlight.keys()]);
        fields.forEach((field) => { fieldEpoch.set(field, (fieldEpoch.get(field) ?? 0) + 1); });
        debounceTimers.forEach((t) => clearTimeout(t));
        debounceTimers.clear();
        asyncInFlight.clear();
        // Both maps are now empty — nothing is in flight anymore, so isValidating must settle
        // immediately. checkIsValidating() alone wouldn't help here: it only flips the flag when
        // called from a settling callback, but cancelAll() is invoked directly by reset(), with
        // no callback left to run and perform that check.
        isValidating.value = false;
    }

    function bumpEpoch(): number {
        // Once destroyed, epoch stays pinned at the sentinel — incrementing it would wrap back
        // into the valid range (-1 + 1 = 0) and could collide with a legitimate pre-destroy
        // epoch:0 snapshot, defeating the sentinel set by destroy().
        if (destroyed) return epoch;
        epoch += 1;
        return epoch;
    }

    function getEpoch(): number {
        return epoch;
    }

    async function settleField(call: FieldCall, snapshot: { epoch: number; fieldEpoch: number }, onResolve: OnResolve): Promise<void> {
        const result = await withTimeout(fc.validateFieldWithWarningsAsync(call.field as keyof S, call.value, call.getAllData(), parseOptions), asyncTimeout);
        if (!isStaleEpoch({ current: epoch }, fieldEpoch, { field: call.field, ...snapshot })) onResolve(result);
    }

    async function runFieldSettle(call: FieldCall, snapshot: { epoch: number; fieldEpoch: number }, onResolve: OnResolve): Promise<void> {
        debounceTimers.delete(call.field);
        incrementInFlight(asyncInFlight, call.field);
        try {
            await settleField(call, snapshot, onResolve);
        } catch {
            // leave existing error — "network hiccup keeps the last known-good error" contract
        } finally {
            decrementInFlight(asyncInFlight, call.field);
            checkIsValidating();
        }
    }

    /** Bumps THIS field's own epoch on every call — not the global one — so a newer call for
     * field A supersedes an older in-flight call for field A without also invalidating any OTHER
     * field's unrelated in-flight work. */
    function scheduleFieldAsync(call: FieldCall, onResolve: OnResolve, delayMs: number = debounceMs): void {
        // Bug found testing against the real published vali-valid@4.7.4 (CI, consistent across
        // Node 20/22/24 — not a timing flake): destroy() sets `epoch = -1` as a sentinel,
        // relying on a LATER call's snapshot to mismatch it and read as stale. But a call
        // scheduled AFTER destroy() captures epoch=-1 in its OWN snapshot too, so the equality
        // check in isStaleEpoch trivially passes ("not stale") and onResolve fires on a destroyed
        // controller — exactly the "write after the component is gone" this composable's own doc
        // says destroy() prevents. Refusing to even schedule once destroyed closes that gap at
        // the earliest possible point, rather than patching the epoch-comparison math.
        if (destroyed) return;
        const existing = debounceTimers.get(call.field);
        if (existing) clearTimeout(existing);
        isValidating.value = true;
        const myFieldEpoch = (fieldEpoch.get(call.field) ?? 0) + 1;
        fieldEpoch.set(call.field, myFieldEpoch);
        const snapshot = { epoch, fieldEpoch: myFieldEpoch };
        const timer = setTimeout(() => { void runFieldSettle(call, snapshot, onResolve); }, delayMs);
        debounceTimers.set(call.field, timer);
    }

    /** Called from `onUnmounted` by the public composable — invalidates any in-flight promise so
     * it can never write to state after the component is gone. */
    function destroy(): void {
        cancelAll();
        destroyed = true;
        epoch = -1; // sentinel: stale check always fails after destroy
        isValidating.value = false;
    }

    return {
        isValidating, scheduleFieldAsync, cancelFieldAsync, cancelAll, bumpEpoch, getEpoch,
        fieldEpoch, asyncInFlight, checkIsValidating, destroy,
    };
}
