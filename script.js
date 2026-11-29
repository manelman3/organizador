'use strict';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const KEY = 'organizador.v1';

const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];
const DIAS = [
  'Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira',
  'Quinta-feira', 'Sexta-feira', 'Sábado'
];
const FQ = {
  once: 'Uma única vez',
  daily: 'Todos os dias',
  weekly: 'Toda semana',
  biweekly: 'A cada 15 dias',
  monthly: 'Todo mês',
  yearly: 'Todo ano',
  workdays: 'Dias úteis',
  weekend: 'Finais de semana'
};

const PALETTE = [
  { label: 'Azul', value: '#1d6fb8' },
  { label: 'Verde', value: '#1f8a52' },
  { label: 'Roxo', value: '#6b4cc2' },
  { label: 'Vermelho', value: '#c93b3b' },
  { label: 'Rosa', value: '#c74375' },
  { label: 'Laranja suave', value: '#c97424' },
  { label: 'Ciano', value: '#1b8a99' },
  { label: 'Grafite', value: '#566578' }
];

const DEFAULT_FIN_CATS_OUT = [
  'Alimentação', 'Academia', 'Transporte', 'Moradia', 'Saúde',
  'Educação', 'Lazer', 'Compras', 'Assinaturas', 'Contas',
  'Internet', 'Telefone', 'Vestuário', 'Viagens', 'Presentes',
  'Pets', 'Impostos', 'Outros'
];

const DEFAULT_FIN_CATS_IN = [
  'Salário', 'Renda extra', 'Serviços', 'Reembolso',
  'Investimentos', 'Presentes recebidos', 'Outros'
];

const PAYMENT_METHODS = [
  'Pix',
  'Cartão de crédito',
  'Cartão de débito',
  'Dinheiro',
  'Transferência bancária',
  'Boleto',
  'Outro'
];

const DEF = {
  tasks: [],
  rec: [],
  recDone: {},
  projects: [], // Legado preservado para migração/backup
  notes: [],
  cats: ['Pessoal', 'Estudos', 'Trabalho', 'Casa', 'Saúde'],
  custom: [],
  gym: {
    groups: [],
    progress: {} // { "YYYY-MM-DD": { [exerciseId]: [bool, ...] } }
  },
  projTree: [], // [{ id, name, desc, start, due, color, folders: [], items: [], createdAt }]
  finance: {
    transactions: [], // [{ id, type: 'in'|'out', title, amountCents, date, monthKey, category, payment, notes }]
    categories: {
      in: [...DEFAULT_FIN_CATS_IN],
      out: [...DEFAULT_FIN_CATS_OUT]
    },
    closedMonths: {} // { "YYYY-MM": { closedAt, totalInCents, totalOutCents, balanceCents, byCategory } }
  },
  prefs: {
    tab: 'diario',
    theme: 'light',
    notif: { on: false, time: '08:00', last: '', shortcutName: 'Criar alarme' }
  }
};

const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const utc = s => {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const dayDiff = (a, b) => Math.round((utc(a) - utc(b)) / 864e5);
const dim = (y, m) => new Date(y, m + 1, 0).getDate();
const addD = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const uid = (p = 'id') => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));
const br = s => s ? s.split('-').reverse().join('/') : '';
const fmt = s => {
  const d = parse(s);
  return `${d.getDate()} de ${MESES[d.getMonth()].toLowerCase()}`;
};
const stamp = x => new Date(x).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const chips = a => a.filter(Boolean).map(x => `<span class="chip">${esc(x)}</span>`).join('');
const moneyBR = cents => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

let db = load();
let today = iso(new Date());
let sel = today;
let view = parse(today);
view.setDate(1);
let spc = {};

// Estados de navegação internos
let gymView = { type: 'home' }; // { type: 'home' } | { type: 'group', groupId } | { type: 'workout', groupId, workoutId }
let gymDate = today;

let projView = { type: 'home', projectId: null, folderPath: [] }; // folderPath: [folderId1, folderId2, ...]
let projFilter = 'all'; // 'all' | 'doing' | 'done'
let projSearch = '';

let finMonth = today.slice(0, 7); // "YYYY-MM"
let finFilters = { type: 'all', category: 'all', payment: 'all' };
let mcEditType = 'out';

let confirmFn = null;
let pendingExercisePhoto = null;

/* ==========================================================================
   Persistência e Migração Segura (organizador.v1 -> estrutura completa)
   ========================================================================== */
function migrateData(raw) {
  const base = structuredClone(DEF);
  const data = {
    ...base,
    ...raw,
    prefs: {
      ...base.prefs,
      ...(raw.prefs || {}),
      notif: { ...base.prefs.notif, ...(raw.prefs?.notif || {}) }
    }
  };

  if (!Array.isArray(data.tasks)) data.tasks = [];
  if (!Array.isArray(data.rec)) data.rec = [];
  if (!data.recDone || typeof data.recDone !== 'object') data.recDone = {};
  if (!Array.isArray(data.notes)) data.notes = [];
  if (!Array.isArray(data.cats)) data.cats = [...DEF.cats];
  if (!Array.isArray(data.custom)) data.custom = [];

  // Migração de Projetos antigos (lista simples) para projTree (pastas e checklists)
  if (!Array.isArray(data.projTree)) data.projTree = [];
  if (Array.isArray(raw.projects) && raw.projects.length > 0 && !raw._projectsMigrated) {
    raw.projects.forEach((oldP, idx) => {
      const color = PALETTE[idx % PALETTE.length].value;
      data.projTree.push({
        id: oldP.id || uid('prj'),
        name: oldP.title || 'Projeto importado',
        desc: oldP.desc || '',
        start: oldP.start || today,
        due: oldP.due || '',
        color,
        folders: [],
        items: [
          {
            id: uid('itm'),
            name: oldP.title || 'Atividade principal',
            desc: oldP.cat ? `Categoria: ${oldP.cat}` : '',
            due: oldP.due || '',
            done: oldP.status === 'done'
          }
        ],
        createdAt: Date.now()
      });
    });
    data._projectsMigrated = true;
  }

  // Estrutura Academia
  if (!data.gym || typeof data.gym !== 'object') {
    data.gym = { groups: [], progress: {} };
  }
  if (!Array.isArray(data.gym.groups)) data.gym.groups = [];
  if (!data.gym.progress || typeof data.gym.progress !== 'object') data.gym.progress = {};

  // Preserva registros antigos da aba Academia caso existissem tarefas/rotinas/notas marcadas com g === 'academia'
  const legacyGymTasks = data.tasks.filter(t => t.g === 'academia');
  const legacyGymRecs = data.rec.filter(r => r.g === 'academia');
  if ((legacyGymTasks.length || legacyGymRecs.length) && !raw._gymLegacyPreserved) {
    const legacyExercises = [
      ...legacyGymRecs.map(r => ({
        id: uid('ex'),
        name: r.title,
        sets: 3,
        time: r.time || '',
        notes: r.desc || 'Migrado de rotina anterior',
        videoUrl: '',
        photo: null
      })),
      ...legacyGymTasks.map(t => ({
        id: uid('ex'),
        name: t.title,
        sets: 3,
        time: t.time || '',
        notes: t.desc || `Migrado de ${br(t.date)}`,
        videoUrl: '',
        photo: null
      }))
    ];
    data.gym.groups.push({
      id: uid('grp'),
      name: 'Treinos anteriores',
      desc: 'Registros preservados da versão anterior da Academia',
      weeklyGoal: 3,
      workouts: [
        {
          id: uid('wrk'),
          name: 'Atividades migradas',
          desc: 'Itens anteriores da seção Academia',
          exercises: legacyExercises
        }
      ]
    });
    data._gymLegacyPreserved = true;
  }

  // Estrutura Dinheiro
  if (!data.finance || typeof data.finance !== 'object') {
    data.finance = structuredClone(DEF.finance);
  }
  if (!Array.isArray(data.finance.transactions)) data.finance.transactions = [];
  if (!data.finance.categories || typeof data.finance.categories !== 'object') {
    data.finance.categories = {
      in: [...DEFAULT_FIN_CATS_IN],
      out: [...DEFAULT_FIN_CATS_OUT]
    };
  }
  if (!Array.isArray(data.finance.categories.in)) data.finance.categories.in = [...DEFAULT_FIN_CATS_IN];
  if (!Array.isArray(data.finance.categories.out)) data.finance.categories.out = [...DEFAULT_FIN_CATS_OUT];
  if (!data.finance.closedMonths || typeof data.finance.closedMonths !== 'object') {
    data.finance.closedMonths = {};
  }

  return data;
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return migrateData(raw);
  } catch {
    return structuredClone(DEF);
  }
}

function save() {
  spc = {};
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    toast('Não foi possível salvar os dados (armazenamento cheio)');
  }
  render();
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('on'), 2600);
}

/* ==========================================================================
   Sistema de Temas (Claro, Cinza, Escuro)
   ========================================================================== */
function applyTheme(theme) {
  const valid = ['light', 'gray', 'dark'].includes(theme) ? theme : 'light';
  document.documentElement.setAttribute('data-theme', valid);
  const meta = $('#metaThemeColor');
  if (meta) {
    meta.setAttribute('content', valid === 'dark' ? '#141820' : valid === 'gray' ? '#343942' : '#1d6fb8');
  }
  $$('[data-theme-set]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.themeSet === valid);
  });
}

/* ==========================================================================
   Atalho de Alarme (iOS Shortcuts URL Scheme)
   ========================================================================== */
function buildShortcutUrl(timeStr, labelStr) {
  const scName = (db.prefs?.notif?.shortcutName || 'Criar alarme').trim() || 'Criar alarme';
  const cleanTime = (timeStr || db.prefs?.notif?.time || '08:00').trim();
  const cleanLabel = (labelStr || 'Lembrete').trim();
  const payload = `${cleanTime}|${cleanLabel}`;
  return `shortcuts://run-shortcut?name=${encodeURIComponent(scName)}&input=text&text=${encodeURIComponent(payload)}`;
}

/* ==========================================================================
   Feriados e Datas Comemorativas
   ========================================================================== */
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
    f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
    mo = Math.floor((h + l - 7 * m + 114) / 31), da = (h + l - 7 * m + 114) % 31 + 1;
  return new Date(y, mo - 1, da);
}

function specials(y) {
  if (spc[y]) return spc[y];
  const m = {};
  const add = (d, name, t) => {
    const k = typeof d === 'string' ? d : iso(d);
    (m[k] = m[k] || []).push({ name, t });
  };
  [
    ['01-01', 'Confraternização Universal'], ['04-21', 'Tiradentes'], ['05-01', 'Dia do Trabalho'],
    ['09-07', 'Independência do Brasil'], ['10-12', 'Nossa Sra. Aparecida e Dia das Crianças'],
    ['11-02', 'Finados'], ['11-15', 'Proclamação da República'], ['11-20', 'Consciência Negra'],
    ['12-25', 'Natal']
  ].forEach(([d, n]) => add(`${y}-${d}`, n, 'h'));

  [
    ['02-14', 'Dia de São Valentim'], ['03-08', 'Dia Internacional da Mulher'],
    ['06-12', 'Dia dos Namorados'], ['08-11', 'Dia do Estudante'],
    ['09-21', 'Dia da Árvore'], ['10-15', 'Dia do Professor'],
    ['12-24', 'Véspera de Natal'], ['12-31', 'Véspera de Ano Novo']
  ].forEach(([d, n]) => add(`${y}-${d}`, n, 'c'));

  const nthSun = (mo, n) => {
    const f = new Date(y, mo, 1);
    return new Date(y, mo, 1 + (7 - f.getDay()) % 7 + 7 * (n - 1));
  };
  add(nthSun(4, 2), 'Dia das Mães', 'c');
  add(nthSun(7, 2), 'Dia dos Pais', 'c');

  const p = easter(y);
  add(addD(p, -48), 'Segunda de Carnaval', 'c');
  add(addD(p, -47), 'Carnaval', 'c');
  add(addD(p, -46), 'Quarta-feira de Cinzas', 'c');
  add(addD(p, -2), 'Sexta-feira Santa', 'h');
  add(p, 'Páscoa', 'c');
  add(addD(p, 60), 'Corpus Christi', 'c');

  db.custom.forEach(c => {
    if (c.yearly) {
      const [, mm, dd] = c.date.split('-');
      if (mm === '02' && dd === '29' && dim(y, 1) < 29) add(`${y}-02-28`, c.name, 'u');
      else add(`${y}-${mm}-${dd}`, c.name, 'u');
    } else if (c.date.startsWith(y + '-')) {
      add(c.date, c.name, 'u');
    }
  });

  return (spc[y] = m);
}

/* ==========================================================================
   Recorrências & Tarefas do Diário
   ========================================================================== */
