import { requestNavigation } from '@/lib/navigation-guard';

// A single guard decision can be shared by several callers. Only its initiator
// may actually navigate, even when a shortcut races a link or a closing dialog.
let pending = false;

export async function requestLearnerNavigation(onStart?: () => void): Promise<boolean> {
  if (pending) return false;
  pending = true;
  try {
    onStart?.();
    return await requestNavigation();
  } finally {
    pending = false;
  }
}
