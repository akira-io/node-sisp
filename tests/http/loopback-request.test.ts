import express from 'express';
import { describe, expect, it } from 'vitest';
import { request } from '../helpers/request';

describe('loopback supertest helper', () => {
  it('binds ephemeral servers on 127.0.0.1 rather than wildcard ::', async () => {
    const app = express();

    app.get('/local-address', (req, res) => {
      res.json({ localAddress: req.socket.localAddress });
    });

    const response = await request(app).get('/local-address').expect(200);

    expect(response.body.localAddress).toBe('127.0.0.1');
  });
});
