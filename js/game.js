import { judge, poolFor, tokenize, MODES } from "./hearing.js?v=5";

const MIN_MS = 3000;
const MAX_MS = 8000;
const STEP_MS = 1000;
const AUTO_NEXT_MS = 8000;
const MIC_KEY = "mamut-mic";
const SINK_KEY = "mamut-speaker";
const LOG_KEY = "mamut-hear-log";
const MODE_KEY = "mamut-mode";
const TIME_KEY = "mamut-time";
const WORD_KEY = "mamut-word-len";
const MODE_LABEL = {
  numbers: "Números",
  letters: "Letras",
  mixed: "Letras y números",
  syllables: "Sílabas",
  syllables3: "Sílabas largas",
  words: "Palabras",
};

const world = byId("world");
const party = byId("party");
const mammoth = byId("mammoth");
const live = byId("live");

const screens = {
  title: byId("screen-title"),
  count: byId("screen-count"),
  photo: byId("screen-photo"),
  end: byId("screen-end"),
  sound: byId("screen-sound"),
};

const ui = {
  play: byId("play-btn"),
  mode: byId("mode-btn"),
  counts: byId("counts"),
  endTitle: byId("end-title"),
  endLevel: byId("end-level"),
  endNext: byId("end-next"),
  change: byId("change"),
  fileHint: byId("file-hint"),
  hud: byId("hud"),
  banners: byId("banners"),
  timer: byId("timer"),
  timeSand: byId("time-sand"),
  big: byId("big-glyph"),
  ribbon: byId("ribbon"),
  hearts: byId("hearts"),
  trailFill: byId("trail-fill"),
  trailYou: byId("trail-you"),
  nextSand: byId("next-sand"),
  micNote: byId("mic-note"),
  hearLog: byId("hear-log"),
  mic: byId("mic-select"),
  speaker: byId("speaker-select"),
  soundNote: byId("sound-note"),
  micTest: byId("sound-mic-test"),
  speakerTest: byId("sound-speaker-test"),
  hearLogBtn: byId("hear-log-btn"),
  soundClose: byId("sound-close"),
  photoTitle: byId("photo-title"),
  photoHint: byId("photo-hint"),
  photoNote: byId("photo-note"),
  cam: byId("cam"),
  shot: byId("shot"),
  snap: byId("snap"),
  photoOk: byId("photo-ok"),
  photoAgain: byId("photo-again"),
  photoSkip: byId("photo-skip"),
  photoBack: byId("photo-back"),
  photoConfirm: document.querySelector(".photo-confirm"),
};

let mode = "mixed";
let maxLetters = 3;
let roundMs = 6000;
let caveSteps = 5;
let startLives = 3;
let pool = poolFor("mixed", 3);
let roundHits = 0;
let roundMisses = 0;
let autoNextTimer = 0;
let autoNextTick = 0;
let players = [];
let pendingCount = 0;
let photoIndex = 0;
let shots = [];
let camStream = null;
let pendingShot = "";
let active = 0;
let escapeProgress = 0;
// Lives only fall on a miss, and a hit does not bring a heart back. A hit
// slides only the group one step left. The mammoth stays. A miss slides only
// the mammoth one step left. The group stays. gapSteps tracks the remaining
// hearts until the last one, when the mammoth closes the distance the group
// already ran and touches them.
let lives = startLives;
let gapSteps = startLives;
let speechOk = false;
let wantMic = false;
let engineRunning = false;
let micTrack = null;
let heldMicId = "";
let micOpening = null;
let soundBack = "title";
let audio = null;
let rec = null;
let listening = false;
let listenRound = 0;
// Results already delivered belong to the previous turn. A late final of the
// word that just scored must not be judged against the next sign.
let heardCount = 0;
let sealedCount = 0;
let deafUntil = 0;
let holdRestart = false;
let startAfterEnd = false;
let stopping = false;
let sessionReady = false;
let echoSign = null;
// Speech heard in this turn. A later result with no speech here is leftover
// audio, not an answer.
let heardSpeech = false;
let roundId = 0;
let clockFor = 0;
let settled = true;
let deadlineTimer = 0;
let armTimer = 0;
let pending = 0;
let raf = 0;
const hearLines = [];

function byId(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node;
}

function showScreen(name) {
  if (name !== "end" && name !== "sound") clearAutoNext();
  for (const el of Object.values(screens)) el.hidden = true;
  if (name && screens[name]) screens[name].hidden = false;
  const playing = name === null;
  document.body.dataset.screen = playing ? "play" : name;
  ui.hud.hidden = !playing;
  ui.banners.hidden = !playing;
  ui.hearLog.hidden = !(playing && hearLogOn());
  if (!playing) {
    ui.micNote.hidden = true;
    ui.hearLog.textContent = "";
    ui.timer.classList.remove("urgent");
  }
}

function clipHear(text) {
  return String(text || "").replace(/\s+/g, " ").trim().slice(0, 48);
}

