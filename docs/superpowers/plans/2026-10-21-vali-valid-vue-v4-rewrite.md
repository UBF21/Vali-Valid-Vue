# vali-valid-vue v4 Rewrite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rewrite `vali-valid-vue`'s single `useValiValid` composable to consume `vali-valid` v4's
schema-first `FormController` instead of the removed v3 `ValiValid` engine, organized into
internal composables by responsibility from the start.

**Architecture:** `src/useValiValid.ts` (public) delegates to `src/internal/useValidationOrchestrator.ts`
(wraps `FormController` + debounce/epoch-staleness), which itself delegates to
`src/internal/useAsyncFieldValidation.ts` (debounce/epoch machinery, no schema knowledge). Separate
`src/internal/useFieldTracking.ts` (touched/dirty) and `src/internal/useSubmissionLifecycle.ts`
(submit state) handle bookkeeping unrelated to validation. `src/internal/helpers.ts` holds pure,
Vue-free functions shared by all of the above.

**Tech Stack:** TypeScript 5.5, Vue 3 Composition API, Vitest + `@vue/test-utils`, `vali-valid`
v4.3.0 (`FormController` from `vali-valid/form`), tsup.

**Spec:** `docs/superpowers/specs/2026-10-21-vali-valid-vue-v4-rewrite-design.md`

## Global Constraints

- `vali-valid` peer dependency: `>=4.3.0` (was `>=3.1.0`).
- No automatic value sanitization — `form` (a `reactive()` proxy) holds the raw value passed to
  `handleChange`/`setValues`.
- `addFieldValidation`/`removeFieldValidation`/`setFieldValidations`/`clearFieldValidations` are
  removed from the public API — use `.when()` on the schema instead.
- `src/internal/helpers.ts` imports nothing from `vue` — pure functions, testable standalone.
- `trigger()` MUST have the same epoch-staleness guard the debounced path has, from the start —
  two sibling repos (`vali-valid-react`, `vali-valid-svelte`) each shipped this bug once and fixed
  it in review; this plan's `useValidationOrchestrator.triggerField` already includes the fix (see
  Task 7) — do not simplify it away.
- `trigger()`'s async branch routes `isValidating` through the same `incrementInFlight`/
  `decrementInFlight`/`checkIsValidating` bookkeeping every other async path uses — not a direct
  `isValidating.value = true/false` pair (same bug class as above, also pre-fixed in Task 7).
- Version bumps `1.0.2` → `2.0.0` (major, breaking). All work on branch `release/2.0.0` (already
  created, design spec already committed there). Never push to `origin`.
- Coverage gate: ≥95% lines/functions/statements, ≥90% branches (vitest `coverage.thresholds`).

---

### Task 1: Environment setup — install deps, point at the local core, coverage config

**Files:**
- Modify: `package.json`
- Modify: `vitest.config.ts`

**Interfaces:**
- Produces: a working `node_modules` with `vali-valid` resolving to the local core build
  (`C:\Users\fmontenegro\Documents\proyectos\Vali-Valid`).

- [ ] **Step 1: Point `vali-valid` at the local core and drop the v3 pin**

In `package.json`:
```diff
   "peerDependencies": {
     "vue": ">=3.0.0",
-    "vali-valid": ">=3.1.0"
+    "vali-valid": ">=4.3.0"
   },
   "devDependencies": {
     "vue": "^3.4.0",
     "@vue/test-utils": "^2.4.0",
-    "vali-valid": "^3.1.0",
+    "vali-valid": "file:../Vali-Valid",
     "vitest": "^2.1.9",
+    "@vitest/coverage-v8": "^2.1.9",
     "tsup": "^8.0.0",
     "typescript": "^5.5.4",
     "jsdom": "^25.0.0"
   }
```

- [ ] **Step 2: Add a `test:coverage` script**

In `package.json`'s `"scripts"`:
```diff
   "scripts": {
     "build": "tsup",
     "typecheck": "tsc --noEmit",
     "test": "vitest run",
+    "test:coverage": "vitest run --coverage",
     "prepublishOnly": "npm run build"
   },
```

- [ ] **Step 3: Add coverage thresholds to `vitest.config.ts`**

Read the current `vitest.config.ts` first (it configures the jsdom environment for `@vue/test-utils`).
Add a `coverage` block to the existing `test` config object:
```ts
coverage: {
    provider: 'v8',
    reporter: ['text'],
    thresholds: { lines: 95, functions: 95, branches: 90, statements: 95 },
    exclude: ['src/__tests__/**', 'src/index.ts', '**/*.config.*', 'src/internal/types.ts'],
},
```
(`src/internal/types.ts` is pure type declarations with nothing to cover — same exclusion
`vali-valid-react`/`vali-valid-svelte` both use for their equivalent file.)

- [ ] **Step 4: Install and verify the red state**

Run: `npm install`
Then: `npx tsc --noEmit`
Expected: FAILS — `src/useValiValid.ts` still `import { ValiValid } from 'vali-valid'`, which no
longer exists on `vali-valid`'s main entry in v4. This confirms the environment resolves to the
real v4 core, not a stale v3 copy.

- [ ] **Step 5: Commit**

```bash
git add package.json vitest.config.ts
git commit -m "chore: point at vali-valid v4.3.0 (local), add coverage config"
```

---

### Task 2: Shared types

**Files:**
- Create: `src/internal/types.ts`

**Interfaces:**
- Produces: `Shape`, `FormErrors<T>`, `UseValiValidOptions<S>`, `UseValiValidReturn<T>` — every
  later task imports from this file.

- [ ] **Step 1: Write the file**

```ts
import type { ObjectSchema, ParseOptions, Schema } from 'vali-valid';
import type { ComputedRef, Ref, ShallowRef } from 'vue';

/** Local structural mirror of vali-valid's internal `Shape` type (not re-exported from the main
 * entry or `vali-valid/form`) — TS structural typing means this satisfies `FormController<S>`'s
 * real constraint without needing the actual type exported. */
export type Shape = Record<string, Schema<unknown, any>>;

/** Per-field error state: `undefined` = untouched/never validated, `null` = valid, `string[]` =
 * one or more error messages. */
export type FormErrors<T> = { [K in keyof T]?: string[] | null };

export interface UseValiValidOptions<S extends Shape> {
    /** The form's schema — built with `vv.object({...})`. */
    schema: ObjectSchema<S>;
    /** Initial form values (raw — stored and compared as-is, no automatic sanitization/coercion). */
    initial: ObjectSchema<S>['_output'];
    /** Validate each field when it loses focus. Default: false */
    validateOnBlur?: boolean;
    /** Only validate after the first submit attempt. Default: false */
    validateOnSubmit?: boolean;
    /** Debounce delay (ms) before running async validators on change. Default: 0 */
    debounceMs?: number;
    /** 'all' returns all errors per field; 'firstError' stops at the first. Default: 'all' */
    criteriaMode?: ParseOptions['criteriaMode'];
    /** Per-instance locale override (e.g. 'en', 'es', 'pt', 'fr', 'de'). Does not mutate the global locale. */
    locale?: string;
    /** Run full validation when the component mounts. Default: false */
    validateOnMount?: boolean;
    /** Timeout (ms) for async validators. Validators that exceed this are rejected. Default: 10000 */
    asyncTimeout?: number;
}

/**
 * Return value of `useValiValid`. `form`/`errors` are `reactive()` proxies (mutate their
 * properties directly, do not reassign); everything else is a Vue ref/computed.
 */
export interface UseValiValidReturn<T extends Record<string, any>> {
    form: T;
    errors: FormErrors<T>;
    isValid: ComputedRef<boolean>;
    isValidating: Ref<boolean>;
    isSubmitted: Ref<boolean>;
    isSubmitting: Ref<boolean>;
    submitCount: Ref<number>;
    touchedFields: ShallowRef<Set<keyof T>>;
    dirtyFields: ShallowRef<Set<keyof T>>;
    handleChange<K extends keyof T>(field: K, value: T[K]): void;
    handleBlur(field: keyof T): void;
    validate(): Promise<FormErrors<T>>;
    reset(newInitial?: Partial<T>): void;
    handleSubmit(onSubmit: (form: T) => void | Promise<void>): (e?: Event) => Promise<void>;
    setServerErrors(serverErrors: Partial<FormErrors<T>>): void;
    setValues(values: Partial<T>): void;
    trigger(field?: keyof T): Promise<FormErrors<T>>;
    clearErrors(field?: keyof T): void;
    getValues(): T;
}
```

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: the same red-state errors as Task 1 (unrelated to this file) — no NEW errors inside
`src/internal/types.ts` itself.

