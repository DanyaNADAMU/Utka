export default function AdminUsersLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      {/* Title & Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="h-8 w-44 bg-muted rounded-lg" />
        <div className="flex items-center gap-4">
          <div className="h-5 w-28 bg-muted rounded" />
          <div className="h-10 w-32 bg-muted rounded-xl" />
        </div>
      </div>

      {/* Table Skeleton */}
      <div className="rounded-2xl bg-card border border-border overflow-hidden">
        <div className="p-4 border-b border-border flex justify-between gap-4">
          <div className="h-5 w-24 bg-muted rounded" />
          <div className="h-5 w-32 bg-muted rounded" />
          <div className="h-5 w-28 bg-muted rounded" />
        </div>
        <div className="p-4 space-y-4">
          {[1, 2, 3, 5, 6].map((i) => (
            <div key={i} className="flex items-center justify-between py-2 border-b border-border">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-muted" />
                <div className="space-y-2">
                  <div className="h-4 w-32 bg-muted rounded" />
                  <div className="h-3 w-20 bg-muted rounded" />
                </div>
              </div>
              <div className="h-6 w-24 bg-muted rounded-full" />
              <div className="h-8 w-20 bg-muted rounded-lg" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
