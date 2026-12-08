import dotenv from 'dotenv';
import express from 'express';
import request from 'supertest';
import { createApp } from '../src/app';
import { checkDatabaseConnection, disconnectPrisma } from '../src/database/prisma';
import { errorHandler } from '../src/middleware/errorHandler';
import { AppError } from '../src/utils/errors';
import { getTestEnv } from './helpers/testDb';

dotenv.config();

describe('Express Foundation, Health, Readiness & Error Handling', () => {
  const testEnv = getTestEnv();

  afterAll(async () => {
    await disconnectPrisma();
  });

  it('GET /api/v1/health returns 200 and security/request-id headers', async () => {
    const app = createApp({ env: testEnv });
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.service).toBe('taskflow-api');
    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('GET /api/v1/health/ready returns 200 against live PostgreSQL', async () => {
    const app = createApp({ env: testEnv });
    const dbOk = await checkDatabaseConnection();
    expect(dbOk).toBe(true);

    const res = await request(app).get('/api/v1/health/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        status: 'ready',
        database: 'connected',
        timestamp: expect.any(String),
      },
    });
  });

  it('GET /api/v1/health/ready returns 503 when database check fails', async () => {
    const app = createApp({
      env: testEnv,
      healthDeps: { checkDb: async () => false },
    });

    const res = await request(app).get('/api/v1/health/ready');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database dependency is not ready',
      },
    });
  });

  it('returns 404 NOT_FOUND in standard envelope for unknown routes', async () => {
    const app = createApp({ env: testEnv });
    const res = await request(app).get('/api/v1/nonexistent');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('returns 400 VALIDATION_ERROR on malformed JSON body', async () => {
    const app = createApp({ env: testEnv });
    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"invalidJson": ');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('hides internal error messages in production mode', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const app = express();
      app.get('/boom', () => {
        throw new Error('sensitive db password leak');
      });
      app.use(errorHandler);

      const res = await request(app).get('/boom');
      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe('INTERNAL_ERROR');
      expect(res.body.error.message).toBe('An unexpected error occurred');
      expect(JSON.stringify(res.body)).not.toContain('sensitive');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('formats AppError cleanly', async () => {
    const app = express();
    app.get('/app-err', () => {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Cannot skip IN_PROGRESS');
    });
    app.use(errorHandler);

    const res = await request(app).get('/app-err');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'INVALID_STATE_TRANSITION',
        message: 'Cannot skip IN_PROGRESS',
      },
    });
  });
});