function occurs(r, d) {
  if (!r.active || d < r.start || (r.end && d > r.end)) return false;
  const [y, m, dd] = d.split('-').map(Number);
  const [sy, sm, sd] = r.start.split('-').map(Number);
  const wd = parse(d).getDay();
  const diff = dayDiff(d, r.start);
  const dayOK = dd === Math.min(sd, dim(y, m - 1));
  const monthOK = n => ((y - sy) * 12 + m - sm) % n === 0 && dayOK;

  switch (r.freq) {
    case 'once': return d === r.start;
    case 'daily': return true;
    case 'dow': return (r.days || []).includes(wd);
    case 'weekly': return diff % 7 === 0;
    case 'biweekly': return diff % 14 === 0;
    case 'monthly': return monthOK(1);
    case 'months': return monthOK(Math.max(1, +r.interval || 1));
    case 'yearly': return m === sm && dayOK;
    case 'workdays': return wd > 0 && wd < 6;
    case 'weekend': return wd === 0 || wd === 6;
    case 'custom': {
      const n = Math.max(1, +r.interval || 1);
      return r.unit === 'months' ? monthOK(n) : r.unit === 'weeks' ? diff % (7 * n) === 0 : diff % n === 0;
    }
  }
  return false;
}

function freqLabel(r) {
  const n = +r.interval || 1;
  if (r.freq === 'dow') return (r.days || []).map(d => DIAS[d].slice(0, 3)).join(', ');
  if (r.freq === 'months') return `A cada ${n} ${n > 1 ? 'meses' : 'mês'}`;
  if (r.freq === 'custom') {
    return `A cada ${n} ${{ days: n > 1 ? 'dias' : 'dia', weeks: n > 1 ? 'semanas' : 'semana', months: n > 1 ? 'meses' : 'mês' }[r.unit]}`;
  }
  return FQ[r.freq] || r.freq;
}

function formatTimeRange(start, end) {
  if (start && end) return `${start} às ${end}`;
  if (start) return `Início ${start}`;
  if (end) return `Término ${end}`;
  return '';
}

function items(d) {
  const out = [];
  db.tasks
    .filter(t => t.date === d && (!t.g || t.g === 'geral'))
    .forEach(t => out.push({
      k: 't', id: t.id, title: t.title, desc: t.desc, cat: t.cat,
      pri: t.pri, color: t.color,
      startTime: t.startTime ?? t.time ?? '',
      endTime: t.endTime || '',
      alarmTime: t.alarmTime || '',
      notify: !!t.notify,
      done: !!t.done, doneAt: t.doneAt
    }));

  db.rec
    .filter(r => occurs(r, d) && (!r.g || r.g === 'geral'))
    .forEach(r => {
      const x = db.recDone[r.id + '|' + d];
      out.push({
        k: 'r', id: r.id, title: r.title, desc: r.desc, cat: r.cat,
        pri: r.pri, color: r.color,
        startTime: r.startTime ?? r.time ?? '',
        endTime: r.endTime || '',
        alarmTime: r.alarmTime || '',
        notify: !!r.notify,
        done: !!x, doneAt: x
      });
    });

  return out.sort((a, b) => a.done - b.done);
}

function dayState(l, d) {
  if (!l.length) return '';
  if (l.every(x => x.done)) return 'done';
  return d < today ? 'late' : 'pend';
}

function toggleTask(k, id, d) {
  const now = new Date().toISOString();
  if (k === 't') {
    const t = db.tasks.find(x => x.id === id);
    if (t) {
      t.done = !t.done;
      t.doneAt = t.done ? now : null;
    }
  } else if (k === 'r') {
    const key = id + '|' + d;
    if (db.recDone[key]) delete db.recDone[key];
    else db.recDone[key] = now;
  }
  save();
}

function dupTask(k, id, d) {
  if (k === 'r') {
    const r = db.rec.find(x => x.id === id);
    if (!r) return;
    const copy = structuredClone(r);
    copy.id = uid('rec');
    copy.title = r.title + ' (cópia)';
    db.rec.push(copy);
    save();
    toast('Rotina duplicada');
  } else {
    const t = db.tasks.find(x => x.id === id);
    if (!t) return;
    const copy = structuredClone(t);
    copy.id = uid('tsk');
    copy.title = t.title + ' (cópia)';
    copy.done = false;
    copy.doneAt = null;
    if (d) copy.date = d;
    db.tasks.push(copy);
    save();
    toast('Tarefa duplicada');
  }
}

function delTask(k, id) {
  if (k === 'r') {
    openConfirm('Excluir rotina?', 'Esta rotina e todas as suas ocorrências serão excluídas.', () => {
      db.rec = db.rec.filter(r => r.id !== id);
      Object.keys(db.recDone).forEach(x => {
        if (x.startsWith(id + '|')) delete db.recDone[x];
      });
      save();
      toast('Rotina excluída');
    });
  } else {
    openConfirm('Excluir tarefa?', 'Deseja remover esta tarefa?', () => {
      db.tasks = db.tasks.filter(t => t.id !== id);
      save();
      toast('Tarefa excluída');
    });
  }
}

/* ==========================================================================
   Calendário + Integração com Projetos (Traços Coloridos)
   ========================================================================== */
function renderCal() {
  const y = view.getFullYear(), m = view.getMonth(), first = new Date(y, m, 1).getDay();
  $('#calTitle').textContent = `${MESES[m]} ${y}`;
  let h = '<span></span>'.repeat(first);

  for (let d = 1; d <= dim(y, m); d++) {
    const s = `${y}-${pad(m + 1)}-${pad(d)}`;
    const l = items(s);
    const sp = specials(y)[s] || [];
    const projsOnDay = db.projTree.filter(p => p.start === s);
    const cls = [
      dayState(l, s),
      s === today && 'today',
      s === sel && 'sel',
      sp.some(x => x.t === 'h') ? 'hol' : sp.length ? 'com' : ''
    ].filter(Boolean).join(' ');

    const tipParts = [
      ...sp.map(x => x.name),
      ...projsOnDay.map(p => `Projeto: ${p.name}`)
    ];

    let marksHtml = '';
    if (sp.length || projsOnDay.length) {
      marksHtml = '<div class="cal-marks">';
      if (sp.some(x => x.t === 'h')) marksHtml += '<i class="cal-dot hol"></i>';
      else if (sp.length) marksHtml += '<i class="cal-dot com"></i>';
      projsOnDay.slice(0, 4).forEach(p => {
        marksHtml += `<i class="cal-dash" style="background:${esc(p.color || '#1d6fb8')}"></i>`;
      });
      marksHtml += '</div>';
    }

    h += `<button type="button" class="day ${cls}" data-d="${s}" title="${esc(tipParts.join(' · '))}">
      <span class="dnum">${d}</span>
      ${l.length ? `<i class="cnt">${l.length}</i>` : ''}
      ${marksHtml}
    </button>`;
  }
  $('#calGrid').innerHTML = h;
}

/* ==========================================================================
   Seção 1: Diário & Rotinas
   ========================================================================== */
function row(it, d) {
  const st = it.done ? 'done' : d < today ? 'late' : 'pend';
  const timeRange = formatTimeRange(it.startTime, it.endTime);
  const alarmHtml = it.alarmTime
    ? `<a class="alarm-btn" href="${esc(buildShortcutUrl(it.alarmTime, it.title))}" title="Criar alarme no app Atalhos (iOS)">Alarme ${esc(it.alarmTime)}</a>`
    : '';

  return `<li class="task ${st}" style="--c:${esc(it.color || 'var(--line-strong)')}">
    <button type="button" class="chk" data-act="tog" data-k="${it.k}" data-id="${it.id}" data-d="${d}" role="checkbox" aria-checked="${it.done}" aria-label="Concluir ${esc(it.title)}">${it.done ? '✓' : ''}</button>
    <div class="tx">
      <strong>${esc(it.title)}</strong>
      ${it.desc ? `<small>${esc(it.desc)}</small>` : ''}
      <div>${chips([
        timeRange,
        it.alarmTime ? `Alarme ${it.alarmTime}` : '',
        it.notify ? 'Lembrete ativo' : '',
        it.k === 'r' ? 'Rotina' : '',
        it.cat,
        it.pri && it.pri !== 'Média' ? 'Prioridade ' + it.pri.toLowerCase() : '',
        it.done && it.doneAt ? 'Concluída em ' + stamp(it.doneAt) : ''
      ])}</div>
    </div>
    ${alarmHtml}
    <button type="button" class="ic" data-act="dup" data-k="${it.k}" data-id="${it.id}" data-d="${d}" title="Duplicar" aria-label="Duplicar">⧉</button>
    <button type="button" class="ic" data-act="edit" data-k="${it.k}" data-id="${it.id}" aria-label="Editar">✎</button>
    <button type="button" class="ic del" data-act="del" data-k="${it.k}" data-id="${it.id}" aria-label="Excluir">🗑</button>
  </li>`;
}

function renderDay() {
  const d = sel, dt = parse(d), l = items(d), sp = specials(dt.getFullYear())[d] || [];
  const projsStart = db.projTree.filter(p => p.start === d);
  const done = l.filter(x => x.done).length;
  const pct = l.length ? Math.round(done / l.length * 100) : 0;

  $('#dayTitle').textContent = fmt(d) + (d === today ? ' (hoje)' : '');
  $('#dayWeek').textContent = `${DIAS[dt.getDay()]} · ${dt.getFullYear()}`;
  $('#specials').innerHTML = sp.map(x => `<span class="chip sp-${x.t}">${esc(x.name)}</span>`).join('');
  $('#dayProjects').innerHTML = projsStart.map(p =>
    `<button type="button" class="chip" data-open-project="${esc(p.id)}" style="border-left:3px solid ${esc(p.color || '#1d6fb8')}">Início do projeto: ${esc(p.name)}</button>`
  ).join('');

  $('#bAdd').textContent = sp.length ? `Criar tarefa em ${sp[0].name}` : '+ Adicionar tarefa';
  $('#sT').textContent = l.length;
  $('#sD').textContent = done;
  $('#sP').textContent = l.length - done;
  $('#sPct').textContent = pct + '%';
  const barWrap = $('#sBar').parentElement;
  barWrap.classList.toggle('done', pct === 100 && l.length > 0);
  $('#sBar').style.width = pct + '%';

  $('#list').innerHTML = l.length
    ? l.map(i => row(i, d)).join('')
    : '<li class="empty">Nenhuma tarefa neste dia. Clique em "+ Adicionar tarefa" para começar.</li>';

  const nx = [];
  for (let i = 1; i <= 14 && nx.length < 5; i++) {
    const s = iso(addD(parse(today), i));
    items(s).filter(x => !x.done).forEach(x => nx.length < 5 && nx.push({ s, x }));
  }
  $('#next').innerHTML = nx.length
    ? nx.map(({ s, x }) => `<li><button type="button" class="nxb" data-goto="${s}"><span>${br(s).slice(0, 5)}</span><strong>${esc(x.title)}</strong></button></li>`).join('')
    : '<li class="empty">Nenhuma atividade pendente nos próximos 14 dias.</li>';
}

function recHTML(r) {
  const startT = r.startTime ?? r.time ?? '';
  const endT = r.endTime || '';
  const alarmT = r.alarmTime || '';
  const timeRange = formatTimeRange(startT, endT);
  return `<li class="task ${r.active ? '' : 'off'}" style="--c:${esc(r.color || 'var(--blue)')}">
    <label class="sw" title="Ativar ou pausar"><input type="checkbox" data-act="pause" data-id="${r.id}" ${r.active ? 'checked' : ''}><span></span></label>
    <div class="tx">
      <strong>${esc(r.title)}</strong>
      ${r.desc ? `<small>${esc(r.desc)}</small>` : ''}
      <div>${chips([
        freqLabel(r),
        timeRange,
        alarmT ? `Alarme ${alarmT}` : '',
        r.notify ? 'Lembrete ativo' : '',
        'Desde ' + br(r.start),
        r.end && 'Até ' + br(r.end),
        r.cat,
        r.active ? '' : 'Pausada'
      ])}</div>
    </div>
    ${alarmT ? `<a class="alarm-btn" href="${esc(buildShortcutUrl(alarmT, r.title))}">Alarme ${esc(alarmT)}</a>` : ''}
    <button type="button" class="ic" data-act="dup" data-k="r" data-id="${r.id}" title="Duplicar rotina" aria-label="Duplicar">⧉</button>
    <button type="button" class="ic" data-act="edit" data-k="r" data-id="${r.id}" aria-label="Editar">✎</button>
    <button type="button" class="ic del" data-act="del" data-k="r" data-id="${r.id}" aria-label="Excluir">🗑</button>
  </li>`;
}

function renderRec() {
  const L = db.rec.filter(r => !r.g || r.g === 'geral');
  $('#rList').innerHTML = L.length
    ? L.map(recHTML).join('')
    : '<li class="empty">Nenhuma rotina cadastrada. Crie uma rotina para repetir tarefas automaticamente.</li>';
}

/* ==========================================================================
   Seção 2: Diários (Anotações Livres)
   ========================================================================== */
const noteSort = (a, b) => a.date === b.date ? ((b.created || '') > (a.created || '') ? 1 : -1) : (a.date < b.date ? 1 : -1);

