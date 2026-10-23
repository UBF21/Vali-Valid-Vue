# Changelog

All notable changes to vali-valid-vue are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.0.0/)

## [2.2.0] — 2026-10-23

### Added
- `ruleSets` option — restricts which `.refine()`/`.superRefine()` checks tagged with a matching
  `ruleSet` run during validation; untagged checks always run regardless. Forwarded straight
  through to every `FormController` call via `parseOptions` (`vali-valid` v4.7.2+).
- `warnings` — a new reactive state object (mirrors `errors`) holding each field's non-blocking
  (`'warning'`/`'info'`-severity) issues, kept in sync from the SAME parse call as `errors` so
  blocking and non-blocking issues never require a second validation pass. Populated by
  `handleChange`/`handleBlur`/`setValues`/`trigger()`/`validate()`/`handleSubmit()` — anywhere
  `errors` was already updated. Internally switches the field-level `FormController` calls from
  `validateField()`/`validateFieldAsync()` to `validateFieldWithWarnings()`/
  `validateFieldWithWarningsAsync()`.

### Notes
- `peerDependencies.vali-valid` bumped from `>=4.4.0` to `>=4.7.2`.
- `clearErrors()` clears `errors` only, not `warnings` — unchanged scope, not part of this
  release's ask.

## [2.1.0] — 2026-10-22

### Added
- `fieldMeta(field)` — returns whatever was passed to that field's `.meta({...})` call on the
  schema, or `undefined` if it never called `.meta()`. Lets a form UI auto-render a
  label/placeholder/widget without reaching into schema internals. Thin pass-through to
  `FormController.fieldMeta()` (`vali-valid` v4.4.0+).
- `validateArrayItem(field, value, options?)` / `validateArrayItemAsync(field, value, options?)` —
  validates one array element against the field's item schema in isolation (e.g. live feedback on
  an "add tag" input before it's pushed into the array), without re-running the whole array's own
  `.min()`/`.max()`/`.arrayUnique()` checks. Throws if `field` isn't a `vv.array()` field. Thin
  pass-throughs to `FormController.validateArrayItem()`/`validateArrayItemAsync()`.

### Notes
- `peerDependencies.vali-valid` bumped from `>=4.3.0` to `>=4.4.0`.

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
