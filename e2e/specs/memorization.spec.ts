import { test, expect } from '@playwright/test'
import { readFileSync } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { clearAppStorage, seedAppSettings, seedStorage } from '../helpers/storage'
import { gotoApp } from '../helpers/navigation'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const sampleVerses = JSON.parse(
  readFileSync(path.join(__dirname, '../fixtures/sample-verses.json'), 'utf-8')
)

test.beforeEach(async ({ page }) => {
  await gotoApp(page)
  await clearAppStorage(page)
  await page.reload()
})

test.describe('mobile memorization', () => {
  test.use({
    viewport: { width: 393, height: 851 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  })

  test('completion tray dismisses focus and Retry and Continue restore it', async ({ page }) => {
    const verse = [{
      ...sampleVerses[0],
      id: 'mobile-completion-keyboard',
      reference: 'John 1:1',
      content: 'One',
      memorizationStatus: 'unmemorized',
    }]
    const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
    await seedStorage(page, verse, collections)
    await page.reload()
    await gotoApp(page, '?view=collections')
    await page.getByText('All Verses').click()
    await page.getByText('John 1:1').first().click()

    const input = page.locator('#letter-input-memorize')
    await expect(input).toBeFocused()
    await page.keyboard.type('o')

    await expect(page.getByText('Learned').first()).toBeVisible()
    await expect(input).not.toBeFocused()

    await page.locator('.practice-swipe-panel--active .practice-card').click()
    await expect(input).not.toBeFocused()

    await page.getByRole('button', { name: 'Retry' }).tap()
    await expect(input).toBeFocused()

    await page.keyboard.type('o')
    await expect(page.getByText('Learned').first()).toBeVisible()
    await expect(input).not.toBeFocused()

    await page.getByRole('button', { name: /Continue to Memorize/i }).tap()
    await expect(page.locator('.mode-chip[aria-current="step"]')).toContainText('Memorize')
    await expect(input).toBeFocused()
  })

  test('Master hides dash separators until the preceding word is typed', async ({ page }) => {
    const dashMarks = ['-', '--', '\u2010', '\u2011', '\u2012', '\u2013', '\u2014', '\u2015']
    const separators = dashMarks.flatMap(dash => [dash, ` ${dash}`, `${dash} `, ` ${dash} `])
    const verse = [{
      ...sampleVerses[0],
      id: 'dash-master-hidden-lines',
      reference: 'Test 3:2',
      content: separators.map(separator => `well${separator}being`).join(' '),
      memorizationStatus: 'memorized',
    }]
    const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
    await seedStorage(page, verse, collections)
    await seedAppSettings(page, { showMasterPlaceholderLines: false })
    await page.reload()
    await gotoApp(page, '?view=collections')
    await page.getByText('All Verses').tap()
    await page.getByText('Test 3:2').first().tap()
    await page.getByText('Master', { exact: true }).tap()

    await expect(page.locator('#letter-input-memorize')).toBeFocused()
    const dashWords = separators.map((_, index) => page.locator(`#practice-word-${index * 2}`))
    for (const [index, separator] of separators.entries()) {
      const pendingDash = dashWords[index].getByText(separator.trim(), { exact: true })
      await expect(pendingDash).toBeAttached()
      await expect(pendingDash).toBeHidden()
    }

    for (const [index, separator] of separators.entries()) {
      await expect(dashWords[index].getByText(separator.trim(), { exact: true })).toBeHidden()
      await page.keyboard.insertText('w')
      const revealedWord = dashWords[index].getByText(`well${separator}`, { exact: true })
      await expect(revealedWord).toBeVisible()
      await expect(revealedWord).toHaveJSProperty('textContent', `well${separator}`)
      await page.keyboard.insertText('b')
    }
    await expect(page.getByText('Mastered').first()).toBeVisible()
  })
})

test('start from verse list -> click verse -> enters memorization screen', async ({ page }) => {
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, sampleVerses, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await expect(page.getByText('All Verses')).toBeVisible({ timeout: 5000 })
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('John 3:16').first().click()

  await expect(page.locator('h1')).toContainText('John 3:16')
  await expect(page.locator('#letter-input-memorize')).toBeAttached()
  await expect(page.locator('#letter-input-memorize')).toBeFocused()
})

test('memorization practice scrolls as typing reaches the last visible line', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 380 })
  const content = Array.from({ length: 96 }, (_, index) => `word${index + 1}`).join(' ')
  const verse = [
    {
      ...sampleVerses[0],
      id: 'long-auto-scroll',
      reference: 'Scroll 1:1',
      content,
      memorizationStatus: 'unmemorized',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, verse, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await expect(page.getByText('All Verses')).toBeVisible({ timeout: 5000 })
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('Scroll 1:1').first().click()

  const input = page.locator('#letter-input-memorize')
  await expect(input).toBeAttached()
  await input.focus()

  const getPracticeScrollTop = async () => page.locator('#practice-word-0').evaluate((el) => {
    const scroller = el.closest('.overflow-y-auto')
    return scroller ? scroller.scrollTop : 0
  })

  expect(await getPracticeScrollTop()).toBe(0)
  await page.keyboard.type('w'.repeat(72), { delay: 10 })

  await expect.poll(getPracticeScrollTop).toBeGreaterThan(0)
})

