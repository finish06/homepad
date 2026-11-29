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

function renderBrowse(dashboard?: Service[], onClose = vi.fn()) {
  return render(
    <ThemeProvider userPref="light">
      <LibraryBrowse onClose={onClose} onAdded={vi.fn()} onCustomAdd={vi.fn()} dashboard={dashboard} />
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

describe('#801 review fixes — the warning is its own little dialog step', () => {
  it('R1 — Esc while the warning is open cancels only the warning, not the App Library', async () => {
    const u = userEvent.setup();
    const onClose = vi.fn();
    renderBrowse(undefined, onClose);
    await u.click(await screen.findByTestId('library-added-L2'));
    await screen.findByTestId('library-dup-warn-L2');
    await u.keyboard('{Escape}');
    expect(screen.queryByTestId('library-dup-warn-L2')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('library-added-L2')).toHaveFocus();
    // A second Esc, with no warning up, closes the Library as before.
    await u.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('R7 — a warning whose row leaves the view is cleared, so it does not reappear', async () => {
    const u = userEvent.setup();
    renderBrowse();
    await u.click(await screen.findByTestId('library-added-L2'));
    await screen.findByTestId('library-dup-warn-L2');
    const filter = screen.getByLabelText('Filter the App Library');
    await u.type(filter, 'jelly');
    expect(screen.queryByTestId('library-dup-warn-L2')).not.toBeInTheDocument();
    await u.clear(filter);
    expect(screen.queryByTestId('library-dup-warn-L2')).not.toBeInTheDocument();
    expect(screen.getByTestId('library-added-L2')).toBeInTheDocument();
  });

  it('R7 — cancelling the warning restores focus even while another add is in flight', async () => {
    let resolve!: (r: { ok: boolean; status: number; service?: Service }) => void;
    vi.mocked(addFromLibrary).mockImplementation(() => new Promise((r) => (resolve = r)));
    const u = userEvent.setup();
    renderBrowse();
    await u.click(await screen.findByTestId('library-add-L1'));
    await u.click(screen.getByTestId('library-added-L2'));
    await u.click(await screen.findByTestId('library-dup-cancel-L2'));
    expect(screen.getByTestId('library-added-L2')).toHaveFocus();
    resolve({ ok: true, status: 201, service: tile('s8', 'Jellyfin', 'https://jf.x') });
    await waitFor(() => expect(screen.getByTestId('library-added-L1')).toBeInTheDocument());
  });
});

describe('#801 review fixes — R6, which URLs are the same app', () => {
  const matches = async (offerUrl: string, tileUrl: string) => {
    vi.mocked(listLibrary).mockResolvedValue([offer('L1', 'App', offerUrl, false, 0)]);
    const view = renderBrowse([tile('s1', 'Tile', tileUrl)]);
    await screen.findByText('App');
    const added = screen.queryByTestId('library-added-L1') !== null;
    view.unmount();
    return added;
  };

  it('R6 — scheme does not matter', async () => {
    expect(await matches('http://jf.x/web', 'https://jf.x/web')).toBe(true);
  });
  it('R6 — host case does not matter', async () => {
    expect(await matches('https://JF.example.com/web', 'https://jf.example.com/web')).toBe(true);
  });
  it('R6 — the default port and a trailing slash do not matter', async () => {
    expect(await matches('https://jf.x:443/web/', 'https://jf.x/web')).toBe(true);
    expect(await matches('http://jf.x:80', 'https://jf.x/')).toBe(true);
  });
  it('R6 — path case DOES matter (two apps behind one host)', async () => {
    expect(await matches('https://jf.x/Admin', 'https://jf.x/admin')).toBe(false);
  });
  it('R6 — query case DOES matter, and a non-default port is a different app', async () => {
    expect(await matches('https://jf.x/?app=A', 'https://jf.x/?app=a')).toBe(false);
    expect(await matches('https://jf.x:8443', 'https://jf.x')).toBe(false);
  });
});
