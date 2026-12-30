import { readFileSync } from 'node:fs';

const first = readFileSync(process.argv[2], 'utf8').split('\n')[0] ?? '';
const conventional =
  /^\p{Extended_Pictographic}\S* (feat|fix|chore|docs|ci|refactor|test|perf|build|style|revert)(\([a-z0-9-]+\))?!?: .+/u;
const gitGenerated = /^(Merge|Revert|fixup!|squash!) /;

if (!conventional.test(first) && !gitGenerated.test(first)) {
  console.error(
    "Commit message must be gitmoji + Conventional Commits, e.g. '✨ feat(core): add matcher' (see CLAUDE.md)",
  );
  process.exit(1);
}
