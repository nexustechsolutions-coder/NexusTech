# Nexus E-Learning Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Identity Ownership**: No authenticated user may create a user profile, tutor application, payment, enrollment, assessment attempt, complaint, or notification claiming another user's `uid`.
2. **No Self-Assigned Roles**: Newly created `/users/{userId}` documents (non-admin) are locked to `roles == ['student']`, `activeRole == 'student'`, and `isSuspended == false`. Only verified admins can elevate roles or suspend accounts.
3. **PII Isolation (Split Collection)**: Contact PII (`email`, `phone`, `guardian`) resides exclusively in `/users/{userId}/private/info` and confidential `/tutorApplications/{applicationId}`, readable only by the owner or verified admin. Public `tutorProfiles` and `certificates` never store email or phone numbers.
4. **Master Gate Subcollections**: Access to `/courses/{courseId}/resources/{resourceId}` and `/conversations/{conversationId}/messages/{messageId}` requires parent document existence and membership verified via `get()` / `exists()`.
5. **Terminal State Locking**: Once a `PaymentTransaction` reaches `'succeeded'` or `'refunded'`, a `TutorApplication` reaches `'approved'` or `'rejected'`, an `AssessmentAttempt` reaches `'published'`, or a `Complaint` reaches `'resolved'` or `'dismissed'`, non-admin clients cannot mutate it.
6. **Temporal & Schema Integrity**: Every create enforces `createdAt == request.time && updatedAt == request.time` and strict `keys().hasAll(...) && keys().hasOnly(...)`. Every update enforces `updatedAt == request.time`, immutable `createdAt`, and `affectedKeys().hasOnly(...)`.
7. **Zero Client-Delegated Queries**: Every `allow list` rule evaluates `resource.data` directly without `get()`/`exists()` calls, preventing cross-tenant scraping and O(n) rule read amplification.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Email Write**: Authenticated user with `email_verified: false` tries to create `/courses/course-1`. -> `PERMISSION_DENIED`.
2. **Self-Role Escalation on Registration**: Student tries to create `/users/stu-1` with `roles: ['admin']`. -> `PERMISSION_DENIED`.
3. **Admin Email Spoofing**: Attacker sets token `email: 'nexustech8601@gmail.com'` with `email_verified: false` to read `/auditLogs`. -> `PERMISSION_DENIED`.
4. **Cross-User PII Read**: Authenticated Student A executes `get` on `/users/stu-b/private/info`. -> `PERMISSION_DENIED`.
5. **Shadow Ghost Field Injection**: Tutor creates `/courses/course-2` with all valid fields plus `"isFeaturedBypass": true`. -> `PERMISSION_DENIED`.
6. **ID Poisoning Attack**: User tries to create `/courses/` with a 250-character document ID containing spaces/slashes. -> `PERMISSION_DENIED`.
7. **Unbounded Array / Payload Exhaustion**: Student writes 500 strings into `completedLessonIds` or a 10KB string into `subject`. -> `PERMISSION_DENIED`.
8. **Orphaned Subcollection Write**: User creates `/courses/nonexistent-course/resources/res-1` without an existing parent course. -> `PERMISSION_DENIED`.
9. **Unauthorized Message Injection**: Non-member user tries to write `/conversations/conv-1/messages/msg-99` where `/members/{uid}` does not exist. -> `PERMISSION_DENIED`.
10. **Client Timestamp Forgery**: User submits `createdAt: "2020-01-01T00:00:00Z"` instead of server `request.time`. -> `PERMISSION_DENIED`.
11. **Terminal State Re-opening**: Student tries to update a `'published'` `AssessmentAttempt` back to `'in_progress'` or raise `autoScore`. -> `PERMISSION_DENIED`.
12. **Blanket List Scraping**: Non-admin user lists `/payments` without filtering to `studentId == request.auth.uid`. -> `PERMISSION_DENIED`.
