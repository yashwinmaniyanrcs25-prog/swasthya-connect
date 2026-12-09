import dotenv from "dotenv";
import readline from "readline";
import { bootstrapAdminAccount } from "../services/adminBootstrapService.js";
import { ensureDataFiles } from "../services/dataStore.js";

dotenv.config();
ensureDataFiles();

function promptLine(rl, question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(answer));
  });
}

async function main() {
  let name = (process.env.ADMIN_NAME || "").trim();
  let email = (process.env.ADMIN_EMAIL || "").trim();
  let password = process.env.ADMIN_PASSWORD || "";

  if (!name || !email || !password) {
    if (!process.stdin.isTTY) {
      console.error(
        "Missing ADMIN_NAME, ADMIN_EMAIL, or ADMIN_PASSWORD environment variables in non-interactive mode."
      );
      process.exit(1);
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      if (!name) name = (await promptLine(rl, "Admin Full Name: ")).trim();
      if (!email) email = (await promptLine(rl, "Admin Email: ")).trim();
      if (!password) {
        password = await promptLine(rl, "Admin Password (min 10 characters): ");
      }
    } finally {
      rl.close();
    }
  }

  const created = await bootstrapAdminAccount({ name, email, password });
  console.log("Administrator account created successfully:");
  console.log(`  ID:    ${created.id}`);
  console.log(`  Name:  ${created.name}`);
  console.log(`  Email: ${created.email}`);
  console.log(`  Role:  ${created.role}`);
}

main().catch((err) => {
  console.error(`Admin bootstrap failed: ${err.message}`);
  process.exit(1);
});
