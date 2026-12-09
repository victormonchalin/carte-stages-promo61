'use strict';
/* Carte des offres de stage – promo 61 (outil non officiel) */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const fmt = n => n.toLocaleString('fr-FR');
const pct = (c, t) => t ? (Math.round(c * 1000 / t) / 10).toLocaleString('fr-FR') + ' %' : '–';
const yes = v => /^oui/i.test(v || '');

const STYLE = 'https://tiles.openfreemap.org/styles/positron';
const FONT = ['Noto Sans Bold'];
const UNIV = {
  'Service déconcentré': '#2563eb',
  'Administration centrale': '#e8590c',
  'Etablissement scolaire ou universitaire': '#9333ea',
  'Collectivité territoriale': '#16a34a',
  'Juridiction': '#a16207'
};
const ucol = u => UNIV[u] || '#64748b';
const MAXCART = 30, MARK = 10;
const ZONES = {
  lyon: { center: [4.845, 45.755], zoom: 11.6 },
  paris: { center: [2.335, 48.86], zoom: 11.2 },
  bfc: { bounds: [[4.85, 47.05], [6.2, 47.5]] }
};

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
};

let OFFRES = [], BY = new Map(), filtered = [], TOTAL = 0;
let savedScroll = 0;
let CPT = null; // compteurs GEFIRA : { releve, date_gefira, compteurs: {n: nb} }

let cart = [], sortKey = 'ville', statsAll = true, tab = 'list', ficheN = null;
let map, popup = null, mapReady = false, allBounds = null;
const isDesk = () => window.matchMedia('(min-width:900px)').matches;

const DIMS = [
  { k: 'reg', label: 'Région', get: o => [o.reg] },
  { k: 'dep', label: 'Département', get: o => [`${o.dep} (${o.dcode})`], order: 'alpha-code' },
  { k: 'min', label: 'Ministère', get: o => [o.min], order: 'alpha' },
  { k: 'univ', label: 'Univers', get: o => [o.univ] },
  { k: 'axe', label: 'Axe de formation', get: o => o.axes.split('|').map(s => s.trim()).filter(Boolean) },
  { k: 'permis', label: 'Permis exigé', get: o => [yes(o.permis) ? 'Oui' : 'Non'], order: 'yn' },
  { k: 'logt', label: 'Logement', get: o => [yes(o.logt) ? 'Oui' : 'Non'], order: 'yn' },
  { k: 'rqth', label: 'RQTH', get: o => [yes(o.rqth) ? 'Oui' : 'Non'], order: 'yn' }
];
const F = Object.fromEntries(DIMS.map(d => [d.k, new Set()]));
let Q = [];

/* ---------------- Filtres ---------------- */
function match(o, skip) {
  for (const t of Q) if (!o._h.includes(t)) return false;
  for (const d of DIMS) {
    if (d.k === skip) continue;
    const s = F[d.k];
    if (s.size && !d.get(o).some(v => s.has(v))) return false;
  }
  return true;
}
const activeCount = () => DIMS.reduce((a, d) => a + F[d.k].size, 0) + (Q.length ? 1 : 0);

function apply() {
  filtered = OFFRES.filter(o => match(o));
  $('#count').innerHTML = `${fmt(filtered.length)} offre${filtered.length > 1 ? 's' : ''} <small>sur ${fmt(TOTAL)}</small>`;
  $('#clear').hidden = !activeCount();
  renderPills();
  renderList();
  if (tab === 'stats' && !statsAll) renderStats();
  if (mapReady) map.getSource('pts').setData(buildPts(filtered));
}

function renderPills() {
  const chev = '<svg viewBox="0 0 12 12"><path d="m3 4.5 3 3 3-3"/></svg>';
  $('#pills').innerHTML = DIMS.map(d => {
    const n = F[d.k].size;
    return `<button class="pill${n ? ' on' : ''}" data-dim="${d.k}" aria-haspopup="true">${esc(d.label)}${n ? ` <span class="n">${n}</span>` : ''}${chev}</button>`;
  }).join('');
}

function openPop(btn) {
  const k = btn.dataset.dim, d = DIMS.find(x => x.k === k), pop = $('#pop');
  if (!pop.hidden && pop.dataset.dim === k) return closePop();
  const base = OFFRES.filter(o => match(o, k)), cnt = new Map();
  for (const o of OFFRES) for (const v of d.get(o)) if (!cnt.has(v)) cnt.set(v, 0);
  for (const o of base) for (const v of new Set(d.get(o))) cnt.set(v, cnt.get(v) + 1);
  let vals = [...cnt.keys()];
  if (d.order === 'yn') vals.sort((a, b) => (a === 'Oui' ? -1 : 1) - (b === 'Oui' ? -1 : 1));
  else if (d.order === 'alpha-code') vals.sort((a, b) => a.slice(-4).localeCompare(b.slice(-4)));
  else if (d.order === 'alpha') vals.sort((a, b) => a.localeCompare(b, 'fr'));
  else vals.sort((a, b) => cnt.get(b) - cnt.get(a));
  pop.dataset.dim = k;
  pop.innerHTML = `<div class="ph"><span>${esc(d.label)}</span><button class="link" data-reset>${F[k].size ? 'Tout désélectionner' : ''}</button></div>
    <div class="pl">${vals.map(v => `<label class="opt${cnt.get(v) ? '' : ' z'}"><input type="checkbox" value="${esc(v)}"${F[k].has(v) ? ' checked' : ''}><span>${esc(v)}</span><em>${cnt.get(v)}</em></label>`).join('')}</div>`;
  pop.hidden = false;
  const r = btn.getBoundingClientRect(), w = pop.offsetWidth;
  const left = Math.max(10, Math.min(r.left, innerWidth - w - 10)), top = r.bottom + 8;
  pop.style.left = left + 'px'; pop.style.top = top + 'px';
  $('.pl', pop).style.maxHeight = Math.max(160, innerHeight - top - 70) + 'px';
}
function closePop() { $('#pop').hidden = true; $('#pop').dataset.dim = ''; }

