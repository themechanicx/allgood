import 'dotenv/config';
import { startServer } from './bootstrap.js';
import { createLogger } from './lib/logger.js';

const logger = createLogger({ level: 'info' });

startServer({ logger }).catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
