(function () {
  'use strict';

  var config = window.ATI_ADMISSIONS_SUPABASE_CONFIG || {};
  var sdk = window.supabase;
  var client = sdk && config.url && config.publishableKey
    ? sdk.createClient(config.url, config.publishableKey, {
      auth: {
        storage: window.sessionStorage,
        autoRefreshToken: true,
        persistSession: true
      }
    })
    : null;
  var applications = [];
  var students = [];
  var activeApplication = null;
  var toastTimer = null;

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[character];
    });
  }

  function displayDate(value) {
    if (!value) return '—';
    var date = new Date(value);
    return isNaN(date.getTime())
      ? '—'
      : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function formatBytes(value) {
    var bytes = Number(value);
    if (!isFinite(bytes) || bytes <= 0) return '0 KB';
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function showToast(message) {
    var toast = $('toast');
    toast.textContent = message;
    toast.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toast.classList.remove('show'); }, 3200);
  }

  function setMessage(id, message, isError) {
    var element = $(id);
    element.textContent = message || '';
    element.classList.toggle('error', Boolean(isError));
  }

  function showDashboard(staff) {
    $('loginPanel').hidden = true;
    $('dashboardPanel').hidden = false;
    $('staffIdentity').textContent = staff.role === 'principal' ? 'Principal' : 'Admissions staff';
    $('staffIdentity').hidden = false;
    $('logoutButton').hidden = false;
    loadApplications();
    loadStudents();
  }

  function showLogin() {
    $('loginPanel').hidden = false;
    $('dashboardPanel').hidden = true;
    $('staffIdentity').hidden = true;
    $('logoutButton').hidden = true;
    students = [];
    var sr = $('studentRows');
    if (sr) sr.innerHTML = '';
    setMessage('studentsMessage', '', false);
  }

  async function checkStaffAccess(user) {
    var result = await client.from('admissions_staff')
      .select('role, is_active')
      .eq('user_id', user.id)
      .maybeSingle();
    if (result.error) throw result.error;
    if (!result.data || !result.data.is_active) {
      throw new Error('This account is not authorized for the admissions dashboard.');
    }
    return result.data;
  }

  async function restoreSession() {
    if (!client) {
      setMessage('loginError', 'Admissions portal configuration is missing.', true);
      return;
    }
    var result = await client.auth.getSession();
    if (result.error) {
      setMessage('loginError', 'Could not restore the staff session. Please sign in again.', true);
      return;
    }
    if (!result.data.session) return;
    try {
      var staff = await checkStaffAccess(result.data.session.user);
      showDashboard(staff);
    } catch (error) {
      console.error('Could not verify admissions staff session', error);
      await client.auth.signOut();
      setMessage('loginError', error.message || 'This account is not authorized.', true);
    }
  }

  async function signIn(event) {
    event.preventDefault();
    if (!client) {
      setMessage('loginError', 'Admissions portal configuration is missing.', true);
      return;
    }
    var button = $('loginButton');
    button.disabled = true;
    setMessage('loginError', '', false);
    try {
      var result = await client.auth.signInWithPassword({
        email: $('staffEmail').value.trim(),
        password: $('staffPassword').value
      });
      if (result.error) throw result.error;
      var staff = await checkStaffAccess(result.data.user);
      $('staffPassword').value = '';
      showDashboard(staff);
    } catch (error) {
      console.error('Admissions staff sign-in failed', error);
      if (client) await client.auth.signOut();
      setMessage('loginError', error.message === 'Invalid login credentials'
        ? 'The email or password is incorrect.'
        : error.message || 'Sign-in could not be completed.', true);
    } finally {
      button.disabled = false;
    }
  }

  async function signOut() {
    if (!client) return;
    var result = await client.auth.signOut();
    if (result.error) {
      console.error('Admissions staff sign-out failed', result.error);
      showToast('Could not securely end the session. Please try again.');
      return;
    }
    showLogin();
    applications = [];
  }

  function filteredApplications() {
    var query = $('searchInput').value.trim().toLowerCase();
    var status = $('statusFilter').value;
    return applications.filter(function (application) {
      var statusMatches = status === 'all' || application.status === status;
      var queryMatches = !query || [
        application.applicant_name,
        application.programme_choice,
        application.id
      ].some(function (value) {
        return String(value || '').toLowerCase().indexOf(query) !== -1;
      });
      return statusMatches && queryMatches;
    });
  }

  function renderApplications() {
    var rows = $('applicationRows');
    var filtered = filteredApplications();
    if (!filtered.length) {
      rows.innerHTML = '<tr><td colspan="5">No applications match this view.</td></tr>';
      return;
    }
    rows.innerHTML = filtered.map(function (application) {
      return '<tr>' +
        '<td>' + escapeHtml(application.applicant_name) + '</td>' +
        '<td>' + escapeHtml(application.programme_choice) + '</td>' +
        '<td>' + escapeHtml(displayDate(application.submitted_at)) + '</td>' +
        '<td><span class="status status-' + escapeHtml(application.status) + '">' +
          escapeHtml(application.status.replace('_', ' ')) + '</span></td>' +
        '<td><button class="row-action" type="button" data-open-application="' +
          escapeHtml(application.id) + '">Review</button></td>' +
        '</tr>';
    }).join('');
    rows.querySelectorAll('[data-open-application]').forEach(function (button) {
      button.addEventListener('click', function () {
        openApplication(button.getAttribute('data-open-application'));
      });
    });
  }

  async function loadApplications() {
    setMessage('dashboardMessage', 'Loading applications…', false);
    var result = await client.from('admission_applications')
      .select('id, applicant_name, date_of_birth, gender, applicant_phone, applicant_email, home_address, guardian_name, guardian_phone, guardian_email, previous_school, programme_choice, academic_results, source, status, admission_year, student_id, student_user_id, enrolled_at, submitted_at, decision_notes')
      .order('submitted_at', { ascending: false })
      .limit(250);
    if (result.error) {
      console.error('Could not load admissions applications', result.error);
      applications = [];
      setMessage('dashboardMessage', 'Applications could not be loaded. Check the admissions migration and staff access.', true);
      renderApplications();
      return;
    }
    applications = result.data || [];
    setMessage('dashboardMessage', applications.length
      ? applications.length + ' application' + (applications.length === 1 ? '' : 's')
      : 'No applications have been recorded yet.', false);
    renderApplications();
  }

  function filteredStudents() {
    var query = ($('studentSearchInput') && $('studentSearchInput').value || '').trim().toLowerCase();
    var sortMode = $('studentDepartmentSort') ? $('studentDepartmentSort').value : 'programme_asc';
    var list = students.slice();
    if (query) {
      list = list.filter(function (s) {
        return [s.full_name, s.student_id, s.programme, s.current_level, s.form].some(function (value) {
          return String(value || '').toLowerCase().indexOf(query) !== -1;
        });
      });
    }
    list.sort(function (a, b) {
      var pa = String(a.programme || '').toLowerCase();
      var pb = String(b.programme || '').toLowerCase();
      var na = String(a.full_name || '').toLowerCase();
      var nb = String(b.full_name || '').toLowerCase();
      var ia = String(a.student_id || '').toLowerCase();
      var ib = String(b.student_id || '').toLowerCase();
      if (sortMode === 'programme_desc') return pb.localeCompare(pa) || na.localeCompare(nb);
      if (sortMode === 'name_asc') return na.localeCompare(nb) || pa.localeCompare(pb);
      if (sortMode === 'name_desc') return nb.localeCompare(na) || pb.localeCompare(pa);
      if (sortMode === 'student_id_asc') return ia.localeCompare(ib);
      if (sortMode === 'student_id_desc') return ib.localeCompare(ia);
      return pa.localeCompare(pb) || na.localeCompare(nb);
    });
    return list;
  }

  function renderStudents() {
    var rows = $('studentRows');
    if (!rows) return;
    var filtered = filteredStudents();
    if (!filtered.length) {
      rows.innerHTML = '<tr><td colspan="6">No students match this view.</td></tr>';
      return;
    }
    rows.innerHTML = filtered.map(function (s) {
      var levelForm = [s.current_level, s.form].filter(Boolean).join(' · ') || '—';
      var contact = [s.student_phone, s.guardian_phone].filter(Boolean).join('<br>') || '—';
      var initials = String(s.full_name || 'ST').split(' ').map(function (p) { return p[0]; }).join('').slice(0, 2).toUpperCase() || 'ST';
      return '<tr>' +
        '<td><div class="student-cell"><span class="student-avatar" aria-hidden="true">' + escapeHtml(initials) + '</span><div class="student-cell-text"><strong class="student-name">' + escapeHtml(s.full_name || '—') + '</strong><span class="student-meta">Admitted ' + escapeHtml(displayDate(s.admission_date || s.created_at)) + '</span></div></div></td>' +
        '<td><span class="student-id-chip">' + escapeHtml(s.student_id || '—') + '</span></td>' +
        '<td><span class="dept-badge">' + escapeHtml(s.programme || 'Unassigned') + '</span></td>' +
        '<td>' + escapeHtml(levelForm) + '</td>' +
        '<td class="student-contact-cell">' + contact + '</td>' +
        '<td class="col-actions"><button class="btn-danger" type="button" data-deregister-student="' + escapeHtml(s.user_id) + '" data-student-name="' + escapeHtml(s.full_name || s.student_id || 'this student') + '">Remove student</button></td>' +
        '</tr>';
    }).join('');
    rows.querySelectorAll('[data-deregister-student]').forEach(function (button) {
      button.addEventListener('click', function () {
        deregisterStudent(button.getAttribute('data-deregister-student'), button.getAttribute('data-student-name') || 'this student');
      });
    });
  }

  async function loadStudents() {
    setMessage('studentsMessage', 'Loading students…', false);
    try {
      var result = await invokeStaffAction('list_students', {});
      students = (result && result.students) || [];
      setMessage('studentsMessage', students.length
        ? students.length + ' enrolled student' + (students.length === 1 ? '' : 's')
        : 'No enrolled students yet.', false);
      renderStudents();
    } catch (error) {
      console.error('Could not load students', error);
      students = [];
      setMessage('studentsMessage', error.message || 'Students could not be loaded.', true);
      renderStudents();
    }
  }

  async function deregisterStudent(userId, studentName) {
    if (!userId) return;
    var confirmed = window.confirm(
      'Remove student: ' + studentName + '?\n\n' +
      'This will permanently remove their account and all their portal data (profile, grades, timetable, fees, assignments, etc.). They will no longer be able to sign in. This cannot be undone.'
    );
    if (!confirmed) return;
    try {
      await invokeStaffAction('deregister_student', { user_id: userId });
      showToast('Student removed.');
      await loadStudents();
    } catch (error) {
      console.error('Could not deregister student', error);
      showToast(error.message || 'Student could not be removed.');
    }
  }

  function detailItem(label, value) {
    return '<div class="detail-item"><small>' + escapeHtml(label) +
      '</small><div>' + escapeHtml(value || '—') + '</div></div>';
  }

  async function openApplication(id) {
    var application = applications.find(function (item) { return item.id === id; });
    if (!application) return;
    activeApplication = application;

    var responses = await Promise.all([
      client.from('admission_status_events')
        .select('previous_status, new_status, note, created_at')
        .eq('application_id', id)
        .order('created_at', { ascending: false }),
      client.from('admission_application_documents')
        .select('id, original_filename, content_type, size_bytes, uploaded_at')
        .eq('application_id', id)
        .order('uploaded_at', { ascending: true })
    ]);
    var historyResult = responses[0];
    var documentsResult = responses[1];
    if (historyResult.error) {
      console.error('Could not load application history', historyResult.error);
      showToast('Application history could not be loaded.');
      return;
    }
    if (documentsResult.error) {
      console.error('Could not load application documents', documentsResult.error);
    }
    var documents = documentsResult.error ? [] : (documentsResult.data || []);
    var results = application.academic_results && application.academic_results.notes
      ? application.academic_results.notes
      : JSON.stringify(application.academic_results || {});
    $('applicationDetails').innerHTML =
      '<div class="eyebrow">Application review</div>' +
      '<h2>' + escapeHtml(application.applicant_name) + '</h2>' +
      '<p class="muted">Reference: ' + escapeHtml(application.id) + '</p>' +
      '<div class="detail-grid">' +
        detailItem('Date of birth', displayDate(application.date_of_birth)) +
        detailItem('Gender', application.gender) +
        detailItem('Applicant phone', application.applicant_phone) +
        detailItem('Applicant email', application.applicant_email) +
        detailItem('Home town / address', application.home_address) +
        detailItem('Parent / guardian', application.guardian_name) +
        detailItem('Guardian phone', application.guardian_phone) +
        detailItem('Guardian email', application.guardian_email) +
        detailItem('Previous school', application.previous_school) +
        detailItem('Programme applied for', application.programme_choice) +
        detailItem('Academic results', results) +
        detailItem('Application source', application.source === 'public' ? 'Online applicant' : 'Recorded by staff') +
        detailItem('Current status', application.status.replace('_', ' ')) +
        detailItem('Admission year', application.admission_year) +
        detailItem('Student ID', application.student_id) +
      '</div>' +
      (application.status === 'accepted' && !application.student_user_id
        ? '<div class="id-assignment"><label for="admissionYear">Admission year</label>' +
          '<input id="admissionYear" type="number" min="2000" max="9999" step="1" value="' +
          escapeHtml(application.admission_year || '') + '" required>' +
          '<p class="muted">Enrollment generates the ATI-YYYY-NNNN Student ID, creates the student login, and shows the password once. The student can change it later.</p>' +
          '<button id="enrollStudentButton" class="button button-primary" type="button">Enroll student &amp; create login</button></div>'
        : '') +
      '<h3>Supporting documents</h3>' +
      '<div class="document-list">' +
        (documents.length
          ? documents.map(function (document) {
            return '<div class="document-row">' +
              '<div><strong>' + escapeHtml(document.original_filename) + '</strong>' +
              '<small>' + escapeHtml(displayDate(document.uploaded_at)) + ' · ' +
                escapeHtml(formatBytes(document.size_bytes)) + '</small></div>' +
              '<button class="button button-outline" type="button" data-open-document="' +
                escapeHtml(document.id) + '">Open</button></div>';
          }).join('')
          : '<p class="muted">No documents were uploaded with this application.</p>') +
      '</div>' +
      '<label class="review-note">Decision / review note<textarea id="decisionNote" rows="3" maxlength="2000">' +
        escapeHtml(application.decision_notes || '') + '</textarea></label>' +
      '<div class="review-actions">' +
        statusButton(application, 'under_review', 'Mark under review') +
        statusButton(application, 'accepted', 'Accept') +
        statusButton(application, 'rejected', 'Reject') +
      '</div>' +
      '<h3>Decision history</h3>' +
      '<div id="historyList">' + renderHistory(historyResult.data || []) + '</div>';
    $('applicationDialog').showModal();
    $('applicationDetails').querySelectorAll('[data-set-status]').forEach(function (button) {
      button.addEventListener('click', function () {
        updateStatus(button.getAttribute('data-set-status'));
      });
    });
    $('applicationDetails').querySelectorAll('[data-open-document]').forEach(function (button) {
      button.addEventListener('click', function () {
        openDocument(button.getAttribute('data-open-document'));
      });
    });
    var enrollButton = $('enrollStudentButton');
    if (enrollButton) enrollButton.addEventListener('click', enrollStudent);
  }

  async function openDocument(documentId) {
    try {
      var result = await invokeStaffAction('get_document_url', { document_id: documentId });
      if (result && result.url) {
        window.open(result.url, '_blank', 'noopener');
      } else {
        showToast('The document link could not be created.');
      }
    } catch (error) {
      console.error('Could not open application document', error);
      showToast(error.message || 'The document could not be opened.');
    }
  }

  function statusButton(application, status, label) {
    var allowedTransitions = {
      submitted: ['under_review', 'rejected'],
      under_review: ['accepted', 'rejected'],
      accepted: ['under_review'],
      rejected: ['under_review'],
      enrolled: []
    };
    if (!(allowedTransitions[application.status] || []).includes(status)) return '';
    return '<button class="button ' + (status === 'rejected' ? 'button-outline' : 'button-primary') +
      '" type="button" data-set-status="' + status + '">' + label + '</button>';
  }

  function renderHistory(events) {
    if (!events.length) return '<p class="muted">No review history recorded.</p>';
    return events.map(function (event) {
      var transition = event.previous_status
        ? event.previous_status.replace('_', ' ') + ' → ' + event.new_status.replace('_', ' ')
        : event.new_status.replace('_', ' ');
      return '<div class="detail-item"><small>' + escapeHtml(displayDate(event.created_at)) +
        '</small><div><strong>' + escapeHtml(transition) + '</strong>' +
        (event.note ? '<br>' + escapeHtml(event.note) : '') + '</div></div>';
    }).join('');
  }

  async function invokeStaffAction(action, payload) {
    var result = await client.functions.invoke('admissions-admin', {
      body: Object.assign({ action: action }, payload)
    });
    if (result.error) {
      var detail = result.data && result.data.error;
      if (!detail && result.error.context && typeof result.error.context.json === 'function') {
        try {
          var errorBody = await result.error.context.json();
          detail = errorBody && errorBody.error;
        } catch (parseError) {
          detail = '';
        }
      }
      throw new Error(detail || result.error.message || 'The admissions action failed.');
    }
    if (result.data && result.data.error) throw new Error(result.data.error);
    return result.data;
  }

  async function updateStatus(status) {
    if (!activeApplication) return;
    var buttons = $('applicationDetails').querySelectorAll('[data-set-status]');
    buttons.forEach(function (button) { button.disabled = true; });
    try {
      await invokeStaffAction('set_status', {
        application_id: activeApplication.id,
        status: status,
        note: $('decisionNote').value.trim()
      });
      $('applicationDialog').close();
      await loadApplications();
      showToast('Application status updated.');
    } catch (error) {
      console.error('Could not update application status', error);
      showToast(error.message || 'Application status could not be updated.');
      buttons.forEach(function (button) { button.disabled = false; });
    }
  }

  async function enrollStudent() {
    if (!activeApplication) return;
    var yearInput = $('admissionYear');
    var admissionYear = Number(yearInput.value);
    if (!Number.isInteger(admissionYear) || admissionYear < 2000 || admissionYear > 9999) {
      yearInput.focus();
      showToast('Enter the admission year to enroll the student.');
      return;
    }
    var button = $('enrollStudentButton');
    button.disabled = true;
    try {
      var result = await invokeStaffAction('enroll_student', {
        application_id: activeApplication.id,
        admission_year: admissionYear
      });
      $('applicationDialog').close();
      await loadApplications();
      $('credentialStudentId').value = result.student_id;
      $('credentialTemporaryPassword').value = result.temporary_password;
      $('enrollmentCredentialsDialog').showModal();
    } catch (error) {
      console.error('Could not enroll student', error);
      showToast(error.message || 'Student enrollment could not be completed.');
      button.disabled = false;
    }
  }

  async function copyCredentials() {
    var text = 'Student ID: ' + $('credentialStudentId').value +
      '\nTemporary password: ' + $('credentialTemporaryPassword').value;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Credentials copied. Share them with the student privately.');
    } catch (error) {
      console.error('Could not copy student credentials', error);
      showToast('Copy failed. Select and copy the credentials manually.');
    }
  }

  function setAdminView(viewId) {
    var views = document.querySelectorAll('[data-admin-view]');
    views.forEach(function (v) {
      v.hidden = v.getAttribute('data-admin-view') !== viewId;
    });
    var links = document.querySelectorAll('[data-admin-nav]');
    links.forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-admin-nav') === viewId);
    });
    var title = $('adminViewTitle');
    var desc = $('adminViewDesc');
    if (viewId === 'students') {
      if (title) title.textContent = 'Students';
      if (desc) desc.textContent = 'Manage enrolled student accounts. Use “Remove student” to deregister anyone who should no longer have portal access.';
    } else if (viewId === 'applications') {
      if (title) title.textContent = 'Applications';
      if (desc) desc.textContent = 'Review submitted applications, update status, and enroll accepted applicants.';
    } else if (viewId === 'new-application') {
      if (title) title.textContent = 'New application';
      if (desc) desc.textContent = 'Record an application received by admissions staff.';
      var first = document.querySelector('#adminViewNewApplication input[name="applicant_name"]');
      if (first) setTimeout(function () { try { first.focus(); } catch (e) {} }, 50);
    }
  }

  async function createApplication(event) {
    event.preventDefault();
    var form = event.currentTarget;
    var button = $('saveApplicationButton');
    var values = new FormData(form);
    var application = {};
    values.forEach(function (value, key) { application[key] = String(value).trim(); });
    button.disabled = true;
    setMessage('applicationError', '', false);
    try {
      await invokeStaffAction('create_application', { application: application });
      form.reset();
      await loadApplications();
      setAdminView('applications');
      showToast('Application recorded.');
    } catch (error) {
      console.error('Could not record admissions application', error);
      setMessage('applicationError', error.message || 'The application could not be saved.', true);
    } finally {
      button.disabled = false;
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('loginForm').addEventListener('submit', signIn);
    $('logoutButton').addEventListener('click', signOut);
    $('applicationForm').addEventListener('submit', createApplication);
    var searchInput = $('searchInput');
    if (searchInput) searchInput.addEventListener('input', renderApplications);
    var statusFilter = $('statusFilter');
    if (statusFilter) statusFilter.addEventListener('change', renderApplications);
    var refreshButton = $('refreshButton');
    if (refreshButton) refreshButton.addEventListener('click', loadApplications);
    var studentSearchInput = $('studentSearchInput');
    if (studentSearchInput) studentSearchInput.addEventListener('input', renderStudents);
    var studentDepartmentSort = $('studentDepartmentSort');
    if (studentDepartmentSort) studentDepartmentSort.addEventListener('change', renderStudents);
    var refreshStudentsButton = $('refreshStudentsButton');
    if (refreshStudentsButton) refreshStudentsButton.addEventListener('click', loadStudents);
    document.querySelectorAll('[data-admin-nav]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setAdminView(btn.getAttribute('data-admin-nav'));
      });
    });
    $('copyStudentCredentialsButton').addEventListener('click', copyCredentials);
    $('enrollmentCredentialsDialog').addEventListener('close', function () {
      $('credentialStudentId').value = '';
      $('credentialTemporaryPassword').value = '';
    });
    setAdminView('students');
    restoreSession();
  });
})();
