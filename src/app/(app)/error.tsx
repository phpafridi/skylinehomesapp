'use client';
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card-pad max-w-xl flex flex-col gap-3">
      <h1>Something went wrong</h1>
      <p className="text-sm muted">The page could not be loaded. Try again; if it keeps happening, send this code to your administrator: <b>{error.digest || 'no code'}</b></p>
      <button className="btn btn-primary self-start" onClick={reset}>Try again</button>
    </div>
  );
}
