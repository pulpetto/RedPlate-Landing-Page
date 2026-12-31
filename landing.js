const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

/* Menu */
const menu = $(".menu-toggle");
const nav = $("#navigation");

function setMenu(open) {
  menu.setAttribute("aria-expanded", String(open));
  nav.classList.toggle("is-open", open);
}

menu.hidden = false;
menu.addEventListener("click", (event) => {
  const opening = !nav.classList.contains("is-open");
  setMenu(opening);
  if (opening && event.detail === 0) $("a", nav).focus();
});
document.addEventListener("click", (event) => {
  if (!menu.contains(event.target)) setMenu(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && nav.classList.contains("is-open")) {
    setMenu(false);
    menu.focus();
  }
});
document.addEventListener("focusin", (event) => {
  if (!event.target.closest(".topbar")) setMenu(false);
});

/* Phones go straight to their store. Everything else goes to the download section. */
const [apple, google] = $$(".hero .store");
const store = /iPhone|iPad|iPod/.test(navigator.userAgent) ? apple : /Android/.test(navigator.userAgent) ? google : null;
if (store) for (const link of $$(".download-button, .get-app")) link.href = store.href;

/* Playable battle. Poses and timing follow the app's own battle stage. */
const arena = $(".arena");
const canvas = $("#stage");
const ctx = canvas.getContext("2d");
const rows = $$(".set:not(.set-head)");
const logs = rows.map((row) => $("button", row));
const status = $("#battle-status");
const foes = ["Hellhound", "Devil", "Dragon", "Demon"];
const HERO = { guard: 0, breathe: 1, blink: 2, windup: 3, dash: 4, strike: 5, raised: 6, slam: 7, evade: 8, roar: 9, inhale: 10, chamber: 11, takeoff: 12, downswing: 13, land: 14 };
const FOE = { guard: 0, breathe: 1, blink: 2, hit: 6, recover: 7 };
const PUNCH = { launch: 90, impact: 220, recover: 440, end: 820, distance: 49 };
const SLAM = { launch: 165, impact: 410, recover: 700, end: 1150, distance: 24, heavy: true };
const DETAIL = 4;
const sprites = {};
const small = window.matchMedia("(max-width: 740px)");

let view = { w: 240, h: 84, zoom: 1, gap: 66 };
let round = 0;
let logged = 0;
let attack = null;
let queued = [];
let fallen = null;
let entered = -1e4;
let visible = false;
let loop = 0;

function sprite(name) {
  if (!sprites[name]) {
    sprites[name] = new Image();
    sprites[name].onload = () => paint(performance.now());
    sprites[name].src = `./assets/battle/${name}.png`;
  }
  return sprites[name];
}

function fit() {
  view = small.matches ? { w: 176, h: 108, zoom: 1.08, gap: 43 } : { w: 240, h: 84, zoom: .96, gap: 62 };
  canvas.width = view.w * DETAIL;
  canvas.height = view.h * DETAIL;
  paint(performance.now());
}

const clamp = (value) => Math.min(1, Math.max(0, value));
const between = (time, start, length) => clamp((time - start) / length);
const ease = (value) => 1 - (1 - value) ** 3;

function actor(image, column, width, height, anchor, x, lift, scale = 1, filter = "none") {
  if (!image.naturalWidth) return;
  ctx.filter = filter;
  ctx.drawImage(image, column * width, 0, width, height, Math.round(x) - anchor * scale, -Math.round(lift) - 62 * scale, 96 * scale, 64 * scale);
  ctx.filter = "none";
}

function shadow(x, width) {
  ctx.fillStyle = "rgb(12 8 20 / .45)";
  ctx.fillRect(Math.round(x) - width, -2, width * 2, 4);
  ctx.fillRect(Math.round(x) - width * .8, -3, width * 1.6, 6);
}

function burst(x, y, age, heavy) {
  if (age < 0 || age > 420) return;
  const t = age / 420;
  const count = heavy ? 18 : 11;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + i;
    const reach = (heavy ? 40 : 25) * ease(t) * (.6 + (i % 3) * .2);
    const size = Math.ceil((heavy ? 5 : 4) * (1 - t));
    ctx.fillStyle = ["#fffaca", "#ffcf34", "#ff5623"][i % 3];
    ctx.fillRect(Math.round(x + Math.cos(angle) * reach), Math.round(y + Math.sin(angle) * reach * .8), size, size);
  }
}

