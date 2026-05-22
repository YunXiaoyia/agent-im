const { PrismaClient } = require('@prisma/client');
const fs = require('fs');
const path = require('path');

const prisma = new PrismaClient();

async function main() {
  const sqlPath = path.join(__dirname, '../../e2e/scripts/seed-e2e.sql');
  const sqlContent = fs.readFileSync(sqlPath, 'utf8');

  // Split by semicolon, filter out empty lines/statements and SQL comments
  const statements = sqlContent
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith('--'));

  console.log(`Executing ${statements.length} SQL statements...`);

  // Execute each statement sequentially
  for (const stmt of statements) {
    await prisma.$executeRawUnsafe(stmt);
  }

  console.log('E2E Seed completed successfully!');
}

main()
  .catch((e) => {
    console.error('Failed to seed database:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
