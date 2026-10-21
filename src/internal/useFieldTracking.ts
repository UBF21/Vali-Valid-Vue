import { shallowRef } from 'vue';
import type { ShallowRef } from 'vue';

/**
 * Tracks which fields the user has blurred at least once (`touchedFields`) and which fields'
 * current value differs from a comparison baseline (`dirtyFields`). Uses `shallowRef<Set>` —
 * replacing the whole `Set` reference on every mutation — because Vue's `reactive()` wrapping a
 * native `Set` runs into `UnwrapRefSimple<keyof T>` key-type conflicts that `shallowRef` avoids.
 */
export function useFieldTracking<T extends Record<string, any>>(getInitialBase: () => T) {
    const touchedFields: ShallowRef<Set<keyof T>> = shallowRef(new Set());
    const dirtyFields: ShallowRef<Set<keyof T>> = shallowRef(new Set());
    let dirtyBase: T = getInitialBase();

    function markTouched(field: keyof T): void {
        const next = new Set(touchedFields.value);
        next.add(field);
        touchedFields.value = next;
    }

    /** Reference equality, not deep equality — assigning a new-but-deep-equal object/array/Date
     * to a field marks it dirty even if its content matches the baseline. Known, accepted
     * limitation (same as the v3 engine and the sibling React/Svelte rewrites). */
    function markDirty(field: keyof T, value: unknown): void {
        const next = new Set(dirtyFields.value);
        if (value !== dirtyBase[field]) next.add(field);
        else next.delete(field);
        dirtyFields.value = next;
    }

    function resetTracking(newBase: T): void {
        dirtyBase = newBase;
        touchedFields.value = new Set();
        dirtyFields.value = new Set();
    }

    return { touchedFields, dirtyFields, markTouched, markDirty, resetTracking };
}
