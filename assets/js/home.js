// Home page: platform filter and card tilt. Count-up and scroll reveal come from site.js.
(function () {
  var buttons = document.querySelectorAll('.lu-filter button');
  var items = document.querySelectorAll('.lu-grid li');
  buttons.forEach(function (b) {
    b.addEventListener('click', function () {
      buttons.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      items.forEach(function (li) { li.hidden = b.dataset.f !== 'all' && li.dataset.p !== b.dataset.f; });
    });
  });

  var cups = document.querySelectorAll('.cf-amt button');
  cups.forEach(function (b) {
    b.addEventListener('click', function () {
      cups.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      document.querySelectorAll('.cf-pay').forEach(function (a) { a.hidden = a.dataset.v !== b.dataset.v; });
    });
  });

  if (!matchMedia('(hover: hover) and (pointer: fine)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelectorAll('.lu-grid a').forEach(function (a) {
    a.addEventListener('pointermove', function (e) {
      var r = a.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      a.style.setProperty('--gx', x * 100 + '%');
      a.style.setProperty('--gy', y * 100 + '%');
      a.style.setProperty('--ry', (x - 0.5) * 7 + 'deg');
      a.style.setProperty('--rx', (0.5 - y) * 7 + 'deg');
    });
    a.addEventListener('pointerleave', function () { a.style.removeProperty('--rx'); a.style.removeProperty('--ry'); });
  });
})();
