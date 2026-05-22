import './env';

const DEFAULT_JWT_SECRET = 'change-me-in-production';

function parseCorsAllowlist(value: string | undefined): string[] {
  if (!value) {
    return [];
  }

  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export interface AppConfig {
  nodeEnv: string;
  isTest: boolean;
  isDevelopment: boolean;
  jwtSecret: string;
  corsAllowlist: string[];
  port: number;
  host: string;
}

export function getConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV || 'development';
  const isTest = nodeEnv === 'test' || Boolean(env.VITEST);
  const isDevelopment = nodeEnv === 'development';
  const jwtSecret = env.JWT_SECRET || DEFAULT_JWT_SECRET;
  const corsAllowlist = parseCorsAllowlist(env.CORS_ALLOWLIST);
  const port = Number(env.PORT) || 3001;
  const host = env.HOST || (isTest ? '127.0.0.1' : '0.0.0.0');

  if (!isTest) {
    if (!env.JWT_SECRET || jwtSecret === DEFAULT_JWT_SECRET) {
      throw new Error('JWT_SECRET must be explicitly configured outside test environment');
    }

    if (!env.NODE_ENV) {
      throw new Error('NODE_ENV must be explicitly configured outside test environment');
    }

    if (corsAllowlist.length === 0) {
      throw new Error('CORS_ALLOWLIST must contain at least one allowed origin outside test environment');
    }
  }

  return {
    nodeEnv,
    isTest,
    isDevelopment,
    jwtSecret,
    corsAllowlist,
    port,
    host,
  };
}

export function getDefaultJwtSecret(): string {
  return DEFAULT_JWT_SECRET;
}
