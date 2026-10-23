import { describe, it, expect, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { vv } from 'vali-valid';
import { useValiValid } from '../useValiValid';

function withSetup<T>(composable: () => T): { result: T; unmount: () => void } {
    let result!: T;
    const wrapper = mount(
        defineComponent({
            setup() {
                result = composable();
                return () => h('div');
            },
        })
    );
    return { result, unmount: () => wrapper.unmount() };
}

const loginSchema = vv.object({
    email: vv.string().required().email(),
    name: vv.string().required().minLength(3),
});

const crossFieldSchema = vv.object({
    country: vv.string().required(),
    state: vv.string().when('country', { is: 'US', then: vv.string().required() }),
});

function asyncEmailSchema(takenEmails: string[], delayMs = 5) {
    return vv.object({
        email: vv.string().required().email().refine(async (v) => {
            await new Promise((r) => setTimeout(r, delayMs));
            return !takenEmails.includes(v);
        }, 'Email already taken'),
    });
}

describe('useValiValid', () => {
    it('initializes with empty errors and isValid true', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        expect(result.errors).toEqual({});
        expect(result.isValid.value).toBe(true);
    });

    it('handleChange updates form, stores the raw value as-is (no sanitization)', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        result.handleChange('email', '  spaced@test.com  ');
        expect(result.form.email).toBe('  spaced@test.com  ');
    });

    it('handleChange runs sync validation and updates isValid reactively', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        result.handleChange('email', 'bad');
        expect(result.errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
        expect(result.isValid.value).toBe(false);
    });

    it('handleBlur marks a field touched and validates only when validateOnBlur is set', () => {
        const { result } = withSetup(() => useValiValid({
            schema: loginSchema, initial: { email: '', name: '' }, validateOnBlur: true,
        }));
        result.handleBlur('email');
        expect(result.touchedFields.value.has('email')).toBe(true);
        expect(result.errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('handleChange skips validation when validateOnSubmit is set and the form has not been submitted yet', () => {
        const { result } = withSetup(() => useValiValid({
            schema: loginSchema, initial: { email: '', name: '' }, validateOnSubmit: true,
        }));
        result.handleChange('email', 'bad');
        expect(result.errors.email).toBeUndefined();
    });

    it('handleBlur validates when validateOnSubmit is set and the form was already submitted', async () => {
        const { result } = withSetup(() => useValiValid({
            schema: loginSchema, initial: { email: '', name: '' }, validateOnSubmit: true,
        }));
        await result.handleSubmit(() => {})(); // invalid form, but isSubmitted flips true regardless
        expect(result.isSubmitted.value).toBe(true);
        result.clearErrors();
        result.handleBlur('email');
        expect(result.errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('.when()-dependent watcher fields re-validate when the watched field changes', () => {
        const { result } = withSetup(() => useValiValid({
            schema: crossFieldSchema, initial: { country: '', state: '' },
        }));
        result.handleChange('state', '');
        expect(result.errors.state).toBeNull();
        result.handleChange('country', 'US');
        expect(result.errors.state).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('validate() resolves and commits full per-field errors', async () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        const errors = await result.validate();
        expect(errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
        expect(result.errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('debounced async validation sets isValidating and resolves to the async error', async () => {
        const { result } = withSetup(() => useValiValid({
            schema: asyncEmailSchema(['taken@test.com'], 10), initial: { email: '' }, debounceMs: 5,
        }));
        result.handleChange('email', 'taken@test.com');
        expect(result.isValidating.value).toBe(true);
        await new Promise((r) => setTimeout(r, 40));
        expect(result.errors.email).toEqual(['Email already taken']);
        expect(result.isValidating.value).toBe(false);
    });

    it('editing field A does not invalidate field B\'s own in-flight async validation', async () => {
        const schema = vv.object({
            a: vv.string().refine(async (v) => { await new Promise((r) => setTimeout(r, 30)); return v !== 'bad'; }, 'bad a'),
            b: vv.string().refine(async (v) => { await new Promise((r) => setTimeout(r, 30)); return v !== 'bad'; }, 'bad b'),
        });
        const { result } = withSetup(() => useValiValid({ schema, initial: { a: '', b: '' }, debounceMs: 0 }));
        result.handleChange('a', 'bad');
        await new Promise((r) => setTimeout(r, 5));
        result.handleChange('b', 'bad');
        await new Promise((r) => setTimeout(r, 90));
        expect(result.errors.a).toEqual(['bad a']);
        expect(result.errors.b).toEqual(['bad b']);
    });

    it('reset() restores initial values, clears errors, and invalidates in-flight async work', async () => {
        const { result } = withSetup(() => useValiValid({
            schema: asyncEmailSchema(['taken@test.com'], 30), initial: { email: '' }, debounceMs: 0,
        }));
        result.handleChange('email', 'taken@test.com');
        result.reset();
        await new Promise((r) => setTimeout(r, 60));
        expect(result.form.email).toBe('');
        expect(result.errors.email).toBeUndefined();
        expect(result.isValidating.value).toBe(false);
    });

    it('reset(newInitial) merges over the original initial, not a previously mutated snapshot', () => {
        const { result } = withSetup(() => useValiValid({
            schema: loginSchema, initial: { email: 'a@a.com', name: 'abc' },
        }));
        result.handleChange('email', 'mutated@test.com');
        result.reset({ name: 'xyz' });
        expect(result.form).toEqual({ email: 'a@a.com', name: 'xyz' });
    });

    it('reset() removes a field that was patched onto the form but is absent from the restored initial', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: 'a@a.com', name: 'abc' } }));
        (result.form as Record<string, unknown>).extra = 'temp';
        expect('extra' in result.form).toBe(true);
        result.reset();
        expect('extra' in result.form).toBe(false);
    });

    it('handleSubmit calls preventDefault on the given event before validating', async () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: 'a@a.com', name: 'abc' } }));
        const preventDefault = vi.fn();
        await result.handleSubmit(() => {})({ preventDefault } as unknown as Event);
        expect(preventDefault).toHaveBeenCalledTimes(1);
    });

    it('handleSubmit ignores a second concurrent submit while the first is still in flight', async () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: 'a@a.com', name: 'abc' } }));
        const onSubmit = vi.fn(async () => { await new Promise((r) => setTimeout(r, 20)); });
        const first = result.handleSubmit(onSubmit)();
        const second = result.handleSubmit(onSubmit)(); // beginSubmit() returns false — guarded, not queued
        await Promise.all([first, second]);
        expect(onSubmit).toHaveBeenCalledTimes(1);
        expect(result.submitCount.value).toBe(1);
    });

    it('handleSubmit validates first and only calls onSubmit when valid, with the pre-validate snapshot', async () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: 'a@a.com', name: 'abc' } }));
        const onSubmit = vi.fn();
        await result.handleSubmit(onSubmit)();
        expect(onSubmit).toHaveBeenCalledWith({ email: 'a@a.com', name: 'abc' });
        expect(result.isSubmitted.value).toBe(true);
        expect(result.submitCount.value).toBe(1);
    });

    it('handleSubmit does not call onSubmit for an invalid form', async () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        const onSubmit = vi.fn();
        await result.handleSubmit(onSubmit)();
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it('setServerErrors merges into the errors object', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: 'a@a.com', name: 'abc' } }));
        result.setServerErrors({ email: ['taken'] });
        expect(result.errors.email).toEqual(['taken']);
    });

    it('setValues patches multiple fields and validates them', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        result.setValues({ email: 'x@x.com', name: 'abc' });
        expect(result.form).toEqual({ email: 'x@x.com', name: 'abc' });
        expect(result.isValid.value).toBe(true);
    });

    it('setValues skips validation when validateOnBlur is set', () => {
        const { result } = withSetup(() => useValiValid({
            schema: loginSchema, initial: { email: '', name: '' }, validateOnBlur: true,
        }));
        result.setValues({ email: 'bad' });
        expect(result.errors.email).toBeUndefined();
    });

    it('setValues skips validation when validateOnSubmit is set and the form has not been submitted yet', () => {
        const { result } = withSetup(() => useValiValid({
            schema: loginSchema, initial: { email: '', name: '' }, validateOnSubmit: true,
        }));
        result.setValues({ email: 'bad' });
        expect(result.errors.email).toBeUndefined();
    });

    it('trigger() with no field argument runs full-form validation', async () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        const errors = await result.trigger();
        expect(errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
        expect(result.errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('trigger(field) validates one field and leaves it untouched on rejection', async () => {
        const schema = vv.object({ email: vv.string().refine(async () => { throw new Error('db down'); }, 'unreachable') });
        const { result } = withSetup(() => useValiValid({ schema, initial: { email: 'x' } }));
        const errors = await result.trigger('email');
        expect(errors.email).toBeUndefined();
    });

    it('trigger(field) commits a resolved (non-rejected) error onto errors', async () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: 'bad', name: 'abc' } }));
        const errors = await result.trigger('email');
        expect(errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
        expect(result.errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('clearErrors() clears every field', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: 'bad', name: 'abc' } }));
        result.handleChange('email', 'bad');
        result.clearErrors();
        expect(result.errors).toEqual({});
    });

    it('clearErrors(field) clears only that field, leaving others intact', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: 'bad', name: 'ab' } }));
        result.handleChange('email', 'bad');
        result.handleChange('name', 'ab');
        result.clearErrors('email');
        expect(result.errors.email).toBeNull();
        expect(result.errors.name).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('getValues() returns a deep clone of the current form', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: 'a@a.com', name: 'abc' } }));
        const values = result.getValues();
        values.email = 'mutated';
        expect(result.form.email).toBe('a@a.com');
    });

    it('validateOnMount runs full validation once, on mount', async () => {
        const { result } = withSetup(() => useValiValid({
            schema: loginSchema, initial: { email: '', name: '' }, validateOnMount: true,
        }));
        await new Promise((r) => setTimeout(r, 10));
        expect(result.errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('validateOnMount does not produce an unhandled promise rejection when an async rule throws', async () => {
        // A custom async .refine() rule that rejects (e.g. a failed network call) must not leave
        // the floating `validate(ctx)` call in onMounted() as an unhandled rejection — it has to
        // be caught, even though the composable has no way to surface it to the caller. Vitest
        // fails the run on an unhandled rejection by default, so simply mounting and waiting
        // without throwing is the regression check; the console.error spy confirms the `.catch`
        // actually ran rather than the rejection vanishing some other way.
        const unhandled: unknown[] = [];
        const onUnhandledRejection = (e: unknown) => { unhandled.push(e); };
        globalThis.addEventListener?.('unhandledrejection', onUnhandledRejection as EventListener);
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const throwingSchema = vv.object({
                email: vv.string().refine(async () => { throw new Error('network down'); }, 'unreachable'),
            });
            withSetup(() => useValiValid({ schema: throwingSchema, initial: { email: 'x' }, validateOnMount: true }));
            await new Promise((r) => setTimeout(r, 20));
            expect(unhandled).toEqual([]);
            expect(consoleErrorSpy).toHaveBeenCalled();
        } finally {
            globalThis.removeEventListener?.('unhandledrejection', onUnhandledRejection as EventListener);
            consoleErrorSpy.mockRestore();
        }
    });

    it('fieldMeta() returns the data passed to .meta() on that field', () => {
        const schemaWithMeta = vv.object({
            email: vv.string().required().email().meta({ label: 'Email', widget: 'email' }),
            name: vv.string().required(),
        });
        const { result } = withSetup(() => useValiValid({ schema: schemaWithMeta, initial: { email: '', name: '' } }));
        expect(result.fieldMeta('email')).toEqual({ label: 'Email', widget: 'email' });
    });

    it('fieldMeta() returns undefined for a field with no .meta() call', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        expect(result.fieldMeta('name')).toBeUndefined();
    });

    it('validateArrayItem() validates one item without triggering the array\'s own .min() check', () => {
        const tagsSchema = vv.object({
            tags: vv.array(vv.string().minLength(2)).min(3),
        });
        const { result } = withSetup(() => useValiValid({ schema: tagsSchema, initial: { tags: [] } }));
        expect(result.validateArrayItem('tags', 'ok')).toBeNull();
        expect(result.validateArrayItem('tags', 'x')).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('validateArrayItemAsync() validates one item against an async item schema', async () => {
        const takenTags = ['taken'];
        const tagsSchema = vv.object({
            tags: vv.array(
                vv.string().refine(async (v) => {
                    await new Promise((r) => setTimeout(r, 5));
                    return !takenTags.includes(v);
                }, 'Tag already taken')
            ),
        });
        const { result } = withSetup(() => useValiValid({ schema: tagsSchema, initial: { tags: [] } }));
        await expect(result.validateArrayItemAsync('tags', 'free')).resolves.toBeNull();
        await expect(result.validateArrayItemAsync('tags', 'taken')).resolves.toEqual(['Tag already taken']);
    });

    it('validateArrayItem() throws when the field is not a vv.array() field', () => {
        const { result } = withSetup(() => useValiValid({ schema: loginSchema, initial: { email: '', name: '' } }));
        expect(() => result.validateArrayItem('email', 'x')).toThrow();
    });

    it('unmount invalidates in-flight async work and resets isValidating', async () => {
        const { result, unmount } = withSetup(() => useValiValid({
            schema: asyncEmailSchema(['taken@test.com'], 30), initial: { email: '' }, debounceMs: 0,
        }));
        result.handleChange('email', 'taken@test.com');
        unmount();
        await new Promise((r) => setTimeout(r, 50));
        expect(result.isValidating.value).toBe(false);
    });

    it('ruleSets restricts validation to the tagged subset — untagged checks always run', () => {
        const rulesetSchema = vv.object({
            code: vv.string()
                .refine((v) => v !== 'bad-step1', 'Step1 failed', { ruleSet: 'step1' })
                .refine((v) => v !== 'bad-step2', 'Step2 failed', { ruleSet: 'step2' }),
        });
        const { result } = withSetup(() => useValiValid({ schema: rulesetSchema, initial: { code: '' }, ruleSets: ['step1'] }));
        result.handleChange('code', 'bad-step1');
        expect(result.errors.code).toEqual(['Step1 failed']);
        result.handleChange('code', 'bad-step2');
        expect(result.errors.code).toBeNull(); // step2 is excluded by ruleSets — never even runs
    });

    it('a warning-severity issue shows up in warnings but NOT in errors', () => {
        const warningSchema = vv.object({
            code: vv.string().refine((v) => v !== 'deprecated', 'This value is deprecated', { severity: 'warning' }),
        });
        const { result } = withSetup(() => useValiValid({ schema: warningSchema, initial: { code: '' } }));
        result.handleChange('code', 'deprecated');
        expect(result.errors.code).toBeNull();
        expect(result.warnings.code).toEqual(['This value is deprecated']);
    });

    it('a field with both a blocking error and a warning splits them correctly', () => {
        const mixedSeveritySchema = vv.object({
            code: vv.string()
                .refine((v) => v !== 'bad', 'Too short')
                .refine((v) => v !== 'bad', 'Is deprecated', { severity: 'warning' }),
        });
        const { result } = withSetup(() => useValiValid({ schema: mixedSeveritySchema, initial: { code: '' } }));
        result.handleChange('code', 'bad');
        expect(result.errors.code).toEqual(['Too short']);
        expect(result.warnings.code).toEqual(['Is deprecated']);
    });
});
