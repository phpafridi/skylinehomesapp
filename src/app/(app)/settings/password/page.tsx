import { requireUser } from '@/lib/auth';
import { Msg, PageHeader } from '@/components/ui';
import { changeMyPassword } from '../../users/actions';

export default async function MyPassword({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  return (
    <>
      <PageHeader title="Change my password" />
      <Msg sp={sp} />
      <form action={changeMyPassword} className="card-pad max-w-md flex flex-col gap-4">
        <label className="label">Current password<input name="current" type="password" className="input" required autoComplete="current-password" /></label>
        <label className="label">New password (8+)<input name="password" type="password" className="input" required autoComplete="new-password" /></label>
        <label className="label">Repeat new password<input name="password2" type="password" className="input" required autoComplete="new-password" /></label>
        <button className="btn btn-primary self-start">Change password</button>
      </form>
    </>
  );
}
