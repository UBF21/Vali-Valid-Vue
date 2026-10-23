import { FormController } from 'vali-valid/form';
import type { ObjectSchema, ParseOptions, SafeParseResult } from 'vali-valid';
import type { FormErrors, Shape } from './types';
import { decrementInFlight, deepClone, incrementInFlight, toFullErrors, withTimeout } from './helpers';
import { useAsyncFieldValidation } from './useAsyncFieldValidation';

interface UseValidationOrchestratorDeps<S extends Shape, T> {
    schema: ObjectSchema<S>;
    getForm: () => T;
    parseOptions: ParseOptions;
    debounceMs: number;
    asyncTimeout: number;
    onFieldError: (field: string, error: string[] | null) => void;
}

type AsyncValidation<S extends Shape> = ReturnType<typeof useAsyncFieldValidation<S>>;

/** Everything the free functions below need, bundled so `useValidationOrchestrator`'s own body
 * stays a thin wiring layer instead of one large closure (keeps it under the file-guard's
 * function-length/complexity budget). */
interface OrchestratorCtx<S extends Shape, T> {
    fc: FormController<S>;
    fieldSchemas: S;
    schemaHasAsync: boolean;
    getForm: () => T;
    parseOptions: ParseOptions;
    debounceMs: number;
    asyncTimeout: number;
    onFieldError: (field: string, error: string[] | null) => void;
    asyncValidation: AsyncValidation<S>;
}

function hasAsyncRules<S extends Shape, T>(ctx: OrchestratorCtx<S, T>, field: string): boolean {
    const fieldSchema = ctx.fieldSchemas[field];
    return fieldSchema ? fieldSchema._hasAsync : false;
}

function scheduleAsyncField<S extends Shape, T>(ctx: OrchestratorCtx<S, T>, field: string, value: unknown): void {
    const delayMs = hasAsyncRules(ctx, field) ? ctx.debounceMs : 0;
    // getAllData reads getForm() at SETTLE time, not here at schedule time — a sibling field
    // edited during this field's debounce/in-flight window must not make a `.when()`-dependent
    // check validate against stale sibling data.
    const getAllData = () => ctx.getForm() as Record<string, unknown>;
    ctx.asyncValidation.scheduleFieldAsync({ field, value, getAllData }, (error) => ctx.onFieldError(field, error), delayMs);
}

function revalidateWatchers<S extends Shape, T>(ctx: OrchestratorCtx<S, T>, fieldKey: string): void {
    ctx.fc.watchersOf(fieldKey).forEach((wf) => {
        const value = (ctx.getForm() as Record<string, unknown>)[wf];
        if (!ctx.schemaHasAsync) {
            ctx.onFieldError(wf, ctx.fc.validateField(wf as keyof S, value, ctx.getForm() as Record<string, unknown>, ctx.parseOptions));
        } else {
            scheduleAsyncField(ctx, wf, value);
        }
    });
}

function runFieldValidation<S extends Shape, T>(ctx: OrchestratorCtx<S, T>, field: string, value: unknown): void {
    if (!ctx.schemaHasAsync) {
        ctx.onFieldError(field, ctx.fc.validateField(field as keyof S, value, ctx.getForm() as Record<string, unknown>, ctx.parseOptions));
    } else {
        scheduleAsyncField(ctx, field, value);
    }
    revalidateWatchers(ctx, field);
}

/** Returns the epoch this call bumped to alongside the errors, so the caller can tell whether a
 * LATER validate()/reset() call superseded this one before applying the result. */
async function validateAll<S extends Shape, T>(ctx: OrchestratorCtx<S, T>, fieldNames: string[]): Promise<{ errors: FormErrors<T>; epoch: number }> {
    const { asyncValidation } = ctx;
    asyncValidation.cancelAll();
    const epoch = asyncValidation.bumpEpoch();
    asyncValidation.isValidating.value = true;
    try {
        // Snapshot BEFORE the await — the engine validates async fields sequentially, each with
        // its own await against the SAME object, so a live reference would mix pre-edit and
        // post-edit values if the form mutates mid-flight (handleSubmit's onSubmit snapshot
        // solves the identical problem via getValues(ctx); this is the same fix for validateAll).
        const snapshot = deepClone(ctx.getForm()) as Record<string, unknown>;
        const result: SafeParseResult<unknown> = await ctx.fc.validateAllAsync(snapshot, ctx.parseOptions);
        return { errors: toFullErrors<T>(ctx.fc, fieldNames, result), epoch };
    } finally {
        if (asyncValidation.getEpoch() === epoch) asyncValidation.isValidating.value = false;
    }
}

