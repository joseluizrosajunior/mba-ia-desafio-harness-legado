#!/usr/bin/env node
// Gates do Balcão: roda todas as verificações (G1..G12) sem parar na
// primeira falha e termina com uma linha por violação no formato
// "G<n> caminho/arquivo" (dependência/export sem uso traz o nome no fim).
// Uso: ./scripts/gates.sh [--only G1,G2]
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ALL = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9', 'G10', 'G11', 'G12']

function parseOnly(argv) {
  let only = null
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--only') only = argv[++i] ?? ''
    else if (arg.startsWith('--only=')) only = arg.slice('--only='.length)
    else {
      console.error(`Argumento desconhecido: ${arg}`)
      console.error('Uso: ./scripts/gates.sh [--only G1,G2]')
      process.exit(2)
    }
  }
  if (only === null) return ALL
  const selected = only.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean)
  const invalid = selected.filter((s) => !ALL.includes(s))
  if (selected.length === 0 || invalid.length > 0) {
    console.error(`Regras inválidas em --only: ${only} (válidas: ${ALL.join(', ')})`)
    process.exit(2)
  }
  return ALL.filter((g) => selected.includes(g))
}

const selected = parseOnly(process.argv.slice(2))
const violations = [] // { gate, file, extra }
const details = new Map() // gate -> linhas de detalhe (sem o ID na mesma linha do arquivo)

function addViolation(gate, file, extra = '') {
  violations.push({ gate, file, extra })
}
function addDetail(gate, line) {
  if (!details.has(gate)) details.set(gate, [])
  details.get(gate).push(line)
}
function rel(abs) {
  return path.relative(ROOT, abs).split(path.sep).join('/')
}
function isUnder(abs, prefixRel) {
  const prefix = path.join(ROOT, prefixRel)
  return abs === prefix || abs.startsWith(prefix + path.sep)
}

// ---------- ferramentas externas (G1, G2, G3, G10) ----------

function runTool(cwdRel, bin, args) {
  const binPath = path.join(ROOT, cwdRel, 'node_modules', '.bin', bin)
  if (!fs.existsSync(binPath)) return null
  const result = spawnSync(binPath, args, {
    cwd: path.join(ROOT, cwdRel),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  })
  return { status: result.status ?? 1, out: `${result.stdout ?? ''}${result.stderr ?? ''}` }
}

function missingDeps(gate, cwdRel, bin) {
  addDetail(gate, `${cwdRel}/node_modules/.bin/${bin} não encontrado; instale as dependências de ${cwdRel}/ (npm install) e rode os gates de novo.`)
  addViolation(gate, `${cwdRel}/package.json`)
}

function gateG1() {
  for (const app of ['api', 'web']) {
    const run = runTool(app, 'tsc', ['--noEmit', '-p', 'tsconfig.json'])
    if (!run) {
      missingDeps('G1', app, 'tsc')
      continue
    }
    if (run.status === 0) continue
    const files = new Set()
    for (const line of run.out.split('\n')) {
      const match = line.match(/^(.+?\.(?:ts|tsx|mts|cts))\(\d+,\d+\): error/)
      if (match) files.add(`${app}/${match[1].split(path.sep).join('/')}`)
    }
    addDetail('G1', run.out.trim())
    if (files.size === 0) addViolation('G1', `${app}/tsconfig.json`)
    for (const file of files) addViolation('G1', file)
  }
}

function gateG2() {
  for (const app of ['api', 'web']) {
    const run = runTool(app, 'eslint', ['.', '--max-warnings', '0', '--format', 'json'])
    if (!run) {
      missingDeps('G2', app, 'eslint')
      continue
    }
    let report
    try {
      report = JSON.parse(run.out.slice(run.out.indexOf('[')))
    } catch {
      addDetail('G2', run.out.trim())
      addViolation('G2', `${app}/eslint.config.mjs`)
      continue
    }
    for (const fileResult of report) {
      if (fileResult.errorCount === 0 && fileResult.warningCount === 0) continue
      const file = rel(fileResult.filePath)
      for (const message of fileResult.messages) {
        addDetail('G2', `${file}:${message.line}:${message.column} ${message.message} (${message.ruleId ?? 'eslint'})`)
      }
      addViolation('G2', file)
    }
    if (run.status !== 0 && report.every((r) => r.errorCount === 0 && r.warningCount === 0)) {
      addDetail('G2', run.out.trim())
      addViolation('G2', `${app}/eslint.config.mjs`)
    }
  }
}

