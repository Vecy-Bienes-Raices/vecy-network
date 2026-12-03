import "dotenv/config";
import { sanitizeExistingCatalogAntiBypass } from "../server/_core/jania/antiBypassMaintenance";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const result = await sanitizeExistingCatalogAntiBypass({ dryRun });
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}

main().catch((err) => {
  console.error("[clean_existing_flyers_and_contacts_v34_53] Error:", err);
  process.exit(1);
});
