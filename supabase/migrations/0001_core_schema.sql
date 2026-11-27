-- Nexus E-Learning — core schema (NOT YET APPLIED).
-- Apply with the Supabase CLI (`supabase db push`) once a Supabase project is connected.

create extension if not exists pgcrypto;

-- Identity and roles --------------------------------------------------------

create type app_role as enum ('student', 'tutor', 'admin');
create type application_status as enum ('draft', 'submitted', 'under_review', 'info_required', 'approved', 'rejected');
create type course_status as enum ('draft', 'pending_review', 'published', 'suspended', 'archived');
create type subscription_status as enum ('pending', 'active', 'expired', 'cancelled', 'suspended', 'refunded');
create type payment_status as enum ('initiated', 'pending', 'succeeded', 'failed', 'refunded');
create type agreement_status as enum ('draft', 'pending_acceptance', 'active', 'superseded', 'terminated');

create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 120),
  phone text,
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Roles are granted only by admins/service role; no self-insert policy exists.
create table user_roles (
  user_id uuid not null references profiles (id) on delete cascade,
  role app_role not null,
  granted_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);

create or replace function has_role(check_role app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_roles where user_id = auth.uid() and role = check_role);
$$;

create table tutor_profiles (
  user_id uuid primary key references profiles (id) on delete cascade,
  headline text,
  bio text,
  methodology text,
  experience_years int check (experience_years >= 0),
  is_verified boolean not null default false,
  is_suspended boolean not null default false,
  created_at timestamptz not null default now()
);

create table tutor_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  status application_status not null default 'draft',
  reviewer_id uuid references profiles (id),
  reviewer_notes text,
  submitted_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index on tutor_applications (status);

-- Files live in a private storage bucket; only the path is stored here.
create table tutor_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references tutor_applications (id) on delete cascade,
  kind text not null check (kind in ('national_id', 'passport', 'certificate', 'transcript', 'cv', 'tsc', 'good_conduct', 'other')),
  storage_path text not null,
  created_at timestamptz not null default now()
);

-- Courses ------------------------------------------------------------------

create table course_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique
);

create table courses (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references tutor_profiles (user_id),
  category_id uuid references course_categories (id),
  title text not null check (char_length(title) between 3 and 160),
  summary text,
  education_level text not null,
  status course_status not null default 'draft',
  max_enrollment int check (max_enrollment > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on courses (tutor_id);
create index on courses (status);

create table course_plans (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references courses (id) on delete cascade,
  label text not null,
  duration_days int not null check (duration_days > 0),
  price_minor bigint not null check (price_minor > 0),
  currency char(3) not null default 'KES'
);

create table course_modules (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references courses (id) on delete cascade,
  title text not null,
  position int not null,
  unique (course_id, position)
);

create table course_lessons (
  id uuid primary key default gen_random_uuid(),
  module_id uuid not null references course_modules (id) on delete cascade,
  title text not null,
  position int not null,
  is_preview boolean not null default false,
  is_published boolean not null default false,
  resource_path text,
  unique (module_id, position)
);

-- Financial ----------------------------------------------------------------

create table tutor_commission_agreements (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references tutor_profiles (user_id),
  version int not null,
  platform_percent numeric(5, 2) not null check (platform_percent between 0 and 100),
  tutor_percent numeric(5, 2) not null check (tutor_percent between 0 and 100),
  status agreement_status not null default 'draft',
  effective_from date not null,
  approved_by uuid references profiles (id),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  check (platform_percent + tutor_percent = 100),
  unique (tutor_id, version)
);
create unique index one_active_agreement on tutor_commission_agreements (tutor_id) where status = 'active';

create table payment_transactions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references profiles (id),
  course_plan_id uuid not null references course_plans (id),
  provider text not null,
  provider_reference text,
  idempotency_key text not null unique,
  amount_minor bigint not null check (amount_minor > 0),
  fees_minor bigint not null default 0 check (fees_minor >= 0),
  currency char(3) not null default 'KES',
  status payment_status not null default 'initiated',
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, provider_reference)
);
create index on payment_transactions (student_id);

create table enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references profiles (id),
  course_id uuid not null references courses (id),
  payment_id uuid not null unique references payment_transactions (id),
  status subscription_status not null default 'active',
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (expires_at > starts_at)
);
create unique index one_live_enrollment on enrollments (student_id, course_id) where status = 'active';

