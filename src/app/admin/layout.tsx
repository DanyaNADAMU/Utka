import { auth } from '@/auth';
import { notFound } from 'next/navigation';
import AdminSidebar from '@/components/AdminSidebar';
import { TrafficStreamProvider } from '@/components/TrafficStreamContext';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();

  // Stealth: if not authenticated or not admin, return 404
  if (!session?.user || (session.user as { role?: string }).role !== 'ADMIN') {
    notFound();
  }

  return (
    <TrafficStreamProvider>
      <div className="min-h-screen md:h-screen bg-background text-foreground flex flex-col md:flex-row md:overflow-hidden">
        <AdminSidebar userEmail={session.user.email as string} />

        <main className="flex-1 p-4 md:p-6 lg:p-8 md:overflow-y-auto overflow-x-hidden">
          <div className="w-full max-w-[1600px] mx-auto">
            {children}
          </div>
        </main>
      </div>
    </TrafficStreamProvider>
  );
}