function noteHTML(n) {
  return `<li class="task note">
    <button type="button" class="nbody" data-act="editnote" data-id="${n.id}" aria-label="Abrir anotação ${esc(n.title || br(n.date))}">
      <strong>${esc(n.title || 'Sem título')}</strong>
      ${n.text ? `<span class="pv">${esc(n.text.slice(0, 400))}</span>` : ''}
      <span>${chips([br(n.date), DIAS[parse(n.date).getDay()], n.text.length.toLocaleString('pt-BR') + ' caracteres', n.updated && n.updated !== n.created ? 'Editada em ' + stamp(n.updated) : ''])}</span>
    </button>
    <button type="button" class="ic" data-act="dupnote" data-id="${n.id}" title="Duplicar anotação" aria-label="Duplicar">⧉</button>
    <button type="button" class="ic del" data-act="delnote" data-id="${n.id}" aria-label="Excluir">🗑</button>
  </li>`;
}

function renderNotes() {
  const q = ($('#nSearch').value || '').trim().toLowerCase();
  const L = db.notes
    .filter(n => !q || (n.title + ' ' + n.text).toLowerCase().includes(q))
    .sort(noteSort);
  $('#nList').innerHTML = L.length
    ? L.map(noteHTML).join('')
    : `<li class="empty">${q ? 'Nenhuma anotação encontrada.' : 'Nenhuma anotação ainda. Clique em "+ Nova anotação".'}</li>`;
}

/* ==========================================================================
   Seção 3: ACADEMIA — Grupos → Treinos → Exercícios → Séries Marcáveis
   ========================================================================== */
const RING_R = 46;
const RING_C = 2 * Math.PI * RING_R;

function ringSVG(pct, size = 54, stroke = 8) {
  const offset = RING_C - (pct / 100) * RING_C;
  return `<div class="ring-wrap ${pct >= 100 ? 'is-complete' : ''}" style="width:${size}px;height:${size}px">
    <svg viewBox="0 0 110 110" width="${size}" height="${size}">
      <circle class="ring-track" cx="55" cy="55" r="${RING_R}" stroke-width="${stroke}"></circle>
      <circle class="ring-fill" cx="55" cy="55" r="${RING_R}" stroke-width="${stroke}" stroke-dasharray="${RING_C}" stroke-dashoffset="${offset}"></circle>
    </svg>
    <div class="ring-center" style="font-size:${size >= 80 ? '1.05rem' : '0.76rem'}">${pct}%</div>
  </div>`;
}

function getExProgress(ex, dateKey) {
  const dayMap = db.gym.progress[dateKey] || {};
  const arr = dayMap[ex.id];
  const sets = Math.max(1, Number(ex.sets) || 1);
  if (!Array.isArray(arr)) return new Array(sets).fill(false);
  const res = new Array(sets).fill(false);
  for (let i = 0; i < Math.min(arr.length, sets); i++) res[i] = !!arr[i];
  return res;
}

function toggleGymSet(exId, dateKey, setIdx) {
  let targetEx = null;
  for (const g of db.gym.groups) {
    for (const w of g.workouts) {
      const found = w.exercises.find(e => e.id === exId);
      if (found) {
        targetEx = found;
        break;
      }
    }
    if (targetEx) break;
  }
  if (!targetEx) return;

  const arr = getExProgress(targetEx, dateKey);
  arr[setIdx] = !arr[setIdx];
  if (!db.gym.progress[dateKey]) db.gym.progress[dateKey] = {};
  db.gym.progress[dateKey][exId] = arr;
  save();
}

function workoutStats(workout, dateKey) {
  let totalSets = 0;
  let doneSets = 0;
  let doneEx = 0;
  (workout.exercises || []).forEach(ex => {
    const arr = getExProgress(ex, dateKey);
    const d = arr.filter(Boolean).length;
    totalSets += arr.length;
    doneSets += d;
    if (arr.length > 0 && d === arr.length) doneEx++;
  });
  const pct = totalSets > 0 ? Math.round((doneSets / totalSets) * 100) : 0;
  return {
    totalSets,
    doneSets,
    pct,
    totalEx: (workout.exercises || []).length,
    doneEx
  };
}

function getWeekDates(dateKey) {
  const dt = parse(dateKey);
  const dow = dt.getDay(); // 0 = dom
  const sunday = addD(dt, -dow);
  const days = [];
  for (let i = 0; i < 7; i++) days.push(iso(addD(sunday, i)));
  return days;
}

function groupWeeklyProgress(group, refDate) {
  const goal = Math.max(1, Math.min(7, Number(group.weeklyGoal) || 5));
  const weekDays = getWeekDates(refDate);
  let completedSessions = 0;

  weekDays.forEach(dKey => {
    const anyCompleted = (group.workouts || []).some(w => {
      if (!w.exercises || !w.exercises.length) return false;
      const st = workoutStats(w, dKey);
      return st.totalSets > 0 && st.doneSets === st.totalSets;
    });
    if (anyCompleted) completedSessions++;
  });

  const pct = Math.min(100, Math.round((completedSessions / goal) * 100));
  return { completedSessions, goal, pct };
}

function renderAcademia() {
  const pane = $('#academia');
  if (!pane) return;

  // Navegação: Home (Grupos) -> Group (Treinos) -> Workout (Exercícios)
  if (gymView.type === 'group') {
    const group = db.gym.groups.find(g => g.id === gymView.groupId);
    if (!group) {
      gymView = { type: 'home' };
      return renderAcademia();
    }
    const wk = groupWeeklyProgress(group, gymDate);
    pane.innerHTML = `
      <div class="breadcrumb">
        <button type="button" class="bc-item" data-gym-nav="home">Academia</button>
        <span class="bc-sep">/</span>
        <span class="bc-item current">${esc(group.name)}</span>
      </div>
      <div class="dayhead">
        <div>
          <h2>${esc(group.name)}</h2>
          <span class="muted">${group.desc ? esc(group.desc) + ' · ' : ''}Meta: ${wk.goal} treino(s)/semana · Concluídos na semana: ${wk.completedSessions}/${wk.goal} (${wk.pct}%)</span>
        </div>
        <div class="tools">
          <button type="button" class="ghost sm" data-gym-edit-group="${esc(group.id)}">Editar grupo</button>
          <button type="button" class="primary" data-gym-new-workout="${esc(group.id)}">+ Novo treino</button>
        </div>
      </div>
      <div class="gym-date-bar">
        <span>Data do registro das séries: <b>${br(gymDate)}</b> ${gymDate === today ? '(hoje)' : ''}</span>
        <input type="date" id="gymDatePicker" value="${esc(gymDate)}" style="width:auto">
      </div>
      ${group.workouts.length ? `
        <div class="folder-grid">
          ${group.workouts.map((w, idx) => {
            const st = workoutStats(w, gymDate);
            const color = PALETTE[idx % PALETTE.length].value;
            return `<div class="folder-card" style="--accent:${color}" data-gym-open-workout="${esc(w.id)}" data-group-id="${esc(group.id)}" role="button" tabindex="0">
              <div class="fc-top">
                ${ringSVG(st.pct, 48, 7)}
                <button type="button" class="ic" data-gym-edit-workout="${esc(w.id)}" data-group-id="${esc(group.id)}" aria-label="Editar treino">✎</button>
              </div>
              <div class="fc-title">${esc(w.name)}</div>
              ${w.desc ? `<div class="fc-desc">${esc(w.desc)}</div>` : ''}
              <div class="fc-meta">${st.totalEx} exercício(s) · ${st.doneSets}/${st.totalSets} séries</div>
            </div>`;
          }).join('')}
        </div>
      ` : '<div class="empty">Nenhum treino cadastrado neste grupo. Clique em "+ Novo treino".</div>'}
    `;
    return;
  }

  if (gymView.type === 'workout') {
    const group = db.gym.groups.find(g => g.id === gymView.groupId);
    const workout = group?.workouts.find(w => w.id === gymView.workoutId);
    if (!group || !workout) {
      gymView = { type: 'home' };
      return renderAcademia();
    }
    const st = workoutStats(workout, gymDate);
    pane.innerHTML = `
      <div class="breadcrumb">
        <button type="button" class="bc-item" data-gym-nav="home">Academia</button>
        <span class="bc-sep">/</span>
        <button type="button" class="bc-item" data-gym-nav="group" data-group-id="${esc(group.id)}">${esc(group.name)}</button>
        <span class="bc-sep">/</span>
        <span class="bc-item current">${esc(workout.name)}</span>
      </div>
      <div class="workout-banner">
        ${ringSVG(st.pct, 82, 9)}
        <div class="workout-banner-info">
          <h3>${esc(workout.name)}</h3>
          <p class="muted">${workout.desc ? esc(workout.desc) + ' · ' : ''}<b>${st.doneSets} de ${st.totalSets}</b> séries concluídas (${st.doneEx}/${st.totalEx} exercícios)</p>
        </div>
        <div class="tools">
          <button type="button" class="ghost sm" data-gym-edit-workout="${esc(workout.id)}" data-group-id="${esc(group.id)}">Editar treino</button>
          <button type="button" class="primary" data-gym-new-ex="${esc(workout.id)}" data-group-id="${esc(group.id)}">+ Novo exercício</button>
        </div>
      </div>
      <div class="gym-date-bar">
        <span>Histórico do dia: <b>${br(gymDate)}</b> ${gymDate === today ? '(hoje)' : ''}</span>
        <div class="tools">
          <input type="date" id="gymDatePicker" value="${esc(gymDate)}" style="width:auto">
          ${gymDate !== today ? `<button type="button" class="ghost sm" id="gymTodayBtn">Hoje</button>` : ''}
        </div>
      </div>
      ${workout.exercises.length ? `
        <div class="ex-list">
          ${workout.exercises.map(ex => {
            const arr = getExProgress(ex, gymDate);
            const doneCount = arr.filter(Boolean).length;
            const isComplete = arr.length > 0 && doneCount === arr.length;
            return `<article class="ex-card ${isComplete ? 'is-complete' : ''}">
              ${ex.photo ? `<img class="ex-photo" src="${esc(ex.photo)}" alt="${esc(ex.name)}" data-lightbox="${esc(ex.photo)}">` : ''}
              <div class="ex-body">
                <div class="ex-top">
                  <div class="ex-title">${esc(ex.name)}</div>
                  <div class="tools">
                    ${ex.time ? `<a class="alarm-btn" href="${esc(buildShortcutUrl(ex.time, ex.name))}">Alarme ${esc(ex.time)}</a>` : ''}
                    <button type="button" class="ic" data-gym-dup-ex="${esc(ex.id)}" data-workout-id="${esc(workout.id)}" data-group-id="${esc(group.id)}" title="Duplicar exercício" aria-label="Duplicar exercício">⧉</button>
                    <button type="button" class="ic" data-gym-edit-ex="${esc(ex.id)}" data-workout-id="${esc(workout.id)}" data-group-id="${esc(group.id)}" aria-label="Editar exercício">✎</button>
                  </div>
                </div>
                <div class="ex-meta">
                  <span>${ex.sets} série(s) · ${doneCount}/${ex.sets} concluídas</span>
                  ${ex.time ? `<span>Horário: ${esc(ex.time)}</span>` : ''}
                  ${ex.videoUrl ? `<a href="${esc(ex.videoUrl)}" target="_blank" rel="noopener noreferrer">Ver vídeo ↗</a>` : ''}
                </div>
                ${ex.notes ? `<p class="ex-notes">${esc(ex.notes)}</p>` : ''}
                <div class="series-rack">
                  ${arr.map((checked, idx) => `
                    <button type="button" class="serie-box ${checked ? 'done' : ''}" data-gym-set="${idx}" data-ex-id="${esc(ex.id)}" aria-pressed="${checked}" aria-label="Série ${idx + 1}">
                      ${idx + 1}
                    </button>
                  `).join('')}
                </div>
              </div>
            </article>`;
          }).join('')}
        </div>
      ` : '<div class="empty">Nenhum exercício cadastrado neste treino. Clique em "+ Novo exercício".</div>'}
    `;
    return;
  }

  // Vista inicial da Academia (Grupos)
  pane.innerHTML = `
    <div class="dayhead">
      <div>
        <h2>Academia</h2>
        <span class="muted">Organize seus grupos de treino, exercícios e acompanhe o progresso diário e semanal</span>
      </div>
      <button type="button" class="primary" data-gym-new-group>+ Novo grupo</button>
    </div>
    <div class="gym-date-bar">
      <span>Data de referência: <b>${br(gymDate)}</b> ${gymDate === today ? '(hoje)' : ''}</span>
      <input type="date" id="gymDatePicker" value="${esc(gymDate)}" style="width:auto">
    </div>
    ${db.gym.groups.length ? `
      <div class="folder-grid">
        ${db.gym.groups.map((g, idx) => {
          const wk = groupWeeklyProgress(g, gymDate);
          const color = PALETTE[idx % PALETTE.length].value;
          const totalEx = g.workouts.reduce((acc, w) => acc + w.exercises.length, 0);
          return `<div class="folder-card" style="--accent:${color}" data-gym-open-group="${esc(g.id)}" role="button" tabindex="0">
            <div class="fc-top">
              <div class="fc-icon" style="color:${color}">📁</div>
              <button type="button" class="ic" data-gym-edit-group="${esc(g.id)}" aria-label="Editar grupo">✎</button>
            </div>
            <div class="fc-title">${esc(g.name)}</div>
            ${g.desc ? `<div class="fc-desc">${esc(g.desc)}</div>` : ''}
            <div class="fc-meta">${g.workouts.length} treino(s) · ${totalEx} exercício(s) · Meta ${wk.goal}x/sem</div>
            <div class="fc-progress">
              <div class="bar ${wk.pct >= 100 ? 'done' : ''}"><i style="width:${wk.pct}%"></i></div>
              <span>${wk.completedSessions}/${wk.goal}</span>
            </div>
          </div>`;
        }).join('')}
      </div>
    ` : '<div class="empty">Nenhum grupo de treino criado. Clique em "+ Novo grupo" para começar.</div>'}
  `;
}

