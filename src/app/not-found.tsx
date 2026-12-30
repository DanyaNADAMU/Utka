// The app's 404. It used to be an inline-styled white page with black text, which
// looked like nobody owned it — and on a dark screen it flashed white. It is a
// page like any other, so it gets the tokens, the type stack and both themes.
import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background px-6 text-center text-foreground">
      <div className="flex items-center gap-5">
        <h1 className="border-r border-border pr-5 text-2xl font-medium">404</h1>
        <p className="text-sm text-muted-foreground">This page could not be found.</p>
      </div>
      <Link className="text-sm text-primary underline-offset-4 hover:underline" href="/">
        Back to the dashboard
      </Link>
    </div>
  );
}
