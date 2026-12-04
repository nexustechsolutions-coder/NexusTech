import { formatDateTime } from '@/lib/format'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export default async function AdminAuditLogsPage() {
  await requireAdminPage('/admin/audit-logs')
  const store = getStore()

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Immutable Audit Logs</h1>
        <p className="text-sm text-muted-foreground">
          Chronological record of tutor approvals, course reviews, financial splits, payouts, refunds and grade overrides.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="p-4">Timestamp</th>
              <th className="p-4">Actor</th>
              <th className="p-4">Action</th>
              <th className="p-4">Entity</th>
              <th className="p-4">Details</th>
            </tr>
          </thead>
          <tbody>
            {store.auditLogs.map((log) => (
              <tr key={log.id} className="border-b last:border-0">
                <td className="p-4 text-xs text-muted-foreground whitespace-nowrap">{formatDateTime(log.createdAt)}</td>
                <td className="p-4 font-medium">{log.actorName}</td>
                <td className="p-4 font-mono text-xs text-brand-royal">{log.action}</td>
                <td className="p-4 text-xs">{log.entityType} {log.entityId ? `(${log.entityId})` : ''}</td>
                <td className="p-4 font-mono text-xs text-muted-foreground">
                  {log.details ? JSON.stringify(log.details) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
