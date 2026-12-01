const CONFIG = window.APP_CONFIG || {};

if (!CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_ANON_KEY) {
  throw new Error('Configure SUPABASE_URL e SUPABASE_ANON_KEY em js/config.js.');
}

const db = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: true }
});

let currentUser = null;
let subjects = [];
let enrollments = [];
let alertTimer = null;

const $ = (id) => document.getElementById(id);
const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;'
})[c]);

function showAlert(message, type = 'success') {
  $('alertArea').innerHTML = `<div class="alert alert-${type} alert-dismissible fade show" role="alert">${escapeHtml(message)}<button class="btn-close" data-bs-dismiss="alert"></button></div>`;
  clearTimeout(alertTimer);
  alertTimer = setTimeout(() => {
    const element = $('alertArea').querySelector('.alert');
    if (!element) return;
    window.bootstrap.Alert.getOrCreateInstance(element).close();
  }, 2000);
}

function roleLabel(role) {
  return ({ student:'Aluno', professor:'Professor', secretary:'Secretaria' })[role] || role;
}

function setBusy(button, busy, label = 'Aguarde...') {
  if (!button) return;
  if (busy) { button.dataset.originalText = button.textContent; button.disabled = true; button.textContent = label; }
  else { button.disabled = false; button.textContent = button.dataset.originalText || button.textContent; }
}

async function requireProfile(authUser) {
  const { data, error } = await db.from('profiles').select('id, name, role').eq('id', authUser.id).single();
  if (error) throw new Error('Conta autenticada, mas sem perfil em public.profiles. Cadastre o perfil no Supabase.');
  return { ...data, email: authUser.email };
}

async function loadCatalog() {
  const { data, error } = await db.rpc('get_subject_catalog');
  if (error) throw new Error(`Não foi possível carregar as disciplinas: ${error.message}. Execute database/02_api_functions.sql.`);
  subjects = data || [];
}

async function loadStudentData() {
  const { data, error } = await db.from('enrollments').select('id, student_id, subject_id, status, created_at').eq('student_id', currentUser.id).neq('status', 'cancelled');
  if (error) throw error;
  enrollments = data || [];
}

async function loadStaffEnrollments() {
  const { data, error } = await db.from('enrollments').select('id, subject_id, status, student:profiles!enrollments_student_id_fkey(id, name)').neq('status', 'cancelled');
  if (error) throw error;
  enrollments = data || [];
}

async function loadApplicationData() {
  await loadCatalog();
  if (currentUser.role === 'student') await loadStudentData();
  else await loadStaffEnrollments();
}

function showLogin() {
  currentUser = null; subjects = []; enrollments = [];
  $('loginView').classList.remove('d-none'); $('appView').classList.add('d-none');
  $('logoutBtn').classList.add('d-none'); $('userBadge').textContent = '';
}

function showApp() {
  $('loginView').classList.add('d-none'); $('appView').classList.remove('d-none'); $('logoutBtn').classList.remove('d-none');
  $('userBadge').textContent = `${currentUser.name} · ${roleLabel(currentUser.role)}`;
  $('welcomeTitle').textContent = `Olá, ${currentUser.name.split(' ')[0]}`;
  const descriptions = { student:'Escolha suas disciplinas e acompanhe sua matrícula.', professor:'Consulte os estudantes matriculados em suas turmas.', secretary:'Gerencie o currículo e acompanhe as ofertas do semestre.' };
  $('welcomeText').textContent = descriptions[currentUser.role] || '';
  ['student','professor','secretary'].forEach(role => $(`${role}Panel`).classList.toggle('d-none', role !== currentUser.role));
  render();
}

function render() {
  if (currentUser.role === 'student') renderStudent($('courseSearch').value);
  if (currentUser.role === 'professor') renderProfessor();
  if (currentUser.role === 'secretary') renderSecretary();
}