function gateG3() {
  const tmpDir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'balcao-gates-'))
  const reportFile = path.join(tmpDir, 'vitest.json')
  const run = runTool('api', 'vitest', ['run', '--reporter=json', `--outputFile=${reportFile}`])
  if (!run) {
    fs.rmSync(tmpDir, { recursive: true, force: true })
    missingDeps('G3', 'api', 'vitest')
    return
  }
  let report
  try {
    report = JSON.parse(fs.readFileSync(reportFile, 'utf8'))
  } catch {
    fs.rmSync(tmpDir, { recursive: true, force: true })
    addDetail('G3', run.out.trim())
    const files = new Set(run.out.match(/[\w./-]+\.test\.tsx?/g) ?? [])
    if (files.size === 0) addViolation('G3', 'api/vitest.config.mts')
    for (const file of files) addViolation('G3', file.startsWith('api/') ? file : `api/${file}`)
    return
  }
  fs.rmSync(tmpDir, { recursive: true, force: true })
  for (const suite of report.testResults ?? []) {
    if (suite.status === 'passed') continue
    const file = rel(suite.name)
    addDetail('G3', `teste falhando: ${file}`)
    for (const assertion of suite.assertionResults ?? []) {
      if (assertion.status !== 'passed') {
        addDetail('G3', `  ${assertion.fullName ?? assertion.title}`)
        for (const failure of assertion.failureMessages ?? []) {
          addDetail('G3', `  ${failure.split('\n')[0]}`)
        }
      }
    }
    if (suite.message) addDetail('G3', `  ${suite.message.split('\n')[0]}`)
    addViolation('G3', file)
  }
  if (run.status !== 0 && (report.testResults ?? []).every((s) => s.status === 'passed')) {
    addDetail('G3', run.out.trim().slice(0, 4000))
    addViolation('G3', 'api/vitest.config.mts')
  }
}

function gateG10() {
  for (const app of ['api', 'web']) {
    const run = runTool(app, 'knip', ['--reporter', 'json', '--no-progress'])
    if (!run) {
      missingDeps('G10', app, 'knip')
      continue
    }
    let report
    try {
      report = JSON.parse(run.out.slice(run.out.indexOf('{')))
    } catch {
      addDetail('G10', run.out.trim())
      addViolation('G10', `${app}/knip.config.ts`)
      continue
    }
    const categories = [
      ['files', 'arquivo sem uso'],
      ['exports', 'export sem uso'],
      ['types', 'tipo exportado sem uso'],
      ['dependencies', 'dependência sem uso'],
      ['devDependencies', 'dependência de desenvolvimento sem uso'],
    ]
    for (const issue of report.issues ?? []) {
      for (const [key, label] of categories) {
        for (const item of issue[key] ?? []) {
          if (key === 'files') {
            addDetail('G10', `${label}: ${app}/${issue.file}`)
            addViolation('G10', `${app}/${issue.file}`)
          } else if (key === 'dependencies' || key === 'devDependencies') {
            addDetail('G10', `${label}: ${item.name} (${app}/package.json)`)
            addViolation('G10', `${app}/package.json`, item.name)
          } else {
            addDetail('G10', `${label}: ${item.name} em ${app}/${issue.file}`)
            addViolation('G10', `${app}/${issue.file}`, item.name)
          }
        }
      }
    }
  }
}

// ---------- análise de imports e ambiente (G4..G9, G11, G12) ----------

