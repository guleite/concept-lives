/* ==========================================================================
   Concept Lives — animação de fundo "Transmissão"
   Uma malha de pontos (a audiência) que acende em amarelo quando as ondas
   de transmissão saem do balão "O" da Concept. O cursor ilumina os pontos
   por perto e um clique dispara uma nova onda. Balões de chat sobem ao fundo.
   ========================================================================== */
(function () {
  "use strict";

  var TAU = Math.PI * 2;

  function start(canvas, opts) {
    opts = Object.assign(
      {
        spacing: 26,          // distância entre pontos
        every: 2600,          // ms entre ondas automáticas
        speed: 175,           // px/s
        width: 48,            // espessura da onda
        intensity: 1,
        fps: 60,
        mouse: true,
        emitter: function (w, h) { return { x: w * 0.7, y: h * 0.5 }; },
      },
      opts || {}
    );

    var ctx = canvas.getContext("2d");
    var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    var W = 0, H = 0, DPR = 1, dots = [], rings = [];
    var mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999 };
    var last = 0, lastRing = -99999, raf = 0, running = true;

    function build() {
      DPR = Math.min(window.devicePixelRatio || 1, 2);
      W = canvas.clientWidth || window.innerWidth;
      H = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.round(W * DPR);
      canvas.height = Math.round(H * DPR);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      var s = W < 640 ? opts.spacing * 0.85 : opts.spacing;
      var cols = Math.ceil(W / s) + 1, rows = Math.ceil(H / s) + 1;
      var ox = (W - (cols - 1) * s) / 2, oy = (H - (rows - 1) * s) / 2;
      dots = new Array(cols * rows);
      var k = 0;
      for (var j = 0; j < rows; j++)
        for (var i = 0; i < cols; i++) dots[k++] = { x: ox + i * s, y: oy + j * s, b: 0, jit: Math.random() };
    }

    function maxRadius(x, y) {
      return Math.hypot(Math.max(x, W - x), Math.max(y, H - y)) + 60;
    }

    function pulse(x, y, strength) {
      if (x == null) { var e = opts.emitter(W, H); x = e.x; y = e.y; }
      rings.push({ x: x, y: y, r: 0, max: maxRadius(x, y), s: strength == null ? 1 : strength });
      if (rings.length > 9) rings.shift();
    }

    function draw(dt) {
      for (var n = 0; n < rings.length; n++) rings[n].r += opts.speed * dt * (rings[n].s > 1.2 ? 2.2 : 1);
      rings = rings.filter(function (r) { return r.r < r.max; });
      mouse.x += (mouse.tx - mouse.x) * 0.14;
      mouse.y += (mouse.ty - mouse.y) * 0.14;

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = "rgba(92, 94, 88, 0.42)";
      ctx.beginPath();
      var lit = [];
      var wInv = 1 / opts.width;
      for (var i = 0; i < dots.length; i++) {
        var d = dots[i], b = 0, px = 0, py = 0;
        for (var r = 0; r < rings.length; r++) {
          var R = rings[r];
          var dx = d.x - R.x, dy = d.y - R.y;
          var dist = Math.sqrt(dx * dx + dy * dy) || 1;
          var k = (dist - R.r) * wInv;
          if (k > -2.4 && k < 2.4) {
            var g = Math.exp(-k * k) * (1 - R.r / R.max) * R.s;
            b += g;
            px += (dx / dist) * g * 6;
            py += (dy / dist) * g * 6;
          }
        }
        if (opts.mouse) {
          var mx = d.x - mouse.x, my = d.y - mouse.y, m2 = mx * mx + my * my;
          if (m2 < 19600) {
            var md = Math.sqrt(m2) || 1, f = 1 - md / 140;
            b += f * 0.85;
            px -= (mx / md) * f * 5;
            py -= (my / md) * f * 5;
          }
        }
        b = Math.min(1, b * opts.intensity);
        d.b += (b - d.b) * 0.22;
        var x = d.x + px, y = d.y + py;
        if (d.b < 0.05) ctx.rect(x - 0.75, y - 0.75, 1.5, 1.5);
        else lit.push(x, y, d.b);
      }
      ctx.fill();

      for (var q = 0; q < lit.length; q += 3) {
        var bb = lit[q + 2];
        ctx.fillStyle = "rgba(240, 196, 18," + (0.18 + bb * 0.82).toFixed(3) + ")";
        ctx.beginPath();
        ctx.arc(lit[q], lit[q + 1], 0.9 + bb * 1.7, 0, TAU);
        ctx.fill();
      }

      ctx.lineWidth = 1;
      for (var z = 0; z < rings.length; z++) {
        var RR = rings[z];
        ctx.strokeStyle = "rgba(240, 196, 18," + (0.13 * (1 - RR.r / RR.max) * Math.min(1, RR.s)).toFixed(3) + ")";
        ctx.beginPath();
        ctx.arc(RR.x, RR.y, RR.r, 0, TAU);
        ctx.stroke();
      }
    }

    function frame(t) {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      if (t - last < 1000 / opts.fps - 1) return;
      var dt = Math.min((t - last) / 1000, 0.1);
      last = t;
      if (t - lastRing > opts.every) { pulse(); lastRing = t; }
      draw(dt);
    }

    var rt;
    function onResize() {
      clearTimeout(rt);
      rt = setTimeout(function () { build(); if (reduce) staticFrame(); }, 120);
    }
    function onMove(e) { mouse.tx = e.clientX; mouse.ty = e.clientY; }
    function onLeave() { mouse.tx = mouse.ty = -9999; }
    function onDown(e) {
      // Clique no fundo (fora de campos e botões) dispara uma onda.
      if (e.target.closest && e.target.closest("a,button,input,textarea,label,iframe,.card,.chat,.dl-card")) return;
      pulse(e.clientX, e.clientY, 0.9);
    }
    function staticFrame() {
      var e = opts.emitter(W, H);
      rings = [
        { x: e.x, y: e.y, r: Math.min(W, H) * 0.35, max: maxRadius(e.x, e.y), s: 1 },
        { x: e.x, y: e.y, r: Math.min(W, H) * 0.7, max: maxRadius(e.x, e.y), s: 1 },
      ];
      for (var i = 0; i < 12; i++) draw(0);
    }

    build();
    window.addEventListener("resize", onResize);
    if (reduce) {
      staticFrame();
    } else {
      if (opts.mouse) {
        window.addEventListener("pointermove", onMove, { passive: true });
        document.addEventListener("pointerleave", onLeave);
        window.addEventListener("pointerdown", onDown);
      }
      raf = requestAnimationFrame(frame);
    }

    return {
      pulse: function (x, y, s) { if (!reduce) pulse(x, y, s); },
      stop: function () {
        running = false;
        cancelAnimationFrame(raf);
        window.removeEventListener("resize", onResize);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerdown", onDown);
      },
    };
  }

  /* Balões de chat que sobem pelo fundo, com palavras do universo Concept. */
  function bubbles(container, words, opts) {
    opts = Object.assign({ every: 1700, max: 9 }, opts || {});
    if (!container || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) return function () {};
    var bag = [];
    function next() {
      if (!bag.length) bag = words.slice().sort(function () { return Math.random() - 0.5; });
      return bag.pop();
    }
    function spawn() {
      if (document.hidden || container.childElementCount >= opts.max) return;
      var el = document.createElement("span");
      var roll = Math.random();
      el.className = "float-bubble" + (roll < 0.07 ? " float-bubble--y" : roll < 0.22 ? " float-bubble--ghost" : "");
      el.textContent = next();
      var depth = Math.random();
      el.style.setProperty("--x", (opts.zone ? opts.zone() : Math.random() * 92 + 1).toFixed(1) + "%");
      el.style.setProperty("--d", (15 + depth * 12).toFixed(1) + "s");
      el.style.setProperty("--s", (0.72 + (1 - depth) * 0.42).toFixed(2));
      el.style.setProperty("--o", (0.25 + (1 - depth) * 0.35).toFixed(2));
      el.style.setProperty("--blur", depth > 0.72 ? "2px" : "0px");
      el.style.setProperty("--sway", ((Math.random() - 0.5) * 120).toFixed(0) + "px");
      el.addEventListener("animationend", function () { el.remove(); });
      container.appendChild(el);
    }
    for (var i = 0; i < 4; i++) setTimeout(spawn, i * 450);
    var id = setInterval(spawn, opts.every);
    return function () { clearInterval(id); };
  }

  window.ConceptBG = { start: start, bubbles: bubbles };
})();