function paint(now) {
  const { w, h, zoom, gap } = view;
  const bg = sprite("cinderfall");
  const gorilla = sprite("gorilla");
  const foe = sprite(foes[round].toLowerCase());
  const move = attack?.move;
  const time = attack ? now - attack.start : 0;
  const since = attack ? time - move.impact : -1;
  const beat = calm.matches ? 0 : Math.floor(now / 110);

  ctx.setTransform(DETAIL, 0, 0, DETAIL, 0, 0);
  ctx.imageSmoothingEnabled = false;
  if (bg.naturalWidth) {
    const cover = Math.max(w / 240, h / 88);
    ctx.drawImage(bg, (w - 240 * cover) / 2, h - 88 * cover, 240 * cover, 88 * cover);
  }

  // Embers drift up behind the fighters.
  for (let i = 0; i < 16; i++) {
    const y = h - ((i * 33 + beat * (.35 + (i % 4) * .12)) % h);
    ctx.fillStyle = i % 3 ? "#ff7a2a" : "#ffd04a";
    ctx.fillRect(Math.round((i * 61) % w + Math.sin(beat / 9 + i) * 3), Math.round(y), 1, 1);
  }

  ctx.translate(w / 2, h * .885);
  ctx.scale(zoom, zoom);
  if (since >= 0 && since < 200 && !calm.matches) {
    const shake = (1 - since / 200) * (move.heavy ? 3 : 1.2);
    ctx.translate(Math.round(shake * Math.sin(now * .12)), Math.round(shake * Math.sin(now * .07)));
  }

  // Monster
  let foeX = gap + (1 - ease(between(now, entered, 500))) * 90;
  let foeLift = 0;
  let foePose = beat % 24 === 13 ? FOE.blink : beat % 10 < 5 ? FOE.guard : FOE.breathe;
  let foeFilter = "none";
  if (since >= 0) {
    foeX += (ease(between(time, move.impact + 52, 135)) - ease(between(time, move.impact + 240, 250))) * (move.heavy ? 17 : 9);
    foeLift = Math.sin(between(time, move.impact + 45, move.heavy ? 340 : 215) * Math.PI) * (move.heavy ? 12 : 5);
    foePose = since < 220 ? FOE.hit : since < 440 ? FOE.recover : FOE.guard;
    if (since < 85) foeFilter = "brightness(0) invert(1)";
  }
  const dying = fallen === null ? 0 : between(now, fallen, 700);
  if (dying < 1) {
    if (dying) {
      foePose = FOE.hit;
      foeX += 10 * dying;
      ctx.globalAlpha = Math.floor(dying * 14) % 2 ? .15 : 1 - dying * .6;
    }
    shadow(foeX, 21);
    actor(foe, foePose, 96, 64, 56, foeX, foeLift, 1, foeFilter);
    ctx.globalAlpha = 1;
  }

  // Gorilla
  let x = -gap;
  let lift = 0;
  let pose = beat % 24 === 13 ? HERO.blink : [0, 0, 0, 0, 10, 10, 1, 1, 1, 10, 10, 0][beat % 12];
  if (attack) {
    const advance = between(time, move.launch, move.impact - move.launch) ** 1.4;
    const retreat = between(time, move.recover, move.heavy ? 285 : 225);
    const hop = Math.sin(retreat * Math.PI);
    x += (gap * 2 - move.distance) * advance * (1 - ease(retreat)) - 5 * (1 - advance) * between(time, 0, move.launch);
    lift = (move.heavy ? 14 : 4) * Math.sin(advance * Math.PI) + 7 * hop;
    if (time < move.launch) pose = HERO.windup;
    else if (advance < 1) pose = move.heavy ? (advance < .3 ? HERO.takeoff : advance < .75 ? HERO.raised : HERO.downswing) : advance < .52 ? HERO.dash : HERO.chamber;
    else if (time < move.recover) pose = move.heavy ? HERO.slam : HERO.strike;
    else if (retreat < .94) pose = HERO.evade;
    else pose = HERO.land;
  } else if (fallen !== null) {
    pose = beat % 8 < 5 ? HERO.roar : HERO.raised;
  }
  shadow(x, 23);
  actor(gorilla, pose, 192, 128, 40, x, lift);

  if (since >= 0) {
    burst(gap - 12, move.heavy ? -16 : -26, since, move.heavy);
    const rise = between(since, 0, 800);
    if (rise < 1) {
      ctx.font = `${move.heavy ? 20 : 15}px "Jersey 10"`;
      ctx.textAlign = "center";
      ctx.fillStyle = "#000";
      const y = Math.round(-46 - 10 * ease(rise));
      ctx.fillText(attack.label, gap + 1, y + 1);
      ctx.fillStyle = move.heavy ? "#ffcf34" : "#fff";
      ctx.fillText(attack.label, gap, y);
    }
  }
}