function listSourceFiles(dirRel) {
  const dir = path.join(ROOT, dirRel)
  if (!fs.existsSync(dir)) return []
  const found = []
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') walk(full)
      } else if (/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(entry.name)) {
        found.push(full)
      }
    }
  }
  walk(dir)
  return found.sort()
}

function loadTypeScript() {
  for (const app of ['api', 'web']) {
    const candidate = path.join(ROOT, app, 'node_modules', 'typescript', 'lib', 'typescript.js')
    if (fs.existsSync(candidate)) {
      // typescript.js é CommonJS; o import dinâmico não é necessário aqui
      // porque createRequire resolve o caminho absoluto.
      return candidate
    }
  }
  return null
}

let ts = null
async function initTypeScript() {
  const candidate = loadTypeScript()
  if (!candidate) return false
  const { createRequire } = await import('node:module')
  ts = createRequire(import.meta.url)(candidate)
  return true
}

const RESOLVE_EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css']

function resolveCandidate(fromFile, specifier) {
  // Caminho absoluto normalizado do destino, exista ele ou não: as regras
  // de camada valem também para import de arquivo que ainda não existe.
  let candidate = path.resolve(path.dirname(fromFile), specifier)
  const jsToTs = { '.js': '.ts', '.jsx': '.tsx', '.mjs': '.mts', '.cjs': '.cts' }
  const ext = path.extname(candidate)
  if (jsToTs[ext] && !fs.existsSync(candidate)) {
    const swapped = candidate.slice(0, -ext.length) + jsToTs[ext]
    if (fs.existsSync(swapped)) candidate = swapped
  }
  return candidate
}

function resolveExisting(candidate) {
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
  for (const ext of RESOLVE_EXTS) {
    if (fs.existsSync(candidate + ext)) return candidate + ext
  }
  for (const ext of RESOLVE_EXTS) {
    const index = path.join(candidate, `index${ext}`)
    if (fs.existsSync(index)) return index
  }
  return null
}

function packageName(specifier) {
  if (specifier.startsWith('.') || specifier.startsWith('/')) return null
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

// Extrai imports (estáticos, só de tipo, side-effect, dinâmicos, require,
// re-exports) e usos de process.env / import.meta.env via AST do TypeScript,
// para comentários e strings não gerarem falso positivo.
function analyzeFile(file) {
  const text = fs.readFileSync(file, 'utf8')
  const kind = file.endsWith('.tsx') || file.endsWith('.jsx')
    ? ts.ScriptKind.TSX
    : file.endsWith('.js') || file.endsWith('.mjs') || file.endsWith('.cjs')
      ? ts.ScriptKind.JS
      : ts.ScriptKind.TS
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
  const imports = []
  let usesProcessEnv = false
  let usesImportMetaEnv = false

  const isProcess = (node) =>
    (ts.isIdentifier(node) && node.text === 'process') ||
    (ts.isPropertyAccessExpression(node) && node.name.text === 'process')
  const isImportMeta = (node) =>
    ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword && node.name.text === 'meta'

  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      imports.push(node.moduleSpecifier.text)
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
      imports.push(node.moduleReference.expression.text)
    } else if (ts.isCallExpression(node)) {
      const first = node.arguments[0]
      const literal = first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) ? first.text : null
      if (literal !== null && node.expression.kind === ts.SyntaxKind.ImportKeyword) imports.push(literal)
      else if (literal !== null && ts.isIdentifier(node.expression) && node.expression.text === 'require') imports.push(literal)
    }

    if (ts.isPropertyAccessExpression(node) && node.name.text === 'env') {
      if (isProcess(node.expression)) usesProcessEnv = true
      if (isImportMeta(node.expression)) usesImportMetaEnv = true
    } else if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) && node.argumentExpression.text === 'env') {
      if (isProcess(node.expression)) usesProcessEnv = true
      if (isImportMeta(node.expression)) usesImportMetaEnv = true
    } else if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer) {
      const bindsEnv = node.name.elements.some((el) => (el.propertyName ?? el.name).getText(source) === 'env')
      if (bindsEnv && isProcess(node.initializer)) usesProcessEnv = true
      if (bindsEnv && isImportMeta(node.initializer)) usesImportMetaEnv = true
    }

    ts.forEachChild(node, visit)
  }
  visit(source)
  return { imports, usesProcessEnv, usesImportMetaEnv }
}

