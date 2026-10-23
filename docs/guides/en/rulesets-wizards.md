# RuleSets for multi-step wizards

A `.refine()`/`.superRefine()` check can be tagged with a `ruleSet` name. The `ruleSets` option on
`useValiValid` restricts validation to checks whose tag is in that list — checks with **no** tag
always run, regardless of `ruleSets`.

```ts
import { vv } from 'vali-valid';

const wizardSchema = vv.object({
  email: vv.string().required().email(), // untagged — always runs
  otp: vv.string().refine((v) => v.length === 6, 'Enter the 6-digit code', { ruleSet: 'step2' }),
  cardNumber: vv.string().refine((v) => /^\d{16}$/.test(v), 'Invalid card number', { ruleSet: 'step3' }),
});
```

## A full 3-step wizard

```vue
<script setup lang="ts">
import { ref, computed } from 'vue';
import { useValiValid } from 'vali-valid-vue';
import { vv } from 'vali-valid';

const schema = vv.object({
  email: vv.string().required().email(),
  otp: vv.string().refine((v) => v.length === 6, 'Enter the 6-digit code', { ruleSet: 'step2' }),
  cardNumber: vv.string().refine((v) => /^\d{16}$/.test(v), 'Invalid card number', { ruleSet: 'step3' }),
});

const step = ref<1 | 2 | 3>(1);
const stepRuleSets = computed(() => {
  if (step.value === 1) return ['step1'];
  if (step.value === 2) return ['step1', 'step2'];
  return ['step1', 'step2', 'step3'];
});

// See the caveat below — `ruleSets` is read once, at construction time.
const { form, errors, handleChange, trigger } = useValiValid({
  schema,
  initial: { email: '', otp: '', cardNumber: '' },
  ruleSets: stepRuleSets.value,
});

async function next() {
  // Validate only the fields relevant to the CURRENT step before advancing.
  const fieldForStep = step.value === 1 ? 'email' : step.value === 2 ? 'otp' : 'cardNumber';
  const result = await trigger(fieldForStep);
  if (result[fieldForStep]) return; // still has errors — don't advance
  step.value = (step.value + 1) as 1 | 2 | 3;
}
</script>
```

## The construction-time-only caveat

`ruleSets` (like every other `useValiValid` option) is read **once**, when the composable is
called — it is not reactively watched. Reassigning `stepRuleSets.value` after the composable has
been created will NOT change which checks run; the orchestrator was already built against the
`ruleSets` array it got at construction time.

Two correct ways to handle step changes:

**Option A — one `useValiValid` call, no per-step restriction.** If your steps don't actually need
mutually-exclusive rule sets (most wizards don't — a later step's rules simply don't apply yet
because the user hasn't reached those fields), skip `ruleSets` entirely and just call
`trigger(fieldForCurrentStep)` on each "Next" click, like the example above. This is the simplest
option and works for the overwhelming majority of wizards.

**Option B — re-create the composable per step**, if you genuinely need different rule sets
active at different times (e.g. step 2's rules must NOT run even in the background while on step
1). Force Vue to re-run `useValiValid` by keying the wizard's root element (or the component that
calls it) on `step`:

```vue
<WizardStep :key="step" :step="step" />
```

Each remount creates a fresh composable instance with the current step's `ruleSets`. You lose
in-memory state across the remount unless you persist it yourself (e.g. lift `form` values to a
parent, or pass them in via `initial` on remount).

For most wizards, Option A is the lazier and correct choice — reach for Option B only when rule
sets genuinely must not overlap.
