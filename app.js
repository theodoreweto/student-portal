// Wrapped in DOMContentLoaded to guarantee the HTML is fully loaded before running
document.addEventListener('DOMContentLoaded', function() {
  var editDlg = document.getElementById('profileEditDialog');
  if (editDlg) editDlg.addEventListener('click', function (ev) { if (ev.target === editDlg && editDlg.open) editDlg.close(); });

(function () {
'use strict';

/* ============ STORAGE ============ */
var backend = window.ATI_PORTAL_BACKEND;
var HOUSE_COLOURS = {
  Axorlu: { name: 'Green', value: '#15803d' },
  Gbordzor: { name: 'Blue', value: '#2563eb' },
  Wenya: { name: 'Yellow', value: '#a16207' },
  Tamakloe: { name: 'Red', value: '#dc2626' }
};
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function save() {
  if (!backend || !backend.isConfigured() || !data.session.loggedIn) return false;
  backend.savePreferences(data.settings).catch(function(error) {
    console.error('Could not save student preferences', error);
    toast('Your settings could not be saved. Check your connection and try again.');
  });
  return true;
}

var EMPTY_PORTAL_DATA = {
  version: 9,
  session: { loggedIn: false, role: 'student' },
  settings: {
    theme: 'light',
    notifications: { fees: true, exams: true, announcements: true, assignments: true }
  },
  profile: {},
  semester: { name: 'Current semester', week: 0, totalWeeks: 0, average: null },
  stats: { average: 0, attendance: 0, rank: 0, classSize: 0 },
  fees: { items: [], payments: [] },
  grades: [],
  semesterHistory: [],
  timetable: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [] },
  attendance: [],
  announcements: [],
  assignments: []
};
var data = clone(EMPTY_PORTAL_DATA);
/*============HELPERS============*/ function $(id) { return document.getElementById(id); } function money(n) { return '₵' +
  Number(n).toFixed(2); } function esc(s) { return String(s).replace(/[&<>"']/g,
  function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
    function balance() { return data.fees.items.reduce(function (s, i) { return s + Math.max(0, i.amount - i.paid); }, 0); }
    function unreadAnn() { return data.announcements.filter(function (a) {
    return !a.read; }).length; }
      function daysUntil(d) { var a=new Date(); a.setHours(0,0,0,0); var b=new
      Date(d); b.setHours(0,0,0,0); return Math.round((b - a) / 86400000); }
      function greetWord() { var h=new Date().getHours(); return h < 12
      ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' ; } function
      formatToday() { return new Date().toLocaleDateString('en-GB', {
      weekday:'short', day:'numeric', month:'short' }); } function findAnn(id) {
      for (var i=0; i < data.announcements.length; i++) if
      (data.announcements[i].id===id) return data.announcements[i]; return null;
      } function findGrade(subject) { for (var i=0; i < data.grades.length; i++)
      if (data.grades[i].subject===subject) return data.grades[i]; return null;
      } function computeNotifications() { var n=[];
      data.announcements.filter(function (a) { return !a.read;
      }).forEach(function (a) { n.push({ id:'ann-' + a.id, type:'announcement',
      iconSvg:'bell', title:a.title, body:a.source + ' · ' + a.when,
      view:'announcement', params:{ id:a.id, from:'notifications' } }); }); if
      (data.settings.notifications.fees && balance()> 0) {
      n.push({ id:'fee-due', type:'fee', iconSvg:'wallet', cls:'warn', title:'Fees balance: ' + money(balance()), body:'Review your account balance in Fees & Payments.',
      view:'fees', params:{} });
      }
      var configuredExamDate = data.semester && data.semester.nextExamDate;
      if (data.settings.notifications.exams && configuredExamDate) {
        var exam = new Date(configuredExamDate + 'T00:00:00');
        var days = daysUntil(exam);
        if (!isNaN(exam.getTime()) && days >= 0 && days <= 14) {
          n.push({ id:'exam-count', type:'exam', iconSvg:'doc', cls:'danger',
          title:'Exams in ' + days + ' day' + (days===1 ? '' : 's'),
          body:'Begins ' + exam.toLocaleDateString('en-GB', { day:'numeric',
          month:'short', year:'numeric' }), view:'timetable', params:{} });
        }
      }
      if
        (data.settings.notifications.assignments) {
        data.assignments.forEach(function (a) { if (a.status==='overdue' )
        n.push({ id:'as-' + a.id, type:'assignment', iconSvg:'warn', cls:'danger',
        title:'Overdue: ' + a.title, body:a.subject + ' · was due ' + a.due, view:'assignments', params:{} }); else if
        (a.status==='pending' && /tomorrow/i.test(a.due))         n.push({ id:'as-' +
        a.id, type:'assignment', iconSvg:'pin', cls:'warn', title:'Due soon: ' + a.title, body:a.subject + ' · due ' + a.due, view:'assignments', params:{} }); }); } return n; }

        /* ============ PASSWORD VISIBILITY ============ */
function initPasswordToggles(root) {
  (root || document).querySelectorAll('[data-toggle-password]').forEach(function (btn) {
    if (btn._pwBound) return;
    btn._pwBound = true;
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-toggle-password');
      var input = id ? document.getElementById(id) : btn.parentElement && btn.parentElement.querySelector('input');
      if (!input) return;
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.innerHTML = show ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 20C5 20 1 12 1 12a21.86 21.86 0 0 1 5.06-6.94"/><path d="M9.9 4.24A10.54 10.54 0 0 1 12 4c7 0 11 8 11 8a21.83 21.83 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/><path d="M14.12 14.12a3 3 0 0 1-4.24-4.24"/></svg>' : '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      btn.setAttribute('aria-pressed', show ? 'true' : 'false');
    });
  });
}
function enhancePasswordInputs(root) {
  (root || document).querySelectorAll('input[type="password"]').forEach(function (input) {
    if (input.dataset.pwEnhanced) return;
    if (input.closest('.password-wrap')) { input.dataset.pwEnhanced = '1'; return; }
    var wrap = document.createElement('div');
    wrap.className = 'password-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'password-toggle';
    btn.setAttribute('data-toggle-password', input.id || '');
    btn.setAttribute('aria-label', 'Show password');
    btn.setAttribute('aria-pressed', 'false');
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    if (!input.id) {
      input.id = 'pw_' + Math.random().toString(36).slice(2, 9);
      btn.setAttribute('data-toggle-password', input.id);
    }
    wrap.appendChild(btn);
    input.dataset.pwEnhanced = '1';
  });
  initPasswordToggles(root || document);
}

/* ============ TOAST, MODAL, THEME ============ */
        var toastEl = $('toast'), toastTimer;
        function toast(msg) {
        toastEl.textContent = msg;
        toastEl.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { toastEl.classList.remove('show');
        }, 2400);
        }
        function loaderHoldMs(){
          try {
            if (typeof navigator !== 'undefined' && navigator.onLine === false) return -1;
            var c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
            if (!c) return 420;
            var et = (c.effectiveType || '').toLowerCase();
            if (et === 'slow-2g' || et === '2g') return 1100;
            if (et === '3g') return 700;
            if (typeof c.downlink === 'number') {
              if (c.downlink < 0.8) return 900;
              if (c.downlink < 2) return 600;
            }
            return 320;
          } catch(e){ return 420; }
        }
        function showPageLoader(show){
          var el = document.getElementById('pageLoader');
          if(!el) return;
          el.classList.toggle('is-active', !!show);
          el.setAttribute('aria-hidden', show ? 'false' : 'true');
        }
        function updateLoaderForNetwork(){
          try{
            if(typeof navigator !== 'undefined' && navigator.onLine === false){
              showPageLoader(true);
              var el = document.getElementById('pageLoader');
              if(el) el.setAttribute('data-offline','true');
            } else {
              var el = document.getElementById('pageLoader');
              if(el && el.getAttribute('data-offline') === 'true'){
                el.removeAttribute('data-offline');
                showPageLoader(false);
              }
            }
          }catch(e){}
        }
        if(typeof window !== 'undefined' && !window.__ati_net_listeners){
          window.__ati_net_listeners = true;
          window.addEventListener('offline', function(){ updateLoaderForNetwork(); });
          window.addEventListener('online', function(){ updateLoaderForNetwork(); });
        }

        var modalRoot = $('modalRoot');
        var lastFocus = null;
        var modalDismissible = true;

        modalRoot.addEventListener('click', function (e) {
        if (e.target === modalRoot && modalDismissible) closeModal();
        });

        function openModal(html, opts) {
        opts = opts || {};
        modalDismissible = opts.dismissible !== false;
        lastFocus = document.activeElement;
        modalRoot.innerHTML = '<div class="modal" role="dialog" aria-modal="true">' + html + '</div>';
        modalRoot.classList.add('show');
        var closeBtn = modalRoot.querySelector('.modal-close');
        if (closeBtn) closeBtn.addEventListener('click', closeModal);
        var first = modalRoot.querySelector('input, button');
        if (first) setTimeout(function () { first.focus(); }, 60);
        }
        function closeModal() {
        modalRoot.classList.remove('show');
        modalRoot.innerHTML = '';
        modalDismissible = true;
        if (lastFocus && lastFocus.focus) lastFocus.focus();
        }
        document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && modalRoot.classList.contains('show'))
        closeModal();
        });

        function applyTheme() {
        var t = (data.settings && data.settings.theme) || 'dark';
        document.documentElement.setAttribute('data-theme', t);
        var icon = $('themeIcon');
        if (icon) {
          icon.innerHTML = t === 'dark'
            ? '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />'
            : '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>';
        }
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', t === 'dark'         ? '#171126' : '#34215f');
        }

        var sidebar = $('sidebar'), overlay = $('overlay'), hamburger =
        $('hamburger');
        function openSidebar() { sidebar.classList.add('open');
        overlay.classList.add('show');
        hamburger.setAttribute('aria-expanded','true'); }
        function closeSidebar() { sidebar.classList.remove('open');
        overlay.classList.remove('show');
        hamburger.setAttribute('aria-expanded','false'); }
        hamburger.addEventListener('click', function () {
        sidebar.classList.contains('open') ? closeSidebar() : openSidebar(); });
        overlay.addEventListener('click', closeSidebar);
        window.addEventListener('resize', function() {
          if (window.matchMedia('(min-width: 1024px)').matches) closeSidebar();
        });

        /* ============ AUTH ============ */
        async function attemptLogin() {
          var id = $('loginId').value.trim(), password = $('loginPassword').value,
          err = $('loginError'), loginButton = $('loginBtn'), loginHint = $('loginHint');
          if (!id || !password) { err.textContent = 'Enter your Student ID and password.'; return; }
          if (!backend || !backend.isConfigured()) {
            err.textContent = 'Secure sign-in is not configured yet. Contact the portal administrator.';
            return;
          }
          err.textContent = '';
          if (loginHint) loginHint.textContent = 'Sign in with your Student ID and password.';
          loginButton.disabled = true;
          try {
            data = await backend.signIn(id, password);
            $('loginPassword').value = '';
            enterApp();
            toast('Signed in as ' + (data.profile.name || 'Student'));
          } catch (error) {
            console.error('Student sign-in failed', error);
            err.textContent = error && error.message === 'The Student ID or password is incorrect.'
              ? error.message
              : 'Sign-in could not be completed. Contact the school office if the problem continues.';
          } finally {
            loginButton.disabled = false;
          }
        }
        function enterApp() {
          $('landingScreen').style.display = 'none';
          var rs = $('registerScreen'); if(rs) rs.style.display = 'none';
          $('loginScreen').style.display = 'none';
          $('appShell').style.display = 'block';
          applyTheme();
          if (typeof showPageLoader === 'function') showPageLoader(true);
          setTimeout(function(){
            renderAll();
            navHistory = [];
            state.currentView = 'dashboard';
            switchView('dashboard', 'dashboard', true);
            touchActivity();
            var hm = (typeof loaderHoldMs === 'function') ? loaderHoldMs() : 450;
            if (hm < 0) { updateLoaderForNetwork(); return; }
            setTimeout(function(){ if (typeof showPageLoader === 'function') showPageLoader(false); }, hm);
          }, 120);
        }
        function clearInactivityTimer() {
          if (window.__atiInactivityTimer) { clearTimeout(window.__atiInactivityTimer); window.__atiInactivityTimer = null; }
        }
        function scheduleInactivityLogout() {
          clearInactivityTimer();
          window.__atiInactivityTimer = setTimeout(function(){
            if (data.session.loggedIn) {
              toast('Signed out due to inactivity');
              doLogout();
            }
          }, 5 * 60 * 1000);
        }
        function touchActivity() {
          try { localStorage.setItem('ati_last_active', String(Date.now())); } catch(e){}
          if (data.session.loggedIn) scheduleInactivityLogout();
        }
        async function doLogout() {
          clearInactivityTimer();
          try { localStorage.removeItem('ati_last_active'); } catch(e){}
          try {
            if (backend) await backend.signOut();
          } catch (error) {
            console.error('Student sign-out failed', error);
            toast('Could not securely end your session. Check your connection and try again.');
            return;
          }
          data = clone(EMPTY_PORTAL_DATA);
          $('appShell').style.display = 'none';
          $('loginScreen').style.display = 'none';
          $('landingScreen').style.display = 'flex';
          var lp = $('loginPassword'); if (lp) lp.value = '';
          var le = $('loginError'); if (le) le.textContent = '';
          navHistory = [];
          applyTheme();
        }
        function applyRoleUI() {
        $('roleBanner').classList.remove('show');
        $('roleBanner').textContent = '';
        $('brandSub').textContent = 'Student Portal';
        }

        /* ============ ACTIONS ============ */
        function markRead(id) {
          var announcement = findAnn(id);
          if (!announcement || announcement.read) return false;
          announcement.read = true;
          backend.markAnnouncementsRead([id]).catch(function(error) {
            announcement.read = false;
            console.error('Could not update announcement read status', error);
            toast('Announcement status could not be saved.');
            renderAnnouncements();
            renderDashboard();
            renderNotifications();
            updateBadges();
          });
          return true;
        }
        function markAllRead() {
          var unread = data.announcements.filter(function (announcement) {
            return !announcement.read;
          });
          if (!unread.length) return false;
          unread.forEach(function (announcement) { announcement.read = true; });
          backend.markAnnouncementsRead(unread.map(function (announcement) {
            return announcement.id;
          })).catch(function(error) {
            unread.forEach(function (announcement) { announcement.read = false; });
            console.error('Could not update announcement read statuses', error);
            toast('Announcement statuses could not be saved.');
            renderAnnouncements();
            renderDashboard();
            renderNotifications();
            updateBadges();
          });
          return true;
        }

        /* ============ PAYMENT HISTORY ============ */
                  function printReceipt(r) {
                  var html = '<html> <head> <title>Receipt ' + esc(r.id) + '</title> <style> ' +
 'body{font-family:system-ui,sans-serif;padding:24px;max-width:420px;margin:0 auto;color:#1c2b3a}'+'.h{text-align:center;border-bottom:1px dashed #999;padding-bottom:14px;margin-bottom:14px}'+'.h b{font-size:16px}.h div{font-size:11px;color:#666;margin-top:2px}'+'.row{display:flex;justify-content:space-between;padding:6px 0;font-size:13px}'+'.row .k{color:#666}.row .v{font-weight:600}'+'.tot{border-top:1px dashed #999;margin-top:10px;padding-top:10px;display:flex;justify-content:space-between;font-size:16px;font-weight:800}'+'.foot{margin-top:24px;text-align:center;font-size:10px;color:#999}'+' </style> </head> <body>' +
                    '<div class="h"><b>Anlo Technical Institute</b> <div>Payment Receipt</div> </div>' +
                    '<div class="row"><span class="k">Receipt No.</span><span class="v">' + esc(r.id) + '</span></div>' +
                    '<div class="row"><span class="k">Date</span><span class="v">' + esc(r.date) + '</span></div>' +
                    '<div class="row"><span class="k">Student</span><span class="v">' + esc(data.profile.name) + '</span></div>' +
                    '<div class="row"><span class="k">Student ID</span><span class="v">' + esc(data.profile.id) + '</span></div>' +
                    '<div class="row"><span class="k">Method</span><span class="v">' + esc(r.method) + '</span></div>' +
                    '<div class="tot"><span>Amount Paid</span><span>' +
                        money(r.amount) + '</span></div>' +
                    '</body> </html>';
                  var w = window.open('', '_blank', 'width=460,height=620');
                  if (!w) { toast('Allow pop-ups to print'); return; }
                  w.document.write(html);
                  w.document.close();
                  w.focus();
                  setTimeout(function () { w.print(); }, 300);
                  }

                  /* ============ STATE + RENDERERS ============ */
                  var state = {
                  currentView: 'dashboard',
                  gradesTab:'current', annFilter:'all', annQuery:'',
                  asgFilter:'all', searchQuery:''
                  };

                  var navHistory = [];

                  var viewToNavMap = {
                  'dashboard': 'dashboard', 'timetable': 'timetable', 'subjects':
                  'subjects', 'grades':
                  'grades',
                  'grade-detail': 'grades', 'attendance': 'attendance', 'fees':
                  'fees',
                  'announcements': 'announcements', 'announcement':
                  'announcements',
                  'assignments': 'assignments', 'notifications':
                  'notifications', 'search': 'search',
                  'profile': 'profile',
                  'settings': 'settings'
                  };

                  function updateBadges() {
                  var u = unreadAnn();
                  var a = $('navAnnCount');
                  if (u > 0) { a.textContent = u; a.style.display = ''; } else {
                  a.style.display = 'none'; }
                  var n = computeNotifications().length;
                  var nc = $('navNotifCount');
                  if (n > 0) { nc.textContent = n; nc.style.display = ''; } else
                  { nc.style.display = 'none'; }
                  var dot = $('bellDot');
                  if (n > 0) { dot.textContent = n; dot.style.display = ''; }
                  else { dot.style.display = 'none'; }
                  }

                  function renderDashboard() {
                  var el = $('view-dashboard');
                  if (!el) return;
                  var p = data.profile || {};
                  var firstName = p.name ? String(p.name).trim().split(' ')[0] : 'Student';
                  var semester = data.semester || {};
                  var house = p.house || '';
                  var houseColor = (typeof HOUSE_COLOURS !== 'undefined' && HOUSE_COLOURS[house]) ? HOUSE_COLOURS[house] : { name:'', value:'#64748b' };
                  var semesterWeek = semester.week
                    ? 'Week ' + semester.week + (semester.totalWeeks ? ' of ' + semester.totalWeeks : '')
                    : 'Semester week unavailable';
                  var avatarHtml = p.avatar
                    ? '<img class="sd-avatar-img" src="' + esc(p.avatar) + '" alt="Profile photo">'
                    : '<span class="sd-avatar-initials">' + esc(p.initials || (firstName ? firstName.charAt(0).toUpperCase() : 'S')) + '</span>';

                  el.innerHTML = '' +
                    '<section class="student-greeting" aria-label="Welcome">' +
                      '<div class="student-greeting-copy"><p class="student-greeting-kicker">Student portal</p><h2 class="student-greeting-title">' + esc(greetWord() + ', ' + firstName) + '</h2></div>' +
                      '<div class="student-greeting-meta"><p class="student-greeting-date">' + esc(formatToday()) + '</p><div class="student-greeting-semester"><span class="student-greeting-semester-label">' + esc(semester.name || 'Current semester') + '</span><strong class="student-greeting-week">' + esc(semesterWeek) + '</strong></div></div>' +
                      '<div class="student-greeting-shapes" aria-hidden="true"><span class="student-greeting-shape shape-circle shape-one"></span><span class="student-greeting-shape shape-triangle shape-two"></span><span class="student-greeting-shape shape-square shape-three"></span><span class="student-greeting-shape shape-circle shape-four"></span><span class="student-greeting-shape shape-triangle shape-five"></span><span class="student-greeting-shape shape-square shape-six"></span></div>' +
                    '</section>' +
                    '<section class="dh-section dh-profile-section" aria-label="Student details">' +
                      '<div class="sd-card dh-profile-card">' +
                        '<div class="sd-head dh-profile-head">' +
                          '<div class="sd-identity">' +
                            '<div class="sd-avatar-wrap sd-avatar-clickable" id="sdAvatarEditTrigger" role="button" tabindex="0" title="Change profile photo">' +
                              avatarHtml +
                              '<span class="sd-avatar-edit-badge" aria-hidden="true" title="Edit profile photo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></span>' +
                            '</div>' +
                            '<div class="sd-identity-text">' +
                              '<p class="dh-eyebrow">Full name</p>' +
                              '<h2 class="sd-name">' + esc(p.name || 'Student') + '</h2>' +
                              (house ? '<span class="house-badge" style="--house-color:' + houseColor.value + '"><span class="house-badge-dot" aria-hidden="true"></span>' + esc(house) + ' House' + (houseColor.name ? ' · ' + esc(houseColor.name) : '') + '</span>' : '') +
                            '</div>' +
                          '</div>' +
                        '</div>' +
                        '<section class="dh-category" aria-labelledby="academicDetailsTitle"><h3 class="dh-category-title" id="academicDetailsTitle">Academic information</h3>' +
                          '<div class="dh-detail-grid">' +
                            '<div class="dh-detail"><span class="sd-label">Date of admission</span><span class="sd-value">' + esc(p.admissionDate || '—') + '</span></div>' +
                            '<div class="dh-detail"><span class="sd-label">Course</span><span class="sd-value">' + esc(p.course || p.programme || '—') + '</span></div>' +
                            '<div class="dh-detail"><span class="sd-label">Student ID number</span><span class="sd-value">' + esc(p.studentId || p.id || '—') + '</span></div>' +
                            '<div class="dh-detail"><span class="sd-label">Current level</span><span class="sd-value">' + esc(p.currentLevel || p.level || '—') + '</span></div>' +
                            '<div class="dh-detail"><span class="sd-label">Expected year of completion</span><span class="sd-value">' + esc(p.yearOfCompletion || '—') + '</span></div>' +
                          '</div>' +
                        '</section>' +
                        '<section class="dh-category" aria-labelledby="personalDetailsTitle"><h3 class="dh-category-title" id="personalDetailsTitle">Personal information</h3>' +
                          '<div class="dh-detail-grid">' +
                            '<div class="dh-detail"><span class="sd-label">Gender</span><span class="sd-value">' + esc(p.gender || '—') + '</span></div>' +
                            '<div class="dh-detail"><span class="sd-label">Home town / region</span><span class="sd-value">' + esc(p.hometown || '—') + '</span></div>' +
                            '<div class="dh-detail"><span class="sd-label">Date of birth</span><span class="sd-value">' + esc(p.dateOfBirth || p.dob || '—') + '</span></div>' +
                          '</div>' +
                        '</section>' +
                        '<section class="dh-category" aria-labelledby="contactDetailsTitle"><h3 class="dh-category-title" id="contactDetailsTitle">Contact information</h3>' +
                          '<div class="dh-detail-grid">' +
                            '<div class="dh-detail"><span class="sd-label">Student phone number</span><span class="sd-value">' + esc(p.studentPhone || p.phone || '—') + '</span></div>' +
                            '<div class="dh-detail"><span class="sd-label">Guardian phone number</span><span class="sd-value">' + esc(p.guardianPhone || '—') + '</span></div>' +
                          '</div>' +
                        '</section>' +
                        '<div class="dh-edit-footer">' +
                          '<p class="sd-footnote dh-footnote-inline">You can update your <strong>profile photo</strong> and <strong>phone numbers</strong>. Other details are managed by the school office.</p>' +
                          '<button type="button" class="btn-primary sd-edit-btn" id="dashEditProfileBtn">Edit profile details</button>' +
                        '</div>' +
                      '</div>' +
                    '</section>';
                  var editBtn = $('dashEditProfileBtn');
                  if (editBtn) editBtn.addEventListener('click', openProfileEditDialog);
                  var avatarTrigger = $('sdAvatarEditTrigger');
                  if (avatarTrigger) {
                    avatarTrigger.addEventListener('click', openProfileEditDialog);
                    avatarTrigger.addEventListener('keydown', function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); openProfileEditDialog(); } });
                  }
}
                    function renderTimetable() {
                    var el = $('view-timetable');
                    var days = ['Mon','Tue','Wed','Thu','Fri'];
                    var template = data.timetable['Mon'] || [];

                    var tableHTML = '<table class="timetable-table"> <thead> <tr> <th class="time-col">Time</th>';
                          days.forEach(function(d) { tableHTML += '<th>' + d + ' </th>'; });
                          tableHTML += ' </tr> </thead> <tbody>';

                        template.forEach(function(slot, idx) {
                        var isBreak = slot.type === 'break';
                        var isClosing = slot.type === 'close';
                        var rowClass = isBreak ? 'break-row' : (isClosing ? 'closing-row' : '');
                        tableHTML += '<tr' + (rowClass ? ' class="' + rowClass + '"' : '') + '>' ;
                        tableHTML +='<td class="time-col">' +
                          esc(slot.time) + '</td>' ; days.forEach(function(day)
                          { var p=data.timetable[day][idx]; if (isBreak || isClosing) {
                          tableHTML +='<td>' + esc((p && p.subject) || slot.subject)
                          + '</td>' ; } else if (p) { tableHTML +='<td>'
                          + '<div class="subject">' + esc(p.subject) + '</div>'
                          + (p.teacher ? '<div class="teacher">' +
                          esc(p.teacher) + '</div>' : '' )
                          + '</td>' ; } else { tableHTML +='<td>-</td>' ; } });
                          tableHTML +='</tr>' ; }); tableHTML
                          +='</tbody></table>' ;
                          el.innerHTML='<div class="page-head timetable-page-head"><div><h1>Weekly timetable</h1><p>Weekly schedule · '
                          + esc(data.profile.form || data.profile.level || '') + '</p></div><div class="timetable-actions"><button type="button" class="btn-inline timetable-export-btn" id="downloadTimetableCsv">Download CSV</button><button type="button" class="btn-inline timetable-export-btn" id="printTimetable">Save as PDF</button></div></div>'
                          + '<p class="timetable-note">Five lessons each day, from 7:30 AM to 3:30 PM. Estimated breaks: breakfast 8:45–9:30 AM and lunch 12:00–12:50 PM. This weekly pattern is intended to repeat throughout the semester. Break times are estimates; confirm the school bell schedule before relying on a printed copy.</p>'
                          + '<p class="timetable-export-note">CSV downloads directly. To download a PDF, choose Save as PDF in the print dialog.</p>'
                          + '<p class="timetable-scroll-hint">Swipe left or right to see every day.</p>'
                          + '<div class="timetable-wrapper">' + tableHTML
                          + '</div>'
                          ;
                    var printButton = $('printTimetable');
                    if (printButton) printButton.addEventListener('click', function() { window.print(); });
                    var csvButton = $('downloadTimetableCsv');
                    if (csvButton) csvButton.addEventListener('click', function() {
                      if (!window.Blob || !window.URL || typeof URL.createObjectURL !== 'function') {
                        toast('CSV download is not supported in this browser.');
                        return;
                      }
                      var csvRows = [['Time','Monday','Tuesday','Wednesday','Thursday','Friday']];
                      template.forEach(function(slot, idx) {
                        var row = [slot.time];
                        days.forEach(function(day) {
                          var period = data.timetable[day][idx];
                          var value = '';
                          if (slot.type === 'break' || slot.type === 'close') {
                            value = (period && period.subject) || slot.subject || '';
                          } else if (period) {
                            value = [period.subject, period.teacher]
                              .filter(Boolean).join(' · ');
                          }
                          row.push(value);
                        });
                        csvRows.push(row);
                      });
                      var csv = '\uFEFF' + csvRows.map(function(row) {
                        return row.map(function(value) {
                          return '"' + String(value == null ? '' : value).replace(/"/g, '""') + '"';
                        }).join(',');
                      }).join('\r\n');
                      var url = URL.createObjectURL(new Blob([csv], { type:'text/csv;charset=utf-8' }));
                      var download = document.createElement('a');
                      download.href = url;
                      download.download = 'ATI-weekly-timetable.csv';
                      document.body.appendChild(download);
                      download.click();
                      download.remove();
                      setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
                    });
                    }

                  function renderSubjects() {
                    var el = $('view-subjects');
                    if (!el) return;
                    var rows = Array.isArray(data.subjects) ? data.subjects.slice() : [];
                    rows.sort(function(a,b){
                      return String(a.subject||'').localeCompare(String(b.subject||'')) || String(a.teacherName||'').localeCompare(String(b.teacherName||''));
                    });
                    var profile = data.profile || {};
                    var className = profile.form || profile.level || (rows[0] && rows[0].className) || 'your class';
                    var dept = profile.programme || (rows[0] && rows[0].department) || '';
                    var list = rows.length ? rows.map(function(r){
                      var meta = [r.className || className, r.semesterName, r.academicYear].filter(Boolean).join(' · ');
                      var teacher = r.teacherName || 'Teacher not assigned';
                      var email = r.teacherEmail ? '<div class="muted" style="font-size:12px;margin-top:4px;">' + esc(r.teacherEmail) + '</div>' : '';
                      return '<div class="card" style="padding:14px;margin-bottom:10px;">'
                        + '<div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap;">'
                        + '<div><div style="font-weight:700;color:var(--text);">' + esc(r.subject || 'Subject') + '</div>'
                        + '<div class="muted" style="font-size:12px;margin-top:4px;">' + esc(meta || 'Assigned subject') + '</div></div>'
                        + '<div style="text-align:right;min-width:180px;"><div style="font-size:12px;color:var(--text-muted);">Teacher</div><div style="font-weight:600;color:var(--text);">' + esc(teacher) + '</div>' + email + '</div>'
                        + '</div></div>';
                    }).join('') : '<div class="card"><p class="muted">No subjects or teacher assignments have been published for your class yet. Check back after your HOD/admin assigns teachers.</p></div>';
                    el.innerHTML = '<div class="page-head"><h1>My subjects &amp; teachers</h1><p>' + esc(className) + (dept ? ' · ' + esc(dept) : '') + '</p></div>'
                      + '<div class="card" style="margin-bottom:12px;"><p style="font-size:13px;line-height:1.6;color:var(--text);margin:0;">These are the subjects for your class/department and the teacher assigned to each one.</p></div>'
                      + list;
                  }

                  function renderGrades() { var el=$('view-grades');
                          var tabs='<button class="tab' +
                          (state.gradesTab==='current' ? ' active' : '' )
                          + '" data-tab="current">Current Semester</button>' +
                          data.semesterHistory.map(function (t, i) {
                          return '<button class="tab' + (state.gradesTab==='h' +
                          i ? ' active' : '' ) + '" data-tab="h' + i + '">' +
                          esc(t.semester) + '</button>' ; }).join(''); var body='' ;
                          if (state.gradesTab==='current' ) {
                          body=data.grades.map(function (g) {
                          var examStatus = g.examStatus || (g.exam === null && g.score === null && g.ca !== null ? 'Pending' : 'Present');
                          if (g.score===null) {
                          var label = (examStatus && examStatus !== 'Present') ? examStatus : (g.grade || 'Pending');
                          return '<div class="grade-row"><div class="grade-top"><span class="grade-name-wrap"><span class="grade-badge pending">'
                          + esc(label) + '</span><span class="grade-name">'
                          + esc(g.subject) + '</span></span>'
                          + '<span class="grade-total pending">' + esc(label)
                          + '</span></div>'
                          + '<div class="grade-sub">' + ((examStatus && examStatus !== 'Present') ? ('Examination status: ' + esc(examStatus) + '. Total/grade not published for this status.') : 'Assessment result awaiting publication') + '</div></div>'
                          ; } var low=g.score < 60;
                          return '<div class="grade-row" data-subject="' +
                          esc(g.subject) + '">'
                          + '<div class="grade-top"><span class="grade-name-wrap"><span class="grade-badge' + (low ? ' low' : '') + '">'
                          + esc(g.grade) + '</span><span class="grade-name">' +
                          esc(g.subject) + '</span></span>'
                          + '<span class="grade-total' + (low ? ' low' : '' )
                          + '">' + g.score
                          + '% <span class="grade-arrow">›</span></span></div>'
                          + '<div class="grade-sub">' + esc(g.grade) + ' · Assessment '
                          + g.ca + '/' + g.caMax + ' · Examination ' + g.exam + '/' +
                          g.examMax + ((examStatus && examStatus !== 'Present') ? (' · ' + esc(examStatus)) : '') + '</div>'
                          + '<div class="bar"><span class="' + (low ? 'low' : ''
                          ) + '" style="width:' + g.score
                          + '%"></span></div></div>' ; }).join(''); } else { var
                          idx=Number(state.gradesTab.slice(1)); var
                          semester=data.semesterHistory[idx];
                          body='<div class="card-head" style="margin-bottom:12px;"><h3>'
                          + esc(semester.semester) + '</h3>'
                          + '<span class="aside">Avg ' + semester.average.toFixed(1)
                          + ' · Agg ' + semester.aggregate + '</span></div>' +
                          semester.subjects.map(function (s) { var low=s.score < 60;
                          return '<div class="grade-row"><div class="grade-top"><span class="grade-name">'
                          + esc(s.subject) + '</span>'
                          + '<span class="grade-total' + (low ? ' low' : '' )
                          + '">' + s.score + '%</span></div>'
                          + '<div class="bar"><span class="' + (low ? 'low' : ''
                          ) + '" style="width:' + s.score
                          + '%"></span></div></div>' ; }).join(''); }
                          var graded=data.grades.filter(function(g){return g.score!==null});
                          var calculatedAverage=graded.length ? graded.reduce(function(sum,g){return sum+g.score;},0)/graded.length : 0;
                          var average=data.semester && data.semester.average !== null && data.semester.average !== undefined
                            ? Number(data.semester.average) : calculatedAverage;
                          var strongest=graded.reduce(function(best,g){return g.score>best.score ? g : best;},graded[0]||{subject:'-',score:0});
                          var summary=state.gradesTab==='current'
                            ? '<div class="grades-summary">'
                              + '<div class="grades-stat"><span class="k">Average</span><span class="v">'+average.toFixed(1)+'%</span></div>'
                              + '<div class="grades-stat"><span class="k">Best Subject</span><span class="v">'+esc(strongest.subject.replace(/Core |Integrated /,'').slice(0,10))+'</span></div>'
                              + '<div class="grades-stat warn"><span class="k">Needs Attention</span><span class="v">'+graded.filter(function(g){return g.score<60;}).length+'</span></div>'
                              + '</div>'
                            : '';
                          el.innerHTML='<div class="page-head" style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap;"><div><h1>Academic Grades</h1><p>'+esc(data.semester.name)+' · Assessment and examination performance</p></div><button type="button" class="button button-outline btn-sm" id="printResultSlipBtn">Print / Download result slip</button></div>'
                          + '<div class="tabs">' + tabs + '</div>'
                          + summary
                          + '<div class="card grades-card" id="gradesSlipCard">' + body + '</div>'
                          + '<p style="font-size:11.5px;color:var(--text-muted);padding:0 4px;">'
                          + (state.gradesTab==='current'
                          ? 'Tap a subject to see the detailed breakdown. WAEC scale: A1 (75–100), B2 (70–74), B3 (65–69), C4–C6 (50–64), D7–F9 (&lt;50). Absent/Excused/Pending subjects show status and no fabricated total/grade.'
                          : 'Aggregate reflects best six subjects. Past semesters are archived and cannot be edited.'
                          ) + '</p>' ;
                          var printBtn = $('printResultSlipBtn');
                          if (printBtn) printBtn.addEventListener('click', function(){
                            var card = $('gradesSlipCard');
                            var w = window.open('', '_blank');
                            if (!w) { window.print(); return; }
                            var head = '<h2 style="margin:0 0 6px;">Anlo Technical Institute (ATI) - Result Slip</h2><p style="margin:0 0 12px;color:#444;">'+esc(data.profile.name||'Student')+' · '+esc(data.profile.studentId||'')+' · '+esc(data.profile.course||data.profile.programme||'')+' · '+esc(data.semester.name||'')+'</p>';
                            w.document.write('<html><head><title>ATI Result Slip</title><style>body{font-family:Arial,sans-serif;padding:20px;color:#1f1633;} .grade-row{border-bottom:1px solid #ddd;padding:10px 0;} .grade-top{display:flex;justify-content:space-between;gap:10px;font-weight:600;} .grade-sub{font-size:12px;color:#444;margin-top:4px;} .bar{display:none;}</style></head><body>'+head+(card?card.innerHTML:'')+'<p style="margin-top:14px;font-size:12px;color:#444;">Only officially published results are shown.</p></body></html>');
                            w.document.close(); w.focus(); w.print();
                          });
                          el.querySelectorAll('.tab').forEach(function (t) {
                          t.addEventListener('click', function () {
                          state.gradesTab=t.getAttribute('data-tab');
                          renderGrades(); }); });
                          el.querySelectorAll('.grade-row[data-subject]').forEach(function
                          (r) { r.addEventListener('click', function () {
                          openGradeDetail(r.getAttribute('data-subject')); });
                          }); } function openGradeDetail(subject) { var
                          g=findGrade(subject); if (!g) return; var
                          el=$('view-grade-detail'); var low=g.score < 60; var
                          diff=g.score - g.classAvg; var diffText=diff>= 0 ? '+'
                          + diff + ' points above class average' : Math.abs(diff) + ' points below class average';
                          var diffClass = diff >= 0 ?
                          'style="color:var(--success)"' :
                          'style="color:var(--danger)"';

                          el.innerHTML =
                          '<div class="page-head"><h1>'+esc(g.subject)+'</h1><p>'+esc(g.grade)+' · '+esc(g.teacher)+'</p></div>' +
                          '<div class="card">' +
                            '<div class="grade-detail-head">' +
                              '<span style="font-size:11px;color:var(--text-muted);font-weight:700;letter-spacing:.06em;text-transform:uppercase;">Total Score</span>' +
                              '<span class="grade-detail-score'+(low?' low':'')+'">'+g.score+'<small>%</small></span>' +
                            '</div>' +
                            '<div class="bar" style="height:7px;"><span class="'+(low?'low':'')+'" style="width:'+g.score+'%"></span></div>' +
                            '<div style="font-size:12px;margin-top:8px;" '+diffClass+'>'+diffText+' ('+g.classAvg+'%)</div>' +
                          '</div>' +
                          '<div class="card"><div class="card-head"><h3>Score Breakdown</h3></div>' +
                            '<div class="grade-detail-grid">' +
                              '<div class="info-row"><span class="k">Continuous Assessment</span><span class="v">'+g.ca+' / '+g.caMax+'</span></div>' +
                              '<div class="info-row"><span class="k">Examination</span><span class="v">'+g.exam+' / '+g.examMax+'</span></div>' +
                              '<div class="info-row"><span class="k">Class Average</span><span class="v">'+g.classAvg+'%</span></div>' +
                              '<div class="info-row"><span class="k">Teacher</span><span class="v">'+esc(g.teacher)+'</span></div>' +
                            '</div></div>' +
                          '<div class="card"><div class="card-head"><h3>Teacher\'s Comment</h3></div>' +
                            '<p style="font-size:13.5px;line-height:1.65;color:var(--text);">'+esc(g.comment)+'</p></div>';

                          switchView('grade-detail', 'grades');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                          }

                          function renderAttendance() {
                          var el = $('view-attendance');
                          var weeks = data.attendance || [];
                          var tw = (data.semester && data.semester.totalWeeks) ? data.semester.totalWeeks : 12;
                          var allRows = [];
                          weeks.forEach(function(w){ if(w && w.rows) w.rows.forEach(function(r){ allRows.push(r); }); });
                          var totalSessions = allRows.reduce(function(s,r){ return s + (r.total||0); }, 0);
                          var totalPresent = allRows.reduce(function(s,r){ return s + (r.present||0); }, 0);
                          var pct = totalSessions > 0 ? Math.round((totalPresent / totalSessions) * 100) : 0;
                          var totalAbsent = allRows.reduce(function(s,r){ return s + (r.absent||0); }, 0);

                          var weeksHtml = weeks.map(function(w){
                            var rowsHtml = (w.rows||[]).map(function(r){
                              var p = r.total ? Math.round(((r.present||0) / r.total) * 100) : 0;
                              return '<div class="att-row"><div><div class="d">' + esc(r.subject) + '</div><div class="s">' + (r.present||0) + ' present · ' + (r.absent||0) + ' absent (' + (r.total||0) + ' sessions)</div></div><span class="status-chip ' + (p >= 90 ? 'present' : (p < 75 ? 'absent' : 'late')) + '">' + p + '%</span></div>';
                            }).join('');
                            var wn = w.weekNum ? ('Week ' + w.weekNum + ' of ' + tw) : (w.weekLabel || 'Week');
                            return '<div class="card"><div class="card-head"><h3>' + esc(wn) + '</h3><span class="aside">By subject</span></div>' + rowsHtml + '</div>';
                          }).join('');

                          el.innerHTML =
                          '<div class="page-head"> <h1>Attendance</h1> <p>Weekly attendance by subject</p> </div>' +
                          '<div class="tiles">' +
                            '<div class="tile"> <div class="k">Overall Rate</div> <div class="v">' + pct + '%</div> <div class="s">Present out of sessions</div> </div>' +
                            '<div class="tile"> <div class="k">Absences</div> <div class="v">' + totalAbsent + '</div> <div class="s">Across recent weeks</div> </div>' +
                            '</div>' +
                          (weeksHtml || '<div class="card"><div class="empty">No attendance records yet.</div></div>') +
                          '<p style="font-size:11.5px;color:var(--text-muted);padding:0 4px;">Attendance is recorded per subject each week (Present / Absent). Speak to your form master to dispute a record.</p>';
                          }

                          function renderFees() {
                          var el = $('view-fees');
                          var bal = balance();
                          var total = data.fees.items.reduce(function (s, i) { return s + i.amount; }, 0);

                          var items = data.fees.items.map(function (item) {
                            var owed = Math.max(0, item.amount - item.paid);
                            var cls = owed > 0 ? 'due' : 'paid';
                            var amt = owed > 0 ? money(owed) : money(item.amount);
                            return '<div class="fee-item"><div class="desc">' + esc(item.desc) + '<small>' + esc(item.note) + '</small></div><span class="amt ' + cls + '">' + amt + '</span></div>';
                          }).join('');

                          var infoCard = bal > 0 ? (
                            '<div class="card"><div class="card-head"><h3>How to pay</h3><span class="aside">In person</span></div>' +
                            '<p style="font-size:13px;line-height:1.6;color:var(--text);margin-bottom:10px;">Payments are not made through this portal. Please visit the <strong>Accounts Office / Accountant</strong> at school to make your payment.</p>' +
                            '<p style="font-size:13px;line-height:1.6;color:var(--text);">After payment, the accountant will update your record and your balance and receipts will appear here.</p></div>'
                          ) : (
                            '<div class="card"><p style="font-size:13px;color:var(--success);font-weight:600;">All fees cleared. Thank you.</p></div>'
                          );

                          var payments = data.fees.payments.length ?
                            data.fees.payments.map(function (p) {
                              return '<div class="fee-item"><div class="desc">' + esc(p.id) + '<small>' + esc(p.method) + ' · ' + esc(p.date) + '</small></div>' +
                                '<div style="display:flex;align-items:center;gap:8px;"><span class="amt paid">' + money(p.amount) + '</span>' +
                                '<button class="btn-inline" data-print="' + esc(p.id) + '">Print</button></div></div>';
                            }).join('') : '<p style="font-size:12.5px;color:var(--text-muted);padding:4px 0;">No payments recorded yet.</p>';

                          el.innerHTML =
                            '<div class="page-head"><h1>Fees &amp; Payments</h1><p>' + esc(data.semester.name) + '</p></div>' +
                            '<div class="fee-balance"><div class="k">Outstanding Balance</div><div class="v">' + money(bal) + '</div>' +
                              '<div class="d">' + (bal > 0 ? 'Pay at the Accounts Office; records are updated by staff.' : 'No outstanding balance.') + '</div></div>' +
                            '<div class="card"><div class="card-head"><h3>Fee Breakdown</h3><span class="aside">Total ' + money(total) + '</span></div>' + items + '</div>' +
                            infoCard +
                            '<div class="card"><div class="card-head"><h3>Payment History</h3><span class="aside">' + data.fees.payments.length + ' receipt' + (data.fees.payments.length === 1 ? '' : 's') + '</span></div>' + payments + '</div>';

                          el.querySelectorAll('[data-print]').forEach(function (b) {
                            b.addEventListener('click', function (e) {
                              e.stopPropagation();
                              var id = b.getAttribute('data-print');
                              for (var i = 0; i < data.fees.payments.length; i++) {
                                if (data.fees.payments[i].id === id) { printReceipt(data.fees.payments[i]); return; }
                              }
                            });
                          });
                          } function renderAnnouncements() { var
                            el=$('view-announcements'); var u=unreadAnn(); var
                            cats=['all'].concat(Array.from(new
                            Set(data.announcements.map(function (a) { return a.tag; })))); var tabs=cats.map(function (c) { var
                            label=c==='all' ? 'All' : c;
                            return '<button class="tab' + (state.annFilter===c
                            ? ' active' : '' ) + '" data-cat="' + esc(c) + '">'
                            + esc(label) + '</button>' ; }).join(''); var
                            list=data.announcements.filter(function (a) { if
                            (state.annFilter==='unread' ) return !a.read; if
                            (state.annFilter !=='all' && a.tag
                            !==state.annFilter) return false; if
                            (state.annQuery) { var
                            q=state.annQuery.toLowerCase(); if
                            (a.title.toLowerCase().indexOf(q)===-1 &&
                            a.body.toLowerCase().indexOf(q)===-1) return false;
                            } return true; }); var rows=list.length ?
                            list.map(function (a) { var dim=a.read
                            ? 'opacity:0.6;' : '' ; var readMark=a.read
                            ? ' · read' : '' ;
                            return '<div class="ann" data-id="' + esc(a.id)
                            + '" style="' + dim + '">'
                            + '<div class="ann-top"><span class="ann-tag ' +
                            esc(a.tagClass) + '">' + esc(a.tag) + '</span>'
                            + '<span class="ann-when">' + esc(a.when) + readMark
                            + '</span></div>' + '<div class="ann-title">' +
                            esc(a.title) + '</div>'
                            + '<div class="ann-body clamp">' + esc(a.body)
                            + '</div>'
                            + '<span class="ann-read-more">Read full announcement →</span></div>'
                            ; }).join('')
                            : '<div class="empty">No announcements match your filters.</div>'
                            ;
                            el.innerHTML='<div class="page-head"><h1>Announcements</h1><p>'
                            + u + ' unread · school-wide notices</p></div>'
                            + '<input class="search-input" id="annSearch" placeholder="Search announcements…" value="'
                            + esc(state.annQuery) + '">' + '<div class="tabs">'
                            + '<button class="tab' + (state.annFilter==='unread'
                            ? ' active' : '' ) + '" data-cat="unread">Unread ('
                            + u + ')</button>' + tabs + '</div>' + (u> 0 ?
                            '<button class="btn-ghost" id="markAllBtn">Mark all as read</button>' : '') +
                            '<div class="card">' + rows + '</div>';

                            $('annSearch').addEventListener('input', function
                            (e) {
                            state.annQuery = e.target.value;
                            renderAnnouncements();
                            var inp = $('annSearch');
                            if (inp) { inp.focus();
                            inp.setSelectionRange(inp.value.length,
                            inp.value.length); }
                            });
                            el.querySelectorAll('.tab').forEach(function (t) {
                            t.addEventListener('click', function () {
                            state.annFilter = t.getAttribute('data-cat');
                            renderAnnouncements(); });
                            });
                            el.querySelectorAll('.ann[data-id]').forEach(function
                            (n) {
                            n.addEventListener('click', function () {
                            openAnnouncement(n.getAttribute('data-id')); });
                            });
                            var markAll = $('markAllBtn');
                            if (markAll) markAll.addEventListener('click',
                            function () {
                            if (markAllRead()) { renderAnnouncements();
                            renderDashboard(); renderNotifications();
                            updateBadges(); toast('All marked as read'); }
                            });
                            }

function openProfileEditDialog() {
  var p = data.profile || {};
  var content = $('profileEditDialogContent');
  var dlg = $('profileEditDialog');
  if (!content || !dlg) return;
  var avatarSrc = p.avatar ? esc(p.avatar) : '';
  content.innerHTML =
    '<div class="profile-edit-fields">' +
      '<div class="pm-field"><label class="pm-label">Profile photo</label>' +
        '<div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;">' +
          (p.avatar ? '<img id="profileEditAvatarPreview" src="' + avatarSrc + '" alt="Profile photo" style="width:72px;height:72px;border-radius:50%;object-fit:cover;border:2px solid var(--line);">' : '<div id="profileEditAvatarPreview" style="width:72px;height:72px;border-radius:50%;background:#eef0f6;display:flex;align-items:center;justify-content:center;font-weight:700;color:#5b4e9c;font-size:22px;">' + esc(p.initials || 'S') + '</div>') +
          '<div><input id="profileEditAvatarInput" type="file" accept="image/jpeg,image/png,image/webp" style="max-width:240px;"><p class="muted" style="font-size:12px;margin-top:4px;">JPG, PNG, or WebP, max 2 MB.</p></div>' +
        '</div></div>' +
      '<div class="pm-field"><label class="pm-label" for="profileEditStudentPhone">Student phone number</label>' +
        '<input class="pm-input" id="profileEditStudentPhone" type="tel" value="' + esc(p.studentPhone || p.phone || '') + '" placeholder="e.g. +233 24 000 0000"></div>' +
      '<div class="pm-field"><label class="pm-label" for="profileEditGuardianPhone">Guardian phone number</label>' +
        '<input class="pm-input" id="profileEditGuardianPhone" type="tel" value="' + esc(p.guardianPhone || '') + '" placeholder="e.g. +233 24 000 0000"></div>' +
    '</div>' +
    '<div class="pm-readonly" style="margin-top:10px;"><p class="pm-readonly-title">School-managed information</p><p class="pm-readonly-text">Name, admission date, course, ID, level, gender, home town, completion year, and date of birth are managed by the school office.</p></div>' +
    '<div class="profile-edit-actions" style="margin-top:14px;display:flex;gap:8px;justify-content:flex-end;">' +
      '<button type="button" class="btn-ghost profile-cancel-btn" id="profileEditCancel">Cancel</button>' +
      '<button type="button" class="btn-primary profile-save-btn" id="profileEditSave">Save changes</button>' +
    '</div>';
  var close = function(){ if (dlg.open) dlg.close(); };
  var closeBtn = $('profileEditClose');
  if (closeBtn) closeBtn.onclick = close;
  var cancelBtn = $('profileEditCancel');
  if (cancelBtn) cancelBtn.onclick = close;
  var saveBtn = $('profileEditSave');
  if (saveBtn) saveBtn.onclick = async function() {
    var studentPhone = $('profileEditStudentPhone').value.trim();
    var guardianPhone = $('profileEditGuardianPhone').value.trim();
    var fileInput = $('profileEditAvatarInput');
    var file = fileInput && fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;
    saveBtn.disabled = true;
    try {
      if (file) {
        if (backend && backend.uploadAvatar) {
          var up = await backend.uploadAvatar(file);
          if (up && up.publicUrl) { await backend.updateAvatarUrl(up.publicUrl); data.profile.avatar = up.publicUrl; }
        } else { toast('Avatar upload is not available.'); }
      }
      await backend.updateContactDetails({ studentPhone: studentPhone, guardianPhone: guardianPhone });
      data.profile.studentPhone = studentPhone; data.profile.phone = studentPhone; data.profile.guardianPhone = guardianPhone;
      renderDashboard();
      toast('Profile updated');
      close();
    } catch (e) { console.error(e); toast('Could not update profile: ' + (e && e.message ? e.message : 'Unknown error')); }
    finally { saveBtn.disabled = false; }
  };
  if (typeof dlg.showModal === 'function') dlg.showModal();
}
function renderProfileEdit() { /* profile editing now uses a small dialog */ }

function openAnnouncement(id) {
                            var a = findAnn(id);
                            if (!a) return;
                            markRead(id);
                            renderAnnouncements(); renderDashboard();
                            renderNotifications(); updateBadges();
                            renderAnnouncementDetail(a);
                            switchView('announcement', 'announcements');
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                            }

                            function renderAnnouncementDetail(a) {
                            var el = $('view-announcement');
                            var paras = (a.full || [a.body]).map(function (p) {
                            return '<p>' + esc(p) + '</p>'; }).join('');
                            el.innerHTML =
                            '<div class="detail-meta"><span class="ann-tag ' + esc(a.tagClass) + '">' +
                                esc(a.tag) + '</span>' +
                              '<span class="ann-when">' + esc(a.when) + ' · ' +
                                esc(a.source) + '</span></div>' +
                            '<h1 class="detail-title">' + esc(a.title) + '</h1>'
                            +
                            '<div class="detail-body">' + paras + '</div>' +
                            '<div class="detail-footer"><span>Posted by ' +
                                esc(a.source) + '</span><span>School-wide notice</span></div>';
                            }

                            function renderAssignments() {
                            var el = $('view-assignments');
                            var filters =
                            ['all','pending','submitted','overdue'];
                            var tabs = filters.map(function (f) {
                            var label = f.charAt(0).toUpperCase() + f.slice(1);
                            var count = f === 'all' ? data.assignments.length :
                            data.assignments.filter(function (a) { return a.status === f; }).length;
                            return '<button class="tab' + (state.asgFilter === f ? ' active' : '') + '" data-f="' + f + '">' + label + ' (' + count +
                              ')</button>';
                            }).join('');

                            var list = data.assignments.filter(function (a) {
                            return state.asgFilter === 'all' || a.status ===
                            state.asgFilter; });

                            var rows = list.length ? list.map(function (a) {
                            return '<div class="assign-row"> <div> <div class="t">' + esc(a.title) + '</div>' +
                                '<div class="m">' + esc(a.subject) + ' · Due ' +
                                  esc(a.due) + '</div> </div>' +
                              '<span class="status-chip ' + a.status + '">' +
                                a.status + '</span> </div>';
                            }).join('') : '<div class="empty">No assignments in this category.</div>';

                            el.innerHTML =
                            '<div class="page-head"> <h1>Assignments</h1> <p>Homework, projects and practicals</p> </div>' +
                            '<div class="tabs">' + tabs + '</div>' +
                            '<div class="card">' + rows + '</div>' +
                            '<p style="font-size:11.5px;color:var(--text-muted);padding:0 4px;"> Submit work through your subject teacher or the class representative. Overdue items affect your continuous assessment.</p>';

                            el.querySelectorAll('.tab').forEach(function (t) {
                            t.addEventListener('click', function () {
                            state.asgFilter = t.getAttribute('data-f');
                            renderAssignments(); });
                            });
                            }

                            function renderNotifications() {
                            var el = $('view-notifications');
                            var notes = computeNotifications();
                            var rows = notes.length ? notes.map(function (n, i)
                            {
                            var iconMap = { bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>', doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>', warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>', pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>', wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>' };
                            return '<div class="notif-row" data-idx="' + i + '"> ' +
                              '<div class="notif-icon ' + (n.cls || '') + '">' + (iconMap[n.iconSvg] || '') + '</div>' +
                              '<div class="body"> <div class="t">' + esc(n.title) + '</div> <div class="m">' + esc(n.body) + '</div> </div> </div>';
                            }).join('') : '<div class="empty">You\'re all caught up.</div>';

                            el.innerHTML =
                            '<div class="page-head"> <h1>Notifications</h1> <p>' + notes.length + ' item' + (notes.length ===
                                1 ? '' : 's') + ' need your attention</p> </div>' +
                            '<div class="card">' + rows + '</div>' +
                            '<p style="font-size:11.5px;color:var(--text-muted);padding:0 4px;"> Notification preferences can be adjusted in Settings.</p>';

                            el.querySelectorAll('.notif-row').forEach(function
                            (r) {
                            r.addEventListener('click', function () {
                            var n = notes[Number(r.getAttribute('data-idx'))];
                            if (!n) return;
                            if (n.view === 'announcement')
                            openAnnouncement(n.params.id);
                            else switchView(n.view);
                            });
                            });
                            }

                            function renderSearchResults() {
                            var container = $('searchResults');
                            if (!container) return;
                            var q = state.searchQuery.trim().toLowerCase();
                            var groups = {};

                            if (q) {
                            data.announcements.forEach(function (a) {
                            if (a.title.toLowerCase().indexOf(q) !== -1 ||
                            a.body.toLowerCase().indexOf(q) !== -1) {
                            (groups.Announcements = groups.Announcements ||
                            []).push({
                            title: a.title, meta: a.tag + ' · ' + a.when,
                            action: (function (id) { return function () {
                            openAnnouncement(id); }; })(a.id)
                            });
                            }
                            });
                            data.assignments.forEach(function (a) {
                            if (a.title.toLowerCase().indexOf(q) !== -1 ||
                            a.subject.toLowerCase().indexOf(q) !== -1) {
                            (groups.Assignments = groups.Assignments ||
                            []).push({
                            title: a.title, meta: a.subject + ' · ' + a.status,
                            action: function () { switchView('assignments'); }
                            });
                            }
                            });
                            data.grades.forEach(function (g) {
                            if (g.subject.toLowerCase().indexOf(q) !== -1) {
                            (groups.Subjects = groups.Subjects || []).push({
                            title: g.subject, meta: g.grade + (g.score !== null
                            ? ' · ' + g.score + '%' : ''),
                            action: (function (sub) { return function () {
                            openGradeDetail(sub); }; })(g.subject)
                            });
                            }
                            });
                            Object.keys(data.timetable).forEach(function (day) {
                            data.timetable[day].forEach(function (p) {
                            if (p.type === 'break') return;
                            if (p.subject.toLowerCase().indexOf(q) !== -1 ||
                            (p.teacher && p.teacher.toLowerCase().indexOf(q) !==
                            -1)) {
                            (groups['Timetable · ' + day] = groups['Timetable · ' + day] || []).push({
                            title: p.subject, meta: [p.time, p.teacher].filter(Boolean).join(' · '),
                            action: function () { switchView('timetable'); }
                            });
                            }
                            });
                            });
                            }

                            var body = '';
                            var keys = Object.keys(groups);
                            if (!q) body = '<div class="empty">Type to search announcements, assignments, subjects and timetable.</div>';
                            else if (!keys.length) body = '<div class="empty">No results for "' + esc(state.searchQuery) + '". </div>';
                            else keys.forEach(function (k) {
                            body += '<div class="search-group"> <h3>' + esc(k) + '</h3>' +
                              groups[k].map(function (r, i) {
                              return '<div class="search-result" data-g="' + esc(k) + '" data-i="' + i + '">' +
                                '<div class="t">' + esc(r.title) + '</div> <div class="m">' + esc(r.meta) + '</div> </div>';
                              }).join('') + ' </div>';
                            });

                            container.innerHTML = body;
                            container.querySelectorAll('.search-result').forEach(function
                            (r) {
                            r.addEventListener('click', function () {
                            var k = r.getAttribute('data-g'), i =
                            Number(r.getAttribute('data-i'));
                            groups[k][i].action();
                            });
                            });
                            }

                            function renderSearch() {
                            var el = $('view-search');
                            el.innerHTML =
                            '<div class="page-head"> <h1>Search</h1> <p>Find anything across the portal</p> </div>' +
                            '<input class="search-input" id="searchInput" placeholder="Search…" value="' + esc(state.searchQuery) + '">' +
                            '<div id="searchResults"></div>';

                            var inp = $('searchInput');
                            inp.addEventListener('input', function (e) {
                            state.searchQuery = e.target.value;
                            renderSearchResults();
                            });
                            inp.focus();
                            inp.setSelectionRange(inp.value.length,
                            inp.value.length);
                            renderSearchResults();
                            }

                            function renderProfile() {
                            var el = $('view-profile');
                            var p = data.profile;
                            function row(k, v) { return '<div class="info-row"> <span class="k">' + esc(k) + '</span><span class="v">' + esc(v) + '</span></div>'; }
                            el.innerHTML =
                            '<div class="page-head"> <h1>My Profile</h1> <p>Your school and contact details</p> </div>' +
                            '<div class="card"> <div class="profile-top"> <div class="big-av">' + esc(p.initials) + ' </div>' +
                                '<h2>' + esc(p.name) + '</h2> <p>' + esc(p.form) + '</p>' +
                                (p.house ? '<span class="house-badge" style="--house-color:' + (HOUSE_COLOURS[p.house] || { value:'#64748b', name:'' }).value + '"><span class="house-badge-dot" aria-hidden="true"></span>' + esc(p.house) + ' House · ' + esc((HOUSE_COLOURS[p.house] || { name:'' }).name) + '</span>' : '') +
                              '</div>' +
                              row('Student ID', p.id) + row('Programme',
                              p.programme) +                                                             row('Level', p.level) +
                              row('Date of Birth',
                              p.dob) + row('Email', p.email) +
                              row('Guardian', p.guardian) + row('Guardian Phone', p.guardianPhone) + ' </div>' +
                            '<p style="font-size:11.5px;color:var(--text-muted);padding:0 4px;">To correct information on this page, please contact the school office.</p>';
                            }

function renderSettings() {
                            var el = $('view-settings');
                            var s = data.settings;

                            function toggleRow(label, desc, key, checked) {
                            return '<div class="toggle-row"> <div> <div class="label">' + esc(label) + '</div>' +
                                '<div class="desc">' + esc(desc) + '</div> </div>' +
                              '<label class="switch"><input type="checkbox" data-pref="' + key + '"' + (checked ? ' checked' : '' )
                                  + '><span class="slider"></span></label></div>'
                                  ; }
                                  el.innerHTML='<div class="page-head"><h1>Settings</h1><p>Appearance, notifications and account</p></div>'
                                  + '<div class="card"><div class="card-head"><h3>Appearance</h3></div>'
                                  + '<div class="toggle-row"><div><div class="label">Dark mode</div>'
                                  + '<div class="desc">Use dark theme</div></div>'
                                  + '<label class="switch"><input type="checkbox" id="darkToggle"' + (s.theme==='dark' ? ' checked' : '') + '><span class="slider"></span></label></div></div>'
                                  + '<div class="card"><div class="card-head"><h3>Notifications</h3></div>'
                                  + toggleRow('Fee reminders', 'When a balance is outstanding'
                                  , 'fees' , s.notifications.fees) +
                                  toggleRow('Exam alerts', 'Countdown to mid-semester and end of semester'
                                  , 'exams' , s.notifications.exams) +
                                  toggleRow('Announcements', 'School-wide notices'
                                  , 'announcements' ,
                                  s.notifications.announcements) +
                                  toggleRow('Assignments', 'Due soon and overdue items'
                                  , 'assignments' , s.notifications.assignments)
                                  + '</div>'
                                  + '<div class="card"><div class="card-head"><h3>Change password</h3></div>'
                                  + '<p class="note" style="margin-bottom:12px;">Choose a new password (at least 8 characters). You can use this to replace your temporary password.</p>'
                                  + '<div style="display:grid;gap:10px;max-width:320px;">'
                                  + '<label style="font-size:12px;font-weight:600;color:var(--text-muted);">New password<input type="password" id="setNewPassword" autocomplete="new-password" style="display:block;width:100%;margin-top:4px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg);color:var(--text);"></label>'
                                  + '<label style="font-size:12px;font-weight:600;color:var(--text-muted);">Confirm new password<input type="password" id="setConfirmPassword" autocomplete="new-password" style="display:block;width:100%;margin-top:4px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg);color:var(--text);"></label>'
                                  + '<div><button type="button" class="btn-ghost" id="changePasswordBtn">Update password</button></div>'
                                  + '<div id="changePasswordMsg" class="note" style="min-height:1.2em;"></div>'
                                  + '</div>'
                                  + '</div>'
                                  + '<div class="card"><div class="card-head"><h3>Account</h3></div>'
                                  + '<p class="note">Student records are managed by authorized school staff.</p>'
                                  + '<button id="settingsLogout" class="btn-ghost">Log out</button></div>'
                                  + '<p style="font-size:11.5px;color:var(--text-muted);padding:0 4px;">Anlo Technical Institute · Student Portal</p>'
                                  ; el.querySelectorAll('[data-pref]').forEach(function
                                  (cb) { cb.addEventListener('change', function
                                  () {
                                  data.settings.notifications[cb.getAttribute('data-pref')]=cb.checked;
                                  save(); renderNotifications(); updateBadges();
                                  }); });
                                  var dt = $('darkToggle');
                                  if (dt) dt.addEventListener('change', function(e){ data.settings.theme = e.target.checked ? 'dark' : 'light'; save(); applyTheme(); });
                                  var cpBtn = $('changePasswordBtn');
                                  if (cpBtn) cpBtn.addEventListener('click', async function(){
                                    var np = $('setNewPassword'), cp = $('setConfirmPassword'), msg = $('changePasswordMsg');
                                    if (msg) msg.textContent = '';
                                    var pw = np ? np.value : '';
                                    var pw2 = cp ? cp.value : '';
                                    if (!pw || pw.length < 8) { if (msg) { msg.textContent = 'Password must be at least 8 characters.'; msg.style.color = 'var(--red)'; } return; }
                                    if (pw !== pw2) { if (msg) { msg.textContent = 'Passwords do not match.'; msg.style.color = 'var(--red)'; } return; }
                                    cpBtn.disabled = true;
                                    if (msg) { msg.textContent = 'Updating…'; msg.style.color = 'var(--text-muted)'; }
                                    try {
                                      if (backend && backend.changePassword) await backend.changePassword(pw);
                                      else throw new Error('Password change is not available.');
                                      if (np) np.value = ''; if (cp) cp.value = '';
                                      if (msg) { msg.textContent = 'Password updated successfully.'; msg.style.color = 'var(--green)'; }
                                    } catch (err) {
                                      console.error(err);
                                      if (msg) { msg.textContent = (err && err.message) ? err.message : 'Could not update password.'; msg.style.color = 'var(--red)'; }
                                    } finally {
                                      cpBtn.disabled = false;
                                    }
                                  });
                                  $('settingsLogout').addEventListener('click',
                                  doLogout);
                                  enhancePasswordInputs(el); }
                                  /*============ROUTER============*/ var
                                  RENDERERS={ dashboard: renderDashboard,
                                  timetable: renderTimetable, subjects:
                                  renderSubjects, grades:
                                  renderGrades, attendance: renderAttendance,
                                  fees: renderFees, announcements:
                                  renderAnnouncements, assignments:
                                  renderAssignments, notifications:
                                  renderNotifications, search: renderSearch,
                                  profile: renderProfile, 'profile-edit':
                                  renderProfileEdit, settings:
                                  renderSettings };

                                  function switchView(viewId, navView, isBack) {
                                    if (typeof showPageLoader === 'function') showPageLoader(true);
                                    setTimeout(function(){
                                      if (viewId === 'profile-edit') renderProfileEdit();
                                      if (!isBack && state.currentView && state.currentView !== viewId) {
                                        if (navHistory[navHistory.length - 1] !== state.currentView) {
                                          navHistory.push(state.currentView);
                                        }
                                      }
                                      document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
                                      var target = $('view-' + viewId);
                                      if (target) target.classList.add('active');
                                      var mappedNav = navView || viewToNavMap[viewId] || viewId;
                                      document.querySelectorAll('.nav-link').forEach(function (l) { l.classList.remove('active'); });
                                      var link = document.querySelector('.nav-link[data-view="' + mappedNav + '"]');
                                      if (link) link.classList.add('active');
                                      state.currentView = viewId;
                                      $('appShell').classList.toggle('dashboard-wide', viewId === 'dashboard');
                                      closeSidebar();
                                      var backContainer = $('globalBackContainer');
                                      if (viewId === 'dashboard') {
                                        backContainer.style.display = 'none';
                                      } else {
                                        backContainer.style.display = 'flex';
                                      }
                                      var h = target && target.querySelector('h1');
                                      if (h) {
                                        h.setAttribute('tabindex', '-1');
                                        h.focus({ preventScroll: true });
                                      }
                                      var hm = (typeof loaderHoldMs === 'function') ? loaderHoldMs() : 420;
                                      if (hm < 0) { updateLoaderForNetwork(); return; }
                                      setTimeout(function(){ if (typeof showPageLoader === 'function') showPageLoader(false); }, hm);
                                    }, 60);
                                  } function goBack()
                                  { if (navHistory.length> 0) {
                                var prevView = navHistory.pop();
                                switchView(prevView, null, true);
                                } else {
                                switchView('dashboard', 'dashboard', true);
                                }
                                }

                                function renderAll() {
                                Object.keys(RENDERERS).forEach(function (k) {
                                try { RENDERERS[k](); } catch (e) {
                                console.error('render ' + k, e); }
                                });
                                updateBadges();
                                applyRoleUI();
                                $('sideName').textContent = data.profile.name;
                                $('sideMeta').textContent = data.profile.form;
                                $('sideAvatar').textContent =
                                data.profile.initials;
                                }

                                /* ============ EVENT WIRING ============ */
                                var loginBtn = $('loginBtn');
                                if (loginBtn) loginBtn.addEventListener('click', attemptLogin);

                                var lp = $('loginPassword');
                                if (lp) lp.addEventListener('keydown', function (e) { if (e.key === 'Enter') attemptLogin(); });
                                var lid = $('loginId');
                                if (lid) lid.addEventListener('keydown', function (e) { if (e.key === 'Enter') { var p=$('loginPassword'); if(p) p.focus(); } });

                                // Sidebar navigation
                                document.querySelectorAll('.nav-link').forEach(function
                                (link) {
                                link.addEventListener('click', function (e) {
                                e.preventDefault();
                                switchView(link.getAttribute('data-view'));
                                });
                                });

                                // Topbar actions
                                $('searchBtn').addEventListener('click', function () {
                                switchView('search');
                                });
                                $('bellBtn').addEventListener('click', function () {
                                switchView('notifications');
                                });
                                $('themeBtn').addEventListener('click', function () {
                                data.settings.theme = (data.settings.theme === 'dark') ? 'light' : 'dark';
                                save();
                                applyTheme();
                                toast('Switched to ' + (data.settings.theme === 'dark' ? 'dark' : 'light') + ' mode');
                                });

                                // Global back button
                                $('globalBackBtn').addEventListener('click', goBack);

                                // Sidebar footer
                                $('logoutBtn').addEventListener('click', doLogout);

                                // Boot
                                var goBtn = $('goLoginBtn');
                                if (goBtn) {
                                  goBtn.addEventListener('click', function(){
                                    $('landingScreen').style.display = 'none';
                                    $('loginScreen').style.display = 'flex';
                                    setTimeout(function(){ var p=$('loginPassword'); if(p) p.focus(); }, 100);
                                  });
                                }
                                // inactivity tracking
                                ['click','keydown','mousemove','touchstart','scroll'].forEach(function(evt){
                                  window.addEventListener(evt, function(){ touchActivity(); }, {passive:true});
                                });
                                document.addEventListener('visibilitychange', function(){
                                  if (!document.hidden && data.session.loggedIn) touchActivity();
                                });
                                async function restoreAuthentication() {
                                  $('landingScreen').style.display = 'flex';
                                  $('loginScreen').style.display = 'none';

                                  $('appShell').style.display = 'none';
                                  applyTheme();
                                  if (!backend || !backend.isConfigured()) return;
                                  try {
                                    var restoredData = await backend.restoreSession();
                                    if (!restoredData) return;

                                    var last = parseInt(localStorage.getItem('ati_last_active') || '0', 10);
                                    if (last && Date.now() - last > 5 * 60 * 1000) {
                                      await backend.signOut();
                                      localStorage.removeItem('ati_last_active');
                                      return;
                                    }
                                    data = restoredData;
                                    enterApp();
                                  } catch (error) {
                                    console.error('Could not restore the student session', error);
                                    $('loginError').textContent = 'Your session could not be restored. Please sign in again.';
                                    $('loginScreen').style.display = 'flex';
                                  }
                                }
                                enhancePasswordInputs(document);
                                restoreAuthentication();
                                })();
                                });