/* ---------------- Demande (compteurs GEFIRA) ---------------- */
const nb = o => (CPT && CPT.compteurs[o.n] != null) ? CPT.compteurs[o.n] : null;
let DIST = []; // valeurs triées sur l'ensemble des offres
function median(a) { if (!a.length) return 0; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
function prepDist() { DIST = OFFRES.map(nb).filter(x => x != null).sort((a, b) => a - b); }
function rel(o) {
  const c = nb(o); if (c == null || !DIST.length) return null;
  const below = DIST.filter(x => x < c).length, eq = Math.max(1, DIST.filter(x => x === c).length);
  const pctl = Math.round(below / Math.max(1, DIST.length - eq) * 100); // part des autres offres qui ont moins de choix
  const med = median(DIST), moy = DIST.reduce((a, b) => a + b, 0) / DIST.length;
  const niveau = pctl >= 80 ? ['très demandée', 'd5'] : pctl >= 60 ? ['demandée', 'd4'] : pctl >= 40 ? ['dans la moyenne', 'd3'] : pctl >= 20 ? ['peu demandée', 'd2'] : ['très peu demandée', 'd1'];
  return { c, pctl, med, moy, niveau, rang: DIST.filter(x => x > c).length + 1 };
}
const hfmt = iso => { try { const d = new Date(iso); return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'numeric' }) + ' à ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', ' h '); } catch (e) { return ''; } };
async function loadCPT() {
  try {
    const r = await fetch('data/compteurs.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (!j || !j.compteurs) return;
    const changed = !CPT || CPT.releve !== j.releve;
    CPT = j; prepDist();
    if (changed) {
      $('#cptinfo').innerHTML = `👥 Choix GEFIRA relevés le ${esc(hfmt(j.releve))}`;
      $('#cptinfo').hidden = false;
      if (!$('[data-sort="demande"]')) { const b = document.createElement('button'); b.dataset.sort = 'demande'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', 'false'); b.textContent = 'Demande'; $('.seg').appendChild(b); }
      renderList(); if (tab === 'stats') renderStats(); if (ficheN != null) openFiche(ficheN, false);
    }
  } catch (e) { }
}

/* ---------------- Liste ---------------- */
const sorters = {
  ville: (a, b) => a.ville.localeCompare(b.ville, 'fr') || a.struct.localeCompare(b.struct, 'fr'),
  min: (a, b) => a.min.localeCompare(b.min, 'fr') || a.ville.localeCompare(b.ville, 'fr'),
  univ: (a, b) => a.univ.localeCompare(b.univ, 'fr') || a.ville.localeCompare(b.ville, 'fr'),
  demande: (a, b) => (nb(b) ?? -1) - (nb(a) ?? -1) || a.ville.localeCompare(b.ville, 'fr')
};
function addBtn(o) {
  const i = cart.indexOf(o.n);
  return i < 0 ? `<button class="addbtn" data-add="${o.n}" aria-label="Ajouter au panier" title="Ajouter au panier">+</button>`
    : `<button class="addbtn in" data-add="${o.n}" aria-label="Retirer du panier (rang ${i + 1})" title="Dans le panier – rang ${i + 1}"><span>${i + 1}</span></button>`;
}
function demBadge(o) { const r = rel(o); return r ? ` · <span class="dem ${r.niveau[1]}" title="${r.c} élève${r.c > 1 ? 's' : ''} l'ont dans leurs vœux · ${r.niveau[0]}">👥 ${r.c}</span>` : ''; }
function renderList() {
  const l = [...filtered].sort(sorters[sortKey]);
  $('#list').innerHTML = l.length ? l.map(o => `<li class="row${o.n === ficheN && isDesk() ? ' sel' : ''}" data-n="${o.n}">
    <span class="dot" style="--c:${ucol(o.univ)}"></span>
    <div class="rmain"><div class="robj">${esc(o.objet)}</div><div class="rsub">${esc(o.struct)}</div>
    <div class="rmeta">${esc(o.ville)} (${esc(o.dcode)}) · ${esc(o.sig)}${demBadge(o)}</div></div>${addBtn(o)}</li>`).join('')
    : '<li class="empty">Aucune offre ne correspond à ces critères.</li>';
}

/* ---------------- Fiche ---------------- */
function section(title, body, open) {
  const t = String(body || '').trim();
  return `<details${open ? ' open' : ''}><summary>${title}</summary>${t ? `<p class="txt">${esc(t)}</p>` : '<p class="txt na">Non renseigné.</p>'}</details>`;
}
function rememberScroll() { if (!$('#v-fiche').classList.contains('on')) savedScroll = $('#pbody').scrollTop; }
function noteBloc(o) {
  if (!o.note) return '';
  const j = o.jum && BY.get(o.jum);
  return `<div class="enote"><div class="enh">ℹ️ Précision</div><p>${esc(o.note)}</p>${j ? `<button class="enlink" data-open="${esc(o.jum)}">Voir l'autre fiche (n° ${esc(o.jum)}) →</button>` : ''}</div>`;
}
function demandeBloc(o) {
  const r = rel(o); if (!r) return '';
  const vs = r.c > r.med ? `${(r.c / Math.max(r.med, 0.5)).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} fois la médiane` : r.c < r.med ? 'en dessous de la médiane' : 'égal à la médiane';
  return `<div class="dembloc ${r.niveau[1]}"><div class="dl1"><b>👥 ${r.c} élève${r.c > 1 ? 's' : ''}</b> l'ont dans leurs vœux · <b>${r.niveau[0]}</b></div>
    <div class="dbar"><i style="left:${r.pctl}%"></i></div>
    <div class="dl2">Plus demandée que ${r.pctl} % des autres offres · ${r.rang === 1 ? '1<sup>re</sup>' : r.rang + '<sup>e</sup>'} sur ${DIST.length} · médiane ${String(r.med).replace('.', ',')} (${vs})</div>
    <div class="dl3">Relevé GEFIRA du ${esc(hfmt(CPT.releve))}. Un élève compte quel que soit le rang de son vœu ; l'affectation n'est pas au premier arrivé.</div></div>`;
}
function openFiche(n, fly = true) {
  const o = BY.get(n); if (!o) return;
  rememberScroll();
  ficheN = n;
  if (popup) { popup.remove(); popup = null; }
  const ri = cart.indexOf(n);
  const tags = [
    [yes(o.permis), 'Permis B exigé', 'Sans permis'],
    [yes(o.vehic), 'Véhicule nécessaire', 'Sans véhicule'],
    [yes(o.logt), 'Logement disponible', 'Pas de logement'],
    [yes(o.rqth), 'Adapté RQTH', 'Non adapté RQTH']
  ].map(([b, y, nn], i) => `<span class="tag ${b ? (i < 2 ? 'w' : 'y') : ''}">${b ? y : nn}</span>`).join('');
  const axes = o.axes.split('|').map(s => s.trim()).filter(Boolean);
  const v = $('#v-fiche');
  v.innerHTML = `<div class="fbar"><button class="back" data-back>${isDesk() ? '× Fermer' : '← Retour'}</button></div>
  <article class="fiche">
    <div class="fnum"><span class="dot" style="--c:${ucol(o.univ)}"></span>N° ${esc(o.n)} · ${esc(o.univ)}</div>
    <h2>${esc(o.objet)}</h2>
    <div class="fstruct">${esc(o.struct)}</div>
    <div class="fdir">${esc([o.dir, o.serv].filter(Boolean).join(' · '))}</div>
    <div class="fville">📍 ${esc(o.ville)} (${esc(o.dcode)}) · ${esc(o.min)}</div>
    <div class="tags">${tags}</div>
    <button class="btn wide ${ri < 0 ? 'pri' : 'sec'}" data-add="${o.n}">${ri < 0 ? 'Ajouter au panier' : `Dans le panier (rang ${ri + 1}) – retirer`}</button>
    ${noteBloc(o)}
    ${demandeBloc(o)}
    <div style="height:12px"></div>
    ${section('Contexte', o.ctx, true)}
    ${section('Attendus (missions, livrables)', o.att, true)}
    <details><summary>Axes de formation</summary><ul class="axes">${axes.map(a => `<li>${esc(a)}</li>`).join('')}</ul>${o.axd ? `<p class="txt">${esc(o.axd)}</p>` : ''}</details>
    ${section('Moyens mis à disposition', o.moy)}
    <details><summary>Maître de stage et tuteur</summary><p class="txt na">Fonctions seulement : les noms figurent dans GEFIRA.</p><h4>Maître de stage</h4><p class="txt">${esc(o.maitre) || '—'}</p><h4>Tuteur de stage</h4><p class="txt">${esc(o.tuteur) || '—'}</p></details>
    ${section('Accessibilité', o.access)}
    ${section('Commentaire pour les élèves', o.com)}
    <details><summary>Adresse</summary><p class="txt">${esc(o.adr)}${o.prec !== 'adresse (numéro)' ? `\n\nPosition approximative (${esc(o.prec)}).` : ''}</p></details>
    <a class="gefira" href="${esc(o.url)}" target="_blank" rel="noopener">Ouvrir la fiche GEFIRA ↗ <small>(connexion requise)</small></a>
  </article>`;
  if (isDesk()) {
    v.classList.add('on'); $('#detail').scrollTop = 0;
    const was = document.body.classList.contains('detail-open');
    document.body.classList.add('detail-open');
    $$('#list .row.sel').forEach(r => r.classList.remove('sel'));
    const row = $(`#list .row[data-n="${n}"]`); if (row) row.classList.add('sel');
    if (!was && map) map.resize();
  } else {
    $$('.view').forEach(x => x.classList.toggle('on', x === v));
    $('#pbody').scrollTop = 0;
    if (snap === 0) setSnap(1);
  }
  if (mapReady) {
    map.getSource('sel').setData(pointFC(o));
    if (fly) map.easeTo({ center: [o.lon, o.lat], zoom: Math.max(map.getZoom(), 13), padding: mapPad(), duration: 700 });
  }
}
function closeFiche() {
  ficheN = null;
  if (mapReady) map.getSource('sel').setData(pointFC());
  if (isDesk()) {
    document.body.classList.remove('detail-open');
    $$('#list .row.sel').forEach(r => r.classList.remove('sel'));
    if (map) map.resize();
    return;
  }
  showTab(tab, true);
}

/* ---------------- Panier ---------------- */
function saveCart() { store.set('cs61.cart', cart); }
function toggleCart(n) {
  const i = cart.indexOf(n);
  if (i >= 0) { cart.splice(i, 1); toast('Retirée du panier'); }
  else {
    if (cart.length >= MAXCART) return toast(`Panier plein (${MAXCART} offres maximum)`);
    cart.push(n); toast(`Ajoutée au panier · rang ${cart.length}`);
  }
  cartChanged();
}
function cartChanged() {
  saveCart();
  const b = $('#ncart'); b.textContent = cart.length; b.classList.toggle('z', !cart.length);
  renderList();
  if (tab === 'cart' && ficheN == null) renderCart();
  if (ficheN != null) openFiche(ficheN, false);
  if (mapReady) map.getSource('cart').setData(cartFC());
}
const grip = '<svg viewBox="0 0 14 20"><circle cx="4" cy="4" r="1.6"/><circle cx="10" cy="4" r="1.6"/><circle cx="4" cy="10" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="4" cy="16" r="1.6"/><circle cx="10" cy="16" r="1.6"/></svg>';
const up = '<svg viewBox="0 0 14 14"><path d="m3 9 4-4 4 4"/></svg>', dn = '<svg viewBox="0 0 14 14"><path d="m3 5 4 4 4-4"/></svg>';
function renderCart() {
  const n = cart.length, v = $('#v-cart');
  v.innerHTML = `<div class="gauge"><div class="gtxt"><span><b>${n}</b>/${MAXCART} offres</span><span>${n < MARK ? `encore ${MARK - n} pour atteindre 10` : 'repère de 10 atteint'}</span></div>
    <div class="gbar"><i style="width:${n / MAXCART * 100}%"></i><b class="mk"></b><span class="mkl">10</span></div></div>
    <div class="priv">🔒 <b>Votre panier reste sur cet appareil.</b> Il n'est envoyé nulle part : ni l'auteur du site ni personne d'autre ne peut le voir. Le site n'a ni serveur, ni compte, ni mesure d'audience. Conséquence : le panier est propre à chaque appareil et navigateur.
      <details><summary>Comment le vérifier</summary><ol>
        <li>Le code du site est public : <a href="https://github.com/victormonchalin/carte-stages-promo61" target="_blank" rel="noopener">github.com/victormonchalin/carte-stages-promo61</a>. Le panier est géré dans <code>app.js</code> (fonctions <code>saveCart</code> et <code>store</code>), qui l'écrit seulement dans le stockage local du navigateur.</li>
        <li>Sur ordinateur : clic droit → « Inspecter » → onglet « Réseau », puis ajoutez ou déplacez une offre dans le panier : aucune requête ne part.</li>
        <li>Toute modification du site reste visible et datée dans l'historique public du dépôt.</li>
      </ol>Seuls GitHub (hébergement) et OpenFreeMap (fond de carte) reçoivent, comme pour tout site, l'adresse IP des visiteurs, jamais le contenu du panier. L'auteur n'a accès à aucune de ces données.</details></div>
    <p class="note">Les vœux se saisissent uniquement dans GEFIRA, avant le 13/12 à minuit.</p>
    ${n ? `<ol id="cartlist">${cart.map((id, i) => { const o = BY.get(id); return `<li class="ci" data-n="${id}">
      <span class="handle" aria-label="Glisser pour déplacer">${grip}</span><span class="rk">${i + 1}</span>
      <div class="ct" data-open="${id}"><div class="a">N° ${esc(id)}</div><div class="b">${esc(o.objet)}</div><div class="c">${esc(o.struct)}</div></div>
      <div class="cbtns"><button class="ib" data-mv="-1" aria-label="Monter"${i ? '' : ' disabled'}>${up}</button><button class="ib" data-mv="1" aria-label="Descendre"${i < n - 1 ? '' : ' disabled'}>${dn}</button></div>
      <button class="del" data-del="${id}" aria-label="Retirer">×</button></li>`; }).join('')}</ol>
      <div class="cactions"><button class="btn pri" data-copy>Copier ma liste</button><button class="btn ghost" data-empty>Vider</button></div>`
    : '<p class="empty">Panier vide. Ajoutez des offres avec le bouton « + » de la liste ou depuis une fiche.</p>'}`;
}
function cartText() {
  return cart.map((id, i) => { const o = BY.get(id); return `${i + 1}. N° ${id} – ${o.objet} – ${o.struct} (${o.ville})`; }).join('\n');
}
async function copyCart() {
  const t = cartText(); let ok = false;
  try { await navigator.clipboard.writeText(t); ok = true; } catch (e) {
    try { const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove(); } catch (e2) { }
  }
  toast(ok ? 'Liste copiée' : 'Copie impossible sur ce navigateur');
}
/* glisser-déposer (souris et tactile) */
function dragStart(e, li) {
  e.preventDefault();
  const list = li.parentElement, sc = $('#pbody');
  const y0 = e.clientY, s0 = sc.scrollTop; let shift = 0, lastY = e.clientY, raf = 0;
  li.classList.add('drag'); try { li.setPointerCapture(e.pointerId); } catch (err) { }
  const gap = 6;
  const move = ev => {
    lastY = ev.clientY;
    const dy = ev.clientY - y0 + (sc.scrollTop - s0);
    let nx = li.nextElementSibling, pv = li.previousElementSibling;
    if (nx && dy - shift > (nx.offsetHeight + gap) / 2) { list.insertBefore(nx, li); shift += nx.offsetHeight + gap; }
    else if (pv && dy - shift < -(pv.offsetHeight + gap) / 2) { list.insertBefore(pv, li.nextElementSibling); shift -= pv.offsetHeight + gap; }
    li.style.transform = `translateY(${dy - shift}px)`;
    const r = sc.getBoundingClientRect();
    if (!raf && (ev.clientY < r.top + 40 || ev.clientY > r.bottom - 40)) {
      const step = () => { const d = lastY < r.top + 40 ? -8 : lastY > r.bottom - 40 ? 8 : 0; if (!d) { raf = 0; return; } sc.scrollTop += d; move({ clientY: lastY }); raf = requestAnimationFrame(step); };
      raf = requestAnimationFrame(step);
    }
  };
  const end = () => {
    cancelAnimationFrame(raf); raf = 0;
    li.removeEventListener('pointermove', move); li.removeEventListener('pointerup', end); li.removeEventListener('pointercancel', end);
    li.classList.remove('drag'); li.style.transform = '';
    cart = $$('.ci', list).map(x => x.dataset.n); cartChanged();
  };
  li.addEventListener('pointermove', move); li.addEventListener('pointerup', end); li.addEventListener('pointercancel', end);
}

/* ---------------- Statistiques ---------------- */
function countBy(list, f) { const m = new Map(); for (const o of list) for (const v of new Set(f(o))) m.set(v, (m.get(v) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'fr')); }
function bars(rows, tot, col) {
  const max = Math.max(1, ...rows.map(r => r[1]));
  return rows.map(([l, c]) => `<div class="br"><span class="l" title="${esc(l)}">${esc(l)}</span><span class="v">${c} <small>· ${pct(c, tot)}</small></span><span class="t"><i style="width:${c / max * 100}%;--c:${col ? col(l) : 'var(--acc)'}"></i></span></div>`).join('');
}
function statsDemande(L) {
  if (!CPT) return '';
  const v = L.map(nb).filter(x => x != null).sort((a, b) => a - b); if (!v.length) return '';
  const tot = v.reduce((a, b) => a + b, 0), moy = tot / v.length, med = median(v), zero = v.filter(x => x === 0).length;
  const f = x => x.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  const tr = [['0', x => x === 0], ['1 à 2', x => x >= 1 && x <= 2], ['3 à 5', x => x >= 3 && x <= 5], ['6 à 10', x => x >= 6 && x <= 10], ['11 à 20', x => x >= 11 && x <= 20], ['plus de 20', x => x > 20]].map(([l, t]) => [l + ' élève' + (l === '0' || l.startsWith('1 à') ? '' : 's'), v.filter(t).length]);
  const top = [...L].filter(o => nb(o) != null).sort((a, b) => nb(b) - nb(a)).slice(0, 10).map(o => `<div class="br" data-open="${o.n}" style="cursor:pointer"><span class="l" title="${esc(o.objet)}">${esc(o.objet)}</span><span class="v">${nb(o)}</span><span class="t"><i style="width:${nb(o) / Math.max(1, v[v.length - 1]) * 100}%;--c:#b45309"></i></span></div>`).join('');
  return `<h3 class="sh">Demande (choix GEFIRA, relevé du ${esc(hfmt(CPT.releve))})</h3>
  <div class="kpis"><div><b>${tot}</b><span>choix au total</span></div><div><b>${f(moy)}</b><span>moyenne par offre</span></div><div><b>${f(med)}</b><span>médiane</span></div><div><b>${zero}</b><span>offre${zero > 1 ? 's' : ''} sans choix</span></div></div>
  <h3 class="sh">Répartition des offres selon le nombre de choix</h3>${bars(tr, v.length, () => '#b45309')}
  <h3 class="sh">Les 10 offres les plus choisies</h3>${top}
  <p class="note">Un élève compte quel que soit le rang de son vœu (du 1<sup>er</sup> au 30<sup>e</sup>). L'affectation n'est pas au premier arrivé : la DES cherche la combinaison qui place le plus d'élèves.</p>`;
}
function renderStats() {
  const L = statsAll ? OFFRES : filtered, n = L.length;
  const shares = [['Permis B exigé', L.filter(o => yes(o.permis)).length], ['Logement disponible', L.filter(o => yes(o.logt)).length], ['Adapté RQTH', L.filter(o => yes(o.rqth)).length]];
  $('#v-stats').innerHTML = `<div class="stog" role="switch" tabindex="0" aria-checked="${!statsAll}" data-stog><span class="sw"></span><span>${statsAll ? `Toutes les offres (${TOTAL})` : `Offres filtrées (${n})`}</span></div>
  ${n ? `<h3 class="sh">Régions</h3>${bars(countBy(L, o => [o.reg]), n)}
  <h3 class="sh">Univers</h3>${bars(countBy(L, o => [o.univ]), n, ucol)}
  <h3 class="sh">Ministères</h3>${bars(countBy(L, o => [o.min]), n)}
  <h3 class="sh">Top 10 des départements</h3>${bars(countBy(L, o => [`${o.dep} (${o.dcode})`]).slice(0, 10), n)}
  <h3 class="sh">Axes de formation <small>(plusieurs par offre)</small></h3>${bars(countBy(L, o => o.axes.split('|').map(s => s.trim()).filter(Boolean)), n)}
  <h3 class="sh">Conditions</h3>${bars(shares, n, () => '#0f766e')}${statsDemande(L)}` : '<p class="empty">Aucune offre filtrée.</p>'}`;
}

/* ---------------- Onglets ---------------- */
function showTab(t, restore = false) {
  tab = t;
  if (!isDesk()) { ficheN = null; if (mapReady) map.getSource('sel').setData(pointFC()); }
  $$('.tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
  $$('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + t));
  if (t === 'cart') renderCart();
  if (t === 'stats') renderStats();
  $('#pbody').scrollTop = restore ? savedScroll : 0;
}

/* ---------------- Carte ---------------- */
const pointFC = o => ({ type: 'FeatureCollection', features: o ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [o.lon, o.lat] }, properties: {} }] : [] });
function buildPts(list) {
  const g = new Map();
  for (const o of list) {
    const k = o.lat + ',' + o.lon;
    let e = g.get(k);
    if (!e) g.set(k, e = { lon: o.lon, lat: o.lat, ids: [], u: {}, approx: 0 });
    e.ids.push(o.n); e.u[o.univ] = (e.u[o.univ] || 0) + 1;
    if (o.prec !== 'adresse (numéro)') e.approx = 1;
  }
  return { type: 'FeatureCollection', features: [...g.values()].map(e => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [e.lon, e.lat] }, properties: { ids: e.ids.join(','), cnt: e.ids.length, univ: Object.entries(e.u).sort((a, b) => b[1] - a[1])[0][0], approx: e.approx } })) };
}
function cartFC() {
  const g = new Map();
  cart.forEach((n, i) => { const o = BY.get(n); if (!o) return; const k = o.lat + ',' + o.lon; if (!g.has(k)) g.set(k, { o, r: [] }); g.get(k).r.push(i + 1); });
  return { type: 'FeatureCollection', features: [...g.values()].map(({ o, r }) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [o.lon, o.lat] }, properties: { label: r.join('·'), w: r.join('·').length } })) };
}
function mapPad() {
  if (isDesk()) return { top: 60, bottom: 40, left: 40, right: 40 };
  const vis = sheetH(snap), top = $('#top').getBoundingClientRect().bottom + 10;
  return { top: Math.min(top, innerHeight * .4), bottom: Math.min(vis, innerHeight * .55) + 10, left: 30, right: 30 };
}
function initMap() {
  const b = new maplibregl.LngLatBounds();
  OFFRES.forEach(o => b.extend([o.lon, o.lat]));
  allBounds = b;
  map = new maplibregl.Map({
    container: 'map', style: STYLE, bounds: b, fitBoundsOptions: { padding: mapPad() },
    attributionControl: false, dragRotate: false, pitchWithRotate: false, maxPitch: 0, minZoom: 4, maxZoom: 18,
    renderWorldCopies: false
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
  map.once('idle', () => { if (!isDesk()) $$('.maplibregl-ctrl-attrib').forEach(a => a.classList.remove('maplibregl-compact-show')); });
  if (isDesk()) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
  const colorExpr = ['match', ['get', 'univ'], ...Object.entries(UNIV).flat(), '#64748b'];
  map.on('load', () => {
    map.addSource('pts', { type: 'geojson', data: buildPts(filtered), cluster: true, clusterRadius: 44, clusterMaxZoom: 12, clusterProperties: { sum: ['+', ['get', 'cnt']] } });
    map.addSource('cart', { type: 'geojson', data: cartFC() });
    map.addSource('hl', { type: 'geojson', data: pointFC() });
    map.addSource('sel', { type: 'geojson', data: pointFC() });
    map.addLayer({ id: 'sel', type: 'circle', source: 'sel', paint: { 'circle-radius': 20, 'circle-color': 'rgba(29,78,216,.14)', 'circle-stroke-color': '#1d4ed8', 'circle-stroke-width': 2 } });
    map.addLayer({ id: 'clusters', type: 'circle', source: 'pts', filter: ['has', 'point_count'], paint: { 'circle-color': '#0f172a', 'circle-opacity': .88, 'circle-radius': ['step', ['get', 'sum'], 15, 10, 19, 30, 24, 80, 29], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
    map.addLayer({ id: 'cluster-n', type: 'symbol', source: 'pts', filter: ['has', 'point_count'], layout: { 'text-field': ['to-string', ['get', 'sum']], 'text-font': FONT, 'text-size': 13, 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } });
    map.addLayer({ id: 'ring', type: 'circle', source: 'pts', filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'approx'], 1]], paint: { 'circle-radius': ['case', ['>', ['get', 'cnt'], 1], 17, 14], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': colorExpr, 'circle-stroke-width': 2, 'circle-stroke-opacity': .55 } });
    map.addLayer({ id: 'pt', type: 'circle', source: 'pts', filter: ['!', ['has', 'point_count']], paint: { 'circle-radius': ['case', ['>', ['get', 'cnt'], 1], 11, 7.5], 'circle-color': colorExpr, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
    map.addLayer({ id: 'pt-n', type: 'symbol', source: 'pts', filter: ['all', ['!', ['has', 'point_count']], ['>', ['get', 'cnt'], 1]], layout: { 'text-field': ['to-string', ['get', 'cnt']], 'text-font': FONT, 'text-size': 11, 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } });
    map.addLayer({ id: 'hl', type: 'circle', source: 'hl', paint: { 'circle-radius': 17, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#1d4ed8', 'circle-stroke-width': 3 } });
    map.addLayer({ id: 'cart-b', type: 'circle', source: 'cart', paint: { 'circle-radius': ['+', 8, ['*', 2.6, ['-', ['get', 'w'], 1]]], 'circle-color': '#111827', 'circle-stroke-color': '#fbbf24', 'circle-stroke-width': 2, 'circle-translate': [12, -12] } });
    map.addLayer({ id: 'cart-n', type: 'symbol', source: 'cart', layout: { 'text-field': ['get', 'label'], 'text-font': FONT, 'text-size': 10.5, 'text-allow-overlap': true, 'icon-allow-overlap': true }, paint: { 'text-color': '#fff', 'text-translate': [12, -12] } });
    mapReady = true;

    for (const id of ['clusters', 'pt', 'cart-b']) {
      map.on('mouseenter', id, () => map.getCanvas().style.cursor = 'pointer');
      map.on('mouseleave', id, () => map.getCanvas().style.cursor = '');
    }
    map.on('click', 'clusters', async e => {
      const f = e.features[0];
      try { const z = await map.getSource('pts').getClusterExpansionZoom(f.properties.cluster_id); map.easeTo({ center: f.geometry.coordinates, zoom: z + .3, padding: mapPad(), duration: 500 }); } catch (err) { }
    });
    map.on('click', 'pt', e => {
      const f = e.features[0], ids = String(f.properties.ids).split(',');
      if (ids.length === 1) return openFiche(ids[0]);
      showMulti(f.geometry.coordinates, ids);
    });
    map.on('click', 'cart-b', e => {
      const c = e.features[0].geometry.coordinates;
      const ids = cart.filter(n => { const o = BY.get(n); return o.lon === c[0] && o.lat === c[1]; });
      if (ids.length === 1) openFiche(ids[0]); else if (ids.length) showMulti(c, ids);
    });
  });
}
function showMulti(coord, ids) {
  if (popup) popup.remove();
  const os = ids.map(n => BY.get(n));
  if (!isDesk()) {
    rememberScroll();
    ficheN = null;
    const v = $('#v-fiche');
    v.innerHTML = `<div class="fbar"><button class="back" data-back>← Retour</button><b style="font-size:13px">${os.length} offres à cette adresse</b></div><ul id="mlist">${os.map(o => `<li class="row" data-n="${o.n}"><span class="dot" style="--c:${ucol(o.univ)}"></span><div class="rmain"><div class="robj">${esc(o.objet)}</div><div class="rsub">${esc(o.struct)}</div><div class="rmeta">N° ${o.n} · ${esc(o.sig)}</div></div>${addBtn(o)}</li>`).join('')}</ul>`;
    $$('.view').forEach(x => x.classList.toggle('on', x === v));
    $('#pbody').scrollTop = 0;
    if (snap === 0) setSnap(1);
    map.getSource('sel').setData({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: coord }, properties: {} }] });
    map.easeTo({ center: coord, padding: mapPad(), duration: 500 });
    return;
  }
  popup = new maplibregl.Popup({ offset: 14, maxWidth: '310px', focusAfterOpen: false })
    .setLngLat(coord)
    .setHTML(`<div class="pp"><h5>${os.length} offres à cette adresse</h5><div class="pl2">${os.map(o => `<button data-open="${o.n}"><span class="dot" style="--c:${ucol(o.univ)}"></span><span><b>${esc(o.objet)}</b><small>${esc(o.struct)} · N° ${o.n}</small></span></button>`).join('')}</div></div>`)
    .addTo(map);
  popup.getElement().addEventListener('click', e => { const b = e.target.closest('[data-open]'); if (b) { openFiche(b.dataset.open); } });
}
function setHL(o) { if (mapReady) map.getSource('hl').setData(pointFC(o)); }
function zone(z) {
  if (!map) return;
  if (popup) popup.remove();
  const p = mapPad();
  if (z === 'all') map.fitBounds(allBounds, { padding: p, duration: 1200 });
  else if (ZONES[z].bounds) map.fitBounds(ZONES[z].bounds, { padding: p, duration: 1400 });
  else map.flyTo({ ...ZONES[z], padding: p, duration: 1400, essential: true });
}

/* ---------------- Feuille mobile ---------------- */
let snap = 0;
function sheetH(i) {
  const vh = innerHeight, head = $('#sheethead').offsetHeight;
  const topc = $('#topcore').getBoundingClientRect().bottom;
  return [head + Math.max(0, parseInt(getComputedStyle(document.documentElement).getPropertyValue('--safeb')) || 0), Math.round(vh * .52), Math.round(vh - topc - 10)][i];
}
function applySheet(h, animate) {
  const p = $('#panel');
  p.classList.toggle('anim', !!animate);
  p.style.transform = `translateY(${innerHeight - h}px)`;
  p.style.setProperty('--vis', h + 'px');
}
function setSnap(i, animate = true) {
  snap = i;
  if (isDesk()) { $('#panel').style.transform = ''; return; }
  applySheet(sheetH(i), animate);
}
function initSheet() {
  const head = $('#sheethead');
  let st = null;
  head.addEventListener('pointerdown', e => {
    if (isDesk() || e.button) return;
    st = { y: e.clientY, h: sheetH(snap), t: performance.now(), drag: false, id: e.pointerId, last: e.clientY, lt: performance.now(), v: 0 };
  });
  head.addEventListener('pointermove', e => {
    if (!st) return;
    const dy = e.clientY - st.y;
    if (!st.drag && Math.abs(dy) > 6) { st.drag = true; try { head.setPointerCapture(st.id); } catch (e) { } }
    if (!st.drag) return;
    const now = performance.now(); st.v = (e.clientY - st.last) / Math.max(1, now - st.lt); st.last = e.clientY; st.lt = now;
    const h = Math.max(sheetH(0), Math.min(sheetH(2), st.h - dy));
    applySheet(h, false);
  });
  const up = e => {
    if (!st) return;
    const s = st; st = null;
    if (!s.drag) { if (!e.target.closest('button')) setSnap(snap === 0 ? 1 : snap === 1 ? 2 : 0); return; }
    const h = s.h - (e.clientY - s.y);
    let best = [0, 1, 2].reduce((a, i) => Math.abs(sheetH(i) - h) < Math.abs(sheetH(a) - h) ? i : a, 0);
    if (s.v > .6) best = Math.max(0, [0, 1, 2].filter(i => sheetH(i) < h).pop() ?? 0);
    else if (s.v < -.6) best = [0, 1, 2].find(i => sheetH(i) > h) ?? 2;
    setSnap(best);
    head.dataset.justDragged = '1'; setTimeout(() => delete head.dataset.justDragged, 50);
  };
  head.addEventListener('pointerup', up);
  head.addEventListener('pointercancel', up);
  head.addEventListener('click', e => { if (head.dataset.justDragged) { e.stopPropagation(); e.preventDefault(); } }, true);
}

/* ---------------- Mise en page ---------------- */
function layout() {
  const top = $('#top'), panel = $('#panel'), zones = $('#zones');
  const vf = $('#v-fiche');
  if (isDesk()) { if (vf.parentElement !== $('#detail')) $('#detail').appendChild(vf); }
  else if (vf.parentElement !== $('#pbody')) { $('#pbody').appendChild(vf); document.body.classList.remove('detail-open'); }
  if (isDesk()) {
    if (top.parentElement !== panel) panel.insertBefore(top, panel.firstChild);
    if (zones.parentElement !== document.body) document.body.appendChild(zones);
    panel.style.transform = '';
  } else {
    if (top.parentElement !== document.body) document.body.insertBefore(top, panel);
    if (zones.parentElement !== top) top.insertBefore(zones, $('#banner'));
  }
  const head = $('#sheethead').offsetHeight;
  document.documentElement.style.setProperty('--headh', head + 'px');
  document.documentElement.style.setProperty('--sheetc', (isDesk() ? 0 : sheetH(0)) + 'px');
  setSnap(snap, false);
  if (map) map.resize();
}
function banner(open) {
  $('#banner').hidden = !open; $('#infobtn').hidden = open;
  store.set('cs61.banner', open);
  requestAnimationFrame(layout);
}

/* ---------------- Divers ---------------- */
let tt;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 1800); }
function legend() {
  const c = new Map(); OFFRES.forEach(o => c.set(o.univ, (c.get(o.univ) || 0) + 1));
  $('#legbody').innerHTML = Object.keys(UNIV).map(u => `<div class="lg"><span class="sw2" style="background:${UNIV[u]}"></span>${esc(u)} <small>${c.get(u) || 0}</small></div>`).join('') +
    '<div class="lg"><span class="ring"></span>Position approximative</div><div class="lg"><span class="clu">12</span>Groupe d\'offres (cliquer pour zoomer)</div><div class="lg"><span class="rkm">3</span>Rang dans mon panier</div>';
}

function bind() {
  let qt;
  $('#q').addEventListener('input', e => {
    $('#qclear').hidden = !e.target.value;
    clearTimeout(qt); qt = setTimeout(() => { Q = norm(e.target.value).split(/\s+/).filter(Boolean); apply(); }, 120);
  });
  $('#q').addEventListener('keydown', e => { if (e.key === 'Enter') { e.target.blur(); if (!isDesk() && snap === 0) setSnap(1); } });
  $('#qclear').addEventListener('click', () => { $('#q').value = ''; $('#qclear').hidden = true; Q = []; apply(); });
  $('#pills').addEventListener('click', e => { const b = e.target.closest('[data-dim]'); if (b) { e.stopPropagation(); openPop(b); } });
  $('#pop').addEventListener('change', e => {
    const k = $('#pop').dataset.dim, s = F[k];
    e.target.checked ? s.add(e.target.value) : s.delete(e.target.value);
    apply(); $('[data-reset]', $('#pop')).textContent = s.size ? 'Tout désélectionner' : '';
  });
  $('#pop').addEventListener('click', e => {
    if (e.target.closest('[data-reset]')) { const k = $('#pop').dataset.dim; F[k].clear(); apply(); $$('input', $('#pop')).forEach(i => i.checked = false); e.target.textContent = ''; }
  });
  document.addEventListener('pointerdown', e => { if (!$('#pop').hidden && !e.target.closest('#pop,[data-dim]')) closePop(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closePop(); if (popup) popup.remove(); if (ficheN != null) closeFiche(); } });
  $('#clear').addEventListener('click', () => { DIMS.forEach(d => F[d.k].clear()); Q = []; $('#q').value = ''; $('#qclear').hidden = true; closePop(); apply(); });
  $('#zones').addEventListener('click', e => { const b = e.target.closest('[data-zone]'); if (b) zone(b.dataset.zone); });
  $('#bannerclose').addEventListener('click', () => banner(false));
  $('#infobtn').addEventListener('click', () => banner(true));
  $$('.tabs [data-tab]').forEach(b => b.addEventListener('click', () => { showTab(b.dataset.tab); if (!isDesk() && snap === 0) setSnap(1); }));
  $('.seg').addEventListener('click', e => { const b = e.target.closest('[data-sort]'); if (!b) return; sortKey = b.dataset.sort; $$('.seg [data-sort]').forEach(x => x.setAttribute('aria-checked', x === b)); renderList(); });
  $('#legbtn').addEventListener('click', () => { const o = $('#legbody').hidden; $('#legbody').hidden = !o; $('#legbtn').setAttribute('aria-expanded', o); });

  const body = $('#pbody');
  const onPanelClick = e => {
    const t = e.target;
    let b;
    if ((b = t.closest('[data-add]'))) { e.stopPropagation(); return toggleCart(b.dataset.add); }
    if (t.closest('[data-back]')) return closeFiche();
    if ((b = t.closest('[data-mv]'))) { const n = b.closest('.ci').dataset.n, i = cart.indexOf(n), j = i + +b.dataset.mv; if (j < 0 || j >= cart.length) return; [cart[i], cart[j]] = [cart[j], cart[i]]; return cartChanged(); }
    if ((b = t.closest('[data-del]'))) { cart = cart.filter(x => x !== b.dataset.del); return cartChanged(); }
    if (t.closest('[data-copy]')) return copyCart();
    if ((b = t.closest('[data-empty]'))) { if (b.dataset.sure) { cart = []; return cartChanged(); } b.dataset.sure = 1; b.textContent = 'Confirmer ?'; return; }
    if (t.closest('[data-stog]')) { statsAll = !statsAll; return renderStats(); }
    if ((b = t.closest('[data-open]'))) return openFiche(b.dataset.open);
    if ((b = t.closest('.row[data-n]'))) return openFiche(b.dataset.n);
  };
  body.addEventListener('click', onPanelClick);
  $('#detail').addEventListener('click', onPanelClick);
  body.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-stog]')) { e.preventDefault(); statsAll = !statsAll; renderStats(); } });
  body.addEventListener('pointerdown', e => { const h = e.target.closest('.handle'); if (h) dragStart(e, h.closest('.ci')); });
  const list = $('#list');
  list.addEventListener('mouseover', e => { const r = e.target.closest('.row'); if (r) setHL(BY.get(r.dataset.n)); });
  list.addEventListener('mouseleave', () => setHL(null));
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(layout, 80); });
}

async function main() {
  try {
    const r = await fetch('data/offres.json?v=12', { cache: 'no-cache' });
    OFFRES = await r.json();
  } catch (e) { $('#count').textContent = 'Erreur de chargement des données'; return; }
  TOTAL = OFFRES.length;
  for (const o of OFFRES) { o._h = norm([o.n, o.objet, o.struct, o.dir, o.serv, o.ville, o.dep, o.dcode, o.min, o.sig, o.univ, o.ctx, o.att].join(' ')); BY.set(o.n, o); }
  cart = store.get('cs61.cart', []).filter(n => BY.has(n)).slice(0, MAXCART);
  filtered = OFFRES.slice();
  bind(); legend();
  const bo = store.get('cs61.banner', true); $('#banner').hidden = !bo; $('#infobtn').hidden = bo;
  apply(); cartChanged(); initSheet(); layout();
  initMap();
  loadCPT(); setInterval(loadCPT, 10 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadCPT(); });
}
main();