- [ ] **Step 3: Commit**

```bash
git add src/internal/types.ts
git commit -m "feat(internal): add shared Shape/FormErrors/UseValiValidOptions/Return types"
```

---

### Task 3: Pure helpers

**Files:**
- Create: `src/internal/helpers.ts`
- Test: `src/__tests__/internal/helpers.test.ts`

**Interfaces:**
- Consumes: `FormErrors<T>` from `./types` (Task 2).
- Produces: `deepClone`, `computeIsValid`, `toFullErrors`, `isStaleEpoch`, `incrementInFlight`,
  `decrementInFlight`, `withTimeout` — consumed by Tasks 6 and 7.

- [ ] **Step 1: Write the failing tests**

```ts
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/__tests__/internal/helpers.test.ts`
Expected: FAIL — `Cannot find module '../../internal/helpers'`.

- [ ] **Step 3: Write the implementation**

```ts
import type { FormController } from 'vali-valid/form';
import type { SafeParseResult } from 'vali-valid';
import type { FormErrors } from './types';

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
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/__tests__/internal/helpers.test.ts`
Expected: PASS (14 tests).

- [ ] **Step 5: Commit**

```bash
git add src/internal/helpers.ts src/__tests__/internal/helpers.test.ts
git commit -m "feat(internal): add pure helpers (deepClone, computeIsValid, epoch staleness, withTimeout)"
```

---

### Task 4: Field tracking (touched/dirty)

**Files:**
- Create: `src/internal/useFieldTracking.ts`
- Test: `src/__tests__/internal/useFieldTracking.test.ts`

**Interfaces:**
- Produces: `useFieldTracking<T>(getInitialBase: () => T)` returning `{ touchedFields, dirtyFields, markTouched, markDirty, resetTracking }` — consumed by Task 8.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { useFieldTracking } from '../../internal/useFieldTracking';

