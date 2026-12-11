import { CINECODE_VERSION } from "../../version.js";
import { runReport } from "../output/run-report.js";

/** Reports Cinecode licensing metadata in both machine JSON and human output modes. */
export async function licenseCommand(): Promise<void> {
  const payload = {
    license: "MIT",
    spdx: "MIT",
    version: CINECODE_VERSION,
    summary: "Cinecode is MIT licensed.",
  };
  runReport.result(payload);
  if (!runReport.isMachine()) {
    runReport.diagnostic("Cinecode is MIT licensed (SPDX: MIT).");
  }
}
