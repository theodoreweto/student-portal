// Wrapped in DOMContentLoaded to guarantee the HTML is fully loaded before running
document.addEventListener('DOMContentLoaded', function() {
(function () {
'use strict';

/* ============ STORAGE ============ */
var KEY = 'presec_portal_v3';
var DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
var FULL_DAYS = { Mon:'Monday', Tue:'Tuesday', Wed:'Wednesday', Thu:'Thursday',
Fri:'Friday' };

function defaultTimetable() {
var base = [
{ time:'07:30–08:10', subject:'Core Mathematics', teacher:'Mr. Owusu-Ansah',
room:'B / Rm 12' },
{ time:'08:10–08:50', subject:'English Language', teacher:'Mrs. Adjei', room:'A / Rm 8' },
{ time:'08:50–09:30', subject:'Integrated Science', teacher:'Mr. Boateng',
room:'Lab 2' },
{ time:'09:30–10:10', subject:'Physics', teacher:'Mr. Yeboah', room:'Lab 1' },
{ time:'10:10–10:30', subject:'Break', type:'break', room:'—' },
{ time:'10:30–11:10', subject:'Chemistry', teacher:'Mrs. Amankwah', room:'Lab 3'
},
{ time:'11:10–11:50', subject:'Social Studies', teacher:'Mr. Frimpong', room:'Rm 5' },
{ time:'11:50–12:30', subject:'Lunch', type:'break', room:'—' },
{ time:'12:30–13:10', subject:'Biology', teacher:'Ms. Darko', room:'Lab 4' },
{ time:'13:10–13:50', subject:'Elective Mathematics', teacher:'Mr. Owusu-Ansah',
room:'B / Rm 12' }
];
function vary(swaps) {
return base.map(function (p, i) {
var c = Object.assign({}, p);
if (swaps[i]) { c.subject = swaps[i].s; c.teacher = swaps[i].t; }
return c;
});
}
return {
Mon: vary({}),
Tue: vary({ 0:{s:'Physics',t:'Mr. Yeboah'}, 2:{s:'Chemistry',t:'Mrs. Amankwah'},
6:{s:'Biology',t:'Ms. Darko'} }),
Wed: vary({ 3:{s:'Elective Mathematics',t:'Mr. Owusu-Ansah'}, 5:{s:'English Language',t:'Mrs. Adjei'} }),
Thu: vary({ 1:{s:'Core Mathematics',t:'Mr. Owusu-Ansah'}, 6:{s:'Physics',t:'Mr. Yeboah'} }),
Fri: vary({ 0:{s:'Integrated Science',t:'Mr. Boateng'}, 5:{s:'Social Studies',t:'Mr. Frimpong'}, 8:{s:'Chemistry',t:'Mrs. Amankwah'} })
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
} var DEFAULTS={ version: 3,
  session: { loggedIn: false, role: 'student' }, settings: { theme: 'light' ,
  notifications: { fees:true, exams:true, announcements:true, assignments:true
  }, language: 'en' }, profile: { name:'Kwabena Asante', initials:'KA',
  id:'PRS-2023-0471', pin:'1234',
  studentId:'PRS-2023-0471',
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
  email:'kwabena.asante@presec.edu.gh',
  house:'Aggrey',
  form:'Form 2 Science · Aggrey House',
  avatar:null },
  term: { name:'Term 2, 2024/2025', week:8, totalWeeks:12 }, stats: {
  average:69.8, attendance:94, rank:15, classSize:48 }, fees: { items: [ {
  id:'tuition', desc:'Tuition & Academic Fees', amount:1500, paid:1500,
  note:'Paid in full · 05 Jan 2025' }, { id:'boarding', desc:'Boarding & Feeding', amount:600, paid:300, note:'Part payment · 20 Feb 2025' }, {
  id:'pta', desc:'PTA Levy', amount:250, paid:0, note:'Outstanding' }, {
  id:'exam', desc:'Examination Fees', amount:400, paid:0, note:'Outstanding' }
  ], payments: [ { id:'REC-2025-0091', date:'20 Feb 2025', method:'Mobile Money', amount:300 }, { id:'REC-2025-0043', date:'05 Jan 2025', method:'Bank Transfer', amount:1500 } ] }, grades: [ { subject:'Core Mathematics',
  score:78, ca:26, caMax:30, exam:52, examMax:70, grade:'B2', classAvg:64,
  teacher:'Mr. Owusu-Ansah', comment:'Consistent effort. Work on time management in the exam.' }, { subject:'English Language', score:71, ca:24, caMax:30,
  exam:47, examMax:70, grade:'B2', classAvg:66, teacher:'Mrs. Adjei',
  comment:'Good comprehension. Essay structure needs tightening.' }, {
  subject:'Integrated Science', score:82, ca:28, caMax:30, exam:54, examMax:70,
  grade:'A1', classAvg:61, teacher:'Mr. Boateng', comment:'Excellent grasp of practicals. Keep it up.' }, { subject:'Social Studies', score:58, ca:20,
  caMax:30, exam:38, examMax:70, grade:'C5', classAvg:60, teacher:'Mr. Frimpong', comment:'Below your potential. Attend the remedial class on Thursdays.' }, { subject:'Physics', score:74, ca:25, caMax:30, exam:49,
  examMax:70, grade:'B2', classAvg:58, teacher:'Mr. Yeboah', comment:'Steady improvement from Term 1.' }, { subject:'Chemistry', score:68, ca:22, caMax:30,
  exam:46, examMax:70, grade:'B3', classAvg:59, teacher:'Mrs. Amankwah',
  comment:'Revise organic chemistry before mid-term.' }, { subject:'Biology',
  score:65, ca:21, caMax:30, exam:44, examMax:70, grade:'B3', classAvg:62,
  teacher:'Ms. Darko', comment:'Satisfactory. Diagrams need labelling practice.'
  }, { subject:'Elective Mathematics', score:null, ca:null, caMax:30, exam:null,
  examMax:70, grade:'Pending', classAvg:null, teacher:'Mr. Owusu-Ansah',
  comment:'Mid-term paper not yet returned.' } ], termHistory: [ { term:'Term 1, 2024/2025', average:68.2, aggregate:14, subjects:[ { subject:'Core Mathematics', score:75 }, { subject:'English Language', score:70 }, {
  subject:'Integrated Science', score:79 }, { subject:'Social Studies', score:55
  }, { subject:'Physics', score:71 }, { subject:'Chemistry', score:65 }, {
  subject:'Biology', score:63 } ]}, { term:'Term 3, 2023/2024', average:65.4,
  aggregate:17, subjects:[ { subject:'Core Mathematics', score:68 }, {
  subject:'English Language', score:66 }, { subject:'Integrated Science',
  score:74 }, { subject:'Social Studies', score:52 }, { subject:'Physics',
  score:66 }, { subject:'Chemistry', score:60 }, { subject:'Biology', score:61 }
  ]} ], timetable: defaultTimetable(), attendance: defaultAttendance(8),
  announcements: [ { id:'a1', tag:'Urgent', tagClass:'urgent', when:'2 hours ago', source:'Academic Office', title:'Mid-term examination timetable released', body:'Exams begin Monday 17 March. Collect your personalized timetable from the notice board outside Block B. All students must clear outstanding fees before the first paper.',
  full:[ 'The Academic Office has released the timetable for the Term 2 mid-term examinations. Examinations will begin on Monday, 17 March 2025 and run through Friday, 28 March 2025.'
  , 'Each student should collect a personalized copy of their timetable from the notice board outside Block B. Copies will not be issued at the examination hall, and students will not be allowed to enter without a valid timetable slip and student ID card.'
  , 'Please note that any student with an outstanding fees balance must clear it with the Accounts Office before the first paper. Students with unresolved balances will not be admitted to the examination hall.'
  , 'All examination rules apply: no mobile phones, no unauthorized materials, and no communication between candidates during the paper. Malpractice will result in immediate disqualification and referral to the Disciplinary Committee.'
  , 'For clarifications, contact the Academic Office (Block B, Room 1) during working hours.'
  ], read:false }, { id:'a2', tag:'New', tagClass:'new', when:'Yesterday',
  source:'Sports Department', title:'Inter-house sports day — 22 March',
  body:'All students should report to their respective house masters for practice sessions. Athletic events start at 8:00 AM on the main field. Parents are invited.',
  full:[ 'The annual inter-house sports day will take place on Saturday, 22 March 2025 on the main field. All four houses — Aggrey, Guggisberg, Clark and Rieper — will compete across track and field events.'
  , 'All students should report to their respective house masters during the week for practice sessions and team selection. Events include the 100m, 200m, 400m, relay races, long jump, high jump, shot put and the traditional inter-house march-past.'
  , 'Athletic events start at 8:00 AM sharp. Students should arrive by 7:30 AM in their house colours. Parents and guardians are warmly invited to attend and support the students.'
  , 'Refreshments will be available on the field. Students should bring water bottles and sun protection. The event is expected to end by 3:00 PM.'
  ], read:false }, { id:'a3', tag:'General', tagClass:'', when:'3 days ago',
  source:'Health Office', title:'NHIS registration for new students',
  body:'Students without a valid NHIS card should visit the school nurse (Block A, Room 3) this week. Bring a passport photograph and a copy of your birth certificate.',
  full:[ 'The school health office is running NHIS registration for all new students this week. The National Health Insurance Scheme card is required for any medical treatment at the school clinic and for off-campus hospital referrals.'
  , 'Students without a valid NHIS card should visit the school nurse at Block A, Room 3, between 9:00 AM and 3:00 PM on weekdays. Please bring one passport-sized photograph and a photocopy of your birth certificate.'
  , 'The registration is free for students under 18. Those who already have an NHIS card should present it at the health office for verification and update.'
  ], read:false }, { id:'a4', tag:'Library', tagClass:'', when:'5 days ago',
  source:'Library', title:'Extended library hours during exams', body:'The main library will remain open until 9:00 PM on weekdays starting 10 March. Group study rooms can be booked at the front desk.',
  full:[ 'Starting Monday, 10 March, the main library will remain open until 9:00 PM on weekdays to support students preparing for the mid-term examinations. Normal closing time of 5:00 PM will resume after the examination period.'
  , 'Group study rooms on the first floor can be booked at the front desk. Each booking is for a maximum of two hours, and rooms may be reserved up to three days in advance.'
  , 'Students are reminded that library rules still apply after hours: no food or drink, no loud discussion, and all borrowed materials must be returned before closing. The librarian on duty will enforce these rules.'
  ], read:true }, { id:'a5', tag:'Sports', tagClass:'', when:'1 week ago',
  source:'Sports Department', title:'Football trials postponed', body:'Football trials for the school team have been postponed to next term. A new date will be communicated in due course.',
  full:[ 'The football trials for the school team, originally scheduled for Saturday 8 March, have been postponed to next term. The Sports Department apologises for any inconvenience caused.'
  , 'All registered players should keep training and maintain their fitness levels. A new date for the trials will be communicated through the house masters and the notice board once it is confirmed.'
  , 'For further information, contact the Sports Department at Block C, Room 2.'
  ], read:true } ], assignments: [ { id:'as1', subject:'Core Mathematics',
  title:'Quadratic Equations Worksheet', due:'Tomorrow, 4:00 PM',
  status:'pending' }, { id:'as2', subject:'English Language',
  title:'Argumentative Essay — 600 words', due:'Friday, 12:00 PM',
  status:'pending' }, { id:'as3', subject:'Integrated Science', title:'Practical Report — Titration', due:'Yesterday', status:'overdue' }, { id:'as4',
  subject:'Physics', title:'Projectile Motion Problems', due:'Submitted',
  status:'submitted' }, { id:'as5', subject:'Chemistry', title:'Organic Chemistry Flashcards', due:'Next week', status:'pending' }, { id:'as6',
  subject:'Social Studies', title:'Group Presentation — Governance',
  due:'Submitted', status:'submitted' } ] }; function clone(o) { return JSON.parse(JSON.stringify(o)); } function load() { try { var
  r=localStorage.getItem(KEY); if (!r) return null; var p=JSON.parse(r); if (p
  && p.version===3) {
    if (!Array.isArray(p.attendance) || !p.attendance.length || (p.attendance[0] && typeof p.attendance[0].status === 'string')) {
      p.attendance = defaultAttendance((p.term && p.term.week) ? p.term.week : 8);
    }
    return p;
  } } catch (e) { console.warn('load failed', e); }
  return null; } function save() { try { localStorage.setItem(KEY,
  JSON.stringify(data)); return true; } catch (e) { console.warn('save failed', e); return false; } } var
  data=load(); if (!data) { data=clone(DEFAULTS); save(); }
  /*============HELPERS============*/ function $(id) { return document.getElementById(id); } function money(n) { return '₵' +
  Number(n).toFixed(2); } function esc(s) { return String(s).replace(/[&<>"']/g,
  function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
    function balance() { return data.fees.items.reduce(function (s, i) { return s + Math.max(0, i.amount - i.paid); }, 0); }
    function unreadAnn() { return data.announcements.filter(function (a) {
    return !a.read; }).length; }
    function todayKey() { var d = DAYS[new Date().getDay()]; return (d === 'Sat'
    || d === 'Sun') ? 'Mon' : d; }
    function nextExamDate() { var now = new Date(), y = now.getFullYear(); var d
    = new Date(y, 2, 17); if (d < now) d=new Date(y + 1, 2, 17); return d; }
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
      n.push({ id:'fee-due', type:'fee', iconSvg:'wallet', cls:'warn', title:'Fees balance: ' + money(balance()), body:'Next installment due 15 March 2025',
      view:'fees', params:{} });
      }
      var exam = nextExamDate(), days = daysUntil(exam);
      if (data.settings.notifications.exams && days >= 0 && days <= 14) {
        n.push({ id:'exam-count', type:'exam', iconSvg:'doc', cls:'danger',
        title:'Mid-term exams in ' + days + ' day' + (days===1 ? '' : 's' ),
        body:'Begins ' + exam.toLocaleDateString('en-GB', { day:'numeric',
        month:'short', year:'numeric' }), view:'timetable', params:{} }); } if
        (data.settings.notifications.assignments) {
        data.assignments.forEach(function (a) { if (a.status==='overdue' )
        n.push({ id:'as-' + a.id, type:'assignment', iconSvg:'warn', cls:'danger',
        title:'Overdue: ' + a.title, body:a.subject + ' · was due ' + a.due, view:'assignments', params:{} }); else if
        (a.status==='pending' && /tomorrow/i.test(a.due)) n.push({ id:'as-' +
        a.id, type:'assignment', iconSvg:'pin', cls:'warn', title:'Due soon: ' + a.title, body:a.subject + ' · due ' + a.due, view:'assignments', params:{} }); }); } return n; } function getNextPeriod() {
        var list=data.timetable[todayKey()] || []; var now=new Date(),
        nowMin=now.getHours() * 60 + now.getMinutes(); for (var i=0; i <
        list.length; i++) { var p=list[i]; if (p.type==='break' ) continue; var
        s=p.time.split('–')[0].split(':'); if (Number(s[0]) * 60 + Number(s[1])>
        nowMin) return p;
        }
        return null;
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
        if (meta) meta.setAttribute('content', t === 'dark' ? '#08141f' : '#0d2b45');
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
              '<div class="secure-note"><span class="secure-lock"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></span> Demo PIN is <strong>1234</strong></div>' +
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
                  '<div class="r-head"> <div class="r-school">Presec Boys\' Senior High</div> <div class="r-sub">Official Payment Receipt</div> </div>' +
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
                    '<div class="h"><b>Presec Boys\' Senior High</b> <div>Official Payment Receipt</div> </div>' +
                    '<div class="row"><span class="k">Receipt No.</span><span class="v">' + esc(r.id) + '</span></div>' +
                    '<div class="row"><span class="k">Date</span><span class="v">' + esc(r.date) + '</span></div>' +
                    '<div class="row"><span class="k">Student</span><span class="v">' + esc(data.profile.name) + '</span></div>' +
                    '<div class="row"><span class="k">Student ID</span><span class="v">' + esc(data.profile.id) + '</span></div>' +
                    '<div class="row"><span class="k">Method</span><span class="v">' + esc(r.method) + '</span></div>' +
                    '<div class="tot"><span>Amount Paid</span><span>' +
                        money(r.amount) + '</span></div>' +
                    '<div class="foot">This is a computer-generated demo receipt.</div>' +
                    '</body> </html>';
                  var w = window.open('', '_blank', 'width=460,height=620');
                  if (!w) { toast('Allow pop-ups to print'); return; }
                  w.document.write(html);
                  w.document.close();
                  w.focus();
                  setTimeout(function () { w.print(); }, 300);
                  }

                  function resetDemo() {
                  if (!confirm('Reset all demo data? This clears payments, read states, and settings.')) return;
                  data = clone(DEFAULTS);
                  data.session.loggedIn = true;
                  save();
                  applyTheme();
                  applyRoleUI();
                  renderAll();
                  navHistory = [];
                  switchView('dashboard', 'dashboard');
                  toast('Demo data restored');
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
                        tableHTML += '<tr' + (isBreak ? ' class="break-row"'
                          : '' ) + '>' ; tableHTML +='<td class="time-col">' +
                          esc(slot.time) + '</td>' ; days.forEach(function(day)
                          { var p=data.timetable[day][idx]; if (isBreak) {
                          tableHTML +='<td>' + (p ? esc(p.subject) : 'Break' )
                          + '</td>' ; } else if (p) { tableHTML +='<td>'
                          + '<div class="subject">' + esc(p.subject) + '</div>'
                          + (p.teacher ? '<div class="teacher">' +
                          esc(p.teacher) + '</div>' : '' )
                          + '<div class="room">' + esc(p.room) + '</div>'
                          + '</td>' ; } else { tableHTML +='<td>-</td>' ; } });
                          tableHTML +='</tr>' ; }); tableHTML
                          +='</tbody></table>' ;
                          el.innerHTML='<div class="page-head"><h1>Timetable</h1><p>Semester Schedule · '
                          + esc(data.profile.level) + ' A</p></div>'
                          + '<p style="font-size:11.5px;color:var(--text-muted);margin-bottom:8px;">Swipe left/right to view the full week</p>'
                          + '<div class="timetable-wrapper">' + tableHTML
                          + '</div>'
                          + '<p style="font-size:11.5px;color:var(--text-muted);padding:0 4px;">Timetable may change during examination week. Confirm with your form master.</p>'
                          ; } function renderGrades() { var el=$('view-grades');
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
                          return '<div class="grade-row"><div class="grade-top"><span class="grade-name">'
                          + esc(g.subject) + '</span>'
                          + '<span class="grade-total pending">' + esc(g.grade)
                          + '</span></div>'
                          + '<div class="grade-sub">Mid-term paper not yet returned</div></div>'
                          ; } var low=g.score < 60;
                          return '<div class="grade-row" data-subject="' +
                          esc(g.subject) + '">'
                          + '<div class="grade-top"><span class="grade-name">' +
                          esc(g.subject) + '</span>'
                          + '<span class="grade-total' + (low ? ' low' : '' )
                          + '">' + g.score
                          + '% <span class="grade-arrow">›</span></span></div>'
                          + '<div class="grade-sub">' + esc(g.grade) + ' · CA '
                          + g.ca + '/' + g.caMax + ' · Exam ' + g.exam + '/' +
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
                          el.innerHTML='<div class="page-head"><h1>Grades</h1><p>Continuous assessment and mid-term scores</p></div>'
                          + '<div class="tabs">' + tabs + '</div>'
                          + '<div class="card">' + body + '</div>'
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
                          + diff + ' above class average' : diff + ' below class average';
                          var diffClass = diff >= 0 ?
                          'style="color:var(--success)"' :
                          'style="color:var(--danger)"';

                          el.innerHTML =
                          '<div class="page-head"> <h1>' + esc(g.subject) + '</h1> <p>' + esc(g.grade) + ' · ' + esc(g.teacher) + '</p> </div>' +
                          '<div class="card">' +
                            '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px;"> ' +
                              '<span style="font-size:11px;color:var(--text-muted);font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">Total Score</span>' +
                              '<span style="font-size:26px;font-weight:800;color:var(--heading);">'
                                + g.score + '%</span></div>' +
                            '<div class="bar" style="height:6px;"><span class="' + (low ? 'low' : '') + '" style="width:' + g.score + '%"></span></div>' +
                            '<div style="font-size:12px;color:var(--text-muted);margin-top:6px;" ' + diffClass + '> ' + diffText + ' (' + g.classAvg + '%)</div> </div>' +
                          '<div class="card"> <div class="card-head"> <h3>Breakdown</h3> </div>' +
                            '<div class="info-row"><span class="k">Continuous Assessment</span><span class="v">' + g.ca + ' / ' + g.caMax + '</span></div>' +
                            '<div class="info-row"><span class="k">Examination</span><span class="v">' +
                                g.exam + ' / ' + g.examMax + '</span></div>' +
                            '<div class="info-row"><span class="k">Class Average</span><span class="v">' + g.classAvg +
                                '%</span></div>' +
                            '<div class="info-row"><span class="k">Teacher</span><span class="v">' +
                                esc(g.teacher) + '</span></div> </div>' +
                          '<div class="card"> <div class="card-head"> <h3>Teacher\'s Comment</h3> </div>' +
                            '<p style="font-size:13.5px;line-height:1.6;color:var(--text);"> ' + esc(g.comment) + '</p> </div>';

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
                            title: p.subject, meta: p.time + ' · ' + p.room +
                            (p.teacher ? ' · ' + p.teacher : ''),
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
                            '<div class="page-head"> <h1>My Profile</h1> <p>Student record · view only</p> </div>' +
                            '<div class="card"> <div class="profile-top"> <div class="big-av">' + esc(p.initials) + ' </div>' +
                                '<h2>' + esc(p.name) + '</h2> <p>' + esc(p.form) + '</p> </div>' +
                              row('Student ID', p.id) + row('Programme',
                              p.programme) + row('Level', p.level) +
                              row('House', p.house) + row('Date of Birth',
                              p.dob) + row('Email', p.email) +
                              row('Guardian', p.guardian) + row('Guardian Phone', p.guardianPhone) + ' </div>' +
                            '<p style="font-size:11.5px;color:var(--text-muted);padding:0 4px;"> To correct any information on this page, please see the registrar\'s office in the Admin Block. </p>';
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
                                  + '<div class="card"><div class="card-head"><h3>PIN</h3></div>'
                                  + '<p class="settings-note" style="margin-bottom:0;">Your Student ID and PIN are issued by the school after admission. Students cannot change the PIN here; parents and guardians use the same sign-in details to view this portal.</p></div>'
                                  + '<div class="card"><div class="card-head"><h3>Data</h3></div>'
                                  + '<p class="settings-note" style="margin-bottom:12px;">Everything is stored locally on this device. Resetting the demo restores default data and clears your payments.</p>'
                                  + '<button id="settingsReset" class="btn-ghost">Reset demo data</button>'
                                  + '<button id="settingsLogout" class="btn-ghost">Log out</button></div>'
                                  + '<p style="font-size:11.5px;color:var(--text-muted);padding:0 4px;">Presec Portal v3.6.0 · ICT Department · Simulated backend</p>'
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
