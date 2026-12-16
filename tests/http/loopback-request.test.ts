import { createServer } from 'node:http';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { request } from '../helpers/request';

describe('loopback supertest helper', () => {
  it('binds ephemeral servers on 127.0.0.1 rather than wildcard :: or 0.0.0.0', async () => {
    const app = express();
    const server = createServer(app);

    app.get('/local-address', (req, res) => {
      const address = server.address();

      res.json({
        localAddress: req.socket.localAddress,
        boundAddress: address && typeof address === 'object' ? address.address : null,
      });
    });

    const response = await request(server).get('/local-address').expect(200);

    expect(response.body).toEqual({
      localAddress: '127.0.0.1',
      boundAddress: '127.0.0.1',
    });
  });
});
