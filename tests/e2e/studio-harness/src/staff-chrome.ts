import type { StaffChrome, StaffIdentity } from '../../../../src/features/staff-ui/types';
import { parseWorkspaceTheme, WORKSPACE_THEME_COOKIE } from '../../../../src/features/workspace-ui/theme';

/**
 * Browser-harness-only stand-in for `readStaffChrome()`, shared by the studio and admin harnesses.
 * The theme query parameter overrides the theme cookie.
 */
export const STAFF_FIXTURE_IDENTITY: StaffIdentity = {
  name: 'Nguyễn Thị Thanh Hương',
  email: 'huong.nguyen@vfuture.test',
  avatarUrl: null,
  initials: 'TH',
};

function cookie(name: string): string | undefined {
  return document.cookie.split('; ').find((entry) => entry.startsWith(`${name}=`))?.slice(name.length + 1);
}

export function staffChromeFixture(params = new URLSearchParams(location.search)): StaffChrome {
  return {
    theme: parseWorkspaceTheme(params.get('theme') ?? cookie(WORKSPACE_THEME_COOKIE)),
    identity: STAFF_FIXTURE_IDENTITY,
  };
}
