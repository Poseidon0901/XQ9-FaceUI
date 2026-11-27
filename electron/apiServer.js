const fs = require('fs');
const http = require('http');

const MAX_BODY_BYTES = 64 * 1024;
const CORS_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
});

/**
 * Localhost HTTP API Endpoint Server for CatFace UI.
 * Reads its endpoint catalog and defaults from `src/api/faceApiSchema.json`
 * and delegates validated command execution to the renderer's schema dispatcher.
 */
class ApiServer {
  /**
   * @param {object} options
   * @param {string} options.schemaPath Path to `src/api/faceApiSchema.json`
   * @param {(reqPayload: object) => Promise<{ statusCode: number, body: object }>} options.onExecute
   * @param {(status: object) => void} [options.onStatusChange]
   */
  constructor({ schemaPath, onExecute, onStatusChange }) {
    this.schemaPath = schemaPath;
    this.onExecute = onExecute;
    this.onStatusChange = onStatusChange;

    this.schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
    this.defaultHost =
      typeof this.schema.defaultHost === 'string' && this.schema.defaultHost.trim()
        ? this.schema.defaultHost.trim()
        : '127.0.0.1';
    this.defaultPort = Number.isInteger(this.schema.defaultPort) ? this.schema.defaultPort : 5432;

    this._host = this.defaultHost;
    this._port = this.defaultPort;
    this._running = false;
    this._lastError = null;
    this._server = null;
    this._sockets = new Set();
    this._transitionLock = Promise.resolve();
  }

  _formatHostForUrl(host) {
    return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  }

  _formatBaseUrl(host, port) {
    return `http://${this._formatHostForUrl(host)}:${port}`;
  }

  getStatus() {
    return {
      running: this._running,
      host: this._host,
      defaultHost: this.defaultHost,
      port: this._port,
      defaultPort: this.defaultPort,
      url: this._running ? this._formatBaseUrl(this._host, this._port) : null,
      lastError: this._lastError,
      schemaVersion: this.schema.version || '1.0.0',
    };
  }

  getSchemaPayload() {
    const baseUrl = this._formatBaseUrl(this._host, this._port);
    return {
      ...this.schema,
      baseUrl,
      endpoints: {
        health: 'GET /health',
        schema: 'GET /schema',
        state: 'GET /state',
        call: 'POST /api/call',
        batch: 'POST /api/batch',
        action: 'POST /api/{action}',
      },
    };
  }

  _emitStatus() {
    if (typeof this.onStatusChange === 'function') {
      this.onStatusChange(this.getStatus());
    }
  }

  _normalizeHost(host) {
    if (host === undefined || host === null || (typeof host === 'string' && host.trim() === '')) {
      return this.defaultHost;
    }
    if (typeof host !== 'string') {
      return null;
    }
    let trimmed = host.trim();
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      const inner = trimmed.slice(1, -1);
      if (!inner.includes(':')) return null;
      trimmed = inner;
    }
    if (/[\s/?#@]/.test(trimmed) || trimmed.includes('://')) {
      return null;
    }
    try {
      const testUrl = new URL(`http://${this._formatHostForUrl(trimmed)}:${this.defaultPort}`);
      if (!testUrl.hostname) return null;
    } catch {
      return null;
    }
    return trimmed;
  }

  _normalizePort(port) {
    if (port === undefined || port === null || port === '') {
      return this.defaultPort;
    }
    const num = Number(port);
    if (!Number.isInteger(num) || num < 1 || num > 65535) {
      return null;
    }
    return num;
  }

  async start(portOrOptions, maybeHost) {
    const run = async () => {
      const isOpts = portOrOptions && typeof portOrOptions === 'object' && !Array.isArray(portOrOptions);
      const rawPort = isOpts ? portOrOptions.port : portOrOptions;
      const rawHost = isOpts ? portOrOptions.host : maybeHost;

      const targetHost = this._normalizeHost(rawHost !== undefined ? rawHost : this._host);
      if (targetHost === null) {
        this._lastError = 'Host must be a valid hostname or IP address.';
        this._emitStatus();
        return { ok: false, error: this._lastError, ...this.getStatus() };
      }

      const targetPort = this._normalizePort(rawPort ?? this._port);
      if (targetPort === null) {
        this._lastError = 'Port must be an integer between 1 and 65535.';
        this._emitStatus();
        return { ok: false, error: this._lastError, ...this.getStatus() };
      }

      if (this._running) {
        if (this._port === targetPort && this._host === targetHost) {
          return { ok: true, ...this.getStatus() };
        }
        await this._stopInternal();
      }

      this._lastError = null;

      return new Promise((resolve) => {
        const server = http.createServer((req, res) => {
          this._handleHttpRequest(req, res).catch((err) => {
            this._sendJson(res, 500, {
              ok: false,
              error: err?.message || 'Internal server error',
            });
          });
        });

        server.on('connection', (socket) => {
          this._sockets.add(socket);
          socket.on('close', () => {
            this._sockets.delete(socket);
          });
        });

        const onStartupError = (err) => {
          const endpointLabel = `${this._formatHostForUrl(targetHost)}:${targetPort}`;
          const message =
            err?.code === 'EADDRINUSE'
              ? `Address ${endpointLabel} is already in use.`
              : err?.code === 'EACCES'
                ? `Permission denied binding ${endpointLabel}.`
                : err?.code === 'EADDRNOTAVAIL'
                  ? `Host ${targetHost} is not available on this machine.`
                  : err?.code === 'ENOTFOUND' || err?.code === 'EAI_AGAIN'
                    ? `Could not resolve host ${targetHost}.`
                    : err?.message || String(err);

          this._server = null;
          this._running = false;
          this._lastError = message;
          this._emitStatus();
          resolve({ ok: false, error: message, ...this.getStatus() });
        };

        server.once('error', onStartupError);
        server.listen(targetPort, targetHost, () => {
          server.removeListener('error', onStartupError);
          server.on('error', (err) => {
            this._lastError = err?.message || String(err);
            this._emitStatus();
          });

          const addr = server.address();
          this._server = server;
          this._host = targetHost;
          this._port = typeof addr === 'object' && addr ? addr.port : targetPort;
          this._running = true;
          this._lastError = null;
          this._emitStatus();
          resolve({ ok: true, ...this.getStatus() });
        });
      });
    };

    const next = this._transitionLock.then(run, run);
    this._transitionLock = next.catch(() => {});
    return next;
  }

