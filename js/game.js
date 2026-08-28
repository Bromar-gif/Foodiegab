(() => {
  const params = new URLSearchParams(location.search);
  const ROUND_MS = params.has("quick") ? 8000 : 45000;
  const REACTION_MS = 780;
  const FOOD_SIZE_DESKTOP = 132;
  const FOOD_SIZE_MOBILE = 112;
  const MAX_FOOD = 9;
  const BEST_KEY = "feed-gabriel-best";

  const FOODS = [
    { id: "burger", src: "Images/food/burger.png", kind: "junk", points: 10, label: "burger" },
    { id: "pizza", src: "Images/food/pizza.png", kind: "junk", points: 10, label: "pizza" },
    { id: "fries", src: "Images/food/fries.png", kind: "junk", points: 10, label: "fries" },
    { id: "chips", src: "Images/food/chips.png", kind: "junk", points: 10, label: "chips" },
    { id: "steak", src: "Images/food/steak.png", kind: "junk", points: 10, label: "steak" },
    { id: "broccoli", src: "Images/food/broccoli.png", kind: "healthy", points: -5, label: "broccoli" },
    { id: "banana", src: "Images/food/banana.png", kind: "healthy", points: -5, label: "banana" },
    { id: "asparagus", src: "Images/food/asparagus.png", kind: "healthy", points: -5, label: "asparagus" },
  ];

  const FACES = {
    idle: "Images/gabriel-idle.jpg",
    open: "Images/gabriel-open.jpg",
    joy: "Images/gabriel-joy.jpg",
    cry: "Images/gabriel-cry.jpg",
  };

  const BODIES = [
    { max: 24, src: "Images/body/scrawny.png", label: "rake" },
    { max: 54, src: "Images/body/average.png", label: "regular" },
    { max: 79, src: "Images/body/chubby.png", label: "padded" },
    { max: 100, src: "Images/body/stuffed.png", label: "unit" },
  ];
  const WEIGHT_START = 50;
  const JUNK_WEIGHT = 8;
  const VEG_WEIGHT = -12;

  const el = {
    title: document.getElementById("screen-title"),
    play: document.getElementById("screen-play"),
    results: document.getElementById("screen-results"),
    playBtn: document.getElementById("btn-play"),
    againBtn: document.getElementById("btn-again"),
    muteBtn: document.getElementById("btn-mute"),
    stage: document.getElementById("stage"),
    foods: document.getElementById("foods"),
    fx: document.getElementById("fx"),
    gabriel: document.getElementById("gabriel"),
    gabrielWrap: document.getElementById("gabriel-wrap"),
    body: document.getElementById("gabriel-body"),
    mouth: document.getElementById("mouth-zone"),
    score: document.getElementById("hud-score"),
    combo: document.getElementById("hud-combo"),
    comboWrap: document.getElementById("hud-combo-wrap"),
    time: document.getElementById("hud-time"),
    timerBlock: document.querySelector(".hud-timer"),
    titleBest: document.getElementById("title-best"),
    finalScore: document.getElementById("final-score"),
    resultsBest: document.getElementById("results-best"),
    resultsTally: document.getElementById("results-tally"),
    resultsRoast: document.getElementById("results-roast"),
    resultsFace: document.getElementById("results-face"),
  };

  if (params.has("debug")) {
    el.stage.classList.add("debug");
  }

  let mode = "title";
  let score = 0;
  let combo = 0;
  let junkFed = 0;
  let vegFed = 0;
  let remaining = ROUND_MS;
  let foods = [];
  let held = null;
  let lastTs = 0;
  let spawnAcc = 0;
  let reactionUntilTs = 0;
  let reactionFace = "idle";
  let face = "idle";
  let muted = false;
  let audioCtx = null;
  let nextId = 1;
  let pointer = { x: 0, y: 0 };
  let weight = WEIGHT_START;

  function foodSize() {
    return window.innerWidth <= 380 ? FOOD_SIZE_MOBILE : FOOD_SIZE_DESKTOP;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load ${src}`));
      img.src = src;
    });
  }

  async function preload() {
    const jobs = [
      ...FOODS.map((food) => loadImage(food.src)),
      ...Object.values(FACES).map((src) => loadImage(src)),
      ...BODIES.map((body) => loadImage(body.src)),
    ];
    await Promise.all(jobs);
  }

  function getBest() {
    return Number(localStorage.getItem(BEST_KEY) || 0);
  }

  function setBest(value) {
    localStorage.setItem(BEST_KEY, String(value));
  }

  function showScreen(name) {
    el.title.classList.toggle("hidden", name !== "title");
    el.play.classList.toggle("hidden", name !== "play");
    el.results.classList.toggle("hidden", name !== "results");
    mode = name;
  }

  function bodyStage(value) {
    return BODIES.findIndex((body, i) => value <= body.max || i === BODIES.length - 1);
  }

  function changeWeight(delta) {
    const before = bodyStage(weight);
    weight = Math.max(0, Math.min(100, weight + delta));
    const after = bodyStage(weight);
    if (after !== before) {
      el.body.src = BODIES[after].src;
      const cls = delta > 0 ? "puff" : "deflate";
      el.gabrielWrap.classList.remove("puff", "deflate");
      void el.gabrielWrap.offsetWidth;
      el.gabrielWrap.classList.add(cls);
      setTimeout(() => el.gabrielWrap.classList.remove(cls), 450);
    }
  }

  function setFace(next) {
    if (face === next) return;
    face = next;
    el.gabriel.src = FACES[next];
    el.gabrielWrap.classList.toggle("open", next === "open");
    el.gabrielWrap.classList.toggle("joy", next === "joy");
    el.gabrielWrap.classList.toggle("cry", next === "cry");
  }

  function refreshHud() {
    el.score.textContent = String(score);
    el.combo.textContent = `x${combo}`;
    el.comboWrap.classList.toggle("hidden", combo < 2);
    const secs = Math.max(0, Math.ceil(remaining / 1000));
    const mm = Math.floor(secs / 60);
    const ss = String(secs % 60).padStart(2, "0");
    el.time.textContent = `${mm}:${ss}`;
    el.timerBlock.classList.toggle("warn", remaining <= 10000 && remaining > 0);
  }

  function ensureAudio() {
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) audioCtx = new Ctx();
      }
      if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
    } catch (_err) {
      audioCtx = null;
    }
  }

  function tone(freq, dur, type = "square", gain = 0.07) {
    if (muted || !audioCtx) return;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.value = gain;
    o.connect(g);
    g.connect(audioCtx.destination);
    o.start();
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    o.stop(audioCtx.currentTime + dur);
  }

  function sfx(kind) {
    ensureAudio();
    if (kind === "grab") tone(420, 0.06, "square", 0.04);
    if (kind === "joy") {
      tone(520, 0.09);
      setTimeout(() => tone(740, 0.12), 70);
    }
    if (kind === "cry") {
      tone(280, 0.16, "sawtooth", 0.05);
      setTimeout(() => tone(180, 0.22, "sawtooth", 0.04), 90);
    }
    if (kind === "miss") tone(160, 0.08, "triangle", 0.04);
  }

  function stageSize() {
    const r = el.stage.getBoundingClientRect();
    return { w: r.width, h: r.height, left: r.left, top: r.top };
  }

  function spawnFood() {
    if (foods.length >= MAX_FOOD) return;
    const type = FOODS[Math.floor(Math.random() * FOODS.length)];
    const { w } = stageSize();
    const size = foodSize();
    const sideBias = Math.random() < 0.7;
    let x;
    if (sideBias) {
      x = Math.random() < 0.5
        ? size * 0.5 + Math.random() * (w * 0.28)
        : w * 0.72 + Math.random() * (w * 0.28 - size * 0.5);
    } else {
      x = w * 0.2 + Math.random() * (w * 0.6);
    }
    x = Math.max(size * 0.4, Math.min(w - size * 0.4, x));

    const node = document.createElement("img");
    node.className = "food";
    node.alt = type.label;
    node.draggable = false;
    node.src = type.src;
    node.style.width = `${size}px`;
    node.style.height = `${size}px`;
    el.foods.appendChild(node);

    const item = {
      id: nextId++,
      type,
      el: node,
      x,
      y: -size * 0.4,
      vx: (Math.random() - 0.5) * 40,
      vy: 130 + Math.random() * 50,
      rot: Math.random() * 360,
      vr: (Math.random() - 0.5) * 80,
      held: false,
      eating: false,
      size,
    };
    foods.push(item);
    placeFood(item);
  }

  function placeFood(item) {
    const scale = item.held ? 1.12 : item.eating ? 0.2 : 1;
    item.el.style.transform = `translate(${item.x - item.size / 2}px, ${item.y - item.size / 2}px) rotate(${item.rot}deg) scale(${scale})`;
    item.el.classList.toggle("held", item.held);
  }

  function removeFood(item) {
    item.el.remove();
    foods = foods.filter((f) => f.id !== item.id);
    if (held && held.id === item.id) held = null;
  }

  function clearFoods() {
    foods.forEach((f) => f.el.remove());
    foods = [];
    held = null;
    el.stage.classList.remove("dragging");
    el.fx.innerHTML = "";
  }

  function popup(x, y, text, good) {
    const node = document.createElement("div");
    node.className = `popup ${good ? "good" : "bad"}`;
    node.textContent = text;
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
    el.fx.appendChild(node);
    setTimeout(() => node.remove(), 800);
  }

  function burst(x, y, emoji) {
    for (let i = 0; i < 5; i += 1) {
      const node = document.createElement("div");
      node.className = "burst";
      node.textContent = emoji;
      node.style.left = `${x + (Math.random() - 0.5) * 70}px`;
      node.style.top = `${y + (Math.random() - 0.5) * 30}px`;
      el.fx.appendChild(node);
      setTimeout(() => node.remove(), 700);
    }
  }

  function overMouth(clientX, clientY) {
    const r = el.mouth.getBoundingClientRect();
    const pad = 10;
    return (
      clientX >= r.left - pad &&
      clientX <= r.right + pad &&
      clientY >= r.top - pad &&
      clientY <= r.bottom + pad
    );
  }

  function feed(item) {
    const junk = item.type.kind === "junk";
    if (junk) {
      combo += 1;
      score += item.type.points + Math.max(0, combo - 1) * 2;
      junkFed += 1;
      setFace("joy");
      sfx("joy");
      burst(item.x, item.y, "😋");
      popup(item.x, item.y, combo > 1 ? `+${item.type.points + (combo - 1) * 2}` : "+10", true);
      changeWeight(JUNK_WEIGHT);
    } else {
      combo = 0;
      score += item.type.points;
      vegFed += 1;
      setFace("cry");
      sfx("cry");
      burst(item.x, item.y, "😭");
      popup(item.x, item.y, "−5", false);
      changeWeight(VEG_WEIGHT);
    }
    reactionFace = junk ? "joy" : "cry";
    reactionUntilTs = performance.now() + REACTION_MS;
    item.eating = true;
    item.held = false;
    const mouth = el.mouth.getBoundingClientRect();
    const stage = el.stage.getBoundingClientRect();
    item.x = mouth.left + mouth.width / 2 - stage.left;
    item.y = mouth.top + mouth.height / 2 - stage.top;
    item.el.classList.add("eating");
    placeFood(item);
    refreshHud();
    setTimeout(() => removeFood(item), 220);
  }

  function updateFace() {
    if (held) {
      setFace("open");
      return;
    }
    if (performance.now() < reactionUntilTs) {
      setFace(reactionFace);
      return;
    }
    setFace("idle");
  }

  function update(dt) {
    remaining -= dt * 1000;
    if (remaining <= 0) {
      remaining = 0;
      refreshHud();
      endRound();
      return;
    }

    const progress = 1 - remaining / ROUND_MS;
    const spawnEvery = (1000 - progress * 480) / 1000;
    const gravity = 240 + progress * 220;
    spawnAcc += dt;
    if (spawnAcc >= spawnEvery) {
      spawnAcc = 0;
      spawnFood();
    }

    const { w, h } = stageSize();
    for (const item of [...foods]) {
      if (item.eating) continue;
      if (item.held) {
        item.x = pointer.x;
        item.y = pointer.y;
        item.rot += item.vr * dt * 0.2;
      } else {
        item.vy += gravity * dt;
        item.y += item.vy * dt;
        item.x += item.vx * dt;
        const minX = item.size * 0.35;
        const maxX = w - item.size * 0.35;
        if (item.x < minX || item.x > maxX) {
          item.vx *= -1;
          item.x = Math.max(minX, Math.min(maxX, item.x));
        }
        item.rot += item.vr * dt;
        if (item.y > h + item.size) {
          removeFood(item);
          continue;
        }
      }
      placeFood(item);
    }

    updateFace();
    refreshHud();
  }

  let raf = 0;
  function loop(ts) {
    if (mode !== "play") return;
    const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
    lastTs = ts;
    update(dt);
    raf = requestAnimationFrame(loop);
  }

  function startRound() {
    score = 0;
    combo = 0;
    junkFed = 0;
    vegFed = 0;
    weight = WEIGHT_START;
    remaining = ROUND_MS;
    spawnAcc = spawnEveryStart();
    reactionUntilTs = 0;
    reactionFace = "idle";
    clearFoods();
    setFace("idle");
    el.body.src = BODIES[bodyStage(weight)].src;
    el.gabrielWrap.classList.remove("puff", "deflate");
    refreshHud();
    showScreen("play");
    spawnFood();
    spawnFood();
    lastTs = performance.now();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
  }

  function roast() {
    const build = BODIES[bodyStage(weight)].label;
    if (junkFed + vegFed === 0) {
      return "He sat there hungry the whole time. Unforgivable.";
    }
    if (build === "unit") {
      return "The chair has filed a complaint. Gabriel has never been happier.";
    }
    if (build === "rake") {
      return "You turned him into a rake in a tank top. He will remember this.";
    }
    if (vegFed === 0) {
      return "A perfect junk run. Gabriel is rounder and thriving.";
    }
    if (junkFed === 0) {
      return "You fed him only plants. Look how scrawny he got.";
    }
    if (junkFed >= vegFed * 2) {
      return "Junk-forward, vegetable-shy. The tank top is working overtime.";
    }
    if (vegFed > junkFed) {
      return "Too much green. His shorts are starting to look baggy.";
    }
    return "A mixed plate. He loved the burgers and took the broccoli personally.";
  }

  function endRound() {
    cancelAnimationFrame(raf);
    clearFoods();
    const best = Math.max(getBest(), score);
    setBest(best);
    el.finalScore.textContent = String(score);
    el.resultsTally.textContent = `Junk ${junkFed} · Healthy ${vegFed}`;
    el.resultsRoast.textContent = roast();
    el.resultsBest.textContent = score >= best && score > 0 ? `New best: ${best}` : `Best: ${best}`;
    el.resultsFace.src = junkFed >= vegFed ? FACES.joy : FACES.cry;
    el.titleBest.textContent = String(best);
    setFace("idle");
    showScreen("results");
  }

  function hitFood(clientX, clientY) {
    const hits = foods.filter((item) => {
      if (item.eating) return false;
      const r = item.el.getBoundingClientRect();
      return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
    });
    return hits.at(-1) || null;
  }

  function syncPointer(event) {
    const stage = stageSize();
    pointer.x = event.clientX - stage.left;
    pointer.y = event.clientY - stage.top;
  }

  el.stage.addEventListener("pointerdown", (event) => {
    if (mode !== "play") return;
    event.preventDefault();
    syncPointer(event);
    const item = hitFood(event.clientX, event.clientY);
    if (!item) return;
    if (held) held.held = false;
    held = item;
    item.held = true;
    item.vy = 40;
    el.stage.setPointerCapture(event.pointerId);
    el.stage.classList.add("dragging");
    setFace("open");
    sfx("grab");
    placeFood(item);
  });

  el.stage.addEventListener("pointermove", (event) => {
    if (mode !== "play" || !held) return;
    syncPointer(event);
  });

  function release(event) {
    if (!held) return;
    syncPointer(event);
    const item = held;
    const fed = overMouth(event.clientX, event.clientY);
    item.held = false;
    held = null;
    el.stage.classList.remove("dragging");
    if (fed) {
      feed(item);
    } else {
      item.vy = Math.max(item.vy, 80);
      sfx("miss");
      updateFace();
    }
  }

  function spawnEveryStart() {
    return 0.35;
  }

  el.stage.addEventListener("pointerup", release);
  el.stage.addEventListener("pointercancel", release);
  el.stage.addEventListener("dragstart", (event) => event.preventDefault());

  el.playBtn.addEventListener("click", () => {
    ensureAudio();
    startRound();
  });
  el.againBtn.addEventListener("click", () => {
    ensureAudio();
    startRound();
  });
  el.muteBtn.addEventListener("click", () => {
    muted = !muted;
    el.muteBtn.textContent = muted ? "🔇" : "🔊";
    el.muteBtn.setAttribute("aria-label", muted ? "Unmute sounds" : "Mute sounds");
  });

  el.titleBest.textContent = String(getBest());
  el.playBtn.disabled = true;
  el.playBtn.textContent = "Loading…";

  preload()
    .then(() => {
      el.playBtn.disabled = false;
      el.playBtn.textContent = "Feed him";
    })
    .catch((err) => {
      console.error(err);
      el.playBtn.disabled = false;
      el.playBtn.textContent = "Feed him";
    });
})();
