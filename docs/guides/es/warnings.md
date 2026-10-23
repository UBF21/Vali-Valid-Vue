# Warnings (problemas no bloqueantes)

Un chequeo `.refine()`/`.superRefine()` etiquetado con `{ severity: 'warning' }` o
`{ severity: 'info' }` nunca bloquea el formulario. Su mensaje se reporta en `warnings`, un objeto
reactivo separado que se mantiene sincronizado con `errors` desde la misma llamada de parse —
nunca se mezcla con `errors`, así que una UI nunca tiene que filtrar texto de warning de la lista
de errores bloqueantes.

```ts
import { vv } from 'vali-valid';

const schema = vv.object({
  username: vv.string().refine(
    (v) => !v.includes('_'),
    'Los guiones bajos están deprecados — considerá usar un guión.',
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

  <!-- Bloqueante — detiene el submit -->
  <p v-for="msg in (errors.username || [])" :key="msg" style="color:red">{{ msg }}</p>

  <!-- No bloqueante — solo informativo -->
  <p v-for="msg in (warnings.username || [])" :key="msg" style="color:orange">{{ msg }}</p>

  <button type="submit">Guardar</button>
</template>
```

## Forma de `warnings`

A diferencia de `errors.<field>` (`undefined` antes de la primera validación, `null` cuando es
válido, `string[]` cuando es inválido), `warnings.<field>` es **siempre `string[]`** — un array
vacío significa "sin warnings", nunca `undefined` ni `null`. Podés renderizar
`warnings.username.length > 0` directamente sin un `|| []` extra, aunque los ejemplos acá lo
mantienen por consistencia con `errors`.

## Enviar el formulario con solo warnings

Tanto `isValid` como el chequeo de validez de `handleSubmit()` miran únicamente `errors`. Un campo
con un warning activo pero sin error es válido — `handleSubmit()` va a llamar a tu callback
`onSubmit` normalmente. Usá `warnings` solo para UI (un hint amarillo, un toast, un "¿quisiste
decir…"), no como un gate de envío.

Si querés bloquear el envío ante un problema de nivel warning en un caso específico (p. ej.
"confirmá que realmente querés enviar con este warning"), chequeá `warnings` vos mismo dentro de
tu callback `onSubmit` — `useValiValid` no lo hace por vos, a propósito:

```ts
const onSubmit = handleSubmit(async (values) => {
  if (warnings.username?.length && !confirm('¿Enviar igual?')) return;
  await api.save(values);
});
```
