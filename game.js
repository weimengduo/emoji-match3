// ============================================================
// Emoji Match-3 游戏逻辑 v4.0
// v4 核心改动：
//   1. 彻底修复 gravityDrop bug：用行号索引比较，不用对象引用
//      => 绝大多数格子完全静止，只有受影响列的受影响行才动
//   2. 特殊方块扩展到 4 种（💣炸弹/🌈彩虹/⚡闪电/🔮魔法球）
//   3. 特殊方块出现由"消除次数计数器"驱动，每5-10次必出一个
// ============================================================

const GRID_SIZE = 8;
const MIN_MATCH = 3;

// ============================================================
// Emoji 池 + 名称映射
// ============================================================
const EMOJI_NAMES = {
  '🍎':'apple','🍌':'banana','🍇':'grapes','🍓':'strawberry',
  '🍑':'peach','🍍':'pineapple','🥝':'kiwi','🍒':'cherries',
  '🍉':'watermelon','🍊':'orange','🍋':'lemon','🥭':'mango',
  '🍐':'pear','🫐':'blueberries','🥑':'avocado','🌽':'corn',
  '🥕':'carrot','🍕':'pizza','🍔':'hamburger','🌮':'taco',
  '🍜':'noodles','🍣':'sushi','🍩':'doughnut','🧁':'cupcake',
  '🍦':'ice cream','🍫':'chocolate','🧃':'juice box','🥤':'drink',
  '☕':'coffee','🍵':'tea',
  '🐶':'dog','🐱':'cat','🐭':'mouse','🐹':'hamster',
  '🐰':'rabbit','🦊':'fox','🐻':'bear','🐼':'panda',
  '🐨':'koala','🐯':'tiger','🦁':'lion','🐮':'cow',
  '🐷':'pig','🐸':'frog','🐵':'monkey','🐔':'chicken',
  '🐧':'penguin','🦆':'duck','🦉':'owl','🐺':'wolf',
  '🐴':'horse','🦄':'unicorn','🦋':'butterfly','🐌':'snail',
  '🐢':'turtle','🐍':'snake','🐙':'octopus','🦀':'crab',
  '🐬':'dolphin','🦈':'shark','🐘':'elephant','🦒':'giraffe',
  '🦓':'zebra','🦘':'kangaroo','🦔':'hedgehog','🦝':'raccoon',
  '💉':'syringe','💊':'pill','🩸':'drop of blood',
  '🩹':'bandage','🩺':'stethoscope','🩻':'x-ray',
  '🩼':'crutch','🏥':'hospital','🚑':'ambulance',
  '🧬':'dna','🦠':'microbe','🧫':'petri dish',
  '🧪':'test tube','🔬':'microscope',
  // 特殊方块
  '💣':'bomb','🌈':'rainbow','⚡':'lightning','🔮':'magic ball'
};

const EMOJI_POOL = {
  food: [
    '🍎','🍌','🍇','🍓','🍑','🍍','🥝','🍒',
    '🍉','🍊','🍋','🥭','🍐','🫐','🥑','🌽',
    '🥕','🍕','🍔','🌮','🍜','🍣','🍩','🧁',
    '🍦','🍫','🧃','🥤','☕','🍵'
  ],
  animals: [
    '🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼',
    '🐨','🐯','🦁','🐮','🐷','🐸','🐵','🐔',
    '🐧','🦆','🦉','🐺','🐴','🦄','🦋','🐌',
    '🐢','🐍','🐙','🦀','🐬','🦈','🐘','🦒',
    '🦓','🦘','🦔','🦝'
  ],
  medical: [
    '💉','💊','🩸','🩹','🩺','🩻','🩼','🏥',
    '🚑','🧬','🦠','🧫','🧪','🔬'
  ]
};

// ============================================================
// 特殊方块类型
// ============================================================
const SPECIAL = {
  BOMB:      'bomb',      // 💣 爆炸3×3 + 画面抖动
  RAINBOW:   'rainbow',   // 🌈 消除整行
  LIGHTNING: 'lightning', // ⚡ 消除整列（竖向闪电）
  MAGIC:     'magic'      // 🔮 随机变换周围8格emoji（不消除，制造新匹配机会）
};