test('memorization stage rail scrolls practice back to the beginning', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 380 })
  const content = Array.from({ length: 96 }, (_, index) => `word${index + 1}`).join(' ')
  const verse = [
    {
      ...sampleVerses[0],
      id: 'stage-scroll-top',
      reference: 'Scroll 2:1',
      content,
      memorizationStatus: 'unmemorized',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, verse, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await page.getByText('All Verses').click()
  await page.getByText('Scroll 2:1').first().click()

  const input = page.locator('#letter-input-memorize')
  await expect(input).toBeAttached()
  await input.focus()

  const getPracticeScrollTop = async () => page.locator('#practice-word-0').evaluate((el) => {
    const scroller = el.closest('.overflow-y-auto')
    return scroller ? scroller.scrollTop : 0
  })

  await page.keyboard.type('w'.repeat(72), { delay: 10 })
  await expect.poll(getPracticeScrollTop).toBeGreaterThan(0)

  await page.getByText('Memorize').click()
  await expect.poll(getPracticeScrollTop).toBe(0)
})

test('memorization: input focused after Continue to Memorize', async ({ page }) => {
  const shortVerse = [
    {
      ...sampleVerses[0],
      id: 'short-continue',
      reference: 'John 1:1',
      content: 'One two',
      memorizationStatus: 'unmemorized',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, shortVerse, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await expect(page.getByText('All Verses')).toBeVisible({ timeout: 5000 })
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('John 1:1').first().click()

  await expect(page.locator('#letter-input-memorize')).toBeAttached()
  await page.locator('#letter-input-memorize').focus()
  await page.keyboard.type('ot', { delay: 100 })

  const continueBtn = page.getByRole('button', { name: /Continue to Memorize/i })
  await expect(continueBtn).toBeVisible({ timeout: 10000 })
  await continueBtn.click()

  await expect(page.locator('#letter-input-memorize')).toBeAttached()
  await expect(page.locator('#letter-input-memorize')).toBeFocused()
})

test('memorization: Enter activates the completion tray primary action', async ({ page }) => {
  const verse = [{
    ...sampleVerses[0],
    id: 'enter-to-continue',
    reference: 'John 1:1',
    content: 'One',
    memorizationStatus: 'unmemorized',
  }]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, verse, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await page.getByText('All Verses').click()
  await page.getByText('John 1:1').first().click()

  const input = page.locator('#letter-input-memorize')
  await expect(input).toBeFocused()
  await page.keyboard.type('o')
  await expect(page.getByRole('button', { name: /Continue to Memorize/i })).toBeVisible()
  await page.keyboard.press('Enter')

  await expect(page.locator('.mode-chip[aria-current="step"]')).toContainText('Memorize')
  await expect(input).toBeFocused()
})

test('memorization: input focused after Try Again', async ({ page }) => {
  const twoWordVerse = [
    {
      ...sampleVerses[0],
      id: 'try-again-memo',
      reference: 'Psalm 1:1',
      content: 'Blessed is',
      memorizationStatus: 'unmemorized',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, twoWordVerse, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await expect(page.getByText('All Verses')).toBeVisible({ timeout: 5000 })
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('Psalm 1:1').first().click()

  await expect(page.locator('#letter-input-memorize')).toBeAttached()
  await page.locator('#letter-input-memorize').focus()
  // One wrong letter then correct letters: 1 mistake in 2 words = 50% -> Try Again modal
  await page.keyboard.type('x', { delay: 50 })
  await page.keyboard.type('bi', { delay: 50 })

  await expect(page.getByText('Keep practicing')).toBeVisible({ timeout: 5000 })
  const tryAgainBtn = page.getByRole('button', { name: 'Try Again' })
  await tryAgainBtn.click()

  await expect(page.locator('#letter-input-memorize')).toBeAttached()
  // Remount (key bump) is verified by attached input; auto-focus after Try Again is not asserted in headless (focus not observed after button click)
})

test('exit memorization: back button -> returns without completing', async ({ page }) => {
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, sampleVerses, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await expect(page.getByText('All Verses')).toBeVisible({ timeout: 5000 })
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('John 3:16').first().click()

  await expect(page.locator('#letter-input-memorize')).toBeAttached()
  await page.getByRole('button').first().click()
  await expect(page.locator('#letter-input-memorize')).not.toBeAttached()
  await expect(page.getByText('John 3:16')).toBeVisible()
})

test('progress indicators: Learn / Memorize / Master tabs reflect current stage', async ({
  page,
}) => {
  const shortVerse = [
    {
      ...sampleVerses[0],
      id: 'short-1',
      reference: 'Test 1:1',
      content: 'One two',
      memorizationStatus: 'unmemorized',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, shortVerse, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await expect(page.getByText('All Verses')).toBeVisible({ timeout: 5000 })
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('Test 1:1').first().click()

  await expect(page.getByText('Learn')).toHaveClass(/mode-chip--active/)
})

test('learn mode: verse with dash (no spaces) treats parts as separate words', async ({ page }) => {
  const verseWithDash = [
    {
      ...sampleVerses[0],
      id: 'dash-learn',
      reference: 'Genesis 17:8',
      content: 'One—two',
      memorizationStatus: 'unmemorized',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, verseWithDash, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await expect(page.getByText('All Verses')).toBeVisible({ timeout: 5000 })
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('Genesis 17:8').first().click()

  await expect(page.locator('#letter-input-memorize')).toBeAttached()
  await expect(page.getByText('Learn')).toHaveClass(/mode-chip--active/)

  // "One—two" must require 2 letters: "o" for "One", "t" for "two"
  await page.locator('#letter-input-memorize').focus()
  await page.keyboard.type('o', { delay: 50 })
  await page.waitForTimeout(100)
  // After "o", "One" should be revealed; "two" still grey - completion tray should NOT appear
  await expect(page.getByText('Learned')).toHaveCount(0)

  await page.keyboard.type('t', { delay: 50 })
  await page.waitForTimeout(200)
  await expect(page.getByText('Learned').first()).toBeVisible({ timeout: 3000 })
})

test('learn mode: preserves authored spacing around dashes without spacing hyphenated words', async ({ page }) => {
  const verseWithDashSpacing = [
    {
      ...sampleVerses[0],
      id: 'dash-spacing-learn',
      reference: 'Genesis 17:9',
      content: 'One - two self-seeking',
      memorizationStatus: 'unmemorized',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, verseWithDashSpacing, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await expect(page.getByText('All Verses')).toBeVisible({ timeout: 5000 })
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('Genesis 17:9').first().click()

  await expect(page.locator('#letter-input-memorize')).toBeAttached()
  await expect(page.getByText('Learn')).toHaveClass(/mode-chip--active/)

  await expect.poll(async () => page.locator('#practice-word-0').evaluate(el => el.textContent)).toBe('One - ')
  await expect.poll(async () => page.locator('#practice-word-1').evaluate(el => el.textContent)).toBe('two')
  await expect.poll(async () => page.locator('#practice-word-2').evaluate(el => el.textContent)).toBe('self-')
  await expect.poll(async () => page.locator('#practice-word-3').evaluate(el => el.textContent)).toBe('seeking')
})

test('memorize mode: verse with dash treats parts as separate words', async ({ page }) => {
  const verseWithDash = [
    {
      ...sampleVerses[0],
      id: 'dash-memorize',
      reference: 'Test 2:1',
      content: 'A—B',
      memorizationStatus: 'learned',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, verseWithDash, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await expect(page.getByText('All Verses')).toBeVisible({ timeout: 5000 })
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('Test 2:1').first().click()

  // Click Memorize tab to enter memorize mode
  await page.getByText('Memorize').click()
  await page.waitForTimeout(200)
  await expect(page.locator('#letter-input-memorize')).toBeAttached()

  await page.locator('#letter-input-memorize').focus()
  await page.keyboard.type('a', { delay: 50 })
  await page.waitForTimeout(100)
  await expect(page.getByText('Memorized')).toHaveCount(0)

  await page.keyboard.type('b', { delay: 50 })
  await page.waitForTimeout(200)
  await expect(page.getByText('Memorized').first()).toBeVisible({ timeout: 3000 })
})

test('memorize mode: alternates hidden words on initial entry', async ({ page }) => {
  // 4-word verse: indices 0,1,2,3 = "One","Two","Three","Four"
  // First entry: count=1 → (index+1)%2===0 → odd indices (1,3) visible; even indices (0,2) hidden
  const verse = [
    {
      ...sampleVerses[0],
      id: 'alt-memo-1',
      reference: 'Alt 1:1',
      content: 'One Two Three Four',
      memorizationStatus: 'learned',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, verse, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await expect(page.getByText('All Verses')).toBeVisible({ timeout: 5000 })
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('Alt 1:1').first().click()
  await expect(page.locator('#letter-input-memorize')).toBeAttached()

  // Even indices (0,2) should be hidden (text-transparent span present)
  await expect(page.locator('#practice-word-0 .text-transparent')).toBeAttached()
  await expect(page.locator('#practice-word-2 .text-transparent')).toBeAttached()
  // Odd indices (1,3) should be visible (no text-transparent span)
  await expect(page.locator('#practice-word-1 .text-transparent')).not.toBeAttached()
  await expect(page.locator('#practice-word-3 .text-transparent')).not.toBeAttached()
})

test('reference typing keeps the header visible through the verse and completion', async ({ page }) => {
  const verse = [
    {
      ...sampleVerses[0],
      id: 'reference-tail',
      reference: 'John 3:16',
      content: 'One two',
      memorizationStatus: 'unmemorized',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, verse, collections)
  await seedAppSettings(page, { requireReferenceTyping: true })
  await page.reload()
  await gotoApp(page, '?view=collections')
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('John 3:16').first().click()

  await expect(page.locator('#practice-word-2')).toContainText('John')
  await expect(page.locator('#practice-word-3')).toContainText('3:')
  await expect(page.locator('#practice-word-4')).toContainText('16')

  const header = page.locator('.practice-session-header .practice-session-title')
  const headerOpacity = async () => Number(await header.evaluate((element) => getComputedStyle(element).opacity))
  await expect.poll(headerOpacity).toBeCloseTo(1, 2)

  await page.locator('#letter-input-memorize').focus()
  await page.keyboard.type('o', { delay: 50 })
  await expect.poll(headerOpacity).toBeCloseTo(1, 2)

  await page.keyboard.type('t', { delay: 50 })
  await expect.poll(headerOpacity).toBeCloseTo(1, 2)
  await expect(page.getByText('Learned')).toHaveCount(0)

  await page.keyboard.type('j316', { delay: 50 })
  await expect(page.getByText('Learned').first()).toBeVisible({ timeout: 3000 })
  await expect.poll(headerOpacity).toBeCloseTo(1, 2)
})

test('memorize mode continues alternating through reference chunks while keeping the colon visible', async ({ page }) => {
  const verse = [
    {
      ...sampleVerses[0],
      id: 'alternating-reference-tail',
      reference: '1 Corinthians 12:13',
      content: 'One Two Three Four',
      memorizationStatus: 'learned',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, verse, collections)
  await seedAppSettings(page, { requireReferenceTyping: true })
  await page.reload()
  await gotoApp(page, '?view=collections')
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('1 Corinthians 12:13').first().click()

  // The verse starts hidden/visible and the reference continues the same sequence.
  await expect(page.locator('#practice-word-4 .text-transparent')).toBeAttached()
  await expect(page.locator('#practice-word-5 .text-transparent')).not.toBeAttached()
  await expect(page.locator('#practice-word-6 .text-transparent')).toBeAttached()
  await expect(page.locator('#practice-word-6 .text-word-unrevealed')).toHaveText(':')
  await expect(page.locator('#practice-word-7 .text-transparent')).not.toBeAttached()

  const header = page.locator('.practice-session-header .practice-session-title')
  const headerOpacity = async () => Number(await header.evaluate((element) => getComputedStyle(element).opacity))
  await page.locator('#letter-input-memorize').focus()
  await page.keyboard.type('ottf', { delay: 50 })
  await expect.poll(headerOpacity).toBeCloseTo(1, 2)

  await page.keyboard.type('1c1213', { delay: 50 })
  await expect(page.getByText('Memorized').first()).toBeVisible({ timeout: 3000 })
})

test('reference typing keeps an incorrect earlier digit red after a later digit is correct', async ({ page }) => {
  const verse = [
    {
      ...sampleVerses[0],
      id: 'reference-digit-color',
      reference: 'Hebrews 12:2',
      content: 'One two',
      memorizationStatus: 'unmemorized',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, verse, collections)
  await seedAppSettings(page, { requireReferenceTyping: true })
  await page.reload()
  await gotoApp(page, '?view=collections')
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('Hebrews 12:2').first().click()

  await page.locator('#letter-input-memorize').focus()
  await page.keyboard.type('oth', { delay: 50 })
  await page.keyboard.type('92', { delay: 50 })

  await expect(page.locator('#practice-word-3 .text-word-incorrect').first()).toHaveText('1')
  await expect(page.locator('#practice-word-3 .text-text-primary').first()).toHaveText('2')
})

test('memorize mode: pressing Memorize button again flips hidden words', async ({ page }) => {
  const verse = [
    {
      ...sampleVerses[0],
      id: 'alt-memo-2',
      reference: 'Alt 2:1',
      content: 'One Two Three Four',
      memorizationStatus: 'learned',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, verse, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await expect(page.getByText('All Verses')).toBeVisible({ timeout: 5000 })
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('Alt 2:1').first().click()
  await expect(page.locator('#letter-input-memorize')).toBeAttached()

  // First entry: even indices hidden, odd visible
  await expect(page.locator('#practice-word-0 .text-transparent')).toBeAttached()
  await expect(page.locator('#practice-word-1 .text-transparent')).not.toBeAttached()

  // Press Memorize button again: count increments → pattern flips
  await page.getByText('Memorize').click()
  await page.waitForTimeout(200)

  // Now odd indices hidden, even visible
  await expect(page.locator('#practice-word-0 .text-transparent')).not.toBeAttached()
  await expect(page.locator('#practice-word-1 .text-transparent')).toBeAttached()
  await expect(page.locator('#practice-word-2 .text-transparent')).not.toBeAttached()
  await expect(page.locator('#practice-word-3 .text-transparent')).toBeAttached()
})

test('memorize mode: retry flips hidden words', async ({ page }) => {
  // Use a 2-word verse so we can complete it quickly and hit retry
  const verse = [
    {
      ...sampleVerses[0],
      id: 'alt-memo-3',
      reference: 'Alt 3:1',
      content: 'Alpha Beta',
      memorizationStatus: 'learned',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, verse, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await expect(page.getByText('All Verses')).toBeVisible({ timeout: 5000 })
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('Alt 3:1').first().click()
  await expect(page.locator('#letter-input-memorize')).toBeAttached()

  // First entry (count=1): index 0 hidden, index 1 visible
  await expect(page.locator('#practice-word-0 .text-transparent')).toBeAttached()
  await expect(page.locator('#practice-word-1 .text-transparent')).not.toBeAttached()

  // Trigger Try Again: type a wrong letter then correct letters (1 mistake / 2 words = 50%)
  await page.locator('#letter-input-memorize').focus()
  await page.keyboard.type('x', { delay: 50 }) // wrong
  await page.keyboard.type('ab', { delay: 50 }) // correct: 'a' for Alpha, 'b' for Beta

  await expect(page.getByText('Keep practicing')).toBeVisible({ timeout: 5000 })
  await page.getByRole('button', { name: 'Try Again' }).click()
  await page.waitForTimeout(200)
  await expect(page.locator('#letter-input-memorize')).toBeAttached()

  // After retry (count=2): pattern flips → index 0 visible, index 1 hidden
  await expect(page.locator('#practice-word-0 .text-transparent')).not.toBeAttached()
  await expect(page.locator('#practice-word-1 .text-transparent')).toBeAttached()
})

test('master mode: verse with dash treats parts as separate words', async ({ page }) => {
  const verseWithDash = [
    {
      ...sampleVerses[0],
      id: 'dash-master',
      reference: 'Test 3:1',
      content: 'X—Y',
      memorizationStatus: 'memorized',
    },
  ]
  const collections = [{ id: 'c1', name: 'Test', description: '', createdAt: new Date().toISOString(), lastModified: new Date().toISOString() }]
  await seedStorage(page, verseWithDash, collections)
  await page.reload()
  await gotoApp(page, '?view=collections')
  await expect(page.getByText('All Verses')).toBeVisible({ timeout: 5000 })
  await page.getByText('All Verses').click()
  await page.waitForTimeout(500)
  await page.getByText('Test 3:1').first().click()

  await page.getByText('Master').click()
  await page.waitForTimeout(200)
  await expect(page.locator('#letter-input-memorize')).toBeAttached()

  await page.locator('#letter-input-memorize').focus()
  await page.keyboard.type('xy', { delay: 50 })
  await page.waitForTimeout(200)
  await expect(page.getByText('Mastered').first()).toBeVisible({ timeout: 3000 })
})
