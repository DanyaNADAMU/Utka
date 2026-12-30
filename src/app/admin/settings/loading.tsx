export default function AdminSettingsLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div>
        <div className="h-8 w-44 bg-muted rounded-lg" />
        <div className="h-4 w-64 bg-muted rounded mt-2" />
      </div>

      <div className="p-6 rounded-2xl bg-card border border-border space-y-6 max-w-2xl">
        {[1, 2, 3].map((i) => (
          <div key={i} className="space-y-2">
            <div className="h-4 w-32 bg-muted rounded" />
            <div className="h-10 w-full bg-background rounded-xl border border-border" />
          </div>
        ))}
        <div className="h-10 w-32 bg-muted rounded-xl pt-2" />
      </div>
    </div>
  );
}
