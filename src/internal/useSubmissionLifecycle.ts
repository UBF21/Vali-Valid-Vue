import { ref } from 'vue';

/**
 * Tracks submit-attempt state (`isSubmitted`/`submitCount`) and in-flight-submit guarding
 * (`isSubmitting`, preventing a double-submit from a fast double-click) — independent of what
 * `handleSubmit` actually validates or calls, so it's split out from the main composable.
 */
export function useSubmissionLifecycle() {
    const isSubmitted = ref(false);
    const submitCount = ref(0);
    const isSubmitting = ref(false);
    let isSubmittingFlag = false;

    function beginSubmit(): boolean {
        if (isSubmittingFlag) return false;
        isSubmittingFlag = true;
        isSubmitting.value = true;
        isSubmitted.value = true;
        submitCount.value += 1;
        return true;
    }

    function endSubmit(): void {
        isSubmittingFlag = false;
        isSubmitting.value = false;
    }

    function resetSubmission(): void {
        isSubmittingFlag = false;
        isSubmitting.value = false;
        isSubmitted.value = false;
        submitCount.value = 0;
    }

    return { isSubmitted, submitCount, isSubmitting, beginSubmit, endSubmit, resetSubmission };
}
