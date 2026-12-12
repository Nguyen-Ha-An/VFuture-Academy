import { MembersDirectory } from '@/features/admin/components/MembersDirectory';
import { adminPageContext } from '@/features/admin/context';

export default async function UsersPage() {
  const context = await adminPageContext('member.read');
  return <MembersDirectory scope={context.scope} actorId={context.actor.userId} />;
}
