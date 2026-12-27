// Quem adiciona à tela de início a partir de qualquer página precisa receber o ícone e o nome da Lepvi Finanças (sem isso o iPhone desenha uma letra).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const raiz = path.join(__dirname, '..');

test('toda página pública tem ícone de tela de início, manifesto e nome do aplicativo', () => {
  for (const f of fs.readdirSync(raiz).filter((n) => n.endsWith('.html') && !n.startsWith('google'))) {
    const h = fs.readFileSync(path.join(raiz, f), 'utf8');
    for (const trecho of ['rel="apple-touch-icon" href="icone-apple-180.png', 'rel="manifest" href="manifest.json', 'name="apple-mobile-web-app-title" content="Lepvi Finanças"']) assert.ok(h.includes(trecho), `${f} sem ${trecho}`);
  }
});
