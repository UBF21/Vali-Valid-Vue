# Quickstart

## Install

```bash
npm install vali-valid-vue vali-valid
```

`vali-valid` is a peer dependency — install both. Requirements: `vue >= 3.0.0`,
`vali-valid >= 4.7.2`. `useValiValid` is a Composition API composable; it needs `<script setup>`
(or an explicit `setup()` function) — it cannot be used with the Options API.

## Your first form

Define a schema with `vv.object({...})`, pass it to `useValiValid()` along with `initial` values,
and wire `form`/`errors`/`handleChange`/`handleSubmit` into your template:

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

const onSubmit = handleSubmit((values) => {
  // `values` is a deep clone of `form` taken at submit time, already validated.
  console.log('Submit:', values);
});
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

### What's happening

- `form` is a `reactive()` proxy — read it in your template directly, mutate its fields through
  `handleChange()` (don't reassign `form` itself).
- `handleChange(field, value)` updates the value AND runs that field's validation (unless you set
  `validateOnBlur`/`validateOnSubmit` — see below).
- `errors.<field>` is `undefined` before the field is ever validated, `null` once it's valid, or a
  `string[]` of messages while invalid.
- `handleSubmit(onSubmit)` returns an event handler: it calls `preventDefault()`, runs full-form
  validation, and only calls your `onSubmit` callback if the form is valid. It also guards against
  a fast double-click firing `onSubmit` twice (`isSubmitting`).

### Validating on blur or only after first submit

By default every `handleChange()` call validates immediately. For a less "aggressive" UX:

```ts
const { form, errors, handleBlur, handleChange } = useValiValid({
  schema: loginSchema,
  initial: { email: '', password: '' },
  validateOnBlur: true, // validate when the field loses focus, not on every keystroke
});
```

```html
<input
  :value="form.email"
  @input="handleChange('email', ($event.target as HTMLInputElement).value)"
  @blur="handleBlur('email')"
/>
```

Or wait until the user has attempted to submit once:

```ts
const { form, errors, handleChange, handleSubmit } = useValiValid({
  schema: loginSchema,
  initial: { email: '', password: '' },
  validateOnSubmit: true, // no per-keystroke validation until the first submit attempt
});
```

Next: [async-validation.md](./async-validation.md) for server-side checks like "is this username
taken".
