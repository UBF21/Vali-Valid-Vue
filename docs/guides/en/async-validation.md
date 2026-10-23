# Async validation

Use `.refine(async (value) => ...)` (or `.superRefine()`) on a schema field for checks that need a
network round-trip — username availability, email-already-registered, etc.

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

`debounceMs` only delays fields that actually have an async rule — a plain sync field (`email`
above) is still validated immediately on every `handleChange()`.

## Why overlapping async checks can't corrupt your errors

Once a schema has *any* async rule anywhere, `vali-valid`'s `FormController` requires every parse
on that schema to go through its async path — so every field's validation (even a sync-only
field) is scheduled and settled asynchronously under the hood. That opens the door to a classic
race: the user types `"a"`, the request for `"a"` is slow; they type `"ab"` a moment later, and
that request comes back fast. Without protection, the slow `"a"` response arrives last and
overwrites the correct `"ab"` result with a stale one.

`useValiValid` closes that door with two independent epoch counters:

- **A global epoch**, bumped by `validate()`/`handleSubmit()`/`reset()`. If any of those run while
  a per-field async check is still pending, the pending result is discarded when it lands — a
  whole-form validation always wins over a leftover single-field check.
- **A per-field epoch**, bumped every time that specific field is validated again (another
  keystroke, a `trigger()` call, or a `cancelFieldAsync()`). Only the most recent call for a given
  field is allowed to write its result; an older call for the SAME field that resolves later is
  silently dropped instead of clobbering the newer one.

Both checks happen right before the result would be applied to `errors`/`warnings`. If either
epoch moved on, the result is thrown away — no stale write ever reaches the reactive state.

The same guard protects `trigger(field)` (manually re-running one field's validation, e.g. from a
"check availability" button): if a newer validation for that field supersedes it before it
resolves, `trigger()`'s result is treated the same as a rejected/timed-out promise — the field's
*existing* error/warning is left untouched rather than cleared or overwritten with a guess.

## Timeouts and failed requests

`asyncTimeout` (default `10000`ms) wraps every async validator — if it doesn't settle in time, the
check is treated as failed-to-complete, not as "the field passed." On an async validator that
throws or times out, the field's last known error state is kept as-is ("a network hiccup doesn't
silently mark the field valid").

```ts
const { } = useValiValid({
  schema: registerSchema,
  initial: { username: '', email: '', password: '' },
  asyncTimeout: 5000, // fail faster for a snappier UX on a flaky connection
});
```

## `isValidating`

`isValidating` is `true` while *any* field has a debounce timer pending or an async call in
flight — not just the field you're currently typing in. It only flips back to `false` once every
field's async work has settled. Use it for a form-level "checking…" indicator, or disable the
submit button while it's `true` to avoid submitting against stale validation state.
