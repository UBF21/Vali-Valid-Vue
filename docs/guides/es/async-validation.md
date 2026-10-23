# Validación async

Usá `.refine(async (value) => ...)` (o `.superRefine()`) en el campo de un schema para chequeos
que necesitan un round-trip de red — disponibilidad de username, email ya registrado, etc.

```vue
<script setup lang="ts">
import { useValiValid } from 'vali-valid-vue';
import { vv } from 'vali-valid';

const registerSchema = vv.object({
  username: vv.string().required().minLength(3).maxLength(20).refine(
    async (value) => {
      const res = await fetch(`/api/users/check?username=${value}`);
      const { available } = await res.json();
      return available; // true = válido, false = inválido
    },
    'Ese nombre de usuario ya está en uso.'
  ),
  email: vv.string().required().email(),
  password: vv.string().required().minLength(8),
});

const { form, errors, isValidating, handleChange, handleSubmit } = useValiValid({
  schema: registerSchema,
  initial: { username: '', email: '', password: '' },
  debounceMs: 400, // debounce de validadores async para evitar una request por tecla
});

const onSubmit = handleSubmit((values) => console.log('Submit:', values));
</script>

<template>
  <form @submit.prevent="onSubmit">
    <div>
      <input placeholder="Username" :value="form.username"
        @input="handleChange('username', ($event.target as HTMLInputElement).value)" />
      <span v-if="isValidating">Verificando…</span>
      <p v-for="msg in (errors.username || [])" :key="msg" style="color:red">{{ msg }}</p>
    </div>
    <!-- campos de email y password… -->
    <button type="submit">Registrarse</button>
  </form>
</template>
```

`debounceMs` solo retrasa los campos que realmente tienen una regla async — un campo puramente
sync (`email` arriba) sigue validándose de inmediato en cada `handleChange()`.

## Por qué los chequeos async superpuestos no pueden corromper tus errores

En cuanto un schema tiene *cualquier* regla async en algún lado, el `FormController` de
`vali-valid` exige que todo parse de ese schema pase por su camino async — así que la validación
de cada campo (incluso uno puramente sync) se programa y resuelve de forma asíncrona por debajo.
Eso abre la puerta a una carrera clásica: el usuario tipea `"a"`, la request para `"a"` es lenta;
un instante después tipea `"ab"`, y esa request vuelve rápido. Sin protección, la respuesta lenta
de `"a"` llega al final y sobreescribe el resultado correcto de `"ab"` con uno obsoleto.

`useValiValid` cierra esa puerta con dos contadores de epoch independientes:

- **Un epoch global**, que avanza con `validate()`/`handleSubmit()`/`reset()`. Si alguno de esos
  corre mientras un chequeo async de un campo específico todavía está pendiente, el resultado
  pendiente se descarta cuando llega — una validación de todo el formulario siempre gana sobre un
  chequeo de un solo campo que quedó rezagado.
- **Un epoch por campo**, que avanza cada vez que ESE campo específico se vuelve a validar (otra
  tecla, una llamada a `trigger()`, o un `cancelFieldAsync()`). Solo la llamada más reciente para
  un campo dado puede escribir su resultado; una llamada más vieja para el MISMO campo que resuelve
  después se descarta silenciosamente en vez de pisar a la más nueva.

Ambos chequeos ocurren justo antes de que el resultado se aplicaría a `errors`/`warnings`. Si
cualquiera de los dos epochs avanzó, el resultado se tira — ninguna escritura obsoleta llega jamás
al estado reactivo.

La misma protección cubre `trigger(field)` (re-ejecutar manualmente la validación de un campo, p.
ej. desde un botón "verificar disponibilidad"): si una validación más nueva para ese campo lo
reemplaza antes de que resuelva, el resultado de `trigger()` se trata igual que una promesa
rechazada/con timeout — el error/warning *existente* del campo se deja intacto en vez de limpiarse
o sobreescribirse con una suposición.

## Timeouts y requests fallidas

`asyncTimeout` (default `10000`ms) envuelve cada validador async — si no resuelve a tiempo, el
chequeo se trata como "no se completó", no como "el campo pasó". Ante un validador async que
lanza una excepción o hace timeout, se conserva el último estado de error conocido del campo tal
cual ("un tropiezo de red no marca el campo como válido silenciosamente").

```ts
const { } = useValiValid({
  schema: registerSchema,
  initial: { username: '', email: '', password: '' },
  asyncTimeout: 5000, // fallar más rápido para una UX más ágil en una conexión inestable
});
```

## `isValidating`

`isValidating` es `true` mientras *cualquier* campo tenga un timer de debounce pendiente o un
validador async en vuelo — no solo el campo en el que estás tipeando. Solo vuelve a `false` una
vez que el trabajo async de todos los campos terminó. Usalo para un indicador "verificando…" a
nivel formulario, o para deshabilitar el botón de submit mientras es `true` y evitar enviar contra
un estado de validación obsoleto.
