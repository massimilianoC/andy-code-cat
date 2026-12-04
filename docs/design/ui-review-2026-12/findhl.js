// "Cerca funzione": type a word, the menu lights up the sections that contain it,
// the current page highlights the matching rows; Enter jumps to the next match,
// clicking a lit section opens it with the matches already highlighted.
// FindHL({ input, nav, pageOf(navEl) -> pageEl, current() -> pageEl, count })
function FindHL(o) {
  const SEL = '.row .l, .sgh b, .card2 .h, .layer .ln, .li .n, .li .id, th, td, dt, dd, h2, h3, .lbl, label, .t, .it, .btn, .chip, .pill, p, small, .nav';
  let hits = [], idx = -1, q = '';
  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  function clear() {
    document.querySelectorAll('.fhit,.fcur').forEach(e => e.classList.remove('fhit', 'fcur'));
    o.nav().forEach(n => { n.classList.remove('fdim', 'fnav'); n.removeAttribute('data-fn'); });
    hits = []; idx = -1; o.count.textContent = '';
  }
  function leaves(root) {
    return [...root.querySelectorAll(SEL)].filter(e => e.offsetParent !== null || root.contains(e))
      .filter(e => ![...e.querySelectorAll(SEL)].some(c => norm(c.textContent).includes(q)));
  }
  function run() {
    clear();
    q = norm(o.input.value.trim());
    if (q.length < 2) return;
    let total = 0;
    o.nav().forEach(n => {
      const p = o.pageOf(n);
      const k = p ? leaves(p).filter(e => norm(e.textContent).includes(q)).length : 0;
      const self = norm(n.textContent).includes(q);
      if (k || self) { n.classList.add('fnav'); n.setAttribute('data-fn', k || '•'); total += k; }
      else n.classList.add('fdim');
    });
    const cur = o.current();
    hits = cur ? leaves(cur).filter(e => e.offsetParent !== null && norm(e.textContent).includes(q)) : [];
    hits.forEach(e => e.classList.add('fhit'));
    o.count.textContent = hits.length ? `${hits.length} qui · ${total} in tutto` : (total ? `${total} in altre sezioni` : 'nessun risultato');
    if (hits.length) next();
  }
  function next() {
    if (!hits.length) return;
    hits[idx]?.classList.remove('fcur');
    idx = (idx + 1) % hits.length;
    hits[idx].classList.add('fcur');
    hits[idx].scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  o.input.addEventListener('input', run);
  o.input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); next(); }
    if (e.key === 'Escape') { o.input.value = ''; clear(); o.input.blur(); }
  });
  // after navigating, re-highlight in the new page
  document.addEventListener('click', e => { if (e.target.closest(o.navSel)) setTimeout(run, 40); });
  document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 'f' && o.hijackFind) { e.preventDefault(); o.input.focus(); o.input.select(); } });
  return { run, clear };
}
