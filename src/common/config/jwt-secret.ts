import { ConfigService } from '@nestjs/config';

/**
 * Resolves JWT signing secret strictly from environment configuration.
 * Production fails fast if JWT_SECRET is missing or weak (< 32 chars).
 */
export function getJwtSecret(config: ConfigService): string {
  const secret = (config.get<string>('JWT_SECRET') ?? '').trim();
  const nodeEnv = (config.get<string>('NODE_ENV') ?? 'development').toLowerCase();

  if (!secret) {
    throw new Error('JWT_SECRET environment variable must be set (refusing hardcoded fallback).');
  }
  if (nodeEnv === 'production' && secret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production.');
  }
  return secret;
}
