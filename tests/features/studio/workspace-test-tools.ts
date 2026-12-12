import { fireEvent, render, screen } from '@testing-library/react';

export function openWorkspaceJson() {
  fireEvent.click(screen.getByRole('button', { name: 'Advanced tools' }));
  fireEvent.click(screen.getByRole('button', { name: 'JSON editor' }));
}

export function renderJsonWorkspace(...args: Parameters<typeof render>) {
  const result = render(...args);
  openWorkspaceJson();
  return result;
}
