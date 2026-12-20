export interface AdminConfig {
  source: 'postgres' | 'memory';
  identityUrl: string;
  downloadHost: string;
  jwksUri: string;
  postgres?: { host: string; port: number; database: string; user: string; password: string };
  kafka?: { brokers: string[]; password: string; caPath: string };
}
export function configuration(env: NodeJS.ProcessEnv = process.env): AdminConfig {
  const required = (key: string) => {
    const value = env[key];
    if (!value?.trim()) throw new Error(`Missing configuration: ${key}`);
    return value;
  };
  const source = env.DATA_SOURCE ?? 'postgres';
  if (source !== 'postgres' && source !== 'memory') throw new Error('Invalid configuration: DATA_SOURCE');
  const config: AdminConfig = { source, identityUrl: required('IDENTITY_URL'), jwksUri: required('IDENTITY_JWKS_URI'), downloadHost: required('APP_DOWNLOAD_HOST').toLowerCase() };
  const host = config.downloadHost;
  if (host.length > 253 || host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      !URL.canParse('https://' + host) || new URL('https://' + host).hostname !== host) {
    throw new Error('Invalid configuration: APP_DOWNLOAD_HOST');
  }
  for (const [key, value] of [['IDENTITY_URL', config.identityUrl], ['IDENTITY_JWKS_URI', config.jwksUri]]) {
    try { const url = new URL(value); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(); }
    catch { throw new Error(`Invalid configuration: ${key}`); }
  }
  if (source === 'postgres') {
    const port = Number(env.PGPORT ?? '5432');
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid configuration: PGPORT');
    config.postgres = { host: required('PGHOST'), port, database: required('PGDATABASE'), user: required('PGUSER'), password: required('PGPASSWORD') };
    const brokers = required('KAFKA_BOOTSTRAP').split(',').map((value) => value.trim());
    if (brokers.some((broker) => !/^[^\s:]+:[0-9]+$|^\[[0-9a-f:]+\]:[0-9]+$/i.test(broker))) throw new Error('Invalid configuration: KAFKA_BOOTSTRAP');
    config.kafka = { brokers, password: required('KAFKA_PASSWORD'), caPath: required('KAFKA_CA_PATH') };
  }
  return config;
}
export const CONFIG = Symbol('AdminConfig');
