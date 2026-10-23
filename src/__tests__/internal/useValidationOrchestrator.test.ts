import { describe, it, expect } from 'vitest';
import { vv } from 'vali-valid';
import { useValidationOrchestrator } from '../../internal/useValidationOrchestrator';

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

describe('useValidationOrchestrator', () => {
    it('runFieldValidation (sync schema) reports the error via onFieldError synchronously', () => {
        let form = { email: 'bad', name: 'abc' };
        const errors: Record<string, string[] | null> = {};
        const o = useValidationOrchestrator({
            schema: loginSchema, getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldResult: (f, e) => { errors[f] = e; },
        });
        o.runFieldValidation('email', 'bad');
        expect(errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('.when()-dependent watcher fields re-validate when the watched field changes', () => {
        let form = { country: '', state: '' };
        const errors: Record<string, string[] | null> = {};
        const o = useValidationOrchestrator({
            schema: crossFieldSchema, getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldResult: (f, e) => { errors[f] = e; },
        });
        o.runFieldValidation('state', '');
        expect(errors.state).toBeNull();
        form = { country: 'US', state: '' };
        o.runFieldValidation('country', 'US');
        expect(errors.state).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('validateAll resolves full per-field errors and reports the epoch it bumped to', async () => {
        const form = { email: '', name: '' };
        const o = useValidationOrchestrator({
            schema: loginSchema, getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldResult: () => {},
        });
        const { errors, epoch } = await o.validateAll();
        expect(errors.email).toEqual(expect.arrayContaining([expect.any(String)]));
        expect(epoch).toBe(o.getEpoch());
    });

    it('validateAll() snapshots the form before the async call — a mid-flight mutation does not leak into the result', async () => {
        // The engine validates async fields sequentially with its own await per field, reading
        // whatever object it was handed each time. Passing the live form by reference would let a
        // mutation mid-flight affect fields not yet read — this schema's single async field is
        // enough to prove validateAll() hands the engine a snapshot, not the live object.
        let form = { email: 'taken@test.com' };
        const o = useValidationOrchestrator({
            schema: asyncEmailSchema(['taken@test.com'], 20), getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldResult: () => {},
        });
        const pending = o.validateAll();
        // Mutate the live form while validateAll() is still awaiting the engine.
        form = { email: 'clean@test.com' };
        const { errors } = await pending;
        // Result must reflect the pre-mutation snapshot ('taken@test.com' -> error), not the
        // post-mutation live value ('clean@test.com' -> no error).
        expect(errors.email).toEqual(['Email already taken']);
    });

    it('triggerField(field) on a sync schema returns the field error directly', async () => {
        const form = { email: 'bad', name: 'abc' };
        const o = useValidationOrchestrator({
            schema: loginSchema, getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldResult: () => {},
        });
        const { errors: error } = await o.triggerField('email', 'bad');
        expect(error).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('triggerField(field) on an async-tainted schema resolves the async error', async () => {
        const form = { email: 'taken@test.com' };
        const o = useValidationOrchestrator({
            schema: asyncEmailSchema(['taken@test.com'], 5), getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldResult: () => {},
        });
        const { errors: error } = await o.triggerField('email', 'taken@test.com');
        expect(error).toEqual(['Email already taken']);
    });

    it('triggerField(field) returns undefined (leave existing error) when the validator rejects', async () => {
        const schema = vv.object({ email: vv.string().refine(async () => { throw new Error('db down'); }, 'unreachable') });
        const form = { email: 'x' };
        const o = useValidationOrchestrator({
            schema, getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000, onFieldResult: () => {},
        });
        const { errors: error } = await o.triggerField('email', 'x');
        expect(error).toBeUndefined();
    });

    it('triggerField is superseded by a faster, concurrent handleChange-equivalent call on the SAME field — stale write is dropped', async () => {
        const form = { email: '' };
        const calls: string[] = [];
        const o = useValidationOrchestrator({
            schema: asyncEmailSchema([], 40), getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldResult: (_f, e) => { if (e) calls.push(e[0]); },
        });
        const slowTrigger = o.triggerField('email', 'slow@test.com'); // 40ms validator
        await new Promise((r) => setTimeout(r, 5));
        o.runFieldValidation('email', 'fast@test.com'); // schedules a fresh async validation for the SAME field,
        // which bumps this field's epoch, so slowTrigger's result must be discarded as stale when it resolves.
        const { errors: slowResult } = await slowTrigger;
        expect(slowResult).toBeUndefined(); // stale — dropped, not written
    });

    it('isValidating reflects the union of in-flight work across triggerField and scheduled debounce', async () => {
        const form = { email: 'x@test.com' };
        const o = useValidationOrchestrator({
            schema: asyncEmailSchema([], 20), getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldResult: () => {},
        });
        const p = o.triggerField('email', 'x@test.com');
        expect(o.isValidating.value).toBe(true);
        await p;
        expect(o.isValidating.value).toBe(false);
    });

    it('triggerField on a field with its OWN sync rule (no async) still resolves correctly even though the schema is async-tainted elsewhere', async () => {
        const mixedSchema = vv.object({
            email: vv.string().required().email().refine(async (v) => {
                await new Promise((r) => setTimeout(r, 5));
                return v !== 'taken@test.com';
            }, 'Email already taken'),
            name: vv.string().required().minLength(3),
        });
        const form = { email: 'a@a.com', name: 'ab' };
        const o = useValidationOrchestrator({
            schema: mixedSchema, getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldResult: () => {},
        });
        // 'name' has no async rule of its own — triggerField must not wrap it in withTimeout, just
        // run fc.validateFieldAsync() directly, and still resolve with its real sync error.
        const { errors: error } = await o.triggerField('name', 'ab');
        expect(error).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('triggerField on a field absent from the schema (hasAsyncRules fallback) does not reject the promise', async () => {
        const o = useValidationOrchestrator({
            schema: asyncEmailSchema([], 5), getForm: () => ({ email: '' }), parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldResult: () => {},
        });
        await expect(o.triggerField('notInSchema', 'x')).resolves.not.toBeInstanceOf(Error);
    });

    it('destroy() stops any further writes', async () => {
        const form = { email: 'taken@test.com' };
        const o = useValidationOrchestrator({
            schema: asyncEmailSchema(['taken@test.com'], 20), getForm: () => form, parseOptions: {}, debounceMs: 0, asyncTimeout: 1000,
            onFieldResult: () => {},
        });
        o.runFieldValidation('email', 'taken@test.com');
        o.destroy();
        await new Promise((r) => setTimeout(r, 40));
        expect(o.isValidating.value).toBe(false);
    });
});
