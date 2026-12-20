/* Fundo animado das aberturas dos produtos (data-fundo="hub|financas|leads|apps").
   Tudo desenhado no navegador (sem vídeo para baixar): luzes em movimento, feixes e cartões do produto passando em profundidade.
   Para quando a seção sai da tela ou a aba fica escondida; com "reduzir movimento", vira uma imagem parada. */
(function () {
  "use strict";
  var TEMAS = {
    hub: { cores: ["#2D4BFF", "#8A3DFF", "#C04DFF"], cartoes: [["Venda paga", "R$ 1.250"], ["Novo cliente", "no CRM"], ["Estoque", "baixo: repor"], ["Agenda", "3 horários"], ["Caixa", "fechado"], ["Nota fiscal", "emitida"]] },
    financas: { cores: ["#0FBF8A", "#2D4BFF", "#8A3DFF"], cartoes: [["Conta de luz", "vence amanhã"], ["Cartão", "fatura aberta"], ["Salário", "recebido"], ["Meta", "guardar"], ["Boleto", "pago"], ["Resumo", "da semana"]] },
    leads: { cores: ["#FF7A45", "#C04DFF", "#2D4BFF"], cartoes: [["Empresa", "encontrada"], ["Cidade", "filtrada"], ["Segmento", "escolhido"], ["Contato", "na lista"], ["Planilha", "pronta"], ["Mapa", "da região"]] },
    apps: { cores: ["#C04DFF", "#2D4BFF", "#0FBF8A"], cartoes: [["Music", "tocando agora"], ["Travel", "próxima viagem"], ["Finanças", "em dia"], ["News", "edição de hoje"], ["Hub", "seu negócio"], ["No celular", "e no computador"]] },
  };

  var css = document.createElement("style");
  var claras = ".com-fundo.cab-pagina,.com-fundo.seg-abre";
  function cada(sufixo) { return claras.split(",").map(function (c) { return c + " " + sufixo; }).join(","); }
  css.textContent =
    ".com-fundo{position:relative;overflow:hidden;isolation:isolate}" +
    claras + "{background:#0D0D0F!important;color:#fff}" +
    ".com-fundo>canvas.fundo-vivo{position:absolute;inset:0;width:100%;height:100%;z-index:0;pointer-events:none}" +
    ".com-fundo>.fundo-veu{position:absolute;inset:0;z-index:0;pointer-events:none;background:linear-gradient(90deg,rgba(13,13,15,.72) 0%,rgba(13,13,15,.38) 48%,rgba(13,13,15,0) 100%)}" +
    ".com-fundo>.container{position:relative;z-index:1}" +
    ".com-fundo.cab-pagina::after{display:none}" +
    [cada("h1"), cada("p"), cada("li"), cada("small"), cada("strong"), cada("a:not(.btn)")].join(",") + "{color:#fff}" +
    cada(".cab-pagina__rotulo") + "{color:#B9C3FF}" +
    cada(".btn--linha") + "," + cada(".btn--contorno") + "{color:#fff;border-color:rgba(255,255,255,.5)}" +
    "@media(max-width:760px){.com-fundo>.fundo-veu{background:rgba(13,13,15,.3)}}";
  document.head.appendChild(css);

  var parado = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function sorte(a, b) { return a + Math.random() * (b - a); }

  function montar(secao) {
    var tema = TEMAS[secao.getAttribute("data-fundo")] || TEMAS.hub;
    var tela = document.createElement("canvas");
    var ctx = tela.getContext("2d");
    if (!ctx) return;
    tela.className = "fundo-vivo";
    tela.setAttribute("aria-hidden", "true");
    var veu = document.createElement("div");
    veu.className = "fundo-veu";
    veu.setAttribute("aria-hidden", "true");
    secao.classList.add("com-fundo");
    secao.insertBefore(veu, secao.firstChild);
    secao.insertBefore(tela, veu);

    var L = 0, A = 0, cartoes = [], riscos = [], mouse = { x: 0, y: 0 }, visivel = true, quadro = 0, antes = 0, tempo = 0;

    function medir() {
      var r = secao.getBoundingClientRect();
      if (Math.abs(r.width - L) < 2 && Math.abs(r.height - A) < 2) return;
      L = r.width; A = r.height;
      var d = Math.min(window.devicePixelRatio || 1, 1.5);
      tela.width = Math.round(L * d); tela.height = Math.round(A * d);
      ctx.setTransform(d, 0, 0, d, 0, 0);
      var celular = L < 760;
      cartoes = tema.cartoes.slice(0, celular ? 4 : 6).map(function (c, i, todos) {
        return { titulo: c[0], texto: c[1], x: celular ? sorte(0, L) : L * 0.5 + (i % 3) * L * 0.18 + sorte(-20, 40), y: (A / todos.length) * i + sorte(-20, 40), z: sorte(0.6, 1.1), giro: sorte(-0.14, 0.14), fase: sorte(0, 6.3) };
      });
      riscos = [];
      for (var i = 0; i < (celular ? 22 : 55); i++) riscos.push({ x: sorte(0, L), y: sorte(0, A), v: sorte(60, 260), c: sorte(14, 70), a: sorte(0.12, 0.5) });
      if (parado) desenhar(0);
    }

    function desenhar(dt) {
      tempo += dt;
      ctx.clearRect(0, 0, L, A);
      ctx.globalCompositeOperation = "lighter";
      tema.cores.forEach(function (cor, i) {
        var x = L * (0.66 + 0.26 * Math.sin(tempo * (0.23 + i * 0.07) + i * 2.1)) + mouse.x * 24;
        var y = A * (0.5 + 0.42 * Math.cos(tempo * (0.19 + i * 0.05) + i)) + mouse.y * 18;
        var raio = Math.max(L, A) * (0.34 + 0.05 * Math.sin(tempo * 0.7 + i));
        var g = ctx.createRadialGradient(x, y, 0, x, y, raio);
        g.addColorStop(0, cor + "B3"); g.addColorStop(1, cor + "00");
        ctx.fillStyle = g; ctx.fillRect(0, 0, L, A);
      });
      ctx.lineWidth = 1.4; ctx.lineCap = "round";
      riscos.forEach(function (r) {
        r.x += r.v * dt; r.y -= r.v * dt * 0.34;
        if (r.x - r.c > L || r.y + r.c < 0) { r.x = sorte(-L * 0.4, L * 0.6); r.y = A + sorte(0, A * 0.5); }
        ctx.strokeStyle = "rgba(190,200,255," + r.a + ")";
        ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x - r.c, r.y + r.c * 0.34); ctx.stroke();
      });
      ctx.globalCompositeOperation = "source-over";
      cartoes.forEach(function (c) {
        c.y -= dt * 26 * c.z;
        if (c.y < -90) c.y = A + 40;
        var w = 172 * c.z, h = 66 * c.z;
        ctx.save();
        ctx.translate(c.x + mouse.x * 40 * c.z + Math.sin(tempo * 0.8 + c.fase) * 12, c.y + mouse.y * 26 * c.z);
        ctx.rotate(c.giro + Math.sin(tempo * 0.5 + c.fase) * 0.04);
        ctx.globalAlpha = Math.min(1, 0.35 + c.z * 0.55);
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2, w, h, 14 * c.z); else ctx.rect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = "rgba(255,255,255,.14)"; ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,.28)"; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = tema.cores[Math.floor(c.fase) % tema.cores.length];
        ctx.beginPath(); ctx.arc(-w / 2 + 20 * c.z, 0, 7 * c.z, 0, 6.3); ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.font = "600 " + 13 * c.z + "px Outfit, system-ui, sans-serif";
        ctx.fillText(c.titulo, -w / 2 + 36 * c.z, -4 * c.z);
        ctx.fillStyle = "rgba(255,255,255,.72)";
        ctx.font = 12 * c.z + "px Outfit, system-ui, sans-serif";
        ctx.fillText(c.texto, -w / 2 + 36 * c.z, 15 * c.z);
        ctx.restore();
      });
    }

    function passo(agora) {
      quadro = 0;
      if (!visivel || document.hidden) return;
      desenhar(antes ? Math.min(0.05, (agora - antes) / 1000) : 0.016);
      antes = agora;
      quadro = requestAnimationFrame(passo);
    }
    function ligar() { if (!parado && !quadro && visivel && !document.hidden) { antes = 0; quadro = requestAnimationFrame(passo); } }

    medir();
    if (window.ResizeObserver) new ResizeObserver(medir).observe(secao);
    if (window.IntersectionObserver) new IntersectionObserver(function (e) { visivel = e[0].isIntersecting; ligar(); }).observe(secao);
    document.addEventListener("visibilitychange", ligar);
    secao.addEventListener("pointermove", function (e) {
      var r = secao.getBoundingClientRect();
      mouse.x = (e.clientX - r.left) / r.width - 0.5; mouse.y = (e.clientY - r.top) / r.height - 0.5;
    }, { passive: true });
    ligar();
  }

  Array.prototype.forEach.call(document.querySelectorAll("[data-fundo]"), montar);
})();