function hearLogOn() {
  return stored(LOG_KEY) === "1";
}

function syncHearLogBtn() {
  const on = hearLogOn();
  ui.hearLogBtn.setAttribute("aria-pressed", String(on));
  ui.hearLogBtn.textContent = on ? "Ocultar lo que oigo" : "Ver lo que oigo";
}

function toggleHearLog() {
  store(LOG_KEY, hearLogOn() ? "" : "1");
  syncHearLogBtn();
  const playing = document.body.dataset.screen === "play";
  ui.hearLog.hidden = !(playing && hearLogOn());
  if (ui.hearLog.hidden) ui.hearLog.textContent = "";
}

function hearLog(kind, extra) {
  if (!hearLogOn()) return;
  const target = players[active] && players[active].sign;
  const row = {
    kind,
    target: target ? target.id : "",
    round: roundId,
    ...extra,
  };
  hearLines.push(row);
  if (hearLines.length > 40) hearLines.shift();
  console.log("[mamut]", row);
  ui.hearLog.textContent = hearLines.slice(-4).map((line) => {
    const heard = line.heard ? `"${line.heard}"` : "";
    const why = line.why ? ` · ${line.why}` : "";
    return `${line.target || "-"} ${heard} ${line.kind}${why}`;
  }).join("\n");
}

function applyRules() {
  const rung = Math.max(0, MODES.indexOf(mode));
  caveSteps = 5 + rung;
  startLives = roundMs >= 7000 ? 4 : roundMs <= 3000 ? 2 : 3;
  pool = poolFor(mode, maxLetters);
  document.body.dataset.mode = mode;
  store(MODE_KEY, mode);
  store(TIME_KEY, String(roundMs));
  store(WORD_KEY, String(maxLetters));
  syncModeBtn();
}

function startEasy() {
  mode = "mixed";
  maxLetters = 3;
  roundMs = 6000;
  applyRules();
}

function loadRules() {
  startEasy();
}

function syncModeBtn() {
  ui.mode.textContent = MODE_LABEL[mode];
}

function cycleMode() {
  const index = Math.max(0, MODES.indexOf(mode));
  mode = MODES[(index + 1) % MODES.length];
  applyRules();
}

function nowLine() {
  return `Ahora: ${MODE_LABEL[mode]}`;
}

function promptText(id) {
  const text = String(id || "");
  if (/^[0-9]+$/.test(text)) return text;
  return text.toLocaleUpperCase("es");
}

function promote() {
  if (mode === "words" && maxLetters < 5) {
    maxLetters += 1;
    roundMs = Math.min(MAX_MS, Math.max(5000, roundMs));
    return;
  }
  const index = MODES.indexOf(mode);
  if (index < MODES.length - 1) {
    mode = MODES[index + 1];
    if (mode === "words") maxLetters = 3;
    roundMs = 5000;
  }
}

function demote() {
  if (mode === "words" && maxLetters > 3) {
    maxLetters -= 1;
    roundMs = Math.min(MAX_MS, roundMs + STEP_MS);
    return;
  }
  const index = MODES.indexOf(mode);
  if (index > 0) {
    mode = MODES[index - 1];
    roundMs = 6000;
  }
}

function adaptAfterGame(won) {
  const total = roundHits + roundMisses;
  const acc = total ? roundHits / total : (won ? 1 : 0);
  if (won && acc >= 0.7) {
    promote();
  } else if (won) {
    if (roundMs > MIN_MS) roundMs = Math.max(MIN_MS, roundMs - STEP_MS);
  } else if (roundMs < MAX_MS) {
    roundMs = Math.min(MAX_MS, roundMs + STEP_MS);
  } else {
    demote();
  }
  applyRules();
}

function clearAutoNext() {
  if (autoNextTimer) window.clearTimeout(autoNextTimer);
  if (autoNextTick) window.clearInterval(autoNextTick);
  autoNextTimer = 0;
  autoNextTick = 0;
}

function startAutoNext() {
  clearAutoNext();
  ui.nextSand.style.animation = "none";
  ui.nextSand.getBoundingClientRect();
  ui.nextSand.style.animation = `drain ${AUTO_NEXT_MS}ms linear forwards`;
  autoNextTimer = window.setTimeout(() => {
    clearAutoNext();
    armHearing();
    replay();
  }, AUTO_NEXT_MS);
}

function idleScene() {
  party.replaceChildren();
  party.classList.remove("running");
  party.style.left = "";
  party.style.bottom = "";
  mammoth.classList.remove("stomp");
  world.classList.remove("won", "lost", "danger");
  const w = world.clientWidth || 1280;
  const h = world.clientHeight || 720;
  const width = Math.min(w * 0.34, (h * 0.52) / 0.6);
  mammoth.style.transition = "none";
  mammoth.style.width = `${width}px`;
  mammoth.style.left = `${w - width * 0.86}px`;
  mammoth.style.bottom = `${h * 0.1}px`;
  mammoth.getBoundingClientRect();
  mammoth.style.transition = "";
}

