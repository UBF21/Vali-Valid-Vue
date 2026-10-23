# Array fields — live validation of a single item

For a dynamic list (tags, invitees, line items), you usually want to validate a NEW item as the
user types it into an "add" input — before it's pushed into the array — rather than only finding
out it's invalid after it's already in the list.

`validateArrayItem()` / `validateArrayItemAsync()` validate one value against a `vv.array()`
field's **item schema** in isolation. They do not re-run the array's own aggregate checks
(`.min()`, `.max()`, `.arrayUnique()`) — those only make sense once the item is actually in the
array.

## Sync item schema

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
  <button type="button" :disabled="!!draftError || !draft" @click="addTag">Add tag</button>

  <!-- Array-level errors (.min()/.arrayUnique()) show up here, under `tags` itself -->
  <p v-for="msg in (errors.tags || [])" :key="msg" style="color:red">{{ msg }}</p>
</template>
```

Note that `handleChange('tags', [...form.tags, draft.value])` replaces the whole array (so `.when()`
watchers and dirty-tracking see the change) — mutating `form.tags.push(...)` directly also works
for rendering (it's a `reactive()` array), but won't re-trigger the field's own validation or
dirty-tracking the same way `handleChange()` does.

## Async item schema

`validateArrayItemAsync()` is the async counterpart, for an item schema with its own `.refine(async ...)`:

```ts
const schema = vv.object({
  invitees: vv.array(
    vv.string().email().refine(
      async (email) => !(await api.isAlreadyInvited(email)),
      'Already invited.'
    )
  ),
});

const { validateArrayItemAsync } = useValiValid({ schema, initial: { invitees: [] as string[] } });

async function onDraftInput(value: string) {
  draftError.value = await validateArrayItemAsync('invitees', value);
}
```

## Passing custom `ParseOptions`

Both methods accept an optional third argument — if omitted, they fall back to the instance's own
`criteriaMode`/`locale`/`ruleSets`:

```ts
validateArrayItem('tags', value, { criteriaMode: 'firstError' });
```

## It throws if the field isn't an array

Calling either method with a field that wasn't declared with `vv.array(...)` on the schema throws
— this is a programming error (wrong field name, or the field is some other schema type), not a
validation failure, so it isn't swallowed into a `string[]` return value.