/* ==========================================================================
   Seção 4: PROJETOS — Pastas Multinível, Checklists e Progresso Recursivo
   ========================================================================== */
function countFolderItems(folder) {
  let total = (folder.items || []).length;
  let done = (folder.items || []).filter(i => i.done).length;
  (folder.folders || []).forEach(sub => {
    const subCount = countFolderItems(sub);
    total += subCount.total;
    done += subCount.done;
  });
  return { total, done };
}

function calcFolderProgress(node) {
  const { total, done } = countFolderItems(node);
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return { total, done, pct };
}

function resolveProjectFolder(project, folderPath) {
  let current = project;
  const trail = [];
  for (const fId of folderPath) {
    const next = (current.folders || []).find(f => f.id === fId);
    if (!next) break;
    current = next;
    trail.push(next);
  }
  return { current, trail };
}

function renderProjetos() {
  const pane = $('#projetos');
  if (!pane) return;

  // Vista interna de um Projeto ou Subpasta
  if (projView.type === 'folder' && projView.projectId) {
    const project = db.projTree.find(p => p.id === projView.projectId);
    if (!project) {
      projView = { type: 'home', projectId: null, folderPath: [] };
      return renderProjetos();
    }
    const { current, trail } = resolveProjectFolder(project, projView.folderPath);
    // Sincroniza caminho válido caso alguma pasta tenha sido excluída
    projView.folderPath = trail.map(f => f.id);

    const prog = calcFolderProgress(current);
    const isRoot = trail.length === 0;

    let bcHtml = `<button type="button" class="bc-item" data-proj-nav="home">Projetos</button>`;
    bcHtml += `<span class="bc-sep">/</span>`;
    bcHtml += `<button type="button" class="bc-item ${isRoot ? 'current' : ''}" data-proj-nav="root" data-proj-id="${esc(project.id)}">${esc(project.name)}</button>`;
    trail.forEach((f, idx) => {
      const isLast = idx === trail.length - 1;
      bcHtml += `<span class="bc-sep">/</span>`;
      bcHtml += `<button type="button" class="bc-item ${isLast ? 'current' : ''}" data-proj-nav="depth" data-depth="${idx + 1}">${esc(f.name)}</button>`;
    });

    pane.innerHTML = `
      <div class="breadcrumb">${bcHtml}</div>
      <div class="dayhead" style="border-left:4px solid ${esc(project.color || '#1d6fb8')};padding-left:12px">
        <div>
          <h2>${esc(current.name)}</h2>
          <span class="muted">
            ${current.desc ? esc(current.desc) + ' · ' : ''}
            ${isRoot ? `Início: ${br(project.start)}${project.due ? ' · Limite: ' + br(project.due) : ''} · ` : ''}
            Progresso: <b>${prog.pct}%</b> (${prog.done}/${prog.total} itens)
          </span>
        </div>
        <div class="tools">
          ${isRoot
            ? `<button type="button" class="ghost sm" data-proj-edit="${esc(project.id)}">Editar projeto</button>`
            : `<button type="button" class="ghost sm" data-pf-edit="${esc(current.id)}">Editar pasta</button>`}
          <button type="button" class="ghost" data-pf-new>+ Nova pasta</button>
          <button type="button" class="primary" data-pi-new>+ Novo item</button>
        </div>
      </div>

      <div class="stats" style="grid-template-columns:repeat(3,1fr)">
        <div><b>${prog.total}</b><span>Total de itens</span></div>
        <div><b>${prog.done}</b><span>Concluídos</span></div>
        <div><b>${prog.pct}%</b><span>Conclusão</span></div>
        <div class="bar ${prog.pct === 100 && prog.total > 0 ? 'done' : ''}"><i style="width:${prog.pct}%"></i></div>
      </div>

      ${(current.folders || []).length ? `
        <h3>Pastas</h3>
        <div class="folder-grid" style="margin-bottom:16px">
          ${current.folders.map(sub => {
            const subProg = calcFolderProgress(sub);
            return `<div class="folder-card" style="--accent:${esc(project.color || '#1d6fb8')}" data-pf-open="${esc(sub.id)}" role="button" tabindex="0">
              <div class="fc-top">
                <div class="fc-icon" style="color:${esc(project.color || '#1d6fb8')}">📁</div>
                <button type="button" class="ic" data-pf-edit="${esc(sub.id)}" aria-label="Editar pasta">✎</button>
              </div>
              <div class="fc-title">${esc(sub.name)}</div>
              ${sub.desc ? `<div class="fc-desc">${esc(sub.desc)}</div>` : ''}
              <div class="fc-meta">${(sub.folders || []).length} subpasta(s) · ${subProg.done}/${subProg.total} itens</div>
              <div class="fc-progress">
                <div class="bar ${subProg.pct === 100 && subProg.total > 0 ? 'done' : ''}"><i style="width:${subProg.pct}%"></i></div>
                <span>${subProg.pct}%</span>
              </div>
            </div>`;
          }).join('')}
        </div>
      ` : ''}

      <h3>Itens da lista</h3>
      ${(current.items || []).length ? `
        <ul class="list">
          ${current.items.map(it => {
            const isLate = !it.done && it.due && it.due < today;
            const st = it.done ? 'done' : isLate ? 'late' : '';
            return `<li class="task ${st}" style="--c:${esc(project.color || '#1d6fb8')}">
              <button type="button" class="chk" data-pi-toggle="${esc(it.id)}" role="checkbox" aria-checked="${!!it.done}" aria-label="Concluir ${esc(it.name)}">${it.done ? '✓' : ''}</button>
              <div class="tx">
                <strong>${esc(it.name)}</strong>
                ${it.desc ? `<small>${esc(it.desc)}</small>` : ''}
                <div>${chips([it.due ? 'Limite ' + br(it.due) : '', isLate ? 'Atrasado' : '', it.done ? 'Concluído' : 'Pendente'])}</div>
              </div>
              <button type="button" class="ic" data-pi-dup="${esc(it.id)}" title="Duplicar item" aria-label="Duplicar item">⧉</button>
              <button type="button" class="ic" data-pi-edit="${esc(it.id)}" aria-label="Editar item">✎</button>
              <button type="button" class="ic del" data-pi-del="${esc(it.id)}" aria-label="Excluir item">🗑</button>
            </li>`;
          }).join('')}
        </ul>
      ` : '<div class="empty">Nenhum item nesta pasta. Adicione subpastas ou itens marcáveis acima.</div>'}
    `;
    return;
  }

  // Tela inicial de Projetos
  const filtered = db.projTree.filter(p => {
    const prog = calcFolderProgress(p);
    const isCompleted = prog.total > 0 && prog.done === prog.total;
    if (projFilter === 'done' && !isCompleted) return false;
    if (projFilter === 'doing' && isCompleted) return false;
    if (projSearch.trim()) {
      const q = projSearch.trim().toLowerCase();
      if (!(p.name + ' ' + (p.desc || '')).toLowerCase().includes(q)) return false;
    }
    return true;
  });

  pane.innerHTML = `
    <div class="dayhead">
      <div>
        <h2>Projetos</h2>
        <span class="muted">Estruture projetos em pastas, subpastas e listas de verificação</span>
      </div>
      <button type="button" class="primary" data-proj-new>+ Novo projeto</button>
    </div>

    <div class="toolbar-row">
      <div class="filters">
        <button type="button" class="${projFilter === 'all' ? 'on' : ''}" data-proj-filter="all">Todos</button>
        <button type="button" class="${projFilter === 'doing' ? 'on' : ''}" data-proj-filter="doing">Em andamento</button>
        <button type="button" class="${projFilter === 'done' ? 'on' : ''}" data-proj-filter="done">Concluídos</button>
      </div>
      <div class="search-box">
        <input type="search" id="projSearchInput" value="${esc(projSearch)}" placeholder="Pesquisar projeto pelo nome…">
      </div>
    </div>

    ${filtered.length ? `
      <div class="folder-grid">
        ${filtered.map(p => {
          const prog = calcFolderProgress(p);
          const isCompleted = prog.total > 0 && prog.done === prog.total;
          return `<div class="folder-card" style="--accent:${esc(p.color || '#1d6fb8')}" data-proj-open="${esc(p.id)}" role="button" tabindex="0">
            <div class="fc-top">
              <div class="fc-icon" style="color:${esc(p.color || '#1d6fb8')}">📂</div>
              <button type="button" class="ic" data-proj-edit="${esc(p.id)}" aria-label="Editar projeto">✎</button>
            </div>
            <div class="fc-title">${esc(p.name)}</div>
            ${p.desc ? `<div class="fc-desc">${esc(p.desc)}</div>` : ''}
            <div class="fc-meta">Início: ${br(p.start)}${p.due ? ' · Limite: ' + br(p.due) : ''}</div>
            <div class="fc-meta">${prog.done}/${prog.total} itens concluídos ${isCompleted ? '· Concluído' : ''}</div>
            <div class="fc-progress">
              <div class="bar ${isCompleted ? 'done' : ''}"><i style="width:${prog.pct}%"></i></div>
              <span>${prog.pct}%</span>
            </div>
          </div>`;
        }).join('')}
      </div>
    ` : `<div class="empty">${db.projTree.length ? 'Nenhum projeto corresponde ao filtro atual.' : 'Nenhum projeto cadastrado. Clique em "+ Novo projeto" para criar o primeiro.'}</div>`}
  `;
}

/* ==========================================================================
   Seção 5: DINHEIRO — Controle Financeiro Mensal e Histórico Editável
   ========================================================================== */
function shiftMonthKey(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}`;
}

function formatMonthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MESES[m - 1]} ${y}`;
}

function computeMonthSummary(ym) {
  const txs = db.finance.transactions.filter(t => (t.monthKey || t.date.slice(0, 7)) === ym);
  let totalInCents = 0;
  let totalOutCents = 0;
  const byCategoryOut = {};

  txs.forEach(t => {
    const val = Math.abs(Math.round(Number(t.amountCents) || 0));
    if (t.type === 'in') {
      totalInCents += val;
    } else {
      totalOutCents += val;
      byCategoryOut[t.category] = (byCategoryOut[t.category] || 0) + val;
    }
  });

  const balanceCents = totalInCents - totalOutCents;
  return { txs, totalInCents, totalOutCents, balanceCents, byCategoryOut };
}

function syncClosedMonthSnapshot(ym) {
  if (!db.finance.closedMonths[ym]) return;
  const sum = computeMonthSummary(ym);
  db.finance.closedMonths[ym] = {
    closedAt: db.finance.closedMonths[ym].closedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    totalInCents: sum.totalInCents,
    totalOutCents: sum.totalOutCents,
    balanceCents: sum.balanceCents,
    byCategory: sum.byCategoryOut,
    count: sum.txs.length
  };
}

