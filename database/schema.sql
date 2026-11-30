create type public.user_role as enum ('student', 'professor', 'secretary');
create type public.subject_type as enum ('required', 'optional');
create type public.enrollment_status as enum ('pending', 'confirmed', 'cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  role public.user_role not null default 'student'
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  credits integer not null check (credits > 0),
  type public.subject_type not null,
  professor_id uuid references public.profiles(id),
  semester text not null default '2027/1',
  active boolean not null default true
);

create table public.enrollment_periods (
  id uuid primary key default gen_random_uuid(), semester text unique not null,
  starts_at timestamptz not null, ends_at timestamptz not null,
  check (ends_at > starts_at)
);

create table public.enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  status public.enrollment_status not null default 'pending',
  created_at timestamptz not null default now(),
  unique(student_id, subject_id)
);

alter table public.profiles enable row level security;
alter table public.subjects enable row level security;
alter table public.enrollments enable row level security;
alter table public.enrollment_periods enable row level security;

create policy "profiles own read" on public.profiles for select using (id = auth.uid() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('professor','secretary')));
create policy "subjects authenticated read" on public.subjects for select to authenticated using (true);
create policy "secretary manages subjects" on public.subjects for all using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='secretary'));
create policy "student reads own enrollments" on public.enrollments for select using (student_id=auth.uid() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('professor','secretary')));
create policy "student inserts own enrollments" on public.enrollments for insert with check (student_id=auth.uid());
create policy "student deletes own enrollments" on public.enrollments for delete using (student_id=auth.uid());
create policy "periods authenticated read" on public.enrollment_periods for select to authenticated using (true);

create or replace function public.validate_enrollment() returns trigger language plpgsql security definer as $$
declare kind public.subject_type; total integer; seats integer;
begin
  select type into kind from public.subjects where id=new.subject_id;
  select count(*) into seats from public.enrollments where subject_id=new.subject_id and status <> 'cancelled';
  if seats >= 60 then raise exception 'Disciplina sem vagas'; end if;
  select count(*) into total from public.enrollments e join public.subjects s on s.id=e.subject_id where e.student_id=new.student_id and e.status <> 'cancelled' and s.type=kind;
  if (kind='required' and total >= 4) or (kind='optional' and total >= 2) then raise exception 'Limite de disciplinas atingido'; end if;
  return new;
end $$;
create trigger enrollment_rules before insert on public.enrollments for each row execute function public.validate_enrollment();
