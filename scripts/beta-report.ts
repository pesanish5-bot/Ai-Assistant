import { formatBetaReport, readBetaReport } from "../core/betaReport.ts";
import { resolveUltronDataDir } from "../core/dataDir.ts";

const args = process.argv.slice(2);
const days = !args.length ? 7
  : args.length === 2 && args[0] === "--days" && /^[1-9][0-9]?$/.test(args[1]) ? Number(args[1]) : 0;

if (days < 1 || days > 90) {
  console.error("Usage: node scripts/beta-report.ts [--days N] (N must be an integer from 1 to 90).");
  process.exitCode = 2;
} else {
  try {
    console.log(formatBetaReport(await readBetaReport(resolveUltronDataDir(), days)));
  } catch {
    // Filesystem errors can contain private paths. Report failure without echoing it.
    console.error("Could not read Ultron's beta report logs. Check local log access and retry.");
    process.exitCode = 1;
  }
}
