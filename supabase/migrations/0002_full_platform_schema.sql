-- Nexus E-Learning — Complete Platform Schema & RLS Policies (Migration 0002)
-- Extends 0001_core_schema.sql with student/guardian profiles, course resources,
-- financial ledgers/payouts/refunds, live classes, assessments/AI marking,
-- academic records/certificates, rewards, messaging, moderation, and settings.

create type resource_kind as enum ('pdf', 'document', 'presentation', 'image', 'worksheet', 'revision', 'video');
create type live_class_status as enum ('scheduled', 'live', 'completed', 'postponed', 'cancelled');
create type assessment_kind as enum ('mcq', 'true_false', 'short_answer', 'essay', 'mixed', 'assignment', 'file_submission');
create type question_kind as enum ('mcq', 'true_false', 'short_answer', 'essay', 'application', 'file_submission');
create type difficulty_level as enum ('beginner', 'intermediate', 'advanced');
create type attempt_status as enum ('in_progress', 'submitted', 'marked', 'published');
create type payout_batch_status as enum ('draft', 'approved', 'processing', 'completed', 'suspended');
create type complaint_status as enum ('open', 'investigating', 'resolved', 'dismissed');

-- Student & Guardian Profiles -------------------------------------------------

create table student_profiles (
  user_id uuid primary key references profiles (id) on delete cascade,
  education_level text not null default 'Senior School',
  learning_interests text[] not null default '{}',
  academic_notes text,
  is_minor boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table guardian_profiles (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null unique references student_profiles (user_id) on delete cascade,
  full_name text not null,
  relationship text not null,
  phone text not null,
  email text not null,
  consent_granted boolean not null default false,
  consent_timestamp timestamptz,
  created_at timestamptz not null default now()
);

-- Extended Course Resources ---------------------------------------------------

create table course_resources (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references courses (id) on delete cascade,
  module_id uuid references course_modules (id) on delete set null,
  lesson_id uuid references course_lessons (id) on delete set null,
  title text not null,
  description text,
  kind resource_kind not null,
  storage_path text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  position int not null default 0,
  is_published boolean not null default false,
  is_preview boolean not null default false,
  created_at timestamptz not null default now()
);
create index on course_resources (course_id, module_id);

-- Financial Ledgers, Payouts & Refunds ----------------------------------------

create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null unique references enrollments (id) on delete cascade,
  student_id uuid not null references profiles (id),
  course_id uuid not null references courses (id),
  plan_id uuid not null references course_plans (id),
  status subscription_status not null default 'active',
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  auto_renew boolean not null default false,
  renewal_count int not null default 0,
  expiry_notified_at timestamptz,
  created_at timestamptz not null default now()
);
create index on subscriptions (student_id, status);

create table platform_ledger (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid references payment_transactions (id),
  entry_type text not null check (entry_type in ('commission_credit', 'fee_deduction', 'refund_debit', 'adjustment')),
  amount_minor bigint not null,
  currency char(3) not null default 'KES',
  description text not null,
  created_at timestamptz not null default now()
);

create table payout_batches (
  id uuid primary key default gen_random_uuid(),
  period_start date not null,
  period_end date not null,
  status payout_batch_status not null default 'draft',
  total_minor bigint not null default 0,
  approved_by uuid references profiles (id),
  approved_at timestamptz,
  reconciled_by uuid references profiles (id),
  reconciled_at timestamptz,
  provider_reference text,
  created_at timestamptz not null default now()
);

create table payout_items (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references payout_batches (id) on delete cascade,
  tutor_id uuid not null references tutor_profiles (user_id),
  amount_minor bigint not null check (amount_minor > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'completed', 'suspended', 'failed')),
  provider_reference text,
  paid_at timestamptz
);

create table refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null unique references payment_transactions (id),
  amount_minor bigint not null check (amount_minor > 0),
  reason text not null,
  status text not null default 'requested' check (status in ('requested', 'approved', 'completed', 'rejected')),
  processed_by uuid references profiles (id),
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

