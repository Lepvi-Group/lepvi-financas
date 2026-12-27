const { chromium } = require('playwright');
const fs = require('fs'); const raiz = require('path').join(__dirname, '..') + '/';
(async () => {
  const b = await chromium.launch({ channel: 'chrome' }); const p = await b.newPage();
  /* desenhado em canvas (a captura de tela em janela pequena saía repetida e cortada) */
  for (const [nome, t, e] of [['icone-192.png', 192, 2.8], ['icone-512.png', 512, 2.8], ['icone-recorte-512.png', 512, 2.3], ['icone-apple-180.png', 180, 2.8]]) {
    const url = await p.evaluate(([t, e]) => { const c = document.createElement('canvas'); c.width = c.height = t; const x = c.getContext('2d'); x.scale(t / 512, t / 512); x.fillStyle = '#0D0D0F'; x.fillRect(0, 0, 512, 512); x.translate(256 - 50 * e, 256 - 50 * e); x.scale(e, e); x.fillStyle = '#fff'; x.fill(new Path2D('M10 24L34 0V64L46 76H90L66 100H10Z')); x.fill(new Path2D('M60 26H84V50H60Z'));
      return c.toDataURL('image/png'); }, [t, e]);
    fs.writeFileSync(raiz + nome, Buffer.from(url.split(',')[1], 'base64'));
  }
  await b.close();
})();