function metrics() {
  const w = world.clientWidth || 1280;
  const h = world.clientHeight || 720;
  const n = Math.max(1, players.length);
  const slots = caveSteps + startLives;
  const margin = Math.max(10, w * 0.015);
  const caveX = Math.max(8, w * 0.07);
  const mammothWidth = Math.min(w * 0.3, h * 0.48);
  const gapRatio = 0.08;
  const denom = n + Math.max(0, n - 1) * gapRatio;
  const personCap = Math.min(h * 0.34 * (157 / 245), w * 0.1);
  const minStep = Math.max(18, Math.min(w * 0.04, h * 0.07));
  const reserved = caveX + margin + mammothWidth + minStep * slots;
  const room = Math.max(n * 34, w - reserved);
  const person = Math.max(34, Math.min(personCap, room / denom));
  const gap = person * gapRatio;
  const partyWidth = n * person + Math.max(0, n - 1) * gap;
  const free = Math.max(slots * 12, w - margin - mammothWidth - partyWidth - caveX);
  const step = free / slots;
  const groupX = caveX + (caveSteps - escapeProgress) * step;
  const mammothX = caveX + partyWidth + (caveSteps + gapSteps) * step;
  const ground = Math.max(72, h * 0.2);
  return { person, gap, partyWidth, mammothWidth, groupX, mammothX, ground };
}

function applyLayout(animate) {
  const m = metrics();
  world.style.setProperty("--person", `${m.person}px`);
  party.style.gap = `${m.gap}px`;
  party.style.transition = animate ? "" : "none";
  mammoth.style.transition = animate ? "" : "none";
  party.style.left = `${m.groupX}px`;
  party.style.bottom = `${m.ground}px`;
  mammoth.style.left = `${m.mammothX}px`;
  mammoth.style.width = `${m.mammothWidth}px`;
  mammoth.style.bottom = `${m.ground}px`;
  if (!animate) {
    party.getBoundingClientRect();
    party.style.transition = "";
    mammoth.style.transition = "";
  }
}

function renderHearts() {
  const shown = Math.max(0, Math.min(startLives, lives));
  ui.hearts.replaceChildren();
  for (let i = 0; i < startLives; i += 1) {
    const img = document.createElement("img");
    img.src = i < shown ? "img/heart.png" : "img/heart-empty.png";
    img.alt = "";
    ui.hearts.appendChild(img);
  }
  ui.hearts.setAttribute("aria-label", `${shown} corazones`);
}

function renderParty() {
  party.replaceChildren();
  players.forEach((player, index) => {
    const person = document.createElement("div");
    person.className = index === active ? "person active" : "person";
    if (index === active) {
      person.setAttribute("aria-label", `Le toca decir ${player.sign.id}`);
    }
    person.dataset.sprite = String(player.sprite);
    const body = document.createElement("div");
    body.className = "body";
    const kid = document.createElement("img");
    kid.className = "kid";
    kid.alt = "";
    kid.src = `img/kid-${player.sprite}.png`;
    body.appendChild(kid);
    if (player.photo) {
      const face = document.createElement("img");
      face.className = "face";
      face.alt = "";
      face.src = player.photo;
      body.appendChild(face);
    }
    const mark = document.createElement("img");
    mark.className = "mark";
    mark.alt = "";
    mark.hidden = true;
    person.append(body, mark);
    party.appendChild(person);
  });
  const current = players[active];
  if (!current) return;
  ui.big.textContent = promptText(current.sign.id);
  if (mode === "syllables" || mode === "syllables3" || mode === "words") {
    ui.ribbon.hidden = true;
  } else {
    ui.ribbon.hidden = false;
    const letter = /[AEIOUÁÉÍÓÚ]/.test(current.sign.id);
    ui.ribbon.src = letter ? "img/ribbon-letter.png" : "img/ribbon-number.png";
    ui.ribbon.alt = letter ? "Encuentra la letra" : "Encuentra el número";
  }
}

function drawSign(avoidIds) {
  const blocked = new Set(avoidIds);
  const choices = pool.filter((entry) => !blocked.has(entry.id));
  const bag = choices.length > 0 ? choices : pool;
  return bag[Math.floor(Math.random() * bag.length)];
}

function dealSigns() {
  players.forEach((player, index) => {
    const avoid = players.slice(0, index).map((other) => other.sign.id);
    player.sign = drawSign(avoid);
  });
}

function renderClock(elapsed) {
  const left = Math.max(0, roundMs - elapsed);
  const t = roundMs ? left / roundMs : 0;
  ui.timeSand.style.transform = `scaleX(${t})`;
  ui.timer.classList.toggle("urgent", left > 0 && left <= Math.min(1000, roundMs * 0.2));
}

