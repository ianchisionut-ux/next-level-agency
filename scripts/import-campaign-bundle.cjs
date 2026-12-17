"use strict";

// The one-off 17 December import is complete and has since been reviewed again.
// The owner deleted posts from that batch. Replaying its source bundle would
// silently recreate those posts and approve them for automatic publication.
// Keep this build entry point inert and fail closed for any requested replay.
// A future import needs a new, separately reviewed task; this file must never
// load the archived importer, upload assets or connect to a database again.
async function main() {
  if (!process.env.SIGNAL_CAMPAIGN_IMPORT) return;
  throw new Error(
    "Campaign import retired: the completed 2026-12-17 batch must not be replayed. " +
    "It contains posts subsequently deleted by the owner and editorial instructions " +
    "that must remain outside public captions. Prepare a new reviewed import instead.",
  );
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { main };