-- Live Classes & Attendance ---------------------------------------------------

create table live_classes (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references courses (id) on delete cascade,
  tutor_id uuid not null references tutor_profiles (user_id),
  title text not null,
  description text,
  scheduled_start timestamptz not null,
  duration_minutes int not null check (duration_minutes between 10 and 300),
  status live_class_status not null default 'scheduled',
  provider text not null default 'daily',
  room_name text,
  recording_path text,
  created_at timestamptz not null default now()
);
create index on live_classes (course_id, scheduled_start);

create table live_class_participants (
  id uuid primary key default gen_random_uuid(),
  live_class_id uuid not null references live_classes (id) on delete cascade,
  user_id uuid not null references profiles (id),
  role text not null check (role in ('tutor', 'student')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  unique (live_class_id, user_id)
);

create table attendance_records (
  id uuid primary key default gen_random_uuid(),
  live_class_id uuid not null references live_classes (id) on delete cascade,
  student_id uuid not null references profiles (id),
  status text not null check (status in ('present', 'late', 'absent')),
  duration_minutes int not null default 0,
  recorded_at timestamptz not null default now(),
  unique (live_class_id, student_id)
);

-- Assessments, Question Bank & Supervised AI Marking --------------------------

create table assessments (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references courses (id) on delete cascade,
  tutor_id uuid not null references tutor_profiles (user_id),
  title text not null,
  description text,
  instructions text,
  topic text,
  kind assessment_kind not null,
  total_marks numeric(7, 2) not null check (total_marks > 0),
  pass_mark numeric(7, 2) not null check (pass_mark >= 0),
  is_timed boolean not null default true,
  time_limit_minutes int check (time_limit_minutes > 0),
  opens_at timestamptz,
  closes_at timestamptz,
  max_attempts int not null default 1 check (max_attempts > 0),
  randomize_questions boolean not null default false,
  randomize_options boolean not null default false,
  allow_late_submission boolean not null default false,
  show_feedback_after_submit boolean not null default true,
  is_published boolean not null default false,
  results_published boolean not null default false,
  created_at timestamptz not null default now()
);
create index on assessments (course_id, is_published);

create table questions (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references tutor_profiles (user_id),
  course_id uuid references courses (id) on delete set null,
  assessment_id uuid references assessments (id) on delete set null,
  topic text not null,
  kind question_kind not null,
  difficulty difficulty_level not null default 'intermediate',
  prompt text not null,
  model_answer text,
  explanation text,
  marks numeric(6, 2) not null check (marks > 0),
  ai_generated boolean not null default false,
  tutor_approved boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index on questions (assessment_id);
create index on questions (tutor_id, topic);

create table question_options (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references questions (id) on delete cascade,
  label text not null,
  is_correct boolean not null default false,
  position int not null default 0
);

create table marking_rubrics (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null unique references questions (id) on delete cascade,
  criteria jsonb not null,
  max_marks numeric(6, 2) not null check (max_marks > 0)
);

create table assessment_attempts (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references assessments (id) on delete cascade,
  student_id uuid not null references profiles (id),
  attempt_number int not null,
  status attempt_status not null default 'in_progress',
  started_at timestamptz not null default now(),
  server_deadline_at timestamptz,
  submitted_at timestamptz,
  suspicious_events jsonb not null default '[]',
  unique (assessment_id, student_id, attempt_number)
);
create index on assessment_attempts (assessment_id, student_id);

create table student_answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references assessment_attempts (id) on delete cascade,
  question_id uuid not null references questions (id) on delete cascade,
  selected_option_id uuid references question_options (id),
  text_response text,
  file_path text,
  updated_at timestamptz not null default now(),
  unique (attempt_id, question_id)
);

create table marking_results (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null unique references assessment_attempts (id) on delete cascade,
  auto_score numeric(7, 2) not null default 0,
  ai_suggested_score numeric(7, 2),
  final_score numeric(7, 2),
  percentage numeric(5, 2),
  grade text,
  ai_confidence numeric(4, 3),
  flagged_uncertain boolean not null default false,
  tutor_approved boolean not null default false,
  published_at timestamptz,
  marked_by uuid references profiles (id)
);

create table marking_reviews (
  id uuid primary key default gen_random_uuid(),
  answer_id uuid not null references student_answers (id) on delete cascade,
  reviewer_id uuid references profiles (id),
  source text not null check (source in ('deterministic', 'ai_suggested', 'tutor_accepted', 'tutor_override')),
  awarded_marks numeric(6, 2) not null,
  ai_confidence numeric(4, 3),
  flagged_uncertain boolean not null default false,
  feedback text,
  created_at timestamptz not null default now()
);

create table assignment_submissions (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references assessments (id) on delete cascade,
  student_id uuid not null references profiles (id),
  file_path text not null,
  notes text,
  submitted_at timestamptz not null default now()
);

-- Communication ---------------------------------------------------------------

create table conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('tutor_admin', 'student_tutor', 'support')),
  subject text not null,
  created_by uuid not null references profiles (id),
  created_at timestamptz not null default now()
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations (id) on delete cascade,
  sender_id uuid not null references profiles (id),
  body text not null,
  attachment_path text,
  created_at timestamptz not null default now()
);

