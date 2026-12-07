import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import type { Language } from '../src/domain/types';
import { Database } from '../src/storage/db';
import { AppStore } from '../src/storage/store';

let stores: AppStore[] = [];
let factory: IDBFactory;

async function open(language: Language) {
  const store = await AppStore.open(language, await Database.open('ui', factory), 5);
  stores.push(store);
  return store;
}

async function start(language: Language = 'en') {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([language === 'fi' ? 'fi-FI' : 'en-GB']);
  const user = userEvent.setup();
  render(<App open={open} />);
  await screen.findByRole('navigation', { name: language === 'fi' ? 'Päävalikko' : 'Main navigation' });
  return user;
}

beforeEach(() => {
  factory = new IDBFactory();
  stores = [];
  window.location.hash = '';
  vi.spyOn(window, 'fetch').mockRejectedValue(new Error('offline'));
});

describe('application', () => {
  it('starts in the browser language with an empty list page', async () => {
    await start('fi');
    expect(screen.getByRole('heading', { level: 1, name: 'Hinnastot' })).toBeInTheDocument();
    expect(screen.getByText('Ei vielä hinnastoja')).toBeInTheDocument();
    // The language is set on the page in an effect, which may run just after the first paint.
    await waitFor(() => expect(document.documentElement.lang).toBe('fi'));
  });

  it('loads the samples and opens one in the editor with a live preview', async () => {
    const user = await start('en');
    await user.click(screen.getByRole('button', { name: 'Load sample price lists' }));
    const link = await screen.findByRole('link', { name: /^Cleaning services/ });
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    await user.click(link);

    const name = await screen.findByLabelText('Price list name');
    expect(name).toHaveValue(`Cleaning services ${new Date().getFullYear() + 1}`);
    const preview = screen.getByRole('region', { name: 'Preview' });
    await waitFor(() => expect(within(preview).getByText('Regular cleaning')).toBeInTheDocument());
    expect(within(preview).getByText('€52.00')).toBeInTheDocument();
  });

  it('updates the preview and the computed price while typing, and saves', async () => {
    const user = await start('en');
    await user.click(screen.getByRole('button', { name: 'Load sample price lists' }));
    await user.click(await screen.findByRole('link', { name: /^Cleaning services/ }));
    const price = (await screen.findAllByLabelText('Price including VAT'))[0]!;
    await user.clear(price);
    await user.type(price, '1,234');
    expect(price).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Enter an amount, such as 12.50')).toBeInTheDocument();

    await user.clear(price);
    await user.type(price, '62,75');
    expect(price).not.toHaveAttribute('aria-invalid');
    const preview = screen.getByRole('region', { name: 'Preview' });
    await waitFor(() => expect(within(preview).getByText('€62.75')).toBeInTheDocument());
    expect(screen.getByText('Excl. VAT €50.00')).toBeInTheDocument();

    await act(() => stores[0]!.flush());
    const reopened = await AppStore.open('en', await Database.open('ui', factory));
    const row = reopened.data.priceLists.find((l) => l.name.startsWith('Cleaning'))!.categories[0]!.rows[0]!;
    expect(row.price).toBe(6275);
  });

  it('adds a category and a row', async () => {
    const user = await start('en');
    await user.click(screen.getAllByRole('button', { name: 'New price list' })[0]!);
    await user.click(await screen.findByRole('button', { name: 'Add category' }));
    await user.type(screen.getByPlaceholderText('Category name'), 'Repairs');
    await user.click(screen.getByRole('button', { name: 'Add row' }));
    await user.type(screen.getByLabelText('Product or service'), 'Screen replacement');
    await user.clear(screen.getByLabelText('Price including VAT'));
    await user.type(screen.getByLabelText('Price including VAT'), '89');
    const preview = screen.getByRole('region', { name: 'Preview' });
    await waitFor(() => expect(within(preview).getByText('Screen replacement')).toBeInTheDocument());
    expect(within(preview).getByText('Repairs')).toBeInTheDocument();
    expect(within(preview).getByText('€89.00')).toBeInTheDocument();
  });

  it('imports CSV rows after showing what will be skipped', async () => {
    const user = await start('en');
    await user.click(screen.getAllByRole('button', { name: 'New price list' })[0]!);
    await user.click((await screen.findAllByRole('button', { name: 'Import CSV' }))[0]!);
    const dialog = screen.getByRole('dialog', { name: 'Import rows from CSV' });
    const file = new File(['Category,Name,Price,VAT\nParts,Battery,49.90,25.5\nParts,,10,25.5\n'], 'parts.csv', { type: 'text/csv' });
    await user.upload(within(dialog).getByTestId('csv-file'), file);
    expect(await within(dialog).findByText('Ready to import: 1 rows in categories: 1.')).toBeInTheDocument();
    expect(within(dialog).getByText(/Line 3/)).toHaveTextContent('Line 3: the name is missing');
    await user.click(within(dialog).getByRole('button', { name: 'Import 1 rows' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('Battery')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Parts')).toBeInTheDocument();
  });

  it('refuses an SVG logo', async () => {
    const user = await start('en');
    await user.click(screen.getByRole('link', { name: 'Company' }));
    const input = await screen.findByTestId('logo-file');
    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], 'logo.png', { type: 'image/png' });
    await user.upload(input, svg);
    expect(await screen.findByRole('alert')).toHaveTextContent('Only PNG and JPEG images can be used.');
    expect(screen.getByText('No logo')).toBeInTheDocument();
  });

  it('switches the language of the application', async () => {
    const user = await start('en');
    await user.selectOptions(screen.getByLabelText('Language'), 'fi');
    expect(await screen.findByRole('heading', { level: 1, name: 'Hinnastot' })).toBeInTheDocument();
    await waitFor(() => expect(document.documentElement.lang).toBe('fi'));
  });

  it('asks before deleting a price list', async () => {
    const user = await start('en');
    await user.click(screen.getByRole('button', { name: 'Load sample price lists' }));
    const deleteButton = await screen.findByRole('button', { name: /^Delete Cleaning services/ });
    await user.click(deleteButton);
    const dialog = screen.getByRole('dialog', { name: 'Delete price list?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    await user.click(deleteButton);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(2));
  });

  it('shows a message when the browser storage is not available', async () => {
    render(<App open={() => Promise.reject(new Error('blocked'))} />);
    expect(await screen.findByRole('heading', { name: 'The browser storage cannot be opened' })).toBeInTheDocument();
  });
});
