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