create table course_questions (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references courses (id) on delete cascade,
  lesson_id uuid references course_lessons (id) on delete set null,
  student_id uuid not null references profiles (id),
  title text not null,
  body text not null,
  attachment_path text,
  is_resolved boolean not null default false,
  is_shared_with_class boolean not null default false,
  created_at timestamptz not null default now()
);

create table question_replies (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references course_questions (id) on delete cascade,
  author_id uuid not null references profiles (id),
  body text not null,
  is_private boolean not null default false,
  created_at timestamptz not null default now()
);

create table announcements (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references courses (id) on delete cascade,
  tutor_id uuid not null references tutor_profiles (user_id),
  title text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  category text not null,
  title text not null,
  body text not null,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on notifications (user_id, read_at);

-- Academic Records & Certificates ---------------------------------------------

create table student_progress (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references profiles (id) on delete cascade,
  course_id uuid not null references courses (id) on delete cascade,
  lesson_id uuid not null references course_lessons (id) on delete cascade,
  completed_at timestamptz not null default now(),
  unique (student_id, lesson_id)
);

create table course_completion (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references profiles (id),
  course_id uuid not null references courses (id),
  completion_percent numeric(5, 2) not null default 0,
  completed_at timestamptz,
  unique (student_id, course_id)
);

create table result_slips (
  id uuid primary key default gen_random_uuid(),
  marking_result_id uuid not null unique references marking_results (id) on delete cascade,
  student_id uuid not null references profiles (id),
  course_id uuid not null references courses (id),
  verification_reference text not null unique,
  published_at timestamptz not null default now()
);

create table certificates (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references profiles (id),
  course_id uuid not null references courses (id),
  tutor_id uuid not null references tutor_profiles (user_id),
  certificate_number text not null unique,
  verification_code text not null unique,
  kind text not null check (kind in ('course_completion', 'assessment_pass', 'achievement', 'milestone')),
  is_revoked boolean not null default false,
  issued_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table certificate_verifications (
  id uuid primary key default gen_random_uuid(),
  certificate_id uuid not null references certificates (id) on delete cascade,
  verified_at timestamptz not null default now(),
  source_ip text
);

-- Quality, Reviews & Appreciation Tokens --------------------------------------

create table tutor_reviews (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references tutor_profiles (user_id),
  student_id uuid not null references profiles (id),
  course_id uuid not null references courses (id),
  teaching_quality int not null check (teaching_quality between 1 and 5),
  clarity int not null check (clarity between 1 and 5),
  responsiveness int not null check (responsiveness between 1 and 5),
  organization int not null check (organization between 1 and 5),
  overall_rating int not null check (overall_rating between 1 and 5),
  comment text not null,
  tutor_reply text,
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  unique (student_id, course_id)
);

create table tutor_ratings (
  tutor_id uuid primary key references tutor_profiles (user_id) on delete cascade,
  average_rating numeric(3, 2) not null default 0,
  review_count int not null default 0,
  updated_at timestamptz not null default now()
);

create table reward_tokens (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  icon text not null,
  category text not null,
  criteria text not null,
  auto_award boolean not null default false,
  max_per_student int not null default 1,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table student_achievements (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references profiles (id) on delete cascade,
  token_id uuid not null references reward_tokens (id) on delete cascade,
  course_id uuid references courses (id),
  awarded_by uuid references profiles (id),
  reason text not null,
  awarded_at timestamptz not null default now()
);

create table reward_transactions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references profiles (id),
  token_id uuid not null references reward_tokens (id),
  action text not null check (action in ('awarded', 'revoked')),
  actor_id uuid references profiles (id),
  notes text,
  created_at timestamptz not null default now()
);

-- Administration --------------------------------------------------------------

create table moderation_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references profiles (id),
  target_type text not null,
  target_id uuid not null,
  reason text not null,
  status complaint_status not null default 'open',
  reviewed_by uuid references profiles (id),
  resolution_notes text,
  created_at timestamptz not null default now()
);

create table complaints (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references profiles (id),
  subject text not null,
  description text not null,
  category text not null,
  status complaint_status not null default 'open',
  assigned_admin_id uuid references profiles (id),
  resolution_notes text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table platform_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references profiles (id),
  updated_at timestamptz not null default now()
);

-- Enable RLS on all new tables ------------------------------------------------

alter table student_profiles enable row level security;
alter table guardian_profiles enable row level security;
alter table course_resources enable row level security;
alter table subscriptions enable row level security;
alter table platform_ledger enable row level security;
alter table payout_batches enable row level security;
alter table payout_items enable row level security;
alter table refunds enable row level security;
alter table live_classes enable row level security;
alter table live_class_participants enable row level security;
alter table attendance_records enable row level security;
alter table assessments enable row level security;
alter table questions enable row level security;
alter table question_options enable row level security;
alter table marking_rubrics enable row level security;
alter table assessment_attempts enable row level security;
alter table student_answers enable row level security;
alter table marking_results enable row level security;
alter table marking_reviews enable row level security;
alter table assignment_submissions enable row level security;
alter table conversations enable row level security;
alter table messages enable row level security;
alter table course_questions enable row level security;
alter table question_replies enable row level security;
alter table announcements enable row level security;
alter table notifications enable row level security;
alter table student_progress enable row level security;
alter table course_completion enable row level security;
alter table result_slips enable row level security;
alter table certificates enable row level security;
alter table certificate_verifications enable row level security;
alter table tutor_reviews enable row level security;
alter table tutor_ratings enable row level security;
alter table reward_tokens enable row level security;
alter table student_achievements enable row level security;
alter table reward_transactions enable row level security;
alter table moderation_reports enable row level security;
alter table complaints enable row level security;
alter table platform_settings enable row level security;

-- Core RLS policies (deny by default)
create policy "student own profile" on student_profiles for all using (user_id = auth.uid() or has_role('admin'));
create policy "guardian own record" on guardian_profiles for all using (student_id = auth.uid() or has_role('admin'));
create policy "enrolled resources" on course_resources for select using (
  has_role('admin')
  or exists (select 1 from courses c where c.id = course_id and c.tutor_id = auth.uid())
  or (is_published and is_preview)
  or (is_published and exists (
    select 1 from enrollments e where e.course_id = course_resources.course_id and e.student_id = auth.uid() and e.status = 'active' and e.expires_at > now()
  ))
);
create policy "own notifications" on notifications for all using (user_id = auth.uid() or has_role('admin'));
create policy "own certificates" on certificates for select using (student_id = auth.uid() or tutor_id = auth.uid() or has_role('admin'));
create policy "public reviews" on tutor_reviews for select using (not is_hidden or student_id = auth.uid() or has_role('admin'));
create policy "admin settings" on platform_settings for all using (has_role('admin'));