function renderTrail() {
  const t = caveSteps ? Math.min(1, Math.max(0, escapeProgress / caveSteps)) : 0;
  const remain = 1 - t;
  ui.trailFill.style.width = `${remain * 100}%`;
  ui.trailYou.style.left = `${remain * 100}%`;
}

function clearRoundTimers() {
  if (deadlineTimer) window.clearTimeout(deadlineTimer);
  deadlineTimer = 0;
  if (armTimer) window.clearTimeout(armTimer);
  armTimer = 0;
  if (pending) window.clearTimeout(pending);
  pending = 0;
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

function tone(freq, dur, type, gainValue, when) {
  if (!audio) return;
  const t = audio.currentTime + when;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(gainValue, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(gain);
  gain.connect(audio.destination);
  osc.start(t);
  osc.stop(t + dur);
}

function playSuccess() {
  tone(180, 0.12, "sine", 0.12, 0);
  tone(240, 0.16, "sine", 0.1, 0.1);
}

function playFail() {
  tone(98, 0.28, "triangle", 0.1, 0);
  tone(72, 0.36, "triangle", 0.08, 0.08);
}

function playWin() {
  tone(196, 0.14, "sine", 0.1, 0);
  tone(247, 0.14, "sine", 0.1, 0.14);
  tone(330, 0.24, "sine", 0.08, 0.28);
}

function playLose() {
  tone(110, 0.32, "triangle", 0.1, 0);
  tone(82, 0.4, "triangle", 0.08, 0.16);
}

function failMic() {
  speechOk = false;
  if (document.body.dataset.screen !== "play") return;
  ui.micNote.hidden = false;
  hearLog("error", { why: "no hay micro" });
}

function ensureRec() {
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Ctor) return null;
  if (rec) return rec;
  rec = new Ctor();
  rec.lang = "es-ES";
  rec.interimResults = true;
  rec.continuous = true;
  rec.maxAlternatives = 4;
  rec.onresult = (event) => {
    if (event.results.length < heardCount) {
      heardCount = 0;
      sealedCount = 0;
    }
    heardCount = event.results.length;
    let newest = -1;
    for (let i = sealedCount; i < event.results.length; i += 1) newest = i;
    const alts = newest >= 0 ? event.results[newest] : null;
    const top = alts && alts[0] ? clipHear(alts[0].transcript) : "";
    const target = players[active] && players[active].sign;
    if (!listening || !sessionReady || performance.now() < deafUntil) {
      sealedCount = heardCount;
      if (top) hearLog("sordo", { heard: top, why: "aún no escucho este turno" });
      return;
    }
    if (newest < 0 || !target || !alts || !alts.length) return;
    if (echoSign && echoSign.id !== target.id
      && judge(top, echoSign, pool) === "correct"
      && judge(top, target, pool) !== "correct") {
      hearLog("ignora", { heard: top, why: `resto de ${echoSign.id}` });
      return;
    }
    if (shortUtterance(top) && judge(top, target, pool) === "correct") {
      hearLog("bien", { heard: top });
      onHear(top);
      return;
    }
    for (let j = 1; j < alts.length; j += 1) {
      const alt = clipHear(alts[j].transcript);
      if (shortUtterance(alt) && judge(alt, target, pool) === "correct") {
        hearLog("bien", { heard: alt, why: "otra lectura" });
        onHear(alt);
        return;
      }
    }
    // A wrong answer counts only when this turn heard speech, the recognizer
    // has finished, and it heard one pool word. Leftover results, interim
    // guesses, and longer room speech stay ignored. Confidence 0 means the
    // engine did not report one; that is not a low score.
    if (!alts.isFinal) {
      if (top) hearLog("espera", { heard: top, why: "aún habla" });
      return;
    }
    if (!solePoolWord(top)) {
      hearLog("ignora", { heard: top, why: "no es del juego" });
      return;
    }
    if (!heardSpeech) {
      hearLog("ignora", { heard: top, why: "sin voz en este turno" });
      return;
    }
    const confidence = alts[0].confidence;
    if (typeof confidence === "number" && confidence > 0 && confidence < 0.6) {
      hearLog("ignora", { heard: top, why: "poca seguridad" });
      return;
    }
    if (judge(top, target, pool) === "wrong") {
      hearLog("mal", { heard: top });
      onHear(top);
    }
  };
  rec.onerror = (event) => {
    hearLog("error", { why: event.error || "micro" });
    const dead = event.error === "not-allowed"
      || event.error === "service-not-allowed"
      || event.error === "audio-capture"
      || event.error === "network"
      || event.error === "language-not-supported";
    if (dead) failMic();
  };
  rec.onspeechstart = () => {
    if (!listening || !sessionReady || performance.now() < deafUntil) return;
    heardSpeech = true;
  };
  rec.onstart = () => {
    engineRunning = true;
    sessionReady = true;
    speechOk = true;
    heardCount = 0;
    sealedCount = 0;
    if (document.body.dataset.screen === "play" && listening) {
      ui.micNote.hidden = true;
      startClock(listenRound);
    }
  };
  rec.onend = () => {
    engineRunning = false;
    sessionReady = false;
    stopping = false;
    if (!wantMic || !speechOk) return;
    if (startAfterEnd) {
      startAfterEnd = false;
      holdRestart = false;
      heardCount = 0;
      sealedCount = 0;
      try { startEngine(); } catch { failMic(); }
      return;
    }
    if (holdRestart) return;
    try { startEngine(); } catch { failMic(); }
  };
  return rec;
}

function canRestartFreely() {
  return !!window.chrome;
}

function startEngine() {
  const engine = ensureRec();
  if (!engine) {
    speechOk = false;
    return "failed";
  }
  speechOk = true;
  const track = micTrack && micTrack.readyState === "live" ? micTrack : null;
  try {
    if (track) engine.start(track);
    else engine.start();
    return "started";
  } catch (err) {
    if (err && err.name === "InvalidStateError") return "already";
    if (track) releaseMic();
    try {
      engine.start();
      return "started";
    } catch (err2) {
      if (err2 && err2.name === "InvalidStateError") return "already";
      speechOk = false;
      return "failed";
    }
  }
}

function armHearing() {
  armAudio();
  wantMic = true;
  startEngine();
}

function pauseHearing() {
  listening = false;
  sessionReady = false;
  sealedCount = heardCount;
  startAfterEnd = false;
  if (!canRestartFreely() || !rec || !engineRunning) return;
  holdRestart = true;
  stopping = true;
  try { rec.stop(); } catch { stopping = false; }
}

function stopHearing() {
  listening = false;
  wantMic = false;
  if (!rec) return;
  try { rec.stop(); } catch { /* already stopped */ }
}

function startClock(id) {
  if (id !== roundId || clockFor === id) return;
  clockFor = id;
  const t0 = performance.now();
  deadlineTimer = window.setTimeout(() => finishRound("timeout"), roundMs);
  const tick = (now) => {
    if (id !== roundId || settled) return;
    renderClock(now - t0);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

function beginRound() {
  clearRoundTimers();
  roundId += 1;
  const id = roundId;
  settled = false;
  party.classList.remove("running");
  showScreen(null);
  renderParty();
  renderHearts();
  renderTrail();
  applyLayout(false);
  renderClock(0);
  hearLog("turno", { why: "a decir" });
  ui.micNote.hidden = true;
  listenRound = id;
  heardSpeech = false;
  holdRestart = false;
  startAfterEnd = false;
  listening = true;
  deafUntil = performance.now() + 700;
  if (stopping) {
    startAfterEnd = true;
    holdRestart = true;
  } else if (!engineRunning) {
    heardCount = 0;
    sealedCount = 0;
    sessionReady = false;
    startEngine();
  } else {
    sealedCount = heardCount;
  }
  if (engineRunning && sessionReady && !startAfterEnd) {
    startClock(id);
  } else {
    armTimer = window.setTimeout(() => {
      if (engineRunning) startClock(id);
      else failMic();
    }, 1200);
  }
}

function finishRound(outcome) {
  if (settled) return;
  settled = true;
  clearRoundTimers();
  pauseHearing();
  const actor = active;
  echoSign = players[actor] ? players[actor].sign : null;
  const actorEl = party.children[actor];
  const mark = actorEl?.querySelector(".mark");
  if (outcome === "correct") {
    roundHits += 1;
    escapeProgress += 1;
    actorEl?.classList.add("ok");
    if (mark) {
      mark.hidden = false;
      mark.src = "img/check.png";
    }
    party.classList.add("running");
    playSuccess();
    live.textContent = "Bien.";
  } else {
    roundMisses += 1;
    lives -= 1;
    gapSteps = lives <= 0 ? -escapeProgress : lives;
    actorEl?.classList.add("bad");
    if (mark) {
      mark.hidden = false;
      mark.src = "img/cross.png";
    }
    if (outcome === "timeout") {
      renderClock(roundMs);
      hearLog("tiempo", { why: "se acabó" });
    }
    world.classList.add("danger");
    mammoth.classList.add("stomp");
    playFail();
    live.textContent = "El mamut se acerca.";
  }
  renderHearts();
  renderTrail();
  applyLayout(true);
  const result = lives <= 0 ? "lose" : escapeProgress >= caveSteps ? "win" : "next";
  pending = window.setTimeout(() => {
    world.classList.remove("danger");
    mammoth.classList.remove("stomp");
    if (result === "win") {
      endGame(true);
      return;
    }
    if (result === "lose") {
      endGame(false);
      return;
    }
    players[actor].sign = drawSign(players.map((player) => player.sign.id));
    active = (actor - 1 + players.length) % players.length;
    beginRound();
  }, 820);
}

function shortUtterance(text) {
  const tokens = tokenize(text);
  return tokens.length >= 1 && tokens.length <= 3;
}

function solePoolWord(text) {
  const tokens = tokenize(text);
  if (tokens.length !== 1) return false;
  return pool.some((entry) => entry.tokens.includes(tokens[0]));
}

function onHear(text) {
  if (settled || document.body.dataset.screen !== "play") return;
  const verdict = judge(text, players[active].sign, pool);
  if (verdict === "ignore") return;
  finishRound(verdict);
}

function endGame(won) {
  stopHearing();
  clearRoundTimers();
  world.classList.add(won ? "won" : "lost");
  if (won) {
    escapeProgress = caveSteps;
    applyLayout(true);
    playWin();
    ui.endTitle.textContent = "Habéis llegado a la cueva.";
    live.textContent = "Habéis llegado a la cueva.";
  } else {
    playLose();
    ui.endTitle.textContent = "El mamut os ha alcanzado.";
    live.textContent = "El mamut os ha alcanzado.";
  }
  adaptAfterGame(won);
  ui.endLevel.textContent = nowLine();
  showScreen("end");
  startAutoNext();
}

function resetProgress() {
  escapeProgress = 0;
  lives = startLives;
  gapSteps = startLives;
  active = players.length - 1;
  dealSigns();
  renderHearts();
  renderTrail();
}

function replay() {
  roundHits = 0;
  roundMisses = 0;
  world.classList.remove("won", "lost", "danger");
  resetProgress();
  live.textContent = "";
  beginRound();
}

function stored(key) {
  try { return localStorage.getItem(key) || ""; } catch { return ""; }
}

function store(key, value) {
  try { localStorage.setItem(key, value); } catch { /* private mode */ }
}

function canRouteSpeaker() {
  return !!(audio && typeof audio.setSinkId === "function");
}

function armAudio() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (AudioCtx && !audio) audio = new AudioCtx();
  if (audio && audio.state === "suspended") audio.resume().catch(() => {});
  if (!canRouteSpeaker()) return;
  const id = stored(SINK_KEY);
  if ((audio.sinkId || "") === id) return;
  audio.setSinkId(id).catch(() => {});
}

function releaseMic() {
  heldMicId = "";
  if (!micTrack) return;
  micTrack.onended = null;
  try { micTrack.stop(); } catch { /* already ended */ }
  micTrack = null;
}

function holdMic(deviceId) {
  const want = deviceId || "";
  if (!want) {
    releaseMic();
    return Promise.resolve(null);
  }
  if (micTrack && micTrack.readyState === "live" && heldMicId === want) {
    return Promise.resolve(micTrack);
  }
  if (micOpening) return micOpening;
  const job = (async () => {
    releaseMic();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: { exact: want } },
    });
    const track = stream.getAudioTracks()[0];
    if (!track) throw new Error("no track");
    heldMicId = want;
    track.onended = () => {
      if (micTrack === track) {
        micTrack = null;
        heldMicId = "";
      }
    };
    micTrack = track;
    return track;
  })();
  micOpening = job;
  return job.finally(() => {
    if (micOpening === job) micOpening = null;
  });
}

