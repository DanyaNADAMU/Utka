export default function DashLoading() {
  return (
    <div className="min-h-screen bg-background text-foreground p-4 md:p-8 flex flex-col items-center animate-pulse">
      <div className="max-w-5xl w-full space-y-6 md:space-y-8">
        {/* Header Skeleton */}
        <header className="flex flex-col md:flex-row gap-4 justify-between items-center bg-card p-4 rounded-2xl border border-border backdrop-blur-md">
          <div className="h-7 w-36 bg-muted rounded-lg" />
          <div className="flex items-center gap-4">
            <div className="h-8 w-20 bg-muted rounded-lg" />
            <div className="h-8 w-32 bg-muted rounded-lg" />
            <div className="h-9 w-20 bg-muted rounded-xl" />
          </div>
        </header>

        {/* Main Grid */}
        <main className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Left Column */}
          <div className="space-y-8">
            <div className="p-8 rounded-3xl bg-card border border-border space-y-6">
              <div className="h-6 w-40 bg-muted rounded-md" />
              <div className="space-y-4">
                <div className="h-16 w-full bg-background rounded-2xl border border-border" />
                <div className="h-16 w-full bg-background rounded-2xl border border-border" />
              </div>
            </div>

            <div className="p-8 rounded-3xl bg-card border border-border space-y-4">
              <div className="h-6 w-48 bg-muted rounded-md" />
              <div className="h-4 w-full bg-muted rounded" />
              <div className="h-12 w-full bg-background rounded-xl border border-border" />
            </div>
          </div>

          {/* Right Column (QR Codes) */}
          <div className="p-8 rounded-3xl bg-card border border-border space-y-6 flex flex-col items-center">
            <div className="h-6 w-40 bg-muted rounded-md self-start" />
            <div className="h-4 w-64 bg-muted rounded self-start" />
            <div className="w-full h-64 bg-background rounded-2xl border border-border flex items-center justify-center">
              <div className="w-44 h-44 bg-muted rounded-2xl" />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
