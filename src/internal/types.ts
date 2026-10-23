import type { ObjectSchema, ParseOptions, Schema } from 'vali-valid';
import type { ComputedRef, Ref, ShallowRef } from 'vue';

/** Local structural mirror of vali-valid's internal `Shape` type (not re-exported from the main
 * entry or `vali-valid/form`) — TS structural typing means this satisfies `FormController<S>`'s
 * real constraint without needing the actual type exported. */
export type Shape = Record<string, Schema<unknown, any>>;

/** Per-field error state: `undefined` = untouched/never validated, `null` = valid, `string[]` =
 * one or more error messages. */
export type FormErrors<T> = { [K in keyof T]?: string[] | null };

/** Per-field warning state (non-blocking `'warning'`/`'info'`-severity issues) — always `string[]`
 * (never `null`), empty array means none, mirroring `FormController.validateFieldWithWarnings()`'s
 * contract. */
export type FormWarnings<T> = { [K in keyof T]?: string[] };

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
    /** Restricts which `.refine()`/`.superRefine()` checks tagged with a matching `ruleSet` run
     * during validation; untagged checks always run regardless. See `ParseOptions.ruleSets`. */
    ruleSets?: string[];
}

/**
 * Return value of `useValiValid`. `form`/`errors` are `reactive()` proxies (mutate their
 * properties directly, do not reassign); everything else is a Vue ref/computed.
 */
export interface UseValiValidReturn<T extends Record<string, any>> {
    form: T;
    errors: FormErrors<T>;
    /** Non-blocking (`'warning'`/`'info'`-severity) issues per field, kept in sync alongside
     * `errors` from the same parse call — never mixed into `errors`. */
    warnings: FormWarnings<T>;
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
    /** Whatever was passed to `field`'s `.meta({...})` call on the schema, or `undefined` if it
     * never called `.meta()`. Lets a form UI auto-render a label/placeholder/widget. */
    fieldMeta(field: keyof T): Record<string, unknown> | undefined;
    /** Validates one array element against `field`'s item schema in isolation (e.g. live feedback
     * on an "add tag" input before it's pushed into the array) — without re-running the whole
     * array's own `.min()`/`.max()`/`.arrayUnique()` checks. Throws if `field` isn't a
     * `vv.array()` field. */
    validateArrayItem(field: keyof T, value: unknown, options?: ParseOptions): string[] | null;
    /** Async counterpart of `validateArrayItem()` for an item schema with async rules. */
    validateArrayItemAsync(field: keyof T, value: unknown, options?: ParseOptions): Promise<string[] | null>;
}
