/* Lepvi Finanças: página de apresentação (aparecer ao rolar e topo que escurece). Sem dependências. */
(function () {
  document.body.classList.remove('sem-js');
  var topo = document.getElementById('topo');
  var marcar = function () { topo.classList.toggle('solido', window.scrollY > 40); };
  marcar(); window.addEventListener('scroll', marcar, { passive: true });

  var itens = document.querySelectorAll('.rv');
  if (!('IntersectionObserver' in window)) { itens.forEach(function (e) { e.classList.add('ver'); }); return; }
  var obs = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('ver'); obs.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  itens.forEach(function (e) { obs.observe(e); });
})();