function renderDinheiro() {
  const pane = $('#dinheiro');
  if (!pane) return;

  const summary = computeMonthSummary(finMonth);
  const isClosed = !!db.finance.closedMonths[finMonth];

  const allUsedCats = [...new Set([
    ...db.finance.categories.out,
    ...db.finance.categories.in,
    ...summary.txs.map(t => t.category)
  ])];

  const filteredTxs = summary.txs
    .filter(t => {
      if (finFilters.type !== 'all' && t.type !== finFilters.type) return false;
      if (finFilters.category !== 'all' && t.category !== finFilters.category) return false;
      if (finFilters.payment !== 'all' && t.payment !== finFilters.payment) return false;
      return true;
    })
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const catEntries = Object.entries(summary.byCategoryOut).sort((a, b) => b[1] - a[1]);
  const closedKeys = Object.keys(db.finance.closedMonths).sort().reverse();

  pane.innerHTML = `
    <div class="dayhead">
      <div>
        <h2>Dinheiro</h2>
        <span class="muted">Controle mensal de entradas, saídas, categorias e fechamento</span>
      </div>
      <div class="tools">
        <button type="button" class="ghost sm" data-fin-cats>Categorias</button>
        <button type="button" class="ghost" data-fin-new="in">+ Nova entrada</button>
        <button type="button" class="primary" data-fin-new="out">+ Nova saída</button>
      </div>
    </div>

    <div class="month-nav">
      <div class="month-nav-controls">
        <button type="button" class="ic" data-fin-month="-1" aria-label="Mês anterior">‹</button>
        <strong>${formatMonthLabel(finMonth)}</strong>
        <button type="button" class="ic" data-fin-month="1" aria-label="Próximo mês">›</button>
      </div>
      <div class="tools">
        <span class="status-badge ${isClosed ? 'closed' : 'open'}">${isClosed ? 'Mês fechado (editável)' : 'Mês aberto'}</span>
        <button type="button" class="ghost sm" data-fin-close-month="${esc(finMonth)}">
          ${isClosed ? 'Atualizar fechamento' : 'Fechar mês'}
        </button>
      </div>
    </div>

    <div class="fin-cards">
      <div class="fin-card in">
        <span>Total de entradas</span>
        <b>${moneyBR(summary.totalInCents)}</b>
      </div>
      <div class="fin-card out">
        <span>Total de saídas</span>
        <b>${moneyBR(summary.totalOutCents)}</b>
      </div>
      <div class="fin-card ${summary.balanceCents >= 0 ? 'pos' : 'neg'}">
        <span>Saldo do mês</span>
        <b>${moneyBR(summary.balanceCents)}</b>
      </div>
    </div>

    <div class="fin-grid">
      <div class="panel-box">
        <h3>Gastos por categoria (${formatMonthLabel(finMonth)})</h3>
        ${catEntries.length ? catEntries.map(([cat, cents]) => {
          const pct = summary.totalOutCents > 0 ? Math.round((cents / summary.totalOutCents) * 100) : 0;
          return `<div class="cat-row">
            <div class="cat-row-top">
              <span>${esc(cat)} (${pct}%)</span>
              <span>${moneyBR(cents)}</span>
            </div>
            <div class="cat-row-bar"><i style="width:${pct}%"></i></div>
          </div>`;
        }).join('') : '<p class="muted">Nenhuma saída registrada neste mês.</p>'}
      </div>

      <div class="panel-box">
        <h3>Histórico de meses fechados</h3>
        ${closedKeys.length ? `
          <div class="hist-list">
            ${closedKeys.map(ym => {
              const snap = db.finance.closedMonths[ym];
              return `<div class="hist-item">
                <div>
                  <strong>${formatMonthLabel(ym)}</strong>
                  <div class="muted">Entradas: ${moneyBR(snap.totalInCents)} · Saídas: ${moneyBR(snap.totalOutCents)}</div>
                </div>
                <div class="tools">
                  <strong style="color:${snap.balanceCents >= 0 ? 'var(--green)' : 'var(--red)'}">${moneyBR(snap.balanceCents)}</strong>
                  <button type="button" class="ghost sm" data-fin-jump="${esc(ym)}">Abrir</button>
                </div>
              </div>`;
            }).join('')}
          </div>
        ` : '<p class="muted">Nenhum mês fechado ainda. Ao encerrar o mês, clique em "Fechar mês" para registrar no histórico.</p>'}
      </div>
    </div>

    <div class="dayhead">
      <h3>Movimentações de ${formatMonthLabel(finMonth)}</h3>
    </div>

    <div class="toolbar-row">
      <select id="finFilterType" aria-label="Filtrar por tipo" style="width:auto">
        <option value="all" ${finFilters.type === 'all' ? 'selected' : ''}>Todos os tipos</option>
        <option value="in" ${finFilters.type === 'in' ? 'selected' : ''}>Entradas</option>
        <option value="out" ${finFilters.type === 'out' ? 'selected' : ''}>Saídas</option>
      </select>
      <select id="finFilterCat" aria-label="Filtrar por categoria" style="width:auto">
        <option value="all" ${finFilters.category === 'all' ? 'selected' : ''}>Todas as categorias</option>
        ${allUsedCats.map(c => `<option value="${esc(c)}" ${finFilters.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
      <select id="finFilterPay" aria-label="Filtrar por pagamento" style="width:auto">
        <option value="all" ${finFilters.payment === 'all' ? 'selected' : ''}>Todas as formas</option>
        ${PAYMENT_METHODS.map(p => `<option value="${esc(p)}" ${finFilters.payment === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}
      </select>
    </div>

    ${filteredTxs.length ? `
      <ul class="list">
        ${filteredTxs.map(t => `
          <li class="task" style="--c:${t.type === 'in' ? 'var(--green)' : 'var(--red)'}">
            <div class="tx">
              <strong>${esc(t.title)}</strong>
              ${t.notes ? `<small>${esc(t.notes)}</small>` : ''}
              <div>${chips([br(t.date), t.category, t.payment, t.type === 'in' ? 'Entrada' : 'Saída'])}</div>
            </div>
            <span class="tx-amount ${t.type}">${t.type === 'in' ? '+' : '−'} ${moneyBR(t.amountCents)}</span>
            <button type="button" class="ic" data-fin-dup="${esc(t.id)}" title="Duplicar movimentação" aria-label="Duplicar movimentação">⧉</button>
            <button type="button" class="ic" data-fin-edit="${esc(t.id)}" aria-label="Editar movimentação">✎</button>
            <button type="button" class="ic del" data-fin-del="${esc(t.id)}" aria-label="Excluir movimentação">🗑</button>
          </li>
        `).join('')}
      </ul>
    ` : '<div class="empty">Nenhuma movimentação encontrada para os filtros selecionados neste mês.</div>'}
  `;
}

/* ==========================================================================
   Renderização Geral
   ========================================================================== */
function populateColorSelects() {
  const optHtml = '<option value="">Sem cor</option>' + PALETTE.map(c => `<option value="${c.value}">${c.label}</option>`).join('');
  const reqHtml = PALETTE.map(c => `<option value="${c.value}">${c.label}</option>`).join('');
  $$('select.color-select').forEach(s => { s.innerHTML = optHtml; });
  $$('select.color-select-req').forEach(s => { s.innerHTML = reqHtml; });
}

function renderDates() {
  $('#cList').innerHTML = db.custom.length
    ? db.custom.map(c => `<li class="task"><div class="tx"><strong>${esc(c.name)}</strong><div>${chips([br(c.date), c.yearly ? 'Todo ano' : 'Só nesta data'])}</div></div><button type="button" class="ic del" data-act="delc" data-id="${c.id}" aria-label="Excluir">🗑</button></li>`).join('')
    : '<li class="empty">Nenhuma data personalizada.</li>';
}

function render() {
  applyTheme(db.prefs.theme);
  const nowDt = parse(today);
  $('#headerDate').textContent = `${DIAS[nowDt.getDay()]}, ${fmt(today)} de ${nowDt.getFullYear()}`;

  $$('.tab').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === db.prefs.tab));
  $$('.pane').forEach(p => { p.hidden = p.id !== db.prefs.tab; });

  renderCal();
  renderDay();
  renderRec();
  renderProjetos();
  renderNotes();
  renderAcademia();
  renderDinheiro();
  renderDates();
}

/* ==========================================================================
   Modais e Formulários
   ========================================================================== */
function openConfirm(title, msg, onConfirm) {
  $('#confirmTitle').textContent = title;
  $('#confirmMsg').textContent = msg;
  confirmFn = onConfirm;
  $('#dConfirm').showModal();
}

$('#confirmCancel').onclick = () => {
  confirmFn = null;
  $('#dConfirm').close();
};

$('#confirmOk').onclick = () => {
  const fn = confirmFn;
  confirmFn = null;
  $('#dConfirm').close();
  if (fn) fn();
};

/* --- Tarefas & Rotinas --- */
function fillCats(el, val) {
  el.innerHTML = db.cats.map(c => `<option>${esc(c)}</option>`).join('') + '<option value="__new">+ Nova categoria…</option>';
  el.value = db.cats.includes(val) ? val : db.cats[0];
}

function syncFreq() {
  const f = $('#fTask'), v = f.fq.value;
  $('#lDt').textContent = v === 'once' ? 'Data' : 'Data de início';
  $('#rEnd').hidden = $('#rAct').hidden = v === 'once';
  $('#rDow').hidden = v !== 'dow';
  $('#rInt').hidden = v !== 'months' && v !== 'custom';
  $('#rUn').hidden = v !== 'custom';
}

function openTask(o = {}) {
  const f = $('#fTask');
  f.reset();
  const src = o.id ? (o.k === 'r' ? db.rec : db.tasks).find(x => x.id === o.id) : null;
  f.dataset.edit = o.id || '';
  f.dataset.kind = o.id ? o.k : '';
  $('#tTitle').textContent = o.id ? 'Editar tarefa' : o.freq ? 'Nova rotina' : 'Nova tarefa';
  fillCats(f.ct, src?.cat);
  f.ttl.value = src?.title || '';
  f.dsc.value = src?.desc || '';
  f.dt.value = src ? (src.date || src.start) : (o.d || sel);
  f.fq.value = src ? (o.k === 'r' ? src.freq : 'once') : (o.freq || 'once');
  f.tmStart.value = src ? (src.startTime ?? src.time ?? '') : '';
  f.tmEnd.value = src?.endTime || '';
  f.tmAlarm.value = src?.alarmTime || '';
  f.en.value = src?.end || '';
  f.iv.value = src?.interval || 1;
  f.un.value = src?.unit || 'days';
  f.pr.value = src?.pri || 'Média';
  f.cl.value = src?.color || '';
  f.ac.checked = src ? src.active !== false : true;
  f.nt.checked = !!src?.notify;
  $$('.dw', f).forEach(c => { c.checked = (src?.days || []).includes(+c.value); });
  syncFreq();
  $('#dTask').showModal();
  f.ttl.focus();
}

$('#fTask').onsubmit = e => {
  e.preventDefault();
  const f = e.target, v = f.fq.value, isRec = v !== 'once', id = f.dataset.edit, oldK = f.dataset.kind;
  const base = {
    title: f.ttl.value.trim(),
    desc: f.dsc.value.trim(),
    startTime: f.tmStart.value || '',
    endTime: f.tmEnd.value || '',
    alarmTime: f.tmAlarm.value || '',
    time: f.tmStart.value || '',
    cat: f.ct.value,
    pri: f.pr.value,
    color: f.cl.value,
    notify: f.nt.checked,
    g: 'geral'
  };
  if (!base.title || !f.dt.value) return;
  const days = $$('.dw', f).filter(c => c.checked).map(c => +c.value);
  if (v === 'dow' && !days.length) return toast('Escolha ao menos um dia da semana');
  if (isRec && f.en.value && f.en.value < f.dt.value) return toast('O término deve ser depois do início');

  const old = id ? (oldK === 'r' ? db.rec : db.tasks).find(x => x.id === id) : null;
  const target = old && ((oldK === 'r') === isRec) ? old : null;
  if (old && !target) {
    if (oldK === 'r') db.rec = db.rec.filter(x => x.id !== id);
    else db.tasks = db.tasks.filter(x => x.id !== id);
  }

  if (isRec) {
    const data = {
      ...base,
      freq: v,
      start: f.dt.value,
      end: f.en.value,
      days: v === 'dow' ? days : [],
      interval: Math.max(1, +f.iv.value || 1),
      unit: f.un.value,
      active: f.ac.checked
    };
    if (target) Object.assign(target, data);
    else db.rec.push({ id: uid('rec'), ...data });
  } else {
    const data = { ...base, date: f.dt.value };
    if (target) Object.assign(target, data);
    else db.tasks.push({ id: uid('tsk'), done: false, doneAt: null, ...data });
    sel = f.dt.value;
    view = parse(sel);
    view.setDate(1);
  }
  $('#dTask').close();
  save();
  toast('Salvo com sucesso');
};

/* --- Projetos, Subpastas e Itens --- */
function openProjectModal(projectId = null) {
  const f = $('#fProject');
  f.reset();
  const p = projectId ? db.projTree.find(x => x.id === projectId) : null;
  f.dataset.edit = p ? p.id : '';
  $('#projModalTitle').textContent = p ? 'Editar projeto' : 'Novo projeto';
  f.name.value = p?.name || '';
  f.desc.value = p?.desc || '';
  f.start.value = p?.start || today;
  f.due.value = p?.due || '';
  f.color.value = p?.color || PALETTE[0].value;
  $('#bDelProject').hidden = !p;
  $('#dProject').showModal();
  f.name.focus();
}

$('#fProject').onsubmit = e => {
  e.preventDefault();
  const f = e.target;
  const id = f.dataset.edit;
  const name = f.name.value.trim();
  if (!name) return;
  if (f.due.value && f.due.value < f.start.value) {
    return toast('A data limite deve ser igual ou posterior à data de início');
  }
  const payload = {
    name,
    desc: f.desc.value.trim(),
    start: f.start.value,
    due: f.due.value || '',
    color: f.color.value || PALETTE[0].value
  };
  if (id) {
    const p = db.projTree.find(x => x.id === id);
    if (p) Object.assign(p, payload);
    toast('Projeto atualizado');
  } else {
    db.projTree.push({
      id: uid('prj'),
      ...payload,
      folders: [],
      items: [],
      createdAt: Date.now()
    });
    toast('Projeto criado');
  }
  $('#dProject').close();
  save();
};

$('#bDelProject').onclick = () => {
  const id = $('#fProject').dataset.edit;
  const p = db.projTree.find(x => x.id === id);
  if (!p) return;
  $('#dProject').close();
  openConfirm('Excluir projeto?', `O projeto "${p.name}" e todas as suas pastas e itens serão removidos.`, () => {
    db.projTree = db.projTree.filter(x => x.id !== id);
    if (projView.projectId === id) projView = { type: 'home', projectId: null, folderPath: [] };
    save();
    toast('Projeto excluído');
  });
};

function openProjFolderModal(folderId = null) {
  const project = db.projTree.find(p => p.id === projView.projectId);
  if (!project) return;
  const { current } = resolveProjectFolder(project, projView.folderPath);
  const f = $('#fProjFolder');
  f.reset();

  let target = null;
  if (folderId) {
    target = current.id === folderId ? current : (current.folders || []).find(x => x.id === folderId);
  }
  f.dataset.edit = target ? target.id : '';
  $('#pfModalTitle').textContent = target ? 'Editar pasta' : 'Nova pasta';
  f.name.value = target?.name || '';
  f.desc.value = target?.desc || '';
  $('#bDelProjFolder').hidden = !target;
  $('#dProjFolder').showModal();
  f.name.focus();
}

$('#fProjFolder').onsubmit = e => {
  e.preventDefault();
  const project = db.projTree.find(p => p.id === projView.projectId);
  if (!project) return;
  const { current } = resolveProjectFolder(project, projView.folderPath);
  const f = e.target;
  const editId = f.dataset.edit;
  const name = f.name.value.trim();
  if (!name) return;

  if (editId) {
    const target = current.id === editId ? current : (current.folders || []).find(x => x.id === editId);
    if (target) {
      target.name = name;
      target.desc = f.desc.value.trim();
    }
    toast('Pasta atualizada');
  } else {
    if (!Array.isArray(current.folders)) current.folders = [];
    current.folders.push({
      id: uid('fld'),
      name,
      desc: f.desc.value.trim(),
      folders: [],
      items: []
    });
    toast('Pasta criada');
  }
  $('#dProjFolder').close();
  save();
};

$('#bDelProjFolder').onclick = () => {
  const editId = $('#fProjFolder').dataset.edit;
  const project = db.projTree.find(p => p.id === projView.projectId);
  if (!project || !editId) return;
  $('#dProjFolder').close();
  openConfirm('Excluir pasta?', 'Esta pasta e todas as subpastas e itens dentro dela serão removidos.', () => {
    if (projView.folderPath.includes(editId)) {
      const idx = projView.folderPath.indexOf(editId);
      const parentPath = projView.folderPath.slice(0, idx);
      const { current: parent } = resolveProjectFolder(project, parentPath);
      parent.folders = (parent.folders || []).filter(x => x.id !== editId);
      projView.folderPath = parentPath;
    } else {
      const { current } = resolveProjectFolder(project, projView.folderPath);
      current.folders = (current.folders || []).filter(x => x.id !== editId);
    }
    save();
    toast('Pasta excluída');
  });
};

function openProjItemModal(itemId = null) {
  const project = db.projTree.find(p => p.id === projView.projectId);
  if (!project) return;
  const { current } = resolveProjectFolder(project, projView.folderPath);
  const item = itemId ? (current.items || []).find(i => i.id === itemId) : null;
  const f = $('#fProjItem');
  f.reset();
  f.dataset.edit = item ? item.id : '';
  $('#piModalTitle').textContent = item ? 'Editar item' : 'Novo item';
  f.name.value = item?.name || '';
  f.desc.value = item?.desc || '';
  f.due.value = item?.due || '';
  $('#bDelProjItem').hidden = !item;
  $('#dProjItem').showModal();
  f.name.focus();
}

$('#fProjItem').onsubmit = e => {
  e.preventDefault();
  const project = db.projTree.find(p => p.id === projView.projectId);
  if (!project) return;
  const { current } = resolveProjectFolder(project, projView.folderPath);
  const f = e.target;
  const editId = f.dataset.edit;
  const name = f.name.value.trim();
  if (!name) return;

  if (editId) {
    const it = (current.items || []).find(i => i.id === editId);
    if (it) {
      it.name = name;
      it.desc = f.desc.value.trim();
      it.due = f.due.value || '';
    }
    toast('Item atualizado');
  } else {
    if (!Array.isArray(current.items)) current.items = [];
    current.items.push({
      id: uid('itm'),
      name,
      desc: f.desc.value.trim(),
      due: f.due.value || '',
      done: false
    });
    toast('Item adicionado');
  }
  $('#dProjItem').close();
  save();
};

$('#bDelProjItem').onclick = () => {
  const editId = $('#fProjItem').dataset.edit;
  const project = db.projTree.find(p => p.id === projView.projectId);
  if (!project || !editId) return;
  const { current } = resolveProjectFolder(project, projView.folderPath);
  $('#dProjItem').close();
  current.items = (current.items || []).filter(i => i.id !== editId);
  save();
  toast('Item excluído');
};

/* --- Academia: Grupo, Treino e Exercício --- */
function openGymGroupModal(groupId = null) {
  const g = groupId ? db.gym.groups.find(x => x.id === groupId) : null;
  const f = $('#fGymGroup');
  f.reset();
  f.dataset.edit = g ? g.id : '';
  $('#ggModalTitle').textContent = g ? 'Editar grupo' : 'Novo grupo';
  f.name.value = g?.name || '';
  f.desc.value = g?.desc || '';
  f.weeklyGoal.value = String(g?.weeklyGoal || 5);
  $('#bDelGymGroup').hidden = !g;
  $('#dGymGroup').showModal();
  f.name.focus();
}

$('#fGymGroup').onsubmit = e => {
  e.preventDefault();
  const f = e.target;
  const id = f.dataset.edit;
  const name = f.name.value.trim();
  const weeklyGoal = Math.max(1, Math.min(7, Number(f.weeklyGoal.value) || 5));
  if (!name) return;

  if (id) {
    const g = db.gym.groups.find(x => x.id === id);
    if (g) {
      g.name = name;
      g.desc = f.desc.value.trim();
      g.weeklyGoal = weeklyGoal;
    }
    toast('Grupo atualizado');
  } else {
    db.gym.groups.push({
      id: uid('grp'),
      name,
      desc: f.desc.value.trim(),
      weeklyGoal,
      workouts: []
    });
    toast('Grupo criado');
  }
  $('#dGymGroup').close();
  save();
};

$('#bDelGymGroup').onclick = () => {
  const id = $('#fGymGroup').dataset.edit;
  const g = db.gym.groups.find(x => x.id === id);
  if (!g) return;
  $('#dGymGroup').close();
  openConfirm('Excluir grupo?', `O grupo "${g.name}", seus treinos e exercícios serão excluídos.`, () => {
    const exIds = [];
    g.workouts.forEach(w => w.exercises.forEach(ex => exIds.push(ex.id)));
    db.gym.groups = db.gym.groups.filter(x => x.id !== id);
    Object.keys(db.gym.progress).forEach(dk => {
      exIds.forEach(eid => delete db.gym.progress[dk][eid]);
    });
    if (gymView.groupId === id) gymView = { type: 'home' };
    save();
    toast('Grupo excluído');
  });
};

function openGymWorkoutModal(groupId, workoutId = null) {
  const g = db.gym.groups.find(x => x.id === groupId);
  if (!g) return;
  const w = workoutId ? g.workouts.find(x => x.id === workoutId) : null;
  const f = $('#fGymWorkout');
  f.reset();
  f.dataset.groupId = groupId;
  f.dataset.edit = w ? w.id : '';
  $('#gwModalTitle').textContent = w ? 'Editar treino' : 'Novo treino';
  f.name.value = w?.name || '';
  f.desc.value = w?.desc || '';
  $('#bDelGymWorkout').hidden = !w;
  $('#dGymWorkout').showModal();
  f.name.focus();
}

$('#fGymWorkout').onsubmit = e => {
  e.preventDefault();
  const f = e.target;
  const g = db.gym.groups.find(x => x.id === f.dataset.groupId);
  if (!g) return;
  const id = f.dataset.edit;
  const name = f.name.value.trim();
  if (!name) return;

  if (id) {
    const w = g.workouts.find(x => x.id === id);
    if (w) {
      w.name = name;
      w.desc = f.desc.value.trim();
    }
    toast('Treino atualizado');
  } else {
    g.workouts.push({
      id: uid('wrk'),
      name,
      desc: f.desc.value.trim(),
      exercises: []
    });
    toast('Treino criado');
  }
  $('#dGymWorkout').close();
  save();
};

$('#bDelGymWorkout').onclick = () => {
  const f = $('#fGymWorkout');
  const g = db.gym.groups.find(x => x.id === f.dataset.groupId);
  const w = g?.workouts.find(x => x.id === f.dataset.edit);
  if (!g || !w) return;
  $('#dGymWorkout').close();
  openConfirm('Excluir treino?', `O treino "${w.name}" e seus exercícios serão excluídos.`, () => {
    const exIds = w.exercises.map(ex => ex.id);
    g.workouts = g.workouts.filter(x => x.id !== w.id);
    Object.keys(db.gym.progress).forEach(dk => {
      exIds.forEach(eid => delete db.gym.progress[dk][eid]);
    });
    if (gymView.workoutId === w.id) gymView = { type: 'group', groupId: g.id };
    save();
    toast('Treino excluído');
  });
};

function setGePhoto(dataUrl) {
  pendingExercisePhoto = dataUrl || null;
  if (pendingExercisePhoto) {
    $('#gePhotoPreview').src = pendingExercisePhoto;
    $('#gePhotoPreviewWrap').hidden = false;
    $('#gePhotoUploadBtn').hidden = true;
  } else {
    $('#gePhotoPreview').src = '';
    $('#gePhotoPreviewWrap').hidden = true;
    $('#gePhotoUploadBtn').hidden = false;
  }
}

function openGymExerciseModal(groupId, workoutId, exerciseId = null) {
  const g = db.gym.groups.find(x => x.id === groupId);
  const w = g?.workouts.find(x => x.id === workoutId);
  if (!w) return;
  const ex = exerciseId ? w.exercises.find(x => x.id === exerciseId) : null;
  const f = $('#fGymExercise');
  f.reset();
  setGePhoto(ex?.photo || null);
  f.dataset.groupId = groupId;
  f.dataset.workoutId = workoutId;
  f.dataset.edit = ex ? ex.id : '';
  $('#geModalTitle').textContent = ex ? 'Editar exercício' : 'Novo exercício';
  f.name.value = ex?.name || '';
  f.sets.value = ex?.sets || 4;
  f.time.value = ex?.time || '';
  f.notes.value = ex?.notes || '';
  f.videoUrl.value = ex?.videoUrl || '';
  $('#bDelGymExercise').hidden = !ex;
  $('#dGymExercise').showModal();
  f.name.focus();
}

$('#gePhotoUploadBtn').onclick = () => $('#gePhotoInput').click();
$('#gePhotoRemoveBtn').onclick = () => setGePhoto(null);

$('#gePhotoInput').onchange = e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 640;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round(height * (maxDim / width));
          width = maxDim;
        } else {
          width = Math.round(width * (maxDim / height));
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      setGePhoto(canvas.toDataURL('image/jpeg', 0.72));
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
  e.target.value = '';
};

