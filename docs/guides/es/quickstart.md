# Inicio rápido

## Instalar

```bash
npm install vali-valid-vue vali-valid
```

`vali-valid` es una peer dependency — instalá ambas. Requisitos: `vue >= 3.0.0`,
`vali-valid >= 4.7.2`. `useValiValid` es un composable de la Composition API; necesita
`<script setup>` (o una función `setup()` explícita) — no funciona con la Options API.

## Tu primer formulario

Definí un schema con `vv.object({...})`, pasalo a `useValiValid()` junto con los valores
`initial`, y conectá `form`/`errors`/`handleChange`/`handleSubmit` en tu template:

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
  // `values` es un clon profundo de `form` tomado al momento del submit, ya validado.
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

### Qué está pasando

- `form` es un proxy `reactive()` — leelo directo en tu template, mutá sus campos a través de
  `handleChange()` (no reasignes `form` en sí).
- `handleChange(field, value)` actualiza el valor Y corre la validación de ese campo (salvo que
  uses `validateOnBlur`/`validateOnSubmit` — ver abajo).
- `errors.<field>` es `undefined` antes de que el campo se valide alguna vez, `null` cuando es
  válido, o un `string[]` de mensajes mientras es inválido.
- `handleSubmit(onSubmit)` devuelve un event handler: llama a `preventDefault()`, corre la
  validación completa del formulario, y solo llama a tu callback `onSubmit` si el formulario es
  válido. También evita que un doble click rápido dispare `onSubmit` dos veces (`isSubmitting`).

### Validar en blur o solo después del primer submit

Por defecto cada `handleChange()` valida inmediatamente. Para una UX menos "agresiva":

```ts
const { form, errors, handleBlur, handleChange } = useValiValid({
  schema: loginSchema,
  initial: { email: '', password: '' },
  validateOnBlur: true, // validar cuando el campo pierde el foco, no en cada tecla
});
```

```html
<input
  :value="form.email"
  @input="handleChange('email', ($event.target as HTMLInputElement).value)"
  @blur="handleBlur('email')"
/>
```

O esperar hasta que el usuario intentó enviar el formulario una vez:

```ts
const { form, errors, handleChange, handleSubmit } = useValiValid({
  schema: loginSchema,
  initial: { email: '', password: '' },
  validateOnSubmit: true, // sin validación por tecla hasta el primer intento de submit
});
```

Siguiente: [async-validation.md](./async-validation.md) para chequeos del lado del servidor como
"¿este username ya está tomado?".
