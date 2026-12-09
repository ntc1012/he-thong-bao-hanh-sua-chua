import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const path = '.local-data/p0-test.env';
mkdirSync('.local-data', { recursive: true });
if (!existsSync(path)) {
  const keys = ['CUSTOMER_DB_PASSWORD', 'AUTH_DB_PASSWORD', 'DEVICE_DB_PASSWORD', 'WARRANTY_DB_PASSWORD', 'TICKET_DB_PASSWORD', 'TECHNICIAN_DB_PASSWORD', 'PARTS_DB_PASSWORD', 'NOTIFICATION_DB_PASSWORD', 'JWT_SECRET', 'SERVICE_KEY', 'ADMIN_PASSWORD', 'RECEPTION_PASSWORD'];
  const settings = {
    COMPOSE_PROJECT_NAME: 'repair-system-p0-test', GATEWAY_PORT: 18080, FRONTEND_PORT: 15173,
    API_BASE_URL: 'http://127.0.0.1:18080', E2E_BASE_URL: 'http://127.0.0.1:15173',
    ALLOW_TEST_DATA: 1, QUOTE_RESPONSE_DAYS: 7,
  };
  writeFileSync(path, [...keys.map((key) => key + '=' + randomBytes(24).toString('hex')), ...Object.entries(settings).map(([key, value]) => key + '=' + value)].join('\n') + '\n', { flag: 'wx' });
  console.log('Created isolated test settings:', path);
} else console.log('Kept existing isolated test settings:', path);
