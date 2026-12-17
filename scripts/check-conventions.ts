import { checkConventions, formatFindings } from './conventions/run.ts';

const findings = checkConventions({
  root: process.cwd(),
  base: process.env.CONVENTIONS_BASE ?? 'origin/main',
  head: process.env.CONVENTIONS_HEAD ?? 'HEAD',
  pullRequestTitle: process.env.PR_TITLE,
  pullRequestBody: process.env.PR_BODY,
});

if (findings.length > 0) {
  process.stderr.write(
    `${formatFindings(findings)}\n\n${findings.length} convention violation(s).\n`,
  );
  process.exit(1);
}

process.stdout.write('Conventions check passed.\n');
