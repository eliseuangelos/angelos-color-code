/* ==========================================================================
   AECC — ANGELOS COLOR CODE · script.js
   Camadas: 1) lógica matemática pura · 2) interface (DOM) · 3) autoteste
   ========================================================================== */
'use strict';

/* ───────── 1. LÓGICA MATEMÁTICA (sem DOM) ───────── */
const CHANNELS = ['RED', 'GREEN', 'BLUE'];
const MAX_MULT = 1e9;

/** Remove acentos (Á→A, Ç→C…), padroniza maiúsculas e apara espaços. */
const normalizeName = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();

/** Valor da letra no alfabeto: A=1 … Z=26. */
const letterValue = ch => ch.charCodeAt(0) - 64;

/** Soma as letras de um grupo, mantendo cada valor para a memória de cálculo. */
function sumGroup(group) {
  const letters = [...group].map(ch => ({ ch, v: letterValue(ch) }));
  return { letters, sum: letters.reduce((t, l) => t + l.v, 0) };
}

/** Canal RGB (0–255), correto também para negativos: ((round(C) % 256) + 256) % 256. */
const normalizeChannel = c => ((Math.round(c) % 256) + 256) % 256;

const toHex2 = n => n.toString(16).padStart(2, '0').toUpperCase();
const rgbToHex = rgb => '#' + rgb.map(toHex2).join('');

/** Valida e separa "PRI-NO-ME" em três grupos. Retorna { groups, errors }. */
function parseGroups(raw) {
  const text = normalizeName(raw);
  if (!text) return { errors: ['Nome vazio: informe três grupos separados por hífen (ex.: PRI-NO-ME).'] };
  const errors = [];
  const bad = [...new Set(text.replace(/[A-Z-]/g, ''))];
  if (bad.length) errors.push('Caracteres inválidos: ' + bad.map(c => (c === ' ' ? '(espaço)' : c)).join(' ') + '. Use apenas letras e hífens.');
  const groups = text.split('-');
  if (groups.length !== 3) errors.push(`Use exatamente 3 grupos separados por hífen (encontrado: ${groups.length}).`);
  else {
    const missing = CHANNELS.filter((_, i) => !groups[i]);
    if (missing.length) errors.push('Grupo ausente: ' + missing.join(', ') + '.');
  }
  return errors.length ? { errors } : { groups, errors };
}

/** Aceita inteiros, decimais (ponto ou vírgula), zero e negativos. */
function parseMultiplier(raw) {
  const t = String(raw).trim().replace('\u2212', '-').replace(',', '.');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return { error: 'Multiplicador inválido: informe um número (ex.: 3, 0, -2 ou 1,5).' };
  const value = Number(t);
  if (Math.abs(value) > MAX_MULT) return { error: 'Multiplicador fora do limite (máximo ±1.000.000.000).' };
  return { value };
}

/** Pipeline completo de um nome: grupos → somas → C = S × M → RGB → HEX. */
function computeColor(rawName, rawMult) {
  const p = parseGroups(rawName), m = parseMultiplier(rawMult);
  const out = { ok: false, nameErrors: p.errors || [], multError: m.error || null, mult: m.value, groups: p.groups };
  if (!p.groups || m.error) return out;
  const channels = p.groups.map((group, i) => {
    const { letters, sum } = sumGroup(group);
    const raw = +(sum * m.value).toFixed(9); // C = S × M, sem ruído binário de decimais
    return { name: CHANNELS[i], group, letters, sum, mult: m.value, raw, final: normalizeChannel(raw) };
  });
  const rgb = channels.map(c => c.final);
  return Object.assign(out, { ok: true, label: p.groups.join(''), channels, rgb, hex: rgbToHex(rgb) });
}

/* ───────── 1b. UTILIDADES DE COR (puras) ───────── */
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];
const LIGHTS = [0.97, 0.93, 0.86, 0.78, 0.7, 0.62, 0.53, 0.44, 0.34, 0.24]; // luminosidade OKLCH de cada degrau
const hexToRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const enc = v => { v = Math.min(1, Math.max(0, v)); return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); };
const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); // WCAG 2.x
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const wcag = c => (c >= 7 ? 'AAA' : c >= 4.5 ? 'AA' : c >= 3 ? 'AA grande' : 'falha');

function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l * 100];
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, (d / (1 - Math.abs(2 * l - 1))) * 100, l * 100];
}
function hslToRgb([h, s, l]) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map(n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))));
}
/** OKLCH → sRGB; se a cor sair do gamut, reduz o croma até caber. */
function oklchToRgb(L, C, h) {
  const rad = h * Math.PI / 180;
  const at = c => {
    const a = c * Math.cos(rad), b = c * Math.sin(rad);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  };
  const fits = v => v.every(x => x >= -1e-6 && x <= 1 + 1e-6);
  let lo = 0, hi = C;
  if (!fits(at(C))) { for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (fits(at(mid))) lo = mid; else hi = mid; } hi = lo; }
  return at(hi).map(enc);
}
/** Escala de 10 tons (50…900) em OKLCH: matiz e croma da semente, degraus perceptualmente uniformes. */
const scale = rgb => { const [, C, h] = oklch(rgb); return LIGHTS.map(L => rgbToHex(oklchToRgb(L, C, h))); };

