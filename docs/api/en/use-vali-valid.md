# `useValiValid()`

```ts
function useValiValid<S extends Shape>(
  options: UseValiValidOptions<S>
): UseValiValidReturn<ObjectSchema<S>['_output']>
```

A Vue 3 composable. Call it inside `<script setup>` or a component's `setup()` — it registers
`onMounted`/`onUnmounted` hooks, so it must run during component setup, not inside an event
handler or a plain utility function.

## Options (`UseValiValidOptions<S>`)

| Option | Type | Default | Description |
|---|---|---|---|
| `schema` | `ObjectSchema<S>` | required | The form's schema, built with `vv.object({...})`. |
| `initial` | `ObjectSchema<S>['_output']` | required | Initial form values — stored and compared as-is, with no automatic sanitization/coercion. |
| `validateOnBlur` | `boolean` | `false` | Validate a field when it loses focus (`handleBlur`), instead of on every `handleChange`. |
| `validateOnSubmit` | `boolean` | `false` | Suppress per-change/per-blur validation until the first `validate()`/`handleSubmit()` call; after that, validates normally. |
| `debounceMs` | `number` | `0` | Debounce delay (ms) applied to fields with an async rule when validated via `handleChange`/`handleBlur`. Fields with no async rule validate synchronously regardless of this value. |
| `criteriaMode` | `ParseOptions['criteriaMode']` (`'all' \| 'firstError'`) | `'all'` | `'all'` returns every failing rule's message per field; `'firstError'` stops at the first failing rule. |
| `locale` | `string` | the core package's global locale | Per-instance locale override (e.g. `'en'`, `'es'`, `'pt'`, `'fr'`, `'de'`) for built-in error messages. Read once at construction — does not react to later changes; create a new instance (e.g. key the component) to change it. |
| `validateOnMount` | `boolean` | `false` | Run a full `validate()` when the component mounts. Errors thrown by that call are caught internally and logged via `console.error('[vali-valid-vue] validateOnMount failed:', e)` — they do not propagate to the caller. |
| `asyncTimeout` | `number` | `10000` | Timeout (ms) for async validators. A validator that doesn't settle in time is treated as failed (its field's error/warning state is left unchanged, not cleared). |
| `ruleSets` | `string[]` | `undefined` (every check runs) | Restricts validation to `.refine()`/`.superRefine()` checks whose `ruleSet` tag is in this list. Checks with no `ruleSet` tag always run. Read once at construction time — see the [RuleSets guide](../../guides/en/rulesets-wizards.md) for handling changes. |

All options except `schema`/`initial` are read once when `useValiValid()` is called; none of them
are reactively watched afterward.

## Return value (`UseValiValidReturn<T>`)

`T` is `ObjectSchema<S>['_output']` — the schema's inferred output type. `form` and `errors` are
`reactive()` proxies (mutate their fields directly; never reassign `form`/`errors` themselves).
Everything else is a plain Vue `ref`, `computed`, or `shallowRef` — all of them can be used
directly in `<template>` or dereferenced (`.value`) in `<script setup>`.