function fillDeviceSelect(select, devices, kind, selected) {
  const noun = kind === "audioinput" ? "Micrófono" : "Altavoz";
  const list = devices.filter((device) => (
    device.kind === kind
    && device.deviceId
    && device.deviceId !== "default"
    && device.deviceId !== "communications"
  ));
  select.replaceChildren();
  const system = document.createElement("option");
  system.value = "";
  system.textContent = "El que usa el sistema";
  select.appendChild(system);
  list.forEach((device, index) => {
    const option = document.createElement("option");
    option.value = device.deviceId;
    option.textContent = device.label || `${noun} ${index + 1}`;
    select.appendChild(option);
  });
  const known = [...select.options].some((option) => option.value === selected);
  select.value = known ? selected : "";
  if (!known && selected) store(kind === "audioinput" ? MIC_KEY : SINK_KEY, "");
}

async function listDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) {
    ui.soundNote.textContent = "Este navegador no deja elegir aparatos.";
    return;
  }
  try {
    const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
    probe.getTracks().forEach((track) => track.stop());
  } catch {
    ui.soundNote.textContent = "Sin permiso de micrófono no se ven los aparatos. Permítelo en el candado de la barra y vuelve a abrir Sonido.";
    return;
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  fillDeviceSelect(ui.mic, devices, "audioinput", stored(MIC_KEY));
  fillDeviceSelect(ui.speaker, devices, "audiooutput", stored(SINK_KEY));
  const outputs = [...ui.speaker.options].filter((option) => option.value);
  ui.speaker.disabled = !canRouteSpeaker() || outputs.length === 0;
  ui.speakerTest.disabled = !canRouteSpeaker();
  if (!canRouteSpeaker()) {
    ui.soundNote.textContent = "El altavoz lo elige el sistema. En Chrome se puede cambiar aquí.";
  } else if (ui.mic.value) {
    ui.soundNote.textContent = "El micrófono elegido se queda abierto en esta página.";
    await applySink();
  } else {
    ui.soundNote.textContent = "Si no eliges, se usan el micrófono y el altavoz del sistema.";
    await applySink();
  }
  if (ui.mic.value) {
    holdMic(ui.mic.value).catch(() => {
      ui.soundNote.textContent = "No puedo abrir ese micrófono.";
      ui.mic.value = "";
      store(MIC_KEY, "");
    });
  }
}