/** CMYK aproximado em % (sem perfil ICC). */
function cmyk([r, g, b]) {
  const k = 1 - Math.max(r, g, b) / 255;
  if (k >= 1) return [0, 0, 0, 100];
  return [r, g, b].map(v => (1 - v / 255 - k) / (1 - k)).concat(k).map(x => Math.round(x * 100));
}
/** Distância entre duas cores no espaço OKLab (≈ diferença percebida; < 0,02 é quase imperceptível). */
const lab = rgb => { const [L, C, h] = oklch(rgb), r = h * Math.PI / 180; return [L, C * Math.cos(r), C * Math.sin(r)]; };
const labDist = (x, y) => { const p = lab(x), q = lab(y); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
const nearness = d => (d < 0.02 ? 'quase idêntica' : d < 0.05 ? 'muito próxima' : d < 0.1 ? 'parecida' : 'diferente');
/** Cor a partir de somas já calculadas (varreduras): mesma regra de computeColor, sem reanalisar texto. */
const quickRgb = (sums, m) => sums.map(x => normalizeChannel(+(x * m).toFixed(9)));

/** sRGB → OKLCH [L 0–1, C, h°] (Björn Ottosson). */
function oklch(rgb) {
  const [R, G, B] = rgb.map(lin);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(a, b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, C, C < 1e-4 ? 0 : (Math.atan2(b, a) * 180 / Math.PI + 360) % 360];
}

/** Simulação aproximada de daltonismo (Machado et al., 2009), em RGB linear. */
const CB = {
  Protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  Deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  Tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const simulate = (rgb, M) => { const l = rgb.map(lin); return M.map(row => enc(row[0] * l[0] + row[1] * l[1] + row[2] * l[2])); };

/** Todas as divisões de uma sequência de letras em 3 grupos não vazios. */
function allSplits(letters) {
  const out = [], n = letters.length;
  for (let i = 1; i < n - 1; i++) for (let j = i + 1; j < n; j++) out.push([letters.slice(0, i), letters.slice(i, j), letters.slice(j)].join('-'));
  return out;
}

/* ───────── 3. AUTOTESTE (executa de verdade no carregamento) ───────── */
function selfTest() {
  // [nome, multiplicador, RGB esperado, HEX esperado, bruto esperado (opcional)]
  const cases = [
    ['PRI-NO-ME', '1', [43, 29, 18], '#2B1D12', [43, 29, 18]],
    ['SO-BRE-NOME', '3', [102, 75, 141], '#664B8D', [102, 75, 141]],
    ['SOBRE-NO-ME', '7', [157, 203, 126], '#9DCB7E', [413, 203, 126]], // 413 > 255 → 157
    ['PRI-NO-ME', '0', [0, 0, 0], '#000000', [0, 0, 0]],
    ['PRI-NO-ME', '-1', [213, 227, 238], '#D5E3EE', [-43, -29, -18]],
    ['PRI-NO-ME', '0,5', [22, 15, 9], '#160F09', [21.5, 14.5, 9]],
    ['PRI-NO-ME', '-0,5', [235, 242, 247], '#EBF2F7', [-21.5, -14.5, -9]],
    ['SO-BRE-NOME', '10', [84, 250, 214], '#54FAD6', [340, 250, 470]],
    ['PRÍ-NÓ-MÊ', '1', [43, 29, 18], '#2B1D12'],
    ['ç-a-b', '1', [3, 1, 2], '#030102'],
  ];
  const failed = cases.filter(([n, m, rgb, hex, raw]) => {
    const r = computeColor(n, m);
    return !(r.ok && r.rgb.join() === rgb.join() && r.hex === hex && (!raw || r.channels.map(c => c.raw).join() === raw.join()));
  }).map(c => c[0] + ' × ' + c[1]);
  const invalid = [['', '1'], ['PRI-NO', '1'], ['PRI--ME', '1'], ['PRI-N0-ME', '1'], ['PRI NO-ME-X', '1'], ['PRI-NO-ME', 'abc'], ['PRI-NO-ME', '']];
  invalid.forEach(([n, m]) => { if (computeColor(n, m).ok) failed.push('inválido aceito: ' + n + ' × ' + m); });
  const red = oklch([255, 0, 0]);
  const extra = [
    ['contraste branco/preto = 21', Math.abs(contrast([255, 255, 255], [0, 0, 0]) - 21) < 1e-6],
    ['5 letras → 6 agrupamentos', allSplits('ABCDE').length === 6],
    ['HSL ida e volta', hslToRgb(rgbToHsl([43, 29, 18])).join() === '43,29,18'],
    ['OKLCH do vermelho', Math.abs(red[0] - 0.628) < 0.002 && Math.abs(red[1] - 0.2577) < 0.002 && Math.abs(red[2] - 29.23) < 0.1],
    ['escala com 10 tons', scale([43, 29, 18]).length === 10],
    ['escala do claro ao escuro', scale([102, 75, 141]).map(h => luminance(hexToRgb(h))).every((v, i, a) => !i || v < a[i - 1])],
    ['OKLCH ida e volta', oklchToRgb(...oklch([102, 75, 141])).join() === '102,75,141'],
    ['CMYK', cmyk([255, 0, 0]).join() === '0,100,100,0' && cmyk([0, 0, 0]).join() === '0,0,0,100' && cmyk([255, 255, 255]).join() === '0,0,0,0'],
    ['distância OKLab', labDist([9, 9, 9], [9, 9, 9]) < 1e-9 && labDist([0, 0, 0], [255, 255, 255]) > 0.9 && nearness(0.01) === 'quase idêntica'],
    ['varredura rápida = cálculo completo', quickRgb([43, 29, 18], 7).join() === computeColor('PRI-NO-ME', '7').rgb.join() && quickRgb([34, 25, 47], -2.5).join() === computeColor('SO-BRE-NOME', '-2,5').rgb.join()],
    ['inteiros se repetem a cada 256', computeColor('SO-BRE-NOME', '5').hex === computeColor('SO-BRE-NOME', '261').hex && computeColor('SO-BRE-NOME', '-251').hex === computeColor('SO-BRE-NOME', '5').hex],
  ];
  extra.forEach(([n, ok]) => { if (!ok) failed.push(n); });
  return { total: cases.length + invalid.length + extra.length, failed };
}

/* ───────── 2. INTERFACE (DOM) ───────── */
const PEOPLE = [
  { title: 'Primeiro nome', name: 'PRI-NO-ME', mult: '1' },
  { title: 'Primeiro sobrenome', name: 'SO-BRE-NOME', mult: '3' },
  { title: 'Segundo sobrenome', name: 'SOBRE-NO-ME', mult: '7' },
];
const ui = [], results = [];
let toastTimer;

const $ = (sel, root = document) => root.querySelector(sel);
const fmt = n => String(n === 0 ? 0 : n).replace('.', ','); // pt-BR; evita "-0"
const textOn = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#10131a' : '#ffffff');
const cssVars = (hexes, names) => ':root {\n' + ['red', 'green', 'blue'].map((k, i) => `  --aecc-${k}: ${hexes[i]}; /* ${names[i]} */`).join('\n') + '\n}';
const paletteCss = () => exportAs($('#fmt').value);

function init() {
  const tIn = $('#t-in').content.firstElementChild, tOut = $('#t-out').content.firstElementChild;
  PEOPLE.forEach((p, i) => {
    const inCard = tIn.cloneNode(true), outCard = tOut.cloneNode(true), mem = document.createElement('details');
    $('h3', inCard).textContent = p.title;
    $('.lbl', outCard).textContent = p.title;
    mem.className = 'card mem'; mem.open = i === 0;
    mem.innerHTML = '<summary></summary><div class="body"></div>';
    $('#inputs').append(inCard); $('#results').append(outCard); $('#memory').append(mem);
    ui[i] = { inCard, outCard, mem };
    inCard.addEventListener('input', e => { if (e.target.matches('input')) update(i); }); // atualização independente
    inCard.addEventListener('click', e => onInputClick(e, i));
    outCard.addEventListener('click', e => onCopyClick(e, i));
  });
  $('#alpha').innerHTML = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c, k) => `<span>${c} = ${k + 1}</span>`).join('');
  $('#reset').addEventListener('click', () => { fillAll(PEOPLE); toast('Valores padrão restaurados.'); });
  $('#clear').addEventListener('click', () => {
    fillAll(PEOPLE.map(() => ({ name: '', mult: '1' })));
    $('.name', ui[0].inCard).focus();
    toast('Formulário limpo. Multiplicadores voltaram para 1.');
  });
  $('#copyPal').addEventListener('click', e => copyPalette(e.currentTarget, false));
  $('#exportCss').addEventListener('click', e => copyPalette(e.currentTarget, true));
  fillAll(fromHash() || PEOPLE);
  try { wireExtras(); } catch (e) { console.error('[AECC]', e); }
  renderFavs();

  const t = selfTest();
  $('#st').textContent = t.failed.length ? `Autoteste: ${t.failed.length} falha(s), veja o console.` : `Autoteste matemático: ${t.total}/${t.total} ✓`;
  if (t.failed.length) console.error('[AECC] Falhas no autoteste:', t.failed);
}

