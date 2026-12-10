'use client';
import ErrorFocus from '@/components/ErrorFocus';
import { useActionState } from 'react';
import { createFirstAdmin } from './actions';

export default function Form() {
  const [state, action, pending] = useActionState(createFirstAdmin, { error: '' });
  return (
    <form action={action} className="flex flex-col gap-4">
      {state.error && <div className="alert-err">{state.error}</div>}<ErrorFocus message={state.error} nonce={state} />
      <label className="label">Your name<input name="name" className="input" required /></label>
      <label className="label">Username<input name="username" className="input" required autoComplete="username" /></label>
      <label className="label">Password (8+ characters)<input name="password" type="password" className="input" required autoComplete="new-password" /></label>
      <label className="label">Repeat password<input name="password2" type="password" className="input" required autoComplete="new-password" /></label>
      <button className="btn btn-primary" disabled={pending}>Create Super Admin</button>
    </form>
  );
}