function renderStudent(filter = '') {
  const enrolledIds = new Set(enrollments.map(e => e.subject_id));
  const selected = subjects.filter(s => enrolledIds.has(s.id));
  $('requiredCount').textContent = `${selected.filter(s => s.type === 'required').length}/4`;
  $('optionalCount').textContent = `${selected.filter(s => s.type === 'optional').length}/2`;
  $('creditCount').textContent = selected.reduce((sum, subject) => sum + subject.credits, 0);
  const visible = subjects.filter(s => `${s.code} ${s.name}`.toLowerCase().includes(filter.toLowerCase()));
  $('courseList').innerHTML = visible.length ? visible.map(subject => {
    const selectedSubject = enrolledIds.has(subject.id); const full = Number(subject.enrolled_count) >= 60;
    return `<div class="course-item d-flex justify-content-between gap-3 align-items-center"><div><div class="d-flex gap-2 align-items-center"><strong>${escapeHtml(subject.name)}</strong><span class="badge text-bg-${subject.type === 'required' ? 'primary':'info'}">${subject.type === 'required' ? 'Obrigatória':'Optativa'}</span></div><div class="course-meta mt-1">${escapeHtml(subject.code)} · ${subject.credits} créditos · ${escapeHtml(subject.professor_name || 'A definir')} · ${subject.enrolled_count}/60 vagas</div></div><button class="btn btn-sm ${selectedSubject ? 'btn-outline-danger':'btn-outline-primary'}" onclick="toggleEnrollment('${subject.id}')" ${full && !selectedSubject ? 'disabled':''}>${selectedSubject ? 'Cancelar':'Matricular'}</button></div>`;
  }).join('') : '<div class="empty-state">Nenhuma disciplina encontrada.</div>';
  $('enrollmentList').innerHTML = selected.length ? selected.map(subject => {
    const enrollment = enrollments.find(item => item.subject_id === subject.id);
    const confirmed = enrollment?.status === 'confirmed';
    return `<div class="d-flex justify-content-between align-items-center border rounded-3 p-2"><div><div class="d-flex align-items-center gap-2"><strong class="small">${escapeHtml(subject.name)}</strong><span class="badge text-bg-${confirmed ? 'success':'warning'}">${confirmed ? 'Confirmada':'Pendente'}</span></div><div class="course-meta">${subject.credits} créditos</div></div><button class="btn btn-sm btn-link text-danger" onclick="toggleEnrollment('${subject.id}')">${confirmed ? 'Cancelar':'Remover'}</button></div>`;
  }).join('') : '<div class="empty-state">Nenhuma disciplina selecionada.</div>';

  const pendingCount = enrollments.filter(item => item.status === 'pending').length;
  $('confirmBtn').disabled = pendingCount === 0;
  $('confirmBtn').textContent = pendingCount > 0
    ? `Confirmar matrícula (${pendingCount} pendente${pendingCount > 1 ? 's':''})`
    : (enrollments.length ? 'Matrícula confirmada' : 'Selecione disciplinas para confirmar');
}

window.toggleEnrollment = async function(subjectId) {
  const existing = enrollments.find(e => e.subject_id === subjectId);
  try {
    if (existing) {
      const { error } = await db.rpc('cancel_enrollment', { requested_enrollment_id: existing.id });
      if (error?.code === 'PGRST202') {
        throw new Error('O cancelamento está indisponível. Execute database/02_api_functions.sql no SQL Editor do Supabase.');
      }
      if (error) throw error;
      showAlert(existing.status === 'confirmed' ? 'Matrícula cancelada e cobrança atualizada.' : 'Disciplina removida.', 'warning');
    } else {
      const { error } = await db.rpc('enroll_student', { requested_subject_id: subjectId });
      if (error) throw error;
      showAlert('Disciplina adicionada à matrícula.');
    }
    await Promise.all([loadCatalog(), loadStudentData()]); renderStudent($('courseSearch').value);
  } catch (error) { showAlert(error.message, 'danger'); }
};

