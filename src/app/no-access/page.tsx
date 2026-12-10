import Link from 'next/link';
export default function NoAccess() {
  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="card-pad max-w-md text-center flex flex-col gap-3">
        <h1>No access</h1>
        <p className="muted text-sm">Your role does not allow this page. Ask the Super Admin to give your role this permission.</p>
        <Link href="/dashboard" className="btn btn-primary">Go to dashboard</Link>
      </div>
    </main>
  );
}
