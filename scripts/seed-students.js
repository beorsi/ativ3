const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
const secretKey = process.env.SUPABASE_SECRET_KEY;
const temporaryPassword = process.env.SEED_STUDENT_PASSWORD;
const subjectCodes = process.env.SEED_SUBJECT_CODES?.split(',').map(value => value.trim()).filter(Boolean);

if (!url || !secretKey || !temporaryPassword) {
  throw new Error('Defina SUPABASE_URL, SUPABASE_SECRET_KEY e SEED_STUDENT_PASSWORD no arquivo .env.');
}
if (!secretKey.startsWith('sb_secret_') && !secretKey.startsWith('eyJ')) {
  throw new Error('SUPABASE_SECRET_KEY deve ser uma Secret key ou a chave service_role legada.');
}
if (temporaryPassword.length < 8) throw new Error('SEED_STUDENT_PASSWORD deve ter pelo menos 8 caracteres.');

const headers = { apikey:secretKey, Authorization:`Bearer ${secretKey}`, 'Content-Type':'application/json' };

async function request(path, options = {}) {
  const response = await fetch(`${url}${path}`, { ...options, headers:{ ...headers, ...options.headers } });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!response.ok) throw new Error(body?.msg || body?.message || body?.error_description || body?.error || body || `HTTP ${response.status}`);
  return body;
}

const students = Array.from({ length:8 }, (_, index) => {
  const number = index + 2;
  return { email:`aluno${number}@pucminas.br`, name:`Aluno ${number}`, role:'student' };
});

async function listAllAuthUsers() {
  const users = [];
  for (let page = 1; ; page += 1) {
    const data = await request(`/auth/v1/admin/users?page=${page}&per_page=1000`);
    users.push(...data.users);
    if (data.users.length < 1000) return users;
  }
}

async function ensureAuthUser(student, knownUsers) {
  const existing = knownUsers.find(user => user.email?.toLowerCase() === student.email.toLowerCase());
  if (existing) { console.log(`Auth existente: ${student.email}`); return existing; }
  const user = await request('/auth/v1/admin/users', {
    method:'POST',
    body:JSON.stringify({ email:student.email, password:temporaryPassword, email_confirm:true, user_metadata:{ name:student.name, role:student.role } })
  });
  console.log(`Auth criado: ${student.email}`);
  knownUsers.push(user);
  return user;
}

async function ensureProfile(user, student) {
  await request('/rest/v1/profiles?on_conflict=id', {
    method:'POST', headers:{ Prefer:'resolution=merge-duplicates,return=minimal' },
    body:JSON.stringify({ id:user.id, name:student.name, role:student.role })
  });
}

async function loadSubjects() {
  let path = '/rest/v1/subjects?select=id,code,name,type&active=eq.true&order=code.asc';
  if (subjectCodes?.length) path += `&code=in.(${subjectCodes.map(encodeURIComponent).join(',')})`;
  const data = await request(path);
  if (!data.length) throw new Error('Nenhuma disciplina ativa encontrada para o seed.');
  const requiredCount = data.filter(subject => subject.type === 'required').length;
  const optionalCount = data.filter(subject => subject.type === 'optional').length;
  if (requiredCount > 4 || optionalCount > 2) {
    throw new Error(`A seleção possui ${requiredCount} obrigatórias e ${optionalCount} optativas. Use SEED_SUBJECT_CODES para respeitar o limite 4+2.`);
  }
  return data;
}

async function enrollStudents(createdStudents, selectedSubjects) {
  const studentIds = createdStudents.map(item => item.user.id);
  const subjectIds = selectedSubjects.map(subject => subject.id);
  const existing = await request(`/rest/v1/enrollments?select=student_id,subject_id&student_id=in.(${studentIds.join(',')})&subject_id=in.(${subjectIds.join(',')})`);
  const existingKeys = new Set(existing.map(item => `${item.student_id}:${item.subject_id}`));
  const rows = createdStudents.flatMap(({ user }) => selectedSubjects
    .filter(subject => !existingKeys.has(`${user.id}:${subject.id}`))
    .map(subject => ({ student_id:user.id, subject_id:subject.id, status:'confirmed' }))
  );
  if (rows.length) {
    await request('/rest/v1/enrollments', { method:'POST', headers:{ Prefer:'return=minimal' }, body:JSON.stringify(rows) });
  }
  console.log(`${rows.length} nova(s) matrícula(s) criada(s).`);
}

async function registerBilling(createdStudents, subjectCount) {
  const studentIds = createdStudents.map(({ user }) => user.id);
  const existing = await request(`/rest/v1/billing_notifications?select=id,student_id&semester=eq.2027%2F1&student_id=in.(${studentIds.join(',')})`);
  const existingByStudent = new Map(existing.map(row => [row.student_id, row]));
  const createdAt = new Date().toISOString();

  for (const { user } of createdStudents) {
    const row = existingByStudent.get(user.id);
    if (row) {
      await request(`/rest/v1/billing_notifications?id=eq.${row.id}`, {
        method:'PATCH', headers:{ Prefer:'return=minimal' },
        body:JSON.stringify({ enrollment_count:subjectCount, created_at:createdAt })
      });
    } else {
      await request('/rest/v1/billing_notifications', {
        method:'POST', headers:{ Prefer:'return=minimal' },
        body:JSON.stringify({ student_id:user.id, semester:'2027/1', enrollment_count:subjectCount, created_at:createdAt })
      });
    }
  }
  console.log(`${createdStudents.length} notificação(ões) de cobrança atualizada(s).`);
}

async function main() {
  console.log('Iniciando seed de oito alunos...');
  const knownUsers = await listAllAuthUsers();
  const createdStudents = [];
  for (const student of students) {
    const user = await ensureAuthUser(student, knownUsers);
    await ensureProfile(user, student);
    createdStudents.push({ user, student });
  }
  const selectedSubjects = await loadSubjects();
  await enrollStudents(createdStudents, selectedSubjects);
  await registerBilling(createdStudents, selectedSubjects.length);
  console.log(`Concluído: ${createdStudents.length} alunos em ${selectedSubjects.length} disciplina(s).`);
  console.log(`E-mails: ${students.map(student => student.email).join(', ')}`);
}

main().catch(error => { console.error(`Seed falhou: ${error.message}`); process.exitCode = 1; });
