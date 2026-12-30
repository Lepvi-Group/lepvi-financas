/* Cópia de lepvi-solutions/site/assets/js/trafego.js, servida por este endereço para não liberar script de fora no app. */
/* Medição própria de visitas (sem cookies, sem IP guardado, sem Google). Envia ao Lepvi Hub:
   visita (página), clique (texto do botão ou link) e passo (pedido, contato). Respeita "Não rastrear". */
(function () {
  var ALVO = "https://hub.lepvi.com.br/hub/api/trafego";
  try {
    if (/[?&]lepvi_nao_contar=1/.test(location.search)) localStorage.setItem("lepvi_nao_contar", "1");
    if (localStorage.getItem("lepvi_nao_contar")) return;
  } catch (e) {}
  // Navegador controlado por programa (robôs, IAs e verificadores): não conta.
  if (navigator.webdriver) return;
  if (navigator.doNotTrack === "1" || window.doNotTrack === "1") return;
  // Quem entrou no Lepvi Hub (equipe) recebe este cookie e não é contado.
  if (/(?:^|; )lepvi_equipe=1/.test(document.cookie)) return;
  function aparelho() { var w = window.innerWidth; return w < 768 ? "m" : w < 1100 ? "t" : "c"; }
  // Campanha: utm_source, utm_medium e utm_campaign do endereço (só na visita).
  function campanha() {
    try {
      var q = new URLSearchParams(location.search);
      var u = { s: q.get("utm_source"), m: q.get("utm_medium"), c: q.get("utm_campaign") };
      return u.s || u.m || u.c ? u : undefined;
    } catch (e) { return undefined; }
  }
  // Código de ingresso, link de senha e identificadores nunca saem do aparelho: viram ":id".
  function limpar(c) {
    return c.split(/[?#]/)[0].replace(/\/(ingresso|confirmar|senha|validar)\/[^\/?#]+/g, "/$1/:id").replace(/\/(\d+|[0-9a-f]{8}-[0-9a-f-]{27,}|[0-9a-f]{16,})(?=[\/?#]|$)/gi, "/:id");
  }
  function enviar(tipo, rotulo, segundos) {
    var corpo = JSON.stringify({ t: tipo, p: limpar(location.pathname), l: rotulo || "", r: tipo === "v" ? limpar(document.referrer) : "", a: aparelho(), u: tipo === "v" ? campanha() : undefined, s: segundos });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(ALVO, new Blob([corpo], { type: "text/plain" }))) return;
      fetch(ALVO, { method: "POST", body: corpo, keepalive: true, headers: { "Content-Type": "text/plain" }, mode: "cors", credentials: "omit" }).catch(function () {});
    } catch (e) {}
  }
  // "Estou aqui": uma vez por minuto com a aba à vista, para o "agora" contar quem só está lendo.
  // Um minuto olhando a página também é visita: sem isso, quem abre em outra aba e só lê aparece no "agora" e não nos relatórios.
  function presenca() { if (document.visibilityState === "visible") { contar(); enviar("a"); } }
  setInterval(presenca, 60000);
  // Fora do site principal (Finanças, Travel, Music e outros endereços) valem a visita, o tempo e a presença;
  // cliques e textos da tela só são enviados no site principal e na página do Pedro Eletricista.
  var sub = location.hostname !== "eletrica.lepvi.com.br" && /^(?!www\.)[a-z0-9-]+\.lepvi\.com\.br$/.test(location.hostname);
  window.lepviTrafego = enviar;
  // Só conta a visita quando há sinal de gente: um toque, clique, tecla ou rolagem, ou 10 segundos com a aba à vista.
  // Robôs e IAs que abrem a página, leem e saem não mexem nem esperam, então não entram na conta.
  var contou = false;
  function contar() { if (contou) return; contou = true; enviar("v"); }
  ["pointerdown", "pointermove", "keydown", "scroll", "wheel", "touchstart"].forEach(function (e) { addEventListener(e, contar, { once: true, passive: true }); });
  setTimeout(function () { if (document.visibilityState === "visible") contar(); }, 10000);
  // Tempo na página: soma só o tempo com a aba à vista e envia ao sair ou trocar de aba.
  var vistoDesde = document.visibilityState === "visible" ? Date.now() : 0, somado = 0, enviado = false;
  function fecharTempo() {
    if (vistoDesde) { somado += Date.now() - vistoDesde; vistoDesde = 0; }
    var s = Math.round(somado / 1000);
    if (contou && s >= 1 && !enviado) { enviado = true; enviar("t", "", Math.min(s, 3600)); }
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") fecharTempo();
    else { vistoDesde = Date.now(); enviado = false; somado = 0; }
  });
  window.addEventListener("pagehide", fecharTempo);
  // Nome do clique: o título do cartão/botão (aria-label, cabeçalho ou primeira linha), nunca título e descrição colados.
  function rotuloDe(el) {
    var a = el.getAttribute("aria-label");
    if (a) return a;
    var h = el.querySelector("h1,h2,h3,h4,h5,strong,b");
    if (h && h.textContent.trim()) return h.textContent;
    var linhas = String(el.innerText || el.textContent || "").split("\n");
    for (var i = 0; i < linhas.length; i++) if (linhas[i].trim()) return linhas[i];
    return el.title || "";
  }
  if (!sub) document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("a, button");
    if (!el) return;
    var t = rotuloDe(el).replace(/\s+/g, " ").trim().slice(0, 60);
    if (t) { contar(); enviar("c", t); }
  }, true);
  if (!sub) document.addEventListener("submit", function (ev) { if (ev.target && ev.target.id === "form-orcamento") enviar("p", "contato"); }, true);
  // Erros do navegador: só a mensagem curta (nunca o conteúdo da tela), no máximo 5 por página.
  var erros = 0;
  function erro(m) { if (erros >= 5) return; erros++; enviar("x", String(m || "erro").replace(/\s+/g, " ").slice(0, 80)); }
  addEventListener("error", function (e) { erro(e && e.message); });
  addEventListener("unhandledrejection", function (e) { var r = e && e.reason; erro(r && r.message ? r.message : r); });
  // Funções usadas: botões com data-funcao, data-tela ou data-acao (nomes fixos, nunca o texto da tela) e troca de tela nos apps.
  window.lepviFuncao = function (nome) { var n = String(nome || ""); if (/^[\w:.-]{1,50}$/.test(n)) enviar("f", n); };
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-funcao],[data-tela],[data-acao]");
    if (!el) return;
    var v = el.getAttribute("data-funcao") || (el.getAttribute("data-tela") ? "tela:" + el.getAttribute("data-tela") : "acao:" + el.getAttribute("data-acao"));
    window.lepviFuncao(v);
  }, true);
  if (sub && history.pushState) {
    var ultima = location.pathname;
    var tela = function () { if (location.pathname === ultima) return; ultima = location.pathname; enviar("f", ("tela:" + limpar(location.pathname)).slice(0, 50)); };
    var ps = history.pushState;
    history.pushState = function () { var r = ps.apply(this, arguments); setTimeout(tela, 0); return r; };
    addEventListener("popstate", function () { setTimeout(tela, 0); });
  }
  var f = window.fetch;
  if (f && !sub) window.fetch = function (u, o) {
    var p = f.apply(this, arguments);
    try {
      var url = typeof u === "string" ? u : (u && u.url) || "";
      if (/\/api\/pedido\.php/.test(url) && o && o.method === "POST") p.then(function (r) { if (r && r.ok) enviar("p", "pedido"); }, function () {});
    } catch (e) {}
    return p;
  };
})();
