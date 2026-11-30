import { mountViewer, KIND_LABELS } from './view.js';
import { int, length, ratio, bytes, sig, ORDER, kindVar } from './format.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const id = params.get('id');
const data = await (await fetch('data/gallery.json')).json();
const p = data.parts.find((x) => x.id === id);

if (!p) {
  $('status').textContent = 'No such part.';
  $('facts').insertAdjacentHTML('beforeend', '<h1>Part not found</h1><p class="note">It may have been renamed or removed.</p>');
  throw new Error(`no part ${id}`);
}
document.title = `${p.title} · Untessellator Gallery`;
const missed = p.corpus === 'missed';

/** A face's size, from the original's parameters, the way a drawing would dimension it. */
function size(kind, s) {
  if (!s) return '';
  if (kind === 'cylinder' || kind === 'sphere') return `Ø ${sig(2 * s.radius, 6)} mm`;
  if (kind === 'cone') return `${sig(s.half_angle_deg, 5)}° half-angle`;
  if (kind === 'torus') return `R ${sig(s.major_radius, 6)} · r ${sig(s.minor_radius, 6)} mm`;
  return '';
}

const credit = p.credit
  ? `<p class="credit">${p.link ? `<a href="${p.link}">${p.credit}</a>` : p.credit}${p.license ? ` · ${p.license}` : ''}</p>` : '';
const timing = p.paint_secs != null
  ? `<dt>Auto-paint</dt><dd>${sig(p.paint_secs)} s</dd><dt>Export</dt><dd>${sig(p.knit_secs)} s</dd>` : '';

// ---- facts panel: a match
function matchFacts() {
  const types = ORDER.filter((k) => p.types[k]);
  const err = p.param_err ?? {};
  const closeness = [
    ['Worst face, either way', length(p.max_dev_mm)],
    ['Volume difference', ratio(p.vol_rel_err)],
    err.radius != null && ['Largest radius difference', length(err.radius)],
    err.major_radius != null && ['Largest torus R difference', length(err.major_radius)],
    err.minor_radius != null && ['Largest torus r difference', length(err.minor_radius)],
    err.half_angle_deg != null && ['Largest cone angle difference', `${sig(err.half_angle_deg)}°`],
    err.axis_deg != null && ['Largest axis or normal difference', `${sig(err.axis_deg)}°`],
  ].filter(Boolean);
  const repair = p.repaired
    ? `<dt>Repair button</dt><dd>${int(p.repair_kept)} change${p.repair_kept === 1 ? '' : 's'} kept, ${sig(p.repair_secs)} s</dd>` : '';
  const hand = p.corpus === 'painted' && p.hand_groups != null
    ? `<dt>Faces painted by hand</dt><dd>${int(p.hand_groups)} of ${int(p.groups ?? p.faces)}</dd>` : '';
  const sameTopo = p.edges[0] === p.edges[1] && p.vertices[0] === p.vertices[1];

  $('facts').insertAdjacentHTML('beforeend', `
    <div>
      <h1>${p.title}</h1>
      ${credit}
    </div>
    <div class="verdict">✓ Matches the original CAD
      <span>${int(p.faces)} faces, the same surface types, every face within ${length(p.max_dev_mm)}.</span></div>
    <div class="panel">
      <h2>Faces by type</h2>
      <table>
        <thead><tr><th>Surface</th><th class="num">Original</th><th class="num">Untessellator</th></tr></thead>
        <tbody>${types.map((k) => `<tr><td><i class="dot" style="--c:${kindVar(k)}"></i>${KIND_LABELS[k]}</td>
          <td class="num">${int(p.types[k])}</td><td class="num">${int(p.types[k])}</td></tr>`).join('')}
          <tr><td><b>Total</b></td><td class="num"><b>${int(p.faces)}</b></td><td class="num"><b>${int(p.faces)}</b></td></tr>
        </tbody>
      </table>
    </div>
    <div class="panel">
      <h2>How close</h2>
      <dl>${closeness.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
    </div>
    <div class="panel">
      <h2>Topology</h2>
      <table>
        <thead><tr><th></th><th class="num">Original</th><th class="num">Untessellator</th></tr></thead>
        <tbody>
          <tr><td>Edges</td><td class="num">${int(p.edges[0])}</td><td class="num">${int(p.edges[1])}</td></tr>
          <tr><td>Vertices</td><td class="num">${int(p.vertices[0])}</td><td class="num">${int(p.vertices[1])}</td></tr>
        </tbody>
      </table>
      <p class="note" style="margin-top:8px">${sameTopo ? 'Identical: the same faces, edges and vertices.'
        : 'Edge and vertex counts can differ in how a closed edge or face is split. They aren\'t part of the match.'}</p>
    </div>
    <div class="panel">
      <h2>Input</h2>
      <dl>
        <dt>Triangles</dt><dd>${int(p.triangles)}</dd>
        ${p.mesher ? `<dt>Exported by</dt><dd>${p.mesher}</dd>` : ''}
        <dt>Part size</dt><dd>${sig(p.diag_mm, 3)} mm across</dd>
        ${timing}${repair}${hand}
      </dl>
      ${p.repaired ? `<p class="note" style="margin-top:8px">The first export wasn't every face analytic, so Untessellator
        offered Repair. Repair changed ${int(p.repair_kept)} group${p.repair_kept === 1 ? '' : 's'} on its own, and the
        second export is the one shown.</p>` : ''}
    </div>
    <a class="download" href="parts/${p.id}/${p.id}.zip" download>Download the STL and both STEP files
      <small>input.stl · export.step · original.step · match.json · ${bytes(p.zip_bytes)}</small></a>
    <p class="note">Open export.step and original.step side by side in any CAD program. match.json has the
      numbers for every face. To run it yourself, drop input.stl into
      <a href="https://untessellator.com/">Untessellator</a> and press Auto-paint, then Export STEP${p.repaired
        ? ', then Repair when it\'s offered, then Export STEP again' : ''}.</p>
  `);
}

