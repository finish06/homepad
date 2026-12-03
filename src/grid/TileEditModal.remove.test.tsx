import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import TileEditModal from './TileEditModal';
import { fetchIcon, updateService, type Category, type Service } from '../api';

// SPEC-remove-tile §4.2, §4.3 (#801) — "Remove app" in the tile edit dialog and
// its inline confirm. The dialog only asks; the removal itself (optimistic,
// rollback, focus) belongs to AppGrid (app-grid-remove-tile.test.tsx).

vi.mock('../api', () => ({
  updateService: vi.fn(),
  uploadIcon: vi.fn(),
  deleteIcon: vi.fn(),
  fetchIcon: vi.fn(),
}));

expect.extend(toHaveNoViolations);

afterEach(() => vi.clearAllMocks());

const cats: Category[] = [{ id: 'c1', name: 'Media', sortIndex: 0, layoutRow: 0, layoutColOrder: 0, layoutWidthPct: 100 }];
const service: Service = {
  id: 'S1', slug: 'sonarr', name: 'Sonarr', url: 'https://sonarr.x', description: '', icon: '',
  status: 'UP', favorite: false, iconLight: false, iconDark: false, categoryId: 'c1', categoryName: 'Media', gatus_key: '',
};

function renderModal() {
  const onClose = vi.fn();
  const onRemove = vi.fn();
  const utils = render(
    <TileEditModal
      service={service}
      categories={cats}
      theme="light"
      onClose={onClose}
      onPatch={vi.fn()}
      onToast={vi.fn()}
      onRemove={onRemove}
    />,
  );
  return { ...utils, onClose, onRemove };
}

