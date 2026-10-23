# vali-valid-vue

Vue 3 composable for [vali-valid](https://www.npmjs.com/package/vali-valid) v4 — `useValiValid` for form validation (schema-first, built on `vali-valid/form`'s `FormController`).

[![npm](https://img.shields.io/npm/v/vali-valid-vue)](https://www.npmjs.com/package/vali-valid-vue)
[![license](https://img.shields.io/npm/l/vali-valid-vue)](LICENSE)

---

## Installation

```bash
npm install vali-valid-vue vali-valid
```

> **Note:** `vali-valid` must be version **≥ 4.3.0**.

> **Breaking change vs. 1.x:** this release targets `vali-valid` v4's schema-first API
> (`vv.object({...})`), not the v3 array-of-rules API (`validations: [...]`, `rule().build()`).
> There is no automatic per-field value sanitization anymore (`form` — a `reactive()` proxy —
> always holds raw values), and dynamic rule mutation (`addFieldValidation`/
> `removeFieldValidation`/`setFieldValidations`/`clearFieldValidations`) is gone — use `.when()`
> on the schema for conditional validation instead.

---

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

---

## Async validation

Use `.refine(async (value) => ...)` for server-side checks like username availability. The
composable sets `isValidating` to `true` while the async rule is pending, and debounces it via
`debounceMs`.

```vue
<script setup lang="ts">
import { useValiValid } from 'vali-valid-vue';
import { vv } from 'vali-valid';

const registerSchema = vv.object({
  username: vv.string().required().minLength(3).maxLength(20).refine(
    async (value) => {
      const res = await fetch(`/api/users/check?username=${value}`);
      const { available } = await res.json();
      return available; // true = valid, false = invalid
    },
    'Username is already taken.'
  ),
  email: vv.string().required().email(),
  password: vv.string().required().minLength(8),
});

const { form, errors, isValidating, handleChange, handleSubmit } = useValiValid({
  schema: registerSchema,
  initial: { username: '', email: '', password: '' },
  debounceMs: 400, // debounce async validators to avoid a request per keystroke
});

const onSubmit = handleSubmit((values) => console.log('Submit:', values));
</script>

<template>
  <form @submit.prevent="onSubmit">
    <div>
      <input placeholder="Username" :value="form.username"
        @input="handleChange('username', ($event.target as HTMLInputElement).value)" />
      <span v-if="isValidating">Checking…</span>
      <p v-for="msg in (errors.username || [])" :key="msg" style="color:red">{{ msg }}</p>
    </div>
    <!-- email and password fields… -->
    <button type="submit">Register</button>
  </form>
</template>
```

---

## Conditional validation — `.when()`

Dynamic rule mutation (`addFieldValidation`, etc.) is gone in v4 — express conditional fields
directly on the schema instead:

```ts
import { vv } from 'vali-valid';

const schema = vv.object({
  country: vv.string().required(),
  state: vv.string().when('country', { is: 'US', then: vv.string().required() }),
});
```

---

## i18n — runtime locale switching

`vali-valid` ships with built-in error messages in **EN, ES, PT, FR and DE**. Pass a per-instance
`locale` to the composable, or call `setLocale()` on the core package to change the global
default.

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { useValiValid } from 'vali-valid-vue';
import { vv } from 'vali-valid';

const locales = ['en', 'es', 'pt', 'fr', 'de'] as const;
const locale = ref<typeof locales[number]>('en');

const schema = vv.object({
  name: vv.string().required().minLength(3),
  email: vv.string().required().email(),
});

const { form, errors, handleChange, validate } = useValiValid({
  schema,
  initial: { name: '', email: '' },
  locale: locale.value, // per-instance override — does not mutate the global locale
});
</script>

<template>
  <div>
    <button v-for="l in locales" :key="l" @click="locale = l"
      :style="{ fontWeight: locale === l ? 'bold' : 'normal' }">
      {{ l.toUpperCase() }}
    </button>

    <input placeholder="Name" :value="form.name"
      @input="handleChange('name', ($event.target as HTMLInputElement).value)" />
    <p v-for="msg in (errors.name || [])" :key="msg">{{ msg }}</p>

    <input placeholder="Email" :value="form.email"
      @input="handleChange('email', ($event.target as HTMLInputElement).value)" />
    <p v-for="msg in (errors.email || [])" :key="msg">{{ msg }}</p>

    <button @click="validate()">Validate</button>
  </div>
</template>
```

> `locale` is read once when `useValiValid` is called — build a new composable instance (e.g. key
> the component on `locale`) if you need the override itself to change reactively.

---

## criteriaMode

Control whether all failing rules are returned or only the first one per field.

```ts
// Default: 'all' — all failing rules returned as string[]
// 'firstError' — only the first failing rule returned

const { errors } = useValiValid({
  schema: vv.object({ password: vv.string().required().minLength(8) }),
  initial: { password: '' },
  criteriaMode: 'firstError', // stops at the first failing rule
});
```

---

## ruleSets

Restrict validation to a subset of `.refine()`/`.superRefine()` checks — useful for multi-step
wizards where only the current step's checks should run. Checks without a `ruleSet` tag always
run, regardless of `ruleSets`.

```ts
const schema = vv.object({
  email: vv.string().required().email(),
  otp: vv.string().refine((v) => v.length === 6, 'Enter the 6-digit code', { ruleSet: 'step2' }),
});

const { errors } = useValiValid({
  schema, initial: { email: '', otp: '' },
  ruleSets: ['step1'], // 'otp''s step2-tagged check is skipped entirely on this instance
});
```

---

## Warnings (non-blocking issues)

A field tagged with `{ severity: 'warning' }` (or `'info'`) on `.refine()`/`.superRefine()` never
blocks the form — its message shows up on `warnings`, not `errors`, from the same parse call:

```ts
const schema = vv.object({
  username: vv.string().refine((v) => !v.includes('_'), 'Underscores are deprecated', { severity: 'warning' }),
});

const { errors, warnings, handleChange } = useValiValid({ schema, initial: { username: '' } });

handleChange('username', 'foo_bar');
// errors.username === null — doesn't block submission
// warnings.username === ['Underscores are deprecated']
```

---

## Server-side errors

After a form submission that returns a 422, merge server errors directly into the composable
state:

```ts
const { setServerErrors } = useValiValid({ schema, initial });

async function onSubmit() {
  const res = await api.register(form);
  if (res.status === 422) {
    setServerErrors({
      email: ['Email is already in use.'],
    });
  }
}
```

---

## Options

| Option | Type | Default | Description |
|---|---|---|---|
| `schema` | `ObjectSchema<S>` | required | The form's schema — built with `vv.object({...})` |
| `initial` | `ObjectSchema<S>['_output']` | required | Initial form values (stored as-is, no sanitization) |
| `locale` | `string` | global locale | Per-instance locale override (`'en'`, `'es'`, `'pt'`, `'fr'`, `'de'`) |
| `criteriaMode` | `'all' \| 'firstError'` | `'all'` | Return all errors or stop at first |
| `validateOnMount` | `boolean` | `false` | Run full validation immediately on mount |
| `validateOnBlur` | `boolean` | `false` | Validate a field when it loses focus |
| `validateOnSubmit` | `boolean` | `false` | Suppress per-keystroke validation until first submit |
| `debounceMs` | `number` | `0` | Debounce delay for async validators (ms) |
| `asyncTimeout` | `number` | `10000` | Timeout for async validators (ms) |
| `ruleSets` | `string[]` | all checks run | Restricts validation to `.refine()`/`.superRefine()` checks tagged with a matching `ruleSet`; untagged checks always run regardless |

---

## Return value

`form`/`errors` are `reactive()` proxies (mutate their properties directly, do not reassign);
everything else is a Vue `ref`/`computed`/`shallowRef` — access all of them directly in
`<template>` or in `<script setup>`.

| Property / Method | Type | Description |
|---|---|---|
| `form` | `T` | Current form values (reactive) |
| `errors` | `FormErrors<T>` (`{ [K in keyof T]?: string[] \| null }`) | Current validation errors per field |
| `warnings` | `FormWarnings<T>` (`{ [K in keyof T]?: string[] }`) | Non-blocking (`'warning'`/`'info'`-severity) issues per field, kept in sync alongside `errors` from the same parse — never mixed into `errors` |
| `isValid` | `ComputedRef<boolean>` | `true` when all validated fields are null (valid) or untouched |
| `isValidating` | `Ref<boolean>` | `true` while an async validator is running |
| `isSubmitted` | `Ref<boolean>` | `true` after the first `validate()`/`handleSubmit()` call |
| `isSubmitting` | `Ref<boolean>` | `true` while `handleSubmit()` is executing |
| `submitCount` | `Ref<number>` | Number of times `validate()`/`handleSubmit()` has been called |
| `touchedFields` | `ShallowRef<Set<keyof T>>` | Fields the user has blurred at least once |
| `dirtyFields` | `ShallowRef<Set<keyof T>>` | Fields whose value differs from `initial` |
| `handleChange(field, value)` | `void` | Update a field value and trigger validation |
| `handleBlur(field)` | `void` | Mark a field as touched and trigger blur validation |
| `validate()` | `Promise<FormErrors<T>>` | Validate the entire form |
| `trigger(field?)` | `Promise<FormErrors<T>>` | Validate one field or the whole form |
| `reset(newInitial?)` | `void` | Reset form and errors to initial (or new) values |
| `handleSubmit(onSubmit)` | `(e?: Event) => Promise<void>` | Wraps a submit handler: validates first, calls handler only if valid |
| `setValues(values)` | `void` | Patch multiple field values and trigger validation |
| `setServerErrors(errors)` | `void` | Merge server-side errors into the error state |
| `clearErrors(field?)` | `void` | Clear one field's error or all errors |
| `getValues()` | `T` | Deep clone of the current form values |
| `fieldMeta(field)` | `Record<string, unknown> \| undefined` | Whatever was passed to `field`'s `.meta({...})` call on the schema, or `undefined` if it never called `.meta()` — lets a form UI auto-render a label/placeholder/widget without reaching into schema internals |
| `validateArrayItem(field, value, options?)` | `string[] \| null` | Validates one array element against `field`'s item schema in isolation (e.g. live feedback on an "add tag" input before it's pushed into the array), without re-running the whole array's own `.min()`/`.max()`/`.arrayUnique()` checks. Throws if `field` isn't a `vv.array()` field |
| `validateArrayItemAsync(field, value, options?)` | `Promise<string[] \| null>` | Async counterpart of `validateArrayItem()` for an item schema with async rules |

---

## Requirements

| Peer dependency | Minimum version |
|---|---|
| `vue` | `3.0.0` |
| `vali-valid` | `4.7.2` |

---

## Links

- [Documentation](https://vali-valid-docs.netlify.app/vue)
- [vali-valid core on npm](https://www.npmjs.com/package/vali-valid)
- [GitHub](https://github.com/UBF21/Vali-Valid-Vue)

---

## License

MIT