/** Preenche os campos e recalcula tudo (usado por "Restaurar" e "Limpar"). */
function fillAll(vals) {
  vals.forEach((v, i) => { $('.name', ui[i].inCard).value = v.name; $('.m', ui[i].inCard).value = v.mult; });
  PEOPLE.forEach((_, i) => update(i, false));
  renderPalette();
}

/** Atalhos (×1, ×3, ×7) e botões − / + do multiplicador. */
function onInputClick(e, i) {
  const b = e.target.closest('button');
  if (!b) return;
  const field = $('.m', ui[i].inCard);
  if (b.dataset.v) field.value = b.dataset.v;
  else if (b.classList.contains('inc') || b.classList.contains('dec')) {
    const cur = parseMultiplier(field.value);
    field.value = fmt(+((cur.error ? 0 : cur.value) + (b.classList.contains('inc') ? 1 : -1)).toFixed(9));
  } else return;
  update(i);
}

function onCopyClick(e, i) {
  const b = e.target.closest('button'), r = results[i];
  if (!b || !r.ok) return;
  if (b.dataset.k === 'hex') copy(r.hex, b, `HEX ${r.hex} copiado.`);
  if (b.dataset.k === 'rgb') copy(`rgb(${r.rgb.join(', ')})`, b, 'RGB copiado.');
}