// ---- facts panel: a one-shot miss
const TIER = {
  analytic: 'Every face analytic', hybrid: 'Some faces flat facets', planar: 'Curved faces flat facets',
  faceted: 'All flat facets', none: 'No closed solid',
};
/** Untessellator on localhost when the gallery is (a review build: ?app=http://localhost:<port>/). */
const APP = ['localhost', '127.0.0.1'].includes(location.hostname) && params.get('app') || 'https://untessellator.com/';

function why() {
  if (p.reason === 'face types differ') {
    return p.ours_faces === p.faces ? `The export has ${int(p.faces)} faces like the original, but some have the wrong surface type.`
      : `The export has ${int(p.ours_faces)} faces where the original has ${int(p.faces)}.`;
  }
  if (p.reason === 'not the same solids') {
    const n = p.ours_solids?.[0] ?? 1;
    return `The export isn't ${n === 1 ? 'one valid closed solid' : `${int(n)} valid closed solids`} like the original.`;
  }
  if (p.reason === 'a face is more than the tolerance off') {
    return `Every face has the right type, but one is ${length(p.max_dev_mm)} from the original, more than 1 µm.`;
  }
  if (p.reason === 'volume differs') return 'Every face is right, but the volume is off.';
  if (p.reason === 'no export') return "The export didn't finish.";
  return p.detail ?? p.reason;
}

function missFacts() {
  const t = p.types, o = p.ours_types ?? {}, g = p.group_types ?? {};
  const kinds = ORDER.filter((k) => t[k] || o[k] || g[k]);
  const sum = (x) => Object.values(x).reduce((s, v) => s + v, 0);
  const has = { o: p.ours_types != null, g: p.group_types != null };
  const cell = (x, k, on) => `<td class="num">${on ? int(x[k] ?? 0) : '–'}</td>`;
  const off = (k) => has.o && (o[k] ?? 0) !== (t[k] ?? 0);
  const stl = new URL(`parts/${p.id}/${p.id}.stl`, location.href).href;
  const open = `${APP}?mesh=${encodeURIComponent(stl)}`;
  const files = ['original.step', 'labels.json', p.ours_view && 'export.step', 'match.json'].filter(Boolean);

  $('facts').insertAdjacentHTML('beforeend', `
    <div>
      <h1>${p.title}</h1>
      ${credit}
    </div>
    <div class="verdict miss">✗ Not matched yet
      <span>${why()}</span></div>
    ${p.painted ? `<a class="verdict" href="part.html?id=${encodeURIComponent(p.painted)}">✓ Matched by painting by hand
      <span>See the painted part.</span></a>` : ''}
    <a class="download" href="${open}">Open in Untessellator
      <small>${p.id}.stl · ${bytes(p.stl_bytes)}</small></a>
    <p class="note">Press Auto-paint, repaint the faces that are wrong, then Export STEP.</p>
    <div class="panel">
      <h2>Faces by type</h2>
      <table>
        <thead><tr><th>Surface</th><th class="num">Original</th><th class="num">Auto-paint</th><th class="num">Export</th></tr></thead>
        <tbody>${kinds.map((k) => `<tr${off(k) ? ' class="off"' : ''}><td><i class="dot" style="--c:${kindVar(k)}"></i>${KIND_LABELS[k]}</td>
          <td class="num">${int(t[k] ?? 0)}</td>${cell(g, k, has.g)}${cell(o, k, has.o)}</tr>`).join('')}
          <tr><td><b>Total</b></td><td class="num"><b>${int(p.faces)}</b></td>
            <td class="num"><b>${has.g ? int(sum(g)) : '–'}</b></td><td class="num"><b>${has.o ? int(p.ours_faces) : '–'}</b></td></tr>
        </tbody>
      </table>
      <p class="note" style="margin-top:8px">Auto-paint counts the groups it painted. Export counts the faces of the STEP it
        built from them. Rows that differ from the original are marked.</p>
    </div>
    <div class="panel">
      <h2>Input and export</h2>
      <dl>
        <dt>Triangles</dt><dd>${int(p.triangles)}</dd>
        ${p.mesher ? `<dt>Exported by</dt><dd>${p.mesher}</dd>` : ''}
        ${p.diag_mm ? `<dt>Part size</dt><dd>${sig(p.diag_mm, 3)} mm across</dd>` : ''}
        ${timing}
        ${p.tier ? `<dt>Export result</dt><dd>${TIER[p.tier] ?? p.tier}</dd>` : ''}
        ${p.repaired ? '<dt>Repair button</dt><dd>pressed</dd>' : ''}
      </dl>
    </div>
    <a class="download secondary" href="parts/${p.id}/${p.id}.zip" download>Download the STEP files
      <small>${files.join(' · ')} · ${bytes(p.zip_bytes)}</small></a>
    <p class="note">labels.json gives the original face of every triangle of the STL.${p.ours_view || !p.ours_types ? ''
      : ' Untessellator\'s export isn\'t included because it fell back to flat facets.'}
      <a href="./#missed">All parts not matched yet</a></p>
  `);
}

