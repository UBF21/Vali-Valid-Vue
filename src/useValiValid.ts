import { computed, onMounted, onUnmounted, reactive } from 'vue';
import type { ComputedRef } from 'vue';
import type { ObjectSchema } from 'vali-valid';
import type { FormErrors, FormWarnings, Shape, UseValiValidOptions, UseValiValidReturn } from './internal/types';
import { computeIsValid, deepClone } from './internal/helpers';
import { useValidationOrchestrator } from './internal/useValidationOrchestrator';
import { useFieldTracking } from './internal/useFieldTracking';
import { useSubmissionLifecycle } from './internal/useSubmissionLifecycle';

export type { FormErrors, UseValiValidOptions, UseValiValidReturn } from './internal/types';

type Orchestrator<T extends Record<string, any>> = ReturnType<typeof useValidationOrchestrator<any, T>>;
type Tracking<T extends Record<string, any>> = ReturnType<typeof useFieldTracking<T>>;
type Submission = ReturnType<typeof useSubmissionLifecycle>;

/** Everything the free functions below need, bundled so `useValiValid`'s own body stays a thin
 * wiring layer instead of one large closure (same pattern as `useValidationOrchestrator`'s
 * `OrchestratorCtx` — keeps this file under the file-guard's function-length/complexity budget). */
interface Ctx<T extends Record<string, any>> {
    form: T;
    errors: FormErrors<T>;
    warnings: FormWarnings<T>;
    orchestrator: Orchestrator<T>;
    tracking: Tracking<T>;
    submission: Submission;
    originalInitial: T;
    validateOnBlur: boolean;
    validateOnSubmit: boolean;
}

function clearKeys(obj: Record<string, unknown>): void {
    Object.keys(obj).forEach((k) => { delete obj[k]; });
}

async function validate<T extends Record<string, any>>(ctx: Ctx<T>): Promise<FormErrors<T>> {
    const { errors: allErrors, warnings: allWarnings, epoch } = await ctx.orchestrator.validateAll();
    // Skip applying a result a LATER validate()/reset() call has already superseded.
    if (ctx.orchestrator.getEpoch() === epoch) {
        clearKeys(ctx.errors as Record<string, unknown>);
        Object.assign(ctx.errors, allErrors);
        clearKeys(ctx.warnings as Record<string, unknown>);
        Object.assign(ctx.warnings, allWarnings);
    }
    return allErrors;
}

function handleChange<T extends Record<string, any>, K extends keyof T>(ctx: Ctx<T>, field: K, value: T[K]): void {
    (ctx.form as T)[field] = value;
    ctx.tracking.markDirty(field, value);
    const skipValidation = ctx.validateOnBlur || (ctx.validateOnSubmit && !ctx.submission.isSubmitted.value);
    if (!skipValidation) ctx.orchestrator.runFieldValidation(String(field), value);
}

function handleBlur<T extends Record<string, any>>(ctx: Ctx<T>, field: keyof T): void {
    ctx.tracking.markTouched(field);
    const shouldValidate = ctx.validateOnBlur || (ctx.validateOnSubmit && ctx.submission.isSubmitted.value);
    if (shouldValidate) ctx.orchestrator.runFieldValidation(String(field), ctx.form[field]);
}

function reset<T extends Record<string, any>>(ctx: Ctx<T>, newInitial?: Partial<T>): void {
    ctx.submission.resetSubmission();
    const next = (newInitial ? { ...deepClone(ctx.originalInitial), ...newInitial } : deepClone(ctx.originalInitial)) as T;
    ctx.tracking.resetTracking(next);
    ctx.orchestrator.cancelAllAsync();
    ctx.orchestrator.bumpEpoch();
    Object.keys(ctx.form).forEach((k) => { if (!(k in next)) delete (ctx.form as Record<string, unknown>)[k]; });
    Object.assign(ctx.form, next);
    clearKeys(ctx.errors as Record<string, unknown>);
    clearKeys(ctx.warnings as Record<string, unknown>);
}

function getValues<T extends Record<string, any>>(ctx: Ctx<T>): T {
    return deepClone(ctx.form) as T;
}

function handleSubmit<T extends Record<string, any>>(
    ctx: Ctx<T>,
    onSubmit: (form: T) => void | Promise<void>
): (e?: Event) => Promise<void> {
    return async (e?: Event): Promise<void> => {
        e?.preventDefault?.();
        if (!ctx.submission.beginSubmit()) return;
        try {
            // Captured BEFORE validate()'s await — onSubmit must receive exactly what was
            // validated, not whatever `form` holds by the time the await resolves.
            const snapshot = getValues(ctx);
            const allErrors = await validate(ctx);
            if (computeIsValid(allErrors)) await onSubmit(snapshot);
        } finally {
            ctx.submission.endSubmit();
        }
    };
}

function setServerErrors<T extends Record<string, any>>(ctx: Ctx<T>, serverErrors: Partial<FormErrors<T>>): void {
    Object.assign(ctx.errors, serverErrors);
}