$('#fGymExercise').onsubmit = e => {
  e.preventDefault();
  const f = e.target;
  const g = db.gym.groups.find(x => x.id === f.dataset.groupId);
  const w = g?.workouts.find(x => x.id === f.dataset.workoutId);
  if (!w) return;

  const id = f.dataset.edit;
  const name = f.name.value.trim();
  const sets = Math.max(1, Math.min(20, parseInt(f.sets.value, 10) || 1));
  if (!name) return;

  if (id) {
    const ex = w.exercises.find(x => x.id === id);
    if (ex) {
      // Preserva marcações compatíveis com a nova quantidade de séries em todas as datas
      Object.keys(db.gym.progress).forEach(dk => {
        const oldArr = db.gym.progress[dk]?.[id];
        if (Array.isArray(oldArr)) {
          const resized = new Array(sets).fill(false);
          for (let i = 0; i < Math.min(oldArr.length, sets); i++) resized[i] = !!oldArr[i];
          db.gym.progress[dk][id] = resized;
        }
      });
      ex.name = name;
      ex.sets = sets;
      ex.time = f.time.value || '';
      ex.notes = f.notes.value.trim();
      ex.videoUrl = f.videoUrl.value.trim();
      ex.photo = pendingExercisePhoto;
    }
    toast('Exercício atualizado');
  } else {
    w.exercises.push({
      id: uid('ex'),
      name,
      sets,
      time: f.time.value || '',
      notes: f.notes.value.trim(),
      videoUrl: f.videoUrl.value.trim(),
      photo: pendingExercisePhoto
    });
    toast('Exercício adicionado');
  }
  $('#dGymExercise').close();
  save();
};

$('#bDelGymExercise').onclick = () => {
  const f = $('#fGymExercise');
  const g = db.gym.groups.find(x => x.id === f.dataset.groupId);
  const w = g?.workouts.find(x => x.id === f.dataset.workoutId);
  const ex = w?.exercises.find(x => x.id === f.dataset.edit);
  if (!w || !ex) return;
  $('#dGymExercise').close();
  openConfirm('Excluir exercício?', `Remover "${ex.name}" e seu histórico de séries?`, () => {
    w.exercises = w.exercises.filter(x => x.id !== ex.id);
    Object.keys(db.gym.progress).forEach(dk => {
      delete db.gym.progress[dk][ex.id];
    });
    save();
    toast('Exercício excluído');
  });
};

