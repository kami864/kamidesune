/*!
 * 樱花点击特效 · Sakura Click
 * 主页与题炼共用：点击页面任意位置，在指针处绽放花瓣与一朵小樱花。
 * 不拦截点击、不阻塞滚动，并尊重系统「减少动态效果」设置。
 */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  if (reduceMotion && reduceMotion.matches) return;
  if (typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') return;

  var STYLE_ID = 'sakura-click-style';
  var MAX_ACTIVE = 140;
  var PETAL_COLORS = ['a', 'b', 'c', 'd', 'e'];
  var BLOOM_FILLS = ['#ffb3d4', '#ffc6df', '#ff9fc8', '#ffd3e6', '#ffa8cf'];
  var BLOOM_SVG =
    '<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">' +
    '<g fill="var(--sakura-click-fill, #ffb9d8)" stroke="rgba(255,255,255,0.6)" stroke-width="0.5">' +
    '<ellipse cx="20" cy="10" rx="6.4" ry="8.6"/>' +
    '<ellipse cx="20" cy="10" rx="6.4" ry="8.6" transform="rotate(72 20 20)"/>' +
    '<ellipse cx="20" cy="10" rx="6.4" ry="8.6" transform="rotate(144 20 20)"/>' +
    '<ellipse cx="20" cy="10" rx="6.4" ry="8.6" transform="rotate(216 20 20)"/>' +
    '<ellipse cx="20" cy="10" rx="6.4" ry="8.6" transform="rotate(288 20 20)"/>' +
    '</g>' +
    '<circle cx="20" cy="20" r="3.1" fill="#ffe59d"/>' +
    '<circle cx="19" cy="19" r="1.1" fill="#fff8da"/>' +
    '</svg>';

  var CSS = [
    '.sakura-click-layer{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483000;',
    'overflow:hidden;pointer-events:none;-webkit-user-select:none;user-select:none;}',
    '.sakura-click-petal,.sakura-click-bloom{position:absolute;opacity:0;pointer-events:none;',
    'will-change:transform,opacity;transform-origin:50% 50%;}',
    '.sakura-click-petal{border-radius:100% 0 100% 0;',
    'box-shadow:inset 0 0 0 .5px rgba(255,255,255,.5),0 2px 5px rgba(214,84,134,.14);}',
    '.sakura-click-petal--a{background-image:linear-gradient(135deg,#fff4fa 0%,#ffd5e7 40%,#ffa8cc 100%);}',
    '.sakura-click-petal--b{background-image:linear-gradient(135deg,#fff1f8 0%,#ffc9e0 45%,#fb94bd 100%);}',
    '.sakura-click-petal--c{background-image:linear-gradient(135deg,#fff9fc 0%,#ffe2ef 45%,#ffb6d4 100%);}',
    '.sakura-click-petal--d{background-image:linear-gradient(135deg,#ffeaf4 0%,#ffb8d6 50%,#ef85b3 100%);}',
    '.sakura-click-petal--e{background-image:linear-gradient(135deg,#fff2f9 0%,#ffd0e8 50%,#d9a6ff 100%);}',
    '.sakura-click-bloom svg{display:block;width:100%;height:100%;overflow:visible;',
    'filter:drop-shadow(0 2px 5px rgba(214,84,134,.22));}',
  ].join('');

  var layer = null;
  var active = new Set();

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function prefersReduced() {
    return Boolean(reduceMotion && reduceMotion.matches);
  }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  function getLayer() {
    if (layer && layer.isConnected) return layer;
    layer = document.createElement('div');
    layer.className = 'sakura-click-layer';
    layer.setAttribute('aria-hidden', 'true');
    (document.body || document.documentElement).appendChild(layer);
    return layer;
  }

  function release(animation) {
    if (!animation || animation.__sakuraReleased) return;
    animation.__sakuraReleased = true;
    active.delete(animation);
    var element = animation.__sakuraElement;
    if (element && element.parentNode) element.parentNode.removeChild(element);
  }

  function track(element, keyframes, options) {
    var animation = element.animate(keyframes, options);
    animation.__sakuraElement = element;
    animation.__sakuraReleased = false;
    active.add(animation);
    animation.addEventListener('finish', function () {
      release(animation);
    });
    animation.addEventListener('cancel', function () {
      release(animation);
    });
    return animation;
  }

  function evictOldest(limit) {
    while (active.size > limit) {
      var oldest = active.values().next().value;
      if (!oldest) break;
      release(oldest);
      try {
        oldest.cancel();
      } catch (error) {
        /* 动画已失效时忽略 */
      }
    }
  }

  function burst(clientX, clientY) {
    if (prefersReduced()) return;
    var viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
    var viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
    if (!viewportWidth || !viewportHeight) return;

    injectStyle();
    var x = Math.max(0, Math.min(viewportWidth, clientX));
    var y = Math.max(0, Math.min(viewportHeight, clientY));
    var box = getLayer();
    var fragment = document.createDocumentFragment();
    var compact = viewportWidth < 560;
    var petalCount = compact ? 9 : 13;
    evictOldest(MAX_ACTIVE - petalCount - 1);
    var jobs = [];
    var i;

    for (i = 0; i < petalCount; i += 1) {
      var height = rand(compact ? 8 : 9, compact ? 14 : 17);
      var width = height * rand(0.62, 0.86);
      var petal = document.createElement('span');
      petal.className = 'sakura-click-petal sakura-click-petal--' + PETAL_COLORS[i % PETAL_COLORS.length];
      petal.style.width = width.toFixed(1) + 'px';
      petal.style.height = height.toFixed(1) + 'px';
      petal.style.left = (x - width / 2).toFixed(1) + 'px';
      petal.style.top = (y - height / 2).toFixed(1) + 'px';
      fragment.appendChild(petal);

      var angle = rand(0, Math.PI * 2);
      var reach = rand(compact ? 24 : 30, compact ? 62 : 82);
      var dx1 = Math.cos(angle) * reach;
      var dy1 = Math.sin(angle) * reach * 0.72 - rand(6, 18);
      var dx2 = dx1 * 1.45 + rand(-16, 16);
      var dy2 = dy1 * 0.7 + rand(26, 50);
      var dx3 = dx2 + rand(-26, 26);
      var dy3 = dy2 + rand(54, 104);
      var spin = rand(0, 360);
      var r1 = spin + rand(-60, 60);
      var r2 = r1 + rand(90, 190);
      var r3 = r2 + rand(100, 220);
      var scale = rand(0.85, 1.2);

      jobs.push({
        element: petal,
        keyframes: [
          {
            offset: 0,
            opacity: 0,
            transform: 'translate3d(0,0,0) rotate(' + spin.toFixed(1) + 'deg) scale(0.2)',
            easing: 'cubic-bezier(0.16, 0.84, 0.32, 1)',
          },
          {
            offset: 0.28,
            opacity: 1,
            transform:
              'translate3d(' + dx1.toFixed(1) + 'px,' + dy1.toFixed(1) + 'px,0) rotate(' + r1.toFixed(1) + 'deg) scale(' + scale.toFixed(2) + ')',
            easing: 'cubic-bezier(0.35, 0.02, 0.62, 0.95)',
          },
          {
            offset: 0.7,
            opacity: 0.95,
            transform:
              'translate3d(' + dx2.toFixed(1) + 'px,' + dy2.toFixed(1) + 'px,0) rotate(' + r2.toFixed(1) + 'deg) scale(' + (scale * 0.94).toFixed(2) + ')',
          },
          {
            offset: 1,
            opacity: 0,
            transform:
              'translate3d(' + dx3.toFixed(1) + 'px,' + dy3.toFixed(1) + 'px,0) rotate(' + r3.toFixed(1) + 'deg) scale(' + (scale * 0.74).toFixed(2) + ')',
          },
        ],
        options: { duration: rand(820, 1350), delay: rand(0, 55), easing: 'linear', fill: 'both' },
      });
    }

    var bloom = document.createElement('span');
    bloom.className = 'sakura-click-bloom';
    var bloomSize = rand(compact ? 22 : 26, compact ? 34 : 42);
    bloom.style.width = bloomSize.toFixed(1) + 'px';
    bloom.style.height = bloomSize.toFixed(1) + 'px';
    bloom.style.left = (x - bloomSize / 2 + rand(-7, 7)).toFixed(1) + 'px';
    bloom.style.top = (y - bloomSize / 2 + rand(-7, 7)).toFixed(1) + 'px';
    bloom.style.setProperty('--sakura-click-fill', BLOOM_FILLS[Math.floor(Math.random() * BLOOM_FILLS.length)]);
    bloom.innerHTML = BLOOM_SVG;
    fragment.appendChild(bloom);

    var bloomSpin = rand(0, 360);
    jobs.push({
      element: bloom,
      keyframes: [
        {
          offset: 0,
          opacity: 0,
          transform: 'translate3d(0,0,0) rotate(' + bloomSpin.toFixed(1) + 'deg) scale(0.25)',
          easing: 'cubic-bezier(0.18, 0.9, 0.32, 1)',
        },
        {
          offset: 0.24,
          opacity: 1,
          transform: 'translate3d(0,-7px,0) rotate(' + (bloomSpin + 16).toFixed(1) + 'deg) scale(1.08)',
          easing: 'cubic-bezier(0.4, 0.02, 0.6, 0.98)',
        },
        {
          offset: 0.62,
          opacity: 1,
          transform: 'translate3d(2px,14px,0) rotate(' + (bloomSpin + 42).toFixed(1) + 'deg) scale(0.98)',
        },
        {
          offset: 1,
          opacity: 0,
          transform:
            'translate3d(' + rand(-10, 10).toFixed(1) + 'px,58px,0) rotate(' + (bloomSpin + 92).toFixed(1) + 'deg) scale(0.78)',
        },
      ],
      options: { duration: rand(900, 1180), delay: 0, easing: 'linear', fill: 'both' },
    });

    box.appendChild(fragment);
    for (var j = 0; j < jobs.length; j += 1) {
      track(jobs[j].element, jobs[j].keyframes, jobs[j].options);
    }
  }

  window.addEventListener(
    'pointerdown',
    function (event) {
      if (event.button !== 0) return;
      if (event.isPrimary === false) return;
      burst(event.clientX, event.clientY);
    },
    { capture: true, passive: true },
  );

  // 供需要时手动触发或调试：sakuraClick(x, y)
  window.sakuraClick = burst;
})();
