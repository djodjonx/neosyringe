// Starts the built pilot on PORT (default 3000) and drains it on SIGTERM. Guide: docs/guide/production-http.md.
import { start } from './dist/pilot.mjs';

const pilot = await start({ report: (error) => console.error(error), port: Number(process.env.PORT ?? 3000) });
console.log(`listening ${pilot.port}`);

process.once('SIGTERM', async () => {
  // The deadline is the operator's: how long a shutdown may take before the handlers still running are given up on.
  const result = await pilot.shutdown({ deadline: AbortSignal.timeout(10_000) });
  console.log(JSON.stringify(result));
  process.exit(0);
});
