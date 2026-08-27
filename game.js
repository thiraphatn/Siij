/* =====================================================================
   COOKIE LAB RUN — ศึกคุกกี้หนีห้องแล็บ
   Vanilla canvas endless-runner. No external assets/libraries.
   ===================================================================== */
(() => {
  "use strict";

  /* ---------------- DOM ---------------- */
  const canvas       = document.getElementById("stage");
  const ctx          = canvas.getContext("2d");
  const scoreValueEl = document.getElementById("scoreValue");
  const bestValueEl  = document.getElementById("bestValue");
  const shieldPillEl = document.getElementById("shieldPill");
  const shieldValueEl= document.getElementById("shieldValue");
  const startScreen  = document.getElementById("startScreen");
  const overScreen   = document.getElementById("overScreen");
  const startBtn     = document.getElementById("startBtn");
  const retryBtn     = document.getElementById("retryBtn");
  const finalScoreEl = document.getElementById("finalScore");
  const finalBestEl  = document.getElementById("finalBest");
  const newBestTagEl = document.getElementById("newBestTag");
  const overTitleEl  = document.getElementById("overTitle");
  const btnJump      = document.getElementById("btnJump");
  const btnSlide     = document.getElementById("btnSlide");
  const installBanner= document.getElementById("installBanner");
  const installBtn   = document.getElementById("installBtn");
  const dismissInstall = document.getElementById("dismissInstall");

  const HS_KEY = "cookieLabRun_highScore_v1";

  /* ---------------- Canvas sizing ---------------- */
  let DPR = Math.min(window.devicePixelRatio || 1, 2);
  let W = 0, H = 0; // CSS pixels
  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    W = rect.width;
    H = rect.height;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    groundY = H * 0.78;
  }
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", () => setTimeout(resize, 200));

  /* ---------------- Audio (procedural, no files) ---------------- */
  let actx = null;
  function ensureAudio() {
    if (!actx) {
      try { actx = new (window.AudioContext || window.webkitAudioContext)(); }
      catch (e) { actx = null; }
    }
  }
  function beep({ freq = 440, dur = 0.09, type = "square", vol = 0.05, slideTo = null }) {
    if (!actx) return;
    const osc = actx.createOscillator();
    const gain = actx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, actx.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, actx.currentTime + dur);
    gain.gain.setValueAtTime(vol, actx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
    osc.connect(gain).connect(actx.destination);
    osc.start();
    osc.stop(actx.currentTime + dur + 0.02);
  }
  const sfx = {
    jump:    () => beep({ freq: 340, slideTo: 620, dur: 0.12, type: "square", vol: 0.06 }),
    slide:   () => beep({ freq: 220, slideTo: 120, dur: 0.10, type: "sawtooth", vol: 0.04 }),
    collect: () => beep({ freq: 700, slideTo: 1100, dur: 0.09, type: "sine", vol: 0.05 }),
    shield:  () => beep({ freq: 500, slideTo: 900, dur: 0.25, type: "triangle", vol: 0.06 }),
    hit:     () => beep({ freq: 180, slideTo: 40, dur: 0.35, type: "sawtooth", vol: 0.09 }),
  };

  /* ---------------- Game constants ---------------- */
  const GRAVITY = 2600;
  const JUMP_VELOCITY = -980;
  const BASE_SPEED = 340;
  const MAX_SPEED = 900;
  const SPEED_RAMP = 6.2; // px/s^2 gained per second survived
  const PLAYER_X = 0.20; // fraction of width

  let groundY = 0;
  let state = "start"; // start | playing | over
  let elapsed = 0;
  let speed = BASE_SPEED;
  let score = 0;
  let bestScore = parseInt(localStorage.getItem(HS_KEY) || "0", 10);
  bestValueEl.textContent = bestScore;

  let spawnTimer = 0;
  let nextSpawnAt = 900;
  let obstacles = [];
  let collectibles = [];
  let particles = [];
  let bgOffsetFar = 0, bgOffsetMid = 0;

  /* ---------------- Player ---------------- */
  const player = {
    w: 54, h: 54,
    x: 0, y: 0,
    vy: 0,
    onGround: true,
    sliding: false,
    slideTimer: 0,
    jumpsLeft: 2,
    shieldTime: 0,
    hitFlash: 0,
    legPhase: 0,
    squash: 1,
  };

  function resetPlayer() {
    player.x = W * PLAYER_X;
    player.y = groundY - player.h;
    player.vy = 0;
    player.onGround = true;
    player.sliding = false;
    player.slideTimer = 0;
    player.jumpsLeft = 2;
    player.shieldTime = 0;
    player.hitFlash = 0;
    player.legPhase = 0;
    player.squash = 1;
  }

  function currentHitbox() {
    if (player.sliding) {
      return { x: player.x, y: player.y + player.h * 0.5, w: player.w * 1.05, h: player.h * 0.5 };
    }
    return { x: player.x + 6, y: player.y + 4, w: player.w - 12, h: player.h - 6 };
  }

  /* ---------------- Input ---------------- */
  function doJump() {
    if (state !== "playing") return;
    if (player.jumpsLeft > 0) {
      player.vy = JUMP_VELOCITY * (player.jumpsLeft === 2 ? 1 : 0.82);
      player.jumpsLeft -= 1;
      player.onGround = false;
      player.sliding = false;
      player.slideTimer = 0;
      player.squash = 1.25;
      sfx.jump();
    }
  }
  function startSlide() {
    if (state !== "playing") return;
    if (player.onGround) {
      player.sliding = true;
      player.slideTimer = 0.55;
      sfx.slide();
    } else {
      // fast-fall while airborne
      player.vy = Math.max(player.vy, 520);
    }
  }
  function endSlideKey() {
    // slide auto-ends via timer; key release does nothing special
  }

  window.addEventListener("keydown", (e) => {
    if (["Space", "ArrowUp"].includes(e.code)) { e.preventDefault(); handlePrimary(); }
    else if (e.code === "ArrowDown") { e.preventDefault(); startSlide(); }
    else if (e.code === "Enter") { handlePrimary(); }
  });

  function handlePrimary() {
    ensureAudio();
    if (state === "start") { startGame(); return; }
    if (state === "over") { startGame(); return; }
    doJump();
  }

  // Touch: tap anywhere = jump, swipe down = slide. Buttons for clarity too.
  let touchStartY = null, touchStartT = 0;
  canvas.addEventListener("touchstart", (e) => {
    ensureAudio();
    touchStartY = e.touches[0].clientY;
    touchStartT = performance.now();
  }, { passive: true });
  canvas.addEventListener("touchend", (e) => {
    if (state !== "playing") { handlePrimary(); return; }
    const dt = performance.now() - touchStartT;
    doJump();
  }, { passive: true });
  canvas.addEventListener("touchmove", (e) => {
    if (touchStartY == null || state !== "playing") return;
    const dy = e.touches[0].clientY - touchStartY;
    if (dy > 40) { startSlide(); touchStartY = null; }
  }, { passive: true });
  canvas.addEventListener("mousedown", () => { ensureAudio(); handlePrimary(); });

  btnJump.addEventListener("touchstart", (e) => { e.preventDefault(); ensureAudio(); handlePrimary(); }, { passive: false });
  btnJump.addEventListener("mousedown", () => { ensureAudio(); handlePrimary(); });
  btnSlide.addEventListener("touchstart", (e) => { e.preventDefault(); ensureAudio(); startSlide(); }, { passive: false });
  btnSlide.addEventListener("mousedown", () => { ensureAudio(); startSlide(); });

  startBtn.addEventListener("click", () => { ensureAudio(); startGame(); });
  retryBtn.addEventListener("click", () => { ensureAudio(); startGame(); });

  /* ---------------- Obstacle / collectible templates ---------------- */
  // types: 'low'  -> must jump (sits on ground)
  //        'high' -> must slide/duck under (floating beam)
  //        'wide' -> must jump, wider hitbox
  function spawnObstacle() {
    const roll = Math.random();
    let type;
    if (roll < 0.45) type = "low";
    else if (roll < 0.75) type = "high";
    else type = "wide";

    let ob;
    if (type === "low") {
      const h = 46 + Math.random() * 26;
      ob = { type, x: W + 40, y: groundY - h, w: 34, h, kind: pick(["flask", "crate"]) };
    } else if (type === "wide") {
      const h = 50;
      ob = { type, x: W + 40, y: groundY - h, w: 70, h, kind: "rack" };
    } else {
      const h = 30;
      const gap = 92; // gap under beam from ground
      ob = { type, x: W + 40, y: groundY - gap - h, w: 90, h, kind: "laser" };
    }
    obstacles.push(ob);
  }
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }

  function spawnCollectibleCluster() {
    const isFormula = Math.random() < 0.16;
    const baseY = groundY - (80 + Math.random() * 140);
    const count = isFormula ? 1 : 3 + ((Math.random() * 3) | 0);
    const arcH = 30 + Math.random() * 30;
    for (let i = 0; i < count; i++) {
      collectibles.push({
        x: W + 60 + i * 34,
        y: baseY - Math.sin((i / Math.max(1, count - 1)) * Math.PI) * arcH,
        r: isFormula ? 13 : 8,
        kind: isFormula ? "formula" : "molecule",
        bob: Math.random() * Math.PI * 2,
        taken: false,
      });
    }
  }

  /* ---------------- Game flow ---------------- */
  function startGame() {
    state = "playing";
    elapsed = 0;
    speed = BASE_SPEED;
    score = 0;
    obstacles = [];
    collectibles = [];
    particles = [];
    spawnTimer = 0;
    nextSpawnAt = 900;
    resetPlayer();
    startScreen.classList.add("hidden");
    overScreen.classList.add("hidden");
    scoreValueEl.textContent = "0";
    shieldPillEl.classList.remove("active");
  }

  function endGame() {
    state = "over";
    sfx.hit();
    const finalScoreInt = Math.floor(score);
    const isNew = finalScoreInt > bestScore;
    if (isNew) {
      bestScore = finalScoreInt;
      localStorage.setItem(HS_KEY, String(bestScore));
    }
    bestValueEl.textContent = bestScore;
    finalScoreEl.textContent = finalScoreInt;
    finalBestEl.textContent = bestScore;
    newBestTagEl.classList.toggle("hidden", !isNew);
    overTitleEl.textContent = isNew ? "สถิติใหม่สุดปัง!" : "แล็บระเบิด!";
    overScreen.classList.remove("hidden");
    // explosion particles at player
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 120 + Math.random() * 260;
      particles.push({
        x: player.x + player.w / 2, y: player.y + player.h / 2,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80,
        life: 0.5 + Math.random() * 0.5, age: 0,
        color: pick(["#f59e0b", "#f43f5e", "#fde68a"]),
        r: 3 + Math.random() * 4,
      });
    }
  }

  /* ---------------- Update ---------------- */
  function update(dt) {
    if (state !== "playing") return;
    elapsed += dt;
    speed = Math.min(MAX_SPEED, BASE_SPEED + elapsed * SPEED_RAMP);
    score += dt * (speed / 10);

    bgOffsetFar = (bgOffsetFar + dt * speed * 0.18) % 400;
    bgOffsetMid = (bgOffsetMid + dt * speed * 0.42) % 300;

    // player physics
    player.vy += GRAVITY * dt;
    player.y += player.vy * dt;
    if (player.y >= groundY - player.h) {
      player.y = groundY - player.h;
      if (!player.onGround) { player.squash = 0.78; }
      player.vy = 0;
      player.onGround = true;
      player.jumpsLeft = 2;
    } else {
      player.onGround = false;
    }
    player.squash += (1 - player.squash) * Math.min(1, dt * 10);

    if (player.sliding) {
      player.slideTimer -= dt;
      if (player.slideTimer <= 0) player.sliding = false;
    }
    if (player.onGround && !player.sliding) player.legPhase += dt * (8 + speed / 90);

    if (player.hitFlash > 0) player.hitFlash -= dt;
    if (player.shieldTime > 0) {
      player.shieldTime -= dt;
      shieldPillEl.classList.add("active");
      shieldValueEl.textContent = player.shieldTime.toFixed(1) + "s";
      if (player.shieldTime <= 0) shieldPillEl.classList.remove("active");
    }

    // spawn
    spawnTimer += dt * 1000;
    if (spawnTimer >= nextSpawnAt) {
      spawnTimer = 0;
      nextSpawnAt = Math.max(520, 1150 - elapsed * 10) + Math.random() * 260;
      spawnObstacle();
      if (Math.random() < 0.7) spawnCollectibleCluster();
    }

    // move obstacles
    for (const ob of obstacles) ob.x -= speed * dt;
    obstacles = obstacles.filter(ob => ob.x + ob.w > -20);

    // move collectibles
    for (const c of collectibles) { c.x -= speed * dt; c.bob += dt * 5; }
    collectibles = collectibles.filter(c => !c.taken && c.x > -30);

    // particles
    for (const p of particles) {
      p.age += dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += 900 * dt;
    }
    particles = particles.filter(p => p.age < p.life);

    // collisions: obstacles
    const hb = currentHitbox();
    for (const ob of obstacles) {
      if (rectsOverlap(hb, ob)) {
        if (player.shieldTime > 0) {
          // shield absorbs: remove obstacle, small shake
          ob.x = -9999;
          player.hitFlash = 0.2;
        } else {
          endGame();
          return;
        }
      }
    }
    // collisions: collectibles
    for (const c of collectibles) {
      if (c.taken) continue;
      const dx = (hb.x + hb.w / 2) - c.x;
      const dy = (hb.y + hb.h / 2) - c.y;
      const dist = Math.hypot(dx, dy);
      if (dist < c.r + Math.min(hb.w, hb.h) / 2.2) {
        c.taken = true;
        if (c.kind === "formula") {
          player.shieldTime = 5;
          sfx.shield();
          score += 25;
        } else {
          score += 10;
          sfx.collect();
        }
      }
    }

    scoreValueEl.textContent = Math.floor(score);
  }

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  /* ---------------- Draw ---------------- */
  function draw() {
    ctx.clearRect(0, 0, W, H);
    drawBackground();
    drawGround();
    for (const c of collectibles) drawCollectible(c);
    for (const ob of obstacles) drawObstacle(ob);
    drawPlayer();
    drawParticles();
    if (state !== "playing") drawIdleGlow();
  }

  function drawBackground() {
    // sky gradient
    const g = ctx.createLinearGradient(0, 0, 0, groundY);
    g.addColorStop(0, "#0a0f1e");
    g.addColorStop(1, "#111c34");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, groundY);

    // far shelves with jars (parallax)
    ctx.globalAlpha = 0.55;
    for (let i = -1; i < W / 200 + 2; i++) {
      const x = i * 200 - (bgOffsetFar % 200);
      const shelfY = groundY * 0.30;
      ctx.fillStyle = "#1b2947";
      ctx.fillRect(x, shelfY, 160, 8);
      for (let j = 0; j < 3; j++) {
        const jx = x + 14 + j * 48;
        ctx.fillStyle = ["#2dd4bf", "#f59e0b", "#f43f5e"][j % 3];
        ctx.globalAlpha = 0.35;
        ctx.fillRect(jx, shelfY - 22, 14, 22);
        ctx.globalAlpha = 0.55;
      }
    }
    ctx.globalAlpha = 1;

    // mid pipes
    ctx.globalAlpha = 0.5;
    for (let i = -1; i < W / 260 + 2; i++) {
      const x = i * 260 - (bgOffsetMid % 260);
      ctx.strokeStyle = "#28406b";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x, groundY * 0.55);
      ctx.lineTo(x + 180, groundY * 0.55);
      ctx.stroke();
      ctx.fillStyle = "#28406b";
      ctx.beginPath();
      ctx.arc(x + 180, groundY * 0.55, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // encroaching fire glow from left (the exploding oven/lab chasing you)
    const fireW = 90 + Math.sin(elapsed * 3) * 10;
    const fg = ctx.createLinearGradient(0, 0, fireW, 0);
    fg.addColorStop(0, "rgba(244,63,94,0.35)");
    fg.addColorStop(1, "rgba(244,63,94,0)");
    ctx.fillStyle = fg;
    ctx.fillRect(0, 0, fireW, groundY);
  }

  function drawGround() {
    ctx.fillStyle = "#0d1730";
    ctx.fillRect(0, groundY, W, H - groundY);
    ctx.strokeStyle = "rgba(45,212,191,0.5)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(W, groundY);
    ctx.stroke();
    // tile ticks
    ctx.strokeStyle = "rgba(148,163,184,0.18)";
    ctx.lineWidth = 1;
    const tileW = 44;
    const offset = (bgOffsetMid * 1.4) % tileW;
    for (let x = -offset; x < W; x += tileW) {
      ctx.beginPath();
      ctx.moveTo(x, groundY + 4);
      ctx.lineTo(x - 14, H);
      ctx.stroke();
    }
  }

  function drawPlayer() {
    const hb = currentHitbox();
    if (DEBUG_HITBOX) {
      ctx.strokeStyle = "#f00";
      ctx.strokeRect(hb.x, hb.y, hb.w, hb.h);
    }

    ctx.save();
    const cx = player.x + player.w / 2;
    const cy = player.y + player.h / 2;
    const squashY = player.squash;
    const squashX = 1 + (1 - player.squash) * 0.6;

    ctx.translate(cx, cy);
    ctx.scale(squashX, squashY);
    ctx.translate(-cx, -cy);

    if (player.sliding) {
      ctx.translate(0, player.h * 0.28);
    }

    // shield aura
    if (player.shieldTime > 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, player.w * 0.72, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(125,211,252,${0.5 + 0.3 * Math.sin(elapsed * 12)})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    if (player.hitFlash > 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, player.w * 0.75, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(244,63,94,0.35)";
      ctx.fill();
    }

    // legs (simple bobbing)
    const legOffset = player.onGround && !player.sliding ? Math.sin(player.legPhase) * 8 : 0;
    ctx.fillStyle = "#8b5e2d";
    const legY = player.y + player.h - 6;
    ctx.fillRect(cx - 14 + legOffset, legY, 8, 10);
    ctx.fillRect(cx + 6 - legOffset, legY, 8, 10);

    // cookie body
    const r = player.sliding ? player.w * 0.42 : player.w * 0.48;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r, player.sliding ? r * 0.62 : r, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#c48c4a";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#8b5e2d";
    ctx.stroke();

    // choc chips
    ctx.fillStyle = "#4a2c1a";
    const chips = [[-0.35, -0.1], [0.15, -0.3], [0.3, 0.15], [-0.1, 0.35], [-0.4, 0.25]];
    for (const [ox, oy] of chips) {
      ctx.beginPath();
      ctx.arc(cx + ox * r, cy + oy * r * (player.sliding ? 0.6 : 1), r * 0.11, 0, Math.PI * 2);
      ctx.fill();
    }

    // goggles (lab-hero touch)
    const gy = cy - r * (player.sliding ? 0.35 : 0.55);
    const gr = r * 0.32;
    for (const dx of [-r * 0.42, r * 0.42]) {
      ctx.beginPath();
      ctx.arc(cx + dx, gy, gr, 0, Math.PI * 2);
      ctx.fillStyle = "#e2e8f0";
      ctx.fill();
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + dx, gy, gr * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = "#2dd4bf";
      ctx.fill();
    }
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.42 + gr, gy);
    ctx.lineTo(cx + r * 0.42 - gr, gy);
    ctx.stroke();

    ctx.restore();
  }

  function drawObstacle(ob) {
    ctx.save();
    if (ob.kind === "flask") {
      ctx.fillStyle = "#38507e";
      ctx.fillRect(ob.x, ob.y, ob.w, ob.h);
      ctx.fillStyle = "#f43f5e";
      ctx.fillRect(ob.x + 4, ob.y + ob.h * 0.4, ob.w - 8, ob.h * 0.55);
      ctx.strokeStyle = "#9fb3d9";
      ctx.lineWidth = 2;
      ctx.strokeRect(ob.x, ob.y, ob.w, ob.h);
      ctx.fillStyle = "#9fb3d9";
      ctx.fillRect(ob.x + ob.w * 0.35, ob.y - 8, ob.w * 0.3, 10);
    } else if (ob.kind === "crate") {
      ctx.fillStyle = "#5b4632";
      ctx.fillRect(ob.x, ob.y, ob.w, ob.h);
      ctx.strokeStyle = "#2c2116";
      ctx.lineWidth = 3;
      ctx.strokeRect(ob.x, ob.y, ob.w, ob.h);
      ctx.beginPath();
      ctx.moveTo(ob.x, ob.y); ctx.lineTo(ob.x + ob.w, ob.y + ob.h);
      ctx.moveTo(ob.x + ob.w, ob.y); ctx.lineTo(ob.x, ob.y + ob.h);
      ctx.strokeStyle = "#2c2116";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#f59e0b";
      ctx.font = "bold 14px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("!", ob.x + ob.w / 2, ob.y + ob.h / 2 + 5);
    } else if (ob.kind === "rack") {
      ctx.fillStyle = "#38507e";
      ctx.fillRect(ob.x, ob.y + ob.h - 8, ob.w, 8);
      const n = 4;
      for (let i = 0; i < n; i++) {
        const tx = ob.x + 8 + i * ((ob.w - 16) / (n - 1));
        ctx.strokeStyle = "#9fb3d9";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(tx, ob.y + ob.h - 8);
        ctx.lineTo(tx, ob.y + 6);
        ctx.stroke();
        ctx.fillStyle = i % 2 === 0 ? "#2dd4bf" : "#f59e0b";
        ctx.beginPath();
        ctx.arc(tx, ob.y + 6, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (ob.kind === "laser") {
      const glow = 0.6 + 0.4 * Math.sin(elapsed * 20);
      ctx.fillStyle = `rgba(244,63,94,${glow})`;
      ctx.fillRect(ob.x, ob.y + ob.h * 0.4, ob.w, ob.h * 0.25);
      ctx.fillStyle = "#38507e";
      ctx.fillRect(ob.x - 6, ob.y - 4, 10, ob.h + 8);
      ctx.fillRect(ob.x + ob.w - 4, ob.y - 4, 10, ob.h + 8);
    }
    ctx.restore();
  }

  function drawCollectible(c) {
    const y = c.y + Math.sin(c.bob) * 4;
    ctx.save();
    if (c.kind === "formula") {
      ctx.translate(c.x, y);
      ctx.rotate(Math.sin(elapsed * 2) * 0.15);
      ctx.fillStyle = "#fde68a";
      ctx.fillRect(-11, -14, 22, 28);
      ctx.strokeStyle = "#b45309";
      ctx.lineWidth = 2;
      ctx.strokeRect(-11, -14, 22, 28);
      ctx.strokeStyle = "#b45309";
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(-7, -6 + i * 6);
        ctx.lineTo(7, -6 + i * 6);
        ctx.stroke();
      }
      // glow ring
      ctx.beginPath();
      ctx.arc(0, 0, 20 + Math.sin(elapsed * 6) * 2, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(253,230,138,0.5)";
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(c.x, y, c.r, 0, Math.PI * 2);
      ctx.fillStyle = "#5eead4";
      ctx.shadowColor = "#2dd4bf";
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#0f766e";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      const t = 1 - p.age / p.life;
      ctx.globalAlpha = Math.max(0, t);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * t, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawIdleGlow() {
    // subtle vignette so overlays pop
    const g = ctx.createRadialGradient(W/2, H/2, H*0.2, W/2, H/2, H*0.8);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.35)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  const DEBUG_HITBOX = false;

  /* ---------------- Main loop ---------------- */
  let lastT = performance.now();
  function loop(t) {
    const dt = Math.min(0.033, (t - lastT) / 1000);
    lastT = t;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  /* ---------------- PWA install prompt ---------------- */
  let deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (!localStorage.getItem("cookieLabRun_installDismissed")) {
      installBanner.classList.remove("hidden");
    }
  });
  installBtn.addEventListener("click", async () => {
    installBanner.classList.add("hidden");
    if (deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
    }
  });
  dismissInstall.addEventListener("click", () => {
    installBanner.classList.add("hidden");
    localStorage.setItem("cookieLabRun_installDismissed", "1");
  });

  /* ---------------- Boot ---------------- */
  resize();
  resetPlayer();
  requestAnimationFrame(loop);
})();
