# `useValiValid()`

```ts
function useValiValid<S extends Shape>(
  options: UseValiValidOptions<S>
): UseValiValidReturn<ObjectSchema<S>['_output']>
```

Un composable de Vue 3. Llamalo dentro de `<script setup>` o del `setup()` de un componente —
registra hooks `onMounted`/`onUnmounted`, así que debe ejecutarse durante el setup del componente,
no dentro de un event handler ni de una función utilitaria cualquiera.

## Opciones (`UseValiValidOptions<S>`)

| Opción | Tipo | Default | Descripción |
|---|---|---|---|
| `schema` | `ObjectSchema<S>` | requerido | El schema del formulario, construido con `vv.object({...})`. |
| `initial` | `ObjectSchema<S>['_output']` | requerido | Valores iniciales del formulario — se guardan y comparan tal cual, sin sanitización/coerción automática. |
| `validateOnBlur` | `boolean` | `false` | Validar un campo cuando pierde el foco (`handleBlur`), en vez de en cada `handleChange`. |
| `validateOnSubmit` | `boolean` | `false` | Suprime la validación por cambio/blur hasta la primera llamada a `validate()`/`handleSubmit()`; después, valida normalmente. |
| `debounceMs` | `number` | `0` | Delay de debounce (ms) aplicado a campos con una regla async al validarse vía `handleChange`/`handleBlur`. Los campos sin regla async validan sincrónicamente sin importar este valor. |
| `criteriaMode` | `ParseOptions['criteriaMode']` (`'all' \| 'firstError'`) | `'all'` | `'all'` devuelve el mensaje de cada regla que falló por campo; `'firstError'` se detiene en la primera regla que falla. |
| `locale` | `string` | el locale global del paquete core | Override de locale por instancia (p. ej. `'en'`, `'es'`, `'pt'`, `'fr'`, `'de'`) para los mensajes de error integrados. Se lee una sola vez al construir — no reacciona a cambios posteriores; creá una nueva instancia (p. ej. keyeando el componente) para cambiarlo. |
| `validateOnMount` | `boolean` | `false` | Corre un `validate()` completo cuando el componente se monta. Los errores que lance esa llamada se capturan internamente y se logean con `console.error('[vali-valid-vue] validateOnMount failed:', e)` — no se propagan al llamador. |
| `asyncTimeout` | `number` | `10000` | Timeout (ms) para validadores async. Un validador que no resuelve a tiempo se trata como fallido (el error/warning del campo se deja igual, no se limpia). |
| `ruleSets` | `string[]` | `undefined` (corren todos los chequeos) | Restringe la validación a los chequeos `.refine()`/`.superRefine()` cuya etiqueta `ruleSet` esté en esta lista. Los chequeos sin etiqueta `ruleSet` siempre corren. Se lee una sola vez al construir — ver la [guía de RuleSets](../../guides/es/rulesets-wizards.md) para manejar cambios. |

Todas las opciones excepto `schema`/`initial` se leen una sola vez cuando se llama a
`useValiValid()`; ninguna se observa reactivamente después.

## Valor de retorno (`UseValiValidReturn<T>`)

`T` es `ObjectSchema<S>['_output']` — el tipo de salida inferido del schema. `form` y `errors` son
proxies `reactive()` (mutá sus campos directamente; nunca reasignes `form`/`errors` en sí). Todo
lo demás es un `ref`, `computed` o `shallowRef` normal de Vue — todos se pueden usar directamente
en el `<template>` o desreferenciar (`.value`) en `<script setup>`.