function applySink() {
  if (!canRouteSpeaker()) return Promise.resolve(false);
  return audio.setSinkId(stored(SINK_KEY)).then(() => true).catch(() => false);
}

function playTest() {
  tone(523, 0.12, "sine", 0.12, 0);
  tone(659, 0.18, "sine", 0.1, 0.12);
}

function testMic() {
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Ctor) {
    ui.soundNote.textContent = "Este navegador no puede oír. Hace falta un micrófono para jugar.";
    return;
  }
  stopHearing();
  const probe = new Ctor();
  probe.lang = "es-ES";
  probe.interimResults = true;
  probe.continuous = false;
  probe.maxAlternatives = 3;
  let heard = false;
  probe.onresult = (event) => {
    heard = true;
    const last = event.results[event.results.length - 1];
    ui.soundNote.textContent = `He oído: ${last[0].transcript}`;
  };
  probe.onerror = () => {
    if (!heard) ui.soundNote.textContent = "No he oído nada por ese micrófono.";
  };
  probe.onend = () => {
    if (!heard) ui.soundNote.textContent = "No he oído nada. Prueba otro micrófono.";
  };
  ui.soundNote.textContent = "Di un número del 1 al 5.";
  const track = micTrack && micTrack.readyState === "live" ? micTrack : null;
  const begin = (withTrack) => {
    try {
      if (withTrack) probe.start(track);
      else probe.start();
    } catch (err) {
      if (err && err.name === "InvalidStateError") return;
      if (withTrack) {
        ui.soundNote.textContent = "Este navegador oye por el micrófono del sistema.";
        begin(false);
        return;
      }
      ui.soundNote.textContent = "No he podido abrir el micrófono.";
    }
  };
  begin(!!track);
  window.setTimeout(() => {
    try { probe.stop(); } catch { /* already ended */ }
  }, 4000);
}

