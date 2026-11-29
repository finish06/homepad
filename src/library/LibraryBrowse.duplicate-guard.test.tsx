import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LibraryBrowse from './LibraryBrowse';
import { addFromLibrary, listLibrary, type LibraryOffer, type Service } from '../api';
import { ThemeProvider } from '../theme/theme';

// #801 — prevent new duplicates. Prod collected five duplicate tiles, all added
// from the library. Adding an app that is already on the dashboard (the server's
// `added` hint, which is keyed on source_library_id, or a tile with the same
// URL) now warns first and adds only when the user confirms. A second copy stays
// possible on purpose (archived v9 D6: two tiles of one app can be legitimate).

vi.mock('../api', () => ({
  listLibrary: vi.fn(),
  addFromLibrary: vi.fn(),
}));

const offer = (id: string, name: string, url: string, added: boolean, sortIndex: number): LibraryOffer => ({
  id, name, url, icon: '', description: '', suggestedCategory: '', sortIndex, added,
});
const OFFERS: LibraryOffer[] = [
  offer('L1', 'Jellyfin', 'https://jf.x', false, 0),
  offer('L2', 'Mylar', 'https://mylar.x', true, 1),
  offer('L3', 'Fleet Feed', 'https://fleet.x/', false, 2),
];
const tile = (id: string, name: string, url: string): Service =>
  ({ id, name, url, slug: id, description: '', icon: '', status: 'UNKNOWN', favorite: false, iconLight: false, iconDark: false }) as Service;
const NEW_SERVICE = tile('s9', 'Mylar', 'https://mylar.x');

function renderBrowse(dashboard?: Service[]) {
  return render(
    <ThemeProvider userPref="light">
      <LibraryBrowse onClose={vi.fn()} onAdded={vi.fn()} onCustomAdd={vi.fn()} dashboard={dashboard} />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  vi.mocked(listLibrary).mockResolvedValue(OFFERS);
  vi.mocked(addFromLibrary).mockResolvedValue({ ok: true, status: 201, service: NEW_SERVICE });
});
afterEach(() => vi.clearAllMocks());

describe('#801 AC-5 — adding an app already on the dashboard warns first', () => {
  it('AC-5 — pressing Added on an already-added offer warns, naming the app, and adds nothing yet', async () => {
    const u = userEvent.setup();
    renderBrowse();
    await u.click(await screen.findByTestId('library-added-L2'));
    const warn = await screen.findByTestId('library-dup-warn-L2');
    expect(warn).toHaveTextContent('Mylar is already on your dashboard. Add another?');
    expect(within(warn).getByTestId('library-dup-cancel-L2')).toHaveFocus();
    expect(addFromLibrary).not.toHaveBeenCalled();
  });

  it('AC-5 — cancelling the warning adds nothing and puts the Added button back', async () => {
    const u = userEvent.setup();
    renderBrowse();
    await u.click(await screen.findByTestId('library-added-L2'));
    await u.click(await screen.findByTestId('library-dup-cancel-L2'));
    expect(screen.queryByTestId('library-dup-warn-L2')).not.toBeInTheDocument();
    expect(screen.getByTestId('library-added-L2')).toHaveFocus();
    expect(addFromLibrary).not.toHaveBeenCalled();
  });

  it('AC-5 — confirming "Add another" adds the second copy', async () => {
    const u = userEvent.setup();
    renderBrowse();
    await u.click(await screen.findByTestId('library-added-L2'));
    await u.click(await screen.findByTestId('library-dup-confirm-L2'));
    await waitFor(() => expect(addFromLibrary).toHaveBeenCalledWith('L2', undefined));
    expect(addFromLibrary).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('library-dup-warn-L2')).not.toBeInTheDocument();
  });

  it('AC-5 — after a first Add, a second press on the same row warns instead of adding again', async () => {
    const u = userEvent.setup();
    renderBrowse();
    await u.click(await screen.findByTestId('library-add-L1'));
    await waitFor(() => expect(addFromLibrary).toHaveBeenCalledTimes(1));
    await u.click(await screen.findByTestId('library-added-L1'));
    expect(await screen.findByTestId('library-dup-warn-L1')).toBeInTheDocument();
    expect(addFromLibrary).toHaveBeenCalledTimes(1);
  });

  it('AC-5 — an offer not on the dashboard still adds in one press', async () => {
    const u = userEvent.setup();
    renderBrowse([tile('s1', 'Other', 'https://other.x')]);
    await u.click(await screen.findByTestId('library-add-L1'));
    await waitFor(() => expect(addFromLibrary).toHaveBeenCalledWith('L1', undefined));
    expect(screen.queryByTestId('library-dup-warn-L1')).not.toBeInTheDocument();
  });
});

describe('#801 AC-6 — the same URL already on the dashboard counts as added', () => {
  it('AC-6 — an offer whose URL matches a tile reads as Added and warns before adding', async () => {
    const u = userEvent.setup();
    // Case and a trailing slash don't make it a different app.
    renderBrowse([tile('s1', 'My Jellyfin', 'HTTPS://JF.X/')]);
    await u.click(await screen.findByTestId('library-added-L1'));
    expect(await screen.findByTestId('library-dup-warn-L1')).toHaveTextContent(
      'Jellyfin is already on your dashboard. Add another?',
    );
    expect(addFromLibrary).not.toHaveBeenCalled();
  });

  it('AC-6 — a trailing slash on the offer URL matches too', async () => {
    renderBrowse([tile('s1', 'Fleet', 'https://fleet.x')]);
    expect(await screen.findByTestId('library-added-L3')).toBeInTheDocument();
    expect(screen.queryByTestId('library-add-L3')).not.toBeInTheDocument();
  });
});
