import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { parseMoment, stepMoment } from '../moments.mjs';

const fixtures = new URL('./fixtures/', import.meta.url);
for (const file of readdirSync(fixtures).filter(name => /^moment-.+\.json$/.test(name))) {
  test(`flagged playtest replay: ${file}`, () => {
    const report = parseMoment(readFileSync(new URL(file, fixtures), 'utf8'));
    stepMoment(report);
  });
}
