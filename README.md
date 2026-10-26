# vali-valid-vue

Vue 3 composable for [vali-valid](https://www.npmjs.com/package/vali-valid) v4 — schema-first form
validation (a Zod-style API), wired into Vue's reactivity system so you get a `reactive` form, a
`reactive` error map, and `ref`/`computed` status flags without writing the glue yourself.

[![npm](https://img.shields.io/npm/v/vali-valid-vue)](https://www.npmjs.com/package/vali-valid-vue)
[![license](https://img.shields.io/npm/l/vali-valid-vue)](LICENSE)

🇬🇧 English | [🇪🇸 Español](./README.es.md)

---

## Why this adapter

You *could* wire `vali-valid` up to a form by hand with a few `ref`s and a `watch`. This adapter
exists because that hand-rolled version quietly accumulates bugs the moment the form gets async
validators, a submit button, or more than one field watching another:

- **A slow async check can't clobber a faster one.** Every async validation (debounced on-change,
  `trigger()`, or a full `validate()`) is stamped with an epoch. If a newer result for the same
  field — or a form-wide reset — lands first, the older one is discarded instead of overwriting
  good state with stale state. Writing this correctly by hand is easy to get wrong and easy to
  never notice until production.
- **One `onFieldResult` callback updates `errors` and `warnings` together, from the same parse.**
  They can never drift out of sync with each other.
- **`isValidating`, `isSubmitting`, `touchedFields`, `dirtyFields`** are tracked for you with the
  actual semantics forms need (e.g. `isValidating` only flips to `false` once *every* in-flight
  debounce/async call for *every* field has settled, not just the first one).
- **RuleSets** let a multi-step wizard reuse one schema and only run the current step's checks —
  no duplicate schemas, no manual "which rules apply right now" bookkeeping.
- **Severity-tagged rules** (`'warning'`/`'info'`) populate a separate `warnings` object instead of
  blocking submission, with zero extra wiring on your end.

## Installation

```bash
npm install vali-valid-vue vali-valid
```

> **Vue 3 / Composition API only.** `useValiValid` is a composable — it doesn't work with the
> Options API or Vue 2.
>
> **Peer dependencies:** `vue >= 3.0.0` and `vali-valid >= 4.7.2`. `vali-valid` is a peer
> dependency, not bundled — install both.

> **Breaking change vs. 1.x:** this release targets `vali-valid` v4's schema-first API
> (`vv.object({...})`), not the v3 array-of-rules API (`validations: [...]`, `rule().build()`).
> There is no automatic per-field value sanitization anymore (`form` — a `reactive()` proxy —
> always holds raw values), and dynamic rule mutation (`addFieldValidation`/
> `removeFieldValidation`/`setFieldValidations`/`clearFieldValidations`) is gone — use `.when()`
> on the schema for conditional validation instead.

## Quick start

```vue
<script setup lang="ts">
import { useValiValid } from 'vali-valid-vue';
import { vv } from 'vali-valid';

const loginSchema = vv.object({
  email: vv.string().required().email(),
  password: vv.string().required().minLength(8),
});

const { form, errors, handleChange, handleSubmit } = useValiValid({
  schema: loginSchema,
  initial: { email: '', password: '' },
});

const onSubmit = handleSubmit((values) => console.log('Submit:', values));
</script>

<template>
  <form @submit.prevent="onSubmit">
    <div>
      <input
        placeholder="Email"
        :value="form.email"
        @input="handleChange('email', ($event.target as HTMLInputElement).value)"
      />
      <p v-for="msg in (errors.email || [])" :key="msg" style="color:red">{{ msg }}</p>
    </div>

    <div>
      <input
        type="password"
        placeholder="Password"
        :value="form.password"
        @input="handleChange('password', ($event.target as HTMLInputElement).value)"
      />
      <p v-for="msg in (errors.password || [])" :key="msg" style="color:red">{{ msg }}</p>
    </div>

    <button type="submit">Login</button>
  </form>
</template>
```

That's a full, working login form: no `watch` to wire up, no manual debounce, no manual "is this
still valid" bookkeeping.

## Features

### RuleSets for wizards

Restrict a step to only the checks tagged with its `ruleSet` — untagged checks always run:

```ts
const schema = vv.object({
  email: vv.string().required().email(),
  otp: vv.string().refine((v) => v.length === 6, 'Enter the 6-digit code', { ruleSet: 'step2' }),
});

const { errors } = useValiValid({
  schema, initial: { email: '', otp: '' },
  ruleSets: ['step1'], // the otp field's step2-tagged check is skipped on this instance
});
```

`ruleSets` is read once, at construction time — see [rulesets-wizards.md](docs/guides/en/rulesets-wizards.md)
for how to handle step changes correctly.

### Warnings alongside errors

A rule tagged `{ severity: 'warning' }` (or `'info'`) never blocks submission — its message goes
to `warnings`, not `errors`:

```ts
const schema = vv.object({
  username: vv.string().refine((v) => !v.includes('_'), 'Underscores are deprecated', { severity: 'warning' }),
});

const { errors, warnings, handleChange } = useValiValid({ schema, initial: { username: '' } });

handleChange('username', 'foo_bar');
// errors.username === null — doesn't block submission
// warnings.username === ['Underscores are deprecated']
```

### Async validation that can't go stale

```ts
const registerSchema = vv.object({
  username: vv.string().required().refine(
    async (value) => (await fetch(`/api/users/check?username=${value}`).then((r) => r.json())).available,
    'Username is already taken.'
  ),
});

const { isValidating, handleChange } = useValiValid({
  schema: registerSchema,
  initial: { username: '' },
  debounceMs: 400, // one request per pause in typing, not per keystroke
});
```

Every in-flight async check is epoch-stamped — see [async-validation.md](docs/guides/en/async-validation.md).

### Live validation for array items

Validate one item against an array field's item schema before it's pushed into the array (e.g. an
"add tag" input), without re-running the array's own `.min()`/`.max()`/`.arrayUnique()` checks:

```ts
const { validateArrayItem } = useValiValid({
  schema: vv.object({ tags: vv.array(vv.string().minLength(2)) }),
  initial: { tags: [] },
});

const tagErrors = validateArrayItem('tags', 'a'); // ['String must be at least 2 characters']
```

## Documentation

📖 **Live docs site:** [vali-valid-docs.netlify.app/docs/adapters/vue/guides/quickstart](https://vali-valid-docs.netlify.app/docs/adapters/vue/guides/quickstart)

- Guides: [live](https://vali-valid-docs.netlify.app/docs/adapters/vue/guides/quickstart) · [English](docs/guides/en/) · [Español](docs/guides/es/)
- API reference: [live](https://vali-valid-docs.netlify.app/docs/adapters/vue/api/use-vali-valid) · [English](docs/api/en/) · [Español](docs/api/es/)
- [vali-valid core on npm](https://www.npmjs.com/package/vali-valid)
- [GitHub](https://github.com/UBF21/Vali-Valid-Vue)

## Contributing

Issues and PRs welcome at [github.com/UBF21/Vali-Valid-Vue](https://github.com/UBF21/Vali-Valid-Vue).

## License

MIT
