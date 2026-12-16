import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'node-sisp-release-'));
try {
  const [artifact] = JSON.parse(
    execFileSync('npm', ['pack', '--json', '--pack-destination', dir], { encoding: 'utf8' }),
  );
  const manifest = join(dir, 'package.json');
  writeFileSync(manifest, JSON.stringify({ private: true }));
  execFileSync(
    'npm',
    [
      'install',
      '--ignore-scripts',
      '--omit=optional',
      '--legacy-peer-deps',
      '--no-audit',
      join(dir, artifact.filename),
    ],
    { cwd: dir, stdio: 'inherit' },
  );

  const { createStatelessSisp } = createRequire(manifest)('@akira-io/sisp');
  const sisp = createStatelessSisp({
    posId: '90051',
    posAutCode: 'SYNTHETIC_LOCAL_ONLY',
    sandbox: true,
    baseUrl: 'http://127.0.0.1:3000',
  });
  try {
    const request = {
      ip: '127.0.0.1',
      method: 'POST',
      path: '/sisp/sandbox',
      headers: {},
      query: {},
      body: { merchantRef: 'R1', merchantSession: 'S1', amount: '125.50' },
    };
    const chooser = await sisp.handlers.handleSandbox(request);
    assert.equal(chooser.type, 'html');
    assert.doesNotMatch(chooser.html, /onload=/);
    for (const status of ['success', 'failed', 'cancelled', 'tampered']) {
      assert.ok(chooser.html.includes(`value='${status}'`), `Missing ${status} choice`);
    }
    const cancel = await sisp.handlers.handleSandbox({
      ...request,
      body: { ...request.body, status: 'cancelled' },
    });
    assert.equal(cancel.type, 'html');
    assert.match(cancel.html, /action='http:\/\/127\.0\.0\.1:3000\/sisp\/callback'/);
    assert.match(cancel.html, /name='UserCancelled' value='true'/);
    assert.doesNotMatch(cancel.html, /name='messageType'/);
  } finally {
    await sisp.destroy();
  }
} finally {
  rmSync(dir, { force: true, recursive: true });
}
