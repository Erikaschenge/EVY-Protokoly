import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { can, ROLE_LABEL, type Permission } from '../lib/permissions';
import { useSession } from '../lib/session';
import { Shell } from './Shell';

/** Zobrazí obsah iba používateľovi s daným oprávnením. */
export function RequirePermission({ permission, title, children }: { permission: Permission; title: string; children: ReactNode }) {
  const user = useSession();
  if (can(user, permission)) return <>{children}</>;
  return (
    <Shell title={title}>
      <div className="notice">
        <p>
          Na túto stránku nemáte oprávnenie{user ? ` (vaša rola: ${ROLE_LABEL[user.role]})` : ''}. Ak ho potrebujete, obráťte sa na
          administrátora.
        </p>
        <Link to="/">Späť na úvod</Link>
      </div>
    </Shell>
  );
}
