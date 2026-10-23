# Warnings (non-blocking issues)

A `.refine()`/`.superRefine()` check tagged with `{ severity: 'warning' }` or
`{ severity: 'info' }` never blocks the form. Its message is reported on `warnings`, a separate
reactive object kept in sync with `errors` from the exact same parse call — never mixed into
`errors`, so a UI never has to filter warning text out of the blocking-error list.

```ts
import { vv } from 'vali-valid';

const schema = vv.object({
  username: vv.string().refine(
    (v) => !v.includes('_'),
    'Underscores are deprecated — consider a hyphen instead.',
    { severity: 'warning' }
  ),
});
```

```vue
<script setup lang="ts">
const { form, errors, warnings, handleChange, handleSubmit } = useValiValid({
  schema,
  initial: { username: '' },
});

const onSubmit = handleSubmit((values) => console.log('Submit:', values));
</script>

<template>
  <input :value="form.username" @input="handleChange('username', ($event.target as HTMLInputElement).value)" />

  <!-- Blocking — stops submission -->
  <p v-for="msg in (errors.username || [])" :key="msg" style="color:red">{{ msg }}</p>

  <!-- Non-blocking — informational only -->
  <p v-for="msg in (warnings.username || [])" :key="msg" style="color:orange">{{ msg }}</p>

  <button type="submit">Save</button>
</template>
```

## Shape of `warnings`

Unlike `errors.<field>` (`undefined` before first validation, `null` when valid, `string[]` when
invalid), `warnings.<field>` is **always `string[]`** — an empty array means "no warnings," never
`undefined` or `null`. You can render `warnings.username.length > 0` directly without an extra
`|| []` guard, though the examples here keep it for consistency with `errors`.

## Submitting with warnings only

`isValid` and `handleSubmit()`'s validity check both look only at `errors`. A field with an active
warning but no error is valid — `handleSubmit()` will call your `onSubmit` callback normally. Use
`warnings` purely for UI (a yellow hint, a toast, a "did you mean…"), not as a submission gate.

If you want to block submission on a warning-level issue in a specific case (e.g. "confirm you
really want to submit with this warning"), check `warnings` yourself inside your `onSubmit`
callback — `useValiValid` won't do that for you, by design:

```ts
const onSubmit = handleSubmit(async (values) => {
  if (warnings.username?.length && !confirm('Submit anyway?')) return;
  await api.save(values);
});
```