function openSound() {
  clearAutoNext();
  soundBack = document.body.dataset.screen === "sound"
    ? soundBack
    : (document.body.dataset.screen || "title");
  armAudio();
  showScreen("sound");
  ui.soundNote.textContent = "Buscando aparatos...";
  listDevices();
}

function beginEscape(count) {
  roundHits = 0;
  roundMisses = 0;
  applyRules();
  players = Array.from({ length: count }, (_, index) => ({
    sprite: (index % 4) + 1,
    sign: pool[0],
    photo: shots[index] || null,
  }));
  resetProgress();
  live.textContent = "";
  world.classList.remove("won", "lost", "danger");
  beginRound();
}

function stopCamera() {
  ui.cam.srcObject = null;
  if (!camStream) return;
  camStream.getTracks().forEach((track) => {
    try { track.stop(); } catch { /* already ended */ }
  });
  camStream = null;
}

function openCamera() {
  stopCamera();
  ui.photoNote.textContent = "La foto se queda en este aparato.";
  if (!navigator.mediaDevices?.getUserMedia) {
    ui.photoNote.textContent = "Este aparato no tiene cámara. Podéis seguir sin foto.";
    return;
  }
  // Ask for the camera inside the click. Audio stays off so the held mic track is left alone.
  const job = navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });
  job.then((stream) => {
    if (document.body.dataset.screen !== "photo") {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    camStream = stream;
    ui.cam.srcObject = stream;
    ui.cam.play().catch(() => {});
  }).catch(() => {
    ui.photoNote.textContent = "No puedo abrir la cámara. Permitidla o seguid sin foto.";
  });
}

function showPhotoTurn() {
  pendingShot = "";
  ui.shot.hidden = true;
  ui.shot.removeAttribute("src");
  ui.cam.hidden = false;
  ui.snap.hidden = false;
  ui.photoConfirm.hidden = true;
  ui.photoSkip.hidden = false;
  ui.photoTitle.textContent = `Foto ${photoIndex + 1} de ${pendingCount}`;
  ui.photoHint.textContent = photoIndex === pendingCount - 1
    ? "Este queda junto al mamut y habla primero."
    : "El 1 queda hacia la cueva. El último queda junto al mamut.";
  showScreen("photo");
}

function startPhotos(count) {
  pendingCount = count;
  photoIndex = 0;
  shots = Array.from({ length: count }, () => null);
  showPhotoTurn();
  openCamera();
}

