/* Creates the private bucket for playtest logs and checks that the key can write, list, read and delete in it.
   Usage: PLAYTEST_GOOGLE_SERVICE_ACCOUNT='{...}' npx tsx scripts/playtest/setup.ts */
import { deleteObject, ensureBucket, getObject, listObjects, playtestBucket, putObject } from "../../src/server/playtestStore";

async function main() {
  console.log(`${playtestBucket()}: ${await ensureBucket()}`);
  const name = `setup-check/${crypto.randomUUID()}.json`;
  await putObject(name, "\"ok\"");
  if (!(await listObjects("setup-check/")).includes(name) || await getObject(name) !== "\"ok\"") throw new Error("The bucket did not return what was written.");
  await deleteObject(name);
  console.log("write, list, read and delete work");
}

void main().catch((error) => { console.error(error); process.exit(1); });
