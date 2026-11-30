import { int, length, bytes, ORDER, kindVar } from './format.js';

const NOTES = {
  oneshot: (c) => `Each of these went through Untessellator's own code with its default settings: open the STL,
    press Auto-paint, then Export STEP. Nobody painted anything. When an export isn't every face analytic,
    Untessellator offers Repair; the parts that needed it are marked. The ${int(c.tried + (c.pending ?? 0))} candidates
    are Onshape's own mesh exports of ABC parts that no Untessellator model was trained or tuned on.${c.pending
    ? ` ${int(c.tried)} have run so far, and the rest are still running.` : ''}`,
  painted: () => `Parts the one-shot run missed, which a person then repainted in Untessellator: a few faces on
    some, most of them on others. They're held to the same bar as the one-shot parts.`,
  missed: () => `The one-shot parts Untessellator doesn't match yet. Each picture is the original CAD. Open a part
    to see what went wrong, or to paint it yourself in Untessellator.`,
};
const MISS_LABELS = {
  'face types differ': 'A face was split, merged or given the wrong surface type',
  'not the same solids': "The export didn't close into valid solids",
  'a face is more than the tolerance off': 'Every face was right, but one is more than 1 µm off',
  'volume differs': 'Faces matched, but the volume is off',
  'faces do not pair one-to-one': "Faces don't pair one to one",
  'no export': "The export didn't finish",
};
const SHORT = {
  'face types differ': 'Faces differ',
  'not the same solids': 'Not valid solids',
  'a face is more than the tolerance off': 'One face off',
  'volume differs': 'Volume off',
  'faces do not pair one-to-one': "Faces don't pair",
  'no export': "Export didn't finish",
};
const LABEL = { plane: 'Plane', cylinder: 'Cylinder', cone: 'Cone', sphere: 'Sphere', torus: 'Torus', bspline: 'B-spline',
  revolution: 'Revolved', extrusion: 'Extruded', other: 'Other' };
const FREEFORM = ['bspline', 'revolution', 'extrusion', 'other'];
const TABS = ['oneshot', 'missed', 'painted'];

const $ = (id) => document.getElementById(id);
const data = await (await fetch('data/gallery.json')).json();
let corpus = TABS.find((t) => location.hash === `#${t}`) ?? 'oneshot';
const active = new Set();
let reason = null;

const curved = (p) => p.faces - (p.types.plane ?? 0);
/** How far a miss is from matching: the faces its export has too many or too few of, by type (none when the
 * types were right), then how far off its worst face is. A part with no export goes last. */
const offBy = (p) => p.reason === 'no export' ? Infinity : (p.types_off ?? 0);
const SORTS = {
  faces: (a, b) => b.faces - a.faces,
  curved: (a, b) => curved(b) - curved(a) || b.faces - a.faces,
  dev: (a, b) => a.corpus === 'missed'
    ? offBy(a) - offBy(b) || (a.max_dev_mm ?? Infinity) - (b.max_dev_mm ?? Infinity) || a.faces - b.faces
    : a.max_dev_mm - b.max_dev_mm,
  tris: (a, b) => b.triangles - a.triangles,
};

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
}