/** Recalcula um único nome e atualiza seus três painéis (entrada, resultado, memória). */
function update(i, withPalette = true) {
  const { inCard, outCard, mem } = ui[i];
  const nameEl = $('.name', inCard), multEl = $('.m', inCard);
  const r = results[i] = computeColor(nameEl.value, multEl.value);

  // entrada: mensagens de validação, grupos R-G-B e atalho selecionado
  const msgs = r.nameErrors.concat(r.multError || []), msg = $('.msg', inCard);
  msg.textContent = msgs.join(' '); msg.hidden = !msgs.length;
  nameEl.setAttribute('aria-invalid', String(r.nameErrors.length > 0));
  multEl.setAttribute('aria-invalid', String(!!r.multError));
  $('.groups', inCard).innerHTML = r.groups ? r.groups.map((g, k) => `<span class="t-${'rgb'[k]}">${'RGB'[k]} · ${g}</span>`).join('') : '';
  inCard.querySelectorAll('.quick button').forEach(b => b.setAttribute('aria-pressed', String(r.mult === Number(b.dataset.v))));

  // resultado: cor, HEX, RGB e multiplicador
  const sw = $('.sw', outCard);
  outCard.classList.toggle('off', !r.ok);
  outCard.querySelectorAll('.row button').forEach(b => { b.disabled = !r.ok; });
  if (r.ok) {
    outCard.style.setProperty('--c', r.hex); outCard.style.setProperty('--on', textOn(r.rgb));
    sw.classList.remove('pop'); void sw.offsetWidth; sw.classList.add('pop'); // reinicia a animação
  } else { outCard.style.removeProperty('--c'); outCard.style.removeProperty('--on'); }
  $('.hex', outCard).textContent = r.ok ? r.hex : '#——————';
  $('.nm', outCard).textContent = r.ok ? r.label : '—';
  $('.rgb', outCard).textContent = r.ok ? `rgb(${r.rgb.join(', ')})` : 'rgb(—, —, —)';
  $('.mu', outCard).textContent = 'Multiplicador × ' + (r.mult === undefined ? '—' : fmt(r.mult));

  // memória matemática (só letras A–Z e números chegam aqui, então innerHTML é seguro)
  mem.style.setProperty('--c', r.ok ? r.hex : 'transparent');
  $('summary', mem).innerHTML = `<i></i>${PEOPLE[i].title} <span>${r.ok ? r.groups.join('-') + ' → ' + r.hex : 'dados incompletos'}</span>`;
  $('.body', mem).innerHTML = r.ok ? memoryHTML(r) : '<p class="mu">Corrija os campos de entrada para ver o cálculo.</p>';

  if (withPalette) renderPalette();
}

/** Detalha cada operação: letras, soma, multiplicador, bruto, normalização, RGB e HEX. */
function memoryHTML(r) {
  const channel = c => {
    const rd = Math.round(c.raw), step = rd === c.raw ? '' : `round(${fmt(c.raw)}) = ${rd} → `;
    return `<div class="ch" data-ch="${c.name[0].toLowerCase()}"><h4>${c.name}</h4><dl>
      <dt>Grupo</dt><dd>${c.group}</dd>
      <dt>Letras</dt><dd class="lt">${c.letters.map(l => `<span>${l.ch} = ${l.v}</span>`).join('')}</dd>
      <dt>Soma</dt><dd>${c.letters.map(l => l.v).join(' + ')} = <b>${c.sum}</b></dd>
      <dt>Mult.</dt><dd>${fmt(c.mult)}</dd>
      <dt>Bruto</dt><dd>${c.sum} × ${fmt(c.mult)} = <b>${fmt(c.raw)}</b></dd>
      <dt>Final</dt><dd>${step}((${rd} % 256) + 256) % 256 = <b>${c.final}</b></dd></dl></div>`;
  };
  return r.channels.map(channel).join('') + `<p class="sum"><span>RGB (${r.rgb.join(', ')})</span><span>HEX ${r.hex}</span></p>`;
}

function renderPalette() {
  const all = results.every(r => r.ok);
  $('#bar').innerHTML = results.map(r => r.ok ? `<div style="background:${r.hex};color:${textOn(r.rgb)}">${r.hex}</div>` : '<div>—</div>').join('');
  $('#blend').style.background = all ? `linear-gradient(90deg, ${results.map(r => r.hex).join(', ')})` : '';
  $('#legend').innerHTML = results.map((r, i) => `<li><i style="background:${r.ok ? r.hex : 'transparent'}"></i><div><b>${PEOPLE[i].title}${r.ok ? ' · ' + r.label : ''}</b><span>${r.ok ? r.hex + ' · rgb(' + r.rgb.join(', ') + ')' : 'incompleto'}</span></div></li>`).join('');
  $('#css').textContent = all ? paletteCss() : '/* Preencha os três nomes corretamente para gerar a exportação. */';
  renderExtras(all);
  syncHash();
}

