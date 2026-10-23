# Campos array — validación en vivo de un solo item

Para una lista dinámica (tags, invitados, líneas de un pedido), normalmente querés validar un
item NUEVO mientras el usuario lo tipea en un input de "agregar" — antes de empujarlo al array —
en vez de enterarte de que es inválido solo después de que ya está en la lista.

`validateArrayItem()` / `validateArrayItemAsync()` validan un valor contra el **schema de item**
de un campo `vv.array()` de forma aislada. No vuelven a correr las reglas agregadas propias del
array (`.min()`, `.max()`, `.arrayUnique()`) — esas solo tienen sentido una vez que el item ya
está dentro del array.

## Schema de item síncrono

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { useValiValid } from 'vali-valid-vue';
import { vv } from 'vali-valid';

const schema = vv.object({
  tags: vv.array(vv.string().minLength(2).maxLength(20)).min(1).arrayUnique(),
});

const { form, errors, validateArrayItem, handleChange } = useValiValid({
  schema,
  initial: { tags: [] as string[] },
});

const draft = ref('');
const draftError = ref<string[] | null>(null);

function onDraftInput(value: string) {
  draft.value = value;
  draftError.value = validateArrayItem('tags', value);
}

function addTag() {
  if (draftError.value) return;
  handleChange('tags', [...form.tags, draft.value]);
  draft.value = '';
  draftError.value = null;
}

function removeTag(index: number) {
  handleChange('tags', form.tags.filter((_, i) => i !== index));
}
</script>

<template>
  <ul>
    <li v-for="(tag, i) in form.tags" :key="tag">
      {{ tag }} <button type="button" @click="removeTag(i)">×</button>
    </li>
  </ul>

  <input :value="draft" @input="onDraftInput(($event.target as HTMLInputElement).value)" />
  <p v-for="msg in (draftError || [])" :key="msg" style="color:red">{{ msg }}</p>
  <button type="button" :disabled="!!draftError || !draft" @click="addTag">Agregar tag</button>

  <!-- Los errores a nivel array (.min()/.arrayUnique()) aparecen aquí, bajo `tags` mismo -->
  <p v-for="msg in (errors.tags || [])" :key="msg" style="color:red">{{ msg }}</p>
</template>
```

Notá que `handleChange('tags', [...form.tags, draft.value])` reemplaza el array completo (así los
watchers de `.when()` y el dirty-tracking ven el cambio) — mutar `form.tags.push(...)`
directamente también funciona para el render (es un array `reactive()`), pero no vuelve a
disparar la validación propia del campo ni el dirty-tracking de la misma forma que `handleChange()`.

## Schema de item asíncrono

`validateArrayItemAsync()` es la contraparte async, para un schema de item con su propio
`.refine(async ...)`:

```ts
const schema = vv.object({
  invitees: vv.array(
    vv.string().email().refine(
      async (email) => !(await api.isAlreadyInvited(email)),
      'Ya fue invitado.'
    )
  ),
});

const { validateArrayItemAsync } = useValiValid({ schema, initial: { invitees: [] as string[] } });

async function onDraftInput(value: string) {
  draftError.value = await validateArrayItemAsync('invitees', value);
}
```

## Pasar `ParseOptions` personalizadas

Ambos métodos aceptan un tercer argumento opcional — si se omite, usan por defecto el propio
`criteriaMode`/`locale`/`ruleSets` de la instancia:

```ts
validateArrayItem('tags', value, { criteriaMode: 'firstError' });
```

## Lanza una excepción si el campo no es un array

Llamar a cualquiera de los dos métodos con un campo que no fue declarado con `vv.array(...)` en
el schema lanza una excepción — es un error de programación (nombre de campo equivocado, o el
campo es de otro tipo de schema), no un fallo de validación, así que no se traga en un valor de
retorno `string[]`.