function stats() {
  const c = data.corpora[corpus];
  const parts = data.parts.filter((p) => p.corpus === corpus);
  const one = data.corpora.oneshot;
  const cells = corpus === 'oneshot'
    ? [[`${int(c.matched)} of ${int(c.tried)}`, `held-out parts matched with no painting${c.pending ? ' (run so far)' : ''}${
        c.repaired ? `, ${int(c.matched - c.repaired)} straight from Export` : ''}`],
       [int(parts.reduce((s, p) => s + p.faces, 0)), 'faces recovered, every one'],
       [length(median(parts.map((p) => p.max_dev_mm))), 'median distance, worst face of each part'],
       [int(Math.max(0, ...parts.map((p) => p.faces))), 'faces in the largest match']]
    : corpus === 'missed'
      ? [[`${int(parts.length)} of ${int(one.tried)}`, 'one-shot parts not matched yet'],
         [int(parts.filter((p) => p.reason === 'face types differ').length), 'with a face split, merged or wrongly typed'],
         [int(parts.filter((p) => FREEFORM.some((k) => p.types[k])).length), 'with B-spline, revolved or extruded faces'],
         [int(c.painted), 'matched since by painting by hand']]
      : [[int(parts.length), 'parts matched after painting by hand'],
         [int(parts.reduce((s, p) => s + p.faces, 0)), 'faces recovered, every one'],
         [length(median(parts.map((p) => p.max_dev_mm))), 'median distance, worst face of each part'],
         parts.some((p) => p.hand_groups != null)     // only a part with its report.zip has the count
           ? [int(parts.reduce((s, p) => s + (p.hand_groups ?? 0), 0)), 'faces painted by hand']
           : [int(Math.max(0, ...parts.map((p) => p.faces))), 'faces in the largest match']];
  $('stats').innerHTML = cells.map(([v, l]) => `<div class="stat"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('');
}

function chips(types) {
  return ORDER.filter((k) => types[k]).map((k) =>
    `<span title="${types[k]} ${LABEL[k] ?? k}"><i class="dot" style="--c:${kindVar(k)}"></i>${types[k]}</span>`).join('');
}

/** A miss's export against the original, by type: "+1 torus −1 plane", the biggest first. */
function diffChips(diff) {
  const rows = Object.entries(diff ?? {}).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const shown = rows.slice(0, 3).map(([k, v]) => `<span title="${int(Math.abs(v))} ${v > 0 ? 'more' : 'fewer'} ${
    LABEL[k] ?? k} faces than the original"><i class="dot" style="--c:${kindVar(k)}"></i>${v > 0 ? '+' : '−'}${int(Math.abs(v))}</span>`).join('');
  return shown + (rows.length > 3 ? `<span>+${rows.length - 3} more</span>` : '');
}

function missLine(p) {
  if (p.reason === 'face types differ') return `<div class="miss-line">✗ Faces differ <span class="chips">${diffChips(p.type_diff)}</span></div>`;
  if (p.reason === 'a face is more than the tolerance off') return `<div class="miss-line">✗ One face <b>${length(p.max_dev_mm)}</b> off</div>`;
  return `<div class="miss-line">✗ ${SHORT[p.reason] ?? p.reason}</div>`;
}

function card(p) {
  const hand = p.corpus === 'painted' && p.hand_groups != null
    ? `<div class="card-title">${int(p.hand_groups)} of ${int(p.faces)} faces painted by hand</div>`
    : p.repaired && p.corpus !== 'missed' ? '<div class="card-title">after the Repair button</div>' : '';
  const result = p.corpus === 'missed'
    ? missLine(p) + (p.painted ? '<div class="dev">✓ Matched by painting by hand</div>' : '')
    : `<div class="dev">✓ within <b>${length(p.max_dev_mm)}</b></div>`;
  const alt = p.corpus === 'missed' ? `${p.title}, the original CAD, ${p.faces} faces` : `${p.title}, ${p.faces} faces`;
  return `<a class="card" href="part.html?id=${encodeURIComponent(p.id)}">
    <div class="thumb"><img src="parts/${p.id}/thumb.png" loading="lazy" alt="${alt}"></div>
    <div class="card-body">
      <div class="card-title">${p.title}</div>
      <div class="faces"><b>${int(p.faces)}</b> faces <span class="from">from ${int(p.triangles)} triangles</span></div>
      <div class="chips">${chips(p.types)}</div>
      ${hand}
      ${result}
    </div>
  </a>`;
}

function filters(parts) {
  const present = ORDER.filter((k) => parts.some((p) => p.types[k]));
  for (const k of [...active]) if (!present.includes(k)) active.delete(k);
  $('filters').innerHTML = present.map((k) =>
    `<button class="filter" data-kind="${k}" aria-pressed="${active.has(k)}"><i class="dot" style="--c:${kindVar(k)}"></i>${LABEL[k] ?? k}</button>`).join('');
  const box = $('reasons');
  box.hidden = corpus !== 'missed';
  if (box.hidden) return;
  const counts = Object.entries(data.corpora.oneshot.misses ?? {});
  if (reason && !counts.some(([k]) => k === reason)) reason = null;
  box.innerHTML = counts.map(([k, n]) =>
    `<button class="filter" data-reason="${k}" aria-pressed="${reason === k}" title="${MISS_LABELS[k] ?? k}">${SHORT[k] ?? k}<span class="n">${int(n)}</span></button>`).join('');
}

