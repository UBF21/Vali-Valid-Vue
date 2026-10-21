# vali-valid-vue — rewrite para vali-valid v4 (diseño)

**Fecha:** 2026-10-21
**Estado:** Aprobado por el usuario, listo para `writing-plans`.

## Contexto y objetivo

`vali-valid-vue` expone un único adaptador, `useValiValid` (`src/useValiValid.ts`, 422 líneas,
composable de Vue 3 usando `reactive`/`ref`/`computed`/`shallowRef`/`onMounted`/`onUnmounted`),
construido hoy sobre el motor v3 de `vali-valid` (`new ValiValid(configs)`, removido del entry
principal en v4). Mismo gap puramente de API mayor ya resuelto en `vali-valid-react` y
`vali-valid-svelte` — no hay bugs que arreglar, es un rewrite de superficie pública.

A diferencia de `vali-valid-svelte` (dos adaptadores, stores + runes), este repo tiene un solo
adaptador — la pregunta de "núcleo agnóstico compartido entre capas de reactividad" no aplica
acá. La forma correcta es un rewrite directo, organizado en composables internos por
responsabilidad desde el arranque (mismo split al que `vali-valid-react` llegó después de su
propia revisión — aplicarlo desde el principio evita la reestructuración a mitad de camino que
`vali-valid-svelte` tuvo que hacer cuando el gate de complejidad del repo bloqueó su versión de un
solo archivo).

Baseline: `node_modules` no instalado, 1 archivo de test (`src/__tests__/useValiValid.vue.test.ts`,
2061 líneas, API v3) a reescribir. Última versión publicada real: `1.0.2`. Sin ramas `release/*`
todavía (ya creada `release/2.0.0` para este trabajo).

## Decisiones cerradas

### 1. Arquitectura — composables internos por responsabilidad

- `src/internal/types.ts` — `Shape`, `FormErrors<T>`, `UseValiValidOptions<S>`,
  `UseValiValidReturn<T>` compartidos.
- `src/internal/helpers.ts` — `deepClone`, `computeIsValid`, `toFullErrors`, `isStaleEpoch`,
  `incrementInFlight`, `decrementInFlight`, `withTimeout` (funciones puras, idénticas en espíritu
  a las de `vali-valid-react`/`vali-valid-svelte`, sin ninguna dependencia de Vue).
- `src/internal/useFieldTracking.ts` — `touchedFields`/`dirtyFields` vía `shallowRef<Set<keyof T>>`
  (reemplazar la referencia completa del Set para disparar reactividad, mismo patrón que el código
  v3 actual ya usa — evita el conflicto `UnwrapRefSimple<keyof T>` que `reactive<Set>` tendría).
- `src/internal/useSubmissionLifecycle.ts` — `isSubmitted`/`isSubmitting`/`submitCount` vía `ref`.
- `src/internal/useAsyncFieldValidation.ts` — debounce + epoch/fieldEpoch (global para
  `validate()`/`reset()`, por-campo para invalidar un campo sin tocar los demás), `isValidating`
  vía `ref`.
- `src/internal/useValidationOrchestrator.ts` — conecta una instancia de `FormController` (de
  `vali-valid/form`) con lo anterior: `runFieldValidation`, `revalidateWatchers` (cascada a campos
  `.when()`-dependientes), `validateAll`, `triggerField`.
- `src/useValiValid.ts` (reescrito) — composable público: `form`/`errors` vía `reactive`, `isValid`
  vía `computed`, llama a `onMounted`/`onUnmounted` para `validateOnMount` y limpieza al desmontar
  (mismo patrón que el código v3 actual, que ya depende correctamente de un contexto de componente
  real — confirmado leyendo el test actual, que monta vía `@vue/test-utils`'s `mount()` +
  un helper `withSetup()`).

### 2. API pública — breaking changes (mismo patrón que React/Svelte)

- `initial` + `validations: FieldValidationConfig<T>[]` → `schema: ObjectSchema<S>` (`vv.object({...})`)
  + `initial`.
- Sin sanitización automática — `form` (`reactive`) guarda el valor raw pasado a
  `handleChange`/`setValues`.
- `addFieldValidation`/`removeFieldValidation`/`setFieldValidations`/`clearFieldValidations` se
  **eliminan** — usar `.when()` en el schema para campos condicionales.
- Se agregan `criteriaMode`/`locale` (forwardeados a `FormController`, soporte ya existente desde
  v4.3.0 del core) y `isSubmitting` (nuevo, paridad con React/Svelte v4).
- Resto de la superficie sin cambios de nombre/comportamiento: `handleChange`, `handleBlur`,
  `validate`, `reset`, `handleSubmit`, `setServerErrors`, `setValues`, `trigger`, `clearErrors`,
  `getValues`.

### 3. Testing

- Reutilizar el helper `withSetup()` ya presente en el test v3 actual (monta un componente Vue
  real vía `@vue/test-utils`'s `mount()`) — mismo mecanismo, API nueva.
- Suite de estrés "ghost project" nueva, análoga a la de `vali-valid-react`/`vali-valid-svelte`
  (13 campos tipo "Employee Onboarding", `.when()`, refine async, mass interactions), montada vía
  `withSetup()`.
- Gate de cobertura: ≥95% líneas/funciones/statements, ≥90% branches (mismo que React/Svelte).
- Revisión final con `typescript-reviewer` + `silent-failure-hunter` antes de mergear a `main`.

### 4. Versionado y branching

- `1.0.2` → `2.0.0` (major, breaking).
- Rama `release/2.0.0` (ya creada). Todo el trabajo ahí.
- Merge local (`--ff-only`) a `main` al terminar. **Nada se pushea a `origin`.**
- `release/2.0.0` se conserva (no se borra) — reservada para el futuro PR de publicación.
- `CHANGELOG.md` nuevo (no existe hoy), misma estructura Keep-a-Changelog que React/Svelte.
- `peerDependencies.vali-valid`: `>=4.3.0` (era `>=3.1.0`).
- `devDependencies.vali-valid`: `file:../Vali-Valid` durante desarrollo local; `docs/RELEASE_CHECKLIST.md`
  análogo a los de React/Svelte documenta el swap antes de publicar.

## Reglas de incorporación

- Ningún composable interno reimplementa su propia lógica de debounce/epoch — todo vive una sola
  vez en `useAsyncFieldValidation.ts`.
- Nada de esto requiere cambios en `vali-valid` (core) — `FormController` ya expone todo lo
  necesario desde v4.3.0.