if (missed) missFacts(); else matchFacts();

// ---- viewer
const VIEWS = missed
  ? { original: [`parts/${p.id}/view.bin`, p.types], ours: p.ours_view ? [`parts/${p.id}/view-ours.bin`, p.ours_types] : null }
  : { ours: [`parts/${p.id}/view.bin`, p.types] };
const legend = (types) => {
  $('legend').innerHTML = ORDER.filter((k) => types[k]).map((k) =>
    `<span><i class="dot" style="--c:${kindVar(k)}"></i>${KIND_LABELS[k]}</span>`).join('');
};
let current = missed ? 'original' : 'ours';
legend(VIEWS[current][1]);
if (missed) {
  $('view').setAttribute('aria-label', '3D view of the original CAD, faces colored by surface type');
  $('which').hidden = false;
  if (!VIEWS.ours) {
    $('show-ours').disabled = true;
    $('show-ours').title = p.ours_types ? 'The export fell back to flat facets, so it has no view' : "The export didn't finish";
  }
}

const hover = $('hover');
let viewer;
try {
  viewer = await mountViewer($('view'), VIEWS[current][0], {
    onHover(face, e) {
      if (face < 0 || !e) { hover.style.display = 'none'; return; }
      const head = viewer.part.userData.head;
      const kind = head.kinds[head.faces[face][0]];
      const info = head.info?.[face];
      hover.textContent = [KIND_LABELS[kind], size(kind, info?.[1]), info ? `within ${length(info[0])}` : '']
        .filter(Boolean).join(' · ');
      const r = $('stage').getBoundingClientRect();
      hover.style.left = `${e.clientX - r.left}px`;
      hover.style.top = `${e.clientY - r.top}px`;
      hover.style.display = 'block';
    },
  });
  $('status').remove();
} catch (e) {
  $('status').textContent = `Couldn't load the 3D view (${e.message}).`;
}

$('which').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || !viewer || b.disabled) return;
  const next = b.dataset.view;
  if (next === current) return;
  await viewer.show(VIEWS[next][0]);
  current = next;
  for (const x of $('which').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x.dataset.view === current));
  $('view').setAttribute('aria-label', `3D view of ${current === 'ours' ? "Untessellator's export" : 'the original CAD'}, faces colored by surface type`);
  legend(VIEWS[current][1]);
});
$('fit').addEventListener('click', () => viewer?.fit());
$('edges').addEventListener('click', (e) => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', String(on));
  viewer?.setEdges(on);
});

/** Triangle soup from a binary or ASCII STL. */
function readStl(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.byteLength >= 84 && 84 + dv.getUint32(80, true) * 50 === buf.byteLength) {
    const n = dv.getUint32(80, true), out = new Float32Array(n * 9);
    for (let t = 0; t < n; t++) for (let i = 0; i < 9; i++) out[t * 9 + i] = dv.getFloat32(84 + t * 50 + 12 + i * 4, true);
    return out;
  }
  const v = [...new TextDecoder().decode(buf).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)];
  return Float32Array.from(v.flatMap((m) => [+m[1], +m[2], +m[3]]));
}

let soup = null;
$('mesh').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const on = btn.getAttribute('aria-pressed') !== 'true';
  if (!viewer) return;
  if (!on) { viewer.removeOverlay('input'); btn.setAttribute('aria-pressed', 'false'); return; }
  if (!soup) {
    btn.disabled = true;
    btn.textContent = 'Loading triangles…';
    try {
      if (missed) {
        soup = readStl(new Uint8Array(await (await fetch(`parts/${p.id}/${p.id}.stl`)).arrayBuffer()));
      } else {
        const { unzipSync } = await import('fflate');
        const zip = new Uint8Array(await (await fetch(`parts/${p.id}/${p.id}.zip`)).arrayBuffer());
        soup = readStl(unzipSync(zip, { filter: (f) => f.name === 'input.stl' })['input.stl']);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = 'Input triangles';
    }
  }
  viewer.addOverlay('input', soup);
  btn.setAttribute('aria-pressed', 'true');
});