function misses() {
  const box = $('misses');
  const c = data.corpora[corpus];
  const rows = Object.entries(c.misses ?? {});
  if (corpus !== 'oneshot' || !rows.length) { box.hidden = true; return; }
  const total = rows.reduce((s, [, n]) => s + n, 0);
  box.hidden = false;
  box.innerHTML = `<h2>Why the other ${int(total)} didn't make it</h2>
    <p>Most of the misses are close. Click a reason to see those parts.</p>
    <div class="bars">${rows.map(([k, n]) => `<button class="bar" data-reason="${k}"><span>${MISS_LABELS[k] ?? k}</span><span class="n">${int(n)}</span>
      <span class="track"><span class="fill" style="width:${(100 * n / total).toFixed(1)}%"></span></span></button>`).join('')}</div>`;
}

function corpusPanel() {
  const box = $('corpus');
  const c = data.corpus;
  box.hidden = !c;
  if (!c) return;
  box.innerHTML = `<div>
      <h2>Test your own changes</h2>
      <p>Download all ${int(c.parts)} one-shot parts: each STL, its original STEP, the original face of every
        triangle, and Untessellator's result on each. Score your STEP files the same way with
        <a href="https://github.com/h0witzer/Untessellator/blob/main/ml/corpus_score.py">ml/corpus_score.py</a>.
        The README in the download has the steps.</p>
    </div>
    <a class="download" href="${c.url}">Download all ${int(c.parts)} parts
      <small>${c.url.split('/').pop()} · ${bytes(c.bytes)}</small></a>`;
}

function render() {
  for (const t of document.querySelectorAll('.tab')) t.setAttribute('aria-selected', String(t.dataset.corpus === corpus));
  for (const el of document.querySelectorAll('[data-count]')) el.textContent = int(data.parts.filter((p) => p.corpus === el.dataset.count).length);
  $('grid').setAttribute('aria-labelledby', `tab-${corpus}`);
  $('corpus-note').textContent = NOTES[corpus](data.corpora[corpus]).replace(/\s+/g, ' ');
  if (data.engine) {
    $('engine').innerHTML = `Results from Untessellator at commit <a href="https://github.com/h0witzer/Untessellator/commit/${
      data.engine}"><code>${data.engine.slice(0, 7)}</code></a>, built ${data.generated}.`;
  }
  stats();
  const all = data.parts.filter((p) => p.corpus === corpus);
  filters(all);
  const shown = all.filter((p) => [...active].every((k) => p.types[k]) && (corpus !== 'missed' || !reason || p.reason === reason))
    .sort(SORTS[$('sort').value]);
  $('controls').hidden = !all.length;
  $('grid').innerHTML = shown.length ? shown.map(card).join('')
    : `<div class="empty">${all.length ? 'No part fits all of those filters.'
      : 'Nothing here yet. Hand-painted parts are on their way.'}</div>`;
  misses();
}

function show(next) {
  corpus = next;
  history.replaceState(null, '', corpus === 'oneshot' ? location.pathname : `#${corpus}`);
  render();
}

document.querySelector('.tabs').addEventListener('click', (e) => {
  const t = e.target.closest('.tab');
  if (t) show(t.dataset.corpus);
});
$('filters').addEventListener('click', (e) => {
  const b = e.target.closest('.filter');
  if (!b) return;
  if (active.has(b.dataset.kind)) active.delete(b.dataset.kind); else active.add(b.dataset.kind);
  render();
});
$('reasons').addEventListener('click', (e) => {
  const b = e.target.closest('.filter');
  if (!b) return;
  reason = reason === b.dataset.reason ? null : b.dataset.reason;
  render();
});
$('misses').addEventListener('click', (e) => {
  const b = e.target.closest('.bar');
  if (!b) return;
  reason = b.dataset.reason;
  active.clear();
  show('missed');
  document.querySelector('.tabs').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('sort').addEventListener('change', render);
corpusPanel();
render();
