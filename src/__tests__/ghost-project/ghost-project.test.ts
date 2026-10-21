import { describe, it, expect, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { useValiValid } from '../../useValiValid';
import { makeGhostSchema, makeGhostInitial } from './schema.ghost';

function withSetup<T>(composable: () => T): { result: T; unmount: () => void } {
    let result!: T;
    const wrapper = mount(
        defineComponent({ setup() { result = composable(); return () => h('div'); } })
    );
    return { result, unmount: () => wrapper.unmount() };
}

describe('ghost project — useValiValid', () => {
    it('mass sequential field changes leave the right fields valid/invalid', async () => {
        const { result } = withSetup(() => useValiValid({ schema: makeGhostSchema(), initial: makeGhostInitial() }));
        result.handleChange('fullName', 'Jane Doe');
        result.handleChange('age', 17);
        result.handleChange('country', 'US');
        await new Promise((r) => setTimeout(r, 30)); // schema is async-tainted (email); every field routes through the scheduler
        expect(result.errors.fullName).toBeNull();
        expect(result.errors.age).toEqual(expect.arrayContaining([expect.any(String)]));
        expect(result.errors.state).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('20 rapid same-field changes settle on the last value with no stale overwrite', async () => {
        const { result } = withSetup(() => useValiValid({
            schema: makeGhostSchema(['taken@test.com'], 5), initial: makeGhostInitial(), debounceMs: 10,
        }));
        for (let i = 0; i < 20; i++) result.handleChange('email', `user${i}@test.com`);
        result.handleChange('email', 'final@test.com');
        await new Promise((r) => setTimeout(r, 100));
        expect(result.form.email).toBe('final@test.com');
        expect(result.errors.email).toBeNull();
    });

    it('reset during an in-flight async validation leaves no stale write after reset', async () => {
        const { result } = withSetup(() => useValiValid({
            schema: makeGhostSchema(['taken@test.com'], 30), initial: makeGhostInitial(), debounceMs: 0,
        }));
        result.handleChange('email', 'taken@test.com');
        result.reset();
        await new Promise((r) => setTimeout(r, 60));
        expect(result.errors.email).toBeUndefined();
    });

    it('happy-path signup: valid data submits successfully', async () => {
        const onSubmit = vi.fn();
        const { result } = withSetup(() => useValiValid({
            schema: makeGhostSchema(), initial: makeGhostInitial({
                fullName: 'Jane Doe', email: 'jane@test.com', age: 25, country: 'PE', department: 'sales',
                skills: ['a'], emergencyContacts: { mom: '555-1234' },
            }),
        }));
        await result.handleSubmit(onSubmit)();
        await new Promise((r) => setTimeout(r, 10));
        expect(onSubmit).toHaveBeenCalled();
    });

    it('100 concurrent instances validate independently with no shared state leakage', async () => {
        const instances = Array.from({ length: 100 }, () =>
            withSetup(() => useValiValid({
                schema: makeGhostSchema(), initial: makeGhostInitial({
                    fullName: 'ok', age: 25, country: 'PE', department: 'sales', skills: ['a'],
                }),
            }))
        );
        const results = await Promise.all(instances.map(({ result }) => result.validate()));
        results.forEach((errors) => expect(errors.fullName).toBeNull());
        instances.forEach(({ unmount }) => unmount());
    });
});
