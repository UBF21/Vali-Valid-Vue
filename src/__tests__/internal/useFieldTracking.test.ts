import { describe, it, expect } from 'vitest';
import { useFieldTracking } from '../../internal/useFieldTracking';

describe('useFieldTracking', () => {
    it('starts with empty touched/dirty sets', () => {
        const t = useFieldTracking(() => ({ email: '', name: '' }));
        expect(t.touchedFields.value.size).toBe(0);
        expect(t.dirtyFields.value.size).toBe(0);
    });

    it('markTouched adds the field to touchedFields', () => {
        const t = useFieldTracking(() => ({ email: '', name: '' }));
        t.markTouched('email');
        expect(t.touchedFields.value.has('email')).toBe(true);
    });

    it('markDirty adds a field whose value differs from the baseline', () => {
        const t = useFieldTracking(() => ({ email: '', name: '' }));
        t.markDirty('email', 'changed');
        expect(t.dirtyFields.value.has('email')).toBe(true);
    });

    it('markDirty removes a field whose value matches the baseline again', () => {
        const t = useFieldTracking(() => ({ email: '', name: '' }));
        t.markDirty('email', 'changed');
        t.markDirty('email', '');
        expect(t.dirtyFields.value.has('email')).toBe(false);
    });

    it('markDirty uses reference equality, not deep equality', () => {
        const t = useFieldTracking(() => ({ tags: ['a'] }));
        t.markDirty('tags', ['a']); // deep-equal but a different array reference
        expect(t.dirtyFields.value.has('tags')).toBe(true);
    });

    it('resetTracking clears both sets and updates the dirty baseline', () => {
        const t = useFieldTracking(() => ({ email: '', name: '' }));
        t.markTouched('email');
        t.markDirty('email', 'changed');
        t.resetTracking({ email: 'new-base', name: '' });
        expect(t.touchedFields.value.size).toBe(0);
        expect(t.dirtyFields.value.size).toBe(0);
        t.markDirty('email', 'new-base');
        expect(t.dirtyFields.value.has('email')).toBe(false); // matches the NEW baseline
    });

    it('replaces the Set reference on every mutation (shallowRef reactivity)', () => {
        const t = useFieldTracking(() => ({ email: '' }));
        const before = t.touchedFields.value;
        t.markTouched('email');
        expect(t.touchedFields.value).not.toBe(before);
    });
});
