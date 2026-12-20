import type { KnipConfig } from 'knip'

// Código morto do front: entradas são o main e a configuração do Vite.
// Nenhum arquivo de src/ é excluído do projeto analisado.
const config: KnipConfig = {
  entry: ['src/main.tsx', 'vite.config.ts', 'eslint.config.mjs'],
  project: ['src/**/*.{ts,tsx}', '*.{ts,mts,mjs}'],
  ignoreExportsUsedInFile: false,
}

export default config
