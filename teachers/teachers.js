(function () {
  'use strict';
  var config = window.ATI_ADMISSIONS_SUPABASE_CONFIG || window.ATI_SUPABASE_CONFIG || window.ATI_SUPABASE || {};
  var client = config.url && config.publishableKey && window.supabase ? window.supabase.createClient(config.url, config.publishableKey) : null;
  var classes = [];
  var students = [];
  var academicOptions = { departments: [], classes: [], semesters: [], academic_years: [] };

  function $(id) { return document.getElementById(id); }
  function setMsg(id, text, isError) {
    var el = $(id); if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('error', !!isError);
  }

  function initPasswordToggles(root) {
    (root || document).querySelectorAll('[data-toggle-password]').forEach(function (btn) {
      if (btn._pwBound) return; btn._pwBound = true;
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
  function toast(msg) {
    var el = $('toast'); if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(el._t); el._t = setTimeout(function () { el.classList.remove('show'); }, 2800);
  }
  function escapeHtml(v) { return String(v || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

  async function invoke(action, payload) {
    var result = await client.functions.invoke('teachers-admin', { body: Object.assign({ action: action }, payload || {}) });
    if (result.error) {
      var detail = result.data && result.data.error;
      if (!detail && result.error.context && typeof result.error.context.json === 'function') {
        try { var b = await result.error.context.json(); detail = b && b.error; } catch (e) {}
      }
      throw new Error(detail || result.error.message || 'Request failed.');
    }
    if (result.data && result.data.error) throw new Error(result.data.error);
    return result.data;
  }

  function openSidebar() { var s=$('sidebar'), b=$('sidebarBackdrop'); if(s) s.classList.add('is-open'); if(b) b.hidden=false; }
  function closeSidebar() { var s=$('sidebar'), b=$('sidebarBackdrop'); if(s) s.classList.remove('is-open'); if(b) b.hidden=true; }

  var SIDEBAR_STATE_KEY = 'atiTeacherSidebarGroups';
  var collapsedSidebarGroups = {};
  try { collapsedSidebarGroups = JSON.parse(localStorage.getItem(SIDEBAR_STATE_KEY) || '{}') || {}; } catch (e) { collapsedSidebarGroups = {}; }
  function saveSidebarGroups() { try { localStorage.setItem(SIDEBAR_STATE_KEY, JSON.stringify(collapsedSidebarGroups)); } catch (e) {} }
  function applySidebarGroups() {
    document.querySelectorAll('[data-sidebar-group]').forEach(function (group) {
      var key = group.getAttribute('data-sidebar-group'); var collapsed = !!collapsedSidebarGroups[key];
      group.classList.toggle('is-collapsed', collapsed);
      var toggle = group.querySelector('.sidebar-group-toggle'); if (toggle) toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    });
  }
  function ensureSidebarGroupVisible(view) {
    var link = document.querySelector('[data-nav="' + view + '"]'); var group = link && link.closest('[data-sidebar-group]');
    if (group && collapsedSidebarGroups[group.getAttribute('data-sidebar-group')]) {
      collapsedSidebarGroups[group.getAttribute('data-sidebar-group')] = false; applySidebarGroups(); saveSidebarGroups();
    }
  }

  function setView(view) {
    ensureSidebarGroupVisible(view);
    document.querySelectorAll('[data-view]').forEach(function (v) { v.hidden = v.getAttribute('data-view') !== view; });
    document.querySelectorAll('[data-nav]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-nav') === view); });
    var titles = {
      overview: ['Overview', 'Your classes, students, and tasks at a glance.'],
      classes: ['My classes', 'Classes and subjects assigned to you.'],
      scores: ['Enter scores', 'Record assessment scores for your students.'],
      'submitted-results': ['Submitted results', 'Review submitted results for your assigned classes.'],
      students: ['Students', 'Choose an assigned class to browse and search its students.'],
      profile: ['My profile', 'Your teacher account details.'],
      'data-manager': ['Data & recycle bin', 'Edit or delete records in your workspace, then recover or permanently delete items from the recycle bin.']
    };
    var t = titles[view] || titles.overview;
    $('viewTitle').textContent = t[0]; $('viewDesc').textContent = t[1];
    if (view === 'data-manager') {
      if (window.ATI_DATA_MANAGER) {
        if (!window.__atiDataManager) {
          window.__atiDataManager = window.ATI_DATA_MANAGER.mount({
            container: $('atiDataManager'), client: client, onToast: toast
          });
        } else {
          window.__atiDataManager.refresh();
        }
      }
    }
    if (view === 'submitted-results') loadSubmittedResults();
    if (view === 'students') backToStudentClasses();
    closeSidebar();
  }

  async function loadDashboard() {
    try {
      var res = await invoke('dashboard', {});
      var d = res || {};
      $('ovClasses').textContent = String(d.classes_count || 0);
      $('ovStudents').textContent = String(d.students_count || 0);
      $('ovPending').textContent = String(d.pending_scores || 0);
      $('ovSemester').textContent = d.current_semester || '—';
      classes = d.classes || [];
      students = d.students || [];
      academicOptions = {
        departments: d.departments || [],
        classes: (d.classes || []).map(function (c) { return c.class_name; }).filter(Boolean),
        semesters: d.semesters || [],
        academic_years: d.academic_years || [],
      };
      renderClasses();
      renderStudentClassPicker();
      renderStudents();
      fillScoreSelectors();
      var email = (d.teacher && d.teacher.email) || '';
      $('profileEmail').textContent = email || '—';
      $('sidebarTeacherEmail').textContent = email;
      renderTeacherProfile(Object.assign({}, currentTeacher, d.teacher || {}));
    } catch (e) {
      console.error(e);
      setMsg('classesMessage', e.message || 'Could not load teacher data.', true);
    }
  }

  function renderClasses() {
    var tbody = $('classesRows');
    if (!classes.length) { tbody.innerHTML = '<tr><td colspan="4" class="muted">No classes assigned yet. Ask the admin to assign classes to your account.</td></tr>'; return; }
    tbody.innerHTML = classes.map(function (c) {
      return '<tr><td>' + escapeHtml(c.class_name) + '</td><td>' + escapeHtml(c.subject) + '</td><td>' + escapeHtml(String(c.student_count || 0)) + '</td><td>' + escapeHtml(c.semester || '—') + '</td></tr>';
    }).join('');
  }

  var selectedStudentClass = null;

  function assignedClassGroups() {
    var map = new Map();
    (classes || []).forEach(function (c) {
      var name = String(c.class_name || '').trim();
      if (!name) return;
      if (!map.has(name)) {
        map.set(name, {
          class_name: name, department: c.department || '', programme: c.department || '',
          student_count: c.student_count || 0, subjects: [], semesters: [], academic_years: []
        });
      }
      var g = map.get(name);
      if (c.subject && g.subjects.indexOf(c.subject) === -1) g.subjects.push(c.subject);
      if (c.semester && g.semesters.indexOf(c.semester) === -1) g.semesters.push(c.semester);
      if (c.academic_year && g.academic_years.indexOf(c.academic_year) === -1) g.academic_years.push(c.academic_year);
      if (!g.department && c.department) { g.department = c.department; g.programme = c.department; }
      g.student_count = Math.max(g.student_count, c.student_count || 0);
    });
    // Include classes inferred from the roster if assignment metadata is incomplete.
    (students || []).forEach(function (s) {
      var name = String(s.class_name || s.form || '').trim();
      if (!name || map.has(name)) return;
      map.set(name, {
        class_name: name, department: s.programme || s.department || '', programme: s.programme || s.department || '',
        student_count: 0, subjects: [], semesters: [], academic_years: []
      });
    });
    return [...map.values()].map(function (g) {
      var count = (students || []).filter(function (s) { return (s.class_name || s.form) === g.class_name; }).length;
      g.student_count = count || g.student_count;
      return g;
    }).sort(function (a, b) { return a.class_name.localeCompare(b.class_name); });
  }

  function renderStudentClassPicker() {
    var tbody = $('studentClassesRows'); if (!tbody) return;
    var q = (($('classSearch') || {}).value || '').trim().toLowerCase();
    var groups = assignedClassGroups().filter(function (g) {
      var text = [g.class_name, g.programme, g.department, g.subjects.join(' '), g.semesters.join(' ')].join(' ').toLowerCase();
      return !q || text.indexOf(q) !== -1;
    });
    if (!groups.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="muted">' + (q ? 'No assigned classes match your search.' : 'No classes assigned yet. Ask the admin/HOD to assign classes to your account.') + '</td></tr>';
      return;
    }
    tbody.innerHTML = groups.map(function (g) {
      return '<tr>' +
        '<td><strong>' + escapeHtml(g.class_name) + '</strong></td>' +
        '<td>' + escapeHtml(g.programme || '—') + '</td>' +
        '<td>' + escapeHtml(g.subjects.join(', ') || '—') + '</td>' +
        '<td>' + escapeHtml(g.semesters.join(', ') || '—') + '</td>' +
        '<td>' + escapeHtml(String(g.student_count || 0)) + '</td>' +
        '<td><button type="button" class="button button-primary btn-sm" data-open-class="' + escapeHtml(g.class_name) + '">Open class</button></td>' +
      '</tr>';
    }).join('');
    tbody.querySelectorAll('[data-open-class]').forEach(function (btn) {
      btn.addEventListener('click', function () { openStudentClass(btn.getAttribute('data-open-class')); });
    });
  }

  function openStudentClass(className) {
    selectedStudentClass = className;
    var groups = assignedClassGroups();
    var g = groups.find(function (x) { return x.class_name === className; }) || {};
    $('studentClassesPanel').hidden = true;
    $('studentClassDetailPanel').hidden = false;
    $('studentClassTitle').textContent = className;
    $('studentClassMeta').textContent = [
      g.programme || g.department || '',
      g.subjects.length ? ('Subjects: ' + g.subjects.join(', ')) : '',
      g.semesters.length ? ('Semester: ' + g.semesters.join(', ')) : '',
      g.academic_years.length ? ('Year: ' + g.academic_years.join(', ')) : '',
      (g.student_count || 0) + ' student(s)'
    ].filter(Boolean).join(' · ');
    var search = $('studentSearch'); if (search) search.value = '';
    renderStudents();
    var detail = $('studentClassDetailPanel');
    if (detail && detail.scrollIntoView) detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function backToStudentClasses() {
    selectedStudentClass = null;
    $('studentClassDetailPanel').hidden = true;
    $('studentClassesPanel').hidden = false;
    renderStudentClassPicker();
  }

  function renderStudents() {
    var tbody = $('studentsRows'); if (!tbody) return;
    if (!selectedStudentClass) { tbody.innerHTML = '<tr><td colspan="5" class="muted">Open a class to see its students.</td></tr>'; return; }
    var q = (($('studentSearch')||{}).value || '').trim().toLowerCase();
    var list = students.filter(function (s) {
      var cm = (s.class_name || s.form) === selectedStudentClass;
      var qm = !q || (String(s.full_name||'') + ' ' + String(s.student_id||'')).toLowerCase().indexOf(q) !== -1;
      return cm && qm;
    }).sort(function (a, b) { return String(a.full_name || '').localeCompare(String(b.full_name || '')); });
    if (!list.length) { tbody.innerHTML = '<tr><td colspan="5" class="muted">' + (q ? 'No students in this class match your search.' : 'No students found in this class.') + '</td></tr>'; return; }
    tbody.innerHTML = list.map(function (s) {
      return '<tr><td>' + escapeHtml(s.full_name) + '</td><td>' + escapeHtml(s.student_id) + '</td><td>' + escapeHtml(s.class_name || s.form || '') + '</td><td>' + escapeHtml(s.programme || '') + '</td><td><button type="button" class="button button-outline btn-sm" data-student-profile="'+escapeHtml(s.user_id)+'">View</button></td></tr>';
    }).join('');
    tbody.querySelectorAll('[data-student-profile]').forEach(function(btn){ btn.addEventListener('click', function(){ openStudentProfile(btn.getAttribute('data-student-profile')); }); });
  }

  function assignedDepartments() {
    return [...new Set(classes.map(function (c) { return String(c.department || '').trim(); }).filter(Boolean))].sort();
  }

  function subjectsForDepartments(departments) {
    var allowAll = !departments || !departments.length;
    var out = [];
    (academicOptions.departments || []).forEach(function (d) {
      if (!allowAll && departments.indexOf(d.name) === -1) return;
      (d.subjects || []).forEach(function (s) {
        if (!out.some(function (x) { return x.name === s.name && x.department === d.name; })) {
          out.push({ name: s.name, code: s.code || '', department: d.name });
        }
      });
    });
    // Include subjects from legacy assignments when department records are unavailable.
    classes.forEach(function (c) {
      if (c.subject && (allowAll || !c.department || departments.indexOf(c.department) !== -1)) {
        if (!out.some(function (x) { return x.name === c.subject; })) out.push({ name: c.subject, code: '', department: c.department || '' });
      }
    });
    return out.sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  function fillScoreSelectors() {
    var year = $('scoreYear'); var dept = $('scoreDepartment');
    var cls = $('scoreClass'); var sub = $('scoreSubject'); var semester = $('scoreSemester');
    var prevYear = year && year.value;
    var prevDept = dept && dept.value;
    var prevClass = cls && cls.value;
    var prevSemester = semester && semester.value;
    var prevSub = sub && sub.value;

    if (year) {
      var years = [...new Set((academicOptions.academic_years || []).concat(
        classes.map(function (c) { return c.academic_year || ''; })
      ).filter(Boolean))].sort();
      year.innerHTML = '<option value="">Select academic year</option>' +
        years.map(function (y) { return '<option value="' + escapeHtml(y) + '">' + escapeHtml(y) + '</option>'; }).join('');
      if (prevYear && years.indexOf(prevYear) !== -1) year.value = prevYear;
    }
    if (dept) {
      var depts = assignedDepartments();
      dept.innerHTML = '<option value="">All assigned departments</option>' +
        depts.map(function (d) { return '<option value="' + escapeHtml(d) + '">' + escapeHtml(d) + '</option>'; }).join('');
      if (prevDept && depts.indexOf(prevDept) !== -1) dept.value = prevDept;
    }
    if (cls) {
      var seen = {}; cls.innerHTML = '<option value="">Select class</option>';
      classes.forEach(function (c) {
        if (c.class_name && !seen[c.class_name]) {
          seen[c.class_name] = true;
          cls.innerHTML += '<option value="'+escapeHtml(c.class_name)+'">'+escapeHtml(c.class_name)+(c.department ? ' · '+escapeHtml(c.department) : '')+'</option>';
        }
      });
      if (prevClass && seen[prevClass]) cls.value = prevClass;
    }
    if (semester) {
      var semesters = [...new Set((academicOptions.semesters || []).concat(
        classes.map(function (c) { return c.semester || ''; }),
        ['Semester 1', 'Semester 2']
      ).filter(Boolean))].sort();
      semester.innerHTML = '<option value="">Select semester</option>' +
        semesters.map(function (t) { return '<option value="' + escapeHtml(t) + '">' + escapeHtml(t) + '</option>'; }).join('');
      if (prevSemester && semesters.indexOf(prevSemester) !== -1) semester.value = prevSemester;
    }
    fillSubjectsForClass();
    if (sub && prevSub) {
      var found = Array.prototype.some.call(sub.options, function (o) { return o.value === prevSub; });
      if (found) sub.value = prevSub;
    }
  }

  function fillSubjectsForClass() {
    var cls = $('scoreClass'); var deptSel = $('scoreDepartment'); var sub = $('scoreSubject');
    if (!cls || !sub) return;
    var val = cls.value;
    var classRows = classes.filter(function (c) { return !val || c.class_name === val; });
    var departments = deptSel && deptSel.value ? [deptSel.value] : [...new Set(classRows.map(function (c) { return c.department || ''; }).filter(Boolean))];
    var subjects = subjectsForDepartments(departments);
    if (val) {
      // Also keep explicit assigned subjects for the selected class.
      classRows.forEach(function (c) {
        if (c.subject && !subjects.some(function (s) { return s.name === c.subject; })) subjects.push({ name: c.subject, code: '', department: c.department || '' });
      });
      subjects.sort(function (a, b) { return a.name.localeCompare(b.name); });
    }
    sub.innerHTML = '<option value="">Select subject</option>' +
      subjects.map(function (s) {
        return '<option value="' + escapeHtml(s.name) + '">' + escapeHtml(s.name) + (s.code ? ' (' + escapeHtml(s.code) + ')' : '') + '</option>';
      }).join('');
  }

  function statusBadge(status) {
    var raw = String(status||'draft');
    var key = raw.toLowerCase().replace(/ /g,'_');
    var map = { draft:['Draft','#6b7280'], submitted:['Submitted','#2563eb'], under_review:['Under review','#d97706'], rejected:['Rejected','#dc2626'], approved:['Approved','#059669'], published:['Published','#0f766e'], submitted_to_hod:['Submitted to HOD','#2563eb'], returned_by_hod:['Returned by HOD','#dc2626'], hod_approved:['HOD Approved','#059669'], returned_by_administrator:['Returned by Admin','#dc2626'], admin_approved:['Admin Approved','#7c3aed'], failed_validation:['Failed Validation','#b91c1c'] };
    var s = map[key] || [raw, '#6b7280'];
    return '<span style="display:inline-block;padding:3px 8px;border-radius:999px;font-size:11px;font-weight:700;background:'+s[1]+'1a;color:'+s[1]+';">'+s[0]+'</span>';
  }

  var selectedUploadFile = null;
  var lastUploadValidation = null;
  function readFileAsBase64(file){return new Promise(function(resolve,reject){var r=new FileReader();r.onerror=function(){reject(new Error('Could not read the selected file.'));};r.onload=function(){var x=String(r.result||'');resolve(x.indexOf(',')>=0?x.split(',').pop():x);};r.readAsDataURL(file);});}
  function downloadBase64File(base64,fileName,contentType){var bin=atob(String(base64||'').replace(/\s+/g,''));var bytes=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);if(bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b){ throw new Error('Downloaded file was not a valid Excel workbook. Please refresh and try again.'); }var blob=new Blob([bytes],{type:contentType||'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});var url=URL.createObjectURL(blob);var a=document.createElement('a');a.href=url;a.download=fileName||'download.xlsx';document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},1000);}
  function currentScoreContext(){return {class_name:($('scoreClass')||{}).value||'',subject:($('scoreSubject')||{}).value||'',semester_name:($('scoreSemester')||{}).value||'',academic_year:($('scoreYear')||{}).value||''};}
  function renderUploadPreview(result,fileName){var card=$('uploadPreviewCard'); if(!card) return; card.style.display='block'; var ok=!!(result&&result.ok); $('uploadPreviewStatus').textContent=ok?'Valid':'Has errors'; $('uploadPreviewStatus').className='status '+(ok?'status-approved':'status-rejected'); $('uploadPreviewMeta').textContent=(fileName||'Workbook') + ((result&&result.summary) ? (' · '+(result.summary.total_students||0)+' student(s)') : ''); var s=(result&&result.summary)||{}; $('uploadPreviewSummary').textContent=(result&&result.summary) ? ('Valid rows: '+(s.valid_rows||0)+'/'+(s.total_students||0)+'. Present: '+(s.present_count||0)+', Absent: '+(s.absent_count||0)+', Excused: '+(s.excused_count||0)+', Pending: '+(s.pending_count||0)+'. Max scores: CA '+(s.assessment_max==null?'-':s.assessment_max)+' / Exam '+(s.examination_max==null?'-':s.examination_max)+'.') : 'No validation result yet.'; var errs=(result&&Array.isArray(result.errors))?result.errors:[]; $('uploadPreviewErrors').innerHTML = !errs.length ? (ok?'<p class="muted" style="margin:0;color:#166534;">No errors found. You can save draft or submit to HOD.</p>':'') : '<div style="color:#991b1b;"><strong>'+errs.length+' error(s) found. No data was imported.</strong><ul style="margin:6px 0 0 18px;">'+errs.slice(0,30).map(function(e){return '<li><strong>'+(e.row?('Row '+e.row):'File')+(e.student_id?(' ('+escapeHtml(e.student_id)+')'):'')+':</strong> '+escapeHtml(e.message||'Invalid value.')+'</li>';}).join('')+'</ul>'+(errs.length>30?'<p class="muted" style="margin-top:6px;">Showing first 30 errors.</p>':'')+'</div>'; }
  async function downloadTemplate(){ var ctx=currentScoreContext(); if(!ctx.class_name||!ctx.subject||!ctx.semester_name){ setMsg('scoresMessage','Select class, subject, and semester before downloading the template.',true); return; } setMsg('scoresMessage','Preparing Excel template…',false); try { var result=await invoke('download_result_template',ctx); downloadBase64File(result.file_base64,result.file_name,result.content_type); setMsg('scoresMessage','Template downloaded for '+ctx.class_name+' · '+ctx.subject+' · '+ctx.semester_name+'. Fill it offline, then upload for validation.',false); } catch(e){ setMsg('scoresMessage',e.message||'Could not download template.',true); } }
  async function validateSelectedUpload(){ var ctx=currentScoreContext(); if(!ctx.class_name||!ctx.subject||!ctx.semester_name){ setMsg('scoresMessage','Select class, subject, and semester before validating an upload.',true); return null; } var file=selectedUploadFile || (($('uploadResultFile')||{}).files||[])[0]; if(!file){ setMsg('scoresMessage','Choose an .xlsx file to validate.',true); return null; } setMsg('scoresMessage','Validating workbook. No data will be imported until validation passes…',false); try { var file_base64=await readFileAsBase64(file); var result=await invoke('validate_result_upload',Object.assign({},ctx,{file_name:file.name,file_base64:file_base64})); lastUploadValidation=Object.assign({},result,{file_name:file.name,file_base64:file_base64,ctx:ctx}); renderUploadPreview(result,file.name); setMsg('scoresMessage', result.ok?'Validation passed. You can save draft or submit to HOD.':'Validation failed. Fix the listed issues and upload again. No data was imported.', !result.ok); loadUploadHistory().catch(function(){}); return lastUploadValidation; } catch(e){ lastUploadValidation=null; renderUploadPreview({ok:false,errors:[{row:null,message:e.message||'Validation failed.'}],summary:null},file.name); setMsg('scoresMessage',e.message||'Could not validate workbook.',true); return null; } }
  async function saveOrSubmitUpload(submit){ var ctx=currentScoreContext(); if(!ctx.class_name||!ctx.subject||!ctx.semester_name){ setMsg('scoresMessage','Select class, subject, and semester first.',true); return; } var file=selectedUploadFile || (($('uploadResultFile')||{}).files||[])[0]; if(!file){ setMsg('scoresMessage','Choose an .xlsx file first.',true); return; } if(!lastUploadValidation || lastUploadValidation.file_name !== file.name || !lastUploadValidation.ok){ var v=await validateSelectedUpload(); if(!v||!v.ok) return; } if(submit && !confirm('Submit this validated workbook to the HOD? Locked/approved rows cannot be overwritten by upload.')) return; setMsg('scoresMessage', submit ? 'Submitting validated workbook to HOD…' : 'Saving validated workbook as draft…', false); try { var file_base64 = (lastUploadValidation&&lastUploadValidation.file_base64) || await readFileAsBase64(file); var result = await invoke(submit ? 'submit_result_upload' : 'save_result_upload_draft', Object.assign({},ctx,{file_name:file.name,file_base64:file_base64})); setMsg('scoresMessage', submit ? ('Workbook submitted to HOD ('+(result.saved||0)+' row(s)).') : ('Workbook draft saved ('+(result.saved||0)+' row(s)).'), false); await loadScores(); await loadUploadHistory(); } catch(e){ setMsg('scoresMessage', e.message||'Could not save workbook.', true); } }
  async function loadUploadHistory(){ var body=$('uploadHistoryRows'); if(!body) return; try { var result=await invoke('list_result_uploads',{}); var rows=Array.isArray(result.uploads)?result.uploads:[]; if(!rows.length){ body.innerHTML='<tr><td colspan="6" class="muted">No uploads yet.</td></tr>'; return; } body.innerHTML = rows.map(function(r){ var when=r.created_at?new Date(r.created_at).toLocaleString():'—'; var sum=r.summary_json||{}; var summary='Rows '+(r.valid_row_count||0)+'/'+(r.row_count||0)+(r.error_count?(', errors '+r.error_count):'')+(sum.present_count!=null?(' · P:'+(sum.present_count||0)+' A:'+(sum.absent_count||0)+' E:'+(sum.excused_count||0)+' N:'+(sum.pending_count||0)):''); var comment=r.admin_comment||r.hod_comment||'—'; return '<tr><td>'+escapeHtml(when)+'</td><td>'+escapeHtml(r.class_name||'')+' · '+escapeHtml(r.subject||'')+' · '+escapeHtml(r.semester_name||'')+'</td><td>'+escapeHtml(r.file_name||'')+'</td><td>'+statusBadge(String(r.status||'Draft'))+'<div class="muted">'+escapeHtml(r.status||'')+'</div></td><td>'+escapeHtml(summary)+'</td><td>'+escapeHtml(comment)+'</td></tr>'; }).join(''); } catch(e){ body.innerHTML='<tr><td colspan="6" class="muted">Could not load upload history.</td></tr>'; } }

  var submittedGroups = [];
  var selectedSubmittedKey = null;

  function submittedStatusGroup(status) {
    var s = String(status || '').toLowerCase();
    if (s.indexOf('publish') !== -1) return 'published';
    if (s.indexOf('return') !== -1 || s.indexOf('reject') !== -1) return 'returned';
    if (s.indexOf('approv') !== -1) return 'approved';
    if (s.indexOf('submit') !== -1 || s.indexOf('review') !== -1) return 'submitted';
    return 'other';
  }

  function fillSubmittedFilters() {
    var set = function (id, values, allLabel) {
      var el = $(id); if (!el) return;
      var prev = el.value;
      var list = [...new Set(values.filter(Boolean))].sort();
      el.innerHTML = '<option value="all">' + escapeHtml(allLabel) + '</option>' +
        list.map(function (v) { return '<option value="' + escapeHtml(v) + '">' + escapeHtml(v) + '</option>'; }).join('');
      if (list.indexOf(prev) !== -1) el.value = prev;
    };
    set('subClassFilter', submittedGroups.map(function (g) { return g.class_name; }), 'All classes');
    set('subSubjectFilter', submittedGroups.map(function (g) { return g.subject; }), 'All subjects');
    set('subSemesterFilter', submittedGroups.map(function (g) { return g.semester_name; }), 'All semesters');
  }

  function renderSubmittedDetail() {
    var card = $('submittedDetailCard');
    var grp = submittedGroups.find(function (g) { return g.key === selectedSubmittedKey; });
    if (!card || !grp) { if (card) card.style.display = 'none'; return; }
    card.style.display = 'block';
    $('submittedDetailTitle').textContent = grp.class_name + ' · ' + grp.subject + ' · ' + grp.semester_name;
    var comments = [];
    if (grp.hod_comment) comments.push('HOD comment: ' + grp.hod_comment);
    if (grp.admin_comment) comments.push('Admin comment: ' + grp.admin_comment);
    $('submittedDetailMeta').textContent = 'Academic year: ' + (grp.academic_year || '—') +
      ' · Students: ' + grp.student_count + ' · Average: ' + (grp.average_score == null ? '—' : grp.average_score) +
      ' · Status: ' + (grp.status || '—');
    $('submittedDetailComments').textContent = comments.join(' | ');
    var body = $('submittedDetailRows');
    if (!grp.rows.length) {
      body.innerHTML = '<tr><td colspan="8" class="muted">No individual grade rows are stored for this submission yet.</td></tr>';
      return;
    }
    body.innerHTML = grp.rows.map(function (r) {
      return '<tr>' +
        '<td>' + escapeHtml(r.student_id || '—') + '</td>' +
        '<td>' + escapeHtml(r.full_name || '—') + '</td>' +
        '<td>' + escapeHtml(r.assessment_score == null ? '—' : r.assessment_score) + '</td>' +
        '<td>' + escapeHtml(r.examination_score == null ? '—' : r.examination_score) + '</td>' +
        '<td>' + escapeHtml(r.examination_status || 'Present') + '</td>' +
        '<td>' + escapeHtml(r.score == null ? '—' : r.score) + '</td>' +
        '<td>' + escapeHtml(r.grade_code || '—') + '</td>' +
        '<td>' + statusBadge(String(r.status || 'submitted')) + '</td>' +
      '</tr>';
    }).join('');
  }

  function renderSubmittedResults() {
    var body = $('submittedRows'); if (!body) return;
    var cf = (($('subClassFilter') || {}).value || 'all');
    var sf = (($('subSubjectFilter') || {}).value || 'all');
    var semf = (($('subSemesterFilter') || {}).value || 'all');
    var stf = (($('subStatusFilter') || {}).value || 'all');
    var list = submittedGroups.filter(function (g) {
      return (cf === 'all' || g.class_name === cf) &&
        (sf === 'all' || g.subject === sf) &&
        (semf === 'all' || g.semester_name === semf) &&
        (stf === 'all' || submittedStatusGroup(g.status) === stf);
    });
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="7" class="muted">' + (submittedGroups.length ? 'No submitted results match these filters.' : 'No submitted results for your classes yet. Submit scores or an Excel upload first.') + '</td></tr>';
      if (selectedSubmittedKey) { selectedSubmittedKey = null; renderSubmittedDetail(); }
      return;
    }
    body.innerHTML = list.map(function (g) {
      var when = g.updated_at ? new Date(g.updated_at).toLocaleString() : '—';
      return '<tr>' +
        '<td><strong>' + escapeHtml(g.class_name) + '</strong> · ' + escapeHtml(g.subject) + ' · ' + escapeHtml(g.semester_name) + '</td>' +
        '<td>' + escapeHtml(g.academic_year || '—') + '</td>' +
        '<td>' + escapeHtml(String(g.student_count || 0)) + '</td>' +
        '<td>' + escapeHtml(g.average_score == null ? '—' : g.average_score) + '</td>' +
        '<td>' + statusBadge(String(g.status || 'Submitted to HOD')) + '</td>' +
        '<td>' + escapeHtml(when) + '</td>' +
        '<td><button type="button" class="button button-outline btn-sm" data-submitted-view="' + escapeHtml(g.key) + '">View scores</button></td>' +
      '</tr>';
    }).join('');
    body.querySelectorAll('[data-submitted-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        selectedSubmittedKey = btn.getAttribute('data-submitted-view');
        renderSubmittedDetail();
        var card = $('submittedDetailCard');
        if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    });
    if (selectedSubmittedKey && !list.some(function (g) { return g.key === selectedSubmittedKey; })) {
      selectedSubmittedKey = null; renderSubmittedDetail();
    }
  }

  async function loadSubmittedResults() {
    var body = $('submittedRows'); if (!body) return;
    body.innerHTML = '<tr><td colspan="7" class="muted">Loading submitted results…</td></tr>';
    setMsg('submittedMessage', '', false);
    try {
      var res = await invoke('list_submitted_results', {});
      submittedGroups = Array.isArray(res.groups) ? res.groups : [];
      fillSubmittedFilters();
      renderSubmittedResults();
      renderSubmittedDetail();
    } catch (e) {
      submittedGroups = [];
      body.innerHTML = '<tr><td colspan="7" class="muted">Could not load submitted results.</td></tr>';
      setMsg('submittedMessage', e.message || 'Could not load submitted results.', true);
    }
  }

  async function loadScores() {
    var cls = $('scoreClass').value; var sub = $('scoreSubject').value; var semester = $('scoreSemester').value;
    if (!cls || !sub || !semester) { $('scoresRows').innerHTML = '<tr><td colspan="8" class="muted">Select a class, subject, and semester.</td></tr>'; $('saveScoresBtn').disabled = true; $('submitScoresBtn').disabled = true; return; }
    setMsg('scoresMessage', 'Loading students…', false);
    try {
      var res = await invoke('list_scores', { class_name: cls, subject: sub, semester_name: semester });
      var rows = res.rows || [];
      var canEdit = rows.some(function(r){ return !r.status || r.status === 'draft' || r.status === 'rejected'; });
      $('saveScoresBtn').disabled = rows.length === 0;
      $('submitScoresBtn').disabled = rows.length === 0;
      if (!rows.length) { $('scoresRows').innerHTML = '<tr><td colspan="8" class="muted">No students found for this class.</td></tr>'; setMsg('scoresMessage','',false); return; }
      $('scoresRows').innerHTML = rows.map(function (r) {
        var st = r.status || 'draft';
        var locked = !(st === 'draft' || st === 'rejected' || st === 'submitted');
        var note = r.review_comment ? '<div style="font-size:11px;color:#b45309;margin-top:4px;">HOD: '+escapeHtml(r.review_comment)+'</div>' : '';
        var examStatus = r.examination_status || 'Present';
        var examDisabled = locked || examStatus !== 'Present';
        return '<tr data-user-id="'+escapeHtml(r.user_id)+'" data-semester-id="'+escapeHtml(r.semester_id||'')+'" data-status="'+escapeHtml(st)+'">' +
          '<td>'+escapeHtml(r.full_name) + note + '</td><td>'+escapeHtml(r.student_id)+'</td>' +
          '<td><input type="number" min="0" max="30" step="0.5" class="score-in ca" value="'+(r.assessment_score==null?'':escapeHtml(String(r.assessment_score)))+'" style="width:90px" '+(locked?'disabled':'')+'></td>' +
          '<td><input type="number" min="0" max="70" step="0.5" class="score-in ex" value="'+(r.examination_score==null?'':escapeHtml(String(r.examination_score)))+'" style="width:90px" '+(examDisabled?'disabled':'')+'></td>' +
          '<td><select class="exam-status" style="min-width:110px" '+(locked?'disabled':'')+'>'+['Present','Absent','Excused','Pending'].map(function(o){return '<option value="'+o+'"'+(o===examStatus?' selected':'')+'>'+o+'</option>';}).join('')+'</select></td>' +
          '<td class="total-cell">'+(r.score==null?'—':escapeHtml(String(r.score)))+'</td>' +
          '<td class="grade-cell">'+escapeHtml(r.grade_code==null||r.grade_code===''?'—':String(r.grade_code))+'</td>' +
          '<td>'+statusBadge(st)+' <button type="button" class="button button-outline btn-sm" data-view-profile="'+escapeHtml(r.user_id)+'" style="margin-left:6px;">View</button></td></tr>';
      }).join('');
      $('scoresRows').querySelectorAll('input').forEach(function(inp){ inp.addEventListener('input', recalcTotals); });
      $('scoresRows').querySelectorAll('[data-view-profile]').forEach(function(btn){ btn.addEventListener('click', function(){ openStudentProfile(btn.getAttribute('data-view-profile')); }); });
      recalcTotals();
      setMsg('scoresMessage', rows.length + ' student(s) loaded. ' + (canEdit ? 'Draft/rejected rows can be edited.' : 'No editable draft rows.'), false);
    } catch (e) { console.error(e); setMsg('scoresMessage', e.message || 'Could not load scores.', true); }
  }

  function recalcTotals() {
    $('scoresRows').querySelectorAll('tr[data-user-id]').forEach(function (tr) {
      var ca = tr.querySelector('.ca').value; var ex = tr.querySelector('.ex').value;
      var caN = ca === '' ? null : Number(ca); var exN = ex === '' ? null : Number(ex);
      var examStatus = (tr.querySelector('.exam-status') || {}).value || 'Present';
      var total = (examStatus === 'Present' && caN!=null && !isNaN(caN) && exN!=null && !isNaN(exN)) ? (caN+exN) : null;
      tr.querySelector('.total-cell').textContent = total == null ? '—' : String(total);
    });
    $('scoresRows').querySelectorAll('.exam-status').forEach(function(sel){
      sel.addEventListener('change', function(){
        var tr = sel.closest('tr'); if(!tr) return;
        var ex = tr.querySelector('.ex');
        if (sel.value !== 'Present') { ex.value=''; ex.disabled = true; } else { ex.disabled = false; }
        var ca = tr.querySelector('.ca').value;
        var caN = ca === '' ? null : Number(ca); var exN = ex.value === '' ? null : Number(ex.value);
        var total = (sel.value === 'Present' && caN!=null && !isNaN(caN) && exN!=null && !isNaN(exN)) ? (caN+exN) : null;
        tr.querySelector('.total-cell').textContent = total == null ? '—' : String(total);
        var gc = tr.querySelector('.grade-cell'); if (gc) gc.textContent = '—';
      });
    });
  }

  function collectScorePayload() {
    var sub = $('scoreSubject').value; var semester = $('scoreSemester').value; var cls = $('scoreClass').value;
    var payload = [];
    $('scoresRows').querySelectorAll('tr[data-user-id]').forEach(function (tr) {
      var ca = tr.querySelector('.ca').value; var ex = tr.querySelector('.ex').value;
      var examStatus = (tr.querySelector('.exam-status') || {}).value || 'Present';
      if (examStatus !== 'Present') ex = '';
      payload.push({
        user_id: tr.getAttribute('data-user-id'),
        semester_id: tr.getAttribute('data-semester-id') || null,
        class_name: cls, subject: sub, semester_name: semester,
        assessment_score: ca === '' ? null : Number(ca),
        examination_score: ex === '' ? null : Number(ex),
        examination_status: examStatus
      });
    });
    return { cls: cls, sub: sub, semester: semester, rows: payload };
  }

  async function saveScores(submitForReview) {
    var p = collectScorePayload();
    if (!p.sub || !p.semester || !p.cls || !p.rows.length) return;
    if (submitForReview) {
      var missing = p.rows.some(function(r){
        var caMissing = r.assessment_score === null || isNaN(r.assessment_score);
        var exMissing = r.examination_status === 'Present' && (r.examination_score === null || isNaN(r.examination_score));
        return caMissing || exMissing;
      });
      if (missing) { setMsg('scoresMessage', 'Fill all class scores and exam scores for Present students before submitting for review. Absent/Excused/Pending must not have exam scores.', true); return; }
      if (!confirm('Submit these results to the HOD for review? You can only edit again if the HOD rejects them.')) return;
    }
    var saveBtn = $('saveScoresBtn'); var submitBtn = $('submitScoresBtn');
    saveBtn.disabled = true; submitBtn.disabled = true;
    setMsg('scoresMessage', submitForReview ? 'Submitting results…' : 'Saving draft…', false);
    try {
      await invoke(submitForReview ? 'submit_scores' : 'save_scores', { rows: p.rows });
      toast(submitForReview ? 'Results submitted for HOD review.' : 'Draft saved.');
      setMsg('scoresMessage', submitForReview ? 'Results submitted for HOD review.' : 'Draft saved.', false);
      await loadScores();
    } catch (e) { console.error(e); setMsg('scoresMessage', e.message || 'Could not save scores.', true); }
    finally { saveBtn.disabled = false; submitBtn.disabled = false; }
  }

  async function openStudentProfile(userId) {
    var modal = $('profileModal'); var body = $('profileModalBody');
    if (!modal || !body) return;
    body.textContent = 'Loading profile…'; modal.style.display = 'flex';
    try {
      var res = await invoke('get_student_profile', { user_id: userId });
      var p = res.profile || {};
      var photo = p.avatar_url ? '<img src="'+escapeHtml(p.avatar_url)+'" alt="Student photo" style="width:96px;height:96px;object-fit:cover;border-radius:12px;border:1px solid #e5e7eb;">' : '<div style="width:96px;height:96px;border-radius:12px;background:#f3f4f6;display:flex;align-items:center;justify-content:center;color:#6b7280;font-weight:700;">No photo</div>';
      body.innerHTML = '<div style="display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap;">'+photo+'<div style="flex:1;min-width:240px;">'
        + '<div style="font-size:18px;font-weight:700;">'+escapeHtml(p.full_name||'—')+'</div>'
        + '<div class="muted" style="margin-top:4px;">'+escapeHtml(p.student_id||'')+'</div></div></div>'
        + '<div class="detail-grid" style="margin-top:16px;">'
        + detail('Gender', p.gender) + detail('Class / Form', p.form) + detail('Programme', p.programme)
        + detail('Department', p.department) + detail('Current level', p.current_level) + detail('House', p.house)
        + detail('Academic year / Admission', p.admission_date) + detail('Year of completion', p.year_of_completion)
        + detail('Hometown', p.hometown) + detail('Contact email', p.contact_email)
        + '</div><p class="muted" style="margin-top:12px;font-size:12px;">Read-only view. Student records are managed by authorized admin staff.</p>';
    } catch (e) { console.error(e); body.innerHTML = '<p class="message error">'+escapeHtml(e.message || 'Could not load profile.')+'</p>'; }
  }
  function detail(label, value) { return '<div class="detail-item"><small>'+escapeHtml(label)+'</small><div>'+escapeHtml(value == null || value === '' ? '—' : String(value))+'</div></div>'; }

  var currentTeacher = {};

  function renderTeacherProfile(t) {
    if (!t) return;
    currentTeacher = t;
    var photo = window.ATI_PROFILE_PHOTO;
    var set = function (id, value) { var el = $(id); if (el) el.textContent = value || '—'; };
    set('profileName', t.full_name);
    set('profileEmail', t.email);
    set('profileStaffId', t.staff_id);
    set('profilePhone', t.phone);
    set('profileDept', t.department);
    set('profileApproval', t.approval_status || t.status || 'Approved');
    set('profileStatus', t.is_active === false ? 'Inactive' : 'Active');
    set('profileCreated', photo ? photo.fmtDate(t.created_at) : '—');
    set('teacherProfileHeading', t.full_name || 'Teacher');
    set('teacherProfileSubtitle', [t.department || 'Department not set', t.email].filter(Boolean).join(' · '));
    var uniqueClasses = [...new Set(classes.map(function (c) { return c.class_name; }).filter(Boolean))];
    var uniqueSubjects = [...new Set(classes.map(function (c) { return c.subject; }).filter(Boolean))];
    var uniqueSemesters = [...new Set(classes.map(function (c) { return c.semester; }).filter(Boolean))];
    set('profileClassesCount', String(uniqueClasses.length));
    set('profileSubjects', uniqueSubjects.join(', '));
    set('profileSemesters', uniqueSemesters.join(', '));
    var ph = $('teacherProfilePhoto');
    if (ph && photo) ph.innerHTML = photo.html(t.avatar_url, t.full_name, 96);
    var rm = $('teacherRemovePhotoBtn'); if (rm) rm.hidden = !t.avatar_url;
  }

  async function handleTeacherPhotoChange(ev) {
    var file = (ev.target.files || [])[0];
    if (!file || !client || !window.ATI_PROFILE_PHOTO) return;
    setMsg('teacherPhotoMessage', 'Uploading photo…', false);
    try {
      var ext = file.type === 'image/png' ? 'png' : (file.type === 'image/webp' ? 'webp' : 'jpg');
      var url = await window.ATI_PROFILE_PHOTO.upload(client, {
        file: file, path: currentTeacher.user_id + '/teacher-profile.' + ext,
        table: 'teachers', user_id: currentTeacher.user_id
      });
      currentTeacher.avatar_url = url;
      renderTeacherProfile(currentTeacher);
      setMsg('teacherPhotoMessage', 'Profile photo updated.', false);
      toast('Profile photo updated.');
    } catch (e) { setMsg('teacherPhotoMessage', e.message || 'Could not upload photo.', true); }
    finally { ev.target.value = ''; }
  }

  async function removeTeacherPhoto() {
    if (!client || !currentTeacher.user_id || !window.ATI_PROFILE_PHOTO) return;
    setMsg('teacherPhotoMessage', 'Removing photo…', false);
    try {
      await window.ATI_PROFILE_PHOTO.remove(client, { path: currentTeacher.user_id + '/teacher-profile.jpg', table: 'teachers', user_id: currentTeacher.user_id });
      await window.ATI_PROFILE_PHOTO.remove(client, { path: currentTeacher.user_id + '/teacher-profile.png', table: 'teachers', user_id: currentTeacher.user_id });
      await window.ATI_PROFILE_PHOTO.remove(client, { path: currentTeacher.user_id + '/teacher-profile.webp', table: 'teachers', user_id: currentTeacher.user_id });
      currentTeacher.avatar_url = null;
      renderTeacherProfile(currentTeacher);
      setMsg('teacherPhotoMessage', 'Profile photo removed.', false);
    } catch (e) { setMsg('teacherPhotoMessage', e.message || 'Could not remove photo.', true); }
  }

  function showDashboard(teacher) {
    $('loginPanel').hidden = true; $('dashboardPanel').hidden = false;
    $('teacherIdentity').textContent = teacher.full_name || 'Teacher';
    $('teacherIdentity').hidden = false; $('logoutButton').hidden = false; $('sidebarToggle').hidden = false;
    $('profileEmail').textContent = teacher.email || '';
    $('sidebarTeacherEmail').textContent = teacher.email || '';
    renderTeacherProfile(teacher);
    loadDashboard();
  }
  function showLogin() {
    $('loginPanel').hidden = false; $('dashboardPanel').hidden = true;
    $('teacherIdentity').hidden = true; $('logoutButton').hidden = true; $('sidebarToggle').hidden = true;
    closeSidebar();
  }

  async function restoreSession() {
    if (!client) { setMsg('loginError','Portal is not configured.', true); return; }
    var { data } = await client.auth.getSession();
    var session = data && data.session;
    if (!session) { showLogin(); return; }
    try {
      var res = await invoke('me', {});
      if (res && res.teacher) showDashboard(res.teacher); else showLogin();
    } catch (e) { console.error(e); showLogin(); }
  }

  async function login(ev) {
    ev.preventDefault();
    var btn = $('loginButton'); btn.disabled = true; setMsg('loginError','',false);
    try {
      var email = $('teacherEmail').value.trim(); var password = $('teacherPassword').value;
      var { data, error } = await client.auth.signInWithPassword({ email: email, password: password });
      if (error) throw error;
      var res = await invoke('me', {});
      if (!res || !res.teacher) { await client.auth.signOut(); throw new Error('This account is not a teacher account.'); }
      showDashboard(res.teacher);
      $('loginForm').reset();
    } catch (e) { console.error(e); setMsg('loginError', e.message || 'Could not sign in.', true); }
    finally { btn.disabled = false; }
  }

  async function logout() { try { await client.auth.signOut(); } catch(e){} showLogin(); }

  document.addEventListener('DOMContentLoaded', function () {
    initPasswordToggles(document);
    $('loginForm').addEventListener('submit', login);
    function showAuthPanel(which) {
      ['teacherAuthLogin', 'teacherAuthRegister', 'teacherForgotPanel', 'teacherPendingPanel'].forEach(function (id) {
        var el = $(id); if (el) el.hidden = (id !== which);
      });
      setMsg('loginError','',false); setMsg('teacherRegisterMessage','',false); setMsg('teacherForgotMessage','',false);
    }
    var showReg = $('showTeacherRegisterBtn'); if (showReg) showReg.addEventListener('click', function(){ showAuthPanel('teacherAuthRegister'); });
    var showLogin = $('showTeacherLoginBtn'); if (showLogin) showLogin.addEventListener('click', function(){ showAuthPanel('teacherAuthLogin'); });
    var pendingBack = $('teacherPendingBackBtn'); if (pendingBack) pendingBack.addEventListener('click', function(){ showAuthPanel('teacherAuthLogin'); });
    var showForgot = $('showTeacherForgotBtn'); if (showForgot) showForgot.addEventListener('click', function(){ showAuthPanel('teacherForgotPanel'); });
    var showLoginFromForgot = $('showTeacherLoginFromForgotBtn'); if (showLoginFromForgot) showLoginFromForgot.addEventListener('click', function(){ showAuthPanel('teacherAuthLogin'); });
    var forgotForm = $('teacherForgotForm'); if (forgotForm) forgotForm.addEventListener('submit', async function(ev){
      ev.preventDefault(); setMsg('teacherForgotMessage','',false);
      var btn = $('teacherForgotBtn'); if (btn) btn.disabled = true;
      try {
        var email = ($('forgotTeacherEmail').value || '').trim();
        var redirectTo = window.location.origin + window.location.pathname;
        var { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: redirectTo });
        if (error) throw error;
        setMsg('teacherForgotMessage', 'If an account exists for that email, a password reset link has been sent.', false);
      } catch (err) { console.error(err); setMsg('teacherForgotMessage', err.message || 'Could not send reset link.', true); }
      finally { if (btn) btn.disabled = false; }
    });
    var regForm = $('teacherRegisterForm'); if (regForm) regForm.addEventListener('submit', async function(ev){
      ev.preventDefault(); setMsg('teacherRegisterMessage','',false);
      var btn = $('teacherRegisterBtn');
      var fullName = ($('regTeacherName').value || '').trim();
      var staffId = ($('regTeacherStaffId').value || '').trim();
      var email = ($('regTeacherEmail').value || '').trim();
      var phone = ($('regTeacherPhone').value || '').trim();
      var password = $('regTeacherPassword').value || '';
      var confirm = $('regTeacherConfirmPassword').value || '';
      if (password.length < 8) { setMsg('teacherRegisterMessage','Password must be at least 8 characters.', true); return; }
      if (password !== confirm) { setMsg('teacherRegisterMessage','Passwords do not match.', true); return; }
      if (btn) btn.disabled = true;
      try {
        var res = await client.functions.invoke('teachers-admin', { body: { action: 'register_teacher', full_name: fullName, staff_id: staffId || null, email: email, phone: phone || null, password: password } });
        if (res.error) { var detail = res.data && res.data.error; if (!detail && res.error.context && typeof res.error.context.json === 'function') { try { var b = await res.error.context.json(); detail = b && b.error; } catch(_){ } } throw new Error(detail || res.error.message || 'Registration failed.'); }
        if (res.data && res.data.error) throw new Error(res.data.error);
        try { await client.auth.signOut({ scope: 'local' }); } catch(_){ }
        regForm.reset();
        var pm = $('teacherPendingMessage'); if (pm) pm.textContent = (res.data && res.data.message) || 'Your account has been created successfully and is awaiting administrator approval.';
        $('teacherAuthLogin').hidden=true; $('teacherAuthRegister').hidden=true; $('teacherPendingPanel').hidden=false;
      } catch (err) { console.error(err); setMsg('teacherRegisterMessage', err.message || 'Registration failed.', true); }
      finally { if (btn) btn.disabled = false; }
    });
    $('logoutButton').addEventListener('click', logout);
    $('sidebarToggle').addEventListener('click', function(){ $('sidebar').classList.contains('is-open') ? closeSidebar() : openSidebar(); });
    $('sidebarBackdrop').addEventListener('click', closeSidebar);
    document.querySelectorAll('[data-nav]').forEach(function (b) { b.addEventListener('click', function(){ setView(b.getAttribute('data-nav')); }); });
    document.querySelectorAll('[data-sidebar-group]').forEach(function (group) {
      var toggle = group.querySelector('.sidebar-group-toggle');
      if (toggle) toggle.addEventListener('click', function () { var key = group.getAttribute('data-sidebar-group'); collapsedSidebarGroups[key] = !collapsedSidebarGroups[key]; applySidebarGroups(); saveSidebarGroups(); });
    });
    applySidebarGroups();
    document.querySelectorAll('[data-go]').forEach(function (b) { b.addEventListener('click', function(){ setView(b.getAttribute('data-go')); }); });
    $('studentSearch').addEventListener('input', renderStudents);
    var classSearch = $('classSearch'); if (classSearch) classSearch.addEventListener('input', renderStudentClassPicker);
    var backClasses = $('backToClassesBtn'); if (backClasses) backClasses.addEventListener('click', backToStudentClasses);
    var scoreYear = $('scoreYear'); if (scoreYear) scoreYear.addEventListener('change', function(){ fillScoreSelectors(); });
    var scoreDepartment = $('scoreDepartment'); if (scoreDepartment) scoreDepartment.addEventListener('change', function(){ fillSubjectsForClass(); loadScores(); });
    $('scoreClass').addEventListener('change', function(){ fillSubjectsForClass(); loadScores(); });
    $('scoreSubject').addEventListener('change', loadScores);
    $('scoreSemester').addEventListener('change', loadScores);
    $('saveScoresBtn').addEventListener('click', function(){ saveScores(false); });
    var submitBtn = $('submitScoresBtn'); if (submitBtn) submitBtn.addEventListener('click', function(){ saveScores(true); });
    var dlBtn = $('downloadTemplateBtn'); if (dlBtn) dlBtn.addEventListener('click', downloadTemplate);
    var upFile = $('uploadResultFile'); if (upFile) upFile.addEventListener('change', function(e){ selectedUploadFile = (e.target.files||[])[0] || null; lastUploadValidation = null; if (selectedUploadFile) { setMsg('scoresMessage','File selected: '+selectedUploadFile.name+'. Click Validate file before saving or submitting.', false); if ($('uploadPreviewCard')) { renderUploadPreview({ok:false, summary:null, errors:[]}, selectedUploadFile.name); $('uploadPreviewStatus').textContent='Not validated'; $('uploadPreviewStatus').className='status'; } } });
    var valBtn = $('validateUploadBtn'); if (valBtn) valBtn.addEventListener('click', validateSelectedUpload);
    var saveUp = $('saveUploadDraftBtn'); if (saveUp) saveUp.addEventListener('click', function(){ saveOrSubmitUpload(false); });
    var subUp = $('submitUploadBtn'); if (subUp) subUp.addEventListener('click', function(){ saveOrSubmitUpload(true); });
    var refUp = $('refreshUploadsBtn'); if (refUp) refUp.addEventListener('click', loadUploadHistory);
    var refSub = $('refreshSubmittedBtn'); if (refSub) refSub.addEventListener('click', loadSubmittedResults);
    ['subClassFilter', 'subSubjectFilter', 'subSemesterFilter', 'subStatusFilter'].forEach(function (id) {
      var el = $(id); if (el) el.addEventListener('change', renderSubmittedResults);
    });
    var closeDetail = $('closeSubmittedDetailBtn'); if (closeDetail) closeDetail.addEventListener('click', function(){ selectedSubmittedKey = null; renderSubmittedDetail(); });
    var teacherPhotoInput = $('teacherPhotoInput'); if (teacherPhotoInput) teacherPhotoInput.addEventListener('change', handleTeacherPhotoChange);
    var teacherRemovePhotoBtn = $('teacherRemovePhotoBtn'); if (teacherRemovePhotoBtn) teacherRemovePhotoBtn.addEventListener('click', removeTeacherPhoto);
    var closePm = $('closeProfileModal'); if (closePm) closePm.addEventListener('click', function(){ $('profileModal').style.display='none'; });
    var pm = $('profileModal'); if (pm) pm.addEventListener('click', function(e){ if (e.target === pm) pm.style.display='none'; });
    restoreSession();
  });
})();