// ============================================================
// 游戏状态
// ============================================================
let grid = [];
let score = 0;
let level = 1;
let selectedCell = null;
let isProcessing = false;
let targetEmoji = '';
let targetCount = 0;
let collectedCount = 0;
let combo = 0;
let comboTimer = null;
let currentEmojis = [];

// 特殊方块出现计数器：每 matchTrigger 次消除后必出一个特殊方块
let matchCount = 0;              // 已消除次数
let nextSpecialThreshold = 0;   // 下次出现特殊方块所需消除次数
let specialReady = false;       // 标记：下一轮填充时是否生成特殊方块

function resetSpecialThreshold() {
  nextSpecialThreshold = matchCount + 3 + Math.floor(Math.random() * 4); // 3~6次后
}

// 标记下一轮应生成特殊方块
function scheduleSpecialSpawn() {
  specialReady = true;
}

// ============================================================
// Web Audio 音效
// ============================================================
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;

function getAudioCtx() {
  if (!audioCtx) {
    try { audioCtx = new AudioCtx(); } catch(e) { return null; }
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function playTone(freq, type, duration, volume = 0.3, delay = 0) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);
  gain.gain.setValueAtTime(volume, ctx.currentTime + delay);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + duration);
  osc.start(ctx.currentTime + delay);
  osc.stop(ctx.currentTime + delay + duration + 0.05);
}

const SFX = {
  select()    { playTone(600, 'sine', 0.08, 0.25); },
  invalid()   { playTone(180, 'sawtooth', 0.15, 0.2); playTone(150, 'sawtooth', 0.15, 0.15, 0.1); },
  swap()      { playTone(520, 'sine', 0.1, 0.3); playTone(780, 'sine', 0.1, 0.3, 0.08); },
  match(n)    {
    const b = 400 + n * 20;
    playTone(b, 'square', 0.08, 0.35);
    playTone(b * 1.5, 'sine', 0.12, 0.3, 0.05);
    playTone(b * 2, 'sine', 0.08, 0.2, 0.12);
  },
  fall()      { for (let i = 0; i < 3; i++) playTone(300 + i*80, 'triangle', 0.06, 0.15, i*0.06); },
  combo(n)    { [523,659,784,1047].slice(0, Math.min(n,4)).forEach((f,i) => playTone(f,'sine',0.12,0.35,i*0.07)); },
  levelUp()   { [523,659,784,1047,1319].forEach((f,i) => playTone(f,'sine',0.18,0.4,i*0.1)); },
  shuffle()   { for (let i = 0; i < 6; i++) playTone(200+Math.random()*400,'sawtooth',0.07,0.2,i*0.04); },
  bomb()      {
    playTone(80, 'sawtooth', 0.4, 0.5);
    playTone(120, 'square', 0.3, 0.4, 0.05);
    playTone(200, 'sine', 0.2, 0.3, 0.1);
    for (let i = 0; i < 5; i++) playTone(50+Math.random()*300, 'sawtooth', 0.15, 0.3, i*0.05);
  },
  rainbow()   { [261,329,392,523,659,784,1047].forEach((f,i) => playTone(f,'sine',0.15,0.35,i*0.06)); },
  lightning() {
    playTone(1200, 'sawtooth', 0.05, 0.4);
    playTone(600, 'square', 0.15, 0.35, 0.03);
    playTone(300, 'sawtooth', 0.25, 0.3, 0.08);
    playTone(150, 'triangle', 0.3, 0.2, 0.15);
  },
  magic()     {
    for (let i = 0; i < 8; i++) {
      playTone(400 + Math.random()*600, 'sine', 0.1, 0.2, i*0.05);
    }
  }
};

// ============================================================
// Web Speech API 朗读
// ============================================================
function speakEmoji(emoji) {
  const name = EMOJI_NAMES[emoji];
  if (!name || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const utt = new SpeechSynthesisUtterance(name);
  utt.lang = 'en-US';
  utt.rate = 0.95;
  utt.pitch = 1.1;
  utt.volume = 0.9;
  window.speechSynthesis.speak(utt);
}

// ============================================================
// 初始化
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  initGrid();
});

function startGame() {
  getAudioCtx();
  document.getElementById('start-overlay').classList.add('hidden');
  resetGame();
}

function resetGame() {
  score = 0; level = 1; combo = 0; matchCount = 0;
  resetSpecialThreshold();
  initLevel();
}

