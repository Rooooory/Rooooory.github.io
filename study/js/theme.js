/* ==========================================================================
   theme.js — 博客（Hexo Theme Redefine）风格外壳：深浅色切换 + 导航栏状态
   主题偏好沿用博客的 localStorage 键：REDEFINE-THEME-STATUS
   ========================================================================== */
(function () {
  'use strict';
  var KEY = 'REDEFINE-THEME-STATUS';
  var root = document.documentElement;
  var btn = null;

  function isDarkSaved() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) return !!JSON.parse(raw).isDark;
    } catch (e) {}
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function paintBtn(dark) {
    if (!btn) btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.textContent = dark ? '☀' : '☾';
      btn.setAttribute('aria-label', dark ? '切换到浅色模式' : '切换到深色模式');
      btn.setAttribute('title', dark ? '浅色模式' : '深色模式');
    }
  }

  function apply(dark) {
    root.classList.toggle('dark', dark);
    root.classList.toggle('light', !dark);
    root.style.colorScheme = dark ? 'dark' : 'light';
    if (document.body) {
      document.body.classList.toggle('dark-mode', dark);
      document.body.classList.toggle('light-mode', !dark);
    }
    paintBtn(dark);
  }

  apply(isDarkSaved());

  document.addEventListener('DOMContentLoaded', function () {
    btn = document.getElementById('theme-toggle');
    paintBtn(root.classList.contains('dark'));
    if (btn) {
      btn.addEventListener('click', function () {
        var dark = !root.classList.contains('dark');
        apply(dark);
        try { localStorage.setItem(KEY, JSON.stringify({ isDark: dark })); } catch (e) {}
      });
    }
    syncNav();
    window.addEventListener('scroll', syncNav, { passive: true });
    if (document.body && window.MutationObserver) {
      new MutationObserver(syncNav).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
    }
  });

  function syncNav() {
    var nav = document.getElementById('navbar');
    if (!nav) return;
    var view = document.body ? document.body.getAttribute('data-view') : '';
    var solid = window.scrollY > 40 || view !== 'home';
    nav.classList.toggle('solid', solid);
  }
})();
