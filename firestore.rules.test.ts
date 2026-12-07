import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const rulesPath = path.resolve('firestore.rules')
const blueprintPath = path.resolve('firebase-blueprint.json')

const rulesSource = fs.existsSync(rulesPath) ? fs.readFileSync(rulesPath, 'utf8') : ''
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
  firestore: Record<string, { schema: { $ref: string }; description: string }>
}

const dirtyDozenPayloads = [
  { name: 'Unverified Email Write', check: 'request.auth.token.email_verified == true' },
  { name: 'Self-Role Escalation on Registration', check: "incoming().roles == ['student']" },
  { name: 'Admin Email Spoofing', check: "request.auth.token.email == 'nexustech8601@gmail.com'" },
  { name: 'Cross-User PII Read', check: 'match /private/{docId}' },
  { name: 'Shadow Ghost Field Injection', check: '.keys().hasOnly(' },
  { name: 'ID Poisoning Attack', check: 'isValidId(' },
  { name: 'Unbounded Array / Payload Exhaustion', check: '.size() <=' },
  { name: 'Orphaned Subcollection Write', check: 'exists(/databases/$(database)/documents/courses/$(courseId))' },
  { name: 'Unauthorized Message Injection', check: 'exists(/databases/$(database)/documents/conversations/$(conversationId)/members/$(request.auth.uid))' },
  { name: 'Client Timestamp Forgery', check: 'request.time' },
  { name: 'Terminal State Re-opening', check: "existing().status != 'published'" },
  { name: 'Blanket List Scraping', check: 'resource.data.studentId == request.auth.uid' },
]

test('Firestore Rules enforce all Phase 1 blueprint collections and Dirty Dozen security invariants', () => {
  assert.ok(rulesSource.includes("rules_version = '2';"), 'Must declare rules_version = 2')
  assert.ok(
    rulesSource.includes('match /{document=**} {\n      allow read, write: if false;\n    }'),
    'Must start with global default-deny safety net',
  )

  // Every collection in firebase-blueprint.json must have an explicit match block
  for (const collectionPath of Object.keys(blueprint.firestore)) {
    const segment = collectionPath.split('/')[1]
    assert.ok(rulesSource.includes(segment), `Missing rules coverage for collection ${collectionPath}`)
  }

  // Every Dirty Dozen guard must be present in production rules
  for (const payload of dirtyDozenPayloads) {
    assert.ok(rulesSource.includes(payload.check), `Missing guard for Dirty Dozen case: ${payload.name}`)
  }

  // Verify course creation/update requires verified and non-suspended tutor profile
  assert.ok(
    rulesSource.includes('get(/databases/$(database)/documents/tutorProfiles/$(request.auth.uid)).data.verified == true'),
    'Missing verified tutor check for courses',
  )
  assert.ok(
    rulesSource.includes('get(/databases/$(database)/documents/tutorProfiles/$(request.auth.uid)).data.suspended == false'),
    'Missing non-suspended tutor check for courses',
  )

  // Verify tutor application review audit fields are validated and bounded
  assert.ok(
    rulesSource.includes('data.decisionHistory is list && data.decisionHistory.size() <= 25'),
    'Missing bounded decisionHistory check in isValidTutorApplication',
  )
  assert.ok(
    rulesSource.includes("(!('reviewerId' in data) || isValidString(data.reviewerId, 0, 128))"),
    'Missing reviewerId validation in isValidTutorApplication',
  )

  // Verify authorized administrator emails are gated by verified Firebase token email
  assert.ok(
    rulesSource.includes("request.auth.token.email_verified == true") &&
      rulesSource.includes("request.auth.token.email == 'nexustech8601@gmail.com'") &&
      rulesSource.includes("request.auth.token.email == 'lewalucas86@gmail.com'"),
    'Missing verified email checks for authorized administrators',
  )

  // Verify LiveClass Daily.co fields are validated and bounded
  assert.ok(
    rulesSource.includes("(!('provider' in data) || data.provider == 'daily')"),
    'Missing Daily.co provider check in isValidLiveClass',
  )
  assert.ok(
    rulesSource.includes("(!('authorizedStudentIds' in data) || isValidStringList(data.authorizedStudentIds, 200))"),
    'Missing bounded authorizedStudentIds check in isValidLiveClass',
  )

  // Verify PaymentAgreementAcceptance collection is hardened and immutable to tutors
  assert.ok(
    rulesSource.includes('function isValidPaymentAgreementAcceptance(data)') &&
      rulesSource.includes('match /paymentAgreementAcceptances/{acceptanceId}'),
    'Missing PaymentAgreementAcceptance schema validation and collection match rule',
  )

  // Verify conversation message edits can only update read state, never body or senderId
  assert.ok(
    rulesSource.includes("incoming().body == existing().body") &&
      rulesSource.includes("incoming().diff(existing()).affectedKeys().hasOnly(['isRead', 'readAt'])"),
    'Missing immutability guard on conversation messages read-status updates',
  )
})
