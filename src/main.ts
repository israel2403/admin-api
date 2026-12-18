import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configuration } from './data/config.js';
import { configureApp } from './common/configure-app.js';

async function bootstrap() {
  configuration();
  const app = await NestFactory.create(AppModule, { abortOnError: false });
  configureApp(app);
  app.enableShutdownHooks();
  // Local runs stay on loopback; the container image sets HOST=0.0.0.0.
  await app.listen(process.env.PORT ?? 3000, process.env.HOST ?? '127.0.0.1');
}
try {
  await bootstrap();
} catch (error) {
  const message = error instanceof Error && /^(Missing|Invalid) configuration: [A-Z_]+$/.test(error.message)
    ? error.message : 'Admin API startup failed';
  console.error(message);
  process.exit(1);
}
