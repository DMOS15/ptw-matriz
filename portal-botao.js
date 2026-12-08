/* Botão "Portal Geral de Sites": flutuante, colorido, claro/escuro, celular e PC.
   Uso: <script src="portal-botao.js" data-c1="#F97316" data-c2="#DC2626" defer></script>
   Compatível com CSP style-src 'self' (CSS em arquivo, cores via CSSOM). */
(function () {
  if (document.getElementById('portal-geral-btn')) return;
  var s = document.currentScript, d = (s && s.dataset) || {};
  var base = s && s.src ? s.src.replace(/[^\/]*$/, '') : '';
  var l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = base + 'portal-botao.css';
  document.head.appendChild(l);
  var a = document.createElement('a');
  a.id = 'portal-geral-btn';
  a.href = 'https://portal-sites-eight.vercel.app/';
  a.target = '_blank'; a.rel = 'noopener';
  a.setAttribute('aria-label', 'Abrir o Portal Geral de Sites');
  a.style.setProperty('--pg-c1', d.c1 || '#F97316');
  a.style.setProperty('--pg-c2', d.c2 || '#DC2626');
  a.innerHTML = '<svg viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2" opacity=".75"/></svg><span class="pg-txt">Portal Geral de Sites</span>';
  document.body.appendChild(a);
})();
