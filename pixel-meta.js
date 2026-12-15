/* Pixel da Meta (anúncios da Lepvi). Só carrega depois do aceite de cookies; a escolha fica neste aparelho.
   Sem coleta automática de botões e dados da página (autoConfig desligado): só a visita. Não usar em telas logadas. */
(function () {
  var ID = "1520346896673022", CHAVE = "lepvi-cookies";
  if (location.search && /[?&](token|t|code|email)=/i.test(location.search)) return;
  function ler() { try { return localStorage.getItem(CHAVE); } catch (e) { return null; } }
  function gravar(v) { try { localStorage.setItem(CHAVE, v); } catch (e) {} }
  function pixel() {
    if (window.fbq) return;
    var f = window.fbq = function () { f.callMethod ? f.callMethod.apply(f, arguments) : f.queue.push(arguments); };
    window._fbq = f; f.disablePushState = true; f.push = f; f.loaded = true; f.version = "2.0"; f.queue = [];
    var s = document.createElement("script"); s.async = true; s.src = "https://connect.facebook.net/en_US/fbevents.js"; document.head.appendChild(s);
    f("set", "autoConfig", false, ID); f("init", ID); f("track", "PageView");
  }
  var e = ler();
  if (e === "sim") return pixel();
  if (e === "nao") return;
  function el(tag, css, texto) { var x = document.createElement(tag); if (css) x.style.cssText = css; if (texto) x.textContent = texto; return x; }
  function botao(valor, texto, css) { var b = el("button", "border-radius:10px;padding:10px 16px;font:inherit;cursor:pointer;" + css, texto); b.type = "button"; b.setAttribute("data-c", valor); return b; }
  var d = el("div", "position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483000;max-width:560px;margin:0 auto;background:#0D0D0F;color:#fff;border-radius:14px;padding:14px 16px;box-shadow:0 10px 40px #0006;display:flex;gap:12px;align-items:center;flex-wrap:wrap;font:14px/1.4 system-ui,sans-serif");
  d.setAttribute("role", "region"); d.setAttribute("aria-label", "Aviso de cookies");
  var t = el("p", "margin:0;flex:1 1 240px", "Usamos o Pixel da Meta para medir e mostrar anúncios da Lepvi. Só liga se você aceitar. Veja a ");
  var a = el("a", "color:#9DB0FF", "política de privacidade"); a.href = "https://lepvi.com.br/privacidade"; a.target = "_blank"; a.rel = "noopener";
  t.appendChild(a); t.appendChild(document.createTextNode("."));
  var bs = el("div", "display:flex;gap:8px");
  bs.appendChild(botao("nao", "Recusar", "background:transparent;color:#fff;border:1px solid #ffffff66")); bs.appendChild(botao("sim", "Aceitar", "background:#2D4BFF;color:#fff;border:0"));
  d.appendChild(t); d.appendChild(bs);
  d.addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-c]"); if (!b) return;
    gravar(b.getAttribute("data-c")); d.remove(); if (b.getAttribute("data-c") === "sim") pixel();
  });
  (document.body || document.documentElement).appendChild(d);
})();
