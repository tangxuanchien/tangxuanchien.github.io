// Home page: app filters and mouse effects.
(function () {
  var chips = document.querySelectorAll('.hm-chip');
  var feat = document.getElementById('hm-feat');
  var more = document.getElementById('hm-more');
  var res = document.getElementById('hm-res');
  if (!res) return;

  function filter(key) {
    var all = key === 'all';
    chips.forEach(function (c) { c.setAttribute('aria-pressed', String(c.dataset.f === key)); });
    if (feat) feat.hidden = !all;
    if (more) more.hidden = !all;
    res.hidden = all;
    var box = res.querySelector('ul');
    box.textContent = '';
    if (all) return;
    document.querySelectorAll('#hm-feat .hm-item, #hm-more .hm-item').forEach(function (item) {
      if (item.dataset.st !== key && item.dataset.cat !== key) return;
      var copy = item.cloneNode(true);
      box.appendChild(copy);
    });
    var on = document.querySelector('.hm-chip[data-f="' + key + '"]');
    res.querySelector('h2').innerHTML = on ? on.innerHTML : '';
  }
  chips.forEach(function (c) { c.addEventListener('click', function () { filter(c.dataset.f); }); });

  if (!matchMedia('(hover: hover) and (pointer: fine)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var hero = document.querySelector('.hm-hero');
  hero.addEventListener('pointermove', function (e) {
    var r = hero.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    hero.style.setProperty('--mx', x * 100 + '%');
    hero.style.setProperty('--my', y * 100 + '%');
    hero.style.setProperty('--px', (x - 0.5) * 2);
    hero.style.setProperty('--py', (y - 0.5) * 2);
  });
  document.addEventListener('pointermove', function (e) {
    var item = e.target.closest && e.target.closest('.hm-item');
    if (!item) return;
    var r = item.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    var k = item.classList.contains('hm-big') ? 7 : 3;
    item.style.setProperty('--gx', x * 100 + '%');
    item.style.setProperty('--gy', y * 100 + '%');
    item.style.setProperty('--ry', (x - 0.5) * k + 'deg');
    item.style.setProperty('--rx', (0.5 - y) * k + 'deg');
  });
  document.addEventListener('pointerout', function (e) {
    var item = e.target.closest && e.target.closest('.hm-item');
    if (item && !item.contains(e.relatedTarget)) { item.style.removeProperty('--rx'); item.style.removeProperty('--ry'); }
  });
})();
