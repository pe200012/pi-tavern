import http from 'node:http';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

const port = Number(process.env.PORT || 8020);
const logPath = process.env.LOG_PATH || '.audit/st/fake-openai-calls.jsonl';
mkdirSync(dirname(logPath), { recursive: true });

function append(event) {
  const record = { ts: new Date().toISOString(), ...event };
  writeFileSync(logPath, `${JSON.stringify(record)}\n`, { flag: 'a' });
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { body = raw; }
    append({ method: req.method, url: req.url, headers: req.headers, body });

    if (req.method === 'GET' && /\/v1\/models$/.test(req.url || '')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'audit-model', object: 'model', owned_by: 'local-audit' }] }));
      return;
    }

    if (req.method === 'POST' && /\/v1\/chat\/completions$/.test(req.url || '')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        id: `chatcmpl-audit-${Date.now()}`,
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: body?.model || 'audit-model',
        choices: [{
          index: 0,
          message: { role: 'assistant', content: 'AUDIT_FAKE_RESPONSE' },
          finish_reason: 'stop',
        }],
        usage: { prompt_tokens: 0, completion_tokens: 3, total_tokens: 3 },
      }));
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`fake-openai listening on http://127.0.0.1:${port}, log=${logPath}`);
});
