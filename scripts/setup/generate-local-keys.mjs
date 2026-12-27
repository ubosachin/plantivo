import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const envPath = path.join(rootDir, ".env");

function generateLocalKeys() {
  const mfaKeyHex = crypto.randomBytes(32).toString("hex");
  const signingSecret = crypto.randomBytes(32).toString("hex");

  if (!fs.existsSync(envPath)) {
    console.log(
      JSON.stringify({
        ok: true,
        updatedEnv: false,
        reason: ".env not found; run pnpm setup:local first",
      }),
    );
    return;
  }

  let content = fs.readFileSync(envPath, "utf8");
  let modified = false;

  if (!/^MFA_ENCRYPTION_KEY=/m.test(content)) {
    content += `\nMFA_ENCRYPTION_KEY=${mfaKeyHex}\nMFA_ENCRYPTION_KEY_VERSION=v1\n`;
    modified = true;
  }
  if (!/^STORAGE_SIGNING_SECRET=/m.test(content)) {
    content += `STORAGE_SIGNING_SECRET=${signingSecret}\n`;
    modified = true;
  }

  if (modified) {
    fs.writeFileSync(envPath, content, { mode: 0o600 });
  }

  console.log(
    JSON.stringify({
      ok: true,
      updatedEnv: modified,
      message: modified
        ? "Populated missing local encryption keys in .env without modifying existing keys."
        : "Existing local encryption keys preserved.",
    }),
  );
}

generateLocalKeys();
