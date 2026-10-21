import { describe, it, expect } from 'vitest';
import { useSubmissionLifecycle } from '../../internal/useSubmissionLifecycle';

describe('useSubmissionLifecycle', () => {
    it('starts with isSubmitted/isSubmitting false and submitCount 0', () => {
        const s = useSubmissionLifecycle();
        expect(s.isSubmitted.value).toBe(false);
        expect(s.isSubmitting.value).toBe(false);
        expect(s.submitCount.value).toBe(0);
    });

    it('beginSubmit flips isSubmitted/isSubmitting true and increments submitCount', () => {
        const s = useSubmissionLifecycle();
        const started = s.beginSubmit();
        expect(started).toBe(true);
        expect(s.isSubmitted.value).toBe(true);
        expect(s.isSubmitting.value).toBe(true);
        expect(s.submitCount.value).toBe(1);
    });

    it('beginSubmit returns false if already submitting (double-submit guard)', () => {
        const s = useSubmissionLifecycle();
        s.beginSubmit();
        const second = s.beginSubmit();
        expect(second).toBe(false);
        expect(s.submitCount.value).toBe(1); // not incremented again
    });

    it('endSubmit allows a new beginSubmit afterward', () => {
        const s = useSubmissionLifecycle();
        s.beginSubmit();
        s.endSubmit();
        expect(s.isSubmitting.value).toBe(false);
        expect(s.beginSubmit()).toBe(true);
        expect(s.submitCount.value).toBe(2);
    });

    it('resetSubmission clears all state back to initial', () => {
        const s = useSubmissionLifecycle();
        s.beginSubmit();
        s.resetSubmission();
        expect(s.isSubmitted.value).toBe(false);
        expect(s.isSubmitting.value).toBe(false);
        expect(s.submitCount.value).toBe(0);
        expect(s.beginSubmit()).toBe(true); // guard was reset too
    });
});
