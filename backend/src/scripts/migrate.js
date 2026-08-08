const fs = require("fs");
const path = require("path");
const { Client } = require("pg");
require("dotenv").config();

const client = new Client({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

async function migrate() {
  try {
    await client.connect();
    console.log("✅ Connected to PostgreSQL");

    const migrationFolder = path.join(__dirname, "../../migrations");

    // Read and run all .sql files in the migrations directory in alphabetical/chronological order
    const files = fs.readdirSync(migrationFolder)
      .filter(file => file.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const filePath = path.join(migrationFolder, file);

      if (!fs.existsSync(filePath)) {
        console.log(`⚠️ Skipping ${file} (not found)`);
        continue;
      }

      console.log(`🚀 Running ${file}`);

      const sql = fs.readFileSync(filePath, "utf8");

      await client.query(sql);

      console.log(`✅ ${file} completed`);
    }

    console.log("\n🎉 All migrations completed successfully.");
  } catch (err) {
    console.error("\n❌ Migration Failed");
    console.error(err);
  } finally {
    await client.end();
  }
}

migrate();