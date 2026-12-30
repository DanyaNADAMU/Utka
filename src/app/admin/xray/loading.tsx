export default function AdminXrayLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div>
        <div className="h-8 w-44 bg-muted rounded-lg" />
        <div className="h-4 w-72 bg-muted rounded mt-2" />
      </div>

      <div className="p-6 rounded-2xl bg-card border border-border space-y-4">
        <div className="h-5 w-40 bg-muted rounded" />
        <div className="h-96 w-full bg-background rounded-xl border border-border" />
        <div className="flex justify-end gap-4">
          <div className="h-10 w-28 bg-muted rounded-xl" />
          <div className="h-10 w-36 bg-muted rounded-xl" />
        </div>
      </div>
    </div>
  );
}
