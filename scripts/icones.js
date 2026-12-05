const { chromium } = require('playwright');
const fs = require('fs'); const raiz = require('path').join(__dirname, '..') + '/';
(async () => {
  const b = await chromium.launch({ channel: 'chrome' }); const p = await b.newPage();
  /* desenhado em canvas (a captura de tela em janela pequena saía repetida e cortada) */
  for (const [nome, t, e] of [['icone-192.png', 192, 2.8], ['icone-512.png', 512, 2.8], ['icone-recorte-512.png', 512, 2.3], ['icone-apple-180.png', 180, 2.8]]) {
    const url = await p.evaluate(([t, e]) => { const c = document.createElement('canvas'); c.width = c.height = t; const x = c.getContext('2d'); x.scale(t / 512, t / 512); x.fillStyle = '#0D0D0F'; x.fillRect(0, 0, 512, 512); x.translate(256 - 50 * e, 256 - 50 * e); x.scale(e, e); x.fillStyle = '#fff'; x.fill(new Path2D('M10 24L34 0V64L46 76H90L66 100H10Z')); x.fill(new Path2D('M60 26H84V50H60Z')); 
      /* gorro de Natal sobre o topo do L (tirar depois das festas: apagar este bloco e rodar de novo) */
      const vermelho = x.createLinearGradient(0, -24, 30, 22); vermelho.addColorStop(0, '#FF4B4B'); vermelho.addColorStop(1, '#C4121F');
      x.fillStyle = vermelho; x.fill(new Path2D('M6 21C6 9 4 2 -3 8L-12 5C-9 -16 8 -27 22 -21C31 -18 36 -11 35 -3Z'));
      x.strokeStyle = '#9E0E1A'; x.lineWidth = 1.6; x.lineCap = 'round'; x.stroke(new Path2D('M-3 8C0 -4 8 -9 17 -8'));
      x.strokeStyle = '#fff'; x.lineCap = 'round'; x.lineWidth = 10; x.stroke(new Path2D('M6 23L36 -4'));
      x.strokeStyle = 'rgba(13,13,15,.18)'; x.lineWidth = 1; x.stroke(new Path2D('M10 25L39 -1'));
      x.fillStyle = '#fff'; x.beginPath(); x.arc(-8, 9, 7.5, 0, 7); x.fill();
      return c.toDataURL('image/png'); }, [t, e]);
    fs.writeFileSync(raiz + nome, Buffer.from(url.split(',')[1], 'base64'));
  }
  await b.close();
})();
