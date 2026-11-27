import tseslint from 'typescript-eslint';
export default tseslint.config({ ignores: ['.next/**', 'e2e/**', 'playwright-report/**', 'test-results/**'] }, ...tseslint.configs.recommended, {
  rules: { '@typescript-eslint/no-explicit-any': 'off', '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }] },
});
