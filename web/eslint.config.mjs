import tseslint from 'typescript-eslint'

// Lint do front: variável/import sem uso e any explícito são erro.
// Nenhum arquivo de src/ fica fora: só saídas geradas são ignoradas.
export default [
  { ignores: ['dist/**', 'coverage/**'] },
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      'no-unused-vars': 'off',
      // Parâmetro prefixado com _ é intencionalmente não usado (ex.: o
      // quarto parâmetro do error handler do Express).
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    rules: {
      'no-unused-vars': 'error',
    },
  },
]