| Propiedad / Método | Tipo | Descripción |
|---|---|---|
| `form` | `T` | Proxy reactivo de los valores actuales del formulario. |
| `errors` | `FormErrors<T>` | `{ [K in keyof T]?: string[] \| null }`. `undefined` = el campo nunca se validó; `null` = válido; `string[]` = uno o más mensajes de error. |
| `warnings` | `FormWarnings<T>` | `{ [K in keyof T]?: string[] }`. Mensajes no bloqueantes (severidad `'warning'`/`'info'`), siempre `string[]` (array vacío cuando no hay ninguno) — reportados desde la misma llamada de parse que `errors`, nunca mezclados con él. |
| `isValid` | `ComputedRef<boolean>` | `true` cuando cada entrada de `errors` es `null`/`undefined`/un array vacío — es decir, ningún campo tiene actualmente un error bloqueante (los campos no tocados cuentan como válidos). |
| `isValidating` | `Ref<boolean>` | `true` mientras cualquier campo tenga un timer de debounce pendiente o un validador async en vuelo. Vuelve a `false` solo cuando el trabajo async de todos los campos terminó. |
| `isSubmitted` | `Ref<boolean>` | `true` después de la primera llamada a `validate()` o al handler devuelto por `handleSubmit()`. `reset()` lo vuelve a `false`. |
| `isSubmitting` | `Ref<boolean>` | `true` mientras se ejecuta el handler devuelto por `handleSubmit()`. Se usa internamente para ignorar un segundo intento de submit superpuesto. |
| `submitCount` | `Ref<number>` | Cantidad de veces que corrió `validate()`/el handler de `handleSubmit()`. `reset()` lo vuelve a `0`. |
| `touchedFields` | `ShallowRef<Set<keyof T>>` | Campos que perdieron el foco al menos una vez (vía `handleBlur`). `reset()` lo limpia. |
| `dirtyFields` | `ShallowRef<Set<keyof T>>` | Campos cuyo valor actual difiere del baseline (`initial`, o lo último que fijó `reset(newInitial)`), por **igualdad de referencia**, no igualdad profunda — asignar un objeto/array/Date distinto pero profundamente igual igual marca el campo como dirty. `reset()` lo limpia. |
| `handleChange<K>(field: K, value: T[K])` | `void` | Fija `form[field] = value`, lo marca dirty, y (salvo que `validateOnBlur`/`validateOnSubmit` antes del primer submit indique omitirlo) valida ese campo y revalida cualquier campo watcher dependiente vía `.when()`. |
| `handleBlur(field)` | `void` | Marca el campo como touched, y — si `validateOnBlur` está activo, o `validateOnSubmit` está activo y el formulario ya se envió una vez — lo valida. |
| `validate()` | `Promise<FormErrors<T>>` | Valida todos los campos. Resuelve con el mapa de errores completo. Una llamada posterior a `validate()`/`reset()` lo reemplaza (su resultado se descarta si otra llega primero — ver la guía de validación async). |
| `reset(newInitial?)` | `void` | Resetea `form` a `initial` (combinado con `newInitial` si se da), limpia `errors`/`warnings`, limpia `touchedFields`/`dirtyFields`, resetea el estado de envío (`isSubmitted`/`isSubmitting`/`submitCount`), y cancela cualquier validación async en vuelo. |
| `handleSubmit(onSubmit)` | `(e?: Event) => Promise<void>` | Devuelve un event handler. Al llamarlo: invoca `e?.preventDefault?.()`, ignora la llamada si ya hay un submit en curso, toma una foto de `form` (clon profundo, tomado antes de validar para que `onSubmit` nunca vea valores editados durante el await), corre `validate()`, y llama a `onSubmit(snapshot)` solo si el resultado es válido. |
| `setServerErrors(serverErrors)` | `void` | Mezcla un `FormErrors<T>` parcial directamente en `errors` — p. ej. para errores devueltos por una respuesta de API tras el envío. No se limpia automáticamente al seguir tipeando. |
| `setValues(values)` | `void` | Parchea varios campos (`Object.assign`), marca cada uno como dirty, y — salvo que la validación esté actualmente suprimida — valida cada campo parcheado. |
| `trigger(field?)` | `Promise<FormErrors<T>>` | Con un `field`: revalida solo ese campo (cancelando primero cualquier trabajo async propio pendiente) y devuelve el mapa `errors` completo actual. Si el resultado del campo llega obsoleto (una llamada más nueva para el mismo campo, o un `validate()`/`reset()` de todo el formulario, lo reemplazó) o el validador fue rechazado/hizo timeout, el error/warning *existente* del campo se deja intacto. Sin `field`: equivalente a `validate()`. |
| `clearErrors(field?)` | `void` | Con un `field`: fija `errors[field] = null`. Sin él: limpia todas las claves de `errors`. No toca `warnings`. |
| `getValues()` | `T` | Devuelve un clon profundo del `form` actual. |
| `fieldMeta(field)` | `Record<string, unknown> \| undefined` | Lo que se haya pasado a la llamada `.meta({...})` de ese campo en el schema, o `undefined` si nunca se llamó `.meta()` para él. No es reactivo — lee metadata estática del schema, no estado del formulario. |
| `validateArrayItem(field, value, options?)` | `string[] \| null` | Valida `value` contra el schema de item de `field` de forma aislada — no vuelve a correr las reglas propias del array (`.min()`/`.max()`/`.arrayUnique()`). `options` usa por defecto el propio `{ criteriaMode, locale, ruleSets }` de la instancia si se omite. **Lanza una excepción** si `field` no fue declarado con `vv.array(...)`. |
| `validateArrayItemAsync(field, value, options?)` | `Promise<string[] \| null>` | Contraparte async de `validateArrayItem()`, para un schema de item con sus propias reglas async. Mismo comportamiento de defaults/excepciones. |

## Ciclo de vida

- **Al montar**: si `validateOnMount` es `true`, corre `validate()`. Cualquier rechazo se captura
  y logea (`console.error`), no se vuelve a lanzar.
- **Al desmontar**: cancela toda validación async en vuelo/pendiente e invalida su sentinel de
  epoch, así ninguna promesa que llegue tarde puede escribir sobre el estado del componente
  después de que ya no existe.

## Relacionado

- [Inicio rápido](../../guides/es/quickstart.md)
- [Validación async](../../guides/es/async-validation.md)
- [RuleSets para wizards](../../guides/es/rulesets-wizards.md)
- [Warnings](../../guides/es/warnings.md)
- [Campos array](../../guides/es/array-fields.md)
