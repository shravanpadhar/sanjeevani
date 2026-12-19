/** Usage: npx tsx scripts/hash-password.ts "YourStrongPassword"  → prints ADMIN_PASSWORD_HASH_B64 */
import bcrypt from "bcryptjs";

const pw = process.argv[2];
if (!pw || pw.length < 10) {
  console.error('Usage: npx tsx scripts/hash-password.ts "a password of at least 10 characters"');
  process.exit(1);
}
const hash = bcrypt.hashSync(pw, 12);
console.log(`ADMIN_PASSWORD_HASH_B64=${Buffer.from(hash).toString("base64")}`);
