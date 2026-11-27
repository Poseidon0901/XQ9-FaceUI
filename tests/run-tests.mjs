import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runElectronTests } from './electron.test.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const safeRel = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(rootDir, safeRel === path.sep || safeRel === '\\' ? 'index.html' : safeRel);
      if (!filePath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end();
        return;
      }
      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port });
    });
    server.on('error', reject);
  });
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function runBrowserFaceTests() {
  const { server, port } = await startStaticServer(PROJECT_ROOT);
  const dbgPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'neon-face-chrome-'));

  const chrome = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--remote-debugging-port=${dbgPort}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let ws = null;
  try {
    let target = null;
    for (let i = 0; i < 40; i++) {
      try {
        const resp = await fetch(`http://127.0.0.1:${dbgPort}/json/list`);
        const list = await resp.json();
        target = list.find((t) => t.type === 'page') || list[0];
        if (target) break;
      } catch {
        // retry
      }
      await wait(120);
    }
    assert.ok(target, 'Headless Chrome CDP failed to start');

    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });

    let msgId = 1;
    const call = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = msgId++;
        const onMsg = (evt) => {
          const msg = JSON.parse(String(evt.data));
          if (msg.id === id) {
            ws.removeEventListener('message', onMsg);
            if (msg.error) reject(new Error(msg.error.message));
            else resolve(msg.result);
          }
        };
        ws.addEventListener('message', onMsg);
        ws.send(JSON.stringify({ id, method, params }));
      });

    await call('Page.enable');
    await call('Runtime.enable');
    await call('Page.navigate', { url: `http://127.0.0.1:${port}/tests/verify.html` });

    let report = null;
    for (let i = 0; i < 60; i++) {
      const res = await call('Runtime.evaluate', {
        expression: 'window.__TEST_REPORT__ || null',
        returnByValue: true,
      });
      if (res.result?.value) {
        report = res.result.value;
        break;
      }
      await wait(100);
    }

    assert.ok(report, 'Browser Face Engine test report timed out');
    assert.equal(report.failed, 0, `Browser Face API tests failed: ${JSON.stringify(report)}`);

    // Also verify browser Playground loads cleanly with zero desktop bridge interference
    await call('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` });
    await wait(350);
    const pgCheck = await call('Runtime.evaluate', {
      expression: `(() => ({
        hasFace: Boolean(window.face),
        noDesktop: typeof window.desktop === 'undefined',
        panelVisible: !document.getElementById('playground-shell').classList.contains('is-panel-collapsed')
      }))()`,
      returnByValue: true,
    });
    assert.deepEqual(pgCheck.result?.value, {
      hasFace: true,
      noDesktop: true,
      panelVisible: true,
    });

    return report;
  } finally {
    try { ws?.close(); } catch {}
    chrome.kill();
    server.close();
    await wait(250);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Ignore transient Windows file locks on temp Chrome profile
    }
  }
}

console.log('1/2 Running Browser Face Engine & Playground verification...');
const browserReport = await runBrowserFaceTests();
console.log(`Browser API tests: ${browserReport.passed}/${browserReport.total} passed.`);

console.log('2/2 Running Electron desktop integration & security tests...');
const electronReport = await runElectronTests();
console.log(`Electron tests: ${electronReport.passed}/${electronReport.total} passed.`);
