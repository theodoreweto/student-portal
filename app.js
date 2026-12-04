// Wrapped in DOMContentLoaded to guarantee the HTML is fully loaded before running
document.addEventListener('DOMContentLoaded', function() {
(function () {
'use strict';

/* ============ STORAGE ============ */
var KEY = 'ati_student_portal_demo_v1';
var HOUSE_COLOURS = {
  Axorlu: { name:'Green', value:'#15803d' },
  Gbordzo: { name:'Blue', value:'#2563eb' },
  Wenya: { name:'Yellow', value:'#a16207' },
  Tamaklo: { name:'Red', value:'#dc2626' }
};
function defaultTimetable() {
var slots = [
  { time:'07:30–08:45' },
  { time:'08:45–09:30', subject:'Breakfast', type:'break' },
  { time:'09:30–10:45' },
  { time:'10:45–12:00' },
  { time:'12:00–12:50', subject:'Lunch', type:'break' },
  { time:'12:50–14:05' },
  { time:'14:05–15:20' },
  { time:'15:20–15:30', subject:'Pack-up and dismissal', type:'close' }
];
var subjects = {
  'Core Mathematics': { teacher:'Mr. Owusu-Ansah' },
  'English Language': { teacher:'Mrs. Adjei' },
  'Integrated Science': { teacher:'Mr. Boateng' },
  'Physics': { teacher:'Mr. Yeboah' },
  'Chemistry': { teacher:'Mrs. Amankwah' },
  'Social Studies': { teacher:'Mr. Frimpong' },
  'Biology': { teacher:'Ms. Darko' },
  'Elective Mathematics': { teacher:'Mr. Owusu-Ansah' }
};
function buildDay(subjectList) {
  var subjectIndex = 0;
  return slots.map(function(slot) {
    if (slot.type) return Object.assign({}, slot);
    var subject = subjectList[subjectIndex++];
    var details = subjects[subject];
    return {
      time:slot.time,
      subject:subject,
      teacher:details.teacher
    };
  });
}
return {
  Mon:buildDay(['Core Mathematics','English Language','Integrated Science','Physics','Chemistry']),
  Tue:buildDay(['Physics','Core Mathematics','Chemistry','Social Studies','Biology']),
  Wed:buildDay(['English Language','Integrated Science','Elective Mathematics','Biology','Social Studies']),
  Thu:buildDay(['Integrated Science','Physics','Social Studies','Chemistry','Core Mathematics']),
  Fri:buildDay(['Chemistry','Social Studies','Biology','English Language','Elective Mathematics'])
};
}

function attendancePctFromWeeks(weeks){
  var allRows=[];
  (weeks||[]).forEach(function(w){ if(w && w.rows) w.rows.forEach(function(r){ allRows.push(r); }); });
  var total = allRows.reduce(function(sum,r){ return sum + (r.total||0); }, 0);
  var present = allRows.reduce(function(sum,r){ return sum + (r.present||0); }, 0);
  if(total<=0) return 0;
  return Math.round((present/total)*100);
}

function defaultAttendance(baseWeek) {
  var subjects = ['Core Mathematics','English Language','Integrated Science','Social Studies','Physics','Chemistry','Biology'];
  var weeks = [];
  var bw = (typeof baseWeek === 'number') ? baseWeek : ((data && data.term && data.term.week) ? data.term.week : 8);
  for (var w = 0; w < 4; w++) {
    var wkNum = Math.max(1, bw - w);
    var rows = subjects.map(function(subj, si) {
      var present = 4, absent = 0;
      var seed = w * 10 + si;
      if (seed % 7 === 0) { present = 3; absent = 1; }
      if (seed % 11 === 0) { present = 4; absent = 0; }
      return { subject: subj, present: present, absent: absent, total: present + absent };
    });
    weeks.push({ weekNum: wkNum, rows: rows });
  }
  return weeks;
} var DEFAULTS={ version: 8,
  session: { loggedIn: false, role: 'student' }, settings: { theme: 'light' ,
  notifications: { fees:true, exams:true, announcements:true, assignments:true
  }, language: 'en' }, profile: { name:'Kwabena Asante', initials:'KA',
  id:'ATI-0471', pin:'1234',
  studentId:'ATI-0471',
  admissionDate:'12 Sep 2023',
  course:'General Science',
  programme:'General Science',
  currentLevel:'SHS 2 (Form 2)',
  level:'SHS 2 (Form 2)',
  gender:'Male',
  hometown:'Cape Coast, Central Region',
  yearOfCompletion:'2026',
  dateOfBirth:'14 Aug 2008',
  dob:'14 Aug 2008',
  studentPhone:'+233 24 111 2233',
  phone:'+233 24 111 2233',
  guardian:'Mr. Yaw Asante',
  guardianPhone:'+233 24 555 0198',
  email:'kwabena.asante@example.com',
  house:'Axorlu',
  form:'SHS 2 · General Science',
  avatar:null },
  term: { name:'Term 2', week:8, totalWeeks:12, nextExamDate:'' }, stats: {
  average:69.8, attendance:94, rank:15, classSize:48 }, fees: { items: [ {
  id:'tuition', desc:'Tuition & Academic Fees', amount:1500, paid:1500,
  note:'Payment received' }, { id:'boarding', desc:'Boarding & Feeding', amount:600, paid:300, note:'Part payment' }, {
  id:'pta', desc:'PTA Levy', amount:250, paid:0, note:'Outstanding' }, {
  id:'exam', desc:'Examination Fees', amount:400, paid:0, note:'Outstanding' }
  ], payments: [ { id:'REC-002', date:'Date not recorded', method:'Mobile Money', amount:300 }, { id:'REC-001', date:'Date not recorded', method:'Bank Transfer', amount:1500 } ] }, grades: [ { subject:'Core Mathematics',
  score:78, ca:26, caMax:30, exam:52, examMax:70, grade:'B2', classAvg:64,
  teacher:'Mr. Owusu-Ansah', comment:'Demonstrates consistent academic effort. Improvement is advised in examination time management.' }, { subject:'English Language', score:71, ca:24, caMax:30,
  exam:47, examMax:70, grade:'B2', classAvg:66, teacher:'Mrs. Adjei',
  comment:'Shows good comprehension and analytical ability. Essay organisation requires further development.' }, {
  subject:'Integrated Science', score:82, ca:28, caMax:30, exam:54, examMax:70,
  grade:'A1', classAvg:61, teacher:'Mr. Boateng', comment:'Excellent understanding of scientific concepts and practical procedures.' }, { subject:'Social Studies', score:58, ca:20,
  caMax:30, exam:38, examMax:70, grade:'C5', classAvg:60, teacher:'Mr. Frimpong', comment:'Performance is below expectation. Participation in remedial sessions is recommended.' }, { subject:'Physics', score:74, ca:25, caMax:30, exam:49,
  examMax:70, grade:'B2', classAvg:58, teacher:'Mr. Yeboah', comment:'Displays steady improvement from the preceding term.' }, { subject:'Chemistry', score:68, ca:22, caMax:30,
  exam:46, examMax:70, grade:'B3', classAvg:59, teacher:'Mrs. Amankwah',
  comment:'Further revision of organic chemistry topics is recommended.' }, { subject:'Biology',
  score:65, ca:21, caMax:30, exam:44, examMax:70, grade:'B3', classAvg:62,
  teacher:'Ms. Darko', comment:'Satisfactory performance. Greater accuracy is required in the labelling of diagrams.'
  }, { subject:'Elective Mathematics', score:null, ca:null, caMax:30, exam:null,
  examMax:70, grade:'Pending', classAvg:null, teacher:'Mr. Owusu-Ansah',
  comment:'Mid-term paper not yet returned.' } ], termHistory: [ { term:'Previous term', average:68.2, aggregate:14, subjects:[ { subject:'Core Mathematics', score:75 }, { subject:'English Language', score:70 }, {
  subject:'Integrated Science', score:79 }, { subject:'Social Studies', score:55
  }, { subject:'Physics', score:71 }, { subject:'Chemistry', score:65 }, {
  subject:'Biology', score:63 } ]  }, { term:'Earlier term', average:65.4,
  aggregate:17, subjects:[ { subject:'Core Mathematics', score:68 }, {
  subject:'English Language', score:66 }, { subject:'Integrated Science',
  score:74 }, { subject:'Social Studies', score:52 }, { subject:'Physics',
  score:66 }, { subject:'Chemistry', score:60 }, { subject:'Biology', score:61 }
  ]} ], timetable: defaultTimetable(), attendance: defaultAttendance(8),
  announcements: [
  { id:'a1', tag:'Academic', tagClass:'', when:'Date to be confirmed',
  source:'Academic Office', title:'Assessment timetable',
  body:'The assessment timetable will be shared here once the school confirms the dates.',
  full:[ 'Check here for the assessment timetable once the dates have been confirmed.',
  "For questions, contact the Academic Office through the school's usual channels." ],
  read:false },
  { id:'a2', tag:'General', tagClass:'', when:'Date to be confirmed',
  source:'Sports Department', title:'Sports day information',
  body:'Details and dates for school sports activities will be posted here when confirmed.',
  full:[ 'Check this page for updates about school sports activities.',
  'Dates and arrangements should be confirmed by the school before students make plans.' ],
  read:false },
  { id:'a3', tag:'General', tagClass:'', when:'Date to be confirmed',
  source:'Health Office', title:'Student health services',
  body:'Check with the school office for current information about student health services.',
  full:[ 'For current information about student health services, please contact the school office.' ],
  read:false },
  { id:'a4', tag:'Library', tagClass:'', when:'Date to be confirmed',
  source:'Library', title:'Library information',
  body:'Please check with the library for current opening hours and services.',
  full:[ 'Opening hours and available services can change during the school year. Check with the library for current information.' ],
  read:true },
  { id:'a5', tag:'Sports', tagClass:'', when:'Date to be confirmed',
  source:'Sports Department', title:'Sports team trials',
  body:'Trial dates will be posted here once confirmed.',
  full:[ 'Check this page or contact the Sports Department for confirmed trial dates.' ],
  read:true }
  ], assignments: [ { id:'as1', subject:'Core Mathematics',
  title:'Quadratic Equations Worksheet', due:'To be confirmed',
  status:'pending' }, { id:'as2', subject:'English Language',
  title:'Argumentative Essay — 600 words', due:'To be confirmed',
  status:'pending' }, { id:'as3', subject:'Integrated Science', title:'Practical Report — Titration', due:'Yesterday', status:'overdue' }, { id:'as4',
  subject:'Physics', title:'Projectile Motion Problems', due:'Submitted',
  status:'submitted' }, { id:'as5', subject:'Chemistry',   title:'Organic Chemistry Flashcards', due:'To be confirmed', status:'pending' }, { id:'as6',
  subject:'Social Studies', title:'Group Presentation — Governance',
  due:'Submitted', status:'submitted' } ] }; function clone(o) { return JSON.parse(JSON.stringify(o)); } function load() { try { var
  r=localStorage.getItem(KEY); if (!r) return null; var p=JSON.parse(r); if (p
  && (p.version===4 || p.version===5 || p.version===6 || p.version===7 || p.version===8)) {
    if (p.version === 4) {
      p.version = 5;
      p.timetable = defaultTimetable();
      needsStorageMigration = true;
    }
    if (p.version === 5) {
      p.version = 6;
      if (p.profile && p.profile.id === 'ATI-DEMO-0471') p.profile.id = 'ATI-0471';
      if (p.profile && p.profile.studentId === 'ATI-DEMO-0471') p.profile.studentId = 'ATI-0471';
      needsStorageMigration = true;
    }
    if (p.version === 6) {
      p.version = 7;
      if (p.term && p.term.name === 'Term 2 · Sample data') p.term.name = 'Term 2';
      if (p.fees && Array.isArray(p.fees.items)) {
        p.fees.items.forEach(function(item) {
          if (item.note === 'Sample payment record') item.note = 'Payment received';
          if (item.note === 'Sample part payment') item.note = 'Part payment';
        });
      }
      if (p.fees && Array.isArray(p.fees.payments)) {
        p.fees.payments.forEach(function(payment) {
          if (payment.id === 'DEMO-REC-002') payment.id = 'REC-002';
          if (payment.id === 'DEMO-REC-001') payment.id = 'REC-001';
          if (payment.date === 'Sample date') payment.date = 'Date not recorded';
        });
      }
      if (Array.isArray(p.termHistory)) {
        p.termHistory.forEach(function(term) {
          if (term.term === 'Previous term · Sample') term.term = 'Previous term';
          if (term.term === 'Earlier term · Sample') term.term = 'Earlier term';
        });
      }
      if (Array.isArray(p.announcements)) {
        p.announcements.forEach(function(announcement) {
          if (announcement.when === 'Sample notice') announcement.when = 'Date to be confirmed';
        });
      }
      if (Array.isArray(p.assignments)) {
        p.assignments.forEach(function(assignment) {
          if (typeof assignment.due === 'string' && assignment.due.indexOf('Sample deadline') === 0) {
            assignment.due = 'To be confirmed';
          }
        });
      }
      needsStorageMigration = true;
    }
    if (p.version === 7) {
      p.version = 8;
      if (p.timetable) {
        Object.keys(p.timetable).forEach(function(day) {
          if (Array.isArray(p.timetable[day])) {
            p.timetable[day].forEach(function(period) {
              if (period && Object.prototype.hasOwnProperty.call(period, 'room')) {
                delete period.room;
              }
            });
          }
        });
      }
      needsStorageMigration = true;
    }
    if (p.profile && !p.profile.house) p.profile.house = 'Axorlu';
    if (!Array.isArray(p.attendance) || !p.attendance.length || (p.attendance[0] && typeof p.attendance[0].status === 'string')) {
      p.attendance = defaultAttendance((p.term && p.term.week) ? p.term.week : 8);
    }
    return p;
  } } catch (e) { console.warn('load failed', e); }
  return null; } function save() { try { localStorage.setItem(KEY,
  JSON.stringify(data)); return true; } catch (e) { console.warn('save failed', e); return false; } } var
  needsStorageMigration = false; var data=load(); if (!data) { data=clone(DEFAULTS); save(); } else if (needsStorageMigration) { save(); }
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
      var configuredExamDate = data.term && data.term.nextExamDate;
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
        function attemptLogin() {
          var id = $('loginId').value.trim(), pin = $('loginPin').value.trim(),
          err = $('loginError');
          if (!id || !pin) { err.textContent = 'Enter your Student ID and PIN.'; return; }
          if (id !== data.profile.id || pin !== data.profile.pin) {
            err.textContent = 'Incorrect Student ID or PIN. Try again.'; return; }
          err.textContent = '';
          data.session.loggedIn = true; save();
          enterApp();
          toast('Signed in as ' + (data.profile.name || 'Student'));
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
        function doLogout() {
          clearInactivityTimer();
          try { localStorage.removeItem('ati_last_active'); } catch(e){}
          data.session.loggedIn = false; save();
          $('appShell').style.display = 'none';
          $('loginScreen').style.display = 'none';
          $('landingScreen').style.display = 'flex';
          var lp = $('loginPin'); if (lp) lp.value = '';
          var le = $('loginError'); if (le) le.textContent = '';
          navHistory = [];
          applyTheme();
        }
        function setRole(role) {
        data.session.role = role; save(); applyRoleUI();
        toast(role === 'parent' ? 'Switched to Parent View' : 'Switched to Student View');
        }
        function applyRoleUI() {
        var parent = data.session.role === 'parent';
        $('roleBanner').classList.toggle('show', parent);
        $('roleBanner').textContent = parent ? 'Viewing as parent of ' +
        data.profile.name : '';
        $('brandSub').textContent = parent ? 'Parent Portal' : 'Student Portal';
        }

        /* ============ ACTIONS ============ */
        function markRead(id) { var a = findAnn(id); if (!a || a.read) return false; a.read = true; save(); return true; }
        function markAllRead() {
        var c = false;
        data.announcements.forEach(function (a) { if (!a.read) { a.read = true;
        c = true; } });
        if (c) save();
        return c;
        }

        /* ============ PAYMENT GATEWAY (simulated) ============ */
        var gw = { step:'form', amount:0, method:'Mobile Money', receipt:null };
        function openPaymentGateway(prefillAmount, prefillMethod) {
        gw = { step:'form', amount: prefillAmount || 0, method: prefillMethod ||
        'Mobile Money', receipt:null };
        renderGateway();
        }
        function renderGateway() {
        if (gw.step === 'form') {
        var bal = balance();
        var html =
        '<div class="modal-head"> <h2>Pay Fees</h2><button class="modal-close" aria-label="Close">✕</button> </div>' +
        '<div class="pay-form">' +
          '<div style="font-size:11px;color:var(--text-muted);font-weight:700;letter-spacing:0.06em;text-transform:uppercase;"> Outstanding balance</div>' +
          '<div style="font-size:22px;font-weight:800;color:var(--heading);margin-bottom:6px;"> ' + money(bal) + '</div>' +
          '<label for="gwAmount">Amount (₵)</label>' +
          '<input id="gwAmount" type="number" inputmode="decimal" min="1" step="0.01" value="' + (gw.amount || '') + '" placeholder="0.00">' +
          '<label for="gwMethod">Payment method</label>' +
          '<select id="gwMethod">' +
            '<option' + (gw.method==='Mobile Money' ? ' selected' : '' )
              + '>Mobile Money</option>' + '<option' +
              (gw.method==='Bank Transfer' ? ' selected' : '' )
              + '>Bank Transfer</option>' + '<option' + (gw.method==='Card'
              ? ' selected' : '' ) + '>Card</option>' + '</select>'
              + '<button id="gwNext" class="btn-primary">Continue</button>'
              + '<p class="note">Simulated gateway — no real money moves. Applied to outstanding items in the order shown on the Fees page.</p>'
              + '</div>' ; openModal(html);
              $('gwNext').addEventListener('click', function () { var
              amt=Number($('gwAmount').value), bal=balance(); if (!isFinite(amt)
              || amt <=0) { toast('Enter a valid amount'); return; } if (amt>
              bal) { toast('Amount exceeds balance of ' + money(bal)); return; }
              gw.amount = Math.round(amt * 100) / 100;
              gw.method = $('gwMethod').value;
              gw.step = 'pin';
              renderGateway();
              });
              return;
              }

              if (gw.step === 'pin') {
              var html2 =
              '<div class="modal-head"> <h2>Confirm Payment</h2><button class="modal-close" aria-label="Close">✕</button> </div>' +
              '<div style="text-align:center;margin-bottom:6px;">' +
                '<div style="font-size:11px;color:var(--text-muted);font-weight:700;letter-spacing:0.06em;text-transform:uppercase;"> Paying</div>' +
                '<div style="font-size:30px;font-weight:800;color:var(--heading);letter-spacing:-0.02em;"> ' + money(gw.amount) + '</div>' +
                '<div style="font-size:12px;color:var(--text-muted);margin-top:2px;"> via ' + esc(gw.method) + '</div>' +
                '</div>' +
              '<div style="font-size:12px;color:var(--text-muted);text-align:center;margin-top:14px;"> Enter your 4-digit PIN</div>' +
              '<div class="pin-boxes" id="pinBoxes">' +
                '<input inputmode="numeric" maxlength="1" aria-label="PIN digit 1">' +
                '<input inputmode="numeric" maxlength="1" aria-label="PIN digit 2">' +
                '<input inputmode="numeric" maxlength="1" aria-label="PIN digit 3">' +
                '<input inputmode="numeric" maxlength="1" aria-label="PIN digit 4">' +
                '</div>' +
              '<button id="gwPay" class="btn-primary" style="margin-top:18px;">Pay ' + money(gw.amount) + '</button>'
              +
              '<button id="gwBack" class="btn-ghost" style="margin-top:8px;">Back</button>';
              openModal(html2);
              var boxes = document.querySelectorAll('#pinBoxes input');
              boxes.forEach(function (b, i) {
              b.addEventListener('input', function () {
              b.value = b.value.replace(/\D/g, '').slice(0, 1);
              if (b.value && i < boxes.length - 1) boxes[i + 1].focus(); });
                b.addEventListener('keydown', function (e) { if
                (e.key==='Backspace' && !b.value && i> 0) boxes[i - 1].focus();
                });
                });
                setTimeout(function () { boxes[0].focus(); }, 80);
                $('gwBack').addEventListener('click', function () { gw.step =
                'form'; renderGateway(); });
                $('gwPay').addEventListener('click', function () {
                var pin = Array.prototype.map.call(boxes, function (b) { return b.value; }).join('');
                if (pin !== data.profile.pin) { toast('Incorrect PIN'); return;
                }
                gw.step = 'processing';
                renderGateway();
                setTimeout(function () {
                gw.receipt = applyPayment(gw.amount, gw.method);
                gw.step = 'success';
                renderGateway();
                }, 1600);
                });
                return;
                }

                if (gw.step === 'processing') {
                openModal(
                '<div class="modal-head"> <h2>Processing</h2> </div>' +
                '<div class="spinner"></div>' +
                '<div style="text-align:center;font-size:13px;color:var(--text-muted);"> Contacting ' + esc(gw.method) + '…</div>',
                { dismissible: false }
                );
                return;
                }

                if (gw.step === 'success') {
                var r = gw.receipt;
                var html3 =
                '<div class="modal-head"> <h2>Payment Successful</h2><button class="modal-close" aria-label="Close">✕</button> </div>' +
                '<div class="receipt">' +
                  '<div class="r-head"> <div class="r-school">Anlo Technical Institute</div> <div class="r-sub">Payment Receipt</div> </div>' +
                  '<div class="r-row"><span class="k">Receipt No.</span><span class="v">' + esc(r.id) + '</span></div>' +
                  '<div class="r-row"><span class="k">Date</span><span class="v">' + esc(r.date) + '</span></div>' +
                  '<div class="r-row"><span class="k">Student</span><span class="v">' + esc(data.profile.name) + '</span></div>' +
                  '<div class="r-row"><span class="k">Student ID</span><span class="v">' + esc(data.profile.id) + '</span></div>' +
                  '<div class="r-row"><span class="k">Method</span><span class="v">' + esc(r.method) + '</span></div>' +
                  '<div class="r-total"><span>Amount Paid</span><span>' +
                      money(r.amount) + '</span></div>' +
                  '</div>' +
                '<button id="gwPrint" class="btn-primary">Print receipt</button>' +
                '<button id="gwDone" class="btn-ghost" style="margin-top:8px;">Done</button>';
                openModal(html3);
                $('gwPrint').addEventListener('click', function () {
                printReceipt(r); });
                $('gwDone').addEventListener('click', function () {
                closeModal();
                renderFees(); renderDashboard(); renderNotifications();
                updateBadges();
                });
                }
                }

                function applyPayment(amount, method) {
                var remaining = amount, touched = [];
                data.fees.items.forEach(function (item) {
                if (remaining <= 0.001) return; var owed=item.amount -
                  item.paid; if (owed <=0) return; var applied=Math.min(owed,
                  remaining); item.paid=Math.round((item.paid + applied) * 100)
                  / 100; remaining=Math.round((remaining - applied) * 100) /
                  100; touched.push(item); }); var d=new Date(); var
                  dateStr=d.toLocaleDateString('en-GB', { day:'2-digit',
                  month:'short', year:'numeric' }); touched.forEach(function
                  (item) { item.note=item.paid>= item.amount ? 'Paid in full · '
                  + dateStr : 'Part payment · ' + dateStr;
                  });
                  var receipt = { id:'REC-' + d.getFullYear() + '-' +
                  String(Math.floor(Math.random() * 9000) + 1000), date:dateStr,
                  method:method, amount:amount };
                  data.fees.payments.unshift(receipt);
                  save();
                  return receipt;
                  }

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

                  function resetDemo() {
                  if (!confirm('Reset all portal data? This clears payments, read states, and settings.')) return;
                  data = clone(DEFAULTS);
                  data.session.loggedIn = true;
                  save();
                  applyTheme();
                  applyRoleUI();
                  renderAll();
                  navHistory = [];
                  switchView('dashboard', 'dashboard');
                  toast('Portal data restored');
                  }

                  /* ============ STATE + RENDERERS ============ */
                  var state = {
                  currentView: 'dashboard',
                  gradesTab:'current', annFilter:'all', annQuery:'',
                  asgFilter:'all', searchQuery:''
                  };

                  var navHistory = [];

                  var viewToNavMap = {
                  'dashboard': 'dashboard', 'timetable': 'timetable', 'grades':
                  'grades',
                  'grade-detail': 'grades', 'attendance': 'attendance', 'fees':
                  'fees',
                  'announcements': 'announcements', 'announcement':
                  'announcements',
                  'assignments': 'assignments', 'notifications':
                  'notifications', 'search': 'search',
                  'profile': 'profile', 'profile-edit': 'profile',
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
                  var term = data.term || {};
                  var house = p.house || '';
                  var houseColor = HOUSE_COLOURS[house] || { name:'', value:'#64748b' };
                  var semesterWeek = term.week
                    ? 'Week ' + term.week + (term.totalWeeks ? ' of ' + term.totalWeeks : '')
                    : 'Semester week unavailable';
                  var avatarHtml = p.avatar
                    ? '<img class="sd-avatar-img" src="' + esc(p.avatar) + '" alt="Profile photo">'
                    : '<span class="sd-avatar-initials">' + esc(p.initials || (firstName ? firstName.charAt(0).toUpperCase() : 'S')) + '</span>';

                  el.innerHTML = '' +
                    '<section class="student-greeting" aria-label="Welcome">' +
                      '<div class="student-greeting-copy"><p class="student-greeting-kicker">Student portal</p><h2 class="student-greeting-title">' + esc(greetWord() + ', ' + firstName) + '</h2></div>' +
                      '<div class="student-greeting-meta"><p class="student-greeting-date">' + esc(formatToday()) + '</p><div class="student-greeting-semester"><span class="student-greeting-term">' + esc(term.name || 'Current semester') + '</span><strong class="student-greeting-week">' + esc(semesterWeek) + '</strong></div></div>' +
                      '<div class="student-greeting-shapes" aria-hidden="true"><span class="student-greeting-shape shape-circle shape-one"></span><span class="student-greeting-shape shape-triangle shape-two"></span><span class="student-greeting-shape shape-square shape-three"></span><span class="student-greeting-shape shape-circle shape-four"></span><span class="student-greeting-shape shape-triangle shape-five"></span><span class="student-greeting-shape shape-square shape-six"></span></div>' +
                    '</section>' +
                    '<section class="dh-section dh-profile-section" aria-label="Student details">' +
                      '<div class="sd-card dh-profile-card">' +
                        '<div class="sd-head dh-profile-head">' +
                          '<div class="sd-identity">' +
                            '<div class="sd-avatar-wrap">' + avatarHtml + '</div>' +
                            '<div class="sd-identity-text">' +
                              '<p class="dh-eyebrow">Full name</p>' +
                              '<h2 class="sd-name">' + esc(p.name || 'Student') + '</h2>' +
                              (house ? '<span class="house-badge" style="--house-color:' + houseColor.value + '"><span class="house-badge-dot" aria-hidden="true"></span>' + esc(house) + ' House · ' + esc(houseColor.name) + '</span>' : '') +
                            '</div>' +
                          '</div>' +
                          '<button type="button" class="btn-primary sd-edit-btn" id="dashEditProfileBtn">Edit profile details</button>' +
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
                        '<p class="sd-footnote">You can update your profile picture and phone numbers. Other student details are managed by the school.</p>' +
                      '</div>' +
                    '</section>';
                  var editBtn = $('dashEditProfileBtn');
                  if (editBtn) editBtn.addEventListener('click', function(){ switchView('profile-edit'); });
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
                    } function renderGrades() { var el=$('view-grades');
                          var tabs='<button class="tab' +
                          (state.gradesTab==='current' ? ' active' : '' )
                          + '" data-tab="current">Current Term</button>' +
                          data.termHistory.map(function (t, i) {
                          return '<button class="tab' + (state.gradesTab==='h' +
                          i ? ' active' : '' ) + '" data-tab="h' + i + '">' +
                          esc(t.term) + '</button>' ; }).join(''); var body='' ;
                          if (state.gradesTab==='current' ) {
                          body=data.grades.map(function (g) { if
                          (g.score===null) {
                          return '<div class="grade-row"><div class="grade-top"><span class="grade-name-wrap"><span class="grade-badge pending">'
                          + esc(g.grade) + '</span><span class="grade-name">'
                          + esc(g.subject) + '</span></span>'
                          + '<span class="grade-total pending">' + esc(g.grade)
                          + '</span></div>'
                          + '<div class="grade-sub">Assessment result awaiting publication</div></div>'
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
                          g.examMax + '</div>'
                          + '<div class="bar"><span class="' + (low ? 'low' : ''
                          ) + '" style="width:' + g.score
                          + '%"></span></div></div>' ; }).join(''); } else { var
                          idx=Number(state.gradesTab.slice(1)); var
                          term=data.termHistory[idx];
                          body='<div class="card-head" style="margin-bottom:12px;"><h3>'
                          + esc(term.term) + '</h3>'
                          + '<span class="aside">Avg ' + term.average.toFixed(1)
                          + ' · Agg ' + term.aggregate + '</span></div>' +
                          term.subjects.map(function (s) { var low=s.score < 60;
                          return '<div class="grade-row"><div class="grade-top"><span class="grade-name">'
                          + esc(s.subject) + '</span>'
                          + '<span class="grade-total' + (low ? ' low' : '' )
                          + '">' + s.score + '%</span></div>'
                          + '<div class="bar"><span class="' + (low ? 'low' : ''
                          ) + '" style="width:' + s.score
                          + '%"></span></div></div>' ; }).join(''); }
                          var graded=data.grades.filter(function(g){return g.score!==null});
                          var average=graded.length ? graded.reduce(function(sum,g){return sum+g.score;},0)/graded.length : 0;
                          var strongest=graded.reduce(function(best,g){return g.score>best.score ? g : best;},graded[0]||{subject:'-',score:0});
                          var summary=state.gradesTab==='current'
                            ? '<div class="grades-summary">'
                              + '<div class="grades-stat"><span class="k">Average</span><span class="v">'+average.toFixed(1)+'%</span></div>'
                              + '<div class="grades-stat"><span class="k">Best Subject</span><span class="v">'+esc(strongest.subject.replace(/Core |Integrated /,'').slice(0,10))+'</span></div>'
                              + '<div class="grades-stat warn"><span class="k">Needs Attention</span><span class="v">'+graded.filter(function(g){return g.score<60;}).length+'</span></div>'
                              + '</div>'
                            : '';
                          el.innerHTML='<div class="page-head"><h1>Academic Grades</h1><p>Term 2 · Assessment and examination performance</p></div>'
                          + '<div class="tabs">' + tabs + '</div>'
                          + summary
                          + '<div class="card grades-card">' + body + '</div>'
                          + '<p style="font-size:11.5px;color:var(--text-muted);padding:0 4px;">'
                          + (state.gradesTab==='current'
                          ? 'Tap a subject to see the detailed breakdown. WAEC scale: A1 (75–100), B2 (70–74), B3 (65–69), C4–C6 (50–64), D7–F9 (&lt;50).'
                          : 'Aggregate reflects best six subjects. Past terms are archived and cannot be edited.'
                          ) + '</p>' ;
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
                          var tw = (data.term && data.term.totalWeeks) ? data.term.totalWeeks : 12;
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
                            '<div class="page-head"><h1>Fees &amp; Payments</h1><p>' + esc(data.term.name) + '</p></div>' +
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

function renderProfileEdit() {
  var el = $('view-profile-edit');
  if (!el) return;
  var p = data.profile || {};
  var pendingAvatar = p.avatar || null;
  var avatarMarkup = pendingAvatar
    ? '<img src="' + esc(pendingAvatar) + '" alt="Profile picture preview">'
    : '<span>' + esc(p.initials || 'S') + '</span>';

  el.innerHTML =
    '<div class="page-head"><h1>Edit profile details</h1><p>Change your profile picture and contact phone numbers.</p></div>' +
    '<div class="card profile-edit-card">' +
      '<div class="profile-edit-photo">' +
        '<div class="pm-avatar-preview" id="profileEditAvatarPreview">' + avatarMarkup + '</div>' +
        '<div class="profile-edit-photo-actions">' +
          '<label class="btn-ghost profile-photo-button" for="profileEditAvatarInput">Choose profile picture</label>' +
          '<input type="file" id="profileEditAvatarInput" accept="image/*" hidden>' +
          '<button type="button" class="btn-ghost profile-remove-button" id="profileRemovePhoto"' + (pendingAvatar ? '' : ' hidden') + '>Remove picture</button>' +
          '<p class="pm-hint">Select a JPG or PNG image up to 2 MB.</p>' +
        '</div>' +
      '</div>' +
      '<div class="profile-edit-fields">' +
        '<div class="pm-field"><label class="pm-label" for="profileEditStudentPhone">Student phone number</label>' +
          '<input class="pm-input" id="profileEditStudentPhone" type="tel" value="' + esc(p.studentPhone || p.phone || '') + '" placeholder="e.g. +233 24 000 0000"></div>' +
        '<div class="pm-field"><label class="pm-label" for="profileEditGuardianPhone">Guardian phone number</label>' +
          '<input class="pm-input" id="profileEditGuardianPhone" type="tel" value="' + esc(p.guardianPhone || '') + '" placeholder="e.g. +233 24 000 0000"></div>' +
      '</div>' +
      '<div class="pm-readonly"><p class="pm-readonly-title">School-managed information</p><p class="pm-readonly-text">Your full name, admission date, course, Student ID, current level, gender, home town or region, completion year, and date of birth cannot be changed here. Contact the school office to request a correction.</p></div>' +
      '<div class="profile-edit-actions">' +
        '<button type="button" class="btn-ghost profile-cancel-btn" id="profileEditCancel">Cancel</button>' +
        '<button type="button" class="btn-primary profile-save-btn" id="profileEditSave">Save changes</button>' +
      '</div>' +
    '</div>';

  var avatarInput = $('profileEditAvatarInput');
  var avatarPreview = $('profileEditAvatarPreview');
  var removeBtn = $('profileRemovePhoto');
  if (avatarInput) {
    avatarInput.addEventListener('change', function() {
      var file = avatarInput.files && avatarInput.files[0];
      if (!file) return;
      if (!file.type || file.type.indexOf('image/') !== 0) {
        avatarInput.value = '';
        toast('Please choose an image file.');
        return;
      }
      if (file.size > 2 * 1024 * 1024) {
        avatarInput.value = '';
        toast('Image must be 2 MB or smaller.');
        return;
      }
      var reader = new FileReader();
      reader.onload = function() {
        pendingAvatar = typeof reader.result === 'string' ? reader.result : null;
        if (avatarPreview && pendingAvatar) {
          avatarPreview.innerHTML = '<img src="' + esc(pendingAvatar) + '" alt="Profile picture preview">';
        }
        if (removeBtn && pendingAvatar) removeBtn.hidden = false;
      };
      reader.onerror = function() {
        toast('The image could not be read. Please try another file.');
      };
      reader.readAsDataURL(file);
    });
  }
  if (removeBtn) {
    removeBtn.addEventListener('click', function() {
      pendingAvatar = null;
      if (avatarInput) avatarInput.value = '';
      if (avatarPreview) avatarPreview.innerHTML = '<span>' + esc(p.initials || 'S') + '</span>';
      removeBtn.hidden = true;
    });
  }
  var cancelBtn = $('profileEditCancel');
  if (cancelBtn) cancelBtn.addEventListener('click', goBack);
  var saveBtn = $('profileEditSave');
  if (saveBtn) saveBtn.addEventListener('click', function() {
    var previous = {
      studentPhone: data.profile.studentPhone,
      phone: data.profile.phone,
      guardianPhone: data.profile.guardianPhone,
      avatar: data.profile.avatar
    };
    var studentPhone = $('profileEditStudentPhone').value.trim();
    var guardianPhone = $('profileEditGuardianPhone').value.trim();
    data.profile.studentPhone = studentPhone;
    data.profile.phone = studentPhone;
    data.profile.guardianPhone = guardianPhone;
    data.profile.avatar = pendingAvatar;
    if (!save()) {
      data.profile.studentPhone = previous.studentPhone;
      data.profile.phone = previous.phone;
      data.profile.guardianPhone = previous.guardianPhone;
      data.profile.avatar = previous.avatar;
      toast('Profile changes could not be saved. Try a smaller picture or free up browser storage.');
      return;
    }
    renderDashboard();
    toast('Profile updated');
    goBack();
  });
}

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
                            var isParent = data.session.role === 'parent';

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
                                  toggleRow('Exam alerts', 'Countdown to mid-term and end of term'
                                  , 'exams' , s.notifications.exams) +
                                  toggleRow('Announcements', 'School-wide notices'
                                  , 'announcements' ,
                                  s.notifications.announcements) +
                                  toggleRow('Assignments', 'Due soon and overdue items'
                                  , 'assignments' , s.notifications.assignments)
                                  + '</div>'
                                  + '<div class="card"><div class="card-head"><h3>View as</h3></div>'
                                  + '<div class="toggle-row"><div><div class="label">Parent view</div>'
                                  + '<div class="desc">Read-only view for guardians</div></div>'
                                  + '<label class="switch"><input type="checkbox" id="parentToggle"'
                                  + (isParent ? ' checked' : '' )
                                  + '><span class="slider"></span></label></div></div>'
                                  + '<div class="card"><div class="card-head"><h3>Data</h3></div>'
                                  + '<button id="settingsReset" class="btn-ghost">Reset data</button>'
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
                                  $('parentToggle').addEventListener('change',
                                  function (e) { setRole(e.target.checked
                                  ? 'parent' : 'student' ); });

                                  $('settingsReset').addEventListener('click',
                                  resetDemo);
                                  $('settingsLogout').addEventListener('click',
                                  doLogout); }
                                  /*============ROUTER============*/ var
                                  RENDERERS={ dashboard: renderDashboard,
                                  timetable: renderTimetable, grades:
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
                                var lp = $('loginPin');
                                if (lp) lp.addEventListener('keydown', function (e) { if (e.key === 'Enter') attemptLogin(); });
                                var lid = $('loginId');
                                if (lid) lid.addEventListener('keydown', function (e) { if (e.key === 'Enter') { var p=$('loginPin'); if(p) p.focus(); } });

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
                                $('resetBtn').addEventListener('click', resetDemo);
                                $('logoutBtn').addEventListener('click', doLogout);

                                // Boot
                                var goBtn = $('goLoginBtn');
                                if (goBtn) {
                                  goBtn.addEventListener('click', function(){
                                    $('landingScreen').style.display = 'none';
                                    $('loginScreen').style.display = 'flex';
                                    setTimeout(function(){ var p=$('loginPin'); if(p) p.focus(); }, 100);
                                  });
                                }
                                // inactivity tracking
                                ['click','keydown','mousemove','touchstart','scroll'].forEach(function(evt){
                                  window.addEventListener(evt, function(){ touchActivity(); }, {passive:true});
                                });
                                document.addEventListener('visibilitychange', function(){
                                  if (!document.hidden && data.session.loggedIn) touchActivity();
                                });
                                if (data.session.loggedIn) {
                                  var last = parseInt(localStorage.getItem('ati_last_active') || '0', 10);
                                  if (last && (Date.now() - last) > (5 * 60 * 1000)) {
                                    data.session.loggedIn = false; save();
                                    try { localStorage.removeItem('ati_last_active'); } catch(e){}
                                    $('landingScreen').style.display = 'flex';
                                    $('loginScreen').style.display = 'none';
                                    $('appShell').style.display = 'none';
                                    applyTheme();
                                  } else {
                                    $('landingScreen').style.display = 'none';
                                    enterApp();
                                  }
                                } else {
                                  $('landingScreen').style.display = 'flex';
                                  $('loginScreen').style.display = 'none';
                                  $('appShell').style.display = 'none';
                                  applyTheme();
                                }
                                })();
                                });
