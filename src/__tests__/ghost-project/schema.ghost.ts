import { vv } from 'vali-valid';

export function makeGhostSchema(takenEmails: string[] = [], delayMs = 5) {
    return vv.object({
        fullName: vv.string().required().minLength(2),
        email: vv.string().required().email().refine(async (v) => {
            await new Promise((r) => setTimeout(r, delayMs));
            return !takenEmails.includes(v);
        }, 'Email already taken'),
        age: vv.number().int().greaterThanOrEqual(18),
        country: vv.string().required(),
        state: vv.string().when('country', { is: 'US', then: vv.string().required() }),
        department: vv.enum(['engineering', 'sales', 'hr'] as const),
        manager: vv.string().when('department', { is: 'engineering', then: vv.string().required() }),
        startDate: vv.date(),
        salary: vv.number().greaterThanOrEqual(0),
        isRemote: vv.boolean(),
        skills: vv.array(vv.string()).arrayMinLength(1),
        emergencyContacts: vv.record(vv.string(), vv.string()),
        notes: vv.string().optional(),
    });
}

type GhostForm = ReturnType<typeof makeGhostSchema>['_output'];

export function makeGhostInitial(overrides: Partial<GhostForm> = {}): GhostForm {
    return {
        fullName: '', email: '', age: 18, country: '', state: '', department: 'engineering',
        manager: '', startDate: new Date('2026-01-01'), salary: 0, isRemote: false,
        skills: [], emergencyContacts: {}, notes: '',
        ...overrides,
    };
}
