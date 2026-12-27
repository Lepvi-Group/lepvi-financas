// Script escrito dentro do index.html só roda se a CSP tiver o hash dele, senão o navegador bloqueia.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');

const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('a CSP libera cada script escrito no index.html', () => {
  const regras = ler('.htaccess').split('\n').filter((l) => l.includes('script-src'));
  const scripts = [...ler('index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(regras.length);
  for (const [, codigo] of scripts) {
    const hash = `'sha256-${crypto.createHash('sha256').update(codigo).digest('base64')}'`;
    for (const r of regras) assert.ok(r.includes(hash), 'falta o hash na CSP');
  }
});
