import { createReadStream } from 'node:fs';
import { parseArgs } from 'node:util';
import { momentLimit, parseMoment, stepMoment } from '../moments.mjs';

const usage = 'Usage: node scripts/replay-moment.mjs <moment.json> [--before]';
try {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    before: { type: 'boolean' }, help: { type: 'boolean' },
  } });
  if (values.help) {
    console.log(usage + '\nReplays one decision and prints its verified game state. Use --before for the starting state.');
  } else {
    if (positionals.length !== 1) throw new Error(usage);
    const chunks = [];
    for await (const chunk of createReadStream(positionals[0], { end: momentLimit })) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    if (bytes.length > momentLimit) throw new Error('The playtest moment exceeds 1 MiB.');
    const report = parseMoment(bytes.toString('utf8'));
    const state = values.before ? report.before : stepMoment(report);
    console.log(JSON.stringify(state, null, 2));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
