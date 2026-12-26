(function (window) {
  'use strict';

  var config = window.ATI_SUPABASE_CONFIG || {};
  var sdk = window.supabase;
  var studentEmailDomain = String(config.studentEmailDomain || 'students.anlo.invalid')
    .replace(/^@+/, '').toLowerCase();
  var isConfigured = Boolean(
    sdk &&
    config.url &&
    config.publishableKey &&
    config.url.indexOf('YOUR_') === -1 &&
    config.publishableKey.indexOf('YOUR_') === -1
  );
  var client = isConfigured
    ? sdk.createClient(config.url, config.publishableKey)
    : null;

  function asDateLabel(value) {
    if (!value) return 'Date to be confirmed';
    var date = new Date(value);
    return isNaN(date.getTime())
      ? 'Date to be confirmed'
      : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function authEmail(studentId) {
    return String(studentId).trim().toLowerCase() + '@' + studentEmailDomain;
  }

  function requiresTemporaryPasswordChange(user) {
    return false;
  }

  async function loadStudentData(user) {
    var requests = await Promise.all([
      client.from('student_profiles').select('*').eq('user_id', user.id).single(),
      client.from('academic_semesters').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
      client.from('student_grades').select('*').eq('user_id', user.id).eq('is_published', true),
      client.from('timetable_entries').select('*').eq('user_id', user.id).order('weekday').order('period'),
      client.from('attendance_records').select('*').eq('user_id', user.id).order('week_number', { ascending: false }),
      client.from('fee_items').select('*').eq('user_id', user.id).order('created_at'),
      client.from('fee_payments').select('*').eq('user_id', user.id).eq('status', 'confirmed').order('paid_at', { ascending: false }),
      client.from('announcements').select('*').order('published_at', { ascending: false }),
      client.from('announcement_reads').select('announcement_id').eq('user_id', user.id),
      client.from('student_assignments').select('*').eq('user_id', user.id).order('due_at'),
      client.from('student_preferences').select('*').eq('user_id', user.id).maybeSingle(),
      client.rpc('get_my_subjects_and_teachers')
    ]);

    requests.forEach(function (result, index) {
      if (result.error && index !== 11) throw result.error;
    });

    var profile = requests[0].data;
    if (!profile) throw new Error('This account is not active or no student profile is linked. Contact the school.');

    var semesters = requests[1].data || [];
    var grades = requests[2].data || [];
    var timetableRows = requests[3].data || [];
    var attendanceRows = requests[4].data || [];
    var feeRows = requests[5].data || [];
    var payments = requests[6].data || [];
    var announcements = requests[7].data || [];
    var readIds = new Set((requests[8].data || []).map(function (row) {
      return row.announcement_id;
    }));
    var assignments = requests[9].data || [];
    var preferences = requests[10].data || {};
    var subjectRows = (!requests[11].error && Array.isArray(requests[11].data)) ? requests[11].data : [];
    // Prefer the marked current semester; if none is marked, use the semester with the
    // most recently published grades so published results are never hidden.
    var latestPublishedBySemester = {};
    grades.forEach(function (grade) {
      var stamp = String(grade.published_at || grade.updated_at || '');
      if (!latestPublishedBySemester[grade.semester_id] || stamp > latestPublishedBySemester[grade.semester_id]) {
        latestPublishedBySemester[grade.semester_id] = stamp;
      }
    });
    var gradedSemesters = semesters.filter(function (semester) { return latestPublishedBySemester[semester.id]; })
      .sort(function (a, b) { return String(latestPublishedBySemester[b.id]).localeCompare(String(latestPublishedBySemester[a.id])); });
    var currentSemester = semesters.find(function (semester) { return semester.is_current; }) || gradedSemesters[0] || semesters[0] || null;

    function mapGrade(row) {
      return {
        subject: row.subject,
        score: row.score === null ? null : Number(row.score),
        ca: row.assessment_score === null ? null : Number(row.assessment_score),
        caMax: Number(row.assessment_max),
        exam: row.examination_score === null ? null : Number(row.examination_score),
        examMax: Number(row.examination_max),
        grade: row.grade_code || (row.is_published ? '' : 'Pending'),
        classAvg: row.class_average === null ? null : Number(row.class_average),
        teacher: row.teacher_name || '',
        comment: row.teacher_comment || ''
      };
    }

    function gradesForSemester(semesterId) {
      return grades.filter(function (grade) { return grade.semester_id === semesterId; });
    }

    var currentSemesterGrades = currentSemester ? gradesForSemester(currentSemester.id) : [];
    var currentScores = currentSemesterGrades.filter(function (grade) { return grade.score !== null; });
    var average = currentScores.length
      ? currentScores.reduce(function (sum, grade) { return sum + Number(grade.score); }, 0) / currentScores.length
      : null;
    var officialAverage = currentSemester && currentSemester.average !== null
      ? Number(currentSemester.average)
      : average;
    var currentAttendance = attendanceRows.filter(function (row) {
      return currentSemester && row.semester_id === currentSemester.id;
    });
    var totalSessions = currentAttendance.reduce(function (sum, row) {
      return sum + Number(row.present) + Number(row.absent);
    }, 0);
    var presentSessions = currentAttendance.reduce(function (sum, row) {
      return sum + Number(row.present);
    }, 0);
    var weeklyAttendance = {};
    currentAttendance.forEach(function (row) {
      var week = weeklyAttendance[row.week_number] || (weeklyAttendance[row.week_number] = []);
      week.push({
        subject: row.subject,
        present: Number(row.present),
        absent: Number(row.absent),
        total: Number(row.present) + Number(row.absent)
      });
    });

    var timetable = { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [] };
    var dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    timetableRows.forEach(function (row) {
      var day = dayNames[Number(row.weekday) - 1];
      if (!day) return;
      timetable[day].push({
        time: String(row.starts_at).slice(0, 5) + '–' + String(row.ends_at).slice(0, 5),
        subject: row.subject,
        teacher: row.teacher_name || '',
        type: row.entry_type === 'break' ? 'break' : row.entry_type === 'closing' ? 'close' : ''
      });
    });

    return {
      version: 9,
      session: { loggedIn: true, role: 'student' },
      settings: {
        theme: preferences.theme === 'dark' ? 'dark' : 'light',
        notifications: Object.assign(
          { fees: true, exams: true, announcements: true, assignments: true },
          preferences.notifications || {}
        )
      },
      profile: {
        name: profile.full_name,
        initials: profile.initials || '',
        id: profile.student_id,
        studentId: profile.student_id,
        admissionDate: asDateLabel(profile.admission_date),
        course: profile.programme || '',
        programme: profile.programme || '',
        currentLevel: profile.current_level || '',
        level: profile.current_level || '',
        gender: profile.gender || '',
        hometown: profile.hometown || '',
        yearOfCompletion: profile.year_of_completion || '',
        dateOfBirth: asDateLabel(profile.date_of_birth),
        dob: asDateLabel(profile.date_of_birth),
        studentPhone: profile.student_phone || '',
        phone: profile.student_phone || '',
        guardian: profile.guardian_name || '',
        guardianPhone: profile.guardian_phone || '',
        email: profile.contact_email || '',
        house: profile.house || '',
        form: profile.form || profile.current_level || '',
        avatar: profile.avatar_url || null
      },
      semester: {
        name: currentSemester ? currentSemester.name : 'Current semester',
        week: currentSemester ? Number(currentSemester.week) : 0,
        totalWeeks: currentSemester ? Number(currentSemester.total_weeks) : 0,
        average: officialAverage,
        nextExamDate: currentSemester && currentSemester.next_exam_date || ''
      },
      stats: {
        average: officialAverage === null ? 0 : Number(officialAverage.toFixed(1)),
        attendance: totalSessions ? Math.round((presentSessions / totalSessions) * 100) : 0,
        rank: profile.class_rank || 0,
        classSize: profile.class_size || 0
      },
      fees: {
        items: feeRows.filter(function (row) {
          return !currentSemester || !row.semester_id || row.semester_id === currentSemester.id;
        }).map(function (row) {
          return {
            id: row.id,
            desc: row.description,
            amount: Number(row.amount),
            paid: Number(row.amount_paid),
            note: row.note || ''
          };
        }),
        payments: payments.map(function (row) {
          return {
            id: row.receipt_number,
            date: asDateLabel(row.paid_at),
            method: row.payment_method,
            amount: Number(row.amount)
          };
        })
      },
      grades: currentSemesterGrades.map(mapGrade),
      semesterHistory: semesters.filter(function (semester) {
        return !currentSemester || semester.id !== currentSemester.id;
      }).map(function (semester) {
        var semesterGrades = gradesForSemester(semester.id).map(mapGrade).filter(function (grade) {
          return grade.score !== null;
        });
        var semesterAverage = semester.average === null
          ? (semesterGrades.length ? semesterGrades.reduce(function (sum, grade) {
            return sum + grade.score;
          }, 0) / semesterGrades.length : 0)
          : Number(semester.average);
        return {
          semester: semester.name,
          average: semesterAverage,
          aggregate: semester.aggregate || 0,
          subjects: semesterGrades.map(function (grade) {
            return { subject: grade.subject, score: grade.score };
          })
        };
      }),
      timetable: timetable,
      subjects: subjectRows.map(function (row) {
        return {
          className: row.class_name || profile.form || '',
          subject: row.subject || '',
          semesterName: row.semester_name || '',
          teacherName: row.teacher_name || 'Teacher not assigned',
          teacherEmail: row.teacher_email || '',
          department: row.department || profile.department || '',
          academicYear: row.academic_year || ''
        };
      }),
      attendance: Object.keys(weeklyAttendance).sort(function (a, b) {
        return Number(b) - Number(a);
      }).map(function (week) {
        return { weekNum: Number(week), rows: weeklyAttendance[week] };
      }),
      announcements: announcements.map(function (row) {
        return {
          id: row.id,
          tag: row.category,
          tagClass: '',
          when: asDateLabel(row.published_at),
          source: row.source || 'School Office',
          title: row.title,
          body: row.body,
          full: [row.body],
          read: readIds.has(row.id)
        };
      }),
      assignments: assignments.map(function (row) {
        return {
          id: row.id,
          subject: row.subject,
          title: row.title,
          due: row.due_at ? asDateLabel(row.due_at) : 'To be confirmed',
          status: row.status
        };
      })
    };
  }

  async function signIn(studentId, password) {
    if (!client) throw new Error('The student portal backend has not been configured.');
    var normalizedId = String(studentId || '').trim().toUpperCase();
    if (!/^[A-Z0-9-]{3,30}$/.test(normalizedId)) {
      throw new Error('Enter a valid Student ID.');
    }
    var result = await client.auth.signInWithPassword({
      email: authEmail(normalizedId),
      password: password
    });
    if (result.error) throw new Error('The Student ID or password is incorrect.');
    if (requiresTemporaryPasswordChange(result.data.user)) {
      return { requiresPasswordChange: true };
    }
    try {
      return await loadStudentData(result.data.user);
    } catch (error) {
      await client.auth.signOut();
      throw error;
    }
  }

  async function restoreSession() {
    if (!client) return null;
    var result = await client.auth.getSession();
    if (result.error) throw result.error;
    if (!result.data.session) return null;
    if (requiresTemporaryPasswordChange(result.data.session.user)) {
      return { requiresPasswordChange: true };
    }
    return loadStudentData(result.data.session.user);
  }

  async function changePassword(password) {
    if (!client) throw new Error('The student portal backend has not been configured.');
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      throw new Error('Choose a password with at least 8 characters.');
    }
    var sessionResult = await client.auth.getSession();
    if (sessionResult.error) throw sessionResult.error;
    if (!sessionResult.data.session) {
      throw new Error('Your session has expired. Please sign in again.');
    }
    var result = await client.functions.invoke('admissions-admin', {
      body: { action: 'change_temporary_password', password: password }
    });
    if (result.error) {
      var detail = result.data && result.data.error;
      throw new Error(detail || result.error.message || 'The password could not be changed.');
    }
    if (!result.data || result.data.password_changed !== true) {
      throw new Error('The password could not be changed. Please try again.');
    }
  }

  async function signOut() {
    if (!client) return;
    var result = await client.auth.signOut();
    if (result.error) throw result.error;
  }

  async function savePreferences(settings) {
    if (!client) throw new Error('The student portal backend has not been configured.');
    var sessionResult = await client.auth.getSession();
    if (sessionResult.error) throw sessionResult.error;
    var user = sessionResult.data.session && sessionResult.data.session.user;
    if (!user) throw new Error('Your session has expired. Please sign in again.');
    var result = await client.from('student_preferences').upsert({
      user_id: user.id,
      theme: settings.theme === 'dark' ? 'dark' : 'light',
      notifications: settings.notifications
    });
    if (result.error) throw result.error;
  }

  async function updateContactDetails(profile) {
    if (!client) throw new Error('The student portal backend has not been configured.');
    var sessionResult = await client.auth.getSession();
    if (sessionResult.error) throw sessionResult.error;
    var user = sessionResult.data.session && sessionResult.data.session.user;
    if (!user) throw new Error('Your session has expired. Please sign in again.');
    var payload = {
      student_phone: profile.studentPhone,
      guardian_phone: profile.guardianPhone
    };
    if (Object.prototype.hasOwnProperty.call(profile, 'avatarUrl')) payload.avatar_url = profile.avatarUrl;
    var result = await client.from('student_profiles').update(payload).eq('user_id', user.id);
    if (result.error) throw result.error;
  }

  async function uploadAvatar(file) {
    if (!client) throw new Error('The student portal backend has not been configured.');
    var sessionResult = await client.auth.getSession();
    if (sessionResult.error) throw sessionResult.error;
    var user = sessionResult.data.session && sessionResult.data.session.user;
    if (!user) throw new Error('Your session has expired. Please sign in again.');
    if (!file || !file.type || !/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      throw new Error('Choose a JPG, PNG, or WebP image.');
    }
    if (file.size > 2 * 1024 * 1024) {
      throw new Error('Image must be 2 MB or smaller.');
    }
    var ext = file.type === 'image/png' ? 'png' : (file.type === 'image/webp' ? 'webp' : 'jpg');
    var path = user.id + '/' + Date.now() + '.' + ext;
    var up = await client.storage.from('avatars').upload(path, file, { upsert: true, contentType: file.type });
    if (up.error) throw up.error;
    var pub = client.storage.from('avatars').getPublicUrl(path);
    return { path: path, publicUrl: pub.data.publicUrl };
  }

  async function updateAvatarUrl(avatarUrl) {
    if (!client) throw new Error('The student portal backend has not been configured.');
    var sessionResult = await client.auth.getSession();
    if (sessionResult.error) throw sessionResult.error;
    var user = sessionResult.data.session && sessionResult.data.session.user;
    if (!user) throw new Error('Your session has expired. Please sign in again.');
    var result = await client.from('student_profiles').update({ avatar_url: avatarUrl }).eq('user_id', user.id);
    if (result.error) throw result.error;
  }

  async function markAnnouncementsRead(ids) {
    if (!client || !ids.length) return;
    var sessionResult = await client.auth.getSession();
    if (sessionResult.error) throw sessionResult.error;
    var user = sessionResult.data.session && sessionResult.data.session.user;
    if (!user) throw new Error('Your session has expired. Please sign in again.');
    var rows = ids.map(function (id) {
      return { user_id: user.id, announcement_id: id };
    });
    var result = await client.from('announcement_reads').upsert(rows);
    if (result.error) throw result.error;
  }

  window.ATI_PORTAL_BACKEND = {
    isConfigured: function () { return Boolean(client); },
    signIn: signIn,
    changePassword: changePassword,
    changeTemporaryPassword: changePassword,
    restoreSession: restoreSession,
    signOut: signOut,
    savePreferences: savePreferences,
    updateContactDetails: updateContactDetails,
    uploadAvatar: uploadAvatar,
    updateAvatarUrl: updateAvatarUrl,
    markAnnouncementsRead: markAnnouncementsRead
  };
})(window);