function copyPalette(btn, asCss) {
  if (!results.every(r => r.ok)) return toast('Corrija os três nomes antes de copiar a paleta.', true);
  copy(asCss ? paletteCss() : results.map(r => r.hex).join(', '), btn, asCss ? 'Exportação copiada.' : 'Paleta copiada.');
}

/* ───────── 4. EXTRAS: explorador, contraste, escalas, prévia, exportação, link e favoritas ───────── */
const ex = { who: '0', mode: 'mult', filter: 'all', target: null, range: 'short' };
const FILTERS = {
  all: () => true,
  light: c => luminance(c) > 0.4,
  dark: c => luminance(c) < 0.1,
  white: c => contrast(c, [255, 255, 255]) >= 4.5, // texto branco legível sobre a cor
  black: c => contrast(c, [0, 0, 0]) >= 4.5,       // texto preto legível sobre a cor
};
const RANGES = { short: [-10, 30], full: [0, 255] }; // para inteiros, a cor se repete a cada 256
const SHORT = ['Nome', 'Sobrenome 1', 'Sobrenome 2'];
const K3 = ['red', 'green', 'blue'], FAV_KEY = 'aecc-fav';
let shown = [], roleShift = null, curShift = 0, prevDark = false; // roleShift null = papéis automáticos
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const names = () => results.map((r, i) => `${PEOPLE[i].title}: ${r.label}`);
const chip = (hex, label) => `<button type="button" class="chip" data-hex="${hex}" title="${hex}" style="background:${hex};color:${textOn(hexToRgb(hex))}">${label}</button>`;
const ratio = (a, b) => { const c = contrast(a, b); return `${c.toFixed(2)}:1 (${wcag(c)})`; };

/** Um erro em um extra nunca derruba o restante da aplicação. */
function renderExtras(all) {
  [renderExplorer, () => renderA11y(all), () => renderTones(all), () => renderPreview(all)].forEach(f => { try { f(); } catch (e) { console.error('[AECC]', e); } });
}

/** Explorador: variações do multiplicador (−10…30) ou todos os agrupamentos do nome. */
function renderExplorer() {
  const r = results[ex.who], box = $('#cands');
  document.querySelectorAll('#ctl .seg button').forEach(b => b.setAttribute('aria-pressed', String(ex[b.parentNode.dataset.k] === b.dataset.v)));
  $('#exRange').hidden = ex.mode === 'split'; // a faixa só vale para multiplicadores e combinações
  if (!r || !r.groups) { shown = []; box.innerHTML = '<p class="mu">Informe um nome válido (três grupos) para explorar.</p>'; $('#exInfo').textContent = ''; return; }
  const name = r.groups.join('-'), letters = r.groups.join(''), mult = Number.isFinite(r.mult) ? r.mult : 1, splits = allSplits(letters);
  const [lo, hi] = RANGES[ex.range], M = Array.from({ length: hi - lo + 1 }, (_, k) => lo + k), S = {};
  const mk = (label, g, m, on) => { const s = S[g] || (S[g] = g.split('-').map(x => sumGroup(x).sum)), rgb = quickRgb(s, m); return { label, name: g, v: String(m), rgb, hex: rgbToHex(rgb), on }; };
  let opts, what;
  if (ex.mode === 'mult') { opts = M.map(m => mk('×' + String(m).replace('-', '−'), name, m, m === r.mult)); what = `Multiplicadores de ${lo} a ${hi} aplicados a ${name}.`; }
  else if (ex.mode === 'split') { opts = splits.map(g => mk(g, g, mult, g === name)); what = `Agrupamentos de ${letters} com multiplicador × ${fmt(mult)}.`; }
  else { opts = splits.length * M.length > 40000 ? [] : splits.flatMap(g => M.map(m => mk(`${g} ×${String(m).replace('-', '−')}`, g, m, g === name && m === r.mult))); what = `Todas as combinações de agrupamento e multiplicador (${lo} a ${hi}) de ${letters}.`; }
  const list = opts.filter(o => FILTERS[ex.filter](o.rgb));
  if (ex.target) { const t = hexToRgb(ex.target); list.forEach(o => { o.d = labDist(o.rgb, t); }); list.sort((a, b) => a.d - b.d); }
  shown = list.slice(0, 120);
  const best = ex.target && list[0] ? ` Melhor: ${list[0].label} → ${list[0].hex} (${nearness(list[0].d)}).` : '';
  $('#exInfo').textContent = `${list.length} candidata(s)${list.length > 120 ? ' (mostrando as 120 primeiras)' : ''}. ${what}` + (ex.target ? ` Ordenadas pela proximidade de ${ex.target.toUpperCase()}.${best}` : '') + ' Clique para aplicar.';
  box.innerHTML = shown.map((o, i) => `<button type="button" data-i="${i}" aria-pressed="${o.on}" title="${o.hex}${o.d === undefined ? '' : ' · distância ' + (o.d * 100).toFixed(1)}" style="background:${o.hex};color:${textOn(o.rgb)}">${o.label}</button>`).join('') || '<p class="mu">Nenhuma candidata (filtro restritivo ou nome longo demais para combinar).</p>';
}