function architectureGates() {
  const apiFiles = listSourceFiles('api/src')
  const webFiles = listSourceFiles('web/src')
  const extraApi = [...listSourceFiles('api/prisma'), ...listSourceFiles('api/test')]
  const extraWeb = ['web/vite.config.ts'].map((f) => path.join(ROOT, f)).filter((f) => fs.existsSync(f))
  const analysis = new Map()
  for (const file of [...apiFiles, ...webFiles, ...extraApi, ...extraWeb]) {
    analysis.set(file, analyzeFile(file))
  }

  const check = (gate, file, specifier, reason) => {
    addDetail(gate, `${rel(file)} importa '${specifier}' (${reason})`)
    addViolation(gate, rel(file))
  }

  for (const [file, { imports, usesProcessEnv, usesImportMetaEnv }] of analysis) {
    const inApiSrc = isUnder(file, 'api/src')
    const inWeb = isUnder(file, 'web')

    if (selected.includes('G5')) {
      if (inApiSrc && usesProcessEnv && !isUnder(file, 'api/src/config')) {
        addDetail('G5', `${rel(file)} usa process.env fora de api/src/config/`)
        addViolation('G5', rel(file))
      }
      if (isUnder(file, 'web/src') && usesImportMetaEnv && !isUnder(file, 'web/src/config')) {
        addDetail('G5', `${rel(file)} usa import.meta.env fora de web/src/config/`)
        addViolation('G5', rel(file))
      }
    }

    for (const specifier of imports) {
      const pkg = packageName(specifier)
      const candidate = pkg === null && !specifier.startsWith('/')
        ? resolveCandidate(file, specifier)
        : specifier.startsWith('/')
          ? path.join(ROOT, specifier)
          : null

      if (selected.includes('G4') && isUnder(file, 'api/src/http')) {
        if (pkg === '@prisma/client') check('G4', file, specifier, 'http não importa @prisma/client')
        else if (candidate && isUnder(candidate, 'api/src/repositories')) check('G4', file, specifier, 'http não importa repositories')
      }
      if (selected.includes('G6') && isUnder(file, 'api/src/services')) {
        if (pkg === 'express' || pkg === 'multer') check('G6', file, specifier, 'services não importa express/multer')
        else if (candidate && isUnder(candidate, 'api/src/http')) check('G6', file, specifier, 'services não importa http')
      }
      if (selected.includes('G7') && pkg === 'openai' && !isUnder(file, 'api/src/integrations')) {
        check('G7', file, specifier, 'openai só em api/src/integrations/')
      }
      if (selected.includes('G8') && inWeb && candidate && isUnder(candidate, 'api')) {
        check('G8', file, specifier, 'web não importa arquivos de api/')
      }
      if (selected.includes('G11') && isUnder(file, 'api/src/domain') && candidate && isUnder(candidate, 'api/src') && !isUnder(candidate, 'api/src/domain')) {
        check('G11', file, specifier, 'domain não importa outras camadas')
      }
      if (selected.includes('G12') && isUnder(file, 'api/src/repositories') && candidate &&
          (isUnder(candidate, 'api/src/services') || isUnder(candidate, 'api/src/http'))) {
        check('G12', file, specifier, 'repositories não importa services/http')
      }
    }
  }

  if (selected.includes('G9')) {
    for (const files of [apiFiles, webFiles]) {
      const fileSet = new Set(files)
      const edges = new Map(files.map((f) => [f, []]))
      for (const file of files) {
        for (const specifier of analysis.get(file).imports) {
          if (packageName(specifier) !== null || specifier.startsWith('/')) continue
          const target = resolveExisting(resolveCandidate(file, specifier))
          if (target && fileSet.has(target)) edges.get(file).push(target)
        }
      }
      for (const cycle of findCycles(files, edges)) {
        addDetail('G9', `ciclo de imports: ${cycle.map(rel).join(' -> ')}`)
        for (const file of cycle) addViolation('G9', rel(file))
      }
    }
  }
}