function setValues<T extends Record<string, any>>(ctx: Ctx<T>, values: Partial<T>): void {
    Object.assign(ctx.form, values);
    Object.keys(values).forEach((k) => ctx.tracking.markDirty(k as keyof T, values[k as keyof T]));
    const skipValidation = ctx.validateOnBlur || (ctx.validateOnSubmit && !ctx.submission.isSubmitted.value);
    if (!skipValidation) {
        Object.keys(values).forEach((k) => ctx.orchestrator.runFieldValidation(k, values[k as keyof T]));
    }
}

async function trigger<T extends Record<string, any>>(ctx: Ctx<T>, field?: keyof T): Promise<FormErrors<T>> {
    if (field === undefined) return validate(ctx);
    const fieldKey = String(field);
    const { errors, warnings } = await ctx.orchestrator.triggerField(fieldKey, ctx.form[field]);
    // `undefined` means "leave the existing error/warnings as-is" (rejected/timed-out/stale) —
    // NOT "clear it".
    if (errors !== undefined) (ctx.errors as Record<string, string[] | null>)[fieldKey] = errors;
    if (warnings !== undefined) (ctx.warnings as Record<string, string[]>)[fieldKey] = warnings;
    return { ...ctx.errors } as FormErrors<T>;
}

function clearErrors<T extends Record<string, any>>(ctx: Ctx<T>, field?: keyof T): void {
    if (field !== undefined) (ctx.errors as Record<string, string[] | null>)[String(field)] = null;
    else clearKeys(ctx.errors as Record<string, unknown>);
}

function buildCtx<S extends Shape, T extends Record<string, any>>(options: UseValiValidOptions<S>): Ctx<T> {
    const {
        schema, initial, validateOnBlur = false, validateOnSubmit = false, debounceMs = 0,
        criteriaMode = 'all', locale, asyncTimeout = 10_000, ruleSets,
    } = options;

    const originalInitial = deepClone(initial) as T;
    const tracking = useFieldTracking<T>(() => deepClone(originalInitial));
    const submission = useSubmissionLifecycle();
    const form = reactive<T>(deepClone(originalInitial)) as T;
    const errors = reactive<FormErrors<T>>({}) as FormErrors<T>;
    const warnings = reactive<FormWarnings<T>>({}) as FormWarnings<T>;
    const onFieldResult = (field: string, error: string[] | null, fieldWarnings: string[]): void => {
        (errors as Record<string, string[] | null>)[field] = error;
        (warnings as Record<string, string[]>)[field] = fieldWarnings;
    };
    const orchestrator = useValidationOrchestrator<S, T>({
        schema, getForm: () => form, parseOptions: { criteriaMode, locale, ruleSets }, debounceMs, asyncTimeout, onFieldResult,
    });

    return { form, errors, warnings, orchestrator, tracking, submission, originalInitial, validateOnBlur, validateOnSubmit };
}

function buildReturn<T extends Record<string, any>>(
    ctx: Ctx<T>, isValid: ComputedRef<boolean>
): UseValiValidReturn<T> {
    return {
        form: ctx.form,
        errors: ctx.errors,
        warnings: ctx.warnings,
        isValid,
        isValidating: ctx.orchestrator.isValidating,
        isSubmitted: ctx.submission.isSubmitted,
        isSubmitting: ctx.submission.isSubmitting,
        submitCount: ctx.submission.submitCount,
        touchedFields: ctx.tracking.touchedFields,
        dirtyFields: ctx.tracking.dirtyFields,
        handleChange: (field, value) => handleChange(ctx, field, value),
        handleBlur: (field) => handleBlur(ctx, field),
        validate: () => validate(ctx),
        reset: (newInitial) => reset(ctx, newInitial),
        handleSubmit: (onSubmit) => handleSubmit(ctx, onSubmit),
        setServerErrors: (serverErrors) => setServerErrors(ctx, serverErrors),
        setValues: (values) => setValues(ctx, values),
        trigger: (field) => trigger(ctx, field),
        clearErrors: (field) => clearErrors(ctx, field),
        getValues: () => getValues(ctx),
        fieldMeta: (field) => ctx.orchestrator.fieldMeta(String(field)),
        validateArrayItem: (field, value, options) => ctx.orchestrator.validateArrayItem(String(field), value, options),
        validateArrayItemAsync: (field, value, options) => ctx.orchestrator.validateArrayItemAsync(String(field), value, options),
    };
}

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
    const ctx = buildCtx<S, T>(options);
    const isValid = computed<boolean>(() => computeIsValid(ctx.errors));

    onMounted(() => {
        if (options.validateOnMount) {
            void validate(ctx).catch((e) => { console.error('[vali-valid-vue] validateOnMount failed:', e); });
        }
    });
    onUnmounted(() => {
        ctx.orchestrator.destroy();
    });

    return buildReturn(ctx, isValid);
}
