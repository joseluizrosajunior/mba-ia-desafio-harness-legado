import type { KnipConfig } from 'knip'

// Código morto da API: entradas são a API, o worker, a seed e os testes.
// Nenhum arquivo de src/ é excluído do projeto analisado.
const config: KnipConfig = {
  entry: [
    'src/main.ts',
    'src/jobs/triage-worker.ts',
    'prisma/seed.ts',
    'src/**/*.test.ts',
    'test/**/*.test.ts',
    'vitest.config.mts',
    'vitest.integration.config.mts',
    'eslint.config.mjs',
  ],
  project: ['src/**/*.{ts,tsx}', 'prisma/seed.ts', 'test/**/*.ts', '*.{ts,mts,mjs}'],
  ignoreExportsUsedInFile: false,
}

export default config
