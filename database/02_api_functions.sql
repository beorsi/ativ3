begin;

create table if not exists public.billing_notifications (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  semester text not null,
  enrollment_count integer not null check (enrollment_count > 0),
  created_at timestamptz not null default now()
);

alter table public.billing_notifications enable row level security;

delete from public.billing_notifications current_row
using public.billing_notifications newer_row
where current_row.student_id = newer_row.student_id
  and current_row.semester = newer_row.semester
  and current_row.created_at < newer_row.created_at;

create unique index if not exists billing_notifications_student_semester_key
on public.billing_notifications(student_id, semester);

create or replace function public.current_user_role()
returns public.user_role language sql stable security definer set search_path = public
as $$ select role from public.profiles where id = auth.uid() $$;

drop policy if exists "profiles own read" on public.profiles;
drop policy if exists "profiles authenticated read" on public.profiles;
create policy "profiles authenticated read" on public.profiles for select to authenticated
using (id = auth.uid() or public.current_user_role() in ('professor','secretary'));

drop policy if exists "student reads own enrollments" on public.enrollments;
drop policy if exists "enrollments authorized read" on public.enrollments;
create policy "enrollments authorized read" on public.enrollments for select to authenticated
using (student_id = auth.uid() or public.current_user_role() in ('professor','secretary'));

drop policy if exists "student reads billing notification" on public.billing_notifications;
create policy "student reads billing notification" on public.billing_notifications for select to authenticated
using (student_id = auth.uid() or public.current_user_role() = 'secretary');

create or replace function public.get_subject_catalog()
returns table (
  id uuid, code text, name text, credits integer, type public.subject_type,
  professor_id uuid, professor_name text, semester text, active boolean, enrolled_count bigint
)
language sql stable security definer set search_path = public
as $$
  select s.id, s.code, s.name, s.credits, s.type, s.professor_id, p.name,
         s.semester, s.active, count(e.id)
  from public.subjects s
  left join public.profiles p on p.id = s.professor_id
  left join public.enrollments e on e.subject_id = s.id and e.status <> 'cancelled'
  where s.active = true
  group by s.id, p.name
  order by s.name;
$$;

grant execute on function public.get_subject_catalog() to authenticated;

create or replace function public.enroll_student(requested_subject_id uuid)
returns uuid language plpgsql security definer set search_path = public
as $$
declare new_id uuid;
begin
  if public.current_user_role() <> 'student' then raise exception 'Apenas alunos podem realizar matrícula'; end if;
  insert into public.enrollments(student_id, subject_id, status)
  values (auth.uid(), requested_subject_id, 'pending') returning id into new_id;
  return new_id;
end;
$$;

grant execute on function public.enroll_student(uuid) to authenticated;

create or replace function public.cancel_enrollment(requested_enrollment_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare remaining integer; current_semester text := '2027/1';
begin
  delete from public.enrollments
  where id = requested_enrollment_id and student_id = auth.uid();
  if not found then raise exception 'Matrícula não encontrada'; end if;

  select count(*) into remaining from public.enrollments
  where student_id = auth.uid() and status <> 'cancelled';

  if remaining = 0 then
    delete from public.billing_notifications
    where student_id = auth.uid() and semester = current_semester;
  else
    update public.billing_notifications set enrollment_count = remaining, created_at = now()
    where student_id = auth.uid() and semester = current_semester;
  end if;
end;
$$;

grant execute on function public.cancel_enrollment(uuid) to authenticated;

create or replace function public.confirm_semester_enrollment()
returns void language plpgsql security definer set search_path = public
as $$
declare total integer; pending integer; current_semester text := '2027/1';
begin
  select count(*) into pending from public.enrollments
  where student_id = auth.uid() and status = 'pending';
  if pending = 0 then raise exception 'Não há alterações pendentes para confirmar'; end if;

  select count(*) into total from public.enrollments
  where student_id = auth.uid() and status <> 'cancelled';
  if total = 0 then raise exception 'Selecione ao menos uma disciplina'; end if;
  update public.enrollments set status = 'confirmed'
  where student_id = auth.uid() and status = 'pending';
  insert into public.billing_notifications(student_id, semester, enrollment_count)
  values (auth.uid(), current_semester, total)
  on conflict (student_id, semester) do update
  set enrollment_count = excluded.enrollment_count, created_at = now();
end;
$$;

grant execute on function public.confirm_semester_enrollment() to authenticated;

notify pgrst, 'reload schema';

commit;
