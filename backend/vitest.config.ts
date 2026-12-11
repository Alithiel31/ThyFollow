import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Sans exclusion explicite, `dist/` (généré par `npm run build`, présent
    // en CI où build et test tournent dans le même job) est aussi scanné et
    // fait tourner chaque test deux fois (une fois depuis src/, une fois
    // depuis sa version compilée dans dist/).
    exclude: ['**/node_modules/**', '**/dist/**'],
    // Secret de test d'au moins 32 caractères : sans lui, config.ts avertit
    // à chaque fichier de test qu'il retombe sur le secret de développement.
    env: { JWT_SECRET: 'test-secret-at-least-32-characters-long' },
    // `npm run test:coverage` : résumé dans le terminal, rapport lcov dans
    // coverage/ (ignoré par Git, publié en artefact par la CI). Les seuils,
    // calés juste sous la couverture mesurée, font échouer la CI si elle
    // recule : les remonter quand elle progresse, jamais les baisser pour
    // faire passer un changement.
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'lcov'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/types/**', 'src/index.ts', 'src/generated/**'],
      // Mesuré le 2026-12-11 : 76,9 % instructions, 69,5 % branches,
      // 72,6 % fonctions, 78,5 % lignes.
      thresholds: { statements: 75, branches: 67, functions: 70, lines: 76 },
    },
  },
});
