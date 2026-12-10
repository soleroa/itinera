import { expect, test, type Page } from '@playwright/test';

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA');

/** Fills the form like a traveler: a destination shortcut, the origin from the suggestions, dates, budget. */
async function fillForm(page: Page, { budget = '5000', nights = 3 } = {}) {
  await page.getByRole('button', { name: 'Bariloche', exact: true }).click();
  await page.getByLabel(/Flying from/).fill('Buenos');
  await page.getByRole('option', { name: /Buenos Aires/ }).click();
  await page.getByLabel(/Depart/).fill(inDays(60));
  await page.getByLabel(/Return/).fill(inDays(60 + nights));
  await page.getByLabel(/Budget for/).fill(budget);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('plans a trip from the form to the day-by-day itinerary, and keeps it in My trips', async ({ page }) => {
  await expect(page.getByText('Your trip, planned')).toBeVisible();
  await fillForm(page);
  await page.getByRole('button', { name: 'Plan my trip' }).click();

  // Step 1: options that fit the budget.
  await expect(page.getByRole('heading', { name: 'First, pick your flight and stay.' })).toBeVisible();
  const cards = page.getByRole('article').filter({ hasText: 'Choose this trip' });
  await expect(cards.first()).toBeVisible();
  await cards.first().getByRole('button', { name: /Choose this trip/ }).click();

  // Step 2: places, starting with Google's top-rated ones.
  await expect(page.getByRole('heading', { name: 'What do you want to see?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Cerro Catedral' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove Llao Llao' }).click();
  await page.getByLabel('+ Add').fill('Mirador del Viejo');
  await page.getByLabel('+ Add').press('Enter');
  await expect(page.getByRole('button', { name: 'Remove Mirador del Viejo' })).toBeVisible();

  await page.getByRole('button', { name: /Build itinerary/ }).click();
  await expect(page.getByRole('heading', { name: 'Your itinerary.' })).toBeVisible();
  await expect(page.getByText('Start', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('01', { exact: true })).toBeVisible(); // day 1
  await expect(page.getByText('Public transport').first()).toBeVisible();
  await expect(page.getByText("We couldn't find: Mirador del Viejo.")).toBeVisible(); // Google does not know it

  // It is saved: the panel counts it, lists it, and it survives a reload.
  await page.getByRole('button', { name: /^My trips/ }).click();
  await expect(page.getByRole('heading', { name: 'My trips.' })).toBeVisible();
  await expect(page.getByText('Itinerary ready')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /^My trips/ }).click();
  await expect(page.getByText('Itinerary ready')).toBeVisible();

  // Opening it brings the itinerary back; deleting asks first.
  await page.getByRole('button', { name: /Open/ }).click();
  await expect(page.getByRole('heading', { name: 'Your itinerary.' })).toBeVisible();
  await page.getByRole('button', { name: /^My trips/ }).click();
  await page.getByRole('button', { name: /Delete trip to Bariloche/ }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText(/Nothing saved yet/)).toBeVisible();
});

test('says by how much the budget falls short, and still shows the closest options', async ({ page }) => {
  await fillForm(page, { budget: '300' });
  await page.getByRole('button', { name: 'Plan my trip' }).click();
  await expect(page.getByText('Over budget by')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'The closest we found.' })).toBeVisible();
  await expect(page.getByText(/Food, tickets and local transport are not included/)).toBeVisible();
});

test('stays only skips the origin and the days', async ({ page }) => {
  await page.getByRole('radio', { name: /Stays/ }).click();
  await expect(page.getByLabel(/Flying from/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Bariloche', exact: true }).click();
  await page.getByLabel(/Check-in/).fill(inDays(60));
  await page.getByLabel(/Check-out/).fill(inDays(63));
  await page.getByRole('button', { name: 'Search stays' }).click();
  await expect(page.getByRole('heading', { name: 'Pick where to stay.' })).toBeVisible();
  await page.getByRole('article').first().getByRole('button', { name: /Choose this trip/ }).click();
  await expect(page.getByRole('heading', { name: 'Your stay.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What do you want to see?' })).toHaveCount(0);
});

test('a country asks for a city before searching', async ({ page }) => {
  await page.getByLabel(/Where to/).fill('Ita');
  await page.getByRole('option', { name: /Italy/ }).click();
  await expect(page.getByText(/is a whole country/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Plan my trip' })).toBeDisabled();
  await page.getByRole('button', { name: '+ Rome' }).click();
  await page.getByRole('button', { name: '+ Florence' }).click();
  await expect(page.getByRole('button', { name: 'Remove Rome' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Florence' })).toBeVisible();
});

test('shares a trip by link: the recipient sees it read-only and can keep a copy', async ({ page, context, browser }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await fillForm(page);
  await page.getByRole('button', { name: 'Plan my trip' }).click();
  await page.getByRole('article').filter({ hasText: 'Choose this trip' }).first().getByRole('button', { name: /Choose this trip/ }).click();
  await expect(page.getByRole('heading', { name: 'What do you want to see?' })).toBeVisible();

  // The trip is mirrored on the server shortly after it is saved; only then can it be shared.
  const share = page.getByRole('button', { name: 'Share link' });
  await expect(share).toBeVisible({ timeout: 10_000 });
  await share.click();
  await expect(page.getByRole('button', { name: /Link copied/ })).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/\/\?t=[0-9a-f-]{36}$/);

  // Someone else, with a clean browser, opens the link.
  const guest = await browser.newContext({ baseURL: new URL(link).origin });
  const guestPage = await guest.newPage();
  await guestPage.goto(link);
  await expect(guestPage.getByText(/A trip shared with you/)).toBeVisible();
  await expect(guestPage.getByRole('heading', { name: 'What do you want to see?' })).toBeVisible();
  expect(await guestPage.evaluate(() => localStorage.getItem('itinera.savedTrips.v1'))).toBeNull();

  await guestPage.getByRole('button', { name: 'Save to My trips' }).click();
  await expect(guestPage.getByRole('button', { name: /Saved to My trips/ })).toBeDisabled();
  await guestPage.getByRole('button', { name: 'Plan your own', exact: true }).click();
  await expect(guestPage.getByRole('button', { name: /My trips \(1\)/ })).toBeVisible();
  await guest.close();
});

test('a wrong share link explains itself and leads back to planning', async ({ page }) => {
  await page.goto('/?t=3f1c2a8e-9b1d-4c55-8a39-0f6d7b2e4a10');
  await expect(page.getByText('This link is wrong or the trip was deleted.')).toBeVisible();
  await page.getByRole('button', { name: /Plan a trip/ }).click();
  await expect(page.getByText('Your trip, planned')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('on a several-city trip, picks the way back apart from the way out', async ({ page }) => {
  await page.getByLabel(/Where to/).fill('Ita');
  await page.getByRole('option', { name: /Italy/ }).click();
  await page.getByRole('button', { name: '+ Rome' }).click();
  await page.getByRole('button', { name: '+ Florence' }).click();
  await page.getByLabel(/Flying from/).fill('Buenos');
  await page.getByRole('option', { name: /Buenos Aires/ }).click();
  await page.getByLabel(/Depart/).fill(inDays(60));
  await page.getByLabel(/Return/).fill(inDays(66));
  await page.getByRole('button', { name: 'Plan my trip' }).click();

  await expect(page.getByRole('heading', { name: 'Pick your own flight and stay.' })).toBeVisible();
  const returns = page.getByRole('radiogroup', { name: 'Return flight' });
  await expect(returns.getByRole('radio')).toHaveCount(3);
  await expect(returns.getByRole('radio').first()).toHaveAttribute('aria-checked', 'true'); // the cheapest

  await returns.getByRole('radio', { name: /Dusk Air/ }).click();
  await expect(returns.getByRole('radio', { name: /Dusk Air/ })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Choose this trip →' }).click();

  // The boarding pass of the chosen trip shows the way back that was picked.
  await expect(page.getByText('Boarding pass')).toBeVisible();
  await expect(page.getByText(/Back: Dusk Air/)).toBeVisible();
});

test('describing the trip in words fills the form, and a non-trip is politely refused', async ({ page }) => {
  const box = page.getByLabel('Or just tell us');
  await expect(box).toBeVisible();

  await box.fill('What is the weather like in Rome?');
  await page.getByRole('button', { name: /Fill the form/ }).click();
  await expect(page.getByText(/couldn't read a trip from that/i)).toBeVisible();
  await expect(page.getByLabel(/Flying from/)).toHaveValue('');

  await box.fill('A week in Italy for two, around 6000 dollars, flying from Buenos Aires');
  await page.getByRole('button', { name: /Fill the form/ }).click();
  await expect(page.getByText('We picked Rome and Florence for Italy.')).toBeVisible();
  await expect(page.getByLabel(/Flying from/)).toHaveValue('Buenos Aires');
  await expect(page.getByLabel(/Budget for/)).toHaveValue('6000');
  await expect(page.getByRole('button', { name: 'Remove Rome' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Florence' })).toBeVisible();

  // Everything it understood is reviewable and the search works as usual.
  await page.getByRole('button', { name: 'Plan my trip' }).click();
  await expect(page.getByRole('heading', { name: 'First, pick your flight and stay.' })).toBeVisible();
});
