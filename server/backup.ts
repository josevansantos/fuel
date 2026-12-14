// Consistent copy of the SQLite database while the app runs (online backup
// API; safe with WAL). Usage: node --import tsx server/backup.ts <destino.db>
import Database from 'better-sqlite3';

const source = process.env.FUEL_DB_PATH ?? '/data/fuel.db';
const target = process.argv[2];
if (!target) {
  console.error('Uso: node --import tsx server/backup.ts <arquivo-de-destino.db>');
  process.exit(1);
}

const db = new Database(source, { readonly: true, fileMustExist: true });
await db.backup(target);
db.close();
console.log(`Backup de ${source} gravado em ${target}`);