// Componentes fortemente conexos (Tarjan): tamanho > 1 ou auto-import = ciclo.
function findCycles(nodes, edges) {
  const index = new Map()
  const low = new Map()
  const onStack = new Set()
  const stack = []
  const cycles = []
  let counter = 0
  const strongConnect = (v) => {
    index.set(v, counter)
    low.set(v, counter)
    counter++
    stack.push(v)
    onStack.add(v)
    for (const w of edges.get(v) ?? []) {
      if (!index.has(w)) {
        strongConnect(w)
        low.set(v, Math.min(low.get(v), low.get(w)))
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v), index.get(w)))
      }
    }
    if (low.get(v) === index.get(v)) {
      const component = []
      let w
      do {
        w = stack.pop()
        onStack.delete(w)
        component.push(w)
      } while (w !== v)
      if (component.length > 1 || (edges.get(v) ?? []).includes(v)) {
        cycles.push(component.sort())
      }
    }
  }
  for (const node of nodes) if (!index.has(node)) strongConnect(node)
  return cycles
}

// ---------- execução ----------

const TITLES = {
  G1: 'tipos (tsc --noEmit em api/ e web/)',
  G2: 'lint (ESLint em api/ e web/, zero warning)',
  G3: 'testes unitários da API (vitest)',
  G4: 'http sem @prisma/client nem repositories',
  G5: 'process.env / import.meta.env só em config/',
  G6: 'services sem express, multer nem http',
  G7: 'openai só em integrations/',
  G8: 'web sem importar api/',
  G9: 'sem imports circulares',
  G10: 'sem arquivo, export, tipo ou dependência sem uso (knip)',
  G11: 'domain não importa outras camadas (regra própria)',
  G12: 'repositories não importa services/http (regra própria)',
}

const ARCHITECTURE = ['G4', 'G5', 'G6', 'G7', 'G8', 'G9', 'G11', 'G12']

async function main() {
  if (selected.some((g) => ARCHITECTURE.includes(g))) {
    if (await initTypeScript()) {
      architectureGates()
    } else {
      for (const gate of selected.filter((g) => ARCHITECTURE.includes(g))) {
        addDetail(gate, 'typescript não encontrado em api/node_modules nem web/node_modules; instale as dependências e rode os gates de novo.')
        addViolation(gate, 'api/package.json')
      }
    }
  }
  if (selected.includes('G1')) gateG1()
  if (selected.includes('G2')) gateG2()
  if (selected.includes('G3')) gateG3()
  if (selected.includes('G10')) gateG10()

  for (const gate of selected) {
    console.log(`== ${gate} ${TITLES[gate]} ==`)
    const lines = details.get(gate) ?? []
    if (lines.length === 0) console.log('ok')
    else for (const line of lines) console.log(line)
    console.log('')
  }

  const seen = new Set()
  const final = []
  for (const v of violations) {
    const line = v.extra ? `${v.gate} ${v.file} ${v.extra}` : `${v.gate} ${v.file}`
    if (!seen.has(line)) {
      seen.add(line)
      final.push({ ...v, line })
    }
  }
  final.sort((a, b) =>
    ALL.indexOf(a.gate) - ALL.indexOf(b.gate) || a.file.localeCompare(b.file) || a.extra.localeCompare(b.extra))

  if (final.length === 0) {
    console.log(`Gates (${selected.join(', ')}): nenhuma violação.`)
    process.exit(0)
  }
  console.log('Violações:')
  for (const v of final) console.log(v.line)
  console.log(`Gates (${selected.join(', ')}): ${final.length} violação(ões).`)
  process.exit(1)
}

main()