/**
 * Runs `triggerField`'s async validator and settles its result. Returns `undefined` — meaning
 * "leave the field's existing error untouched" — in TWO cases: the validator rejected/timed out
 * (same "network hiccup" contract the debounced path has), OR the result arrived stale (a newer
 * `runFieldValidation`/`triggerField` call on the SAME field already superseded it by the time
 * this one resolved). Both cases mean "don't trust this result", so both route through the
 * identical "leave it alone" return value.
 *
 * Routes `isValidating` through the shared `incrementInFlight`/`decrementInFlight`/
 * `checkIsValidating` bookkeeping instead of setting it directly on completion, so a concurrent
 * unrelated async operation finishing first can't prematurely flip it to `false` while this call
 * is still pending.
 */
async function settleTriggerField<S extends Shape>(
    asyncValidation: AsyncValidation<S>,
    run: () => Promise<string[] | null>,
    field: string,
    myEpoch: number,
    myFieldEpoch: number,
): Promise<string[] | null | undefined> {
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

async function triggerField<S extends Shape, T>(ctx: OrchestratorCtx<S, T>, field: string, value: unknown): Promise<string[] | null | undefined> {
    const { asyncValidation } = ctx;
    asyncValidation.cancelFieldAsync(field);
    revalidateWatchers(ctx, field);
    if (!ctx.schemaHasAsync) return ctx.fc.validateField(field as keyof S, value, ctx.getForm() as Record<string, unknown>, ctx.parseOptions);
    const myFieldEpoch = asyncValidation.fieldEpoch.get(field) ?? 0;
    const myEpoch = asyncValidation.getEpoch();
    const validateNow = () => ctx.fc.validateFieldAsync(field as keyof S, value, ctx.getForm() as Record<string, unknown>, ctx.parseOptions);
    const run = hasAsyncRules(ctx, field) ? () => withTimeout(validateNow(), ctx.asyncTimeout) : validateNow;
    return settleTriggerField(asyncValidation, run, field, myEpoch, myFieldEpoch);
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
 *
 * This is the task that implements the two sibling-repo bug fixes from the start: `triggerField`
 * has the same epoch-staleness guard the debounced path has (see `settleTriggerField`), and routes
 * `isValidating` through the same `incrementInFlight`/`decrementInFlight`/`checkIsValidating`
 * bookkeeping instead of setting it directly.
 */
export function useValidationOrchestrator<S extends Shape, T extends Record<string, any>>(deps: UseValidationOrchestratorDeps<S, T>) {
    const { schema, getForm, parseOptions, debounceMs, asyncTimeout, onFieldError } = deps;
    const fc = new FormController(schema);
    const fieldNames = Object.keys(schema.shape);
    const asyncValidation = useAsyncFieldValidation<S>({ fc, parseOptions, debounceMs, asyncTimeout });

    const ctx: OrchestratorCtx<S, T> = {
        fc, fieldSchemas: schema.shape, schemaHasAsync: schema._hasAsync,
        getForm, parseOptions, debounceMs, asyncTimeout, onFieldError, asyncValidation,
    };

    return {
        isValidating: asyncValidation.isValidating,
        runFieldValidation: (field: string, value: unknown) => runFieldValidation(ctx, field, value),
        validateAll: () => validateAll(ctx, fieldNames),
        triggerField: (field: string, value: unknown) => triggerField(ctx, field, value),
        fieldMeta: (field: string) => fc.fieldMeta(field as keyof S),
        validateArrayItem: (field: string, value: unknown, options?: ParseOptions) => fc.validateArrayItem(field as keyof S, value, options ?? parseOptions),
        validateArrayItemAsync: (field: string, value: unknown, options?: ParseOptions) => fc.validateArrayItemAsync(field as keyof S, value, options ?? parseOptions),
        cancelFieldAsync: asyncValidation.cancelFieldAsync,
        cancelAllAsync: asyncValidation.cancelAll,
        bumpEpoch: asyncValidation.bumpEpoch,
        getEpoch: asyncValidation.getEpoch,
        destroy: asyncValidation.destroy,
    };
}
