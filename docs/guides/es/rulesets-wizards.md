# RuleSets para wizards multi-paso

Un chequeo `.refine()`/`.superRefine()` puede etiquetarse con un nombre de `ruleSet`. La opción
`ruleSets` de `useValiValid` restringe la validación a los chequeos cuya etiqueta esté en esa
lista — los chequeos **sin** etiqueta siempre corren, sin importar `ruleSets`.

```ts
import { vv } from 'vali-valid';

const wizardSchema = vv.object({
  email: vv.string().required().email(), // sin etiqueta — siempre corre
  otp: vv.string().refine((v) => v.length === 6, 'Ingresá el código de 6 dígitos', { ruleSet: 'step2' }),
  cardNumber: vv.string().refine((v) => /^\d{16}$/.test(v), 'Número de tarjeta inválido', { ruleSet: 'step3' }),
});
```

## Un wizard completo de 3 pasos

```vue
<script setup lang="ts">
import { ref, computed } from 'vue';
import { useValiValid } from 'vali-valid-vue';
import { vv } from 'vali-valid';

const schema = vv.object({
  email: vv.string().required().email(),
  otp: vv.string().refine((v) => v.length === 6, 'Ingresá el código de 6 dígitos', { ruleSet: 'step2' }),
  cardNumber: vv.string().refine((v) => /^\d{16}$/.test(v), 'Número de tarjeta inválido', { ruleSet: 'step3' }),
});

const step = ref<1 | 2 | 3>(1);
const stepRuleSets = computed(() => {
  if (step.value === 1) return ['step1'];
  if (step.value === 2) return ['step1', 'step2'];
  return ['step1', 'step2', 'step3'];
});

// Ver la salvedad más abajo — `ruleSets` se lee una sola vez, al momento de construcción.
const { form, errors, handleChange, trigger } = useValiValid({
  schema,
  initial: { email: '', otp: '', cardNumber: '' },
  ruleSets: stepRuleSets.value,
});

async function next() {
  // Validar solo el campo relevante al paso ACTUAL antes de avanzar.
  const fieldForStep = step.value === 1 ? 'email' : step.value === 2 ? 'otp' : 'cardNumber';
  const result = await trigger(fieldForStep);
  if (result[fieldForStep]) return; // todavía tiene errores — no avanzar
  step.value = (step.value + 1) as 1 | 2 | 3;
}
</script>
```

## La salvedad de "solo al momento de construcción"

`ruleSets` (como cualquier otra opción de `useValiValid`) se lee **una sola vez**, cuando se llama
al composable — no se observa reactivamente. Reasignar `stepRuleSets.value` después de que el
composable ya fue creado NO cambia qué chequeos corren; el orquestador ya se construyó con el
array `ruleSets` que recibió al momento de construcción.

Dos formas correctas de manejar el cambio de paso:

**Opción A — una sola llamada a `useValiValid`, sin restricción por paso.** Si tus pasos no
necesitan en verdad rule sets mutuamente excluyentes (la mayoría de los wizards no lo necesitan —
las reglas de un paso posterior simplemente no aplican todavía porque el usuario no llegó a esos
campos), omití `ruleSets` por completo y simplemente llamá a `trigger(fieldForCurrentStep)` en
cada click de "Siguiente", como en el ejemplo de arriba. Es la opción más simple y funciona para
la gran mayoría de los wizards.

**Opción B — recrear el composable por paso**, si de verdad necesitás distintos rule sets activos
en distintos momentos (p. ej. las reglas del paso 2 NO deben correr ni en segundo plano mientras
estás en el paso 1). Forzá a Vue a re-ejecutar `useValiValid` keyeando el elemento raíz del wizard
(o el componente que lo llama) con `step`:

```vue
<WizardStep :key="step" :step="step" />
```

Cada remount crea una instancia nueva del composable con el `ruleSets` del paso actual. Perdés el
estado en memoria entre remounts salvo que lo persistas vos mismo (p. ej. subir los valores de
`form` a un padre, o pasarlos vía `initial` en el remount).

Para la mayoría de los wizards, la Opción A es la elección más perezosa y correcta — recurrí a la
Opción B solo cuando los rule sets de verdad no deben superponerse.
