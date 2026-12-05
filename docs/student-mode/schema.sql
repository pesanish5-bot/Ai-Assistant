-- Initial schema for a fresh Supabase project. Review before applying.
begin;

create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  role text not null default 'student' check (role in ('student', 'guardian', 'admin')),
  first_name text not null,
  class_level smallint check (class_level between 1 and 12),
  board text,
  language text,
  subjects text[] not null default '{}',
  exam_dates date[] not null default '{}',
  learning_preferences jsonb not null default '{}' check (jsonb_typeof(learning_preferences) = 'object'),
  created_at timestamptz not null default now(),
  consent_required boolean not null default true,
  consented_at timestamptz,
  disabled_at timestamptz
);

create table public.guardian_links (
  guardian_id uuid not null references public.profiles (user_id) on delete cascade,
  student_id uuid not null references public.profiles (user_id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'confirmed')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  primary key (guardian_id, student_id),
  check (guardian_id <> student_id),
  check ((status = 'confirmed') = (confirmed_at is not null))
);

create index guardian_links_student_idx on public.guardian_links (student_id);

create table public.subject_packs (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  class_level smallint not null check (class_level between 1 and 12),
  board text not null,
  code text not null,
  version integer not null check (version > 0),
  status text not null default 'draft' check (status in ('draft', 'in review', 'approved', 'retired')),
  pack_text text not null,
  sources jsonb not null default '[]' check (jsonb_typeof(sources) = 'array'),
  approved_by uuid references public.profiles (user_id),
  approved_at timestamptz,
  unique (board, class_level, code, version),
  check (status <> 'approved' or (approved_by is not null and approved_at is not null))
);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references public.subject_packs (id) on delete cascade,
  chapter text not null,
  label text not null check (label in ('VERIFIED PYQ', 'OFFICIAL SQP', 'PYQ-BASED', 'EXPECTED', 'PRACTICE')),
  source_reference text,
  marks smallint not null check (marks > 0),
  question_text text not null
);

create index questions_pack_idx on public.questions (pack_id);

create table public.question_answers (
  question_id uuid primary key references public.questions (id) on delete cascade,
  answer text not null
);

create table public.sessions (
  student_id uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  pack_id uuid not null references public.subject_packs (id),
  started_at timestamptz not null default now(),
  summary text,
  primary key (student_id, id)
);

create table public.attempts (
  student_id uuid not null default auth.uid(),
  id uuid not null default gen_random_uuid(),
  session_id uuid not null,
  question_id uuid not null references public.questions (id),
  attempted_at timestamptz not null default now(),
  score numeric check (score >= 0 and score < 'Infinity'::numeric),
  mistake_types text[] not null default '{}',
  primary key (student_id, id),
  foreign key (student_id, session_id) references public.sessions (student_id, id) on delete cascade
);

create index attempts_session_idx on public.attempts (student_id, session_id);

create table public.chapter_status (
  student_id uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  pack_id uuid not null references public.subject_packs (id),
  chapter text not null,
  status text not null default 'Grey' check (status in ('Grey', 'Red', 'Yellow', 'Green')),
  updated_at timestamptz not null default now(),
  primary key (student_id, pack_id, chapter)
);

create table public.revision_due (
  student_id uuid not null default auth.uid(),
  pack_id uuid not null,
  chapter text not null,
  interval_days smallint not null check (interval_days in (1, 3, 7, 14)),
  due_on date not null,
  completed_at timestamptz,
  primary key (student_id, pack_id, chapter, interval_days),
  foreign key (student_id, pack_id, chapter)
    references public.chapter_status (student_id, pack_id, chapter) on delete cascade
);

create table public.subject_requests (
  student_id uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  subject text not null,
  requested_at timestamptz not null default now(),
  primary key (student_id, id)
);

create table public.usage (
  usage_date date primary key,
  ai_calls bigint not null default 0 check (ai_calls >= 0),
  estimated_cost_usd numeric(12, 6) not null default 0
    check (estimated_cost_usd >= 0 and estimated_cost_usd <> 'NaN'::numeric)
);

alter table public.profiles enable row level security;
alter table public.guardian_links enable row level security;
alter table public.subject_packs enable row level security;
alter table public.questions enable row level security;
alter table public.question_answers enable row level security;
alter table public.sessions enable row level security;
alter table public.attempts enable row level security;
alter table public.chapter_status enable row level security;
alter table public.revision_due enable row level security;
alter table public.subject_requests enable row level security;
alter table public.usage enable row level security;

-- Keep policy helpers outside the Data API. They run as the table owner so
-- that reading profiles and links inside a policy does not re-enter RLS.
create schema student_mode_private;
revoke all on schema student_mode_private from public, anon, authenticated, service_role;
grant usage on schema student_mode_private to authenticated;

create function student_mode_private.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where user_id = auth.uid() and role = 'admin' and disabled_at is null
  );
$$;

create function student_mode_private.is_linked_guardian(target_student_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.guardian_links as link
    join public.profiles as guardian on guardian.user_id = link.guardian_id
    join public.profiles as student on student.user_id = link.student_id
    where link.guardian_id = auth.uid() and link.student_id = target_student_id
      and link.status = 'confirmed'
      and guardian.role = 'guardian' and guardian.disabled_at is null
      and student.role = 'student' and student.disabled_at is null
  );
$$;

create function student_mode_private.can_study()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles as student
    where student.user_id = auth.uid() and student.role = 'student' and student.disabled_at is null
      and (
        not student.consent_required or exists (
          select 1
          from public.guardian_links as link
          join public.profiles as guardian on guardian.user_id = link.guardian_id
          where link.student_id = student.user_id and link.status = 'confirmed'
            and guardian.role = 'guardian' and guardian.disabled_at is null
        )
      )
  );