-- Immutable agreement snapshot per payment.
create table tutor_earnings (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null unique references payment_transactions (id),
  tutor_id uuid not null references tutor_profiles (user_id),
  agreement_id uuid not null references tutor_commission_agreements (id),
  agreement_version int not null,
  platform_percent numeric(5, 2) not null,
  tutor_percent numeric(5, 2) not null,
  net_minor bigint not null,
  tutor_share_minor bigint not null,
  platform_share_minor bigint not null,
  status text not null default 'pending' check (status in ('pending', 'available', 'paid', 'reversed')),
  created_at timestamptz not null default now(),
  check (tutor_share_minor + platform_share_minor = net_minor)
);
create index on tutor_earnings (tutor_id, status);

-- Administration -----------------------------------------------------------

create table audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references profiles (id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb,
  created_at timestamptz not null default now()
);
create index on audit_logs (entity_type, entity_id);

-- Row Level Security: deny by default ---------------------------------------

alter table profiles enable row level security;
alter table user_roles enable row level security;
alter table tutor_profiles enable row level security;
alter table tutor_applications enable row level security;
alter table tutor_documents enable row level security;
alter table course_categories enable row level security;
alter table courses enable row level security;
alter table course_plans enable row level security;
alter table course_modules enable row level security;
alter table course_lessons enable row level security;
alter table tutor_commission_agreements enable row level security;
alter table payment_transactions enable row level security;
alter table enrollments enable row level security;
alter table tutor_earnings enable row level security;
alter table audit_logs enable row level security;

create policy "own profile" on profiles for select using (id = auth.uid() or has_role('admin'));
create policy "update own profile" on profiles for update using (id = auth.uid());
create policy "read own roles" on user_roles for select using (user_id = auth.uid() or has_role('admin'));

create policy "public verified tutors" on tutor_profiles for select
  using ((is_verified and not is_suspended) or user_id = auth.uid() or has_role('admin'));
create policy "tutor edits own profile" on tutor_profiles for update using (user_id = auth.uid());

create policy "own application" on tutor_applications for select using (user_id = auth.uid() or has_role('admin'));
create policy "create own application" on tutor_applications for insert with check (user_id = auth.uid() and status = 'draft');
create policy "own document metadata" on tutor_documents for select using (
  has_role('admin') or exists (select 1 from tutor_applications a where a.id = application_id and a.user_id = auth.uid())
);

create policy "public categories" on course_categories for select using (true);
create policy "published courses" on courses for select
  using (status = 'published' or tutor_id = auth.uid() or has_role('admin'));
create policy "tutor manages own courses" on courses for all
  using (tutor_id = auth.uid()) with check (tutor_id = auth.uid() and status in ('draft', 'pending_review'));
create policy "plans of visible courses" on course_plans for select
  using (exists (select 1 from courses c where c.id = course_id));
create policy "modules of visible courses" on course_modules for select
  using (exists (select 1 from courses c where c.id = course_id));

create policy "lessons for enrolled or owner" on course_lessons for select using (
  has_role('admin')
  or exists (
    select 1 from course_modules m join courses c on c.id = m.course_id
    where m.id = module_id and (
      c.tutor_id = auth.uid()
      or (is_published and is_preview and c.status = 'published')
      or (is_published and exists (
        select 1 from enrollments e
        where e.course_id = c.id and e.student_id = auth.uid() and e.status = 'active' and e.expires_at > now()
      ))
    )
  )
);

create policy "own agreements" on tutor_commission_agreements for select using (tutor_id = auth.uid() or has_role('admin'));
create policy "own payments" on payment_transactions for select using (student_id = auth.uid() or has_role('admin'));
create policy "own enrollments" on enrollments for select using (
  student_id = auth.uid() or has_role('admin')
  or exists (select 1 from courses c where c.id = course_id and c.tutor_id = auth.uid())
);
create policy "own earnings" on tutor_earnings for select using (tutor_id = auth.uid() or has_role('admin'));
create policy "admin audit" on audit_logs for select using (has_role('admin'));

-- Payments, enrollments, earnings and audit entries have no insert policies:
-- they are written only by verified server-side code using the service role.