/* --- Dinheiro: Movimentações e Categorias --- */
function parseBRLToCents(str) {
  const cleaned = String(str || '').replace(/[^\d,.-]/g, '').trim();
  if (!cleaned) return NaN;
  const normalized = cleaned.includes(',')
    ? cleaned.replace(/\./g, '').replace(',', '.')
    : cleaned;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num <= 0) return NaN;
  return Math.round(num * 100);
}

function populateFinCategories(type, selectedVal = '') {
  const cats = db.finance.categories[type] || [];
  const selEl = $('#mtCategory');
  selEl.innerHTML = cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  if (selectedVal && cats.includes(selectedVal)) selEl.value = selectedVal;
}

function openMoneyTxModal(defaultType = 'out', txId = null) {
  const tx = txId ? db.finance.transactions.find(t => t.id === txId) : null;
  const f = $('#fMoneyTx');
  f.reset();
  const type = tx ? tx.type : defaultType;
  f.dataset.edit = tx ? tx.id : '';
  $('#mtModalTitle').textContent = tx
    ? 'Editar movimentação'
    : type === 'in' ? 'Nova entrada' : 'Nova saída';
  f.type.value = type;
  populateFinCategories(type, tx?.category);
  $('#mtPayment').innerHTML = PAYMENT_METHODS.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
  if (tx) {
    f.amount.value = (tx.amountCents / 100).toFixed(2).replace('.', ',');
    f.title.value = tx.title;
    f.date.value = tx.date;
    f.payment.value = tx.payment || PAYMENT_METHODS[0];
    f.notes.value = tx.notes || '';
  } else {
    f.date.value = finMonth === today.slice(0, 7) ? today : `${finMonth}-01`;
    f.payment.value = PAYMENT_METHODS[0];
  }
  $('#bDelMoneyTx').hidden = !tx;
  $('#dMoneyTx').showModal();
  f.amount.focus();
}

$('#mtType').onchange = e => {
  populateFinCategories(e.target.value);
};

$('#fMoneyTx').onsubmit = e => {
  e.preventDefault();
  const f = e.target;
  const editId = f.dataset.edit;
  const cents = parseBRLToCents(f.amount.value);
  if (Number.isNaN(cents)) {
    return toast('Informe um valor válido maior que zero (ex: 45,90)');
  }
  const title = f.title.value.trim();
  if (!title || !f.date.value) return;

  const monthKey = f.date.value.slice(0, 7);
  const payload = {
    type: f.type.value === 'in' ? 'in' : 'out',
    title,
    amountCents: cents,
    date: f.date.value,
    monthKey,
    category: f.category.value,
    payment: f.payment.value,
    notes: f.notes.value.trim()
  };

  if (editId) {
    const old = db.finance.transactions.find(t => t.id === editId);
    const oldMonth = old?.monthKey;
    if (old) Object.assign(old, payload);
    if (oldMonth) syncClosedMonthSnapshot(oldMonth);
    syncClosedMonthSnapshot(monthKey);
    toast('Movimentação atualizada');
  } else {
    db.finance.transactions.push({ id: uid('fin'), ...payload });
    syncClosedMonthSnapshot(monthKey);
    toast(payload.type === 'in' ? 'Entrada registrada' : 'Saída registrada');
  }

  finMonth = monthKey;
  $('#dMoneyTx').close();
  save();
};

$('#bDelMoneyTx').onclick = () => {
  const editId = $('#fMoneyTx').dataset.edit;
  const tx = db.finance.transactions.find(t => t.id === editId);
  if (!tx) return;
  const mKey = tx.monthKey;
  $('#dMoneyTx').close();
  db.finance.transactions = db.finance.transactions.filter(t => t.id !== editId);
  syncClosedMonthSnapshot(mKey);
  save();
  toast('Movimentação excluída');
};

function renderMoneyCatManager() {
  $('#mcTabOut').classList.toggle('primary', mcEditType === 'out');
  $('#mcTabIn').classList.toggle('primary', mcEditType === 'in');
  const list = db.finance.categories[mcEditType] || [];
  $('#mcList').innerHTML = list.map(cat => `
    <li class="task">
      <div class="tx"><strong>${esc(cat)}</strong></div>
      <button type="button" class="ic" data-mc-rename="${esc(cat)}" aria-label="Renomear">✎</button>
      <button type="button" class="ic del" data-mc-del="${esc(cat)}" aria-label="Excluir">🗑</button>
    </li>
  `).join('');
}

$('#mcTabOut').onclick = () => { mcEditType = 'out'; renderMoneyCatManager(); };
$('#mcTabIn').onclick = () => { mcEditType = 'in'; renderMoneyCatManager(); };

$('#fMoneyCat').onsubmit = e => {
  e.preventDefault();
  const name = e.target.name.value.trim();
  if (!name) return;
  const list = db.finance.categories[mcEditType];
  if (list.some(c => c.toLowerCase() === name.toLowerCase())) {
    return toast('Esta categoria já existe');
  }
  list.push(name);
  e.target.reset();
  renderMoneyCatManager();
  save();
  toast('Categoria adicionada');
};

/* --- Anotações / Diário --- */
function countNote() {
  const t = $('#nTxt').value;
  const w = t.trim() ? t.trim().split(/\s+/).length : 0;
  $('#nCount').textContent = `${t.length.toLocaleString('pt-BR')} caracteres · ${w.toLocaleString('pt-BR')} palavra${w === 1 ? '' : 's'}`;
}

function openNote(id) {
  const f = $('#fNote');
  const n = id ? db.notes.find(x => x.id === id) : null;
  f.reset();
  f.dataset.edit = id || '';
  $('#nTitle').textContent = id ? 'Editar anotação' : 'Nova anotação';
  f.ttl.value = n?.title || '';
  f.dt.value = n?.date || today;
  f.txt.value = n?.text || '';
  countNote();
  $('#dNote').showModal();
  (n ? f.txt : f.ttl).focus();
}

$('#nTxt').addEventListener('input', countNote);
$('#nSearch').addEventListener('input', renderNotes);

$('#fNote').onsubmit = e => {
  e.preventDefault();
  const f = e.target, id = f.dataset.edit, old = id && db.notes.find(x => x.id === id), now = new Date().toISOString();
  const data = { title: f.ttl.value.trim(), date: f.dt.value, text: f.txt.value };
  if (!data.title && !data.text.trim()) return toast('Escreva um título ou um texto');
  if (old) Object.assign(old, data, { updated: now });
  else db.notes.push({ id: uid('nte'), created: now, updated: now, ...data });
  $('#dNote').close();
  save();
  toast('Anotação salva');
};

$('#fCustom').onsubmit = e => {
  e.preventDefault();
  const f = e.target;
  db.custom.push({ id: uid('cst'), name: f.nm.value.trim(), date: f.dt.value, yearly: f.yr.checked });
  f.reset();
  f.yr.checked = true;
  save();
  toast('Data especial adicionada');
};

/* ==========================================================================
   Delegação de Eventos (Clicks, Inputs & Changes)
   ========================================================================== */
