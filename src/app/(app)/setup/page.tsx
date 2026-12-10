import { requireUser } from '@/lib/auth';
import { currentProject } from '@/lib/project';
import Wizard from './Wizard';

export default async function SetupPage() {
  await requireUser('settings.manage');
  const p = await currentProject();
  return <Wizard first={!p} />;
}