/** Contraste WCAG (sobre branco/preto e entre as cores) e simulação de daltonismo. */
function renderA11y(all) {
  const box = $('#a11y');
  if (!all) { box.innerHTML = '<p class="mu">Corrija os nomes para ver contraste e simulação de daltonismo.</p>'; return; }
  const W = [255, 255, 255], K = [0, 0, 0], cs = results.map(r => r.rgb), pairs = [[0, 1], [0, 2], [1, 2]];
  const badge = c => `<b class="bd ${c >= 4.5 ? 'ok' : c >= 3 ? 'mid' : 'no'}">${c.toFixed(2)}:1 · ${wcag(c)}</b>`;
  const rows = cs.map((c, i) => `<tr><th><i style="background:${results[i].hex}"></i>${SHORT[i]}</th><td data-l="Texto branco">${badge(contrast(c, W))}</td><td data-l="Texto preto">${badge(contrast(c, K))}</td></tr>`).join('');
  const prs = pairs.map(([a, b]) => `<tr><th>${SHORT[a]} × ${SHORT[b]}</th><td colspan="2">${badge(contrast(cs[a], cs[b]))}</td></tr>`).join('');
  const sims = Object.entries(CB).map(([n, M]) => {
    const s = cs.map(c => simulate(c, M));
    const d = Math.min(...pairs.map(([a, b]) => Math.hypot(...s[a].map((v, k) => v - s[b][k]))));
    return `<div class="sim"><span>${n}</span><div class="mini">${s.map(x => `<i style="background:${rgbToHex(x)}" title="${rgbToHex(x)}"></i>`).join('')}</div><em class="${d < 40 ? 'no' : ''}">${d < 40 ? 'podem se confundir' : 'distinguíveis'}</em></div>`;
  }).join('');
  box.innerHTML = `<div class="scroll"><table><thead><tr><th></th><th>Texto branco</th><th>Texto preto</th></tr></thead><tbody>${rows}<tr><th colspan="3" class="sec">Contraste entre as cores</th></tr>${prs}</tbody></table></div><div class="cbs">${sims}</div><p class="mu">As colunas mostram o contraste de texto branco ou preto sobre cada cor. Limites WCAG: 4,5:1 (AA), 7:1 (AAA) e 3:1 (AA para texto grande e componentes). A simulação de daltonismo é aproximada.</p>`;
}

/** Escalas de tons e harmonias de cada cor-semente (clique copia o HEX). */
function renderTones(all) {
  $('#tones').innerHTML = all ? results.map((r, i) => {
    const [L, C, h] = oklch(r.rgb);
    const har = [['−30°', -30], ['+30°', 30], ['180°', 180], ['−120°', -120], ['+120°', 120]].map(([n, d]) => chip(rgbToHex(oklchToRgb(L, C, (h + d + 360) % 360)), n)).join('');
    return `<div class="tone"><h4>${PEOPLE[i].title} <span>${r.label} · ${r.hex}</span></h4><div class="chips">${scale(r.rgb).map((x, j) => chip(x, STEPS[j])).join('')}</div><div class="chips">${har}</div></div>`;
  }).join('') : '<p class="mu">Corrija os nomes para gerar escalas e harmonias.</p>';
}

/** Prévia em interface: papéis (fundo, primária, destaque) e tema claro/escuro. */
function renderPreview(all) {
  const box = $('#prev'), info = $('#prevInfo');
  if (!all) { box.innerHTML = ''; box.style.cssText = ''; info.textContent = 'Corrija os nomes para ver a prévia.'; return; }
  const tone = (i, step) => scale(results[i].rgb)[STEPS.indexOf(step)];
  const link = k => contrast(results[(k + 2) % 3].rgb, hexToRgb(tone(k, prevDark ? 900 : 50)));
  const shift = roleShift === null ? [0, 1, 2].sort((a, b) => link(b) - link(a))[0] : roleShift; // automático: melhor contraste do link
  curShift = shift;
  const [bg, pr, ac] = [0, 1, 2].map(k => (k + shift) % 3);
  const surface = tone(bg, prevDark ? 900 : 50), text = tone(bg, prevDark ? 50 : 900), onPr = textOn(results[pr].rgb);
  box.style.cssText = `background:${surface};color:${text}`;
  box.innerHTML = `<h3>Título de exemplo</h3><p>Texto de apoio sobre a superfície derivada da cor de fundo.</p><div class="row"><span class="pbtn" style="background:${results[pr].hex};color:${onPr}">Botão primário</span><span class="plink" style="color:${results[ac].hex}">Link de destaque</span></div>`;
  info.textContent = `Fundo: ${PEOPLE[bg].title} · Primária: ${PEOPLE[pr].title} · Destaque: ${PEOPLE[ac].title}. Contraste: texto/fundo ${ratio(hexToRgb(text), hexToRgb(surface))}; botão ${ratio(results[pr].rgb, hexToRgb(onPr))}; link/fundo ${ratio(results[ac].rgb, hexToRgb(surface))}.`;
}