function initLevel() {
  // 减少emoji种类：6~8种，更容易发现匹配
  const poolSize = Math.min(6 + Math.floor((level-1)/2), 8);
  currentEmojis = selectRandomEmojis(poolSize);
  targetEmoji = currentEmojis[Math.floor(Math.random() * currentEmojis.length)];
  targetCount = 12 + (level-1) * 5;
  collectedCount = 0;
  // 初始就给一个特殊方块机会
  specialReady = true;
  updateUI();
  buildGrid();
  ensureNoInitialMatches();
  checkDeadlock();
}

// ============================================================
// Emoji 选择
// ============================================================
function selectRandomEmojis(count) {
  const foodS   = shuffle([...EMOJI_POOL.food]).slice(0, Math.floor(count*0.45));
  const animalS = shuffle([...EMOJI_POOL.animals]).slice(0, Math.floor(count*0.45));
  const medS    = shuffle([...EMOJI_POOL.medical]).slice(0, Math.floor(count*0.15)+1);
  const combined = [...new Set(['🩸', ...foodS, ...animalS, ...medS])];
  return shuffle(combined).slice(0, count);
}

function shuffle(arr) {
  for (let i = arr.length-1; i > 0; i--) {
    const j = Math.floor(Math.random()*(i+1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function randomEmoji() {
  return currentEmojis[Math.floor(Math.random() * currentEmojis.length)];
}

// ============================================================
// 构建网格（只在关卡开始时调用一次）
// ============================================================
function buildGrid() {
  const gridEl = document.getElementById('game-grid');
  gridEl.innerHTML = '';
  grid = [];

  for (let r = 0; r < GRID_SIZE; r++) {
    grid[r] = [];
    for (let c = 0; c < GRID_SIZE; c++) {
      const emoji = randomEmoji();
      const el = document.createElement('div');
      el.className = 'cell';
      el.dataset.row = r;
      el.dataset.col = c;
      el.textContent = emoji;
      el.addEventListener('touchstart', onTouchStart, { passive: false });
      el.addEventListener('click', onClick);
      gridEl.appendChild(el);
      grid[r][c] = { emoji, special: null, el };
    }
  }
}

// ============================================================
// 特殊方块出现逻辑
// 由 matchCount vs nextSpecialThreshold 决定，每5~10次消除后必出一次
// ============================================================
function shouldSpawnSpecial() {
  return matchCount >= nextSpecialThreshold;
}

function pickRandomSpecial() {
  const types = [SPECIAL.BOMB, SPECIAL.RAINBOW, SPECIAL.LIGHTNING, SPECIAL.MAGIC];
  return types[Math.floor(Math.random() * types.length)];
}

function emojiForSpecial(special) {
  if (special === SPECIAL.BOMB)      return '💣';
  if (special === SPECIAL.RAINBOW)   return '🌈';
  if (special === SPECIAL.LIGHTNING) return '⚡';
  if (special === SPECIAL.MAGIC)     return '🔮';
  return null;
}

// 填充新 emoji 时调用，根据计数器决定是否生成特殊方块
// isFirstSpecialSlot：此列第一个新格子，用来触发"必出"
function pickNewCellContent(isFirstSpecialSlot) {
  if (isFirstSpecialSlot && specialReady) {
    specialReady = false;
    const sp = pickRandomSpecial();
    return { emoji: emojiForSpecial(sp), special: sp };
  }
  return { emoji: randomEmoji(), special: null };
}

// 每次消除链结束后调用：增加计数，判断下轮阈值
function onMatchEnd() {
  matchCount++;
  if (matchCount >= nextSpecialThreshold) {
    scheduleSpecialSpawn();
    resetSpecialThreshold();
  }
}

// ============================================================
// 原地更新单元格（只改内容+class，不替换 DOM 节点）
// ============================================================
function setCellContent(r, c, emoji, special) {
  const cell = grid[r][c];
  cell.emoji = emoji;
  cell.special = special || null;
  cell.el.textContent = emoji;
  cell.el.classList.remove('special-bomb','special-rainbow','special-lightning','special-magic','matched','hint','selected');
  if (special === SPECIAL.BOMB)      cell.el.classList.add('special-bomb');
  if (special === SPECIAL.RAINBOW)   cell.el.classList.add('special-rainbow');
  if (special === SPECIAL.LIGHTNING) cell.el.classList.add('special-lightning');
  if (special === SPECIAL.MAGIC)     cell.el.classList.add('special-magic');
}

// ============================================================
// 初始化无匹配（直接修改数据，然后同步文字，不重建 DOM）
// ============================================================
function ensureNoInitialMatches() {
  let attempts = 0;
  while (findMatches().length > 0 && attempts < 100) {
    for (let r = 0; r < GRID_SIZE; r++)
      for (let c = 0; c < GRID_SIZE; c++)
        grid[r][c].emoji = randomEmoji();
    attempts++;
  }
  for (let r = 0; r < GRID_SIZE; r++)
    for (let c = 0; c < GRID_SIZE; c++)
      grid[r][c].el.textContent = grid[r][c].emoji;
}

// ============================================================
// 触摸 / 点击
// ============================================================
function onTouchStart(e) {
  e.preventDefault();
  handleSelect(
    parseInt(e.currentTarget.dataset.row),
    parseInt(e.currentTarget.dataset.col)
  );
}
function onClick(e) {
  handleSelect(
    parseInt(e.currentTarget.dataset.row),
    parseInt(e.currentTarget.dataset.col)
  );
}

function handleSelect(r, c) {
  if (isProcessing) return;
  getAudioCtx();

  const cell = grid[r][c];
  speakEmoji(cell.emoji);

  // ── 特殊方块直接触发 ──────────────────────────────
  if (cell.special) {
    if (selectedCell) {
      grid[selectedCell.r][selectedCell.c].el.classList.remove('selected');
      selectedCell = null;
    }
    if (cell.special === SPECIAL.BOMB)      { triggerBomb(r, c); return; }
    if (cell.special === SPECIAL.RAINBOW)   { triggerRainbow(r); return; }
    if (cell.special === SPECIAL.LIGHTNING) { triggerLightning(c); return; }
    if (cell.special === SPECIAL.MAGIC)     { triggerMagic(r, c); return; }
  }

  // ── 普通选择逻辑 ──────────────────────────────────
  if (!selectedCell) {
    selectedCell = { r, c };
    cell.el.classList.add('selected');
    SFX.select();
    return;
  }

  const { r: pr, c: pc } = selectedCell;
  grid[pr][pc].el.classList.remove('selected');

  if (pr === r && pc === c) {
    selectedCell = null;
    return;
  }

  const isAdjacent = (Math.abs(r-pr) + Math.abs(c-pc)) === 1;
  if (isAdjacent) {
    selectedCell = null;
    trySwap(pr, pc, r, c);
  } else {
    selectedCell = { r, c };
    cell.el.classList.add('selected');
    SFX.select();
  }
}

// ============================================================
// 交换逻辑
// ============================================================
async function trySwap(r1, c1, r2, c2) {
  isProcessing = true;
  await animateSwap(r1, c1, r2, c2);
  doSwap(r1, c1, r2, c2);

  const matches = findMatches();
  if (matches.length > 0) {
    SFX.swap();
    await processMatches(matches);
  } else {
    SFX.invalid();
    await animateSwap(r1, c1, r2, c2);
    doSwap(r1, c1, r2, c2);
    isProcessing = false;
  }
}

function doSwap(r1, c1, r2, c2) {
  const a = grid[r1][c1];
  const b = grid[r2][c2];
  const tmpE = a.emoji, tmpS = a.special;
  a.emoji = b.emoji; a.special = b.special;
  b.emoji = tmpE;    b.special = tmpS;
  setCellContent(r1, c1, a.emoji, a.special);
  setCellContent(r2, c2, b.emoji, b.special);
}

async function animateSwap(r1, c1, r2, c2) {
  const el1 = grid[r1][c1].el;
  const el2 = grid[r2][c2].el;
  const rect1 = el1.getBoundingClientRect();
  const rect2 = el2.getBoundingClientRect();
  const dx = rect2.left - rect1.left;
  const dy = rect2.top  - rect1.top;
  el1.style.transition = 'transform 0.15s ease';
  el2.style.transition = 'transform 0.15s ease';
  el1.style.transform  = `translate(${dx}px,${dy}px)`;
  el2.style.transform  = `translate(${-dx}px,${-dy}px)`;
  await wait(160);
  el1.style.transition = el2.style.transition = '';
  el1.style.transform  = el2.style.transform  = '';
}

// ============================================================
// 查找匹配（跳过特殊方块）
// ============================================================
function findMatches() {
  const matched = new Set();

  for (let r = 0; r < GRID_SIZE; r++) {
    let s = 0;
    while (s < GRID_SIZE) {
      const cell = grid[r][s];
      if (!cell.emoji || cell.special) { s++; continue; }
      let e = s+1;
      while (e < GRID_SIZE && grid[r][e].emoji === cell.emoji && !grid[r][e].special) e++;
      if (e-s >= MIN_MATCH) for (let c=s;c<e;c++) matched.add(`${r},${c}`);
      s = e;
    }
  }
  for (let c = 0; c < GRID_SIZE; c++) {
    let s = 0;
    while (s < GRID_SIZE) {
      const cell = grid[s][c];
      if (!cell.emoji || cell.special) { s++; continue; }
      let e = s+1;
      while (e < GRID_SIZE && grid[e][c].emoji === cell.emoji && !grid[e][c].special) e++;
      if (e-s >= MIN_MATCH) for (let r=s;r<e;r++) matched.add(`${r},${c}`);
      s = e;
    }
  }

  return [...matched].map(k => {
    const [r, c] = k.split(',').map(Number);
    return { r, c, emoji: grid[r][c].emoji };
  });
}

// ============================================================
// 处理匹配
// ============================================================
async function processMatches(matches) {
  const basePoints = matches.length * 10;
  combo++;
  const multiplier = combo > 1 ? combo : 1;
  score += basePoints * multiplier;

  for (const m of matches)
    if (m.emoji === targetEmoji) collectedCount++;

  SFX.match(matches.length);
  if (combo > 1) { SFX.combo(combo); showCombo(); }
  clearTimeout(comboTimer);
  comboTimer = setTimeout(() => { combo = 0; }, 1800);

  showScorePopup(matches[0].r, matches[0].c, `+${basePoints * multiplier}`);

  for (const m of matches) {
    grid[m.r][m.c].el.classList.add('matched');
    grid[m.r][m.c].emoji = null;
    grid[m.r][m.c].special = null;
  }
  await wait(380);

  updateUI();

  const affectedCols = [...new Set(matches.map(m => m.c))];
  await gravityDrop(affectedCols);

  const newMatches = findMatches();
  if (newMatches.length > 0) {
    await wait(150);
    await processMatches(newMatches);
  } else {
    onMatchEnd();
    isProcessing = false;
    combo = 0;
    if (collectedCount >= targetCount) {
      SFX.levelUp();
      setTimeout(showLevelComplete, 500);
      return;
    }
    await checkDeadlock();
  }
}

// ============================================================
// 💣 炸弹：3×3 范围消除 + 画面抖动
// ============================================================
async function triggerBomb(r, c) {
  if (isProcessing) return;
  isProcessing = true;

  SFX.bomb();
  const gridEl = document.getElementById('game-grid');
  gridEl.classList.add('shake');
  setTimeout(() => gridEl.classList.remove('shake'), 500);

  const targets = [];
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      const nr = r+dr, nc = c+dc;
      if (nr >= 0 && nr < GRID_SIZE && nc >= 0 && nc < GRID_SIZE)
        targets.push({ r: nr, c: nc, emoji: grid[nr][nc].emoji });
    }

  for (const t of targets) grid[t.r][t.c].el.classList.add('bomb-explode');
  await wait(400);

  let pts = 0;
  for (const t of targets) {
    if (t.emoji === targetEmoji) collectedCount++;
    pts += 15;
    grid[t.r][t.c].emoji = null;
    grid[t.r][t.c].special = null;
    grid[t.r][t.c].el.classList.remove('bomb-explode');
    grid[t.r][t.c].el.classList.add('matched');
  }
  score += pts;
  showScorePopup(r, c, `💥+${pts}`);
  await wait(200);
  updateUI();

  const affectedCols = [...new Set(targets.map(t => t.c))];
  await gravityDrop(affectedCols);
  onMatchEnd();
  await postSpecialFinish();
}

// ============================================================
// 🌈 彩虹：消除整行
// ============================================================
async function triggerRainbow(row) {
  if (isProcessing) return;
  isProcessing = true;

  SFX.rainbow();
  const targets = [];
  for (let c = 0; c < GRID_SIZE; c++) {
    targets.push({ r: row, c, emoji: grid[row][c].emoji });
    grid[row][c].el.classList.add('rainbow-clear');
  }
  await wait(500);

  let pts = 0;
  for (const t of targets) {
    if (t.emoji === targetEmoji) collectedCount++;
    pts += 10;
    grid[t.r][t.c].emoji = null;
    grid[t.r][t.c].special = null;
    grid[t.r][t.c].el.classList.remove('rainbow-clear');
    grid[t.r][t.c].el.classList.add('matched');
  }
  score += pts;
  showScorePopup(row, 0, `🌈+${pts}`);
  await wait(200);
  updateUI();

  await gravityDrop(Array.from({ length: GRID_SIZE }, (_, i) => i));
  onMatchEnd();
  await postSpecialFinish();
}

// ============================================================
// ⚡ 闪电：消除整列
// ============================================================
async function triggerLightning(col) {
  if (isProcessing) return;
  isProcessing = true;

  SFX.lightning();

  const targets = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    targets.push({ r, c: col, emoji: grid[r][col].emoji });
    grid[r][col].el.classList.add('lightning-clear');
  }
  await wait(400);

  let pts = 0;
  for (const t of targets) {
    if (t.emoji === targetEmoji) collectedCount++;
    pts += 10;
    grid[t.r][t.c].emoji = null;
    grid[t.r][t.c].special = null;
    grid[t.r][t.c].el.classList.remove('lightning-clear');
    grid[t.r][t.c].el.classList.add('matched');
  }
  score += pts;
  showScorePopup(0, col, `⚡+${pts}`);
  await wait(200);
  updateUI();

  await gravityDrop([col]);
  onMatchEnd();
  await postSpecialFinish();
}

// ============================================================
// 🔮 魔法球：随机变换周围8格 emoji（制造新匹配机会）
// ============================================================
async function triggerMagic(r, c) {
  if (isProcessing) return;
  isProcessing = true;

  SFX.magic();

  // 先让魔法球和周围格子闪烁
  const neighbors = [];
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = r+dr, nc = c+dc;
      if (nr >= 0 && nr < GRID_SIZE && nc >= 0 && nc < GRID_SIZE)
        neighbors.push({ r: nr, c: nc });
    }

  // 魔法球消除
  grid[r][c].el.classList.add('magic-burst');
  for (const n of neighbors) grid[n.r][n.c].el.classList.add('magic-target');
  await wait(300);

  // 将周围8格随机变换为当前 emoji 池中的随机 emoji
  // 策略：选一种随机 emoji，把邻居全变成它（大概率制造3连）
  const luckyEmoji = randomEmoji();
  for (const n of neighbors) {
    grid[n.r][n.c].el.classList.remove('magic-target');
    setCellContent(n.r, n.c, luckyEmoji, null);
    // 小延迟，变换有波纹感
    grid[n.r][n.c].el.style.transform = 'scale(1.3)';
    setTimeout(() => { grid[n.r][n.c].el.style.transform = ''; }, 200);
  }

  // 消除魔法球本身
  grid[r][c].emoji = null;
  grid[r][c].special = null;
  grid[r][c].el.classList.remove('magic-burst');
  grid[r][c].el.classList.add('matched');

  score += 5;
  showScorePopup(r, c, `🔮 魔法!`);
  await wait(300);
  updateUI();

  // 触发重力（只有魔法球那一列）
  await gravityDrop([c]);

  await wait(200);
  // 检查变换后是否产生新匹配
  const newMatches = findMatches();
  if (newMatches.length > 0) {
    await processMatches(newMatches);
  } else {
    onMatchEnd();
    isProcessing = false;
    await checkDeadlock();
  }
}

// 特殊方块触发后的公共收尾
async function postSpecialFinish() {
  onMatchEnd(); // 特殊方块触发也算一次"消除"
  const newMatches = findMatches();
  if (newMatches.length > 0) {
    await wait(150);
    await processMatches(newMatches);
  } else {
    isProcessing = false;
    if (collectedCount >= targetCount) {
      SFX.levelUp();
      setTimeout(showLevelComplete, 500);
      return;
    }
    await checkDeadlock();
  }
}

// ============================================================
// 重力下落 —— 彻底修复版
// 核心：用"行号"而非"对象引用"来判断一个格子是否真的移动了
// 只有受影响列才做任何操作，其余列的 DOM 完全不碰
// ============================================================
async function gravityDrop(affectedCols) {
  const cellH = grid[0][0].el.getBoundingClientRect().height + 4;
  const fallPromises = [];

  // 是否此轮应生成一个特殊方块（每轮最多一个）
  let specialSpawned = false;

  for (const c of affectedCols) {
    // 1. 收集此列仍有内容的行（保留原始行号）
    const alive = []; // { origRow, emoji, special }
    for (let r = 0; r < GRID_SIZE; r++) {
      if (grid[r][c].emoji !== null) {
        alive.push({ origRow: r, emoji: grid[r][c].emoji, special: grid[r][c].special });
      }
    }

    const newCount = GRID_SIZE - alive.length;
    if (newCount === 0) continue; // 这列根本没消除，跳过

    // 2. 生成新填充内容
    const newItems = [];
    for (let i = 0; i < newCount; i++) {
      if (!specialSpawned && shouldSpawnSpecial()) {
        const sp = pickRandomSpecial();
        newItems.push({ emoji: emojiForSpecial(sp), special: sp, origRow: -1 });
        specialSpawned = true;
      } else {
        newItems.push({ emoji: randomEmoji(), special: null, origRow: -1 });
      }
    }

    // 3. 新的列排布：新格子在上（origRow=-1），旧格子在下
    const newCol = [...newItems, ...alive]; // newCol[r] 对应目标行 r

    // 4. 逐行处理：只有内容真的变了的行才做动画
    for (let r = 0; r < GRID_SIZE; r++) {
      const item = newCol[r];
      const prev = grid[r][c];

      // ── 判断是否需要更新 ──────────────────────────────────
      // 如果该行内容和原来完全一样（同一个对象，origRow === r），则绝对不动
      if (item.origRow === r) {
        // 这格没有移动，确保清除 matched 样式
        prev.el.classList.remove('matched');
        continue;
      }

      // ── 内容有变化，更新数据并做动画 ─────────────────────
      const el = prev.el;

      // 先移除 matched 样式（这格要重新显示内容）
      el.classList.remove('matched');

      if (item.origRow >= 0 && item.origRow !== r) {
        // 旧内容从 origRow 行下落到 r 行
        // 注意：此时 grid[r][c] 还保留着 origRow 行的旧内容（因为消除时只设了 emoji=null，DOM还在）
        // 我们只需要做位移动画，不需要更新内容！
        const dist = (r - item.origRow) * cellH;
        // 先把视觉位置设到原来那行（向上偏移）
        el.style.transform = `translateY(${-dist}px)`;
        el.style.opacity = '1';
        // 只更新数据模型，不动 DOM 内容
        grid[r][c].emoji = item.emoji;
        grid[r][c].special = item.special;
        // reflow 强制生效
        void el.offsetHeight;
        // 动画落下
        const dur = 0.12 + Math.abs(r - item.origRow) * 0.04;
        el.style.transition = `transform ${dur}s cubic-bezier(0.4,0,0.6,1)`;
        el.style.transform = 'translateY(0)';
        fallPromises.push(new Promise(res => {
          el.addEventListener('transitionend', () => {
            el.style.transition = '';
            el.style.transform  = '';
            res();
          }, { once: true });
        }));
      } else {
        // 新内容从顶部飞入（origRow === -1）
        setCellContent(r, c, item.emoji, item.special);
        el.style.transform = `translateY(${-(r + 1) * cellH}px)`;
        el.style.opacity = '0';
        void el.offsetHeight;
        const dur = 0.18 + r * 0.03;
        el.style.transition = `transform ${dur}s cubic-bezier(0.4,0,0.6,1), opacity 0.15s ease`;
        el.style.transform = 'translateY(0)';
        el.style.opacity = '1';
        fallPromises.push(new Promise(res => {
          el.addEventListener('transitionend', () => {
            el.style.transition = '';
            el.style.transform  = '';
            el.style.opacity    = '';
            res();
          }, { once: true });
        }));
      }
    }
  }

  await Promise.race([Promise.all(fallPromises), wait(700)]);
  SFX.fall();
  await wait(60);
}

// ============================================================
// 死局检测 & 自动洗牌
// ============================================================
async function checkDeadlock() {
  if (findPossibleMove()) return;

  showNotice('没有可消除的！自动洗牌中…');
  SFX.shuffle();
  await wait(600);

  let attempt = 0;
  do {
    for (let r = 0; r < GRID_SIZE; r++)
      for (let c = 0; c < GRID_SIZE; c++) {
        grid[r][c].emoji = randomEmoji();
        grid[r][c].special = null;
      }
    attempt++;
  } while ((findMatches().length > 0 || !findPossibleMove()) && attempt < 200);

  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const el = grid[r][c].el;
      el.textContent = grid[r][c].emoji;
      el.classList.remove('special-bomb','special-rainbow','special-lightning','special-magic');
      el.style.opacity = '0';
      el.style.transform = 'scale(0.5)';
    }
  }
  await wait(20);
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const el = grid[r][c].el;
      const delay = (r*GRID_SIZE + c) % 8 * 20;
      setTimeout(() => {
        el.style.transition = 'opacity 0.2s, transform 0.2s';
        el.style.opacity = '1';
        el.style.transform = 'scale(1)';
        setTimeout(() => { el.style.transition = el.style.opacity = el.style.transform = ''; }, 250);
      }, delay);
    }
  }
  await wait(400);
}

