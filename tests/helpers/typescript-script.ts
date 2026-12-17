import { type SpawnSyncReturns, spawnSync } from 'node:child_process';

const [nodeMajor = 0, nodeMinor = 0] = process.versions.node.split('.').map(Number);

export const supportsTypeStripping = nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 6);

export function runTypeScriptScript(
  entryPoint: string,
  cwd: string,
  environment: NodeJS.ProcessEnv,
): SpawnSyncReturns<string> {
  return spawnSync(
    process.execPath,
    ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', entryPoint],
    { cwd, encoding: 'utf8', env: environment },
  );
}
