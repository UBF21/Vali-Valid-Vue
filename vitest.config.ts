import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'jsdom',
        globals: true,
        coverage: {
            provider: 'v8',
            reporter: ['text'],
            thresholds: { lines: 95, functions: 95, branches: 90, statements: 95 },
            exclude: ['src/__tests__/**', 'src/index.ts', '**/*.config.*', 'src/internal/types.ts'],
        },
    },
});