| Property / Method | Type | Description |
|---|---|---|
| `form` | `T` | Reactive proxy of the current form values. |
| `errors` | `FormErrors<T>` | `{ [K in keyof T]?: string[] \| null }`. `undefined` = field never validated; `null` = valid; `string[]` = one or more error messages. |
| `warnings` | `FormWarnings<T>` | `{ [K in keyof T]?: string[] }`. Non-blocking (`'warning'`/`'info'`-severity) messages, always `string[]` (empty array when none) — reported from the same parse call as `errors`, never merged into it. |
| `isValid` | `ComputedRef<boolean>` | `true` when every entry in `errors` is `null`/`undefined`/an empty array — i.e. no field currently has a blocking error (untouched fields count as valid). |
| `isValidating` | `Ref<boolean>` | `true` while any field has a pending debounce timer or an in-flight async validator. Flips to `false` only once every field's async work has settled. |
| `isSubmitted` | `Ref<boolean>` | `true` after the first `validate()` or `handleSubmit()`-returned-handler call. Reset to `false` by `reset()`. |
| `isSubmitting` | `Ref<boolean>` | `true` while the handler returned by `handleSubmit()` is executing. Used internally to ignore a second overlapping submit attempt. |
| `submitCount` | `Ref<number>` | Number of times `validate()`/the `handleSubmit()` handler has run. Reset to `0` by `reset()`. |
| `touchedFields` | `ShallowRef<Set<keyof T>>` | Fields that have been blurred at least once (via `handleBlur`). Cleared by `reset()`. |
| `dirtyFields` | `ShallowRef<Set<keyof T>>` | Fields whose current value differs from the baseline (`initial`, or whatever `reset(newInitial)` last set), by **reference equality**, not deep equality — assigning a deep-equal-but-different object/array/Date still marks the field dirty. Cleared by `reset()`. |
| `handleChange<K>(field: K, value: T[K])` | `void` | Sets `form[field] = value`, marks it dirty, and (unless `validateOnBlur`/pre-first-submit `validateOnSubmit` says to skip it) validates that field and re-validates any `.when()`-dependent watcher fields. |
| `handleBlur(field)` | `void` | Marks the field touched, and — if `validateOnBlur` is set, or `validateOnSubmit` is set and the form was already submitted once — validates it. |
| `validate()` | `Promise<FormErrors<T>>` | Validates every field. Resolves to the full error map. Superseded by a later `validate()`/`reset()` call (its result is discarded if one lands first — see the async-validation guide). |
| `reset(newInitial?)` | `void` | Resets `form` to `initial` (merged with `newInitial` if given), clears `errors`/`warnings`, clears `touchedFields`/`dirtyFields`, resets submission state (`isSubmitted`/`isSubmitting`/`submitCount`), and cancels any in-flight async validation. |
| `handleSubmit(onSubmit)` | `(e?: Event) => Promise<void>` | Returns an event handler. On call: calls `e?.preventDefault?.()`, ignores the call if a submit is already in progress, snapshots `form` (deep clone, taken before validation so `onSubmit` never sees values edited mid-await), runs `validate()`, and calls `onSubmit(snapshot)` only if the result is valid. |
| `setServerErrors(serverErrors)` | `void` | Merges a partial `FormErrors<T>` directly into `errors` — e.g. for errors returned by an API response after submission. Not automatically cleared by further typing. |
| `setValues(values)` | `void` | Patches multiple fields (`Object.assign`), marks each dirty, and — unless validation is currently suppressed — validates each patched field. |
| `trigger(field?)` | `Promise<FormErrors<T>>` | With a `field`: re-validates just that field (cancelling any of its own pending async work first) and returns the full current `errors` map. If the field's result arrives stale (a newer call for the same field, or a form-wide `validate()`/`reset()`, superseded it) or the validator rejected/timed out, the field's *existing* error/warning is left untouched. Without a `field`: equivalent to `validate()`. |
| `clearErrors(field?)` | `void` | With a `field`: sets `errors[field] = null`. Without: clears every key in `errors`. Does not touch `warnings`. |
| `getValues()` | `T` | Returns a deep clone of the current `form`. |
| `fieldMeta(field)` | `Record<string, unknown> \| undefined` | Whatever was passed to that field's `.meta({...})` call on the schema, or `undefined` if `.meta()` was never called for it. Not reactive — it reads static schema metadata, not form state. |
| `validateArrayItem(field, value, options?)` | `string[] \| null` | Validates `value` against `field`'s array item schema in isolation — does not re-run the array's own `.min()`/`.max()`/`.arrayUnique()` checks. `options` defaults to the instance's own `{ criteriaMode, locale, ruleSets }` if omitted. **Throws** if `field` was not declared with `vv.array(...)`. |
| `validateArrayItemAsync(field, value, options?)` | `Promise<string[] \| null>` | Async counterpart of `validateArrayItem()`, for an item schema with its own async rules. Same defaulting/throwing behavior. |

## Lifecycle

- **On mount**: if `validateOnMount` is `true`, runs `validate()`. Any rejection is caught and
  logged (`console.error`), not re-thrown.
- **On unmount**: cancels all in-flight/pending async validation and invalidates its epoch
  sentinel, so no late-arriving promise can write to component state after it's gone.

## Related

- [Quickstart](../../guides/en/quickstart.md)
- [Async validation](../../guides/en/async-validation.md)
- [RuleSets for wizards](../../guides/en/rulesets-wizards.md)
- [Warnings](../../guides/en/warnings.md)
- [Array fields](../../guides/en/array-fields.md)