function renderProfessor() {
  const ownSubjects = subjects.filter(subject => subject.professor_id === currentUser.id);
  $('professorClasses').innerHTML = ownSubjects.length ? ownSubjects.map((subject, index) => {
    const students = enrollments.filter(e => e.subject_id === subject.id && e.student);
    return `<div class="accordion-item"><h2 class="accordion-header"><button class="accordion-button ${index ? 'collapsed':''}" data-bs-toggle="collapse" data-bs-target="#class${index}">${escapeHtml(subject.code)} · ${escapeHtml(subject.name)} <span class="badge text-bg-primary ms-2">${students.length} alunos</span></button></h2><div id="class${index}" class="accordion-collapse collapse ${index ? '':'show'}"><div class="accordion-body"><ul class="list-group list-group-flush">${students.length ? students.map(e => `<li class="list-group-item">${escapeHtml(e.student.name)}</li>`).join('') : '<li class="list-group-item text-secondary">Nenhum aluno matriculado.</li>'}</ul></div></div></div>`;
  }).join('') : '<div class="empty-state">Nenhuma disciplina atribuída a este professor.</div>';
}

function subjectStatus(subject) {
  const count = Number(subject.enrolled_count);
  if (count < 3) return ['Cancelada','danger']; if (count >= 60) return ['Lotada','warning']; return ['Ativa','success'];
}

function renderSecretary() {
  $('offerTable').innerHTML = subjects.map(subject => { const [label, color] = subjectStatus(subject); return `<tr><td><strong>${escapeHtml(subject.code)}</strong><br><span class="small">${escapeHtml(subject.name)}</span></td><td>${subject.type === 'required' ? 'Obrigatória':'Optativa'}</td><td>${subject.enrolled_count}/60</td><td><span class="badge text-bg-${color}">${label}</span></td></tr>`; }).join('');
}

$('loginForm').addEventListener('submit', async event => {
  event.preventDefault(); const button = event.submitter; setBusy(button, true, 'Entrando...');
  try {
    const { data, error } = await db.auth.signInWithPassword({ email:$('email').value.trim(), password:$('password').value });
    if (error) throw error;
    currentUser = await requireProfile(data.user); await loadApplicationData(); showApp();
  } catch (error) { showAlert(error.message, 'danger'); } finally { setBusy(button, false); }
});

$('logoutBtn').addEventListener('click', async () => { await db.auth.signOut(); showLogin(); });
$('courseSearch').addEventListener('input', event => renderStudent(event.target.value));

$('confirmBtn').addEventListener('click', async event => {
  const pendingCount = enrollments.filter(item => item.status === 'pending').length;
  if (!pendingCount) return showAlert('Não há alterações pendentes para confirmar.', 'warning');
  setBusy(event.currentTarget, true, 'Confirmando...');
  try {
    const { error } = await db.rpc('confirm_semester_enrollment'); if (error) throw error;
    await Promise.all([loadCatalog(), loadStudentData()]);
    renderStudent($('courseSearch').value);
    showAlert(`Matrícula confirmada com ${enrollments.length} disciplina(s). A cobrança foi atualizada.`);
  } catch (error) { showAlert(error.message, 'danger'); } finally { setBusy(event.currentTarget, false); }
});

$('subjectForm').addEventListener('submit', async event => {
  event.preventDefault(); const button = event.submitter; setBusy(button, true, 'Cadastrando...');
  try {
    const { error } = await db.from('subjects').insert({ name:$('subjectName').value.trim(), code:$('subjectCode').value.trim().toUpperCase(), credits:Number($('subjectCredits').value), type:$('subjectType').value });
    if (error) throw error;
    event.target.reset(); await loadCatalog(); renderSecretary(); showAlert('Disciplina cadastrada.');
  } catch (error) { showAlert(error.message, 'danger'); } finally { setBusy(button, false); }
});

async function initializeApp() {
  try {
    const { data:{ session }, error } = await db.auth.getSession(); if (error) throw error;
    if (!session) return showLogin();
    currentUser = await requireProfile(session.user); await loadApplicationData(); showApp();
  } catch (error) {
    await db.auth.signOut(); showLogin(); showAlert(error.message, 'danger');
  }
}

initializeApp();