$$;

revoke all on function student_mode_private.is_admin(), student_mode_private.is_linked_guardian(uuid),
  student_mode_private.can_study() from public, anon, authenticated, service_role;
grant execute on function student_mode_private.is_admin(), student_mode_private.is_linked_guardian(uuid),
  student_mode_private.can_study() to authenticated;

-- Clear Supabase defaults for these tables before granting specific privileges.
revoke all on table public.profiles, public.guardian_links, public.subject_packs,
  public.questions, public.question_answers, public.sessions, public.attempts,
  public.chapter_status, public.revision_due, public.subject_requests, public.usage
  from public, anon, authenticated, service_role;

grant select on table public.profiles, public.guardian_links, public.subject_packs,
  public.questions, public.question_answers, public.sessions, public.attempts,
  public.chapter_status, public.revision_due, public.subject_requests, public.usage
  to authenticated;

grant insert (first_name, class_level, board, language, subjects, exam_dates, learning_preferences),
  update (first_name, class_level, board, language, subjects, exam_dates, learning_preferences)
  on public.profiles to authenticated;
grant insert, update, delete on public.sessions, public.attempts, public.chapter_status,
  public.revision_due to authenticated;
grant insert on public.subject_requests to authenticated;

grant select, insert, update, delete on table public.profiles, public.guardian_links,
  public.subject_packs, public.questions, public.question_answers, public.sessions,
  public.attempts, public.chapter_status, public.revision_due, public.subject_requests,
  public.usage to service_role;

create policy admin_read on public.profiles for select to authenticated
  using ((select student_mode_private.is_admin()));
create policy admin_read on public.guardian_links for select to authenticated
  using ((select student_mode_private.is_admin()));
create policy admin_read on public.subject_packs for select to authenticated
  using ((select student_mode_private.is_admin()));
create policy admin_read on public.questions for select to authenticated
  using ((select student_mode_private.is_admin()));
create policy admin_read on public.question_answers for select to authenticated
  using ((select student_mode_private.is_admin()));
create policy admin_read on public.sessions for select to authenticated
  using ((select student_mode_private.is_admin()));
create policy admin_read on public.attempts for select to authenticated
  using ((select student_mode_private.is_admin()));
create policy admin_read on public.chapter_status for select to authenticated
  using ((select student_mode_private.is_admin()));
create policy admin_read on public.revision_due for select to authenticated
  using ((select student_mode_private.is_admin()));
create policy admin_read on public.subject_requests for select to authenticated
  using ((select student_mode_private.is_admin()));
create policy admin_read on public.usage for select to authenticated
  using ((select student_mode_private.is_admin()));

create policy read_own_profile on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy create_student_profile on public.profiles for insert to authenticated
  with check (user_id = (select auth.uid()) and role = 'student');
create policy edit_own_profile on public.profiles for update to authenticated
  using (user_id = (select auth.uid()) and disabled_at is null)
  with check (user_id = (select auth.uid()) and disabled_at is null);
create policy guardian_read on public.profiles for select to authenticated
  using (student_mode_private.is_linked_guardian(user_id));

create policy student_read on public.guardian_links for select to authenticated
  using (student_id = (select auth.uid()) and exists (
    select 1 from public.profiles
    where user_id = (select auth.uid()) and role = 'student' and disabled_at is null
  ));
create policy guardian_read on public.guardian_links for select to authenticated
  using (guardian_id = (select auth.uid()) and status = 'confirmed'
    and student_mode_private.is_linked_guardian(student_id));

create policy student_read on public.subject_packs for select to authenticated
  using (status = 'approved' and (select student_mode_private.can_study()));
create policy student_read on public.questions for select to authenticated
  using ((select student_mode_private.can_study()) and exists (
    select 1 from public.subject_packs where id = questions.pack_id and status = 'approved'
  ));

create policy student_manage_own on public.sessions for all to authenticated
  using (student_id = (select auth.uid()) and (select student_mode_private.can_study()))
  with check (student_id = (select auth.uid()) and (select student_mode_private.can_study())
    and exists (select 1 from public.subject_packs where id = sessions.pack_id));
create policy guardian_read on public.sessions for select to authenticated
  using (student_mode_private.is_linked_guardian(student_id));

create policy student_manage_own on public.attempts for all to authenticated
  using (student_id = (select auth.uid()) and (select student_mode_private.can_study()))
  with check (student_id = (select auth.uid()) and (select student_mode_private.can_study())
    and exists (select 1 from public.questions where id = attempts.question_id));
create policy guardian_read on public.attempts for select to authenticated
  using (student_mode_private.is_linked_guardian(student_id));

create policy student_manage_own on public.chapter_status for all to authenticated
  using (student_id = (select auth.uid()) and (select student_mode_private.can_study()))
  with check (student_id = (select auth.uid()) and (select student_mode_private.can_study())
    and exists (select 1 from public.subject_packs where id = chapter_status.pack_id));
create policy guardian_read on public.chapter_status for select to authenticated
  using (student_mode_private.is_linked_guardian(student_id));

create policy student_manage_own on public.revision_due for all to authenticated
  using (student_id = (select auth.uid()) and (select student_mode_private.can_study()))
  with check (student_id = (select auth.uid()) and (select student_mode_private.can_study())
    and exists (select 1 from public.subject_packs where id = revision_due.pack_id));
create policy guardian_read on public.revision_due for select to authenticated
  using (student_mode_private.is_linked_guardian(student_id));

create policy student_read on public.subject_requests for select to authenticated
  using (student_id = (select auth.uid()) and (select student_mode_private.can_study()));
create policy student_submit on public.subject_requests for insert to authenticated
  with check (student_id = (select auth.uid()) and (select student_mode_private.can_study()));

commit;