/** Exportação em CSS, escalas, HSL, OKLCH, Tailwind, SCSS e JSON. */
function exportAs(f) {
  const H = results.map(r => r.hex), N = names(), S = results.map(r => scale(r.rgb));
  const hsl = results.map(r => rgbToHsl(r.rgb).map(Math.round)), ok = results.map(r => oklch(r.rgb));
  const block = lines => ':root {\n' + lines.join('\n') + '\n}';
  switch (f) {
    case 'scales': return block(K3.flatMap((k, i) => [`  --aecc-${k}: ${H[i]}; /* ${N[i]} */`, ...S[i].map((x, j) => `  --aecc-${k}-${STEPS[j]}: ${x};`)]));
    case 'hsl': return block(K3.map((k, i) => `  --aecc-${k}: hsl(${hsl[i][0]} ${hsl[i][1]}% ${hsl[i][2]}%); /* ${N[i]} */`));
    case 'oklch': return block(K3.map((k, i) => `  --aecc-${k}: oklch(${(ok[i][0] * 100).toFixed(1)}% ${ok[i][1].toFixed(3)} ${ok[i][2].toFixed(1)}); /* ${N[i]} */`));
    case 'tailwind': return '// tailwind.config.js\nmodule.exports = {\n  theme: { extend: { colors: {\n' + K3.map((k, i) => `    'aecc-${k}': { DEFAULT: '${H[i]}', ${STEPS.map((s, j) => `${s}: '${S[i][j]}'`).join(', ')} },`).join('\n') + '\n  } } }\n};';
    case 'scss': return K3.map((k, i) => `$aecc-${k}: ${H[i]}; // ${N[i]}`).join('\n');
    case 'json': return JSON.stringify(Object.fromEntries(K3.map((k, i) => [`aecc-${k}`, { origem: N[i], hex: H[i], rgb: results[i].rgb, hsl: hsl[i], cmyk: cmyk(results[i].rgb) }])), null, 2);
    case 'cmyk': return '/* CMYK aproximado, sem perfil ICC: confirme com a gráfica */\n' + K3.map((k, i) => { const c = cmyk(results[i].rgb); return `${N[i]}: C ${c[0]}% M ${c[1]}% Y ${c[2]}% K ${c[3]}%`; }).join('\n');
    default: return cssVars(H, N);
  }
}

/** Link compartilhável: nomes e multiplicadores ficam no #hash da URL. */
function syncHash() {
  const f = sel => ui.map(u => $(sel, u.inCard).value.trim()).join('~');
  try { history.replaceState(null, '', '#' + new URLSearchParams({ n: f('.name'), m: f('.m') })); } catch (_) { /* contexto restrito */ }
}
function fromHash() {
  const p = new URLSearchParams(location.hash.slice(1)), n = (p.get('n') || '').split('~'), m = (p.get('m') || '').split('~');
  return n.length === 3 && m.length === 3 && n.every(Boolean) ? n.map((name, i) => ({ name, mult: m[i] })) : null;
}

/** Favoritas (localStorage). */
const loadFavs = () => { try { const f = JSON.parse(localStorage.getItem(FAV_KEY)); return Array.isArray(f) ? f : []; } catch (_) { return []; } };
function storeFavs(f) {
  try { localStorage.setItem(FAV_KEY, JSON.stringify(f)); } catch (_) { toast('Não foi possível salvar neste navegador.', true); }
  renderFavs();
}
function renderFavs() {
  const dot = x => { const c = computeColor(String(x.name), String(x.mult)); return `<i style="background:${c.ok ? c.hex : 'transparent'}"></i>`; };
  $('#favs').innerHTML = loadFavs().map((v, i) => `<div class="fav"><button type="button" data-load="${i}" title="Carregar">${v.map(dot).join('')}${esc(v.map(x => String(x.name)).join(' · '))}</button><button type="button" data-del="${i}" aria-label="Remover favorita">×</button></div>`).join('') || '<p class="mu">Nenhuma favorita salva ainda.</p>';
}
function saveFavorite() {
  if (!results.every(r => r.ok)) return toast('Corrija os três nomes antes de salvar.', true);
  const cur = ui.map(u => ({ name: $('.name', u.inCard).value.trim().toUpperCase(), mult: $('.m', u.inCard).value.trim() }));
  storeFavs([cur, ...loadFavs().filter(v => JSON.stringify(v) !== JSON.stringify(cur))].slice(0, 12));
  toast('Favorita salva neste navegador.');
}
function onFavClick(e) {
  const b = e.target.closest('button'), f = loadFavs();
  if (!b) return;
  if (b.dataset.load && Array.isArray(f[b.dataset.load]) && f[b.dataset.load].length === 3) fillAll(f[b.dataset.load]);
  if (b.dataset.del) storeFavs(f.filter((_, i) => i !== Number(b.dataset.del)));
}

