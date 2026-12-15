/* Микро-анимации без библиотек: индикатор вкладок, направление слайда, счётчик, магнит, подсветка, морфинг меню, тост «Отменить». */
(function () {
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia && matchMedia('(hover:hover) and (pointer:fine)').matches;
  var last = {};   // прошлое положение активной вкладки и индекс, по классу контейнера

  // 02 + 09: после перерисовки вкладок двигаем индикатор со старого места на новое и сдвигаем содержимое в сторону переключения
  function tabs(box) {
    var kind = box.classList.contains('cat-tabs') ? 'cat' : 'pkg';
    var all = [].slice.call(box.querySelectorAll('[role=tab]')), on = box.querySelector('.on');
    if (!on || !on.offsetWidth || box.querySelector('.fx-ind')) return;
    var i = all.indexOf(on), prev = last[kind];
    var ind = document.createElement('i'); ind.className = 'fx-ind'; box.appendChild(ind); box.classList.add('fx-on');
    function put(r) { ind.style.width = r.w + 'px'; ind.style.height = r.h + 'px'; ind.style.top = r.t + 'px'; ind.style.left = r.l + 'px'; }
    var now = { l: on.offsetLeft, t: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight, i: i, k: all.length };
    if (prev && prev.k === now.k && !reduce) {
      ind.style.transition = 'none'; put(prev); ind.style.transform = 'none'; ind.offsetWidth; ind.style.transition = '';
      requestAnimationFrame(function () { put(now); });
      var next = kind === 'cat' ? box.nextElementSibling : document.getElementById('packagesGrid');
      if (next && prev.i !== i) {
        var c = 'fx-from-' + (i > prev.i ? 'r' : 'l');
        next.classList.remove('fx-slide'); next.classList.add(c); next.offsetWidth; next.classList.add('fx-slide');
        requestAnimationFrame(function () { next.classList.remove(c); });
      }
    } else put(now);
    last[kind] = now;
  }

  addEventListener('resize', function () {   // ширины вкладок изменились: ставим индикатор заново, без движения
    [].forEach.call(document.querySelectorAll('.cat-tabs,.pkg-tabs'), function (b) { var i = b.querySelector('.fx-ind'); if (i) { i.remove(); b.classList.remove('fx-on'); last = {}; tabs(b); } });
  });

  // 03: счётчик чисел (количество игр на вкладках каталога плавно меняется)
  var nums = {};
  function counters(box) {
    [].forEach.call(box.querySelectorAll('.cat-tab span'), function (s, idx) {
      var to = parseInt(s.textContent, 10); if (isNaN(to)) return;
      var from = nums[idx], now = performance.now(); nums[idx] = to;
      if (from == null || from === to || reduce) return;
      (function step(t) { var p = Math.min(1, (t - now) / 450); s.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); else s.textContent = to; })(now);
    });
  }

  new MutationObserver(function (muts) {
    for (var m = 0; m < muts.length; m++) {
      var added = muts[m].addedNodes;
      for (var a = 0; a < added.length; a++) {
        var n = added[a]; if (n.nodeType !== 1) continue;
        if (n.matches && n.matches('.cat-tabs')) { tabs(n); counters(n); }
        else if (n.querySelectorAll) [].forEach.call(n.querySelectorAll('.cat-tabs'), function (b) { tabs(b); counters(b); });
      }
      var t = muts[m].target;
      if (t && t.id === 'pkgTabs') { var pb = t; if (pb.querySelector('.pkg-tab') && !pb.querySelector('.fx-ind')) tabs(pb); }
    }
  }).observe(document.body, { childList: true, subtree: true });

  // 05 магнитные кнопки и 06 подсветка за мышкой (только мышь, не телефон)
  if (fine && !reduce) {
    document.addEventListener('pointermove', function (e) {
      var card = e.target.closest && e.target.closest('.game-card,.pkg-card');
      if (card) { var r = card.getBoundingClientRect(); card.style.setProperty('--mx', (e.clientX - r.left) + 'px'); card.style.setProperty('--my', (e.clientY - r.top) + 'px'); }
      var b = e.target.closest && e.target.closest('.btn-primary');
      if (b) { b.classList.add('fx-mag'); var q = b.getBoundingClientRect(); b.style.transform = 'translate(' + ((e.clientX - q.left - q.width / 2) * .12).toFixed(1) + 'px,' + ((e.clientY - q.top - q.height / 2) * .22).toFixed(1) + 'px)'; }
    });
    document.addEventListener('pointerout', function (e) { var b = e.target.closest && e.target.closest('.btn-primary'); if (b && !b.contains(e.relatedTarget)) b.style.transform = ''; });
  }

  // 07: иконка меню превращается в крестик, состояние берём у самого меню
  var hb = document.querySelector('.hamburger'), mm = document.getElementById('mobileMenu');
  if (hb && mm) new MutationObserver(function () { hb.classList.toggle('is-open', mm.classList.contains('open')); }).observe(mm, { attributes: true, attributeFilter: ['class'] });

  // 08: подпись у кнопки чата (раскрывается при наведении)
  var fab = document.getElementById('dkc-fab');
  (function f() { fab = document.getElementById('dkc-fab'); if (fab) fab.setAttribute('data-label', document.documentElement.lang === 'en' ? 'Chat' : 'Чат'); else setTimeout(f, 800); })();

  // 13: тост с кнопкой «Отменить». Использование: fxUndo('Текст', function () { вернуть });
  var toast, timer;
  window.fxUndo = function (text, undo) {
    if (!toast) { toast = document.createElement('div'); toast.className = 'fx-toast'; toast.setAttribute('role', 'status'); document.body.appendChild(toast); }
    toast.innerHTML = ''; var s = document.createElement('span'); s.textContent = text; var b = document.createElement('button'); b.type = 'button'; b.textContent = 'Отменить';
    b.onclick = function () { clearTimeout(timer); toast.classList.remove('on'); undo(); };
    toast.appendChild(s); toast.appendChild(b); toast.offsetWidth; toast.classList.add('on');
    clearTimeout(timer); timer = setTimeout(function () { toast.classList.remove('on'); }, 6000);
  };
})();
