import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { hashPassword } from './crypto.js';
import { seed } from './domain/seedData.js';
import { log } from './observability/logger.js';
import { createMemoryRepository } from './repositories/memory.js';
import { createSqlRepository } from './repositories/sql.js';

const config = loadConfig();

// STORAGE=memory keeps everything in RAM; the default is Sequelize over DATABASE_URL (SQLite file).
const repo = config.storage === 'memory' ? createMemoryRepository() : await createSqlRepository();
if (config.seedDemoData && (await seed(repo, { hashPassword }))) log.info('seeded synthetic demo data', { 'deployment.environment.name': config.appEnv });

const app = createApp({ repo, config, staticDir: fileURLToPath(new URL('../../frontend/dist', import.meta.url)) });
app.listen(config.port, (err) => {
  if (err) {
    log.error('cannot start', { 'server.port': config.port, 'error.message': err.message });
    process.exit(1);
  }
  log.info(`Re:Trace API listening on http://localhost:${config.port}`, {
    'deployment.environment.name': config.appEnv,
    'service.version': config.version,
    storage: repo.kind,
  });
});