// ============================================================
// 查找可用移动
// ============================================================
function findPossibleMove() {
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (c < GRID_SIZE-1) {
        doSwapData(r,c,r,c+1);
        const ok = findMatches().length > 0;
        doSwapData(r,c,r,c+1);
        if (ok) return { r1:r,c1:c,r2:r,c2:c+1 };
      }
      if (r < GRID_SIZE-1) {
        doSwapData(r,c,r+1,c);
        const ok = findMatches().length > 0;
        doSwapData(r,c,r+1,c);
        if (ok) return { r1:r,c1:c,r2:r+1,c2:c };
      }
    }
  }
  return null;
}

function doSwapData(r1,c1,r2,c2) {
  const a = grid[r1][c1], b = grid[r2][c2];
  const tmpE = a.emoji, tmpS = a.special;
  a.emoji = b.emoji; a.special = b.special;
  b.emoji = tmpE;    b.special = tmpS;
}

// ============================================================
// 提示
// ============================================================
function showHint() {
  if (isProcessing) return;
  document.querySelectorAll('.cell.hint').forEach(el => el.classList.remove('hint'));
  const move = findPossibleMove();
  if (!move) return;
  grid[move.r1][move.c1].el.classList.add('hint');
  grid[move.r2][move.c2].el.classList.add('hint');
  SFX.select();
  setTimeout(() => {
    grid[move.r1][move.c1].el.classList.remove('hint');
    grid[move.r2][move.c2].el.classList.remove('hint');
  }, 2500);
}

