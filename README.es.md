# vali-valid-vue

Composable de Vue 3 para [vali-valid](https://www.npmjs.com/package/vali-valid) v4 — validación de
formularios schema-first (una API al estilo Zod), conectada al sistema de reactividad de Vue para
que obtengas un formulario `reactive`, un mapa de errores `reactive` y flags de estado
`ref`/`computed` sin escribir el pegamento vos mismo.

[![npm](https://img.shields.io/npm/v/vali-valid-vue)](https://www.npmjs.com/package/vali-valid-vue)
[![license](https://img.shields.io/npm/l/vali-valid-vue)](LICENSE)

[🇬🇧 English](./README.md) | 🇪🇸 Español

---

## Por qué este adaptador

*Podrías* conectar `vali-valid` a un formulario a mano con un par de `ref`s y un `watch`. Este
adaptador existe porque esa versión hecha a mano acumula bugs silenciosos en cuanto el formulario
tiene validadores async, un botón de submit, o más de un campo que observa a otro:

- **Un chequeo async lento no puede pisar a uno más rápido.** Toda validación async (debounce en
  cambio, `trigger()` o un `validate()` completo) lleva un sello de "epoch". Si un resultado más
  nuevo para el mismo campo — o un reset de todo el formulario — llega primero, el resultado viejo
  se descarta en vez de sobreescribir estado bueno con estado obsoleto. Escribir esto a mano
  correctamente es fácil de arruinar y fácil de no notar hasta producción.
- **Un solo callback `onFieldResult` actualiza `errors` y `warnings` juntos, desde el mismo
  parse.** Nunca pueden desincronizarse entre sí.
- **`isValidating`, `isSubmitting`, `touchedFields`, `dirtyFields`** se rastrean con la semántica
  real que necesita un formulario (p. ej. `isValidating` solo vuelve a `false` cuando *todas* las
  llamadas debounce/async en vuelo de *todos* los campos terminaron, no solo la primera).
- **RuleSets** permiten que un wizard de varios pasos reutilice un solo schema y corra solo las
  reglas del paso actual — sin schemas duplicados, sin llevar la cuenta a mano de "qué reglas
  aplican ahora".
- **Reglas con severidad** (`'warning'`/`'info'`) llenan un objeto `warnings` separado en vez de
  bloquear el submit, sin cableado extra de tu parte.

## Instalación

```bash
npm install vali-valid-vue vali-valid
```

> **Solo Vue 3 / Composition API.** `useValiValid` es un composable — no funciona con la Options
> API ni con Vue 2.
>
> **Peer dependencies:** `vue >= 3.0.0` y `vali-valid >= 4.7.2`. `vali-valid` es una peer
> dependency, no viene incluida — instalá ambas.

> **Breaking change vs. 1.x:** esta versión apunta a la API schema-first de `vali-valid` v4
> (`vv.object({...})`), no a la API v3 de array de reglas (`validations: [...]`,
> `rule().build()`). Ya no hay sanitización automática de valores por campo (`form` — un proxy
> `reactive()` — siempre guarda valores crudos), y la mutación dinámica de reglas
> (`addFieldValidation`/`removeFieldValidation`/`setFieldValidations`/`clearFieldValidations`)
> desapareció — usá `.when()` en el schema para validación condicional.

## Inicio rápido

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

Eso es un formulario de login completo y funcional: sin `watch` que conectar a mano, sin debounce
manual, sin llevar la cuenta a mano de "¿esto sigue siendo válido?".

## Features

### RuleSets para wizards

Restringí un paso a solo las reglas etiquetadas con su `ruleSet` — las reglas sin etiqueta siempre
corren:

```ts
const schema = vv.object({
  email: vv.string().required().email(),
  otp: vv.string().refine((v) => v.length === 6, 'Ingresá el código de 6 dígitos', { ruleSet: 'step2' }),
});

const { errors } = useValiValid({
  schema, initial: { email: '', otp: '' },
  ruleSets: ['step1'], // la regla de otp etiquetada como step2 se omite en esta instancia
});
```

`ruleSets` se lee una sola vez, al momento de construcción — ver
[rulesets-wizards.md](docs/guides/es/rulesets-wizards.md) para manejar correctamente el cambio de
paso.

### Warnings junto a los errores

Una regla etiquetada `{ severity: 'warning' }` (o `'info'`) nunca bloquea el submit — su mensaje
va a `warnings`, no a `errors`:

```ts
const schema = vv.object({
  username: vv.string().refine((v) => !v.includes('_'), 'Los guiones bajos están deprecados', { severity: 'warning' }),
});

const { errors, warnings, handleChange } = useValiValid({ schema, initial: { username: '' } });

handleChange('username', 'foo_bar');
// errors.username === null — no bloquea el submit
// warnings.username === ['Los guiones bajos están deprecados']
```

### Validación async que no puede quedar obsoleta

```ts
const registerSchema = vv.object({
  username: vv.string().required().refine(
    async (value) => (await fetch(`/api/users/check?username=${value}`).then((r) => r.json())).available,
    'Ese nombre de usuario ya está en uso.'
  ),
});

const { isValidating, handleChange } = useValiValid({
  schema: registerSchema,
  initial: { username: '' },
  debounceMs: 400, // una request por pausa al tipear, no por tecla
});
```

Toda validación async en vuelo lleva un sello de epoch — ver
[async-validation.md](docs/guides/es/async-validation.md).

### Validación en vivo de items de array

Validá un item contra el schema de item de un campo array antes de empujarlo al array (p. ej. un
input de "agregar tag"), sin volver a correr las reglas propias del array
(`.min()`/`.max()`/`.arrayUnique()`):

```ts
const { validateArrayItem } = useValiValid({
  schema: vv.object({ tags: vv.array(vv.string().minLength(2)) }),
  initial: { tags: [] },
});

const tagErrors = validateArrayItem('tags', 'a'); // ['String must be at least 2 characters']
```

## Documentación

- Guías: [English](docs/guides/en/) · [Español](docs/guides/es/)
- Referencia de API: [English](docs/api/en/) · [Español](docs/api/es/)
- [vali-valid core en npm](https://www.npmjs.com/package/vali-valid)
- [GitHub](https://github.com/UBF21/Vali-Valid-Vue)

## Contribuir

Issues y PRs son bienvenidos en
[github.com/UBF21/Vali-Valid-Vue](https://github.com/UBF21/Vali-Valid-Vue).

## Licencia

MIT
