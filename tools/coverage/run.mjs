import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createInstrumenter } from 'istanbul-lib-instrument';
import coverage from 'istanbul-lib-coverage';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const files = ['game', 'model', 'session'];
const zero = {};
const sources = new Map();
const scratch = process.env.CUBE_COVERAGE_DIR;
for (const stem of files) {
  const name = stem + '.ts';
  const instrumenter = createInstrumenter({
    esModules: false, parserPlugins: ['typescript'], compact: false,
    coverageGlobalScope: 'globalThis', coverageGlobalScopeFunc: false,
  });
  const counters = instrumenter.instrumentSync(fs.readFileSync(path.join(root, name), 'utf8'), name);
  zero[name] = instrumenter.lastFileCoverage();
  if (scratch) sources.set(new URL('../../' + stem + '.js', import.meta.url).href, stripTypeScriptTypes(counters));
}

if (scratch) {
  registerHooks({
    load(url, context, next) {
      if (sources.has(url)) return { format: 'commonjs', source: sources.get(url), shortCircuit: true };
      return next(url, context);
    },
  });
  process.on('exit', () => fs.writeFileSync(
    path.join(scratch, process.pid + '.json'), JSON.stringify(globalThis.__coverage__ ?? {}),
  ));
} else {
  const config = ts.getParsedCommandLineOfConfigFile(path.join(root, 'tsconfig.json'), {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: diag => { throw new Error(String(diag.messageText)); } });
  if (config.errors.length) throw new Error('Unable to load the shipped compiler configuration.');
  const emitted = new Map();
  const result = ts.createProgram(config.fileNames, config.options).emit(undefined, (file, data) => {
    emitted.set(path.resolve(file), data);
  });
  if (result.emitSkipped) throw new Error('Pinned TypeScript emit skipped.');
  for (const stem of files) {
    const file = path.join(root, stem + '.js');
    if (emitted.get(file) !== fs.readFileSync(file, 'utf8')) throw new Error('Shipped JavaScript differs: ' + stem);
  }
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'chromatic-cube-coverage-'));
  try {
    const run = spawnSync(process.execPath, ['--import', fileURLToPath(import.meta.url), '--test',
      'tests/model.test.cjs', 'tests/session.test.cjs', 'tests/entry.test.cjs'],
    { cwd: root, stdio: 'inherit', env: { ...process.env, CUBE_COVERAGE_DIR: out } });
    if (run.error) throw run.error;
    if (run.status !== 0) throw new Error('Coverage tests failed.');
    const map = coverage.createCoverageMap(zero);
    const observed = new Set();
    for (const f of fs.readdirSync(out)) {
      const raw = JSON.parse(fs.readFileSync(path.join(out, f), 'utf8'));
      for (const name of Object.keys(raw)) {
        if (!Object.hasOwn(zero, name)) throw new Error('Unexpected source: ' + name);
        observed.add(name);
      }
      map.merge(raw);
    }
    if (observed.size !== files.length) throw new Error('Missing app source observations.');
    for (const kind of ['lines', 'branches']) {
      const { covered, total } = map.getCoverageSummary()[kind];
      console.log(`First-party browser app ${kind}: ${covered}/${total} (${(100 * covered / total).toFixed(2)}%)`);
    }
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}