  async stop() {
    const run = async () => {
      await this._stopInternal();
      this._emitStatus();
      return { ok: true, ...this.getStatus() };
    };

    const next = this._transitionLock.then(run, run);
    this._transitionLock = next.catch(() => {});
    return next;
  }

  _stopInternal() {
    const server = this._server;
    this._server = null;
    this._running = false;

    if (!server) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      for (const socket of this._sockets) {
        try {
          socket.destroy();
        } catch {
          // ignore
        }
      }
      this._sockets.clear();

      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
      server.close(() => {
        resolve();
      });
    });
  }

  _sendJson(res, statusCode, body) {
    if (res.writableEnded) return;
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    });
    res.end(JSON.stringify(body));
  }

  _readJsonBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let totalBytes = 0;
      let tooLarge = false;

      req.on('data', (chunk) => {
        if (tooLarge) return;
        totalBytes += chunk.length;
        if (totalBytes > MAX_BODY_BYTES) {
          tooLarge = true;
          const err = new Error(`Request body exceeds ${MAX_BODY_BYTES} bytes limit.`);
          err.statusCode = 413;
          reject(err);
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });

      req.on('end', () => {
        if (tooLarge) return;
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) {
          resolve({});
          return;
        }
        try {
          resolve(JSON.parse(raw));
        } catch (err) {
          const parseErr = new Error(`Invalid JSON body: ${err.message}`);
          parseErr.statusCode = 400;
          reject(parseErr);
        }
      });

      req.on('error', (err) => {
        reject(err);
      });
    });
  }

  async _handleHttpRequest(req, res) {
    const method = (req.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || '/', this._formatBaseUrl(this._host, this._port));
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';

    if (method === 'GET' && (pathname === '/' || pathname === '/health')) {
      this._sendJson(res, 200, {
        ok: true,
        status: 'running',
        host: this._host,
        port: this._port,
        schemaVersion: this.schema.version || '1.0.0',
      });
      return;
    }

    if (method === 'GET' && (pathname === '/schema' || pathname === '/api/schema')) {
      this._sendJson(res, 200, this.getSchemaPayload());
      return;
    }

    if (method === 'GET' && (pathname === '/state' || pathname === '/api/state')) {
      const out = await this.onExecute({
        type: 'action',
        action: 'getState',
        payload: {},
        wait: true,
      });
      this._sendJson(res, out.statusCode, out.body);
      return;
    }

    if (method === 'POST' && pathname === '/api/call') {
      let body;
      try {
        body = await this._readJsonBody(req);
      } catch (err) {
        this._sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
        return;
      }

      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        this._sendJson(res, 400, { ok: false, error: 'Request body must be a JSON object.' });
        return;
      }

      const action = body.action ?? body.method;
      const payload = body.args !== undefined ? body.args : (body.params ?? {});
      const wait = body.wait !== undefined ? Boolean(body.wait) : parsedUrl.searchParams.get('wait') !== 'false';

      const out = await this.onExecute({
        type: 'action',
        action,
        payload,
        wait,
      });
      this._sendJson(res, out.statusCode, out.body);
      return;
    }

    if (method === 'POST' && pathname === '/api/batch') {
      let body;
      try {
        body = await this._readJsonBody(req);
      } catch (err) {
        this._sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
        return;
      }

      const out = await this.onExecute({
        type: 'batch',
        payload: body,
      });
      this._sendJson(res, out.statusCode, out.body);
      return;
    }

    if (pathname.startsWith('/api/')) {
      const action = pathname.slice('/api/'.length);
      if (action.includes('/') || !action) {
        this._sendJson(res, 404, { ok: false, error: `Route not found: ${method} ${pathname}` });
        return;
      }

      if (method !== 'POST') {
        this._sendJson(res, 405, { ok: false, error: `Method ${method} not allowed for ${pathname}. Use POST.` });
        return;
      }

      let body;
      try {
        body = await this._readJsonBody(req);
      } catch (err) {
        this._sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
        return;
      }

      const wait = parsedUrl.searchParams.get('wait') !== 'false';
      const out = await this.onExecute({
        type: 'action',
        action,
        payload: body,
        wait,
      });
      this._sendJson(res, out.statusCode, out.body);
      return;
    }

    this._sendJson(res, 404, { ok: false, error: `Route not found: ${method} ${pathname}` });
  }
}

module.exports = { ApiServer };
