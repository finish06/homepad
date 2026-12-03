import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ServiceForm from './ServiceForm';
import { assignCategory, createService, updateService, type Category, type Service } from '../api';

vi.mock('../api', () => ({
  createService: vi.fn(),
  updateService: vi.fn(),
  assignCategory: vi.fn(),
}));

const noop = () => {};

const cats: Category[] = [
  { id: 'c1', name: 'Media', sortIndex: 0, layoutRow: 0, layoutColOrder: 0, layoutWidthPct: 100 },
  { id: 'c2', name: 'Tools', sortIndex: 1, layoutRow: 1, layoutColOrder: 0, layoutWidthPct: 100 },
];

function svc(overrides: Partial<Service> = {}): Service {
  return {
    id: 'S1',
    name: 'Plex',
    slug: 'plex',
    url: 'https://plex.x',
    description: '',
    icon: '',
    status: 'UNKNOWN',
    favorite: false,
    iconLight: false,
    iconDark: false,
    ...overrides,
  };
}

function renderForm(service?: Service, categories: Category[] = []) {
  return render(
    <ServiceForm service={service} categories={categories} onClose={noop} onSaved={noop} />,
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

// SPEC-design-system-v2-migration R6 (U-4) — was the shared launcher-panel
// chrome (#94). Add app is now the registry dialog (FormDialog): a bottom sheet
// below 640px, a centred dialog from 640px, with the fields scrolling and the
// footer pinned, the same shell as the tile editor.
describe('ServiceForm is the registry dialog (#94 → R6)', () => {
  it('a labelled modal dialog on the registry dialog, the form inside', () => {
    renderForm();
    const dialog = screen.getByRole('dialog', { name: 'Add app' });
    expect(dialog).toHaveAttribute('data-slot', 'dialog-content');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('Adds a new app to the shared library.');
    expect(dialog).toContainElement(screen.getByTestId('service-form'));
    // The registry overlay veils the page.
    expect(document.querySelector('[data-slot="dialog-overlay"]')).not.toBeNull();
  });

  it('a bottom sheet below 640px, a centred dialog from 640px', () => {
    renderForm();
    const dialog = screen.getByRole('dialog', { name: 'Add app' });
    expect(dialog).toHaveClass('bottom-0', 'rounded-t-xl', 'sm:top-1/2', 'sm:-translate-y-1/2', 'sm:max-w-lg');
  });

  it('only the fields scroll; the footer with Add app is pinned', () => {
    renderForm();
    const body = document.querySelector('[data-slot="form-dialog-body"]')!;
    const footer = document.querySelector('[data-slot="form-dialog-footer"]')!;
    expect(body).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto');
    expect(footer).toHaveClass('shrink-0');
    expect(footer).toContainElement(screen.getByTestId('form-submit'));
    expect(screen.getByTestId('form-submit')).toHaveTextContent('Add app');
  });

  it('all seven fields, in Kare\'s order, each labelled, 16px inputs', () => {
    renderForm(undefined, cats);
    const order = ['Name', 'Slug', 'URL', 'Category', 'Description', 'Icon URL', 'Gatus key'];
    const fields = order.map((l) => screen.getByLabelText(l));
    for (let i = 1; i < fields.length; i++) {
      expect(fields[i - 1].compareDocumentPosition(fields[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    for (const f of fields) expect(f).toHaveClass('text-base');
  });

  it('focus starts in Name', async () => {
    renderForm();
    await waitFor(() => expect(screen.getByTestId('field-name')).toHaveFocus());
  });

  it('Escape and the ✕ close it', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ServiceForm onClose={onClose} onSaved={noop} />);
    await waitFor(() => expect(screen.getByTestId('field-name')).toHaveFocus());
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId('form-close'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('ServiceForm slug auto-fill (#78)', () => {
  it('derives the slug from the name as the user types in add mode', async () => {
    const user = userEvent.setup();
    renderForm();
    const name = screen.getByTestId('field-name') as HTMLInputElement;
    const slug = screen.getByTestId('field-slug') as HTMLInputElement;

    await user.type(name, 'Plex Media Server');

    expect(slug.value).toBe('plex-media-server');
  });

  it('stops auto-filling once the admin edits the slug by hand', async () => {
    const user = userEvent.setup();
    renderForm();
    const name = screen.getByTestId('field-name') as HTMLInputElement;
    const slug = screen.getByTestId('field-slug') as HTMLInputElement;

    await user.type(name, 'Plex');
    expect(slug.value).toBe('plex');

    // Admin overrides the slug, then keeps editing the name.
    await user.clear(slug);
    await user.type(slug, 'custom');
    await user.type(name, ' Media');

    expect(slug.value).toBe('custom');
  });

  it('never auto-overwrites an existing slug in edit mode', async () => {
    const user = userEvent.setup();
    renderForm(svc());
    const name = screen.getByTestId('field-name') as HTMLInputElement;
    const slug = screen.getByTestId('field-slug') as HTMLInputElement;

    await user.type(name, ' Media Server');

    expect(slug.value).toBe('plex');
  });
});

describe('ServiceForm category selector (#84)', () => {
  it('A84 — offers an Uncategorized option plus every admin category', () => {
    renderForm(undefined, cats);
    const select = screen.getByTestId('field-category') as HTMLSelectElement;
    const labels = Array.from(select.options).map((o) => o.textContent);
    expect(labels).toEqual(['Uncategorized', 'Media', 'Tools']);
    // Defaults to Uncategorized on add.
    expect(select.value).toBe('');
  });

  it('A84 — files a new app under the chosen category on add', async () => {
    const user = userEvent.setup();
    vi.mocked(createService).mockResolvedValue({
      ok: true,
      status: 201,
      service: svc({ id: 'S9', name: 'Sonarr', slug: 'sonarr', categoryId: null }),
    });
    vi.mocked(assignCategory).mockResolvedValue({
      ok: true,
      status: 200,
      service: svc({ id: 'S9', name: 'Sonarr', slug: 'sonarr', categoryId: 'c2', categoryName: 'Tools' }),
    });
    const onSaved = vi.fn();
    render(<ServiceForm categories={cats} onClose={noop} onSaved={onSaved} />);

    await user.type(screen.getByTestId('field-name'), 'Sonarr');
    await user.type(screen.getByTestId('field-url'), 'https://son.x');
    await user.selectOptions(screen.getByTestId('field-category'), 'c2');
    await user.click(screen.getByTestId('form-submit'));

    await waitFor(() => expect(assignCategory).toHaveBeenCalledWith('S9', 'c2'));
    expect(onSaved).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'S9', categoryId: 'c2' }),
      'add',
    );
  });

  it('A84 — leaves a new app uncategorized when no category is chosen', async () => {
    const user = userEvent.setup();
    vi.mocked(createService).mockResolvedValue({
      ok: true,
      status: 201,
      service: svc({ id: 'S9', name: 'Sonarr', slug: 'sonarr', categoryId: null }),
    });
    const onSaved = vi.fn();
    render(<ServiceForm categories={cats} onClose={noop} onSaved={onSaved} />);

    await user.type(screen.getByTestId('field-name'), 'Sonarr');
    await user.type(screen.getByTestId('field-url'), 'https://son.x');
    await user.click(screen.getByTestId('form-submit'));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.anything(), 'add'));
    expect(assignCategory).not.toHaveBeenCalled();
  });

  it('A84 — prefills the current category in edit mode and reassigns on change', async () => {
    const user = userEvent.setup();
    vi.mocked(updateService).mockResolvedValue({
      ok: true,
      status: 200,
      service: svc({ categoryId: 'c1', categoryName: 'Media' }),
    });
    vi.mocked(assignCategory).mockResolvedValue({
      ok: true,
      status: 200,
      service: svc({ categoryId: 'c2', categoryName: 'Tools' }),
    });
    const onSaved = vi.fn();
    render(
      <ServiceForm
        service={svc({ categoryId: 'c1', categoryName: 'Media' })}
        categories={cats}
        onClose={noop}
        onSaved={onSaved}
      />,
    );

    const select = screen.getByTestId('field-category') as HTMLSelectElement;
    expect(select.value).toBe('c1');

    await user.selectOptions(select, 'c2');
    await user.click(screen.getByTestId('form-submit'));

    await waitFor(() => expect(assignCategory).toHaveBeenCalledWith('S1', 'c2'));
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ categoryId: 'c2' }), 'edit');
  });

  it('A84 — skips the extra assign call when the category is unchanged in edit mode', async () => {
    const user = userEvent.setup();
    vi.mocked(updateService).mockResolvedValue({
      ok: true,
      status: 200,
      service: svc({ categoryId: 'c1', categoryName: 'Media' }),
    });
    const onSaved = vi.fn();
    render(
      <ServiceForm
        service={svc({ categoryId: 'c1', categoryName: 'Media' })}
        categories={cats}
        onClose={noop}
        onSaved={onSaved}
      />,
    );

    await user.click(screen.getByTestId('form-submit'));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.anything(), 'edit'));
    expect(assignCategory).not.toHaveBeenCalled();
  });
});

// #87 — the technical fields (Slug, Icon URL, Gatus key) are unexplained, so
// each carries example/hint placeholder copy shown while empty.
describe('ServiceForm field placeholder copy (#87)', () => {
  it('gives the slug field an example placeholder', () => {
    renderForm();
    expect(screen.getByTestId('field-slug')).toHaveAttribute(
      'placeholder',
      'e.g. plex-media-server',
    );
  });

  it('gives the icon URL field an example placeholder', () => {
    renderForm();
    expect(screen.getByTestId('field-icon')).toHaveAttribute(
      'placeholder',
      'e.g. https://cdn.example.com/plex.png',
    );
  });

  it('gives the gatus key field an explanatory placeholder in add mode', () => {
    renderForm();
    expect(screen.getByTestId('field-gatus_key')).toHaveAttribute(
      'placeholder',
      'e.g. plex — its Gatus monitor key',
    );
  });

  it('keeps the leave-blank gatus key placeholder in edit mode', () => {
    renderForm(svc());
    expect(screen.getByTestId('field-gatus_key')).toHaveAttribute(
      'placeholder',
      'leave blank to keep current',
    );
  });
});
