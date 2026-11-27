import pino from 'pino';
import { config } from '../config';

export const logger = pino({
  level: process.env.DEBUG_LOG ? "error" : config.NODE_ENV === "test" ? "silent" : config.LOG_LEVEL,
  base: { service: 'api' },
  // Never write credentials or clinical content to logs.
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]', '*.password', '*.token', '*.refreshToken',
      '*.medicalHistory', '*.body', '*.address', '*.phone', '*.email', '*.dateOfBirth'],
    censor: '[redacted]',
  },
});
