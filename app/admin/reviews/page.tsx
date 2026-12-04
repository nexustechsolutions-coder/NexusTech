import { AdminReviewsClient } from '@/components/portal/admin-client'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export default async function AdminReviewsPage() {
  await requireAdminPage('/admin/reviews')
  const store = getStore()
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Ratings & Review Moderation</h1>
        <p className="text-sm text-muted-foreground">
          Only verified enrolled students can rate tutors. Moderate reviews if abusive or non-compliant.
        </p>
      </div>
      <AdminReviewsClient reviews={store.tutorReviews} />
    </div>
  )
}
