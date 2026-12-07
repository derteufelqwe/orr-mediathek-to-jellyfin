import { defineConfig } from 'vitest/config';

// Unit tests cover plain TypeScript modules, so the SvelteKit plugin is not needed here.
export default defineConfig({
	test: {
		include: ['tests/**/*.test.ts'],
		environment: 'node'
	}
});