function finishPhotos() {
  stopCamera();
  armHearing();
  beginEscape(pendingCount);
}

function takeShot() {
  const video = ui.cam;
  if (!video.videoWidth || !video.videoHeight) {
    ui.photoNote.textContent = "La cámara aún no está lista.";
    return;
  }
  const side = Math.min(video.videoWidth, video.videoHeight);
  const sx = (video.videoWidth - side) / 2;
  const sy = (video.videoHeight - side) / 2;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.translate(256, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, sx, sy, side, side, 0, 0, 256, 256);
  pendingShot = canvas.toDataURL("image/jpeg", 0.86);
  ui.shot.src = pendingShot;
  ui.shot.hidden = false;
  ui.cam.hidden = true;
  ui.snap.hidden = true;
  ui.photoSkip.hidden = true;
  ui.photoConfirm.hidden = false;
  ui.photoNote.textContent = "La foto se queda en este aparato.";
}

function keepShot(photo) {
  shots[photoIndex] = photo;
  if (photoIndex + 1 >= pendingCount) {
    finishPhotos();
    return;
  }
  photoIndex += 1;
  showPhotoTurn();
}

function fillCounts() {
  for (let n = 1; n <= 8; n += 1) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = String(n);
    button.addEventListener("click", () => startPhotos(n));
    ui.counts.appendChild(button);
  }
}

ui.play.addEventListener("click", () => {
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Ctor) {
    ui.fileHint.hidden = false;
    ui.fileHint.textContent = "Este navegador no puede oír. Abridlo en Chrome o en Safari. El juego es solo de voz.";
    return;
  }
  armAudio();
  const savedMic = stored(MIC_KEY);
  if (savedMic) holdMic(savedMic).catch(() => store(MIC_KEY, ""));
  startEasy();
  showScreen("count");
});
ui.mode.addEventListener("click", cycleMode);
ui.change.addEventListener("click", () => {
  clearAutoNext();
  stopHearing();
  stopCamera();
  clearRoundTimers();
  shots = [];
  showScreen("count");
  idleScene();
});
ui.snap.addEventListener("click", takeShot);
ui.photoOk.addEventListener("click", () => keepShot(pendingShot));
ui.photoAgain.addEventListener("click", () => showPhotoTurn());
ui.photoSkip.addEventListener("click", () => keepShot(null));
ui.photoBack.addEventListener("click", () => {
  stopCamera();
  shots = [];
  showScreen("count");
});

for (const button of document.querySelectorAll(".sound-open")) {
  button.addEventListener("click", openSound);
}
ui.soundClose.addEventListener("click", () => {
  const back = soundBack || "title";
  showScreen(back);
  if (back === "end") startAutoNext();
});
ui.mic.addEventListener("change", () => {
  store(MIC_KEY, ui.mic.value);
  if (!ui.mic.value) {
    releaseMic();
    ui.soundNote.textContent = "Se usará el micrófono del sistema.";
    return;
  }
  holdMic(ui.mic.value).then(() => {
    ui.soundNote.textContent = "El micrófono elegido se queda abierto en esta página.";
  }).catch(() => {
    ui.soundNote.textContent = "No puedo abrir ese micrófono.";
    ui.mic.value = "";
    store(MIC_KEY, "");
    releaseMic();
  });
});
ui.speaker.addEventListener("change", () => {
  if (!canRouteSpeaker()) {
    ui.soundNote.textContent = "El altavoz lo elige el sistema. En Chrome se puede cambiar aquí.";
    return;
  }
  store(SINK_KEY, ui.speaker.value);
  armAudio();
  applySink().then((ok) => {
    if (!ok) {
      ui.soundNote.textContent = "No puedo usar ese altavoz.";
      return;
    }
    playTest();
    ui.soundNote.textContent = "Suena por ese altavoz.";
  });
});
ui.micTest.addEventListener("click", () => {
  const chosen = ui.mic.value;
  if (!chosen || (micTrack && micTrack.readyState === "live" && heldMicId === chosen)) {
    testMic();
    return;
  }
  holdMic(chosen).then(() => testMic()).catch(() => {
    ui.soundNote.textContent = "No puedo abrir ese micrófono.";
  });
});
ui.speakerTest.addEventListener("click", () => {
  armAudio();
  applySink().then(() => playTest());
});
ui.hearLogBtn.addEventListener("click", toggleHearLog);
if (navigator.mediaDevices?.addEventListener) {
  navigator.mediaDevices.addEventListener("devicechange", () => {
    if (document.body.dataset.screen === "sound") listDevices();
  });
}

window.addEventListener("resize", () => {
  const screen = document.body.dataset.screen;
  if (screen === "play" || screen === "end") applyLayout(false);
  else idleScene();
});

if (location.protocol === "file:") ui.fileHint.hidden = false;

fillCounts();
loadRules();
syncModeBtn();
syncHearLogBtn();
showScreen("title");
idleScene();