describe('SPEC-remove-tile — Remove app in the edit dialog', () => {
  it('AC-001 — the footer has a keyboard-reachable "Remove app" button', async () => {
    renderModal();
    const btn = await screen.findByRole('button', { name: 'Remove app' });
    expect(btn).toHaveAttribute('type', 'button');
    expect(btn).toHaveAttribute('data-testid', 'tile-remove');
    expect(btn).not.toBeDisabled();
    expect(btn.tabIndex).toBe(0);
  });

  it('AC-002 — pressing it asks first, naming the SAVED name, with Keep focused and no request', async () => {
    const u = userEvent.setup();
    const { onRemove } = renderModal();
    // An unsaved title edit doesn't change what the confirm names.
    const title = screen.getByTestId('tile-field-title');
    await u.clear(title);
    await u.type(title, 'Something else');
    await u.click(screen.getByRole('button', { name: 'Remove app' }));
    const strip = screen.getByRole('alertdialog', { name: 'Remove Sonarr' });
    expect(strip).toHaveTextContent('Remove Sonarr? It goes from every dashboard in the household.');
    expect(screen.getByTestId('tile-remove-keep')).toHaveFocus();
    expect(onRemove).not.toHaveBeenCalled();
    expect(updateService).not.toHaveBeenCalled();
    // The discard question isn't asked on top of it.
    expect(screen.queryByTestId('tile-discard-confirm')).toBeNull();
  });

  it('AC-003 — Keep closes the confirm with no request; focus back on "Remove app"', async () => {
    const u = userEvent.setup();
    const { onRemove, onClose } = renderModal();
    await u.click(screen.getByRole('button', { name: 'Remove app' }));
    await u.click(screen.getByTestId('tile-remove-keep'));
    expect(screen.queryByTestId('tile-remove-confirm')).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove app' })).toHaveFocus();
    expect(screen.getByTestId('tile-edit-modal')).toBeInTheDocument();
    expect(onRemove).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('AC-003 — Escape while the confirm is up means Keep, not close', async () => {
    const u = userEvent.setup();
    const { onRemove, onClose } = renderModal();
    await u.click(screen.getByRole('button', { name: 'Remove app' }));
    await u.keyboard('{Escape}');
    expect(screen.queryByTestId('tile-remove-confirm')).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove app' })).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it('AC-004 — confirming hands the service up once and saves nothing', async () => {
    const u = userEvent.setup();
    const { onRemove } = renderModal();
    await u.click(screen.getByRole('button', { name: 'Remove app' }));
    await u.click(screen.getByTestId('tile-remove-yes'));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith(service);
    expect(updateService).not.toHaveBeenCalled();
  });

  it('keyboard only: Tab reaches Remove, Enter asks, Enter on Keep keeps', async () => {
    const u = userEvent.setup();
    const { onRemove } = renderModal();
    // R6: the dialog puts focus on Title once it has opened; start after that.
    await waitFor(() => expect(screen.getByTestId('tile-field-title')).toHaveFocus());
    screen.getByRole('button', { name: 'Remove app' }).focus();
    await u.keyboard('{Enter}');
    expect(screen.getByTestId('tile-remove-keep')).toHaveFocus();
    await u.keyboard('{Enter}');
    expect(screen.queryByTestId('tile-remove-confirm')).toBeNull();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it('Enter in a field while the confirm is up saves nothing (no PATCH racing the DELETE)', async () => {
    const u = userEvent.setup();
    renderModal();
    const title = screen.getByTestId('tile-field-title');
    await u.type(title, ' X');
    await u.click(screen.getByRole('button', { name: 'Remove app' }));
    title.focus();
    await u.keyboard('{Enter}');
    expect(updateService).not.toHaveBeenCalled();
  });

  it('close with the confirm up on a dirty form shows the discard question at once', async () => {
    const u = userEvent.setup();
    const { onClose } = renderModal();
    await u.type(screen.getByTestId('tile-field-title'), ' X');
    await u.click(screen.getByRole('button', { name: 'Remove app' }));
    await u.click(screen.getByTestId('tile-edit-close'));
    expect(screen.queryByTestId('tile-remove-confirm')).toBeNull();
    expect(screen.getByTestId('tile-discard-confirm')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('close with the confirm up on a clean form closes the dialog', async () => {
    const u = userEvent.setup();
    const { onClose, onRemove } = renderModal();
    await u.click(screen.getByRole('button', { name: 'Remove app' }));
    await u.click(screen.getByTestId('tile-edit-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onRemove).not.toHaveBeenCalled();
  });

  it('Remove is disabled while an icon upload, fetch or delete is in flight', async () => {
    vi.mocked(fetchIcon).mockReturnValue(new Promise(() => {}));
    const u = userEvent.setup();
    renderModal();
    await u.click(screen.getByTestId('tile-icon-fetch'));
    expect(screen.getByRole('button', { name: 'Remove app' })).toBeDisabled();
  });

  it('one question at a time: "Remove {tab} icon" closes the app\'s remove strip', async () => {
    const u = userEvent.setup();
    const { onRemove } = renderModal();
    await u.click(screen.getByRole('button', { name: 'Remove app' }));
    expect(screen.getByTestId('tile-remove-confirm')).toBeInTheDocument();
    await u.click(screen.getByTestId('tile-icon-remove'));
    expect(screen.getByTestId('tile-icon-remove-confirm')).toBeInTheDocument();
    expect(screen.queryByTestId('tile-remove-confirm')).toBeNull();
    expect(screen.getByTestId('tile-icon-remove-no')).toHaveFocus();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it('without onRemove (older callers) there is no Remove button', async () => {
    render(<TileEditModal service={service} categories={cats} theme="light" onClose={vi.fn()} onPatch={vi.fn()} onToast={vi.fn()} />);
    await screen.findByTestId('tile-edit-modal');
    expect(screen.queryByTestId('tile-remove')).toBeNull();
  });

  it('AC-012 — jest-axe finds no violations with the confirm up', async () => {
    const u = userEvent.setup();
    renderModal();
    await u.click(screen.getByRole('button', { name: 'Remove app' }));
    // Scoped to the strip: the dialog's own <form role="dialog"> has a
    // pre-existing aria-allowed-role finding that this spec doesn't touch.
    expect(await axe(screen.getByTestId('tile-remove-confirm'))).toHaveNoViolations();
  });
});