function tick(now) {
  loop = 0;
  if (attack && now - attack.start >= attack.move.impact && !attack.landed) {
    attack.landed = true;
    $(".health i").style.width = `${100 - (100 * attack.hit) / rows.length}%`;
    status.textContent = attack.hit < rows.length ? `Set ${attack.hit} landed. ${rows.length - attack.hit} to go.` : "";
  }
  if (attack && attack.hit === rows.length && now - attack.start > attack.move.impact + 350 && fallen === null) {
    fallen = now;
    status.textContent = `${foes[round]} defeated.`;
    setTimeout(win, 1000);
  }
  if (attack && now - attack.start >= attack.move.end) attack = null;
  if (!attack && queued.length) attack = { ...queued.shift(), start: now };
  paint(now);
  run();
}

function run() {
  const busy = attack || queued.length;
  if (!loop && (busy || (visible && !calm.matches))) loop = requestAnimationFrame(tick);
}

function showSets() {
  rows.forEach((row, i) => {
    row.classList.toggle("is-next", i === logged);
    row.classList.toggle("is-done", i < logged);
    logs[i].disabled = i !== logged;
    logs[i].textContent = i < logged ? "Done" : "Log set";
  });
}

function win() {
  arena.classList.add("is-won");
  $(".victory").focus({ preventScroll: true });
}

logs.forEach((button, i) => {
  button.addEventListener("click", () => {
    logged = i + 1;
    const last = logged === rows.length;
    queued.push({ move: last ? SLAM : PUNCH, hit: logged, label: last ? "New PR!" : ["+1 rep", "+5 lb"][i] });
    showSets();
    if (!last) logs[logged].focus({ preventScroll: true });
    run();
  });
});

$(".again").addEventListener("click", () => {
  round = (round + 1) % foes.length;
  logged = 0;
  fallen = null;
  entered = performance.now();
  for (const label of $$("[data-foe]")) label.textContent = foes[round];
  $(".health i").style.width = "100%";
  arena.classList.remove("is-won");
  showSets();
  logs[0].focus({ preventScroll: true });
  paint(calm.matches ? entered + 1000 : entered);
  run();
});

new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  run();
}).observe(canvas);
small.addEventListener("change", fit);
calm.addEventListener("change", run);
showSets();
fit();

/* Watch the gorilla grow */
const gorilla = $(".gorilla");
const stages = $$(".stages button");
let growing = 0;

function evolve(index, flash = true) {
  const button = stages[index];
  stages.forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
  $("#stage-name").textContent = $("img", button).alt;
  $("#stage-time").textContent = button.dataset.time;
  gorilla.setAttribute("aria-label", `Your gorilla as a ${$("img", button).alt}`);
  gorilla.style.backgroundImage = `url("./assets/idle/${index + 1}.png")`;
  if (flash && !calm.matches) {
    gorilla.classList.add("is-evolving");
    setTimeout(() => gorilla.classList.remove("is-evolving"), 110);
  }
}

function stopGrowing() {
  clearInterval(growing);
  growing = 0;
}

stages.forEach((button, i) => {
  button.addEventListener("click", () => {
    stopGrowing();
    evolve(i);
  });
});

if (!calm.matches) {
  evolve(0, false);
  const watcher = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    watcher.disconnect();
    // Load every stage first so none of them flickers in.
    for (let i = 2; i <= stages.length; i++) new Image().src = `./assets/idle/${i}.png`;
    let stage = 0;
    growing = setInterval(() => {
      evolve(++stage);
      if (stage === stages.length - 1) stopGrowing();
    }, 900);
  }, { threshold: .6 });
  watcher.observe($(".lair"));
}
