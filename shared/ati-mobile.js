/* Progressive mobile enhancements shared by Admin, HOD, Teacher, Admissions and Parent portals. */
(function () {
  'use strict';

  function labelTables(root) {
    (root || document).querySelectorAll('.table-wrap > table, .ati-dm-table-wrap > table').forEach(function (table) {
      if (table._atiLabeled) return;
      table._atiLabeled = true;
      var heads = Array.prototype.slice.call(table.querySelectorAll('thead th')).map(function (th) {
        return (th.textContent || '').trim();
      });
      if (!heads.length) return;
      table.querySelectorAll('tbody tr').forEach(function (tr) {
        var col = 0;
        Array.prototype.slice.call(tr.children).forEach(function (cell) {
          if (cell.tagName !== 'TD' && cell.tagName !== 'TH') return;
          var span = Number(cell.getAttribute('colspan')) || 1;
          cell.setAttribute('data-label', span > 1 ? '' : (heads[col] || ''));
          col += span;
        });
      });
    });
  }

  function closeDrawer() {
    document.querySelectorAll('.admin-sidebar.is-open').forEach(function (el) {
      el.classList.remove('is-open');
    });
    document.querySelectorAll('.admin-sidebar-backdrop').forEach(function (el) {
      el.hidden = true;
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    labelTables(document);
    if (window.MutationObserver) {
      var observer = new MutationObserver(function (mutations) {
        var needLabel = false;
        mutations.forEach(function (m) {
          if (m.addedNodes && m.addedNodes.length) {
            Array.prototype.slice.call(m.addedNodes).forEach(function (node) {
              if (node.nodeType === 1 && (node.matches && node.matches('table') || node.querySelector && node.querySelector('table'))) {
                needLabel = true;
              }
            });
          }
        });
        if (needLabel) labelTables(document);
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
    document.addEventListener('click', function (ev) {
      var nav = ev.target && ev.target.closest && ev.target.closest('[data-nav], [data-admin-nav], [data-teacher-nav]');
      if (nav) closeDrawer();
    });
  });
})();