// ============================================================
// UI 更新
// ============================================================
function updateUI() {
  document.getElementById('score').textContent = score;
  document.getElementById('level').textContent = level;
  document.getElementById('target-emoji').textContent = targetEmoji;
  document.getElementById('target-count').textContent = Math.max(0, targetCount - collectedCount);
  const pct = Math.min(100, (collectedCount / targetCount) * 100);
  document.getElementById('progress-fill').style.width = `${pct}%`;
}

function showScorePopup(r, c, text) {
  const cell = grid[r] && grid[r][c];
  if (!cell) return;
  const rect = cell.el.getBoundingClientRect();
  const popup = document.createElement('div');
  popup.className = 'score-popup';
  popup.textContent = text;
  popup.style.left = `${rect.left + rect.width/2}px`;
  popup.style.top  = `${rect.top}px`;
  document.body.appendChild(popup);
  setTimeout(() => popup.remove(), 900);
}

function showCombo() {
  const el = document.getElementById('combo-display');
  el.textContent = `${combo}x 连击!`;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
}

function showNotice(msg) {
  const el = document.getElementById('notice-display');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2000);
}

function showLevelComplete() {
  document.getElementById('level-message').textContent = `第 ${level} 关完成！得分: ${score}`;
  document.getElementById('level-overlay').classList.remove('hidden');
}

function nextLevel() {
  document.getElementById('level-overlay').classList.add('hidden');
  level++;
  initLevel();
}

// ============================================================
// 工具
// ============================================================
function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

document.addEventListener('touchmove', e => {
  if (e.target.closest('#game-grid')) e.preventDefault();
}, { passive: false });

['gesturestart','gesturechange','gestureend'].forEach(ev => {
  document.addEventListener(ev, e => e.preventDefault());
});
