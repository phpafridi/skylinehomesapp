'use client';
import ErrorFocus from '@/components/ErrorFocus';
import { useActionState } from 'react';
import { login } from './actions';

export default function LoginForm() {
  const [state, action, pending] = useActionState(login, { error: '' });
  return (
    <form action={action} className="flex flex-col gap-4">
      {state.error && <div className="alert-err">{state.error}</div>}<ErrorFocus message={state.error} nonce={state} />
      <label className="label">Username<input name="username" className="input" autoComplete="username" required autoFocus /></label>
      <label className="label">Password<input name="password" type="password" className="input" autoComplete="current-password" required /></label>
      <button className="btn btn-primary" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}
