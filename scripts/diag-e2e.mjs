import { chromium } from 'playwright';

const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ geolocation: { latitude: 24.7136, longitude: 46.6753, accuracy: 20 }, permissions: ['geolocation'] });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('requestfailed', (r) => logs.push(`[reqfail] ${r.url()} ${r.failure()?.errorText}`));

await page.goto('http://localhost:3007/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2000);
console.log('LOGIN url', page.url(), 'hasEmail', await page.locator('input[type=email]').count());
await page.locator('input[type=email]').fill(EMAIL);
await page.locator('#login-password').fill(PASSWORD);
await page.locator('button[type=submit]').click();
await page.waitForTimeout(4000);
console.log('AFTER LOGIN url', page.url());
await page.goto('http://localhost:3007/people', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(9000);
console.log('PEOPLE url', page.url());
const body = await page.evaluate(() => document.body.innerText.slice(0, 400));
console.log('BODY:', JSON.stringify(body));
console.log('CHECKIN buttons', await page.getByRole('button', { name: 'Check in' }).count());
console.log('--- LOGS ---');
for (const l of logs.slice(0, 40)) console.log(l);
await browser.close();