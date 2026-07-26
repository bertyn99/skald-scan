import { chromium } from 'playwright'

const MANGA_ID = '5315703e-e680-47c1-b2ea-aa7372ba48e6'
const CHAPTER_ID = 'af46a4c0-3f0e-4ca8-a887-372cb613d72d'
const EMAIL = 'user@skalscan.com'
const PASSWORD = 'user2026'

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage()

try {
  await page.goto('http://localhost:3001/auth/sign-in', { waitUntil: 'domcontentloaded' })
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(url => !url.pathname.includes('/auth/sign-in'), { timeout: 15000 })

  const token = await page.evaluate(() => localStorage.getItem('skald-auth-token'))
  if (!token) throw new Error('Sign-in failed: no auth token in localStorage')

  await page.goto(`http://localhost:3001/manga/${MANGA_ID}`, { waitUntil: 'domcontentloaded' })
  const downloadBtn = page.getByRole('button', { name: /Download chapter/i }).first()
  await downloadBtn.click()

  await page.waitForFunction(
    () => document.querySelector('[aria-label="Chapter available offline"]'),
    { timeout: 120000 }
  )

  await page.goto('http://localhost:3001/downloads', { waitUntil: 'domcontentloaded' })
  const downloadsText = await page.textContent('body')
  if (!downloadsText?.includes('Pandora Hearts')) {
    throw new Error('Downloads page missing cached manga')
  }

  await page.context().setOffline(true)
  await page.goto(`http://localhost:3001/read/${MANGA_ID}/${CHAPTER_ID}`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3000)

  const body = await page.textContent('body')
  if (body?.includes('not downloaded') || body?.includes('Could not load')) {
    throw new Error('Offline read failed')
  }

  const img = page.locator('img[src*="/api/pages/"]').first()
  await img.waitFor({ state: 'visible', timeout: 15000 })

  console.log('PASS: signed in, downloaded chapter, offline read works')
} catch (error) {
  console.error('FAIL:', error.message)
  process.exitCode = 1
} finally {
  await browser.close()
}