describe('useFieldTracking', () => {
    it('starts with empty touched/dirty sets', () => {
        const t = useFieldTracking(() => ({ email: '', name: '' }));
        expect(t.touchedFields.value.size).toBe(0);
        expect(t.dirtyFields.value.size).toBe(0);
    });

    it('markTouched adds the field to touchedFields', () => {
        const t = useFieldTracking(() => ({ email: '', name: '' }));
        t.markTouched('email');
        expect(t.touchedFields.value.has('email')).toBe(true);
    });

    it('markDirty adds a field whose value differs from the baseline', () => {
        const t = useFieldTracking(() => ({ email: '', name: '' }));
        t.markDirty('email', 'changed');
        expect(t.dirtyFields.value.has('email')).toBe(true);
    });

    it('markDirty removes a field whose value matches the baseline again', () => {
        const t = useFieldTracking(() => ({ email: '', name: '' }));
        t.markDirty('email', 'changed');
        t.markDirty('email', '');
        expect(t.dirtyFields.value.has('email')).toBe(false);
    });

    it('markDirty uses reference equality, not deep equality', () => {
        const t = useFieldTracking(() => ({ tags: ['a'] }));
        t.markDirty('tags', ['a']); // deep-equal but a different array reference
        expect(t.dirtyFields.value.has('tags')).toBe(true);
    });

    it('resetTracking clears both sets and updates the dirty baseline', () => {
        const t = useFieldTracking(() => ({ email: '', name: '' }));
        t.markTouched('email');
        t.markDirty('email', 'changed');
        t.resetTracking({ email: 'new-base', name: '' });
        expect(t.touchedFields.value.size).toBe(0);
        expect(t.dirtyFields.value.size).toBe(0);
        t.markDirty('email', 'new-base');
        expect(t.dirtyFields.value.has('email')).toBe(false); // matches the NEW baseline
    });

    it('replaces the Set reference on every mutation (shallowRef reactivity)', () => {
        const t = useFieldTracking(() => ({ email: '' }));
        const before = t.touchedFields.value;
        t.markTouched('email');
        expect(t.touchedFields.value).not.toBe(before);
    });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/__tests__/internal/useFieldTracking.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

```ts
import { shallowRef } from 'vue';
import type { ShallowRef } from 'vue';

/**
 * Tracks which fields the user has blurred at least once (`touchedFields`) and which fields'
 * current value differs from a comparison baseline (`dirtyFields`). Uses `shallowRef<Set>` —
 * replacing the whole `Set` reference on every mutation — because Vue's `reactive()` wrapping a
 * native `Set` runs into `UnwrapRefSimple<keyof T>` key-type conflicts that `shallowRef` avoids.
 */
export function useFieldTracking<T extends Record<string, any>>(getInitialBase: () => T) {
    const touchedFields: ShallowRef<Set<keyof T>> = shallowRef(new Set());
    const dirtyFields: ShallowRef<Set<keyof T>> = shallowRef(new Set());
    let dirtyBase: T = getInitialBase();

    function markTouched(field: keyof T): void {
        const next = new Set(touchedFields.value);
        next.add(field);
        touchedFields.value = next;
    }

    /** Reference equality, not deep equality — assigning a new-but-deep-equal object/array/Date
     * to a field marks it dirty even if its content matches the baseline. Known, accepted
     * limitation (same as the v3 engine and the sibling React/Svelte rewrites). */
    function markDirty(field: keyof T, value: unknown): void {
        const next = new Set(dirtyFields.value);
        if (value !== dirtyBase[field]) next.add(field);
        else next.delete(field);
        dirtyFields.value = next;
    }

    function resetTracking(newBase: T): void {
        dirtyBase = newBase;
        touchedFields.value = new Set();
        dirtyFields.value = new Set();
    }

    return { touchedFields, dirtyFields, markTouched, markDirty, resetTracking };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/__tests__/internal/useFieldTracking.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add src/internal/useFieldTracking.ts src/__tests__/internal/useFieldTracking.test.ts
git commit -m "feat(internal): add useFieldTracking — touched/dirty via shallowRef<Set>"
```

---

### Task 5: Submission lifecycle

**Files:**
- Create: `src/internal/useSubmissionLifecycle.ts`
- Test: `src/__tests__/internal/useSubmissionLifecycle.test.ts`

**Interfaces:**
- Produces: `useSubmissionLifecycle()` returning `{ isSubmitted, submitCount, isSubmitting, beginSubmit, endSubmit, resetSubmission }` — consumed by Task 8.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { useSubmissionLifecycle } from '../../internal/useSubmissionLifecycle';

describe('useSubmissionLifecycle', () => {
    it('starts with isSubmitted/isSubmitting false and submitCount 0', () => {
        const s = useSubmissionLifecycle();
        expect(s.isSubmitted.value).toBe(false);
        expect(s.isSubmitting.value).toBe(false);
        expect(s.submitCount.value).toBe(0);
    });

    it('beginSubmit flips isSubmitted/isSubmitting true and increments submitCount', () => {
        const s = useSubmissionLifecycle();
        const started = s.beginSubmit();
        expect(started).toBe(true);
        expect(s.isSubmitted.value).toBe(true);
        expect(s.isSubmitting.value).toBe(true);
        expect(s.submitCount.value).toBe(1);
    });

    it('beginSubmit returns false if already submitting (double-submit guard)', () => {
        const s = useSubmissionLifecycle();
        s.beginSubmit();
        const second = s.beginSubmit();
        expect(second).toBe(false);
        expect(s.submitCount.value).toBe(1); // not incremented again
    });

    it('endSubmit allows a new beginSubmit afterward', () => {
        const s = useSubmissionLifecycle();
        s.beginSubmit();
        s.endSubmit();
        expect(s.isSubmitting.value).toBe(false);
        expect(s.beginSubmit()).toBe(true);
        expect(s.submitCount.value).toBe(2);
    });

    it('resetSubmission clears all state back to initial', () => {
        const s = useSubmissionLifecycle();
        s.beginSubmit();
        s.resetSubmission();
        expect(s.isSubmitted.value).toBe(false);
        expect(s.isSubmitting.value).toBe(false);
        expect(s.submitCount.value).toBe(0);
        expect(s.beginSubmit()).toBe(true); // guard was reset too
    });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/__tests__/internal/useSubmissionLifecycle.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

```ts
import { ref } from 'vue';

/**
 * Tracks submit-attempt state (`isSubmitted`/`submitCount`) and in-flight-submit guarding
 * (`isSubmitting`, preventing a double-submit from a fast double-click) — independent of what
 * `handleSubmit` actually validates or calls, so it's split out from the main composable.
 */
export function useSubmissionLifecycle() {
    const isSubmitted = ref(false);
    const submitCount = ref(0);
    const isSubmitting = ref(false);
    let isSubmittingFlag = false;

    function beginSubmit(): boolean {
        if (isSubmittingFlag) return false;
        isSubmittingFlag = true;
        isSubmitting.value = true;
        isSubmitted.value = true;
        submitCount.value += 1;
        return true;
    }

    function endSubmit(): void {
        isSubmittingFlag = false;
        isSubmitting.value = false;
    }

    function resetSubmission(): void {
        isSubmittingFlag = false;
        isSubmitting.value = false;
        isSubmitted.value = false;
        submitCount.value = 0;
    }

    return { isSubmitted, submitCount, isSubmitting, beginSubmit, endSubmit, resetSubmission };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/__tests__/internal/useSubmissionLifecycle.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/internal/useSubmissionLifecycle.ts src/__tests__/internal/useSubmissionLifecycle.test.ts
git commit -m "feat(internal): add useSubmissionLifecycle — submit state + double-submit guard"
```

---

### Task 6: Async field validation (debounce + epoch)

**Files:**
- Create: `src/internal/useAsyncFieldValidation.ts`
- Test: `src/__tests__/internal/useAsyncFieldValidation.test.ts`

**Interfaces:**
- Consumes: `decrementInFlight`, `incrementInFlight`, `isStaleEpoch`, `withTimeout` (Task 3);
  `Shape` (Task 2).
- Produces: `useAsyncFieldValidation<S>({ fc, parseOptions, debounceMs, asyncTimeout })` returning
  `{ isValidating, scheduleFieldAsync, cancelFieldAsync, cancelAll, bumpEpoch, getEpoch, fieldEpoch,
  asyncInFlight, checkIsValidating, destroy }` — consumed by Task 7.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect, vi } from 'vitest';
import { useAsyncFieldValidation } from '../../internal/useAsyncFieldValidation';

function makeFc(resolveWith: (field: string) => string[] | null, delayMs = 10) {
    return {
        validateFieldAsync: vi.fn(async (field: string) => {
            await new Promise((r) => setTimeout(r, delayMs));
            return resolveWith(field);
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
        expect(onResolve).toHaveBeenCalledWith(['bad']);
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
        expect(onB).toHaveBeenCalledWith(['err']); // unaffected by cancelling 'a'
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
        const fc = { validateFieldAsync: vi.fn(async () => { throw new Error('boom'); }) } as any;
        const a = useAsyncFieldValidation({ fc, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000 });
        const onResolve = vi.fn();
        expect(() => a.scheduleFieldAsync({ field: 'a', value: 'x', getAllData: () => ({}) }, onResolve)).not.toThrow();
        await new Promise((r) => setTimeout(r, 20));
        expect(onResolve).not.toHaveBeenCalled();
        expect(a.isValidating.value).toBe(false);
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
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/__tests__/internal/useAsyncFieldValidation.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

```ts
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

type OnResolve = (error: string[] | null) => void;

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
        debounceTimers.forEach((t) => clearTimeout(t));
        debounceTimers.clear();
        asyncInFlight.clear();
    }

    function bumpEpoch(): number {
        epoch += 1;
        return epoch;
    }

    function getEpoch(): number {
        return epoch;
    }

    async function settleField(call: FieldCall, snapshot: { epoch: number; fieldEpoch: number }, onResolve: OnResolve): Promise<void> {
        const error = await withTimeout(fc.validateFieldAsync(call.field as keyof S, call.value, call.getAllData(), parseOptions), asyncTimeout);
        if (!isStaleEpoch({ current: epoch }, fieldEpoch, { field: call.field, ...snapshot })) onResolve(error);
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
        epoch = -1; // sentinel: stale check always fails after destroy
        isValidating.value = false;
    }

    return {
        isValidating, scheduleFieldAsync, cancelFieldAsync, cancelAll, bumpEpoch, getEpoch,
        fieldEpoch, asyncInFlight, checkIsValidating, destroy,
    };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/__tests__/internal/useAsyncFieldValidation.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add src/internal/useAsyncFieldValidation.ts src/__tests__/internal/useAsyncFieldValidation.test.ts
git commit -m "feat(internal): add useAsyncFieldValidation — debounce + per-field/global epoch staleness"
```

---

### Task 7: Validation orchestrator

**Files:**
- Create: `src/internal/useValidationOrchestrator.ts`
- Test: `src/__tests__/internal/useValidationOrchestrator.test.ts`

**Interfaces:**
- Consumes: `useAsyncFieldValidation` (Task 6); `toFullErrors`, `withTimeout`,
  `incrementInFlight`, `decrementInFlight` (Task 3); `Shape`, `FormErrors` (Task 2).
- Produces: `useValidationOrchestrator<S, T>({ schema, getForm, parseOptions, debounceMs,
  asyncTimeout, onFieldError })` returning `{ isValidating, runFieldValidation, validateAll,
  triggerField, cancelFieldAsync, cancelAllAsync, bumpEpoch, getEpoch, destroy }` — consumed by
  Task 8.

This is the task that implements the two sibling-repo bug fixes **from the start**: `triggerField`
has the same epoch-staleness guard the debounced path has, and routes `isValidating` through the
same `incrementInFlight`/`decrementInFlight`/`checkIsValidating` bookkeeping instead of setting it
directly.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect, vi } from 'vitest';
import { vv } from 'vali-valid';
import { useValidationOrchestrator } from '../../internal/useValidationOrchestrator';

const loginSchema = vv.object({
    email: vv.string().required().email(),
    name: vv.string().required().minLength(3),
});

const crossFieldSchema = vv.object({
    country: vv.string().required(),
    state: vv.string().when('country', { is: 'US', then: vv.string().required() }),
});

function asyncEmailSchema(takenEmails: string[], delayMs = 5) {
    return vv.object({
        email: vv.string().required().email().refine(async (v) => {
            await new Promise((r) => setTimeout(r, delayMs));
            return !takenEmails.includes(v);
        }, 'Email already taken'),
    });
}

describe('useValidationOrchestrator', () => {
    it('runFieldValidation (sync schema) reports the error via onFieldError synchronously', () => {
        let form = { email: 'bad', name: 'abc' };
        const errors: Record<string, string[] | null> = {};
        const o = useValidationOrchestrator({
            schema: loginSchema, getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldError: (f, e) => { errors[f] = e; },
        });
        o.runFieldValidation('email', 'bad');
        expect(errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('.when()-dependent watcher fields re-validate when the watched field changes', () => {
        let form = { country: '', state: '' };
        const errors: Record<string, string[] | null> = {};
        const o = useValidationOrchestrator({
            schema: crossFieldSchema, getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldError: (f, e) => { errors[f] = e; },
        });
        o.runFieldValidation('state', '');
        expect(errors.state).toBeNull();
        form = { country: 'US', state: '' };
        o.runFieldValidation('country', 'US');
        expect(errors.state).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('validateAll resolves full per-field errors and reports the epoch it bumped to', async () => {
        const form = { email: '', name: '' };
        const o = useValidationOrchestrator({
            schema: loginSchema, getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldError: () => {},
        });
        const { errors, epoch } = await o.validateAll();
        expect(errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
        expect(epoch).toBe(o.getEpoch());
    });

    it('triggerField(field) on a sync schema returns the field error directly', async () => {
        const form = { email: 'bad', name: 'abc' };
        const o = useValidationOrchestrator({
            schema: loginSchema, getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldError: () => {},
        });
        const error = await o.triggerField('email', 'bad');
        expect(error).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('triggerField(field) on an async-tainted schema resolves the async error', async () => {
        const form = { email: 'taken@test.com' };
        const o = useValidationOrchestrator({
            schema: asyncEmailSchema(['taken@test.com'], 5), getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldError: () => {},
        });
        const error = await o.triggerField('email', 'taken@test.com');
        expect(error).toEqual(['Email already taken']);
    });

    it('triggerField(field) returns undefined (leave existing error) when the validator rejects', async () => {
        const schema = vv.object({ email: vv.string().refine(async () => { throw new Error('db down'); }, 'unreachable') });
        const form = { email: 'x' };
        const o = useValidationOrchestrator({
            schema, getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000, onFieldError: () => {},
        });
        const error = await o.triggerField('email', 'x');
        expect(error).toBeUndefined();
    });

    it('triggerField is superseded by a faster, concurrent handleChange-equivalent call on the SAME field — stale write is dropped', async () => {
        const form = { email: '' };
        const calls: string[] = [];
        const o = useValidationOrchestrator({
            schema: asyncEmailSchema([], 40), getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldError: (_f, e) => { if (e) calls.push(e[0]); },
        });
        const slowTrigger = o.triggerField('email', 'slow@test.com'); // 40ms validator
        await new Promise((r) => setTimeout(r, 5));
        o.runFieldValidation('email', 'fast@test.com'); // schedules a fresh async validation for the SAME field,
        // which bumps this field's epoch, so slowTrigger's result must be discarded as stale when it resolves.
        const slowResult = await slowTrigger;
        expect(slowResult).toBeUndefined(); // stale — dropped, not written
    });

    it('isValidating reflects the union of in-flight work across triggerField and scheduled debounce', async () => {
        const form = { email: 'x@test.com' };
        const o = useValidationOrchestrator({
            schema: asyncEmailSchema([], 20), getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldError: () => {},
        });
        const p = o.triggerField('email', 'x@test.com');
        expect(o.isValidating.value).toBe(true);
        await p;
        expect(o.isValidating.value).toBe(false);
    });

    it('destroy() stops any further writes', async () => {
        const form = { email: 'taken@test.com' };
        const o = useValidationOrchestrator({
            schema: asyncEmailSchema(['taken@test.com'], 20), getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldError: () => {},
        });
        o.runFieldValidation('email', 'taken@test.com');
        o.destroy();
        await new Promise((r) => setTimeout(r, 40));
        expect(o.isValidating.value).toBe(false);
    });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/__tests__/internal/useValidationOrchestrator.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

```ts
import { FormController } from 'vali-valid/form';
import type { ObjectSchema, ParseOptions, SafeParseResult } from 'vali-valid';
import type { FormErrors, Shape } from './types';
import { decrementInFlight, incrementInFlight, toFullErrors, withTimeout } from './helpers';
import { useAsyncFieldValidation } from './useAsyncFieldValidation';

interface UseValidationOrchestratorDeps<S extends Shape, T> {
    schema: ObjectSchema<S>;
    getForm: () => T;
    parseOptions: ParseOptions;
    debounceMs: number;
    asyncTimeout: number;
    onFieldError: (field: string, error: string[] | null) => void;
}

/**
 * Owns everything needed to validate a form against its `FormController` — the controller
 * itself, per-field async-rule detection, sync+debounced-async single-field validation (plus
 * re-validating any `.when()`-dependent watcher fields), and whole-form validation.
 *
 * `_hasAsync` on an `ObjectSchema` is a SCHEMA-WIDE flag — true the moment ANY field has an async
 * rule, not just the field being validated. `schema.safeParse()` throws "use safeParseAsync()"
 * once that flag is set, regardless of which field is being checked — so once a schema has async
 * anywhere, every field's check (and every watcher re-check) goes through
 * `useAsyncFieldValidation`'s `scheduleFieldAsync()`. Only fields with their OWN async rule get
 * the user's configured `debounceMs` delay; everything else schedules with `delayMs: 0`.
 */
export function useValidationOrchestrator<S extends Shape, T extends Record<string, any>>({
    schema, getForm, parseOptions, debounceMs, asyncTimeout, onFieldError,
}: UseValidationOrchestratorDeps<S, T>) {
    const fc = new FormController(schema);
    const fieldNames = Object.keys(schema.shape);
    const fieldSchemas = schema.shape;
    const schemaHasAsync = schema._hasAsync;

    const asyncValidation = useAsyncFieldValidation<S>({ fc, parseOptions, debounceMs, asyncTimeout });

    function hasAsyncRules(field: string): boolean {
        const fieldSchema = fieldSchemas[field];
        return fieldSchema ? fieldSchema._hasAsync : false;
    }

    function scheduleAsyncField(field: string, value: unknown): void {
        const delayMs = hasAsyncRules(field) ? debounceMs : 0;
        // getAllData reads getForm() at SETTLE time, not here at schedule time — a sibling field
        // edited during this field's debounce/in-flight window must not make a `.when()`-dependent
        // check validate against stale sibling data.
        asyncValidation.scheduleFieldAsync({ field, value, getAllData: getForm }, (error) => onFieldError(field, error), delayMs);
    }

    function revalidateWatchers(fieldKey: string): void {
        fc.watchersOf(fieldKey).forEach((wf) => {
            const value = (getForm() as Record<string, unknown>)[wf];
            if (!schemaHasAsync) {
                onFieldError(wf, fc.validateField(wf as keyof S, value, getForm(), parseOptions));
            } else {
                scheduleAsyncField(wf, value);
            }
        });
    }

    function runFieldValidation(field: string, value: unknown): void {
        if (!schemaHasAsync) {
            onFieldError(field, fc.validateField(field as keyof S, value, getForm(), parseOptions));
        } else {
            scheduleAsyncField(field, value);
        }
        revalidateWatchers(field);
    }

    /** Returns the epoch this call bumped to alongside the errors, so the caller can tell whether
     * a LATER validate()/reset() call superseded this one before applying the result. */
    async function validateAll(): Promise<{ errors: FormErrors<T>; epoch: number }> {
        asyncValidation.cancelAll();
        const epoch = asyncValidation.bumpEpoch();
        asyncValidation.isValidating.value = true;
        try {
            const result: SafeParseResult<unknown> = await fc.validateAllAsync(getForm(), parseOptions);
            return { errors: toFullErrors<T>(fc, fieldNames, result), epoch };
        } finally {
            if (asyncValidation.getEpoch() === epoch) asyncValidation.isValidating.value = false;
        }
    }

    /**
     * Returns `undefined` — meaning "leave the field's existing error untouched" — in TWO cases:
     * the async validator rejected/timed out (same "network hiccup" contract the debounced path
     * has), OR the result arrived stale (a newer `runFieldValidation`/`triggerField` call on the
     * SAME field already superseded it by the time this one resolved). Both cases mean "don't
     * trust this result", so both route through the identical "leave it alone" return value.
     * Routes `isValidating` through the shared `incrementInFlight`/`decrementInFlight`/
     * `checkIsValidating` bookkeeping instead of setting it directly, so a concurrent unrelated
     * async operation finishing first can't prematurely flip it to `false` while this call is
     * still pending.
     */
    async function triggerField(field: string, value: unknown): Promise<string[] | null | undefined> {
        asyncValidation.cancelFieldAsync(field);
        revalidateWatchers(field);
        if (!schemaHasAsync) return fc.validateField(field as keyof S, value, getForm(), parseOptions);
        const myFieldEpoch = asyncValidation.fieldEpoch.get(field) ?? 0;
        const myEpoch = asyncValidation.getEpoch();
        const validateNow = () => fc.validateFieldAsync(field as keyof S, value, getForm(), parseOptions);
        const run = hasAsyncRules(field) ? () => withTimeout(validateNow(), asyncTimeout) : validateNow;
        incrementInFlight(asyncValidation.asyncInFlight, field);
        asyncValidation.isValidating.value = true;
        try {
            const error = await run();
            const stale = asyncValidation.getEpoch() !== myEpoch || (asyncValidation.fieldEpoch.get(field) ?? 0) !== myFieldEpoch;
            return stale ? undefined : error;
        } catch {
            return undefined;
        } finally {
            decrementInFlight(asyncValidation.asyncInFlight, field);
            asyncValidation.checkIsValidating();
        }
    }

    return {
        isValidating: asyncValidation.isValidating,
        runFieldValidation,
        validateAll,
        triggerField,
        cancelFieldAsync: asyncValidation.cancelFieldAsync,
        cancelAllAsync: asyncValidation.cancelAll,
        bumpEpoch: asyncValidation.bumpEpoch,
        getEpoch: asyncValidation.getEpoch,
        destroy: asyncValidation.destroy,
    };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/__tests__/internal/useValidationOrchestrator.test.ts`
Expected: PASS (9 tests). If the "superseded by a faster concurrent call" test is flaky, widen its
waits (5ms→10ms, the schema's 40ms→60ms) — same timing-margin tuning precedent as the sibling
repos' equivalent tests.

- [ ] **Step 5: Commit**

```bash
git add src/internal/useValidationOrchestrator.ts src/__tests__/internal/useValidationOrchestrator.test.ts
git commit -m "feat(internal): add useValidationOrchestrator — FormController + staleness-guarded trigger()

Includes both fixes vali-valid-react and vali-valid-svelte each needed in review, applied from
the start here: triggerField() checks epoch staleness before writing its result (a slow trigger()
can no longer overwrite a fresher concurrent result), and routes isValidating through the shared
incrementInFlight/decrementInFlight/checkIsValidating bookkeeping instead of setting it directly."
```

---

### Task 8: Public `useValiValid` composable

**Files:**
- Modify: `src/useValiValid.ts` (full rewrite)
- Modify: `src/__tests__/useValiValid.vue.test.ts` (full rewrite)

**Interfaces:**
- Consumes: `useValidationOrchestrator` (Task 7), `useFieldTracking` (Task 4),
  `useSubmissionLifecycle` (Task 5), `deepClone`/`computeIsValid` (Task 3), `Shape`/
  `UseValiValidOptions`/`UseValiValidReturn` (Task 2).
- Produces: `useValiValid<S extends Shape>(options: UseValiValidOptions<S>): UseValiValidReturn<ObjectSchema<S>['_output']>`,
  exported from `src/useValiValid.ts` and re-exported from `src/index.ts`.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect, vi } from 'vitest';
import { mount, defineComponent, h } from '@vue/test-utils';
import { vv } from 'vali-valid';
import { useValiValid } from '../useValiValid';

function withSetup<T>(composable: () => T): { result: T; unmount: () => void } {
    let result!: T;
    const wrapper = mount(
        defineComponent({
            setup() {
                result = composable();
                return () => h('div');
            },
        })
    );
    return { result, unmount: () => wrapper.unmount() };
}

const loginSchema = vv.object({
    email: vv.string().required().email(),
    name: vv.string().required().minLength(3),
});

const crossFieldSchema = vv.object({
    country: vv.string().required(),
    state: vv.string().when('country', { is: 'US', then: vv.string().required() }),
});

function asyncEmailSchema(takenEmails: string[], delayMs = 5) {
    return vv.object({
        email: vv.string().required().email().refine(async (v) => {
            await new Promise((r) => setTimeout(r, delayMs));
            return !takenEmails.includes(v);
        }, 'Email already taken'),
    });
}

describe('useValiValid', () => {
    it('initializes with empty errors and isValid true', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        expect(result.errors).toEqual({});
        expect(result.isValid.value).toBe(true);
    });

    it('handleChange updates form, stores the raw value as-is (no sanitization)', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        result.handleChange('email', '  spaced@test.com  ');
        expect(result.form.email).toBe('  spaced@test.com  ');
    });

    it('handleChange runs sync validation and updates isValid reactively', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        result.handleChange('email', 'bad');
        expect(result.errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
        expect(result.isValid.value).toBe(false);
    });

    it('handleBlur marks a field touched and validates only when validateOnBlur is set', () => {
        const { result } = withSetup(() => useValiValid({
            schema: loginSchema, initial: { email: '', name: '' }, validateOnBlur: true,
        }));
        result.handleBlur('email');
        expect(result.touchedFields.value.has('email')).toBe(true);
        expect(result.errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('.when()-dependent watcher fields re-validate when the watched field changes', () => {
        const { result } = withSetup(() => useValiValid({
            schema: crossFieldSchema, initial: { country: '', state: '' },
        }));
        result.handleChange('state', '');
        expect(result.errors.state).toBeNull();
        result.handleChange('country', 'US');
        expect(result.errors.state).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('validate() resolves and commits full per-field errors', async () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        const errors = await result.validate();
        expect(errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
        expect(result.errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('debounced async validation sets isValidating and resolves to the async error', async () => {
        const { result } = withSetup(() => useValiValid({
            schema: asyncEmailSchema(['taken@test.com'], 10), initial: { email: '' }, debounceMs: 5,
        }));
        result.handleChange('email', 'taken@test.com');
        expect(result.isValidating.value).toBe(true);
        await new Promise((r) => setTimeout(r, 40));
        expect(result.errors.email).toEqual(['Email already taken']);
        expect(result.isValidating.value).toBe(false);
    });

    it('editing field A does not invalidate field B\'s own in-flight async validation', async () => {
        const schema = vv.object({
            a: vv.string().refine(async (v) => { await new Promise((r) => setTimeout(r, 30)); return v !== 'bad'; }, 'bad a'),
            b: vv.string().refine(async (v) => { await new Promise((r) => setTimeout(r, 30)); return v !== 'bad'; }, 'bad b'),
        });
        const { result } = withSetup(() => useValiValid({ schema, initial: { a: '', b: '' }, debounceMs: 0 }));
        result.handleChange('a', 'bad');
        await new Promise((r) => setTimeout(r, 5));
        result.handleChange('b', 'bad');
        await new Promise((r) => setTimeout(r, 90));
        expect(result.errors.a).toEqual(['bad a']);
        expect(result.errors.b).toEqual(['bad b']);
    });

    it('reset() restores initial values, clears errors, and invalidates in-flight async work', async () => {
        const { result } = withSetup(() => useValiValid({
            schema: asyncEmailSchema(['taken@test.com'], 30), initial: { email: '' }, debounceMs: 0,
        }));
        result.handleChange('email', 'taken@test.com');
        result.reset();
        await new Promise((r) => setTimeout(r, 60));
        expect(result.form.email).toBe('');
        expect(result.errors.email).toBeUndefined();
        expect(result.isValidating.value).toBe(false);
    });

    it('reset(newInitial) merges over the original initial, not a previously mutated snapshot', () => {
        const { result } = withSetup(() => useValiValid({
            schema: loginSchema, initial: { email: 'a@a.com', name: 'abc' },
        }));
        result.handleChange('email', 'mutated@test.com');
        result.reset({ name: 'xyz' });
        expect(result.form).toEqual({ email: 'a@a.com', name: 'xyz' });
    });

    it('handleSubmit validates first and only calls onSubmit when valid, with the pre-validate snapshot', async () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: 'a@a.com', name: 'abc' } }));
        const onSubmit = vi.fn();
        await result.handleSubmit(onSubmit)();
        expect(onSubmit).toHaveBeenCalledWith({ email: 'a@a.com', name: 'abc' });
        expect(result.isSubmitted.value).toBe(true);
        expect(result.submitCount.value).toBe(1);
    });

    it('handleSubmit does not call onSubmit for an invalid form', async () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        const onSubmit = vi.fn();
        await result.handleSubmit(onSubmit)();
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it('setServerErrors merges into the errors object', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: 'a@a.com', name: 'abc' } }));
        result.setServerErrors({ email: ['taken'] });
        expect(result.errors.email).toEqual(['taken']);
    });

    it('setValues patches multiple fields and validates them', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        result.setValues({ email: 'x@x.com', name: 'abc' });
        expect(result.form).toEqual({ email: 'x@x.com', name: 'abc' });
        expect(result.isValid.value).toBe(true);
    });

    it('trigger(field) validates one field and leaves it untouched on rejection', async () => {
        const schema = vv.object({ email: vv.string().refine(async () => { throw new Error('db down'); }, 'unreachable') });
        const { result } = withSetup(() => useValiValid({ schema, initial: { email: 'x' } }));
        const errors = await result.trigger('email');
        expect(errors.email).toBeUndefined();
    });

    it('clearErrors() clears every field', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: 'bad', name: 'abc' } }));
        result.handleChange('email', 'bad');
        result.clearErrors();
        expect(result.errors).toEqual({});
    });

    it('getValues() returns a deep clone of the current form', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: 'a@a.com', name: 'abc' } }));
        const values = result.getValues();
        values.email = 'mutated';
        expect(result.form.email).toBe('a@a.com');
    });

    it('validateOnMount runs full validation once, on mount', async () => {
        const { result } = withSetup(() => useValiValid({
            schema: loginSchema, initial: { email: '', name: '' }, validateOnMount: true,
        }));
        await new Promise((r) => setTimeout(r, 10));
        expect(result.errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('unmount invalidates in-flight async work and resets isValidating', async () => {
        const { result, unmount } = withSetup(() => useValiValid({
            schema: asyncEmailSchema(['taken@test.com'], 30), initial: { email: '' }, debounceMs: 0,
        }));
        result.handleChange('email', 'taken@test.com');
        unmount();
        await new Promise((r) => setTimeout(r, 50));
        expect(result.isValidating.value).toBe(false);
    });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/__tests__/useValiValid.vue.test.ts`
Expected: FAIL — the current `useValiValid.ts` still imports the removed v3 `ValiValid`.

- [ ] **Step 3: Write the implementation**

```ts
import { computed, onMounted, onUnmounted, reactive } from 'vue';
import type { ObjectSchema } from 'vali-valid';
import type { FormErrors, Shape, UseValiValidOptions, UseValiValidReturn } from './internal/types';
import { computeIsValid, deepClone } from './internal/helpers';
import { useValidationOrchestrator } from './internal/useValidationOrchestrator';
import { useFieldTracking } from './internal/useFieldTracking';
import { useSubmissionLifecycle } from './internal/useSubmissionLifecycle';

export type { FormErrors, UseValiValidOptions, UseValiValidReturn } from './internal/types';

/**
 * Vue 3 composable for form validation with vali-valid v4 — built on `vali-valid/form`'s
 * `FormController`, not the v3 engine.
 *
 * Breaking changes vs. the v3-based composable (1.x): the schema is now a `vv.object({...})`
 * built with vali-valid v4's schema-first API (not an array of `FieldValidationConfig`); there is
 * no automatic per-field value sanitization (`form` always holds raw values — use
 * `.transform()`/`coerce.*` in the schema if you need coercion, applied only at validation time);
 * and dynamic rule mutation (`addFieldValidation`/`removeFieldValidation`/`setFieldValidations`/
 * `clearFieldValidations`) is gone — use `.when()` for conditional validation instead.
 */
export function useValiValid<S extends Shape>(
    options: UseValiValidOptions<S>
): UseValiValidReturn<ObjectSchema<S>['_output']> {
    type T = ObjectSchema<S>['_output'];
    const {
        schema, initial, validateOnBlur = false, validateOnSubmit = false, debounceMs = 0,
        criteriaMode = 'all', locale, validateOnMount = false, asyncTimeout = 10_000,
    } = options;

    const originalInitial = deepClone(initial) as T;
    const tracking = useFieldTracking<T>(() => deepClone(originalInitial));
    const submission = useSubmissionLifecycle();

    const form = reactive<T>(deepClone(originalInitial)) as T;
    const errors = reactive<FormErrors<T>>({}) as FormErrors<T>;
    const parseOptions = { criteriaMode, locale };

    function onFieldError(field: string, error: string[] | null): void {
        (errors as Record<string, string[] | null>)[field] = error;
    }

    const orchestrator = useValidationOrchestrator<S, T>({
        schema, getForm: () => form, parseOptions, debounceMs, asyncTimeout, onFieldError,
    });

    const isValid = computed<boolean>(() => computeIsValid(errors));

    async function validate(): Promise<FormErrors<T>> {
        const { errors: allErrors, epoch } = await orchestrator.validateAll();
        // Skip applying a result a LATER validate()/reset() call has already superseded.
        if (orchestrator.getEpoch() === epoch) {
            Object.keys(errors).forEach((k) => { delete (errors as Record<string, unknown>)[k]; });
            Object.assign(errors, allErrors);
        }
        return allErrors;
    }

    function handleChange<K extends keyof T>(field: K, value: T[K]): void {
        (form as T)[field] = value;
        tracking.markDirty(field, value);
        const skipValidation = validateOnBlur || (validateOnSubmit && !submission.isSubmitted.value);
        if (!skipValidation) orchestrator.runFieldValidation(String(field), value);
    }

    function handleBlur(field: keyof T): void {
        tracking.markTouched(field);
        const shouldValidate = validateOnBlur || (validateOnSubmit && submission.isSubmitted.value);
        if (shouldValidate) orchestrator.runFieldValidation(String(field), form[field]);
    }

    function reset(newInitial?: Partial<T>): void {
        submission.resetSubmission();
        const next = (newInitial ? { ...deepClone(originalInitial), ...newInitial } : deepClone(originalInitial)) as T;
        tracking.resetTracking(next);
        orchestrator.cancelAllAsync();
        orchestrator.bumpEpoch();
        Object.keys(form).forEach((k) => { if (!(k in next)) delete (form as Record<string, unknown>)[k]; });
        Object.assign(form, next);
        Object.keys(errors).forEach((k) => { delete (errors as Record<string, unknown>)[k]; });
    }

    function getValues(): T {
        return deepClone(form) as T;
    }

    function handleSubmit(onSubmit: (form: T) => void | Promise<void>): (e?: Event) => Promise<void> {
        return async (e?: Event): Promise<void> => {
            e?.preventDefault?.();
            if (!submission.beginSubmit()) return;
            try {
                // Captured BEFORE validate()'s await — onSubmit must receive exactly what was
                // validated, not whatever `form` holds by the time the await resolves.
                const snapshot = getValues();
                const allErrors = await validate();
                if (computeIsValid(allErrors)) await onSubmit(snapshot);
            } finally {
                submission.endSubmit();
            }
        };
    }

    function setServerErrors(serverErrors: Partial<FormErrors<T>>): void {
        Object.assign(errors, serverErrors);
    }

    function setValues(values: Partial<T>): void {
        Object.assign(form, values);
        Object.keys(values).forEach((k) => tracking.markDirty(k as keyof T, values[k as keyof T]));
        const skipValidation = validateOnBlur || (validateOnSubmit && !submission.isSubmitted.value);
        if (!skipValidation) {
            Object.keys(values).forEach((k) => orchestrator.runFieldValidation(k, values[k as keyof T]));
        }
    }

    async function trigger(field?: keyof T): Promise<FormErrors<T>> {
        if (field === undefined) return validate();
        const fieldKey = String(field);
        const error = await orchestrator.triggerField(fieldKey, form[field]);
        // `undefined` means "leave the existing error as-is" (rejected/timed-out/stale) — NOT "clear it".
        if (error !== undefined) (errors as Record<string, string[] | null>)[fieldKey] = error;
        return { ...errors } as FormErrors<T>;
    }

    function clearErrors(field?: keyof T): void {
        if (field !== undefined) (errors as Record<string, string[] | null>)[String(field)] = null;
        else Object.keys(errors).forEach((k) => { delete (errors as Record<string, unknown>)[k]; });
    }

    onMounted(() => {
        if (validateOnMount) validate();
    });

    onUnmounted(() => {
        orchestrator.destroy();
    });

    return {
        form,
        errors,
        isValid,
        isValidating: orchestrator.isValidating,
        isSubmitted: submission.isSubmitted,
        isSubmitting: submission.isSubmitting,
        submitCount: submission.submitCount,
        touchedFields: tracking.touchedFields,
        dirtyFields: tracking.dirtyFields,
        handleChange,
        handleBlur,
        validate,
        reset,
        handleSubmit,
        setServerErrors,
        setValues,
        trigger,
        clearErrors,
        getValues,
    };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/__tests__/useValiValid.vue.test.ts`
Expected: PASS (20 tests). If "editing field A does not invalidate field B" or the unmount test
is flaky, widen their waits (same tuning precedent as the sibling repos).

- [ ] **Step 5: Commit**

```bash
git add src/useValiValid.ts src/__tests__/useValiValid.vue.test.ts
git commit -m "feat: rewrite useValiValid for vali-valid v4 — schema-first, FormController-based"
```

---

### Task 9: Ghost-project stress suite

**Files:**
- Create: `src/__tests__/ghost-project/schema.ghost.ts`
- Create: `src/__tests__/ghost-project/ghost-project.test.ts`

**Interfaces:**
- Consumes: `useValiValid` (Task 8).
- Produces: nothing consumed by later tasks — a standalone stress suite.

- [ ] **Step 1: Write the shared stress schema**

```ts
import { vv } from 'vali-valid';

export function makeGhostSchema(takenEmails: string[] = [], delayMs = 5) {
    return vv.object({
        fullName: vv.string().required().minLength(2),
        email: vv.string().required().email().refine(async (v) => {
            await new Promise((r) => setTimeout(r, delayMs));
            return !takenEmails.includes(v);
        }, 'Email already taken'),
        age: vv.number().int().greaterThanOrEqual(18),
        country: vv.string().required(),
        state: vv.string().when('country', { is: 'US', then: vv.string().required() }),
        department: vv.enum(['engineering', 'sales', 'hr'] as const),
        manager: vv.string().when('department', { is: 'engineering', then: vv.string().required() }),
        startDate: vv.date(),
        salary: vv.number().greaterThanOrEqual(0),
        isRemote: vv.boolean(),
        skills: vv.array(vv.string()).arrayMinLength(1),
        emergencyContacts: vv.record(vv.string(), vv.string()),
        notes: vv.string().optional(),
    });
}

type GhostForm = ReturnType<typeof makeGhostSchema>['_output'];

export function makeGhostInitial(overrides: Partial<GhostForm> = {}): GhostForm {
    return {
        fullName: '', email: '', age: 18, country: '', state: '', department: 'engineering',
        manager: '', startDate: new Date('2026-01-01'), salary: 0, isRemote: false,
        skills: [], emergencyContacts: {}, notes: '',
        ...overrides,
    };
}
```
(`makeGhostInitial`'s explicit `GhostForm` return type is required — without it, `department:
'engineering'` widens to plain `string` instead of the schema's literal union, failing
`npm run typecheck` even though `vitest` alone wouldn't catch it. Both sibling repos hit this
exact issue; fixing it here upfront avoids re-discovering it during the final gate.)

- [ ] **Step 2: Write the stress tests**

```ts
import { describe, it, expect, vi } from 'vitest';
import { mount, defineComponent, h } from '@vue/test-utils';
import { useValiValid } from '../../useValiValid';
import { makeGhostSchema, makeGhostInitial } from './schema.ghost';

function withSetup<T>(composable: () => T): { result: T; unmount: () => void } {
    let result!: T;
    const wrapper = mount(
        defineComponent({ setup() { result = composable(); return () => h('div'); } })
    );
    return { result, unmount: () => wrapper.unmount() };
}

describe('ghost project — useValiValid', () => {
    it('mass sequential field changes leave the right fields valid/invalid', async () => {
        const { result } = withSetup(() => useValiValid({ schema: makeGhostSchema(), initial: makeGhostInitial() }));
        result.handleChange('fullName', 'Jane Doe');
        result.handleChange('age', 17);
        result.handleChange('country', 'US');
        await new Promise((r) => setTimeout(r, 30)); // schema is async-tainted (email); every field routes through the scheduler
        expect(result.errors.fullName).toBeNull();
        expect(result.errors.age).toEqual(expect.arrayContaining([expect.any(String)]));
        expect(result.errors.state).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('20 rapid same-field changes settle on the last value with no stale overwrite', async () => {
        const { result } = withSetup(() => useValiValid({
            schema: makeGhostSchema(['taken@test.com'], 5), initial: makeGhostInitial(), debounceMs: 10,
        }));
        for (let i = 0; i < 20; i++) result.handleChange('email', `user${i}@test.com`);
        result.handleChange('email', 'final@test.com');
        await new Promise((r) => setTimeout(r, 100));
        expect(result.form.email).toBe('final@test.com');
        expect(result.errors.email).toBeNull();
    });

    it('reset during an in-flight async validation leaves no stale write after reset', async () => {
        const { result } = withSetup(() => useValiValid({
            schema: makeGhostSchema(['taken@test.com'], 30), initial: makeGhostInitial(), debounceMs: 0,
        }));
        result.handleChange('email', 'taken@test.com');
        result.reset();
        await new Promise((r) => setTimeout(r, 60));
        expect(result.errors.email).toBeUndefined();
    });

    it('happy-path signup: valid data submits successfully', async () => {
        const onSubmit = vi.fn();
        const { result } = withSetup(() => useValiValid({
            schema: makeGhostSchema(), initial: makeGhostInitial({
                fullName: 'Jane Doe', email: 'jane@test.com', age: 25, country: 'PE', department: 'sales',
                skills: ['a'], emergencyContacts: { mom: '555-1234' },
            }),
        }));
        await result.handleSubmit(onSubmit)();
        await new Promise((r) => setTimeout(r, 10));
        expect(onSubmit).toHaveBeenCalled();
    });

    it('100 concurrent instances validate independently with no shared state leakage', async () => {
        const instances = Array.from({ length: 100 }, () =>
            withSetup(() => useValiValid({
                schema: makeGhostSchema(), initial: makeGhostInitial({
                    fullName: 'ok', age: 25, country: 'PE', department: 'sales', skills: ['a'],
                }),
            }))
        );
        const results = await Promise.all(instances.map(({ result }) => result.validate()));
        results.forEach((errors) => expect(errors.fullName).toBeNull());
        instances.forEach(({ unmount }) => unmount());
    });
});
```

- [ ] **Step 3: Run and verify all pass**

Run: `npx vitest run src/__tests__/ghost-project/ghost-project.test.ts`
Expected: PASS (5 tests). Widen `setTimeout` margins first if any test is flaky (same tuning
precedent as every earlier task and both sibling repos).

- [ ] **Step 4: Run the full suite and `tsc --noEmit` together**

Run: `npx vitest run && npm run typecheck`
Expected: both PASS — this specifically catches the `makeGhostInitial` literal-widening issue
noted in Step 1 if it were to slip back in.

- [ ] **Step 5: Commit**

```bash
git add src/__tests__/ghost-project/
git commit -m "test: ghost-project stress suite — 13-field schema against useValiValid"
```

---

### Task 10: Package metadata — version, CHANGELOG, README, release checklist

**Files:**
- Modify: `package.json`
- Create: `CHANGELOG.md`
- Modify: `README.md` (full rewrite)
- Create: `docs/RELEASE_CHECKLIST.md`
- Modify: `src/index.ts`

**Interfaces:**
- Consumes: final public shape from Task 8.
- Produces: nothing — last content task before the final gate (Task 11).

- [ ] **Step 1: Bump the version**

In `package.json`:
```diff
-  "version": "1.0.2",
+  "version": "2.0.0",
```

- [ ] **Step 2: Verify `src/index.ts` re-exports the final public shape**

Current content is 2 lines:
```ts
export { useValiValid } from './useValiValid';
export type { UseValiValidOptions, UseValiValidReturn } from './useValiValid';
```
This already matches Task 8's exports — no change needed unless Task 8's implementer renamed
anything (verify, don't rewrite needlessly).

- [ ] **Step 3: Write `CHANGELOG.md`**

```markdown
# Changelog

All notable changes to vali-valid-vue are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.0.0/)

## [2.0.0] — 2026-10-21

### Breaking
- `useValiValid` — full rewrite on top of `vali-valid` v4's schema-first `FormController`,
  replacing the removed v3 engine (`ValiValid`/`FieldValidationConfig`). Breaking change vs. the
  previous `1.0.2` release (which targeted `vali-valid@^3.1.0`):
  - `initial` + `validations: FieldValidationConfig<T>[]` → `schema: ObjectSchema<S>` + `initial`.
  - No automatic per-field value sanitization — `form` (a `reactive()` proxy) always holds the raw
    value passed to `handleChange`/`setValues`.
  - Dynamic rule mutation (`addFieldValidation`/`removeFieldValidation`/`setFieldValidations`/
    `clearFieldValidations`) is gone — use `.when()` on the schema for conditional validation.
  - Adds `criteriaMode`/`locale` options, forwarded to `FormController` (v4.3.0+).
  - Adds `isSubmitting` to the return value (new, was not present in the v3-era API).

### Added
- Internal composables organized by responsibility from the start (`src/internal/`):
  `useFieldTracking`, `useSubmissionLifecycle`, `useAsyncFieldValidation`,
  `useValidationOrchestrator` — same split `vali-valid-react` ended up with after its own review.
- `trigger()`'s async branch is guarded against stale/superseded results and correctly routes
  `isValidating` through the shared in-flight bookkeeping — a bug class both `vali-valid-react`
  and `vali-valid-svelte` found and fixed in review; fixed here from the start.

### Notes
- `peerDependencies.vali-valid` requires `>=4.3.0`.
- Not yet published — this release lives on `release/2.0.0`, merged locally to `main`, pending
  the publish PR.
```

- [ ] **Step 4: Rewrite `README.md`**

Read the current `README.md` in full first — it documents the removed v3 API end-to-end
(`validations: [...]`, dynamic rules, etc.). Rewrite every example against the real v4 API
demonstrated in Task 8 (schema-first, `.when()` instead of dynamic rules, `isSubmitting` added),
following the exact section structure `vali-valid-react`'s README uses: Quick start → async
validation → `.when()` conditional validation → i18n → `criteriaMode` → server-side errors →
options table → return-value table. Before committing, write a throwaway `.ts` file exercising
every code example from the new README and run it through `npm run typecheck`/`npx vitest run` to
confirm each one actually compiles and runs — same verification discipline used for the other two
adapters' README rewrites — then delete the throwaway file. Update the `Requirements` table to
`vali-valid: 4.3.0` (was `3.1.0`).

- [ ] **Step 5: Write `docs/RELEASE_CHECKLIST.md`**

```markdown
# Release checklist — vali-valid-vue

Internal checklist for publishing this package. Not user-facing — see `README.md`/`CHANGELOG.md`
for that.

## Order matters: core first, then this adapter

`vali-valid-vue` depends on `vali-valid` (peer dependency). Publish `vali-valid` to npm first,
then this package.

## Steps

- [ ] Confirm `vali-valid`'s own release checklist is done and the version is live on npm
      (check `npm view vali-valid version`).
- [ ] Swap the local dev pin for a real semver range:
      ```diff
      - "vali-valid": "file:../Vali-Valid",
      + "vali-valid": "^4.3.0",
      ```
      (`devDependencies` only — `peerDependencies.vali-valid` already uses a real range.)
- [ ] `npm install`.
- [ ] Re-run the full gate against the real package: `npm run typecheck && npm run test:coverage && npm run build`.
- [ ] `npm publish`.
- [ ] Revert the `devDependencies` pin back to `file:../Vali-Valid` for local development, commit.
```

- [ ] **Step 6: Commit**

```bash
git add package.json src/index.ts CHANGELOG.md README.md docs/RELEASE_CHECKLIST.md
git commit -m "chore(release): v2.0.0 — CHANGELOG, README rewrite, release checklist"
```

---

### Task 11: Final gate, review, and local merge to `main`

**Files:** none (verification + review only)

**Interfaces:** none — this task consumes everything built in Tasks 1–10 and produces no new code.

- [ ] **Step 1: Full gate**

```bash
npm run typecheck
npm run test:coverage
npm run build
```
Expected: all three PASS. Coverage ≥95%/95%/90%/95% (lines/functions/branches/statements).

- [ ] **Step 2: Dispatch `typescript-reviewer` and `silent-failure-hunter` in parallel**

Brief each on: `src/internal/useAsyncFieldValidation.ts` + `src/internal/useValidationOrchestrator.ts`
(the epoch/debounce/staleness logic — the exact area where both sibling repos found real bugs
during review), `src/useValiValid.ts`. Ask `silent-failure-hunter` specifically to check: does
`trigger()` leave the existing error untouched on rejection AND on a stale/superseded result (both
are already implemented in Task 7 — verify they actually work, don't just re-derive the design)?
Does `handleSubmit` submit the pre-validate snapshot, not whatever the form holds after the
`await`? Does editing one field ever invalidate a DIFFERENT field's own in-flight async work?
Does `isValid` ever go stale after a per-field (not whole-form) validation?

- [ ] **Step 3: Apply every finding, re-test**

For each finding: fix it, add a regression test in the file closest to where the bug lives,
re-run the full gate from Step 1 until green.

- [ ] **Step 4: Merge to `main` locally — no push**

```bash
git checkout main
git merge --ff-only release/2.0.0
```
If the merge isn't a fast-forward, stop and investigate rather than force anything.

- [ ] **Step 5: Verify `release/2.0.0` still exists**

```bash
git branch
```
Confirm `release/2.0.0` is listed — it must NOT be deleted (reserved for the future publish PR,
same convention as `vali-valid-react`/`vali-valid-svelte`).
