const crypto = require("node:crypto");
const { Pool } = require("pg");

const EMAIL = process.env.OWNER_EMAIL || "owner@neo-financial.local";
const USERNAME = process.env.OWNER_USERNAME || `neo-${crypto.randomBytes(4).toString("hex")}`;
const PASSWORD = crypto.randomBytes(18).toString("base64url");

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("base64");
  const derived = crypto.scryptSync(password, salt, 64).toString("base64");
  return `scrypt$${salt}$${derived}`;
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required.");
  }
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false
  });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS auth_sessions (
      id TEXT PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  const passwordHash = hashPassword(PASSWORD);
  await pool.query(
    `INSERT INTO users (email, username, password_hash)
     VALUES ($1, $2, $3)
     ON CONFLICT (email) DO UPDATE
     SET username = EXCLUDED.username, password_hash = EXCLUDED.password_hash`,
    [EMAIL, USERNAME, passwordHash]
  );
  await pool.end();
  console.log("Owner account created.");
  console.log(`Username: ${USERNAME}`);
  console.log(`Email: ${EMAIL}`);
  console.log(`Password: ${PASSWORD}`);
  console.log("Save these credentials now. The password cannot be recovered from the database.");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