/** Gera o cartão de assinatura cromática (PNG) com as operações visíveis. */
function downloadCard() {
  if (!results.every(r => r.ok)) return toast('Corrija os três nomes antes de gerar o cartão.', true);
  const cv = document.createElement('canvas'), g = cv.getContext('2d'), CH = ['#ff6178', '#43d9a0', '#6aa4ff'];
  const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', SANS = '"Segoe UI", system-ui, Arial, sans-serif';
  const txt = (s, x, y, font, color, w = 1100) => { g.font = font; g.fillStyle = color; g.fillText(s, x, y, w); };
  cv.width = 1200; cv.height = 675;
  g.fillStyle = '#0b0e17'; g.fillRect(0, 0, 1200, 675);
  const grad = g.createLinearGradient(60, 0, 250, 0);
  CH.forEach((c, i) => grad.addColorStop(i / 2, c));
  txt('AECC', 60, 112, `800 72px ${SANS}`, grad);
  txt('ANGELOS COLOR CODE · Mathematical Color Identity Generator', 300, 108, `600 20px ${SANS}`, '#8e98b0', 840);
  results.forEach((r, i) => {
    const x = 60 + i * 372;
    g.fillStyle = r.hex; g.fillRect(x, 150, 336, 190);
    txt(r.hex, x + 20, 322, `700 40px ${MONO}`, textOn(r.rgb), 296);
    txt(PEOPLE[i].title, x, 382, `600 18px ${SANS}`, '#8e98b0', 336);
    txt(r.label, x, 418, `700 30px ${MONO}`, '#e7eaf3', 336);
    txt(`rgb(${r.rgb.join(', ')})  × ${fmt(r.mult)}`, x, 450, `500 20px ${MONO}`, '#e7eaf3', 336);
    r.channels.forEach((c, k) => txt(`${'RGB'[k]} ${c.group}: ${c.sum} × ${fmt(c.mult)} → ${c.final}`, x, 498 + k * 30, `500 18px ${MONO}`, CH[k], 336));
  });
  txt('cor = (soma das letras × multiplicador) mod 256 · A = 1 … Z = 26', 60, 625, `500 18px ${MONO}`, '#8e98b0');
  cv.toBlob(b => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = 'aecc-assinatura-cromatica.png';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Cartão PNG gerado.');
  }, 'image/png');
}

function wireExtras() {
  $('#ctl').addEventListener('click', e => { const b = e.target.closest('.seg button'); if (b) { ex[b.parentNode.dataset.k] = b.dataset.v; renderExplorer(); } });
  $('#exFilter').addEventListener('change', e => { ex.filter = e.target.value; renderExplorer(); });
  $('#exRange').addEventListener('change', e => { ex.range = e.target.value; renderExplorer(); });
  $('#cands').addEventListener('click', e => {
    const b = e.target.closest('button'), o = b && shown[b.dataset.i];
    if (!o) return;
    const i = Number(ex.who), card = ui[i].inCard;
    if (ex.mode !== 'split') $('.m', card).value = o.v;
    if (ex.mode !== 'mult') $('.name', card).value = o.name;
    update(i);
  });
  $('#fmt').addEventListener('change', renderPalette);
  $('#share').addEventListener('click', e => copy(location.href, e.currentTarget, 'Link copiado.'));
  $('#saveFav').addEventListener('click', saveFavorite);
  $('#png').addEventListener('click', downloadCard);
  $('#target').addEventListener('input', e => { ex.target = e.target.value; renderExplorer(); });
  $('#tgtOff').addEventListener('click', () => { ex.target = null; renderExplorer(); });
  $('#favs').addEventListener('click', onFavClick);
  $('#prevRoles').addEventListener('click', () => { roleShift = (curShift + 1) % 3; renderPreview(results.every(r => r.ok)); });
  $('#prevMode').addEventListener('click', e => { prevDark = !prevDark; e.currentTarget.setAttribute('aria-pressed', String(prevDark)); renderPreview(results.every(r => r.ok)); });
  document.addEventListener('click', e => { const c = e.target.closest('[data-hex]'); if (c) copy(c.dataset.hex, null, `HEX ${c.dataset.hex} copiado.`); });
  window.addEventListener('hashchange', () => { const h = fromHash(); if (h) fillAll(h); });
}

/* ───────── utilidades: cópia e aviso ───────── */
async function copy(text, btn, okMsg) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; }
  catch (_) { // contextos sem Clipboard API
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;opacity:0';
    document.body.append(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch (__) { ok = false; }
    ta.remove();
  }
  if (!ok) return toast('Não foi possível copiar. Selecione o texto e copie manualmente.', true);
  toast(okMsg);
  if (!btn) return; // chips de cor não trocam de rótulo
  btn.dataset.t = btn.dataset.t || btn.textContent;
  btn.textContent = 'Copiado ✓'; btn.classList.add('ok');
  clearTimeout(btn.timer);
  btn.timer = setTimeout(() => { btn.textContent = btn.dataset.t; btn.classList.remove('ok'); }, 1400);
}

function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.classList.toggle('err', err); t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ───────── inicialização e exportação ───────── */
const API = { normalizeName, parseGroups, parseMultiplier, computeColor, normalizeChannel, rgbToHex, selfTest, contrast, luminance, rgbToHsl, hslToRgb, scale, oklch, simulate, CB, allSplits, hexToRgb, oklchToRgb, cmyk, labDist, quickRgb, nearness };
if (typeof module !== 'undefined') module.exports = API;      // testes em Node
else {
  window.AECC = API;                                          // console: AECC.selfTest()
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
}