document.addEventListener('click', e => {
  // Lightbox de foto
  const lb = e.target.closest('[data-lightbox]');
  if (lb) {
    $('#lightboxImg').src = lb.dataset.lightbox;
    $('#lightbox').hidden = false;
    return;
  }
  if (e.target.id === 'lightbox' || e.target.id === 'lightboxImg') {
    $('#lightbox').hidden = true;
    $('#lightboxImg').src = '';
    return;
  }

  // Tema
  const th = e.target.closest('[data-theme-set]');
  if (th) {
    db.prefs.theme = th.dataset.themeSet;
    save();
    return;
  }

  // Abrir projeto a partir do chip no Diário
  const openPrjChip = e.target.closest('[data-open-project]');
  if (openPrjChip) {
    db.prefs.tab = 'projetos';
    projView = { type: 'folder', projectId: openPrjChip.dataset.openProject, folderPath: [] };
    save();
    return;
  }

  // Academia eventos
  if (e.target.closest('[data-gym-new-group]')) return openGymGroupModal();
  const editGrp = e.target.closest('[data-gym-edit-group]');
  if (editGrp) { e.stopPropagation(); return openGymGroupModal(editGrp.dataset.gymEditGroup); }
  const openGrp = e.target.closest('[data-gym-open-group]');
  if (openGrp) { gymView = { type: 'group', groupId: openGrp.dataset.gymOpenGroup }; return renderAcademia(); }

  const newWrk = e.target.closest('[data-gym-new-workout]');
  if (newWrk) return openGymWorkoutModal(newWrk.dataset.gymNewWorkout);
  const editWrk = e.target.closest('[data-gym-edit-workout]');
  if (editWrk) { e.stopPropagation(); return openGymWorkoutModal(editWrk.dataset.groupId, editWrk.dataset.gymEditWorkout); }
  const openWrk = e.target.closest('[data-gym-open-workout]');
  if (openWrk) { gymView = { type: 'workout', groupId: openWrk.dataset.groupId, workoutId: openWrk.dataset.gymOpenWorkout }; return renderAcademia(); }

  const newEx = e.target.closest('[data-gym-new-ex]');
  if (newEx) return openGymExerciseModal(newEx.dataset.groupId, newEx.dataset.gymNewEx);
  const dupEx = e.target.closest('[data-gym-dup-ex]');
  if (dupEx) {
    const g = db.gym.groups.find(x => x.id === dupEx.dataset.groupId);
    const w = g?.workouts.find(x => x.id === dupEx.dataset.workoutId);
    const ex = w?.exercises.find(x => x.id === dupEx.dataset.gymDupEx);
    if (w && ex) {
      const copy = structuredClone(ex);
      copy.id = uid('ex');
      copy.name = ex.name + ' (cópia)';
      w.exercises.push(copy);
      save();
      toast('Exercício duplicado');
    }
    return;
  }
  const editEx = e.target.closest('[data-gym-edit-ex]');
  if (editEx) return openGymExerciseModal(editEx.dataset.groupId, editEx.dataset.workoutId, editEx.dataset.gymEditEx);

  const setBtn = e.target.closest('[data-gym-set]');
  if (setBtn) return toggleGymSet(setBtn.dataset.exId, gymDate, Number(setBtn.dataset.gymSet));

  const gymNav = e.target.closest('[data-gym-nav]');
  if (gymNav) {
    if (gymNav.dataset.gymNav === 'home') gymView = { type: 'home' };
    else if (gymNav.dataset.gymNav === 'group') gymView = { type: 'group', groupId: gymNav.dataset.groupId };
    return renderAcademia();
  }
  if (e.target.id === 'gymTodayBtn') {
    gymDate = today;
    return renderAcademia();
  }

  // Projetos eventos
  if (e.target.closest('[data-proj-new]')) return openProjectModal();
  const editProj = e.target.closest('[data-proj-edit]');
  if (editProj) { e.stopPropagation(); return openProjectModal(editProj.dataset.projEdit); }
  const openProj = e.target.closest('[data-proj-open]');
  if (openProj) {
    projView = { type: 'folder', projectId: openProj.dataset.projOpen, folderPath: [] };
    return renderProjetos();
  }
  const projFilt = e.target.closest('[data-proj-filter]');
  if (projFilt) {
    projFilter = projFilt.dataset.projFilter;
    return renderProjetos();
  }
  const projNav = e.target.closest('[data-proj-nav]');
  if (projNav) {
    const mode = projNav.dataset.projNav;
    if (mode === 'home') projView = { type: 'home', projectId: null, folderPath: [] };
    else if (mode === 'root') projView.folderPath = [];
    else if (mode === 'depth') projView.folderPath = projView.folderPath.slice(0, Number(projNav.dataset.depth));
    return renderProjetos();
  }
  if (e.target.closest('[data-pf-new]')) return openProjFolderModal();
  const editPf = e.target.closest('[data-pf-edit]');
  if (editPf) { e.stopPropagation(); return openProjFolderModal(editPf.dataset.pfEdit); }
  const openPf = e.target.closest('[data-pf-open]');
  if (openPf) {
    projView.folderPath.push(openPf.dataset.pfOpen);
    return renderProjetos();
  }
  if (e.target.closest('[data-pi-new]')) return openProjItemModal();
  const dupPi = e.target.closest('[data-pi-dup]');
  if (dupPi) {
    const project = db.projTree.find(p => p.id === projView.projectId);
    if (!project) return;
    const { current } = resolveProjectFolder(project, projView.folderPath);
    const it = (current.items || []).find(i => i.id === dupPi.dataset.piDup);
    if (it) {
      current.items.push({
        id: uid('itm'),
        name: it.name + ' (cópia)',
        desc: it.desc || '',
        due: it.due || '',
        done: false
      });
      save();
      toast('Item duplicado');
    }
    return;
  }
  const editPi = e.target.closest('[data-pi-edit]');
  if (editPi) return openProjItemModal(editPi.dataset.piEdit);
  const delPi = e.target.closest('[data-pi-del]');
  if (delPi) {
    const project = db.projTree.find(p => p.id === projView.projectId);
    if (!project) return;
    const { current } = resolveProjectFolder(project, projView.folderPath);
    current.items = (current.items || []).filter(i => i.id !== delPi.dataset.piDel);
    save();
    toast('Item excluído');
    return;
  }
  const togPi = e.target.closest('[data-pi-toggle]');
  if (togPi) {
    const project = db.projTree.find(p => p.id === projView.projectId);
    if (!project) return;
    const { current } = resolveProjectFolder(project, projView.folderPath);
    const it = (current.items || []).find(i => i.id === togPi.dataset.piToggle);
    if (it) it.done = !it.done;
    save();
    return;
  }

  // Dinheiro eventos
  const finNew = e.target.closest('[data-fin-new]');
  if (finNew) return openMoneyTxModal(finNew.dataset.finNew);
  const finDup = e.target.closest('[data-fin-dup]');
  if (finDup) {
    const tx = db.finance.transactions.find(t => t.id === finDup.dataset.finDup);
    if (tx) {
      const copy = structuredClone(tx);
      copy.id = uid('fin');
      copy.title = tx.title + ' (cópia)';
      db.finance.transactions.push(copy);
      syncClosedMonthSnapshot(copy.monthKey);
      save();
      toast('Movimentação duplicada');
    }
    return;
  }
  const finEdit = e.target.closest('[data-fin-edit]');
  if (finEdit) return openMoneyTxModal('out', finEdit.dataset.finEdit);
  const finDel = e.target.closest('[data-fin-del]');
  if (finDel) {
    const tx = db.finance.transactions.find(t => t.id === finDel.dataset.finDel);
    if (!tx) return;
    openConfirm('Excluir movimentação?', `Remover "${tx.title}" (${moneyBR(tx.amountCents)})?`, () => {
      const mKey = tx.monthKey;
      db.finance.transactions = db.finance.transactions.filter(t => t.id !== tx.id);
      syncClosedMonthSnapshot(mKey);
      save();
      toast('Movimentação excluída');
    });
    return;
  }
  const finMonthBtn = e.target.closest('[data-fin-month]');
  if (finMonthBtn) {
    finMonth = shiftMonthKey(finMonth, Number(finMonthBtn.dataset.finMonth));
    return renderDinheiro();
  }
  const finJump = e.target.closest('[data-fin-jump]');
  if (finJump) {
    finMonth = finJump.dataset.finJump;
    return renderDinheiro();
  }
  const finCloseBtn = e.target.closest('[data-fin-close-month]');
  if (finCloseBtn) {
    const ym = finCloseBtn.dataset.finCloseMonth;
    const sum = computeMonthSummary(ym);
    db.finance.closedMonths[ym] = {
      closedAt: db.finance.closedMonths[ym]?.closedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      totalInCents: sum.totalInCents,
      totalOutCents: sum.totalOutCents,
      balanceCents: sum.balanceCents,
      byCategory: sum.byCategoryOut,
      count: sum.txs.length
    };
    save();
    toast(`Mês ${formatMonthLabel(ym)} salvo no histórico`);
    return;
  }
  if (e.target.closest('[data-fin-cats]')) {
    mcEditType = 'out';
    renderMoneyCatManager();
    $('#dMoneyCats').showModal();
    return;
  }
  const mcRename = e.target.closest('[data-mc-rename]');
  if (mcRename) {
    const oldName = mcRename.dataset.mcRename;
    const nextName = (prompt('Novo nome da categoria:', oldName) || '').trim();
    if (!nextName || nextName === oldName) return;
    const list = db.finance.categories[mcEditType];
    const idx = list.indexOf(oldName);
    if (idx !== -1) list[idx] = nextName;
    db.finance.transactions.forEach(t => {
      if (t.type === mcEditType && t.category === oldName) t.category = nextName;
    });
    Object.keys(db.finance.closedMonths).forEach(syncClosedMonthSnapshot);
    renderMoneyCatManager();
    save();
    toast('Categoria renomeada');
    return;
  }
  const mcDel = e.target.closest('[data-mc-del]');
  if (mcDel) {
    const name = mcDel.dataset.mcDel;
    const list = db.finance.categories[mcEditType];
    if (list.length <= 1) return toast('Mantenha ao menos uma categoria');
    openConfirm('Excluir categoria?', `Remover a categoria "${name}"?`, () => {
      db.finance.categories[mcEditType] = list.filter(c => c !== name);
      renderMoneyCatManager();
      save();
      toast('Categoria excluída');
    });
    return;
  }

  // Controles gerais originais
  const t = e.target.closest('[data-tab],[data-nav],[data-d],[data-act],[data-goto],[data-close]');
  if (!t) return;
  const D = t.dataset;

  if (D.close !== undefined) t.closest('dialog').close();
  else if (D.tab) { db.prefs.tab = D.tab; save(); }
  else if (D.nav) { view = new Date(view.getFullYear(), view.getMonth() + (+D.nav), 1); renderCal(); }
  else if (D.goto) { sel = D.goto; view = parse(sel); view.setDate(1); save(); }
  else if (D.act === 'tog') toggleTask(D.k, D.id, D.d);
  else if (D.act === 'dup') dupTask(D.k, D.id, D.d);
  else if (D.act === 'edit') openTask({ k: D.k, id: D.id });
  else if (D.act === 'del') delTask(D.k, D.id);
  else if (D.act === 'new') openTask({ d: sel });
  else if (D.act === 'newrec') openTask({ d: sel, freq: 'daily' });
  else if (D.act === 'newnote') openNote();
  else if (D.act === 'dupnote') {
    const n = db.notes.find(x => x.id === D.id);
    if (n) {
      const now = new Date().toISOString();
      db.notes.push({
        id: uid('nte'),
        title: (n.title || 'Sem título') + ' (cópia)',
        date: n.date,
        text: n.text,
        created: now,
        updated: now
      });
      save();
      toast('Anotação duplicada');
    }
  } else if (D.act === 'editnote') openNote(D.id);
  else if (D.act === 'delnote') {
    openConfirm('Excluir anotação?', 'Deseja excluir esta anotação permanentemente?', () => {
      db.notes = db.notes.filter(n => n.id !== D.id);
      save();
      toast('Anotação excluída');
    });
  } else if (D.act === 'today') {
    sel = today;
    view = parse(today);
    view.setDate(1);
    if (!['diario', 'rotinas'].includes(db.prefs.tab)) db.prefs.tab = 'diario';
    save();
  } else if (D.act === 'dates') $('#dDates').showModal();
  else if (D.act === 'notif') openNotif();
  else if (D.act === 'delc') {
    db.custom = db.custom.filter(c => c.id !== D.id);
    save();
  } else if (D.d) {
    sel = D.d;
    view = parse(sel);
    view.setDate(1);
    if (['academia', 'dinheiro', 'projetos', 'diarios'].includes(db.prefs.tab)) {
      db.prefs.tab = 'diario';
    }
    save();
  }
});

document.addEventListener('input', e => {
  if (e.target.id === 'projSearchInput') {
    projSearch = e.target.value;
    renderProjetos();
  }
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'gymDatePicker') {
    gymDate = t.value || today;
    renderAcademia();
  } else if (t.id === 'finFilterType') {
    finFilters.type = t.value;
    renderDinheiro();
  } else if (t.id === 'finFilterCat') {
    finFilters.category = t.value;
    renderDinheiro();
  } else if (t.id === 'finFilterPay') {
    finFilters.payment = t.value;
    renderDinheiro();
  } else if (t.matches('select.cat') && t.value === '__new') {
    const n = (prompt('Nome da nova categoria:') || '').trim();
    if (n && !db.cats.includes(n)) {
      db.cats.push(n);
      try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {}
    }
    $$('select.cat').forEach(s => s !== t && fillCats(s, s.value));
    fillCats(t, n);
  } else if (t.name === 'fq') {
    syncFreq();
  } else if (t.dataset.act === 'pause') {
    const r = db.rec.find(x => x.id === t.dataset.id);
    if (r) r.active = t.checked;
    save();
  }
});

/* ==========================================================================
   Exportação e Importação JSON (Compatível com backups antigos e novos)
   ========================================================================== */
$('#bExport').onclick = async () => {
  const name = `organizador-${iso(new Date())}.json`;
  const json = JSON.stringify(db, null, 2);
  const file = new File([json], name, { type: 'application/json' });
  const touch = matchMedia('(pointer:coarse)').matches;

  if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Backup do Organizador' });
      toast('Backup exportado');
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Backup baixado');
};

$('#bImport').onclick = () => $('#fImport').click();

$('#fImport').onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const j = JSON.parse(await file.text());
    if (!j || typeof j !== 'object') throw 0;
    openConfirm('Importar backup?', 'Os dados atuais serão substituídos pelos dados deste arquivo.', () => {
      db = migrateData(j);
      gymView = { type: 'home' };
      projView = { type: 'home', projectId: null, folderPath: [] };
      save();
      toast('Backup restaurado com sucesso');
    });
  } catch {
    toast('Arquivo de backup inválido');
  }
  e.target.value = '';
};

/* ==========================================================================
   Lembretes, Notificações & Atalho de Alarme (iOS Shortcuts)
   ========================================================================== */
let swReg = null;
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => {});
}

const nCfg = () => ({
  on: false,
  time: '08:00',
  last: '',
  shortcutName: 'Criar alarme',
  ...(db.prefs.notif || {})
});

function nState() {
  if (!('Notification' in window)) return 'Este navegador não suporta notificações web (mas o botão Atalho iOS funciona normalmente).';
  if (!window.isSecureContext) return 'Notificações web exigem HTTPS ou localhost. O botão de Atalho iOS funciona diretamente.';
  if (Notification.permission === 'denied') return 'Notificações web bloqueadas nas configurações do navegador.';
  if (Notification.permission === 'granted') return 'Notificações permitidas e integração com Atalhos iOS pronta.';
  return 'Permita as notificações ao salvar para receber avisos do dia.';
}

async function showNote(title, body, tag) {
  const opt = { body, tag, icon: 'icon-192.png', badge: 'icon-192.png' };
  try {
    const reg = swReg || (navigator.serviceWorker && await navigator.serviceWorker.getRegistration());
    if (reg) {
      await reg.showNotification(title, opt);
      return true;
    }
    new Notification(title, opt);
    return true;
  } catch {
    return false;
  }
}

function reminderText(now) {
  const d0 = iso(now);
  const pend = items(d0).filter(x => x.notify && !x.done);
  let late = 0;
  for (let i = 1; i <= 7; i++) {
    late += items(iso(addD(now, -i))).filter(x => x.notify && !x.done).length;
  }
  const parts = [];
  if (pend.length) {
    parts.push(`${pend.length} pendente${pend.length > 1 ? 's' : ''} hoje: ` + pend.slice(0, 3).map(x => x.title).join(', ') + (pend.length > 3 ? '…' : ''));
  }
  if (late) parts.push(`${late} atrasada${late > 1 ? 's' : ''} nos últimos 7 dias`);
  return parts.join(' · ');
}

function checkReminder() {
  const c = nCfg();
  if (!c.on || !('Notification' in window) || Notification.permission !== 'granted') return;
  const now = new Date(), hm = pad(now.getHours()) + ':' + pad(now.getMinutes()), d0 = iso(now);
  if (c.last === d0 || hm < c.time) return;
  db.prefs.notif = { ...c, last: d0 };
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {}
  const txt = reminderText(now);
  if (txt) showNote('Organizador pessoal', txt, 'lembrete-' + d0);
}

function openNotif() {
  const f = $('#fNotif'), c = nCfg();
  f.on.checked = c.on;
  f.tm.value = c.time;
  f.scName.value = c.shortcutName || 'Criar alarme';
  $('#nStatus').textContent = nState();
  $('#dNotif').showModal();
}

$('#fNotif').onsubmit = async e => {
  e.preventDefault();
  const f = e.target;
  if (f.on.checked && 'Notification' in window && Notification.permission === 'default') {
    await Notification.requestPermission();
  }
  const granted = 'Notification' in window && Notification.permission === 'granted';
  db.prefs.notif = {
    on: f.on.checked && granted,
    time: f.tm.value || '08:00',
    last: '',
    shortcutName: f.scName.value.trim() || 'Criar alarme'
  };
  toast('Configurações de lembrete salvas');
  $('#dNotif').close();
  save();
  checkReminder();
};

$('#bTestShortcut').onclick = () => {
  const f = $('#fNotif');
  db.prefs.notif.shortcutName = f.scName.value.trim() || 'Criar alarme';
  const tm = f.tm.value || '08:00';
  window.location.href = buildShortcutUrl(tm, 'Teste Organizador Pessoal');
};

$('#bTestNotif').onclick = async () => {
  if (!('Notification' in window)) return toast('Este navegador não suporta notificações web');
  if (Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission !== 'granted') return toast('Permita as notificações para testar');
  const ok = await showNote('Organizador pessoal', reminderText(new Date()) || 'Teste de aviso concluído com sucesso.', 'teste');
  toast(ok ? 'Notificação enviada' : 'Não foi possível enviar');
  $('#nStatus').textContent = nState();
};

setInterval(checkReminder, 30000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkReminder();
});

populateColorSelects();
render();
checkReminder();